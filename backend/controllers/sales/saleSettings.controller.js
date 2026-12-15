"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deletePaymentMethod = exports.updatePaymentMethod = exports.createPaymentMethod = exports.listPaymentMethods = exports.deleteSaleSource = exports.updateSaleSource = exports.createSaleSource = exports.listSaleSources = void 0;
const outletCountry_1 = require("../../utils/outletCountry");
const resolveOutletId = (req) => {
    const raw = req.user?.outlet_id || req.outlet?.id || req.query?.outlet_id || req.body?.outlet_id || 1;
    const parsed = parseInt(String(raw), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
};
async function seedOutletDefaults(req, table, outletId, defaults) {
    await req.propertyDb.query(`
    INSERT INTO ${table} (outlet_id, name, is_system, is_active, created_at, updated_at)
    SELECT :outletId, seed.name, seed.is_system, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM jsonb_to_recordset(CAST(:defaults AS jsonb)) AS seed(name text, is_system boolean)
    ON CONFLICT (outlet_id, name) DO NOTHING
  `, { replacements: { outletId, defaults: JSON.stringify(defaults) } });
}
const isIndiaOutlet = async (req, outletId) => {
    try {
        const outlet = await req.propertyDb?.models?.outlets?.findByPk(outletId, { attributes: ['country'] });
        if (outlet?.country)
            return (0, outletCountry_1.outletCountryProfile)(outlet.country).billing_country === 'India';
        const settingsModel = req.propertyDb?.models?.system_settings;
        if (!settingsModel)
            return false;
        const settings = await settingsModel.findOne({
            where: { outlet_id: outletId },
            attributes: ['billing_country', 'base_currency_code', 'base_currency_symbol']
        });
        if (!settings)
            return false;
        const country = (settings.billing_country || '').toString().trim().toUpperCase();
        if (country === 'IN' || country === 'IND' || country === 'INDIA')
            return true;
        const code = (settings.base_currency_code || '').toString().trim().toUpperCase();
        const sym = (settings.base_currency_symbol || '').toString().trim();
        return country.length === 0 && (code === 'INR' || sym === '₹');
    }
    catch {
        return false;
    }
};
const listSaleSources = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const SaleSource = req.propertyDb.models.sale_sources;
        let sources = await SaleSource.findAll({
            where: { outlet_id: outletId },
            order: [
                ['is_system', 'DESC'],
                ['name', 'ASC']
            ]
        });
        if (sources.length === 0) {
            const defaults = [
                { outlet_id: outletId, name: 'Store', is_system: true, is_active: true },
                { outlet_id: outletId, name: 'App', is_system: true, is_active: true }
            ];
            await seedOutletDefaults(req, 'sale_sources', outletId, defaults);
            sources = await SaleSource.findAll({
                where: { outlet_id: outletId },
                order: [
                    ['is_system', 'DESC'],
                    ['name', 'ASC']
                ]
            });
        }
        return res.json({ success: true, data: sources });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.listSaleSources = listSaleSources;
const createSaleSource = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const { name, commission_rate, gst_rate_on_commission, tds_rate, tcs_rate } = req.body;
        if (!name || name.trim().length === 0) {
            return res.status(400).json({ success: false, message: 'Name is required' });
        }
        const trimmedName = name.trim();
        const existing = await req.propertyDb.models.sale_sources.findOne({
            where: { outlet_id: outletId, name: trimmedName }
        });
        if (existing) {
            return res.status(400).json({ success: false, message: 'Source already exists' });
        }
        const created = await req.propertyDb.models.sale_sources.create({
            outlet_id: outletId,
            name: trimmedName,
            is_system: false,
            is_active: true,
            commission_rate: parseFloat(commission_rate || 0),
            gst_rate_on_commission: parseFloat(gst_rate_on_commission || 0),
            tds_rate: parseFloat(tds_rate || 0),
            tcs_rate: parseFloat(tcs_rate || 0)
        });
        return res.json({ success: true, data: created });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.createSaleSource = createSaleSource;
const updateSaleSource = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const { id } = req.params;
        const { name, is_active, commission_rate, gst_rate_on_commission, tds_rate, tcs_rate } = req.body;
        const source = await req.propertyDb.models.sale_sources.findOne({
            where: { id, outlet_id: outletId }
        });
        if (!source) {
            return res.status(404).json({ success: false, message: 'Source not found' });
        }
        if (source.is_system) {
            return res.status(400).json({ success: false, message: 'System sources cannot be modified' });
        }
        const trimmedName = name ? name.trim() : source.name;
        const nameChanged = trimmedName !== source.name;
        if (nameChanged) {
            // Check if any bills are made with this source name in this outlet
            const usedInBills = await req.propertyDb.models.sales_headers.findOne({
                where: { outlet_id: outletId, sale_source: source.name }
            });
            if (usedInBills) {
                return res
                    .status(400)
                    .json({ success: false, message: 'Cannot edit source name as it has already been used in sales' });
            }
            const existing = await req.propertyDb.models.sale_sources.findOne({
                where: { outlet_id: outletId, name: trimmedName }
            });
            if (existing) {
                return res.status(400).json({ success: false, message: 'Source name already exists' });
            }
        }
        await source.update({
            name: trimmedName,
            is_active: is_active !== undefined ? is_active : source.is_active,
            commission_rate: commission_rate !== undefined ? parseFloat(commission_rate || 0) : source.commission_rate,
            gst_rate_on_commission: gst_rate_on_commission !== undefined
                ? parseFloat(gst_rate_on_commission || 0)
                : source.gst_rate_on_commission,
            tds_rate: tds_rate !== undefined ? parseFloat(tds_rate || 0) : source.tds_rate,
            tcs_rate: tcs_rate !== undefined ? parseFloat(tcs_rate || 0) : source.tcs_rate
        });
        return res.json({ success: true, data: source });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.updateSaleSource = updateSaleSource;
const deleteSaleSource = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const { id } = req.params;
        const source = await req.propertyDb.models.sale_sources.findOne({
            where: { id, outlet_id: outletId }
        });
        if (!source) {
            return res.status(404).json({ success: false, message: 'Source not found' });
        }
        if (source.is_system) {
            return res.status(400).json({ success: false, message: 'System sources cannot be deleted' });
        }
        // Check if any bills are made with this source in this outlet
        const usedInBills = await req.propertyDb.models.sales_headers.findOne({
            where: { outlet_id: outletId, sale_source: source.name }
        });
        if (usedInBills) {
            return res
                .status(400)
                .json({ success: false, message: 'Cannot delete source as it has already been used in sales' });
        }
        await source.destroy();
        return res.json({ success: true, message: 'Source deleted successfully' });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.deleteSaleSource = deleteSaleSource;
const listPaymentMethods = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const PaymentMethod = req.propertyDb.models.payment_methods;
        let methods = await PaymentMethod.findAll({
            where: { outlet_id: outletId },
            order: [
                ['is_system', 'DESC'],
                ['name', 'ASC']
            ]
        });
        if (methods.length === 0) {
            const india = await isIndiaOutlet(req, outletId);
            const defaults = [
                { outlet_id: outletId, name: 'CASH', is_system: true, is_active: true },
                { outlet_id: outletId, name: 'CARD', is_system: false, is_active: true },
                { outlet_id: outletId, name: 'BANK', is_system: true, is_active: true },
                { outlet_id: outletId, name: 'CREDIT', is_system: true, is_active: true },
                ...(india ? [{ outlet_id: outletId, name: 'UPI', is_system: false, is_active: true }] : [])
            ];
            await seedOutletDefaults(req, 'payment_methods', outletId, defaults);
            methods = await PaymentMethod.findAll({
                where: { outlet_id: outletId },
                order: [
                    ['is_system', 'DESC'],
                    ['name', 'ASC']
                ]
            });
        }
        return res.json({ success: true, data: methods });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.listPaymentMethods = listPaymentMethods;
const createPaymentMethod = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const { name } = req.body;
        if (!name || name.trim().length === 0) {
            return res.status(400).json({ success: false, message: 'Name is required' });
        }
        const uppercaseName = name.trim().toUpperCase();
        const existing = await req.propertyDb.models.payment_methods.findOne({
            where: { outlet_id: outletId, name: uppercaseName }
        });
        if (existing) {
            return res.status(400).json({ success: false, message: 'Payment method already exists' });
        }
        const created = await req.propertyDb.models.payment_methods.create({
            outlet_id: outletId,
            name: uppercaseName,
            is_system: false,
            is_active: true
        });
        return res.json({ success: true, data: created });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.createPaymentMethod = createPaymentMethod;
const updatePaymentMethod = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const { id } = req.params;
        const { name, is_active } = req.body;
        const method = await req.propertyDb.models.payment_methods.findOne({
            where: { id, outlet_id: outletId }
        });
        if (!method) {
            return res.status(404).json({ success: false, message: 'Payment method not found' });
        }
        // Only CASH cannot be disabled
        if (method.name === 'CASH' && is_active === false) {
            return res.status(400).json({ success: false, message: 'Cash payment method cannot be disabled' });
        }
        if (method.is_system && name && name.trim().toUpperCase() !== method.name) {
            return res.status(400).json({ success: false, message: 'System payment method name cannot be changed' });
        }
        // Check if any bills are made with this payment method in this outlet
        const usedInBills = await req.propertyDb.models.sales_headers.findOne({
            where: { outlet_id: outletId, payment_mode: method.name }
        });
        if (usedInBills) {
            return res
                .status(400)
                .json({ success: false, message: 'Cannot edit payment method as it has already been used in sales' });
        }
        const uppercaseName = name ? name.trim().toUpperCase() : method.name;
        if (name && uppercaseName !== method.name) {
            const existing = await req.propertyDb.models.payment_methods.findOne({
                where: { outlet_id: outletId, name: uppercaseName }
            });
            if (existing) {
                return res.status(400).json({ success: false, message: 'Payment method name already exists' });
            }
        }
        await method.update({
            name: uppercaseName,
            is_active: is_active !== undefined ? is_active : method.is_active
        });
        return res.json({ success: true, data: method });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.updatePaymentMethod = updatePaymentMethod;
const deletePaymentMethod = async (req, res) => {
    try {
        const outletId = resolveOutletId(req);
        const { id } = req.params;
        const method = await req.propertyDb.models.payment_methods.findOne({
            where: { id, outlet_id: outletId }
        });
        if (!method) {
            return res.status(404).json({ success: false, message: 'Payment method not found' });
        }
        if (method.name === 'CASH') {
            return res.status(400).json({ success: false, message: 'Cash payment method cannot be deleted' });
        }
        // Check if any bills are made with this payment method in this outlet
        const usedInBills = await req.propertyDb.models.sales_headers.findOne({
            where: { outlet_id: outletId, payment_mode: method.name }
        });
        if (usedInBills) {
            return res
                .status(400)
                .json({ success: false, message: 'Cannot delete payment method as it has already been used in sales' });
        }
        await method.destroy();
        return res.json({ success: true, message: 'Payment method deleted successfully' });
    }
    catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};
exports.deletePaymentMethod = deletePaymentMethod;
module.exports = {
    listSaleSources: exports.listSaleSources,
    createSaleSource: exports.createSaleSource,
    updateSaleSource: exports.updateSaleSource,
    deleteSaleSource: exports.deleteSaleSource,
    listPaymentMethods: exports.listPaymentMethods,
    createPaymentMethod: exports.createPaymentMethod,
    updatePaymentMethod: exports.updatePaymentMethod,
    deletePaymentMethod: exports.deletePaymentMethod
};
