"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const outletCountry_1 = require("../utils/outletCountry");
const express_1 = __importDefault(require("express"));
const router = express_1.default.Router();
const auth = require('../middlewares/auth.middleware');
const license = require('../middlewares/license.middleware');
const bankCtrl = require('../controllers/finance/bankAccount.controller');
const voucherCtrl = require('../controllers/finance/accountingVoucher.controller');
const reportsCtrl = require('../controllers/finance/financialReports.controller');
const loanCtrl = require('../controllers/finance/loanEmi.controller');
const coaCtrl = require('../controllers/finance/chartOfAccounts.controller');
const taxCtrl = require('../controllers/finance/taxCompliance.controller');
router.use(auth, license('REPORTS'));
// Chart of Accounts (COA) Direct Master Endpoints
router.get('/coa', coaCtrl.getAccounts);
router.post('/coa', coaCtrl.createAccount);
router.put('/coa/:id', coaCtrl.updateAccount);
router.delete('/coa/:id', coaCtrl.deleteAccount);
router.post('/coa/:id/toggle', coaCtrl.toggleActiveAccount);
router.post('/coa/seed', coaCtrl.seedDefaultAccounts);
// Bank Accounts Master Endpoints
router.get('/banks', bankCtrl.getBankAccounts);
router.post('/banks', bankCtrl.createBankAccount);
router.put('/banks/:id', bankCtrl.updateBankAccount);
router.post('/banks/:id/set-primary', bankCtrl.setPrimaryBankAccount);
router.post('/banks/:id/toggle-active', bankCtrl.toggleBankAccountActive);
// Accounting Vouchers Endpoints
router.get('/vouchers', voucherCtrl.getVouchers);
router.get('/vouchers/:id', voucherCtrl.getVoucherById);
router.post('/vouchers', voucherCtrl.createVoucher);
// Loan, Asset & EMI Endpoints
router.get('/loans-assets', loanCtrl.getLoansAndAssets);
router.post('/loans', loanCtrl.createLoan);
router.delete('/loans/:id', loanCtrl.deleteLoan);
router.post('/assets', loanCtrl.createCapitalAsset);
router.delete('/assets/:id', loanCtrl.deleteCapitalAsset);
router.post('/loans/pay-emi', loanCtrl.payLoanEmi);
// Financial Statements Endpoints
router.get('/reports/trial-balance', reportsCtrl.getTrialBalance);
router.get('/reports/profit-loss', reportsCtrl.getProfitAndLoss);
router.get('/reports/balance-sheet', reportsCtrl.getBalanceSheet);
router.get('/reports/brs', reportsCtrl.getBankReconciliation);
// Statutory filing here is scoped to outlets registered in India.
router.use('/tax', async (req, res, next) => {
    try {
        const outletId = Number(req.user?.outlet_id);
        const outlet = outletId > 0 && await req.propertyDb.models.outlets.findByPk(outletId);
        if (!outlet || (0, outletCountry_1.normalizeOutletCountry)(outlet.country) !== 'India') {
            return res.status(403).json({ success: false, message: 'Indian tax filing requires an outlet registered in India.' });
        }
        next();
    }
    catch (error) {
        next(error);
    }
});
// Statutory Tax Compliance (GST & ITR) Endpoints
router.get('/tax/gst-summary', taxCtrl.getGstSummary);
router.get('/tax/gstr1-export', taxCtrl.exportGstr1Json);
router.post('/tax/gsp-file-gstr1', taxCtrl.fileGstr1ViaGsp);
router.get('/tax/itr-summary', taxCtrl.getItrSummary);
router.get('/tax/itr4-export', taxCtrl.exportItr4Json);
router.get('/tax/config', taxCtrl.getTaxConfig);
router.post('/tax/config', taxCtrl.saveTaxConfig);
router.get('/tax/filings', taxCtrl.getFilingHistory);
module.exports = router;
exports.default = router;
