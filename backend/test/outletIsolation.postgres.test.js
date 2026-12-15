'use strict';

// Run against an in-memory PostgreSQL database. PGLITE_DIST may point to a temporary install.
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Sequelize, QueryTypes } = require('sequelize');
const { injectReplacements } = require('sequelize/lib/utils/sql');
const dist = process.env.PGLITE_DIST || path.dirname(require.resolve('@electric-sql/pglite'));
const { PGlite } = require(path.join(dist, 'index.cjs'));
const { pgcrypto } = require(path.join(dist, 'contrib/pgcrypto.cjs'));
const { uuid_ossp } = require(path.join(dist, 'contrib/uuid_ossp.cjs'));
const migrations = require('../utils/migrations').default;
const { dialect } = new Sequelize('postgres://localhost/fixture', { logging: false });

// Supply the test database explicitly to MCP. Never load the deployment connection.
const modelPath = require.resolve('../db/models');
require.cache[modelPath] = { id: modelPath, loaded: true, exports: {} };
const { executeTool, MCP_TOOLS } = require('../services/mcp.service');
const notes = require('../controllers/notes/userNote.controller');
const ai = require('../services/ai.service');
ai.analyzeDatasetSummary = async (_question, dataset) => dataset;
const analytics = require('../controllers/report/analytics.controller');

function adapter(pg) {
    return {
        QueryTypes,
        async query(sql, options = {}) {
            const connection = options.transaction || pg;
            const text = injectReplacements(sql, dialect, options.replacements);
            const result = options.bind ? await connection.query(text, options.bind)
                : (await connection.exec(text)).at(-1);
            const rows = result?.rows ?? [];
            return options.type === QueryTypes.SELECT ? rows : [rows, result];
        },
        transaction: fn => pg.transaction(fn),
    };
}

async function invoke(handler, db, outletId, { body = {}, query = {}, params = {} } = {}) {
    const response = {
        code: 200,
        status(code) { this.code = code; return this; },
        json(data) { this.data = data; return this; },
        send(data) { this.data = data; return this; },
        setHeader() {},
    };
    await handler({ propertyDb: db, user: { outlet_id: outletId, id: outletId }, body, query, params }, response);
    return response;
}

