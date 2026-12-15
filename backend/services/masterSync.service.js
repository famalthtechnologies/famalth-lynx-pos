"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureMasterDatabaseSync = exports.syncSingleOutletToMaster = exports.RegistrationReferralUnavailable = exports.registrationLicenseTier = void 0;
exports.findReferralReseller = findReferralReseller;
exports.redeemClientInvite = redeemClientInvite;
exports.provisionRegistrationLicense = provisionRegistrationLicense;
const crypto_1 = require("crypto");
const sequelize_1 = require("sequelize");
const outletCountry_1 = require("../utils/outletCountry");
const masterSync_1 = require("../utils/masterSync");
Object.defineProperty(exports, "ensureMasterDatabaseSync", { enumerable: true, get: function () { return masterSync_1.ensureMasterDatabaseSync; } });
const master_1 = __importDefault(require("../models/master"));
exports.registrationLicenseTier = 'REGISTRATION';
const { isCloudEnvironment } = require('../utils/backupTracker');
async function findReferralReseller(db, code, transaction) {
    const [reseller] = await db.query(`
        SELECT id FROM master_resellers WHERE reseller_code = :code AND is_active
          AND kyc_status = 'APPROVED' AND fraud_strikes BETWEEN 0 AND 2 FOR UPDATE`, { replacements: { code }, transaction, type: sequelize_1.QueryTypes.SELECT });
    return reseller?.id ?? null;
}
async function redeemClientInvite(db, email, token, transaction) {
    const digest = (0, crypto_1.createHash)('sha256').update(token).digest('hex');
    const [invite] = await db.query(`
        UPDATE master_partner_client_invites i SET consumed_at = now()
        FROM master_resellers r
        WHERE i.token_digest = :digest AND i.owner_email = :email AND i.consumed_at IS NULL AND i.expires_at > now()
          AND r.id = i.reseller_id AND r.is_active AND r.kyc_status = 'APPROVED' AND r.fraud_strikes BETWEEN 0 AND 2
        RETURNING i.reseller_id`, { replacements: { digest, email: email.trim().toLowerCase() }, transaction, type: sequelize_1.QueryTypes.SELECT });
    return invite?.reseller_id ?? null;
}
class RegistrationReferralUnavailable extends Error {
}
exports.RegistrationReferralUnavailable = RegistrationReferralUnavailable;
async function provisionRegistrationLicense(db, outlet, transaction, referralCode = "", inviteToken = "") {
    const { MasterTenant, MasterOutlet, MasterLicense } = (0, master_1.default)(db);
    const code = outlet.outlet_code;
    const country = (0, outletCountry_1.normalizeOutletCountry)(outlet.country);
    const resellerId = inviteToken ? await redeemClientInvite(db, outlet.contact_email, inviteToken, transaction)
        : referralCode ? await findReferralReseller(db, referralCode, transaction) : null;
    if ((referralCode || inviteToken) && !resellerId)
        throw new RegistrationReferralUnavailable('This partner referral or activation code is unavailable.');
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
    if ((referralCode || inviteToken) && !created)
        throw new RegistrationReferralUnavailable('Referral codes apply only to new clients.');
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
        tax_percentage: country === 'India' ? 18 : 0,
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
