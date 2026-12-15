"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const billingMode_1 = require("../services/billingMode");
const propertyDb_1 = __importDefault(require("../db/propertyDb"));
const sequelize_1 = require("sequelize");
const express_1 = __importDefault(require("express"));
const partnerClaims_routes_1 = __importDefault(require("./partnerClaims.routes"));
const partnerOnboarding_routes_1 = __importDefault(require("./partnerOnboarding.routes"));
const controlPlane_controller_1 = __importDefault(require("../controllers/control_plane/controlPlane.controller"));
const supportConsole_controller_1 = __importDefault(require("../controllers/control_plane/supportConsole.controller"));
const staffManagement_controller_1 = __importDefault(require("../controllers/control_plane/staffManagement.controller"));
const maintenance_controller_1 = __importDefault(require("../controllers/system/maintenance.controller"));
const controlPlaneAuth_middleware_1 = require("../middlewares/controlPlaneAuth.middleware");
const router = express_1.default.Router();
router.use('/partner-claims', partnerClaims_routes_1.default);
router.use('/partner-onboarding', partnerOnboarding_routes_1.default);
/* ==========================================================================
   AUTHENTICATION & IAM (Exclusively for Developers, Resellers, and Master Admins)
   ========================================================================== */
// 0. First-Time Installation & Setup Bootstrap (Air-Gapped Setup)
router.get('/auth/setup-status', staffManagement_controller_1.default.getSetupStatus);
router.post('/auth/request-owner-setup-otp', staffManagement_controller_1.default.requestOwnerSetupOtp);
router.post('/auth/initialize-master', staffManagement_controller_1.default.initializeMasterOwner);
// 1. Separate Login for Master Control Plane (Non-client)
router.post('/auth/login', staffManagement_controller_1.default.login);
router.post('/auth/verify-login-otp', staffManagement_controller_1.default.verifyLoginOtp);
router.post('/auth/resend-login-otp', staffManagement_controller_1.default.resendLoginOtp);
// Password recovery & Reset (OTP / Email)
router.post('/auth/recover-username', staffManagement_controller_1.default.recoverUsername);
router.post('/auth/forgot-password/request-otp', staffManagement_controller_1.default.requestPasswordResetOtp);
router.post('/auth/forgot-password/verify-and-reset', staffManagement_controller_1.default.verifyAndResetPassword);
router.post('/auth/change-password', controlPlaneAuth_middleware_1.requireControlPlaneAuth, staffManagement_controller_1.default.changePassword);
router.post('/staff/:id/reset-password', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), staffManagement_controller_1.default.adminResetStaffPassword);
// 2. Current Staff Profile
router.get('/auth/me', controlPlaneAuth_middleware_1.requireControlPlaneAuth, staffManagement_controller_1.default.getProfile);
// 3. Master Staff & Operator IAM Management
router.get('/staff', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN', 'DEVELOPER']), staffManagement_controller_1.default.listStaff);
router.post('/staff', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), staffManagement_controller_1.default.createStaff);
router.put('/staff/:id', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), staffManagement_controller_1.default.updateStaffRole);
router.patch('/staff/:id/status', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), staffManagement_controller_1.default.toggleStaffStatus);
/* ==========================================================================
   FLEET & TENANT CONTROL ROUTES (Owner, Reseller, Developer)
   ========================================================================== */
