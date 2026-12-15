'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Sequelize, DataTypes } = require('sequelize');
const { createAcceptedSaleForSubscription, createDraftForSubscription, runSubscriptionDelivery } =
    require('../jobs/subscriptionDeliveryJob');

const sequelize = new Sequelize('postgres://localhost/fixture', { logging: false });
const model = require('../models/property/milkSubscriptionItem.model')(sequelize, DataTypes);
const itemModel = sequelize.define('item_master', { outlet_id: DataTypes.INTEGER });
model.associate({ milk_subscriptions: sequelize.define('milk_subscriptions'), item_master: itemModel });

const item = { item_code: 'MILK', item_name: 'Milk', hsn_sac_code: '0401', retail_sale_price: '50' };
const subscription = { id: 7, item_id: 41, item, daily_allowed_qty: '3' };

function fixture(mappings, { failOnce = false, currentSubscription = subscription, outletId = 7 } = {}) {
    let existing = false;
    const events = [];
    const db = {
        QueryTypes: { SELECT: 'SELECT' },
        async transaction() {
            return {
                LOCK: { UPDATE: 'UPDATE' },
                async commit() { this.finished = 'commit'; existing = true; events.push('commit'); },
                async rollback() { this.finished = 'rollback'; events.push('rollback'); },
            };
        },
        async query(sql) { return sql.startsWith('SELECT id') ? (existing ? [{ id: 55 }] : []) : [{ n: 1 }]; },
        models: {
            item_master: itemModel,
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
            milk_subscription_consumptions: { async create(data) { events.push(data); } },
            customer_item_advances: { findOne: async () => null },
            customer_advances: { findOne: async () => null },
            cash_ledger: { findOne: async () => ({ balance: 100 }), create: async data => events.push(data) },
        },
    };
    return { db, events };
}

test('draft and accepted sales use the mapped item association, quantity and rate', async () => {
    for (const create of [createDraftForSubscription, createAcceptedSaleForSubscription]) {
        const { db, events } = fixture([{ item_id: 41, item, daily_qty: '2.5', rate_override: '32' }]);
        assert.equal(await create(db, subscription, 7, '2026-12-15'), 55);
        assert.equal(events[0].sale_no, 'SUB-20261215-0001');
        assert.equal(events[1].qty, 2.5);
        assert.equal(events[1].rate, 32);
        assert.equal(events[1].hsn_sac_code, '0401');
        assert.equal(events.at(-1), 'commit');
    }
});

test('accepted sales still support subscriptions with a legacy primary item', async () => {
    const { db, events } = fixture([]);
    assert.equal(await createAcceptedSaleForSubscription(db, subscription, 7, '2026-12-15'), 55);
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
    assert.equal(await createDraftForSubscription(db, service, 8, '2026-12-15'), null);
    assert.deepEqual(events, []);
});

test('zero daily rows are omitted, while an entirely zero retail plan produces no order', async () => {
    const zero = { item_id: 42, item, daily_qty: '0.0000' };
    const positive = { item_id: 41, item, daily_qty: '0.0150' };
    const mixed = fixture([zero, positive]);
    assert.equal(await createAcceptedSaleForSubscription(mixed.db, subscription, 7, '2026-12-15'), 55);
    assert.equal(mixed.events[0].total_qty, 0.02);
    assert.equal(mixed.events[1].item_id, 41);
    assert.equal(mixed.events[1].qty, 0.02);

    for (const daily_qty of ['0.0000', '0.0010', '-1.0000']) {
        const invalid = fixture([{ ...zero, daily_qty }]);
        assert.equal(await createAcceptedSaleForSubscription(invalid.db, subscription, 7, '2026-12-15'), null);
        assert.deepEqual(invalid.events, ['rollback']);
    }
});

test('a failed write rolls back and the scheduler retries it without replaying the successful sale', async () => {
    const { db, events } = fixture([{ item_id: 41, item, daily_qty: '1' }], { failOnce: true });
    assert.equal(await runSubscriptionDelivery(db), false);
    assert.equal(events.at(-1), 'rollback');
    assert.equal(await runSubscriptionDelivery(db), true);
    assert.equal(await runSubscriptionDelivery(db), true);
    assert.equal(events.filter(value => value === 'commit').length, 1);
});
