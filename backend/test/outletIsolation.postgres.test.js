'use strict';

// Run against an in-memory PostgreSQL database. PGLITE_DIST may point to a temporary install.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Op, Sequelize, QueryTypes } = require('sequelize');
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

async function invoke(handler, db, outletId, { body = {}, query = {}, params = {}, user = {} } = {}) {
    const response = {
        code: 200,
        status(code) { this.code = code; return this; },
        json(data) { this.data = data; return this; },
        send(data) { this.data = data; return this; },
        setHeader() {},
    };
    await handler({ propertyDb: db, user: { outlet_id: outletId, id: outletId, ...user }, body, query, params }, response);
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

    await t.test('the migrated schema covers every column in the active property ORM registry', async () => {
        const modelDb = new Sequelize('postgres://localhost/fixture', { logging: false });
        const propertyDbPath = require.resolve('../db/propertyDb');
        const originalPropertyDb = require.cache[propertyDbPath];
        const originalModels = require.cache[modelPath];
        try {
            require.cache[propertyDbPath] = { id: propertyDbPath, loaded: true, exports: modelDb };
            delete require.cache[modelPath];
            require('../db/models');
        } finally {
            require.cache[modelPath] = originalModels;
            if (originalPropertyDb) require.cache[propertyDbPath] = originalPropertyDb;
            else delete require.cache[propertyDbPath];
        }
        try {
            const [rows] = await db.query(`
                SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'
            `);
            const columns = new Set(rows.map(row => `${row.table_name}.${row.column_name}`));
            const models = Object.values(modelDb.models);
            assert.ok(models.length > 100);
            const mappedColumns = models.flatMap(model => Object.values(model.rawAttributes)
                .filter(attribute => attribute.type.key !== 'VIRTUAL')
                .map(attribute => `${model.getTableName()}.${attribute.field || attribute.fieldName}`));
            assert.deepEqual(mappedColumns.filter(column => !columns.has(column)), []);
            t.diagnostic(`Verified ${mappedColumns.length} mapped fields across ${models.length} models.`);
        } finally {
            await modelDb.close();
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

    await t.test('offline upload verifies the cloud owner, signs in the matching outlet, and rolls back failed imports', async () => {
        const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-migration-test-'));
        const oldDataDir = process.env.FAMALTH_SERVER_DATA_DIR;
        process.env.FAMALTH_SERVER_DATA_DIR = dataDir;
        const { exportBundle, importVerifiedBundle, requestMigrationOtp } = require('../controllers/public/migration.controller');
        if (oldDataDir === undefined) delete process.env.FAMALTH_SERVER_DATA_DIR;
        else process.env.FAMALTH_SERVER_DATA_DIR = oldDataDir;
        t.after(() => {
            const otpStore = path.join(dataDir, 'data', 'migration_otp_store.json');
            if (fs.existsSync(otpStore)) fs.unlinkSync(otpStore);
            if (fs.existsSync(path.dirname(otpStore))) fs.rmdirSync(path.dirname(otpStore));
            fs.rmdirSync(dataDir);
        });

        const [[outlet]] = await db.query(`
            INSERT INTO outlets(outlet_code,outlet_name,contact_email)
            VALUES ('UPLOAD_FIXTURE','Upload fixture','owner@example.com') RETURNING *
        `);
        const [admins] = await db.query(`
            INSERT INTO users(outlet_id,username,password_hash,full_name,role,is_active) VALUES
                ($1,'other-migration-admin','fixture','Other admin','ADMIN',TRUE),
                ($2,'upload-fixture-admin','fixture','Upload admin','ADMIN',TRUE) RETURNING id
        `, { bind: [b.id, outlet.id] });
        await db.query(`
            INSERT INTO stock_ledger(outlet_id,item_code,txn_type,balance) VALUES
                ($1,'SOURCE-STOCK','TRANSFER_DISPATCH_OUT',12), ($2,'OTHER-STOCK','IN',7)
        `, { bind: [outlet.id, b.id] });
        const [[receipt]] = await db.query(`
            INSERT INTO goods_receipts(outlet_id,grn_no,receipt_date,status)
            VALUES ($1,'UPLOAD-GRN','2026-12-17','CLOSED') RETURNING id
        `, { bind: [outlet.id] });
        await db.query(`
            INSERT INTO goods_receipt_items(grn_id,item_code,qty,rate,tax,amount,gst_amount,sale_rate)
            VALUES ($1,'SOURCE-STOCK',12,480,0,5760,0,599)
        `, { bind: [receipt.id] });
        const [[peer]] = await db.query(`
            INSERT INTO outlets(outlet_code,outlet_name,parent_outlet_id) VALUES ('UPLOAD_PEER','Upload peer',$1)
            RETURNING id
        `, { bind: [outlet.id] });
        const [[transfer]] = await db.query(`
            INSERT INTO stock_transfer_headers(transfer_no,source_outlet_id,destination_outlet_id)
            VALUES ('UPLOAD-TRANSFER',$1,$2) RETURNING id
        `, { bind: [outlet.id, peer.id] });
        await db.query(`
            INSERT INTO stock_transfer_items(transfer_id,item_code,transfer_qty)
            VALUES ($1,'SOURCE-STOCK',2)
        `, { bind: [transfer.id] });
        const [[kot]] = await db.query(`
            WITH product AS (
                INSERT INTO item_master(outlet_id, item_code, item_name, item_group, sub_category, unit)
                VALUES ($1, 'UPLOAD-ITEM', 'Upload item', 'Fixtures', 'Fixtures', 'EA') RETURNING id
            ), ticket AS (
                INSERT INTO kot_headers(outlet_id, kot_no) VALUES ($1, 'UPLOAD-KOT') RETURNING id
            )
            INSERT INTO kot_items(outlet_id, kot_header_id, item_id, item_name)
            SELECT $1, ticket.id, product.id, 'Upload item' FROM ticket, product
            RETURNING kot_header_id, item_id
        `, { bind: [outlet.id] });
        await db.query(`
            INSERT INTO kot_revisions(kot_header_id, revision_no) VALUES ($1, 2)
        `, { bind: [kot.kot_header_id] });
        const [[accountSale]] = await db.query(`
            INSERT INTO sales_headers(outlet_id,sale_no,sale_date,status)
            VALUES ($1,'UPLOAD-ACCOUNT','2026-12-17','COMPLETED') RETURNING id
        `, { bind: [outlet.id] });
        await db.query(`
            INSERT INTO customer_item_advances(outlet_id,item_id,advance_date,original_qty)
            VALUES ($1,$2,'2026-12-17',3);
        `, { bind: [outlet.id, kot.item_id] });
        await db.query(`
            INSERT INTO customer_repayments(outlet_id,sale_id,payment_date,amount,payment_mode)
            VALUES ($1,$2,'2026-12-17',25,'CASH')
        `, { bind: [outlet.id, accountSale.id] });
        await db.query(`
            INSERT INTO customer_loyalty_ledger(outlet_id,customer_key,transaction_type,points_delta)
            VALUES ($1,'upload-test','EARNED',4), ($2,'other-outlet','EARNED',8)
        `, { bind: [outlet.id, b.id] });
        const [[draw]] = await db.query(`
            WITH campaign AS (
                INSERT INTO lucky_draw_campaigns(outlet_id,name,draw_date)
                VALUES ($1,'Upload draw','2026-12-17') RETURNING id
            ), voucher AS (
                INSERT INTO draw_vouchers(outlet_id,campaign_id,customer_phone,voucher_code,is_winner)
                SELECT $1,id,'0001','UPLOAD-DRAW',TRUE FROM campaign RETURNING id,campaign_id
            )
            SELECT id AS voucher_id,campaign_id FROM voucher
        `, { bind: [outlet.id] });
        await db.query('UPDATE lucky_draw_campaigns SET winner_voucher_id = $1 WHERE id = $2',
            { bind: [draw.voucher_id, draw.campaign_id] });
        await db.query(`
            INSERT INTO customer_draw_progress(outlet_id,campaign_id,customer_phone,accumulated_spend)
            VALUES ($1,$2,'0001',300)
        `, { bind: [outlet.id, draw.campaign_id] });
        const [[tax]] = await db.query(`
            WITH profile AS (
                INSERT INTO tax_profiles(outlet_id, country_code) VALUES ($1, 'US') RETURNING id
            ), tax_group AS (
                INSERT INTO tax_groups(outlet_id, tax_profile_id, group_name, total_rate)
                SELECT $1, id, 'Upload tax', 7.25 FROM profile RETURNING id, tax_profile_id
            )
            INSERT INTO tax_group_components(tax_group_id, component_code, component_name, rate)
            SELECT id, 'STATE', 'State tax', 7.25 FROM tax_group RETURNING id, tax_group_id
        `, { bind: [outlet.id] });

        const exportParams = {
            user: { role: 'ADMIN', outlet_code: 'UPLOAD_FIXTURE' },
            body: { outlet_code: 'UPLOAD_FIXTURE' },
        };
        const deniedExport = await invoke(exportBundle, db, outlet.id, {
            ...exportParams, body: { outlet_code: 'ISO_B' },
        });
        assert.equal(deniedExport.code, 401);
        const exported = await invoke(exportBundle, db, outlet.id, exportParams);
        assert.equal(exported.code, 200, exported.data.message);
        assert.deepEqual(exported.data.bundle.tables.stock_ledger.map(row => row.item_code), ['SOURCE-STOCK']);
        assert.deepEqual(exported.data.bundle.tables.users.map(row => row.id), [admins[1].id]);
        const exportedTables = exported.data.bundle.tables;
        assert.deepEqual(exportedTables.kot_items.map(row => row.kot_header_id), [kot.kot_header_id]);
        assert.deepEqual(exportedTables.kot_revisions.map(row => row.revision_no), [2]);
        assert.deepEqual(exportedTables.customer_item_advances.map(row => Number(row.original_qty)), [3]);
        assert.deepEqual(exportedTables.customer_repayments.map(row => Number(row.amount)), [25]);
        assert.deepEqual(exportedTables.customer_loyalty_ledger.map(row => row.customer_key), ['upload-test']);
        assert.equal(exported.data.bundle.transfer_outlet_codes[peer.id], 'UPLOAD_PEER');
        await db.query('DELETE FROM stock_transfer_items WHERE transfer_id = $1', { bind: [transfer.id] });
        await db.query('DELETE FROM stock_transfer_headers WHERE id = $1', { bind: [transfer.id] });

        const email = require('../modules/emailService');
        const sendEmail = email.sendEmail;
        let cloudOtp;
        email.sendEmail = async (recipient, subject, html) => {
            assert.equal(recipient, 'owner@example.com');
            assert.match(subject, /cloud upload/);
            cloudOtp = html.match(/<strong>(\d{6})<\/strong>/)[1];
            return true;
        };
        const importDb = {
            ...db,
            models: { outlets: { findOne: async ({ where }) => where.outlet_code === outlet.outlet_code ? outlet : null } },
        };
        const bundle = exported.data.bundle;
        // The cloud already uses these UUIDs for a different outlet.
        const [otherTaxGroup] = await db.query(`
            WITH profile AS (
                INSERT INTO tax_profiles(outlet_id, country_code) VALUES ($1, 'CA') RETURNING id
            )
            INSERT INTO tax_groups(id, outlet_id, tax_profile_id, group_name)
            SELECT '9a000000-0000-4000-8000-000000000001', $1, id, 'Other outlet tax' FROM profile
            RETURNING id, tax_profile_id
        `, { bind: [b.id], type: QueryTypes.SELECT });
        bundle.tables.tax_profiles[0].id = otherTaxGroup.tax_profile_id;
        bundle.tables.tax_groups[0].id = otherTaxGroup.id;
        bundle.tables.tax_groups[0].tax_profile_id = otherTaxGroup.tax_profile_id;
        bundle.tables.tax_group_components.find(row => row.id === tax.id).tax_group_id = otherTaxGroup.id;
        // Legacy source databases can export explicit nulls in columns with stricter defaults at the destination.
        const legacySale = bundle.tables.sales_headers.find(row => row.id === accountSale.id);
        legacySale.loyalty_points_earned = null;
        legacySale.loyalty_points_redeemed = 4;
        // Model a peer whose local numerical ID differs from its cloud ID.
        bundle.tables.stock_transfer_headers[0].destination_outlet_id = 7847;
        bundle.transfer_outlet_codes[7847] = 'UPLOAD_PEER';
        const upload = (otp, payload = bundle) => invoke(importVerifiedBundle, importDb, outlet.id, {
            body: { bundle: structuredClone(payload), target_outlet_code: outlet.outlet_code, otp },
        });
        try {
            const absentOtp = await upload('');
            assert.equal(absentOtp.code, 401);

            const requestOtp = () => invoke(requestMigrationOtp, importDb, outlet.id, {
                body: { outlet_code: outlet.outlet_code, purpose: 'IMPORT' },
            });
            assert.equal((await requestOtp()).code, 200);
            const broken = structuredClone(bundle);
            broken.tables.stock_ledger[0].balance = '10000000000000000000';
            const failed = await upload(cloudOtp, broken);
            assert.equal(failed.code, 500);
            assert.match(failed.data.message, /numeric field overflow/);
            const localRows = async () => db.query(
                'SELECT item_code, txn_type, balance FROM stock_ledger WHERE outlet_id = $1',
                { bind: [outlet.id], type: QueryTypes.SELECT }
            );
            assert.deepEqual((await localRows()).map(row => [row.item_code, Number(row.balance)]), [['SOURCE-STOCK', 12]]);
            assert.equal((await upload(cloudOtp)).code, 401);

            await db.query('UPDATE outlets SET parent_outlet_id = NULL WHERE id = $1', { bind: [peer.id] });
            assert.equal((await requestOtp()).code, 200);
            const deferred = await upload(cloudOtp);
            assert.equal(deferred.code, 200, deferred.data.message);
            assert.deepEqual(deferred.data.deferred_stock_transfers, [{
                transferNo: 'UPLOAD-TRANSFER', peerOutletCode: 'UPLOAD_PEER',
            }]);
            const deferredRows = () => db.query(
                'SELECT header, items FROM deferred_migration_stock_transfers WHERE outlet_id = $1',
                { bind: [outlet.id], type: QueryTypes.SELECT }
            );
            const [savedTransfer] = await deferredRows();
            assert.equal(savedTransfer.header.transfer_no, 'UPLOAD-TRANSFER');
            assert.equal(savedTransfer.items[0].item_code, 'SOURCE-STOCK');
            const [beforeLink] = await db.query("SELECT id FROM stock_transfer_headers WHERE transfer_no = 'UPLOAD-TRANSFER'");
            assert.deepEqual(beforeLink, []);
            await db.query('UPDATE outlets SET parent_outlet_id = $1 WHERE id = $2', { bind: [outlet.id, peer.id] });

            // Reserve and retry with a new code, then confirm the destination session.
            assert.equal((await requestOtp()).code, 200);
            const imported = await upload(cloudOtp);
            assert.equal(imported.code, 200, imported.data.message);
            assert.deepEqual(imported.data.deferred_stock_transfers, []);
            assert.deepEqual(await deferredRows(), []);
            assert.equal(imported.data.user.id, admins[1].id);
            assert.equal(imported.data.user.outlet_id, outlet.id);
            const [[restoredSale]] = await db.query(`
                SELECT loyalty_points_earned, loyalty_points_redeemed
                FROM sales_headers WHERE outlet_id = $1 AND sale_no = 'UPLOAD-ACCOUNT'
            `, { bind: [outlet.id] });
            assert.deepEqual(restoredSale, { loyalty_points_earned: 0, loyalty_points_redeemed: 4 });
            const [drawRows] = await db.query(`
                SELECT progress.accumulated_spend, winner.voucher_code
                FROM lucky_draw_campaigns campaign
                JOIN customer_draw_progress progress ON progress.campaign_id = campaign.id
                JOIN draw_vouchers winner ON winner.id = campaign.winner_voucher_id AND winner.campaign_id = campaign.id
                WHERE campaign.outlet_id = $1 AND campaign.name = 'Upload draw'
            `, { bind: [outlet.id] });
            assert.deepEqual(drawRows.map(row => [Number(row.accumulated_spend), row.voucher_code]), [[300, 'UPLOAD-DRAW']]);
            const [taxRows] = await db.query(`
                SELECT g.id, p.country_code, c.component_code, c.rate
                FROM tax_groups g JOIN tax_profiles p ON p.id = g.tax_profile_id AND p.outlet_id = g.outlet_id
                JOIN tax_group_components c ON c.tax_group_id = g.id
                WHERE g.outlet_id = $1 AND g.group_name = 'Upload tax'
            `, { bind: [outlet.id] });
            assert.equal(taxRows.length, 1);
            assert.notEqual(taxRows[0].id, otherTaxGroup.id);
            assert.deepEqual([taxRows[0].country_code, taxRows[0].component_code, Number(taxRows[0].rate)], ['US', 'STATE', 7.25]);
            const [[foreignGroup]] = await db.query('SELECT outlet_id, group_name FROM tax_groups WHERE id = $1',
                { bind: [otherTaxGroup.id] });
            assert.deepEqual(foreignGroup, { outlet_id: b.id, group_name: 'Other outlet tax' });
            assert.equal((await localRows())[0].txn_type, 'TRANSFER_DISPATCH_OUT');
            const [receiptLines] = await db.query(`
                SELECT line.sale_rate FROM goods_receipt_items line
                JOIN goods_receipts grn ON grn.id = line.grn_id
                WHERE grn.outlet_id = $1 AND grn.grn_no = 'UPLOAD-GRN'
            `, { bind: [outlet.id] });
            assert.deepEqual(receiptLines.map(row => Number(row.sale_rate)), [599]);
            const [restoredKot] = await db.query(`
                SELECT line.item_name, revision.revision_no FROM kot_headers ticket
                JOIN kot_items line ON line.kot_header_id = ticket.id AND line.outlet_id = ticket.outlet_id
                JOIN kot_revisions revision ON revision.kot_header_id = ticket.id
                WHERE ticket.outlet_id = $1 AND ticket.kot_no = 'UPLOAD-KOT'
            `, { bind: [outlet.id] });
            assert.deepEqual(restoredKot, [{ item_name: 'Upload item', revision_no: 2 }]);
            const [transferRows] = await db.query(`
                SELECT h.source_outlet_id, h.destination_outlet_id, i.item_code
                FROM stock_transfer_headers h JOIN stock_transfer_items i ON i.transfer_id = h.id
                WHERE h.transfer_no = 'UPLOAD-TRANSFER'
            `);
            assert.deepEqual(transferRows, [{
                source_outlet_id: outlet.id, destination_outlet_id: peer.id, item_code: 'SOURCE-STOCK',
            }]);
            const [untouched] = await db.query("SELECT item_code FROM stock_ledger WHERE outlet_id = $1",
                { bind: [b.id], type: QueryTypes.SELECT });
            assert.equal(untouched.item_code, 'OTHER-STOCK');
        } finally {
            email.sendEmail = sendEmail;
            await db.query("DELETE FROM stock_ledger WHERE outlet_id = $1 AND item_code = 'SOURCE-STOCK'",
                { bind: [outlet.id] });
        }
    });

    await t.test('online stock ledger migration preserves long values and checks old schemas before replacing local rows', async () => {
        const { syncOnlineToOffline } = require('../controllers/public/migration.controller');
        const [[outlet]] = await db.query(`
            INSERT INTO outlets(outlet_code, outlet_name) VALUES ('MIGRATION_FIXTURE', 'Migration fixture') RETURNING id
        `);
        const txnType = 'TRANSFER_DISPATCH_OUT';
        const refNo = 'TRANSFER-MIGRATION-FIXTURE-2026-00001';
        await db.query(`
            INSERT INTO lucky_draw_campaigns(id,outlet_id,name,draw_date)
            VALUES (810,$1,'Other outlet draw','2026-12-17')
        `, { bind: [b.id] });
        await db.query(`
            INSERT INTO draw_vouchers(id,outlet_id,campaign_id,customer_phone,voucher_code)
            VALUES (811,$1,810,'0003','OTHER-DRAW')
        `, { bind: [b.id] });
        const bundle = {
            scope: 'OUTLET',
            source_outlet_code: 'MIGRATION_FIXTURE',
            tables: {
                outlets: [{ id: 784, outlet_code: 'MIGRATION_FIXTURE' }],
                stock_ledger: [{ id: 101, outlet_id: 784, item_code: 'FIXTURE', txn_type: txnType, ref_no: refNo }],
                sales_headers: [
                    { id: 801, outlet_id: 784, sale_no: 'LEGACY-NULL', sale_date: '2026-12-17', loyalty_points_earned: null, payment_mode: null },
                    { id: 802, outlet_id: 784, sale_no: 'LEGACY-MISSING', sale_date: '2026-12-17' },
                    { id: 803, outlet_id: 784, sale_no: 'NEW-SALE', sale_date: '2026-12-17', loyalty_points_earned: 18, payment_mode: 'CARD' },
                ],
                lucky_draw_campaigns: [
                    { id: 810, outlet_id: 784, name: 'Offline draw', draw_date: '2026-12-17', winner_voucher_id: 811 },
                ],
                customer_draw_progress: [
                    { id: 812, outlet_id: 784, campaign_id: 810, customer_phone: '0002', accumulated_spend: 500 },
                ],
                draw_vouchers: [
                    { id: 811, outlet_id: 784, campaign_id: 810, customer_phone: '0002', voucher_code: 'OFFLINE-DRAW', is_winner: true },
                ],
            },
        };
        const body = { cloud_url: 'https://lynx.famalth.com', outlet_code: 'MIGRATION_FIXTURE', otp: '123456' };
        const restore = patch => invoke(syncOnlineToOffline, db, outlet.id, { body: { ...body, ...patch } });
        const originalFetch = global.fetch;
        try {
            global.fetch = async () => { assert.fail('Invalid requests must be rejected before calling the cloud'); };
            assert.equal((await restore({ otp: '' })).code, 401);
            assert.equal((await restore({ scope: 'ALL' })).code, 400);
            assert.equal((await restore({ cloud_url: 'https://unconfigured.example' })).code, 400);
            global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ success: false, message: 'Invalid OTP' }) });
            const denied = await restore();
            assert.equal(denied.code, 401);
            assert.equal(denied.data.message, 'Invalid OTP');

            const reply = (payload) => async (url, options) => {
                assert.equal(url.href, 'https://lynx.famalth.com/api/public/migration/export-bundle');
                assert.equal(options.redirect, 'error');
                assert.deepEqual(JSON.parse(options.body), { outlet_code: 'MIGRATION_FIXTURE', scope: 'OUTLET', otp: '123456' });
                return { ok: true, status: 200, json: async () => ({ success: true, bundle: payload }) };
            };
            global.fetch = reply({ ...bundle, source_outlet_code: 'ISO_B' });
            assert.equal((await restore()).code, 502);
            global.fetch = reply(bundle);
            await db.query('ALTER TABLE stock_ledger ALTER COLUMN txn_type TYPE VARCHAR(20)');
            await db.query(`
                INSERT INTO stock_ledger(outlet_id, item_code, txn_type) VALUES ($1, 'LOCAL-FIXTURE', 'IN')
            `, { bind: [outlet.id] });

            const rejected = await restore();
            assert.equal(rejected.code, 500);
            assert.match(rejected.data.message, /stock_ledger\.txn_type allows 20 characters/);
            const savedRows = async () => (await db.query(
                'SELECT item_code, txn_type, ref_no FROM stock_ledger WHERE outlet_id = $1',
                { bind: [outlet.id], type: QueryTypes.SELECT }
            ));
            assert.deepEqual(await savedRows(), [{ item_code: 'LOCAL-FIXTURE', txn_type: 'IN', ref_no: null }]);

            await migrations.find(migration => migration.version === 174).up(db);
            const broken = structuredClone(bundle);
            broken.tables.stock_ledger[0].balance = '10000000000000000000';
            global.fetch = reply(broken);
            const failed = await restore();
            assert.match(failed.data.message, /numeric field overflow/);
            assert.deepEqual(await savedRows(), [{ item_code: 'LOCAL-FIXTURE', txn_type: 'IN', ref_no: null }]);

            global.fetch = reply(bundle);
            const imported = await restore();
            assert.equal(imported.code, 200, imported.data.message);
            assert.match(imported.data.message, /offline server/);
            assert.equal(imported.data.license_status, undefined);
            assert.deepEqual(await savedRows(), [{ item_code: 'FIXTURE', txn_type: txnType, ref_no: refNo }]);
            const [sales] = await db.query(`
                SELECT sale_no, loyalty_points_earned, payment_mode FROM sales_headers WHERE outlet_id = $1 ORDER BY id
            `, { bind: [outlet.id] });
            assert.deepEqual(sales, [
                { sale_no: 'LEGACY-NULL', loyalty_points_earned: 0, payment_mode: null },
                { sale_no: 'LEGACY-MISSING', loyalty_points_earned: 0, payment_mode: 'CASH' },
                { sale_no: 'NEW-SALE', loyalty_points_earned: 18, payment_mode: 'CARD' },
            ]);
            const [drawRows] = await db.query(`
                SELECT campaign.id, progress.accumulated_spend, winner.voucher_code
                FROM lucky_draw_campaigns campaign
                JOIN customer_draw_progress progress ON progress.campaign_id = campaign.id
                JOIN draw_vouchers winner ON winner.id = campaign.winner_voucher_id AND winner.campaign_id = campaign.id
                WHERE campaign.outlet_id = $1 AND campaign.name = 'Offline draw'
            `, { bind: [outlet.id] });
            assert.equal(drawRows.length, 1);
            assert.notEqual(drawRows[0].id, 810);
            assert.equal(Number(drawRows[0].accumulated_spend), 500);
            assert.equal(drawRows[0].voucher_code, 'OFFLINE-DRAW');
        } finally {
            global.fetch = originalFetch;
        }
    });

    await t.test('linked outlet codes require delivery, expire, and can be consumed only once by the requesting session', async () => {
        const email = require('../modules/emailService');
        const { sendOutletSwitchOtp, verifyOutletSwitchOtp, switchIdentity } = require('../services/outletSwitchOtp.service');
        const [[user]] = await db.query(
            "INSERT INTO users(outlet_id,username,password_hash,full_name,role) VALUES ($1,'otp-fixture','fixture','Test Admin','ADMIN') RETURNING id",
            { bind: [a.id] },
        );
        const identity = switchIdentity(a.id, user.id, b.id, 'session fixture A');
        const address = 'child@example.com';
        t.mock.method(email, 'sendEmail', async () => false);
        assert.equal(await sendOutletSwitchOtp(db, identity, address), 'EMAIL_FAILED');
        assert.equal(await verifyOutletSwitchOtp(db, identity, address, '123456'), false);
        assert.equal(await sendOutletSwitchOtp(db, identity, address), 'COOLDOWN');
        await db.query("UPDATE outlet_switch_otps SET requested_at = now() - interval '61 seconds'");
        let code;
        email.sendEmail.mock.mockImplementation(async (to, _subject, html) => {
            assert.equal(to, address);
            code = html.match(/<strong>(\d{6})<\/strong>/)[1];
            return true;
        });
        assert.equal(await sendOutletSwitchOtp(db, identity, address), 'SENT');
        assert.equal(await verifyOutletSwitchOtp(db, { ...identity, session: 'other-session' }, address, code), false);
        assert.equal(await verifyOutletSwitchOtp(db, identity, 'changed@example.com', code), false);
        assert.equal(await verifyOutletSwitchOtp(db, identity, address, code === '000000' ? '111111' : '000000'), false);
        assert.equal(await verifyOutletSwitchOtp(db, identity, address, code), true);
        assert.equal(await verifyOutletSwitchOtp(db, identity, address, code), false);
        await db.query("UPDATE outlet_switch_otps SET requested_at = now() - interval '61 seconds'");
        assert.equal(await sendOutletSwitchOtp(db, identity, address), 'SENT');
        await db.query("UPDATE outlet_switch_otps SET expires_at = now() - interval '1 second'");
        assert.equal(await verifyOutletSwitchOtp(db, identity, address, code), false);
        email.sendEmail.mock.restore();
    });

    await t.test('new outlets load their own payment and sale defaults after legacy global indexes are removed', async () => {
        await db.query('CREATE UNIQUE INDEX legacy_payment_global_name ON payment_methods(name)');
        await db.query('ALTER TABLE sale_sources ADD CONSTRAINT legacy_source_global_name UNIQUE (name)');
        await migrations.find(entry => entry.version === 170).up(db);
        await db.query(`
            ALTER TABLE payment_methods ALTER COLUMN created_at DROP DEFAULT, ALTER COLUMN updated_at DROP DEFAULT;
            ALTER TABLE sale_sources ALTER COLUMN created_at DROP DEFAULT, ALTER COLUMN updated_at DROP DEFAULT;
        `);
        const [fresh] = await db.query(
            "INSERT INTO outlets(outlet_code,outlet_name,country) VALUES ('SETTINGS_A','Settings A','United States'),('SETTINGS_B','Settings B','United States') RETURNING id",
        );
        const { listPaymentMethods, listSaleSources } = require('../controllers/sales/saleSettings.controller');
        const settingsDb = {
            ...db,
            models: {
                sale_sources: { findAll: ({ where }) => db.query('SELECT * FROM sale_sources WHERE outlet_id = :id', {
                    replacements: { id: where.outlet_id }, type: QueryTypes.SELECT,
                }) },
                payment_methods: { findAll: ({ where }) => db.query('SELECT * FROM payment_methods WHERE outlet_id = :id', {
                    replacements: { id: where.outlet_id }, type: QueryTypes.SELECT,
                }) },
            },
        };
        for (const outlet of [...fresh, fresh[1]]) {
            const payment = await invoke(listPaymentMethods, settingsDb, outlet.id);
            assert.equal(payment.code, 200);
            assert.deepEqual(payment.data.data.map(row => row.name).sort(), ['BANK', 'CARD', 'CASH', 'CREDIT']);
            assert.ok(payment.data.data.every(row => row.outlet_id === outlet.id));
            assert.ok(payment.data.data.every(row => row.created_at && row.updated_at));
            const sources = await invoke(listSaleSources, settingsDb, outlet.id);
            assert.equal(sources.code, 200);
            assert.deepEqual(sources.data.data.map(row => row.name).sort(), ['App', 'Store']);
            assert.ok(sources.data.data.every(row => row.outlet_id === outlet.id));
            assert.ok(sources.data.data.every(row => row.created_at && row.updated_at));
        }
        const [[original]] = await db.query("SELECT created_at FROM payment_methods WHERE outlet_id = $1 AND name = 'CASH'",
            { bind: [fresh[0].id] });
        await db.query(`
            ALTER TABLE payment_methods ALTER COLUMN updated_at DROP NOT NULL;
            UPDATE payment_methods SET updated_at = NULL WHERE outlet_id = ${fresh[0].id};
            ALTER TABLE sale_sources DROP COLUMN updated_at;
        `);
        await migrations.find(entry => entry.version === 172).up(db);
        const [[fixed]] = await db.query("SELECT created_at, updated_at FROM payment_methods WHERE outlet_id = $1 AND name = 'CASH'",
            { bind: [fresh[0].id] });
        assert.deepEqual(fixed.created_at, original.created_at);
        assert.deepEqual(fixed.updated_at, original.created_at);
        const [[added]] = await db.query("SELECT updated_at FROM sale_sources WHERE outlet_id = $1 AND name = 'Store'",
            { bind: [fresh[0].id] });
        assert.ok(added.updated_at);
        const [defaults] = await db.query(`
            SELECT column_default, is_nullable FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name IN ('payment_methods', 'sale_sources')
              AND column_name IN ('created_at', 'updated_at')
        `);
        assert.equal(defaults.length, 4);
        assert.ok(defaults.every(row => row.column_default && row.is_nullable === 'NO'));
        const { getGatewaysConfig } = require('../controllers/payments/paymentGateways.controller');
        const response = await invoke(getGatewaysConfig, { models: {
            outlets: { findByPk: async () => ({ country: 'United States' }) },
            system_settings: { findOne: async () => null },
        } }, fresh[0].id);
        assert.equal(response.code, 200);
        assert.equal(response.data.data.upi.enabled, false);
        assert.ok(response.data.data.active_methods.every(method => method.id !== 'UPI'));
    });

    await t.test('a saved property with all marked fields is configured without optional state or tax details', async () => {
        const { getOnboardingStatus } = require('../controllers/settings/settings.controller');
        const property = {
            address: '100 Test Street', city: 'Test City', pin_code: '12345', contact_person: 'Test Owner',
        };
        const outlet = {
            outlet_name: 'Test Store', outlet_type: 'Retail Store', business_module: 'RETAIL',
            contact_email: 'store@example.com', contact_phone: '5550100',
        };
        const fixture = { models: {
            property_info: { findOne: async () => property },
            outlets: { findByPk: async () => outlet },
        } };
        assert.equal((await invoke(getOnboardingStatus, fixture, a.id)).data.data.property_configured, true);
        property.contact_person = ' ';
        assert.equal((await invoke(getOnboardingStatus, fixture, a.id)).data.data.property_configured, false);
    });

    await t.test('a subscription draft saves against the migrated schema and can be cancelled', async () => {
        const { createDraftForSubscription, getSubscriptionDraftOrdersToday } =
            require('../jobs/subscriptionDeliveryJob');
        const { deleteDraft, listCustomerSubscriptions, modifySale, persistMilkSubscriptionConsumptions } =
            require('../controllers/sales/sales.controller');
        const { subscriptionConsumedQtyForDay } = require('../services/subscriptionUsage.service');
        const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const [[item]] = await db.query(`
            INSERT INTO item_master(outlet_id, item_code, item_name, item_group, sub_category, unit)
            VALUES ($1, 'SUB-DRAFT-MILK', 'Milk', 'Fixture', 'Fixture', 'EA') RETURNING id, item_code, item_name
        `, { bind: [a.id] });
        const insert = table => async (values, { transaction }) => {
            const keys = Object.keys(values);
            const bind = Object.values(values).map(value => Array.isArray(value) ? JSON.stringify(value) : value);
            const placeholders = keys.map((_, index) => '$' + (index + 1)).join(', ');
            const [[row]] = await db.query(
                `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders}) RETURNING id`,
                { bind, transaction },
            );
            return row;
        };
        const selectDraft = async ({ where }) => (await db.query(`
            SELECT * FROM sales_headers
            WHERE id = :id AND outlet_id = :outlet_id AND is_latest AND NOT is_deleted
              ${where.status ? 'AND status = :status' : ''}
        `, { replacements: where, type: QueryTypes.SELECT }))[0];
        const draftDb = {
            ...db,
            async transaction() {
                await pg.exec('BEGIN');
                return {
                    LOCK: { UPDATE: 'UPDATE' },
                    query: (...args) => pg.query(...args),
                    exec: sql => pg.exec(sql),
                    async commit() { await pg.exec('COMMIT'); },
                    async rollback() { await pg.exec('ROLLBACK'); },
                };
            },
            models: {
                outlets: { findByPk: async () => ({ country: 'India' }) },
                milk_subscription_items: { findAll: async () => [] },
                customer_item_advances: {
                    async findOne({ where, transaction }) {
                        const rows = await db.query(`
                            SELECT original_qty, available_qty, rate FROM customer_item_advances
                            WHERE outlet_id = :outletId AND item_id = :itemId
                              AND ${where.note ? 'note ILIKE :match' : 'source_sale_id = :match'}
                        `, { replacements: { outletId: where.outlet_id, itemId: where.item_id,
                            match: where.note?.[Op.iLike] ?? where.source_sale_id }, transaction, type: QueryTypes.SELECT });
                        return rows[0];
                    },
                },
                sales_items: { create: insert('sales_items') },
                sales_headers: {
                    create: insert('sales_headers'),
                    findOne: selectDraft,
                    async update(values, { where }) {
                        const [, result] = await db.query(`
                            UPDATE sales_headers SET status = :newStatus, is_deleted = :isDeleted, notes = :notes
                            WHERE id = :id AND outlet_id = :outlet_id AND status = :status AND is_latest AND NOT is_deleted
                        `, { replacements: { ...where, newStatus: values.status, isDeleted: values.is_deleted, notes: values.notes } });
                        return [result.affectedRows];
                    },
                },
            },
        };
        const [[subscription]] = await db.query(`
            INSERT INTO milk_subscriptions(outlet_id, item_id, start_date, end_date, daily_allowed_qty, customer_name)
            VALUES ($1, $2, $3, $3, 2, 'Draft customer') RETURNING *
        `, { bind: [a.id, item.id, today] });
        const advanceNote = `Subscription #${subscription.id} prepaid qty for Milk`;
        const [[advance]] = await db.query(`
            INSERT INTO customer_item_advances(outlet_id, item_id, advance_date, original_qty, available_qty, note)
            VALUES ($1, $2, $3, 2, 2, $4) RETURNING id
        `, { bind: [a.id, item.id, today, advanceNote] });
        const setup = { ...subscription, item: { ...item, retail_sale_price: 40 } };
        const saleId = await createDraftForSubscription(draftDb, setup, a.id, today);
        assert.ok(saleId);
        const [[saved]] = await db.query(`
            SELECT h.status, h.amount_paid, i.qty, i.net_amount, i.is_scheme_free
            FROM sales_headers h JOIN sales_items i ON i.sale_id = h.id WHERE h.id = $1
        `, { bind: [saleId] });
        assert.equal(saved.status, 'DRAFT');
        assert.equal(Number(saved.amount_paid), 0);
        assert.equal(Number(saved.qty), 2);
        assert.equal(Number(saved.net_amount), 80);
        assert.equal(await subscriptionConsumedQtyForDay(draftDb, a.id, subscription.id, today, undefined, item.id), 0);
        assert.equal(saved.is_scheme_free, false);
        assert.equal((await invoke(getSubscriptionDraftOrdersToday, draftDb, a.id)).data.count, 1);
        const subscriptionDb = {
            ...draftDb,
            models: {
                ...draftDb.models,
                sales_headers: {
                    ...draftDb.models.sales_headers,
                    async findAll({ where }) {
                        assert.equal(where.status, 'COMPLETED');
                        return [];
                    },
                },
                milk_subscriptions: { findAll: async () => [{ ...subscription, toJSON: () => subscription }] },
                milk_subscription_schemes: {},
                milk_subscription_consumptions: { findAll: async () => [] },
                customer_orders: { findAll: async () => [] },
                customer_advances: { findOne: async () => null },
                item_master: { findByPk: async () => item },
            },
        };
        const coverageQuery = { query: { customer_name: subscription.customer_name, date: today } };
        const coverage = await invoke(listCustomerSubscriptions, subscriptionDb, a.id, coverageQuery);
        assert.equal(coverage.code, 200, coverage.data.error);
        assert.equal(coverage.data.data[0].today_remaining_qty, 2);
        const printAttempt = await invoke(modifySale, draftDb, a.id, {
            params: { id: saleId },
            body: { header: { status: 'PRINTED' }, items: [{ item_id: item.id, qty: 2 }] },
        });
        assert.equal(printAttempt.code, 409);
        await assert.rejects(persistMilkSubscriptionConsumptions({
            req: { propertyDb: draftDb },
            sale: { id: saleId, status: 'DRAFT' },
            consumptions: [{ subscription_id: subscription.id, covered_qty: 2 }],
            transaction: undefined,
        }), /requires a completed bill/);
        const options = { params: { id: saleId }, body: { reason: 'Delivery skipped' } };
        assert.equal((await invoke(deleteDraft, draftDb, b.id, options)).code, 404);
        assert.equal((await invoke(deleteDraft, draftDb, a.id, options)).code, 200);
        assert.equal((await invoke(getSubscriptionDraftOrdersToday, draftDb, a.id)).data.count, 0);
        const [[cancelled]] = await db.query('SELECT status, notes FROM sales_headers WHERE id = $1', { bind: [saleId] });
        assert.equal(cancelled.status, 'CANCELLED');
        assert.match(cancelled.notes, /SUBSCRIPTION_AUTO.*Delivery skipped/);
        const [[balance]] = await db.query('SELECT available_qty FROM customer_item_advances WHERE id = $1', {
            bind: [advance.id],
        });
        assert.equal(Number(balance.available_qty), 2);
        assert.equal(await subscriptionConsumedQtyForDay(draftDb, a.id, subscription.id, today, undefined, item.id), 0);

        await db.query(`
            INSERT INTO milk_subscription_consumptions(outlet_id, subscription_id, item_id, txn_date, covered_qty, status)
            VALUES ($1, $2, $3, $4, 2, 'PENDING'), ($1, $2, $3, $4, 5, 'CANCELLED')
        `, { bind: [a.id, subscription.id, item.id, today] });
        assert.equal(await subscriptionConsumedQtyForDay(draftDb, a.id, subscription.id, today, undefined, item.id), 2);
        assert.equal(await createDraftForSubscription(draftDb, setup, a.id, today), undefined);
        const usedCoverage = await invoke(listCustomerSubscriptions, subscriptionDb, a.id, coverageQuery);
        assert.equal(usedCoverage.code, 200, usedCoverage.data.error);
        assert.equal(usedCoverage.data.data[0].today_remaining_qty, 0);

        await db.query("UPDATE milk_subscription_consumptions SET status = 'CANCELLED' WHERE subscription_id = $1",
            { bind: [subscription.id] });
        await db.query('UPDATE customer_item_advances SET available_qty = 0 WHERE id = $1', { bind: [advance.id] });
        assert.equal(await createDraftForSubscription(draftDb, setup, a.id, today), undefined);
    });

    await t.test('shared-barcode batch prices follow the selected receiving line and hide depleted batches', async () => {
        const { getExpiryLedgerByItem, getExpiryTracker, getSaleBatches } = require('../controllers/inventory/expiry.controller');
        const { getStockInReport } = require('../controllers/report/stockInReport.controller');
        const { validateSaleBatchStock } = require('../services/saleBatchStock.service');
        const [[item]] = await db.query(`
            INSERT INTO item_master(outlet_id, item_code, item_name, item_group, sub_category, unit, retail_sale_price)
            VALUES ($1, 'BISCUIT-BATCH', 'Biscuit', 'Fixtures', 'Fixtures', 'EA', 18)
            RETURNING id, item_code, opening_balance, retail_sale_price, rate
        `, { bind: [a.id] });
        const [[supplier]] = await db.query(`
            INSERT INTO supplier_master(outlet_id,supplier_code,supplier_name,address,phone)
            VALUES ($1,'BATCH-SUP','Batch supplier','Fixture','0000000000') RETURNING id
        `, { bind: [a.id] });
        const [receipts] = await db.query(`
            INSERT INTO goods_receipts(outlet_id, grn_no, receipt_date, status, supplier_id)
            VALUES ($1, 'BATCH-OLD', '2026-01-01', 'CLOSED', $2),
                   ($1, 'BATCH-NEW', '2026-01-02', 'CLOSED', $2)
            RETURNING id
        `, { bind: [a.id, supplier.id] });
        const [batches] = await db.query(`
            INSERT INTO goods_receipt_items(grn_id, item_id, item_code, qty, rate, tax, amount, gst_amount, expiry_date, sale_rate)
            VALUES ($1, $3, $4, 2, 18, 0, 36, 0, '2027-01-01', 20),
                   ($2, $3, $4, 3, 15, 0, 45, 0, '2027-02-01', 18)
            RETURNING id
        `, { bind: [receipts[0].id, receipts[1].id, item.id, item.item_code] });
        let balance = 5;
        const batchDb = { ...db, models: {
            item_master: { findOne: async ({ where }) => where.outlet_id === a.id ? item : null },
            stock_ledger: { findOne: async () => ({ balance }) },
        } };
        const params = { params: { itemId: item.id } };
        const options = async (outlet = a.id) => {
            const res = await invoke(getSaleBatches, batchDb, outlet, params);
            assert.equal(res.code, 200);
            return res.data.data.map(row => [row.sale_rate, row.available_qty]);
        };
        assert.deepEqual(await options(), [[20, 2], [18, 3]]);
        assert.deepEqual(await options(b.id), []);
        const report = await invoke(getStockInReport, db, a.id, {
            query: { from_date: '2026-01-01', to_date: '2026-01-02' },
        });
        assert.equal(report.code, 200, report.data.message);
        assert.deepEqual(report.data.data
            .filter(row => ['BATCH-OLD', 'BATCH-NEW'].includes(row.grn_no))
            .map(row => [row.grn_no, Number(row.rate), Number(row.sale_rate)]),
        [['BATCH-OLD', 18, 20], ['BATCH-NEW', 15, 18]]);
        await db.query('UPDATE goods_receipt_items SET expiry_date = NULL WHERE id IN ($1, $2)', {
            bind: [batches[0].id, batches[1].id],
        });
        assert.deepEqual(await options(), [[20, 2], [18, 3]]);
        const [[sale]] = await db.query(`
            INSERT INTO sales_headers(outlet_id, sale_no, sale_date, status, is_latest, is_deleted)
            VALUES ($1, 'BATCH-BILL', '2026-01-03', 'COMPLETED', TRUE, FALSE) RETURNING id
        `, { bind: [a.id] });
        await db.query(`
            INSERT INTO sales_items(sale_id, item_id, item_code, item_name, grn_item_id, qty, rate, amount, net_amount)
            VALUES ($1, $2, $3, 'Biscuit', $4, 3, 18, 54, 54)
        `, { bind: [sale.id, item.id, item.item_code, batches[1].id] });
        balance = 2;
        assert.deepEqual(await options(), [[20, 2]]);
        const attempted = [{ item_id: item.id, grn_item_id: batches[1].id, qty: 1, item_name: 'Biscuit' }];
        await assert.rejects(validateSaleBatchStock(batchDb, a.id, attempted, undefined), /Batch stock changed/);
        await db.query(`
            INSERT INTO sales_credit_notes(outlet_id, sale_id, credit_note_no, credit_note_date, items)
            VALUES ($1, $2, 'BATCH-CN', '2026-01-04', $3)
        `, { bind: [a.id, sale.id, JSON.stringify([{ item_id: item.id, grn_item_id: batches[1].id, qty: 1 }])] });
        balance = 3;
        assert.deepEqual(await options(), [[20, 2], [18, 1]]);

        const [[legacyItem]] = await db.query(`
            INSERT INTO item_master(outlet_id, item_code, item_name, item_group, sub_category, unit)
            VALUES ($1, 'BISCUIT-LEGACY', 'Legacy item', 'Fixtures', 'Fixtures', 'EA')
            RETURNING id, item_code, opening_balance, retail_sale_price, rate
        `, { bind: [a.id] });
        const [[undatedReceipt]] = await db.query(`
            INSERT INTO goods_receipts(outlet_id, grn_no, receipt_date, status, supplier_id)
            VALUES ($1, 'BATCH-UNDATED', '2025-12-31', 'CLOSED', $2)
            RETURNING id
        `, { bind: [a.id, supplier.id] });
        await db.query(`
            INSERT INTO goods_receipt_items(grn_id, item_id, item_code, qty, rate, tax, amount, gst_amount, sale_rate)
            VALUES ($1, $2, $3, 10, 480, 0, 4800, 0, 599)
        `, { bind: [undatedReceipt.id, legacyItem.id, item.item_code] });
        await db.query(`
            UPDATE goods_receipt_items SET expiry_date = '2027-01-01', rate = 480,
                sale_rate = CASE WHEN id = $1 THEN 699 ELSE 299 END
            WHERE id IN ($1, $2)
        `, { bind: [batches[0].id, batches[1].id] });
        balance = 13;
        assert.deepEqual(await options(), [[699, 2], [299, 1], [599, 10]]);
        batchDb.models.item_master.findOne = async ({ where }) => where.outlet_id === a.id
            ? [item, legacyItem].find(candidate => candidate.id === where.id || candidate.item_code === where.item_code)
            : null;
        const legacyParams = { params: { itemId: legacyItem.id } };
        const legacyOptions = await invoke(getSaleBatches, batchDb, a.id, legacyParams);
        assert.deepEqual(legacyOptions.data.data, []);

        const orm = new Sequelize('postgres://localhost/fixture', { logging: false });
        orm.query = async sql => {
            const [rows] = await db.query(sql);
            return rows.map(row => {
                const grn = {};
                for (const key of Object.keys(row).filter(key => key.startsWith('grn.'))) {
                    grn[key.slice(4)] = row[key];
                    delete row[key];
                }
                return { ...row, grn };
            });
        };
        const GoodsReceipt = require('../models/property/goodsReceipt.model')(orm, Sequelize.DataTypes);
        const GoodsReceiptItem = require('../models/property/goodsReceiptItem.model')(orm, Sequelize.DataTypes);
        GoodsReceiptItem.associate(orm.models);
        Object.assign(batchDb.models, {
            goods_receipts: GoodsReceipt,
            goods_receipt_items: { findAll: options => GoodsReceiptItem.findAll({ ...options, raw: true }) },
            supplier_master: { findAll: async () => [] },
        });
        try {
            const tracker = await invoke(getExpiryTracker, batchDb, a.id, { query: { search: item.item_code } });
            assert.equal(tracker.code, 200, tracker.data.message);
            assert.equal(tracker.data.data[0].batches_count, 3);
            const ledger = await invoke(getExpiryLedgerByItem, batchDb, a.id, params);
            assert.equal(ledger.code, 200, ledger.data.message);
            assert.deepEqual(ledger.data.ledger.map(row => [row.grn_no, row.purchase_rate, row.sale_rate]), [
                ['BATCH-OLD', 480, 699], ['BATCH-NEW', 480, 299], ['BATCH-UNDATED', 480, 599],
            ]);
            const undated = ledger.data.ledger[2];
            assert.equal(undated.expiry_date, null);
            assert.equal(undated.days_left, null);
            assert.equal(undated.status, 'NO_EXPIRY');
            assert.equal(undated.qty_available, 10);
            const otherOutlet = await invoke(getExpiryLedgerByItem, batchDb, b.id, params);
            assert.deepEqual(otherOutlet.data.ledger, []);
            const legacyLedger = await invoke(getExpiryLedgerByItem, batchDb, a.id, legacyParams);
            assert.deepEqual(legacyLedger.data.ledger, []);
        } finally {
            await orm.close();
        }
    });

    await t.test('dated accounting reports include current and legacy expenses for the signed-in outlet', async () => {
        const { getProfitAndLoss, getTrialBalance } = require('../controllers/finance/financialReports.controller');
        await db.query(`
            WITH category AS (
                INSERT INTO expense_categories(outlet_id, category_name)
                VALUES ($1, 'Store rent') RETURNING id
            )
            INSERT INTO expenses(outlet_id, category_id, payment_date, payment_method, net_payable_amount)
            VALUES ($1, (SELECT id FROM category), '2026-02-10', 'CASH', 40),
                   ($1, NULL, '2026-02-10', 'CASH', 15),
                   ($2, NULL, '2026-02-10', 'CASH', 90),
                   ($1, NULL, '2026-02-11', 'CASH', 80)
        `, { bind: [a.id, b.id] });
        await db.query(`
            INSERT INTO expense_entries(outlet_id, expense_date, category, amount)
            VALUES ($1, '2026-02-10', 'Supplies', 25), ($2, '2026-02-10', 'Supplies', 70),
                   ($1, '2026-02-09', 'Supplies', 60)
        `, { bind: [a.id, b.id] });

        const orm = new Sequelize('postgres://localhost/fixture', { logging: false });
        const expense = require('../models/property/expense.model')(orm, Sequelize.DataTypes);
        const category = require('../models/property/expenseCategory.model')(orm, Sequelize.DataTypes);
        const legacy = require('../models/property/expenseEntry.model')(orm, Sequelize.DataTypes);
        expense.belongsTo(category, { as: 'category', foreignKey: 'category_id' });
        orm.query = async (sql, options) => {
            const [rows] = await db.query(sql);
            return options.nest ? rows.map(row => {
                const { 'category.category_name': name, ...fields } = row;
                return { ...fields, category: { category_name: name } };
            }) : rows;
        };
        const empty = { findOne: async () => null, findAll: async () => [] };
        const reportDb = { models: {
            expenses: expense, expense_categories: category, expense_entries: legacy,
            goods_receipts: empty, sales_headers: empty, item_master: empty, cash_ledger: empty,
            chart_of_accounts: empty, bank_accounts: empty,
        } };
        const query = { startDate: '2026-02-10', endDate: '2026-02-10' };
        const profit = await invoke(getProfitAndLoss, reportDb, a.id, { query });
        assert.equal(profit.code, 200);
        const operating = profit.data.data.operatingAccount;
        assert.equal(operating.operatingExpenses, 80);
        assert.deepEqual(operating.expenseBreakdown.filter(row => row.amount > 0), [
            { category: 'Store Rents & Leases', amount: 40 },
            { category: 'Supplies', amount: 25 },
            { category: 'General Operating Expenses', amount: 15 },
        ]);
        const trial = await invoke(getTrialBalance, reportDb, a.id, { query });
        assert.equal(trial.code, 200);
        assert.ok(trial.data.data.some(row => row.debit === 80));
        await orm.close();
    });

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
