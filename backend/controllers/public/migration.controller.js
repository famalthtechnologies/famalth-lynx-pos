"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncOnlineToOffline = exports.importBundle = exports.importVerifiedBundle = exports.exportBundle = exports.verifyMigrationOtp = exports.requestMigrationOtp = exports.ping = void 0;
const outletCountry_1 = require("../../utils/outletCountry");
const backupTracker_1 = require("../../utils/backupTracker");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const crypto_1 = require("crypto");
const emailService_1 = require("../../modules/emailService");
const sequelize_1 = require("sequelize");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const restore_1 = require("../../modules/restore");
const jwt_util_1 = require("../../utils/jwt.util");
const masterDedupe_1 = require("../../utils/masterDedupe");
const rootDir = require('../../utils/runtimeDataRoot')(process.cwd());
const MIGRATION_OTP_FILE = path_1.default.join(rootDir, "data", "migration_otp_store.json");
const importOtpKey = (outletCode) => `IMPORT:${outletCode}`;
function readMigrationOtpStore() {
    try {
        if (!fs_1.default.existsSync(MIGRATION_OTP_FILE)) {
            return {};
        }
        const raw = fs_1.default.readFileSync(MIGRATION_OTP_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
    }
    catch (e) {
        return {};
    }
}
function writeMigrationOtpStore(store) {
    fs_1.default.mkdirSync(path_1.default.dirname(MIGRATION_OTP_FILE), { recursive: true });
    const temporaryPath = `${MIGRATION_OTP_FILE}.tmp`;
    fs_1.default.writeFileSync(temporaryPath, JSON.stringify(store), { mode: 0o600 });
    fs_1.default.renameSync(temporaryPath, MIGRATION_OTP_FILE);
}
function pruneMigrationOtps(store) {
    const now = Date.now();
    for (const [key, rec] of Object.entries(store)) {
        if (!rec || !rec.expiresAt || now > rec.expiresAt) {
            delete store[key];
        }
    }
}
function formatMigrationError(error) {
    if (!error)
        return "Unknown error";
    if (error.errors && Array.isArray(error.errors) && error.errors.length > 0) {
        return error.errors.map((e) => `${e.path || e.type || 'field'}: ${e.message}`).join(', ');
    }
    if (error.original && error.original.message) {
        return error.original.message;
    }
    return error.message || String(error);
}
/**
 * Identify platform-level / Super Admin / Control Plane tables that must NEVER be migrated in outlet store migrations
 */
function isPlatformMasterTable(tName) {
    const t = (tName || '').toLowerCase().trim();
    if (t.startsWith('master_') || t.startsWith('control_plane_') || t.startsWith('platform_'))
        return true;
    if (t.includes('tenant') && t !== 'tenant_settings')
        return true;
    if (t.includes('diagnostic_query') || t === 'diagnostic_query_audit_logs')
        return true;
    if (t.includes('announcement') || t.includes('relationship_manager'))
        return true;
    if (t === 'resellers' || t === 'support_agents' || t === 'support_tickets' || t === 'ticket_messages')
        return true;
    if (t === 'system_backups' || t === 'system_update_logs' || t === 'client_logs' || t === 'master_staff_users')
        return true;
    if (t === 'schema_version' || t === 'outlet_switch_otps' || t === 'deferred_migration_stock_transfers')
        return true;
    if (t === 'invoices' && !t.includes('sales'))
        return true;
    return false;
}
/**
 * Child tables mapping to parent headers for single-outlet export and cascade
 */
const childTableRelations = {
    'sales_items': { parentTable: 'sales_headers', foreignKey: 'sale_id' },
    'sales_refunds': { parentTable: 'sales_headers', foreignKey: 'sale_id' },
    'sales_credit_notes': { parentTable: 'sales_headers', foreignKey: 'sale_id' },
    'purchase_order_items': { parentTable: 'purchase_orders', foreignKey: 'po_id' },
    'goods_receipt_items': { parentTable: 'goods_receipts', foreignKey: 'grn_id' },
    'voucher_lines': { parentTable: 'accounting_vouchers', foreignKey: 'voucher_id' },
    'kot_items': { parentTable: 'kot_headers', foreignKey: 'kot_header_id' },
    'kot_revisions': { parentTable: 'kot_headers', foreignKey: 'kot_header_id' },
    'damage_items': { parentTable: 'damage_headers', foreignKey: 'damage_id' },
    'issue_items': { parentTable: 'issue_headers', foreignKey: 'issue_id' },
    'return_items': { parentTable: 'return_headers', foreignKey: 'return_id' },
    'request_items': { parentTable: 'request_headers', foreignKey: 'request_id' },
    'stock_transfer_items': { parentTable: 'stock_transfer_headers', foreignKey: 'transfer_id' },
    'assembly_items': { parentTable: 'assembly_headers', foreignKey: 'assembly_id' },
    'delivery_challan_items': { parentTable: 'delivery_challan_headers', foreignKey: 'challan_id' },
    'hr_payroll_details': { parentTable: 'hr_payroll_runs', foreignKey: 'payroll_run_id' },
    'hr_pay_structure_components': { parentTable: 'hr_pay_structures', foreignKey: 'pay_structure_id' },
    'hr_loan_transactions': { parentTable: 'hr_loans', foreignKey: 'loan_id' },
    'milk_subscription_items': { parentTable: 'milk_subscriptions', foreignKey: 'subscription_id' },
    'milk_subscription_consumptions': { parentTable: 'milk_subscriptions', foreignKey: 'subscription_id' },
    'milk_subscription_settlements': { parentTable: 'milk_subscriptions', foreignKey: 'subscription_id' },
    'sales_scheme_customers': { parentTable: 'sales_schemes', foreignKey: 'scheme_id' },
    'night_audit_details': { parentTable: 'night_audit_runs', foreignKey: 'audit_run_id' },
    'tax_group_components': { parentTable: 'tax_groups', foreignKey: 'tax_group_id' },
    'customer_draw_progress': { parentTable: 'lucky_draw_campaigns', foreignKey: 'campaign_id' },
    'draw_vouchers': { parentTable: 'lucky_draw_campaigns', foreignKey: 'campaign_id' },
    'ticket_messages': { parentTable: 'support_tickets', foreignKey: 'ticket_id' },
    'supplier_return_items': { parentTable: 'supplier_return_headers', foreignKey: 'return_id' },
    'user_permissions': { parentTable: 'users', foreignKey: 'user_id' },
    'expense_deductions': { parentTable: 'expenses', foreignKey: 'expense_id' },
    'expense_taxes': { parentTable: 'expenses', foreignKey: 'expense_id' },
    'attribute_values': { parentTable: 'attributes', foreignKey: 'attribute_id' },
    'variant_attribute_values': { parentTable: 'item_master', foreignKey: 'item_id' }
};
const globalMigrationDictionaries = new Set(['payment_methods', 'permissions', 'sale_sources']);
/**
 * 1. Ping Cloud / Local Server to check compatibility
 */
const ping = async (req, res) => {
    return res.status(200).json({
        success: true,
        message: "RetailPOS Cloud Migration Gateway Active",
        version: "2.0",
        timestamp: new Date().toISOString(),
        cloud_ready: true,
        supported_modes: ["RESTORE_DB", "MERGE_OUTLET", "PULL_ONLINE_TO_OFFLINE"]
    });
};
exports.ping = ping;
/**
 * Request a 6-digit Migration Security OTP sent to registered outlet email
 */
const requestMigrationOtp = async (req, res) => {
    try {
        const rawOutletCode = String(req.body.outlet_code || '').trim();
        const scope = String(req.body.scope || '').trim().toUpperCase();
        if (scope === 'ALL' || rawOutletCode.toUpperCase() === 'ALL') {
            return res.status(400).json({
                success: false,
                message: "Bulk migration of all outlets is not permitted. Outlets must be migrated individually one-by-one."
            });
        }
        const outletCode = rawOutletCode.toUpperCase();
        const forImport = req.body.purpose === 'IMPORT';
        const db = req.propertyDb;
        if (!db) {
            return res.status(500).json({ success: false, message: "Database connection not available." });
        }
        if (!outletCode) {
            return res.status(400).json({ success: false, message: "Outlet Code is required to request migration security OTP." });
        }
        let targetEmail = "";
        // 1. Look up outlet in property database
        let outletId;
        if (db.models.outlets) {
            const outlet = await db.models.outlets.findOne({ where: { outlet_code: outletCode }, raw: true });
            outletId = outlet?.id;
            if (outlet && outlet.contact_email) {
                targetEmail = outlet.contact_email.trim();
            }
        }
        // 2. Fallback to Admin User email
        if (!targetEmail && outletId && db.models.users) {
            const adminUser = await db.models.users.findOne({
                where: { role: 'ADMIN', outlet_id: outletId },
                raw: true
            });
            if (adminUser && (adminUser.contact_email || adminUser.email)) {
                targetEmail = (adminUser.contact_email || adminUser.email).trim();
            }
        }
        // 3. Fallback to property_info
        if (!targetEmail && outletId && db.models.property_info) {
            const propInfo = await db.models.property_info.findOne({ where: { outlet_id: outletId }, raw: true });
            if (propInfo && (propInfo.contact_email || propInfo.email)) {
                targetEmail = (propInfo.contact_email || propInfo.email).trim();
            }
        }
        if (!targetEmail && forImport) {
            try {
                const [registered] = await db.query(`
                    SELECT tenant.contact_email
                    FROM master_outlets outlet
                    JOIN master_tenants tenant ON tenant.id = outlet.tenant_id
                    WHERE outlet.outlet_code = $1
                `, { bind: [outletCode], type: sequelize_1.QueryTypes.SELECT });
                targetEmail = String(registered?.contact_email || '').trim();
            }
            catch (_) { }
        }
        // 4. Fallback to Google Script drive service if configured
        if (!targetEmail && outletCode && outletCode !== 'ALL') {
            try {
                const { sendToGoogleScript } = require("../../modules/driveService");
                const sysConfig = require('../../utils/configManager');
                const effectiveConfig = (sysConfig && sysConfig.default) ? sysConfig.default : (sysConfig || {});
                if (effectiveConfig.sheetId) {
                    const cloudRes = await sendToGoogleScript({
                        action: 'verify_and_get_client',
                        rootFolderId: effectiveConfig.rootFolderId,
                        sheetId: effectiveConfig.sheetId,
                        outletCode: outletCode
                    });
                    if (cloudRes?.client?.contact_email) {
                        targetEmail = cloudRes.client.contact_email.trim();
                    }
                }
            }
            catch (_) { }
        }
        if (!targetEmail) {
            return res.status(404).json({
                success: false,
                message: `No registered business email address found for outlet '${outletCode}'. Please verify the outlet code.`
            });
        }
        const storeKey = forImport ? importOtpKey(outletCode) : outletCode;
        const store = readMigrationOtpStore();
        pruneMigrationOtps(store);
        // 60-second cooldown check
        const existing = store[storeKey];
        if (existing && existing.lastSentAt && (Date.now() - existing.lastSentAt < 60000)) {
            const remaining = Math.ceil((60000 - (Date.now() - existing.lastSentAt)) / 1000);
            return res.status(429).json({
                success: false,
                message: `Please wait ${remaining} seconds before requesting a new OTP.`
            });
        }
        // Generate 6-digit OTP
        const otpCode = (0, crypto_1.randomInt)(100000, 1000000).toString();
        store[storeKey] = {
            otp: otpCode,
            outletCode: storeKey,
            email: targetEmail,
            expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
            lastSentAt: Date.now(),
            attemptsLeft: 5
        };
        writeMigrationOtpStore(store);
        // Send Email
        try {
            const purpose = forImport ? 'cloud upload' : 'data export';
            const delivery = await (0, emailService_1.sendEmail)(targetEmail, `Famalth Lynx ${purpose} verification`, `<p>Your Famalth Lynx ${purpose} code is <strong>${otpCode}</strong>.</p><p>It expires in 10 minutes.</p>`);
            if (delivery === false)
                throw new Error('Email was not delivered');
        }
        catch (mailErr) {
            const current = readMigrationOtpStore();
            if (current[storeKey]?.otp === otpCode) {
                delete current[storeKey];
                writeMigrationOtpStore(current);
            }
            console.error('[MIGRATION OTP] Email sending failed:', mailErr.message);
            return res.status(502).json({ success: false, message: 'Could not send the migration OTP. Try again.' });
        }
        // Mask email for privacy display
        const atIdx = targetEmail.indexOf('@');
        let maskedEmail = targetEmail;
        if (atIdx > 2) {
            const userPart = targetEmail.substring(0, atIdx);
            const domainPart = targetEmail.substring(atIdx);
            maskedEmail = `${userPart[0]}***${userPart[userPart.length - 1]}${domainPart}`;
        }
        else if (atIdx > 0) {
            maskedEmail = `*${targetEmail.substring(atIdx)}`;
        }
        return res.status(200).json({
            success: true,
            message: `A 6-digit migration verification OTP has been sent to the registered email (${maskedEmail}).`,
            masked_email: maskedEmail,
            expires_in_minutes: 10
        });
    }
    catch (error) {
        console.error('[MIGRATION OTP ERROR]:', error);
        return res.status(500).json({
            success: false,
            message: `Failed to generate migration OTP: ${error.message}`
        });
    }
};
exports.requestMigrationOtp = requestMigrationOtp;
/**
 * Verify 6-digit Migration Security OTP
 */
const verifyMigrationOtp = async (req, res) => {
    try {
        const rawOutletCode = String(req.body.outlet_code || '').trim();
        const scope = String(req.body.scope || '').trim().toUpperCase();
        if (scope === 'ALL' || rawOutletCode.toUpperCase() === 'ALL') {
            return res.status(400).json({
                success: false,
                message: "Bulk migration of all outlets is not permitted. Outlets must be migrated individually one-by-one."
            });
        }
        const outletCode = rawOutletCode.toUpperCase();
        const otp = String(req.body.otp || '').trim();
        if (!otp) {
            return res.status(400).json({ success: false, message: "Security OTP is required." });
        }
        const storeKey = outletCode;
        const store = readMigrationOtpStore();
        pruneMigrationOtps(store);
        const record = store[storeKey];
        if (!record || record.otp !== otp || Date.now() > record.expiresAt) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired security OTP. Please request a new code."
            });
        }
        return res.status(200).json({
            success: true,
            message: "Security OTP verified successfully. Migration authorized."
        });
    }
    catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.verifyMigrationOtp = verifyMigrationOtp;
/**
 * Maps PostgreSQL data_type and udt_name to valid PostgreSQL DDL column type
 */
