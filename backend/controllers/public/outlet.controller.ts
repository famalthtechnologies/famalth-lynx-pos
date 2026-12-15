import { clearVerifiedSetupEmail, hasVerifiedSetupEmail } from '../../modules/verificationController';
import { normalizeOutletCountry } from '../../utils/outletCountry';
import { getSyncState } from '../../utils/syncTracker';
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const loadConfig = require("../../utils/decryptConfig");
const { resolveBusinessModule } = require('../../utils/moduleHelper');
const { initClient } = require("../../modules/clientSetup");
const { provisionRegistrationLicense, RegistrationReferralUnavailable } = require('../../services/masterSync.service');
const { verifyLicenseOnline, invalidateLicenseCache } = require('./licenseManager');
const propertyDb = require('../../db/propertyDb').default || require('../../db/propertyDb');
const initMasterModels = require('../../models/master').default || require('../../models/master');
const fs = require("fs");
const path = require("path");
const rootDir = require('../../utils/runtimeDataRoot')();

exports.internalCheckOutlet = async (outlet_code, propertyDb) => {

    const sysConfigPath = path.join(rootDir, 'sysConfig.enc');
    const configPath = path.join(rootDir, 'config.enc');

    if (!process.env.DATABASE_URL && !process.env.DB_HOST) {
        if (!fs.existsSync(sysConfigPath) || !fs.existsSync(configPath)) {
            return {
                success: false,
                message: "System files corrupted. Please reinstall the software."
            };
        }
    }

    if (!outlet_code) {
        return { success: false, message: "Outlet code is required" };
    }

    const outlet = await propertyDb.models.outlets.findOne({
        where: { outlet_code: outlet_code, is_active: true }
    });

    if (!outlet) {
        return { success: false, exists: false, message: "Outlet not found" };
    }

    const config = loadConfig();

    await initClient(config, outlet);

    return { success: true, exists: true };
};


