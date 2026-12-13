import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:syncfusion_flutter_charts/charts.dart';

import '../../core/api/api_client.dart';
import '../../core/auth/control_plane_storage.dart';
import '../../core/utils/file_download_helper.dart';
import 'control_plane_login_screen.dart';
import 'partner_claims_dialog.dart';
import 'partner_payout_panel.dart';
import 'renewal_history_dialog.dart';

class PartnerWorkspaceScreen extends StatefulWidget {
  const PartnerWorkspaceScreen({super.key});

  @override
  State<PartnerWorkspaceScreen> createState() => _PartnerWorkspaceScreenState();
}

class _PartnerWorkspaceScreenState extends State<PartnerWorkspaceScreen>
    with SingleTickerProviderStateMixin {
  static const _navy = Color(0xFF0F172A);
  static const _indigo = Color(0xFF4F46E5);
  static const _emerald = Color(0xFF059669);
  static const _amber = Color(0xFFD97706);
  static const _bg = Color(0xFFF8FAFC);
  static const _border = Color(0xFFE2E8F0);

  late TabController _tabController;
  String _granularity = 'month'; // day, week, month, year
  String _search = '';
  String _clientFilter = 'All';
  bool _loading = true;
  bool _extending = false;
  bool _submittingProfile = false;
  bool _uploadingDoc = false;
  String? _error;

  Map<String, dynamic> _exchange = {'usd_to_inr': 92.40, 'date': ''};
  Map<String, dynamic> _profile = {};
  Map<String, dynamic>? _pendingRequest;
  List<Map<String, dynamic>> _profileDocs = [];
  List<Map<String, dynamic>> _commissionRequests = [];
  Map<String, dynamic> _kpis = {};
  List<Map<String, dynamic>> _series = [];
  List<dynamic> _clients = [];

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 4, vsync: this);
    _loadAll();
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        ApiClient.get(
          '/api/v1/control-plane/partner-onboarding/analytics?granularity=$_granularity',
        ),
        ApiClient.get('/api/v1/control-plane/partner-onboarding/clients'),
      ]);
      if (!mounted) return;
      final analytics = results[0]?['data'] ?? {};
      final clients = results[1]?['data'] as List<dynamic>? ?? [];
      setState(() {
        _exchange = Map<String, dynamic>.from(analytics['exchange'] ?? {'usd_to_inr': 92.40});
        _profile = Map<String, dynamic>.from(analytics['profile'] ?? {});
        _pendingRequest = analytics['pending_profile_request'] is Map
            ? Map<String, dynamic>.from(analytics['pending_profile_request'])
            : null;
        _profileDocs = (analytics['profile_documents'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        _commissionRequests = (analytics['commission_requests'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        _kpis = Map<String, dynamic>.from(analytics['kpis'] ?? {});
        _series = (analytics['series'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        _clients = clients;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _changeGranularity(String g) async {
    if (_granularity == g) return;
    setState(() => _granularity = g);
    await _loadAll();
  }

  double _num(dynamic v) => double.tryParse(v?.toString() ?? '0') ?? 0.0;

  bool get _isIndia {
    final c = (_profile['country'] ?? 'India').toString().trim().toLowerCase();
    return c == 'india' || c == 'in' || c == 'ind';
  }

  String _usd(dynamic v) => '\$${_num(v).toStringAsFixed(2)}';
  String _inr(dynamic v) => '₹${_num(v).toStringAsFixed(2)}';
  String _shortDate(dynamic v) {
    final s = (v ?? '').toString().trim();
    return s.length >= 10 ? s.substring(0, 10) : '—';
  }

  Future<void> _downloadLatestInvoice(Map<String, dynamic> client) async {
    final invId = (client['latest_invoice_id'] ?? '').toString().trim();
    if (invId.isEmpty) return;
    final invNo = (client['latest_invoice_number'] ?? 'invoice').toString().trim();
    try {
      final bytes = await ApiClient.getPdf(
        '/api/v1/control-plane/tenants/${client['id']}/renewals/invoices/$invId/pdf',
      );
      await saveOrDownloadBinaryFile(filename: '$invNo.pdf', bytes: bytes);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _extendLicense(String clientId) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Text('Extend license by 30 days?'),
        content: const Text('The extension starts from the current expiry date.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: _indigo),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Extend'),
          ),
        ],
      ),
    );
    if (!mounted || confirm != true || _extending) return;
    setState(() => _extending = true);
    try {
      await ApiClient.post(
        '/api/v1/control-plane/partner-onboarding/clients/$clientId/extend-license',
        {},
      );
      if (mounted) {
        await _loadAll();
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('License extended by 30 days.')),
        );
      }
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _extending = false);
    }
  }

  Future<void> _openProfileUpgradeDialog() async {
    final formKey = GlobalKey<FormState>();
    final companyCtrl = TextEditingController(text: (_profile['company_name'] ?? '').toString());
    final contactCtrl = TextEditingController(text: (_profile['contact_name'] ?? '').toString());
    final phoneCtrl = TextEditingController(text: (_profile['phone'] ?? '').toString());
    final countryCtrl = TextEditingController(text: (_profile['country'] ?? 'India').toString());
    final addressCtrl = TextEditingController(text: (_profile['address'] ?? '').toString());
    final taxIdCtrl = TextEditingController(text: (_profile['tax_id'] ?? '').toString());
    final notesCtrl = TextEditingController();
    String accountType = (_profile['account_type'] ?? 'ORGANIZATION').toString().toUpperCase();
    if (accountType != 'INDIVIDUAL' && accountType != 'ORGANIZATION') {
      accountType = 'ORGANIZATION';
    }

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Row(
            children: [
              Icon(Icons.verified_user_outlined, color: _indigo),
              SizedBox(width: 10),
              Text('Request Profile & Tax ID Upgrade', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
            ],
          ),
          content: SizedBox(
            width: 460,
            child: Form(
              key: formKey,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    DropdownButtonFormField<String>(
                      initialValue: accountType,
                      decoration: const InputDecoration(
                        labelText: 'Account Type',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: const [
                        DropdownMenuItem(value: 'ORGANIZATION', child: Text('Organization / Agency')),
                        DropdownMenuItem(value: 'INDIVIDUAL', child: Text('Individual Partner')),
                      ],
                      onChanged: (v) => setDlg(() => accountType = v ?? 'ORGANIZATION'),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: companyCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Company / Legal Name *',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: contactCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Primary Contact Name *',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: phoneCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Phone Number *',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: TextFormField(
                            controller: countryCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Country *',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: addressCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'Business / Registered Address *',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: taxIdCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Tax ID / GSTIN / EIN / VAT *',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: notesCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'Notes for Software Owner (Optional)',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: _indigo),
              icon: const Icon(Icons.send_rounded, size: 16),
              label: const Text('Submit for Approval'),
              onPressed: () {
                if (formKey.currentState!.validate()) Navigator.pop(ctx, true);
              },
            ),
          ],
        ),
      ),
    );

    if (ok != true || !mounted) return;
    setState(() => _submittingProfile = true);
    try {
      await ApiClient.post('/api/v1/control-plane/partner-onboarding/profile-upgrade', {
        'account_type': accountType,
        'company_name': companyCtrl.text.trim(),
        'contact_name': contactCtrl.text.trim(),
        'phone': phoneCtrl.text.trim(),
        'country': countryCtrl.text.trim(),
        'address': addressCtrl.text.trim(),
        'tax_id': taxIdCtrl.text.trim(),
        'notes': notesCtrl.text.trim(),
      });
      if (!mounted) return;
      await _loadAll();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: _emerald,
          content: Text('Profile & Tax ID upgrade submitted for Admin Console approval.'),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _submittingProfile = false);
    }
  }

  Future<void> _signOut() async {
    await ControlPlaneStorage.clear();
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(builder: (_) => const ControlPlaneLoginScreen()),
      (_) => false,
    );
  }

  @override
  Widget build(BuildContext context) {
    final usdToInr = _num(_exchange['usd_to_inr']);
    return Scaffold(
      backgroundColor: _bg,
      appBar: AppBar(
        backgroundColor: Colors.white,
        foregroundColor: _navy,
        elevation: 0.5,
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: const Color(0xFFEEF2FF),
                borderRadius: BorderRadius.circular(10),
              ),
              child: const Icon(Icons.insights_rounded, color: _indigo, size: 20),
            ),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Famalth Partner Console',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: _navy),
                ),
                Text(
                  '${_profile['company_name'] ?? 'Partner'} · ${_profile['reseller_code'] ?? ''}',
                  style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
                ),
              ],
            ),
          ],
        ),
        actions: [
          Container(
            margin: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: const Color(0xFFECFDF5),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFFA7F3D0)),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.currency_exchange_rounded, size: 14, color: _emerald),
                const SizedBox(width: 5),
                Text(
                  _isIndia
                      ? '1 USD = ₹${usdToInr.toStringAsFixed(2)}'
                      : 'Currency: USD (\$)',
                  style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold, color: Color(0xFF065F46)),
                ),
              ],
            ),
          ),
          IconButton(
            onPressed: _loadAll,
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh Console',
          ),
          IconButton(
            onPressed: _signOut,
            icon: const Icon(Icons.logout_rounded),
            tooltip: 'Sign Out',
          ),
          const SizedBox(width: 6),
        ],
        bottom: TabBar(
          controller: _tabController,
          isScrollable: true,
          labelColor: _indigo,
          unselectedLabelColor: const Color(0xFF64748B),
          indicatorColor: _indigo,
          indicatorWeight: 3,
          labelStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
          tabs: const [
            Tab(icon: Icon(Icons.bar_chart_rounded, size: 18), text: 'Revenue & Analytics'),
            Tab(icon: Icon(Icons.groups_rounded, size: 18), text: 'Clients & Follow-up'),
            Tab(icon: Icon(Icons.account_balance_wallet_outlined, size: 18), text: 'Bank & Payouts'),
            Tab(icon: Icon(Icons.badge_outlined, size: 18), text: 'Seller Profile & Tax ID'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: _indigo))
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: Colors.red)),
                      const SizedBox(height: 12),
                      FilledButton(onPressed: _loadAll, child: const Text('Retry')),
                    ],
                  ),
                )
              : TabBarView(
                  controller: _tabController,
                  children: [
                    _buildOverviewTab(),
                    _buildClientsTab(),
                    const Padding(
                      padding: EdgeInsets.all(16),
                      child: PartnerPayoutPanel(),
                    ),
                    _buildProfileTab(),
                  ],
                ),
    );
  }

  Widget _buildOverviewTab() {
    final revUsd = _num(_kpis['total_revenue_usd']);
    final revInr = _num(_kpis['total_revenue_inr']);
    final shareUsd = _num(_kpis['seller_share_usd']);
    final shareInr = _num(_kpis['seller_share_inr']);
    final rate = _num(_kpis['commission_rate']);
    final active = int.tryParse('${_kpis['active_clients']}') ?? 0;
    final inactive = int.tryParse('${_kpis['inactive_clients']}') ?? 0;
    final total = int.tryParse('${_kpis['total_clients']}') ?? 0;

    return RefreshIndicator(
      onRefresh: _loadAll,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // AdSense-style Top KPI Row
            LayoutBuilder(
              builder: (context, constraints) {
                final isNarrow = constraints.maxWidth < 850;
                final cards = [
                  _adsenseKpiCard(
                    title: 'Total Revenue Collected',
                    primary: _usd(revUsd),
                    secondary: _isIndia ? '≈ ${_inr(revInr)} (Auto INR)' : 'USD Billing',
                    icon: Icons.payments_rounded,
                    color: _indigo,
                    bg: const Color(0xFFEEF2FF),
                  ),
                  _adsenseKpiCard(
                    title: 'Your Earn Share (${rate.toStringAsFixed(1)}%)',
                    primary: _usd(shareUsd),
                    secondary: _isIndia ? '≈ ${_inr(shareInr)} (Auto INR)' : 'USD Payouts',
                    icon: Icons.savings_rounded,
                    color: _emerald,
                    bg: const Color(0xFFECFDF5),
                  ),
                  _adsenseKpiCard(
                    title: 'Active Clients',
                    primary: '$active',
                    secondary: 'Out of $total assigned clients',
                    icon: Icons.verified_rounded,
                    color: const Color(0xFF0284C7),
                    bg: const Color(0xFFE0F2FE),
                  ),
                  _adsenseKpiCard(
                    title: 'Inactive / Follow-up',
                    primary: '$inactive',
                    secondary: inactive > 0 ? 'Requires renewal follow-up' : 'All clients active',
                    icon: Icons.notifications_active_outlined,
                    color: _amber,
                    bg: const Color(0xFFFFFBEB),
                  ),
                ];

                if (isNarrow) {
                  return Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    children: cards.map((c) => SizedBox(width: 280, child: c)).toList(),
                  );
                }
                return Row(
                  children: [
                    for (int i = 0; i < cards.length; i++) ...[
                      Expanded(child: cards[i]),
                      if (i < cards.length - 1) const SizedBox(width: 14),
                    ],
                  ],
                );
              },
            ),
            const SizedBox(height: 16),

            // Recurring Revenue Share Policy Banner
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: BoxDecoration(
                color: const Color(0xFFECFDF5),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFA7F3D0)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.autorenew_rounded, color: _emerald, size: 20),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'Recurring Revenue Share (${rate.toStringAsFixed(2)}%): You earn ${rate.toStringAsFixed(2)}% on every completed (PAID) payment & renewal for as long as a client stays Active (10+ years). Deactivated clients do not generate revenue share.',
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Color(0xFF065F46)),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // AdSense-Style Column Chart (Day / Week / Month / Year)
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: _border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 12,
                    runSpacing: 10,
                    children: [
                      const Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Revenue & Earn Share Performance',
                            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: _navy),
                          ),
                          SizedBox(height: 2),
                          Text(
                            'Tracked in USD (\$) with live INR (₹) conversion',
                            style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                          ),
                        ],
                      ),
                      _buildGranularitySelector(),
                    ],
                  ),
                  const SizedBox(height: 18),
                  SizedBox(
                    height: 300,
                    child: SfCartesianChart(
                      legend: const Legend(isVisible: true, position: LegendPosition.bottom),
                      primaryXAxis: const CategoryAxis(
                        labelRotation: -25,
                        majorGridLines: MajorGridLines(width: 0),
                      ),
                      primaryYAxis: const NumericAxis(
                        minimum: 0,
                        labelFormat: '\${value}',
                      ),
                      tooltipBehavior: TooltipBehavior(
                        enable: true,
                        builder: (dynamic data, dynamic point, dynamic series, int pointIndex, int seriesIndex) {
                          final row = data as Map<String, dynamic>;
                          return Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: _navy,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  row['label'].toString(),
                                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  _isIndia
                                      ? 'Revenue: ${_usd(row['revenue_usd'])} (${_inr(row['revenue_inr'])})'
                                      : 'Revenue: ${_usd(row['revenue_usd'])}',
                                  style: const TextStyle(color: Color(0xFF93C5FD), fontSize: 11.5),
                                ),
                                Text(
                                  _isIndia
                                      ? 'Earn Share: ${_usd(row['share_usd'])} (${_inr(row['share_inr'])})'
                                      : 'Earn Share: ${_usd(row['share_usd'])}',
                                  style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                      series: <CartesianSeries<Map<String, dynamic>, String>>[
                        ColumnSeries<Map<String, dynamic>, String>(
                          name: 'Revenue Collected (\$)',
                          dataSource: _series,
                          xValueMapper: (d, _) => d['label'].toString(),
                          yValueMapper: (d, _) => _num(d['revenue_usd']),
                          color: _indigo,
                          borderRadius: const BorderRadius.vertical(top: Radius.circular(5)),
                        ),
                        ColumnSeries<Map<String, dynamic>, String>(
                          name: 'Earn Share (\$)',
                          dataSource: _series,
                          xValueMapper: (d, _) => d['label'].toString(),
                          yValueMapper: (d, _) => _num(d['share_usd']),
                          color: _emerald,
                          borderRadius: const BorderRadius.vertical(top: Radius.circular(5)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // Client Revenue Table
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: _border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Client Revenue & Share Summary',
                    style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: _navy),
                  ),
                  const SizedBox(height: 12),
                  if (_clients.isEmpty)
                    const Text('No clients assigned yet.', style: TextStyle(color: Color(0xFF64748B)))
                  else
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: DataTable(
                        headingRowColor: const WidgetStatePropertyAll(Color(0xFFF8FAFC)),
                        columns: const [
                          DataColumn(label: Text('Client', style: TextStyle(fontWeight: FontWeight.bold))),
                          DataColumn(label: Text('Status', style: TextStyle(fontWeight: FontWeight.bold))),
                          DataColumn(label: Text('Invoices', style: TextStyle(fontWeight: FontWeight.bold))),
                          DataColumn(label: Text('Paid Revenue', style: TextStyle(fontWeight: FontWeight.bold))),
                          DataColumn(label: Text('Seller Share', style: TextStyle(fontWeight: FontWeight.bold))),
                        ],
                        rows: [
                          for (final c in _clients)
                            DataRow(
                              cells: [
                                DataCell(Text('${c['legal_name']} (${c['client_code']})', style: const TextStyle(fontWeight: FontWeight.w600))),
                                DataCell(_statusBadge(c['status'] == 'ACTIVE')),
                                DataCell(Text("${c['paid_invoice_count'] ?? 0} paid · ${c['unpaid_invoice_count'] ?? 0} unpaid")),
                                DataCell(Text(c['paid_revenue']?.toString() ?? '—')),
                                DataCell(Text(c['seller_share']?.toString() ?? '—', style: const TextStyle(fontWeight: FontWeight.bold, color: _emerald))),
                              ],
                            ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildGranularitySelector() {
    const items = [
      {'key': 'day', 'label': 'Per Day'},
      {'key': 'week', 'label': 'Week'},
      {'key': 'month', 'label': 'Month'},
      {'key': 'year', 'label': 'Year'},
    ];
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: const Color(0xFFF1F5F9),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: _border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: items.map((item) {
          final selected = _granularity == item['key'];
          return InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: () => _changeGranularity(item['key']!),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(
                color: selected ? _indigo : Colors.transparent,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                item['label']!,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: selected ? Colors.white : const Color(0xFF475569),
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _adsenseKpiCard({
    required String title,
    required String primary,
    required String secondary,
    required IconData icon,
    required Color color,
    required Color bg,
  }) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)),
                child: Icon(icon, color: color, size: 18),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Color(0xFF475569)),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            primary,
            style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: _navy),
          ),
          const SizedBox(height: 4),
          Text(
            secondary,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color),
          ),
        ],
      ),
    );
  }

  Widget _statusBadge(bool active) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: active ? const Color(0xFFDCFCE7) : const Color(0xFFFEF3C7),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        active ? 'Active' : 'Inactive',
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: active ? const Color(0xFF166534) : const Color(0xFF92400E),
        ),
      ),
    );
  }

  Widget _buildClientsTab() {
    final matches = _clients.where((client) {
      final active = client['status'] == 'ACTIVE';
      final matchesStatus = _clientFilter == 'All' || active == (_clientFilter == 'Active');
      return matchesStatus &&
          '${client['legal_name']} ${client['client_code']}'.toLowerCase().contains(_search);
    }).toList();

    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 10,
            runSpacing: 8,
            children: [
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: _indigo),
                icon: const Icon(Icons.handshake_outlined, size: 18),
                label: const Text('Claim Profile / Client Directory'),
                onPressed: () => showDialog<void>(
                  context: context,
                  builder: (_) => const PartnerClaimsDialog(isReseller: true),
                ),
              ),
              OutlinedButton.icon(
                icon: const Icon(Icons.person_add_alt_1_outlined, size: 18),
                label: const Text('Add New Client'),
                onPressed: () => showDialog<void>(
                  context: context,
                  builder: (_) => const PartnerClientInviteDialog(),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: InputDecoration(
                    filled: true,
                    fillColor: Colors.white,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: _border),
                    ),
                    prefixIcon: const Icon(Icons.search),
                    hintText: 'Search by client name or code...',
                    isDense: true,
                  ),
                  onChanged: (value) => setState(() => _search = value.trim().toLowerCase()),
                ),
              ),
              const SizedBox(width: 12),
              Wrap(
                spacing: 6,
                children: [
                  for (final filter in ['All', 'Active', 'Inactive'])
                    ChoiceChip(
                      selectedColor: const Color(0xFFEEF2FF),
                      label: Text(filter),
                      selected: _clientFilter == filter,
                      onSelected: (_) => setState(() => _clientFilter = filter),
                    ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 14),
          Expanded(
            child: matches.isEmpty
                ? const Center(child: Text('No matching clients found.', style: TextStyle(color: Color(0xFF64748B))))
                : ListView.builder(
                    itemCount: matches.length,
                    itemBuilder: (context, index) {
                      final client = matches[index];
                      final outlets = client['outlets'] as List<dynamic>? ?? [];
                      final expiry = client['valid_till']?.toString().split('T').first;
                      final active = client['status'] == 'ACTIVE';
                      return Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: _border),
                        ),
                        child: ExpansionTile(
                          leading: CircleAvatar(
                            backgroundColor: active ? const Color(0xFFDCFCE7) : const Color(0xFFFEF3C7),
                            child: Icon(
                              active ? Icons.check_circle_outline : Icons.pause_circle_outline,
                              color: active ? _emerald : _amber,
                              size: 20,
                            ),
                          ),
                          title: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  client['legal_name'].toString(),
                                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
                                ),
                              ),
                              _statusBadge(active),
                            ],
                          ),
                          subtitle: Text(
                            '${client['client_code']} · ${outlets.length} outlet(s) · ${client['paid_invoice_count'] ?? 0} paid / ${client['unpaid_invoice_count'] ?? 0} unpaid',
                            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                          ),
                          children: [
                            Container(
                              width: double.infinity,
                              margin: const EdgeInsets.fromLTRB(16, 4, 16, 10),
                              padding: const EdgeInsets.all(14),
                              decoration: BoxDecoration(
                                color: _bg,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: _border),
                              ),
                              child: Wrap(
                                spacing: 20,
                                runSpacing: 12,
                                children: [
                                  _profileField('Contact Email', client['contact_email']),
                                  _profileField('Phone', client['contact_phone']),
                                  _profileField('Country', client['country']),
                                  _profileField('Address', client['address']),
                                  _profileField('Installation Date', _shortDate(client['installation_date'])),
                                  _profileField('Renewal Date', _shortDate(client['last_renewal_at'] ?? client['valid_till'])),
                                  _profileField('Due Date', _shortDate(client['next_due_date'] ?? client['valid_till'])),
                                  _profileField('Last Activity', _shortDate(client['last_activity_at'])),
                                ],
                              ),
                            ),
                            ListTile(
                              leading: const Icon(Icons.event_outlined),
                              title: Text(expiry == null ? 'No active license' : 'License expires $expiry'),
                              trailing: Wrap(
                                spacing: 8,
                                children: [
                                  if ((client['latest_invoice_id'] ?? '').toString().trim().isNotEmpty)
                                    OutlinedButton.icon(
                                      icon: const Icon(Icons.download_rounded, size: 16),
                                      label: const Text('Download Invoice'),
                                      onPressed: () => _downloadLatestInvoice(Map<String, dynamic>.from(client as Map)),
                                    ),
                                  OutlinedButton.icon(
                                    icon: const Icon(Icons.history, size: 16),
                                    label: const Text('Renewal History & Invoices'),
                                    onPressed: () => showDialog<void>(
                                      context: context,
                                      builder: (_) => RenewalHistoryDialog(
                                        tenantId: client['id'].toString(),
                                        tenantName: client['legal_name'].toString(),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (active && expiry != null)
                              ListTile(
                                leading: const Icon(Icons.more_time),
                                title: const Text('30-day extension available within 10 days of expiry'),
                                trailing: TextButton(
                                  onPressed: _extending ? null : () => _extendLicense(client['id'].toString()),
                                  child: const Text('Extend License'),
                                ),
                              ),
                            for (final outlet in outlets)
                              ListTile(
                                leading: const Icon(Icons.store_outlined),
                                title: Text(outlet['name'].toString()),
                                subtitle: Text([outlet['code'], outlet['country'], outlet['address']].whereType<String>().where((s) => s.trim().isNotEmpty).join(' · ')),
                                trailing: Text(
                                  outlet['active'] == true ? 'Active' : 'Inactive',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w600,
                                    color: outlet['active'] == true ? _emerald : _amber,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Future<void> _uploadDocument(String docType) async {
    if (_uploadingDoc) return;
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['pdf', 'png', 'jpg', 'jpeg'],
      withData: true,
    );
    if (picked == null || picked.files.isEmpty) return;
    final file = picked.files.first;
    final bytes = file.bytes;
    if (bytes == null || bytes.isEmpty) return;
    if (bytes.length > 5 * 1024 * 1024) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(backgroundColor: Colors.red, content: Text('Maximum document size is 5 MB.')),
        );
      }
      return;
    }
    final ext = (file.extension ?? '').toLowerCase();
    final mime = ext == 'pdf'
        ? 'application/pdf'
        : (ext == 'png' ? 'image/png' : 'image/jpeg');

    setState(() => _uploadingDoc = true);
    try {
      await ApiClient.post('/api/v1/control-plane/partner-onboarding/profile-documents', {
        'document_type': docType,
        'file_name': file.name,
        'mime_type': mime,
        'content': base64Encode(bytes),
      });
      if (!mounted) return;
      await _loadAll();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          backgroundColor: _emerald,
          content: Text('Document uploaded. Automatically deleted 30 days after verification.'),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _uploadingDoc = false);
    }
  }

  Future<void> _viewDocument(Map<String, dynamic> doc) async {
    try {
      final res = await ApiClient.get('/api/v1/control-plane/partner-onboarding/profile-documents/${doc['id']}');
      final data = res?['data'] as Map<String, dynamic>? ?? {};
      final b64 = (data['content_base64'] ?? '').toString();
      if (b64.isEmpty) return;
      final bytes = base64Decode(b64);
      final mime = (data['mime_type'] ?? '').toString();
      final name = (data['file_name'] ?? 'document').toString();
      if (!mounted) return;

      if (mime.startsWith('image/')) {
        await showDialog<void>(
          context: context,
          builder: (ctx) => AlertDialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            title: Text(name, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
            content: SizedBox(
              width: 560,
              height: 440,
              child: InteractiveViewer(child: Image.memory(bytes, fit: BoxFit.contain)),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: _indigo),
                icon: const Icon(Icons.download_rounded, size: 16),
                label: const Text('Download'),
                onPressed: () => saveOrDownloadBinaryFile(filename: name, bytes: bytes),
              ),
            ],
          ),
        );
      } else {
        await saveOrDownloadBinaryFile(filename: name, bytes: bytes);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _deleteDocument(String docId) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Text('Delete Verification Document?'),
        content: const Text('This document will be permanently removed.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    try {
      await ApiClient.delete('/api/v1/control-plane/partner-onboarding/profile-documents/$docId');
      if (!mounted) return;
      await _loadAll();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Document deleted.')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _openHigherShareDialog() async {
    final currentRate = _num(_profile['commission_rate']);
    final formKey = GlobalKey<FormState>();
    final rateCtrl = TextEditingController(text: (currentRate + 5).clamp(1, 100).toStringAsFixed(2));
    final reasonCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Row(
          children: [
            Icon(Icons.trending_up_rounded, color: _emerald),
            SizedBox(width: 10),
            Text('Apply for Higher Revenue Share', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
          ],
        ),
        content: SizedBox(
          width: 440,
          child: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Current Share: ${currentRate.toStringAsFixed(2)}%',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: _navy),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: rateCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: 'Requested Share (%) *',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  validator: (v) {
                    final n = double.tryParse((v ?? '').trim());
                    if (n == null || n <= currentRate || n > 100) {
                      return 'Must be greater than ${currentRate.toStringAsFixed(2)}% and <= 100%';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: reasonCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'Justification / Expected Client Volume *',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: _emerald),
            icon: const Icon(Icons.send_rounded, size: 16),
            label: const Text('Submit Request'),
            onPressed: () {
              if (formKey.currentState!.validate()) Navigator.pop(ctx, true);
            },
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await ApiClient.post('/api/v1/control-plane/partner-onboarding/commission-requests', {
        'requested_rate': double.parse(rateCtrl.text.trim()),
        'reason': reasonCtrl.text.trim(),
      });
      if (!mounted) return;
      await _loadAll();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(backgroundColor: _emerald, content: Text('Higher share request submitted to Famalth Console.')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    }
  }

  Widget _buildProfileTab() {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: _border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Seller Profile & Tax Identification',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: _navy),
                        ),
                        SizedBox(height: 3),
                        Text(
                          'Profile and Tax ID upgrades require Software Owner approval in the Admin Console.',
                          style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                        ),
                      ],
                    ),
                    Wrap(
                      spacing: 10,
                      runSpacing: 8,
                      children: [
                        OutlinedButton.icon(
                          onPressed: _openHigherShareDialog,
                          icon: const Icon(Icons.trending_up_rounded, size: 18, color: _emerald),
                          label: const Text('Apply for Higher Share'),
                        ),
                        FilledButton.icon(
                          style: FilledButton.styleFrom(backgroundColor: _indigo),
                          onPressed: _submittingProfile ? null : _openProfileUpgradeDialog,
                          icon: const Icon(Icons.edit_note_rounded, size: 18),
                          label: const Text('Upgrade Profile / Tax ID'),
                        ),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 18),
                const Divider(height: 1),
                const SizedBox(height: 18),
                if ((_profile['reseller_code'] ?? '').toString().trim().isNotEmpty) ...[
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: const Color(0xFFEEF2FF),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFC7D2FE)),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.qr_code_2_rounded, color: _indigo, size: 24),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Your Shareable Partner Code',
                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: _indigo),
                              ),
                              const SizedBox(height: 2),
                              SelectableText(
                                _profile['reseller_code'].toString(),
                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: _navy, letterSpacing: 0.5),
                              ),
                              const SizedBox(height: 2),
                              const Text(
                                'Share this code during client registration or property claiming to link outlets to your account.',
                                style: TextStyle(fontSize: 11.5, color: Color(0xFF475569)),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 12),
                        FilledButton.icon(
                          style: FilledButton.styleFrom(backgroundColor: _indigo),
                          icon: const Icon(Icons.copy_rounded, size: 16),
                          label: const Text('Copy Code'),
                          onPressed: () {
                            Clipboard.setData(ClipboardData(text: _profile['reseller_code'].toString()));
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('Partner code copied to clipboard.')),
                            );
                          },
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                ],
                Wrap(
                  spacing: 24,
                  runSpacing: 16,
                  children: [
                    _profileField('Partner Code', _profile['reseller_code']),
                    _profileField('Company / Legal Name', _profile['company_name']),
                    _profileField('Contact Person', _profile['contact_name']),
                    _profileField('Email', _profile['email']),
                    _profileField('Phone', _profile['phone']),
                    _profileField('Country', _profile['country']),
                    _profileField('Address', _profile['address']),
                    _profileField('Tax ID / GSTIN', _profile['tax_id']),
                    _profileField('Account Type', _profile['account_type']),
                    _profileField('Commission Rate', '${_num(_profile['commission_rate']).toStringAsFixed(2)}%'),
                    _profileField('KYC Status', _profile['kyc_status']),
                  ],
                ),
              ],
            ),
          ),
          if (_pendingRequest != null) ...[
            const SizedBox(height: 16),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: _pendingRequest!['status'] == 'PENDING'
                    ? const Color(0xFFFFFBEB)
                    : (_pendingRequest!['status'] == 'APPROVED'
                        ? const Color(0xFFECFDF5)
                        : const Color(0xFFFEF2F2)),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: _pendingRequest!['status'] == 'PENDING'
                      ? const Color(0xFFFDE68A)
                      : (_pendingRequest!['status'] == 'APPROVED'
                          ? const Color(0xFFA7F3D0)
                          : const Color(0xFFFECACA)),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Latest Profile Upgrade Request · ${_pendingRequest!['status']}',
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: _navy),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Company: ${_pendingRequest!['company_name']} · Contact: ${_pendingRequest!['contact_name']} · Tax ID: ${_pendingRequest!['tax_id']} · Phone: ${_pendingRequest!['phone']}${(_pendingRequest!['address'] ?? '').toString().trim().isNotEmpty ? ' · Address: ${_pendingRequest!['address']}' : ''}',
                    style: const TextStyle(fontSize: 12.5, color: Color(0xFF334155)),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 16),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: _border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Verification Documents',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: _navy),
                        ),
                        SizedBox(height: 3),
                        Text(
                          'Upload Tax ID, Business Registration, or Address proof (PDF, PNG, JPG up to 5 MB).',
                          style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                        ),
                      ],
                    ),
                    PopupMenuButton<String>(
                      enabled: !_uploadingDoc,
                      onSelected: _uploadDocument,
                      itemBuilder: (_) => const [
                        PopupMenuItem(value: 'TAX_ID_PROOF', child: Text('Tax ID / GSTIN Proof')),
                        PopupMenuItem(value: 'BUSINESS_REGISTRATION', child: Text('Business Registration')),
                        PopupMenuItem(value: 'ADDRESS_PROOF', child: Text('Address Proof')),
                        PopupMenuItem(value: 'IDENTITY_PROOF', child: Text('Identity / PAN Proof')),
                      ],
                      child: IgnorePointer(
                        child: FilledButton.icon(
                          style: FilledButton.styleFrom(backgroundColor: _indigo),
                          onPressed: () {},
                          icon: _uploadingDoc
                              ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                              : const Icon(Icons.upload_file_rounded, size: 18),
                          label: Text(_uploadingDoc ? 'Uploading...' : 'Upload Document'),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: const Color(0xFFFDE68A)),
                  ),
                  child: const Row(
                    children: [
                      Icon(Icons.auto_delete_outlined, size: 17, color: _amber),
                      SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Retention Policy: All verification documents are automatically deleted 30 days after verification.',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF92400E)),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                if (_profileDocs.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 12),
                    child: Text('No verification documents uploaded yet.', style: TextStyle(color: Color(0xFF64748B), fontSize: 13)),
                  )
                else
                  ..._profileDocs.map((doc) {
                    final status = (doc['verification_status'] ?? 'PENDING').toString();
                    final exp = (doc['expires_at'] ?? '').toString();
                    final expText = exp.length >= 10 ? ' · Auto-deletes: ${exp.substring(0, 10)}' : '';
                    final sizeKb = ((num.tryParse('${doc['file_size']}') ?? 0) / 1024).toStringAsFixed(1);
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      decoration: BoxDecoration(
                        color: _bg,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: _border),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            (doc['mime_type'] ?? '').toString().contains('pdf') ? Icons.picture_as_pdf_rounded : Icons.image_rounded,
                            color: _indigo,
                            size: 20,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('${doc['file_name']} (${doc['document_type']})', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: _navy)),
                                Text('$sizeKb KB · Status: $status$expText', style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B))),
                              ],
                            ),
                          ),
                          TextButton.icon(
                            onPressed: () => _viewDocument(doc),
                            icon: const Icon(Icons.visibility_outlined, size: 16),
                            label: const Text('View'),
                          ),
                          IconButton(
                            onPressed: () => _deleteDocument(doc['id'].toString()),
                            icon: const Icon(Icons.delete_outline_rounded, color: Colors.red, size: 18),
                            tooltip: 'Delete Document',
                          ),
                        ],
                      ),
                    );
                  }),
              ],
            ),
          ),
          if (_commissionRequests.isNotEmpty) ...[
            const SizedBox(height: 16),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(22),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: _border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Higher Revenue Share Requests',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: _navy),
                  ),
                  const SizedBox(height: 10),
                  ..._commissionRequests.map((cr) {
                    final st = (cr['status'] ?? 'PENDING').toString().toUpperCase();
                    final color = st == 'APPROVED' ? _emerald : (st == 'REJECTED' ? Colors.red : _amber);
                    final bg = st == 'APPROVED'
                        ? const Color(0xFFECFDF5)
                        : (st == 'REJECTED' ? const Color(0xFFFEF2F2) : const Color(0xFFFFFBEB));
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: bg,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: color.withValues(alpha: 0.3)),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Current: ${_num(cr['current_rate']).toStringAsFixed(2)}% → Requested: ${_num(cr['requested_rate']).toStringAsFixed(2)}%${cr['approved_rate'] != null ? ' · Approved: ${_num(cr['approved_rate']).toStringAsFixed(2)}%' : ''}',
                                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: _navy),
                                ),
                                if ((cr['reason'] ?? '').toString().trim().isNotEmpty)
                                  Text('Reason: ${cr['reason']}', style: const TextStyle(fontSize: 12, color: Color(0xFF334155))),
                                if ((cr['admin_note'] ?? '').toString().trim().isNotEmpty)
                                  Text('Console Note: ${cr['admin_note']}', style: TextStyle(fontSize: 12, color: color, fontWeight: FontWeight.w600)),
                              ],
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(20), border: Border.all(color: color)),
                            child: Text(st, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: color)),
                          ),
                        ],
                      ),
                    );
                  }),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _profileField(String label, dynamic value) {
    final text = (value ?? '').toString().trim();
    return SizedBox(
      width: 220,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B), fontWeight: FontWeight.w600)),
          const SizedBox(height: 4),
          Text(
            text.isEmpty ? '—' : text,
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: _navy),
          ),
        ],
      ),
    );
  }
}
