import express from 'express';
const router = express.Router();
const taxGroupCtrl = require('../controllers/settings/taxGroup.controller');
const auth = require('../middlewares/auth.middleware');
import { getLocalTaxReport, getLocalTaxSettings, quoteLocalTaxRules, saveLocalTaxSettings } from '../controllers/settings/localTax.controller';

router.get('/local-rules', auth, getLocalTaxSettings);
router.put('/local-rules', auth, saveLocalTaxSettings);
router.get('/local-rules/report', auth, getLocalTaxReport);
router.post('/local-rules/quote', (req, res, next) => auth(req, res, next, true), quoteLocalTaxRules);

router.get('/', taxGroupCtrl.getTaxGroups);
router.post('/seed-defaults', taxGroupCtrl.seedDefaultTaxGroups);
router.post('/reset-defaults', taxGroupCtrl.seedDefaultTaxGroups);
router.post('/', taxGroupCtrl.createTaxGroup);
router.put('/:id', taxGroupCtrl.updateTaxGroup);
router.delete('/:id', taxGroupCtrl.deleteTaxGroup);

module.exports = router;
export default router;
