"use strict";
const db = require('../dist/db/models');
(async () => {
    try {
        const [sales] = await db.query(`
            SELECT s.id, s.sale_no, s.sale_date, s.net_amount, s.sub_total, s.taxable_amount, s.total_tax, s.charges, s.charge_tax_total, s.advance_amount, s.tax_breakup
            FROM sales_headers s
            ORDER BY s.id DESC LIMIT 4
        `);
        console.log('SALES:');
        for (const s of sales) {
            console.log('SALE:', s.id, s.sale_no, 'net:', s.net_amount, 'sub:', s.sub_total, 'taxable:', s.taxable_amount, 'tax:', s.total_tax, 'charges:', s.charges, 'chgTax:', s.charge_tax_total, 'breakup:', JSON.stringify(s.tax_breakup));
            const [items] = await db.query(`
                SELECT i.id, i.item_name, i.qty, i.rate, i.amount, i.taxable_amount, i.tax_amount, i.tax_percent, i.net_amount, i.is_advance_free, i.tax_breakup
                FROM sales_items i WHERE i.sale_id = ${s.id}
            `);
            for (const item of items) {
                console.log('  ITEM:', item.item_name, 'qty:', item.qty, 'rate:', item.rate, 'amount:', item.amount, 'taxable:', item.taxable_amount, 'tax:', item.tax_amount, 'net:', item.net_amount, 'pct:', item.tax_percent, 'breakup:', JSON.stringify(item.tax_breakup));
            }
        }
    }
    catch (e) {
        console.error(e);
    }
    process.exit(0);
})();