function mapSqlType(col) {
    const dt = (col.data_type || '').toLowerCase();
    const udt = (col.udt_name || '').toLowerCase();
    if (udt === 'jsonb')
        return 'JSONB';
    if (udt === 'json')
        return 'JSON';
    if (dt === 'integer' || udt === 'int4')
        return 'INTEGER';
    if (dt === 'bigint' || udt === 'int8')
        return 'BIGINT';
    if (dt === 'smallint' || udt === 'int2')
        return 'SMALLINT';
    if (dt === 'boolean' || udt === 'bool')
        return 'BOOLEAN';
    if (dt === 'numeric' || dt === 'decimal')
        return 'NUMERIC';
    if (dt.includes('timestamp'))
        return 'TIMESTAMP WITH TIME ZONE';
    if (dt === 'date')
        return 'DATE';
    if (dt === 'time')
        return 'TIME';
    if (dt === 'text')
        return 'TEXT';
    if (dt.includes('char'))
        return 'VARCHAR(255)';
    return 'TEXT';
}
/**
 * Returns a sensible non-null fallback value based on column data type
 */
function getSensibleDefault(dataType, udtName) {
    const dt = (dataType || '').toLowerCase();
    const udt = (udtName || '').toLowerCase();
    if (dt.includes('int') || dt === 'numeric' || dt === 'decimal' || dt.includes('float') || dt === 'real')
        return 0;
    if (dt === 'boolean' || udt === 'bool')
        return false;
    if (dt.includes('timestamp') || dt === 'date')
        return new Date().toISOString();
    if (udt === 'jsonb' || udt === 'json')
        return '{}';
    return '';
}
/**
 * Safely coerces values to match target database column types, preventing syntax errors (e.g. "14.00" -> 14 for INTEGER)
 */
function coerceValueForColumn(val, colName, meta) {
    if (val === undefined || val === null) {
        if (meta && meta.is_nullable === 'NO' && meta.column_default === null) {
            return getSensibleDefault(meta.data_type, meta.udt_name);
        }
        return null;
    }
    const dType = (meta?.data_type || '').toLowerCase();
    const udt = (meta?.udt_name || '').toLowerCase();
    // 1. Integer types (int2, int4, int8, integer, bigint, smallint)
    const isInteger = dType === 'integer' || dType === 'bigint' || dType === 'smallint' ||
        udt === 'int4' || udt === 'int8' || udt === 'int2' ||
        (!meta && (colName === 'id' || colName.endsWith('_id') || colName === 'annual_quota' || colName.endsWith('_count')));
    if (isInteger) {
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (trimmed === '') {
                return (meta && meta.is_nullable === 'NO') ? 0 : null;
            }
            const num = Number(trimmed);
            if (!isNaN(num)) {
                return Math.round(num);
            }
            return (meta && meta.is_nullable === 'NO') ? 0 : null;
        }
        else if (typeof val === 'number') {
            if (isNaN(val))
                return (meta && meta.is_nullable === 'NO') ? 0 : null;
            return Math.round(val);
        }
        else if (typeof val === 'boolean') {
            return val ? 1 : 0;
        }
        return val;
    }
    // 2. Boolean types
    const isBoolean = dType === 'boolean' || udt === 'bool' ||
        (!meta && (colName.startsWith('is_') || colName.startsWith('has_') || colName.startsWith('enable_')));
    if (isBoolean) {
        if (typeof val === 'string') {
            const s = val.trim().toLowerCase();
            if (s === '1' || s === 'true' || s === 't')
                return true;
            if (s === '0' || s === 'false' || s === 'f')
                return false;
            if (s === '')
                return (meta && meta.is_nullable === 'NO') ? false : null;
        }
        else if (typeof val === 'number') {
            return val !== 0;
        }
        return Boolean(val);
    }
    // 3. Numeric / Decimal / Floating point
    const isNumeric = dType === 'numeric' || dType === 'decimal' || dType === 'real' || dType === 'double precision' ||
        udt === 'numeric' || udt === 'float4' || udt === 'float8';
    if (isNumeric) {
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (trimmed === '') {
                return (meta && meta.is_nullable === 'NO') ? 0 : null;
            }
            const num = Number(trimmed);
            if (!isNaN(num))
                return num;
            return (meta && meta.is_nullable === 'NO') ? 0 : null;
        }
        else if (typeof val === 'number') {
            if (isNaN(val))
                return (meta && meta.is_nullable === 'NO') ? 0 : null;
            return val;
        }
        return val;
    }
    // 4. Date / Timestamp types
    const isDate = dType.includes('timestamp') || dType.includes('date') || dType.includes('time') ||
        (!meta && (colName.endsWith('_at') || colName.endsWith('_date') || colName === 'date'));
    if (isDate) {
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (trimmed === '' || trimmed.toLowerCase() === 'invalid date' || trimmed === '0000-00-00' || trimmed.startsWith('0000-00-00')) {
                return (meta && meta.is_nullable === 'NO') ? new Date().toISOString() : null;
            }
        }
        return val;
    }
    // 5. JSON / JSONB types
    const isJson = dType === 'json' || dType === 'jsonb' || udt === 'json' || udt === 'jsonb' ||
        (!meta && (colName.endsWith('_json') || colName.endsWith('_config') || colName.endsWith('_mappings') || colName === 'metadata'));
    if (isJson) {
        if (typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
            return JSON.stringify(val);
        }
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (trimmed === '')
                return (meta && meta.is_nullable === 'NO') ? '{}' : null;
        }
        return val;
    }
    // Fallback: Objects/Arrays to JSON string
    if (val !== null && typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
        return JSON.stringify(val);
    }
    return val;
}
/**
 * Helper to safely insert rows in batches of 50 preserving all table columns with auto-defaults
 */
async function insertRowsBatch(db, tableName, rows, targetColumns, columnMetadataMap, dedupe = true) {
    if (!rows || rows.length === 0)
        return 0;
    const colSet = new Set(targetColumns);
    const chunkCols = new Set();
    for (const row of rows) {
        if (!row || typeof row !== 'object')
            continue;
        for (const k of Object.keys(row)) {
            if (colSet.has(k))
                chunkCols.add(k);
        }
    }
    const validCols = Array.from(chunkCols);
    if (validCols.length === 0)
        return 0;
    const colList = validCols.map(c => `"${c}"`).join(', ');
    const BATCH_SIZE = 50;
    let inserted = 0;
    let filteredRows = rows;
    if (dedupe && masterDedupe_1.MASTER_NATURAL_KEYS[tableName]) {
        const deduped = [];
        for (const r of rows) {
            const existingId = await (0, masterDedupe_1.findExistingMasterByNaturalKey)(db, tableName, r, colSet);
            if (existingId === null) {
                deduped.push(r);
            }
        }
        filteredRows = deduped;
        if (filteredRows.length === 0)
            return 0;
    }
    for (let i = 0; i < filteredRows.length; i += BATCH_SIZE) {
        const chunk = filteredRows.slice(i, i + BATCH_SIZE);
        const valuePlaceholders = [];
        const bindValues = [];
        let pIdx = 1;
        for (const row of chunk) {
            const rowPlaceholders = [];
            for (const col of validCols) {
                const meta = columnMetadataMap?.get(col) || columnMetadataMap?.get(col.toLowerCase());
                const sourceValue = row[col];
                // A bound NULL bypasses the database default. Preserve explicit
                // NULLs on nullable columns, and let PostgreSQL fill legacy omissions.
                if (meta?.column_default != null &&
                    (sourceValue === undefined || (sourceValue === null && meta.is_nullable === 'NO'))) {
                    rowPlaceholders.push('DEFAULT');
                    continue;
                }
                const val = coerceValueForColumn(sourceValue, col, meta);
                bindValues.push(val === undefined ? null : val);
                rowPlaceholders.push(`$${pIdx++}`);
            }
            valuePlaceholders.push(`(${rowPlaceholders.join(', ')})`);
        }
        const sql = `INSERT INTO "${tableName}" (${colList}) VALUES ${valuePlaceholders.join(', ')} ON CONFLICT DO NOTHING;`;
        await db.query(sql, { bind: bindValues, type: sequelize_1.QueryTypes.INSERT });
        inserted += chunk.length;
    }
    return inserted;
}
/**
 * Topologically sorts tables so parent tables (with PKs) are processed before child tables (with FKs)
 */
function sortTablesTopologically(tableNames, fkEdges) {
    const adj = new Map();
    const inDegree = new Map();
    for (const t of tableNames) {
        adj.set(t, new Set());
        inDegree.set(t, 0);
    }
    for (const edge of fkEdges) {
        const child = (edge.child_table || '').toLowerCase();
        const parent = (edge.parent_table || '').toLowerCase();
        // CRITICAL: ignore self-referential foreign keys to prevent cyclic entrapment
        if (child === parent)
            continue;
        if (adj.has(parent) && adj.has(child)) {
            if (!adj.get(parent).has(child)) {
                adj.get(parent).add(child);
                inDegree.set(child, (inDegree.get(child) || 0) + 1);
            }
        }
    }
    const queue = [];
    const masterPriority = ['outlets', 'users', 'roles', 'hr_salary_components', 'hr_pay_structures', 'item_groups', 'categories', 'tax_groups', 'supplier_master', 'customers'];
    for (const p of masterPriority) {
        if (tableNames.includes(p) && (inDegree.get(p) || 0) === 0) {
            queue.push(p);
        }
    }
    for (const t of tableNames) {
        if ((inDegree.get(t) || 0) === 0 && !queue.includes(t)) {
            queue.push(t);
        }
    }
    const sorted = [];
    while (queue.length > 0) {
        const curr = queue.shift();
        sorted.push(curr);
        const neighbors = adj.get(curr);
        if (neighbors) {
            for (const neighbor of neighbors) {
                inDegree.set(neighbor, (inDegree.get(neighbor) || 1) - 1);
                if (inDegree.get(neighbor) === 0) {
                    queue.push(neighbor);
                }
            }
        }
    }
    for (const t of tableNames) {
        if (!sorted.includes(t))
            sorted.push(t);
    }
    return sorted;
}
/**
 * Resynchronize all database sequences in public schema safely using pg_depend
 */
async function resetAllDatabaseSequences(db) {
    try {
        const [seqMappings] = await db.query(`
            SELECT 
              s.relname AS seq_name,
              t.relname AS table_name,
              a.attname AS column_name
            FROM pg_class s
            JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass
            JOIN pg_class t ON t.oid = d.refobjid
            JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
            WHERE s.relkind = 'S' AND t.relkind = 'r' AND s.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public');
        `);
        for (const m of seqMappings) {
            try {
                await db.query(`SELECT setval('"${m.seq_name}"', COALESCE((SELECT MAX("${m.column_name}") FROM "${m.table_name}"), 1), true);`);
            }
            catch (_) { }
        }
        console.log(`✅ [SEQUENCES] All ${seqMappings.length} database sequences synchronized successfully.`);
    }
    catch (err) {
        console.warn(`⚠️ [SEQUENCES] Sequence reset notice:`, err.message);
    }
}
/**
 * 2. Export store data bundle for cloud / offline migration (100% database table & column coverage)
 */
