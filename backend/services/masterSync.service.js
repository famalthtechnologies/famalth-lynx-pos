"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureMasterDatabaseSync = exports.syncSingleOutletToMaster = exports.registrationLicenseTier = void 0;
exports.provisionRegistrationLicense = provisionRegistrationLicense;
const outletCountry_1 = require("../utils/outletCountry");
const masterSync_1 = require("../utils/masterSync");
Object.defineProperty(exports, "ensureMasterDatabaseSync", { enumerable: true, get: function () { return masterSync_1.ensureMasterDatabaseSync; } });
const master_1 = __importDefault(require("../models/master"));
exports.registrationLicenseTier = 'REGISTRATION';
const { isCloudEnvironment } = require('../utils/backupTracker');
async function provisionRegistrationLicense(db, outlet, transaction) {
    const { MasterTenant, MasterOutlet, MasterLicense } = (0, master_1.default)(db);
    const code = outlet.outlet_code;
    const country = (0, outletCountry_1.normalizeOutletCountry)(outlet.country);
    const [tenant] = await MasterTenant.findOrCreate({
        where: { client_code: code },
        defaults: {
            client_code: code, legal_name: outlet.outlet_name,
            contact_email: outlet.contact_email || `admin_${code.toLowerCase()}@retailpos.local`,
            contact_phone: String(outlet.contact_phone || ''), tax_identifier: outlet.tax_id || '',
            status: 'ACTIVE', pin_hash: outlet.recovery_pin_hash,
            ...(country ? { custom_metadata: { country } } : {}),
        },
        transaction,
    });
    const [masterOutlet] = await MasterOutlet.findOrCreate({
        where: { outlet_code: code },
        defaults: {
            tenant_id: tenant.id, outlet_code: code, outlet_name: outlet.outlet_name,
            outlet_type: outlet.outlet_type, country, is_active: true, is_kill_switched: false,
        },
        transaction,
    });
    const existing = await MasterLicense.findOne({ where: { tenant_id: masterOutlet.tenant_id }, transaction });
    if (existing)
        return existing.valid_till;
    const validFrom = new Date();
    const isCloud = process.env.FAMALTH_SERVER_LAUNCHER !== 'true' && isCloudEnvironment();
    const days = isCloud ? 30 : 365;
    const validTill = new Date(validFrom.getTime() + days * 86_400_000);
    const license = await MasterLicense.create({
        tenant_id: masterOutlet.tenant_id, license_key: `LIC-REGISTRATION-${masterOutlet.tenant_id}`,
        tier_name: exports.registrationLicenseTier, valid_from: validFrom, valid_till: validTill,
        max_outlets: 10, max_terminals: 20, warning_zone_days: 7, grace_period_days: 0,
        payment_status: 'UNPAID', status: 'ACTIVE',
    }, { transaction });
    return license.valid_till;
}
const syncSingleOutletToMaster = async (db, outlet) => {
    return (0, masterSync_1.syncDatabaseOutletToMaster)((0, master_1.default)(db), outlet);
};
exports.syncSingleOutletToMaster = syncSingleOutletToMaster;
exports.default = {
    syncSingleOutletToMaster: exports.syncSingleOutletToMaster,
    ensureMasterDatabaseSync: masterSync_1.ensureMasterDatabaseSync
};
