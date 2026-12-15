"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.subscriptionConsumedQtyForDay = subscriptionConsumedQtyForDay;
exports.findSubscriptionQuantityAdvance = findSubscriptionQuantityAdvance;
exports.subscriptionTotalConsumedQty = subscriptionTotalConsumedQty;
const sequelize_1 = require("sequelize");
async function subscriptionConsumedQtyForDay(db, outletId, subscriptionId, date, transaction, itemId) {
    const scopedItem = Number(itemId) > 0 ? Number(itemId) : null;
    const replacements = { outletId, subscriptionId, date, itemId: scopedItem };
    const [recorded] = await db.query(`
        SELECT COALESCE(SUM(covered_qty), 0) AS qty
        FROM milk_subscription_consumptions
        WHERE subscription_id = :subscriptionId
          ${outletId ? 'AND outlet_id = :outletId' : ''}
          AND txn_date = :date
          ${scopedItem ? 'AND item_id = :itemId' : ''}
          AND status <> 'CANCELLED'
    `, { replacements, type: sequelize_1.QueryTypes.SELECT, transaction });
    const qty = Number(recorded.qty);
    if (qty > 0 || !outletId)
        return qty;
    // Legacy completed deliveries may not have consumption records.
    const [legacy] = await db.query(`
        SELECT COALESCE(SUM(si.qty), 0) AS qty
        FROM sales_headers sh
        JOIN sales_items si ON si.sale_id = sh.id
        WHERE sh.outlet_id = :outletId
          AND sh.sale_date >= CAST(:date AS date)
          AND sh.sale_date < CAST(:date AS date) + INTERVAL '1 day'
          AND sh.status = 'COMPLETED'
          AND COALESCE(sh.is_deleted, FALSE) = FALSE
          AND left(sh.notes, length(:marker)) = :marker
          ${scopedItem ? 'AND si.item_id = :itemId' : ''}
    `, {
        replacements: { ...replacements, marker: `[SUBSCRIPTION_AUTO] subscription_id=${subscriptionId} | ` },
        type: sequelize_1.QueryTypes.SELECT, transaction
    });
    return Number(legacy.qty);
}
async function findSubscriptionQuantityAdvance(db, outletId, subscriptionId, itemId, transaction) {
    const scope = outletId ? { outlet_id: outletId, item_id: itemId } : { item_id: itemId };
    const advances = db.models.customer_item_advances;
    const recorded = await advances.findOne({
        where: { ...scope, note: { [sequelize_1.Op.iLike]: `Subscription #${subscriptionId} prepaid qty%` } },
        transaction
    });
    if (recorded)
        return recorded;
    return advances.findOne({
        where: { ...scope, source_sale_id: subscriptionId },
        transaction
    });
}
async function subscriptionTotalConsumedQty(db, outletId, subscriptionId, itemId, transaction) {
    const [recorded] = await db.query(`
        SELECT COALESCE(SUM(covered_qty), 0) AS qty
        FROM milk_subscription_consumptions
        WHERE outlet_id = :outletId AND subscription_id = :subscriptionId
          AND item_id = :itemId AND status <> 'CANCELLED'
    `, { replacements: { outletId, subscriptionId, itemId }, type: sequelize_1.QueryTypes.SELECT, transaction });
    return Number(recorded.qty);
}
