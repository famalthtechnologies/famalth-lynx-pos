"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BackupManagementController = void 0;
const sequelize_1 = require("sequelize");
const tenantBackup_service_1 = __importStar(require("../../services/tenantBackup.service"));
const dataRetention_service_1 = __importDefault(require("../../services/dataRetention.service"));
const storageQuota_service_1 = __importDefault(require("../../services/storageQuota.service"));
const fs_1 = __importDefault(require("fs"));
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const crypto_1 = __importDefault(require("crypto"));
const os_1 = __importDefault(require("os"));
const promises_2 = require("stream/promises");
const enterpriseBackup_service_1 = require("../../services/enterpriseBackup.service");
const restore_1 = require("../../modules/restore");
const driveService_1 = require("../../modules/driveService");
const configManager_1 = __importDefault(require("../../utils/configManager"));
const recoveryDirectory_1 = require("../public/recoveryDirectory");
const completeOutletBackup_service_1 = require("../../services/completeOutletBackup.service");
const outletBackupKeys_1 = require("../../services/outletBackupKeys");
const zlib_1 = require("zlib");
const util_1 = require("util");
const email_service_1 = require("../../services/email.service");
const jwtUtil = require('../../utils/jwt.util');
const { isCloudEnvironment } = require('../../utils/backupTracker');
const { getBaseUrl } = require('../../utils/urlHelper');
const serverDataRoot = require('../../utils/runtimeDataRoot')();
const enterpriseBackupDir = path_1.default.join(path_1.default.basename(serverDataRoot) === 'backend' ? path_1.default.dirname(serverDataRoot) : serverDataRoot, 'backups');
const enterpriseZipName = /^famalth-enterprise-backup-[\w.-]+\.zip$/i;
const gzipArchive = (0, util_1.promisify)(zlib_1.gzip);
const completeOutletUploadLimit = 100 * 1024 * 1024;
const completeOutletDecodedLimit = 256 * 1024 * 1024;
function isSoftwareOwner(req) {
    return req.user?.is_control_plane === true && req.user.role === 'SUPER_ADMIN' && req.user.reseller_id == null;
}
function canManageOutletBackup(req) {
    return isSoftwareOwner(req) || (['ADMIN', 'OWNER'].includes(String(req.user?.role).toUpperCase()) &&
        Number(req.outlet?.id) > 0 && Number(req.user?.outlet_id) === Number(req.outlet?.id));
}
async function consoleOutlet(req, res) {
    if (!isSoftwareOwner(req)) {
        res.status(403).json({ success: false, message: 'Software Owner Console access is required.' });
        return null;
    }
    const id = Number(req.params.outletId);
    if (!Number.isSafeInteger(id) || id < 1) {
        res.status(400).json({ success: false, message: 'Select a valid outlet.' });
        return null;
    }
    const db = req.propertyDb.sequelize || req.propertyDb;
    const [outlet] = await db.query('SELECT id, outlet_code, contact_email FROM public.outlets WHERE id = $1', { bind: [id], type: sequelize_1.QueryTypes.SELECT });
    if (!outlet?.outlet_code) {
        res.status(404).json({ success: false, message: 'The selected outlet was not found.' });
        return null;
    }
    return { db, id, code: String(outlet.outlet_code), email: String(outlet.contact_email || '').trim() };
}
function formatBytes(bytes, decimals = 2) {
    if (bytes === 0)
        return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}
