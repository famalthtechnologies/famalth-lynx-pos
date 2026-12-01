"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.processRecurringExpenses = processRecurringExpenses;
exports.startRecurringExpensesJob = startRecurringExpensesJob;
const currency_1 = require("../utils/currency");
const node_cron_1 = __importDefault(require("node-cron"));
const sequelize_1 = require("sequelize");
const { toOutletDateYmd } = require('../utils/timezoneHelper');
/**
 * Process all recurring expenses:
 * 1. Generate expense entries for due/past items, and shift next_generation_date to the future.
 * 2. Auto-create Sticky Notes in user_notes for expenses coming up within remind_days_before (default 7 days).
 * @param db Sequelize instance
 */
async function processRecurringExpenses(db) {
    try {
        const today = new Date();
        const todayStr = toOutletDateYmd(today, process.env.TZ || 'Asia/Kolkata');
        // 1. Process due or past recurring expenses
        const dueExpenses = await db.models.recurring_expenses.findAll({
            where: {
                is_active: true,
                next_generation_date: {
                    [sequelize_1.Op.lte]: todayStr
                }
            }
        });
        for (const item of dueExpenses) {
            const t = await db.transaction();
            try {
                // Fetch or create category row if available
                let categoryName = 'General';
                let categoryRow = null;
                if (item.expense_category_id) {
                    categoryRow = await db.models.expense_categories.findOne({
                        where: { id: item.expense_category_id },
                        transaction: t
                    });
                    if (categoryRow) {
                        categoryName = categoryRow.name || categoryRow.category_name || 'General';
                    }
                }
                if (!categoryRow && db.models.expense_categories) {
                    categoryRow = await db.models.expense_categories.findOne({
                        where: { outlet_id: item.outlet_id },
                        transaction: t
                    });
                    if (!categoryRow) {
                        categoryRow = await db.models.expense_categories.create({
                            outlet_id: item.outlet_id,
                            category_name: 'Operational Expense',
                            is_active: true
                        }, { transaction: t });
                    }
                    categoryName = categoryRow.category_name || categoryRow.name || 'Operational Expense';
                }
                const amt = parseFloat(item.amount) || 0.0;
                const vRefNo = `REC-EXP-${item.id}-${todayStr.replace(/-/g, '')}`;
                const vNo = `PV-REC-${item.id}-${Date.now().toString().slice(-4)}`;
                // 1. Insert official expense record into expenses table
                let expenseRecord = null;
                if (db.models.expenses) {
                    expenseRecord = await db.models.expenses.create({
                        outlet_id: item.outlet_id,
                        category_id: categoryRow ? categoryRow.id : null,
                        invoice_ref_no: vRefNo,
                        payment_date: todayStr,
                        payment_method: 'CASH',
                        is_tax_inclusive: true,
                        base_amount: amt,
                        total_tax_amount: 0,
                        total_deduction_amount: 0,
                        net_payable_amount: amt,
                        expense_note: `[Automated Recurring] ${item.description || ''}`,
                        status: 'Paid',
                        created_by: 1
                    }, { transaction: t });
                }
                // 2. Auto-create Accounting Voucher (PAYMENT) in accounting_vouchers
                if (db.models.accounting_vouchers) {
                    try {
                        await db.models.accounting_vouchers.create({
                            outlet_id: item.outlet_id,
                            voucher_no: vNo,
                            voucher_type: 'PAYMENT',
                            voucher_date: todayStr,
                            payment_mode: 'CASH',
                            reference_no: vRefNo,
                            narration: `[Automated Recurring] ${item.description || categoryName}`,
                            total_amount: amt,
                            debit_account_name: categoryName,
                            debit_account_type: 'EXPENSE',
                            credit_account_name: 'CASH',
                            credit_account_type: 'ASSET',
                            status: 'APPROVED',
                            created_by: 1
                        }, { transaction: t });
                    }
                    catch (vErr) {
                        console.warn('[JOBS] accounting_vouchers create warning:', vErr.message);
                    }
                }
                // 3. Post debit entry directly into General/Cash Ledger
                try {
                    const { createLedgerEntry } = require('../services/cashLedger.service');
                    await createLedgerEntry({
                        db,
                        outlet_id: item.outlet_id,
                        txn_date: todayStr,
                        transaction_type: 'EXPENSE',
                        reference_type: 'EXPENSE',
                        reference_id: expenseRecord ? expenseRecord.id : item.id,
                        reference_no: vNo,
                        party_name: categoryName,
                        payment_method: 'CASH',
                        amount_out: amt,
                        notes: `[Automated Recurring] ${item.description || ''}`,
                        created_by: 1,
                        transaction: t
                    });
                }
                catch (ledgerErr) {
                    console.warn('[JOBS] createLedgerEntry warning:', ledgerErr.message);
                }
                // 4. Insert legacy expense_entries for backward compatibility
                if (db.models.expense_entries) {
                    await db.models.expense_entries.create({
                        outlet_id: item.outlet_id,
                        expense_date: todayStr,
                        category: categoryName,
                        amount: amt,
                        note: `[Automated Recurring] ${item.description || ''}`
                    }, { transaction: t });
                }
                // Compute next trigger date step-by-step until nextDate > todayStr
                let nextDate = new Date(item.next_generation_date);
                while (true) {
                    if (item.frequency === 'DAILY') {
                        nextDate.setDate(nextDate.getDate() + 1);
                    }
                    else if (item.frequency === 'WEEKLY') {
                        nextDate.setDate(nextDate.getDate() + 7);
                    }
                    else if (item.frequency === 'MONTHLY') {
                        nextDate.setMonth(nextDate.getMonth() + 1);
                    }
                    else if (item.frequency === 'YEARLY') {
                        nextDate.setFullYear(nextDate.getFullYear() + 1);
                    }
                    else {
                        break;
                    }
                    const checkStr = nextDate.toISOString().split('T')[0];
                    if (checkStr > todayStr)
                        break;
                }
                const nextDateStr = nextDate.toISOString().split('T')[0];
                await item.update({
                    last_generation_date: todayStr,
                    next_generation_date: nextDateStr
                }, { transaction: t });
                await t.commit();
                console.log(`[JOBS] Generated recurring expense #${item.id} (${item.description}) & shifted next date to ${nextDateStr}`);
            }
            catch (itemErr) {
                if (t && !t.finished)
                    await t.rollback();
                console.error(`[JOBS] Failed to process recurring expense #${item.id}:`, itemErr.message);
            }
        }
        // 2. Advance reminder Sticky Note auto-creation
        const activeExpenses = await db.models.recurring_expenses.findAll({
            where: { is_active: true }
        });
        for (const item of activeExpenses) {
            const remindDays = parseInt(item.remind_days_before !== undefined && item.remind_days_before !== null
                ? item.remind_days_before
                : 7, 10);
            const dueDate = new Date(item.next_generation_date);
            const remindDate = new Date(dueDate);
            remindDate.setDate(remindDate.getDate() - remindDays);
            const remindDateStr = remindDate.toISOString().split('T')[0];
            if (todayStr >= remindDateStr) {
                const currency = await (0, currency_1.loadCurrency)(db, item.outlet_id);
                const noteTitle = `💸 Recurring Expense: ${item.description || 'Bill'} (${currency.format(item.amount)})`;
                const existingNotes = await db.query(`
          SELECT id FROM user_notes 
          WHERE outlet_id = :outlet_id 
            AND title = :title 
            AND (is_trashed = false OR is_trashed IS NULL)
          LIMIT 1
          `, {
                    replacements: {
                        outlet_id: item.outlet_id,
                        title: noteTitle
                    },
                    type: db.QueryTypes.SELECT
                });
                if (!existingNotes || existingNotes.length === 0) {
                    await db.query(`
            INSERT INTO user_notes (outlet_id, user_id, title, content, color_hex, is_pinned, is_completed, is_archived, is_trashed, reminder_type, reminder_date, reminder_time, "createdAt", "updatedAt")
            VALUES (:outlet_id, 1, :title, :content, '#FFEDD5', true, false, false, false, 'SPECIFIC_DATE', :reminder_date, '09:00 AM', NOW(), NOW())
            `, {
                        replacements: {
                            outlet_id: item.outlet_id,
                            title: noteTitle,
                            content: `Scheduled recurring expense of ${currency.format(item.amount)} due on ${item.next_generation_date}. Frequency: ${item.frequency}.`,
                            reminder_date: item.next_generation_date
                        },
                        type: db.QueryTypes.INSERT
                    });
                    console.log(`[JOBS] Auto-created Sticky Note reminder for recurring expense #${item.id} (${item.description}) due on ${item.next_generation_date}`);
                }
            }
        }
    }
    catch (error) {
        console.error('[JOBS] Error during processRecurringExpenses run:', error.message);
    }
}
/**
 * Starts the automated recurring expenses generator job
 * @param db Sequelize instance
 */
function startRecurringExpensesJob(db) {
    console.log('▶️ [JOBS] Starting Recurring Expenses job...');
    const { withDistributedLock } = require('../utils/distributedLock');
    // Run immediately on server boot
    withDistributedLock(db, 'recurring_expenses_job', () => processRecurringExpenses(db));
    // Run every 15 minutes for load balancing
    node_cron_1.default.schedule('*/15 * * * *', async () => {
        await withDistributedLock(db, 'recurring_expenses_job', () => processRecurringExpenses(db));
    });
}
module.exports = { startRecurringExpensesJob, processRecurringExpenses };
