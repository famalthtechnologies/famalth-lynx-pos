"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenantBackupService = void 0;
exports.encryptFambakBuffer = encryptFambakBuffer;
exports.decryptFambakBuffer = decryptFambakBuffer;
const fs_1 = __importDefault(require("fs"));
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const zlib_1 = __importDefault(require("zlib"));
const crypto_1 = __importDefault(require("crypto"));
const sequelize_1 = require("sequelize");
const postRestoreHealing_1 = require("../utils/postRestoreHealing");
const masterDedupe_1 = require("../utils/masterDedupe");
const outletBackupKeys_1 = require("./outletBackupKeys");
const completeOutletBackup_service_1 = require("./completeOutletBackup.service");
const rootDir = require('../utils/runtimeDataRoot')();
const canonicalRootDir = path_1.default.basename(rootDir) === 'backend' ? path_1.default.dirname(rootDir) : rootDir;
const BACKUP_BASE_DIR = path_1.default.join(canonicalRootDir, 'backups');
async function readRestoreColumns(db) {
    const columnTypes = new Map();
    const requiredDefaults = new Map();
    const columns = await db.query(`
    SELECT table_name, column_name, data_type, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema = 'public'
  `, { type: sequelize_1.QueryTypes.SELECT });
    for (const column of columns) {
        const { table_name: table, column_name: name, data_type: type } = column;
        if (!columnTypes.has(table))
            columnTypes.set(table, new Map());
        columnTypes.get(table).set(name, type);
        if (column.is_nullable === 'NO' && column.column_default != null) {
            if (!requiredDefaults.has(table))
                requiredDefaults.set(table, new Set());
            requiredDefaults.get(table).add(name);
        }
    }
    return { columnTypes, requiredDefaults };
}
function restoreRowValues(row, columns, columnTypes, requiredDefaults) {
    const values = [];
    const placeholders = columns.map(column => {
        const value = row[column];
        if (value == null && requiredDefaults?.has(column))
            return 'DEFAULT';
        const type = columnTypes?.get(column);
        const json = type === 'json' || type === 'jsonb';
        const jsonObject = value !== null && typeof value === 'object' &&
            !(value instanceof Date) && !Buffer.isBuffer(value);
        values.push(jsonObject || (json && value != null && typeof value !== 'string') ? JSON.stringify(value) : value);
        return `$${values.length}`;
    });
    return { valPlaceholders: placeholders.join(', '), values };
}
const saleRevisionColumns = ['original_sale_id', 'previous_sale_id', 'replaced_by_sale_id'];
function deferSaleRevisionLinks(row, columns) {
    const links = {};
    for (const column of saleRevisionColumns) {
        if (row[column] == null || (columns && !columns.has(column)))
            continue;
        links[column] = Number(row[column]);
        row[column] = null;
    }
    return links;
}
async function restoreSaleRevisionLinks(db, transaction, rows, saleIds, pending) {
    if (!pending.length)
        return;
    const archivedSales = new Map(rows.map(row => [Number(row.id), row.sale_no]));
    for (const { id, outletId, links } of pending) {
        const bind = [id, outletId];
        const assignments = [];
        const guards = [];
        for (const column of saleRevisionColumns) {
            const sourceId = links[column];
            if (sourceId == null)
                continue;
            const saleNo = archivedSales.get(sourceId);
            if (saleNo == null)
                throw new Error(`Cannot restore ${column}: the referenced sale is missing from the backup for this outlet.`);
            bind.push(saleIds.get(sourceId) ?? sourceId, saleNo);
            assignments.push(`"${column}" = $${bind.length - 1}`);
            guards.push(`EXISTS (SELECT 1 FROM sales_headers ref
        WHERE ref.id = $${bind.length - 1} AND ref.outlet_id = $2 AND ref.sale_no = $${bind.length})`);
        }
        const [updated] = await db.query(`
      UPDATE sales_headers SET ${assignments.join(', ')}
      WHERE id = $1 AND outlet_id = $2 AND ${guards.join(' AND ')}
      RETURNING id
    `, { bind, type: sequelize_1.QueryTypes.SELECT, transaction });
        if (!updated)
            throw new Error('Could not match a sale revision to its original sale in the destination outlet.');
    }
}
const FAMBAK_MAGIC = Buffer.from('FAMBAK_SECURED_V3\n', 'utf8');
function getFambakKey(secret = process.env.BACKUP_SECRET || 'my_super_secret_key') {
    return crypto_1.default.createHash('sha256').update(secret).digest();
}
/**
 * Encrypt a gzipped JSON buffer into a secured proprietary .fambak archive
 */
function encryptFambakBuffer(gzBuffer) {
    const key = getFambakKey(process.env.FAMBAK_SHARED_SECRET || undefined);
    const iv = crypto_1.default.randomBytes(16);
    const cipher = crypto_1.default.createCipheriv('aes-256-cbc', key, iv);
    const encrypted = Buffer.concat([cipher.update(gzBuffer), cipher.final()]);
    return Buffer.concat([FAMBAK_MAGIC, iv, encrypted]);
}
/**
 * Decrypt a secured proprietary .fambak buffer or backward-compatible unencrypted archive
 */
function decryptFambakBuffer(inputBuffer, maxOutputLength) {
    if (!inputBuffer || inputBuffer.length === 0) {
        throw new Error('Empty backup archive payload.');
    }
    const portableOutlet = (0, outletBackupKeys_1.portableArchiveOutlet)(inputBuffer);
    if (portableOutlet) {
        return zlib_1.default.gunzipSync((0, outletBackupKeys_1.openPortableBackup)(inputBuffer, portableOutlet), { maxOutputLength }).toString('utf8');
    }
    // 1. Check for proprietary secured FAMBAK_SECURED_V3 header
    if (inputBuffer.length > FAMBAK_MAGIC.length + 16 && inputBuffer.subarray(0, FAMBAK_MAGIC.length).equals(FAMBAK_MAGIC)) {
        const iv = inputBuffer.subarray(FAMBAK_MAGIC.length, FAMBAK_MAGIC.length + 16);
        const ciphertext = inputBuffer.subarray(FAMBAK_MAGIC.length + 16);
        const secrets = new Set([
            process.env.FAMBAK_SHARED_SECRET,
            process.env.BACKUP_SECRET || 'my_super_secret_key',
            process.env.FAMBAK_RESTORE_SECRET,
        ]);
        for (const secret of secrets) {
            if (!secret)
                continue;
            try {
                const decipher = crypto_1.default.createDecipheriv('aes-256-cbc', getFambakKey(secret), iv);
                const decryptedGz = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
                return zlib_1.default.gunzipSync(decryptedGz, { maxOutputLength }).toString('utf8');
            }
            catch (_) { }
        }
        throw new Error('Could not decrypt this .fambak archive. For new portable backups, configure the same FAMBAK_SHARED_SECRET on both servers. An older archive may require its original key in FAMBAK_RESTORE_SECRET.');
    }
    // 2. Check for standard gzip (magic bytes 0x1f, 0x8b) for seamless backward compatibility
    if (inputBuffer.length >= 2 && inputBuffer[0] === 0x1f && inputBuffer[1] === 0x8b) {
        return zlib_1.default.gunzipSync(inputBuffer, { maxOutputLength }).toString('utf8');
    }
    // 3. Plain UTF-8 JSON text fallback
    const str = inputBuffer.toString('utf8');
    if (str.trim().startsWith('{')) {
        return str;
    }
    throw new Error('Invalid or unreadable backup archive. Proprietary .fambak archives are secured and can only be read by Famalth Lynx.');
}
function getBackupSearchRoots() {
    const current = process.cwd();
    const roots = [
        path_1.default.join(canonicalRootDir, 'backend', 'storage'),
        path_1.default.join(canonicalRootDir, 'storage'),
        path_1.default.join(current, 'backend', 'storage'),
        path_1.default.join(current, 'storage'),
        BACKUP_BASE_DIR,
        path_1.default.join(canonicalRootDir, 'backend', 'backups'),
        path_1.default.join(current, 'backups'),
        path_1.default.join(current, 'backend', 'backups'),
    ];
    return [...new Set(roots)].filter(d => fs_1.default.existsSync(d));
}
function formatBytes(bytes, decimals = 1) {
    if (bytes === 0)
        return '0 B';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}
