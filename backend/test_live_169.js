"use strict";
const http = require('http');
const jwt = require('./utils/jwt.util');
const token = jwt.sign({ id: 1, user_id: 1, role: 'ADMIN', outlet_code: 'OUT_1', outlet_id: 1 });
const req = http.request({
    host: 'localhost',
    port: 3000,
    path: '/api/finance/customer-ledger?customer_phone=6395059482&customer_name=Ajay',
    method: 'GET',
    headers: { 'Authorization': 'Bearer ' + token }
}, res => {
    let d = '';
    res.on('data', c => d += c);
    res.on('end', () => {
        try {
            const data = JSON.parse(d);
            console.log('STATUS:', res.statusCode);
            console.log('Summary:', data.summary);
            console.log('Total transactions:', data.transactions?.length);
            const bills169 = data.transactions?.filter(t => t.voucher_no && t.voucher_no.includes('169'));
            console.log('Transactions with 169 in Ajay ledger:', bills169);
        }
        catch (e) {
            console.log('Error parsing JSON:', d);
        }
    });
});
req.on('error', err => console.error('Req error:', err));
req.end();
