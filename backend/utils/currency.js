"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.currencyFromSettings = currencyFromSettings;
exports.loadCurrency = loadCurrency;
const outletCountry_1 = require("./outletCountry");
function currencyFromSettings(settings = {}) {
    const code = settings.base_currency_code?.trim().toUpperCase() || 'XXX';
    const symbol = settings.base_currency_symbol?.trim() || (code === 'INR' ? '₹' : code === 'XXX' ? '' : code);
    const position = settings.currency_symbol_position === 'AFTER' ? 'AFTER' : 'BEFORE';
    const precision = Number(settings.currency_decimals ?? 2);
    const decimals = Number.isInteger(precision) && precision >= 0 && precision <= 20 ? precision : 2;
    return {
        code, symbol, position, decimals,
        format(amount) {
            const value = Number(amount);
            const digits = (Number.isFinite(value) ? value : 0).toFixed(decimals);
            const space = symbol.length > 1 ? ' ' : '';
            return position === 'AFTER' ? digits + space + symbol : symbol + space + digits;
        }
    };
}
async function loadCurrency(db, outletId) {
    const model = db?.models?.system_settings;
    if (!model || !outletId)
        return currencyFromSettings();
    const settings = await model.findOne({
        where: { outlet_id: outletId },
        attributes: ['base_currency_code', 'base_currency_symbol', 'currency_symbol_position', 'currency_decimals', 'billing_country']
    }).catch(() => null);
    const outlets = db?.models?.outlets;
    const outlet = outlets && await outlets.findByPk(outletId, { attributes: ['country'] }).catch(() => null);
    const country = (0, outletCountry_1.normalizeOutletCountry)(outlet?.country);
    if (!settings || (country && country !== 'India' &&
        (!settings.billing_country || (0, outletCountry_1.normalizeOutletCountry)(settings.billing_country) === 'India') &&
        (!settings.base_currency_code || ['INR', 'KES'].includes(settings.base_currency_code)))) {
        return currencyFromSettings((0, outletCountry_1.outletCountryProfile)(country));
    }
    return currencyFromSettings(settings);
}