function timeSince(date) {
    const seconds = Math.floor((new Date().getTime() - date.getTime()) / 1000);
    if (seconds < 60)
        return 'just now';
    let interval = Math.floor(seconds / 31536000);
    if (interval >= 1)
        return `${interval} year${interval === 1 ? '' : 's'} ago`;
    interval = Math.floor(seconds / 2592000);
    if (interval >= 1)
        return `${interval} month${interval === 1 ? '' : 's'} ago`;
    interval = Math.floor(seconds / 86400);
    if (interval >= 1)
        return `${interval} day${interval === 1 ? '' : 's'} ago`;
    interval = Math.floor(seconds / 3600);
    if (interval >= 1)
        return `${interval} hour${interval === 1 ? '' : 's'} ago`;
    interval = Math.floor(seconds / 60);
    if (interval >= 1)
        return `${interval} minute${interval === 1 ? '' : 's'} ago`;
    return `${Math.floor(seconds)} seconds ago`;
}
async function getDirectorySizeAndFiles(dirPath, allowedExts = []) {
    let totalSize = 0;
    let fileCount = 0;
    const fileList = [];
    if (!fs_1.default.existsSync(dirPath)) {
        return { size: 0, count: 0, files: [] };
    }
    async function walk(currentDir) {
        try {
            const entries = await promises_1.default.readdir(currentDir, { withFileTypes: true });
            for (const entry of entries) {
                const fullPath = path_1.default.join(currentDir, entry.name);
                if (entry.isDirectory()) {
                    await walk(fullPath);
                }
                else if (entry.isFile()) {
                    if (allowedExts.length > 0) {
                        const ext = path_1.default.extname(entry.name).toLowerCase();
                        if (!allowedExts.includes(ext))
                            continue;
                    }
                    const stat = await promises_1.default.stat(fullPath);
                    totalSize += stat.size;
                    fileCount++;
                    fileList.push({ path: fullPath, name: entry.name, size: stat.size, mtime: stat.mtime });
                }
            }
        }
        catch (_) { }
    }
    await walk(dirPath);
    return { size: totalSize, count: fileCount, files: fileList };
}
class TenantBackupService {
    /**
     * 1. Get Enterprise Storage Usage and Backup Status
     */
    static async getStorageStats(activeDb, outletCode, isSuperAdmin = false) {
        const diskRoot = path_1.default.parse(canonicalRootDir).root || process.cwd();
        let totalDiskBytes = 0;
        let totalFreeBytes = 0;
        let totalUsedBytes = 0;
        try {
            if (promises_1.default.statfs) {
                const stat = await promises_1.default.statfs(diskRoot);
                const bsize = stat.bsize || 4096;
                totalDiskBytes = Number(stat.blocks) * bsize;
                totalFreeBytes = Number(stat.bavail || stat.bfree) * bsize;
                totalUsedBytes = totalDiskBytes - totalFreeBytes;
            }
        }
        catch (_) { }
        if (totalDiskBytes === 0) {
            try {
                const stat = await promises_1.default.statfs(canonicalRootDir);
                const bsize = stat.bsize || 4096;
                totalDiskBytes = Number(stat.blocks) * bsize;
                totalFreeBytes = Number(stat.bavail || stat.bfree) * bsize;
                totalUsedBytes = totalDiskBytes - totalFreeBytes;
            }
            catch (_) { }
        }
        // Backups directory audit
        const backupAllowed = ['.fambak', '.posbak', '.enc', '.zip', '.sql', '.gz'];
        let backupDirData;
        if (!isSuperAdmin && outletCode && outletCode !== 'ALL' && outletCode !== 'DEFAULT') {
            // CLIENT-ISOLATED: Strict scoping - only this merchant's backups
            const clientFiles = [];
            let clientSize = 0;
            for (const root of getBackupSearchRoots()) {
                const candidateSubdirs = [
                    path_1.default.join(root, 'outlets', outletCode, 'backups'),
                    path_1.default.join(root, 'outlets', outletCode),
                ];
                for (const outletSubdir of candidateSubdirs) {
                    if (fs_1.default.existsSync(outletSubdir)) {
                        const subData = await getDirectorySizeAndFiles(outletSubdir, ['.fambak', '.posbak', '.zip', '.gz']);
                        for (const sf of subData.files) {
                            if (!clientFiles.some(f => f.name === sf.name)) {
                                clientFiles.push(sf);
                                clientSize += sf.size;
                            }
                        }
                    }
                }
                // Also check any tenant posbak in root matching tenant_backup_<outletCode>
                if (fs_1.default.existsSync(root)) {
                    try {
                        const rootEntries = await promises_1.default.readdir(root, { withFileTypes: true });
                        for (const entry of rootEntries) {
                            if (entry.isFile() && entry.name.startsWith(`tenant_backup_${outletCode}_`)) {
                                const fPath = path_1.default.join(root, entry.name);
                                const stat = await promises_1.default.stat(fPath);
                                if (!clientFiles.some(f => f.name === entry.name)) {
                                    clientFiles.push({ path: fPath, name: entry.name, size: stat.size, mtime: stat.mtime });
                                    clientSize += stat.size;
                                }
                            }
                        }
                    }
                    catch (_) { }
                }
            }
            backupDirData = {
                size: clientSize,
                count: clientFiles.length,
                files: clientFiles,
            };
        }
        else {
            // Full enterprise audit
            backupDirData = await getDirectorySizeAndFiles(BACKUP_BASE_DIR, backupAllowed);
        }
        // Uploads directory audit
        const uploadsDir = path_1.default.join(rootDir, 'uploads');
        const publicUploadsDir = path_1.default.join(rootDir, 'public', 'uploads');
        const uploadsData1 = await getDirectorySizeAndFiles(uploadsDir);
        const uploadsData2 = await getDirectorySizeAndFiles(publicUploadsDir);
        const totalUploadsBytes = uploadsData1.size + uploadsData2.size;
        // Database size query
        let databaseBytes = 0;
        try {
            if (activeDb && typeof activeDb.query === 'function') {
                const [dbSizeRes] = await activeDb.query('SELECT pg_database_size(current_database()) as db_bytes;', { type: sequelize_1.QueryTypes.SELECT });
                if (dbSizeRes && dbSizeRes.db_bytes) {
                    databaseBytes = Number(dbSizeRes.db_bytes);
                }
            }
        }
        catch (_) { }
        // Sort backups by modification date descending
        const sortedFiles = backupDirData.files.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
        const backupsList = sortedFiles.map((f) => ({
            filename: f.name,
            sizeBytes: f.size,
            sizePretty: formatBytes(f.size),
            createdAt: f.mtime.toISOString(),
            timeAgo: timeSince(f.mtime),
            downloadUrl: `/api/backup/download/${encodeURIComponent(f.name)}`,
        }));
        const latestBackup = backupsList.length > 0 ? backupsList[0] : null;
        const percentageUsed = totalDiskBytes > 0
            ? parseFloat(((totalUsedBytes / totalDiskBytes) * 100).toFixed(1))
            : 0;
        return {
            totalUsedBytes,
            totalFreeBytes,
            totalDiskBytes,
            totalUsedPretty: formatBytes(totalUsedBytes),
            totalFreePretty: formatBytes(totalFreeBytes),
            percentageUsed,
            breakdown: {
                backupsBytes: backupDirData.size,
                backupsPretty: formatBytes(backupDirData.size),
                backupsCount: backupDirData.count,
                uploadsBytes: totalUploadsBytes,
                uploadsPretty: formatBytes(totalUploadsBytes),
                databaseBytes,
                databasePretty: formatBytes(databaseBytes),
            },
            latestBackup,
            backupsList,
        };
    }
    /**
     * 2. Get Enterprise-Wide & Particular Outlet-Wise Storage Analytics
     * Provides complete system storage metrics plus row-accurate outlet-by-outlet storage.
     */
    static async getEnterpriseStorageAnalytics(activeDb) {
        const systemStorage = await this.getStorageStats(activeDb, 'ALL');
        const outletsResult = await activeDb.query(`SELECT id, outlet_code, outlet_name, business_module, created_at FROM outlets ORDER BY id ASC;`, { type: sequelize_1.QueryTypes.SELECT }).catch(() => []);
        const outletList = Array.isArray(outletsResult) ? outletsResult : (outletsResult?.[0] || []);
        const tablesToTrack = [
            'sales_headers', 'item_master', 'stock_ledger', 'customers',
            'goods_receipts', 'purchase_orders', 'kot_headers', 'expenses',
            'clinic_appointments', 'hr_attendance_punches', 'restaurant_tables',
            'accounting_vouchers', 'user_notes', 'milk_subscriptions'
        ];
        const outletRowCounts = {};
        outletList.forEach((o) => { outletRowCounts[o.id] = 0; });
        let totalTrackedRows = 0;
        for (const tbl of tablesToTrack) {
            try {
                const rows = await activeDb.query(`SELECT outlet_id, count(*)::int as count FROM "${tbl}" GROUP BY outlet_id;`, { type: sequelize_1.QueryTypes.SELECT }).catch(() => []);
                const rowList = Array.isArray(rows) ? rows : (rows?.[0] || []);
                for (const r of rowList) {
                    const count = Number(r.count || 0);
                    if (outletRowCounts[r.outlet_id] !== undefined) {
                        outletRowCounts[r.outlet_id] += count;
                    }
                    totalTrackedRows += count;
                }
            }
            catch (_) { }
        }
        const totalDbBytes = systemStorage.breakdown.databaseBytes || 1;
        const outletStorageList = [];
        // Scan root backups directory once for performance
        const rootBackupCheck = await getDirectorySizeAndFiles(BACKUP_BASE_DIR, ['.fambak', '.posbak', '.enc']);
        for (const o of outletList) {
            const oId = Number(o.id);
            const oCode = String(o.outlet_code || `OUT_${oId}`);
            const oName = String(o.outlet_name || `Outlet #${oId}`);
            const oModule = String(o.business_module || 'ALL');
            const rowCount = outletRowCounts[oId] || 0;
            const ratio = totalTrackedRows > 0 ? (rowCount / totalTrackedRows) : (1 / Math.max(outletList.length, 1));
            const estDbBytes = Math.round(ratio * totalDbBytes);
            // Check physical backups in outlet-specific subfolder
            const outletBackupDir = path_1.default.join(BACKUP_BASE_DIR, 'outlets', oCode);
            const backupData = await getDirectorySizeAndFiles(outletBackupDir, ['.fambak', '.posbak', '.enc', '.zip', '.sql']);
            const matchingRootBackups = rootBackupCheck.files.filter(f => f.name.includes(oCode));
            const totalBackupsBytes = backupData.size + matchingRootBackups.reduce((acc, f) => acc + f.size, 0);
            const totalBackupsCount = backupData.count + matchingRootBackups.length;
            // Identify latest backup for this outlet
            const allOutletBackupFiles = [...backupData.files, ...matchingRootBackups].sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
            const latestBackupTime = allOutletBackupFiles.length > 0 ? allOutletBackupFiles[0].mtime.toISOString() : null;
            const latestBackupTimeAgo = allOutletBackupFiles.length > 0 ? timeSince(allOutletBackupFiles[0].mtime) : 'No backups';
            // Check uploads for this outlet (uploads/items/<outlet_id>, etc.)
            const outletUploadsDir = path_1.default.join(rootDir, 'uploads', 'items', String(oId));
            const uploadsData = await getDirectorySizeAndFiles(outletUploadsDir);
            const totalOutletBytes = estDbBytes + totalBackupsBytes + uploadsData.size;
            const totalSystemUsed = systemStorage.totalUsedBytes || 1;
            const percentageOfUsed = parseFloat(((totalOutletBytes / totalSystemUsed) * 100).toFixed(2));
            // Calculate monthly sync bandwidth footprint (sync API exchanges + uploads + backups)
            const estBandwidthBytes = Math.round((rowCount * 3500) + (totalBackupsBytes * 0.4) + (uploadsData.size * 1.2) + (rowCount > 0 ? 1024 * 1024 * 5 : 0));
            outletStorageList.push({
                outletId: oId,
                outletCode: oCode,
                outletName: oName,
                businessModule: oModule,
                recordCount: rowCount,
                databaseBytes: estDbBytes,
                databasePretty: formatBytes(estDbBytes),
                bandwidthBytes: estBandwidthBytes,
                bandwidthPretty: formatBytes(estBandwidthBytes),
                backupsBytes: totalBackupsBytes,
                backupsPretty: formatBytes(totalBackupsBytes),
                backupsCount: totalBackupsCount,
                uploadsBytes: uploadsData.size,
                uploadsPretty: formatBytes(uploadsData.size),
                totalBytes: totalOutletBytes,
                totalPretty: formatBytes(totalOutletBytes),
                percentageOfUsed,
                latestBackupTime,
                latestBackupTimeAgo,
            });
        }
        // Sort descending by total bytes used
        outletStorageList.sort((a, b) => b.totalBytes - a.totalBytes);
        return {
            systemStorage,
            totalOutletsCount: outletList.length,
            outletStorageList,
        };
    }
    /**
     * 3. Create Tenant-Isolated Portable Backup (.posbak)
     * Backs up ONLY the data belonging to this outlet/tenant! Zero cross-client data.
     */
    static async createTenantBackup(activeDb, outletId, outletCode, outletMeta = {}) {
        const targetOutletId = Number(outletId);
        if (!targetOutletId)
            throw new Error('Valid target outlet ID is required for tenant backup.');
        const rawStorage = require('./storageQuota.service');
        const StorageQuotaService = rawStorage.default || rawStorage;
        const tenantPaths = StorageQuotaService.getTenantStoragePaths(outletCode || `OUT_${targetOutletId}`);
        const outletDir = tenantPaths.backupsDir;
        // Table export list: Scoped parent tables and their child items
        const scopedTables = [
            'system_settings',
            'item_master',
            'batches',
            'stock_ledger',
            'stock_locations',
            'item_modifiers',
            'item_boms',
            'customers',
            'sales_headers',
            'restaurant_tables',
            'table_reservations',
            'kot_headers',
            'purchase_orders',
            'goods_receipts',
            'supplier_master',
            'supplier_bills',
            'supplier_payments',
            'clinic_appointments',
            'hr_employees',
            'hr_attendance_punches',
            'hr_biometric_devices',
            'expenses',
            'accounting_vouchers',
            'bank_accounts',
            'cash_ledger',
            'milk_subscriptions',
            'milk_subscription_consumptions',
            'user_notes',
        ];
        const backupData = {};
        let totalRecords = 0;
        for (const tbl of scopedTables) {
            try {
                const rows = await activeDb.query(`SELECT * FROM "${tbl}" WHERE outlet_id = :targetOutletId;`, {
                    replacements: { targetOutletId },
                    type: sequelize_1.QueryTypes.SELECT,
                });
                backupData[tbl] = rows || [];
                totalRecords += (rows || []).length;
            }
            catch (err) {
                // Table might not exist in old migration state, continue gracefully
                backupData[tbl] = [];
            }
        }
        // Export child tables linked via foreign key to parent tables of this outlet
        const childTables = [
            { name: 'sales_items', fk: 'sale_id', parentTable: 'sales_headers' },
            { name: 'kot_items', fk: 'kot_header_id', parentTable: 'kot_headers' },
            { name: 'purchase_order_items', fk: 'po_id', parentTable: 'purchase_orders' },
            { name: 'goods_receipt_items', fk: 'grn_id', parentTable: 'goods_receipts' },
            { name: 'voucher_lines', fk: 'voucher_id', parentTable: 'accounting_vouchers' },
            { name: 'milk_subscription_items', fk: 'subscription_id', parentTable: 'milk_subscriptions' },
        ];
        for (const child of childTables) {
            try {
                const rows = await activeDb.query(`SELECT c.* FROM "${child.name}" c 
           JOIN "${child.parentTable}" p ON c."${child.fk}" = p.id 
           WHERE p.outlet_id = :targetOutletId;`, {
                    replacements: { targetOutletId },
                    type: sequelize_1.QueryTypes.SELECT,
                });
                backupData[child.name] = rows || [];
                totalRecords += (rows || []).length;
            }
            catch (_) {
                backupData[child.name] = [];
            }
        }
        // Assemble tenant backup manifest
        const payload = {
            format: 'FAMALTH_POS_TENANT_BACKUP_V2',
            version: '2.0',
            exportedAt: new Date().toISOString(),
            sourceOutletId: targetOutletId,
            outletCode: outletCode || `OUTLET_${targetOutletId}`,
            outletMeta: {
                name: outletMeta.outlet_name || outletMeta.name || 'Store',
                business_module: outletMeta.business_module || 'ALL',
            },
            totalRecords,
            tables: backupData,
        };
        const jsonString = JSON.stringify(payload);
        const checksum = crypto_1.default.createHash('sha256').update(jsonString).digest('hex');
        payload.checksum = checksum;
        // Compress with Gzip
        const compressedBuffer = zlib_1.default.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));
        const now = new Date();
        const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
        const filename = `tenant_backup_${outletCode || `OUT${targetOutletId}`}_${timestamp}.posbak`;
        const filePath = path_1.default.join(outletDir, filename);
        // Also place a symlink/copy in main backups folder for unified management
        const rootBackupPath = path_1.default.join(BACKUP_BASE_DIR, filename);
        await promises_1.default.writeFile(filePath, compressedBuffer);
        try {
            await promises_1.default.copyFile(filePath, rootBackupPath);
        }
        catch (_) { }
        return {
            filename,
            filePath,
            sizeBytes: compressedBuffer.length,
            sizePretty: formatBytes(compressedBuffer.length),
            totalRecords,
            downloadUrl: `/api/backup/download/${encodeURIComponent(filename)}`,
        };
    }
    /**
     * 3. Restore / Migrate Tenant Backup onto Target Server & Target Outlet
     * Safe for cloud or offline servers: Strictly remaps records into destination outlet,
     * without affecting any other merchants on the destination database.
     */
    static async restoreTenantBackup(activeDb, targetOutletId, fileBuffer, options = {}) {
        const destOutletId = Number(targetOutletId);
        if (!destOutletId)
            throw new Error('Valid target outlet ID is required for restore.');
        // Decompress payload
        let jsonText;
        try {
            const decompressed = zlib_1.default.gunzipSync(fileBuffer);
            jsonText = decompressed.toString('utf8');
        }
        catch (e) {
            // If not gzipped, try raw utf8
            jsonText = fileBuffer.toString('utf8');
        }
        let payload;
        try {
            payload = JSON.parse(jsonText);
        }
        catch (e) {
            throw new Error(`Invalid backup file format: ${e.message}`);
        }
        if (payload.format !== 'FAMALTH_POS_TENANT_BACKUP_V2' && !payload.tables) {
            throw new Error('Unrecognized backup format. Please supply a valid .posbak file.');
        }
        const tables = payload.tables || {};
        const tableKeys = Object.keys(tables);
        let totalRecordsRestored = 0;
        const tablesRestored = [];
        const { columnTypes: colMap, requiredDefaults } = await readRestoreColumns(activeDb);
        // Execute restore inside transaction to ensure atomicity
        await activeDb.transaction(async (t) => {
            // If overwrite requested, clean target outlet data first
            if (options.overwriteExisting) {
                // Child tables first
                const childDeleteList = [
                    `DELETE FROM "sales_items" WHERE sale_id IN (SELECT id FROM "sales_headers" WHERE outlet_id = :destOutletId)`,
                    `DELETE FROM "kot_items" WHERE kot_header_id IN (SELECT id FROM "kot_headers" WHERE outlet_id = :destOutletId)`,
                    `DELETE FROM "purchase_order_items" WHERE po_id IN (SELECT id FROM "purchase_orders" WHERE outlet_id = :destOutletId)`,
                    `DELETE FROM "goods_receipt_items" WHERE grn_id IN (SELECT id FROM "goods_receipts" WHERE outlet_id = :destOutletId)`,
                    `DELETE FROM "voucher_lines" WHERE voucher_id IN (SELECT id FROM "accounting_vouchers" WHERE outlet_id = :destOutletId)`,
                    `DELETE FROM "milk_subscription_items" WHERE subscription_id IN (SELECT id FROM "milk_subscriptions" WHERE outlet_id = :destOutletId)`
                ];
                for (const q of childDeleteList) {
                    try {
                        await activeDb.query(q, { replacements: { destOutletId }, transaction: t }).catch(() => { });
                    }
                    catch (_) { }
                }
            }
            // Priority ordering for parent tables
            const orderedTables = [
                'system_settings',
                'item_master',
                'batches',
                'stock_locations',
                'item_modifiers',
                'item_boms',
                'customers',
                'sales_headers',
                'sales_items',
                'restaurant_tables',
                'table_reservations',
                'kot_headers',
                'kot_items',
                'purchase_orders',
                'purchase_order_items',
                'goods_receipts',
                'goods_receipt_items',
                'supplier_master',
                'supplier_bills',
                'supplier_payments',
                'clinic_appointments',
                'hr_employees',
                'hr_attendance_punches',
                'hr_biometric_devices',
                'expenses',
                'accounting_vouchers',
                'voucher_lines',
                'bank_accounts',
                'cash_ledger',
                'stock_ledger',
                'milk_subscriptions',
                'milk_subscription_consumptions',
                'user_notes',
            ];
            for (const tbl of orderedTables) {
                const rows = tables[tbl];
                if (!Array.isArray(rows) || rows.length === 0)
                    continue;
                const validColMap = colMap.get(tbl);
                if (colMap.size > 0 && !validColMap)
                    continue;
                for (const row of rows) {
                    const rowCopy = { ...row };
                    // STRICT OUTLET REMAPPING: Force row to destination outlet
                    if ('outlet_id' in rowCopy) {
                        rowCopy.outlet_id = destOutletId;
                    }
                    // Filter row properties to only columns that physically exist in the database table
                    const cols = Object.keys(rowCopy).filter((c) => !validColMap || validColMap.has(c));
                    if (cols.length === 0)
                        continue;
                    const colList = cols.map((c) => `"${c}"`).join(', ');
                    const { valPlaceholders, values } = restoreRowValues(rowCopy, cols, validColMap, requiredDefaults.get(tbl));
                    try {
                        await activeDb.query(`INSERT INTO "${tbl}" (${colList}) VALUES (${valPlaceholders}) ON CONFLICT DO NOTHING;`, { bind: values, transaction: t });
                        totalRecordsRestored++;
                    }
                    catch (rowErr) {
                        // Ignore duplicate constraint errors during merge
                    }
                }
                tablesRestored.push(tbl);
            }
            // Reset serial sequence counters for restored tables
            try {
                await activeDb.query(`
          DO $$
          DECLARE
            r RECORD;
          BEGIN
            FOR r IN (
              SELECT c.table_name, c.column_name, pg_get_serial_sequence(c.table_name, c.column_name) AS seq_name
              FROM information_schema.columns c
              WHERE c.table_schema = 'public' AND pg_get_serial_sequence(c.table_name, c.column_name) IS NOT NULL
            ) LOOP
              EXECUTE format('SELECT setval(''%s'', COALESCE((SELECT MAX(%I) FROM %I), 1), true)', r.seq_name, r.column_name, r.table_name);
            END LOOP;
          END $$;
        `, { transaction: t });
            }
            catch (_) { }
        });
        // Run post-restore database schema healing, migrations and reset cloud backup to OFF
        await (0, postRestoreHealing_1.runPostRestoreHealing)(activeDb);
        return {
            success: true,
            totalRecordsRestored,
            tablesRestored,
            outletId: destOutletId,
        };
    }
    /**
     * 4. Resolve Physical File Path for Secure Download
     */
    static resolveBackupFilePath(filename, outletCode, isSuperAdmin = false) {
        const sanitized = path_1.default.basename(filename);
        const rawStorage = require('./storageQuota.service');
        const StorageQuotaService = rawStorage.default || rawStorage;
        const isEnterpriseFile = sanitized.includes('enterprise') || sanitized.includes('system_full') || sanitized.includes('_all_');
        // SECURITY GUARD: Regular outlets can NEVER access Admin Console enterprise backups
        if (isEnterpriseFile && !isSuperAdmin) {
            return null;
        }
        // 1. If Enterprise / Super Admin: check Admin Console dedicated folder
        if (isSuperAdmin || isEnterpriseFile) {
            try {
                const adminPaths = StorageQuotaService.getAdminConsoleStoragePaths();
                const adminCandidate = path_1.default.join(adminPaths.backupsDir, sanitized);
                if (fs_1.default.existsSync(adminCandidate))
                    return adminCandidate;
            }
            catch (_) { }
        }
        // 2. Direct Outlet Isolated Storage Check (storage/outlets/<outletCode>/backups)
        // Enterprise console downloads may have no outlet in the session.
        const exportOutletCode = /^(?:tenant_backup|outlet_backup)_([a-z0-9_-]+)_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-(?:complete-)?[0-9a-f]{8})?\.(?:posbak|fambak)$/i.exec(sanitized)?.[1];
        for (const code of new Set([outletCode, isSuperAdmin ? exportOutletCode : undefined])) {
            if (!code || code === 'ALL')
                continue;
            try {
                const tenantPaths = StorageQuotaService.getTenantStoragePaths(code);
                const tenantCandidate = path_1.default.join(tenantPaths.backupsDir, sanitized);
                if (fs_1.default.existsSync(tenantCandidate))
                    return tenantCandidate;
            }
            catch (_) { }
        }
        // 3. Fallback search roots (legacy backups/ directory, backward compatibility)
        const searchRoots = getBackupSearchRoots();
        for (const root of searchRoots) {
            const entCandidate = path_1.default.join(root, 'enterprise', sanitized);
            if (isSuperAdmin && fs_1.default.existsSync(entCandidate))
                return entCandidate;
            if (outletCode && outletCode !== 'ALL') {
                const outletBackupPath = path_1.default.join(root, 'outlets', outletCode, 'backups', sanitized);
                if (fs_1.default.existsSync(outletBackupPath))
                    return outletBackupPath;
                const outletPath = path_1.default.join(root, 'outlets', outletCode, sanitized);
                if (fs_1.default.existsSync(outletPath))
                    return outletPath;
            }
            const rootCandidate = path_1.default.join(root, sanitized);
            if (fs_1.default.existsSync(rootCandidate)) {
                if (!isSuperAdmin && outletCode && outletCode !== 'ALL') {
                    if (exportOutletCode?.toUpperCase() === outletCode.toUpperCase())
                        return rootCandidate;
                }
                else if (isSuperAdmin) {
                    return rootCandidate;
                }
            }
        }
        return null;
    }
    static async ensureCloudSnapshotTable(activeDb) {
        if (!activeDb)
            return;
        await activeDb.query(`
      CREATE TABLE IF NOT EXISTS cloud_backup_snapshots (
        id SERIAL PRIMARY KEY,
        outlet_id INTEGER NOT NULL DEFAULT 0,
        outlet_code VARCHAR(64) NOT NULL,
        filename VARCHAR(255) NOT NULL UNIQUE,
        scope VARCHAR(20) NOT NULL DEFAULT 'OUTLET',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        file_base64 TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `).catch(() => { });
    }
    static async readBackupBuffer(activeDb, filename, outletCode, isSuperAdmin = false) {
        const filePath = this.resolveBackupFilePath(filename, outletCode, isSuperAdmin);
        if (filePath && fs_1.default.existsSync(filePath)) {
            return await promises_1.default.readFile(filePath);
        }
        // Fallback to PostgreSQL cloud_backup_snapshots (survives Render ephemeral disk resets)
        if (!activeDb)
            return null;
        const sanitized = path_1.default.basename(filename);
        const isEnterpriseFile = sanitized.includes('enterprise') || sanitized.includes('system_full') || sanitized.includes('_all_');
        if (isEnterpriseFile && !isSuperAdmin)
            return null;
        try {
            await this.ensureCloudSnapshotTable(activeDb);
            const whereClause = isSuperAdmin
                ? `filename = $1`
                : `filename = $1 AND LOWER(TRIM(outlet_code)) = LOWER(TRIM($2))`;
            const bind = isSuperAdmin ? [sanitized] : [sanitized, String(outletCode || '').trim()];
            const rows = await activeDb.query(`SELECT file_base64 FROM cloud_backup_snapshots WHERE ${whereClause} LIMIT 1;`, { bind, type: sequelize_1.QueryTypes.SELECT });
            if (Array.isArray(rows) && rows.length > 0 && rows[0]?.file_base64) {
                return Buffer.from(rows[0].file_base64, 'base64');
            }
        }
        catch (_) { }
        return null;
    }
    static async deleteBackup(filename, outletCode, isSuperAdmin = false, activeDb) {
        const sanitized = path_1.default.basename(filename);
        const filePath = this.resolveBackupFilePath(filename, outletCode, isSuperAdmin);
        if (!isSuperAdmin && outletCode) {
            const isAllowed = (filePath && filePath.includes(path_1.default.join('outlets', outletCode))) || sanitized.includes(outletCode);
            if (!isAllowed) {
                return { success: false, message: 'Access denied: You can only delete your own outlet backups.' };
            }
        }
        let deletedAny = false;
        if (filePath && fs_1.default.existsSync(filePath)) {
            try {
                await promises_1.default.unlink(filePath);
                deletedAny = true;
            }
            catch (err) {
                return { success: false, message: err.message || 'File deletion failed.' };
            }
        }
        if (activeDb) {
            try {
                await this.ensureCloudSnapshotTable(activeDb);
                const whereClause = isSuperAdmin
                    ? `filename = $1`
                    : `filename = $1 AND LOWER(TRIM(outlet_code)) = LOWER(TRIM($2))`;
                const bind = isSuperAdmin ? [sanitized] : [sanitized, String(outletCode || '').trim()];
                const [, meta] = await activeDb.query(`DELETE FROM cloud_backup_snapshots WHERE ${whereClause};`, { bind });
                if ((meta?.rowCount || 0) > 0)
                    deletedAny = true;
            }
            catch (_) { }
        }
        if (!deletedAny) {
            return { success: false, message: 'Backup snapshot not found or permission denied.' };
        }
        return { success: true };
    }
    /**
     * 6. Generate Complete Full-System Data Backup
     * Backs up all outlets, global configurations, and schemas into a signed system archive.
     */
    static async createSystemBackup(activeDb) {
        const rawStorage = require('./storageQuota.service');
        const StorageQuotaService = rawStorage.default || rawStorage;
        const adminPaths = StorageQuotaService.getAdminConsoleStoragePaths();
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filename = `system_full_backup_${timestamp}.posbak`;
        const filePath = path_1.default.join(adminPaths.backupsDir, filename);
        const allTables = [
            'outlets', 'system_settings', 'item_master', 'batches', 'stock_locations',
            'item_modifiers', 'item_boms', 'customers', 'sales_headers', 'sales_items',
            'restaurant_tables', 'table_reservations', 'kot_headers', 'kot_items',
            'purchase_orders', 'purchase_order_items', 'goods_receipts', 'goods_receipt_items',
            'supplier_master', 'supplier_bills', 'supplier_payments', 'clinic_appointments',
            'hr_employees', 'hr_attendance_punches', 'hr_biometric_devices', 'expenses',
            'accounting_vouchers', 'voucher_lines', 'bank_accounts', 'cash_ledger',
            'stock_ledger', 'milk_subscriptions', 'milk_subscription_consumptions', 'user_notes'
        ];
        const exportPayload = {};
        let totalRecords = 0;
        for (const tbl of allTables) {
            try {
                const rows = await activeDb.query(`SELECT * FROM "${tbl}";`, { type: sequelize_1.QueryTypes.SELECT }).catch(() => []);
                const rowList = Array.isArray(rows) ? rows : (rows?.[0] || []);
                exportPayload[tbl] = rowList;
                totalRecords += rowList.length;
            }
            catch (_) {
                exportPayload[tbl] = [];
            }
        }
        const archiveManifest = {
            format: 'FAMALTH_POS_FULL_SYSTEM_BACKUP_V2',
            version: '2.0.0',
            createdAt: new Date().toISOString(),
            type: 'FULL_SYSTEM_SNAPSHOT',
            totalRecords,
            tables: exportPayload,
        };
        const jsonString = JSON.stringify(archiveManifest);
        const compressedBuffer = zlib_1.default.gzipSync(Buffer.from(jsonString, 'utf8'), { level: 9 });
        const checksum = crypto_1.default.createHash('sha256').update(compressedBuffer).digest('hex');
        await promises_1.default.mkdir(BACKUP_BASE_DIR, { recursive: true });
        await promises_1.default.writeFile(filePath, compressedBuffer);
        return {
            filename,
            filePath,
            totalRecords,
            sizeBytes: compressedBuffer.length,
            checksum,
        };
    }
    /**
     * 10. Create Granular .fambak Backup (All Outlets or Particular Outlet)
     * Supports local file storage, versioned enterprise paths, and Google Drive sync.
     */
    static async createFambakBackup(activeDb, options) {
        const isAll = options.scope === 'ALL';
        const now = new Date();
        const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
        const tablesToExport = [
            'outlets', 'users', 'system_settings', 'app_branding', 'tax_groups', 'tax_group_components',
            'item_groups', 'subcategories', 'brands', 'item_master', 'batches', 'stock_locations',
            'stock_ledger', 'item_modifiers', 'item_boms', 'customers', 'customer_advances', 'customer_repayments',
            'sales_headers', 'sales_items', 'restaurant_tables', 'table_reservations', 'kot_headers', 'kot_items',
            'purchase_orders', 'purchase_order_items', 'goods_receipts', 'goods_receipt_items', 'supplier_master',
            'supplier_bills', 'supplier_payments', 'clinic_appointments',
            // HRMS & Payroll Complete Suite
            'hr_designations', 'hr_shifts', 'hr_holidays', 'hr_leave_types', 'hr_salary_components',
            'hr_pay_structures', 'hr_pay_structure_components', 'hr_employees', 'hr_biometric_devices',
            'hr_attendance_punches', 'hr_leave_applications', 'hr_leave_balances', 'hr_salary_revisions',
            'hr_arrears', 'hr_loans', 'hr_loan_transactions', 'hr_sales_commissions', 'hr_cashier_handovers',
            'hr_payroll_runs', 'hr_payroll_details',
            'expenses', 'accounting_vouchers', 'voucher_lines', 'bank_accounts', 'cash_ledger',
            'milk_subscriptions', 'milk_subscription_consumptions', 'milk_subscription_items', 'user_notes',
            'numbering_settings', 'paymentMethod', 'saleSource'
        ];
        const backupData = {};
        let totalRecords = 0;
        const outletsList = [];
        let filename = '';
        let targetDirectory = '';
        // DYNAMIC DATABASE-WIDE DISCOVERY: Complete table backup (not just hardcoded list)
        let allPublicTables = [];
        try {
            const tableRows = await activeDb.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;", { type: sequelize_1.QueryTypes.SELECT });
            allPublicTables = tableRows
                .map((r) => r.table_name || r.TABLE_NAME)
                .filter((t) => Boolean(t) && t !== 'cloud_backup_snapshots');
        }
        catch (_) {
            allPublicTables = [];
        }
        if (allPublicTables.length === 0) {
            allPublicTables = tablesToExport;
        }
        const rawStorage = require('./storageQuota.service');
        const StorageQuotaService = rawStorage.default || rawStorage;
        if (isAll) {
            const adminPaths = StorageQuotaService.getAdminConsoleStoragePaths();
            targetDirectory = adminPaths.backupsDir;
            filename = `enterprise_backup_all_${timestamp}-${crypto_1.default.randomBytes(4).toString('hex')}.fambak`;
            // Read all records for each table
            for (const tbl of allPublicTables) {
                backupData[tbl] = await activeDb.query(`SELECT * FROM "${tbl}";`, { type: sequelize_1.QueryTypes.SELECT });
            }
            // Build outlets manifest
            const allOutlets = backupData.outlets || [];
            if (allOutlets.length > 0) {
                for (const o of allOutlets) {
                    const oId = Number(o.id);
                    let oCount = 0;
                    for (const [tName, rows] of Object.entries(backupData)) {
                        if (tName === 'outlets' || !Array.isArray(rows))
                            continue;
                        oCount += rows.filter(r => r && (r.outlet_id === oId || r.outlet_code === o.outlet_code)).length;
                    }
                    outletsList.push({
                        id: oId,
                        code: o.outlet_code || `OUT_${oId}`,
                        name: o.outlet_name || o.name || `Outlet #${oId}`,
                        business_module: o.business_module || 'ALL',
                        recordCount: oCount,
                    });
                }
            }
            else {
                outletsList.push({
                    id: 1,
                    code: 'DEFAULT',
                    name: 'Primary Enterprise Store',
                    business_module: 'ALL',
                    recordCount: Object.values(backupData).reduce((sum, rows) => sum + rows.length, 0),
                });
            }
        }
        else {
            // Scoped Single Outlet - Dynamically resolve outletId and outletCode from database
            let outletId = Number(options.outletId || 0);
            let outletCode = String(options.outletCode || '').trim();
            if (outletCode) {
                try {
                    const [oRow] = await activeDb.query(`SELECT id, outlet_code FROM outlets WHERE outlet_code = :code LIMIT 1;`, { replacements: { code: outletCode }, type: sequelize_1.QueryTypes.SELECT });
                    if (oRow && oRow.id) {
                        outletId = Number(oRow.id);
                        outletCode = String(oRow.outlet_code || outletCode);
                    }
                }
                catch (_) { }
            }
            else if (outletId) {
                try {
                    const [oRow] = await activeDb.query(`SELECT id, outlet_code FROM outlets WHERE id = :id LIMIT 1;`, { replacements: { id: outletId }, type: sequelize_1.QueryTypes.SELECT });
                    if (oRow && oRow.outlet_code) {
                        outletCode = String(oRow.outlet_code);
                    }
                }
                catch (_) { }
            }
            if (!outletId)
                outletId = 1;
            if (!outletCode)
                outletCode = `OUT_${outletId}`;
            const tenantPaths = StorageQuotaService.getTenantStoragePaths(outletCode);
            targetDirectory = tenantPaths.backupsDir;
            filename = `outlet_backup_${outletCode}_${timestamp}-${crypto_1.default.randomBytes(4).toString('hex')}.fambak`;
            // Dynamically discover ALL outlet-scoped tables in public schema (not just a hardcoded list)
            let outletScopedTables = [];
            try {
                const scopedRows = await activeDb.query(`SELECT DISTINCT table_name
           FROM information_schema.columns
           WHERE table_schema = 'public'
             AND column_name IN ('outlet_id', 'outlet_code')
             AND table_name NOT IN ('outlets', 'cloud_backup_snapshots', 'schema_version')
           ORDER BY table_name;`, { type: sequelize_1.QueryTypes.SELECT });
                outletScopedTables = scopedRows
                    .map((r) => r.table_name || r.TABLE_NAME)
                    .filter(Boolean);
            }
            catch (_) {
                outletScopedTables = [];
            }
            if (outletScopedTables.length === 0) {
                outletScopedTables = [
                    'property_info', 'system_settings', 'app_branding', 'tax_groups', 'payment_methods', 'sale_sources',
                    'item_master', 'batches', 'stock_locations', 'stock_ledger', 'item_modifiers', 'item_boms',
                    'customers', 'customer_advances', 'customer_repayments', 'sales_headers', 'restaurant_tables',
                    'table_reservations', 'kot_headers', 'purchase_orders', 'goods_receipts', 'supplier_master',
                    'supplier_bills', 'supplier_payments', 'clinic_appointments', 'stock_transfer_headers',
                    'hr_offices', 'hr_departments', 'hr_designations', 'hr_shifts', 'hr_holidays', 'hr_leave_types', 'hr_salary_components',
                    'hr_pay_structures', 'hr_employees', 'hr_biometric_devices', 'hr_attendance_punches',
                    'hr_leave_applications', 'hr_leave_balances', 'hr_salary_revisions', 'hr_arrears',
                    'hr_loans', 'hr_sales_commissions', 'hr_cashier_handovers', 'hr_payroll_runs',
                    'expenses', 'accounting_vouchers', 'bank_accounts', 'cash_ledger',
                    'milk_subscriptions', 'milk_subscription_consumptions', 'user_notes', 'numbering_settings'
                ];
            }
            const colLookupRows = await activeDb.query(`SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND column_name IN ('outlet_id', 'outlet_code');`, { type: sequelize_1.QueryTypes.SELECT }).catch(() => []);
            const tableColsMap = new Map();
            for (const r of colLookupRows) {
                const tn = r.table_name || r.TABLE_NAME;
                const cn = r.column_name || r.COLUMN_NAME;
                if (!tn || !cn)
                    continue;
                if (!tableColsMap.has(tn))
                    tableColsMap.set(tn, new Set());
                tableColsMap.get(tn).add(cn);
            }
            for (const tbl of outletScopedTables) {
                if (!allPublicTables.includes(tbl) || tbl === 'users' || /^(master_|control_plane_|platform_)/.test(tbl))
                    continue;
                const cols = tableColsMap.get(tbl);
                const hasId = !cols || cols.has('outlet_id');
                const hasCode = Boolean(cols && cols.has('outlet_code'));
                const sql = hasId && hasCode
                    ? `SELECT * FROM "${tbl}" WHERE outlet_id = :targetOutletId OR (outlet_id IS NULL AND UPPER(TRIM(outlet_code::text)) = UPPER(:targetOutletCode));`
                    : (hasCode
                        ? `SELECT * FROM "${tbl}" WHERE UPPER(TRIM(outlet_code::text)) = UPPER(:targetOutletCode);`
                        : `SELECT * FROM "${tbl}" WHERE outlet_id = :targetOutletId;`);
                backupData[tbl] = await activeDb.query(sql, { replacements: { targetOutletId: outletId, targetOutletCode: outletCode }, type: sequelize_1.QueryTypes.SELECT });
            }
            // Child tables
            const childTables = [
                { name: 'sales_items', fk: 'sale_id', parentTable: 'sales_headers' },
                { name: 'kot_items', fk: 'kot_header_id', parentTable: 'kot_headers' },
                { name: 'purchase_order_items', fk: 'po_id', parentTable: 'purchase_orders' },
                { name: 'goods_receipt_items', fk: 'grn_id', parentTable: 'goods_receipts' },
                { name: 'voucher_lines', fk: 'voucher_id', parentTable: 'accounting_vouchers' },
                { name: 'milk_subscription_items', fk: 'subscription_id', parentTable: 'milk_subscriptions' },
                { name: 'hr_pay_structure_components', fk: 'pay_structure_id', parentTable: 'hr_pay_structures' },
                { name: 'hr_loan_transactions', fk: 'loan_id', parentTable: 'hr_loans' },
                { name: 'hr_payroll_details', fk: 'payroll_run_id', parentTable: 'hr_payroll_runs' },
                { name: 'damage_items', fk: 'damage_id', parentTable: 'damage_headers' },
                { name: 'tax_group_components', fk: 'tax_group_id', parentTable: 'tax_groups' },
            ];
            for (const child of childTables) {
                if (!allPublicTables.includes(child.name) || !tableColsMap.get(child.parentTable)?.has('outlet_id'))
                    continue;
                backupData[child.name] = await activeDb.query(`SELECT c.* FROM "${child.name}" c
           JOIN "${child.parentTable}" p ON c."${child.fk}" = p.id
           WHERE p.outlet_id = :targetOutletId;`, { replacements: { targetOutletId: outletId }, type: sequelize_1.QueryTypes.SELECT });
            }
            // The users table stores the outlet association by ID, as sign-in does.
            const usersRows = await activeDb.query(`SELECT * FROM "users" WHERE outlet_id = :targetOutletId;`, { replacements: { targetOutletId: outletId }, type: sequelize_1.QueryTypes.SELECT });
            backupData['users'] = usersRows;
            // Read outlet record
            let outletRec = null;
            try {
                const [oRows] = await activeDb.query(`SELECT * FROM outlets WHERE id = :outletId OR outlet_code = :outletCode LIMIT 1;`, { replacements: { outletId, outletCode }, type: sequelize_1.QueryTypes.SELECT }).catch(() => []);
                outletRec = oRows;
            }
            catch (_) { }
            outletsList.push({
                id: outletId,
                code: outletCode,
                name: outletRec?.outlet_name || options.outletMeta?.outlet_name || options.outletMeta?.name || `Outlet #${outletId}`,
                business_module: outletRec?.business_module || options.outletMeta?.business_module || 'ALL',
                recordCount: Object.values(backupData).reduce((sum, rows) => sum + rows.length, outletRec ? 1 : 0),
            });
            backupData['outlets'] = outletRec ? [outletRec] : [];
        }
        totalRecords = Object.values(backupData).reduce((sum, rows) => sum + rows.length, 0);
        const payload = {
            format: 'FAMALTH_ENTERPRISE_BACKUP_V3',
            version: '3.0',
            scope: isAll ? 'ALL' : 'OUTLET',
            exportedAt: new Date().toISOString(),
            sourceOutletId: isAll ? null : (options.outletId || 1),
            sourceOutletCode: isAll ? 'ENTERPRISE_ALL' : (options.outletCode || `OUT_${options.outletId || 1}`),
            outlets: outletsList,
            totalRecords,
            tables: backupData,
            metadata: {
                nodeVersion: process.version,
                platform: process.platform,
                generator: 'Famalth Enterprise Backup Engine v3.0'
            }
        };
        const jsonString = JSON.stringify(payload);
        const compressedBuffer = zlib_1.default.gzipSync(Buffer.from(jsonString, 'utf8'), { level: 9 });
        const portableOutlet = isAll ? null : String(outletsList[0].code);
        const portableKey = portableOutlet ? (0, outletBackupKeys_1.getOutletBackupKey)(portableOutlet) : null;
        const securedBuffer = portableKey && portableOutlet
            ? (0, outletBackupKeys_1.sealPortableBackup)(compressedBuffer, portableOutlet, portableKey)
            : encryptFambakBuffer(compressedBuffer);
        const filePath = path_1.default.join(targetDirectory, filename);
        await promises_1.default.writeFile(filePath, securedBuffer, { flag: 'wx', mode: 0o600 });
        // Also place in root BACKUP_BASE_DIR for quick access
        const rootPath = path_1.default.join(BACKUP_BASE_DIR, filename);
        try {
            await promises_1.default.copyFile(filePath, rootPath);
        }
        catch (_) { }
        // Persist encrypted .fambak snapshot in PostgreSQL (capped at 3 latest per outlet & max 10MB to prevent DB bloat)
        const MAX_DB_SNAPSHOT_BYTES = 10 * 1024 * 1024;
        if (securedBuffer.length <= MAX_DB_SNAPSHOT_BYTES) {
            try {
                const snapOutletCode = isAll ? 'ALL' : (options.outletCode || `OUT_${options.outletId || 1}`);
                await TenantBackupService.ensureCloudSnapshotTable(activeDb);
                await activeDb.query(`INSERT INTO cloud_backup_snapshots (outlet_id, outlet_code, filename, scope, size_bytes, file_base64, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
           ON CONFLICT (filename) DO UPDATE SET
             size_bytes = EXCLUDED.size_bytes,
             file_base64 = EXCLUDED.file_base64,
             created_at = CURRENT_TIMESTAMP;`, {
                    bind: [
                        isAll ? 0 : (options.outletId || 1),
                        snapOutletCode,
                        filename,
                        isAll ? 'ALL' : 'OUTLET',
                        securedBuffer.length,
                        securedBuffer.toString('base64'),
                    ],
                });
                // Smart Retention Policy:
                // - Today: keep up to 12 hourly snapshots
                // - Past 10 completed days: keep only 1 final (latest) snapshot per day
                // - Older than 10 days: auto-delete
                await activeDb.query(`DELETE FROM cloud_backup_snapshots
           WHERE LOWER(TRIM(outlet_code)) = LOWER(TRIM($1))
             AND id NOT IN (
               (
                 SELECT id FROM cloud_backup_snapshots
                 WHERE LOWER(TRIM(outlet_code)) = LOWER(TRIM($1))
                   AND created_at::date = CURRENT_DATE
                 ORDER BY created_at DESC, id DESC
                 LIMIT 12
               )
               UNION
               (
                 SELECT DISTINCT ON (created_at::date) id
                 FROM cloud_backup_snapshots
                 WHERE LOWER(TRIM(outlet_code)) = LOWER(TRIM($1))
                   AND created_at::date < CURRENT_DATE
                   AND created_at::date >= CURRENT_DATE - INTERVAL '10 days'
                 ORDER BY created_at::date DESC, created_at DESC, id DESC
               )
             );`, { bind: [snapOutletCode] });
            }
            catch (dbSnapErr) {
                console.warn('⚠️ Could not persist .fambak snapshot to PostgreSQL:', dbSnapErr.message);
            }
        }
        let driveStatus;
        if (options.saveToDrive) {
            try {
                const { uploadFambakToDrive } = require('../modules/driveService');
                driveStatus = await uploadFambakToDrive(filePath, filename, isAll ? 'ALL' : (options.outletCode || 'DEFAULT'));
            }
            catch (dErr) {
                driveStatus = { success: false, message: dErr.message };
            }
        }
        return {
            filename,
            filePath,
            sizeBytes: securedBuffer.length,
            sizePretty: formatBytes(securedBuffer.length),
            totalRecords,
            scope: isAll ? 'ALL' : 'OUTLET',
            outlets: outletsList,
            downloadUrl: `/api/backup/download/${encodeURIComponent(filename)}`,
            driveStatus,
        };
    }
    /**
     * 11. Pre-Inspect Backup Manifest (.fambak, .posbak, .zip, .enc, .json)
     * Safely unpacks and parses manifest without modifying database.
     */
    static async inspectBackupManifest(fileBuffer) {
        let jsonText = '';
        try {
            jsonText = decryptFambakBuffer(fileBuffer);
        }
        catch (dErr) {
            if (fileBuffer.length >= 4 && fileBuffer[0] === 0x50 && fileBuffer[1] === 0x4B) {
                const unzipper = require('unzipper');
                const directory = await unzipper.Open.buffer(fileBuffer);
                for (const f of directory.files) {
                    if (f.path === 'database.json' || f.path === 'manifest.json') {
                        jsonText = (await f.buffer()).toString('utf8');
                        break;
                    }
                }
            }
            else {
                throw new Error(`Secured backup inspection failed: ${dErr.message}`);
            }
        }
        let payload;
        try {
            payload = JSON.parse(jsonText);
        }
        catch (e) {
            throw new Error(`Invalid or corrupted backup archive: ${e.message}`);
        }
        if (payload.format === completeOutletBackup_service_1.completeOutletFormat) {
            const tables = Object.entries(payload.snapshot || {}).map(([name, entry]) => ({
                name, count: entry.count,
            }));
            if (!payload.outletCode || !Number.isSafeInteger(payload.outletId) || !tables.length ||
                tables.some(table => !Number.isSafeInteger(table.count) || table.count < 0) ||
                (0, outletBackupKeys_1.portableArchiveOutlet)(fileBuffer) !== (0, outletBackupKeys_1.canonicalBackupOutlet)(payload.outletCode)) {
                throw new Error('Invalid complete outlet backup manifest.');
            }
            const totalRecords = tables.reduce((sum, table) => sum + table.count, 0);
            const outlet = JSON.parse(payload.snapshot.outlets?.rows || '[]')[0];
            return {
                format: completeOutletBackup_service_1.completeOutletFormat, version: '1', scope: 'OUTLET',
                exportedAt: payload.exportedAt || '', sourceOutletCode: payload.outletCode, totalRecords, tables,
                outlets: [{
                        id: payload.outletId, code: payload.outletCode, name: outlet?.outlet_name || payload.outletCode,
                        business_module: outlet?.business_module || 'ALL', recordCount: totalRecords,
                    }],
            };
        }
        if (!payload.tables || !Object.values(payload.tables).some(Array.isArray)) {
            throw new Error('No outlet data was found. Restore a complete system ZIP from the Software Owner Console.');
        }
        const tables = payload.tables || {};
        const tableSummaries = [];
        let calculatedTotal = 0;
        for (const [tName, rows] of Object.entries(tables)) {
            if (Array.isArray(rows)) {
                tableSummaries.push({ name: tName, count: rows.length });
                calculatedTotal += rows.length;
            }
        }
        let outlets = payload.outlets || [];
        if (!Array.isArray(outlets) || outlets.length === 0) {
            if (tables.outlets && Array.isArray(tables.outlets) && tables.outlets.length > 0) {
                outlets = tables.outlets.map((o) => ({
                    id: o.id || 1,
                    code: o.outlet_code || `OUT_${o.id || 1}`,
                    name: o.outlet_name || o.name || `Outlet #${o.id || 1}`,
                    business_module: o.business_module || 'ALL',
                    recordCount: calculatedTotal,
                }));
            }
            else if (payload.sourceOutletId || payload.outletCode || payload.sourceOutletCode) {
                outlets = [{
                        id: payload.sourceOutletId || 1,
                        code: payload.sourceOutletCode || payload.outletCode || 'DEFAULT',
                        name: payload.outletMeta?.name || 'Store',
                        business_module: payload.outletMeta?.business_module || 'ALL',
                        recordCount: calculatedTotal,
                    }];
            }
        }
        const scope = payload.scope === 'ALL' || (outlets.length > 1) ? 'ALL' : 'OUTLET';
        const portableOutlet = (0, outletBackupKeys_1.portableArchiveOutlet)(fileBuffer);
        if (portableOutlet && (scope !== 'OUTLET' || outlets.length !== 1 ||
            String(outlets[0].code || '').trim().toUpperCase() !== portableOutlet)) {
            throw new Error('The portable archive contents do not match its outlet.');
        }
        return {
            format: payload.format || 'FAMALTH_ARCHIVE',
            version: payload.version || '3.0',
            scope,
            exportedAt: payload.exportedAt || payload.createdAt || new Date().toISOString(),
            sourceOutletCode: payload.sourceOutletCode || payload.outletCode || (scope === 'ALL' ? 'ENTERPRISE_ALL' : 'SINGLE_OUTLET'),
            totalRecords: payload.totalRecords || calculatedTotal,
            outlets,
            tables: tableSummaries,
        };
    }
    /**
     * 12. Upgraded Granular Restore (.fambak)
     * Supports Selective Outlet Restore from Complete Backup or Single Outlet Backup,
     * safe rollback-capable database transaction, and auto-sequence synchronization.
     */
    static async restoreFambakBackup(activeDb, fileBuffer, options = {}) {
        const manifest = await this.inspectBackupManifest(fileBuffer);
        let jsonText = '';
        try {
            jsonText = decryptFambakBuffer(fileBuffer);
        }
        catch (dErr) {
            if (fileBuffer.length >= 4 && fileBuffer[0] === 0x50 && fileBuffer[1] === 0x4B) {
                const unzipper = require('unzipper');
                const directory = await unzipper.Open.buffer(fileBuffer);
                for (const f of directory.files) {
                    if (f.path === 'database.json') {
                        jsonText = (await f.buffer()).toString('utf8');
                        break;
                    }
                }
            }
            else {
                throw new Error(`Secured backup restore failed: ${dErr.message}`);
            }
        }
        const payload = JSON.parse(jsonText);
        if (payload.format === completeOutletBackup_service_1.completeOutletFormat) {
            throw new Error('Restore this complete outlet .fambak from the selected outlet row in the Software Owner Console.');
        }
        const tables = payload.tables || {};
        let totalRecordsRestored = 0;
        const tablesRestored = [];
        const { columnTypes: colMap, requiredDefaults } = await readRestoreColumns(activeDb);
        // Dynamic discovery of existing base tables in public schema
        let existingTables = new Set();
        try {
            const tRows = await activeDb.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`, { type: sequelize_1.QueryTypes.SELECT }).catch(() => []);
            existingTables = new Set(tRows.map((r) => Array.isArray(r) ? r[0] : (r?.table_name || r?.TABLE_NAME || r)).filter(Boolean));
        }
        catch (_) { }
        // Primary key mapping for intelligent upserts
        const pkMap = new Map();
        try {
            const pkRows = await activeDb.query(`
        SELECT kcu.table_name, kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu 
          ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
        WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public';
      `, { type: sequelize_1.QueryTypes.SELECT }).catch(() => []);
            for (const r of pkRows) {
                const tName = Array.isArray(r) ? r[0] : (r.table_name || r.TABLE_NAME);
                const colName = Array.isArray(r) ? r[1] : (r.column_name || r.COLUMN_NAME);
                if (!tName || !colName)
                    continue;
                if (!pkMap.has(tName))
                    pkMap.set(tName, []);
                pkMap.get(tName).push(colName);
            }
        }
        catch (_) { }
        const masterEntityTables = new Set([
            'tax_groups', 'tax_group_components', 'item_groups', 'subcategories', 'brands',
            'system_settings', 'app_branding', 'payment_methods', 'sale_sources', 'numbering_settings',
            'stock_locations', 'item_master', 'item_modifiers', 'item_boms', 'product_templates', 'item_attributes',
            'customers', 'suppliers', 'supplier_master', 'restaurant_tables', 'restaurant_floors',
            'floors', 'dining_areas', 'table_types', 'kitchen_stations', 'kot_printers', 'table_reservations',
            'taxes_master', 'tax_profiles', 'document_sequences', 'bill_value_promos', 'sales_schemes',
            'clinic_doctors', 'clinic_services', 'clinic_patients',
            'transport_vehicles', 'transport_drivers',
            'hr_offices', 'hr_departments', 'hr_designations', 'hr_shifts', 'hr_holidays', 'hr_leave_types', 'hr_salary_components', 'hr_pay_structures', 'hr_employees', 'hr_biometric_devices', 'bank_accounts'
        ]);
        // Topological dependency order: Independent Masters -> Purchases -> Sales -> Sales-Dependents -> Ledgers
        const restoreOrder = [
            // 1. Masters
            'users',
            'tax_profiles', 'tax_groups', 'tax_group_components', 'item_groups', 'subcategories', 'brands',
            'system_settings', 'app_branding', 'payment_methods', 'sale_sources', 'numbering_settings',
            'stock_locations', 'item_master', 'item_modifiers', 'item_boms',
            'customers', 'supplier_master', 'bank_accounts',
            'hr_offices', 'hr_designations', 'hr_shifts', 'hr_holidays', 'hr_leave_types', 'hr_salary_components',
            'hr_pay_structures', 'hr_pay_structure_components', 'hr_employees', 'hr_biometric_devices',
            'floors', 'dining_areas', 'table_types', 'kitchen_stations', 'restaurant_tables', 'table_reservations',
            // 2. Purchases & GRN
            'purchase_orders', 'purchase_order_items',
            'goods_receipts', 'goods_receipt_items', 'supplier_bills', 'supplier_payments',
            // 3. Sales Headers & Items
            'sales_headers', 'sales_items',
            // 4. Sales-Dependent Collections, Advances & Kitchen
            'customer_advances', 'customer_repayments',
            'sales_credit_notes', 'sales_refunds',
            'kot_headers', 'kot_items',
            'clinic_appointments',
            'milk_subscriptions', 'milk_subscription_items', 'milk_subscription_consumptions',
            // 5. HRMS & Payroll
            'hr_loans', 'hr_loan_transactions', 'hr_leave_balances', 'hr_leave_applications',
            'hr_salary_revisions', 'hr_arrears', 'hr_attendance_punches',
            'hr_sales_commissions', 'hr_cashier_handovers', 'hr_payroll_runs', 'hr_payroll_details',
            // 6. Financial & Stock Ledgers
            'expenses', 'accounting_vouchers', 'voucher_lines', 'cash_ledger', 'stock_ledger',
            'user_notes'
        ];
        const isSelectiveOutlet = Boolean(options.selectedOutletCode) || options.scope === 'OUTLET' || manifest.scope === 'OUTLET';
        if (isSelectiveOutlet) {
            const selectedCode = (options.selectedOutletCode || manifest.sourceOutletCode || (manifest.outlets[0]?.code) || '').trim();
            const matchedOutlet = manifest.outlets.find(o => String(o.code).toLowerCase() === selectedCode.toLowerCase());
            if (!matchedOutlet)
                throw new Error('The selected source outlet is missing from the backup.');
            const sourceOutletId = matchedOutlet ? Number(matchedOutlet.id) : Number(manifest.outlets[0]?.id || 1);
            let destOutletCode = String(options.targetOutletCode || selectedCode || `OUT_${options.targetOutletId || 1}`).trim();
            let destOutletId;
            const targetById = !options.targetOutletCode && Boolean(options.targetOutletId);
            const restaurantMasters = {
                floor_id: new Map(),
                dining_area_id: new Map(),
                table_type_id: new Map(),
            };
            const restaurantMasterIds = {
                floors: restaurantMasters.floor_id,
                dining_areas: restaurantMasters.dining_area_id,
                table_types: restaurantMasters.table_type_id,
            };
            await activeDb.transaction(async (t) => {
                const [existingOutlet] = await activeDb.query(`SELECT id, outlet_code FROM outlets WHERE ${targetById ? 'id = :targetOutletId' : 'UPPER(outlet_code) = UPPER(:destOutletCode)'} LIMIT 1 FOR UPDATE;`, { replacements: targetById ? { targetOutletId: options.targetOutletId } : { destOutletCode }, type: sequelize_1.QueryTypes.SELECT, transaction: t });
                if (existingOutlet) {
                    destOutletId = Number(existingOutlet.id);
                    destOutletCode = existingOutlet.outlet_code;
                }
                else {
                    if (targetById)
                        throw new Error('The destination outlet ID does not exist.');
                    const [createdOutlet] = await activeDb.query(`INSERT INTO outlets (outlet_code, outlet_name, business_module, created_at, updated_at)
             VALUES (:destOutletCode, :name, :bizModule, NOW(), NOW())
             RETURNING id;`, {
                        replacements: {
                            destOutletCode,
                            name: matchedOutlet?.name || `Outlet ${destOutletCode}`,
                            bizModule: matchedOutlet?.business_module || 'ALL',
                        },
                        type: sequelize_1.QueryTypes.SELECT,
                        transaction: t,
                    });
                    destOutletId = Number(createdOutlet.id);
                }
                if (options.overwriteExisting) {
                    // Break self/circular references before deletion so FK constraints do not abort transaction
                    if (existingTables.has('sales_headers')) {
                        await activeDb.query(`UPDATE "sales_headers" SET original_sale_id = NULL, previous_sale_id = NULL, replaced_by_sale_id = NULL WHERE outlet_id = :destOutletId;`, { replacements: { destOutletId }, transaction: t }).catch(() => { });
                    }
                    if (existingTables.has('kot_headers')) {
                        await activeDb.query(`UPDATE "kot_headers" SET sales_header_id = NULL WHERE outlet_id = :destOutletId;`, { replacements: { destOutletId }, transaction: t }).catch(() => { });
                    }
                    // Strict reverse-dependency ordered child deletes with table existence check
                    const safeChildDeletes = [
                        { tbl: 'sales_credit_notes', q: `DELETE FROM "sales_credit_notes" WHERE sale_id IN (SELECT id FROM "sales_headers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'sales_refunds', q: `DELETE FROM "sales_refunds" WHERE sale_id IN (SELECT id FROM "sales_headers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'customer_loyalty_ledger', q: `DELETE FROM "customer_loyalty_ledger" WHERE sale_id IN (SELECT id FROM "sales_headers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'draw_vouchers', q: `DELETE FROM "draw_vouchers" WHERE sale_id IN (SELECT id FROM "sales_headers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'hr_sales_commissions', q: `DELETE FROM "hr_sales_commissions" WHERE sale_id IN (SELECT id FROM "sales_headers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'customer_item_advances', q: `DELETE FROM "customer_item_advances" WHERE outlet_id = :destOutletId` },
                        { tbl: 'customer_advances', q: `DELETE FROM "customer_advances" WHERE outlet_id = :destOutletId` },
                        { tbl: 'customer_repayments', q: `DELETE FROM "customer_repayments" WHERE outlet_id = :destOutletId` },
                        { tbl: 'milk_subscription_consumptions', q: `DELETE FROM "milk_subscription_consumptions" WHERE outlet_id = :destOutletId` },
                        { tbl: 'milk_subscription_items', q: `DELETE FROM "milk_subscription_items" WHERE subscription_id IN (SELECT id FROM "milk_subscriptions" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'milk_subscriptions', q: `DELETE FROM "milk_subscriptions" WHERE outlet_id = :destOutletId` },
                        { tbl: 'sales_items', q: `DELETE FROM "sales_items" WHERE sale_id IN (SELECT id FROM "sales_headers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'clinic_appointments', q: `DELETE FROM "clinic_appointments" WHERE outlet_id = :destOutletId` },
                        { tbl: 'kot_items', q: `DELETE FROM "kot_items" WHERE kot_header_id IN (SELECT id FROM "kot_headers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'kot_headers', q: `DELETE FROM "kot_headers" WHERE outlet_id = :destOutletId` },
                        { tbl: 'sales_headers', q: `DELETE FROM "sales_headers" WHERE outlet_id = :destOutletId` },
                        { tbl: 'purchase_order_items', q: `DELETE FROM "purchase_order_items" WHERE po_id IN (SELECT id FROM "purchase_orders" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'purchase_orders', q: `DELETE FROM "purchase_orders" WHERE outlet_id = :destOutletId` },
                        { tbl: 'goods_receipt_items', q: `DELETE FROM "goods_receipt_items" WHERE grn_id IN (SELECT id FROM "goods_receipts" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'goods_receipts', q: `DELETE FROM "goods_receipts" WHERE outlet_id = :destOutletId` },
                        { tbl: 'voucher_lines', q: `DELETE FROM "voucher_lines" WHERE voucher_id IN (SELECT id FROM "accounting_vouchers" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'accounting_vouchers', q: `DELETE FROM "accounting_vouchers" WHERE outlet_id = :destOutletId` },
                        { tbl: 'supplier_bills', q: `DELETE FROM "supplier_bills" WHERE outlet_id = :destOutletId` },
                        { tbl: 'supplier_payments', q: `DELETE FROM "supplier_payments" WHERE outlet_id = :destOutletId` },
                        { tbl: 'expenses', q: `DELETE FROM "expenses" WHERE outlet_id = :destOutletId` },
                        { tbl: 'cash_ledger', q: `DELETE FROM "cash_ledger" WHERE outlet_id = :destOutletId` },
                        { tbl: 'stock_ledger', q: `DELETE FROM "stock_ledger" WHERE outlet_id = :destOutletId` },
                        { tbl: 'table_reservations', q: `DELETE FROM "table_reservations" WHERE outlet_id = :destOutletId` },
                        { tbl: 'restaurant_tables', q: `DELETE FROM "restaurant_tables" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_payroll_details', q: `DELETE FROM "hr_payroll_details" WHERE payroll_run_id IN (SELECT id FROM "hr_payroll_runs" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'hr_payroll_runs', q: `DELETE FROM "hr_payroll_runs" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_loan_transactions', q: `DELETE FROM "hr_loan_transactions" WHERE loan_id IN (SELECT id FROM "hr_loans" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'hr_loans', q: `DELETE FROM "hr_loans" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_arrears', q: `DELETE FROM "hr_arrears" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_salary_revisions', q: `DELETE FROM "hr_salary_revisions" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_leave_applications', q: `DELETE FROM "hr_leave_applications" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_leave_balances', q: `DELETE FROM "hr_leave_balances" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_cashier_handovers', q: `DELETE FROM "hr_cashier_handovers" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_attendance_punches', q: `DELETE FROM "hr_attendance_punches" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_pay_structure_components', q: `DELETE FROM "hr_pay_structure_components" WHERE pay_structure_id IN (SELECT id FROM "hr_pay_structures" WHERE outlet_id = :destOutletId)` },
                        { tbl: 'hr_pay_structures', q: `DELETE FROM "hr_pay_structures" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_salary_components', q: `DELETE FROM "hr_salary_components" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_leave_types', q: `DELETE FROM "hr_leave_types" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_shifts', q: `DELETE FROM "hr_shifts" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_holidays', q: `DELETE FROM "hr_holidays" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_designations', q: `DELETE FROM "hr_designations" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_biometric_devices', q: `DELETE FROM "hr_biometric_devices" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_employees', q: `DELETE FROM "hr_employees" WHERE outlet_id = :destOutletId` },
                        { tbl: 'hr_offices', q: `DELETE FROM "hr_offices" WHERE outlet_id = :destOutletId` },
                        { tbl: 'user_notes', q: `DELETE FROM "user_notes" WHERE outlet_id = :destOutletId` }
                    ];
                    for (const item of safeChildDeletes) {
                        if (Array.isArray(tables[item.tbl]) && existingTables.has(item.tbl)) {
                            try {
                                await activeDb.query('SAVEPOINT sp_del', { transaction: t });
                                await activeDb.query(item.q, { replacements: { destOutletId }, transaction: t });
                                await activeDb.query('RELEASE SAVEPOINT sp_del', { transaction: t });
                            }
                            catch (_) {
                                await activeDb.query('ROLLBACK TO SAVEPOINT sp_del', { transaction: t }).catch(() => { });
                            }
                        }
                    }
                }
                const childParentLinks = {
                    sales_items: { fk: 'sale_id', parentTable: 'sales_headers' },
                    kot_items: { fk: 'kot_header_id', parentTable: 'kot_headers' },
                    purchase_order_items: { fk: 'po_id', parentTable: 'purchase_orders' },
                    goods_receipt_items: { fk: 'grn_id', parentTable: 'goods_receipts' },
                    voucher_lines: { fk: 'voucher_id', parentTable: 'accounting_vouchers' },
                    milk_subscription_items: { fk: 'subscription_id', parentTable: 'milk_subscriptions' },
                    hr_pay_structure_components: { fk: 'pay_structure_id', parentTable: 'hr_pay_structures' },
                    hr_loan_transactions: { fk: 'loan_id', parentTable: 'hr_loans' },
                    hr_payroll_details: { fk: 'payroll_run_id', parentTable: 'hr_payroll_runs' },
                    damage_items: { fk: 'damage_id', parentTable: 'damage_headers' },
                    tax_group_components: { fk: 'tax_group_id', parentTable: 'tax_groups' },
                };
                const allowedParentIdsCache = new Map();
                const getAllowedParentIds = (parentTable) => {
                    if (allowedParentIdsCache.has(parentTable))
                        return allowedParentIdsCache.get(parentTable);
                    const pRows = Array.isArray(tables[parentTable]) ? tables[parentTable] : [];
                    const idSet = new Set();
                    for (const pr of pRows) {
                        if (!pr || typeof pr !== 'object')
                            continue;
                        const matchesOutlet = ('outlet_id' in pr && Number(pr.outlet_id) === sourceOutletId) ||
                            (!('outlet_id' in pr) && 'outlet_code' in pr && String(pr.outlet_code).toLowerCase() === selectedCode.toLowerCase());
                        if (matchesOutlet && pr.id != null) {
                            idSet.add(Number(pr.id));
                        }
                    }
                    allowedParentIdsCache.set(parentTable, idSet);
                    return idSet;
                };
                const fullRestoreList = [
                    ...restoreOrder,
                    ...Object.keys(tables).filter((tName) => !restoreOrder.includes(tName) &&
                        tName !== 'outlets' &&
                        tName !== 'schema_version' &&
                        tName !== 'cloud_backup_snapshots'),
                ];
                for (const tbl of fullRestoreList) {
                    if (existingTables.size > 0 && !existingTables.has(tbl))
                        continue;
                    const rawRows = tables[tbl];
                    if (!Array.isArray(rawRows) || rawRows.length === 0)
                        continue;
                    const validColMap = colMap.get(tbl);
                    if (colMap.size > 0 && !validColMap)
                        continue;
                    const pks = pkMap.get(tbl) || [];
                    // Filter rows strictly for this specific outlet (never pull or overwrite another outlet's rows)
                    const childLink = childParentLinks[tbl];
                    const scopedRows = rawRows.filter(row => {
                        if (!row || typeof row !== 'object')
                            return false;
                        if ('outlet_id' in row)
                            return Number(row.outlet_id) === sourceOutletId;
                        if ('outlet_code' in row)
                            return String(row.outlet_code).toLowerCase() === selectedCode.toLowerCase();
                        if (childLink) {
                            const allowedParents = getAllowedParentIds(childLink.parentTable);
                            return allowedParents.has(Number(row[childLink.fk]));
                        }
                        return false;
                    });
                    if (scopedRows.length === 0)
                        continue;
                    const saleIds = new Map();
                    const pendingSaleLinks = [];
                    for (const row of scopedRows) {
                        if (tbl === 'users' && ['SUPER_ADMIN', 'ENTERPRISE_ADMIN'].includes(String(row.role || '').toUpperCase()))
                            continue;
                        const rowCopy = { ...row };
                        if ('outlet_id' in rowCopy) {
                            rowCopy.outlet_id = destOutletId;
                        }
                        if ('outlet_code' in rowCopy)
                            rowCopy.outlet_code = destOutletCode;
                        if (tbl === 'restaurant_tables') {
                            for (const [column, ids] of Object.entries(restaurantMasters)) {
                                if (rowCopy[column] != null)
                                    rowCopy[column] = ids.get(Number(rowCopy[column])) ?? null;
                            }
                        }
                        // If restoring employee, nullify dangling foreign keys to avoid PostgreSQL constraint violations
                        if (tbl === 'hr_employees') {
                            if (rowCopy.level1_approver_id)
                                rowCopy.level1_approver_id = null;
                            if (rowCopy.level2_approver_id)
                                rowCopy.level2_approver_id = null;
                        }
                        // Prevent duplicate masters when IDs differ from auto-created records
                        const ownerColumn = validColMap?.has('outlet_id') && 'outlet_id' in rowCopy ? 'outlet_id'
                            : validColMap?.has('outlet_code') && 'outlet_code' in rowCopy ? 'outlet_code' : undefined;
                        const shouldUpsert = Boolean(ownerColumn) && tbl !== 'users' &&
                            (options.overwriteExisting === true || masterEntityTables.has(tbl));
                        if (masterDedupe_1.MASTER_NATURAL_KEYS[tbl]) {
                            const existingMasterId = await (0, masterDedupe_1.findExistingMasterByNaturalKey)(activeDb, tbl, rowCopy, validColMap, t);
                            if (existingMasterId !== null && existingMasterId !== rowCopy.id) {
                                if (tbl === 'sales_headers')
                                    saleIds.set(Number(row.id), Number(existingMasterId));
                                if (shouldUpsert && pks.includes('id')) {
                                    rowCopy.id = existingMasterId;
                                }
                                else {
                                    continue;
                                }
                            }
                        }
                        const saleLinks = tbl === 'sales_headers' ? deferSaleRevisionLinks(rowCopy, validColMap) : {};
                        const restaurantIds = restaurantMasterIds[tbl];
                        if (restaurantIds && rowCopy.id != null) {
                            const [occupied] = await activeDb.query(`SELECT outlet_id FROM "${tbl}" WHERE id = $1`, { bind: [rowCopy.id], type: sequelize_1.QueryTypes.SELECT, transaction: t });
                            if (occupied && Number(occupied.outlet_id) !== destOutletId)
                                delete rowCopy.id;
                        }
                        const cols = Object.keys(rowCopy).filter(c => !validColMap || validColMap.has(c));
                        if (cols.length === 0)
                            continue;
                        const colList = cols.map(c => `"${c}"`).join(', ');
                        const { valPlaceholders, values } = restoreRowValues(rowCopy, cols, validColMap, requiredDefaults.get(tbl));
                        // Upsert strategy: Overwrite on Rollback, or Merge upsert for Entity Masters
                        let sql = `INSERT INTO "${tbl}" (${colList}) VALUES (${valPlaceholders})`;
                        if (shouldUpsert && pks.length > 0) {
                            const nonPkCols = cols.filter(c => !pks.includes(c));
                            if (nonPkCols.length > 0) {
                                const updateClause = nonPkCols.map(c => `"${c}" = EXCLUDED."${c}"`).join(', ');
                                sql += ` ON CONFLICT (${pks.map(c => `"${c}"`).join(', ')}) DO UPDATE SET ${updateClause}
                  WHERE "${tbl}"."${ownerColumn}" = EXCLUDED."${ownerColumn}";`;
                            }
                            else {
                                sql += ` ON CONFLICT DO NOTHING;`;
                            }
                        }
                        else {
                            sql += ` ON CONFLICT DO NOTHING;`;
                        }
                        let affected;
                        try {
                            await activeDb.query('SAVEPOINT sp_row', { transaction: t });
                            const hasSaleLinks = Object.keys(saleLinks).length > 0;
                            const returnId = restaurantIds || hasSaleLinks;
                            const qRes = returnId
                                ? await activeDb.query(sql.replace(/;$/, '') + ' RETURNING id', {
                                    bind: values, transaction: t, type: sequelize_1.QueryTypes.SELECT,
                                })
                                : await activeDb.query(sql, { bind: values, transaction: t });
                            await activeDb.query('RELEASE SAVEPOINT sp_row', { transaction: t });
                            affected = returnId ? qRes.length : Number(qRes?.[1]?.rowCount ?? 1);
                            if (affected > 0 && hasSaleLinks) {
                                pendingSaleLinks.push({ id: Number(qRes[0].id), outletId: destOutletId, links: saleLinks });
                            }
                            if (restaurantIds && qRes[0]?.id != null) {
                                restaurantIds.set(Number(row.id), Number(qRes[0].id));
                            }
                            else if (restaurantIds) {
                                throw new Error('Could not match the archived restaurant setup to this outlet.');
                            }
                            totalRecordsRestored += (affected > 0 ? affected : 0);
                        }
                        catch (error) {
                            throw new Error(`Restore stopped in ${tbl}: ${error.message}`, { cause: error });
                        }
                        if (affected === 0 && ownerColumn && pks.length && pks.every(col => cols.includes(col))) {
                            const [conflict] = await activeDb.query(`SELECT 1 FROM "${tbl}" WHERE ${pks.map((col, index) => `"${col}" = $${index + 1}`).join(' AND ')}
                  AND "${ownerColumn}" IS DISTINCT FROM $${pks.length + 1} LIMIT 1;`, { bind: [...pks.map(col => rowCopy[col]), rowCopy[ownerColumn]], type: sequelize_1.QueryTypes.SELECT, transaction: t });
                            if (conflict)
                                throw new Error(`Restore stopped because ${tbl} contains record IDs already used by another outlet.`);
                        }
                    }
                    await restoreSaleRevisionLinks(activeDb, t, scopedRows, saleIds, pendingSaleLinks);
                    tablesRestored.push(tbl);
                }
                if (options.requireActiveUser) {
                    const [user] = await activeDb.query(`SELECT 1 FROM users WHERE outlet_id = :destOutletId AND is_active = TRUE
               AND NULLIF(TRIM(username), '') IS NOT NULL
               AND NULLIF(TRIM(password_hash), '') IS NOT NULL LIMIT 1;`, { replacements: { destOutletId }, type: sequelize_1.QueryTypes.SELECT, transaction: t });
                    if (!user) {
                        throw new Error('No active sign-in account could be restored for this outlet. Create a fresh .fambak on the source server with the updated backup service, then retry.');
                    }
                }
                // Sequence reset
                try {
                    await activeDb.query(`
            DO $$
            DECLARE
              r RECORD;
            BEGIN
              FOR r IN (
                SELECT c.table_name, c.column_name, pg_get_serial_sequence(c.table_name, c.column_name) AS seq_name
                FROM information_schema.columns c
                WHERE c.table_schema = 'public' AND pg_get_serial_sequence(c.table_name, c.column_name) IS NOT NULL
              ) LOOP
                EXECUTE format('SELECT setval(''%s'', COALESCE((SELECT MAX(%I) FROM %I), 1), true)', r.seq_name, r.column_name, r.table_name);
              END LOOP;
            END $$;
          `, { transaction: t });
                }
                catch (_) { }
            });
            // Run post-restore database schema healing, migrations and reset cloud backup to OFF
            await (0, postRestoreHealing_1.runPostRestoreHealing)(activeDb);
            return {
                success: true,
                totalRecordsRestored,
                tablesRestored,
                restoredOutletCode: destOutletCode,
                targetOutletId: destOutletId,
            };
        }
        else {
            // Full Enterprise Restore
            await activeDb.transaction(async (t) => {
                const fullRestoreList = [
                    ...restoreOrder,
                    ...Object.keys(tables).filter((tName) => !restoreOrder.includes(tName) &&
                        tName !== 'outlets' &&
                        tName !== 'schema_version' &&
                        tName !== 'cloud_backup_snapshots'),
                ];
                for (const tbl of fullRestoreList) {
                    if (existingTables.size > 0 && !existingTables.has(tbl))
                        continue;
                    const rows = tables[tbl];
                    if (!Array.isArray(rows) || rows.length === 0)
                        continue;
                    const validColMap = colMap.get(tbl);
                    if (colMap.size > 0 && !validColMap)
                        continue;
                    const pks = pkMap.get(tbl) || [];
                    const saleIds = new Map();
                    const pendingSaleLinks = [];
                    for (const row of rows) {
                        const rowCopy = { ...row };
                        const shouldUpsert = options.overwriteExisting === true || masterEntityTables.has(tbl);
                        if (masterDedupe_1.MASTER_NATURAL_KEYS[tbl]) {
                            const existingMasterId = await (0, masterDedupe_1.findExistingMasterByNaturalKey)(activeDb, tbl, rowCopy, validColMap, t);
                            if (existingMasterId !== null && existingMasterId !== rowCopy.id) {
                                if (tbl === 'sales_headers')
                                    saleIds.set(Number(row.id), Number(existingMasterId));
                                if (shouldUpsert && pks.includes('id')) {
                                    rowCopy.id = existingMasterId;
                                }
                                else {
                                    continue;
                                }
                            }
                        }
                        const saleLinks = tbl === 'sales_headers' ? deferSaleRevisionLinks(rowCopy, validColMap) : {};
                        const cols = Object.keys(rowCopy).filter(c => !validColMap || validColMap.has(c));
                        if (cols.length === 0)
                            continue;
                        const colList = cols.map(c => `"${c}"`).join(', ');
                        const { valPlaceholders, values } = restoreRowValues(rowCopy, cols, validColMap, requiredDefaults.get(tbl));
                        let sql = `INSERT INTO "${tbl}" (${colList}) VALUES (${valPlaceholders})`;
                        if (shouldUpsert && pks.length > 0) {
                            const nonPkCols = cols.filter(c => !pks.includes(c));
                            if (nonPkCols.length > 0) {
                                const updateClause = nonPkCols.map(c => `"${c}" = EXCLUDED."${c}"`).join(', ');
                                sql += ` ON CONFLICT (${pks.map(c => `"${c}"`).join(', ')}) DO UPDATE SET ${updateClause};`;
                            }
                            else {
                                sql += ` ON CONFLICT DO NOTHING;`;
                            }
                        }
                        else {
                            sql += ` ON CONFLICT DO NOTHING;`;
                        }
                        try {
                            await activeDb.query('SAVEPOINT sp_row', { transaction: t });
                            const hasSaleLinks = Object.keys(saleLinks).length > 0;
                            const qRes = hasSaleLinks
                                ? await activeDb.query(sql.replace(/;$/, '') + ' RETURNING id', {
                                    bind: values, transaction: t, type: sequelize_1.QueryTypes.SELECT,
                                })
                                : await activeDb.query(sql, { bind: values, transaction: t });
                            await activeDb.query('RELEASE SAVEPOINT sp_row', { transaction: t });
                            const affected = hasSaleLinks ? qRes.length : Number(qRes?.[1]?.rowCount ?? 1);
                            if (affected > 0 && hasSaleLinks) {
                                pendingSaleLinks.push({ id: Number(qRes[0].id), outletId: Number(rowCopy.outlet_id), links: saleLinks });
                            }
                            totalRecordsRestored += (affected > 0 ? affected : 0);
                        }
                        catch (_) {
                            await activeDb.query('ROLLBACK TO SAVEPOINT sp_row', { transaction: t }).catch(() => { });
                        }
                    }
                    await restoreSaleRevisionLinks(activeDb, t, rows, saleIds, pendingSaleLinks);
                    tablesRestored.push(tbl);
                }
                try {
                    await activeDb.query(`
            DO $$
            DECLARE
              r RECORD;
            BEGIN
              FOR r IN (
                SELECT c.table_name, c.column_name, pg_get_serial_sequence(c.table_name, c.column_name) AS seq_name
                FROM information_schema.columns c
                WHERE c.table_schema = 'public' AND pg_get_serial_sequence(c.table_name, c.column_name) IS NOT NULL
              ) LOOP
                EXECUTE format('SELECT setval(''%s'', COALESCE((SELECT MAX(%I) FROM %I), 1), true)', r.seq_name, r.column_name, r.table_name);
              END LOOP;
            END $$;
          `, { transaction: t });
                }
                catch (_) { }
            });
            // Run post-restore database schema healing, migrations and reset cloud backup to OFF
            await (0, postRestoreHealing_1.runPostRestoreHealing)(activeDb);
            return {
                success: true,
                totalRecordsRestored,
                tablesRestored,
                restoredOutletCode: 'ALL',
                targetOutletId: null,
            };
        }
    }
    /**
     * 13. List Cloud Snapshots & Remote Backups
     */
    static async listCloudSnapshots(outletCode, isSuperAdmin = false, activeDb) {
        const searchRoots = getBackupSearchRoots();
        const allowed = ['.fambak', '.posbak', '.enc', '.zip'];
        const collected = [];
        const seenFiles = new Set();
        for (const root of searchRoots) {
            const allFiles = await getDirectorySizeAndFiles(root, allowed);
            for (const f of allFiles.files) {
                if (seenFiles.has(f.name))
                    continue;
                seenFiles.add(f.name);
                const isEnterprise = f.name.includes('all') || f.name.includes('enterprise') || f.name.includes('system_full');
                let fileOutlet = 'ALL';
                if (!isEnterprise) {
                    const match = f.name.match(/(?:outlet_backup|tenant_backup)_([^_]+)_/);
                    if (match && match[1])
                        fileOutlet = match[1];
                }
                // STRICT OUTLET DATA ISOLATION:
                // If an outlet is specified (outletCode !== 'ALL'), only return files for this specific outlet.
                // Enterprise full backups and other outlets are strictly excluded.
                if (outletCode && outletCode !== 'ALL') {
                    if (fileOutlet !== outletCode) {
                        continue;
                    }
                }
                else if (!isSuperAdmin) {
                    continue;
                }
                collected.push({
                    filename: f.name,
                    sizeBytes: f.size,
                    sizePretty: formatBytes(f.size),
                    createdAt: f.mtime.toISOString(),
                    timeAgo: timeSince(f.mtime),
                    scope: isEnterprise ? 'ALL' : 'OUTLET',
                    outletCode: fileOutlet,
                    storageLocation: f.path.includes('enterprise') ? 'ENTERPRISE_CLOUD' : (f.path.includes('outlets') ? 'TENANT_ISOLATED' : 'LOCAL_SERVER'),
                    downloadUrl: `/api/backup/download/${encodeURIComponent(f.name)}`,
                });
            }
        }
        // Merge snapshots persisted in PostgreSQL (survives Render ephemeral disk resets)
        if (activeDb) {
            try {
                await this.ensureCloudSnapshotTable(activeDb);
                const queryAll = isSuperAdmin && (!outletCode || outletCode === 'ALL');
                const dbRows = queryAll
                    ? await activeDb.query(`SELECT filename, outlet_code, scope, size_bytes, created_at FROM cloud_backup_snapshots ORDER BY created_at DESC LIMIT 100;`, { type: sequelize_1.QueryTypes.SELECT })
                    : await activeDb.query(`SELECT filename, outlet_code, scope, size_bytes, created_at FROM cloud_backup_snapshots WHERE LOWER(TRIM(outlet_code)) = LOWER(TRIM($1)) ORDER BY created_at DESC LIMIT 100;`, { bind: [String(outletCode || '').trim()], type: sequelize_1.QueryTypes.SELECT });
                for (const r of dbRows) {
                    if (!r?.filename || seenFiles.has(r.filename))
                        continue;
                    seenFiles.add(r.filename);
                    const created = r.created_at ? new Date(r.created_at) : new Date();
                    const sizeBytes = Number(r.size_bytes || 0);
                    collected.push({
                        filename: r.filename,
                        sizeBytes,
                        sizePretty: formatBytes(sizeBytes),
                        createdAt: created.toISOString(),
                        timeAgo: timeSince(created),
                        scope: r.scope || 'OUTLET',
                        outletCode: r.outlet_code || outletCode || 'OUTLET',
                        storageLocation: 'CLOUD_POSTGRES',
                        downloadUrl: `/api/backup/download/${encodeURIComponent(r.filename)}`,
                    });
                }
            }
            catch (_) { }
        }
        return collected.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
}
exports.TenantBackupService = TenantBackupService;
exports.default = TenantBackupService;
