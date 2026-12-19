"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MASTER_NATURAL_KEYS = void 0;
exports.findExistingMasterByNaturalKey = findExistingMasterByNaturalKey;
const sequelize_1 = require("sequelize");
/**
 * Candidate natural keys (in priority order) for master tables to prevent
 * duplicate records during backup restore or local<->cloud migration when
 * primary key IDs differ from auto-created records in the target database.
 */
exports.MASTER_NATURAL_KEYS = {
    hr_offices: [['outlet_id', 'office_code'], ['outlet_id', 'office_name']],
    hr_departments: [['outlet_id', 'department_code'], ['outlet_id', 'department_name']],
    hr_designations: [['outlet_id', 'name']],
    hr_shifts: [['outlet_id', 'name']],
    hr_pay_structures: [['outlet_id', 'name']],
    hr_salary_components: [['outlet_id', 'name']],
    hr_leave_types: [['outlet_id', 'name']],
    hr_holidays: [['outlet_id', 'holiday_date', 'name']],
    hr_employees: [['outlet_id', 'employee_code']],
    hr_biometric_devices: [['outlet_id', 'device_ip'], ['outlet_id', 'device_name']],
    clinic_doctors: [['outlet_id', 'name'], ['outlet_id', 'phone']],
    clinic_services: [['outlet_id', 'name']],
    clinic_patients: [['outlet_id', 'phone']],
    item_master: [['outlet_id', 'item_code'], ['outlet_id', 'item_name']],
    product_templates: [['outlet_id', 'template_name'], ['outlet_id', 'name']],
    item_groups: [['outlet_id', 'name'], ['outlet_id', 'group_name']],
    subcategories: [['outlet_id', 'name']],
    brands: [['outlet_id', 'name']],
    customers: [['outlet_id', 'customer_phone'], ['outlet_id', 'phone'], ['outlet_id', 'email']],
    suppliers: [['outlet_id', 'phone'], ['outlet_id', 'name']],
    supplier_master: [['outlet_id', 'phone'], ['outlet_id', 'supplier_name'], ['outlet_id', 'name']],
    taxes_master: [['outlet_id', 'name']],
    tax_groups: [['outlet_id', 'name'], ['outlet_id', 'group_name']],
    tax_profiles: [['outlet_id', 'name']],
    stock_locations: [['outlet_id', 'location_code'], ['outlet_id', 'name'], ['outlet_id', 'location_name']],
    restaurant_floors: [['outlet_id', 'name'], ['outlet_id', 'floor_name']],
    floors: [['outlet_id', 'name']],
    dining_areas: [['outlet_id', 'name']],
    table_types: [['outlet_id', 'name']],
    restaurant_tables: [['outlet_id', 'table_number'], ['outlet_id', 'table_name']],
    kitchen_stations: [['outlet_id', 'name'], ['outlet_id', 'station_name']],
    kot_printers: [['outlet_id', 'name'], ['outlet_id', 'printer_name']],
    bank_accounts: [['outlet_id', 'account_number'], ['outlet_id', 'bank_name', 'account_name']],
    payment_methods: [['outlet_id', 'name']],
    sale_sources: [['outlet_id', 'name']],
    numbering_settings: [['outlet_id', 'document_type']],
    document_sequences: [['outlet_id', 'document_type']],
    property_info: [['outlet_id']],
    system_settings: [['outlet_id']],
    app_branding: [['outlet_id']],
    bill_value_promos: [['outlet_id', 'promo_name'], ['outlet_id', 'name']],
    sales_schemes: [['outlet_id', 'scheme_name'], ['outlet_id', 'name']],
    transport_vehicles: [['outlet_id', 'vehicle_number']],
    transport_drivers: [['outlet_id', 'phone']],
    // Transactional, Ledger & Operational Tables (prevent duplicate records on non-overwrite restore)
    sales_headers: [['outlet_id', 'bill_no'], ['outlet_id', 'invoice_no'], ['outlet_id', 'bill_number']],
    purchase_orders: [['outlet_id', 'po_number'], ['outlet_id', 'po_no']],
    goods_receipts: [['outlet_id', 'grn_number'], ['outlet_id', 'grn_no']],
    supplier_bills: [['outlet_id', 'bill_number'], ['outlet_id', 'bill_no']],
    supplier_payments: [['outlet_id', 'payment_no'], ['outlet_id', 'reference_no']],
    kot_headers: [['outlet_id', 'kot_number'], ['outlet_id', 'kot_no']],
    accounting_vouchers: [['outlet_id', 'voucher_no'], ['outlet_id', 'voucher_number']],
    expenses: [['outlet_id', 'expense_no'], ['outlet_id', 'voucher_no']],
    stock_ledger: [['outlet_id', 'item_code', 'txn_type', 'ref_no', 'txn_date']],
    cash_ledger: [['outlet_id', 'txn_type', 'ref_no', 'txn_date', 'amount']],
    stock_transfer_headers: [['transfer_no']],
    damage_headers: [['outlet_id', 'damage_no']],
    customer_orders: [['outlet_id', 'order_number'], ['outlet_id', 'order_no']],
    clinic_appointments: [['outlet_id', 'appointment_no'], ['outlet_id', 'patient_phone', 'appointment_date', 'appointment_time']],
    table_reservations: [['outlet_id', 'reservation_code'], ['outlet_id', 'customer_phone', 'reservation_date', 'reservation_time']],
    hr_attendance_punches: [['outlet_id', 'employee_id', 'punch_date']],
    hr_payroll_runs: [['outlet_id', 'month', 'year']],
    hr_leave_balances: [['outlet_id', 'employee_id', 'leave_type_id', 'year']],
    milk_subscriptions: [['outlet_id', 'customer_id', 'item_id']],
    user_notes: [['outlet_id', 'user_id', 'title', 'created_at']],
};
/**
 * Checks if a master row already exists in the target table by natural key.
 * Returns the existing row's `id` if found, or `null` if no duplicate exists.
 */
