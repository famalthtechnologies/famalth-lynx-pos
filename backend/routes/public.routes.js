"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const express_1 = __importDefault(require("express"));
const clientPartner_routes_1 = __importDefault(require("./clientPartner.routes"));
const router = express_1.default.Router();
router.use('/client-partner', clientPartner_routes_1.default);
const ctrl = require('../controllers/public/propertyInfo.controller');
const { verifyOutletForRecovery, executeFullSystemRecovery, requestRecoveryOtp, verifyRecoveryOtp, verifyAndRecoverConfig, triggerAutoReinstall } = require('../controllers/public/recoveryController');
const outletCtrl = require('../controllers/public/outlet.controller');
const { checkSystemUpdate } = require('../controllers/public/updateController');
const { requestPasswordResetOtp, resetPasswordWithOtp, recoverUsername } = require('../modules/passwordRecoveryController');
const { requestSetupOtp, verifySetupOtp } = require('../modules/verificationController');
const { requestBackupKeyOtp, verifyBackupKeyOtp } = require('../controllers/public/backupKeyRecovery');
router.post('/outlet/check', outletCtrl.checkOutlet);
router.post('/outlet/heartbeat', outletCtrl.heartbeat);
router.post('/outlet', outletCtrl.createOutlet);
router.put('/outlet/module', outletCtrl.updateOutletModule);
router.post('/outlet/module', outletCtrl.updateOutletModule);
router.get('/property-info', ctrl.getPropertyInfo);
router.get('/outlets', async (req, res) => {
    try {
        const { getLinkedOutletIds } = require('../utils/outletScopeHelper');
        const sessionOutletId = req.user?.outlet_id || req.query?.outlet_id;
        const requestedCode = req.query?.outlet_code;
        // Security: Never expose other tenants' outlets publicly to unauthorized callers
        if (!sessionOutletId && !requestedCode) {
            return res.json({ success: true, data: [] });
        }
        let where = { is_active: true };
        if (requestedCode) {
            where.outlet_code = String(requestedCode).trim();
        }
        else if (sessionOutletId) {
            const linkedIds = await getLinkedOutletIds(req, sessionOutletId);
            if (linkedIds.length > 0) {
                const { Op } = require('sequelize');
                where.id = { [Op.in]: linkedIds };
            }
        }
        const outlets = await req.propertyDb.models.outlets.findAll({
            where,
            attributes: ['id', 'outlet_code', 'outlet_name', 'parent_outlet_id', 'is_master'],
            bypassOutletFilter: true
        });
        return res.json({ success: true, data: outlets });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
});
router.post('/recovery/verify-pin', verifyOutletForRecovery);
router.post('/recovery/execute', executeFullSystemRecovery);
router.post('/recovery/request-otp', requestRecoveryOtp);
router.post('/recovery/verify-otp', verifyRecoveryOtp);
router.post('/backup-key/request-otp', requestBackupKeyOtp);
router.post('/backup-key/verify-otp', verifyBackupKeyOtp);
router.post('/system/check-update', checkSystemUpdate);
router.post('/emergency-reset/recover-username', recoverUsername);
router.post('/emergency-reset/request-otp', requestPasswordResetOtp);
router.post('/emergency-reset/verify-and-reset', resetPasswordWithOtp);
const setupVerificationLimit = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: 'Too many setup verification requests. Try again later.' },
});
router.post('/setup/request-otp', setupVerificationLimit, requestSetupOtp);
router.post('/setup/verify-otp', setupVerificationLimit, verifySetupOtp);
router.post('/verify-and-download', verifyAndRecoverConfig);
router.post('/trigger-reinstall', triggerAutoReinstall);
// Expose public sales invoice PDF downloads for Meta's servers
const publicSalesCtrl = require('../controllers/public/publicSales.controller');
router.get('/sales/:id/pdf', publicSalesCtrl.getInvoicePdfPublic);
// Tax Groups & Component Master API Endpoints
const taxGroupCtrl = require('../controllers/settings/taxGroup.controller');
router.get('/settings/tax-groups', taxGroupCtrl.getTaxGroups);
router.post('/settings/tax-groups', taxGroupCtrl.createTaxGroup);
router.put('/settings/tax-groups/:id', taxGroupCtrl.updateTaxGroup);
// 1-Click Cloud Migration Gateway
const migrationCtrl = require('../controllers/public/migration.controller');
router.get('/migration/ping', migrationCtrl.ping);
router.post('/migration/ping', migrationCtrl.ping);
router.post('/migration/request-otp', migrationCtrl.requestMigrationOtp);
router.post('/migration/verify-otp', migrationCtrl.verifyMigrationOtp);
router.post('/migration/export-bundle', migrationCtrl.exportBundle);
router.post('/migration/import-bundle', migrationCtrl.importVerifiedBundle);
router.post('/migration/sync-online-to-offline', migrationCtrl.syncOnlineToOffline);
// Table QR Customer Self-Ordering Dining Endpoints
const diningCtrl = require('../controllers/restaurant/dining.controller');
router.get('/dining/tables', diningCtrl.getPublicDiningTables);
router.get('/dining/table-info', diningCtrl.getTableDiningInfo);
router.post('/dining/request-otp', diningCtrl.requestCustomerDiningOtp);
router.post('/dining/verify-otp', diningCtrl.verifyCustomerDiningOtp);
router.post('/dining/register-profile', diningCtrl.registerCustomerDiningProfile);
router.post('/dining/place-order', diningCtrl.placeCustomerDiningOrder);
router.post('/dining/pay-bill', diningCtrl.payCustomerDiningBill);
router.post('/dining/call-waiter', diningCtrl.callTableWaiter);
router.post('/dining/book-table', diningCtrl.bookTablePublic);
router.post('/dining/ai-assistant', diningCtrl.diningAiAssistant);
// Public Doctor Portal & Clinic Appointment System
const clinicCtrl = require('../controllers/clinic/clinic.controller');
router.get('/clinic/cities', clinicCtrl.getPublicDoctorCities);
router.get('/clinic/specialities', clinicCtrl.getPublicSpecialities);
router.get('/clinic/doctors', clinicCtrl.getPublicDoctors);
router.post('/clinic/request-email-otp', clinicCtrl.requestPatientEmailOtp);
router.post('/clinic/verify-email-otp', clinicCtrl.verifyPatientEmailOtp);
router.post(['/clinic/appointment', '/clinic/appointments'], clinicCtrl.bookAppointmentPublic);
router.get('/clinic/patient-history', clinicCtrl.getPatientHistoryPublic);
router.post('/clinic/cancel-appointment', clinicCtrl.cancelAppointmentPublic);
router.get('/clinic/operating-status', clinicCtrl.getClinicOperatingStatusPublic);
router.get(['/clinic/my-subscriptions', '/clinic/patient-subscriptions'], clinicCtrl.getPublicPatientSubscriptions);
// Customer UPI QR Landing Page
const { renderCustomerQrPage } = require('../controllers/public/customerQr.controller');
router.get('/customer-qr', renderCustomerQrPage);
// Google-style Unsubscribe Landing Page
const { renderUnsubscribePage } = require('../controllers/public/unsubscribe.controller');
router.get('/unsubscribe', renderUnsubscribePage);
module.exports = router;
exports.default = router;
