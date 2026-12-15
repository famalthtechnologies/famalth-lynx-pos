import { outletCountryProfile } from '../utils/outletCountry';

export class LocalTaxError extends Error {}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const key = (value: unknown) => text(value).toUpperCase();
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export function isTaxDate(value: string) {
    if (!datePattern.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

interface TaxComponent { code: string; label: string; rate: number }
interface TaxRule {
    region: string;
    category: string;
    from: string;
    until: string;
    inclusive: boolean;
    treatment: 'TAXABLE' | 'ZERO_RATED' | 'EXEMPT';
    components: TaxComponent[];
}

export function validateLocalTaxSettings(input: any) {
    const region = key(input?.region);
    const legalName = text(input?.legal_name);
    const address = text(input?.address);
    const registration = text(input?.registration);
    const prefix = key(input?.invoice_prefix);
    const exemptCustomers = Array.isArray(input?.exempt_customers) ? [...new Set<string>(input.exempt_customers.map(key).filter(Boolean))] : [];
    const enabled = input?.enabled === true;
    if (region.length > 64 || legalName.length > 160 || registration.length > 80 || address.length > 500 ||
        !/^[A-Z0-9-]{0,24}$/.test(prefix) || exemptCustomers.length > 100 ||
        exemptCustomers.some(id => id.length > 80)) throw new LocalTaxError('Review the outlet tax details.');
    if (enabled && !(region && legalName && address)) throw new LocalTaxError('Enter the region, legal business name and legal address before enabling rules.');
    if (!Array.isArray(input?.rules) || input.rules.length > 200) throw new LocalTaxError('Provide up to 200 tax rules.');
    const rules: TaxRule[] = input.rules.map((row: any, index: number) => {
        const ruleRegion = key(row?.region);
        const category = key(row?.category);
        const from = text(row?.from);
        const until = text(row?.until);
        const treatment = key(row?.treatment) as TaxRule['treatment'];
        if (!ruleRegion || ruleRegion.length > 64 || category.length > 100 || !isTaxDate(from) ||
            (until && (!isTaxDate(until) || from > until)) ||
            !['TAXABLE', 'ZERO_RATED', 'EXEMPT'].includes(treatment) ||
            !Array.isArray(row?.components) || row.components.length > 8) {
            throw new LocalTaxError(`Review the region, effective dates and treatment on tax rule ${index + 1}.`);
        }
        const components: TaxComponent[] = row.components.map((part: any) => {
            const code = key(part?.code);
            const label = text(part?.label);
            const rate = Number(part?.rate);
            if (!/^[A-Z0-9_-]{1,24}$/.test(code) || !label || label.length > 70 ||
                part?.rate == null || part.rate === '' || !Number.isFinite(rate) || rate <= 0 || rate > 100 ||
                Math.abs(rate * 10000 - Math.round(rate * 10000)) > 1e-7) {
                throw new LocalTaxError(`Review the components on tax rule ${index + 1}.`);
            }
            return { code, label, rate };
        });
        if ((treatment === 'TAXABLE') !== Boolean(components.length) ||
            new Set(components.map(part => part.code)).size !== components.length) {
            throw new LocalTaxError(`Tax rule ${index + 1} needs unique components for a taxable sale and zero components for an exempt or zero-rated sale.`);
        }
        return { region: ruleRegion, category, from, until, inclusive: row.inclusive === true, treatment, components };
    });
    for (const [index, rule] of rules.entries()) {
        if (rules.slice(0, index).some(other => other.region === rule.region && other.category === rule.category &&
            (!other.until || other.until >= rule.from) && (!rule.until || rule.until >= other.from))) {
            throw new LocalTaxError('Two rules for the same region and category have overlapping dates.');
        }
    }
    if (enabled && !rules.length) throw new LocalTaxError('Create a rule before enabling local tax.');
    return { enabled, region, legal_name: legalName, address, registration, invoice_prefix: prefix, exempt_customers: exemptCustomers, rules };
}

export async function loadLocalTaxSettings(db: any, outletId: number, transaction?: any) {
    const [row] = await db.query(`
        SELECT o.country, o.local_tax_settings, s.time_zone, s.billing_country
        FROM outlets o
        LEFT JOIN system_settings s ON s.outlet_id = o.id
        WHERE o.id = :outletId
    `, {
        replacements: { outletId }, transaction, type: 'SELECT',
    });
    if (!row) return null;
    const profile = outletCountryProfile(row.country);
    const configuredCountry = outletCountryProfile(row.billing_country).billing_country;
    const timeZone = configuredCountry === profile.billing_country ? row.time_zone : null;
    return { country: row.country, time_zone: timeZone, ...row.local_tax_settings } as
        ReturnType<typeof validateLocalTaxSettings> & { country: string; time_zone?: string };
}

interface CheckoutLine {
    itemId?: number;
    category: string;
    name: string;
    amount: number;
    discount: number;
    recordedTax: number;
    recordedBase: number;
    inclusive: boolean;
    recordedParts?: any[];
}

export function deliveryTaxRegion(address: unknown) {
    return text(address).match(/(?:^|[\n,])\s*tax region\s*:\s*([^\n,]+)\s*$/i)?.[1] || '';
}

export function prorateRecordedMoney(amount: number, priorQuantity: number, nextQuantity: number,
    originalQuantity: number, currency: string) {
    const precision = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
    const units = 10 ** precision;
    const roundAt = (quantity: number) => Math.round(amount * units * Math.min(quantity, originalQuantity) / originalQuantity + 1e-8);
    return (roundAt(priorQuantity + nextQuantity) - roundAt(priorQuantity)) / units;
}

export function resolveLocalTaxRules(settings: NonNullable<Awaited<ReturnType<typeof loadLocalTaxSettings>>>,
    sale: { date: Date; destination?: string; customerTaxId?: string }, categories: string[]) {
    const profile = outletCountryProfile(settings.country);
    if (!profile.billing_country || !Number.isFinite(sale.date.getTime())) throw new LocalTaxError('Enter the outlet country and a valid sale date.');
    const timeZone = settings.time_zone || profile.time_zone;
    let day: string;
    try {
        day = new Intl.DateTimeFormat('sv-SE', {
            timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(sale.date);
    } catch {
        throw new LocalTaxError('Configure a valid outlet time zone before collecting tax.');
    }
    const region = sale.destination === undefined ? settings.region : key(sale.destination);
    if (!region) throw new LocalTaxError('Set the delivery tax region before taking payment.');
    const active = settings.rules.filter(rule => rule.region === region && rule.from <= day && (!rule.until || rule.until >= day));
    const exempt = Boolean(key(sale.customerTaxId)) && settings.exempt_customers.includes(key(sale.customerTaxId));
    const rules = categories.map(value => {
        const category = key(value);
        const rule = active.find(entry => entry.category === category) || active.find(entry => !entry.category);
        if (!rule) throw new LocalTaxError(`No tax rule covers the item group ${category || '(unspecified)'} in ${region} on ${day}.`);
        return exempt ? { ...rule, treatment: 'EXEMPT' as const, components: [] } : rule;
    });
    return { profile, day, region, rules, timeZone };
}

export function localChargeLines(charges: any[], taxTotal: number): CheckoutLine[] {
    const lines = charges.filter(charge => Number(charge.amount) > 0).map(charge => {
        const parts = Array.isArray(charge.tax_breakup) ? charge.tax_breakup : [];
        const amount = Number(charge.amount);
        return { name: String(charge.name || 'Charge'), category: 'CHARGES', amount,
            discount: 0, recordedBase: amount, inclusive: false, recordedParts: parts,
            recordedTax: parts.length ? parts.reduce((sum, part) => sum + Number(part.tax_amount ?? part.taxAmount ?? 0), 0)
                : charge.taxable ? Math.round(amount * Number(charge.tax_percent || 0)) / 100 : 0 };
    });
    if (Math.abs(lines.reduce((sum, line) => sum + line.recordedTax, 0) - taxTotal) > 1e-7) {
        throw new LocalTaxError('The saved charge tax does not match the checkout charge breakdown.');
    }
    return lines;
}

export function localTaxSnapshot(settings: NonNullable<Awaited<ReturnType<typeof loadLocalTaxSettings>>>,
    sale: { date: Date; destination?: string; customerTaxId?: string; invoiceNumber?: string; currency?: string; lines: CheckoutLine[] }) {
    const { profile, day, region: jurisdiction, rules, timeZone } = resolveLocalTaxRules(settings, sale, sale.lines.map(line => line.category));
    if (settings.invoice_prefix && !key(sale.invoiceNumber).startsWith(settings.invoice_prefix)) {
        throw new LocalTaxError(`The invoice number must start with ${settings.invoice_prefix}. Review the outlet’s numbering settings.`);
    }
    const currency = sale.currency && sale.currency !== 'XXX' ? sale.currency : profile.base_currency_code;
    if (currency === 'XXX') throw new LocalTaxError('Configure an outlet currency before collecting tax.');
    const precision = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
    const units = 10 ** precision;
    const entries = sale.lines.map((line, index) => {
        const category = key(line.category);
        const rule = rules[index];
        const { treatment, components } = rule;
        if (components.length && line.inclusive !== rule.inclusive) {
            throw new LocalTaxError(`Set the price tax mode for ${line.name} to ${rule.inclusive ? 'inclusive' : 'exclusive'}.`);
        }
        const rate = components.reduce((total, part) => total + part.rate, 0);
        const price = Math.max(0, line.amount - line.discount);
        const base = rule.inclusive ? price / (1 + rate / 100) : price;
        const parts = components.map(part => ({ ...part, amount: base * part.rate / 100 }));
        return { line, category, treatment, base, parts, rule_from: rule.from, rule_until: rule.until };
    });
    // Allocate rounded invoice-level tax down to lines so exports, returns and totals reconcile.
    const running = new Map<string, number>();
    return {
        country: profile.billing_country, currency, region: jurisdiction, date: day, time_zone: timeZone,
        legal_name: settings.legal_name, address: settings.address, registration: settings.registration,
        lines: entries.map(entry => {
            const components = entry.parts.map(part => {
                const bucket = JSON.stringify([part.code, part.rate]);
                const previous = running.get(bucket) || 0;
                const next = previous + part.amount * units;
                running.set(bucket, next);
                return { ...part, amount: (Math.round(next + 1e-8) - Math.round(previous + 1e-8)) / units };
            });
            const expected = components.reduce((total, part) => total + part.amount, 0);
            const taxable = entry.treatment === 'TAXABLE';
            if (Math.round(entry.line.recordedTax * units + 1e-8) !== Math.round(expected * units + 1e-8) ||
                (taxable && Math.round(entry.line.recordedBase * units) !== Math.round(entry.base * units))) {
                throw new LocalTaxError(`The checkout tax for ${entry.line.name} differs from the configured rule (${currency} ${expected.toFixed(precision)}). Review the item or charge tax group before finalizing.`);
            }
            if (expected !== 0 && components.some(part => !(entry.line.recordedParts || []).some(saved =>
                key(saved.code) === part.code && Number(saved.rate) === part.rate &&
                Math.round(Number(saved.tax_amount ?? saved.taxAmount) * units + 1e-8) ===
                    Math.round(part.amount * units + 1e-8)))) {
                throw new LocalTaxError(`The checkout tax components for ${entry.line.name} do not match the configured rule.`);
            }
            return { item_id: entry.line.itemId, category: entry.category, treatment: entry.treatment,
                base: Math.round(entry.base * units + 1e-8) / units, recorded_tax: expected, discount: entry.line.discount,
                rule_from: entry.rule_from, rule_until: entry.rule_until, components };
        }),
    };
}
