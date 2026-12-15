'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const PDFDocument = require('pdfkit');
const { generateInvoicePdf } = require('../services/invoicePdf.service');
const { computeTaxBreakdown } = require('../services/taxEngine.service');
const { getDefaultTaxGroupsForCountry, seedDefaultTaxGroups } = require('../controllers/settings/taxGroup.controller');

test('invoice PDFs use the recorded currency in all three receipt formats', async t => {
    const countries = {
        'United States': 'USD', China: 'CNY', Germany: 'EUR', Japan: 'JPY',
        'United Kingdom': 'GBP', India: 'INR', France: 'EUR', Russia: 'RUB',
        Italy: 'EUR', Canada: 'CAD',
    };

    const rendered = [];
    const original = PDFDocument.prototype.text;
    PDFDocument.prototype.text = function (value, ...args) {
        rendered.push(String(value));
        return original.call(this, value, ...args);
    };
    t.after(() => { PDFDocument.prototype.text = original; });

    for (const [country, currency] of Object.entries(countries)) {
        for (const format of ['A4', 'A5', 'THERMAL_80']) {
            rendered.length = 0;
            const pdf = await generateInvoicePdf({
                sale_no: 'AUDIT-1',
                sale_date: new Date('2026-12-15'),
                billing_country: country,
                bill_format: format,
                currency_code: currency,
                customer_name: 'Fixture Business',
                property_name: 'Fixture Outlet',
                local_tax_snapshot: {
                    legal_name: 'Recorded Merchant', address: 'Recorded Address', region: 'REGION',
                    registration: 'REG-123', lines: [{ base: 100, recorded_tax: 8,
                        components: [{ code: 'TAX', label: 'Local tax', rate: 8, amount: 8 }] }],
                },
                total_tax: 8,
                sub_total: 100,
                net_amount: 108,
            }, [{ item_name: 'Fixture Item', qty: 1, rate: 100, line_total: 100, hsn_code: 'fixture-hsn' }]);
            const caseName = `${country} ${format}`;
            assert.equal(pdf.subarray(0, 4).toString(), '%PDF', caseName);
            assert.ok(rendered.some(value => value.includes(currency)), caseName);
            const formattedTax = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' }).format(8);
            assert.ok(rendered.includes(formattedTax), caseName);
            assert.ok(rendered.some(value => /recorded merchant/i.test(value)), caseName);
            assert.ok(rendered.some(value => value.includes('REG-123')), caseName);
            assert.ok(rendered.includes('Tax region: REGION'), caseName);
            if (country !== 'India') {
                assert.ok(!rendered.some(value => /₹|\bINR\b|\b(?:CGST|SGST|IGST|GSTIN|HSN)\b|fixture-hsn/.test(value)), caseName);
            }
        }
    }

    for (const format of ['A4', 'A5', 'THERMAL_80']) {
        rendered.length = 0;
        await generateInvoicePdf({
            sale_no: 'JP-1', currency_code: 'JPY', billing_country: 'Japan', bill_format: format,
            total_tax: 280, sub_total: 3000, net_amount: 3280,
            tax_breakup: [
                { code: 'JCT', label: 'Consumption Tax (8%)', rate: '8', taxable_amount: '1000', tax_amount: '80' },
                { code: 'JCT', label: 'Consumption Tax 10%', rate: 10, taxableAmount: 2000, taxAmount: 200 },
            ],
        }, []);
        assert.ok(rendered.some(value => /Consumption Tax 8%.*1,000.*80/.test(value)), format);
        assert.ok(rendered.some(value => /Consumption Tax 10%.*2,000.*200/.test(value)), format);
        assert.ok(rendered.some(value => /JPY\s+280/.test(value)), format);
    }
});

test('US tax uses the configured combined rate or explicit components', () => {
    const configured = { taxableAmount: 100, taxType: 'US_SALES_TAX', taxPercent: 8.25 };
    assert.deepEqual(computeTaxBreakdown(configured).map(row => [row.code, row.tax_amount]), [['SALES_TAX', 8.25]]);
    assert.deepEqual(computeTaxBreakdown({
        ...configured,
        taxGroupComponents: [{ component_code: 'STATE', rate: 6.25 }, { component_code: 'COUNTY', rate: 2 }],
    }).map(row => [row.code, row.tax_amount]), [['STATE', 6.25], ['COUNTY', 2]]);
});

test('unsupported jurisdictions have no seed rates and cannot overwrite existing groups', async () => {
    for (const country of ['USA', 'China', 'Japan', 'France', 'Russia', 'Italy', 'Canada', 'EU', undefined]) {
        assert.deepEqual(getDefaultTaxGroupsForCountry(country), [], country);
    }
    const req = { body: { country: 'USA', outlet_id: 1, overwrite: true } };
    const res = {
        status(code) { assert.equal(code, 422); return this; },
        json(body) { assert.equal(body.success, false); return body; },
    };
    assert.equal((await seedDefaultTaxGroups(req, res)).success, false);
});
