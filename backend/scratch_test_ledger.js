"use strict";
require('dotenv').config();
const http = require('http');
const jwtUtil = require('./utils/jwt.util');
function req(urlPath, token) {
    return new Promise((resolve) => {
        const opts = {
            hostname: 'localhost',
            port: 3000,
            path: urlPath,
            method: 'GET',
            headers: token ? { 'Authorization': 'Bearer ' + token } : {}
        };
        http.get(opts, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, body: JSON.parse(data || '{}') });
                }
                catch (e) {
                    resolve({ status: res.statusCode, body: data });
                }
            });
        });
    });
}
(async () => {
    const token = jwtUtil.sign({ id: 1, user_id: 1, role: 'ADMIN', outlet_code: 'OUT_1', outlet_id: 1 });
    const res = await req('/api/finance/customer-ledger?customer_phone=6395059482&customer_name=Ajay', token);
    console.log('Customer Ledger Status:', res.status);
    console.log('Summary:', res.body.summary);
    console.log('Transactions count:', res.body.transactions?.length);
    if (res.body.transactions?.length) {
        console.log('Top 5 transactions:');
        res.body.transactions.slice(0, 5).forEach(tx => {
            console.log(` - Date: ${tx.date?.slice(0, 10)} | Type: ${tx.voucher_type} | No: ${tx.voucher_no} | Debit: ${tx.debit} | Credit: ${tx.credit} | Desc: ${tx.description}`);
        });
    }
    process.exit(0);
})();
