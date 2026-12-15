import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { sendEmail } from '../../modules/emailService';
import { sendToGoogleScript } from '../../modules/driveService';
import sysConfig from '../../utils/configManager';
import { canonicalBackupOutlet, deriveOutletBackupKey, getOutletBackupKey, saveOutletBackupKey } from '../../services/outletBackupKeys';
import { findRecoveryOutlet, usesControlPlaneRecovery } from './recoveryDirectory';

const ttl = 10 * 60_000;
const requests = new Map<string, {
    outlet: string; email: string; otp: string; issued: number; attempts: number; ready: boolean;
}>();

async function registeredKeyEmail(db: any, outlet: string): Promise<string> {
    const cloud = await findRecoveryOutlet(db, outlet);
    if (cloud) return String(cloud.client.contact_email || '').trim().toLowerCase();

    // A disabled Control Plane record must never fall through to the Local Server registry.
    const [known] = await db.query('SELECT 1 FROM master_outlets WHERE UPPER(outlet_code) = $1 LIMIT 1', { bind: [outlet] });
    if (known.length) return '';
    const google = await sendToGoogleScript({
        action: 'verify_and_get_client', outletCode: outlet, requireFolder: false,
        rootFolderId: sysConfig.rootFolderId, sheetId: sysConfig.sheetId,
    });
    if (String(google?.client?.outlet_code || '').trim().toUpperCase() !== outlet ||
        String(google.client.status || '').trim().toUpperCase() !== 'ACTIVE') return '';
    return String(google.client.contact_email || '').trim().toLowerCase();
}

export async function requestBackupKeyOtp(req: any, res: any) {
    res.setHeader('Cache-Control', 'no-store');
    if (!usesControlPlaneRecovery()) return res.status(404).json({ success: false, message: 'Backup key verification runs on Famalth Cloud.' });
    try {
        const outlet = canonicalBackupOutlet(req.body?.outletCode);
        const email = String(req.body?.email || '').trim().toLowerCase();
        const now = Date.now();
        for (const [id, record] of requests) {
            if (now - record.issued >= ttl) requests.delete(id);
            else if (record.outlet === outlet && now - record.issued < 60_000) {
                return res.status(429).json({ success: false, message: 'Wait one minute before requesting another code.' });
            }
        }
        if (!email || email !== await registeredKeyEmail(req.propertyDb, outlet)) {
            return res.status(403).json({ success: false, message: 'Enter the registered admin email for this outlet.' });
        }
        deriveOutletBackupKey(outlet);
        // Only the latest code for an outlet can release its key.
        for (const [id, record] of requests) {
            if (record.outlet !== outlet) continue;
            if (Date.now() - record.issued < 60_000) {
                return res.status(429).json({ success: false, message: 'Wait one minute before requesting another code.' });
            }
            requests.delete(id);
        }
        const id = randomBytes(32).toString('hex');
        const otp = String(randomInt(100000, 1000000));
        const record = { outlet, email, otp, issued: Date.now(), attempts: 0, ready: false };
        requests.set(id, record);
        try {
            if (await sendEmail(email, 'Famalth Lynx backup key verification',
                '<p>Your backup recovery code is <strong>' + otp + '</strong>. It expires in ten minutes.</p>') !== true) {
                throw new Error('Delivery failed.');
            }
            record.ready = true;
        } catch {
            requests.delete(id);
            return res.status(502).json({ success: false, message: 'Could not send the backup recovery code.' });
        }
        return res.json({ success: true, challenge: id, message: 'Code sent to the registered admin email.' });
    } catch (error: any) {
        console.warn('[BACKUP KEY] Could not start outlet verification:', error.message);
        return res.status(400).json({ success: false, message: 'Backup key verification is unavailable for this outlet.' });
    }
}

