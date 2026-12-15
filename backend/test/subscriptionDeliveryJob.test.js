'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Sequelize, DataTypes } = require('sequelize');
const { createDraftForSubscription, runSubscriptionDelivery } =
    require('../jobs/subscriptionDeliveryJob');

const sequelize = new Sequelize('postgres://localhost/fixture', { logging: false });
const model = require('../models/property/milkSubscriptionItem.model')(sequelize, DataTypes);
const itemModel = sequelize.define('item_master', { outlet_id: DataTypes.INTEGER });
model.associate({ milk_subscriptions: sequelize.define('milk_subscriptions'), item_master: itemModel });

const item = { item_code: 'MILK', item_name: 'Milk', hsn_sac_code: '0401', retail_sale_price: '50' };
const subscription = { id: 7, item_id: 41, item, daily_allowed_qty: '3' };

function fixture(mappings, { failOnce = false, currentSubscription = subscription, outletId = 7, existingDraft = null, usedToday = {}, totalUsed = {}, available = {} } = {}) {
    let existing = existingDraft;
    const events = [];
    const db = {
        QueryTypes: { SELECT: 'SELECT' },
        async transaction() {
            return {
                async commit() { this.finished = 'commit'; existing = { id: 55 }; events.push('commit'); },
                async rollback() { this.finished = 'rollback'; events.push('rollback'); },
            };
        },
        async query(sql, options) {
            if (sql.includes('AS qty')) {
                return [{ qty: sql.includes('FROM milk_subscription_consumptions')
                    ? (options.replacements.date ? usedToday : totalUsed)[options.replacements.itemId] ?? 0
                    : 0 }];
            }
            if (!sql.startsWith('SELECT id')) return [{ n: 1 }];
            if (!existing || (existing.is_deleted && /is_deleted/i.test(sql))) return [];
            return [existing];
        },
        models: {
            item_master: itemModel,
            outlets: { findByPk: async () => ({ country: 'United States' }) },
            milk_subscriptions: { count: async () => 1, findAll: async () => [currentSubscription] },
            system_settings: { findAll: async () => [{ outlet_id: outletId }] },
            milk_subscription_items: {
                async findAll(options) {
                    model._validateIncludedElements({ include: options.include });
                    assert.equal(options.include[0].where.outlet_id, outletId);
                    return mappings;
                },
            },
            sales_headers: { async create(data) { events.push(data); return { id: 55 }; } },
            sales_items: {
                async create(data) {
                    assert.ok(data.qty >= 0.01, 'sale quantity must survive the database scale and positive constraint');
                    if (failOnce) { failOnce = false; throw new Error('fixture item write failed'); }
                    events.push(data);
                },
            },
            get milk_subscription_consumptions() { assert.fail('The job must not use subscription quotas'); },
            customer_item_advances: {
                async findOne({ where }) {
                    assert.equal(where.outlet_id, outletId);
                    const advance = available[where.item_id];
                    return typeof advance === 'number' ? { available_qty: advance } : advance ?? null;
                },
            },
            get customer_advances() { assert.fail('The job must not use customer advances'); },
            get cash_ledger() { assert.fail('The job must not post ledger entries'); },
            get stock_ledger() { assert.fail('The job must not post stock movements'); },
        },
    };
    return { db, events };
}

test('drafts use the mapped item, quantity, rate and outlet country without posting a payment', async () => {
    const { db, events } = fixture([{ item_id: 41, item, daily_qty: '2.5', rate_override: '32' }]);
    assert.equal(await createDraftForSubscription(db, subscription, 7, '2026-12-15'), 55);
    assert.equal(events[0].sale_no, 'DRAFT-SUB-20261215-0001');
    assert.equal(events[0].status, 'DRAFT');
    assert.equal(events[0].amount_paid, 0);
    assert.equal(events[0].payment_mode, 'UNSETTLED');
    assert.equal(events[0].currency_code, 'USD');
    assert.equal(events[1].qty, 2.5);
    assert.equal(events[1].rate, 32);
    assert.equal(events[1].hsn_sac_code, '0401');
    assert.equal(events[1].is_scheme_free, false);
    assert.equal(events.at(-1), 'commit');
});

test('drafts still support subscriptions with a legacy primary item', async () => {
    const { db, events } = fixture([]);
    assert.equal(await createDraftForSubscription(db, subscription, 7, '2026-12-15'), 55);
    assert.equal(events[1].item_code, 'MILK');
    assert.equal(events[1].qty, 3);
});

