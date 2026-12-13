"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = require("crypto");
const tenantBillingCurrency_1 = require("../services/tenantBillingCurrency");
const tenantBillingCurrency_2 = require("../services/tenantBillingCurrency");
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
            console.error('Partner onboarding request failed:', error instanceof Error ? error.name : 'UnknownError');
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
    const country = (0, outletCountry_1.normalizeOutletCountry)(countryInput);
    if (countryInput != null && (typeof countryInput !== 'string' || countryInput.trim() !== '') && !country) {
        throw new OnboardingError(400, 'Enter a valid country.');
    }
    if (!['INDIVIDUAL', 'ORGANIZATION'].includes(accountType) ||
        !fullName || fullName.length > 150 || organizationName.length > 255 ||
        (accountType === 'ORGANIZATION' && !organizationName) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150 ||
        !/^[+\d(). -]{7,30}$/.test(phone) || phone.replace(/\D/g, '').length < 7) {
        throw new OnboardingError(400, 'Enter your name, email, phone and partner account details.');
    }
    const id = (0, crypto_2.randomUUID)();
    const code = String((0, crypto_2.randomInt)(0, 1_000_000)).padStart(6, '0');
    const otpHash = await bcryptjs_1.default.hash(code, 10);
    const created = await rows(`
    INSERT INTO master_partner_applications
      (id, account_type, full_name, organization_name, tax_id, email, phone, country, otp_hash, otp_expires_at)
    SELECT :id, :accountType, :fullName, NULLIF(:organizationName, ''), NULLIF(:taxId, ''), :email, :phone, :country,
           :otpHash, now() + interval '10 minutes'
    WHERE NOT EXISTS (SELECT 1 FROM master_staff_users WHERE lower(email) = :email OR lower(username) = :email)
      AND NOT EXISTS (SELECT 1 FROM master_resellers WHERE lower(email) = :email)
    ON CONFLICT (email) DO UPDATE SET
      id = EXCLUDED.id, account_type = EXCLUDED.account_type, full_name = EXCLUDED.full_name,
      organization_name = EXCLUDED.organization_name, tax_id = EXCLUDED.tax_id, phone = EXCLUDED.phone, country = EXCLUDED.country,
      otp_hash = EXCLUDED.otp_hash, otp_expires_at = EXCLUDED.otp_expires_at, otp_attempts = 0
    WHERE master_partner_applications.status = 'PENDING_EMAIL' AND master_partner_applications.otp_expires_at <= now()
    RETURNING id`, {
        id, accountType, fullName, organizationName: accountType === 'ORGANIZATION' ? organizationName : '',
        email, phone, country: country ?? '', otpHash, taxId,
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
    SELECT t.id, t.legal_name, t.client_code, t.status, t.custom_metadata, r.commission_rate,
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
        'name', o.outlet_name, 'code', o.outlet_code, 'country', o.country,
        'active', o.is_active AND NOT o.is_kill_switched
      ) ORDER BY o.outlet_name, o.outlet_code)
      FROM master_outlets o WHERE o.tenant_id = t.id), '[]'::json) AS outlets
    FROM master_tenants t
      JOIN master_resellers r ON r.id = t.reseller_id AND r.is_active AND r.kyc_status = 'APPROVED'
      JOIN master_staff_users s ON s.reseller_id = r.id AND s.id = :staffId AND s.is_active
        AND s.role = 'RESELLER_ADMIN'
    WHERE t.reseller_id = :resellerId
    ORDER BY t.legal_name, t.id`, { staffId: staff.staff_id, resellerId: staff.reseller_id });
    const clients = await Promise.all(data.map(async ({ custom_metadata, paid_subtotal, monthly, commission_rate, ...client }) => {
        const billing = await (0, tenantBillingCurrency_2.getTenantBillingAmounts)({ custom_metadata });
        const revenue = Number(paid_subtotal);
        const rate = Number(commission_rate ?? 0);
        return {
            ...client,
            paid_revenue: billing.format(revenue),
            seller_share: billing.format(revenue * rate / 100),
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
    const secret = process.env.PARTNER_BANK_ENCRYPTION_SECRET || process.env.ENCRYPTION_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32) {
        throw new OnboardingError(503, 'Bank details require a server encryption secret of at least 32 bytes.');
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
router.get('/payout-profile', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const [accounts, history] = await Promise.all([
        rows(`SELECT bank_name, account_last_four, status, submitted_at FROM master_partner_bank_accounts
          WHERE reseller_id = :id AND status <> 'REPLACED' ORDER BY submitted_at DESC LIMIT 20`, { id: partner.id }),
        rows(`SELECT client_code, billing_month, pre_tax_revenue, amount, currency, transfer_reference, paid_at
          FROM master_partner_payouts WHERE reseller_id = :id ORDER BY paid_at DESC`, { id: partner.id }),
    ]);
    return res.set('Cache-Control', 'no-store').json({ success: true, data: { accounts, history } });
}));
router.post('/payout-profile', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']), handle(async (req, res) => {
    const partner = await currentPartner(req);
    const holder = clean(req.body?.holder);
    const bank = clean(req.body?.bank);
    const account = clean(req.body?.account).replace(/ /g, '');
    const routing = clean(req.body?.routing);
    if (!holder || holder.length > 150 || !bank || bank.length > 120 ||
        !/^[A-Z0-9-]{4,40}$/i.test(account) || !/^[A-Z0-9 -]{3,40}$/i.test(routing)) {
        throw new OnboardingError(400, 'Enter the account holder, bank, account number or IBAN, and routing code.');
    }
    const iv = (0, crypto_1.randomBytes)(12);
    const cipher = (0, crypto_1.createCipheriv)('aes-256-gcm', payoutKey(), iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify({ holder, account, routing })), cipher.final()]);
    const details = [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('hex')).join(':');
    await propertyDb_1.default.transaction(async (transaction) => {
        await rows('SELECT id FROM master_resellers WHERE id = :id FOR UPDATE', { id: partner.id }, transaction);
        await propertyDb_1.default.query(`UPDATE master_partner_bank_accounts SET status = 'REPLACED'
      WHERE reseller_id = :reseller AND status = 'PENDING'`, { replacements: { reseller: partner.id }, transaction });
        await propertyDb_1.default.query(`INSERT INTO master_partner_bank_accounts
      (id, reseller_id, bank_name, account_last_four, encrypted_details)
      VALUES (:id, :reseller, :bank, :lastFour, :details)`, {
            replacements: { id: (0, crypto_2.randomUUID)(), reseller: partner.id, bank, lastFour: account.slice(-4), details }, transaction,
        });
    });
    return res.status(201).json({ success: true });
}));
router.get('/payout-admin', controlPlaneAuth_middleware_1.requireControlPlaneAuth, rootOnly, handle(async (req, res) => {
    await requireOwner(req);
    const [profiles, accounts, due, history] = await Promise.all([
        rows(`SELECT r.id, r.company_name, r.email, r.commission_rate,
      (SELECT count(*)::int FROM master_tenants t WHERE t.reseller_id = r.id AND t.status = 'ACTIVE') AS active_clients
      FROM master_resellers r WHERE r.kyc_status = 'APPROVED' ORDER BY r.company_name`, {}),
        rows(`SELECT id, reseller_id, bank_name, account_last_four, status FROM master_partner_bank_accounts
       WHERE status IN ('PENDING','APPROVED') ORDER BY submitted_at DESC`, {}),
        rows(`SELECT i.id, r.id AS reseller_id, t.client_code, t.legal_name, i.subtotal, i.status AS client_status,
       i.invoice_number, to_char(COALESCE(i.paid_at,i.created_at) AT TIME ZONE 'UTC','YYYY-MM') AS billing_month,
       round(i.subtotal * r.commission_rate / 100, 2) AS share,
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
      WHERE i.id = :id AND i.status = 'PAID' AND r.is_active AND r.kyc_status = 'APPROVED'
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
      (SELECT r.commission_rate FROM master_resellers r
       WHERE r.reseller_code = 'FM-' || upper(replace(master_partner_applications.id::text, '-', ''))) AS commission_rate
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
        await propertyDb_1.default.transaction(async (transaction) => {
            await requireOwner(req, transaction);
            const updated = await rows(`
        UPDATE master_resellers r SET commission_rate = :rate
        FROM master_partner_applications a
        WHERE a.id = :id AND a.status = 'ACTIVE_RESELLER'
          AND r.reseller_code = 'FM-' || upper(replace(a.id::text, '-', ''))
        RETURNING r.id`, { id, rate }, transaction);
            if (!updated.length)
                throw new OnboardingError(404, 'Active partner not found.');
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
            await propertyDb_1.default.query("UPDATE master_resellers SET kyc_status = 'APPROVED', account_type = :accountType, country = :country WHERE id = :id", {
                replacements: { id: reseller.id, accountType: application.account_type, country: application.country }, transaction,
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
    return res.json({ success: true, data: { status, emailSent } });
}));
exports.default = router;
