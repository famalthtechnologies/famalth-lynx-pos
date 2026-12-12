import { normalizeOutletCountry } from '../utils/outletCountry';
import { syncDatabaseOutletToMaster, ensureMasterDatabaseSync } from '../utils/masterSync';
import initMasterModels from '../models/master';

export const registrationLicenseTier = 'REGISTRATION';
const { isCloudEnvironment } = require('../utils/backupTracker');

export async function provisionRegistrationLicense(db: any, outlet: any, transaction: any) {
    const { MasterTenant, MasterOutlet, MasterLicense } = initMasterModels(db);
    const code = outlet.outlet_code;
    const country = normalizeOutletCountry(outlet.country);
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
    if (existing) return existing.valid_till;

    const validFrom = new Date();
    const isCloud = process.env.FAMALTH_SERVER_LAUNCHER !== 'true' && isCloudEnvironment();
    const days = isCloud ? 30 : 365;
    const validTill = new Date(validFrom.getTime() + days * 86_400_000);
    const license = await MasterLicense.create({
        tenant_id: masterOutlet.tenant_id, license_key: `LIC-REGISTRATION-${masterOutlet.tenant_id}`,
        tier_name: registrationLicenseTier, valid_from: validFrom, valid_till: validTill,
        max_outlets: 10, max_terminals: 20, warning_zone_days: 7, grace_period_days: 0,
        payment_status: 'UNPAID', status: 'ACTIVE',
    }, { transaction });
    return license.valid_till;
}

export const syncSingleOutletToMaster = async (db: any, outlet: any) => {
    return syncDatabaseOutletToMaster(initMasterModels(db), outlet);
};

export { ensureMasterDatabaseSync };

export default {
    syncSingleOutletToMaster,
    ensureMasterDatabaseSync
};