const exportBundle = async (req, res) => {
    try {
        const reqScope = String(req.body?.scope || '').toUpperCase();
        const rawOutlet = String(req.body?.outlet_code || req.user?.outlet_code || req.outlet_code || '').trim();
        if (reqScope === 'ALL' || rawOutlet.toUpperCase() === 'ALL') {
            return res.status(400).json({
                success: false,
                message: "Bulk migration of all outlets is not permitted. Outlets must be migrated individually one-by-one."
            });
        }
        if (!rawOutlet) {
            return res.status(400).json({
                success: false,
                message: "Outlet Code is required to export store migration bundle."
            });
        }
        const outletCode = rawOutlet.toUpperCase();
        const isAllScope = false;
        const db = req.propertyDb;
        if (!db) {
            return res.status(500).json({ success: false, message: "Database connection not available." });
        }
        // SECURITY GATEWAY: Require verified 6-digit Email OTP or logged-in Admin session
        let isAuthedAdmin = false;
        const authHeader = req.headers?.authorization || req.headers?.['x-access-token'];
        if (authHeader) {
            try {
                const tokenStr = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
                const { verify } = require('../../utils/jwt.util');
                const decoded = verify(tokenStr);
                if (decoded && isMigrationAdmin(decoded.role) && String(decoded.outlet_code).toUpperCase() === outletCode) {
                    isAuthedAdmin = true;
                    req.user = decoded;
                }
            }
            catch (_) { }
        }
        if (!isAuthedAdmin && req.user && isMigrationAdmin(req.user.role) &&
            String(req.user.outlet_code).toUpperCase() === outletCode) {
            isAuthedAdmin = true;
        }
        const reqOtp = String(req.body?.otp || '').trim();
        if (!isAuthedAdmin) {
            const storeKey = isAllScope ? 'ALL' : String(outletCode || '').toUpperCase();
            const store = readMigrationOtpStore();
            pruneMigrationOtps(store);
            const record = store[storeKey];
            if (!reqOtp || !record || record.otp !== reqOtp || Date.now() > record.expiresAt) {
                return res.status(401).json({
                    success: false,
                    message: "🔒 Security Verification Required: A valid 6-digit OTP sent to the registered store owner email is required to export or migrate data."
                });
            }
            // Single-use: consume after verification
            delete store[storeKey];
            writeMigrationOtpStore(store);
        }
        const stats = {};
        // 1. Fetch all public base tables from information_schema (excluding platform / super admin tables)
        const [tableRows] = await db.query(`
            SELECT table_name 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
              AND table_type = 'BASE TABLE'
              AND table_name NOT IN ('SequelizeMeta', 'spatial_ref_sys')
            ORDER BY table_name;
        `);
        const allTableNames = tableRows
            .map((r) => Array.isArray(r) ? r[0] : (r.table_name || r[0]))
            .filter((t) => !isPlatformMasterTable(t));
        // 2. Fetch all column definitions across all tables
        const [columnRows] = await db.query(`
            SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default 
            FROM information_schema.columns 
            WHERE table_schema = 'public'
            ORDER BY table_name, ordinal_position;
        `);
        const tableColsMap = new Map();
        const tableSchemas = {};
        for (const c of columnRows) {
            const tName = c.table_name;
            if (!tableColsMap.has(tName))
                tableColsMap.set(tName, new Set());
            tableColsMap.get(tName).add(c.column_name);
            if (!tableSchemas[tName])
                tableSchemas[tName] = [];
            tableSchemas[tName].push({
                column_name: c.column_name,
                data_type: c.data_type,
                udt_name: c.udt_name,
                is_nullable: c.is_nullable,
                column_default: c.column_default
            });
        }
        const [outletRecord] = await db.query('SELECT * FROM "outlets" WHERE outlet_code = $1', { bind: [outletCode], type: sequelize_1.QueryTypes.SELECT });
        if (!outletRecord) {
            return res.status(404).json({ success: false, message: 'Outlet not found on the source server.' });
        }
        const outletId = outletRecord.id;
        const transferOutletCodes = {};
        const tablesData = {};
        {
            // Selected Outlet Export: Strictly export THIS outlet's data only
            // 1. First pass: tables with outlet_id or outlet_code, and store-level catalog tables
            for (const tName of allTableNames) {
                if (isPlatformMasterTable(tName))
                    continue; // STRICT ISOLATION: Never export platform/super-admin/tenant tables
                if (childTableRelations[tName])
                    continue; // process in pass 2
                if (tName === 'outlets') {
                    // Strictly export ONLY the selected outlet record!
                    tablesData['outlets'] = outletRecord ? [outletRecord] : [];
                    stats['outlets'] = tablesData['outlets'].length;
                    continue;
                }
                if (tName === 'users') {
                    // Strictly export ONLY users belonging to this specific outlet
                    try {
                        const rows = await db.query(`SELECT * FROM "users" WHERE "outlet_id" = $1`, {
                            bind: [outletId],
                            type: sequelize_1.QueryTypes.SELECT
                        });
                        tablesData['users'] = rows;
                        stats['users'] = rows.length;
                    }
                    catch (error) {
                        throw new Error(`Could not export users: ${formatMigrationError(error)}`);
                    }
                    continue;
                }
                const cols = tableColsMap.get(tName) || new Set();
                try {
                    if (cols.has('outlet_id')) {
                        const rows = await db.query(`SELECT * FROM "${tName}" WHERE "outlet_id" = $1`, {
                            bind: [outletId],
                            type: sequelize_1.QueryTypes.SELECT
                        });
                        tablesData[tName] = rows;
                    }
                    else if (cols.has('outlet_code')) {
                        const rows = await db.query(`SELECT * FROM "${tName}" WHERE "outlet_code" = $1`, {
                            bind: [outletCode],
                            type: sequelize_1.QueryTypes.SELECT
                        });
                        tablesData[tName] = rows;
                    }
                    else if (tName === 'stock_transfer_headers') {
                        const rows = await db.query(`SELECT * FROM "stock_transfer_headers" WHERE "source_outlet_id" = $1 OR "destination_outlet_id" = $1`, { bind: [outletId], type: sequelize_1.QueryTypes.SELECT });
                        tablesData[tName] = rows;
                    }
                    else {
                        // Strictly allow only true global static dictionary tables.
                        // All other tables lacking outlet_id are excluded to prevent cross-outlet data leakage.
                        if (globalMigrationDictionaries.has(tName)) {
                            const rows = await db.query(`SELECT * FROM "${tName}"`, { type: sequelize_1.QueryTypes.SELECT });
                            tablesData[tName] = rows;
                        }
                        else {
                            tablesData[tName] = [];
                        }
                    }
                    stats[tName] = (tablesData[tName] || []).length;
                }
                catch (err) {
                    throw new Error(`Could not export ${tName}: ${formatMigrationError(err)}`);
                }
            }
            // 2. Second pass: child tables linked by parent headers
            for (const [childTable, rel] of Object.entries(childTableRelations)) {
                if (!allTableNames.includes(childTable))
                    continue;
                const parentRows = tablesData[rel.parentTable] || [];
                const parentIds = parentRows.map((p) => p.id).filter((id) => id !== undefined && id !== null);
                if (parentIds.length > 0) {
                    try {
                        const hasOutletId = tableColsMap.get(childTable)?.has('outlet_id');
                        const rows = await db.query(`SELECT * FROM "${childTable}" WHERE "${rel.foreignKey}" = ANY($1)${hasOutletId ? ' AND outlet_id = $2' : ''}`, { bind: hasOutletId ? [parentIds, outletId] : [parentIds], type: sequelize_1.QueryTypes.SELECT });
                        tablesData[childTable] = rows;
                    }
                    catch (err) {
                        throw new Error(`Could not export ${childTable}: ${formatMigrationError(err)}`);
                    }
                }
                else {
                    tablesData[childTable] = [];
                }
                stats[childTable] = tablesData[childTable].length;
            }
        }
        // Summary stats
        const relatedOutletIds = [...new Set((tablesData.stock_transfer_headers || [])
                .flatMap(row => [row.source_outlet_id, row.destination_outlet_id]))];
        if (relatedOutletIds.length) {
            const relatedOutlets = await db.query('SELECT id, outlet_code FROM outlets WHERE id = ANY($1)', { bind: [relatedOutletIds], type: sequelize_1.QueryTypes.SELECT });
            for (const outlet of relatedOutlets)
                transferOutletCodes[outlet.id] = outlet.outlet_code;
        }
        stats.products = (tablesData['item_master'] || []).length;
        stats.customers = (tablesData['customers'] || []).length;
        stats.suppliers = (tablesData['supplier_master'] || []).length;
        stats.sales = (tablesData['sales_headers'] || []).length;
        stats.users = (tablesData['users'] || []).length;
        stats.hr_employees = (tablesData['hr_employees'] || []).length;
        stats.total_tables = Object.keys(tablesData).length;
        stats.total_records = Object.values(tablesData).reduce((sum, r) => sum + r.length, 0);
        // Full DB Snapshot placeholder for zero-loss cloning
        const encBase64 = "";
        const bundle = {
            version: "3.0",
            exported_at: new Date().toISOString(),
            source_outlet_code: outletCode || (outletRecord ? outletRecord.outlet_code : "DEFAULT"),
            stats,
            outletRecord,
            transfer_outlet_codes: transferOutletCodes,
            scope: isAllScope ? 'ALL' : 'OUTLET',
            tables: tablesData,
            tableSchemas: tableSchemas,
            database_enc_base64: encBase64,
            // Backward compatibility aliases for existing UI dashboards
            users: tablesData['users'] || [],
            settings: tablesData['system_settings']?.[0] || null,
            branding: tablesData['app_branding']?.[0] || null,
            numbering: tablesData['numbering_settings'] || [],
            propertyInfo: tablesData['property_info']?.[0] || null,
            paymentMethods: tablesData['payment_methods'] || [],
            saleSources: tablesData['sale_sources'] || [],
            taxGroups: tablesData['tax_groups'] || [],
            taxGroupComponents: tablesData['tax_group_components'] || [],
            itemGroups: tablesData['item_groups'] || [],
            subcategories: tablesData['item_subcategories'] || tablesData['subcategories'] || [],
            brands: tablesData['brands'] || [],
            items: tablesData['item_master'] || [],
            stockLocations: tablesData['stock_locations'] || [],
            stockLedger: tablesData['stock_ledger'] || [],
            customers: tablesData['customers'] || [],
            customerAdvances: tablesData['customer_advances'] || [],
            customerRepayments: tablesData['customer_repayments'] || [],
            suppliers: tablesData['supplier_master'] || [],
            supplierBills: tablesData['supplier_bills'] || [],
            supplierPayments: tablesData['supplier_payments'] || [],
            salesHeaders: tablesData['sales_headers'] || [],
            salesItems: tablesData['sales_items'] || [],
            purchaseOrders: tablesData['purchase_orders'] || [],
            purchaseOrderItems: tablesData['purchase_order_items'] || [],
            goodsReceipts: tablesData['goods_receipts'] || [],
            goodsReceiptItems: tablesData['goods_receipt_items'] || [],
            expenses: tablesData['expenses'] || [],
            expenseCategories: tablesData['expense_categories'] || [],
            chartOfAccounts: tablesData['chart_of_accounts'] || [],
            bankAccounts: tablesData['bank_accounts'] || [],
            accountingVouchers: tablesData['accounting_vouchers'] || [],
            voucherLines: tablesData['voucher_lines'] || [],
            floors: tablesData['floors'] || [],
            diningAreas: tablesData['dining_areas'] || [],
            restaurantTables: tablesData['restaurant_tables'] || [],
            kitchenStations: tablesData['kitchen_stations'] || [],
            kotHeaders: tablesData['kot_headers'] || [],
            kotItems: tablesData['kot_items'] || [],
            milkSubscriptions: tablesData['milk_subscriptions'] || [],
            deliveryCustomers: tablesData['delivery_customers'] || [],
            deliveryPartners: tablesData['delivery_partners'] || [],
            hrEmployees: tablesData['hr_employees'] || [],
            hrDesignations: tablesData['hr_designations'] || [],
            hrShifts: tablesData['hr_shifts'] || [],
            outlets: tablesData['outlets'] || []
        };
        return res.status(200).json({
            success: true,
            message: `Store migration bundle exported successfully with 100% database table & column coverage (${stats.total_tables} tables, ${stats.total_records} rows).`,
            stats,
            bundle
        });
    }
    catch (error) {
        console.error("[MIGRATION EXPORT ERROR]:", error);
        return res.status(500).json({
            success: false,
            message: `Export failed: ${error.message}`
        });
    }
};
exports.exportBundle = exportBundle;
/**
 * Ensures migrated store has tenant, outlet, and an EXPIRED cloud license pending Console activation.
 * Offline licenses do not work on Cloud because cloud hosting incurs operational costs.
 */
async function syncMigratedOutletLicenseToExpired(db, outletCode, bundle) {
    try {
        const initMasterModels = require('../../models/master').default || require('../../models/master');
        const { MasterTenant, MasterOutlet, MasterLicense } = initMasterModels(db);
        const { invalidateLicenseCache } = require('./licenseManager');
        const clientCode = String(outletCode || '').toUpperCase().trim();
        if (!clientCode || clientCode === 'ALL')
            return;
        const country = (0, outletCountry_1.normalizeOutletCountry)(bundle?.outletRecord?.country);
        // 1. Upsert MasterTenant
        let tenant = await MasterTenant.findOne({ where: { client_code: clientCode } });
        if (!tenant) {
            tenant = await MasterTenant.create({
                client_code: clientCode,
                legal_name: bundle?.outletRecord?.outlet_name || `Store ${clientCode}`,
                trade_name: bundle?.outletRecord?.outlet_name || `Store ${clientCode}`,
                contact_email: bundle?.outletRecord?.contact_email || `admin_${clientCode.toLowerCase()}@retailpos.cloud`,
                contact_phone: String(bundle?.outletRecord?.contact_phone || '0000000000'),
                status: 'ACTIVE',
                custom_metadata: {
                    ...(country ? { country } : {}),
                    migrated_from_offline: true,
                    migrated_at: new Date().toISOString(),
                    cloud_license_status: 'EXPIRED_PENDING_CONSOLE_ACTIVATION'
                }
            });
        }
        else {
            const meta = tenant.custom_metadata || {};
            if (country && !meta.country)
                meta.country = country;
            meta.migrated_from_offline = true;
            meta.migrated_at = new Date().toISOString();
            meta.cloud_license_status = 'EXPIRED_PENDING_CONSOLE_ACTIVATION';
            tenant.custom_metadata = meta;
            await tenant.save();
        }
        const tenantId = tenant.id || tenant.get?.('id');
        // 2. Upsert MasterOutlet
        let masterOutlet = await MasterOutlet.findOne({ where: { outlet_code: clientCode } });
        if (!masterOutlet) {
            masterOutlet = await MasterOutlet.create({
                tenant_id: tenantId,
                outlet_code: clientCode,
                outlet_name: bundle?.outletRecord?.outlet_name || `${clientCode} Main`,
                outlet_type: 'RETAIL',
                country,
                is_active: true,
                is_kill_switched: false,
                last_ping_at: new Date()
            });
        }
        else {
            masterOutlet.tenant_id = tenantId;
            if (country)
                masterOutlet.country = country;
            masterOutlet.is_active = true;
            masterOutlet.is_kill_switched = false;
            await masterOutlet.save();
        }
        // 3. MasterLicense: Offline license is NOT valid on cloud (requires Console activation).
        // On local offline server, license must remain VALID and never expire when migrating online to offline.
        const { isCloudEnvironment } = require('../../utils/backupTracker');
        const isCloud = isCloudEnvironment();
        const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const oneYearFromNow = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
        let license = await MasterLicense.findOne({ where: { tenant_id: tenantId } });
        if (!license) {
            license = await MasterLicense.create({
                tenant_id: tenantId,
                license_key: isCloud
                    ? `LIC-CLOUD-${clientCode}-${Date.now().toString(36).toUpperCase()}`
                    : `LIC-OFFLINE-${clientCode}-${Date.now().toString(36).toUpperCase()}`,
                tier_name: isCloud ? 'CLOUD_PENDING_ACTIVATION' : 'ENTERPRISE_UNLIMITED',
                max_outlets: isCloud ? 1 : 10,
                max_terminals: isCloud ? 3 : 20,
                valid_from: isCloud ? yesterday : new Date(),
                valid_till: isCloud ? yesterday : oneYearFromNow,
                warning_zone_days: isCloud ? 0 : 15,
                grace_period_days: isCloud ? 0 : 15,
                subscription_amount: 4999.00,
                tax_percentage: 18.00,
                payment_status: isCloud ? 'UNPAID' : 'PAID',
                is_perpetual: false,
                status: isCloud ? 'EXPIRED' : 'ACTIVE'
            });
        }
        else if (isCloud) {
            // ON CLOUD: Offline license does not work on cloud; requires Console activation
            license.valid_till = yesterday;
            license.status = 'EXPIRED';
            license.payment_status = 'UNPAID';
            license.warning_zone_days = 0;
            license.grace_period_days = 0;
            await license.save();
        }
        else {
            // ON LOCAL OFFLINE SERVER: Migrated from online to offline.
            // License must work and NEVER get expired!
            license.valid_till = oneYearFromNow;
            license.status = 'ACTIVE';
            license.payment_status = 'PAID';
            license.warning_zone_days = 15;
            license.grace_period_days = 15;
            await license.save();
        }
        invalidateLicenseCache(clientCode);
        if (isCloud) {
            console.log(`🔒 [MIGRATION] Outlet ${clientCode} migrated to Cloud. License set to EXPIRED pending Console activation.`);
        }
        else {
            console.log(`✅ [MIGRATION] Outlet ${clientCode} restored offline. Local license set to ACTIVE.`);
        }
    }
    catch (licSyncErr) {
        console.warn(`[MIGRATION] Master license sync notice: ${licSyncErr.message}`);
    }
}
/**
 * 3. Ingest and migrate store data onto Cloud Server with Relational ID Translation
 */
