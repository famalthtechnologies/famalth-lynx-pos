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
