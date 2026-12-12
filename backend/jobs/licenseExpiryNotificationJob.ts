import cron from 'node-cron';
import { QueryTypes, Sequelize } from 'sequelize';
import ControlPlaneNotificationService from '../services/controlPlaneNotification.service';
import licenseManager from '../controllers/public/licenseManager';

async function runLicenseMaintenance(db: Sequelize): Promise<void> {
  const result = await db.transaction(async transaction => {
    const [mode] = await db.query<{ released: boolean }>(
      'SELECT released FROM master_billing_mode WHERE singleton FOR SHARE',
      { type: QueryTypes.SELECT, transaction },
    );
    if (!mode || mode.released) return { released: mode?.released === true, extended: 0 };

    // Recheck the expiry in the UPDATE so concurrent workers cannot extend the same term twice.
    const updated = await db.query<{ id: string }>(`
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
    `, { type: QueryTypes.SELECT, transaction });
    return { released: false, extended: updated.length };
  });

  if (result.extended > 0) {
    licenseManager.invalidateLicenseCache(undefined);
    console.log(`Extended ${result.extended} Beta licenses by 30 days.`);
  }
  if (result.released) {
    const notices = await ControlPlaneNotificationService.checkAndDispatchExpiryAndRenewalNotices(db);
    console.log(`Sent ${notices.renewalCount} renewal invoices and ${notices.expiredCount} expiry notices.`);
  }
}

export function startLicenseExpiryNotificationJob(db: Sequelize): void {
  if (!db) return;

  const run = () => runLicenseMaintenance(db).catch((error: Error) => {
    console.error('License maintenance failed:', error.message);
  });
  cron.schedule('0 9 * * *', run);
  setTimeout(run, 15000);
}

module.exports = { startLicenseExpiryNotificationJob };
