import express from 'express';
const router = express.Router();
const auth = require('../middlewares/auth.middleware');
const ctrl = require('../controllers/auth/login.controller');

const { loginLimiter, terminalIpLimiter } = require('../middlewares/rateLimit.middleware');

router.post('/login', terminalIpLimiter, loginLimiter, ctrl.login);
router.get('/quick-users', ctrl.getQuickUsers);
router.post('/pin-login', terminalIpLimiter, loginLimiter, ctrl.pinLogin);
router.post('/qr-login', terminalIpLimiter, loginLimiter, ctrl.loginWithQrToken);
router.post('/switch-outlet', (req, res, next) => auth(req, res, next, true), ctrl.switchOutlet);
router.post('/switch-outlet/request-otp', (req, res, next) => auth(req, res, next, true), ctrl.requestOutletSwitchOtp);
router.post('/supplier/request-otp', terminalIpLimiter, loginLimiter, ctrl.requestSupplierOtp);
router.post('/supplier/verify-otp', ctrl.verifySupplierOtp);

module.exports = router;
export default router;
