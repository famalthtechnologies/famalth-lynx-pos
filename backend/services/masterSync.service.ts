import { createHash } from 'crypto';
import { QueryTypes, Transaction } from 'sequelize';
import { normalizeOutletCountry } from '../utils/outletCountry';
import { syncDatabaseOutletToMaster, ensureMasterDatabaseSync } from '../utils/masterSync';
import initMasterModels from '../models/master';

export const registrationLicenseTier = 'REGISTRATION';
const { isCloudEnvironment } = require('../utils/backupTracker');

export async function findReferralReseller(db: any, code: string, transaction: Transaction): Promise<string | null> {
    const [reseller] = await db.query(`
        SELECT id FROM master_resellers WHERE reseller_code = :code AND is_active
          AND kyc_status = 'APPROVED' AND fraud_strikes BETWEEN 0 AND 2 FOR UPDATE`,
        { replacements: { code }, transaction, type: QueryTypes.SELECT });
    return reseller?.id ?? null;
}

export async function redeemClientInvite(db: any, email: string, token: string, transaction: Transaction): Promise<string | null> {
    const digest = createHash('sha256').update(token).digest('hex');
    const [invite] = await db.query(`
        UPDATE master_partner_client_invites i SET consumed_at = now()
        FROM master_resellers r
        WHERE i.token_digest = :digest AND i.owner_email = :email AND i.consumed_at IS NULL AND i.expires_at > now()
          AND r.id = i.reseller_id AND r.is_active AND r.kyc_status = 'APPROVED' AND r.fraud_strikes BETWEEN 0 AND 2
        RETURNING i.reseller_id`,
        { replacements: { digest, email: email.trim().toLowerCase() }, transaction, type: QueryTypes.SELECT });
    return invite?.reseller_id ?? null;
}

export class RegistrationReferralUnavailable extends Error {}

export async function provisionRegistrationLicense(db: any, outlet: any, transaction: any, referralCode = "", inviteToken = "") {
    const { MasterTenant, MasterOutlet, MasterLicense } = initMasterModels(db);
    const code = outlet.outlet_code;
    const country = normalizeOutletCountry(outlet.country);
    const resellerId = inviteToken ? await redeemClientInvite(db, outlet.contact_email, inviteToken, transaction)
        : referralCode ? await findReferralReseller(db, referralCode, transaction) : null;
    if ((referralCode || inviteToken) && !resellerId) throw new RegistrationReferralUnavailable('This partner referral or activation code is unavailable.');
    const [tenant, created] = await MasterTenant.findOrCreate({
        where: { client_code: code },
        defaults: {
            client_code: code, legal_name: outlet.outlet_name,
            contact_email: outlet.contact_email || '',
            contact_phone: String(outlet.contact_phone || ''), tax_identifier: outlet.tax_id || '',
            status: 'ACTIVE', pin_hash: outlet.recovery_pin_hash,
            ...(resellerId ? { reseller_id: resellerId } : {}),
            ...(country ? { custom_metadata: { country } } : {}),
        },
        transaction,
    });
    if ((referralCode || inviteToken) && !created) throw new RegistrationReferralUnavailable('Referral codes apply only to new clients.');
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
        tax_percentage: country === 'India' ? 18 : 0,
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
