import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const legacyMagic = Buffer.from('FAMBAK_SECURED_V3\n');
const magic = Buffer.from('FAMBAK_SECURED_V4\n');
const { isCloudEnvironment } = require('../utils/backupTracker');

export function canonicalBackupOutlet(value: unknown): string {
    const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!/^[A-Z0-9_-]{1,64}$/.test(code)) throw new Error('Invalid backup outlet code.');
    return code;
}

export function deriveOutletBackupKey(outlet: string): Buffer {
    const secret = process.env.FAMBAK_SHARED_SECRET;
    if (!secret?.trim()) {
        throw new Error('FAMBAK_SHARED_SECRET is missing or blank in the running cloud backend.');
    }
    if (Buffer.byteLength(secret, 'utf8') < 32) {
        throw new Error('FAMBAK_SHARED_SECRET in the running cloud backend must be at least 32 bytes.');
    }
    return crypto.createHmac('sha256', secret).update('famalth/outlet-backup/v4\0' + canonicalBackupOutlet(outlet)).digest();
}

function keyPath(outlet: string) {
    const dir = path.join(require('../utils/runtimeDataRoot')(), 'backup-keys');
    return path.join(dir, canonicalBackupOutlet(outlet) + '.key');
}

export function saveOutletBackupKey(outlet: string, encoded: string) {
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32 || key.toString('base64') !== encoded) throw new Error('The recovery service returned an invalid outlet key.');
    const file = keyPath(outlet);
    const temp = file + '.' + crypto.randomUUID();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    try {
        fs.writeFileSync(temp, key, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temp, file);
    } finally {
        fs.rmSync(temp, { force: true });
    }
}

export function getOutletBackupKey(outlet: string): Buffer | null {
    if (process.env.FAMALTH_SERVER_LAUNCHER !== 'true' && isCloudEnvironment()) {
        return deriveOutletBackupKey(outlet);
    }
    try {
        const key = fs.readFileSync(keyPath(outlet));
        if (key.length !== 32) throw new Error('The saved outlet key is invalid. Verify your registered email again.');
        return key;
    } catch (error: any) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

export function isSecuredOutletArchive(bytes: Buffer) {
    return bytes.subarray(0, magic.length).equals(magic) || bytes.subarray(0, legacyMagic.length).equals(legacyMagic);
}

export function portableArchiveOutlet(bytes: Buffer): string | null {
    if (!bytes.subarray(0, magic.length).equals(magic)) return null;
    const end = bytes.indexOf(10, magic.length);
    if (end < magic.length + 1 || end > magic.length + 64 || bytes.length <= end + 1 + 28) {
        throw new Error('The portable backup header is invalid.');
    }
    const code = bytes.toString('ascii', magic.length, end);
    if (code !== canonicalBackupOutlet(code)) throw new Error('The portable backup outlet is invalid.');
    return code;
}

export function sealPortableBackup(data: Buffer, outlet: string, key: Buffer) {
    const header = Buffer.concat([magic, Buffer.from(canonicalBackupOutlet(outlet) + '\n')]);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(header);
    const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
    return Buffer.concat([header, iv, cipher.getAuthTag(), encrypted]);
}

export function openPortableBackup(bytes: Buffer, outlet: string) {
    const key = getOutletBackupKey(outlet);
    if (!key) throw new Error('Verify the outlet’s registered email to unlock this backup on this server.');
    const offset = magic.length + outlet.length + 1;
    try {
        const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(offset, offset + 12));
        cipher.setAAD(bytes.subarray(0, offset));
        cipher.setAuthTag(bytes.subarray(offset + 12, offset + 28));
        return Buffer.concat([cipher.update(bytes.subarray(offset + 28)), cipher.final()]);
    } catch {
        throw new Error('This portable backup failed its integrity check or was encrypted with another key.');
    }
}
