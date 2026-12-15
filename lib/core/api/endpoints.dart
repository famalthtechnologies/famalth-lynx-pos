class ApiEndpoints {
  /// Trusted server time — no auth required. Flutter anchors its internal clock here.
  static const serverTime = '/api/system/server-time';

  static const login = '/api/auth/login';
  static const pinLogin = '/api/auth/pin-login';
  static const qrLogin = '/api/auth/qr-login';
  static const quickUsers = '/api/auth/quick-users';

  static const items = '/api/inventory/items';
  static const stockTransfer = '/api/inventory/stock-transfer';
  static const stockTransferDispatch = '/api/inventory/stock-transfers/dispatch';
  static const stockTransferReceive = '/api/inventory/stock-transfers';
  static const stockTransferOverallProgress = '/api/inventory/stock-transfers/overall-progress';
  static const stockTransferOutletProgress = '/api/inventory/stock-transfers/outlet-progress';
  static const stockTransferHierarchy = '/api/inventory/stock-transfers/hierarchy';

  static const propertyInfo = '/api/inventory/property-info';
  static const publicPropertyInfo = '/api/public/property-info';
  static const userNotes = '/api/notes';

  static const checkOutlet = '/api/public/outlet/check';

  static const String verifyPin = '/api/public/recovery/verify-pin';
  static const String requestOtp = '/api/public/recovery/request-otp';
  static const String verifyOtp = '/api/public/recovery/verify-otp';
  static const String executeRecovery = '/api/public/recovery/execute';
  static const String sendSetpOtp = '/api/public/setup/request-otp';
  static const String verifySetpOtp = '/api/public/setup/verify-otp';
  static const String verifyAndRecoverConfig =
      '/api/public/verify-and-download';
  static const String triggerAutoReinstall = '/api/public/trigger-reinstall';
  static const createOutlet = '/api/public/outlet';
  static const updateOutletModule = '/api/public/outlet/module';

  static const stockLocations = '/api/inventory/locations';

  static const suppliers = '/api/inventory/suppliers';

  static const documentSequence = '/api/inventory/numbering';

  static const users = '/api/users';

  static const backupStatus = '/api/inventory/status';
  static const toggleBackup = '/api/inventory/toggle';
  static const syncLatest = '/api/inventory/sync-latest';
  static const uploadLatest = '/api/inventory/backup/upload-latest';
  static const localEncBackup = '/api/inventory/backup/local-enc';
  static const restoreLocalEncBackup = '/api/inventory/backup/restore-local-enc';
  static const storageStats = '/api/backup/storage-stats';
  static const createTenantBackup = '/api/backup/tenant-backup';
  static const restoreTenantBackup = '/api/backup/restore-tenant-backup';
  static const downloadBackupBase = '/api/backup/download';
  static const createFambakBackup = '/api/backup/create-fambak';
  static const inspectBackup = '/api/backup/inspect-backup';
  static const outletDriveBackup = '/api/backup/outlet-drive-backup';
  static const restoreFambak = '/api/backup/restore-fambak';
  static const cloudBackups = '/api/backup/cloud-backups';
  static const restoreCloudBackup = '/api/backup/restore-cloud-backup';
  static const emailBackupLink = '/api/backup/email-backup-link';
  static const emailBackupDownload = '/api/backup/email-download';
  static const clearTransactionData = '/api/inventory/settings/clear-transaction-data';
  static const providerRetentionPreview = '/api/backup/provider/retention-preview';
  static const providerRetentionPurge = '/api/backup/provider/retention-purge';
  static const storageQuota = '/api/backup/storage-quota';
  static const storageQuotaUpgrade = '/api/backup/storage-quota/upgrade';
  static const adminStorageOverview = '/api/backup/admin/storage-overview';
  static const adminModifyStorage = '/api/backup/admin/modify-storage';
  static const storagePaymentSuccess = '/api/backup/storage-quota/payment-success';

  static const String settings = '/api/inventory/settings';
  static const String taxGroups = '/api/settings/tax-groups';
  static const String appBranding = '/api/inventory/branding';

  static const purchaseOrders = '/api/purchase-orders';

  static const receiving = '/api/receiving';

  static const issue = '/api/inventory/issue';

  static const damage = '/api/inventory/damage';

  static const returns = '/api/inventory/returns';

  static const closingReport = '/api/reports/closing';
  static const nightAuditStatus = '/api/night-audit/status';
  static const nightAuditValidate = '/api/night-audit/validate';
  static const nightAuditExecute = '/api/night-audit/execute';
  static const nightAuditHistory = '/api/night-audit/history';

  static const stockBalance = '/api/reports/stock-balance';

  static const purReport = '/api/reports/purchase-orders';

  static const returnReport = '/api/reports/return';
  static const supplierPaymentsReport = '/api/reports/supplier-payments';
  static const commissionReport = '/api/reports/commission';

  static const requestReport = '/api/reports/request';

  static const damageReport = '/api/reports/damage';

  static const damagesumReport = '/api/reports/dmgsummery';

  static const stockInReport = '/api/reports/stock-in';

  static const stockOutReport = '/api/reports/stock-out';

  static const stockTransferReport = '/api/reports/stock-transfer';

  static const monthlyStockClosingReport = '/api/reports/monthly-stock-closing';
  static const monthlyStockClosingRun = '/api/reports/monthly-stock-closing/run';

  static const supplierAvailableCredit = '/api/suppliers';
  static const supplierBills = '/api/suppliers/bills/list';
  static const supplierBillDetails = '/api/suppliers/bills';

  static const requests = '/api/inventory/requests';
  static const financeLedger = '/api/finance/ledger';
  static const financeExpenses = '/api/finance/expenses';
  static const financeExpenseCategories = '/api/finance/expense-categories';
  static const financeTaxesMaster = '/api/finance/taxes-master';
  static const financeExpenseAnalytics = '/api/finance/expense-analytics';
  static const financeIncome = '/api/finance/income';
  static const financeWithdrawals = '/api/finance/withdrawals';
  static const financeRepayments = '/api/finance/repayments';
  static const financeRepaymentsBulkAdjust = '/api/finance/repayments/bulk-adjust';
  static const financeAdvances = '/api/finance/advances';
  static const financeApplyAdvance = '/api/finance/advances/apply';
  static const financeAdjustBulkAdvance = '/api/finance/advances/adjust-bulk';
  static const financeOpeningBalance = '/api/finance/opening-balance';
  static const financeCreditReport = '/api/finance/credit-report';
  static const financeCustomerLedger = '/api/finance/customer-ledger';
  static const financeDeliveryReport = '/api/finance/delivery-report';
  static const financeExpiryReport = '/api/finance/expiry-report';
  static const paySupplierBill = '/api/suppliers/bills/pay';

  // Accounting Section Endpoints
  static const accountingCoa = '/api/accounting/coa';
  static const accountingBanks = '/api/accounting/banks';
  static const accountingVouchers = '/api/accounting/vouchers';
  static const accountingTrialBalance = '/api/accounting/reports/trial-balance';
  static const accountingProfitLoss = '/api/accounting/reports/profit-loss';
  static const accountingBalanceSheet = '/api/accounting/reports/balance-sheet';
  static const accountingBrs = '/api/accounting/reports/brs';

  // Statutory Tax Compliance (GST & ITR) Endpoints
  static const taxGstSummary = '/api/accounting/tax/gst-summary';
  static const taxGstr1Export = '/api/accounting/tax/gstr1-export';
  static const taxGspFileGstr1 = '/api/accounting/tax/gsp-file-gstr1';
  static const taxItrSummary = '/api/accounting/tax/itr-summary';
  static const taxItr4Export = '/api/accounting/tax/itr4-export';
  static const taxConfig = '/api/accounting/tax/config';
  static const taxFilings = '/api/accounting/tax/filings';
  static const sales = '/api/sales';
  static const commissionRules = '/api/sales/commission-rules';
  static const salesSchemes = '/api/sales/schemes';
  static const salesCustomers = '/api/sales/customers';
  static const salesRefunds = '/api/sales/refunds';
  static const salesPayRefund = '/api/sales/refunds/pay';
  static const salesSubscriptions = '/api/sales/subscriptions';
  static const salesSubscriptionCustomer = '/api/sales/subscriptions/customer';
  static const salesVouchers = '/api/sales/vouchers';
  static const salesValidateVoucher = '/api/sales/validate-voucher';
  static const salesLoyaltyConfig = '/api/sales/loyalty/config';
  static const salesLoyaltyCustomerSummary =
      '/api/sales/loyalty/customer-summary';
  static const salesReport = '/api/reports/sales';
  static const loyaltyMasterReport = '/api/reports/loyalty/master';
  static const loyaltyLedgerReport = '/api/reports/loyalty/ledger';
  static const analyticsRfmSegments = '/api/analytics/rfm-segments';
  static const analyticsSalesTrend = '/api/analytics/sales-trend';
  static const analyticsMarketBasket = '/api/analytics/market-basket';
  static const analyticsTopCustomerItems = '/api/analytics/top-customer-items';
  static const aiQuery = '/api/analytics/query';
  static const aiQueryExportCsv = '/api/analytics/export/csv';
  static const aiQueryExportPdf = '/api/analytics/export/pdf';
  static const schemeReport = '/api/reports/scheme-report';
  static const schemeCycleDetail = '/api/reports/scheme-cycle-detail';
  static const String requestPasswordResetOtp =
      '/api/public/emergency-reset/request-otp';
  static const String verifyAndResetPassword =
      '/api/public/emergency-reset/verify-and-reset';
  static const String recoverUsername =
      '/api/public/emergency-reset/recover-username';

  // WhatsApp Integration Endpoints
  static const String whatsappConfig = '/api/whatsapp/config';
  static const String whatsappTemplates = '/api/whatsapp/templates';
  static const String whatsappCampaigns = '/api/whatsapp/campaigns';
  static const String whatsappLogs = '/api/whatsapp/logs';
  static const String whatsappAudience = '/api/whatsapp/campaigns/audience';
  static const String whatsappBilling = '/api/whatsapp/billing/dashboard';

  // Sale Sources & Payment Methods
  static const saleSources = '/api/sales/sources';
  static const paymentMethods = '/api/sales/payment-methods';

  // HRMS Endpoints
  static const hrmsOffices = '/api/hrms/offices';
  static const hrmsDashboardOverview = '/api/hrms/dashboard-overview';
  static const hrmsEmployeePunch = '/api/hrms/employee/punch';
  static const hrmsEmployeeProfile = '/api/hrms/employee/my-profile';
  static const hrmsEmployeeLogin = '/api/hrms/employee-auth/login';
  static const hrmsEmployeeForgotOtp = '/api/hrms/employee-auth/forgot-password/request-otp';
  static const hrmsEmployeeResetPassword = '/api/hrms/employee-auth/forgot-password/reset';
  static const hrmsEmployeeRequestLoan = '/api/hrms/employee/request-loan';
  static const hrmsEmployeeRequestRaise = '/api/hrms/employee/request-salary-raise';
  static const hrmsEmployeeRequestResignation = '/api/hrms/employee/request-resignation';
  static const hrmsEmployeeResignations = '/api/hrms/employee/resignations';
  static const hrmsResignations = '/api/hrms/resignations';
  static const hrmsEmployees = '/api/hrms/employees';
  static const hrmsAttendance = '/api/hrms/attendance';
  static const hrmsLeaves = '/api/hrms/leaves';
  static const hrmsShifts = '/api/hrms/shifts';
  static const hrmsLeaveTypes = '/api/hrms/leave-types';
  static const hrmsDesignations = '/api/hrms/designations';
  static const hrmsDepartments = '/api/hrms/departments';
  static const hrmsPayStructures = '/api/hrms/pay-structures';
  static const hrmsSalaryComponents = '/api/hrms/salary-components';
  static const hrmsLoans = '/api/hrms/loans';
  static const hrmsPayroll = '/api/hrms/payroll';
  static const hrmsPayrollHistory = '/api/hrms/payroll/history';
  static const hrmsPayrollSettings = '/api/hrms/payroll/settings';
  static const hrmsHandover = '/api/hrms/handover';
  static const hrmsHandovers = '/api/hrms/handovers';

  // Restaurant & Core Addon Endpoints
  static const String restaurantFloors = '/api/restaurant/floors';
  static const String restaurantDiningAreas = '/api/restaurant/dining-areas';
  static const String restaurantTableTypes = '/api/restaurant/table-types';
  static const String restaurantTables = '/api/restaurant/tables';
  static const String restaurantReservations = '/api/restaurant/reservations';
  static const String restaurantPrinters = '/api/restaurant/printers';
  static const String restaurantKitchenStations = '/api/restaurant/kitchen-stations';
  static const String restaurantKots = '/api/restaurant/kots';
  static const String restaurantChallans = '/api/restaurant/challans';
  static const String transportVehicles = '/api/transport/vehicles';
  static const String transportDrivers = '/api/transport/drivers';
  static const String transportAssignTrip = '/api/transport/assign-trip';
  static const String transportVerifyDelivery = '/api/transport/verify-delivery';
  static const String transportReleaseTrip = '/api/transport/release-trip';
  static const String transportActiveTrips = '/api/transport/active-trips';
  static const String emailConfigurations = '/api/restaurant/email-configurations';
  static const String emailTemplates = '/api/restaurant/email-templates';
  static const String recurringExpenses = '/api/finance/recurring-expenses';

  // LYNX ASSIST, GROW, OPERATE, AUTOMATE, AI AGENT & DEVELOPER ECOSYSTEM Endpoints
  static const String lynxAssistChat = '/api/v1/ai/chat';
  static const String lynxAssistVoice = '/api/v1/ai/voice-command';
  static const String cartRecommendations = '/api/v1/intelligence/recommendations';
  static const String customerInsights = '/api/v1/intelligence/customer-insights';
  static const String operationsHealth = '/api/v1/operations/health-snapshot';
  static const String operationsReorderAlerts = '/api/v1/operations/reorder-alerts';
  static const String operationsExpiryAlerts = '/api/v1/operations/expiry-alerts';
  static const String workflowRules = '/api/v1/workflows/rules';
  static const String workflowTrigger = '/api/v1/workflows/trigger';
  static const String agentProposals = '/api/v1/agent/proposals';
  static const String agentAuditLogs = '/api/v1/agent/audit-logs';
  static const String developerInfo = '/api/v1/developer/ecosystem/info';
  static const String developerWebhooks = '/api/v1/developer/webhooks';
  static const String developerApiKeys = '/api/v1/developer/apikeys';
  static const String developerMcpConfig = '/api/v1/developer/mcp/config';
  static const String developerMcpTools = '/api/v1/developer/mcp/tools';
  static const String developerMcpExecute = '/api/v1/developer/mcp/tools/execute';
  static const String pluginsInstalled = '/api/v1/plugins/installed';
  static const String pluginsMarketplace = '/api/v1/plugins/marketplace';
  static const String pluginsCommunitySearch = '/api/v1/plugins/community/search';
  static const String pluginInstall = '/api/v1/plugins/install';
  static const String pluginUninstall = '/api/v1/plugins/uninstall';
  static const String thirdPartyOrdersReport = '/api/v1/plugins/reports/third-party-orders';
  static const String pluginDeploy = '/api/v1/plugins/developer/deploy';

  // STOCK TAKING & ITEM MODIFIERS
  static const String stockTakingItems = '/api/inventory/stock-taking/items';
  static const String stockTakingSave = '/api/inventory/stock-taking/save';
  static const String stockTakingReports = '/api/inventory/stock-taking/reports';
  static const String itemModifiers = '/api/inventory/modifiers';

  // SAFARICOM M-PESA DARAJA
  static const String paymentGatewaysConfig = '/api/payments/gateways/config';
  static const String mpesaConfig = '/api/payments/mpesa/config';
  static const String mpesaStkPush = '/api/payments/mpesa/stk-push';
  static const String mpesaStkQuery = '/api/payments/mpesa/stk-query';

  // TABLE QR & CUSTOMER SELF-ORDERING DINING
  static const String publicDiningTableInfo = '/api/public/dining/table-info';
  static const String publicDiningRequestOtp = '/api/public/dining/request-otp';
  static const String publicDiningVerifyOtp = '/api/public/dining/verify-otp';
  static const String publicDiningRegisterProfile = '/api/public/dining/register-profile';
  static const String publicDiningPlaceOrder = '/api/public/dining/place-order';
  static const String publicDiningCallWaiter = '/api/public/dining/call-waiter';
  static const String publicDiningPayBill = '/api/public/dining/pay-bill';
  static const String publicDiningBillDetails = '/api/public/dining/bill-details';
  static const String publicDiningAiAssistant = '/api/public/dining/ai-assistant';
  static const String lynxAssistSettings = '/api/v1/ai/settings';
  static const String diningWaiterCalls = '/api/restaurant/dining/waiter-calls';
  static const String resolveWaiterCall = '/api/restaurant/dining/resolve-waiter-call';

  // CLINIC & APPOINTMENTS
  static const String clinicAppointments = '/api/clinic/appointments';
  static const String clinicMedicines = '/api/clinic/medicines';
  static const String clinicAnalytics = '/api/clinic/analytics';
  static String clinicAppointmentStatus(dynamic id) => '/api/clinic/appointments/$id/status';
  static String clinicAppointmentPrescription(dynamic id) => '/api/clinic/appointments/$id/prescription';
  static String clinicAppointmentSendToBilling(dynamic id) => '/api/clinic/appointments/$id/send-to-billing';
  static String clinicAppointmentAcceptAndPay(dynamic id) => '/api/clinic/appointments/$id/accept-and-pay';
  static String clinicAppointmentBillingComplete(dynamic id) => '/api/clinic/appointments/$id/billing-complete';
  static const String clinicDoctors = '/api/clinic/doctors';
  static String clinicDoctor(dynamic id) => '/api/clinic/doctors/$id';
  static const String clinicSubscriptions = '/api/clinic/subscriptions';
  static String clinicSubscriptionConsume(dynamic id) => '/api/clinic/subscriptions/$id/consume';
  static String clinicSubscriptionLedger(dynamic id) => '/api/clinic/subscriptions/$id/ledger';
  static const String publicPatientSubscriptions = '/api/public/clinic/my-subscriptions';
  static const String clinicPatientHistory = '/api/clinic/patient-history';
  static const String clinicPatientCredit = '/api/clinic/patient-credit';
  static const String clinicPatientCreditSettle = '/api/clinic/patient-credit/settle';
  static const String clinicTestsMaster = '/api/clinic/clinical-tests';
  static const String clinicOperatingStatus = '/api/clinic/operating-status';
  static const String clinicToggleClosedToday = '/api/clinic/toggle-closed-today';
  static const String publicClinicCancelAppointment = '/api/public/clinic/cancel-appointment';
  static const String publicClinicOperatingStatus = '/api/public/clinic/operating-status';

  // EXPIRY TRACKER & COMPARISON
  static const String expiryTracker = '/api/inventory/expiry-tracker';
  static const String expiryAlertsTrigger = '/api/inventory/expiry-alerts/trigger';
  static String expiryLedger(dynamic itemId) => '/api/inventory/expiry-ledger/$itemId';

  // USB MOBILE PAYMENT POPUP
  static const String usbDevices = '/api/payments/gateways/usb-devices';
  static const String usbPushQr = '/api/payments/gateways/usb-mobile/push-qr';

  // STAFF QR BADGE LOGIN
  static String userLoginQr(dynamic id) => '/api/users/$id/login-qr';
  static String regenerateUserQr(dynamic id) => '/api/users/$id/regenerate-qr';
}
