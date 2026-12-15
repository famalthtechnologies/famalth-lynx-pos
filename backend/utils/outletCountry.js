"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeOutletCountry = normalizeOutletCountry;
exports.outletCountryProfile = outletCountryProfile;
exports.outletTaxLabel = outletTaxLabel;
exports.usesIndianTaxComponents = usesIndianTaxComponents;
exports.localizeSaleTax = localizeSaleTax;
exports.registeredOutletProfile = registeredOutletProfile;
function normalizeOutletCountry(value) {
    if (typeof value !== 'string')
        return null;
    const country = value.trim().replace(/\s+/g, ' ');
    // A country name starts with a letter, so Sheets always treats it as text.
    if (country.length > 100 || !/^\p{L}[\p{L}\p{M} .()â€™'-]*$/u.test(country))
        return null;
    return /^(india|in|ind)$/i.test(country) ? 'India' : country;
}
const profiles = {
    IN: ['India', 'INR', '₹', 'Asia/Kolkata'],
    US: ['United States', 'USD', '$', 'America/New_York'],
    CN: ['China', 'CNY', '¥', 'Asia/Shanghai'],
    DE: ['Germany', 'EUR', '€', 'Europe/Berlin'],
    JP: ['Japan', 'JPY', '¥', 'Asia/Tokyo', 0],
    GB: ['United Kingdom', 'GBP', '£', 'Europe/London'],
    FR: ['France', 'EUR', '€', 'Europe/Paris'],
    RU: ['Russia', 'RUB', '₽', 'Europe/Moscow'],
    IT: ['Italy', 'EUR', '€', 'Europe/Rome'],
    CA: ['Canada', 'CAD', 'CA$', 'America/Toronto'],
    KE: ['Kenya', 'KES', 'KSh', 'Africa/Nairobi'],
    AE: ['United Arab Emirates', 'AED', 'AED', 'Asia/Dubai'],
    AU: ['Australia', 'AUD', 'A$', 'Australia/Sydney'],
};
function outletCountryProfile(value) {
    const country = normalizeOutletCountry(value);
    const key = country?.toUpperCase();
    const alias = { USA: 'US', 'UNITED STATES OF AMERICA': 'US', UK: 'GB',
        'RUSSIAN FEDERATION': 'RU', PRC: 'CN' }[key || ''];
    const code = Object.keys(profiles).find(id => id === (alias || key) ||
        profiles[id][0].toUpperCase() === key);
    const [name, currency, symbol, timezone, decimals] = (code && profiles[code]) || [country || '', 'XXX', '', 'UTC', 2];
    return {
        billing_country: name,
        billing_tax_mode: code === 'IN' ? 'CGST_SGST' : 'EXCLUSIVE',
        time_zone: timezone,
        base_currency_code: currency,
        base_currency_symbol: symbol,
        currency_symbol_position: 'BEFORE',
        currency_decimals: decimals ?? 2,
    };
}
function outletTaxLabel(country) {
    const profile = outletCountryProfile(country);
    switch (profile.billing_country) {
        case 'India': return 'GST';
        case 'United States': return 'Sales Tax';
        case 'Canada': return 'GST/HST';
        case 'Japan': return 'Consumption Tax';
        case 'China':
        case 'Germany':
        case 'France':
        case 'Italy':
        case 'United Kingdom':
        case 'Russia': return 'VAT';
        default: return 'Tax';
    }
}
function usesIndianTaxComponents(value) {
    return /(?:^|[^A-Z])(?:CGST|SGST|IGST|UTGST|GST)(?:[^A-Z]|$)/i.test(String(value || ''))
        && !/GST\s*\/\s*HST|GST\s*\/\s*PST/i.test(String(value || ''));
}
/** Preserve configured local components and their amounts. Replace imported India-only breakdowns. */
function localizeSaleTax(country, parts, rate, base, amount) {
    const profile = outletCountryProfile(country);
    if (profile.billing_country === 'India')
        return parts;
    const label = outletTaxLabel(country);
    const code = label === 'VAT' ? 'VAT' : label === 'GST/HST' ? 'GST_HST' : 'TAX';
    const indiaPart = (part) => [part.code, part.label, part.taxType, part.tax_type].some(value => usesIndianTaxComponents(value) && !(label === 'GST/HST' && /^GST(?:\s+\d+(?:\.\d+)?%?)?$/i.test(String(value || ''))));
    if (parts.length && !parts.some(indiaPart))
        return parts;
    if (rate <= 0 && amount <= 0)
        return [];
    return [{ code, label, taxType: code, tax_type: code, rate,
            taxableAmount: base, taxable_amount: base, taxAmount: amount, tax_amount: amount }];
}
async function registeredOutletProfile(db, id, transaction) {
    const outlet = await db.models.outlets.findByPk(id, { attributes: ['country'], transaction });
    return outletCountryProfile(outlet?.country);
}