// 1. Executive Fleet Overview
router.get('/fleet/overview', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.getFleetOverview);
// 2. Tenants / Clients
router.get('/tenants', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.getAllTenants);
router.patch('/tenants/:id/status', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.updateTenantStatus);
router.post('/tenants/:tenantId/assign-rm', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.assignRelationshipManager);
// 3. Outlets (Granular Kill-Switch & Activation)
router.get('/outlets', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.getAllOutlets);
router.patch('/outlets/:outletId/status', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN', 'DEVELOPER']), controlPlane_controller_1.default.updateOutletStatus);
// 4. License Quota Management
router.post('/tenants/:tenantId/modify-license', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.modifyLicenseQuota);
// 5. Dynamic Property Registration Handshake (From POS Terminal)
router.post('/register-property', controlPlane_controller_1.default.registerDynamicProperty);
// 6. Relationship Managers
router.get('/relationship-managers', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.getRelationshipManagers);
router.post('/relationship-managers', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.createRelationshipManager);
// 7. Client POS Status Check (License Countdown Banner & RM Profile - Called by Client POS)
router.get('/license-and-rm-status', controlPlane_controller_1.default.getLicenseAndRMStatus);
// 8. Invoices, Payments & Bulk Subscriptions
router.post('/check-expiry-notices', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.triggerExpiryAndRenewalNotices);
router.post('/licenses/bulk-extend', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.bulkExtendSubscriptions);
router.get('/tenants/:tenantId/renewals', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.getRenewalHistory);
router.get('/tenants/:tenantId/renewals/invoices/:invoiceId/pdf', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.reprintRenewalInvoice);
router.post('/licenses/approve-payment/:tenantId', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN']), controlPlane_controller_1.default.approvePaymentAndExtend);
router.use('/invoices', async (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!(await (0, billingMode_1.billingReleased)())) {
        return res.status(404).json({ success: false, message: 'Client invoices are unavailable.' });
    }
    next();
});
router.route('/billing-mode')
    .all(controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN']), async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
        const [owner] = await propertyDb_1.default.query(`SELECT id FROM master_staff_users WHERE id = :id AND is_active
         AND role = 'SUPER_ADMIN' AND reseller_id IS NULL`, { replacements: { id: req.masterStaff.staff_id }, type: sequelize_1.QueryTypes.SELECT });
        if (!owner)
            return res.status(403).json({ success: false, message: 'Software owner required.' });
        next();
    }
    catch (error) {
        next(error);
    }
})
    .get(async (_req, res, next) => {
    try {
        const [row] = await propertyDb_1.default.query('SELECT released FROM master_billing_mode WHERE singleton', { type: sequelize_1.QueryTypes.SELECT });
        if (!row)
            return res.status(503).json({ success: false, message: 'Billing mode unavailable.' });
        return res.json({ success: true, data: { mode: row.released ? 'RELEASED' : 'BETA' } });
    }
    catch (error) {
        next(error);
    }
})
    .post(async (req, res, next) => {
    const mode = req.body?.mode;
    if (mode !== 'BETA' && mode !== 'RELEASED') {
        return res.status(400).json({ success: false, message: 'Choose Beta or Released.' });
    }
    try {
        const [row] = await propertyDb_1.default.query(`UPDATE master_billing_mode SET released = :released, updated_by = :id,
          updated_at = now() WHERE singleton RETURNING released`, { replacements: { released: mode === 'RELEASED', id: req.masterStaff.staff_id }, type: sequelize_1.QueryTypes.SELECT });
        if (!row)
            return res.status(503).json({ success: false, message: 'Billing mode unavailable.' });
        return res.json({ success: true, data: { mode } });
    }
    catch (error) {
        next(error);
    }
});
router.get('/invoices/download/:tenantId', controlPlane_controller_1.default.downloadInvoicePdf);
router.get('/invoices/download-by-id/:invoiceId', controlPlane_controller_1.default.downloadInvoicePdf);
router.get('/invoices/latest/:tenantId', controlPlane_controller_1.default.getLatestInvoice);
router.get('/renewals/export', controlPlane_controller_1.default.exportRenewalsCsv);
// 9. Announcements & Promotional Offers (Individual or Broadcast)
router.post('/announcements', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'OWNER', 'ENTERPRISE_ADMIN', 'RESELLER_ADMIN', 'DEVELOPER', 'SUPPORT_AGENT']), controlPlane_controller_1.default.createAnnouncement);
router.get('/announcements/active', controlPlane_controller_1.default.getActiveAnnouncements);
// 10. System Maintenance & Downtime Broadcast Aliases
router.get('/maintenance-status', maintenance_controller_1.default.getStatus);
router.post('/maintenance', maintenance_controller_1.default.setMaintenance);
router.post('/maintenance/advance-notice', maintenance_controller_1.default.setAdvanceNotice);
// 12. Real-Time Server Health & Telemetry
router.get('/system/health', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.getServerHealth);
router.get('/server-health', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.getServerHealth);
// 11. SaaS Licensor Subscription Billing Profile (Admin Console)
router.get('/subscription-billing-config', controlPlaneAuth_middleware_1.requireControlPlaneAuth, controlPlane_controller_1.default.getSubscriptionBillingConfig);
router.post('/subscription-billing-config', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'RESELLER_ADMIN', 'OWNER', 'DEVELOPER']), controlPlane_controller_1.default.saveSubscriptionBillingConfig);
/* ==========================================================================
   SUPPORT CONSOLE & DATA DOCTOR ROUTES (Outlet-Wise Helpdesk & Query Studio)
   ========================================================================== */
// 1. Tickets (Outlet-Wise) - Client POS can create/view tickets; control plane staff view/resolve
router.post('/support/tickets', supportConsole_controller_1.default.createTicket);
router.get('/support/tickets', supportConsole_controller_1.default.getTickets);
router.get('/support/tickets/:id', supportConsole_controller_1.default.getTicketDetails);
router.post('/support/tickets/:id/messages', supportConsole_controller_1.default.postMessage);
router.post('/support/tickets/:id/resolve', controlPlaneAuth_middleware_1.requireControlPlaneAuth, supportConsole_controller_1.default.resolveTicket);
router.post('/support/tickets/:id/send-email', controlPlaneAuth_middleware_1.requireControlPlaneAuth, supportConsole_controller_1.default.sendTicketEmail);
// 2. Automated Diagnostic Error & Query Analyzer
router.post('/support/analyze-error', controlPlaneAuth_middleware_1.requireControlPlaneAuth, supportConsole_controller_1.default.analyzeDiagnosticError);
// 3. Sandboxed Data Doctor SQL Execution (Mandatory WHERE Clause Scoped to Client & Outlet)
router.post('/support/data-doctor/execute', controlPlaneAuth_middleware_1.requireControlPlaneAuth, (0, controlPlaneAuth_middleware_1.requireStaffRole)(['SUPER_ADMIN', 'DEVELOPER', 'SUPPORT_AGENT']), supportConsole_controller_1.default.executeDataDoctorQuery);
router.get('/support/data-doctor/schema', controlPlaneAuth_middleware_1.requireControlPlaneAuth, supportConsole_controller_1.default.getSystemSchema);
// 4. Support Agents (Public read for client helpdesk & master console; status changes staff authenticated)
router.get('/support/agents', supportConsole_controller_1.default.getSupportAgents);
router.patch('/support/agents/:id/status', controlPlaneAuth_middleware_1.requireControlPlaneAuth, supportConsole_controller_1.default.toggleAgentOnline);
module.exports = router;
exports.default = router;