test('on-demand service quotas are skipped without creating a sale or deducting an advance', async () => {
    const service = { ...subscription, subscription_type: 'MONTHLY_SERVICES', source_module: 'CLINIC',
        total_allowed_services: 10, daily_allowed_qty: '0' };
    const { db, events } = fixture([{ item_id: 41, item, daily_qty: '0' }], {
        currentSubscription: service, outletId: 8,
    });
    assert.equal(await runSubscriptionDelivery(db), true);
    assert.equal(await createDraftForSubscription(db, service, 8, '2026-12-15'), undefined);
    assert.deepEqual(events, []);
});

test('zero daily rows are omitted, while an entirely zero retail plan produces no order', async () => {
    const zero = { item_id: 42, item, daily_qty: '0.0000' };
    const positive = { item_id: 41, item, daily_qty: '0.0150' };
    const mixed = fixture([zero, positive]);
    assert.equal(await createDraftForSubscription(mixed.db, subscription, 7, '2026-12-15'), 55);
    assert.equal(mixed.events[0].total_qty, 0.02);
    assert.equal(mixed.events[1].item_id, 41);
    assert.equal(mixed.events[1].qty, 0.02);

    for (const daily_qty of ['0.0000', '0.0010', '-1.0000']) {
        const invalid = fixture([{ ...zero, daily_qty }]);
        assert.equal(await createDraftForSubscription(invalid.db, subscription, 7, '2026-12-15'), null);
        assert.deepEqual(invalid.events, ['rollback']);
    }
});

test('a failed write rolls back and the scheduler retries it without replaying the successful draft', async () => {
    const { db, events } = fixture([{ item_id: 41, item, daily_qty: '1' }], { failOnce: true });
    assert.equal(await runSubscriptionDelivery(db), false);
    assert.equal(events.at(-1), 'rollback');
    assert.equal(await runSubscriptionDelivery(db), true);
    assert.equal(await runSubscriptionDelivery(db), true);
    assert.equal(events.filter(value => value === 'commit').length, 1);
    assert.ok(events.some(value => value.status === 'DRAFT'));
    assert.ok(events.every(value => value.status !== 'COMPLETED'));
});

test('the scheduler leaves cancelled drafts cancelled after a restart', async () => {
    const { db, events } = fixture([{ item_id: 41, item, daily_qty: '1' }], {
        outletId: 9,
        existingDraft: { id: 55, is_deleted: true, status: 'CANCELLED' },
    });
    assert.equal(await runSubscriptionDelivery(db), true);
    assert.deepEqual(events, []);
});

test('expired, inactive and future subscriptions are skipped before drafting', async () => {
    const { db, events } = fixture([]);
    for (const ineligible of [
        { end_date: '2026-12-14' },
        { start_date: '2026-12-16' },
        { active_subscription: false },
        { status: 'SETTLED' },
    ]) {
        assert.equal(await createDraftForSubscription(db, { ...subscription, ...ineligible }, 7, '2026-12-15'), undefined);
    }
    assert.deepEqual(events, []);
});

test('the scheduler successfully skips subscriptions already used today or fully consumed', async () => {
    const { db, events } = fixture([
        { item_id: 41, item, daily_qty: '3' },
        { item_id: 42, item, daily_qty: '2' },
    ], { outletId: 10, usedToday: { 41: 3 }, available: { 42: 0 } });
    assert.equal(await runSubscriptionDelivery(db), true);
    assert.deepEqual(events, ['rollback']);
});

test('a partially used subscription drafts only the remaining quantity of each eligible item', async () => {
    const { db, events } = fixture([
        { item_id: 41, item, daily_qty: '3' },
        { item_id: 42, item, daily_qty: '2' },
        { item_id: 43, item, daily_qty: '4' },
    ], { usedToday: { 41: 2, 43: 4 }, available: { 42: 0.5 } });
    assert.equal(await createDraftForSubscription(db, subscription, 7, '2026-12-15'), 55);
    assert.equal(events[0].total_qty, 1.5);
    assert.deepEqual(events.slice(1, -1).map(line => [line.item_id, line.qty]), [[41, 1], [42, 0.5]]);
});

test('bonus quantity is eligible until used, even after the prepaid quantity is exhausted', async () => {
    const withBonus = { ...subscription, bonus_qty: 1 };
    const available = { 41: { available_qty: 0, original_qty: 9 } };
    const open = fixture([], { available, totalUsed: { 41: 9.5 } });
    assert.equal(await createDraftForSubscription(open.db, withBonus, 7, '2026-12-15'), 55);
    assert.equal(open.events[1].qty, 0.5);
    const exhausted = fixture([], { available, totalUsed: { 41: 10 } });
    assert.equal(await createDraftForSubscription(exhausted.db, withBonus, 7, '2026-12-15'), undefined);
    assert.deepEqual(exhausted.events, ['rollback']);
});
