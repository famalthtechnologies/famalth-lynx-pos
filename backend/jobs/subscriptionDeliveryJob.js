"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDraftForSubscription = createDraftForSubscription;
exports.runSubscriptionDelivery = runSubscriptionDelivery;
exports.startSubscriptionDeliveryJob = startSubscriptionDeliveryJob;
exports.getSubscriptionDraftOrdersToday = getSubscriptionDraftOrdersToday;
const node_cron_1 = __importDefault(require("node-cron"));
const sequelize_1 = require("sequelize");
const outletCountry_1 = require("../utils/outletCountry");
const subscriptionUsage_service_1 = require("../services/subscriptionUsage.service");
const lastRunDateByOutlet = new Map();
let globalLastRunDate = null;
function todayStr() {
    const now = new Date();
    const offsetMs = 5.5 * 60 * 60 * 1000;
    const ist = new Date(now.getTime() + offsetMs);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ist.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}
function log(msg, isError = false) {
    const ts = new Date().toISOString();
    const prefix = isError ? '[ERROR]' : '[INFO]';
    const line = ts + ' [SUBSCRIPTION_JOB] ' + prefix + ' ' + msg;
    if (isError)
        console.error(line);
    else
        console.log(line);
}
async function nextSubscriptionSaleNumber(db, outletId, today, transaction) {
    const prefix = 'DRAFT-SUB-' + today.replace(/-/g, '') + '-';
    const [row] = await db.query("SELECT COALESCE(MAX(substring(sale_no FROM '[0-9]+$')::bigint), 0) + 1 AS n " +
        "FROM sales_headers WHERE outlet_id = :outletId AND sale_no ~ :pattern", { replacements: { outletId, pattern: '^' + prefix + '[0-9]+$' }, type: db.QueryTypes.SELECT, transaction });
    return prefix + String(row.n).padStart(4, '0');
}
function recurringDeliverySubscription(sub) {
    const type = String(sub.subscription_type || 'DAILY_QTY').trim().toUpperCase();
    return type === 'DAILY_QTY' && String(sub.source_module || '').trim().toUpperCase() !== 'CLINIC'
        && !(Number(sub.total_allowed_services) > 0);
}
function salesQuantity(value, itemId) {
    const quantity = Number(value ?? 0);
    const rounded = Math.round((quantity + Number.EPSILON) * 100) / 100;
    if (!Number.isFinite(quantity) || quantity < 0 || (quantity > 0 && rounded === 0)) {
        throw new Error(`Item ${itemId} has an invalid daily quantity for a sale (${value}). Enter at least 0.01.`);
    }
    return rounded;
}
async function createDraftForSubscription(db, sub, outletId, today) {
    if (!recurringDeliverySubscription(sub) || sub.active_subscription === false
        || (sub.status && sub.status !== 'ACTIVE')
        || sub.start_date > today || sub.end_date < today)
        return undefined;
    let transaction;
    try {
        transaction = await db.transaction();
        const subItems = await db.models.milk_subscription_items.findAll({
            where: { subscription_id: sub.id },
            include: [{ model: db.models.item_master, as: 'item', where: { outlet_id: outletId }, required: false }],
            order: [['id', 'ASC']],
            transaction
        });
        const lines = [];
        let totalQty = 0;
        let subTotal = 0;
        const configuredItems = subItems.length > 0 ? subItems : [{
                item_id: sub.item_id,
                daily_qty: sub.daily_allowed_qty,
                item: sub.item || sub.item_master
            }];
        const balances = new Map();
        let positiveLimit = false;
        for (const configured of configuredItems) {
            const dailyQty = salesQuantity(configured.daily_qty, configured.item_id);
            if (dailyQty === 0)
                continue;
            positiveLimit = true;
            if (!configured.item) {
                throw new Error('Subscription item ' + configured.item_id + ' is missing for outlet ' + outletId);
            }
            let balance = balances.get(configured.item_id);
            if (!balance) {
                const usedToday = await (0, subscriptionUsage_service_1.subscriptionConsumedQtyForDay)(db, outletId, sub.id, today, transaction, configured.item_id);
                const advance = await (0, subscriptionUsage_service_1.findSubscriptionQuantityAdvance)(db, outletId, sub.id, configured.item_id, transaction);
                let remainingQty = advance ? Number(advance.available_qty) : Infinity;
                const bonusQty = configured.item_id === sub.item_id ? Number(sub.bonus_qty || 0) : 0;
                if (advance && bonusQty > 0) {
                    const totalUsed = await (0, subscriptionUsage_service_1.subscriptionTotalConsumedQty)(db, outletId, sub.id, configured.item_id, transaction);
                    remainingQty = Math.min(remainingQty + bonusQty, Number(advance.original_qty) + bonusQty - totalUsed);
                }
                balance = { usedToday, remainingQty };
                balances.set(configured.item_id, balance);
            }
            const qty = Number(Math.max(0, Math.min(dailyQty - balance.usedToday, balance.remainingQty)).toFixed(2));
            balance.usedToday = Math.max(0, balance.usedToday - dailyQty);
            balance.remainingQty -= qty;
            if (qty === 0)
                continue;
            const rate = parseFloat(configured.rate_override ?? configured.item.retail_sale_price ?? configured.item.rate ?? 0);
            const amount = rate * qty;
            totalQty += qty;
            subTotal += amount;
            lines.push({
                item_id: configured.item_id,
                item_master: configured.item,
                qty,
                rate,
                amount
            });
        }
        if (!positiveLimit) {
            throw new Error('No items with a positive daily delivery quantity are configured.');
        }
        if (lines.length === 0) {
            await transaction.rollback();
            return undefined;
        }
        const saleNo = await nextSubscriptionSaleNumber(db, outletId, today, transaction);
        const profile = await (0, outletCountry_1.registeredOutletProfile)(db, Number(outletId), transaction);
        const dailyDeliveryCharge = parseFloat(sub.delivery_charge_amount || 0.0);
        const dailyDeliveryGstPercent = parseFloat(sub.delivery_charge_gst_percent || 0.0);
        const dailyDeliveryTaxAmount = parseFloat(sub.delivery_charge_tax_amount || 0.0);
        const charges = dailyDeliveryCharge > 0 ? [
            {
                name: 'Subscription Delivery',
                code: 'DELIVERY',
                amount: dailyDeliveryCharge,
                calculationValue: dailyDeliveryCharge,
                taxable: dailyDeliveryGstPercent > 0,
                autoApply: true,
                isEnabled: true,
                taxType: (0, outletCountry_1.outletTaxLabel)(profile.billing_country),
                taxPercent: dailyDeliveryGstPercent,
                taxAmount: dailyDeliveryTaxAmount
            }
        ] : [];
        const totalChargesAmount = dailyDeliveryCharge + dailyDeliveryTaxAmount;
        const totalPayable = subTotal + totalChargesAmount;
        const header = await db.models.sales_headers.create({
            outlet_id: outletId, sale_no: saleNo, sale_date: new Date(today),
            customer_name: sub.customer_name || 'Subscription Customer',
            customer_phone: sub.customer_phone || '', customer_address: sub.customer_address || '',
            customer_gstin: sub.customer_gstin || null, payment_mode: 'UNSETTLED',
            payment_reference: null, initial_amount_paid: 0, amount_paid: 0,
            change_amount: 0, balance_due: totalPayable, order_type: 'B2C',
            billing_country: profile.billing_country, billing_tax_mode: profile.billing_tax_mode,
            currency_code: profile.base_currency_code, bill_format: 'A4',
            tax_percent: 0, total_qty: totalQty, sub_total: subTotal, taxable_amount: subTotal,
            cgst_amount: 0, sgst_amount: 0, igst_amount: 0, total_tax: 0,
            tax_breakup: [], charges: charges, charge_total: dailyDeliveryCharge, charge_tax_total: dailyDeliveryTaxAmount,
            total_discount: 0, round_off_amount: 0, net_amount: totalPayable,
            scheme_discount: 0, manual_discount_type: null,
            manual_discount_value: 0, manual_discount_amount: 0,
            notes: '[SUBSCRIPTION_AUTO] subscription_id=' + sub.id + ' | ' + (sub.customer_name || ''),
            status: 'DRAFT', version_no: 1, is_latest: true, is_deleted: false,
        }, { transaction });
        for (const ln of lines) {
            await db.models.sales_items.create({
                sale_id: header.id, item_id: ln.item_id,
                item_code: ln.item_master.item_code || '', item_name: ln.item_master.item_name || '',
                hsn_sac_code: ln.item_master.hsn_sac_code || '',
                qty: ln.qty, original_qty: ln.qty, unit: ln.item_master.unit || 'PCS', rate: ln.rate, amount: ln.amount,
                tax_type: ln.item_master.tax_type || (0, outletCountry_1.outletTaxLabel)(profile.billing_country),
                tax_percent: ln.item_master.tax_percent || 0,
                taxable_amount: ln.amount, tax_amount: 0, line_discount: 0,
                line_total: ln.amount, net_amount: ln.amount,
                is_scheme_free: false, is_advance_free: false,
            }, { transaction });
        }
        await transaction.commit();
        log('Draft created sub=' + sub.id + ' sale=' + saleNo + ' outlet=' + outletId);
        return header.id;
    }
    catch (err) {
        if (transaction && !transaction.finished)
            await transaction.rollback();
        log('Draft create failed sub=' + sub.id + ': ' + err.message, true);
        return null;
    }
}
async function runSubscriptionDelivery(db) {
    const today = todayStr();
    log('Starting for date: ' + today);
    try {
        const activeSubCount = await db.models.milk_subscriptions.count({
            where: {
                status: 'ACTIVE',
                active_subscription: true,
                start_date: { [sequelize_1.Op.lte]: today },
                end_date: { [sequelize_1.Op.gte]: today }
            }
        });
        if (activeSubCount === 0) {
            log('No active subscriptions found system-wide. Skipping execution.');
            return true;
        }
        const outlets = await db.models.system_settings.findAll({ attributes: ['outlet_id'] });
        if (!outlets || outlets.length === 0) {
            log('No outlets. Skipping.');
            return true;
        }
        let allSucceeded = true;
        for (const outletSetting of outlets) {
            const outletId = outletSetting.outlet_id;
            if (lastRunDateByOutlet.get(outletId) === today) {
                log('Outlet ' + outletId + ': already ran today.');
                continue;
            }
            let subscriptions = [];
            try {
                subscriptions = await db.models.milk_subscriptions.findAll({
                    where: {
                        outlet_id: outletId,
                        status: 'ACTIVE',
                        active_subscription: true,
                        start_date: { [sequelize_1.Op.lte]: today },
                        end_date: { [sequelize_1.Op.gte]: today }
                    },
                    include: [{ model: db.models.item_master, as: 'item', required: false, where: { outlet_id: outletId },
                            attributes: ['item_code', 'item_name', 'unit', 'rate', 'retail_sale_price', 'hsn_sac_code', 'tax_percent', 'tax_type', 'is_tax_inclusive'] }],
                });
            }
            catch (err) {
                log('Subscription lookup failed for outlet ' + outletId + ': ' + err.message, true);
                allSucceeded = false;
                continue;
            }
            log('Outlet ' + outletId + ': ' + subscriptions.length + ' active subscriptions');
            let processed = 0, skipped = 0, failed = 0;
            for (const sub of subscriptions) {
                if (!recurringDeliverySubscription(sub)) {
                    skipped++;
                    continue;
                }
                let alreadyDone = false;
                try {
                    const ex = await db.query(
                    // Keep cancelled and superseded drafts in the daily deduplication check.
                    'SELECT id FROM sales_headers WHERE outlet_id=:oid AND left(notes, length(:tag))=:tag AND sale_date::date=:today LIMIT 1', { replacements: { oid: outletId, tag: '[SUBSCRIPTION_AUTO] subscription_id=' + sub.id + ' | ', today }, type: db.QueryTypes.SELECT });
                    alreadyDone = ex && ex.length > 0;
                }
                catch (error) {
                    log('Duplicate check failed for subscription ' + sub.id + ': ' + error.message, true);
                    failed++;
                    continue;
                }
                if (alreadyDone) {
                    skipped++;
                    continue;
                }
                const saleId = await createDraftForSubscription(db, sub, outletId, today);
                if (saleId === undefined)
                    skipped++;
                else if (saleId === null)
                    failed++;
                else
                    processed++;
            }
            log('Outlet ' + outletId + ': processed=' + processed + ' skipped=' + skipped + ' failed=' + failed, failed > 0);
            if (failed === 0)
                lastRunDateByOutlet.set(outletId, today);
            else
                allSucceeded = false;
        }
        log(allSucceeded ? 'Job completed.' : 'Job finished with failures eligible for retry.', !allSucceeded);
        return allSucceeded;
    }
    catch (err) {
        log('Job failed: ' + err.message, true);
        return false;
    }
}
const { withDistributedLock } = require('../utils/distributedLock');
async function tryRunOnce(db) {
    const today = todayStr();
    if (globalLastRunDate === today)
        return;
    const succeeded = await withDistributedLock(db, `subscription_delivery_job_${today}`, () => runSubscriptionDelivery(db));
    if (succeeded)
        globalLastRunDate = today;
}
function startSubscriptionDeliveryJob(db) {
    log('Scheduler init...');
    node_cron_1.default.schedule('0 6 * * *', async () => { log('6AM trigger'); await tryRunOnce(db); });
    node_cron_1.default.schedule('0 7 * * *', async () => { log('7AM trigger'); await tryRunOnce(db); });
    node_cron_1.default.schedule('0 8 * * *', async () => { log('8AM trigger'); await tryRunOnce(db); });
    const hour = new Date().getHours();
    if (hour >= 6 && hour < 11) {
        log('Server start at hour=' + hour + ', running immediately');
        tryRunOnce(db).catch((e) => log('Server-start failed: ' + e.message, true));
    }
    else {
        log('Server start at hour=' + hour + ', waiting for 6-8 AM cron.');
    }
    log('Scheduler ready. Crons: 0 6/7/8 * * *');
}
async function getSubscriptionDraftOrdersToday(req, res) {
    try {
        const outletId = req.user.outlet_id;
        const today = todayStr();
        const results = await req.propertyDb.query('SELECT sh.id,sh.sale_no,sh.customer_name,sh.customer_phone,sh.net_amount,sh.notes,sh.sale_date,sh.status,sh.customer_address FROM sales_headers sh WHERE sh.outlet_id=:oid AND sh.status=:st AND sh.notes LIKE :pat AND sh.sale_date::date=:today AND sh.is_deleted=FALSE AND sh.is_latest=TRUE ORDER BY sh.created_at ASC', { replacements: { oid: outletId, st: 'DRAFT', pat: '%[SUBSCRIPTION_AUTO]%', today }, type: req.propertyDb.QueryTypes.SELECT });
        res.json({ success: true, data: results, count: results.length });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
}
