"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const router = express_1.default.Router();
const authRaw = require('../middlewares/auth.middleware');
const auth = typeof authRaw === 'function' ? authRaw : (authRaw.authMiddleware || authRaw.default);
const propRaw = require('../middlewares/propertyContext.middleware');
const propertyContext = typeof propRaw === 'function' ? propRaw : (propRaw.propertyContextMiddleware || propRaw.default || ((req, _res, next) => next()));
const ctrl = require('../controllers/hrms/hrms.controller');
router.use(propertyContext);
// Public Webhook for Biometric Machines / Devices (Push logs)
router.post('/biometric-punch', ctrl.receiveBiometricPushWebhook);
router.post('/attendance/biometric-push', ctrl.receiveBiometricPushWebhook);
// Public Employee Portal Auth (App Sign-In & OTP Password Reset)
router.post('/employee-auth/login', ctrl.employeeLogin);
router.post('/employee-auth/forgot-password/request-otp', ctrl.employeeRequestResetOtp);
router.post('/employee-auth/forgot-password/reset', ctrl.employeeResetPassword);
// All authenticated HRMS routes require auth
router.use(auth);
// Employee Portal (Authenticated App Operations)
router.get('/employee/my-profile', ctrl.getMyEmployeeProfile);
router.post('/employee/punch', ctrl.employeeGeotaggedPunch);
router.post('/employee/change-password', ctrl.employeeChangePassword);
router.post('/employee/request-loan', ctrl.employeeRequestLoan);
router.post('/employee/request-salary-raise', ctrl.employeeRequestSalaryRaise);
router.post('/employee/request-resignation', ctrl.employeeRequestResignation);
router.post('/employee/resignations/:id/cancel', ctrl.employeeCancelResignation);
router.post('/employees/:id/reset-device', ctrl.adminResetEmployeeDevice);
// Resignation Management (HR / Admin)
router.get('/resignations', ctrl.getResignations);
router.put('/resignations/:id/approve', ctrl.approveResignation);
router.put('/resignations/:id/reject', ctrl.rejectResignation);
router.put('/resignations/:id/cancel', ctrl.cancelResignation);
// HRMS Dashboard Overview with Office Filter
router.get('/dashboard-overview', ctrl.getHrmsDashboardOverview);
// Offices Master
router.get('/offices', ctrl.getOffices);
router.post('/offices', ctrl.createOffice);
router.put('/offices/:id', ctrl.updateOffice);
router.delete('/offices/:id', ctrl.deleteOffice);
// Departments Master
router.get('/departments', ctrl.getDepartments);
router.post('/departments', ctrl.createDepartment);
router.put('/departments/:id', ctrl.updateDepartment);
router.delete('/departments/:id', ctrl.deleteDepartment);
// Masters
router.get('/salary-components', ctrl.getSalaryComponents);
router.post('/salary-components', ctrl.createSalaryComponent);
router.put('/salary-components/:id', ctrl.updateSalaryComponent);
router.delete('/salary-components/:id', ctrl.deleteSalaryComponent);
router.get('/pay-structures', ctrl.getPayStructures);
router.post('/pay-structures', ctrl.createPayStructure);
router.put('/pay-structures/:id', ctrl.updatePayStructure);
router.delete('/pay-structures/:id', ctrl.deletePayStructure);
router.get('/leave-types', ctrl.getLeaveTypes);
router.post('/leave-types', ctrl.createLeaveType);
router.put('/leave-types/:id', ctrl.updateLeaveType);
router.delete('/leave-types/:id', ctrl.deleteLeaveType);
router.get('/shifts', ctrl.getShifts);
router.post('/shifts', ctrl.createShift);
router.put('/shifts/:id', ctrl.updateShift);
router.delete('/shifts/:id', ctrl.deleteShift);
router.get('/designations', ctrl.getDesignations);
router.post('/designations', ctrl.createDesignation);
router.put('/designations/:id', ctrl.updateDesignation);
router.delete('/designations/:id', ctrl.deleteDesignation);
// Employees
router.get('/employees', ctrl.getEmployees);
router.get('/employees/next-code', ctrl.getNextEmployeeCode);
router.get('/employees/:id', ctrl.getEmployee);
router.post('/employees', ctrl.createEmployee);
router.put('/employees/:id', ctrl.updateEmployee);
router.post('/employees/:id/send-offer-letter', ctrl.sendOfferLetterEmail);
router.get('/offer-letter-templates', ctrl.getOfferLetterTemplates);
router.post('/offer-letter-templates', ctrl.createOfferLetterTemplate);
router.put('/offer-letter-templates/:id', ctrl.updateOfferLetterTemplate);
router.delete('/offer-letter-templates/:id', ctrl.deleteOfferLetterTemplate);
router.post('/employees/:id/terminate', ctrl.terminateEmployee);
router.post('/employees/:id/unbind-device', ctrl.unbindEmployeeDevice);
router.post('/employees/:id/revise-salary', ctrl.reviseSalary);
router.post('/employees/:id/bonus', ctrl.addBonus);
router.get('/employees/:id/revisions', ctrl.getEmployeeRevisions);
router.get('/employees/:id/bonuses', ctrl.getEmployeeBonuses);
router.get('/employees/:id/commissions', ctrl.getEmployeeCommissions);
// Attendance
router.get('/attendance', ctrl.getAttendance);
router.post('/attendance/punch-in', ctrl.punchIn);
router.post('/attendance/punch-out', ctrl.punchOut);
router.post('/attendance/manual', ctrl.manualAttendance);
router.post('/attendance/bulk-import', ctrl.bulkImportAttendance);
// Biometric Devices
router.get('/biometric-devices', ctrl.getBiometricDevices);
router.post('/biometric-devices', ctrl.createOrUpdateBiometricDevice);
router.delete('/biometric-devices/:id', ctrl.deleteBiometricDevice);
router.post('/biometric-devices/:id/test', ctrl.testBiometricDevice);
router.post('/biometric-devices/:id/sync', ctrl.syncBiometricPunches);
// Leaves
router.get('/leaves', ctrl.getLeaves);
router.post('/leaves', ctrl.applyLeave);
router.put('/leaves/:id/approve', ctrl.approveLeave);
router.put('/leaves/:id/reject', ctrl.rejectLeave);
// Loans
router.get('/loans', ctrl.getLoans);
router.post('/loans', ctrl.createLoan);
router.put('/loans/:id/status', ctrl.updateLoanStatus);
router.post('/loans/:id/pay', ctrl.payLoan);
// Penalties
router.get('/penalties', ctrl.getPenalties);
router.post('/penalties', ctrl.createPenalty);
router.delete('/penalties/:id', ctrl.deletePenalty);
// Payroll
router.get('/payroll/settings', ctrl.getPayrollSettings);
router.post('/payroll/settings', ctrl.savePayrollSettings);
router.post('/payroll/preview', ctrl.previewPayroll);
router.post('/payroll/run', ctrl.runPayroll);
router.post('/payroll/bulk-revise', ctrl.bulkRevise);
router.post('/payroll/bulk-bonus', ctrl.bulkBonus);
router.get('/payroll/revisions', ctrl.getRevisions);
router.get('/payroll/bonuses', ctrl.getBonuses);
router.post('/payroll/bonuses', ctrl.createBonusOrArrear);
router.get('/payroll/approvals', ctrl.getApprovals);
router.put('/payroll/revisions/:id/approve', ctrl.approveRevision);
router.put('/payroll/revisions/:id/reject', ctrl.rejectRevision);
router.put('/payroll/bonuses/:id/approve', ctrl.approveBonus);
router.put('/payroll/bonuses/:id/reject', ctrl.rejectBonus);
router.post('/payroll/details/pay', ctrl.payPayrollDetails);
router.post('/payroll/details/:id/toggle-hold', ctrl.togglePayrollDetailHold);
router.post('/payroll/:id/approve', ctrl.approvePayroll);
router.get('/payroll/history', ctrl.getPayrollHistory);
router.get('/payroll/:id/payslip/:employeeId', ctrl.getPayslip);
router.get('/payroll/dashboard-stats', ctrl.getPayrollDashboardStats);
// Cashier Handover
router.post('/handover', ctrl.createHandover);
router.get('/handovers', ctrl.getHandovers);
// Holidays
router.get('/holidays', ctrl.getHolidays);
router.post('/holidays', ctrl.createHoliday);
router.delete('/holidays/:id', ctrl.deleteHoliday);
router.post('/attendance/auto-weekly-offs', ctrl.autoWeeklyOffs);
module.exports = router;
exports.default = router;