async function findExistingMasterByNaturalKey(db, tableName, row, validCols, transaction) {
    const keySets = exports.MASTER_NATURAL_KEYS[tableName];
    if (!keySets || !row || typeof row !== 'object')
        return null;
    const hasCol = (col) => {
        if (!validCols)
            return true;
        return validCols instanceof Map ? validCols.has(col) : validCols.has(col);
    };
    for (const keyCols of keySets) {
        const allPresent = keyCols.every((c) => {
            if (!hasCol(c))
                return false;
            const v = row[c];
            return v != null && (tableName === 'customers' && c === 'customer_phone'
                ? String(v) !== '' : String(v).trim() !== '');
        });
        if (!allPresent)
            continue;
        const whereParts = [];
        const bind = [];
        keyCols.forEach((col, idx) => {
            const val = row[col];
            if (typeof val === 'number' || col === 'outlet_id') {
                whereParts.push(`"${col}" = $${idx + 1}`);
                bind.push(Number(val));
            }
            else if (tableName === 'customers' && col === 'customer_phone') {
                // Match the exact value used by idx_customers_outlet_phone.
                whereParts.push(`"${col}" = $${idx + 1}`);
                bind.push(String(val));
            }
            else {
                whereParts.push(`LOWER(TRIM("${col}"::text)) = LOWER(TRIM($${idx + 1}::text))`);
                bind.push(String(val));
            }
        });
        const sql = `SELECT id FROM "${tableName}" WHERE ${whereParts.join(' AND ')} LIMIT 1;`;
        try {
            if (transaction) {
                await db.query('SAVEPOINT sp_nk', { transaction });
            }
            const rows = await db.query(sql, {
                bind,
                type: sequelize_1.QueryTypes.SELECT,
                ...(transaction ? { transaction } : {}),
            });
            if (transaction) {
                await db.query('RELEASE SAVEPOINT sp_nk', { transaction });
            }
            if (Array.isArray(rows) && rows.length > 0 && rows[0]?.id !== undefined) {
                return rows[0].id;
            }
        }
        catch (_) {
            if (transaction) {
                await db.query('ROLLBACK TO SAVEPOINT sp_nk', { transaction }).catch(() => { });
            }
        }
    }
    return null;
}
