"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.allocateBatchAvailability = allocateBatchAvailability;
exports.loadSaleBatchStock = loadSaleBatchStock;
exports.validateSaleBatchStock = validateSaleBatchStock;
const sequelize_1 = require("sequelize");
function allocateBatchAvailability(receipts, currentStock) {
    const remaining = receipts.map(receipt => ({
        ...receipt,
        available_qty: Math.max(0, receipt.qty - receipt.sold)
    }));
    let unassignedUsage = Math.max(0, remaining.reduce((total, batch) => total + batch.available_qty, 0) - currentStock);
    for (const batch of remaining) {
        const used = Math.min(unassignedUsage, batch.available_qty);
        batch.available_qty = Number((batch.available_qty - used).toFixed(2));
        unassignedUsage -= used;
    }
    return remaining;
}
async function loadSaleBatchStock(db, outletId, itemId, transaction, previousSaleId, includeUndated = false) {
    const item = await db.models.item_master.findOne({
        where: { id: itemId, outlet_id: outletId },
        attributes: ['item_code', 'opening_balance', 'retail_sale_price', 'rate'],
        transaction
    });
    if (!item)
        return [];
    const rows = await db.query(`
        SELECT line.id, line.qty, line.sale_rate, line.expiry_date, grn.grn_no,
               GREATEST(0, COALESCE(sales.sold, 0) - COALESCE(returned_stock.qty, 0)) AS sold
        FROM goods_receipt_items line
        JOIN goods_receipts grn ON grn.id = line.grn_id AND grn.outlet_id = :outletId
        LEFT JOIN LATERAL (
            SELECT SUM(si.qty) AS sold FROM sales_items si
            JOIN sales_headers sh ON sh.id = si.sale_id AND sh.outlet_id = :outletId
            WHERE si.grn_item_id = line.id AND sh.status = 'COMPLETED'
              AND sh.is_latest IS TRUE AND sh.is_deleted IS FALSE
        ) sales ON TRUE
        LEFT JOIN LATERAL (
            SELECT SUM((returned.item->>'qty')::numeric) AS qty
            FROM sales_credit_notes cn
            JOIN sales_headers sh ON sh.id = cn.sale_id AND sh.outlet_id = :outletId
            CROSS JOIN LATERAL jsonb_array_elements(cn.items) AS returned(item)
            WHERE cn.outlet_id = :outletId AND sh.status = 'COMPLETED'
              AND sh.is_latest IS TRUE AND sh.is_deleted IS FALSE
              AND returned.item->>'grn_item_id' = line.id::text
        ) returned_stock ON TRUE
        WHERE (line.item_code = :itemCode OR (line.item_id = :itemId AND NOT EXISTS (
            SELECT 1 FROM item_master receipt_item
            WHERE receipt_item.outlet_id = :outletId AND receipt_item.item_code = line.item_code
        )))
          AND COALESCE(grn.status, 'CLOSED') <> 'CANCELLED'
        ORDER BY line.expiry_date ASC NULLS LAST, grn.receipt_date ASC, line.id ASC
    `, {
        replacements: { outletId, itemId, itemCode: item.item_code },
        type: sequelize_1.QueryTypes.SELECT, transaction
    });
    const catalogPrice = Number(item.retail_sale_price) || Number(item.rate) || 0;
    if (!rows.length || (!includeUndated && !rows.some(row => row.expiry_date || (Number(row.sale_rate) > 0 && Number(row.sale_rate) !== catalogPrice))))
        return [];
    const lastStock = await db.models.stock_ledger.findOne({
        where: { outlet_id: outletId, item_code: item.item_code },
        attributes: ['balance'], order: [['id', 'DESC']], transaction
    });
    let currentStock = Math.max(0, Number(lastStock?.balance ?? item.opening_balance ?? 0));
    if (previousSaleId) {
        // The old version was superseded in this transaction, while its stock
        // movement is still reflected in the ledger until the delta is posted.
        const [previous] = await db.query(`
            SELECT COALESCE(SUM(si.qty), 0) AS qty
            FROM sales_items si JOIN sales_headers sh ON sh.id = si.sale_id
            WHERE sh.id = :previousSaleId AND sh.outlet_id = :outletId
              AND sh.status = 'COMPLETED' AND si.item_id = :itemId
        `, { replacements: { previousSaleId, outletId, itemId }, type: sequelize_1.QueryTypes.SELECT, transaction });
        currentStock += Number(previous.qty);
    }
    const batches = allocateBatchAvailability(rows.map(row => ({
        id: Number(row.id),
        qty: Number(row.qty),
        sold: Number(row.sold),
        expiry_date: row.expiry_date,
        grn_no: row.grn_no,
        sale_rate: Number(row.sale_rate) > 0
            ? Number(row.sale_rate)
            : catalogPrice
    })), currentStock);
    const unassignedStock = Number((currentStock - batches.reduce((total, batch) => total + batch.available_qty, 0)).toFixed(2));
    if (unassignedStock > 0) {
        batches.push({
            id: 0, qty: unassignedStock, sold: 0, available_qty: unassignedStock,
            expiry_date: null, grn_no: null,
            sale_rate: catalogPrice
        });
    }
    return batches;
}
async function validateSaleBatchStock(db, outletId, items, transaction, previousSaleId) {
    const selected = items.filter(row => Number(row.grn_item_id) > 0);
    const itemIds = [...new Set(selected.map(row => Number(row.item_id)))].sort((a, b) => a - b);
    for (const itemId of itemIds) {
        await db.query('SELECT pg_advisory_xact_lock(:outletId, :itemId)', {
            replacements: { outletId, itemId }, transaction
        });
        const batches = await loadSaleBatchStock(db, outletId, itemId, transaction, previousSaleId);
        const available = new Map(batches.map(batch => [batch.id, batch.available_qty]));
        for (const row of selected.filter(item => Number(item.item_id) === itemId)) {
            const batchId = Number(row.grn_item_id);
            const remaining = available.get(batchId);
            const qty = Number(row.qty);
            if (remaining === undefined || !Number.isFinite(qty) || qty <= 0 || qty > remaining + 0.000001) {
                throw Object.assign(new Error(`Batch stock changed for ${row.item_name || 'this item'}. Select its price again.`), { status: 409 });
            }
            available.set(batchId, remaining - qty);
        }
    }
}
