"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = require("crypto");
const tenantBillingCurrency_1 = require("../services/tenantBillingCurrency");
const crypto_2 = require("crypto");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const sequelize_1 = require("sequelize");
const propertyDb_1 = __importDefault(require("../db/propertyDb"));
const master_1 = __importDefault(require("../models/master"));
const emailService_1 = require("../modules/emailService");
const controlPlaneAuth_middleware_1 = require("../middlewares/controlPlaneAuth.middleware");
const outletCountry_1 = require("../utils/outletCountry");
const router = (0, express_1.Router)();
const { MasterReseller, MasterStaffUser } = (0, master_1.default)(propertyDb_1.default);
const rootOnly = (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN']);
const publicLimit = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many partner registration requests. Try again later.' },
});
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const validPassword = (value) => typeof value === 'string' && value.length >= 10 && Buffer.byteLength(value) <= 72;
class OnboardingError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
function handle(action) {
    return async (req, res) => {
        try {
            await action(req, res);
        }
        catch (error) {
            if (error instanceof OnboardingError) {
                return res.status(error.status).json({ success: false, message: error.message });
            }
            console.error('Partner onboarding request failed:', error instanceof Error ? error.name : 'UnknownError', error?.original?.message || error?.message || '');
            return res.status(500).json({ success: false, message: 'Partner onboarding request failed.' });
        }
    };
}
async function rows(sql, replacements, transaction) {
    return propertyDb_1.default.query(sql, { replacements, transaction, type: sequelize_1.QueryTypes.SELECT });
}
async function requireOwnerSetup() {
    const [owner] = await rows(`
    SELECT id FROM master_staff_users
    WHERE is_active AND role = 'SUPER_ADMIN' AND reseller_id IS NULL
      AND NOT (username = 'admin' AND email = 'admin@famalth.com') LIMIT 1`, {});
    if (!owner)
        throw new OnboardingError(403, 'The software owner must finish console setup before partner registration opens.');
}
async function requireOwner(req, transaction) {
    const [owner] = await rows(`
    SELECT id FROM master_staff_users WHERE id = :id AND is_active
      AND role = 'SUPER_ADMIN' AND reseller_id IS NULL
      AND NOT (username = 'admin' AND email = 'admin@famalth.com')`, { id: req.masterStaff.staff_id }, transaction);
    if (!owner)
        throw new OnboardingError(403, 'Software owner access is required.');
}
const partnerUpdates = {
    PENDING_ACCESS_APPROVAL: [
        'Partner registration received',
        'Your email is verified and your registration is complete. The software owner will review your application. We will email you when the status changes.',
    ],
    KYC_REQUIRED: [
        'Partner access approved – KYC required',
        'Your application passed the initial review. Open the partner application status screen in Famalth Cloud Console and submit the KYC verification reference provided by the software owner.',
    ],
    PENDING_KYC_APPROVAL: [
        'Partner application ready for KYC review',
        'Your application is queued for review. Use the reference below when sharing your KYC documents with Famalth. We will email you when the review is complete.',
    ],
    ACTIVE_RESELLER: [
        'KYC approved – partner account active',
        'You can now sign in to Famalth Cloud Console with your registered email and password to manage your clients.',
    ],
    REOPENED: [
        'Partner application reopened',
        'Your application is back in KYC review. Use the new reference below when sharing your updated documents with Famalth.',
    ],
    REJECTED: [
        'Partner application declined',
        'The software owner declined your application. Contact Famalth support if you need more information.',
    ],
};
// Send only after the status change commits. A mail failure must not undo registration.
async function notifyPartner(email, status, reference) {
    const [title, message] = partnerUpdates[status];
    const safeReference = reference?.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    try {
        if (await (0, emailService_1.sendEmail)(email, `Famalth Lynx – ${title}`, `<h2>${title}</h2><p>${message}</p>${safeReference ? `<p>KYC reference <strong>${safeReference}</strong></p>` : ''}<p>Famalth Lynx Partner Team</p>`))
            return true;
    }
    catch {
        // Avoid logging recipient details or mail provider credentials.
    }
    console.warn('Partner status email failed', status);
    return false;
}
async function authenticatedApplication(req) {
    const email = clean(req.body?.email).toLowerCase();
    const password = req.body?.password;
    if (!email || email.length > 150 || !validPassword(password)) {
        throw new OnboardingError(401, 'Enter your partner registration email and password.');
    }
    const [application] = await rows('SELECT * FROM master_partner_applications WHERE email = :email', { email });
    if (!application?.password_hash || !await bcryptjs_1.default.compare(password, application.password_hash)) {
        throw new OnboardingError(401, 'Partner registration credentials are incorrect.');
    }
    return application;
}
router.post('/applications', publicLimit, handle(async (req, res) => {
    await requireOwnerSetup();
    const { accountType, country: countryInput } = req.body || {};
    const fullName = clean(req.body?.fullName);
    const organizationName = clean(req.body?.organizationName);
    const taxId = accountType === 'ORGANIZATION' ? clean(req.body?.taxId) : '';
    if (accountType === 'ORGANIZATION' && (!taxId || taxId.length > 100)) {
        throw new OnboardingError(400, 'Enter your organization Tax ID (up to 100 characters).');
    }
    const email = clean(req.body?.email).toLowerCase();
    const phone = clean(req.body?.phone);
    const address = clean(req.body?.address);
    const country = (0, outletCountry_1.normalizeOutletCountry)(countryInput);
    if (countryInput != null && (typeof countryInput !== 'string' || countryInput.trim() !== '') && !country) {
        throw new OnboardingError(400, 'Enter a valid country.');
    }
    if (!['INDIVIDUAL', 'ORGANIZATION'].includes(accountType) ||
        !fullName || fullName.length > 150 || organizationName.length > 255 ||
        (accountType === 'ORGANIZATION' && !organizationName) ||
        !address || address.length > 500 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150 ||
        !/^[+\d(). -]{7,30}$/.test(phone) || phone.replace(/\D/g, '').length < 7) {
        throw new OnboardingError(400, 'Enter your name, email, phone, address, and partner account details.');
    }
    const id = (0, crypto_2.randomUUID)();
    const code = String((0, crypto_2.randomInt)(0, 1_000_000)).padStart(6, '0');
    const otpHash = await bcryptjs_1.default.hash(code, 10);
    await propertyDb_1.default.query(`ALTER TABLE master_partner_applications ADD COLUMN IF NOT EXISTS address TEXT`).catch(() => { });
    const created = await rows(`
    INSERT INTO master_partner_applications
      (id, account_type, full_name, organization_name, tax_id, email, phone, address, country, otp_hash, otp_expires_at)
    SELECT :id, :accountType, :fullName, NULLIF(:organizationName, ''), NULLIF(:taxId, ''), :email, :phone, :address, :country,
           :otpHash, now() + interval '10 minutes'
    WHERE NOT EXISTS (SELECT 1 FROM master_staff_users WHERE lower(email) = :email OR lower(username) = :email)
      AND NOT EXISTS (SELECT 1 FROM master_resellers WHERE lower(email) = :email)
    ON CONFLICT (email) DO UPDATE SET
      id = EXCLUDED.id, account_type = EXCLUDED.account_type, full_name = EXCLUDED.full_name,
      organization_name = EXCLUDED.organization_name, tax_id = EXCLUDED.tax_id, phone = EXCLUDED.phone, address = EXCLUDED.address, country = EXCLUDED.country,
      otp_hash = EXCLUDED.otp_hash, otp_expires_at = EXCLUDED.otp_expires_at, otp_attempts = 0
    WHERE master_partner_applications.status = 'PENDING_EMAIL' AND master_partner_applications.otp_expires_at <= now()
    RETURNING id`, {
        id, accountType, fullName, organizationName: accountType === 'ORGANIZATION' ? organizationName : '',
        email, phone, address, country: country ?? '', otpHash, taxId,
    });
    if (!created.length)
        throw new OnboardingError(409, 'An account or application already exists. Check its status or wait for the current code to expire.');
    let sent = false;
    try {
        sent = Boolean(await (0, emailService_1.sendEmail)(email, 'Famalth Lynx partner email verification', `<p>Your partner registration code is <strong>${code}</strong>. It expires in 10 minutes.</p>`));
    }
    catch {
        // Release the unverified registration so the applicant can retry delivery.
    }
    if (!sent) {
        await propertyDb_1.default.query("DELETE FROM master_partner_applications WHERE id = :id AND status = 'PENDING_EMAIL'", { replacements: { id } });
        throw new OnboardingError(502, 'The verification email could not be sent. Try again later.');
    }
    return res.status(201).json({ success: true, data: { id } });
}));
router.post('/verify-email', publicLimit, handle(async (req, res) => {
    await requireOwnerSetup();
    const id = clean(req.body?.id);
    const code = clean(req.body?.code);
    const password = req.body?.password;
    if (!uuid.test(id) || !/^\d{6}$/.test(code) || !validPassword(password)) {
        throw new OnboardingError(400, 'Enter the six-digit code and a password of at least 10 characters and at most 72 bytes.');
    }
    const reference = `KYC-${(0, crypto_2.randomUUID)().toUpperCase()}`;
    const verified = await propertyDb_1.default.transaction(async (transaction) => {
        const [application] = await rows(`
      SELECT email, otp_hash FROM master_partner_applications
      WHERE id = :id AND status = 'PENDING_EMAIL' AND otp_expires_at > now() AND otp_attempts < 5 FOR UPDATE`, { id }, transaction);
        if (!application?.otp_hash)
            return false;
        if (!await bcryptjs_1.default.compare(code, application.otp_hash)) {
            await propertyDb_1.default.query('UPDATE master_partner_applications SET otp_attempts = otp_attempts + 1 WHERE id = :id', { replacements: { id }, transaction });
            return false;
        }
        await propertyDb_1.default.query(`
      UPDATE master_partner_applications SET status = 'PENDING_KYC_APPROVAL', kyc_reference = :reference, password_hash = :hash,
            otp_hash = NULL, otp_expires_at = NULL, verified_at = now() WHERE id = :id`, { replacements: { id, reference, hash: await bcryptjs_1.default.hash(password, 12) }, transaction });
        return application.email;
    });
    if (!verified)
        throw new OnboardingError(409, 'The code is incorrect, expired, or has reached its attempt limit.');
    const emailSent = await notifyPartner(verified, 'PENDING_KYC_APPROVAL', reference);
    return res.json({ success: true, data: { status: 'PENDING_KYC_APPROVAL', emailSent, kyc_reference: reference } });
}));
router.post('/status', publicLimit, handle(async (req, res) => {
    const { status, account_type, full_name, kyc_reference } = await authenticatedApplication(req);
    return res.json({ success: true, data: { status, account_type, full_name, kyc_reference } });
}));
router.post('/kyc', publicLimit, handle(async (req, res) => {
    const application = await authenticatedApplication(req);
    const reference = `KYC-${(0, crypto_2.randomUUID)().toUpperCase()}`;
    const result = await rows(`
    UPDATE master_partner_applications SET status = 'PENDING_KYC_APPROVAL', kyc_reference = :reference
    WHERE id = :id AND status = 'KYC_REQUIRED' RETURNING id`, { id: application.id, reference });
    if (!result.length)
        throw new OnboardingError(409, 'This application is unavailable for KYC submission.');
    const emailSent = await notifyPartner(application.email, 'PENDING_KYC_APPROVAL', reference);
    return res.json({ success: true, data: { status: 'PENDING_KYC_APPROVAL', emailSent, kyc_reference: reference } });
}));
router.get('/clients', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const staff = req.masterStaff;
    if (staff.role !== 'RESELLER_ADMIN' || !staff.reseller_id)
        throw new OnboardingError(403, 'Partner access is required.');
    const data = await rows(`
    SELECT t.id, t.legal_name, t.client_code, t.status, t.contact_email, t.contact_phone,
      COALESCE(NULLIF(t.custom_metadata->>'country', ''), (SELECT o.country FROM master_outlets o WHERE o.tenant_id = t.id ORDER BY o.created_at ASC LIMIT 1)) AS country,
      COALESCE(NULLIF(t.custom_metadata->>'address', ''), (SELECT NULLIF(concat_ws(', ', NULLIF(o.city, ''), NULLIF(o.state, ''), NULLIF(o.country, '')), '') FROM master_outlets o WHERE o.tenant_id = t.id ORDER BY o.created_at ASC LIMIT 1)) AS address,
      t.created_at AS installation_date,
      GREATEST(t.updated_at, COALESCE((SELECT max(o.last_ping_at) FROM master_outlets o WHERE o.tenant_id = t.id), t.updated_at), COALESCE((SELECT max(COALESCE(i.paid_at, i.created_at)) FROM master_invoices i WHERE i.tenant_id = t.id), t.updated_at)) AS last_activity_at,
      (SELECT max(COALESCE(i.paid_at, i.created_at)) FROM master_invoices i WHERE i.tenant_id = t.id AND i.status = 'PAID') AS last_renewal_at,
      (SELECT min(i.due_date) FROM master_invoices i WHERE i.tenant_id = t.id AND i.status IN ('PENDING','UNPAID','OVERDUE','ISSUED')) AS next_due_date,
      (SELECT i.id FROM master_invoices i WHERE i.tenant_id = t.id ORDER BY COALESCE(i.paid_at, i.created_at) DESC LIMIT 1) AS latest_invoice_id,
      (SELECT i.invoice_number FROM master_invoices i WHERE i.tenant_id = t.id ORDER BY COALESCE(i.paid_at, i.created_at) DESC LIMIT 1) AS latest_invoice_number,
      t.custom_metadata, r.commission_rate,
      COALESCE((SELECT sum(i.subtotal) FROM master_invoices i
        WHERE i.tenant_id = t.id AND i.status = 'PAID'), 0) AS paid_subtotal,
      (SELECT count(*)::int FROM master_invoices i WHERE i.tenant_id = t.id AND i.status = 'PAID') AS paid_invoice_count,
      (SELECT count(*)::int FROM master_invoices i WHERE i.tenant_id = t.id AND i.status IN ('PENDING','UNPAID','OVERDUE','ISSUED')) AS unpaid_invoice_count,
      COALESCE((SELECT json_object_agg(month, revenue) FROM (
        SELECT to_char(i.paid_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, sum(i.subtotal) AS revenue
        FROM master_invoices i WHERE i.tenant_id = t.id AND i.status = 'PAID'
          AND i.paid_at >= date_trunc('month', now() AT TIME ZONE 'UTC') - interval '5 months'
        GROUP BY 1
      ) totals), '{}'::json) AS monthly,
      (SELECT max(l.valid_till) FROM master_licenses l
       WHERE l.tenant_id = t.id AND l.status = 'ACTIVE') AS valid_till,
      COALESCE((SELECT json_agg(json_build_object(
        'name', o.outlet_name, 'code', o.outlet_code, 'country', o.country, 'address', NULLIF(concat_ws(', ', NULLIF(o.city, ''), NULLIF(o.state, '')), ''),
        'active', o.is_active AND NOT o.is_kill_switched
      ) ORDER BY o.outlet_name, o.outlet_code)
      FROM master_outlets o WHERE o.tenant_id = t.id), '[]'::json) AS outlets
    FROM master_tenants t
      JOIN master_resellers r ON r.id = t.reseller_id AND r.is_active AND r.kyc_status = 'APPROVED'
      JOIN master_staff_users s ON s.reseller_id = r.id AND s.id = :staffId AND s.is_active
        AND s.role = 'RESELLER_ADMIN'
    WHERE t.reseller_id = :resellerId
    ORDER BY t.legal_name, t.id`, { staffId: staff.staff_id, resellerId: staff.reseller_id });
    const outletProfiles = await rows(`
    SELECT o.outlet_code,
           COALESCE(NULLIF(trim(pi.email), ''), NULLIF(trim(o.contact_email), '')) AS email,
           COALESCE(NULLIF(trim(pi.mobile), ''), NULLIF(trim(o.contact_phone), '')) AS phone,
           NULLIF(concat_ws(', ', NULLIF(trim(pi.address), ''), NULLIF(trim(pi.city), ''), NULLIF(trim(pi.state), '')), '') AS address
    FROM outlets o
    LEFT JOIN property_info pi ON pi.outlet_id = o.id`, {}).catch(() => []);
    const profileByCode = new Map(outletProfiles.map(p => [p.outlet_code, p]));
    const clients = await Promise.all(data.map(async ({ custom_metadata, paid_subtotal, monthly, commission_rate, ...client }) => {
        const fallback = profileByCode.get(client.client_code);
        const rawEmail = String(client.contact_email || '').trim();
        const cleanEmail = rawEmail && !rawEmail.toLowerCase().endsWith('@retailpos.local')
            ? rawEmail
            : (String(custom_metadata?.email || '').trim() || fallback?.email || '');
        const cleanPhone = String(client.contact_phone || '').trim() || fallback?.phone || '';
        const cleanAddress = String(client.address || '').trim() || fallback?.address || '';
        const billing = await (0, tenantBillingCurrency_1.getTenantBillingAmounts)({ custom_metadata });
        const revenue = Number(paid_subtotal);
        const rate = Number(commission_rate ?? 0);
        const isActive = client.status === 'ACTIVE';
        return {
            ...client,
            contact_email: cleanEmail,
            contact_phone: cleanPhone,
            address: cleanAddress,
            paid_revenue: billing.format(revenue),
            seller_share: isActive ? billing.format(revenue * rate / 100) : 'Paused (Deactivated)',
            share_eligible: isActive,
            commission_rate: rate,
            currency: billing.currency,
            monthly: Object.fromEntries(Object.entries(monthly).map(([month, amount]) => [month, billing.pricing(amount, 0, amount).subtotal])),
        };
    }));
    return res.json({ success: true, data: clients });
}));
router.post('/clients/:id/extend-license', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const staff = req.masterStaff;
    const id = clean(req.params.id);
    if (!uuid.test(id))
        throw new OnboardingError(400, 'Invalid client.');
    if (staff.role !== 'RESELLER_ADMIN' || !staff.reseller_id) {
        throw new OnboardingError(403, 'Partner access is required.');
    }
    const updated = await propertyDb_1.default.transaction(async (transaction) => {
        const [tenant] = await rows(`
      SELECT t.id FROM master_tenants t
      JOIN master_resellers r ON r.id = t.reseller_id AND r.is_active AND r.kyc_status = 'APPROVED'
      JOIN master_staff_users s ON s.reseller_id = r.id AND s.id = :staffId AND s.is_active
        AND s.role = 'RESELLER_ADMIN'
      WHERE t.id = :id AND t.reseller_id = :resellerId AND t.status = 'ACTIVE'
      FOR UPDATE OF t`, { id, staffId: staff.staff_id, resellerId: staff.reseller_id }, transaction);
        if (!tenant)
            throw new OnboardingError(404, 'Active assigned client not found.');
        const [license] = await rows(`
      UPDATE master_licenses SET valid_till = valid_till + 30,
        next_payment_date = valid_till + 30, updated_at = now()
      WHERE id = (SELECT id FROM master_licenses
                  WHERE tenant_id = :id AND status = 'ACTIVE' ORDER BY valid_till DESC, id LIMIT 1)
        AND valid_till BETWEEN (now() AT TIME ZONE 'UTC')::date
                           AND (now() AT TIME ZONE 'UTC')::date + 10
      RETURNING valid_till`, { id }, transaction);
        if (!license)
            throw new OnboardingError(409, 'The active license must expire within 10 days to extend it.');
        return license;
    });
    return res.json({ success: true, data: updated });
}));
function payoutKey() {
    let secret = process.env.PARTNER_BANK_ENCRYPTION_SECRET || process.env.ENCRYPTION_SECRET || process.env.JWT_SECRET;
    if (!secret || Buffer.byteLength(secret) < 16) {
        try {
            const cfg = require('../utils/decryptConfig')();
            secret = cfg?.JWT_SECRET || cfg?.ENCRYPTION_SECRET || secret;
        }
        catch {
            // ignore if sysConfig.enc is absent
        }
    }
    if (!secret || Buffer.byteLength(secret) < 16) {
        throw new OnboardingError(500, 'Bank details require a server encryption secret of at least 16 bytes.');
    }
    return (0, crypto_1.createHash)('sha256').update(secret).digest();
}
async function currentPartner(req) {
    const [partner] = await rows(`
    SELECT r.id, s.email FROM master_staff_users s JOIN master_resellers r ON r.id = s.reseller_id
    WHERE s.id = :id AND s.role = 'RESELLER_ADMIN' AND s.is_active AND r.is_active AND r.kyc_status = 'APPROVED'`, { id: req.masterStaff.staff_id });
    if (!partner)
        throw new OnboardingError(403, 'Active partner access required.');
    return partner;
}
async function payoutNotice(email, subject, message) {
    try {
        await (0, emailService_1.sendEmail)(email, subject, `<p>${message}</p><p>Sign in to Famalth Cloud Console for details.</p>`);
    }
    catch {
        console.warn('Partner payment notification could not be sent.');
    }
}
async function sendPartnerAgreementEmail(email, details) {
    const safe = (v) => String(v || '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:640px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0f172a;color:#ffffff;padding:20px 24px;">
        <h2 style="margin:0;font-size:18px;">Famalth Lynx – Channel Partner Agreement</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#94a3b8;">Official Partner & Commission Schedule</p>
      </div>
      <div style="padding:24px;color:#1e293b;font-size:14px;line-height:1.6;">
        <p>Dear <strong>${safe(details.contactName)}</strong>,</p>
        <p>Your Famalth Lynx Channel Partner profile and commission terms are active. Please find your official agreement summary below:</p>
        <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">
          <tr><td style="padding:8px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Partner / Company</strong></td><td style="padding:8px;border:1px solid #e2e8f0;">${safe(details.companyName)}</td></tr>
          <tr><td style="padding:8px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Partner Code</strong></td><td style="padding:8px;border:1px solid #e2e8f0;">${safe(details.resellerCode)}</td></tr>
          <tr><td style="padding:8px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Revenue Share / Commission</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><strong>${Number(details.commissionRate).toFixed(2)}%</strong> of pre-tax collected revenue</td></tr>
          <tr><td style="padding:8px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Tax ID / GSTIN</strong></td><td style="padding:8px;border:1px solid #e2e8f0;">${safe(details.taxId)}</td></tr>
          <tr><td style="padding:8px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Region / Country</strong></td><td style="padding:8px;border:1px solid #e2e8f0;">${safe(details.country)}</td></tr>
        </table>
        <p style="font-size:12.5px;color:#475569;">By continuing to onboard and manage clients in the Famalth Partner Console, you agree to the Famalth Channel Partner Terms, payout verification policies, and applicable tax compliance rules.</p>
        <p style="margin-top:20px;">Regards,<br/><strong>Famalth Lynx Partner Governance Team</strong></p>
      </div>
    </div>`;
    try {
        return await (0, emailService_1.sendEmail)(email, `Famalth Lynx Partner Agreement (${Number(details.commissionRate).toFixed(2)}% Revenue Share)`, html);
    }
    catch {
        return false;
    }
}
async function purgeExpiredPartnerDocuments(transaction) {
    await propertyDb_1.default.query(`DELETE FROM master_partner_profile_documents WHERE expires_at IS NOT NULL AND expires_at <= now()`, { transaction }).catch(() => { });
}
router.get('/analytics', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    await propertyDb_1.default.query(`ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS tax_id VARCHAR(100)`).catch(() => { });
    await propertyDb_1.default.query(`ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS address TEXT`).catch(() => { });
    await purgeExpiredPartnerDocuments();
    const granularity = ['day', 'week', 'month', 'year'].includes(String(req.query.granularity || '').toLowerCase())
        ? String(req.query.granularity).toLowerCase()
        : 'month';
    const exchange = await (0, tenantBillingCurrency_1.getUsdToInrRate)();
    const [profile] = await rows(`
    SELECT id, reseller_code, company_name, contact_name, email, phone, country, address, tax_id, account_type, commission_rate, kyc_status
    FROM master_resellers WHERE id = :id LIMIT 1`, { id: partner.id });
    const [pendingProfileRequest] = await rows(`
    SELECT id, company_name, contact_name, phone, country, address, tax_id, account_type, status, notes, created_at
    FROM master_partner_profile_requests
    WHERE reseller_id = :id
    ORDER BY created_at DESC LIMIT 1`, { id: partner.id }).catch(() => []);
    const profileDocuments = await rows(`
    SELECT id, document_type, file_name, mime_type, file_size, verification_status, verified_at, expires_at, created_at
    FROM master_partner_profile_documents
    WHERE reseller_id = :id
    ORDER BY created_at DESC`, { id: partner.id }).catch(() => []);
    const commissionRequests = await rows(`
    SELECT id, current_rate, requested_rate, approved_rate, reason, admin_note, status, reviewed_at, created_at
    FROM master_partner_commission_requests
    WHERE reseller_id = :id
    ORDER BY created_at DESC LIMIT 20`, { id: partner.id }).catch(() => []);
    const clientStatsRows = await rows(`
    SELECT
      count(*)::int AS total_clients,
      count(*) FILTER (WHERE status = 'ACTIVE')::int AS active_clients,
      count(*) FILTER (WHERE status <> 'ACTIVE')::int AS inactive_clients
    FROM master_tenants WHERE reseller_id = :id`, { id: partner.id });
    const clientStats = clientStatsRows[0] || { total_clients: 0, active_clients: 0, inactive_clients: 0 };
    const invoiceRows = await rows(`
    SELECT i.subtotal, t.custom_metadata, COALESCE(i.paid_at, i.created_at) AS paid_at
    FROM master_invoices i
    JOIN master_tenants t ON t.id = i.tenant_id
    WHERE t.reseller_id = :id AND t.status = 'ACTIVE' AND i.status = 'PAID'`, { id: partner.id });
    const rate = Number(profile?.commission_rate ?? 0);
    const bucketMap = new Map();
    const now = new Date();
    const orderedKeys = [];
    if (granularity === 'day') {
        for (let i = 13; i >= 0; i--) {
            const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
            const key = d.toISOString().slice(0, 10);
            orderedKeys.push(key);
            bucketMap.set(key, 0);
        }
    }
    else if (granularity === 'week') {
        for (let i = 7; i >= 0; i--) {
            const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i * 7));
            const day = d.getUTCDay();
            const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((day + 6) % 7)));
            const key = monday.toISOString().slice(0, 10);
            if (!bucketMap.has(key)) {
                orderedKeys.push(key);
                bucketMap.set(key, 0);
            }
        }
    }
    else if (granularity === 'month') {
        for (let i = 11; i >= 0; i--) {
            const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
            const key = d.toISOString().slice(0, 7);
            orderedKeys.push(key);
            bucketMap.set(key, 0);
        }
    }
    else {
        for (let i = 4; i >= 0; i--) {
            const key = String(now.getUTCFullYear() - i);
            orderedKeys.push(key);
            bucketMap.set(key, 0);
        }
    }
    let totalUsd = 0;
    for (const inv of invoiceRows) {
        const meta = inv.custom_metadata || {};
        const cur = String(meta.currency || '').trim().toUpperCase();
        const raw = Number(inv.subtotal || 0) || 0;
        const usd = cur === 'USD' ? raw : raw * exchange.inr_to_usd;
        totalUsd += usd;
        const dt = new Date(inv.paid_at);
        if (isNaN(dt.getTime()))
            continue;
        let key = '';
        if (granularity === 'day') {
            key = dt.toISOString().slice(0, 10);
        }
        else if (granularity === 'week') {
            const day = dt.getUTCDay();
            const monday = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() - ((day + 6) % 7)));
            key = monday.toISOString().slice(0, 10);
        }
        else if (granularity === 'month') {
            key = dt.toISOString().slice(0, 7);
        }
        else {
            key = String(dt.getUTCFullYear());
        }
        if (bucketMap.has(key)) {
            bucketMap.set(key, (bucketMap.get(key) || 0) + usd);
        }
    }
    const series = orderedKeys.map(key => {
        const revUsd = Number((bucketMap.get(key) || 0).toFixed(2));
        const shareUsd = Number((revUsd * rate / 100).toFixed(2));
        return {
            label: granularity === 'week' ? `Wk ${key.slice(5)}` : key,
            revenue_usd: revUsd,
            revenue_inr: Number((revUsd * exchange.usd_to_inr).toFixed(2)),
            share_usd: shareUsd,
            share_inr: Number((shareUsd * exchange.usd_to_inr).toFixed(2)),
        };
    });
    const totalShareUsd = Number((totalUsd * rate / 100).toFixed(2));
    return res.json({
        success: true,
        data: {
            granularity,
            exchange,
            profile,
            pending_profile_request: pendingProfileRequest || null,
            profile_documents: profileDocuments,
            commission_requests: commissionRequests,
            kpis: {
                total_revenue_usd: Number(totalUsd.toFixed(2)),
                total_revenue_inr: Number((totalUsd * exchange.usd_to_inr).toFixed(2)),
                seller_share_usd: totalShareUsd,
                seller_share_inr: Number((totalShareUsd * exchange.usd_to_inr).toFixed(2)),
                commission_rate: rate,
                ...clientStats,
            },
            series,
        },
    });
}));
router.post('/profile-upgrade', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const companyName = clean(req.body?.company_name);
    const contactName = clean(req.body?.contact_name);
    const phone = clean(req.body?.phone);
    const country = clean(req.body?.country);
    const address = clean(req.body?.address);
    const taxId = clean(req.body?.tax_id);
    const accountType = ['INDIVIDUAL', 'ORGANIZATION'].includes(clean(req.body?.account_type).toUpperCase())
        ? clean(req.body?.account_type).toUpperCase()
        : 'ORGANIZATION';
    const notes = clean(req.body?.notes);
    if (!companyName || !contactName || !phone || !address || !taxId) {
        throw new OnboardingError(400, 'Company name, contact name, phone, address, and Tax ID are required.');
    }
    await propertyDb_1.default.transaction(async (transaction) => {
        await propertyDb_1.default.query(`UPDATE master_partner_profile_requests SET status = 'REJECTED', notes = COALESCE(notes, '') || ' (Superseded)' WHERE reseller_id = :resellerId AND status = 'PENDING'`, { replacements: { resellerId: partner.id }, transaction });
        await propertyDb_1.default.query(`INSERT INTO master_partner_profile_requests (id, reseller_id, company_name, contact_name, phone, country, address, tax_id, account_type, status, notes)
       VALUES (:id, :resellerId, :companyName, :contactName, :phone, :country, :address, :taxId, :accountType, 'PENDING', :notes)`, {
            replacements: {
                id: (0, crypto_2.randomUUID)(),
                resellerId: partner.id,
                companyName,
                contactName,
                phone,
                country: country || 'India',
                address,
                taxId,
                accountType,
                notes: notes || null,
            },
            transaction,
        });
    });
    return res.status(201).json({ success: true, message: 'Profile & Tax ID upgrade request submitted for Console approval.' });
}));
router.post('/commission-requests', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const requestedRate = Number(req.body?.requested_rate);
    const reason = clean(req.body?.reason);
    if (!Number.isFinite(requestedRate) || requestedRate <= 0 || requestedRate > 100) {
        throw new OnboardingError(400, 'Enter a valid requested share percentage between 0 and 100.');
    }
    if (!reason) {
        throw new OnboardingError(400, 'Please explain why you are requesting a higher revenue share.');
    }
    const [reseller] = await rows(`SELECT id, commission_rate FROM master_resellers WHERE id = :id LIMIT 1`, { id: partner.id });
    const currentRate = Number(reseller?.commission_rate ?? 0);
    if (requestedRate <= currentRate) {
        throw new OnboardingError(400, `Requested share (${requestedRate.toFixed(2)}%) must be higher than your current share (${currentRate.toFixed(2)}%).`);
    }
    await propertyDb_1.default.transaction(async (transaction) => {
        await propertyDb_1.default.query(`UPDATE master_partner_commission_requests
       SET status = 'REJECTED', admin_note = COALESCE(admin_note, '') || ' (Superseded by newer request)'
       WHERE reseller_id = :resellerId AND status = 'PENDING'`, { replacements: { resellerId: partner.id }, transaction });
        await propertyDb_1.default.query(`INSERT INTO master_partner_commission_requests (id, reseller_id, current_rate, requested_rate, reason, status)
       VALUES (:id, :resellerId, :currentRate, :requestedRate, :reason, 'PENDING')`, {
            replacements: {
                id: (0, crypto_2.randomUUID)(),
                resellerId: partner.id,
                currentRate,
                requestedRate: Number(requestedRate.toFixed(2)),
                reason,
            },
            transaction,
        });
    });
    return res.status(201).json({ success: true, message: 'Higher share request submitted to Famalth Console for review.' });
}));
router.get('/admin-analytics', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    await requireOwner(req);
    await purgeExpiredPartnerDocuments();
    const exchange = await (0, tenantBillingCurrency_1.getUsdToInrRate)();
    await propertyDb_1.default.query(`ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS tax_id VARCHAR(100)`).catch(() => { });
    await propertyDb_1.default.query(`ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS address TEXT`).catch(() => { });
    const resellers = await rows(`
    SELECT * FROM master_resellers ORDER BY company_name ASC`, {});
    const documents = await rows(`
    SELECT id, reseller_id, profile_request_id, document_type, file_name, mime_type, file_size,
           verification_status, verified_at, expires_at, created_at
    FROM master_partner_profile_documents
    ORDER BY created_at DESC`, {}).catch(() => []);
    const tenants = await rows(`
    SELECT id, reseller_id, client_code, legal_name, contact_email, contact_phone, country, status, custom_metadata, created_at
    FROM master_tenants WHERE reseller_id IS NOT NULL ORDER BY created_at DESC`, {}).catch(() => []);
    const invoices = await rows(`
    SELECT i.tenant_id, t.reseller_id, i.subtotal, t.custom_metadata, COALESCE(i.paid_at, i.created_at) AS paid_at
    FROM master_invoices i
    JOIN master_tenants t ON t.id = i.tenant_id
    WHERE t.reseller_id IS NOT NULL AND t.status = 'ACTIVE' AND i.status = 'PAID'`, {}).catch(() => []);
    const profileRequests = await rows(`
    SELECT pr.*, r.reseller_code, r.email AS seller_email, r.company_name AS current_company_name, r.tax_id AS current_tax_id, r.commission_rate
    FROM master_partner_profile_requests pr
    JOIN master_resellers r ON r.id = pr.reseller_id
    ORDER BY (pr.status = 'PENDING') DESC, pr.created_at DESC LIMIT 50`, {}).catch(() => []);
    const sellers = resellers.map((r) => {
        const rate = Number(r.commission_rate ?? 0);
        const sellerTenants = tenants.filter((t) => t.reseller_id === r.id);
        const sellerInvoices = invoices.filter((inv) => inv.reseller_id === r.id);
        let totalUsd = 0;
        const monthlyMap = new Map();
        const yearlyMap = new Map();
        for (const inv of sellerInvoices) {
            const cur = String(inv.custom_metadata?.currency || '').trim().toUpperCase();
            const raw = Number(inv.subtotal || 0) || 0;
            const usd = cur === 'USD' ? raw : raw * exchange.inr_to_usd;
            totalUsd += usd;
            const dt = new Date(inv.paid_at);
            if (!isNaN(dt.getTime())) {
                const mk = dt.toISOString().slice(0, 7);
                const yk = String(dt.getUTCFullYear());
                monthlyMap.set(mk, (monthlyMap.get(mk) || 0) + usd);
                yearlyMap.set(yk, (yearlyMap.get(yk) || 0) + usd);
            }
        }
        const shareUsd = Number((totalUsd * rate / 100).toFixed(2));
        return {
            ...r,
            commission_rate: rate,
            total_clients: sellerTenants.length,
            active_clients: sellerTenants.filter((t) => t.status === 'ACTIVE').length,
            inactive_clients: sellerTenants.filter((t) => t.status !== 'ACTIVE').length,
            total_revenue_usd: Number(totalUsd.toFixed(2)),
            total_revenue_inr: Number((totalUsd * exchange.usd_to_inr).toFixed(2)),
            seller_share_usd: shareUsd,
            seller_share_inr: Number((shareUsd * exchange.usd_to_inr).toFixed(2)),
            monthly_history: [...monthlyMap.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, rev]) => ({
                month,
                revenue_usd: Number(rev.toFixed(2)),
                revenue_inr: Number((rev * exchange.usd_to_inr).toFixed(2)),
                share_usd: Number((rev * rate / 100).toFixed(2)),
                share_inr: Number((rev * rate / 100 * exchange.usd_to_inr).toFixed(2)),
            })),
            yearly_history: [...yearlyMap.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([year, rev]) => ({
                year,
                revenue_usd: Number(rev.toFixed(2)),
                revenue_inr: Number((rev * exchange.usd_to_inr).toFixed(2)),
                share_usd: Number((rev * rate / 100).toFixed(2)),
                share_inr: Number((rev * rate / 100 * exchange.usd_to_inr).toFixed(2)),
            })),
            clients: sellerTenants,
            documents: documents.filter((d) => d.reseller_id === r.id),
        };
    });
    const enrichedRequests = profileRequests.map((pr) => ({
        ...pr,
        documents: documents.filter((d) => d.reseller_id === pr.reseller_id),
    }));
    const commissionRequests = await rows(`
    SELECT cr.*, r.company_name, r.reseller_code, r.email AS seller_email,
           (SELECT count(*)::int FROM master_tenants t WHERE t.reseller_id = r.id AND t.status = 'ACTIVE') AS active_clients
    FROM master_partner_commission_requests cr
    JOIN master_resellers r ON r.id = cr.reseller_id
    ORDER BY (cr.status = 'PENDING') DESC, cr.created_at DESC LIMIT 100`, {}).catch(() => []);
    const commissionStats = {
        total: commissionRequests.length,
        pending: commissionRequests.filter((c) => c.status === 'PENDING').length,
        approved: commissionRequests.filter((c) => c.status === 'APPROVED').length,
        rejected: commissionRequests.filter((c) => c.status === 'REJECTED').length,
    };
    return res.json({
        success: true,
        data: {
            exchange,
            sellers,
            profile_requests: enrichedRequests,
            commission_requests: commissionRequests,
            commission_request_stats: commissionStats,
        },
    });
}));
router.post('/admin-profile-requests/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    const id = clean(req.params.id);
    const approved = req.body?.approved;
    const commissionRate = req.body?.commissionRate;
    if (!uuid.test(id) || typeof approved !== 'boolean') {
        throw new OnboardingError(400, 'Select a valid profile request and decision.');
    }
    const emailInfo = await propertyDb_1.default.transaction(async (transaction) => {
        await requireOwner(req, transaction);
        const [request] = await rows(`SELECT * FROM master_partner_profile_requests WHERE id = :id FOR UPDATE`, { id }, transaction);
        if (!request || request.status !== 'PENDING') {
            throw new OnboardingError(409, 'Profile upgrade request was already reviewed.');
        }
        const [reseller] = await rows(`SELECT * FROM master_resellers WHERE id = :resellerId FOR UPDATE`, { resellerId: request.reseller_id }, transaction);
        if (!reseller)
            throw new OnboardingError(404, 'Partner record not found.');
        const nextRate = typeof commissionRate === 'number' && Number.isFinite(commissionRate) && commissionRate >= 0 && commissionRate <= 100
            ? commissionRate
            : Number(reseller.commission_rate ?? 15);
        if (approved) {
            await propertyDb_1.default.query(`UPDATE master_resellers
         SET company_name = COALESCE(NULLIF(:companyName, ''), company_name),
             contact_name = COALESCE(NULLIF(:contactName, ''), contact_name),
             phone = COALESCE(NULLIF(:phone, ''), phone),
             country = COALESCE(NULLIF(:country, ''), country),
             address = COALESCE(NULLIF(:address, ''), address),
             tax_id = COALESCE(NULLIF(:taxId, ''), tax_id),
             account_type = COALESCE(NULLIF(:accountType, ''), account_type),
             commission_rate = :rate,
             updated_at = now()
         WHERE id = :resellerId`, {
                replacements: {
                    resellerId: reseller.id,
                    companyName: request.company_name || '',
                    contactName: request.contact_name || '',
                    phone: request.phone || '',
                    country: request.country || '',
                    address: request.address || '',
                    taxId: request.tax_id || '',
                    accountType: request.account_type || '',
                    rate: nextRate,
                },
                transaction,
            });
        }
        await propertyDb_1.default.query(`UPDATE master_partner_profile_requests SET status = :status, reviewed_by = :reviewer, reviewed_at = now() WHERE id = :id`, { replacements: { id, status: approved ? 'APPROVED' : 'REJECTED', reviewer: req.masterStaff.staff_id }, transaction });
        await propertyDb_1.default.query(`UPDATE master_partner_profile_documents
       SET verification_status = :docStatus,
           verified_at = now(),
           expires_at = now() + INTERVAL '30 days'
       WHERE reseller_id = :resellerId AND verification_status = 'PENDING'`, {
            replacements: {
                resellerId: reseller.id,
                docStatus: approved ? 'VERIFIED' : 'REJECTED',
            },
            transaction,
        }).catch(() => { });
        return {
            email: reseller.email,
            companyName: request.company_name || reseller.company_name,
            contactName: request.contact_name || reseller.contact_name,
            resellerCode: reseller.reseller_code,
            commissionRate: nextRate,
            taxId: request.tax_id || reseller.tax_id,
            country: request.country || reseller.country,
        };
    });
    if (approved) {
        await sendPartnerAgreementEmail(emailInfo.email, emailInfo);
    }
    else {
        await payoutNotice(emailInfo.email, 'Famalth partner profile upgrade declined', 'Your recent profile/Tax ID upgrade request was declined. Please verify your details and resubmit.');
    }
    return res.json({ success: true });
}));
const ALLOWED_DOC_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg']);
router.get('/profile-documents', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    await purgeExpiredPartnerDocuments();
    const docs = await rows(`
    SELECT id, document_type, file_name, mime_type, file_size, verification_status, verified_at, expires_at, created_at
    FROM master_partner_profile_documents
    WHERE reseller_id = :resellerId
    ORDER BY created_at DESC`, { resellerId: partner.id });
    return res.json({ success: true, data: docs });
}));
router.post('/profile-documents', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    await purgeExpiredPartnerDocuments();
    const documentType = clean(req.body?.document_type || 'TAX_ID_PROOF').toUpperCase().slice(0, 60) || 'TAX_ID_PROOF';
    const fileName = clean(req.body?.file_name).slice(0, 255);
    const mimeType = clean(req.body?.mime_type).toLowerCase();
    const content = clean(req.body?.content);
    if (!fileName || !ALLOWED_DOC_MIME_TYPES.has(mimeType) || !content) {
        throw new OnboardingError(400, 'Upload a PDF, PNG, or JPEG document.');
    }
    const bytes = Buffer.from(content, 'base64');
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
        throw new OnboardingError(400, 'Document size must be between 1 byte and 5 MB.');
    }
    const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
    const docId = (0, crypto_2.randomUUID)();
    await propertyDb_1.default.query(`INSERT INTO master_partner_profile_documents
      (id, reseller_id, document_type, file_name, mime_type, file_size, content_bytes, verification_status)
     VALUES (:id, :resellerId, :documentType, :fileName, :mimeType, :fileSize, :contentBytes, 'PENDING')`, {
        replacements: {
            id: docId,
            resellerId: partner.id,
            documentType,
            fileName,
            mimeType: normalizedMime,
            fileSize: bytes.length,
            contentBytes: bytes,
        },
    });
    return res.status(201).json({
        success: true,
        data: { id: docId, document_type: documentType, file_name: fileName, mime_type: normalizedMime, file_size: bytes.length, verification_status: 'PENDING' },
        message: 'Document uploaded. Documents are automatically deleted 30 days after verification.',
    });
}));
router.get('/profile-documents/:docId', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const docId = clean(req.params.docId);
    if (!uuid.test(docId))
        throw new OnboardingError(400, 'Invalid document ID.');
    await purgeExpiredPartnerDocuments();
    const [doc] = await rows(`
    SELECT id, document_type, file_name, mime_type, file_size, content_bytes, verification_status, verified_at, expires_at, created_at
    FROM master_partner_profile_documents
    WHERE id = :docId AND reseller_id = :resellerId LIMIT 1`, { docId, resellerId: partner.id });
    if (!doc)
        throw new OnboardingError(404, 'Document not found or expired.');
    return res.set('Cache-Control', 'no-store').json({
        success: true,
        data: {
            id: doc.id,
            document_type: doc.document_type,
            file_name: doc.file_name,
            mime_type: doc.mime_type,
            file_size: doc.file_size,
            verification_status: doc.verification_status,
            verified_at: doc.verified_at,
            expires_at: doc.expires_at,
            created_at: doc.created_at,
            content_base64: Buffer.isBuffer(doc.content_bytes) ? doc.content_bytes.toString('base64') : Buffer.from(doc.content_bytes).toString('base64'),
        },
    });
}));
router.delete('/profile-documents/:docId', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const docId = clean(req.params.docId);
    if (!uuid.test(docId))
        throw new OnboardingError(400, 'Invalid document ID.');
    const [, meta] = await propertyDb_1.default.query(`DELETE FROM master_partner_profile_documents WHERE id = :docId AND reseller_id = :resellerId`, { replacements: { docId, resellerId: partner.id } });
    if (!meta?.rowCount)
        throw new OnboardingError(404, 'Document not found.');
    return res.json({ success: true, message: 'Document deleted.' });
}));
router.get('/admin-profile-documents/:docId', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    await requireOwner(req);
    const docId = clean(req.params.docId);
    if (!uuid.test(docId))
        throw new OnboardingError(400, 'Invalid document ID.');
    await purgeExpiredPartnerDocuments();
    const [doc] = await rows(`
    SELECT d.id, d.reseller_id, d.document_type, d.file_name, d.mime_type, d.file_size, d.content_bytes,
           d.verification_status, d.verified_at, d.expires_at, d.created_at,
           r.company_name, r.reseller_code
    FROM master_partner_profile_documents d
    JOIN master_resellers r ON r.id = d.reseller_id
    WHERE d.id = :docId LIMIT 1`, { docId });
    if (!doc)
        throw new OnboardingError(404, 'Document not found or expired.');
    return res.set('Cache-Control', 'no-store').json({
        success: true,
        data: {
            id: doc.id,
            reseller_id: doc.reseller_id,
            company_name: doc.company_name,
            reseller_code: doc.reseller_code,
            document_type: doc.document_type,
            file_name: doc.file_name,
            mime_type: doc.mime_type,
            file_size: doc.file_size,
            verification_status: doc.verification_status,
            verified_at: doc.verified_at,
            expires_at: doc.expires_at,
            created_at: doc.created_at,
            content_base64: Buffer.isBuffer(doc.content_bytes) ? doc.content_bytes.toString('base64') : Buffer.from(doc.content_bytes).toString('base64'),
        },
    });
}));
router.delete('/admin-profile-documents/:docId', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    await requireOwner(req);
    const docId = clean(req.params.docId);
    if (!uuid.test(docId))
        throw new OnboardingError(400, 'Invalid document ID.');
    const [, meta] = await propertyDb_1.default.query(`DELETE FROM master_partner_profile_documents WHERE id = :docId`, { replacements: { docId } });
    if (!meta?.rowCount)
        throw new OnboardingError(404, 'Document not found.');
    return res.json({ success: true, message: 'Document deleted from console.' });
}));
router.post('/admin-commission-requests/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    const id = clean(req.params.id);
    const approved = req.body?.approved;
    const approvedRateInput = req.body?.approvedRate;
    const adminNote = clean(req.body?.adminNote);
    if (!uuid.test(id) || typeof approved !== 'boolean') {
        throw new OnboardingError(400, 'Select a valid commission share request and decision.');
    }
    const notice = await propertyDb_1.default.transaction(async (transaction) => {
        await requireOwner(req, transaction);
        const [request] = await rows(`SELECT * FROM master_partner_commission_requests WHERE id = :id FOR UPDATE`, { id }, transaction);
        if (!request || request.status !== 'PENDING') {
            throw new OnboardingError(409, 'Commission share request was already reviewed.');
        }
        const [reseller] = await rows(`SELECT id, email, company_name, contact_name, reseller_code, tax_id, country FROM master_resellers WHERE id = :resellerId FOR UPDATE`, { resellerId: request.reseller_id }, transaction);
        if (!reseller)
            throw new OnboardingError(404, 'Partner record not found.');
        const finalRate = typeof approvedRateInput === 'number' && Number.isFinite(approvedRateInput) && approvedRateInput > 0 && approvedRateInput <= 100
            ? Number(approvedRateInput.toFixed(2))
            : Number(request.requested_rate);
        if (approved) {
            await propertyDb_1.default.query(`UPDATE master_resellers SET commission_rate = :rate, updated_at = now() WHERE id = :resellerId`, { replacements: { resellerId: reseller.id, rate: finalRate }, transaction });
        }
        await propertyDb_1.default.query(`UPDATE master_partner_commission_requests
       SET status = :status,
           approved_rate = :approvedRate,
           admin_note = :adminNote,
           reviewed_by = :reviewer,
           reviewed_at = now()
       WHERE id = :id`, {
            replacements: {
                id,
                status: approved ? 'APPROVED' : 'REJECTED',
                approvedRate: approved ? finalRate : null,
                adminNote: adminNote || null,
                reviewer: req.masterStaff.staff_id,
            },
            transaction,
        });
        return {
            email: reseller.email,
            companyName: reseller.company_name,
            contactName: reseller.contact_name,
            resellerCode: reseller.reseller_code,
            taxId: reseller.tax_id,
            country: reseller.country,
            finalRate,
            requestedRate: Number(request.requested_rate),
        };
    });
    if (approved) {
        await sendPartnerAgreementEmail(notice.email, {
            companyName: notice.companyName,
            contactName: notice.contactName,
            resellerCode: notice.resellerCode,
            commissionRate: notice.finalRate,
            taxId: notice.taxId,
            country: notice.country,
        });
    }
    else {
        await payoutNotice(notice.email, 'Famalth partner revenue share request update', `Your request to increase your revenue share to ${notice.requestedRate.toFixed(2)}% was rejected.${adminNote ? ` Reason: ${adminNote}` : ''}`);
    }
    return res.json({ success: true });
}));
router.get('/payout-profile', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const [accounts, pendingPayouts, history] = await Promise.all([
        rows(`SELECT id, bank_name, account_last_four, status, submitted_at FROM master_partner_bank_accounts
          WHERE reseller_id = :id AND status <> 'REPLACED' ORDER BY submitted_at DESC LIMIT 20`, { id: partner.id }),
        rows(`SELECT t.client_code, t.legal_name, i.invoice_number,
            to_char(COALESCE(i.paid_at, i.created_at) AT TIME ZONE 'UTC', 'YYYY-MM') AS billing_month,
            i.subtotal AS pre_tax_revenue,
            round(i.subtotal * r.commission_rate / 100, 2) AS share_amount,
            CASE WHEN upper(trim(t.custom_metadata->>'currency')) ~ '^[A-Z]{3}$'
                 THEN upper(trim(t.custom_metadata->>'currency')) ELSE 'INR' END AS currency,
            'PENDING_CONSOLE_REVIEW' AS payout_status
          FROM master_invoices i
          JOIN master_tenants t ON t.id = i.tenant_id
          JOIN master_resellers r ON r.id = t.reseller_id
          LEFT JOIN master_partner_payouts p ON p.invoice_id = i.id
          WHERE t.reseller_id = :id AND t.status = 'ACTIVE' AND i.status = 'PAID' AND p.id IS NULL
          ORDER BY COALESCE(i.paid_at, i.created_at) DESC`, { id: partner.id }),
        rows(`SELECT client_code, billing_month, pre_tax_revenue, amount, currency, transfer_reference, paid_at
          FROM master_partner_payouts WHERE reseller_id = :id ORDER BY paid_at DESC`, { id: partner.id }),
    ]);
    return res.set('Cache-Control', 'no-store').json({
        success: true,
        data: { accounts, pending_payouts: pendingPayouts, history },
    });
}));
router.get('/payout-profile/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const id = clean(req.params.id);
    if (!uuid.test(id))
        throw new OnboardingError(400, 'Invalid bank account ID.');
    const [account] = await rows(`SELECT id, bank_name, status, encrypted_details FROM master_partner_bank_accounts
     WHERE id = :id AND reseller_id = :resellerId AND status <> 'REPLACED' LIMIT 1`, { id, resellerId: partner.id });
    if (!account)
        throw new OnboardingError(404, 'Bank account not found.');
    const [ivHex, tagHex, bodyHex] = account.encrypted_details.split(':');
    const decipher = (0, crypto_1.createDecipheriv)('aes-256-gcm', payoutKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const raw = Buffer.concat([decipher.update(Buffer.from(bodyHex, 'hex')), decipher.final()]).toString('utf8');
    const details = JSON.parse(raw);
    return res.set('Cache-Control', 'no-store').json({
        success: true,
        data: {
            id: account.id,
            bank: account.bank_name,
            status: account.status,
            holder: details.holder || '',
            account: details.account || '',
            routing: details.routing || '',
            address: details.address || '',
        },
    });
}));
router.post('/payout-profile', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const holder = clean(req.body?.holder);
    const bank = clean(req.body?.bank);
    const account = clean(req.body?.account).replace(/ /g, '');
    const routing = clean(req.body?.routing);
    const address = clean(req.body?.address);
    if (!holder || holder.length > 150 || !bank || bank.length > 120 ||
        !address || address.length > 500 ||
        !/^[A-Z0-9-]{4,40}$/i.test(account) || !/^[A-Z0-9 -]{3,40}$/i.test(routing)) {
        throw new OnboardingError(400, 'Enter the account holder, bank, account number or IBAN, routing code, and address.');
    }
    const iv = (0, crypto_1.randomBytes)(12);
    const cipher = (0, crypto_1.createCipheriv)('aes-256-gcm', payoutKey(), iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify({ holder, account, routing, address })), cipher.final()]);
    const details = [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('hex')).join(':');
    const accountId = (0, crypto_2.randomUUID)();
    await propertyDb_1.default.transaction(async (transaction) => {
        await rows('SELECT id FROM master_resellers WHERE id = :id FOR UPDATE', { id: partner.id }, transaction);
        await propertyDb_1.default.query(`UPDATE master_partner_bank_accounts SET status = 'REPLACED'
      WHERE reseller_id = :reseller AND status = 'PENDING'`, { replacements: { reseller: partner.id }, transaction });
        await propertyDb_1.default.query(`INSERT INTO master_partner_bank_accounts
      (id, reseller_id, bank_name, account_last_four, encrypted_details)
      VALUES (:id, :reseller, :bank, :lastFour, :details)`, {
            replacements: { id: accountId, reseller: partner.id, bank, lastFour: account.slice(-4), details }, transaction,
        });
    });
    return res.status(201).json({
        success: true,
        data: { id: accountId, bank_name: bank, account_last_four: account.slice(-4), status: 'PENDING' },
    });
}));
router.get('/payout-admin', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    await requireOwner(req);
    const [profiles, accounts, due, history] = await Promise.all([
        rows(`SELECT r.id, r.reseller_code, r.company_name, r.email, r.commission_rate,
      (SELECT count(*)::int FROM master_tenants t WHERE t.reseller_id = r.id AND t.status = 'ACTIVE') AS active_clients
      FROM master_resellers r WHERE r.kyc_status = 'APPROVED' ORDER BY r.company_name`, {}),
        rows(`SELECT id, reseller_id, bank_name, account_last_four, status FROM master_partner_bank_accounts
       WHERE status IN ('PENDING','APPROVED') ORDER BY submitted_at DESC`, {}),
        rows(`SELECT i.id, r.id AS reseller_id, t.client_code, t.legal_name, i.subtotal, i.status AS client_status,
       i.invoice_number, to_char(COALESCE(i.paid_at,i.created_at) AT TIME ZONE 'UTC','YYYY-MM') AS billing_month,
       CASE WHEN t.status = 'ACTIVE' THEN round(i.subtotal * r.commission_rate / 100, 2) ELSE 0 END AS share,
       CASE WHEN upper(trim(t.custom_metadata->>'currency')) ~ '^[A-Z]{3}$'
            THEN upper(trim(t.custom_metadata->>'currency')) ELSE 'INR' END AS currency
       FROM master_invoices i JOIN master_tenants t ON t.id = i.tenant_id
       JOIN master_resellers r ON r.id = t.reseller_id
       LEFT JOIN master_partner_payouts p ON p.invoice_id = i.id
       WHERE p.id IS NULL AND i.status IN ('PAID','PENDING','UNPAID','OVERDUE','ISSUED')
       ORDER BY i.created_at DESC`, {}),
        rows(`SELECT p.*, r.company_name FROM master_partner_payouts p
       JOIN master_resellers r ON r.id = p.reseller_id ORDER BY p.paid_at DESC`, {}),
    ]);
    return res.set('Cache-Control', 'no-store').json({ success: true, data: { profiles, accounts, due, history } });
}));
router.get('/payout-admin/bank/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    await requireOwner(req);
    const id = clean(req.params.id);
    if (!uuid.test(id))
        throw new OnboardingError(400, 'Invalid bank account.');
    const [account] = await rows(`SELECT encrypted_details FROM master_partner_bank_accounts
    WHERE id = :id AND status IN ('PENDING','APPROVED')`, { id });
    if (!account)
        throw new OnboardingError(404, 'Bank account unavailable.');
    const [iv, tag, content] = account.encrypted_details.split(':').map(value => Buffer.from(value, 'hex'));
    const decipher = (0, crypto_1.createDecipheriv)('aes-256-gcm', payoutKey(), iv);
    decipher.setAuthTag(tag);
    const data = JSON.parse(Buffer.concat([decipher.update(content), decipher.final()]).toString());
    return res.set('Cache-Control', 'no-store').json({ success: true, data });
}));
router.post('/payout-admin/bank/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    const id = clean(req.params.id);
    const approved = req.body?.approved;
    if (!uuid.test(id) || typeof approved !== 'boolean')
        throw new OnboardingError(400, 'Select a bank account and decision.');
    const email = await propertyDb_1.default.transaction(async (transaction) => {
        await requireOwner(req, transaction);
        const [account] = await rows(`
      SELECT b.reseller_id, r.email FROM master_partner_bank_accounts b
      JOIN master_resellers r ON r.id = b.reseller_id WHERE b.id = :id FOR UPDATE OF r`, { id }, transaction);
        if (!account)
            throw new OnboardingError(404, 'Bank account unavailable.');
        const [pending] = await rows(`SELECT id FROM master_partner_bank_accounts
      WHERE id = :id AND status = 'PENDING' FOR UPDATE`, { id }, transaction);
        if (!pending)
            throw new OnboardingError(409, 'Bank account was already reviewed.');
        if (approved)
            await propertyDb_1.default.query(`UPDATE master_partner_bank_accounts SET status = 'REPLACED'
      WHERE reseller_id = :reseller AND status = 'APPROVED'`, { replacements: { reseller: account.reseller_id }, transaction });
        await propertyDb_1.default.query(`UPDATE master_partner_bank_accounts
      SET status = :status, reviewed_by = :staff, reviewed_at = now() WHERE id = :id`, {
            replacements: { id, staff: req.masterStaff.staff_id, status: approved ? 'APPROVED' : 'REJECTED' }, transaction,
        });
        return account.email;
    });
    await payoutNotice(email, 'Famalth partner bank account reviewed', approved ? 'Your payout bank account was approved.' : 'Your payout bank account was declined. You can submit updated details.');
    return res.json({ success: true });
}));
router.post('/payout-admin/pay/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    const id = clean(req.params.id);
    const reference = clean(req.body?.reference);
    const expectedBank = clean(req.body?.bankId);
    if (!uuid.test(id) || !uuid.test(expectedBank) || !reference || reference.length > 120) {
        throw new OnboardingError(400, 'An invoice, approved bank account and transfer reference are required.');
    }
    const email = await propertyDb_1.default.transaction(async (transaction) => {
        await requireOwner(req, transaction);
        const [invoice] = await rows(`SELECT r.id AS reseller_id, r.email, t.client_code, t.custom_metadata,
      to_char(COALESCE(i.paid_at,i.created_at) AT TIME ZONE 'UTC','YYYY-MM') AS billing_month,
      i.subtotal, r.commission_rate, round(i.subtotal * r.commission_rate / 100, 2) AS amount
      FROM master_invoices i JOIN master_tenants t ON t.id = i.tenant_id
      JOIN master_resellers r ON r.id = t.reseller_id
      WHERE i.id = :id AND i.status = 'PAID' AND t.status = 'ACTIVE' AND r.is_active AND r.kyc_status = 'APPROVED'
      FOR UPDATE OF i, t, r`, { id }, transaction);
        if (!invoice || Number(invoice.amount) <= 0)
            throw new OnboardingError(409, 'No payable commission for this invoice.');
        const [bank] = await rows(`SELECT id FROM master_partner_bank_accounts
      WHERE id = :bank AND reseller_id = :reseller AND status = 'APPROVED' FOR SHARE`, { bank: expectedBank, reseller: invoice.reseller_id }, transaction);
        if (!bank)
            throw new OnboardingError(409, 'The selected bank account is no longer approved.');
        const { source } = (0, tenantBillingCurrency_1.tenantBillingCurrency)(invoice);
        if (req.body?.currency !== source || Number(req.body?.amount) !== Number(invoice.amount)) {
            throw new OnboardingError(409, 'The payout amount changed. Refresh and reconcile the transfer before recording it.');
        }
        const [saved] = await rows(`INSERT INTO master_partner_payouts
      (id, invoice_id, reseller_id, bank_account_id, client_code, billing_month, pre_tax_revenue,
       commission_rate, amount, currency, transfer_reference, paid_by)
      VALUES (:payout, :id, :reseller, :bank, :code, :month, :subtotal,
              :rate, :amount, :currency, :reference, :staff)
      ON CONFLICT (invoice_id) DO NOTHING RETURNING id`, {
            subtotal: invoice.subtotal, amount: invoice.amount, payout: (0, crypto_2.randomUUID)(), id, reseller: invoice.reseller_id, bank: expectedBank,
            code: invoice.client_code, month: invoice.billing_month, rate: invoice.commission_rate,
            currency: source, reference, staff: req.masterStaff.staff_id,
        }, transaction);
        if (!saved)
            throw new OnboardingError(409, 'A payout already exists for this invoice.');
        return invoice.email;
    });
    await payoutNotice(email, 'Famalth partner payout recorded', 'Famalth recorded a payment to your approved bank account.');
    return res.status(201).json({ success: true });
}));
router.get('/review', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    await requireOwner(req);
    const rejected = req.query.view === 'rejected';
    const data = await rows(`
    SELECT id, account_type, full_name, organization_name, tax_id, email, phone, country, status, kyc_reference, rejected_at,
      (SELECT r.reseller_code FROM master_resellers r
       WHERE r.reseller_code = 'FM-' || upper(replace(master_partner_applications.id::text, '-', '')) LIMIT 1) AS reseller_code,
      (SELECT r.commission_rate FROM master_resellers r
       WHERE r.reseller_code = 'FM-' || upper(replace(master_partner_applications.id::text, '-', '')) LIMIT 1) AS commission_rate
    FROM master_partner_applications
    WHERE (:rejected = 1 AND (rejected_at IS NOT NULL OR status = 'REJECTED')) OR
          ( :rejected = 0 AND status IN ('PENDING_ACCESS_APPROVAL', 'KYC_REQUIRED', 'PENDING_KYC_APPROVAL', 'ACTIVE_RESELLER'))
    ORDER BY CASE WHEN :rejected = 1 THEN rejected_at END DESC NULLS LAST,
             (status = 'ACTIVE_RESELLER'), verified_at DESC, id ASC`, { rejected: rejected ? 1 : 0 });
    return res.json({ success: true, data });
}));
router.post('/review/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    const id = clean(req.params.id);
    const action = clean(req.body?.action);
    if (!uuid.test(id) || !['approve_access', 'approve_kyc', 'reject', 'reopen', 'set_commission'].includes(action)) {
        throw new OnboardingError(400, 'Invalid application or review action.');
    }
    const rate = req.body?.commissionRate;
    if (['approve_kyc', 'set_commission'].includes(action) &&
        (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 100 ||
            Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-8)) {
        throw new OnboardingError(400, 'Enter a commission from 0 to 100 percent with up to two decimal places.');
    }
    if (action === 'set_commission') {
        const partnerDetails = await propertyDb_1.default.transaction(async (transaction) => {
            await requireOwner(req, transaction);
            const updated = await rows(`
        UPDATE master_resellers r SET commission_rate = :rate
        FROM master_partner_applications a
        WHERE a.id = :id AND a.status = 'ACTIVE_RESELLER'
          AND r.reseller_code = 'FM-' || upper(replace(a.id::text, '-', ''))
        RETURNING r.id, r.email, r.company_name, r.contact_name, r.reseller_code, r.tax_id, r.country`, { id, rate }, transaction);
            if (!updated.length)
                throw new OnboardingError(404, 'Active partner not found.');
            return updated[0];
        });
        await sendPartnerAgreementEmail(partnerDetails.email, {
            companyName: partnerDetails.company_name,
            contactName: partnerDetails.contact_name,
            resellerCode: partnerDetails.reseller_code,
            commissionRate: rate,
            taxId: partnerDetails.tax_id,
            country: partnerDetails.country,
        });
        return res.json({ success: true, data: { commissionRate: rate } });
    }
    const { status, email, reference } = await propertyDb_1.default.transaction(async (transaction) => {
        await requireOwner(req, transaction);
        const [application] = await rows('SELECT * FROM master_partner_applications WHERE id = :id FOR UPDATE', { id }, transaction);
        if (action === 'reopen') {
            if (application?.status !== 'REJECTED' || !application.password_hash) {
                throw new OnboardingError(409, 'Only rejected, email-verified applications can be reopened.');
            }
            const reference = `KYC-${(0, crypto_2.randomUUID)().toUpperCase()}`;
            await propertyDb_1.default.query(`
        UPDATE master_partner_applications
        SET status = 'PENDING_KYC_APPROVAL', kyc_reference = :reference,
            reviewed_at = now(), reviewed_by = :reviewer
        WHERE id = :id`, {
                replacements: { id, reference, reviewer: req.masterStaff.staff_id }, transaction,
            });
            return { status: 'PENDING_KYC_APPROVAL', email: application.email, reference };
        }
        if (!application || !['PENDING_ACCESS_APPROVAL', 'KYC_REQUIRED', 'PENDING_KYC_APPROVAL'].includes(application.status)) {
            throw new OnboardingError(409, 'This application has already been decided or is unavailable.');
        }
        let next = 'REJECTED';
        let reference;
        if (action === 'approve_access') {
            if (application.status !== 'PENDING_ACCESS_APPROVAL')
                throw new OnboardingError(409, 'Access has already been reviewed.');
            next = 'PENDING_KYC_APPROVAL';
            reference = `KYC-${(0, crypto_2.randomUUID)().toUpperCase()}`;
        }
        if (action === 'approve_kyc') {
            if (application.status !== 'PENDING_KYC_APPROVAL' || !application.kyc_reference || !application.password_hash) {
                throw new OnboardingError(409, 'A submitted KYC verification reference is required.');
            }
            const [collision] = await rows(`
        SELECT id FROM master_staff_users WHERE lower(email) = :email OR lower(username) = :email
        UNION ALL SELECT id FROM master_resellers WHERE lower(email) = :email LIMIT 1`, { email: application.email }, transaction);
            if (collision)
                throw new OnboardingError(409, 'An operator or reseller account already uses this email.');
            const reseller = await MasterReseller.create({
                reseller_code: 'FM-' + id.replaceAll('-', '').toUpperCase(),
                company_name: application.organization_name || application.full_name,
                contact_name: application.full_name,
                email: application.email,
                phone: application.phone,
                is_active: true,
                commission_rate: rate,
            }, { transaction });
            await propertyDb_1.default.query("UPDATE master_resellers SET kyc_status = 'APPROVED', account_type = :accountType, country = :country, address = :address, tax_id = :taxId WHERE id = :id", {
                replacements: { id: reseller.id, accountType: application.account_type, country: application.country, address: application.address || null, taxId: application.tax_id || null }, transaction,
            });
            await MasterStaffUser.create({
                username: 'partner-' + id.replaceAll('-', ''),
                email: application.email,
                password_hash: application.password_hash,
                full_name: application.full_name,
                phone: application.phone,
                role: 'RESELLER_ADMIN',
                reseller_id: reseller.id,
                permissions: [controlPlaneAuth_middleware_1.partnerWorkspacePermission],
                is_active: true,
            }, { transaction });
            next = 'ACTIVE_RESELLER';
        }
        await propertyDb_1.default.query(`
      UPDATE master_partner_applications SET status = :next, kyc_reference = COALESCE(:reference, kyc_reference), reviewed_by = :reviewer,
             reviewed_at = now(),
             rejected_at = CASE WHEN :next = 'REJECTED' THEN now() ELSE rejected_at END
      WHERE id = :id`, {
            replacements: { id, next, reference: reference ?? null, reviewer: req.masterStaff.staff_id }, transaction,
        });
        return { status: next, email: application.email, reference: reference ?? application.kyc_reference ?? undefined };
    });
    const emailSent = await notifyPartner(email, action === 'reopen' ? 'REOPENED' : status, reference);
    if (action === 'approve_kyc' && status === 'ACTIVE_RESELLER') {
        const [approvedReseller] = await rows(`SELECT company_name, contact_name, reseller_code, commission_rate, tax_id, country FROM master_resellers WHERE lower(email) = lower(:email) LIMIT 1`, { email }).catch(() => []);
        if (approvedReseller) {
            await sendPartnerAgreementEmail(email, {
                companyName: approvedReseller.company_name,
                contactName: approvedReseller.contact_name,
                resellerCode: approvedReseller.reseller_code,
                commissionRate: Number(approvedReseller.commission_rate ?? rate ?? 15),
                taxId: approvedReseller.tax_id,
                country: approvedReseller.country,
            });
        }
    }
    return res.json({ success: true, data: { status, emailSent } });
}));
exports.default = router;
