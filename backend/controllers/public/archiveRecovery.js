"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requestArchiveOtp = requestArchiveOtp;
exports.verifyArchiveOtp = verifyArchiveOtp;
exports.restoreAuthorizedArchive = restoreAuthorizedArchive;
const node_crypto_1 = require("node:crypto");
const tenantBackup_service_1 = require("../../services/tenantBackup.service");
const emailService_1 = require("../../modules/emailService");
const recoveryDirectory_1 = require("./recoveryDirectory");
const backupKeyRecovery_1 = require("./backupKeyRecovery");
const outletBackupKeys_1 = require("../../services/outletBackupKeys");
const ttl = 10 * 60 * 1000;
const pending = new Map();
const portableChallenges = new Map();
function parseArchive(body) {
    if (typeof body?.filename !== 'string' || !/\.fambak$/i.test(body.filename) ||
        typeof body.base64 !== 'string' || !body.base64) {
        throw new Error('Select a .fambak backup archive.');
    }
    const bytes = Buffer.from(body.base64, 'base64');
    if (!(0, outletBackupKeys_1.isSecuredOutletArchive)(bytes)) {
        throw new Error('The selected file is not a secured .fambak archive.');
    }
    return bytes;
}
function digest(bytes) {
    return (0, node_crypto_1.createHash)('sha256').update(bytes).digest('hex');
}
async function registeredEmail(db, code) {
    const result = await (0, recoveryDirectory_1.findRecoveryOutlet)(db, code);
    return String(result?.client?.contact_email || '').trim().toLowerCase();
}
async function requestArchiveOtp(req, res) {
    if ((0, recoveryDirectory_1.usesControlPlaneRecovery)()) {
        return res.status(403).json({
            success: false,
            message: 'Pre-login backup restore is disabled on Cloud. Link your outlet and sign in to restore or migrate backups.'
        });
    }
    try {
        const bytes = parseArchive(req.body);
        const portableOutlet = (0, outletBackupKeys_1.portableArchiveOutlet)(bytes);
        if (portableOutlet && !(0, recoveryDirectory_1.usesControlPlaneRecovery)()) {
            const email = String(req.body?.email || '').trim().toLowerCase();
            const broker = await (0, backupKeyRecovery_1.callBackupKeyService)('request-otp', { outletCode: portableOutlet, email });
            const now = Date.now();
            for (const [id, record] of portableChallenges) {
                if (record.expires <= now)
                    portableChallenges.delete(id);
            }
            const id = (0, node_crypto_1.randomBytes)(32).toString('hex');
            portableChallenges.set(id, { outlet: portableOutlet, digest: digest(bytes), brokerId: broker.challenge,
                expires: now + ttl, verified: false, busy: false });
            return res.json({ success: true, challenge: id, message: broker.message });
        }
        const manifest = await tenantBackup_service_1.TenantBackupService.inspectBackupManifest(bytes);
        if (manifest.scope !== 'OUTLET' || manifest.outlets.length !== 1) {
            return res.status(400).json({ success: false, message: 'Select a single-outlet .fambak backup.' });
        }
        const outlet = String(manifest.outlets[0].code || '').trim().toUpperCase();
        const email = await registeredEmail(req.propertyDb, outlet);
        if (!email || typeof req.body.email !== 'string' || email !== req.body.email.trim().toLowerCase()) {
            return res.status(403).json({ success: false, message: 'Wrong email. Enter the registered admin email for this outlet.' });
        }
        const now = Date.now();
        for (const [id, request] of pending) {
            if (request.expires <= now)
                pending.delete(id);
            else if (request.outlet === outlet && now - request.sentAt < 60_000) {
                return res.status(429).json({ success: false, message: 'Wait one minute before requesting another code.' });
            }
        }
        const id = (0, node_crypto_1.randomBytes)(32).toString('hex');
        const otp = String((0, node_crypto_1.randomInt)(100000, 1000000));
        pending.set(id, { outlet, email, otp, digest: digest(bytes), attempts: 0, sentAt: now, expires: now + ttl, verified: false });
        try {
            if (await (0, emailService_1.sendEmail)(email, 'Famalth Lynx backup restore code', '<p>Your backup restore code is <strong>' + otp + '</strong>. It expires in ten minutes.</p>') !== true) {
                throw new Error('Mail delivery failed.');
            }
        }
        catch {
            pending.delete(id);
            throw new Error('Unable to send the restore code to the registered email.');
        }
        return res.json({ success: true, challenge: id, message: 'Code sent to the registered email.' });
    }
    catch (error) {
        return res.status(400).json({ success: false, message: error.message || 'Backup verification failed.' });
    }
}
async function verifyArchiveOtp(req, res) {
    if ((0, recoveryDirectory_1.usesControlPlaneRecovery)()) {
        return res.status(403).json({
            success: false,
            message: 'Pre-login backup restore is disabled on Cloud. Link your outlet and sign in to restore or migrate backups.'
        });
    }
    const challenge = String(req.body?.challenge || '');
    const portable = portableChallenges.get(challenge);
    if (portable) {
        if (portable.verified || portable.busy || portable.expires <= Date.now()) {
            return res.status(403).json({ success: false, message: 'Request a new restore code.' });
        }
        portable.busy = true;
        try {
            const result = await (0, backupKeyRecovery_1.callBackupKeyService)('verify-otp', { challenge: portable.brokerId, otp: req.body?.otp });
            if (result.outletCode !== portable.outlet)
                throw new Error('The verified key does not match this outlet.');
            (0, outletBackupKeys_1.saveOutletBackupKey)(portable.outlet, result.key);
            portable.verified = true;
            return res.json({ success: true });
        }
        catch (error) {
            return res.status(403).json({ success: false, message: error.message || 'Unable to verify the backup code.' });
        }
        finally {
            portable.busy = false;
        }
    }
    const record = pending.get(challenge);
    if (!record || record.verified || record.expires <= Date.now()) {
        return res.status(403).json({ success: false, message: 'Request a new restore code.' });
    }
    if (String(req.body?.otp || '').trim() !== record.otp) {
        if (++record.attempts >= 5)
            pending.delete(challenge);
        return res.status(403).json({ success: false, message: 'Wrong or expired restore code.' });
    }
    record.verified = true;
    record.otp = '';
    return res.json({ success: true });
}
async function restoreAuthorizedArchive(req, res) {
    if ((0, recoveryDirectory_1.usesControlPlaneRecovery)()) {
        return res.status(403).json({
            success: false,
            message: 'Pre-login backup restore is disabled on Cloud. Link your outlet and sign in to restore or migrate backups.'
        });
    }
    const challenge = String(req.body?.challenge || '');
    const portable = portableChallenges.get(challenge);
    const record = portable || pending.get(challenge);
    if (!record?.verified || record.expires <= Date.now()) {
        return res.status(403).json({ success: false, message: 'Verify the registered admin email before restoring.' });
    }
    try {
        const bytes = parseArchive(req.body);
        if (record.digest !== digest(bytes)) {
            return res.status(403).json({ success: false, message: 'The selected backup changed. Verify the email again.' });
        }
        if (portable)
            portableChallenges.delete(challenge);
        else
            pending.delete(challenge);
        if ('email' in record && await registeredEmail(req.propertyDb, record.outlet) !== record.email) {
            return res.status(403).json({ success: false, message: 'The registered email changed. Verify the outlet again.' });
        }
        const manifest = await tenantBackup_service_1.TenantBackupService.inspectBackupManifest(bytes);
        if (manifest.scope !== 'OUTLET' || manifest.outlets.length !== 1 ||
            String(manifest.outlets[0].code || '').trim().toUpperCase() !== record.outlet) {
            return res.status(403).json({ success: false, message: 'The archive does not belong to the verified outlet.' });
        }
        const result = await tenantBackup_service_1.TenantBackupService.restoreFambakBackup(req.propertyDb, bytes, {
            scope: 'OUTLET', selectedOutletCode: record.outlet,
            targetOutletCode: record.outlet, overwriteExisting: true, requireActiveUser: true
        });
        return res.json({ success: true, outlet_code: result.restoredOutletCode || record.outlet, details: result });
    }
    catch (error) {
        return res.status(400).json({ success: false, message: error.message || 'Backup restore failed.' });
    }
}
