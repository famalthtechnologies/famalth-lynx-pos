import 'package:flutter/material.dart';
import 'bank_accounts_screen.dart';
import 'chart_of_accounts_screen.dart';
import 'loan_emi_screen.dart';
import 'accounting_vouchers_screen.dart';
import 'trial_balance_screen.dart';
import 'profit_loss_screen.dart';
import 'balance_sheet_screen.dart';
import 'gst_compliance_screen.dart';
import 'itr_filing_screen.dart';

import '../../controllers/inventory/stock_transfer_controller.dart';
import '../../core/utils/country_tax_helper.dart';

class AccountingDashboardScreen extends StatefulWidget {
  const AccountingDashboardScreen({super.key});

  @override
  State<AccountingDashboardScreen> createState() => _AccountingDashboardScreenState();
}

class _AccountingDashboardScreenState extends State<AccountingDashboardScreen> {
  final StockTransferController _transferCtrl = StockTransferController();

  Map<String, dynamic>? _currentOutlet;

  @override
  void initState() {
    super.initState();
    _loadCurrentOutlet();
  }

  Future<void> _loadCurrentOutlet() async {
    final hierarchy = await _transferCtrl.fetchHierarchy();
    final currentOutlet = hierarchy?['current_outlet'];
    if (!mounted || currentOutlet is! Map<String, dynamic>) return;
    setState(() => _currentOutlet = currentOutlet);
  }

