"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.switchIdentity = switchIdentity;
exports.registeredSwitchEmail = registeredSwitchEmail;
exports.sendOutletSwitchOtp = sendOutletSwitchOtp;
exports.verifyOutletSwitchOtp = verifyOutletSwitchOtp;
const crypto_1 = require("crypto");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const emailService_1 = require("../modules/emailService");
function switchIdentity(sourceId, userId, targetId, authorization) {
    return { sourceId, userId, targetId, session: (0, crypto_1.createHash)('sha256').update(authorization || '').digest('hex') };
}
function registeredSwitchEmail(value) {
    const email = String(value || '').trim().toLowerCase();
    return /^[^\s@<>;,]+@[^\s@<>;,]+\.[a-z]{2,}$/.test(email) &&
        !email.endsWith('.local') && email !== 'admin@client.com' ? email : null;
}
async function sendOutletSwitchOtp(db, identity, email) {
    const code = String((0, crypto_1.randomInt)(0, 1000000)).padStart(6, '0');
    const nonce = (0, crypto_1.randomUUID)();
    const replacements = { ...identity, email, nonce, hash: await bcryptjs_1.default.hash(code, 10) };
    const [row] = await db.query(`
        INSERT INTO outlet_switch_otps (source_outlet_id, source_user_id, target_outlet_id, session_hash,
            email, nonce, code_hash, requested_at, expires_at, attempts_left)
        VALUES (:sourceId, :userId, :targetId, :session, :email, :nonce, :hash, now(), now() + interval '10 minutes', 5)
        ON CONFLICT (source_outlet_id, source_user_id, target_outlet_id) DO UPDATE
        SET session_hash = EXCLUDED.session_hash, email = EXCLUDED.email, nonce = EXCLUDED.nonce,
            code_hash = EXCLUDED.code_hash, requested_at = EXCLUDED.requested_at, expires_at = EXCLUDED.expires_at,
            attempts_left = EXCLUDED.attempts_left, delivered_at = NULL, used_at = NULL
        WHERE outlet_switch_otps.requested_at <= now() - interval '60 seconds'
        RETURNING nonce
    `, { replacements, type: 'SELECT' });
    if (!row)
        return 'COOLDOWN';
    try {
        const sent = await (0, emailService_1.sendEmail)(email, 'Famalth Lynx outlet sign-in code', `<p>Use this code to approve sign-in to your outlet.</p><p><strong>${code}</strong></p><p>This code expires in 10 minutes. If you did not expect this request, do not share the code.</p>`);
        if (!sent)
            return 'EMAIL_FAILED';
    }
    catch {
        return 'EMAIL_FAILED';
    }
    const [delivered] = await db.query(`
        UPDATE outlet_switch_otps SET delivered_at = now()
        WHERE nonce = :nonce AND expires_at > now()
        RETURNING nonce
    `, { replacements: { nonce }, type: 'SELECT' });
    return delivered ? 'SENT' : 'COOLDOWN';
}
async function verifyOutletSwitchOtp(db, identity, email, code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code))
        return false;
    const [row] = await db.query(`
        UPDATE outlet_switch_otps SET attempts_left = attempts_left - 1
        WHERE source_outlet_id = :sourceId AND source_user_id = :userId AND target_outlet_id = :targetId
          AND session_hash = :session AND email = :email
          AND delivered_at IS NOT NULL AND used_at IS NULL AND expires_at > now() AND attempts_left > 0
        RETURNING nonce, code_hash
    `, { replacements: { ...identity, email }, type: 'SELECT' });
    if (!row || !await bcryptjs_1.default.compare(code, row.code_hash))
        return false;
    const [consumed] = await db.query(`
        UPDATE outlet_switch_otps SET used_at = now()
        WHERE nonce = :nonce AND used_at IS NULL AND expires_at > now()
        RETURNING nonce
    `, { replacements: { nonce: row.nonce }, type: 'SELECT' });
    return Boolean(consumed);
}
