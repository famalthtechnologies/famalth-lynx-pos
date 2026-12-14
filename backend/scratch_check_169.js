"use strict";
require('dotenv').config();
const db = require('./db/models');
(async () => {
    const sale170 = await db.models.sales_headers.findOne({
        where: { sale_no: 'FAM-170-26' },
        raw: true
    });
    console.log('Sale 170:', sale170);
    process.exit(0);
})();