  @override
  Widget build(BuildContext context) {
    const primaryColor = Color(0xFF0B5CAD);
    const tealColor = Color(0xFF0F766E);
    const bgColor = Color(0xFFF4F6F9);

    final outletName = _currentOutlet?['outlet_name']?.toString().trim() ?? '';
    final outletId = _currentOutlet?['id']?.toString();
    final outletCountry = _currentOutlet?['country']?.toString().trim() ?? '';
    final isIndia = outletCountry.isNotEmpty && CountryTaxHelper.isIndiaCountry(outletCountry);

    return Scaffold(
      backgroundColor: bgColor,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 1,
        iconTheme: const IconThemeData(color: primaryColor),
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: primaryColor,
                borderRadius: BorderRadius.circular(8),
              ),
              child: const Icon(Icons.account_balance, color: Colors.white, size: 20),
            ),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Text(
                      'RetailSale Enterprise Accounting Section',
                      style: TextStyle(
                        color: primaryColor,
                        fontSize: 16,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEF4444),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: const Text(
                        'BETA',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.8,
                        ),
                      ),
                    ),
                  ],
                ),
                Text(
                  'Company Bank Masters, Double-Entry Vouchers & Financial Statements',
                  style: TextStyle(
                    color: Colors.grey.shade600,
                    fontSize: 11,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
      body: Padding(
        padding: const EdgeInsets.all(20.0),
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Welcome Banner
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: [primaryColor, primaryColor.withOpacity(0.85)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(16),
                  boxShadow: [
                    BoxShadow(color: primaryColor.withOpacity(0.3), blurRadius: 10, offset: const Offset(0, 4)),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      outletName.isEmpty ? 'Financial Ledger' : '$outletName Financial Ledger',
                      style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Manage Bank Masters, Double-Entry Vouchers, Trial Balance, P&L, and Balance Sheet seamlessly.',
                      style: TextStyle(color: Colors.white.withOpacity(0.9), fontSize: 12),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 24),

              // Section 1: Accounting Masters
              const Text('ACCOUNTING MASTERS', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: primaryColor, letterSpacing: 0.5)),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: _buildTile(
                      context,
                      title: 'Bank Accounts Master',
                      subtitle: isIndia
                          ? 'Configure company bank accounts (HDFC, SBI, ICICI) & track live balances'
                          : 'Configure company bank accounts & track live balances',
                      icon: Icons.account_balance,
                      color: primaryColor,
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const BankAccountsScreen())),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: _buildTile(
                      context,
                      title: 'Chart of Accounts (COA)',
                      subtitle: 'View double-entry ledger accounts hierarchy and opening balances',
                      icon: Icons.account_tree,
                      color: tealColor,
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ChartOfAccountsScreen())),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: _buildTile(
                      context,
                      title: 'Loans, Assets & EMI Master',
                      subtitle: 'Manage loans, capital asset investments, and auto-debit EMI schedules',
                      icon: Icons.domain,
                      color: Colors.indigo,
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const LoanEmiScreen())),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 24),

              // Section 2: Vouchers System
              const Text('ACCOUNTING VOUCHERS SYSTEM', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: primaryColor, letterSpacing: 0.5)),
              const SizedBox(height: 12),
              _buildTile(
                context,
                title: 'Accounting Voucher Hub (Contra, Payment, Receipt, Journal)',
                subtitle: 'Pass double-entry cash/bank vouchers with zero-difference balance validator and instant key shortcuts.',
                icon: Icons.receipt_long,
                color: const Color(0xFF0B5CAD),
                isFullWidth: true,
                onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const AccountingVouchersScreen())),
              ),
              const SizedBox(height: 24),

              // Section 3: Financial Statements & Reports
              const Text('FINANCIAL STATEMENTS & REPORTS', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: primaryColor, letterSpacing: 0.5)),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: _buildTile(
                      context,
                      title: 'Trial Balance Report',
                      subtitle: 'Verify double-entry arithmetic accuracy across all debit & credit ledgers',
                      icon: Icons.balance,
                      color: Colors.indigo,
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const TrialBalanceScreen())),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: _buildTile(
                      context,
                      title: 'Profit & Loss Statement (P&L)',
                      subtitle: 'Real-time Trading revenue, Cost of Goods Sold, and Net Income statement',
                      icon: Icons.show_chart,
                      color: Colors.green.shade800,
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ProfitLossScreen())),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: _buildTile(
                      context,
                      title: 'Balance Sheet Statement',
                      subtitle: 'Comprehensive financial position report (Assets = Liabilities + Equity)',
                      icon: Icons.assessment,
                      color: Colors.purple.shade800,
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const BalanceSheetScreen())),
                    ),
                  ),
                ],
              ),
              if (isIndia && outletId != null) ...[
                const SizedBox(height: 24),

                // Section 4: Statutory Tax Compliance & Filing (GST & ITR)
                const Text('STATUTORY TAX COMPLIANCE & FILINGS (GST & ITR)', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: primaryColor, letterSpacing: 0.5)),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: _buildTile(
                        context,
                        title: 'GST Compliance & Return Hub (GSTR-1, 3B, 2B)',
                        subtitle: 'B2B and B2CS tax breakdowns, HSN register, and GSTR-1 draft export',
                        icon: Icons.account_balance_wallet,
                        color: tealColor,
                        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => GstComplianceScreen(outletId: outletId))),
                      ),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: _buildTile(
                        context,
                        title: 'Income Tax Return (ITR) & Direct Tax Hub',
                        subtitle: 'Section 44AD Presumptive Taxation (6% digital / 8% cash deemed profit), Advance Tax schedule, and ITR-4 JSON exporter',
                        icon: Icons.assignment_turned_in,
                        color: const Color(0xFF1E3A8A),
                        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ItrFilingScreen(outletId: outletId))),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTile(
    BuildContext context, {
    required String title,
    required String subtitle,
    required IconData icon,
    required Color color,
    required VoidCallback onTap,
    bool isFullWidth = false,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: Colors.grey.shade300),
          boxShadow: [
            BoxShadow(color: Colors.black.withOpacity(0.03), blurRadius: 6, offset: const Offset(0, 2)),
          ],
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: color.withOpacity(0.1),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: color, size: 24),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Colors.black87)),
                  const SizedBox(height: 4),
                  Text(subtitle, style: TextStyle(fontSize: 11, color: Colors.grey.shade600)),
                ],
              ),
            ),
            Icon(Icons.chevron_right, color: Colors.grey.shade400),
          ],
        ),
      ),
    );
  }
}