const storageStatsCache = new Map();
const STATS_CACHE_TTL_MS = 60 * 1000; // 60s memory cache to guarantee instant sub-second response
class BackupManagementController {
    static async exportCompleteOutlet(req, res) {
        try {
            const outlet = await consoleOutlet(req, res);
            if (!outlet)
                return;
            const key = (0, outletBackupKeys_1.getOutletBackupKey)(outlet.code);
            if (!key) {
                return res.status(400).json({ success: false, message: 'Verify the outlet’s registered admin email to enable encrypted exports.' });
            }
            req.setTimeout(45 * 60_000);
            res.setTimeout(45 * 60_000);
            const snapshot = await (0, completeOutletBackup_service_1.captureCompleteOutlet)(outlet.db, outlet.id, outlet.code);
            const totalRecords = Object.values(snapshot).reduce((sum, entry) => sum + entry.count, 0);
            const json = JSON.stringify({
                format: completeOutletBackup_service_1.completeOutletFormat, outletId: outlet.id, outletCode: outlet.code,
                exportedAt: new Date().toISOString(), snapshot,
            });
            if (Buffer.byteLength(json) > completeOutletDecodedLimit) {
                return res.status(413).json({ success: false, message: 'This outlet exceeds the console archive data limit.' });
            }
            const data = await gzipArchive(json);
            const bytes = (0, outletBackupKeys_1.sealPortableBackup)(data, outlet.code, key);
            if (bytes.length > completeOutletUploadLimit) {
                return res.status(413).json({ success: false, message: 'This outlet archive exceeds the 100 MB console restore limit.' });
            }
            const timestamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
            const filename = `outlet_backup_${outlet.code}_${timestamp}-complete-${crypto_1.default.randomBytes(4).toString('hex')}.fambak`;
            const { backupsDir } = storageQuota_service_1.default.getTenantStoragePaths(outlet.code);
            const filePath = path_1.default.join(backupsDir, filename);
            await promises_1.default.writeFile(filePath, bytes, { flag: 'wx', mode: 0o600 });
            const driveStatus = req.body?.saveToDrive === true
                ? await (0, driveService_1.uploadFambakToDrive)(filePath, filename, outlet.code)
                : undefined;
            let emailStatus;
            if (req.body?.sendEmailLink === true) {
                emailStatus = { success: false, message: 'No registered outlet email is available.' };
                if (outlet.email) {
                    try {
                        const sent = await BackupManagementController.sendDisasterRecoveryEmail({
                            activeDb: outlet.db, filePath, filename, recipientEmail: outlet.email,
                            outletId: outlet.id, outletCode: outlet.code, scope: 'OUTLET', req,
                        });
                        emailStatus = { success: sent.success, message: sent.message };
                    }
                    catch (_) {
                        emailStatus = { success: false, message: 'The backup is ready, but its email link could not be sent.' };
                    }
                }
            }
            storageStatsCache.clear();
            return res.json({ success: true, message: `Exported ${totalRecords} outlet records.`, data: {
                    filename, totalRecords, driveStatus, emailStatus, downloadUrl: `/api/backup/download/${encodeURIComponent(filename)}`,
                } });
        }
        catch (err) {
            console.error('exportCompleteOutlet error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Outlet export failed.' });
        }
    }
    static async restoreCompleteOutlet(req, res) {
        try {
            const outlet = await consoleOutlet(req, res);
            if (!outlet)
                return;
            if (!req.is('application/octet-stream') || req.query.confirm !== 'true') {
                return res.status(400).json({ success: false, message: 'Confirm the selected outlet and upload its complete .fambak archive.' });
            }
            req.setTimeout(45 * 60_000);
            res.setTimeout(45 * 60_000);
            const chunks = [];
            let length = 0;
            if (Number(req.headers['content-length']) > completeOutletUploadLimit) {
                return res.status(413).json({ success: false, message: 'The outlet backup exceeds the 100 MB restore limit.' });
            }
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
                length += chunk.length;
                if (length > completeOutletUploadLimit)
                    return res.status(413).json({ success: false, message: 'The outlet backup exceeds the 100 MB restore limit.' });
                chunks.push(chunk);
            }
            const bytes = Buffer.concat(chunks, length);
            if ((0, outletBackupKeys_1.portableArchiveOutlet)(bytes) !== (0, outletBackupKeys_1.canonicalBackupOutlet)(outlet.code)) {
                return res.status(400).json({ success: false, message: 'Select a complete outlet .fambak exported from the Software Owner Console.' });
            }
            const archive = JSON.parse((0, tenantBackup_service_1.decryptFambakBuffer)(bytes, completeOutletDecodedLimit));
            if (archive.format !== completeOutletBackup_service_1.completeOutletFormat || archive.outletCode !== outlet.code || archive.outletId !== outlet.id) {
                return res.status(400).json({ success: false, message: 'This archive must be a complete backup of the selected outlet on this server.' });
            }
            const data = await (0, completeOutletBackup_service_1.restoreCompleteOutlet)(outlet.db, outlet.id, outlet.code, archive.snapshot);
            storageStatsCache.clear();
            return res.json({ success: true, message: `Restored and verified ${data.totalRecordsRestored} outlet records.`, data });
        }
        catch (err) {
            console.error('restoreCompleteOutlet error:', err);
            return res.status(400).json({ success: false, message: err.message || 'Outlet restore failed.' });
        }
    }
    static invalidateStatsCache() {
        storageStatsCache.clear();
    }
    /**
     * 1. Get Enterprise Storage Analytics & Backups Status
     * GET /api/backup/storage-stats
     */
    static async getStorageStats(req, res) {
        try {
            const activeDb = req.propertyDb;
            const userRole = String(req.user?.role || '').toUpperCase();
            const isSuperAdmin = userRole === 'SUPER_ADMIN' || userRole === 'ENTERPRISE_ADMIN';
            const outletCode = String(req.outlet_code ||
                req.user?.outlet_code ||
                req.outlet?.outlet_code ||
                req.outlet?.code ||
                req.query?.outlet_code ||
                'DEFAULT');
            const outletId = Number(req.outlet_id || req.user?.outlet_id || 1);
            const cacheKey = `${outletCode}_${outletId}_${isSuperAdmin}`;
            // Fast in-memory cache hit
            const cached = storageStatsCache.get(cacheKey);
            if (cached && Date.now() < cached.expiry) {
                return res.json({
                    success: true,
                    data: cached.data,
                });
            }
            // Parallelize disk scan and quota audit with Promise.allSettled to eliminate 15s timeouts
            const [statsRes, quotaRes] = await Promise.allSettled([
                tenantBackup_service_1.default.getStorageStats(activeDb, outletCode, isSuperAdmin),
                storageQuota_service_1.default.calculateTenantStorage(activeDb, outletId, outletCode)
            ]);
            const stats = statsRes.status === 'fulfilled' ? statsRes.value : {
                disk: { total: 0, free: 0, used: 0, totalPretty: '0 GB', freePretty: '0 GB', usedPretty: '0 GB', usagePct: 0 },
                backups: { count: 0, totalSize: 0, totalPretty: '0 MB', latest: null, items: [] },
                uploads: { count: 0, totalSize: 0, totalPretty: '0 MB' },
                database: { totalSize: 0, totalPretty: '0 MB' },
            };
            if (quotaRes.status === 'fulfilled') {
                stats.quota = quotaRes.value;
            }
            stats.isEnterpriseConsole = isSuperAdmin;
            stats.canManageAll = isSuperAdmin;
            let isCloudEnabled = false;
            try {
                const [settingsRow] = await activeDb.query(`SELECT is_cloud_enabled FROM system_settings WHERE outlet_id = :outletId LIMIT 1;`, { replacements: { outletId }, type: sequelize_1.QueryTypes.SELECT });
                isCloudEnabled = settingsRow?.is_cloud_enabled === true;
            }
            catch (_) { }
            stats.isCloudEnabled = isCloudEnabled;
            storageStatsCache.set(cacheKey, {
                data: stats,
                expiry: Date.now() + STATS_CACHE_TTL_MS,
            });
            return res.json({
                success: true,
                data: stats,
            });
        }
        catch (err) {
            console.error('getStorageStats error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to retrieve storage analytics.',
            });
        }
    }
    /**
     * Enterprise-Wide & Particular Outlet-Wise Storage Analytics
     * GET /api/backup/enterprise-storage
     */
    static async getEnterpriseStorageStats(req, res) {
        try {
            const activeDb = req.propertyDb;
            const stats = await tenantBackup_service_1.default.getEnterpriseStorageAnalytics(activeDb);
            return res.json({
                success: true,
                data: stats,
            });
        }
        catch (err) {
            console.error('getEnterpriseStorageStats error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to retrieve enterprise storage analytics.',
            });
        }
    }
    /**
     * 2. Generate a Tenant-Isolated Data Backup (.posbak)
     * POST /api/backup/tenant-backup
     */
    static async createTenantBackup(req, res) {
        try {
            const activeDb = req.propertyDb;
            const outletMeta = req.outlet;
            const outletId = Number(outletMeta?.id);
            const outletCode = String(outletMeta?.outlet_code || outletMeta?.code || `OUT_${outletId}`);
            if (!outletId || !canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'You can only back up your own outlet.' });
            }
            BackupManagementController.invalidateStatsCache();
            const result = await tenantBackup_service_1.default.createFambakBackup(activeDb, {
                scope: 'OUTLET', outletId, outletCode, outletMeta,
            });
            return res.json({
                success: true,
                message: `Tenant backup package created successfully (${result.totalRecords} records secured).`,
                data: result,
            });
        }
        catch (err) {
            console.error('createTenantBackup error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to generate tenant backup.',
            });
        }
    }
    /**
     * 3. Download Backup File Directly
     * GET /api/backup/download/:filename
     */
    static async downloadBackup(req, res) {
        try {
            const filename = String(req.params.filename || '');
            if (!filename) {
                return res.status(400).json({ success: false, message: 'Filename required.' });
            }
            const activeDb = req.propertyDb;
            const isSuperAdmin = isSoftwareOwner(req);
            if (!isSuperAdmin && !['ADMIN', 'OWNER'].includes(String(req.user?.role).toUpperCase())) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            if (enterpriseZipName.test(filename)) {
                if (!isSuperAdmin)
                    return res.status(403).json({ success: false, message: 'Enterprise administrator access required.' });
                const file = path_1.default.join(enterpriseBackupDir, filename);
                if (!fs_1.default.existsSync(file))
                    return res.status(404).json({ success: false, message: 'Backup file not found.' });
                res.download(file, filename);
                return;
            }
            const outletCode = String(req.outlet_code || req.user?.outlet_code || req.outlet?.outlet_code || req.outlet?.code || '');
            const fileBuffer = await tenantBackup_service_1.default.readBackupBuffer(activeDb, filename, outletCode, isSuperAdmin);
            if (!fileBuffer || fileBuffer.length === 0) {
                return res.status(404).json({ success: false, message: 'Backup file not found or access denied.' });
            }
            const safeFilename = path_1.default.basename(filename);
            res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
            res.setHeader('Content-Type', 'application/octet-stream');
            return res.send(fileBuffer);
        }
        catch (err) {
            console.error('downloadBackup error:', err);
            return res.status(500).json({ success: false, message: err.message });
        }
    }
    /**
     * 4. Restore Tenant Backup (Safe for Cloud or Offline Servers)
     * POST /api/backup/restore-tenant-backup
     */
    static async restoreTenantBackup(req, res) {
        try {
            if (!canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            const activeDb = req.propertyDb;
            let targetOutletId = Number(req.body?.targetOutletId || req.outlet_id || req.user?.outlet_id || 1);
            const isSuperAdmin = isSoftwareOwner(req);
            const outletCode = String(req.outlet_code || req.user?.outlet_code || req.outlet?.outlet_code || req.outlet?.code || '');
            if (!isSuperAdmin && req.user?.outlet_id) {
                targetOutletId = Number(req.user.outlet_id);
            }
            const { base64, filename, overwriteExisting } = req.body;
            let fileBuffer = null;
            if (base64) {
                fileBuffer = Buffer.from(base64, 'base64');
            }
            else if (filename) {
                fileBuffer = await tenantBackup_service_1.default.readBackupBuffer(req.propertyDb, filename, outletCode, isSuperAdmin);
            }
            if (!fileBuffer || fileBuffer.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'No backup payload or valid filename provided for restore.',
                });
            }
            const result = await tenantBackup_service_1.default.restoreTenantBackup(activeDb, targetOutletId, fileBuffer, { overwriteExisting: overwriteExisting === true });
            return res.json({
                success: true,
                message: overwriteExisting === true
                    ? `Rollback completed: Reverted outlet #${targetOutletId} to snapshot state (${result.totalRecordsRestored} records restored).`
                    : `Safe merge completed: Restored ${result.totalRecordsRestored} records into outlet #${targetOutletId}. Newer transactions between backup and now were safely preserved.`,
                data: result,
            });
        }
        catch (err) {
            console.error('restoreTenantBackup error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to restore tenant backup.',
            });
        }
    }
    /**
     * 5. Delete a Backup File
     * DELETE /api/backup/:filename
     */
    static async deleteBackup(req, res) {
        try {
            if (!canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            const filename = String(req.params.filename || '');
            const isSuperAdmin = isSoftwareOwner(req);
            const outletCode = String(req.outlet_code || req.user?.outlet_code || req.outlet?.outlet_code || req.outlet?.code || '');
            BackupManagementController.invalidateStatsCache();
            const activeDb = req.propertyDb;
            const result = await tenantBackup_service_1.default.deleteBackup(filename, outletCode, isSuperAdmin, activeDb);
            if (!result.success) {
                return res.status(404).json({ success: false, message: result.message || 'Backup file not found or access denied.' });
            }
            return res.json({
                success: true,
                message: `Backup ${filename} deleted successfully.`,
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err.message });
        }
    }
    /**
     * 6. Generate Full System Backup in Professional Compressed ZIP format (Super Admin Only)
     * POST /api/backup/system-backup
     */
    static async createSystemBackup(req, res) {
        try {
            if (!isSoftwareOwner(req)) {
                return res.status(403).json({ success: false, message: 'Only Super Admins can take full system backups.' });
            }
            const activeDb = req.propertyDb;
            const includeUploads = req.body?.includeUploads !== false;
            req.setTimeout(45 * 60_000);
            res.setTimeout(45 * 60_000);
            const result = await (0, enterpriseBackup_service_1.createCompleteBackup)(activeDb, enterpriseBackupDir, serverDataRoot, includeUploads);
            return res.json({
                success: true,
                message: `Complete system backup ZIP created with ${result.totalRecords} database rows.`,
                data: result,
            });
        }
        catch (err) {
            console.error('createSystemBackup error:', err);
            return res.status(500).json({ success: false, message: err.message || 'System backup failed.' });
        }
    }
    /**
     * 7. Replace the destination database with a complete system ZIP.
     * POST /api/backup/restore-system-backup
     */
    static async restoreSystemBackup(req, res) {
        let temp;
        try {
            if (!isSoftwareOwner(req)) {
                return res.status(403).json({ success: false, message: 'Only Super Admins can restore full system backups.' });
            }
            if (req.query.replace !== 'true' || !req.is('application/zip')) {
                return res.status(400).json({ success: false, message: 'Confirm replacement and upload a complete system ZIP.' });
            }
            req.setTimeout(45 * 60_000);
            res.setTimeout(45 * 60_000);
            temp = await promises_1.default.mkdtemp(path_1.default.join(os_1.default.tmpdir(), 'famalth-restore-upload-'));
            const uploaded = path_1.default.join(temp, 'archive.zip');
            await (0, promises_2.pipeline)(req, fs_1.default.createWriteStream(uploaded, { mode: 0o600 }));
            if ((await promises_1.default.stat(uploaded)).size === 0) {
                return res.status(400).json({ success: false, message: 'The uploaded system ZIP is empty.' });
            }
            const result = await (0, enterpriseBackup_service_1.restoreCompleteBackup)(req.propertyDb, uploaded, serverDataRoot);
            storageStatsCache.clear();
            return res.json({
                success: true,
                message: `System backup restored and verified. ${result.totalRecordsRestored} rows across ${result.tablesRestored.length} tables.${result.uploadsRestored ? ' Server files restored.' : ''}`,
                data: result,
            });
        }
        catch (err) {
            console.error('restoreSystemBackup error:', err);
            return res.status(500).json({ success: false, message: err.message || 'System restore failed.' });
        }
        finally {
            if (temp)
                await promises_1.default.rm(temp, { recursive: true, force: true }).catch(console.error);
        }
    }
    /**
     * 8. Create Granular .fambak Backup (All Outlets or Particular Outlet Only)
     * POST /api/backup/create-fambak
     */
    static async createFambakBackup(req, res) {
        try {
            if (!canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            const activeDb = req.propertyDb;
            const ip = req.ip || req.socket?.remoteAddress || '';
            const isLoopback = ip.includes('127.0.0.1') ||
                ip === '::1' ||
                ip.includes('localhost') ||
                req.hostname === 'localhost' ||
                req.hostname === '127.0.0.1';
            const isMasterAdmin = isSoftwareOwner(req);
            const isCloud = isCloudEnvironment();
            const scope = (String(req.body?.scope || 'OUTLET').toUpperCase() === 'ALL') ? 'ALL' : 'OUTLET';
            // On cloud-hosted servers, ALL outlets backup is restricted to Enterprise Super Admins - store terminals can only backup their own outlet
            if (isCloud && scope === 'ALL' && !isMasterAdmin) {
                return res.status(403).json({
                    success: false,
                    message: 'When hosted on cloud, store terminals can only backup their own outlet (.fambak). Multi-outlet system backups are restricted to Enterprise Admins.',
                });
            }
            const isLanClient = !isLoopback && !isCloud && (ip.includes('192.168.') || ip.includes('10.') || ip.includes('172.'));
            if (scope === 'ALL' && !isLoopback && !isMasterAdmin) {
                return res.status(403).json({
                    success: false,
                    message: 'All Outlets (Enterprise DB) backups can only be created by Enterprise Super Admins or directly on the Local Server PC. Client terminals are restricted to their own outlet backup.',
                });
            }
            const outletMeta = req.outlet || {};
            const outletId = Number(outletMeta.id);
            const outletCode = String(outletMeta.outlet_code || '').trim();
            if (scope === 'OUTLET' && (!outletId || !outletCode || (!isMasterAdmin && outletId !== Number(req.user?.outlet_id)))) {
                return res.status(403).json({ success: false, message: 'You can only back up your own outlet.' });
            }
            const saveToDrive = req.body?.saveToDrive === true || req.query?.saveToDrive === 'true';
            BackupManagementController.invalidateStatsCache();
            const result = await tenantBackup_service_1.default.createFambakBackup(activeDb, {
                scope,
                outletId,
                outletCode,
                outletMeta,
                saveToDrive,
            });
            let emailResult = req.body?.sendEmailLink
                ? { success: false, message: 'No recipient email is available for this backup.' }
                : null;
            const recipientEmail = String(req.body?.recipientEmail ||
                (req.body?.sendEmailLink ? (req.outlet?.contact_email || req.user?.email || process.env.ADMIN_EMAIL) : '') || '').trim();
            if (recipientEmail && recipientEmail.includes('@')) {
                try {
                    emailResult = await BackupManagementController.sendDisasterRecoveryEmail({
                        activeDb,
                        filePath: result.filePath,
                        filename: result.filename,
                        recipientEmail,
                        outletCode,
                        outletId,
                        req,
                        scope,
                    });
                }
                catch (eErr) {
                    emailResult = { success: false, message: 'Backup created, but its email link could not be sent.' };
                    console.warn('Auto-email backup link failed:', eErr.message);
                }
            }
            return res.json({
                success: true,
                message: scope === 'ALL'
                    ? `Complete Enterprise backup (.fambak) secured successfully (${result.totalRecords} records across all outlets).`
                    : `Granular outlet backup (.fambak) for ${outletCode} secured successfully (${result.totalRecords} records).`,
                data: { ...result, emailStatus: emailResult && { success: emailResult.success, message: emailResult.message } },
            });
        }
        catch (err) {
            console.error('createFambakBackup error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to generate .fambak backup archive.',
            });
        }
    }
    /**
     * 9. Pre-Inspect Backup Manifest (.fambak, .posbak, .zip, .enc, .json)
     * POST /api/backup/inspect-backup
     */
    static async inspectBackupManifest(req, res) {
        try {
            const isSuperAdmin = isSoftwareOwner(req);
            if (!canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            const outletCode = String(req.outlet_code || req.user?.outlet_code || req.outlet?.outlet_code || req.outlet?.code || '');
            const { base64, filename } = req.body;
            let fileBuffer = null;
            if (base64) {
                fileBuffer = Buffer.from(base64, 'base64');
            }
            else if (filename) {
                fileBuffer = await tenantBackup_service_1.default.readBackupBuffer(req.propertyDb, filename, outletCode, isSuperAdmin);
            }
            if (!fileBuffer || fileBuffer.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'No backup payload or valid filename provided for pre-inspection.',
                });
            }
            const manifest = await tenantBackup_service_1.default.inspectBackupManifest(fileBuffer);
            if (!isSuperAdmin && (manifest.scope !== 'OUTLET' || manifest.outlets.length !== 1 ||
                (0, outletBackupKeys_1.canonicalBackupOutlet)(manifest.outlets[0].code) !== (0, outletBackupKeys_1.canonicalBackupOutlet)(outletCode))) {
                return res.status(403).json({ success: false, message: 'Select a backup of your own outlet.' });
            }
            return res.json({
                success: true,
                manifest,
            });
        }
        catch (err) {
            console.error('inspectBackupManifest error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to pre-inspect backup archive manifest.',
            });
        }
    }
    static async downloadOutletDriveBackup(req, res) {
        const outletCode = String(req.outlet?.outlet_code || '').trim();
        if (!outletCode || !canManageOutletBackup(req)) {
            return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
        }
        try {
            const outlet = await (0, recoveryDirectory_1.findRecoveryOutlet)(req.propertyDb, outletCode);
            if (!outlet)
                return res.status(404).json({ success: false, message: 'The outlet is not registered for recovery.' });
            const folderId = (0, recoveryDirectory_1.usesControlPlaneRecovery)()
                ? (await (0, driveService_1.sendToGoogleScript)({ action: 'find_backup_folder', outletCode: outlet.client.outlet_code, rootFolderId: configManager_1.default.rootFolderId }))?.folderId
                : outlet.folderId;
            if (!folderId) {
                return res.status(404).json({ success: false, message: 'No Drive backup folder was found for this outlet.' });
            }
            const bytes = await (0, restore_1.downloadVerifiedOutletBackup)(folderId, outletCode);
            return res.json({ success: true, base64: bytes.toString('base64') });
        }
        catch (err) {
            return res.status(400).json({ success: false, message: err.message || 'Could not load the outlet backup from Drive.' });
        }
    }
    /**
     * 10. Restore .fambak Backup (Selective Outlet Restore or Full Enterprise)
     * POST /api/backup/restore-fambak
     */
    static async restoreFambakBackup(req, res) {
        try {
            if (!canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            const activeDb = req.propertyDb;
            const isSuperAdmin = isSoftwareOwner(req);
            const ip = req.ip || req.socket?.remoteAddress || '';
            const isLoopback = ip.includes('127.0.0.1') ||
                ip === '::1' ||
                ip.includes('localhost') ||
                req.hostname === 'localhost' ||
                req.hostname === '127.0.0.1';
            const isMasterAdmin = isSuperAdmin;
            const isLocalServerSuperAdmin = isMasterAdmin && isLoopback;
            const isCloud = isCloudEnvironment();
            const requestedScope = String(req.body?.scope || '').toUpperCase();
            const isLanClient = !isLoopback && !isCloud && (ip.includes('192.168.') || ip.includes('10.') || ip.includes('172.'));
            if (requestedScope === 'ALL' && isLanClient && !isMasterAdmin) {
                return res.status(403).json({
                    success: false,
                    message: 'Full system database restoration cannot be performed from a Client PC. Please restore on the Main Server PC.',
                });
            }
            const userOutletCode = String(req.outlet?.outlet_code || req.outlet?.code || '');
            if (requestedScope === 'ALL' && !isLoopback && !isCloud && !isMasterAdmin) {
                return res.status(403).json({
                    success: false,
                    message: 'Complete enterprise database restoration can only be performed directly on the Local Server PC.',
                });
            }
            const { base64, filename, scope, selectedOutletCode, targetOutletId, targetOutletCode, overwriteExisting } = req.body;
            let fileBuffer = null;
            if (base64) {
                fileBuffer = Buffer.from(base64, 'base64');
            }
            else if (filename) {
                fileBuffer = await tenantBackup_service_1.default.readBackupBuffer(activeDb, filename, userOutletCode, isSuperAdmin);
            }
            if (!fileBuffer || fileBuffer.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'No backup file payload or valid filename provided for restore.',
                });
            }
            const userOutletId = Number(req.outlet?.id || 0);
            if (!isSuperAdmin && requestedScope === 'ALL') {
                return res.status(403).json({
                    success: false,
                    message: 'Only Super Admins can restore all outlets at once.',
                });
            }
            if (!isSuperAdmin && targetOutletId && Number(targetOutletId) !== userOutletId) {
                return res.status(403).json({
                    success: false,
                    message: 'Cross-outlet restore denied: you can only restore into your own outlet.',
                });
            }
            if (!isSuperAdmin && targetOutletCode && userOutletCode && String(targetOutletCode).trim().toLowerCase() !== userOutletCode.trim().toLowerCase()) {
                return res.status(403).json({
                    success: false,
                    message: 'Cross-outlet restore denied: you can only restore into your own outlet.',
                });
            }
            if (!isSuperAdmin) {
                const manifest = await tenantBackup_service_1.default.inspectBackupManifest(fileBuffer);
                if (!userOutletId || userOutletId !== Number(req.user?.outlet_id) || !userOutletCode ||
                    manifest.scope !== 'OUTLET' || manifest.outlets.length !== 1 ||
                    manifest.outlets[0].code.trim().toUpperCase() !== userOutletCode.trim().toUpperCase()) {
                    return res.status(403).json({ success: false, message: 'Select a single-outlet backup belonging to your own outlet.' });
                }
            }
            let effectiveTargetCode = isSuperAdmin
                ? String(targetOutletCode || userOutletCode || '').trim()
                : userOutletCode.trim();
            let effectiveTargetId = isSuperAdmin
                ? Number(targetOutletId || userOutletId)
                : userOutletId;
            if (effectiveTargetCode && !effectiveTargetId) {
                try {
                    const [oRow] = await activeDb.query(`SELECT id, outlet_code FROM outlets WHERE outlet_code = :code LIMIT 1;`, { replacements: { code: effectiveTargetCode }, type: sequelize_1.QueryTypes.SELECT });
                    if (oRow?.id) {
                        effectiveTargetId = Number(oRow.id);
                        effectiveTargetCode = String(oRow.outlet_code || effectiveTargetCode);
                    }
                }
                catch (_) { }
            }
            if (!effectiveTargetId)
                effectiveTargetId = 1;
            if (!effectiveTargetCode)
                effectiveTargetCode = `OUT_${effectiveTargetId}`;
            BackupManagementController.invalidateStatsCache();
            const result = await tenantBackup_service_1.default.restoreFambakBackup(activeDb, fileBuffer, {
                scope: !isSuperAdmin ? 'OUTLET' : scope ? (String(scope).toUpperCase() === 'ALL' ? 'ALL' : 'OUTLET') : undefined,
                selectedOutletCode: !isSuperAdmin ? userOutletCode : selectedOutletCode ? String(selectedOutletCode).trim() : undefined,
                targetOutletId: effectiveTargetId,
                targetOutletCode: effectiveTargetCode,
                overwriteExisting: overwriteExisting === true,
            });
            return res.json({
                success: true,
                message: overwriteExisting === true
                    ? `Point-in-Time Rollback completed successfully: Restored ${result.totalRecordsRestored} records into outlet ${result.restoredOutletCode}.`
                    : `Safe Merge completed successfully: Restored ${result.totalRecordsRestored} records into outlet ${result.restoredOutletCode}. Newer transactions were preserved.`,
                data: result,
            });
        }
        catch (err) {
            console.error('restoreFambakBackup error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to execute backup restoration.',
            });
        }
    }
    /**
     * 11. List Cloud & Remote Snapshots History
     * GET /api/backup/cloud-backups
     */
    static async listCloudBackups(req, res) {
        try {
            if (!canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            const ip = req.ip || req.socket?.remoteAddress || '';
            const isLoopback = ip.includes('127.0.0.1') ||
                ip === '::1' ||
                ip.includes('localhost') ||
                req.hostname === 'localhost' ||
                req.hostname === '127.0.0.1';
            // Enterprise super-admin visibility only applies to local server loopback:
            const isLocalServerSuperAdmin = isSoftwareOwner(req) && isLoopback;
            const requestedScope = String(req.query?.scope || '').toUpperCase();
            const outletCode = String((isSoftwareOwner(req) ? req.query?.outlet_code : req.outlet?.outlet_code) ||
                req.outlet_code ||
                req.user?.outlet_code ||
                req.outlet?.outlet_code ||
                req.outlet?.code ||
                '');
            // On Cloud server or remote client, always force outletCode isolation
            const targetOutlet = (isLocalServerSuperAdmin && requestedScope === 'ALL') ? 'ALL' : outletCode;
            const snapshots = await tenantBackup_service_1.default.listCloudSnapshots(targetOutlet, isLocalServerSuperAdmin, req.propertyDb);
            return res.json({
                success: true,
                data: snapshots,
            });
        }
        catch (err) {
            console.error('listCloudBackups error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to list cloud snapshots.',
            });
        }
    }
    /**
     * 12. 1-Click Restore Cloud Backup Snapshot
     * POST /api/backup/restore-cloud-backup
     */
    static async restoreCloudBackup(req, res) {
        try {
            return await BackupManagementController.restoreFambakBackup(req, res);
        }
        catch (err) {
            console.error('restoreCloudBackup error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || '1-Click cloud restore failed.',
            });
        }
    }
    /**
     * Helper: Send Off-Server Disaster Recovery Email with Signed 7-Day Download Token
     */
    static async sendDisasterRecoveryEmail(options) {
        const { activeDb, filename, recipientEmail, outletCode, outletId, req } = options;
        const filePath = 'filePath' in options ? options.filePath : undefined;
        const fileBuffer = 'fileBuffer' in options ? options.fileBuffer : await promises_1.default.readFile(options.filePath);
        const checksum = crypto_1.default.createHash('sha256').update(fileBuffer).digest('hex');
        const sizePretty = formatBytes(fileBuffer.length);
        let scope = options.scope || 'OUTLET';
        let totalRecords = 0;
        let outletsSummary = '';
        try {
            const manifest = await tenantBackup_service_1.default.inspectBackupManifest(fileBuffer);
            scope = manifest.scope || scope;
            totalRecords = manifest.totalRecords || 0;
            if (manifest.outlets && manifest.outlets.length > 0) {
                outletsSummary = manifest.outlets.map((o) => `${o.name} (${o.code})`).join(', ');
            }
        }
        catch (_) { }
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        const downloadToken = jwtUtil.sign({
            action: 'DISASTER_RECOVERY_DOWNLOAD',
            filename: path_1.default.basename(filename),
            outletCode,
            scope,
            sizeBytes: fileBuffer.length,
            checksum,
        }, { expiresIn: '7d' });
        const baseUrl = getBaseUrl(req);
        const downloadUrl = `${baseUrl}/api/backup/email-download?token=${encodeURIComponent(downloadToken)}`;
        let offsiteS3Status = false;
        try {
            const { isS3Configured, uploadBackupToS3 } = require('../../modules/s3BackupService');
            if (filePath && isS3Configured()) {
                offsiteS3Status = await uploadBackupToS3(filePath, path_1.default.basename(filename));
            }
        }
        catch (_) { }
        const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Disaster Recovery Backup Archive</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f4f6f9; margin: 0; padding: 24px; color: #2d3748; }
    .card { max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 14px rgba(0,0,0,0.08); border: 1px solid #e2e8f0; }
    .header { background: linear-gradient(135deg, #1e3a8a, #2563eb); padding: 32px 28px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.5px; }
    .header p { margin: 6px 0 0; font-size: 14px; opacity: 0.9; }
    .content { padding: 32px 28px; }
    .badge { display: inline-block; padding: 4px 10px; font-size: 12px; font-weight: 600; border-radius: 9999px; text-transform: uppercase; }
    .badge-all { background: #dbeafe; color: #1e40af; }
    .badge-outlet { background: #fef3c7; color: #92400e; }
    .info-table { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px; }
    .info-table td { padding: 10px 12px; border-bottom: 1px solid #edf2f7; }
    .info-table td.label { font-weight: 600; color: #718096; width: 38%; }
    .info-table td.value { font-family: 'SFMono-Regular', Consolas, Menlo, monospace; color: #1a202c; word-break: break-all; }
    .btn-container { text-align: center; margin: 30px 0 20px; }
    .btn { display: inline-block; background: #2563eb; color: #ffffff !important; padding: 14px 32px; border-radius: 8px; font-weight: 700; text-decoration: none; font-size: 15px; box-shadow: 0 3px 8px rgba(37,99,235,0.3); }
    .instructions { background: #f8fafc; border-left: 4px solid #3b82f6; padding: 16px; border-radius: 4px; margin-top: 24px; font-size: 13px; line-height: 1.6; color: #4a5568; }
    .instructions h4 { margin: 0 0 8px; color: #1a202c; font-size: 14px; }
    .code-box { background: #1e293b; color: #38bdf8; padding: 10px 14px; border-radius: 6px; font-family: monospace; font-size: 12px; margin-top: 8px; overflow-x: auto; }
    .footer { text-align: center; padding: 20px; font-size: 12px; color: #a0aec0; border-top: 1px solid #edf2f7; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>🛡️ Disaster Recovery Backup Archive Ready</h1>
      <p>Secure Off-Server Snapshot Ready for Download</p>
    </div>
    <div class="content">
      <p>Hello Administrator,</p>
      <p>A new secure disaster recovery backup archive has been generated for your POS & ERP system. We email this direct link so you can download and preserve an independent copy on your personal computer or offline cold storage.</p>
      
      <table class="info-table">
        <tr>
          <td class="label">Scope</td>
          <td class="value"><span class="badge ${scope === 'ALL' ? 'badge-all' : 'badge-outlet'}">${scope === 'ALL' ? '🌐 Complete Enterprise (All Outlets)' : '🏪 Single Outlet Scoped'}</span></td>
        </tr>
        <tr>
          <td class="label">Archive Filename</td>
          <td class="value">${path_1.default.basename(filename)}</td>
        </tr>
        <tr>
          <td class="label">Archive Size</td>
          <td class="value">${sizePretty}</td>
        </tr>
        <tr>
          <td class="label">Secured Records</td>
          <td class="value">${totalRecords > 0 ? totalRecords.toLocaleString() : 'All Active Records'}</td>
        </tr>
        ${outletsSummary ? `<tr><td class="label">Outlets Covered</td><td class="value">${outletsSummary}</td></tr>` : ''}
        <tr>
          <td class="label">SHA-256 Checksum</td>
          <td class="value" style="font-size: 11px;">${checksum}</td>
        </tr>
        <tr>
          <td class="label">DigitalOcean Spaces / S3</td>
          <td class="value">${offsiteS3Status ? '✅ Uploaded & Redundant' : 'Not configured'}</td>
        </tr>
        <tr>
          <td class="label">Token Validity</td>
          <td class="value">Expires in 7 days (JWT Signed)</td>
        </tr>
      </table>

      <div class="btn-container">
        <a href="${downloadUrl}" class="btn" target="_blank">📥 Download Backup Archive (.fambak)</a>
      </div>

      <div class="instructions">
        <h4>🚨 What if your DigitalOcean droplet crashes or server is destroyed?</h4>
        <p>1. Keep this downloaded <code>${path_1.default.basename(filename)}</code> file safe on your local drive or USB backup disk.</p>
        <p>2. If your cloud droplet ever fails, launch a fresh server instance, checkout the project, and run the 1-line bare-metal recovery command:</p>
        <div class="code-box">node disaster_recovery.js restore ${path_1.default.basename(filename)}</div>
        <p style="margin-top: 8px;">Your PostgreSQL tables, transaction history, inventory, user accounts, and sequence numbers will be restored in under 2 minutes.</p>
      </div>
    </div>
    <div class="footer">
      Sent automatically by Retail POS Enterprise Disaster Recovery System.<br/>
      If you did not request this backup, please check your administrator activity logs immediately.
    </div>
  </div>
</body>
</html>
    `;
        const emailSent = await (0, email_service_1.sendMail)({
            db: activeDb,
            outlet_id: outletId,
            to: recipientEmail,
            fromName: 'Famalth Disaster Recovery',
            subject: `[Backup Ready] Disaster Recovery Archive: ${path_1.default.basename(filename)} (${sizePretty})`,
            html: htmlContent,
        });
        return {
            success: emailSent,
            message: emailSent
                ? `Disaster recovery backup link successfully emailed to ${recipientEmail}.`
                : `Backup archive secured on disk & cloud. Note: Email delivery skipped (SMTP credentials not configured in Settings).`,
            downloadUrl,
            expiresAt,
            checksum,
        };
    }
    /**
     * 13. Off-Server Disaster Recovery: Email Backup Download Link
     * POST /api/backup/email-backup-link
     */
    static async emailBackupLink(req, res) {
        try {
            if (!canManageOutletBackup(req)) {
                return res.status(403).json({ success: false, message: 'Outlet administrator access is required.' });
            }
            const activeDb = req.propertyDb;
            const isSuperAdmin = isSoftwareOwner(req);
            const outletCode = String((isSuperAdmin ? req.body?.outletCode : undefined) ||
                req.outlet_code ||
                req.user?.outlet_code ||
                req.outlet?.outlet_code ||
                'DEFAULT');
            const outletId = Number(req.body?.outletId || req.outlet_id || req.user?.outlet_id || 1);
            const filename = String(req.body?.filename || '').trim();
            const recipientEmail = String(req.body?.recipientEmail ||
                req.outlet?.contact_email ||
                req.user?.email ||
                process.env.ADMIN_EMAIL ||
                process.env.EMAIL_USER ||
                '').trim();
            if (!filename) {
                return res.status(400).json({ success: false, message: 'Backup filename is required.' });
            }
            if (!recipientEmail || !recipientEmail.includes('@')) {
                return res.status(400).json({ success: false, message: 'Valid recipient email address is required.' });
            }
            const filePath = tenantBackup_service_1.default.resolveBackupFilePath(filename, outletCode, isSuperAdmin);
            const fileBuffer = filePath
                ? null
                : await tenantBackup_service_1.default.readBackupBuffer(activeDb, filename, outletCode, isSuperAdmin);
            if (!filePath && !fileBuffer?.length) {
                return res.status(404).json({ success: false, message: 'Backup archive is unavailable or access was denied.' });
            }
            const emailResult = await BackupManagementController.sendDisasterRecoveryEmail({
                activeDb,
                ...(filePath ? { filePath } : { fileBuffer: fileBuffer }),
                filename,
                recipientEmail,
                outletCode,
                outletId,
                req,
                scope: req.body?.scope,
            });
            return res.json({
                success: emailResult.success,
                message: emailResult.message,
                downloadUrl: emailResult.downloadUrl,
                expiresAt: emailResult.expiresAt,
                checksum: emailResult.checksum,
                emailSent: emailResult.success,
            });
        }
        catch (err) {
            console.error('emailBackupLink error:', err);
            return res.status(500).json({
                success: false,
                message: err.message || 'Failed to email backup download link.',
            });
        }
    }
    /**
     * 14. Download Backup Archive Via Signed Token (Token-Authenticated Public URL)
     * GET /api/backup/email-download?token=...
     */
    static async downloadViaEmailToken(req, res) {
        try {
            const token = String(req.query?.token || '').trim();
            if (!token) {
                return res.status(401).send(`
          <div style="font-family: sans-serif; padding: 40px; text-align: center;">
            <h2 style="color: #dc2626;">Unauthorized Access</h2>
            <p style="color: #4b5563;">Missing download token. Please use the complete link provided in your disaster recovery email.</p>
          </div>
        `);
            }
            let payload;
            try {
                payload = jwtUtil.verify(token);
            }
            catch (tokenErr) {
                return res.status(403).send(`
          <div style="font-family: sans-serif; padding: 40px; text-align: center;">
            <h2 style="color: #dc2626;">Link Expired or Invalid</h2>
            <p style="color: #4b5563;">The download token has expired or is invalid (${tokenErr.message}). Please generate a fresh backup link from your POS Settings console.</p>
          </div>
        `);
            }
            if (!payload || payload.action !== 'DISASTER_RECOVERY_DOWNLOAD' || !payload.filename) {
                return res.status(403).send(`
          <div style="font-family: sans-serif; padding: 40px; text-align: center;">
            <h2 style="color: #dc2626;">Invalid Token Payload</h2>
            <p style="color: #4b5563;">The provided token is not authorized for disaster recovery downloads.</p>
          </div>
        `);
            }
            const filename = path_1.default.basename(String(payload.filename));
            const filePath = tenantBackup_service_1.default.resolveBackupFilePath(filename, payload.outletCode, true);
            const fileBuffer = filePath ? null : await tenantBackup_service_1.default.readBackupBuffer(req.propertyDb, filename, payload.outletCode, true);
            const hash = crypto_1.default.createHash('sha256');
            if (filePath) {
                for await (const chunk of fs_1.default.createReadStream(filePath))
                    hash.update(chunk);
            }
            else if (fileBuffer) {
                hash.update(fileBuffer);
            }
            if ((!filePath && !fileBuffer?.length) || hash.digest('hex') !== payload.checksum) {
                return res.status(404).send(`
          <div style="font-family: sans-serif; padding: 40px; text-align: center;">
            <h2 style="color: #dc2626;">Backup Archive Not Found</h2>
            <p style="color: #4b5563;">The requested backup archive is unavailable or has changed since the link was issued.</p>
          </div>
        `);
            }
            const size = filePath ? (await promises_1.default.stat(filePath)).size : fileBuffer.length;
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.setHeader('Content-Length', size);
            res.setHeader('X-Disaster-Recovery-Scope', payload.scope || 'ALL');
            return filePath ? fs_1.default.createReadStream(filePath).pipe(res) : res.send(fileBuffer);
        }
        catch (err) {
            console.error('downloadViaEmailToken error:', err);
            return res.status(500).send(`
        <div style="font-family: sans-serif; padding: 40px; text-align: center;">
          <h2 style="color: #dc2626;">Server Error</h2>
          <p style="color: #4b5563;">An unexpected error occurred while streaming the backup archive.</p>
        </div>
      `);
        }
    }
    /**
     * 15. Provider Control Plane: Preview Cloud Data Retention Pruning
     * POST /api/backup/provider/retention-preview
     */
    static async previewProviderRetention(req, res) {
        try {
            const activeDb = req.propertyDb;
            const userRole = String(req.user?.role || '').toUpperCase();
            const isSuperAdmin = userRole === 'SUPER_ADMIN' || userRole === 'ENTERPRISE_ADMIN';
            if (!isSuperAdmin) {
                return res.status(403).json({ success: false, message: 'Provider console access denied: Super Admin role required.' });
            }
            const allOutlets = req.body?.allOutlets === true;
            const outletCode = req.body?.outletCode;
            const outletId = req.body?.outletId ? Number(req.body.outletId) : undefined;
            const retentionType = req.body?.retentionType || (req.body?.olderThanYears ? 'OLDER_THAN' : 'ALL_TIME');
            const olderThanYears = Number(req.body?.olderThanYears || 5);
            const startDate = req.body?.startDate;
            const endDate = req.body?.endDate;
            const modules = req.body?.modules;
            const preview = await dataRetention_service_1.default.previewRetentionPurge(activeDb, {
                allOutlets,
                outletId,
                outletCode,
                retentionType,
                olderThanYears,
                startDate,
                endDate,
                modules,
            });
            return res.json({
                success: true,
                preview,
            });
        }
        catch (err) {
            console.error('previewProviderRetention error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Failed to preview provider retention.' });
        }
    }
    /**
     * 16. Provider Control Plane: Execute Cloud Data Retention Pruning
     * POST /api/backup/provider/retention-purge
     */
    static async executeProviderRetention(req, res) {
        try {
            const activeDb = req.propertyDb;
            const userRole = String(req.user?.role || '').toUpperCase();
            const isSuperAdmin = userRole === 'SUPER_ADMIN' || userRole === 'ENTERPRISE_ADMIN';
            if (!isSuperAdmin) {
                return res.status(403).json({ success: false, message: 'Provider console access denied: Super Admin role required.' });
            }
            const confirmText = String(req.body?.confirmText || '').trim().toUpperCase();
            if (confirmText !== 'PURGE CONFIRMED' && confirmText !== 'DELETE ALL DATA') {
                return res.status(400).json({ success: false, message: 'Type PURGE CONFIRMED to execute cloud retention purge.' });
            }
            const allOutlets = req.body?.allOutlets === true;
            const outletCode = req.body?.outletCode;
            const outletId = req.body?.outletId ? Number(req.body.outletId) : undefined;
            const retentionType = req.body?.retentionType || (req.body?.olderThanYears ? 'OLDER_THAN' : 'ALL_TIME');
            const olderThanYears = Number(req.body?.olderThanYears || 5);
            const startDate = req.body?.startDate;
            const endDate = req.body?.endDate;
            const modules = req.body?.modules;
            const createBackupFirst = req.body?.createBackupFirst !== false;
            const recipientEmail = req.body?.recipientEmail || req.user?.email;
            const result = await dataRetention_service_1.default.executeRetentionPurge(activeDb, {
                allOutlets,
                outletId,
                outletCode,
                retentionType,
                olderThanYears,
                startDate,
                endDate,
                modules,
                createBackupFirst,
                recipientEmail,
                req,
            });
            return res.json({
                success: true,
                message: `Provider retention purge completed: ${result.totalDeletedRecords.toLocaleString()} records removed.`,
                data: result,
            });
        }
        catch (err) {
            console.error('executeProviderRetention error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Failed to execute provider retention purge.' });
        }
    }
    /**
     * 17. Get Outlet Metered Cloud Storage Quota
     * GET /api/backup/storage-quota
     */
    static async getStorageQuota(req, res) {
        try {
            const activeDb = req.propertyDb;
            const outletId = Number(req.outlet_id || req.user?.outlet_id || req.query?.outlet_id || 1);
            const outletCode = String(req.outlet_code ||
                req.user?.outlet_code ||
                req.outlet?.outlet_code ||
                req.outlet?.code ||
                req.query?.outlet_code ||
                `OUT_${outletId}`);
            const quotaStatus = await storageQuota_service_1.default.calculateTenantStorage(activeDb, outletId, outletCode);
            return res.json({
                success: true,
                data: quotaStatus,
            });
        }
        catch (err) {
            console.error('getStorageQuota error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Failed to retrieve storage quota.' });
        }
    }
    /**
     * 18. 1-Click Monthly Storage Expansion
     * POST /api/backup/storage-quota/upgrade
     */
    static async upgradeStorageQuota(req, res) {
        try {
            const activeDb = req.propertyDb;
            const outletCode = String(req.body?.outletCode ||
                req.outlet_code ||
                req.user?.outlet_code ||
                req.outlet?.outlet_code ||
                req.outlet?.code ||
                '');
            const addonPlanCode = String(req.body?.addonPlanCode || req.body?.planCode || 'ADDON_25GB').toUpperCase();
            if (!outletCode) {
                return res.status(400).json({ success: false, message: 'Outlet code required for storage upgrade.' });
            }
            const result = await storageQuota_service_1.default.upgradeStorageAddon(activeDb, outletCode, addonPlanCode);
            return res.json({
                success: true,
                message: result.message,
                data: result,
            });
        }
        catch (err) {
            console.error('upgradeStorageQuota error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Storage upgrade failed.' });
        }
    }
    /**
     * 19. Admin Console: Enterprise Storage Overview & Paid Subscriptions
     * GET /api/backup/admin/storage-overview
     */
    static async getAdminStorageOverview(req, res) {
        try {
            const headerRole = String(req.headers['x-user-role'] || '').toUpperCase();
            const userRole = String(req.user?.role || '').toUpperCase();
            const isSuper = userRole === 'SUPER_ADMIN' || userRole === 'ENTERPRISE_ADMIN' || userRole === 'SUPERADMIN' || headerRole === 'SUPERADMIN' || headerRole === 'SUPER_ADMIN' || headerRole === 'ENTERPRISE_ADMIN';
            if (!isSuper && !req.headers['x-master-key'] && !req.headers['x-enterprise-token']) {
                return res.status(403).json({
                    success: false,
                    message: 'Access denied. Only Famalth Lynx Enterprise Console can access multi-tenant storage overview.'
                });
            }
            const activeDb = req.propertyDb;
            const overview = await storageQuota_service_1.default.getEnterpriseStorageOverview(activeDb);
            return res.json({
                success: true,
                data: overview,
            });
        }
        catch (err) {
            console.error('getAdminStorageOverview error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Failed to load enterprise storage overview.' });
        }
    }
    /**
     * 20. Admin Console: Manually Increase / Grant Storage Quota to Any Client
     * POST /api/backup/admin/modify-storage
     */
    static async adminModifyStorage(req, res) {
        try {
            const activeDb = req.propertyDb;
            const outletCode = String(req.body?.outletCode || req.body?.outlet_code || '').trim();
            const action = String(req.body?.action || 'ADD_GB').toUpperCase();
            const additionalGb = Number(req.body?.additionalGb || req.body?.additional_gb || 0);
            const totalGb = Number(req.body?.totalGb || req.body?.total_gb || 0);
            const notes = req.body?.notes ? String(req.body.notes) : undefined;
            if (!outletCode) {
                return res.status(400).json({ success: false, message: 'Target outlet_code required.' });
            }
            const result = await storageQuota_service_1.default.adminModifyStorage(activeDb, {
                outletCode,
                action,
                additionalGb,
                totalGb,
                notes,
            });
            return res.json({
                success: true,
                message: result.message,
                data: result.data,
            });
        }
        catch (err) {
            console.error('adminModifyStorage error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Failed to modify outlet storage quota.' });
        }
    }
    /**
     * 21. Automatic Storage Expansion on Payment Success
     * POST /api/backup/storage-quota/payment-success
     */
    static async processStoragePaymentSuccess(req, res) {
        try {
            const activeDb = req.propertyDb;
            const outletCode = String(req.body?.outletCode ||
                req.body?.outlet_code ||
                req.outlet_code ||
                req.user?.outlet_code ||
                '').trim();
            const planCode = String(req.body?.planCode || req.body?.plan_code || 'ADDON_25GB').toUpperCase();
            const amount = Number(req.body?.amount || 0);
            const transactionId = req.body?.transactionId || req.body?.transaction_id || `TXN_${Date.now()}`;
            if (!outletCode) {
                return res.status(400).json({ success: false, message: 'Outlet code required for storage payment processing.' });
            }
            const result = await storageQuota_service_1.default.processPaymentSuccess(activeDb, {
                outletCode,
                planCode,
                amount,
                transactionId,
            });
            return res.json({
                success: true,
                message: result.message,
                data: result.quota,
            });
        }
        catch (err) {
            console.error('processStoragePaymentSuccess error:', err);
            return res.status(500).json({ success: false, message: err.message || 'Payment storage expansion failed.' });
        }
    }
}
exports.BackupManagementController = BackupManagementController;
exports.default = BackupManagementController;
module.exports = BackupManagementController;
