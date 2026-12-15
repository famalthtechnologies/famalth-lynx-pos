"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.quoteLocalTaxRules = quoteLocalTaxRules;
exports.getLocalTaxSettings = getLocalTaxSettings;
exports.saveLocalTaxSettings = saveLocalTaxSettings;
exports.getLocalTaxReport = getLocalTaxReport;
const localTax_service_1 = require("../../services/localTax.service");
const outletCountry_1 = require("../../utils/outletCountry");
const sequelize_1 = require("sequelize");
async function quoteLocalTaxRules(req, res) {
    const outletId = Number(req.user?.outlet_id);
    if (!Number.isSafeInteger(outletId) || outletId <= 0) {
        return res.status(403).json({ success: false, message: 'An outlet session is required.' });
    }
    try {
        const settings = await (0, localTax_service_1.loadLocalTaxSettings)(req.propertyDb, outletId);
        if (!settings?.enabled)
            return res.json({ success: true, enabled: false });
        if (!Array.isArray(req.body?.item_ids) || req.body.item_ids.length > 1000) {
            throw new localTax_service_1.LocalTaxError('Provide the checkout item IDs.');
        }
        const ids = [...new Set(req.body.item_ids.map(Number))];
        if (ids.some(id => !Number.isSafeInteger(id) || id <= 0))
            throw new localTax_service_1.LocalTaxError('The checkout contains an unregistered item.');
        const items = await req.propertyDb.models.item_master.findAll({
            where: { id: { [sequelize_1.Op.in]: ids }, outlet_id: outletId }, attributes: ['id', 'item_group'],
        });
        const categories = new Map(items.map(item => [Number(item.id), String(item.item_group || '')]));
        if (ids.some(id => !categories.has(id)))
            throw new localTax_service_1.LocalTaxError('The checkout contains an unregistered item.');
        const { rules } = (0, localTax_service_1.resolveLocalTaxRules)(settings, {
            date: new Date(req.body.date),
            destination: req.body.delivery === true ? (0, localTax_service_1.deliveryTaxRegion)(req.body.address) : undefined,
            customerTaxId: req.body.customer_tax_id,
        }, [...ids.map(id => String(categories.get(id))), ...(req.body.has_charges === true ? ['CHARGES'] : [])]);
        if (req.body.has_charges === true && rules[ids.length].inclusive && rules[ids.length].components.length) {
            throw new localTax_service_1.LocalTaxError('Checkout charges require an exclusive tax rule for the CHARGES group.');
        }
        return res.json({ success: true, enabled: true, items: Object.fromEntries(ids.map((id, index) => [id, rules[index]])),
            charge: req.body.has_charges === true ? rules[ids.length] : null });
    }
    catch (error) {
        if (!(error instanceof localTax_service_1.LocalTaxError))
            throw error;
        return res.status(422).json({ success: false, message: error.message });
    }
}
function managedOutlet(req, res) {
    const id = Number(req.user?.outlet_id);
    if (!['ADMIN', 'SUPER_ADMIN', 'ENTERPRISE_ADMIN', 'OWNER'].includes(String(req.user?.role).toUpperCase()) ||
        !Number.isSafeInteger(id) || id <= 0) {
        res.status(403).json({ success: false, message: 'An outlet administrator is required.' });
        return null;
    }
    return id;
}
async function getLocalTaxSettings(req, res) {
    const outletId = managedOutlet(req, res);
    if (!outletId)
        return;
    const settings = await (0, localTax_service_1.loadLocalTaxSettings)(req.propertyDb, outletId);
    if (!settings)
        return res.status(404).json({ success: false, message: 'Outlet not found.' });
    return res.json({ success: true, data: settings });
}
async function saveLocalTaxSettings(req, res) {
    const outletId = managedOutlet(req, res);
    if (!outletId)
        return;
    try {
        const settings = (0, localTax_service_1.validateLocalTaxSettings)(req.body);
        const outlet = await (0, localTax_service_1.loadLocalTaxSettings)(req.propertyDb, outletId);
        if (!outlet)
            return res.status(404).json({ success: false, message: 'Outlet not found.' });
        if (settings.enabled && !(0, outletCountry_1.outletCountryProfile)(outlet.country).billing_country) {
            throw new localTax_service_1.LocalTaxError('Register the outlet country before enabling local tax rules.');
        }
        await req.propertyDb.query('UPDATE outlets SET local_tax_settings = CAST(:settings AS jsonb) WHERE id = :outletId', {
            replacements: { outletId, settings: JSON.stringify(settings) },
        });
        return res.json({ success: true, data: { ...settings, country: outlet.country } });
    }
    catch (error) {
        if (!(error instanceof localTax_service_1.LocalTaxError))
            throw error;
        return res.status(422).json({ success: false, message: error.message });
    }
}
async function getLocalTaxReport(req, res) {
    const outletId = managedOutlet(req, res);
    if (!outletId)
        return;
    const from = String(req.query.from || '');
    const to = String(req.query.to || '');
    if (!(0, localTax_service_1.isTaxDate)(from) || !(0, localTax_service_1.isTaxDate)(to) || from > to ||
        Date.parse(to) - Date.parse(from) > 366 * 86400000) {
        return res.status(422).json({ success: false, message: 'Select a date range of up to one year.' });
    }
    const rows = await req.propertyDb.query(`
        SELECT 'SALE' AS document, sale_no AS number, local_tax_snapshot->>'date' AS date,
               local_tax_snapshot AS tax, NULL::jsonb AS return_items
        FROM sales_headers
        WHERE outlet_id = :outletId AND is_latest IS DISTINCT FROM FALSE AND is_deleted IS DISTINCT FROM TRUE
          AND status IN ('COMPLETED', 'RETURNED')
          AND local_tax_snapshot->>'date' BETWEEN :from AND :to
        UNION ALL
        SELECT 'CREDIT_NOTE', cn.credit_note_no, cn.credit_note_date::text, cn.local_tax_snapshot, cn.items
        FROM sales_credit_notes cn
        WHERE cn.outlet_id = :outletId AND cn.credit_note_date BETWEEN CAST(:from AS date) AND CAST(:to AS date)
          AND cn.local_tax_snapshot IS NOT NULL
          AND COALESCE(UPPER(cn.status), '') NOT IN ('CANCELLED', 'VOID')
        ORDER BY date, number
    `, { replacements: { outletId, from, to }, type: 'SELECT' });
    const data = rows.flatMap(row => {
        const { country, region, currency, lines } = row.tax;
        const reference = { document: row.document, number: row.number, date: row.date, country, region, currency };
        if (row.document === 'SALE') {
            return lines.map(line => ({
                ...reference, category: line.category, treatment: line.treatment,
                rates: line.components.map(part => `${part.code} ${part.rate}%`).join(' + '),
                base: line.base, tax: line.recorded_tax, discount: line.discount,
            }));
        }
        return (row.return_items || []).map(item => {
            const original = lines.find(line => Number(line.item_id) === Number(item.item_id));
            return { ...reference, category: original?.category || '', treatment: original?.treatment || '',
                rates: (item.tax_breakup || []).map(part => `${part.code} ${part.rate}%`).join(' + '),
                base: -Number(item.taxable_amount ?? item.non_taxable_amount ?? 0), tax: -Number(item.tax_amount || 0),
                discount: -Number(item.line_discount || 0),
            };
        });
    });
    const totals = new Map();
    for (const entry of data) {
        const key = JSON.stringify([entry.currency, entry.region, entry.treatment, entry.rates]);
        const group = totals.get(key) || {
            currency: entry.currency, region: entry.region, treatment: entry.treatment, rates: entry.rates,
            sales_base: 0, credited_base: 0, discount: 0, tax: 0,
        };
        if (entry.document === 'SALE')
            group.sales_base += entry.base;
        else
            group.credited_base -= entry.base;
        group.discount += entry.discount;
        group.tax += entry.tax;
        totals.set(key, group);
    }
    return res.json({ success: true, data, totals: [...totals.values()] });
}
