"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = require("crypto");
const express_1 = require("express");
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
    if (publicUrl?.protocol !== 'https:' || publicUrl.username || publicUrl.password) {
        return res.status(503).json({ success: false, message: 'Partner claim email links are unavailable' });
    }
    try {
        const staffId = req.masterStaff.staff_id;
        const claim = await store.submit(staffId, tenantId, note);
        const link = new URL('/api/v1/control-plane/partner-claims/' + claim.id + '/consent', publicUrl);
        link.hash = claim.token;
        let sent = false;
        try {
            sent = !!(await (0, emailService_1.sendEmail)(claim.email, 'Famalth Lynx partner confirmation', `
        <p><strong>${escapeHtml(claim.resellerName)}</strong> has requested to be linked as your official
        Famalth Partner &amp; Support Provider. Did they onboard or assist you?</p>
        <p><a href="${escapeHtml(link.href)}">Review and answer the request</a>. This link expires after 48 hours.</p>`));
        }
        catch {
            console.error('Partner claim email delivery failed');
        }
        if (!sent) {
            await store.cancelUndelivered(claim.id, staffId);
            return res.status(502).json({ success: false, message: 'The consent email could not be sent. Try again later.' });
        }
        return res.status(201).json({ success: true, data: { id: claim.id, status: claim.status } });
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
