"use strict";
const http = require('http');
const jwt = require('./utils/jwt.util');
const token = jwt.sign({ id: 1, user_id: 1, role: 'ADMIN', outlet_code: 'OUT_1', outlet_id: 1 });
const options = {
    hostname: 'localhost',
    port: 3000,
    path: '/api/finance/customer-ledger?customer_phone=6395059482&customer_name=Ajay',
    headers: { Authorization: 'Bearer ' + token }
};
http.get(options, (res) => {
    let body = '';
    res.on('data', chunk => body += chunk);
    res.on('end', () => {
        try {
            const json = JSON.parse(body);
            console.log('STATUS:', res.statusCode);
            console.log('SUMMARY:', json.summary);
            const tx169 = json.transactions.filter(t => t.voucher_no && t.voucher_no.includes('169'));
            console.log('TRANSACTIONS 169:', tx169);
        }
        catch (e) {
            console.log('Error parsing:', body);
        }
    });
}).on('error', err => console.error('HTTP Error:', err.message));
