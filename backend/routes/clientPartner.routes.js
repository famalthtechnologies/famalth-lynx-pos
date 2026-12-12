"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const crypto_1 = require("crypto");
const express_1 = require("express");
const sequelize_1 = require("sequelize");
const jwt_util_1 = require("../utils/jwt.util");
const partnerClaimStore_1 = require("../services/partnerClaimStore");
const router = (0, express_1.Router)();
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const clean = (value) => typeof value === 'string' ? value.trim() : '';
function clientOwner(action) {
    return async (req, res) => {
        const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
        let session;
        try {
            session = token && (0, jwt_util_1.verify)(token);
        }
        catch {
            session = null;
        }
        if (!session || session.is_control_plane || !Number.isSafeInteger(Number(session.user_id)) ||
            !Number.isSafeInteger(Number(session.outlet_id)) || !clean(session.outlet_code) ||
            !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
            return res.status(401).json({ success: false, message: 'Sign in with the registered client owner account.' });
        }
        try {
            const [owner] = await req.propertyDb.query(`
        SELECT t.id, t.reseller_id
        FROM users u JOIN outlets o ON o.id = u.outlet_id
        JOIN master_outlets mo ON mo.outlet_code = o.outlet_code
        JOIN master_tenants t ON t.id = mo.tenant_id
        WHERE u.id = :user AND u.outlet_id = :outlet AND o.outlet_code = :code
          AND u.is_active AND o.is_active AND mo.is_active AND NOT mo.is_kill_switched
          AND u.role IN ('ADMIN', 'SUPER_ADMIN')
          AND NULLIF(lower(trim(u.contact_email)), '') = NULLIF(lower(trim(t.contact_email)), '')
          AND u.id = (
            SELECT MIN(owner_user.id) FROM users owner_user
            WHERE owner_user.outlet_id = o.id AND owner_user.role IN ('ADMIN', 'SUPER_ADMIN')
              AND NULLIF(lower(trim(owner_user.contact_email)), '') = NULLIF(lower(trim(t.contact_email)), '')
          )`, {
                replacements: { user: Number(session.user_id), outlet: Number(session.outlet_id), code: session.outlet_code },
                type: sequelize_1.QueryTypes.SELECT,
            });
            if (!owner)
                return res.status(403).json({ success: false, message: 'The registered client owner account is required.' });
            return await action(req, res, owner, String(session.user_id));
        }
        catch (error) {
            if (error instanceof partnerClaimStore_1.ClaimUnavailable)
                return res.status(409).json({ success: false, message: error.message });
            console.error('Client partner request failed:', error instanceof Error ? error.name : 'UnknownError');
            return res.status(500).json({ success: false, message: 'Could not complete the partner request.' });
        }
    };
}
router.get('/', clientOwner(async (req, res, owner) => {
    const claims = await new partnerClaimStore_1.PartnerClaimStore(req.propertyDb).listForClient(owner.id);
    const [transfer] = await req.propertyDb.query(`
    SELECT id, status FROM master_partner_transfers WHERE tenant_id = :tenantId
    ORDER BY created_at DESC LIMIT 1`, { replacements: { tenantId: owner.id }, type: sequelize_1.QueryTypes.SELECT });
    return res.json({ success: true, data: { claims, assigned: owner.reseller_id !== null, transfer: transfer || null } });
}));
router.post('/claims/:id', clientOwner(async (req, res, owner, actor) => {
    const id = clean(req.params.id);
    const confirmed = req.body?.confirmed;
    if (!idPattern.test(id) || typeof confirmed !== 'boolean') {
        return res.status(400).json({ success: false, message: 'Select a valid claim and response.' });
    }
    const status = await new partnerClaimStore_1.PartnerClaimStore(req.propertyDb).recordDashboardConsent(owner.id, actor, id, confirmed);
    return res.json({ success: true, data: { status } });
}));
router.post('/transfer', clientOwner(async (req, res, owner, actor) => {
    const code = clean(req.body?.referralCode).toUpperCase();
    const reason = clean(req.body?.reason);
    if (!/^[A-Z0-9-]{1,50}$/.test(code) || !reason || reason.length > 1000) {
        return res.status(400).json({ success: false, message: 'Enter the new partner referral code and a reason.' });
    }
    const id = (0, crypto_1.randomUUID)();
    const [ticket] = await req.propertyDb.transaction(async (transaction) => {
        await req.propertyDb.query('SELECT id FROM master_tenants WHERE id = :tenantId FOR UPDATE', { replacements: { tenantId: owner.id }, transaction });
        return req.propertyDb.query(`
      INSERT INTO master_partner_transfers (id, tenant_id, current_reseller_id, requested_reseller_id, requested_by, reason)
      SELECT :id, t.id, t.reseller_id, r.id, :actor, :reason
      FROM master_tenants t JOIN master_resellers r ON upper(r.reseller_code) = :code
      WHERE t.id = :tenantId AND t.reseller_id IS NOT NULL AND t.reseller_id <> r.id
        AND r.is_active AND r.kyc_status = 'APPROVED' AND r.fraud_strikes BETWEEN 0 AND 2
      ON CONFLICT (tenant_id) WHERE status = 'PENDING' DO NOTHING
      RETURNING id, status`, {
            replacements: { id, tenantId: owner.id, actor, reason, code }, transaction, type: sequelize_1.QueryTypes.SELECT,
        });
    });
    if (!ticket)
        throw new partnerClaimStore_1.ClaimUnavailable('This partner is unavailable or a transfer is already pending.');
    return res.status(201).json({ success: true, data: ticket });
}));
exports.default = router;