exports.checkOutlet = async (req, res) => {
    try {
        const { outlet_code } = req.body;

        if (!outlet_code) {
            return res.status(400).json({
                success: false,
                message: "Outlet code is required"
            });
        }

        const outlet = await req.propertyDb.models.outlets.findOne({
            where: { outlet_code: outlet_code, is_active: true }
        });

        if (!outlet) {
            return res.json({
                success: true,
                exists: false,
                data: { outlet_id: 0 }
            });
        }

        const safeOutlet = outlet.toJSON();
        delete safeOutlet.recovery_pin_hash;

        res.json({
            success: true,
            exists: true,
            data: safeOutlet
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

function generateEnterprisePassword() {
    const uppers = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lowers = 'abcdefghijkmnpqrstuvwxyz';
    const numbers = '23456789';
    const symbols = '!@#$%&*';
    const all = uppers + lowers + numbers + symbols;

    const bytes = crypto.randomBytes(12);
    let pass = '';
    pass += uppers[bytes[0] % uppers.length];
    pass += lowers[bytes[1] % lowers.length];
    pass += numbers[bytes[2] % numbers.length];
    pass += symbols[bytes[3] % symbols.length];

    for (let i = 4; i < 12; i++) {
        pass += all[bytes[i] % all.length];
    }

    return pass.split('').sort(() => 0.5 - Math.random()).join('');
}

exports.createOutlet = async (req, res) => {
    try {
        const {
            outlet_code,
            outlet_name,
            outlet_type,
            business_module = 'ALL',
            contact_email,
            contact_phone,
            recovery_pin,
            tax_id,
            country: countryInput
        } = req.body;


        if (!outlet_code || !outlet_name) {
            return res.status(400).json({
                success: false,
                message: "Outlet code and name are required"
            });
        }


        const country = normalizeOutletCountry(countryInput);
        if (countryInput != null && (typeof countryInput !== 'string' || countryInput.trim() !== '') && !country) {
            return res.status(400).json({ success: false, message: 'Enter a valid outlet country.' });
        }

        if (!recovery_pin || recovery_pin.toString().length < 4) {
            return res.status(400).json({
                success: false,
                message: "A recovery PIN (minimum 4 characters) is required for secure account recovery."
            });
        }

        const referralCode = typeof req.body.referral_code === 'string' ? req.body.referral_code.trim().toUpperCase() : '';
        if (req.body.referral_code != null && typeof req.body.referral_code !== 'string' ||
            referralCode && !/^[A-Z0-9-]{1,50}$/.test(referralCode)) {
            return res.status(400).json({ success: false, message: 'Enter a valid partner referral code.' });
        }
        const inviteToken = typeof req.body.partner_activation_code === 'string'
            ? req.body.partner_activation_code.trim().toLowerCase() : '';
        if (req.body.partner_activation_code != null && typeof req.body.partner_activation_code !== 'string' ||
            inviteToken && (!/^[a-f0-9]{64}$/.test(inviteToken) || referralCode)) {
            return res.status(400).json({ success: false, message: 'Enter one valid partner referral or activation code.' });
        }
        if ((referralCode || inviteToken) && !hasVerifiedSetupEmail(contact_email, req.body.setup_token)) {
            return res.status(403).json({ success: false, message: 'Verify the outlet owner email before using a partner referral code.' });
        }

        const exists = await req.propertyDb.models.outlets.findOne({
            where: { outlet_code }
        });

        if (exists) {
            return res.status(400).json({
                success: false,
                message: "Outlet code already exists in the system."
            });
        }


        const pinHash = await bcrypt.hash(recovery_pin.toString(), 10);
        const resolvedModule = resolveBusinessModule(business_module, outlet_type);

        const { Op } = require('sequelize');
        const adminUsername = (req.body.admin_username || `admin_${outlet_code}`).toString().trim();
        const existingGlobalUser = await req.propertyDb.models.users.findOne({
            where: { username: { [Op.iLike]: adminUsername } }
        });
        if (existingGlobalUser) {
            return res.status(400).json({
                success: false,
                message: `Username '${adminUsername}' is already taken in our system. Please choose a unique username.`
            });
        }

        const adminPassword = String(req.body.admin_password || generateEnterprisePassword());
        const hash = await bcrypt.hash(adminPassword, 10);
        const { outlet, expiryDate } = await req.propertyDb.transaction(async (transaction) => {
            const outlet = await req.propertyDb.models.outlets.create({
                outlet_code,
                outlet_name,
                country,
                outlet_type: outlet_type || 'RETAIL',
                business_module: resolvedModule,
                contact_email,
                contact_phone,
                parent_outlet_id: req.body.parent_outlet_id || null,
                is_master: req.body.is_master || false,
                outlet_role: req.body.outlet_role || (req.body.is_master ? 'MASTER' : 'BRANCH'),
                recovery_pin_hash: pinHash,
                tax_id: tax_id || 'TAX_DEFAULT',
                is_active: true
            }, { transaction });
            await req.propertyDb.models.users.create({
                outlet_id: outlet.id,
                username: adminUsername,
                full_name: 'System Admin',
                role: 'ADMIN',
                password_hash: hash,
                contact_email,
                mobile: contact_phone,
                show_in_quick_login: false,
                is_active: true
            }, { transaction });
            const expiryDate = await provisionRegistrationLicense(req.propertyDb, outlet, transaction, referralCode, inviteToken);
            return { outlet, expiryDate };
        });
        if (referralCode || inviteToken) clearVerifiedSetupEmail(contact_email, req.body.setup_token);
        invalidateLicenseCache(outlet.outlet_code);
        const adminCredentials = { username: adminUsername, password: adminPassword };

        if (req.propertyDb.models.property_info) {
            await req.propertyDb.models.property_info.findOrCreate({
                where: { outlet_id: outlet.id },
                defaults: {
                    outlet_id: outlet.id,
                    property_name: outlet_name,
                    legal_name: outlet_name,
                    mobile: contact_phone || '',
                    email: contact_email || '',
                    gst_no: tax_id || '',
                    business_type: outlet_type || 'RETAIL',
                    is_active: true
                }
            }).catch(() => null);
        }

        if (contact_email) {
            try {
                const { sendOutletRegistrationEmail } = require('../../modules/emailService');
                await sendOutletRegistrationEmail(
                    contact_email, outlet_code, outlet_name, adminUsername, adminPassword, recovery_pin
                );
            } catch (emailErr: any) {
                console.warn('[OUTLET REGISTRATION] Could not send credentials email:', emailErr.message);
            }
        }

        // Automatically allocate 15 GB baseline Famalth Lynx Cloud & Offline Storage quota and isolated directories
        try {
            const rawStorage = require('../../services/storageQuota.service');
            const StorageQuotaService = rawStorage.default || rawStorage;
            await StorageQuotaService.getOrCreateQuota(req.propertyDb, outlet.id, outlet.outlet_code);
            console.log(`[STORAGE PROVISIONING] Auto-allocated 15 GB Famalth Lynx Storage and isolated directories for outlet [${outlet.outlet_code}]`);
        } catch (storageErr: any) {
            console.warn('[STORAGE PROVISIONING WARNING] Quota provisioning non-fatal error:', storageErr.message);
        }

        const config = loadConfig();
        await initClient(config, outlet, expiryDate);

        res.json({
            success: true,
            message: "Outlet configured successfully. Credentials sent to registered email.",
            admin_username: adminCredentials ? adminCredentials.username : `admin_${outlet_code}`,
            admin_password: adminCredentials ? adminCredentials.password : '',
            data: {
                license_valid_till: expiryDate,
                outlet_id: outlet.id,
                outlet_code: outlet.outlet_code,
                country,
                sheet_synced: getSyncState(outlet.outlet_code).sheet_synced === true,
                admin_credentials: adminCredentials,
                admin_username: adminCredentials ? adminCredentials.username : `admin_${outlet_code}`,
                admin_password: adminCredentials ? adminCredentials.password : ''
            }
        });

    } catch (err) {
        if (err instanceof RegistrationReferralUnavailable) {
            return res.status(422).json({ success: false, message: err.message });
        }
        res.status(500).json({
            success: false,
            message: err.message
        });
    }
};

exports.createAdmin = async (req, res) => {
    try {
        const { outlet_code, username, password, full_name } = req.body;

        if (!outlet_code || !username || !password) {
            return res.status(400).json({
                success: false,
                message: 'Outlet code, username, and password are required'
            });
        }

        const outlet = await req.propertyDb.models.outlets.findOne({
            where: { outlet_code: outlet_code, is_active: true }
        });

        if (!outlet) {
            return res.status(400).json({
                success: false,
                message: 'Invalid or inactive outlet code'
            });
        }

        const userCount = await req.propertyDb.models.users.count({
            where: { outlet_id: outlet.id }
        });

        if (userCount > 0) {
            return res.status(400).json({
                success: false,
                message: 'Admin already exists for this outlet'
            });
        }

        const { Op } = require('sequelize');
        const cleanUsername = username.toString().trim();
        const existingGlobalUser = await req.propertyDb.models.users.findOne({
            where: { username: { [Op.iLike]: cleanUsername } }
        });
        if (existingGlobalUser) {
            return res.status(400).json({
                success: false,
                message: `Username '${cleanUsername}' is already taken in our system. Please choose a unique username.`
            });
        }

        const hash = await bcrypt.hash(password, 10);

        await req.propertyDb.models.users.create({
            outlet_id: outlet.id,
            username: cleanUsername,
            full_name: full_name || 'System Admin',
            role: 'ADMIN',
            password_hash: hash,
            show_in_quick_login: false,
            is_active: true
        });

        res.json({
            success: true,
            message: 'Admin user created successfully'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

exports.updateOutletModule = async (req, res) => {
    try {
        const { business_module, outlet_id, outlet_code } = req.body;

        if (!business_module) {
            return res.status(400).json({
                success: false,
                message: 'business_module is required'
            });
        }

        let outlet = null;
        if (req.user?.outlet_id) {
            outlet = await req.propertyDb.models.outlets.findByPk(req.user.outlet_id);
        } else if (outlet_id) {
            outlet = await req.propertyDb.models.outlets.findByPk(outlet_id);
        } else if (outlet_code) {
            outlet = await req.propertyDb.models.outlets.findOne({ where: { outlet_code } });
        }

        if (!outlet) {
            outlet = await req.propertyDb.models.outlets.findOne({ where: { is_active: true } });
        }

        if (!outlet) {
            return res.status(404).json({
                success: false,
                message: 'No active outlet found'
            });
        }

        const resolved = resolveBusinessModule(business_module, outlet.outlet_type);
        if (!resolved) {
            return res.status(400).json({
                success: false,
                message: 'Invalid business_module value. Allowed: INVENTORY, RETAIL, RESTAURANT, CLINIC, HRMS, ACCOUNTING, ALL (single or comma-separated)'
            });
        }

        await outlet.update({ business_module: resolved });

        if (req.propertyDb.models.property_info) {
            try {
                await req.propertyDb.models.property_info.update(
                    { outlet_module: resolved, business_module: resolved },
                    { where: { outlet_id: outlet.id } }
                );
            } catch (_) {}
        }

        res.json({
            success: true,
            message: 'Business module updated successfully',
            business_module: outlet.business_module
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

exports.heartbeat = async (req: any, res: any) => {
    try {
        const { outlet_code, hardware_machine_id, storage_bytes, client_version } = req.body;
        if (!outlet_code) {
            return res.status(400).json({ success: false, message: 'outlet_code is required' });
        }

        const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket?.remoteAddress || req.ip || '';

        // 1. Real-time online license check against master database
        const licenseData = await verifyLicenseOnline(outlet_code);

        // 2. Update MasterOutlet ping time, IP & hardware machine ID in master database
        try {
            const { MasterOutlet, MasterTenant } = initMasterModels(propertyDb);
            const outlet = await MasterOutlet.findOne({
                where: { outlet_code },
                include: [{ model: MasterTenant, as: 'tenant' }]
            });

            if (outlet) {
                const updateData: any = {
                    last_ping_at: new Date(),
                };
                if (hardware_machine_id) updateData.hardware_machine_id = hardware_machine_id;
                if (ip) updateData.ip_address = ip;

                await outlet.update(updateData);

                // Update tenant metadata if storage bytes sent
                if (outlet.tenant) {
                    const tenant = outlet.tenant;
                    const meta = (tenant as any).custom_metadata || {};
                    if (storage_bytes !== undefined && storage_bytes !== null) {
                        meta.storage_used_bytes = Number(storage_bytes) || 0;
                    }
                    meta.last_heartbeat_at = new Date().toISOString();
                    if (client_version) meta.client_version = client_version;
                    (tenant as any).custom_metadata = meta;
                    await tenant.save();
                }
            }
        } catch (dbErr: any) {
            console.warn('[HEARTBEAT] Master DB telemetry update non-fatal error:', dbErr.message);
        }

        return res.json({
            success: true,
            license_status: licenseData.license_status,
            days_remaining: licenseData.days_remaining,
            valid_till: licenseData.valid_till,
            message: licenseData.message
        });
    } catch (error: any) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

exports.startupSystem = async (outletCode) => {
    try {
        const licenseData = await verifyLicenseOnline(outletCode);

        if (licenseData.license_status === 'EXPIRED') {
            return false;
        }

        return true;
    } catch (err) {
        if (err.message === "OFFLINE") {
            return true;
        }
        return false;
    }
};

module.exports = exports;
export default exports;