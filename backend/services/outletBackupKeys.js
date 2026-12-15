"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.canonicalBackupOutlet = canonicalBackupOutlet;
exports.deriveOutletBackupKey = deriveOutletBackupKey;
exports.saveOutletBackupKey = saveOutletBackupKey;
exports.getOutletBackupKey = getOutletBackupKey;
exports.isSecuredOutletArchive = isSecuredOutletArchive;
exports.portableArchiveOutlet = portableArchiveOutlet;
exports.sealPortableBackup = sealPortableBackup;
exports.openPortableBackup = openPortableBackup;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const legacyMagic = Buffer.from('FAMBAK_SECURED_V3\n');
const magic = Buffer.from('FAMBAK_SECURED_V4\n');
const { isCloudEnvironment } = require('../utils/backupTracker');
function canonicalBackupOutlet(value) {
    const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!/^[A-Z0-9_-]{1,64}$/.test(code))
        throw new Error('Invalid backup outlet code.');
    return code;
}
function deriveOutletBackupKey(outlet) {
    const secret = process.env.FAMBAK_SHARED_SECRET;
    if (!secret?.trim()) {
        throw new Error('FAMBAK_SHARED_SECRET is missing or blank in the running cloud backend.');
    }
    if (Buffer.byteLength(secret, 'utf8') < 32) {
        throw new Error('FAMBAK_SHARED_SECRET in the running cloud backend must be at least 32 bytes.');
    }
    return node_crypto_1.default.createHmac('sha256', secret).update('famalth/outlet-backup/v4\0' + canonicalBackupOutlet(outlet)).digest();
}
function keyPath(outlet) {
    const dir = node_path_1.default.join(require('../utils/runtimeDataRoot')(), 'backup-keys');
    return node_path_1.default.join(dir, canonicalBackupOutlet(outlet) + '.key');
}
function saveOutletBackupKey(outlet, encoded) {
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32 || key.toString('base64') !== encoded)
        throw new Error('The recovery service returned an invalid outlet key.');
    const file = keyPath(outlet);
    const temp = file + '.' + node_crypto_1.default.randomUUID();
    node_fs_1.default.mkdirSync(node_path_1.default.dirname(file), { recursive: true, mode: 0o700 });
    try {
        node_fs_1.default.writeFileSync(temp, key, { flag: 'wx', mode: 0o600 });
        node_fs_1.default.renameSync(temp, file);
    }
    finally {
        node_fs_1.default.rmSync(temp, { force: true });
    }
}
function getOutletBackupKey(outlet) {
    if (process.env.FAMALTH_SERVER_LAUNCHER !== 'true' && isCloudEnvironment()) {
        return deriveOutletBackupKey(outlet);
    }
    try {
        const key = node_fs_1.default.readFileSync(keyPath(outlet));
        if (key.length !== 32)
            throw new Error('The saved outlet key is invalid. Verify your registered email again.');
        return key;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return null;
        throw error;
    }
}
function isSecuredOutletArchive(bytes) {
    return bytes.subarray(0, magic.length).equals(magic) || bytes.subarray(0, legacyMagic.length).equals(legacyMagic);
}
function portableArchiveOutlet(bytes) {
    if (!bytes.subarray(0, magic.length).equals(magic))
        return null;
    const end = bytes.indexOf(10, magic.length);
    if (end < magic.length + 1 || end > magic.length + 64 || bytes.length <= end + 1 + 28) {
        throw new Error('The portable backup header is invalid.');
    }
    const code = bytes.toString('ascii', magic.length, end);
    if (code !== canonicalBackupOutlet(code))
        throw new Error('The portable backup outlet is invalid.');
    return code;
}
function sealPortableBackup(data, outlet, key) {
    const header = Buffer.concat([magic, Buffer.from(canonicalBackupOutlet(outlet) + '\n')]);
    const iv = node_crypto_1.default.randomBytes(12);
    const cipher = node_crypto_1.default.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(header);
    const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
    return Buffer.concat([header, iv, cipher.getAuthTag(), encrypted]);
}
function openPortableBackup(bytes, outlet) {
    const key = getOutletBackupKey(outlet);
    if (!key)
        throw new Error('Verify the outlet’s registered email to unlock this backup on this server.');
    const offset = magic.length + outlet.length + 1;
    try {
        const cipher = node_crypto_1.default.createDecipheriv('aes-256-gcm', key, bytes.subarray(offset, offset + 12));
        cipher.setAAD(bytes.subarray(0, offset));
        cipher.setAuthTag(bytes.subarray(offset + 12, offset + 28));
        return Buffer.concat([cipher.update(bytes.subarray(offset + 28)), cipher.final()]);
    }
    catch {
        throw new Error('This portable backup failed its integrity check or was encrypted with another key.');
    }
}
