"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureMasterDatabaseSync = void 0;
exports.syncClientsJsonToMaster = syncClientsJsonToMaster;
exports.syncDatabaseOutletToMaster = syncDatabaseOutletToMaster;
const outletCountry_1 = require("./outletCountry");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const master_1 = __importDefault(require("../models/master"));
const { invalidateLicenseCache } = require('../controllers/public/licenseManager');
const { isCloudEnvironment } = require('./backupTracker');
let isSyncInProgress = false;
let lastMasterSyncTimestamp = 0;
const SYNC_THROTTLE_MS = 15 * 60 * 1000; // 15 minutes throttle
async function syncClientsJsonToMaster(db, force = false) {
    const now = Date.now();
    if (isSyncInProgress) {
        console.log('⚡ [MASTER_SYNC] Sync already in progress, skipping duplicate execution.');
        return;
    }
    if (!force && (now - lastMasterSyncTimestamp < SYNC_THROTTLE_MS)) {
        return;
    }
    isSyncInProgress = true;
    const rootDir = require('./runtimeDataRoot')();
    const candidateClientPaths = [
        path_1.default.join(rootDir, 'client.json'),
        path_1.default.join(rootDir, 'backend', 'client.json'),
        path_1.default.join(process.cwd(), 'client.json'),
        path_1.default.join(process.cwd(), 'backend', 'client.json'),
        'C:\\Retailpos\\client.json'
    ];
    const foundClientFile = candidateClientPaths.find(p => fs_1.default.existsSync(p));
    try {
        try {
            await db.query(`
        ALTER TABLE ticket_messages ADD COLUMN IF NOT EXISTS is_read_by_support BOOLEAN DEFAULT FALSE;
        ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS last_read_by_support_at TIMESTAMP WITH TIME ZONE;
      `);
        }
        catch (_) { }
        const { MasterTenant, MasterOutlet, MasterLicense, MasterRelationshipManager } = (0, master_1.default)(db);
        let defaultRm = null;
        try {
            defaultRm = await MasterRelationshipManager.findOne({ where: { is_active: true } });
        }
        catch (_) { }
        // ==========================================
        // 1. SYNC FROM CLIENT.JSON (IF PRESENT)
        // ==========================================
        if (foundClientFile) {
            try {
                const rawData = fs_1.default.readFileSync(foundClientFile, 'utf8');
                const clients = JSON.parse(rawData);
                if (Array.isArray(clients) && clients.length > 0) {
                    for (const item of clients) {
                        const clientCode = item.outlet_code || (item.client_id ? `CLIENT-${item.client_id.substring(0, 8)}` : null);
                        if (!clientCode)
                            continue;
                        const country = (0, outletCountry_1.normalizeOutletCountry)(item.country);
                        const [tenant] = await MasterTenant.findOrCreate({
                            where: { client_code: clientCode },
                            defaults: {
                                id: item.client_id || undefined,
                                client_code: clientCode,
                                legal_name: item.property_name || 'Retail Client',
                                trade_name: item.property_name || 'Retail Client',
                                contact_email: item.contact_email || '',
                                contact_phone: String(item.contact_phone || ''),
                                tax_identifier: item.tax_id || '',
                                status: item.status || 'ACTIVE',
                                pin_hash: item.pin || null,
                                rm_id: item.rm_id || null,
                                custom_metadata: {
                                    folderId: item.folderId || '',
                                    machine_id: item.machine_id || '',
                                    db_name: item.db_name || 'POSINVRETAIL',
                                    ...(country ? { country } : {}),
                                },
                            },
                        });
                        const tenantId = tenant?.id || tenant?.get?.('id') || item.client_id;
                        const outletCode = item.outlet_code || clientCode;
                        await MasterOutlet.findOrCreate({
                            where: { outlet_code: outletCode },
                            defaults: {
                                tenant_id: tenantId,
                                outlet_code: outletCode,
                                outlet_name: item.property_name || 'Main Outlet',
                                outlet_type: 'RETAIL',
                                country,
                                hardware_machine_id: item.machine_id || '',
                                is_active: item.status === 'ACTIVE',
                                is_kill_switched: item.status === 'SUSPENDED' || item.status === 'DEACTIVATED',
                                last_ping_at: new Date(),
                            },
                        });
                        const licenseKey = `LIC-${outletCode}-${Date.now().toString(36).toUpperCase()}`;
                        const validTill = item.expiry_date && !isNaN(new Date(item.expiry_date).getTime())
                            ? new Date(item.expiry_date)
                            : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
                        const isCloud = isCloudEnvironment();
                        const existingLicense = await MasterLicense.findOne({ where: { tenant_id: tenantId } });
                        if (!existingLicense) {
                            const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
                            await MasterLicense.create({
                                tenant_id: tenantId,
                                license_key: licenseKey,
                                tier_name: isCloud ? 'CLOUD_PENDING_ACTIVATION' : 'ENTERPRISE_UNLIMITED',
                                max_outlets: 10,
                                max_terminals: 20,
                                valid_from: isCloud ? yesterday : new Date(),
                                valid_till: isCloud ? yesterday : validTill,
                                warning_zone_days: isCloud ? 0 : 15,
                                grace_period_days: isCloud ? 0 : 15,
                                subscription_amount: 4999.00,
                                tax_percentage: 18.00,
                                payment_status: isCloud ? 'UNPAID' : 'PAID',
                                is_perpetual: false,
                                status: isCloud ? 'EXPIRED' : 'ACTIVE',
                            });
                        }
                    }
                    // If client.json is missing in rootDir, create it to prevent future misses
                    const targetRootClient = path_1.default.join(rootDir, 'client.json');
                    if (!fs_1.default.existsSync(targetRootClient)) {
                        try {
                            fs_1.default.writeFileSync(targetRootClient, rawData, 'utf8');
                        }
                        catch (_) { }
                    }
                }
            }
            catch (clientErr) {
                console.warn('⚠️ [MASTER_SYNC] Notice reading client.json:', clientErr.message);
            }
        }
        // ==========================================
        // 2. SYNC FROM DATABASE OUTLETS TABLE
        // ==========================================
        try {
            let dbOutlets = [];
            if (db.models && db.models.outlets) {
                dbOutlets = await db.models.outlets.findAll({ bypassOutletFilter: true });
            }
            else {
                const [rows] = await db.query('SELECT * FROM outlets');
                dbOutlets = rows || [];
            }
            for (const outlet of dbOutlets) {
                await syncDatabaseOutletToMaster({ MasterTenant, MasterOutlet, MasterLicense }, outlet);
            }
            console.log(`✅ [MASTER_SYNC] Verified/synced ${dbOutlets.length} database outlets into Master Enterprise Control Plane.`);
        }
        catch (dbErr) {
            console.warn('⚠️ [MASTER_SYNC] Notice syncing database outlets:', dbErr.message);
        }
        lastMasterSyncTimestamp = Date.now();
    }
    catch (err) {
        console.warn('⚠️ syncClientsJsonToMaster global notice:', err.message);
    }
    finally {
        isSyncInProgress = false;
    }
}
async function syncDatabaseOutletToMaster({ MasterTenant, MasterOutlet, MasterLicense }, o) {
    const rawOutlet = o.toJSON ? o.toJSON() : o;
    const code = rawOutlet.outlet_code;
    if (!code)
        return;
    const country = (0, outletCountry_1.normalizeOutletCountry)(rawOutlet.country);
    let masterOutlet = await MasterOutlet.findOne({
        where: { outlet_code: code },
        include: [{ model: MasterTenant, as: 'tenant' }]
    });
    let tenant = masterOutlet?.tenant;
    if (!tenant) {
        tenant = await MasterTenant.findOne({ where: { client_code: code } });
        if (!tenant) {
            tenant = await MasterTenant.create({
                client_code: code,
                legal_name: rawOutlet.outlet_name || `Store ${code}`,
                trade_name: rawOutlet.outlet_name || `Store ${code}`,
                contact_email: rawOutlet.contact_email || '',
                contact_phone: String(rawOutlet.contact_phone || ''),
                tax_identifier: rawOutlet.tax_id || '',
                status: rawOutlet.is_active ? 'ACTIVE' : 'SUSPENDED',
                pin_hash: rawOutlet.recovery_pin_hash || null,
                rm_id: null,
                custom_metadata: {
                    registered_via: 'LOCAL_DATABASE_SYNC',
                    ...(country ? { country } : {}),
                    synced_at: new Date().toISOString()
                }
            });
        }
    }
    const registeredEmail = rawOutlet.contact_email?.trim();
    const savedEmail = (tenant.contact_email || '').trim().toLowerCase();
    if (tenant.client_code === code && registeredEmail &&
        !registeredEmail.toLowerCase().endsWith('.local') &&
        (!savedEmail || savedEmail.endsWith('.local') || savedEmail === 'admin@client.com')) {
        await tenant.update({ contact_email: registeredEmail });
    }
    if (country && !tenant.custom_metadata?.country) {
        await tenant.update({ custom_metadata: { ...tenant.custom_metadata, country } });
    }
    const tenantId = tenant?.id || tenant?.get?.('id');
    if (!masterOutlet) {
        masterOutlet = await MasterOutlet.create({
            tenant_id: tenantId,
            outlet_code: code,
            outlet_name: rawOutlet.outlet_name || `${rawOutlet.outlet_code} Main`,
            outlet_type: rawOutlet.outlet_type || 'RETAIL',
            country,
            is_active: rawOutlet.is_active !== false,
            is_kill_switched: false,
            last_ping_at: new Date()
        });
    }
    if (country && masterOutlet.country !== country) {
        await masterOutlet.update({ country });
    }
    const isCloud = isCloudEnvironment();
    const activeLic = await MasterLicense.findOne({ where: { tenant_id: tenantId } });
    if (!activeLic) {
        const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
        await MasterLicense.create({
            tenant_id: tenantId,
            license_key: `LIC-${code}-${Date.now().toString(36).toUpperCase()}`,
            tier_name: isCloud ? 'CLOUD_PENDING_ACTIVATION' : 'ENTERPRISE_UNLIMITED',
            max_outlets: 10,
            max_terminals: 20,
            valid_from: isCloud ? yesterday : new Date(),
            valid_till: isCloud ? yesterday : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            warning_zone_days: isCloud ? 0 : 15,
            grace_period_days: isCloud ? 0 : 15,
            subscription_amount: 4999.00,
            tax_percentage: 18.00,
            payment_status: isCloud ? 'UNPAID' : 'PAID',
            is_perpetual: false,
            status: isCloud ? 'EXPIRED' : 'ACTIVE'
        });
    }
    try {
        invalidateLicenseCache(code);
    }
    catch (_) { }
}
exports.ensureMasterDatabaseSync = syncClientsJsonToMaster;
exports.default = {
    syncClientsJsonToMaster,
    ensureMasterDatabaseSync: exports.ensureMasterDatabaseSync
};
