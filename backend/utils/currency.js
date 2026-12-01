"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.currencyFromSettings = currencyFromSettings;
exports.loadCurrency = loadCurrency;
function currencyFromSettings(settings = {}) {
    const code = settings.base_currency_code?.trim().toUpperCase() || 'INR';
    const symbol = settings.base_currency_symbol?.trim() || (code === 'INR' ? '₹' : code);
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
        attributes: ['base_currency_code', 'base_currency_symbol', 'currency_symbol_position', 'currency_decimals']
    }).catch(() => null);
    return currencyFromSettings(settings || undefined);
}
