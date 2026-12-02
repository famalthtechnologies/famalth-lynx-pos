import cron from 'node-cron';
import moment from 'moment';
const hrmsCtrl = require('../controllers/hrms/hrms.controller');

async function executeScheduledPayrollCheck(propertyDb: any) {
  try {
    const { outlet_settings, outlets, hr_payroll_runs } = propertyDb.models || {};
    if (!outlet_settings || !outlets || !hr_payroll_runs) return;

    const activeOutlets = await outlets.findAll({ where: { is_active: true } });
    const now = moment();
    const currentMonth = now.format('YYYY-MM');
    const todayDate = now.date();
    const lastDayOfMonth = now.daysInMonth();

    for (const outlet of activeOutlets) {
      const outletId = outlet.id;
      const settingsRec = await outlet_settings.findOne({ where: { outlet_id: outletId } });
      const ps = settingsRec?.settings?.pay_schedule;
      if (!ps) continue;

      const payDateType = String(ps.pay_date_type || 'Last Day');
      const payDayVal = parseInt(ps.pay_date_value || '1', 10) || 1;
      const isLastDay = payDateType.toLowerCase().includes('last');
      const isDueToday = isLastDay ? (todayDate === lastDayOfMonth) : (todayDate === Math.min(payDayVal, lastDayOfMonth));
      if (!isDueToday) continue;

      if (ps.first_month && String(ps.first_month).trim().length > 0) {
        const parsedFirst = moment(String(ps.first_month).trim(), ['MMMM-YYYY', 'YYYY-MM', 'MMM-YYYY'], true);
        if (parsedFirst.isValid() && now.format('YYYY-MM') < parsedFirst.format('YYYY-MM')) {
          continue;
        }
      }

      const existingRun = await hr_payroll_runs.findOne({
        where: { outlet_id: outletId, pay_period: currentMonth }
      });
      if (existingRun) continue;

      console.log(`[PayrollScheduler] Auto-running scheduled payroll for Outlet #${outletId} (${currentMonth})...`);
      const mockReq: any = {
        propertyDb,
        user: { id: 1, outlet_id: outletId, role: 'Admin' },
        body: { pay_period: currentMonth, office_id: 'all' }
      };
      const mockRes: any = {
        statusCode: 200,
        status(code: number) { this.statusCode = code; return this; },
        json(payload: any) {
          if (payload?.success) {
            console.log(`[PayrollScheduler] Auto payroll completed for Outlet #${outletId} (${currentMonth}).`);
          } else {
            console.warn(`[PayrollScheduler] Auto payroll skipped/failed for Outlet #${outletId}:`, payload?.message || payload?.error);
          }
          return payload;
        }
      };
      await hrmsCtrl.runPayroll(mockReq, mockRes);
    }
  } catch (err: any) {
    console.error('[PayrollScheduler] Error during scheduled payroll check:', err?.message || err);
  }
}

export function startPayrollSchedulerJob(propertyDb: any) {
  // Run daily at 09:05 AM server time
  cron.schedule('5 9 * * *', () => {
    executeScheduledPayrollCheck(propertyDb);
  });
  // Auto-terminate employees whose approved resignation termination_date <= today (daily at 00:05 AM + 09:05 AM + startup)
  cron.schedule('5 0 * * *', () => {
    if (typeof hrmsCtrl.processDueResignationTerminations === 'function') {
      hrmsCtrl.processDueResignationTerminations(propertyDb).catch(() => {});
    }
  });
  // Also check once 15s after server startup
  setTimeout(() => {
    executeScheduledPayrollCheck(propertyDb);
    if (typeof hrmsCtrl.processDueResignationTerminations === 'function') {
      hrmsCtrl.processDueResignationTerminations(propertyDb).catch(() => {});
    }
  }, 15000);
}