test('outlet isolation with synthetic records on the full migrated PostgreSQL schema', async t => {
    const pg = new PGlite({ extensions: { pgcrypto, 'uuid-ossp': uuid_ossp } });
    t.after(() => pg.close());
    const db = adapter(pg);

    await t.test('all migration definitions execute on an empty database', async () => {
        for (const migration of migrations) {
            try {
                await migration.up(db);
            } catch (error) {
                await pg.exec('ROLLBACK');
                throw new Error(`Migration ${migration.version}: ${error.message}`, { cause: error });
            }
        }
    });

    const [[catalog]] = await db.query(`
        SELECT count(*)::int AS tables,
            count(*) FILTER (WHERE relrowsecurity)::int AS row_security_tables
        FROM pg_class
        WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
    `);
    const [[constraints]] = await db.query(`
        SELECT count(*)::int AS foreign_keys
        FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace
    `);
    t.diagnostic(JSON.stringify({ migrations: migrations.length, ...catalog, ...constraints }));
    const [[a, b]] = await db.query(
        "INSERT INTO outlets(outlet_code,outlet_name) VALUES ('ISO_A','Outlet A'),('ISO_B','Outlet B') RETURNING id",
    );

    await t.test('outlet tax settings, sale snapshots and credit note reporting are scoped', async () => {
        const { getLocalTaxReport, saveLocalTaxSettings } = require('../controllers/settings/localTax.controller');
        const { localTaxSnapshot } = require('../services/localTax.service');
        const handler = action => (req, res) => action({ ...req, user: { ...req.user, role: 'ADMIN' } }, res);
        await db.query('UPDATE outlets SET country = $1 WHERE id = $2', { bind: ['Canada', a.id] });
        const policy = { enabled: true, region: 'ON', legal_name: 'Fixture Merchant', address: 'Fixture Road',
            registration: 'FIXTURE', rules: [{ region: 'ON', from: '2026-01-01', treatment: 'TAXABLE',
                components: [{ code: 'HST', label: 'HST', rate: 13 }] }] };
        const saved = await invoke(handler(saveLocalTaxSettings), db, a.id, { body: { ...policy, outlet_id: b.id } });
        assert.equal(saved.code, 200);
        const snapshot = localTaxSnapshot(saved.data.data, {
            date: new Date('2026-12-10T15:00:00Z'), invoiceNumber: 'LOCAL-1',
            lines: [{ itemId: 999, category: 'RET', name: 'Fixture', amount: 100,
                discount: 0, recordedTax: 13, recordedBase: 100, inclusive: false,
                recordedParts: [{ code: 'HST', rate: 13, tax_amount: 13 }] }],
        });
        await assert.rejects(db.query(
            "INSERT INTO sales_headers(outlet_id,sale_no,status) VALUES ($1,'UNCHECKED','COMPLETED')",
            { bind: [a.id] },
        ), /validates the outlet tax rules/);
        const [[sale]] = await db.query(
            "INSERT INTO sales_headers(outlet_id,sale_no,sale_date,status,local_tax_snapshot) VALUES ($1,'LOCAL-1','2026-12-10','COMPLETED',$2) RETURNING id",
            { bind: [a.id, JSON.stringify(snapshot)] },
        );
        const [[credit]] = await db.query(`
            INSERT INTO sales_credit_notes (outlet_id,sale_id,credit_note_no,credit_note_date,items)
            VALUES ($1,$2,'LOCAL-CN-1','2026-12-11',$3)
            RETURNING local_tax_snapshot
        `, { bind: [a.id, sale.id, JSON.stringify([{ item_id: 999, taxable_amount: 50, tax_amount: 6.5,
            tax_breakup: [{ code: 'HST', rate: 13, tax_amount: 6.5 }] }])] });
        assert.equal(credit.local_tax_snapshot.registration, 'FIXTURE');
        await invoke(handler(saveLocalTaxSettings), db, a.id, { body: { ...policy, enabled: false, registration: 'CHANGED' } });
        const query = { from: '2026-12-01', to: '2026-12-31', outlet_id: a.id };
        const own = await invoke(handler(getLocalTaxReport), db, a.id, { query });
        assert.equal(own.code, 200);
        assert.deepEqual(own.data.data.map(row => [row.document, row.tax]), [['SALE', 13], ['CREDIT_NOTE', -6.5]]);
        assert.equal(own.data.totals.length, 1);
        assert.equal(own.data.totals[0].tax, 6.5);
        const foreign = await invoke(handler(getLocalTaxReport), db, b.id, { query });
        assert.deepEqual(foreign.data.data, []);
        const staff = await invoke(getLocalTaxReport, db, a.id, { query });
        assert.equal(staff.code, 403);
        await db.query('UPDATE outlets SET country = NULL, local_tax_settings = NULL WHERE id = $1', { bind: [a.id] });
    });

    await t.test('legacy simulator entries are corrected without modifying real filing acknowledgements', async () => {
        await db.query(`
            INSERT INTO tax_filing_logs (outlet_id, filing_type, return_period, status, ack_number)
            VALUES ($1, 'GSTR1', '122026', 'FILED', 'GSTN-ACK-FIXTURE-1234'),
                   ($1, 'GSTR1', '122026', 'FILED', 'AA2712260000001'),
                   ($1, 'GSTR1', '122026', DEFAULT, NULL)
        `, { bind: [a.id] });
        await migrations.find(migration => migration.version === 168).up(db);
        const [logs] = await db.query('SELECT ack_number, status FROM tax_filing_logs ORDER BY id');
        assert.deepEqual(logs.map(row => row.status), ['SIMULATED', 'FILED', 'PENDING']);

        const controller = require('../controllers/finance/taxCompliance.controller');
        const response = await invoke(controller.fileGstr1ViaGsp, {
            query() { assert.fail('Filing without a provider must not write filing history'); },
        }, a.id);
        assert.equal(response.code, 503);
        assert.equal(response.data.success, false);
        assert.equal(response.data.ack_number, undefined);

        const draft = await invoke(controller.exportGstr1Json, db, a.id, {
            query: { gstin: '27ABCDE1234F1Z5' },
        });
        assert.equal(draft.code, 422);
        assert.match(draft.data.error, /registered GSTIN/);

        await db.query('INSERT INTO tax_compliance_configs (outlet_id, gstin) VALUES ($1, $2), ($3, $4)',
            { bind: [a.id, '27ABCDE1234F1Z5', b.id, '29FGHIJ6789K1Z3'] });
        const query = { outlet_id: b.id, gstin: '29FGHIJ6789K1Z3', from_date: '2026-12-01', to_date: '2026-12-31' };
        const exportDb = {
            ...db,
            models: {
                sales_headers: {
                    findAll(options) { assert.equal(options.where.outlet_id, a.id); return []; },
                },
                sales_items: {},
            },
        };
        const ownDraft = await invoke(controller.exportGstr1Json, exportDb, a.id, { query });
        assert.equal(ownDraft.code, 200);
        assert.equal(JSON.parse(ownDraft.data).gstin, '27ABCDE1234F1Z5');
        exportDb.models.sales_headers.findAll = () => [{ sale_no: 'A-1', sale_date: '2026-12-02', items: [{}] }];
        const incompleteDraft = await invoke(controller.exportGstr1Json, exportDb, a.id, { query });
        assert.equal(incompleteDraft.code, 422);
        assert.match(incompleteDraft.data.error, /HSN or SAC/);
    });
    const [[itemA, itemB]] = await db.query(
        "INSERT INTO item_master(outlet_id,item_code,item_name,item_group,sub_category,unit) VALUES ($1,'A','A marker','Fixture','Fixture','EA'),($2,'B','B marker','Fixture','Fixture','EA') RETURNING id",
        { bind: [a.id, b.id] },
    );
    const [[saleA, saleB]] = await db.query(
        "INSERT INTO sales_headers(outlet_id,sale_no,sale_date,customer_name,net_amount) VALUES ($1,'A-1',now(),'Customer A',23),($2,'B-1',now(),'Customer B',71) RETURNING id",
        { bind: [a.id, b.id] },
    );
    await db.query(
        "INSERT INTO sales_items(sale_id,item_id,item_code,item_name,qty,rate,amount,net_amount) VALUES ($1,$2,'A','A marker',1,23,23,23),($3,$4,'B','B marker',1,71,71,71)",
        { bind: [saleA.id, itemA.id, saleB.id, itemB.id] },
    );

    await t.test('all 10 audited countries use local currency snapshots and appropriate tax components', async () => {
        const { localizeSaleTax, outletCountryProfile } = require('../utils/outletCountry');
        const countries = [
            ['United States', 'USD', 'Sales Tax'], ['China', 'CNY', 'VAT'],
            ['Germany', 'EUR', 'VAT'], ['Japan', 'JPY', 'Consumption Tax'],
            ['United Kingdom', 'GBP', 'VAT'], ['India', 'INR', 'GST'],
            ['France', 'EUR', 'VAT'], ['Russia', 'RUB', 'VAT'],
            ['Italy', 'EUR', 'VAT'], ['Canada', 'CAD', 'GST/HST'],
        ];
        const migratedGst = [
            { code: 'CGST', rate: 4.125, taxAmount: 4.13 },
            { code: 'SGST', rate: 4.125, taxAmount: 4.12 },
        ];
        for (const [index, [country, expectedCurrency, label]] of countries.entries()) {
            const [[outlet]] = await db.query(
                'INSERT INTO outlets(outlet_code,outlet_name,country) VALUES ($1,$2,$2) RETURNING id',
                { bind: [`CURRENCY_${index}`, country] },
            );
            const [[sale]] = await db.query(
                "INSERT INTO sales_headers(outlet_id,sale_no,sale_date,net_amount) VALUES ($1,'CURRENCY-1',now(),108.25) RETURNING id,currency_code,net_amount,billing_country,billing_tax_mode",
                { bind: [outlet.id] },
            );
            assert.equal(sale.currency_code, expectedCurrency, country);
            assert.equal(Number(sale.net_amount), 108.25, country);
            assert.equal(sale.billing_country, country);
            if (country !== 'India') assert.equal(sale.billing_tax_mode, 'EXCLUSIVE');
            assert.equal(outletCountryProfile(country).base_currency_code, expectedCurrency);
            const tax = localizeSaleTax(country, migratedGst, 8.25, 100, 8.25);
            if (country === 'India') {
                assert.deepEqual(tax, migratedGst);
            } else {
                assert.equal(tax.length, 1, country);
                assert.equal(tax[0].label, label, country);
                assert.equal(tax[0].taxAmount, 8.25, country);
                assert.deepEqual(localizeSaleTax(country, [], 0, 100, 0), []);
            }
            // New settings affect new transactions. A reprint must retain the original currency.
            await db.query(
                "INSERT INTO system_settings(outlet_id,billing_country,base_currency_code) VALUES ($1,$2,'GBP')",
                { bind: [outlet.id, country] },
            );
            const [[original]] = await db.query(
                'SELECT currency_code FROM sales_headers WHERE id=$1', { bind: [sale.id] },
            );
            assert.equal(original.currency_code, expectedCurrency);
            const [[newSale]] = await db.query(
                "INSERT INTO sales_headers(outlet_id,sale_no,sale_date,net_amount) VALUES ($1,'CURRENCY-2',now(),108.25) RETURNING currency_code",
                { bind: [outlet.id] },
            );
            assert.equal(newSale.currency_code, 'GBP');
        }
        const local = [{ code: 'STATE', label: 'State Sales Tax' }, { code: 'LOCAL', label: 'Local Sales Tax' }];
        assert.deepEqual(localizeSaleTax('United States', local, 8.25, 100, 8.25), local);
        const canada = [{ code: 'GST', label: 'GST', taxType: 'GST' }, { code: 'PST', label: 'PST' }];
        assert.deepEqual(localizeSaleTax('Canada', canada, 12, 100, 12), canada);
        const [[unknown]] = await db.query(
            "INSERT INTO sales_headers(outlet_id,sale_no,sale_date) VALUES ($1,'UNKNOWN-CURRENCY',now()) RETURNING currency_code",
            { bind: [a.id] },
        );
        assert.equal(unknown.currency_code, null);
    });

    await t.test('Analytics reads only the signed-in outlet, including joined sale items and cached exports', async () => {
        for (const [outlet, ownText, otherText] of [[a, 'A marker', 'B marker'], [b, 'B marker', 'A marker']]) {
            const report = await invoke(analytics.executeNaturalLanguageQuery, db, outlet.id, {
                body: { question: 'Top customer items' }, query: { outlet_id: 'ALL' },
            });
            assert.equal(report.code, 200, JSON.stringify(report.data));
            assert.ok(JSON.stringify(report.data.sampleRows).includes(ownText));
            assert.ok(!JSON.stringify(report.data.sampleRows).includes(otherText));
            const other = outlet === a ? b : a;
            for (const exportReport of [analytics.exportQueryCsv, analytics.exportQueryPdf]) {
                const result = await invoke(exportReport, db, other.id, { query: { cacheId: report.data.cacheId } });
                assert.equal(result.code, 404);
            }
            const ownExport = await invoke(analytics.exportQueryCsv, db, outlet.id, { query: { cacheId: report.data.cacheId } });
            assert.equal(ownExport.code, 200);
            assert.ok(ownExport.data.includes(ownText));
        }
    });

    await t.test('MCP rejects foreign outlet selectors and foreign linked item references', async () => {
        const run = (tool, args) => executeTool(db, { primaryOutletId: a.id, allowedOutletIds: [a.id, b.id] }, tool, args);
        for (const { name } of MCP_TOOLS) {
            for (const field of ['outletId', 'outlet_id']) {
                await assert.rejects(run(name, { [field]: b.id }), /authenticated outlet/);
            }
        }
        const promo = { action: 'ADD_PROMO_RULE', promoName: 'Audit fixture promo' };
        await assert.rejects(run('manage_pricing_and_promos', { ...promo, targetItemId: itemB.id }), /not found in this outlet/);
        const result = await run('manage_pricing_and_promos', { ...promo, targetItemId: itemA.id });
        assert.equal(result.promoRule.outlet_id, a.id);
        assert.equal(result.promoRule.target_item_id, itemA.id);
    });

    await t.test('MCP sale detail scopes linked lines by their sale and receiving rejects a foreign supplier', async () => {
        const [[supplierB]] = await db.query(
            "INSERT INTO supplier_master(outlet_id,supplier_code,supplier_name,address,phone) VALUES ($1,'B','Supplier B','Fixture','0000000000') RETURNING id",
            { bind: [b.id] },
        );
        const run = (outlet, tool, args) => executeTool(db, outlet.id, tool, args);
        for (const [outlet, own, foreign, marker] of [[a, saleA, saleB, 'A marker'], [b, saleB, saleA, 'B marker']]) {
            const detail = await run(outlet, 'get_order_details', { orderId: own.id });
            assert.deepEqual(detail.items.map(row => row.name), [marker]);
            await assert.rejects(run(outlet, 'get_order_details', { orderId: foreign.id }), /not accessible/);
        }
        await assert.rejects(run(a, 'create_receiving', { supplierId: supplierB.id }), /Supplier not found/);
    });

    await t.test('Notes cannot edit or delete the other outlet and inserts stay with the caller', async () => {
        const first = await invoke(notes.createNote, db, a.id, { body: { title: 'A note', outlet_id: b.id } });
        const second = await invoke(notes.createNote, db, b.id, { body: { title: 'B note', outlet_id: a.id } });
        assert.equal(first.data.data.outlet_id, a.id);
        assert.equal(second.data.data.outlet_id, b.id);
        for (const [owner, foreignNote] of [[a, second.data.data], [b, first.data.data]]) {
            const params = { id: foreignNote.id };
            assert.equal((await invoke(notes.updateNote, db, owner.id, { params, body: { title: 'Changed' } })).code, 404);
            assert.equal((await invoke(notes.permanentDelete, db, owner.id, { params })).code, 404);
        }
    });
});