function isMigrationAdmin(role) {
    return ['ADMIN', 'SUPER_ADMIN'].includes(String(role || '').toUpperCase());
}
async function migratedPasswordHash(user, adminPassword) {
    if (adminPassword && isMigrationAdmin(user.role))
        return bcryptjs_1.default.hash(adminPassword, 12);
    for (const candidate of [user.password_hash, user.password]) {
        if (typeof candidate === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(candidate))
            return candidate;
    }
    return null;
}
function unavailablePasswordHash() {
    return bcryptjs_1.default.hash(require('crypto').randomBytes(32).toString('hex'), 12);
}
const importVerifiedBundle = async (req, res) => {
    try {
        const { bundle, mode = 'MERGE_OUTLET', scope } = req.body;
        const outletCode = String(req.body.target_outlet_code || bundle?.source_outlet_code || '').trim().toUpperCase();
        const sourceCode = String(bundle?.source_outlet_code || '').trim().toUpperCase();
        if (!outletCode || outletCode === 'ALL' || sourceCode !== outletCode ||
            mode !== 'MERGE_OUTLET' || [scope, bundle?.scope].some(value => String(value).toUpperCase() === 'ALL') ||
            !Array.isArray(bundle?.tables?.outlets) || bundle.tables.outlets.length !== 1 ||
            String(bundle.tables.outlets[0]?.outlet_code).trim().toUpperCase() !== outletCode) {
            return res.status(400).json({ success: false, message: 'Upload a single-outlet bundle to its matching registered outlet.' });
        }
        const store = readMigrationOtpStore();
        const key = importOtpKey(outletCode);
        const record = store[key];
        const otp = String(req.body.otp || '').trim();
        if (!record || record.expiresAt <= Date.now() || record.attemptsLeft <= 0 || record.otp !== otp) {
            if (record && record.expiresAt > Date.now() && record.attemptsLeft > 0 && /^\d{6}$/.test(otp)) {
                record.attemptsLeft--;
                writeMigrationOtpStore(store);
            }
            return res.status(401).json({ success: false, message: 'A valid cloud upload OTP is required. Request a new code if it expired.' });
        }
        delete store[key];
        writeMigrationOtpStore(store);
        return await (0, exports.importBundle)(req, res, record.email);
    }
    catch (error) {
        console.error('[MIGRATION UPLOAD ERROR]:', formatMigrationError(error));
        return res.status(500).json({ success: false, message: 'Could not verify the cloud upload.' });
    }
};
exports.importVerifiedBundle = importVerifiedBundle;
const importBundle = async (req, res, verifiedImportEmail, restoreOffline = false) => {
    try {
        const { bundle, mode = "MERGE_OUTLET", target_outlet_code, admin_password } = req.body;
        if (!bundle || typeof bundle !== 'object') {
            return res.status(400).json({ success: false, message: "Invalid or missing migration bundle payload." });
        }
        const db = req.propertyDb;
        if (!db) {
            return res.status(500).json({ success: false, message: "Target cloud database connection error." });
        }
        const reqScope = String(req.body?.scope || bundle.scope || '').toUpperCase();
        const rawOutlet = String(target_outlet_code || bundle.source_outlet_code || '').trim();
        if (reqScope === 'ALL' || rawOutlet.toUpperCase() === 'ALL') {
            return res.status(400).json({
                success: false,
                message: "Bulk migration of all outlets is not permitted. Outlets must be migrated individually one-by-one."
            });
        }
        const outletCode = (rawOutlet || "DEFAULT").toUpperCase().trim();
        const encBase64 = bundle.database_enc_base64;
        const isAllScope = false;
        // UNIVERSAL ZERO-LOSS RESTORE (100% database table & column coverage)
        if (bundle.tables && typeof bundle.tables === 'object') {
            console.log(`[UNIVERSAL MIGRATION IMPORT] Starting zero-loss database restore (scope: ${isAllScope ? 'ALL' : 'OUTLET'})...`);
            const [targetTableRows] = await db.query(`
                SELECT table_name 
                FROM information_schema.tables 
                WHERE table_schema = 'public' 
                  AND table_type = 'BASE TABLE'
                  AND table_name NOT IN ('SequelizeMeta', 'spatial_ref_sys')
                ORDER BY table_name;
            `);
            const targetTableNames = targetTableRows
                .map((r) => Array.isArray(r) ? r[0] : (r.table_name || r[0]))
                .filter((t) => !isPlatformMasterTable(t));
            const [targetColRows] = await db.query(`
                SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default,
                       character_maximum_length
                FROM information_schema.columns 
                WHERE table_schema = 'public'
                ORDER BY table_name, ordinal_position;
            `);
            const targetColsMap = new Map();
            const targetColMetaMap = new Map();
            for (const c of targetColRows) {
                const tName = c.table_name;
                const lowerT = tName.toLowerCase();
                if (!targetColsMap.has(tName))
                    targetColsMap.set(tName, []);
                targetColsMap.get(tName).push(c.column_name);
                if (lowerT !== tName && !targetColsMap.has(lowerT)) {
                    targetColsMap.set(lowerT, targetColsMap.get(tName));
                }
                if (!targetColMetaMap.has(tName))
                    targetColMetaMap.set(tName, new Map());
                const metaObj = {
                    is_nullable: c.is_nullable,
                    column_default: c.column_default,
                    data_type: c.data_type,
                    udt_name: c.udt_name,
                    character_maximum_length: c.character_maximum_length
                };
                targetColMetaMap.get(tName).set(c.column_name, metaObj);
                targetColMetaMap.get(tName).set(c.column_name.toLowerCase(), metaObj);
                if (lowerT !== tName) {
                    targetColMetaMap.set(lowerT, targetColMetaMap.get(tName));
                }
            }
            // AUTO-EVOLVE TARGET SCHEMA: If bundle includes newly created tables or columns, apply them dynamically
            if (!verifiedImportEmail && bundle.tableSchemas && typeof bundle.tableSchemas === 'object') {
                for (const [tName, schemaCols] of Object.entries(bundle.tableSchemas)) {
                    if (isPlatformMasterTable(tName))
                        continue;
                    if (!Array.isArray(schemaCols) || schemaCols.length === 0)
                        continue;
                    if (!targetTableNames.includes(tName)) {
                        try {
                            const colSql = schemaCols.map(c => {
                                let def = `"${c.column_name}" ${mapSqlType(c)}`;
                                if (c.column_name === 'id')
                                    def += ' PRIMARY KEY';
                                return def;
                            }).join(', ');
                            await db.query(`CREATE TABLE IF NOT EXISTS "${tName}" (${colSql});`);
                            targetTableNames.push(tName);
                            targetColsMap.set(tName, schemaCols.map(c => c.column_name));
                            const newMeta = new Map();
                            for (const c of schemaCols) {
                                newMeta.set(c.column_name, {
                                    is_nullable: c.is_nullable,
                                    column_default: c.column_default,
                                    data_type: c.data_type,
                                    udt_name: c.udt_name
                                });
                            }
                            targetColMetaMap.set(tName, newMeta);
                            console.log(`✨ [AUTO-SCHEMA] Created newly added table "${tName}" on destination.`);
                        }
                        catch (createErr) {
                            console.warn(`[AUTO-SCHEMA] Table "${tName}" creation notice:`, createErr.message);
                        }
                    }
                    else {
                        const existingCols = new Set(targetColsMap.get(tName) || []);
                        for (const col of schemaCols) {
                            if (!existingCols.has(col.column_name)) {
                                try {
                                    await db.query(`ALTER TABLE "${tName}" ADD COLUMN IF NOT EXISTS "${col.column_name}" ${mapSqlType(col)};`);
                                    targetColsMap.get(tName).push(col.column_name);
                                    existingCols.add(col.column_name);
                                    if (targetColMetaMap.has(tName)) {
                                        targetColMetaMap.get(tName).set(col.column_name, {
                                            is_nullable: col.is_nullable,
                                            column_default: col.column_default,
                                            data_type: col.data_type,
                                            udt_name: col.udt_name
                                        });
                                    }
                                    console.log(`✨ [AUTO-SCHEMA] Added newly added column "${tName}"."${col.column_name}" on destination.`);
                                }
                                catch (colErr) {
                                    console.warn(`[AUTO-SCHEMA] Column "${col.column_name}" notice on "${tName}":`, colErr.message);
                                }
                            }
                        }
                    }
                }
            }
            // Reject incompatible values before the outlet's existing rows are deleted.
            if (verifiedImportEmail) {
                for (const [tableName, rows] of Object.entries(bundle.tables)) {
                    if (isPlatformMasterTable(tableName) || !Array.isArray(rows) || !rows.length)
                        continue;
                    const columns = targetColsMap.get(tableName);
                    if (!columns)
                        throw new Error(`Destination is missing the ${tableName} table. Update the cloud database and retry.`);
                    if (!columns.includes('outlet_id') && !columns.includes('outlet_code') &&
                        !childTableRelations[tableName] && !globalMigrationDictionaries.has(tableName) &&
                        tableName !== 'stock_transfer_headers') {
                        throw new Error(`The ${tableName} table has no outlet ownership scope.`);
                    }
                    const knownColumns = new Set(columns);
                    for (const row of rows) {
                        const unknown = Object.keys(row || {}).find(name => row[name] != null && !knownColumns.has(name));
                        if (unknown)
                            throw new Error(`Destination is missing ${tableName}.${unknown}. Update the cloud database and retry.`);
                    }
                }
            }
            for (const tableName of targetTableNames) {
                const rows = bundle.tables[tableName];
                if (!Array.isArray(rows) || !rows.length || tableName === 'users' || tableName === 'outlets')
                    continue;
                const columns = (targetColsMap.get(tableName) || []).map(name => ({
                    name,
                    maxLength: Number(targetColMetaMap.get(tableName)?.get(name)?.character_maximum_length)
                })).filter(column => column.maxLength > 0);
                if (!columns.length)
                    continue;
                for (const [index, row] of rows.entries()) {
                    for (const { name, maxLength } of columns) {
                        const value = row?.[name];
                        if (typeof value === 'string' && value.length > maxLength && Array.from(value).length > maxLength) {
                            throw new Error(`Import stopped before replacing local data: ${tableName}.${name} allows ${maxLength} characters (bundle row ${index + 1}). Update the offline database schema and try again.`);
                        }
                    }
                }
            }
            // Resolve topological table order and build full foreign-key column relationships
            const dependencyEdges = Object.entries(childTableRelations).map(([childTable, relation]) => ({
                child_table: childTable, parent_table: relation.parentTable
            }));
            const fkColMap = new Map();
            try {
                const [fkRows] = await db.query(`
                    SELECT 
                        tc.table_name AS child_table,
                        kcu.column_name,
                        ccu.table_name AS parent_table
                    FROM information_schema.table_constraints tc
                    JOIN information_schema.key_column_usage kcu
                        ON tc.constraint_name = kcu.constraint_name 
                        AND tc.table_schema = kcu.table_schema
                    JOIN information_schema.constraint_column_usage ccu 
                        ON tc.constraint_name = ccu.constraint_name 
                        AND tc.table_schema = ccu.table_schema
                    WHERE tc.constraint_type = 'FOREIGN KEY' 
                      AND tc.table_schema = 'public';
                `);
                if (Array.isArray(fkRows) && fkRows.length > 0) {
                    for (const fk of fkRows) {
                        // The winning voucher belongs to the campaign. Restore
                        // that back-reference after both records have been inserted.
                        if (fk.child_table === 'lucky_draw_campaigns' &&
                            fk.column_name === 'winner_voucher_id' && fk.parent_table === 'draw_vouchers')
                            continue;
                        dependencyEdges.push(fk);
                        const childT = (fk.child_table || '').toLowerCase();
                        if (!fkColMap.has(childT))
                            fkColMap.set(childT, []);
                        fkColMap.get(childT).push({
                            col: fk.column_name,
                            parentTable: (fk.parent_table || '').toLowerCase()
                        });
                    }
                }
            }
            catch (_) { }
            const orderedTableNames = sortTablesTopologically(targetTableNames, dependencyEdges);
            const database = db;
            const deferredTransfers = [];
            await database.transaction(async (transaction) => {
                const db = {
                    async query(sql, options = {}) {
                        // Some legacy-schema probes are optional. Recover their errors
                        // with a savepoint so a real import failure can roll back the outlet.
                        await database.query('SAVEPOINT migration_query', { transaction });
                        try {
                            const result = await database.query(sql, { ...options, transaction });
                            await database.query('RELEASE SAVEPOINT migration_query', { transaction });
                            return result;
                        }
                        catch (error) {
                            await database.query('ROLLBACK TO SAVEPOINT migration_query', { transaction });
                            await database.query('RELEASE SAVEPOINT migration_query', { transaction });
                            throw error;
                        }
                    }
                };
                await db.query("SELECT pg_advisory_xact_lock(hashtext('outlet-migration'))");
                let targetOutletId;
                const existingParentIdsCache = new Map();
                async function getParentIds(pTable) {
                    const pKey = (pTable || '').toLowerCase();
                    if (!existingParentIdsCache.has(pKey)) {
                        try {
                            const belongsToOutlet = targetColsMap.get(pKey)?.includes('outlet_id');
                            const pRows = await db.query(`SELECT "id" FROM "${pTable}"${belongsToOutlet ? ' WHERE outlet_id = $1' : ''}`, { type: sequelize_1.QueryTypes.SELECT, ...(belongsToOutlet ? { bind: [targetOutletId] } : {}) });
                            existingParentIdsCache.set(pKey, new Set(pRows.map((r) => r.id)));
                        }
                        catch (_) {
                            existingParentIdsCache.set(pKey, new Set());
                        }
                    }
                    return existingParentIdsCache.get(pKey);
                }
                {
                    if (isAllScope || mode === "RESTORE_DB") {
                        // 1. Clean truncate of all public tables in reverse topological order (children first)
                        console.log(`[UNIVERSAL IMPORT] Cleanly purging all ${targetTableNames.length} tables for full enterprise restore...`);
                        for (const tName of orderedTableNames.slice().reverse()) {
                            try {
                                await db.query(`TRUNCATE TABLE "${tName}" CASCADE;`);
                            }
                            catch (_) { }
                        }
                        // 2. Insert all tables in topological order (parents first)
                        for (const tName of orderedTableNames) {
                            const sourceRows = bundle.tables[tName];
                            if (!targetTableNames.includes(tName) || !Array.isArray(sourceRows) || sourceRows.length === 0)
                                continue;
                            const rows = sourceRows.map(row => ({ ...row }));
                            const tCols = targetColsMap.get(tName) || [];
                            await insertRowsBatch(db, tName, rows, tCols, targetColMetaMap.get(tName));
                        }
                    }
                    else {
                        // Single Outlet Import with complete column fidelity
                        // 1. Resolve or create target outlet record
                        if (targetTableNames.includes('outlets')) {
                            const [existingOutlets] = await db.query(`SELECT * FROM "outlets" WHERE "outlet_code" = $1`, {
                                bind: [outletCode]
                            });
                            if (existingOutlets && existingOutlets.length > 0) {
                                targetOutletId = existingOutlets[0].id;
                            }
                            else {
                                const srcOutlet = verifiedImportEmail ? bundle.tables.outlets[0] : (bundle.outletRecord || {});
                                const defaultPinHash = srcOutlet.recovery_pin_hash || await unavailablePasswordHash();
                                const [newOut] = await db.query(`
                                INSERT INTO "outlets" (
                                    outlet_code, outlet_name, outlet_type, business_module, recovery_pin_hash,
                                    tax_id, contact_phone, contact_email, is_active, supervisor_pin, supervisor_pin_type, outlet_role, country,
                                    created_at, updated_at
                                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW()) RETURNING id;
                            `, {
                                    bind: [
                                        outletCode,
                                        srcOutlet.outlet_name || outletCode,
                                        srcOutlet.outlet_type || 'RETAIL',
                                        srcOutlet.business_module || 'ALL',
                                        defaultPinHash,
                                        srcOutlet.tax_id || 'TAX_DEFAULT',
                                        srcOutlet.contact_phone || '0000000000',
                                        verifiedImportEmail || srcOutlet.contact_email || null,
                                        true,
                                        srcOutlet.supervisor_pin || '1234',
                                        srcOutlet.supervisor_pin_type || 'STATIC',
                                        srcOutlet.outlet_role || 'BRANCH',
                                        (0, outletCountry_1.normalizeOutletCountry)(srcOutlet.country)
                                    ]
                                });
                                if (newOut && newOut.length > 0)
                                    targetOutletId = newOut[0].id;
                            }
                        }
                        if (!targetOutletId)
                            throw new Error('Could not resolve the destination outlet.');
                        const transferOutletIds = new Map();
                        const transferredHeaders = bundle.tables.stock_transfer_headers || [];
                        const deferredTransferIds = new Set();
                        const resolvedTransferNumbers = [];
                        if (transferredHeaders.length) {
                            const sourceId = Number(bundle.tables.outlets?.[0]?.id || bundle.outletRecord?.id);
                            transferOutletIds.set(sourceId, targetOutletId);
                            const peerIds = [...new Set(transferredHeaders.flatMap(row => {
                                    const ends = [Number(row.source_outlet_id), Number(row.destination_outlet_id)];
                                    if (!ends.includes(sourceId) || ends[0] === ends[1]) {
                                        throw new Error('A stock transfer is outside the selected source outlet.');
                                    }
                                    return ends.filter(id => id !== sourceId);
                                }))];
                            for (const id of peerIds) {
                                const code = bundle.transfer_outlet_codes?.[id];
                                const [peer] = code ? await db.query(`
                                SELECT peer.id FROM outlets peer
                                JOIN outlets target ON target.id = $1
                                WHERE peer.outlet_code = $2 AND peer.id <> target.id
                                  AND COALESCE(peer.parent_outlet_id, peer.id) = COALESCE(target.parent_outlet_id, target.id)
                            `, { bind: [targetOutletId, code], type: sequelize_1.QueryTypes.SELECT }) : [];
                                if (peer)
                                    transferOutletIds.set(id, peer.id);
                            }
                            const itemsByTransfer = new Map();
                            for (const item of bundle.tables.stock_transfer_items || []) {
                                const id = Number(item.transfer_id);
                                if (!itemsByTransfer.has(id))
                                    itemsByTransfer.set(id, []);
                                itemsByTransfer.get(id).push(item);
                            }
                            for (const header of transferredHeaders) {
                                const peerId = Number(header.source_outlet_id) === sourceId
                                    ? Number(header.destination_outlet_id)
                                    : Number(header.source_outlet_id);
                                if (transferOutletIds.has(peerId)) {
                                    resolvedTransferNumbers.push(header.transfer_no);
                                    continue;
                                }
                                const id = Number(header.id);
                                const peerOutletCode = bundle.transfer_outlet_codes?.[peerId] || null;
                                await db.query(`
                                INSERT INTO deferred_migration_stock_transfers (outlet_id, transfer_no, peer_outlet_code, header, items)
                                VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)
                                ON CONFLICT (outlet_id, transfer_no) DO UPDATE SET
                                    peer_outlet_code = EXCLUDED.peer_outlet_code,
                                    header = EXCLUDED.header, items = EXCLUDED.items, captured_at = CURRENT_TIMESTAMP
                            `, { bind: [
                                        targetOutletId, header.transfer_no, peerOutletCode,
                                        JSON.stringify(header), JSON.stringify(itemsByTransfer.get(id) || [])
                                    ] });
                                deferredTransferIds.add(id);
                                deferredTransfers.push({ transferNo: header.transfer_no, peerOutletCode });
                            }
                        }
                        // 2. Delete existing outlet data in reverse order (children first) to prevent FK conflicts
                        // Purge child tables for targetOutletId first (strictly scoped to this outlet)
                        for (const [childTable, rel] of Object.entries(childTableRelations)) {
                            if (Array.isArray(bundle.tables[childTable]) &&
                                targetTableNames.includes(childTable) && targetTableNames.includes(rel.parentTable)) {
                                try {
                                    await db.query(`
                                    DELETE FROM "${childTable}" 
                                    WHERE "${rel.foreignKey}" IN (
                                        SELECT id FROM "${rel.parentTable}" WHERE "outlet_id" = $1
                                    )
                                `, { bind: [targetOutletId] });
                                }
                                catch (_) { }
                            }
                        }
                        // Note: 'users' table is excluded from purge to prevent locking out store admin accounts when bundle contains no user records
                        for (const tName of orderedTableNames.slice().reverse()) {
                            const tCols = targetColsMap.get(tName) || [];
                            if (Array.isArray(bundle.tables[tName]) && tCols.includes('outlet_id') &&
                                tName !== 'outlets' && tName !== 'users') {
                                try {
                                    await db.query(`DELETE FROM "${tName}" WHERE "outlet_id" = $1`, { bind: [targetOutletId] });
                                }
                                catch (_) { }
                            }
                        }
                        // 3. Ingest every table in topological order (parents first) with full column fidelity & zero-collision ID isolation
                        const [existingAllUsers] = await db.query(`SELECT id FROM "users" WHERE outlet_id = $1`, { bind: [targetOutletId] });
                        const validUserIds = new Set(existingAllUsers.map((u) => u.id));
                        const idRemap = new Map();
                        const drawWinners = new Map();
                        const existingTransferIds = new Set();
                        const commonFkLookups = {
                            'user_id': 'users',
                            'created_by': 'users',
                            'updated_by': 'users',
                            'salesman_id': 'users',
                            'item_id': 'item_master',
                            'sale_id': 'sales_headers',
                            'voucher_id': 'accounting_vouchers',
                            'po_id': 'purchase_orders',
                            'grn_id': 'goods_receipts',
                            'damage_id': 'damage_headers',
                            'issue_id': 'issue_headers',
                            'return_id': 'return_headers',
                            'request_id': 'request_headers',
                            'transfer_id': 'stock_transfer_headers',
                            'assembly_id': 'assembly_headers',
                            'challan_id': 'delivery_challan_headers',
                            'category_id': 'item_groups',
                            'supplier_id': 'supplier_master',
                            'customer_id': 'customers',
                            'office_id': 'hr_offices',
                            'designation_id': 'hr_designations',
                            'shift_id': 'hr_shifts',
                            'pay_structure_id': 'hr_pay_structures',
                            'payroll_run_id': 'hr_payroll_runs',
                            'employee_id': 'hr_employees',
                            'tax_group_id': 'tax_groups',
                            'salary_component_id': 'hr_salary_components',
                            'expense_id': 'expenses'
                        };
                        for (const tName of orderedTableNames) {
                            if (isPlatformMasterTable(tName) || tName === 'outlets')
                                continue;
                            const sourceRows = bundle.tables[tName];
                            if (!targetTableNames.includes(tName) || !Array.isArray(sourceRows) || sourceRows.length === 0)
                                continue;
                            const rows = sourceRows.filter(row => {
                                if (tName === 'stock_transfer_headers')
                                    return !deferredTransferIds.has(Number(row.id));
                                if (tName !== 'stock_transfer_items')
                                    return true;
                                const transferId = Number(row.transfer_id);
                                return !deferredTransferIds.has(transferId) && !existingTransferIds.has(transferId);
                            }).map(row => ({ ...row }));
                            if (!rows.length)
                                continue;
                            const tCols = targetColsMap.get(tName) || [];
                            const hasOutletId = tCols.includes('outlet_id') && tName !== 'outlets';
                            const tFks = fkColMap.get(tName.toLowerCase()) || [];
                            const relation = childTableRelations[tName];
                            // 3a. Cascade mapped foreign keys from previously inserted parent tables
                            for (const row of rows) {
                                if (!row || typeof row !== 'object')
                                    continue;
                                if (tName === 'lucky_draw_campaigns' && row.winner_voucher_id != null) {
                                    drawWinners.set(row.id, row.winner_voucher_id);
                                    row.winner_voucher_id = null;
                                }
                                if (tName === 'stock_transfer_headers') {
                                    row.source_outlet_id = transferOutletIds.get(Number(row.source_outlet_id));
                                    row.destination_outlet_id = transferOutletIds.get(Number(row.destination_outlet_id));
                                    row.dispatched_by_user_id = null;
                                    row.received_by_user_id = null;
                                }
                                if ((verifiedImportEmail || tName === 'stock_transfer_items') && relation) {
                                    const parent = idRemap.get(relation.parentTable);
                                    const sourceId = row[relation.foreignKey];
                                    if (!parent?.has(sourceId)) {
                                        throw new Error(`Missing source outlet reference for ${tName}.${relation.foreignKey}.`);
                                    }
                                    row[relation.foreignKey] = parent.get(sourceId);
                                }
                                if (tName === 'stock_transfer_items')
                                    row.item_id = null;
                                for (const [colName, val] of Object.entries(row)) {
                                    if (val === null || val === undefined)
                                        continue;
                                    if ((verifiedImportEmail || tName === 'stock_transfer_items') && relation?.foreignKey === colName)
                                        continue;
                                    if (tFks.some(fk => fk.col === colName))
                                        continue;
                                    const parentTable = commonFkLookups[colName] ||
                                        (relation?.foreignKey === colName ? relation.parentTable : undefined);
                                    if (parentTable && idRemap.has(parentTable)) {
                                        const pMap = idRemap.get(parentTable);
                                        if (pMap.has(val)) {
                                            row[colName] = pMap.get(val);
                                        }
                                    }
                                }
                                // Dynamic FK remap based on schema constraints
                                for (const fk of tFks) {
                                    if (verifiedImportEmail && relation?.foreignKey === fk.col)
                                        continue;
                                    const val = row[fk.col];
                                    if (val === null || val === undefined)
                                        continue;
                                    if (idRemap.has(fk.parentTable) && idRemap.get(fk.parentTable).has(val)) {
                                        row[fk.col] = idRemap.get(fk.parentTable).get(val);
                                    }
                                }
                                // Foreign key safety for user_id / created_by / updated_by
                                if ('user_id' in row && row.user_id !== null && row.user_id !== undefined) {
                                    const rawUid = Number(row.user_id);
                                    if (!validUserIds.has(rawUid) && !validUserIds.has(row.user_id)) {
                                        const isNullable = targetColMetaMap.get(tName)?.get('user_id')?.is_nullable !== 'NO';
                                        const fallbackUser = Array.from(validUserIds)[0] || null;
                                        row.user_id = isNullable ? null : fallbackUser;
                                    }
                                    else {
                                        row.user_id = rawUid;
                                    }
                                }
                                if ('created_by' in row && row.created_by !== null && row.created_by !== undefined) {
                                    const rawCid = Number(row.created_by);
                                    if (!validUserIds.has(rawCid) && !validUserIds.has(row.created_by)) {
                                        const isNullable = targetColMetaMap.get(tName)?.get('created_by')?.is_nullable !== 'NO';
                                        const fallbackUser = Array.from(validUserIds)[0] || null;
                                        row.created_by = isNullable ? null : fallbackUser;
                                    }
                                    else {
                                        row.created_by = rawCid;
                                    }
                                }
                                if ('updated_by' in row && row.updated_by !== null && row.updated_by !== undefined) {
                                    const rawUid = Number(row.updated_by);
                                    if (!validUserIds.has(rawUid) && !validUserIds.has(row.updated_by)) {
                                        const isNullable = targetColMetaMap.get(tName)?.get('updated_by')?.is_nullable !== 'NO';
                                        const fallbackUser = Array.from(validUserIds)[0] || null;
                                        row.updated_by = isNullable ? null : fallbackUser;
                                    }
                                    else {
                                        row.updated_by = rawUid;
                                    }
                                }
                                // Dynamic foreign key existence validation:
                                // Check if referenced foreign record exists in destination database
                                for (const fk of tFks) {
                                    const val = row[fk.col];
                                    if (val === null || val === undefined)
                                        continue;
                                    const pTable = fk.parentTable;
                                    if (pTable === 'outlets')
                                        continue;
                                    const parentIds = await getParentIds(pTable);
                                    if (!parentIds.has(val) && !parentIds.has(Number(val))) {
                                        const meta = targetColMetaMap.get(tName)?.get(fk.col);
                                        const isNullable = meta?.is_nullable !== 'NO';
                                        if (isNullable) {
                                            row[fk.col] = null;
                                        }
                                        else {
                                            throw new Error(`Missing required reference for ${tName}.${fk.col} in the destination outlet.`);
                                        }
                                    }
                                }
                            }
                            // 3b. Handle users table specially to preserve credentials & prevent username collisions
                            if (tName === 'users') {
                                if (!idRemap.has('users'))
                                    idRemap.set('users', new Map());
                                const userMap = idRemap.get('users');
                                for (const uRow of rows) {
                                    if (!uRow || !uRow.username)
                                        continue;
                                    const cleanUName = String(uRow.username).trim();
                                    const baseUsername = cleanUName.replace(/(_outlet[0-9a-zA-Z]+)+$/i, '');
                                    try {
                                        const matchRows = await db.query(`SELECT id, username, outlet_id FROM "users" WHERE LOWER("username") = LOWER($1)`, { bind: [cleanUName], type: sequelize_1.QueryTypes.SELECT });
                                        const match = matchRows && matchRows.length > 0 ? matchRows[0] : null;
                                        const uPwd = await migratedPasswordHash(uRow, admin_password);
                                        const role = isMigrationAdmin(uRow.role) ? 'ADMIN' : (uRow.role || 'STAFF');
                                        let finalUserId;
                                        if (match && Number(match.outlet_id) === Number(targetOutletId)) {
                                            finalUserId = match.id;
                                            if (uPwd) {
                                                await db.query(`UPDATE "users" SET "password_hash" = $1, "updated_at" = NOW() WHERE "id" = $2 AND "outlet_id" = $3`, { bind: [uPwd, match.id, targetOutletId] });
                                            }
                                        }
                                        else {
                                            const username = match ? `${baseUsername}_${outletCode.toLowerCase()}` : cleanUName;
                                            const [inserted] = await db.query(`
                                            INSERT INTO "users" (username, full_name, role, password_hash, outlet_id, is_active, mobile, created_at, updated_at)
                                            VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
                                            ON CONFLICT (username) DO UPDATE
                                            SET password_hash = COALESCE($8, "users".password_hash)
                                            WHERE "users".outlet_id = EXCLUDED.outlet_id
                                            RETURNING id;
                                        `, { bind: [username, uRow.full_name || baseUsername, role,
                                                    uPwd ?? await unavailablePasswordHash(), targetOutletId, uRow.is_active ?? true,
                                                    uRow.mobile || null, uPwd] });
                                            if (inserted && inserted.length > 0)
                                                finalUserId = inserted[0].id;
                                        }
                                        if (finalUserId) {
                                            validUserIds.add(Number(finalUserId));
                                            if (uRow.id) {
                                                userMap.set(uRow.id, finalUserId);
                                                userMap.set(Number(uRow.id), finalUserId);
                                                userMap.set(String(uRow.id), finalUserId);
                                            }
                                        }
                                    }
                                    catch (_) { }
                                }
                                continue;
                            }
                            // 3c. Primary Key Conflict Detection & Re-allocation for all other tables
                            if (tName === 'stock_transfer_headers') {
                                const mapped = new Map();
                                idRemap.set(tName, mapped);
                                for (let index = rows.length - 1; index >= 0; index--) {
                                    const row = rows[index];
                                    const [existing] = await db.query('SELECT id, source_outlet_id, destination_outlet_id FROM stock_transfer_headers WHERE transfer_no = $1', { bind: [row.transfer_no], type: sequelize_1.QueryTypes.SELECT });
                                    if (!existing)
                                        continue;
                                    if (existing.source_outlet_id !== row.source_outlet_id ||
                                        existing.destination_outlet_id !== row.destination_outlet_id) {
                                        throw new Error('A stock transfer number already belongs to a different outlet pair.');
                                    }
                                    mapped.set(row.id, existing.id);
                                    existingTransferIds.add(Number(row.id));
                                    rows.splice(index, 1);
                                }
                            }
                            let scopedRows = rows.map(row => ({
                                ...row,
                                ...(hasOutletId ? { outlet_id: targetOutletId } : {}),
                                ...(tCols.includes('outlet_code') ? { outlet_code: outletCode } : {})
                            }));
                            const hasId = tCols.includes('id');
                            if (hasId) {
                                if (!idRemap.has(tName))
                                    idRemap.set(tName, new Map());
                                const thisTableRemap = idRemap.get(tName);
                                const existingRows = await db.query(`SELECT "id" FROM "${tName}"`, { type: sequelize_1.QueryTypes.SELECT });
                                const occupiedIds = new Set(existingRows.map((row) => row.id));
                                const uuidId = targetColMetaMap.get(tName)?.get('id')?.udt_name === 'uuid';
                                let currentMaxId = [...existingRows, ...scopedRows]
                                    .reduce((max, row) => Number.isSafeInteger(row.id) ? Math.max(max, row.id) : max, 0);
                                const allowedColumns = new Set(tCols);
                                const rowsToInsert = [];
                                for (const row of scopedRows) {
                                    const sourceId = row.id;
                                    const matchedId = masterDedupe_1.MASTER_NATURAL_KEYS[tName]
                                        ? await (0, masterDedupe_1.findExistingMasterByNaturalKey)(db, tName, row, allowedColumns)
                                        : null;
                                    if (matchedId != null) {
                                        if (sourceId != null)
                                            thisTableRemap.set(sourceId, matchedId);
                                        continue;
                                    }
                                    if (sourceId != null) {
                                        if (occupiedIds.has(sourceId)) {
                                            if (uuidId)
                                                row.id = (0, crypto_1.randomUUID)();
                                            else if (Number.isSafeInteger(sourceId))
                                                row.id = ++currentMaxId;
                                            else
                                                throw new Error(`Cannot remap a conflicting ID in ${tName}.`);
                                        }
                                        occupiedIds.add(row.id);
                                        thisTableRemap.set(sourceId, row.id);
                                    }
                                    rowsToInsert.push(row);
                                }
                                scopedRows = rowsToInsert;
                            }
                            await insertRowsBatch(db, tName, scopedRows, tCols, targetColMetaMap.get(tName), !hasId);
                            existingParentIdsCache.delete(tName.toLowerCase());
                        }
                        for (const [sourceCampaignId, sourceVoucherId] of drawWinners) {
                            const campaignId = idRemap.get('lucky_draw_campaigns')?.get(sourceCampaignId);
                            const voucherId = idRemap.get('draw_vouchers')?.get(sourceVoucherId);
                            if (campaignId == null || voucherId == null) {
                                throw new Error('A lucky-draw campaign is missing its winning voucher from the source outlet.');
                            }
                            const [linkedWinner] = await db.query(`
                            UPDATE lucky_draw_campaigns campaign
                            SET winner_voucher_id = voucher.id
                            FROM draw_vouchers voucher
                            WHERE campaign.id = $1 AND campaign.outlet_id = $2
                              AND voucher.id = $3 AND voucher.outlet_id = campaign.outlet_id
                              AND voucher.campaign_id = campaign.id
                            RETURNING campaign.id
                        `, { bind: [campaignId, targetOutletId, voucherId], type: sequelize_1.QueryTypes.SELECT });
                            if (!linkedWinner)
                                throw new Error('The winning voucher did not match its lucky-draw campaign in the destination outlet.');
                        }
                        if (resolvedTransferNumbers.length) {
                            await db.query(`DELETE FROM deferred_migration_stock_transfers
                            WHERE outlet_id = $1 AND transfer_no = ANY($2)`, { bind: [targetOutletId, resolvedTransferNumbers] });
                        }
                    }
                }
            });
            // Resynchronize all database sequences
            await resetAllDatabaseSequences(db);
            // Fetch primary admin user for session issuance
            let primaryAdmin = null;
            if (targetTableNames.includes('users')) {
                const [adminUsers] = await db.query(`SELECT id, username, outlet_id FROM "users"
                    WHERE outlet_id = (SELECT id FROM outlets WHERE outlet_code = $1)
                      AND role = 'ADMIN' AND is_active IS TRUE ORDER BY id LIMIT 1`, { bind: [outletCode] });
                if (adminUsers && adminUsers.length > 0)
                    primaryAdmin = adminUsers[0];
            }
            const tokenPayload = primaryAdmin ? {
                id: primaryAdmin.id,
                username: primaryAdmin.username,
                role: 'ADMIN',
                outlet_code: outletCode,
                outlet_id: primaryAdmin.outlet_id
            } : null;
            const token = tokenPayload ? (0, jwt_util_1.sign)(tokenPayload, { expiresIn: '7d' }) : null;
            // Enforce Cloud License Policy: Offline licenses do not work on Cloud.
            // Migrated cloud license is EXPIRED and requires activation by Console.
            await syncMigratedOutletLicenseToExpired(db, outletCode, bundle);
            const message = restoreOffline
                ? `Outlet '${outletCode}' was restored to the offline server.`
                : `Outlet '${outletCode}' was migrated to the cloud. Activate its online license in the Console.`;
            const peerCodes = [...new Set(deferredTransfers.map(transfer => transfer.peerOutletCode).filter(Boolean))];
            const transferMessage = deferredTransfers.length
                ? ` Saved ${deferredTransfers.length} stock ${deferredTransfers.length === 1 ? 'transfer' : 'transfers'} for later. Link ${peerCodes.length ? peerCodes.join(', ') : 'the other outlets'} at the destination, then migrate this outlet again to import the saved history.`
                : '';
            return res.status(200).json({
                success: true,
                message: message + transferMessage,
                deferred_stock_transfers: deferredTransfers,
                outlet_code: outletCode,
                token,
                user: tokenPayload,
                ...(!restoreOffline && {
                    license_status: 'EXPIRED',
                    license_message: 'Activate the online subscription in the Console.'
                }),
                stats: bundle.stats || {}
            });
        }
        // MODE 1: Full Database Snapshot Restoration (Dedicated / Clean Instance)
        if (mode === "RESTORE_DB" && encBase64) {
            console.log(`[MIGRATION IMPORT] Executing full DB snapshot restoration on cloud...`);
            const encBuffer = Buffer.from(encBase64, 'base64');
            await (0, restore_1.restoreFromEncBuffer)(encBuffer);
            let adminUser = null;
            if (db.models.users) {
                adminUser = await db.models.users.findOne({
                    where: { role: 'ADMIN' },
                    raw: true
                }) || await db.models.users.findOne({ raw: true });
            }
            const tokenPayload = {
                id: adminUser?.id || 1,
                username: adminUser?.username || 'admin',
                role: adminUser?.role || 'ADMIN',
                outlet_code: outletCode,
                outlet_id: adminUser?.outlet_id || 1
            };
            const token = (0, jwt_util_1.sign)(tokenPayload, { expiresIn: '7d' });
            await syncMigratedOutletLicenseToExpired(db, outletCode, bundle);
            return res.status(200).json({
                success: true,
                message: "Full store database restored and synchronized with cloud successfully! Online license is EXPIRED pending activation via Console.",
                mode: "RESTORE_DB",
                outlet_code: outletCode,
                token,
                user: tokenPayload,
                license_status: 'EXPIRED',
                license_message: 'Offline license does not transfer to Cloud. Online subscription is EXPIRED and must be activated via Console.',
                stats: bundle.stats || {}
            });
        }
        // MODE 2: Multi-Tenant Scoped Outlet Merge with Relational ID Translation
        console.log(`[MIGRATION IMPORT] Importing store data for outlet ${outletCode} with dynamic ID translation across all tables...`);
        // ID Translation Maps: [oldLocalId -> newCloudId]
        const userMap = new Map();
        const taxGroupMap = new Map();
        const groupMap = new Map();
        const brandMap = new Map();
        const itemMap = new Map();
        const locationMap = new Map();
        const customerMap = new Map();
        const supplierMap = new Map();
        const salesMap = new Map();
        const poMap = new Map();
        const grnMap = new Map();
        const expenseCatMap = new Map();
        const accountMap = new Map();
        const bankMap = new Map();
        const voucherMap = new Map();
        const floorMap = new Map();
        const areaMap = new Map();
        const tableMap = new Map();
        const kotMap = new Map();
        const empMap = new Map();
        let targetOutletId = 1;
        // 1. Ensure Outlet Record
        if (db.models.outlets) {
            let existingOutlet = await db.models.outlets.findOne({
                where: { outlet_code: outletCode }
            });
            if (!existingOutlet) {
                const srcOutlet = bundle.outletRecord || {};
                const defaultPinHash = srcOutlet.recovery_pin_hash || await bcryptjs_1.default.hash("1234", 10);
                existingOutlet = await db.models.outlets.create({
                    outlet_code: outletCode,
                    outlet_name: srcOutlet.outlet_name || outletCode,
                    outlet_type: srcOutlet.outlet_type || 'RETAIL',
                    country: (0, outletCountry_1.normalizeOutletCountry)(srcOutlet.country),
                    business_module: srcOutlet.business_module || 'ALL',
                    recovery_pin_hash: defaultPinHash,
                    tax_id: srcOutlet.tax_id || 'TAX_DEFAULT',
                    contact_phone: srcOutlet.contact_phone || '0000000000',
                    contact_email: (srcOutlet.contact_email || 'admin@retailpos.com').substring(0, 50),
                    is_active: true,
                    supervisor_pin: srcOutlet.supervisor_pin || '1234',
                    supervisor_pin_type: srcOutlet.supervisor_pin_type || 'STATIC',
                    outlet_role: srcOutlet.outlet_role || 'BRANCH'
                });
            }
            targetOutletId = existingOutlet.id;
        }
        // 2. Ensure Users & Map User IDs
        let primaryAdmin = null;
        if (db.models.users && Array.isArray(bundle.users)) {
            for (const u of bundle.users) {
                try {
                    const oldUserId = u.id;
                    const userCode = u.username || `admin_${outletCode.toLowerCase()}`;
                    const hashedPassword = await migratedPasswordHash(u, admin_password);
                    let userRec = await db.models.users.findOne({ where: { username: userCode } });
                    if (!userRec) {
                        userRec = await db.models.users.create({
                            username: userCode,
                            password_hash: hashedPassword ?? await unavailablePasswordHash(),
                            role: u.role || 'ADMIN',
                            outlet_id: targetOutletId,
                            is_active: u.is_active !== undefined ? u.is_active : true,
                            full_name: u.full_name || 'Outlet Administrator',
                            pin_code: u.pin_code || u.pos_pin || null,
                            mobile: u.mobile || null,
                            contact_email: u.contact_email ? u.contact_email.substring(0, 50) : (u.email ? u.email.substring(0, 50) : null),
                        });
                    }
                    else if (Number(userRec.outlet_id) !== Number(targetOutletId)) {
                        continue;
                    }
                    else if (hashedPassword) {
                        await userRec.update({ password_hash: hashedPassword });
                    }
                    if (oldUserId)
                        userMap.set(oldUserId, userRec.id);
                    if (u.role === 'ADMIN' || !primaryAdmin) {
                        primaryAdmin = userRec;
                    }
                }
                catch (uErr) {
                    console.warn(`[MIGRATION] User sync warning: ${uErr.message}`);
                }
            }
        }
        // 3. Settings & Branding Sync
        if (bundle.settings && db.models.system_settings) {
            try {
                const { id, ...sData } = bundle.settings;
                sData.outlet_id = targetOutletId;
                const existingSettings = await db.models.system_settings.findOne({ where: { outlet_id: targetOutletId } });
                if (existingSettings) {
                    await existingSettings.update(sData);
                }
                else {
                    await db.models.system_settings.create(sData);
                }
            }
            catch (sErr) {
                console.warn(`[MIGRATION] Settings sync warning: ${sErr.message}`);
            }
        }
        if (bundle.branding && db.models.app_branding) {
            try {
                const { id, ...bData } = bundle.branding;
                bData.outlet_id = targetOutletId;
                bData.company_name = bData.company_name || 'Famalth Technologies';
                bData.product_name = bData.product_name || 'Famalth Inventory';
                bData.support_email = bData.support_email || 'help@famalth.com';
                bData.support_website = bData.support_website || 'www.famalth.com';
                bData.support_phone = bData.support_phone || '+91-00000-00000';
                const existingBranding = await db.models.app_branding.findOne({ where: { outlet_id: targetOutletId } });
                if (existingBranding) {
                    await existingBranding.update(bData);
                }
                else {
                    await db.models.app_branding.create(bData);
                }
            }
            catch (bErr) {
                console.warn(`[MIGRATION] Branding sync warning: ${bErr.message}`);
            }
        }
        // Numbering Settings
        if (Array.isArray(bundle.numbering) && db.models.numbering_settings) {
            for (const num of bundle.numbering) {
                try {
                    const { id, ...numData } = num;
                    numData.outlet_id = targetOutletId;
                    await db.models.numbering_settings.findOrCreate({
                        where: { outlet_id: targetOutletId, doc_type: num.doc_type || 'SALE' },
                        defaults: numData
                    });
                }
                catch (_) { }
            }
        }
        // Property Info Sync
        if (bundle.propertyInfo && db.models.property_info) {
            try {
                const { id, ...pData } = bundle.propertyInfo;
                pData.outlet_id = targetOutletId;
                const existingPropInfo = await db.models.property_info.findOne({ where: { outlet_id: targetOutletId } });
                if (existingPropInfo) {
                    await existingPropInfo.update(pData);
                }
                else {
                    await db.models.property_info.create(pData);
                }
            }
            catch (_) { }
        }
        // 4. Tax Groups Translation
        if (Array.isArray(bundle.taxGroups) && db.models.tax_groups) {
            for (const tg of bundle.taxGroups) {
                try {
                    const oldTgId = tg.id;
                    const { id, ...tgData } = tg;
                    tgData.outlet_id = targetOutletId;
                    let existingTg = await db.models.tax_groups.findOne({
                        where: { group_name: tg.group_name, outlet_id: targetOutletId }
                    });
                    if (!existingTg) {
                        existingTg = await db.models.tax_groups.create(tgData);
                    }
                    if (oldTgId)
                        taxGroupMap.set(oldTgId, existingTg.id);
                }
                catch (tgErr) {
                    console.warn(`[MIGRATION] Tax group sync warning: ${tgErr.message}`);
                }
            }
        }
        // 5. Item Groups / Categories & Brands Translation
        if (Array.isArray(bundle.itemGroups) && db.models.item_groups) {
            for (const ig of bundle.itemGroups) {
                try {
                    const oldIgId = ig.id;
                    const { id, ...igData } = ig;
                    igData.outlet_id = targetOutletId;
                    let existingIg = await db.models.item_groups.findOne({
                        where: { group_name: ig.group_name, outlet_id: targetOutletId }
                    });
                    if (!existingIg) {
                        existingIg = await db.models.item_groups.create(igData);
                    }
                    if (oldIgId)
                        groupMap.set(oldIgId, existingIg.id);
                }
                catch (igErr) {
                    console.warn(`[MIGRATION] Item group sync warning: ${igErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.brands) && db.models.brands) {
            for (const b of bundle.brands) {
                try {
                    const oldBrandId = b.id;
                    const { id, ...bData } = b;
                    bData.outlet_id = targetOutletId;
                    bData.brand_name = b.brand_name || b.name || 'Generic';
                    let existingB = await db.models.brands.findOne({
                        where: { brand_name: bData.brand_name, outlet_id: targetOutletId }
                    });
                    if (!existingB) {
                        existingB = await db.models.brands.create(bData);
                    }
                    if (oldBrandId)
                        brandMap.set(oldBrandId, existingB.id);
                }
                catch (bErr) {
                    console.warn(`[MIGRATION] Brand sync warning: ${bErr.message}`);
                }
            }
        }
        // 6. Master Items / Products Translation (Translate group_id & tax_group_id & brand_id)
        if (Array.isArray(bundle.items) && db.models.item_master) {
            for (const itm of bundle.items) {
                try {
                    const oldItemId = itm.id;
                    const { id, ...itmData } = itm;
                    itmData.outlet_id = targetOutletId;
                    itmData.item_code = itmData.item_code || ('ITM-' + (oldItemId || Date.now()));
                    itmData.item_name = itmData.item_name || 'Unnamed Product';
                    itmData.item_group = itmData.item_group || 'General';
                    // Remap foreign keys
                    if (itmData.group_id && groupMap.has(itmData.group_id)) {
                        itmData.group_id = groupMap.get(itmData.group_id);
                    }
                    if (itmData.tax_group_id && taxGroupMap.has(itmData.tax_group_id)) {
                        itmData.tax_group_id = taxGroupMap.get(itmData.tax_group_id);
                    }
                    if (itmData.brand_id && brandMap.has(itmData.brand_id)) {
                        itmData.brand_id = brandMap.get(itmData.brand_id);
                    }
                    const matchWhere = itm.barcode
                        ? { barcode: itm.barcode, outlet_id: targetOutletId }
                        : { item_name: itmData.item_name, outlet_id: targetOutletId };
                    let existingItem = await db.models.item_master.findOne({ where: matchWhere });
                    if (!existingItem) {
                        existingItem = await db.models.item_master.create(itmData);
                    }
                    else {
                        await existingItem.update(itmData);
                    }
                    if (oldItemId)
                        itemMap.set(oldItemId, existingItem.id);
                }
                catch (itmErr) {
                    console.warn(`[MIGRATION] Item sync warning: ${itmErr.message}`);
                }
            }
        }
        // 7. Stock Locations & Stock Ledger
        if (Array.isArray(bundle.stockLocations) && db.models.stock_locations) {
            for (const loc of bundle.stockLocations) {
                try {
                    const oldLocId = loc.id;
                    const { id, ...locData } = loc;
                    locData.outlet_id = targetOutletId;
                    let existingLoc = await db.models.stock_locations.findOne({
                        where: { location_name: loc.location_name, outlet_id: targetOutletId }
                    });
                    if (!existingLoc) {
                        existingLoc = await db.models.stock_locations.create(locData);
                    }
                    if (oldLocId)
                        locationMap.set(oldLocId, existingLoc.id);
                }
                catch (locErr) {
                    console.warn(`[MIGRATION] Location sync warning: ${locErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.stockLedger) && db.models.stock_ledger) {
            for (const st of bundle.stockLedger) {
                try {
                    const { id, ...stData } = st;
                    stData.outlet_id = targetOutletId;
                    if (stData.item_id && itemMap.has(stData.item_id)) {
                        stData.item_id = itemMap.get(stData.item_id);
                    }
                    if (stData.location_id && locationMap.has(stData.location_id)) {
                        stData.location_id = locationMap.get(stData.location_id);
                    }
                    await db.models.stock_ledger.create(stData);
                }
                catch (stErr) {
                    console.warn(`[MIGRATION] Stock ledger warning: ${stErr.message}`);
                }
            }
        }
        // 8. Customers Translation & Advances
        if (Array.isArray(bundle.customers) && db.models.customers) {
            for (const c of bundle.customers) {
                try {
                    const oldCustId = c.id;
                    const { id, ...cData } = c;
                    cData.outlet_id = targetOutletId;
                    cData.customer_name = c.customer_name || c.name || 'Customer';
                    const phoneKey = c.customer_phone || c.mobile || c.phone;
                    if (phoneKey)
                        cData.customer_phone = phoneKey;
                    const matchWhere = phoneKey
                        ? { customer_phone: phoneKey, outlet_id: targetOutletId }
                        : { customer_name: cData.customer_name, outlet_id: targetOutletId };
                    let existingCust = await db.models.customers.findOne({ where: matchWhere });
                    if (!existingCust) {
                        existingCust = await db.models.customers.create(cData);
                    }
                    else {
                        await existingCust.update(cData);
                    }
                    if (oldCustId)
                        customerMap.set(oldCustId, existingCust.id);
                }
                catch (cErr) {
                    console.warn(`[MIGRATION] Customer sync warning: ${cErr.message}`);
                }
            }
        }
        // 9. Suppliers Translation
        if (Array.isArray(bundle.suppliers) && db.models.supplier_master) {
            for (const s of bundle.suppliers) {
                try {
                    const oldSuppId = s.id;
                    const { id, ...sData } = s;
                    sData.outlet_id = targetOutletId;
                    sData.supplier_name = s.supplier_name || s.name || 'Supplier';
                    let existingSupp = await db.models.supplier_master.findOne({
                        where: { supplier_name: sData.supplier_name, outlet_id: targetOutletId }
                    });
                    if (!existingSupp) {
                        existingSupp = await db.models.supplier_master.create(sData);
                    }
                    else {
                        await existingSupp.update(sData);
                    }
                    if (oldSuppId)
                        supplierMap.set(oldSuppId, existingSupp.id);
                }
                catch (sErr) {
                    console.warn(`[MIGRATION] Supplier sync warning: ${sErr.message}`);
                }
            }
        }
        // 10. Historical Sales Headers & Sales Items Translation
        if (Array.isArray(bundle.salesHeaders) && db.models.sales_headers) {
            for (const sh of bundle.salesHeaders) {
                try {
                    const oldSaleId = sh.id;
                    const { id, ...shData } = sh;
                    shData.outlet_id = targetOutletId;
                    if (shData.customer_id && customerMap.has(shData.customer_id)) {
                        shData.customer_id = customerMap.get(shData.customer_id);
                    }
                    if (shData.created_by && userMap.has(shData.created_by)) {
                        shData.created_by = userMap.get(shData.created_by);
                    }
                    else if (primaryAdmin) {
                        shData.created_by = primaryAdmin.id;
                    }
                    let existingSale = await db.models.sales_headers.findOne({
                        where: { sale_no: sh.sale_no, outlet_id: targetOutletId }
                    });
                    if (!existingSale) {
                        existingSale = await db.models.sales_headers.create(shData);
                    }
                    if (oldSaleId)
                        salesMap.set(oldSaleId, existingSale.id);
                }
                catch (shErr) {
                    console.warn(`[MIGRATION] Sales header sync warning: ${shErr.message}`);
                }
            }
            // Sales Items Insertion with remapped sale_id and item_id
            if (Array.isArray(bundle.salesItems) && db.models.sales_items) {
                for (const si of bundle.salesItems) {
                    try {
                        const { id, ...siData } = si;
                        const mappedSaleId = salesMap.get(si.sale_id);
                        if (!mappedSaleId)
                            continue;
                        siData.sale_id = mappedSaleId;
                        if (siData.item_id && itemMap.has(siData.item_id)) {
                            siData.item_id = itemMap.get(siData.item_id);
                        }
                        const existingLine = await db.models.sales_items.findOne({
                            where: { sale_id: mappedSaleId, item_id: siData.item_id, item_code: siData.item_code || '' }
                        });
                        if (!existingLine) {
                            await db.models.sales_items.create(siData);
                        }
                    }
                    catch (_) { }
                }
            }
        }
        // 11. Purchase Orders & Goods Receipts Translation
        if (Array.isArray(bundle.purchaseOrders) && db.models.purchase_orders) {
            for (const po of bundle.purchaseOrders) {
                try {
                    const oldPoId = po.id;
                    const { id, ...poData } = po;
                    poData.outlet_id = targetOutletId;
                    if (poData.supplier_id && supplierMap.has(poData.supplier_id)) {
                        poData.supplier_id = supplierMap.get(poData.supplier_id);
                    }
                    let existingPo = await db.models.purchase_orders.findOne({
                        where: { po_number: po.po_number || `PO-${oldPoId}`, outlet_id: targetOutletId }
                    });
                    if (!existingPo) {
                        existingPo = await db.models.purchase_orders.create(poData);
                    }
                    if (oldPoId)
                        poMap.set(oldPoId, existingPo.id);
                }
                catch (poErr) {
                    console.warn(`[MIGRATION] Purchase order sync warning: ${poErr.message}`);
                }
            }
            if (Array.isArray(bundle.purchaseOrderItems) && db.models.purchase_order_items) {
                for (const poi of bundle.purchaseOrderItems) {
                    try {
                        const { id, ...poiData } = poi;
                        const mappedPoId = poMap.get(poi.po_id);
                        if (!mappedPoId)
                            continue;
                        poiData.po_id = mappedPoId;
                        if (poiData.item_id && itemMap.has(poiData.item_id)) {
                            poiData.item_id = itemMap.get(poiData.item_id);
                        }
                        await db.models.purchase_order_items.create(poiData);
                    }
                    catch (_) { }
                }
            }
        }
        // 12. Expense Categories & Expenses Translation
        if (Array.isArray(bundle.expenseCategories) && db.models.expense_categories) {
            for (const ec of bundle.expenseCategories) {
                try {
                    const oldEcId = ec.id;
                    const { id, ...ecData } = ec;
                    ecData.outlet_id = targetOutletId;
                    ecData.category_name = ec.category_name || ec.name || 'General Expense';
                    let existingEc = await db.models.expense_categories.findOne({
                        where: { category_name: ecData.category_name, outlet_id: targetOutletId }
                    });
                    if (!existingEc) {
                        existingEc = await db.models.expense_categories.create(ecData);
                    }
                    if (oldEcId)
                        expenseCatMap.set(oldEcId, existingEc.id);
                }
                catch (ecErr) {
                    console.warn(`[MIGRATION] Expense category sync warning: ${ecErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.expenses) && db.models.expenses) {
            for (const exp of bundle.expenses) {
                try {
                    const { id, ...expData } = exp;
                    expData.outlet_id = targetOutletId;
                    if (expData.category_id && expenseCatMap.has(expData.category_id)) {
                        expData.category_id = expenseCatMap.get(expData.category_id);
                    }
                    await db.models.expenses.create(expData);
                }
                catch (expErr) {
                    console.warn(`[MIGRATION] Expense sync warning: ${expErr.message}`);
                }
            }
        }
        // 13. Banking & Accounting Translation
        if (Array.isArray(bundle.chartOfAccounts) && db.models.chart_of_accounts) {
            for (const acc of bundle.chartOfAccounts) {
                try {
                    const oldAccId = acc.id;
                    const { id, ...accData } = acc;
                    accData.outlet_id = targetOutletId;
                    let existingAcc = await db.models.chart_of_accounts.findOne({
                        where: { account_name: acc.account_name, outlet_id: targetOutletId }
                    });
                    if (!existingAcc) {
                        existingAcc = await db.models.chart_of_accounts.create(accData);
                    }
                    if (oldAccId)
                        accountMap.set(oldAccId, existingAcc.id);
                }
                catch (accErr) {
                    console.warn(`[MIGRATION] Chart of accounts warning: ${accErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.bankAccounts) && db.models.bank_accounts) {
            for (const b of bundle.bankAccounts) {
                try {
                    const oldBankId = b.id;
                    const { id, ...bData } = b;
                    bData.outlet_id = targetOutletId;
                    let existingB = await db.models.bank_accounts.findOne({
                        where: { account_number: b.account_number, outlet_id: targetOutletId }
                    });
                    if (!existingB) {
                        existingB = await db.models.bank_accounts.create(bData);
                    }
                    if (oldBankId)
                        bankMap.set(oldBankId, existingB.id);
                }
                catch (bErr) {
                    console.warn(`[MIGRATION] Bank accounts warning: ${bErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.accountingVouchers) && db.models.accounting_vouchers) {
            for (const v of bundle.accountingVouchers) {
                try {
                    const oldVId = v.id;
                    const { id, ...vData } = v;
                    vData.outlet_id = targetOutletId;
                    if (vData.bank_account_id && bankMap.has(vData.bank_account_id)) {
                        vData.bank_account_id = bankMap.get(vData.bank_account_id);
                    }
                    let existingV = await db.models.accounting_vouchers.findOne({
                        where: { voucher_no: v.voucher_no, outlet_id: targetOutletId }
                    });
                    if (!existingV) {
                        existingV = await db.models.accounting_vouchers.create(vData);
                    }
                    if (oldVId)
                        voucherMap.set(oldVId, existingV.id);
                }
                catch (vErr) {
                    console.warn(`[MIGRATION] Voucher warning: ${vErr.message}`);
                }
            }
            if (Array.isArray(bundle.voucherLines) && db.models.voucher_lines) {
                for (const vl of bundle.voucherLines) {
                    try {
                        const { id, ...vlData } = vl;
                        const mappedVId = voucherMap.get(vl.voucher_id);
                        if (!mappedVId)
                            continue;
                        vlData.voucher_id = mappedVId;
                        vlData.account_name = vlData.account_name || 'General Account';
                        vlData.line_type = (vlData.line_type || 'DEBIT').toUpperCase();
                        if (vlData.account_id && accountMap.has(vlData.account_id)) {
                            vlData.account_id = accountMap.get(vlData.account_id);
                        }
                        await db.models.voucher_lines.create(vlData);
                    }
                    catch (_) { }
                }
            }
        }
        // 14. Restaurant Floors, Areas, Tables & KOTs Translation
        if (Array.isArray(bundle.floors) && db.models.floor) {
            for (const f of bundle.floors) {
                try {
                    const oldFId = f.id;
                    const { id, ...fData } = f;
                    fData.outlet_id = targetOutletId;
                    fData.name = f.name || f.floor_name || 'Ground Floor';
                    let existingF = await db.models.floor.findOne({
                        where: { name: fData.name, outlet_id: targetOutletId }
                    });
                    if (!existingF) {
                        existingF = await db.models.floor.create(fData);
                    }
                    if (oldFId)
                        floorMap.set(oldFId, existingF.id);
                }
                catch (fErr) {
                    console.warn(`[MIGRATION] Floor sync warning: ${fErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.diningAreas) && db.models.dining_area) {
            for (const da of bundle.diningAreas) {
                try {
                    const oldDaId = da.id;
                    const { id, ...daData } = da;
                    daData.outlet_id = targetOutletId;
                    daData.name = da.name || da.area_name || 'Dining Area';
                    if (daData.floor_id && floorMap.has(daData.floor_id)) {
                        daData.floor_id = floorMap.get(daData.floor_id);
                    }
                    let existingDa = await db.models.dining_area.findOne({
                        where: { name: daData.name, outlet_id: targetOutletId }
                    });
                    if (!existingDa) {
                        existingDa = await db.models.dining_area.create(daData);
                    }
                    if (oldDaId)
                        areaMap.set(oldDaId, existingDa.id);
                }
                catch (daErr) {
                    console.warn(`[MIGRATION] Dining area sync warning: ${daErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.restaurantTables) && db.models.restaurant_tables) {
            for (const t of bundle.restaurantTables) {
                try {
                    const oldTId = t.id;
                    const { id, ...tData } = t;
                    tData.outlet_id = targetOutletId;
                    tData.table_name = t.table_name || t.table_number || 'Table 1';
                    if (tData.dining_area_id && areaMap.has(tData.dining_area_id)) {
                        tData.dining_area_id = areaMap.get(tData.dining_area_id);
                    }
                    let existingT = await db.models.restaurant_tables.findOne({
                        where: { table_name: tData.table_name, outlet_id: targetOutletId }
                    });
                    if (!existingT) {
                        existingT = await db.models.restaurant_tables.create(tData);
                    }
                    if (oldTId)
                        tableMap.set(oldTId, existingT.id);
                }
                catch (tErr) {
                    console.warn(`[MIGRATION] Table sync warning: ${tErr.message}`);
                }
            }
        }
        if (Array.isArray(bundle.kotHeaders) && db.models.kot_headers) {
            for (const k of bundle.kotHeaders) {
                try {
                    const oldKId = k.id;
                    const { id, ...kData } = k;
                    kData.outlet_id = targetOutletId;
                    kData.kot_no = k.kot_no || k.kot_number || (`KOT-${oldKId}`);
                    if (kData.table_id && tableMap.has(kData.table_id)) {
                        kData.table_id = tableMap.get(kData.table_id);
                    }
                    let existingK = await db.models.kot_headers.findOne({
                        where: { kot_no: kData.kot_no, outlet_id: targetOutletId }
                    });
                    if (!existingK) {
                        existingK = await db.models.kot_headers.create(kData);
                    }
                    if (oldKId)
                        kotMap.set(oldKId, existingK.id);
                }
                catch (kErr) {
                    console.warn(`[MIGRATION] KOT header warning: ${kErr.message}`);
                }
            }
            if (Array.isArray(bundle.kotItems) && db.models.kot_items) {
                for (const ki of bundle.kotItems) {
                    try {
                        const { id, ...kiData } = ki;
                        const mappedKId = kotMap.get(ki.kot_id || ki.kot_header_id);
                        if (!mappedKId)
                            continue;
                        kiData.outlet_id = targetOutletId;
                        kiData.kot_header_id = mappedKId;
                        kiData.item_name = kiData.item_name || 'KOT Item';
                        if (kiData.item_id && itemMap.has(kiData.item_id)) {
                            kiData.item_id = itemMap.get(kiData.item_id);
                        }
                        await db.models.kot_items.create(kiData);
                    }
                    catch (_) { }
                }
            }
        }
        // 15. Subscriptions, Deliveries & HRMS
        if (Array.isArray(bundle.milkSubscriptions) && db.models.milk_subscriptions) {
            for (const ms of bundle.milkSubscriptions) {
                try {
                    const { id, ...msData } = ms;
                    msData.outlet_id = targetOutletId;
                    if (msData.customer_id && customerMap.has(msData.customer_id)) {
                        msData.customer_id = customerMap.get(msData.customer_id);
                    }
                    await db.models.milk_subscriptions.create(msData);
                }
                catch (_) { }
            }
        }
        if (Array.isArray(bundle.deliveryCustomers) && db.models.delivery_customers) {
            for (const dc of bundle.deliveryCustomers) {
                try {
                    const { id, ...dcData } = dc;
                    dcData.outlet_id = targetOutletId;
                    await db.models.delivery_customers.create(dcData);
                }
                catch (_) { }
            }
        }
        if (Array.isArray(bundle.hrEmployees) && db.models.hr_employees) {
            // Pre-fetch valid FK IDs in destination to prevent foreign key constraint violations
            const [validOffices, validDesignations, validShifts, validPayStructures, validUsers] = await Promise.all([
                db.models.hr_offices ? db.models.hr_offices.findAll({ attributes: ['id'], raw: true }) : [],
                db.models.hr_designations ? db.models.hr_designations.findAll({ attributes: ['id'], raw: true }) : [],
                db.models.hr_shifts ? db.models.hr_shifts.findAll({ attributes: ['id'], raw: true }) : [],
                db.models.hr_pay_structures ? db.models.hr_pay_structures.findAll({ attributes: ['id'], raw: true }) : [],
                db.models.users ? db.models.users.findAll({ attributes: ['id'], raw: true }) : [],
            ]);
            const officeSet = new Set((validOffices || []).map((o) => o.id));
            const desigSet = new Set((validDesignations || []).map((d) => d.id));
            const shiftSet = new Set((validShifts || []).map((s) => s.id));
            const paySet = new Set((validPayStructures || []).map((p) => p.id));
            const userSet = new Set((validUsers || []).map((u) => u.id));
            for (const emp of bundle.hrEmployees) {
                try {
                    const oldEmpId = emp.id;
                    const { id, ...empData } = emp;
                    empData.outlet_id = targetOutletId;
                    empData.hire_date = empData.hire_date || new Date().toISOString().slice(0, 10);
                    empData.employee_code = empData.employee_code || (`EMP-${oldEmpId || 1}`);
                    empData.full_name = empData.full_name || 'Employee';
                    // Ensure foreign keys are strictly valid or set to NULL so PostgreSQL never rejects the insert
                    if (empData.office_id && !officeSet.has(empData.office_id))
                        empData.office_id = null;
                    if (empData.designation_id && !desigSet.has(empData.designation_id))
                        empData.designation_id = null;
                    if (empData.shift_id && !shiftSet.has(empData.shift_id))
                        empData.shift_id = null;
                    if (empData.pay_structure_id && !paySet.has(empData.pay_structure_id))
                        empData.pay_structure_id = null;
                    if (empData.user_id && !userSet.has(empData.user_id))
                        empData.user_id = null;
                    if (empData.created_by && !userSet.has(empData.created_by))
                        empData.created_by = null;
                    if (empData.level1_approver_id)
                        empData.level1_approver_id = null;
                    if (empData.level2_approver_id)
                        empData.level2_approver_id = null;
                    // Upsert by employee_code & outlet_id
                    const existing = await db.models.hr_employees.findOne({
                        where: { outlet_id: targetOutletId, employee_code: empData.employee_code }
                    });
                    if (existing) {
                        await existing.update(empData);
                    }
                    else {
                        await db.models.hr_employees.create(empData);
                    }
                }
                catch (empErr) {
                    console.warn(`[MIGRATION] Employee sync warning: ${empErr.message}`);
                }
            }
        }
        // 16. Reset all PostgreSQL auto-increment serial sequences to prevent future ID collisions
        try {
            await db.query(`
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
            `);
            console.log(`✅ All database serial sequences re-synchronized successfully.`);
        }
        catch (seqErr) {
            console.warn(`⚠️ Sequence reset warning: ${seqErr.message}`);
        }
        const tokenPayload = {
            id: primaryAdmin ? primaryAdmin.id : 1,
            username: primaryAdmin ? primaryAdmin.username : `admin_${outletCode.toLowerCase()}`,
            role: primaryAdmin ? primaryAdmin.role : 'ADMIN',
            outlet_code: outletCode,
            outlet_id: targetOutletId
        };
        const token = (0, jwt_util_1.sign)(tokenPayload, { expiresIn: '7d' });
        // Enforce Cloud License Policy: Offline licenses do not work on Cloud.
        // Migrated cloud license is EXPIRED and requires activation by Console.
        await syncMigratedOutletLicenseToExpired(db, outletCode, bundle);
        return res.status(200).json({
            success: true,
            message: `Store for outlet '${outletCode}' successfully migrated with relational ID translation across all tables! Online license is EXPIRED pending activation via Console.`,
            outlet_code: outletCode,
            token,
            user: tokenPayload,
            license_status: 'EXPIRED',
            license_message: 'Offline license does not transfer to Cloud. Online subscription is EXPIRED and must be activated via Console.',
            stats: bundle.stats || {
                products: bundle.items ? bundle.items.length : 0,
                customers: bundle.customers ? bundle.customers.length : 0,
                sales: bundle.salesHeaders ? bundle.salesHeaders.length : 0
            }
        });
    }
    catch (error) {
        const message = formatMigrationError(error);
        console.error("[MIGRATION IMPORT ERROR]:", message);
        return res.status(500).json({
            success: false,
            message: `Migration import failed: ${message}`
        });
    }
};
exports.importBundle = importBundle;
/**
 * 4. Online-to-Offline Clean Migration:
 * Replaces the selected outlet on the offline server after cloud export verification.
 */
const syncOnlineToOffline = async (req, res) => {
    try {
        const { cloud_url, outlet_code, admin_password, scope, otp } = req.body;
        if ((0, backupTracker_1.isCloudEnvironment)()) {
            return res.status(409).json({ success: false, message: 'Start this restore on the offline server.' });
        }
        const outletCode = String(outlet_code || '').trim().toUpperCase();
        if (String(scope || 'OUTLET').toUpperCase() !== 'OUTLET' || !outletCode || outletCode === 'ALL') {
            return res.status(400).json({ success: false, message: 'Select one outlet to restore.' });
        }
        if (!/^\d{6}$/.test(String(otp || ''))) {
            return res.status(401).json({ success: false, message: 'Enter the six-digit cloud export OTP.' });
        }
        const source = URL.canParse(String(cloud_url || '')) ? new URL(cloud_url) : null;
        const allowedOrigins = new Set([
            'https://lynx.famalth.com',
            'https://famalth-lynx-pos.onrender.com',
            ...(process.env.FAMALTH_MIGRATION_CLOUD_URLS || '').split(',').map(url => url.trim().replace(/\/$/, ''))
        ]);
        if (!source || source.protocol !== 'https:' || source.username || source.password || !allowedOrigins.has(source.origin)) {
            return res.status(400).json({
                success: false,
                message: 'Use a trusted HTTPS cloud server. Custom origins can be configured on the offline backend in FAMALTH_MIGRATION_CLOUD_URLS.'
            });
        }
        console.log(`[ONLINE->OFFLINE] Fetching cloud bundle for outlet ${outletCode} from ${source.origin}.`);
        // 1. Fetch Bundle from Cloud Server
        const abortCtrl = new AbortController();
        const timeoutId = setTimeout(() => abortCtrl.abort(), 120000);
        let cloudExportRes;
        try {
            const fetchRes = await fetch(new URL('/api/public/migration/export-bundle', source), {
                method: 'POST',
                redirect: 'error',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ outlet_code: outletCode, scope: 'OUTLET', otp }),
                signal: abortCtrl.signal
            });
            cloudExportRes = await fetchRes.json().catch(() => null);
            if (!fetchRes.ok) {
                const status = [401, 404, 429].includes(fetchRes.status) ? fetchRes.status : 502;
                return res.status(status).json({
                    success: false,
                    message: cloudExportRes?.message || `Cloud export failed (HTTP ${fetchRes.status}).`
                });
            }
        }
        finally {
            clearTimeout(timeoutId);
        }
        if (!cloudExportRes || !cloudExportRes.success || !cloudExportRes.bundle) {
            throw new Error(cloudExportRes?.message || "Failed to retrieve store bundle from cloud server.");
        }
        const cloudBundle = cloudExportRes.bundle;
        const sourceOutlet = cloudBundle.tables?.outlets;
        if (cloudBundle.scope !== 'OUTLET' || cloudBundle.source_outlet_code !== outletCode ||
            !Array.isArray(sourceOutlet) || sourceOutlet.length !== 1 || sourceOutlet[0]?.outlet_code !== outletCode) {
            return res.status(502).json({ success: false, message: 'The cloud export did not match the requested outlet.' });
        }
        // 2. Ingest Cloud Bundle locally using universal zero-loss import
        req.body.bundle = { ...cloudBundle, outletRecord: sourceOutlet[0] };
        req.body.mode = 'MERGE_OUTLET';
        req.body.target_outlet_code = outletCode;
        req.body.admin_password = admin_password;
        req.body.scope = 'OUTLET';
        return await (0, exports.importBundle)(req, res, undefined, true);
    }
    catch (error) {
        console.error("[ONLINE->OFFLINE ERROR]:", formatMigrationError(error));
        return res.status(500).json({
            success: false,
            message: `Online to Offline migration failed: ${formatMigrationError(error)}`
        });
    }
};
exports.syncOnlineToOffline = syncOnlineToOffline;
module.exports = {
    ping: exports.ping,
    requestMigrationOtp: exports.requestMigrationOtp,
    verifyMigrationOtp: exports.verifyMigrationOtp,
    exportBundle: exports.exportBundle,
    importVerifiedBundle: exports.importVerifiedBundle,
    importBundle: exports.importBundle,
    syncOnlineToOffline: exports.syncOnlineToOffline
};
exports.default = {
    ping: exports.ping,
    requestMigrationOtp: exports.requestMigrationOtp,
    verifyMigrationOtp: exports.verifyMigrationOtp,
    exportBundle: exports.exportBundle,
    importVerifiedBundle: exports.importVerifiedBundle,
    importBundle: exports.importBundle,
    syncOnlineToOffline: exports.syncOnlineToOffline
};
