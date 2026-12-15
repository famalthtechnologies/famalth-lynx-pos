"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startLicenseExpiryNotificationJob = startLicenseExpiryNotificationJob;
const node_cron_1 = __importDefault(require("node-cron"));
const sequelize_1 = require("sequelize");
const controlPlaneNotification_service_1 = __importDefault(require("../services/controlPlaneNotification.service"));
const licenseManager_1 = __importDefault(require("../controllers/public/licenseManager"));
async function runLicenseMaintenance(db) {
    const result = await db.transaction(async (transaction) => {
        const [mode] = await db.query('SELECT released FROM master_billing_mode WHERE singleton FOR SHARE', { type: sequelize_1.QueryTypes.SELECT, transaction });
        if (!mode || mode.released)
            return { released: mode?.released === true, extended: 0 };
        // Recheck the expiry in the UPDATE so concurrent workers cannot extend the same term twice.
        const updated = await db.query(`
      UPDATE master_licenses AS license
      SET valid_till = license.valid_till + 30,
          next_payment_date = license.valid_till + 30,
          updated_at = now()
      FROM master_tenants AS tenant
      WHERE tenant.id = license.tenant_id
        AND tenant.status = 'ACTIVE' AND license.status = 'ACTIVE'
        AND license.valid_till BETWEEN (statement_timestamp() AT TIME ZONE 'UTC')::date
          AND (statement_timestamp() AT TIME ZONE 'UTC')::date + 10
      RETURNING license.id
    `, { type: sequelize_1.QueryTypes.SELECT, transaction });
        return { released: false, extended: updated.length };
    });
    if (result.extended > 0) {
        licenseManager_1.default.invalidateLicenseCache(undefined);
        console.log(`Extended ${result.extended} Beta licenses by 30 days.`);
    }
    if (result.released) {
        const notices = await controlPlaneNotification_service_1.default.checkAndDispatchExpiryAndRenewalNotices(db);
        console.log(`Sent ${notices.renewalCount} renewal invoices and ${notices.expiredCount} expiry notices.`);
    }
}
function startLicenseExpiryNotificationJob(db) {
    if (!db)
        return;
    const run = () => runLicenseMaintenance(db).catch((error) => {
        console.error('License maintenance failed:', error.message);
    });
    node_cron_1.default.schedule('0 9 * * *', run);
    setTimeout(run, 15000);
}
module.exports = { startLicenseExpiryNotificationJob };
