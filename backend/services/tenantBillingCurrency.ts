type BillingTenant = {
  country?: string;
  custom_metadata?: { country?: string; currency?: string };
};

type UsdRate = { rate: number; date: string };

const rateCacheMs = 60 * 60 * 1000;
let cachedRate: { value: UsdRate; expiresAt: number } | undefined;
let rateRequest: Promise<UsdRate> | undefined;

async function loadUsdRate(): Promise<UsdRate> {
  if (cachedRate && cachedRate.expiresAt > Date.now()) return cachedRate.value;
  if (!rateRequest) {
    rateRequest = (async () => {
      try {
        const response = await fetch('https://api.frankfurter.dev/v2/rate/inr/usd?providers=ecb', {
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error('INR to USD exchange rate is unavailable');
        const { base, quote, rate, date } = await response.json();
        if (base !== 'INR' || quote !== 'USD' || !Number.isFinite(rate) || rate <= 0 ||
            typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !Number.isFinite(Date.parse(date)) || Date.now() - Date.parse(date) > 7 * 86400000) {
          throw new Error('INR to USD exchange rate is invalid or stale');
        }
        const value = { rate, date };
        cachedRate = { value, expiresAt: Date.now() + rateCacheMs };
        return value;
      } catch {
        const fallbackRes = await fetch('https://open.er-api.com/v6/latest/USD', {
          signal: AbortSignal.timeout(5000),
        });
        if (!fallbackRes.ok) throw new Error('INR to USD exchange rate is unavailable');
        const payload = await fallbackRes.json();
        const inrPerUsd = Number(payload?.rates?.INR);
        if (!Number.isFinite(inrPerUsd) || inrPerUsd <= 0) {
          throw new Error('INR to USD exchange rate is invalid');
        }
        const value = { rate: Number((1 / inrPerUsd).toFixed(6)), date: new Date().toISOString().slice(0, 10) };
        cachedRate = { value, expiresAt: Date.now() + rateCacheMs };
        return value;
      }
    })().finally(() => { rateRequest = undefined; });
  }
  return rateRequest;
}

export function tenantBillingCountry(tenant: BillingTenant): string {
  return tenant.custom_metadata?.country?.trim() || tenant.country?.trim() || 'International';
}

export function tenantBillingCurrency(tenant: BillingTenant) {
  const country = tenantBillingCountry(tenant);
  const isIndia = /^(india|in|ind)$/i.test(country);
  const configured = tenant.custom_metadata?.currency?.trim().toUpperCase();
  const source = configured && /^[A-Z]{3}$/.test(configured) ? configured : 'INR';
  return { source, currency: source === 'INR' && !isIndia ? 'USD' : source, country };
}

export function subscriptionTaxLabel(country: string): string {
  if (/^(india|in|ind)$/i.test(country)) return 'GST';
  if (/^(us|usa|united states(?: of america)?)$/i.test(country)) return 'Sales Tax';
  return 'Tax';
}

export async function getTenantBillingAmounts(tenant: BillingTenant) {
  const { source, currency, country } = tenantBillingCurrency(tenant);
  const exchange = source === currency ? undefined : await loadUsdRate();
  const formatter = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency', currency,
  });
  const decimals = formatter.resolvedOptions().maximumFractionDigits;
  const convert = (amount: number | string) => Number((Number(amount) * (exchange?.rate ?? 1)).toFixed(decimals));
  return {
    currency,
    country,
    exchange,
    format: (amount: number | string) => formatter.format(convert(amount)),
    formatDisplay: (amount: number) => formatter.format(amount),
    pricing: (subtotal: number, taxAmount: number, totalAmount: number) => {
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

export async function getUsdToInrRate(): Promise<{ usd_to_inr: number; inr_to_usd: number; date: string }> {
  try {
    const { rate, date } = await loadUsdRate();
    const usdToInr = rate > 0 ? Number((1 / rate).toFixed(4)) : 92.40;
    return { usd_to_inr: usdToInr, inr_to_usd: rate, date };
  } catch {
    return { usd_to_inr: 92.40, inr_to_usd: Number((1 / 92.40).toFixed(6)), date: new Date().toISOString().slice(0, 10) };
  }
}

export type TenantBillingAmounts = Awaited<ReturnType<typeof getTenantBillingAmounts>>;
