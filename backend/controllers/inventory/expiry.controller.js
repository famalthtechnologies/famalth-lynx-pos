"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.triggerExpiryNotifications = exports.getExpiryLedgerByItem = exports.getExpiryTracker = exports.getSaleBatches = void 0;
const sequelize_1 = require("sequelize");
const saleBatchStock_service_1 = require("../../services/saleBatchStock.service");
const getSaleBatches = async (req, res) => {
    const itemId = Number(req.params.itemId);
    if (!Number.isSafeInteger(itemId) || itemId <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid item ID' });
    }
    try {
        const { propertyDb, user } = req;
        const batches = await (0, saleBatchStock_service_1.loadSaleBatchStock)(propertyDb, user.outlet_id, itemId);
        return res.json({
            success: true,
            tracked: batches.length > 0,
            data: batches.filter(batch => batch.available_qty > 0)
        });
    }
    catch (error) {
        console.error('[SALE BATCH STOCK]', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load batch stock.' });
    }
};
exports.getSaleBatches = getSaleBatches;
const getExpiryTracker = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const { search, status_filter } = req.query;
        // Undated receipts are still batches, but never trigger expiry alerts.
        const receiptItems = await req.propertyDb.models.goods_receipt_items.findAll({
            include: [
                {
                    model: req.propertyDb.models.goods_receipts,
                    as: 'grn',
                    where: { outlet_id, status: { [sequelize_1.Op.ne]: 'CANCELLED' } },
                    attributes: ['id', 'grn_no', 'receipt_date', 'supplier_id', 'supplier_bill_no']
                }
            ],
            order: [
                ['expiry_date', 'ASC'],
                [{ model: req.propertyDb.models.goods_receipts, as: 'grn' }, 'receipt_date', 'ASC'],
                ['id', 'ASC']
            ]
        });
        // Group by item_code or item_id
        const itemMap = {};
        for (const item of receiptItems) {
            const key = item.item_code || String(item.item_id || item.item_name);
            if (!itemMap[key]) {
                itemMap[key] = {
                    item_id: item.item_id,
                    item_code: item.item_code,
                    item_name: item.item_name,
                    brand: item.brand,
                    unit: item.unit,
                    total_received_qty: 0,
                    batches: []
                };
            }
            itemMap[key].total_received_qty += Number(item.qty || 0);
            itemMap[key].batches.push({
                grn_item_id: item.id,
                grn_id: item.grn_id,
                grn_no: item.grn?.grn_no || '--',
                receipt_date: item.grn?.receipt_date,
                supplier_id: item.grn?.supplier_id,
                supplier_bill_no: item.grn?.supplier_bill_no,
                qty: Number(item.qty || 0),
                rate: Number(item.rate || 0),
                sale_rate: Number(item.sale_rate) > 0 ? Number(item.sale_rate) : null,
                expiry_date: item.expiry_date
            });
        }
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const allEntries = [];
        for (const key of Object.keys(itemMap)) {
            const data = itemMap[key];
            const batches = data.batches;
            // 1. Get live stock balance from item_master or stock_ledger
            let currentStock = data.total_received_qty;
            if (data.item_code || data.item_id) {
                const itemMaster = await req.propertyDb.models.item_master.findOne({
                    where: { outlet_id, ...(data.item_code ? { item_code: data.item_code } : { id: data.item_id }) },
                    attributes: ['id', 'opening_balance']
                });
                if (itemMaster)
                    data.item_id = itemMaster.id;
                const lastLedger = await req.propertyDb.models.stock_ledger.findOne({
                    where: { outlet_id, item_code: data.item_code },
                    order: [['id', 'DESC']],
                    attributes: ['balance']
                });
                if (lastLedger && lastLedger.balance !== null) {
                    currentStock = Number(lastLedger.balance);
                }
                else if (itemMaster && itemMaster.opening_balance !== null) {
                    currentStock = Number(itemMaster.opening_balance);
                }
            }
            // 2. FEFO (First Expired First Out) stock deduction:
            // Earliest expiring batches are deducted first!
            const totalReceived = data.total_received_qty;
            let totalSold = Math.max(0, totalReceived - currentStock);
            const selectedBatchStock = data.item_id
                ? await (0, saleBatchStock_service_1.loadSaleBatchStock)(req.propertyDb, outlet_id, Number(data.item_id), undefined, undefined, true)
                : [];
            const availability = new Map(selectedBatchStock.map(batch => [batch.id, batch.available_qty]));
            let remainingSold = totalSold;
            for (const b of batches) {
                const bQty = Number(b.qty || 0);
                const qtyAvailable = availability.get(Number(b.grn_item_id)) ?? Math.max(0, bQty - remainingSold);
                b.qty_sold = bQty - qtyAvailable;
                b.available_qty = qtyAvailable;
                remainingSold = Math.max(0, remainingSold - b.qty_sold);
                if (qtyAvailable <= 0) {
                    b.status = 'SOLD_OUT';
                    b.days_left = null;
                }
                else if (!b.expiry_date) {
                    b.status = 'NO_EXPIRY';
                    b.days_left = null;
                }
                else {
                    const expDate = new Date(b.expiry_date);
                    const diffTime = expDate.getTime() - today.getTime();
                    const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    b.days_left = daysLeft;
                    b.status = daysLeft < 0 ? 'EXPIRED' : (daysLeft <= 30 ? 'CRITICAL' : (daysLeft <= 90 ? 'WARNING' : 'HEALTHY'));
                }
            }
            // 3. Identify active batch with remaining available stock
            const activeBatches = batches.filter(b => b.available_qty > 0);
            const nearestActiveBatch = activeBatches.find(b => b.expiry_date);
            let status = 'NO_EXPIRY';
            let daysRemaining = 999;
            const nearestExpiryDate = nearestActiveBatch?.expiry_date ?? null;
            if (currentStock <= 0) {
                status = 'SOLD_OUT';
                daysRemaining = 0;
            }
            else if (nearestActiveBatch) {
                const expDate = new Date(nearestActiveBatch.expiry_date);
                const diffTime = expDate.getTime() - today.getTime();
                daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                if (daysRemaining < 0) {
                    status = 'EXPIRED';
                }
                else if (daysRemaining <= 30) {
                    status = 'CRITICAL';
                }
                else if (daysRemaining <= 90) {
                    status = 'WARNING';
                }
                else {
                    status = 'HEALTHY';
                }
            }
            // Compare shelf life only between receipts that have expiry dates.
            const batchesByReceipt = batches.filter(b => b.expiry_date)
                .sort((a, b) => new Date(b.receipt_date).getTime() - new Date(a.receipt_date).getTime()
                || b.grn_item_id - a.grn_item_id);
            const newestBatch = batchesByReceipt[0];
            const olderBatches = batchesByReceipt.slice(1);
            const oldestBatchWithStock = olderBatches.find(b => b.available_qty > 0) || (olderBatches.length > 0 ? olderBatches[olderBatches.length - 1] : null);
            let expiryComparison = 'NORMAL';
            let daysDifference = 0;
            if (oldestBatchWithStock && newestBatch) {
                const newExpTime = new Date(newestBatch.expiry_date).getTime();
                const oldExpTime = new Date(oldestBatchWithStock.expiry_date).getTime();
                const diffDays = Math.round((newExpTime - oldExpTime) / (1000 * 60 * 60 * 24));
                daysDifference = diffDays;
                if (diffDays < 0) {
                    expiryComparison = 'NEW_SHORTER_THAN_OLD';
                }
                else if (diffDays > 0) {
                    expiryComparison = 'NEW_LONGER_THAN_OLD';
                }
                else {
                    expiryComparison = 'SAME_EXPIRY';
                }
            }
            const itemEntry = {
                item_id: data.item_id,
                item_code: data.item_code,
                item_name: data.item_name,
                brand: data.brand || 'General',
                unit: data.unit || 'PCS',
                current_stock: currentStock,
                total_received_qty: data.total_received_qty,
                nearest_expiry_date: nearestExpiryDate,
                days_remaining: daysRemaining,
                status,
                active_batch_available_qty: (nearestActiveBatch ?? activeBatches[0])?.available_qty ?? 0,
                active_batches_count: activeBatches.length,
                newest_batch_expiry: newestBatch?.expiry_date ?? null,
                old_batch_expiry: oldestBatchWithStock ? oldestBatchWithStock.expiry_date : null,
                expiry_comparison: expiryComparison,
                days_difference: daysDifference,
                batches_count: batches.length,
                batches
            };
            allEntries.push(itemEntry);
        }
        // Sort by nearest active expiry first (lowest days_remaining first)
        allEntries.sort((a, b) => a.days_remaining - b.days_remaining);
        // Summary KPI counts across all tracked batches
        const expiredCount = allEntries.filter(i => i.status === 'EXPIRED').length;
        const criticalCount = allEntries.filter(i => i.status === 'CRITICAL').length;
        const warningCount = allEntries.filter(i => i.status === 'WARNING').length;
        const healthyCount = allEntries.filter(i => i.status === 'HEALTHY').length;
        const newShorterAlerts = allEntries.filter(i => i.expiry_comparison === 'NEW_SHORTER_THAN_OLD').length;
        // Apply filters to list returned
        let filteredList = [...allEntries];
        if (status_filter && status_filter !== 'ALL') {
            filteredList = filteredList.filter(i => i.status === status_filter);
        }
        if (search) {
            const q = search.toLowerCase();
            filteredList = filteredList.filter(i => (i.item_name && i.item_name.toLowerCase().includes(q)) ||
                (i.item_code && i.item_code.toLowerCase().includes(q)) ||
                (i.brand && i.brand.toLowerCase().includes(q)));
        }
        return res.json({
            success: true,
            summary: {
                total_tracked: allEntries.length,
                expired: expiredCount,
                critical: criticalCount,
                warning: warningCount,
                healthy: healthyCount,
                new_shorter_than_old: newShorterAlerts,
                total_tracked_items: allEntries.length,
                expired_count: expiredCount,
                critical_count: criticalCount,
                warning_count: warningCount,
                new_shorter_alerts: newShorterAlerts
            },
            data: filteredList
        });
    }
    catch (err) {
        console.error('[GET EXPIRY TRACKER ERROR]', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getExpiryTracker = getExpiryTracker;
const getExpiryLedgerByItem = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const itemId = req.params.itemId;
        let targetItemId = Number(itemId) || null;
        let targetItemCode = !Number(itemId) ? String(itemId) : null;
        // Fetch corresponding item from item_master to get both item_id and item_code
        if (targetItemId) {
            const im = await req.propertyDb.models.item_master.findOne({
                where: { id: targetItemId, outlet_id },
                attributes: ['id', 'item_code']
            });
            if (im?.item_code) {
                targetItemCode = im.item_code;
            }
        }
        else if (targetItemCode) {
            const im = await req.propertyDb.models.item_master.findOne({
                where: { item_code: targetItemCode, outlet_id },
                attributes: ['id', 'item_code']
            });
            if (im?.id) {
                targetItemId = im.id;
            }
        }
        const whereItem = {};
        if (targetItemId && targetItemCode) {
            whereItem[sequelize_1.Op.or] = [
                {
                    item_id: targetItemId,
                    [sequelize_1.Op.and]: sequelize_1.Sequelize.literal(`NOT EXISTS (
                        SELECT 1 FROM item_master receipt_item
                        WHERE receipt_item.outlet_id = "grn"."outlet_id"
                          AND receipt_item.item_code = "goods_receipt_items"."item_code"
                    )`)
                },
                { item_code: targetItemCode }
            ];
        }
        else if (targetItemId) {
            whereItem.item_id = targetItemId;
        }
        else if (targetItemCode) {
            whereItem.item_code = targetItemCode;
        }
        const items = await req.propertyDb.models.goods_receipt_items.findAll({
            where: whereItem,
            include: [
                {
                    model: req.propertyDb.models.goods_receipts,
                    as: 'grn',
                    where: { outlet_id, status: { [sequelize_1.Op.ne]: 'CANCELLED' } },
                    attributes: ['id', 'grn_no', 'receipt_date', 'supplier_id', 'supplier_bill_no']
                }
            ],
            order: [
                ['expiry_date', 'ASC'],
                [{ model: req.propertyDb.models.goods_receipts, as: 'grn' }, 'receipt_date', 'ASC'],
                ['id', 'ASC']
            ]
        });
        // Supplier names lookup
        const supplierIds = [...new Set(items.map((i) => i.grn?.supplier_id).filter(Boolean))];
        const suppliers = await req.propertyDb.models.supplier_master.findAll({
            where: { id: { [sequelize_1.Op.in]: supplierIds } },
            attributes: ['id', 'supplier_name']
        });
        const supplierMap = {};
        suppliers.forEach((s) => supplierMap[s.id] = s.supplier_name);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        // Fetch current live stock balance
        let currentStock = 0;
        const sample = items[0];
        if (sample) {
            const itemCode = targetItemCode ?? sample.item_code;
            const itemIdNum = targetItemId;
            if (itemIdNum) {
                const itemMaster = await req.propertyDb.models.item_master.findOne({
                    where: { id: itemIdNum, outlet_id },
                    attributes: ['opening_balance']
                });
                if (itemMaster && itemMaster.opening_balance !== null) {
                    currentStock = Number(itemMaster.opening_balance);
                }
            }
            if (itemCode) {
                const lastLedger = await req.propertyDb.models.stock_ledger.findOne({
                    where: { outlet_id, item_code: itemCode },
                    order: [['id', 'DESC']],
                    attributes: ['balance']
                });
                if (lastLedger && lastLedger.balance !== null) {
                    currentStock = Number(lastLedger.balance);
                }
            }
        }
        const totalReceived = items.reduce((sum, i) => sum + Number(i.qty || 0), 0);
        let remainingSold = Math.max(0, totalReceived - currentStock);
        const selectedBatchStock = targetItemId
            ? await (0, saleBatchStock_service_1.loadSaleBatchStock)(req.propertyDb, outlet_id, targetItemId, undefined, undefined, true)
            : [];
        const availability = new Map(selectedBatchStock.map(batch => [batch.id, batch.available_qty]));
        // Calculate FEFO stock depletion per batch
        const ledger = items.map((i, index) => {
            const daysLeft = i.expiry_date
                ? Math.ceil((new Date(i.expiry_date).getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
                : null;
            const batchQty = Number(i.qty || 0);
            const qtyAvailable = availability.get(Number(i.id)) ?? Math.max(0, batchQty - remainingSold);
            const qtySold = batchQty - qtyAvailable;
            remainingSold = Math.max(0, remainingSold - qtySold);
            let status = 'ACTIVE';
            if (qtyAvailable <= 0) {
                status = 'SOLD OUT';
            }
            else if (daysLeft === null) {
                status = 'NO_EXPIRY';
            }
            else if (daysLeft < 0) {
                status = 'EXPIRED';
            }
            else if (daysLeft <= 30) {
                status = 'CRITICAL';
            }
            else if (daysLeft <= 90) {
                status = 'WARNING';
            }
            else {
                status = 'ACTIVE';
            }
            return {
                batch_no: `BATCH-${i.grn?.grn_no || index + 1}`,
                grn_no: i.grn?.grn_no || '--',
                receipt_date: i.grn?.receipt_date,
                supplier_bill_no: i.grn?.supplier_bill_no || '--',
                supplier_name: supplierMap[i.grn?.supplier_id] || 'Direct Supplier',
                qty_received: batchQty,
                qty_sold: qtySold,
                qty_available: qtyAvailable,
                purchase_rate: Number(i.rate || 0),
                sale_rate: Number(i.sale_rate) > 0 ? Number(i.sale_rate) : null,
                expiry_date: i.expiry_date,
                days_left: daysLeft,
                status: status,
                is_latest_receiving: index === items.length - 1
            };
        });
        return res.json({
            success: true,
            data: ledger,
            ledger: ledger
        });
    }
    catch (err) {
        console.error('[GET EXPIRY LEDGER ERROR]', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getExpiryLedgerByItem = getExpiryLedgerByItem;
const triggerExpiryNotifications = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const today = new Date();
        const thirtyDaysLater = new Date();
        thirtyDaysLater.setDate(today.getDate() + 30);
        const expiringItems = await req.propertyDb.models.goods_receipt_items.findAll({
            where: {
                expiry_date: {
                    [sequelize_1.Op.lte]: thirtyDaysLater.toISOString().split('T')[0]
                }
            },
            include: [
                {
                    model: req.propertyDb.models.goods_receipts,
                    as: 'grn',
                    where: { outlet_id },
                    attributes: ['id', 'grn_no', 'receipt_date']
                }
            ],
            order: [['expiry_date', 'ASC']]
        });
        let createdCount = 0;
        for (const item of expiringItems) {
            const expDate = new Date(item.expiry_date);
            const daysLeft = Math.ceil((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
            const title = daysLeft < 0 ? `🚨 Expired Stock: ${item.item_name}` : `⚠️ Critical Expiry (<30d): ${item.item_name}`;
            const message = `Item ${item.item_name} (Code: ${item.item_code || '--'}, Batch GRN #${item.grn?.grn_no || '--'}) ${daysLeft < 0 ? `expired on ${item.expiry_date}.` : `will expire on ${item.expiry_date} (${daysLeft} days remaining).`} Please review inventory.`;
            // Check if notification exists
            const existing = await req.propertyDb.models.system_notifications.findOne({
                where: {
                    outlet_id,
                    module: 'EXPIRY_ALERT',
                    entity_id: item.id
                }
            });
            if (!existing) {
                await req.propertyDb.models.system_notifications.create({
                    outlet_id,
                    module: 'EXPIRY_ALERT',
                    title,
                    message,
                    type: daysLeft < 0 ? 'CRITICAL' : 'WARNING',
                    entity_id: item.id,
                    is_read: false
                });
                createdCount++;
            }
        }
        return res.json({
            success: true,
            message: `Batch expiry scan completed. ${createdCount} notification alerts generated.`,
            count: createdCount
        });
    }
    catch (err) {
        console.error('[TRIGGER EXPIRY ALERTS ERROR]', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.triggerExpiryNotifications = triggerExpiryNotifications;