export async function verifyBackupKeyOtp(req: any, res: any) {
    res.setHeader('Cache-Control', 'no-store');
    if (!usesControlPlaneRecovery()) return res.status(404).json({ success: false, message: 'Backup key verification runs on Famalth Cloud.' });
    const id = String(req.body?.challenge || '');
    const record = requests.get(id);
    const code = String(req.body?.otp || '').trim();
    if (!record?.ready || Date.now() - record.issued >= ttl || record.attempts >= 5) {
        return res.status(403).json({ success: false, message: 'Request a new backup recovery code.' });
    }
    if (!/^\d{6}$/.test(code) || !timingSafeEqual(Buffer.from(code), Buffer.from(record.otp))) {
        record.attempts++;
        return res.status(403).json({ success: false, message: 'Wrong or expired backup recovery code.' });
    }
    record.ready = false;
    try {
        if (await registeredKeyEmail(req.propertyDb, record.outlet) !== record.email) {
            return res.status(403).json({ success: false, message: 'The registered email changed. Request a new code.' });
        }
        return res.json({ success: true, outletCode: record.outlet, key: deriveOutletBackupKey(record.outlet).toString('base64') });
    } catch {
        return res.status(502).json({ success: false, message: 'Unable to verify the outlet key. Request a new code.' });
    }
}

export async function callBackupKeyService(action: 'request-otp' | 'verify-otp', payload: object) {
    const url = new URL('/api/public/backup-key/' + action, process.env.FAMBAK_RECOVERY_CLOUD_URL || 'https://lynx.famalth.com');
    if (url.protocol !== 'https:') throw new Error('The backup key service requires HTTPS.');
    const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
        signal: AbortSignal.timeout(45_000), redirect: 'error',
    });
    const data: any = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true) throw new Error(data?.message || 'The cloud backup key service is unavailable.');
    return data;
}

const localEnrollments = new Map<string, { outlet: string; user: string; expires: number }>();

export async function enrollLocalOutletBackupKey(req: any, res: any) {
    res.setHeader('Cache-Control', 'no-store');
    try {
        const role = String(req.user?.role || '').toUpperCase();
        const user = String(req.user?.id || '');
        if (!user || !['ADMIN', 'OWNER', 'SUPER_ADMIN', 'ENTERPRISE_ADMIN'].includes(role) ||
            !req.outlet?.id || Number(req.user?.outlet_id) !== Number(req.outlet.id)) {
            return res.status(403).json({ success: false, message: 'Sign in as an administrator of this outlet.' });
        }
        const outlet = canonicalBackupOutlet(req.outlet.outlet_code);
        const action = req.body?.action;
        if (action === 'status') return res.json({ success: true, ready: Boolean(getOutletBackupKey(outlet)) });
        if (usesControlPlaneRecovery()) return res.status(400).json({ success: false, message: 'This outlet key is managed by Famalth Cloud.' });
        if (action === 'request') {
            const broker = await callBackupKeyService('request-otp', { outletCode: outlet, email: req.body?.email });
            const now = Date.now();
            for (const [id, entry] of localEnrollments) {
                if (entry.expires <= now) localEnrollments.delete(id);
            }
            localEnrollments.set(broker.challenge, { outlet, user, expires: now + ttl });
            return res.json({ success: true, challenge: broker.challenge });
        }
        if (action === 'verify') {
            const challenge = String(req.body?.challenge || '');
            const entry = localEnrollments.get(challenge);
            if (!entry || entry.expires <= Date.now() || entry.outlet !== outlet || entry.user !== user) {
                return res.status(403).json({ success: false, message: 'Request a new backup verification code.' });
            }
            const broker = await callBackupKeyService('verify-otp', { challenge, otp: req.body?.otp });
            if (broker.outletCode !== outlet) throw new Error('The verified key does not match your outlet.');
            saveOutletBackupKey(outlet, broker.key);
            localEnrollments.delete(challenge);
            return res.json({ success: true, ready: true });
        }
        return res.status(400).json({ success: false, message: 'Invalid backup key action.' });
    } catch (error: any) {
        return res.status(400).json({ success: false, message: error.message || 'Unable to set up portable backups.' });
    }
}
