'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { deliveryTaxRegion, localTaxSnapshot, prorateRecordedMoney, validateLocalTaxSettings } = require('../services/localTax.service');

const baseRule = {
    region: 'REGION A', from: '2026-01-01', category: '', treatment: 'TAXABLE', inclusive: false,
    components: [{ code: 'LOCAL', label: 'Local tax', rate: 10 }],
};
const settings = validateLocalTaxSettings({
    enabled: true, region: 'Region A', legal_name: 'Test Merchant', address: 'Test Address', registration: 'TEST-123',
    rules: [baseRule, { ...baseRule, category: 'GROCERY', treatment: 'ZERO_RATED', components: [] },
        { ...baseRule, region: 'REGION B', inclusive: true }],
});
const line = { itemId: 1, name: 'Test item', category: 'RETAIL', amount: 100, discount: 20,
    recordedTax: 8, recordedBase: 80, inclusive: false,
    recordedParts: [{ code: 'LOCAL', rate: 10, tax_amount: 8 }] };
const sale = { date: new Date('2026-06-01T12:00:00Z'), invoiceNumber: 'SALE-1', lines: [line] };

test('local tax rules snapshot the original rate and currency for all ten countries', () => {
    for (const [country, currency] of Object.entries({
        India: 'INR', 'United States': 'USD', China: 'CNY', Germany: 'EUR', Japan: 'JPY',
        'United Kingdom': 'GBP', France: 'EUR', Russia: 'RUB', Italy: 'EUR', Canada: 'CAD',
    })) {
        const recorded = localTaxSnapshot({ ...settings, country }, sale);
        assert.equal(recorded.currency, currency);
        assert.equal(recorded.lines[0].components[0].rate, 10);
        assert.equal(recorded.lines[0].recorded_tax, 8);
        assert.equal(recorded.lines[0].discount, 20);
    }
});

test('tax rules enforce region, effective date, item groups and explicit exemption', () => {
    const outlet = { ...settings, country: 'Canada', exempt_customers: ['EXEMPT-ID'] };
    assert.equal(deliveryTaxRegion('33 Example Street, Tax region: Region B'), 'Region B');
    assert.equal(deliveryTaxRegion('33 Example Street, Region B'), '');
    assert.equal(localTaxSnapshot(outlet, {
        ...sale, destination: 'Region B', lines: [{ ...line, amount: 110, discount: 0,
            recordedTax: 10, recordedBase: 100, inclusive: true, recordedParts: [{ code: 'LOCAL', rate: 10, tax_amount: 10 }] }],
    }).region, 'REGION B');
    const recorded = localTaxSnapshot(outlet, {
        ...sale, lines: [{ ...line, category: 'GROCERY', recordedTax: 0, recordedBase: 0 }],
    });
    assert.equal(recorded.lines[0].treatment, 'ZERO_RATED');
    assert.equal(recorded.lines[0].base, 80);
    assert.equal(localTaxSnapshot(outlet, {
        ...sale, customerTaxId: 'exempt-id', lines: [{ ...line, recordedTax: 0, recordedBase: 0 }],
    }).lines[0].treatment, 'EXEMPT');
    assert.throws(() => localTaxSnapshot(outlet, { ...sale, destination: '' }), /delivery tax region/);
    assert.throws(() => localTaxSnapshot(outlet, { ...sale, date: new Date('2025-01-01') }), /No tax rule/);
    assert.throws(() => localTaxSnapshot(outlet, { ...sale, customerTaxId: 'UNLISTED', lines: [
        { ...line, recordedTax: 0 },
    ] }), /differs/);
    assert.throws(() => validateLocalTaxSettings({ ...settings, rules: [baseRule, baseRule] }), /overlapping/);
});

test('rounding by tax component and rate reconciles fractional yen across lines', () => {
    const items = [0, 1, 0].map(recordedTax => ({
        ...line, amount: 4, discount: 0, recordedBase: 4, recordedTax,
        recordedParts: [{ code: 'LOCAL', rate: 10, tax_amount: recordedTax }],
    }));
    const snapshot = localTaxSnapshot({ ...settings, country: 'Japan' }, { ...sale, lines: items });
    assert.deepEqual(snapshot.lines.map(entry => entry.recorded_tax), [0, 1, 0]);
});

test('partial credit notes never lose or duplicate rounded tax from the original sale', () => {
    assert.deepEqual([0, 1, 2].map(index => prorateRecordedMoney(1, index, 1, 3, 'JPY')), [0, 1, 0]);
    assert.deepEqual([0, 1, 2].map(index => prorateRecordedMoney(0.02, index, 1, 3, 'CAD')), [0.01, 0, 0.01]);
});
