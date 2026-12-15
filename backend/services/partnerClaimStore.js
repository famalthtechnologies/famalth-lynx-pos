"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PartnerClaimStore = exports.ClaimUnavailable = void 0;
const bcryptjs_1 = require("bcryptjs");
const crypto_1 = require("crypto");
const sequelize_1 = require("sequelize");
const partnerClaimPolicy_1 = require("./partnerClaimPolicy");
class ClaimUnavailable extends Error {
}
exports.ClaimUnavailable = ClaimUnavailable;
function consentDigest(token) {
    return (0, crypto_1.createHash)('sha256').update(token).digest('hex');
}
class PartnerClaimStore {
    db;
    constructor(db) {
        this.db = db;
    }
    async rows(sql, replacements, transaction) {
        return this.db.query(sql, { replacements, transaction, type: sequelize_1.QueryTypes.SELECT });
    }
    async event(claim, event, actor, tx) {
        await this.db.query("INSERT INTO master_partner_claim_events(claim_id,event_type,actor_type,actor_id) VALUES (:claim,:event,'STAFF',:actor)", { replacements: { claim, event, actor }, transaction: tx });
    }
    async staff(id, tx) {
        const [staff] = await this.rows('SELECT id,role,reseller_id FROM master_staff_users WHERE id=:id AND is_active=true FOR UPDATE', { id }, tx);
        if (!staff)
            throw new ClaimUnavailable('Unauthorized staff');
        return staff;
    }
    async submit(staffId, tenantId, note = '') {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role !== 'RESELLER_ADMIN' || !staff.reseller_id)
                throw new ClaimUnavailable('Reseller required');
            const [reseller] = await this.rows('SELECT * FROM master_resellers WHERE id=:id FOR UPDATE', { id: staff.reseller_id }, tx);
            const [tenant] = await this.rows('SELECT id,reseller_id,created_at,contact_email FROM master_tenants WHERE id=:id FOR UPDATE', { id: tenantId }, tx);
            if (!reseller || !tenant?.contact_email?.trim())
                throw new ClaimUnavailable('Claim unavailable');
            const pending = await this.rows("SELECT id FROM master_partner_claims WHERE tenant_id=:id AND (status IN ('PENDING_CLIENT','CLIENT_VERIFIED') OR (status='CLIENT_REJECTED' AND reseller_id=:resellerId))", { id: tenantId, resellerId: reseller.id }, tx);
            if (!(0, partnerClaimPolicy_1.canSubmitClaim)({ resellerActive: reseller.is_active, kycApproved: reseller.kyc_status === 'APPROVED', strikes: reseller.fraud_strikes, assignedResellerId: tenant.reseller_id, signupAt: new Date(tenant.created_at), now: new Date(), hasPendingClaim: pending.length > 0 }))
                throw new ClaimUnavailable('Claim unavailable');
            const id = (0, crypto_1.randomUUID)();
            await this.db.query('INSERT INTO master_partner_claims(id,tenant_id,reseller_id,requested_by,note) VALUES (:id,:tenantId,:reseller,:staffId,:note)', { replacements: { id, tenantId, reseller: staff.reseller_id, staffId, note: note.slice(0, 2000) }, transaction: tx });
            await this.event(id, 'SUBMITTED', staffId, tx);
            const otp = (0, crypto_1.randomInt)(1000000).toString().padStart(6, '0');
            const token = (0, crypto_1.randomBytes)(32).toString('hex');
            await this.db.query(`INSERT INTO master_partner_claim_challenges (claim_id, secret_digest, expires_at, recipient_email, otp_hash, otp_expires_at)
         VALUES (:id, :digest, :expiresAt, :recipient, :otpHash, now() + interval '10 minutes')`, { replacements: { id, otpHash: await (0, bcryptjs_1.hash)(otp, 10), digest: consentDigest(token), expiresAt: new Date(Date.now() + partnerClaimPolicy_1.CONSENT_WAIT_MS), recipient: tenant.contact_email.trim().toLowerCase() }, transaction: tx });
            return { id, status: 'PENDING_CLIENT', token, email: tenant.contact_email.trim(), resellerName: reseller.company_name, otp };
        });
    }
    async verifyEmailConsent(staffId, claimId, otp) {
        const status = await this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role !== 'RESELLER_ADMIN' || !staff.reseller_id)
                throw new ClaimUnavailable('Reseller required');
            const [challenge] = await this.rows(`
        SELECT p.otp_hash, c.reseller_id
        FROM master_partner_claims c JOIN master_partner_claim_challenges p ON p.claim_id = c.id
        JOIN master_tenants t ON t.id = c.tenant_id
        WHERE c.id = :claimId AND c.reseller_id = :resellerId AND c.status = 'PENDING_CLIENT'
          AND t.reseller_id IS NULL AND p.otp_hash IS NOT NULL AND p.otp_expires_at > now() AND p.recipient_email = lower(trim(t.contact_email)) AND p.consumed_at IS NULL AND p.attempts < 5
        FOR UPDATE OF c, p`, { claimId, resellerId: staff.reseller_id }, tx);
            if (!challenge)
                return null;
            if (!(await (0, bcryptjs_1.compare)(otp, challenge.otp_hash))) {
                await this.db.query('UPDATE master_partner_claim_challenges SET attempts = attempts + 1 WHERE claim_id = :claimId', { replacements: { claimId }, transaction: tx });
                return null;
            }
            await this.db.query('UPDATE master_partner_claim_challenges SET consumed_at = now() WHERE claim_id = :claimId', { replacements: { claimId }, transaction: tx });
            return this.finishConsent(claimId, challenge.reseller_id, true, 'REGISTERED_EMAIL_OTP', null, tx);
        });
        if (!status)
            throw new ClaimUnavailable('The verification code is invalid or expired.');
        return status;
    }
    async saveProof(staffId, claimId, proofType, mediaType, bytes) {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role !== 'RESELLER_ADMIN' || !staff.reseller_id)
                throw new ClaimUnavailable('Reseller required');
            const [claim] = await this.rows(`
        SELECT id FROM master_partner_claims WHERE id = :claimId AND reseller_id = :resellerId
          AND status = 'PENDING_CLIENT' FOR UPDATE`, { claimId, resellerId: staff.reseller_id }, tx);
            if (!claim)
                throw new ClaimUnavailable('This claim is unavailable for proof upload.');
            await this.db.query(`
        INSERT INTO master_partner_claim_proofs (claim_id, proof_type, media_type, content, uploaded_by)
        VALUES (:claimId, :proofType, :mediaType, decode(:encoded, 'base64'), :staffId)
        ON CONFLICT (claim_id) DO UPDATE SET proof_type = EXCLUDED.proof_type, media_type = EXCLUDED.media_type,
          content = EXCLUDED.content, uploaded_by = EXCLUDED.uploaded_by, uploaded_at = now()`, { replacements: { claimId, proofType, mediaType, encoded: bytes.toString('base64'), staffId }, transaction: tx });
            await this.event(claimId, 'PROOF_UPLOADED', staffId, tx);
        });
    }
    async getProof(staffId, claimId) {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role !== 'SUPER_ADMIN' || staff.reseller_id !== null)
                throw new ClaimUnavailable('Main owner required');
            const [proof] = await this.rows(`
        SELECT p.media_type, replace(encode(p.content, 'base64'), chr(10), '') AS content
        FROM master_partner_claim_proofs p JOIN master_partner_claims c ON p.claim_id = c.id
        WHERE c.id = :claimId AND c.created_at <= now() - interval '48 hours'`, { claimId }, tx);
            if (!proof)
                throw new ClaimUnavailable('Proof is unavailable for review.');
            return proof;
        });
    }
    async getReferralCode(staffId) {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role !== 'RESELLER_ADMIN' || !staff.reseller_id)
                throw new ClaimUnavailable('Reseller required');
            const [reseller] = await this.rows(`
        SELECT reseller_code FROM master_resellers WHERE id = :id AND is_active
          AND kyc_status = 'APPROVED' AND fraud_strikes BETWEEN 0 AND 2`, { id: staff.reseller_id }, tx);
            return reseller?.reseller_code ?? null;
        });
    }
    async search(staffId, search) {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            const [reseller] = await this.rows("SELECT id FROM master_resellers WHERE id = :id AND is_active AND kyc_status = 'APPROVED'", { id: staff.reseller_id }, tx);
            if (staff.role !== 'RESELLER_ADMIN' || !reseller)
                throw new ClaimUnavailable('Approved reseller required');
            return this.rows(`
        SELECT t.id, COALESCE(NULLIF(t.trade_name, ''), t.legal_name) AS property_name,
               t.status, location.city, (t.reseller_id IS NOT NULL) AS claimed,
               (t.reseller_id IS NULL AND t.created_at BETWEEN now() - interval '720 hours' AND now()
                 AND NULLIF(TRIM(t.contact_email), '') IS NOT NULL
                 AND r.fraud_strikes BETWEEN 0 AND 2
                 AND NOT EXISTS (SELECT 1 FROM master_partner_claims c
                   WHERE c.tenant_id = t.id AND (c.status IN ('PENDING_CLIENT', 'CLIENT_VERIFIED')
                     OR (c.status = 'CLIENT_REJECTED' AND c.reseller_id = r.id)))) AS can_claim
        FROM master_tenants t
        JOIN master_resellers r ON r.id = :resellerId
        LEFT JOIN LATERAL (
          SELECT o.city FROM master_outlets o
          WHERE o.tenant_id = t.id AND NULLIF(TRIM(o.city), '') IS NOT NULL
          ORDER BY o.created_at, o.id LIMIT 1
        ) location ON TRUE
        WHERE strpos(lower(t.legal_name), :search) > 0
           OR strpos(lower(t.trade_name), :search) > 0
           OR EXISTS (SELECT 1 FROM master_outlets o
             WHERE o.tenant_id = t.id AND strpos(lower(o.city), :search) > 0)
           OR (:phone <> '' AND regexp_replace(t.contact_phone, '[^0-9]', '', 'g') = :phone)
        ORDER BY property_name, t.id LIMIT 25`, { resellerId: reseller.id, search: search.toLowerCase(), phone: /^[+0-9() .-]+$/.test(search) && search.replace(/\D/g, '').length >= 7 ? search.replace(/\D/g, '') : '' }, tx);
        });
    }
    async list(staffId) {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role === 'SUPER_ADMIN' && staff.reseller_id === null) {
                return this.rows(`
          SELECT c.id, c.status, c.created_at, c.verified_at, c.note,
                 (SELECT proof_type FROM master_partner_claim_proofs p WHERE p.claim_id = c.id) AS proof_type,
                 (c.status = 'PENDING_CLIENT' AND c.created_at <= now() - interval '48 hours') AS manual_followup,
                 CASE WHEN c.status = 'PENDING_CLIENT' AND c.created_at <= now() - interval '48 hours'
                      THEN NULLIF(TRIM(t.contact_phone), '') END AS callback_phone,
                 t.legal_name AS property_name, r.company_name AS reseller_name
          FROM master_partner_claims c
          JOIN master_tenants t ON t.id = c.tenant_id
          JOIN master_resellers r ON r.id = c.reseller_id
          WHERE c.status IN ('PENDING_CLIENT', 'CLIENT_VERIFIED')
          ORDER BY (c.status = 'CLIENT_VERIFIED') DESC, c.created_at DESC LIMIT 100`, {}, tx);
            }
            if (staff.role !== 'RESELLER_ADMIN' || !staff.reseller_id)
                throw new ClaimUnavailable('Reseller required');
            return this.rows(`
        SELECT c.id, c.status, c.created_at, c.verified_at, t.legal_name AS property_name,
               EXISTS (SELECT 1 FROM master_partner_claim_proofs p WHERE p.claim_id = c.id) AS has_proof,
               EXISTS (SELECT 1 FROM master_partner_claim_challenges p WHERE p.claim_id = c.id
                       AND p.otp_hash IS NOT NULL AND p.otp_expires_at > now() AND p.recipient_email = lower(trim(t.contact_email)) AND p.consumed_at IS NULL AND p.attempts < 5) AS email_otp_available
        FROM master_partner_claims c JOIN master_tenants t ON t.id = c.tenant_id
        WHERE c.reseller_id = :resellerId ORDER BY c.created_at DESC LIMIT 100`, { resellerId: staff.reseller_id }, tx);
        });
    }
    async recordConsent(claimId, token, confirmed) {
        return this.db.transaction(async (tx) => {
            const [claim] = await this.rows(`
        SELECT c.id, c.reseller_id, lower(trim(t.contact_email)) AS recipient_email
        FROM master_partner_claims c JOIN master_tenants t ON t.id = c.tenant_id
        WHERE c.id = :claimId AND c.status = 'PENDING_CLIENT' AND t.reseller_id IS NULL FOR UPDATE OF c`, { claimId }, tx);
            if (!claim)
                throw new ClaimUnavailable('Consent request is unavailable or already answered');
            const consumed = await this.rows(`
        UPDATE master_partner_claim_challenges SET consumed_at = now()
        WHERE claim_id = :claimId AND secret_digest = :digest
          AND consumed_at IS NULL AND expires_at > now()
          AND (recipient_email IS NULL OR recipient_email = :recipient) RETURNING claim_id`, { claimId, digest: consentDigest(token), recipient: claim.recipient_email }, tx);
            if (!consumed.length)
                throw new ClaimUnavailable('Consent request is unavailable or expired');
            return this.finishConsent(claimId, claim.reseller_id, confirmed, 'REGISTERED_EMAIL', null, tx);
        });
    }
    async listForClient(tenantId) {
        return this.db.query(`
      SELECT c.id, r.company_name AS reseller_name, c.created_at
      FROM master_partner_claims c JOIN master_resellers r ON r.id = c.reseller_id
      WHERE c.tenant_id = :tenantId AND c.status = 'PENDING_CLIENT'
      ORDER BY c.created_at DESC`, { replacements: { tenantId }, type: sequelize_1.QueryTypes.SELECT });
    }
    async recordDashboardConsent(tenantId, userId, claimId, confirmed) {
        return this.db.transaction(async (tx) => {
            const [claim] = await this.rows(`
        SELECT c.reseller_id FROM master_partner_claims c
        JOIN master_tenants t ON t.id = c.tenant_id
        WHERE c.id = :claimId AND c.tenant_id = :tenantId AND c.status = 'PENDING_CLIENT'
          AND t.reseller_id IS NULL FOR UPDATE OF c`, { claimId, tenantId }, tx);
            if (!claim)
                throw new ClaimUnavailable('Consent request is unavailable or already answered');
            await this.db.query(`
        UPDATE master_partner_claim_challenges SET consumed_at = now()
        WHERE claim_id = :claimId AND consumed_at IS NULL`, { replacements: { claimId }, transaction: tx });
            return this.finishConsent(claimId, claim.reseller_id, confirmed, 'FAMALTH_LYNX_DASHBOARD', userId, tx);
        });
    }
    async finishConsent(claimId, resellerId, confirmed, method, actorId, tx) {
        const status = confirmed ? 'CLIENT_VERIFIED' : 'CLIENT_REJECTED';
        await this.db.query(`
      UPDATE master_partner_claims SET status = :status,
        verified_at = CASE WHEN :confirmed THEN now() END,
        decided_at = CASE WHEN NOT :confirmed THEN now() END,
        verification_method = :method
      WHERE id = :claimId`, { replacements: { claimId, status, confirmed, method }, transaction: tx });
        if (!confirmed) {
            await this.db.query('UPDATE master_resellers SET fraud_strikes = fraud_strikes + 1 WHERE id = :id', { replacements: { id: resellerId }, transaction: tx });
        }
        await this.db.query(`
      INSERT INTO master_partner_claim_events (claim_id, event_type, actor_type, actor_id)
      VALUES (:claimId, :event, 'CLIENT', :actorId)`, { replacements: { claimId, event: confirmed ? 'CLIENT_CONFIRMED' : 'FRAUD_FLAG', actorId }, transaction: tx });
        return status;
    }
    async recordAdminCall(staffId, claimId, confirmed, detail) {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role !== 'SUPER_ADMIN' || staff.reseller_id !== null) {
                throw new ClaimUnavailable('Main owner required');
            }
            const status = confirmed ? 'CLIENT_VERIFIED' : 'ADMIN_REJECTED';
            const changed = await this.rows(`
        UPDATE master_partner_claims SET status = :status,
          verified_at = CASE WHEN :confirmed THEN now() END,
          decided_at = CASE WHEN NOT :confirmed THEN now() END,
          decided_by = CASE WHEN NOT :confirmed THEN CAST(:staffId AS uuid) END,
          verification_method = 'ADMIN_CALL'
        WHERE id = :claimId AND status = 'PENDING_CLIENT'
          AND created_at <= now() - interval '48 hours'
          AND EXISTS (SELECT 1 FROM master_tenants t WHERE t.id = master_partner_claims.tenant_id
                      AND NULLIF(TRIM(t.contact_phone), '') IS NOT NULL) RETURNING id`, { status, confirmed, staffId, claimId }, tx);
            if (!changed.length)
                throw new ClaimUnavailable('Claim is unavailable for manual follow-up');
            await this.db.query(`
        INSERT INTO master_partner_claim_events (claim_id, event_type, actor_type, actor_id, detail)
        VALUES (:claimId, :event, 'STAFF', :staffId, :detail)`, { replacements: { claimId, event: confirmed ? 'CLIENT_CONFIRMED_BY_CALL' : 'ADMIN_REJECTED', staffId, detail }, transaction: tx });
            return { id: claimId, status };
        });
    }
    async approve(staffId, claimId) {
        return this.db.transaction(async (tx) => {
            const staff = await this.staff(staffId, tx);
            if (staff.role !== 'SUPER_ADMIN' || staff.reseller_id !== null)
                throw new ClaimUnavailable('Main owner required');
            const [claim] = await this.rows('SELECT * FROM master_partner_claims WHERE id=:id FOR UPDATE', { id: claimId }, tx);
            if (!claim)
                throw new ClaimUnavailable('Claim unavailable');
            const [reseller] = await this.rows('SELECT * FROM master_resellers WHERE id=:id FOR UPDATE', { id: claim.reseller_id }, tx);
            const [tenant] = await this.rows('SELECT id,reseller_id FROM master_tenants WHERE id=:id FOR UPDATE', { id: claim.tenant_id }, tx);
            if (!tenant || !reseller || !(0, partnerClaimPolicy_1.canApproveClaim)({ status: claim.status, verifiedAt: claim.verified_at ? new Date(claim.verified_at) : null, assignedResellerId: tenant.reseller_id, resellerActive: reseller.is_active, kycApproved: reseller.kyc_status === 'APPROVED', strikes: reseller.fraud_strikes, now: new Date() }))
                throw new ClaimUnavailable('Verified eligible claim required');
            const changed = await this.rows('UPDATE master_tenants SET reseller_id=:reseller,updated_at=now() WHERE id=:id AND reseller_id IS NULL RETURNING id', { reseller: claim.reseller_id, id: claim.tenant_id }, tx);
            if (changed.length !== 1)
                throw new ClaimUnavailable('Tenant already assigned');
            await this.db.query("UPDATE master_partner_claims SET status='APPROVED',decided_at=now(),decided_by=:staffId WHERE id=:claimId", { replacements: { staffId, claimId }, transaction: tx });
            await this.event(claimId, 'APPROVED', staffId, tx);
            return { id: claimId, status: 'APPROVED' };
        });
    }
}
exports.PartnerClaimStore = PartnerClaimStore;
