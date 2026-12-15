import { outletCountryProfile, normalizeOutletCountry } from './outletCountry';
type CurrencySettings = {
    base_currency_code?: string;
    base_currency_symbol?: string;
    currency_symbol_position?: string;
    currency_decimals?: number;
};

export function currencyFromSettings(settings: CurrencySettings = {}) {
    const code = settings.base_currency_code?.trim().toUpperCase() || 'XXX';
    const symbol = settings.base_currency_symbol?.trim() || (code === 'INR' ? '₹' : code === 'XXX' ? '' : code);
    const position = settings.currency_symbol_position === 'AFTER' ? 'AFTER' : 'BEFORE';
    const precision = Number(settings.currency_decimals ?? 2);
    const decimals = Number.isInteger(precision) && precision >= 0 && precision <= 20 ? precision : 2;

    return {
        code, symbol, position, decimals,
        format(amount: unknown) {
            const value = Number(amount);
            const digits = (Number.isFinite(value) ? value : 0).toFixed(decimals);
            const space = symbol.length > 1 ? ' ' : '';
            return position === 'AFTER' ? digits + space + symbol : symbol + space + digits;
        }
    };
}

export async function loadCurrency(db: any, outletId: number | string | undefined) {
    const model = db?.models?.system_settings;
    if (!model || !outletId) return currencyFromSettings();
    const settings = await model.findOne({
        where: { outlet_id: outletId },
        attributes: ['base_currency_code', 'base_currency_symbol', 'currency_symbol_position', 'currency_decimals', 'billing_country']
    }).catch(() => null);
    const outlets = db?.models?.outlets;
    const outlet = outlets && await outlets.findByPk(outletId, { attributes: ['country'] }).catch(() => null);
    const country = normalizeOutletCountry(outlet?.country);
    if (!settings || (country && country !== 'India' &&
        (!settings.billing_country || normalizeOutletCountry(settings.billing_country) === 'India') &&
        (!settings.base_currency_code || ['INR', 'KES'].includes(settings.base_currency_code)))) {
        return currencyFromSettings(outletCountryProfile(country));
    }
    return currencyFromSettings(settings);
}
