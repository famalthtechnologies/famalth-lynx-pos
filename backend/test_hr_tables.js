"use strict";
process.env.DB_PORT = '5433';
const loadConfig = require('./utils/decryptConfig');
const { Sequelize } = require('sequelize');
const config = loadConfig();
const db = new Sequelize(config.db_database, config.db_user, config.db_password, {
    host: config.db_host || '127.0.0.1',
    port: 5433,
    dialect: 'postgres',
    logging: false
});
async function run() {
    await db.authenticate();
    const [sale] = await db.query("SELECT * FROM sales_headers WHERE sale_no LIKE '%FAM-185-26%' OR sale_no LIKE '%185%' LIMIT 1", { type: db.QueryTypes.SELECT });
    console.log("Sale Header:", sale);
    if (sale) {
        const items = await db.query("SELECT * FROM sales_items WHERE sale_id = :id", { replacements: { id: sale.id }, type: db.QueryTypes.SELECT });
        console.log("Sale Items:", items);
    }
    process.exit(0);
}
run();
