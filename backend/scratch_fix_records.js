"use strict";
require('dotenv').config();
const db = require('./db/models');
(async () => {
    // Update sale 226 and 227 to 6395059482
    await db.models.sales_headers.update({ customer_phone: '6395059482' }, { where: { id: [226, 227] } });
    // Update advance 12 to 6395059482
    await db.models.customer_advances.update({ customer_phone: '6395059482' }, { where: { id: 12 } });
    // Remove duplicate customer 9
    await db.models.customers.destroy({ where: { id: 9 } });
    console.log('Updated records successfully.');
    process.exit(0);
})();
