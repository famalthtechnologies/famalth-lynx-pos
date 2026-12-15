"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = require("crypto");
const express_1 = require("express");
const sequelize_1 = require("sequelize");
const propertyDb_1 = __importDefault(require("../db/propertyDb"));
const controlPlaneAuth_middleware_1 = require("../middlewares/controlPlaneAuth.middleware");
const emailService_1 = require("../modules/emailService");
const partnerClaimStore_1 = require("../services/partnerClaimStore");
const router = (0, express_1.Router)();
const store = new partnerClaimStore_1.PartnerClaimStore(propertyDb_1.default);
const reseller = (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN']);
const claimStaff = (0, controlPlaneAuth_middleware_1.requireStaffRole)(['RESELLER_ADMIN', 'SUPER_ADMIN']);
const owner = (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN']);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const consentToken = /^[0-9a-f]{64}$/;
function escapeHtml(value) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function fail(res, error) {
    if (error instanceof partnerClaimStore_1.ClaimUnavailable)
        return res.status(409).json({ success: false, message: error.message });
    console.error('Partner claim request failed', error instanceof Error ? error.name : 'UnknownError');
    return res.status(500).json({ success: false, message: 'Partner claim request failed' });
}
function consentPage(res, status, content, scriptNonce) {
    res.set({
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" +
            (scriptNonce ? "; script-src 'nonce-" + scriptNonce + "'" : ''),
    });
    return res.status(status).type('html').send(`
    <!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Famalth Lynx Partner Confirmation</title>
    <main><h1>Famalth Lynx Partner Confirmation</h1>${content}</main></html>`);
}
router.get('/referral-code', controlPlaneAuth_middleware_1.requireControlPlaneAuth, reseller, async (req, res) => {
    try {
        const code = await store.getReferralCode(req.masterStaff.staff_id);
        return res.json({ success: true, data: { code } });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.get('/directory', controlPlaneAuth_middleware_1.requireControlPlaneAuth, reseller, async (req, res) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (search.length < 3 || search.length > 100) {
        return res.status(400).json({ success: false, message: 'Enter 3 to 100 characters to search' });
    }
    try {
        return res.json({ success: true, data: await store.search(req.masterStaff.staff_id, search) });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.get('/', controlPlaneAuth_middleware_1.requireControlPlaneAuth, claimStaff, async (req, res) => {
    try {
        return res.json({ success: true, data: await store.list(req.masterStaff.staff_id) });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.post('/', controlPlaneAuth_middleware_1.requireControlPlaneAuth, reseller, async (req, res) => {
    const { tenantId, note = '' } = req.body || {};
    if (typeof tenantId !== 'string' || !uuid.test(tenantId) || typeof note !== 'string' || note.length > 2000) {
        return res.status(400).json({ success: false, message: 'A valid tenant and a note of up to 2,000 characters are required' });
    }
    const publicUrl = URL.canParse(process.env.PARTNER_CLAIM_PUBLIC_URL || '')
        ? new URL(process.env.PARTNER_CLAIM_PUBLIC_URL) : null;
    try {
        const claim = await store.submit(req.masterStaff.staff_id, tenantId, note);
        let emailSent = false;
        let review = '';
        if (publicUrl?.protocol === 'https:' && !publicUrl.username && !publicUrl.password) {
            const link = new URL('/api/v1/control-plane/partner-claims/' + claim.id + '/consent', publicUrl);
            link.hash = claim.token;
            review = `<p><a href="${escapeHtml(link.href)}">Review this request</a> within 48 hours.</p>`;
        }
        try {
            emailSent = Boolean(await (0, emailService_1.sendEmail)(claim.email, 'Famalth Lynx partner confirmation', `
        <p><strong>${escapeHtml(claim.resellerName)}</strong> requests to be your official Famalth Partner &amp; Support Provider.
        Did they onboard or assist you?</p>
        <p>Confirm or reject this request in your Famalth Lynx Dashboard.</p>${review}
        <p>Only if you authorize this partner, you may give them the approval code
        <strong>${claim.otp}</strong>. It expires in 10 minutes. Never share it with anyone else.</p>`));
        }
        catch {
            console.error('Partner claim email delivery failed');
        }
        return res.status(201).json({
            success: true, data: { id: claim.id, status: claim.status, emailSent },
        });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.post('/client-invites', controlPlaneAuth_middleware_1.requireControlPlaneAuth, reseller, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, message: 'Enter the new client owner email.' });
    }
    const origin = URL.canParse(process.env.PARTNER_CLAIM_PUBLIC_URL || '')
        ? new URL(process.env.PARTNER_CLAIM_PUBLIC_URL) : null;
    if (origin?.protocol !== 'https:' || origin.username || origin.password) {
        return res.status(503).json({ success: false, message: 'Client activation links are unavailable.' });
    }
    const id = (0, crypto_1.randomUUID)();
    const token = (0, crypto_1.randomBytes)(32).toString('hex');
    const digest = (0, crypto_1.createHash)('sha256').update(token).digest('hex');
    try {
        const [invite] = await propertyDb_1.default.transaction(async (transaction) => {
            const staffId = req.masterStaff.staff_id;
            const [staff] = await propertyDb_1.default.query(`
        SELECT s.reseller_id FROM master_staff_users s
        WHERE s.id = :staffId AND s.role = 'RESELLER_ADMIN' AND s.is_active FOR UPDATE`, { replacements: { staffId }, transaction, type: sequelize_1.QueryTypes.SELECT });
            if (!staff?.reseller_id)
                return [];
            return propertyDb_1.default.query(`
        INSERT INTO master_partner_client_invites (id, reseller_id, owner_email, token_digest, created_by, expires_at)
        SELECT :id, r.id, :email, :digest, :staffId, now() + interval '48 hours'
        FROM master_resellers r
        WHERE r.id = :resellerId AND r.is_active AND r.kyc_status = 'APPROVED' AND r.fraud_strikes BETWEEN 0 AND 2
          AND NOT EXISTS (SELECT 1 FROM master_tenants t WHERE lower(trim(t.contact_email)) = :email)
          AND NOT EXISTS (
            SELECT 1 FROM master_partner_client_invites i
            WHERE i.owner_email = :email AND i.reseller_id = r.id AND i.expires_at > now() AND i.consumed_at IS NULL
          )
          AND 20 > (
            SELECT count(*) FROM master_partner_client_invites i WHERE i.reseller_id = r.id
              AND i.created_at > now() - interval '24 hours'
          )
        RETURNING (SELECT company_name FROM master_resellers WHERE id = :resellerId) AS company_name`, {
                replacements: { id, email, digest, staffId, resellerId: staff.reseller_id },
                transaction, type: sequelize_1.QueryTypes.SELECT,
            });
        });
        if (!invite)
            throw new partnerClaimStore_1.ClaimUnavailable('An invitation cannot be sent for this client.');
        const link = new URL('/api/v1/control-plane/partner-claims/activate-client', origin);
        link.hash = token;
        let sent = false;
        try {
            sent = Boolean(await (0, emailService_1.sendEmail)(email, 'Activate your Famalth Lynx client account', `
        <p>${escapeHtml(invite.company_name)} invited you to register as their Famalth Lynx client.</p>
        <p><a href="${escapeHtml(link.href)}">Activate your client account</a> within 48 hours.
        Complete New Registration in Famalth Lynx POS using this email address to accept the partner assignment.</p>`));
        }
        catch {
            console.error('Client activation email delivery failed');
        }
        if (!sent) {
            await propertyDb_1.default.query('DELETE FROM master_partner_client_invites WHERE id = :id AND consumed_at IS NULL', { replacements: { id } });
            return res.status(502).json({ success: false, message: 'Could not send the client activation email.' });
        }
        return res.status(201).json({ success: true, data: { id } });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.get('/activate-client', (_req, res) => {
    const nonce = (0, crypto_1.randomBytes)(18).toString('base64');
    return consentPage(res, 200, `
    <h2>Activate your client account</h2>
    <p>In Famalth Lynx POS, open New Registration. Verify the invited email address,
       then paste this code into Partner activation code to accept the partner assignment.</p>
    <label for="code">Partner activation code</label>
    <input id="code" readonly size="66">
    <p id="missing">Open the full link from your invitation email to see the code.</p>
    <script nonce="${nonce}">
      const token = location.hash.slice(1);
      if (/^[0-9a-f]{64}$/.test(token)) {
        document.getElementById('code').value = token;
        document.getElementById('missing').hidden = true;
        history.replaceState(null, '', location.pathname);
      }
    </script>`, nonce);
});
router.post('/:claimId/email-consent', controlPlaneAuth_middleware_1.requireControlPlaneAuth, reseller, async (req, res) => {
    const claimId = req.params.claimId;
    const { code } = req.body || {};
    if (typeof claimId !== 'string' || !uuid.test(claimId) || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ success: false, message: 'Enter a valid six-digit code.' });
    }
    try {
        const status = await store.verifyEmailConsent(req.masterStaff.staff_id, claimId, code);
        return res.json({ success: true, data: { status } });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.post('/:claimId/proof', controlPlaneAuth_middleware_1.requireControlPlaneAuth, reseller, async (req, res) => {
    const claimId = req.params.claimId;
    const { proofType, content } = req.body || {};
    if (typeof claimId !== 'string' || !uuid.test(claimId) ||
        !['PAYMENT_PROOF', 'SIGNED_ONBOARDING_SLIP'].includes(proofType) ||
        typeof content !== 'string' || content.length > 2796204 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
        return res.status(400).json({ success: false, message: 'Upload a PDF, PNG or JPEG proof up to 2 MB.' });
    }
    const bytes = Buffer.from(content, 'base64');
    const mediaType = bytes.subarray(0, 5).toString('ascii') === '%PDF-' ? 'application/pdf' :
        bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' :
            bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : null;
    if (!mediaType || bytes.length > 2097152) {
        return res.status(400).json({ success: false, message: 'Upload a PDF, PNG or JPEG proof up to 2 MB.' });
    }
    try {
        await store.saveProof(req.masterStaff.staff_id, claimId, proofType, mediaType, bytes);
        return res.json({ success: true });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.get('/:claimId/proof', controlPlaneAuth_middleware_1.requireControlPlaneAuth, owner, async (req, res) => {
    const claimId = req.params.claimId;
    if (typeof claimId !== 'string' || !uuid.test(claimId)) {
        return res.status(400).json({ success: false, message: 'Invalid claim ID.' });
    }
    try {
        const proof = await store.getProof(req.masterStaff.staff_id, claimId);
        return res.set('Cache-Control', 'no-store').json({ success: true, data: proof });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.get('/:claimId/consent', (req, res) => {
    if (!uuid.test(req.params.claimId))
        return consentPage(res, 404, '<p>Request unavailable.</p>');
    const nonce = (0, crypto_1.randomBytes)(18).toString('base64');
    return consentPage(res, 200, `
    <p>Did the partner named in your email onboard or assist your business?</p>
    <form method="post">
      <input type="hidden" name="token" id="token">
      <button type="submit" name="decision" value="confirm" disabled>Yes, Confirm Partner</button>
      <button type="submit" name="decision" value="reject" disabled>No, I Don't Know Them</button>
    </form>
    <p id="invalid">Open the full link from your email to answer this request.</p>
    <script nonce="${nonce}">
      const token = location.hash.slice(1);
      if (/^[0-9a-f]{64}$/.test(token)) {
        document.getElementById('token').value = token;
        document.getElementById('invalid').hidden = true;
        document.querySelectorAll('button').forEach(button => button.disabled = false);
        history.replaceState(null, '', location.pathname);
      }
    </script>`, nonce);
});
router.post('/:claimId/consent', async (req, res) => {
    const { token, decision } = req.body || {};
    if (!uuid.test(req.params.claimId) || typeof token !== 'string' || !consentToken.test(token) ||
        (decision !== 'confirm' && decision !== 'reject')) {
        return consentPage(res, 400, '<p>This consent request is invalid.</p>');
    }
    try {
        const status = await store.recordConsent(req.params.claimId, token, decision === 'confirm');
        return consentPage(res, 200, status === 'CLIENT_VERIFIED'
            ? '<p>Your confirmation was recorded. The claim is awaiting main admin approval.</p>'
            : '<p>Your rejection was recorded.</p>');
    }
    catch (error) {
        if (error instanceof partnerClaimStore_1.ClaimUnavailable)
            return consentPage(res, 409, '<p>This request has expired or already been answered.</p>');
        console.error('Partner consent could not be recorded');
        return consentPage(res, 500, '<p>We could not record your answer. Try again later.</p>');
    }
});
async function requireTransferReviewer(staffId, transaction) {
    const [staff] = await propertyDb_1.default.query(`
    SELECT id FROM master_staff_users WHERE id = :staffId AND is_active
      AND role = 'SUPER_ADMIN' AND reseller_id IS NULL`, {
        replacements: { staffId }, transaction, type: sequelize_1.QueryTypes.SELECT,
    });
    if (!staff)
        throw new partnerClaimStore_1.ClaimUnavailable('Software owner approval is required.');
}
router.get('/pending-counts', controlPlaneAuth_middleware_1.requireControlPlaneAuth, owner, async (req, res) => {
    try {
        await requireTransferReviewer(req.masterStaff.staff_id);
        const [data] = await propertyDb_1.default.query(`
      SELECT
        (SELECT count(*)::int FROM master_partner_claims c
         JOIN master_tenants t ON t.id = c.tenant_id
         WHERE c.status = 'CLIENT_VERIFIED' OR
           (c.status = 'PENDING_CLIENT' AND c.created_at <= now() - interval '48 hours'
            AND (NULLIF(trim(t.contact_phone), '') IS NOT NULL OR
              EXISTS (SELECT 1 FROM master_partner_claim_proofs p WHERE p.claim_id = c.id)))) AS claims,
        (SELECT count(*)::int FROM master_partner_applications
         WHERE status IN ('PENDING_ACCESS_APPROVAL', 'PENDING_KYC_APPROVAL')) AS applications,
        (SELECT count(*)::int FROM master_partner_transfers WHERE status = 'PENDING') AS transfers
    `, { type: sequelize_1.QueryTypes.SELECT });
        res.set('Cache-Control', 'no-store');
        return res.json({ success: true, data });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.get('/transfers', controlPlaneAuth_middleware_1.requireControlPlaneAuth, owner, async (req, res) => {
    try {
        await requireTransferReviewer(req.masterStaff.staff_id);
        const data = await propertyDb_1.default.query(`
      SELECT x.id, t.legal_name, current_partner.company_name AS current_partner,
             new_partner.company_name AS requested_partner, x.reason, x.created_at
      FROM master_partner_transfers x JOIN master_tenants t ON t.id = x.tenant_id
      JOIN master_resellers current_partner ON current_partner.id = x.current_reseller_id
      JOIN master_resellers new_partner ON new_partner.id = x.requested_reseller_id
      WHERE x.status = 'PENDING' ORDER BY x.created_at, x.id`, { type: sequelize_1.QueryTypes.SELECT });
        return res.json({ success: true, data });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.post('/transfers/:id/review', controlPlaneAuth_middleware_1.requireControlPlaneAuth, owner, async (req, res) => {
    const { id } = req.params;
    const { approved } = req.body || {};
    if (typeof id !== 'string' || !uuid.test(id) || typeof approved !== 'boolean') {
        return res.status(400).json({ success: false, message: 'Select a valid transfer and decision.' });
    }
    try {
        const staffId = req.masterStaff.staff_id;
        const status = await propertyDb_1.default.transaction(async (transaction) => {
            await requireTransferReviewer(staffId, transaction);
            const [ticket] = await propertyDb_1.default.query(`
        SELECT tenant_id, current_reseller_id, requested_reseller_id FROM master_partner_transfers
        WHERE id = :id AND status = 'PENDING' FOR UPDATE`, { replacements: { id }, transaction, type: sequelize_1.QueryTypes.SELECT });
            if (!ticket)
                throw new partnerClaimStore_1.ClaimUnavailable('Transfer is unavailable or already reviewed.');
            if (approved) {
                const [partner] = await propertyDb_1.default.query(`
          SELECT id FROM master_resellers WHERE id = :requested AND is_active AND kyc_status = 'APPROVED'
            AND fraud_strikes BETWEEN 0 AND 2 FOR UPDATE`, { replacements: { requested: ticket.requested_reseller_id }, transaction, type: sequelize_1.QueryTypes.SELECT });
                if (!partner)
                    throw new partnerClaimStore_1.ClaimUnavailable('The requested partner is unavailable.');
                const [tenant] = await propertyDb_1.default.query(`
          UPDATE master_tenants SET reseller_id = :requested, rm_id = NULL, updated_at = now()
          WHERE id = :tenant AND reseller_id = :current RETURNING id`, {
                    replacements: { requested: ticket.requested_reseller_id, tenant: ticket.tenant_id, current: ticket.current_reseller_id },
                    transaction, type: sequelize_1.QueryTypes.SELECT,
                });
                if (!tenant)
                    throw new partnerClaimStore_1.ClaimUnavailable('The client assignment has changed. Ask the client to submit a new ticket.');
            }
            const next = approved ? 'APPROVED' : 'DECLINED';
            await propertyDb_1.default.query(`
        UPDATE master_partner_transfers SET status = :next, reviewed_at = now(), reviewed_by = :staffId WHERE id = :id`, { replacements: { next, staffId, id }, transaction });
            return next;
        });
        return res.json({ success: true, data: { status } });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.post('/:claimId/admin-call', controlPlaneAuth_middleware_1.requireControlPlaneAuth, owner, async (req, res) => {
    const { claimId } = req.params;
    const { confirmed, detail } = req.body || {};
    if (typeof claimId !== 'string' || !uuid.test(claimId) || typeof confirmed !== 'boolean' ||
        typeof detail !== 'string' || !detail.trim() || detail.length > 2000) {
        return res.status(400).json({ success: false, message: 'A call outcome and verification notes are required' });
    }
    try {
        const data = await store.recordAdminCall(req.masterStaff.staff_id, claimId, confirmed, detail.trim());
        return res.json({ success: true, data });
    }
    catch (error) {
        return fail(res, error);
    }
});
router.post('/:claimId/approve', controlPlaneAuth_middleware_1.requireControlPlaneAuth, owner, async (req, res) => {
    const { claimId } = req.params;
    if (typeof claimId !== 'string' || !uuid.test(claimId))
        return res.status(400).json({ success: false, message: 'Invalid claim ID' });
    try {
        return res.json({ success: true, data: await store.approve(req.masterStaff.staff_id, claimId) });
    }
    catch (error) {
        return fail(res, error);
    }
});
exports.default = router;
