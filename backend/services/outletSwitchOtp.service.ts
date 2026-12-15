import { createHash, randomInt, randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import { sendEmail } from '../modules/emailService';

interface SwitchIdentity {
    sourceId: number;
    userId: number;
    targetId: number;
    session: string;
}

export function switchIdentity(sourceId: number, userId: number, targetId: number, authorization: string): SwitchIdentity {
    return { sourceId, userId, targetId, session: createHash('sha256').update(authorization || '').digest('hex') };
}

export function registeredSwitchEmail(value: unknown): string | null {
    const email = String(value || '').trim().toLowerCase();
    return /^[^\s@<>;,]+@[^\s@<>;,]+\.[a-z]{2,}$/.test(email) &&
        !email.endsWith('.local') && email !== 'admin@client.com' ? email : null;
}

export async function sendOutletSwitchOtp(db: any, identity: SwitchIdentity, email: string) {
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    const nonce = randomUUID();
    const replacements = { ...identity, email, nonce, hash: await bcrypt.hash(code, 10) };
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
    if (!row) return 'COOLDOWN';

    try {
        const sent = await sendEmail(email, 'Famalth Lynx outlet sign-in code',
            `<p>Use this code to approve sign-in to your outlet.</p><p><strong>${code}</strong></p><p>This code expires in 10 minutes. If you did not expect this request, do not share the code.</p>`);
        if (!sent) return 'EMAIL_FAILED';
    } catch {
        return 'EMAIL_FAILED';
    }
    const [delivered] = await db.query(`
        UPDATE outlet_switch_otps SET delivered_at = now()
        WHERE nonce = :nonce AND expires_at > now()
        RETURNING nonce
    `, { replacements: { nonce }, type: 'SELECT' });
    return delivered ? 'SENT' : 'COOLDOWN';
}

export async function verifyOutletSwitchOtp(db: any, identity: SwitchIdentity, email: string, code: unknown) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
    const [row] = await db.query(`
        UPDATE outlet_switch_otps SET attempts_left = attempts_left - 1
        WHERE source_outlet_id = :sourceId AND source_user_id = :userId AND target_outlet_id = :targetId
          AND session_hash = :session AND email = :email
          AND delivered_at IS NOT NULL AND used_at IS NULL AND expires_at > now() AND attempts_left > 0
        RETURNING nonce, code_hash
    `, { replacements: { ...identity, email }, type: 'SELECT' });
    if (!row || !await bcrypt.compare(code, row.code_hash)) return false;
    const [consumed] = await db.query(`
        UPDATE outlet_switch_otps SET used_at = now()
        WHERE nonce = :nonce AND used_at IS NULL AND expires_at > now()
        RETURNING nonce
    `, { replacements: { nonce: row.nonce }, type: 'SELECT' });
    return Boolean(consumed);
}
