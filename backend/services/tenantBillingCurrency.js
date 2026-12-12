"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tenantBillingCountry = tenantBillingCountry;
exports.tenantBillingCurrency = tenantBillingCurrency;
exports.getTenantBillingAmounts = getTenantBillingAmounts;
const rateCacheMs = 60 * 60 * 1000;
let cachedRate;
let rateRequest;
async function loadUsdRate() {
    if (cachedRate && cachedRate.expiresAt > Date.now())
        return cachedRate.value;
    if (!rateRequest) {
        rateRequest = (async () => {
            const response = await fetch('https://api.frankfurter.dev/v2/rate/inr/usd?providers=ecb', {
                signal: AbortSignal.timeout(5000),
            });
            if (!response.ok)
                throw new Error('INR to USD exchange rate is unavailable');
            const { base, quote, rate, date } = await response.json();
            if (base !== 'INR' || quote !== 'USD' || !Number.isFinite(rate) || rate <= 0 ||
                typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
                !Number.isFinite(Date.parse(date)) || Date.now() - Date.parse(date) > 7 * 86400000) {
                throw new Error('INR to USD exchange rate is invalid or stale');
            }
            const value = { rate, date };
            cachedRate = { value, expiresAt: Date.now() + rateCacheMs };
            return value;
        })().finally(() => { rateRequest = undefined; });
    }
    return rateRequest;
}
function tenantBillingCountry(tenant) {
    return tenant.custom_metadata?.country?.trim() || tenant.country?.trim() || 'International';
}
function tenantBillingCurrency(tenant) {
    const country = tenantBillingCountry(tenant);
    const isIndia = /^(india|in|ind)$/i.test(country);
    const configured = tenant.custom_metadata?.currency?.trim().toUpperCase();
    const source = configured && /^[A-Z]{3}$/.test(configured) ? configured : 'INR';
    return { source, currency: source === 'INR' && !isIndia ? 'USD' : source, country };
}
async function getTenantBillingAmounts(tenant) {
    const { source, currency, country } = tenantBillingCurrency(tenant);
    const exchange = source === currency ? undefined : await loadUsdRate();
    const formatter = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency', currency,
    });
    const decimals = formatter.resolvedOptions().maximumFractionDigits;
    const convert = (amount) => Number((Number(amount) * (exchange?.rate ?? 1)).toFixed(decimals));
    return {
        currency,
        country,
        exchange,
        format: (amount) => formatter.format(convert(amount)),
        formatDisplay: (amount) => formatter.format(amount),
        pricing: (subtotal, taxAmount, totalAmount) => {
            const displaySubtotal = convert(subtotal);
            const displayTotal = convert(totalAmount);
            return {
                subtotal: displaySubtotal,
                taxAmount: exchange ? Number((displayTotal - displaySubtotal).toFixed(decimals)) : taxAmount,
                totalAmount: displayTotal,
                currency,
                exchange,
            };
        },
    };
}
