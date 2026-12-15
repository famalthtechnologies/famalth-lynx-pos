"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requestBackupKeyOtp = requestBackupKeyOtp;
exports.verifyBackupKeyOtp = verifyBackupKeyOtp;
exports.callBackupKeyService = callBackupKeyService;
exports.enrollLocalOutletBackupKey = enrollLocalOutletBackupKey;
const node_crypto_1 = require("node:crypto");
const emailService_1 = require("../../modules/emailService");
const driveService_1 = require("../../modules/driveService");
const configManager_1 = __importDefault(require("../../utils/configManager"));
const outletBackupKeys_1 = require("../../services/outletBackupKeys");
const recoveryDirectory_1 = require("./recoveryDirectory");
const ttl = 10 * 60_000;
const requests = new Map();
async function registeredKeyEmail(db, outlet) {
    const cloud = await (0, recoveryDirectory_1.findRecoveryOutlet)(db, outlet);
    if (cloud)
        return String(cloud.client.contact_email || '').trim().toLowerCase();
    // A disabled Control Plane record must never fall through to the Local Server registry.
    const [known] = await db.query('SELECT 1 FROM master_outlets WHERE UPPER(outlet_code) = $1 LIMIT 1', { bind: [outlet] });
    if (known.length)
        return '';
    const google = await (0, driveService_1.sendToGoogleScript)({
        action: 'verify_and_get_client', outletCode: outlet, requireFolder: false,
        rootFolderId: configManager_1.default.rootFolderId, sheetId: configManager_1.default.sheetId,
    });
    if (String(google?.client?.outlet_code || '').trim().toUpperCase() !== outlet ||
        String(google.client.status || '').trim().toUpperCase() !== 'ACTIVE')
        return '';
    return String(google.client.contact_email || '').trim().toLowerCase();
}
async function requestBackupKeyOtp(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!(0, recoveryDirectory_1.usesControlPlaneRecovery)())
        return res.status(404).json({ success: false, message: 'Backup key verification runs on Famalth Cloud.' });
    try {
        const outlet = (0, outletBackupKeys_1.canonicalBackupOutlet)(req.body?.outletCode);
        const email = String(req.body?.email || '').trim().toLowerCase();
        const now = Date.now();
        for (const [id, record] of requests) {
            if (now - record.issued >= ttl)
                requests.delete(id);
            else if (record.outlet === outlet && now - record.issued < 60_000) {
                return res.status(429).json({ success: false, message: 'Wait one minute before requesting another code.' });
            }
        }
        if (!email || email !== await registeredKeyEmail(req.propertyDb, outlet)) {
            return res.status(403).json({ success: false, message: 'Enter the registered admin email for this outlet.' });
        }
        (0, outletBackupKeys_1.deriveOutletBackupKey)(outlet);
        // Only the latest code for an outlet can release its key.
        for (const [id, record] of requests) {
            if (record.outlet !== outlet)
                continue;
            if (Date.now() - record.issued < 60_000) {
                return res.status(429).json({ success: false, message: 'Wait one minute before requesting another code.' });
            }
            requests.delete(id);
        }
        const id = (0, node_crypto_1.randomBytes)(32).toString('hex');
        const otp = String((0, node_crypto_1.randomInt)(100000, 1000000));
        const record = { outlet, email, otp, issued: Date.now(), attempts: 0, ready: false };
        requests.set(id, record);
        try {
            if (await (0, emailService_1.sendEmail)(email, 'Famalth Lynx backup key verification', '<p>Your backup recovery code is <strong>' + otp + '</strong>. It expires in ten minutes.</p>') !== true) {
                throw new Error('Delivery failed.');
            }
            record.ready = true;
        }
        catch {
            requests.delete(id);
            return res.status(502).json({ success: false, message: 'Could not send the backup recovery code.' });
        }
        return res.json({ success: true, challenge: id, message: 'Code sent to the registered admin email.' });
    }
    catch (error) {
        console.warn('[BACKUP KEY] Could not start outlet verification:', error.message);
        return res.status(400).json({ success: false, message: 'Backup key verification is unavailable for this outlet.' });
    }
}
async function verifyBackupKeyOtp(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!(0, recoveryDirectory_1.usesControlPlaneRecovery)())
        return res.status(404).json({ success: false, message: 'Backup key verification runs on Famalth Cloud.' });
    const id = String(req.body?.challenge || '');
    const record = requests.get(id);
    const code = String(req.body?.otp || '').trim();
    if (!record?.ready || Date.now() - record.issued >= ttl || record.attempts >= 5) {
        return res.status(403).json({ success: false, message: 'Request a new backup recovery code.' });
    }
    if (!/^\d{6}$/.test(code) || !(0, node_crypto_1.timingSafeEqual)(Buffer.from(code), Buffer.from(record.otp))) {
        record.attempts++;
        return res.status(403).json({ success: false, message: 'Wrong or expired backup recovery code.' });
    }
    record.ready = false;
    try {
        if (await registeredKeyEmail(req.propertyDb, record.outlet) !== record.email) {
            return res.status(403).json({ success: false, message: 'The registered email changed. Request a new code.' });
        }
        return res.json({ success: true, outletCode: record.outlet, key: (0, outletBackupKeys_1.deriveOutletBackupKey)(record.outlet).toString('base64') });
    }
    catch {
        return res.status(502).json({ success: false, message: 'Unable to verify the outlet key. Request a new code.' });
    }
}
async function callBackupKeyService(action, payload) {
    const url = new URL('/api/public/backup-key/' + action, process.env.FAMBAK_RECOVERY_CLOUD_URL || 'https://lynx.famalth.com');
    if (url.protocol !== 'https:')
        throw new Error('The backup key service requires HTTPS.');
    const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
        signal: AbortSignal.timeout(45_000), redirect: 'error',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true)
        throw new Error(data?.message || 'The cloud backup key service is unavailable.');
    return data;
}
const localEnrollments = new Map();
async function enrollLocalOutletBackupKey(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    try {
        const role = String(req.user?.role || '').toUpperCase();
        const user = String(req.user?.id || '');
        if (!user || !['ADMIN', 'OWNER', 'SUPER_ADMIN', 'ENTERPRISE_ADMIN'].includes(role) ||
            !req.outlet?.id || Number(req.user?.outlet_id) !== Number(req.outlet.id)) {
            return res.status(403).json({ success: false, message: 'Sign in as an administrator of this outlet.' });
        }
        const outlet = (0, outletBackupKeys_1.canonicalBackupOutlet)(req.outlet.outlet_code);
        const action = req.body?.action;
        if (action === 'status')
            return res.json({ success: true, ready: Boolean((0, outletBackupKeys_1.getOutletBackupKey)(outlet)) });
        if ((0, recoveryDirectory_1.usesControlPlaneRecovery)())
            return res.status(400).json({ success: false, message: 'This outlet key is managed by Famalth Cloud.' });
        if (action === 'request') {
            const broker = await callBackupKeyService('request-otp', { outletCode: outlet, email: req.body?.email });
            const now = Date.now();
            for (const [id, entry] of localEnrollments) {
                if (entry.expires <= now)
                    localEnrollments.delete(id);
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
            if (broker.outletCode !== outlet)
                throw new Error('The verified key does not match your outlet.');
            (0, outletBackupKeys_1.saveOutletBackupKey)(outlet, broker.key);
            localEnrollments.delete(challenge);
            return res.json({ success: true, ready: true });
        }
        return res.status(400).json({ success: false, message: 'Invalid backup key action.' });
    }
    catch (error) {
        return res.status(400).json({ success: false, message: error.message || 'Unable to set up portable backups.' });
    }
}
