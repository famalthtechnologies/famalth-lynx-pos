import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';
import '../../core/auth/control_plane_storage.dart';
import 'control_plane_login_screen.dart';
import 'partner_claims_dialog.dart';
import 'renewal_history_dialog.dart';
import 'partner_payout_panel.dart';

class PartnerWorkspaceScreen extends StatefulWidget {
  const PartnerWorkspaceScreen({super.key});

  @override
  State<PartnerWorkspaceScreen> createState() => _PartnerWorkspaceScreenState();
}

class _PartnerWorkspaceScreenState extends State<PartnerWorkspaceScreen> {
  Future<dynamic> _clients =
      ApiClient.get('/api/v1/control-plane/partner-onboarding/clients');

  String _search = '';
  String _clientFilter = 'All';
  bool _extending = false;

  void _refresh() => setState(() {
        _clients =
            ApiClient.get('/api/v1/control-plane/partner-onboarding/clients');
      });

  Future<void> _extendLicense(String clientId) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Extend license by 30 days?'),
        content:
            const Text('The extension starts from the current expiry date.'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel')),
          FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Extend')),
        ],
      ),
    );
    if (!mounted || confirm != true || _extending) return;
    setState(() => _extending = true);
    try {
      await ApiClient.post(
          '/api/v1/control-plane/partner-onboarding/clients/$clientId/extend-license',
          {});
      if (mounted) {
        _refresh();
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('License extended by 30 days.')));
      }
    } catch (error) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error.toString())));
    } finally {
      if (mounted) setState(() => _extending = false);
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

  Widget _report(List<dynamic> clients) {
    if (clients.isEmpty)
      return const Padding(
        padding: EdgeInsets.all(16),
        child: Text('No matching clients.'),
      );
    return Card(
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Client revenue report',
                style: Theme.of(context).textTheme.titleMedium),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: DataTable(
                headingRowColor:
                    const WidgetStatePropertyAll(Color(0xFFE0F2FE)),
                columns: const [
                  DataColumn(label: Text('Client')),
                  DataColumn(label: Text('Status')),
                  const DataColumn(label: Text('Client payment')),
                  DataColumn(label: Text('Paid revenue'), numeric: true),
                  DataColumn(label: Text('Seller share'), numeric: true),
                ],
                rows: [
                  for (final client in clients)
                    DataRow(cells: [
                      DataCell(Text(client['legal_name'].toString())),
                      DataCell(Chip(
                        backgroundColor: client['status'] == 'ACTIVE'
                            ? const Color(0xFFDCFCE7)
                            : const Color(0xFFFEF3C7),
                        label: Text(client['status'] == 'ACTIVE'
                            ? 'Active'
                            : 'Inactive'),
                      )),
                      DataCell(Text(
                        "${client['paid_invoice_count'] ?? 0} paid · ${client['unpaid_invoice_count'] ?? 0} unpaid",
                      )),
                      DataCell(Text(client['paid_revenue']?.toString() ?? '—')),
                      DataCell(Text(client['seller_share']?.toString() ?? '—')),
                    ]),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _overview(List<dynamic> clients) {
    final active = clients.where((row) => row['status'] == 'ACTIVE').length;
    final now = DateTime.now().toUtc();
    final months = List.generate(6, (index) {
      final date = DateTime.utc(now.year, now.month - 5 + index);
      return '${date.year}-${date.month.toString().padLeft(2, '0')}';
    });
    final totals = <String, Map<String, double>>{};
    for (final client in clients) {
      final currency = client['currency'] as String?;
      if (currency == null) continue;
      final group = totals.putIfAbsent(currency, () => {});
      final monthly = client['monthly'] as Map? ?? {};
      for (final month in months) {
        group[month] =
            (group[month] ?? 0) + ((monthly[month] as num?)?.toDouble() ?? 0);
      }
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            _metric('Total clients', clients.length, Icons.apartment_rounded,
                const Color(0xFFE0F2FE)),
            _metric('Active clients', active, Icons.check_circle_outline,
                const Color(0xFFDCFCE7)),
            _metric('Inactive clients', clients.length - active,
                Icons.pause_circle_outline, const Color(0xFFFEF3C7)),
          ],
        ),
        for (final entry in totals.entries)
          _revenueChart(entry.key, months, entry.value),
      ],
    );
  }

  Widget _metric(String label, int count, IconData icon, Color shade) {
    return SizedBox(
      width: 195,
      child: Card(
        color: shade,
        child: ListTile(
          leading: Icon(icon, color: const Color(0xFF0369A1)),
          title: Text('$count',
              style:
                  const TextStyle(fontSize: 23, fontWeight: FontWeight.bold)),
          subtitle: Text(label),
        ),
      ),
    );
  }

  Widget _revenueChart(
      String currency, List<String> months, Map<String, double> totals) {
    final current = totals[months.last] ?? 0;
    final previous = totals[months[4]] ?? 0;
    final peak = totals.values
        .fold<double>(1, (max, value) => value > max ? value : max);
    final growth = previous > 0 ? (current - previous) / previous * 100 : null;
    return Card(
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 12,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text('Paid revenue · $currency',
                    style: Theme.of(context).textTheme.titleMedium),
                Chip(
                  backgroundColor: const Color(0xFFE0F2FE),
                  label: Text(growth == null
                      ? 'No prior-month baseline'
                      : '${growth.toStringAsFixed(1)}% vs last month'),
                ),
              ],
            ),
            const Text('Six months · current month to date'),
            const SizedBox(height: 8),
            Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                for (final month in months)
                  Expanded(
                    child: Tooltip(
                      message:
                          '$month · $currency ${(totals[month] ?? 0).toStringAsFixed(2)}',
                      child: Column(
                        children: [
                          Container(
                            height: 3 +
                                68 * ((totals[month] ?? 0) / peak).clamp(0, 1),
                            width: 24,
                            decoration: BoxDecoration(
                              color: month == months.last
                                  ? const Color(0xFF0284C7)
                                  : const Color(0xFFBAE6FD),
                              borderRadius: BorderRadius.circular(6),
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(month.substring(5)),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      appBar: AppBar(
        backgroundColor: Colors.white,
        title: const Text('Famalth Partner Console',
            style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
              onPressed: _refresh,
              icon: const Icon(Icons.refresh),
              tooltip: 'Refresh clients'),
          IconButton(
              onPressed: _signOut,
              icon: const Icon(Icons.logout),
              tooltip: 'Sign out'),
        ],
      ),
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Wrap(
              spacing: 10,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  icon: const Icon(Icons.handshake_outlined),
                  label: const Text('Client Directory & Claims'),
                  onPressed: () => showDialog<void>(
                    context: context,
                    builder: (_) => const PartnerClaimsDialog(isReseller: true),
                  ),
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.person_add_alt_1_outlined),
                  label: const Text('Add New Client'),
                  onPressed: () => showDialog<void>(
                    context: context,
                    builder: (_) => const PartnerClientInviteDialog(),
                  ),
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.account_balance_wallet_outlined),
                  label: const Text('Bank & Payouts'),
                  onPressed: () =>
                      Navigator.of(context).push(MaterialPageRoute<void>(
                    builder: (_) => Scaffold(
                      appBar: AppBar(title: const Text('Bank & Payouts')),
                      body: const PartnerPayoutPanel(),
                    ),
                  )),
                ),
              ],
            ),
            const SizedBox(height: 20),
            Text('My Clients', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            TextField(
              decoration: const InputDecoration(
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(
                    borderRadius: BorderRadius.all(Radius.circular(12))),
                prefixIcon: Icon(Icons.search),
                labelText: 'Search by client name or code',
              ),
              onChanged: (value) =>
                  setState(() => _search = value.trim().toLowerCase()),
            ),
            Wrap(
              spacing: 8,
              children: [
                for (final filter in ['All', 'Active', 'Inactive'])
                  ChoiceChip(
                    selectedColor: const Color(0xFFDBEAFE),
                    label: Text(filter),
                    selected: _clientFilter == filter,
                    onSelected: (_) => setState(() => _clientFilter = filter),
                  ),
              ],
            ),
            Expanded(
              child: FutureBuilder<dynamic>(
                future: _clients,
                builder: (context, snapshot) {
                  if (snapshot.connectionState != ConnectionState.done) {
                    return const Center(child: CircularProgressIndicator());
                  }
                  if (snapshot.hasError) {
                    return Center(
                        child: TextButton(
                            onPressed: _refresh,
                            child:
                                const Text('Could not load clients. Retry')));
                  }
                  final clients = snapshot.data['data'] as List<dynamic>;
                  if (clients.isEmpty)
                    return const Center(
                        child:
                            Text('No clients are assigned to your account.'));
                  final matches = clients.where((client) {
                    final active = client['status'] == 'ACTIVE';
                    final matchesStatus = _clientFilter == 'All' ||
                        active == (_clientFilter == 'Active');
                    return matchesStatus &&
                        '${client['legal_name']} ${client['client_code']}'
                            .toLowerCase()
                            .contains(_search);
                  }).toList();
                  return ListView.builder(
                    itemCount: matches.length + 2,
                    itemBuilder: (context, index) {
                      if (index == 0) return _overview(clients);
                      if (index == 1) return _report(matches);
                      final client = matches[index - 2];
                      final outlets = client['outlets'] as List<dynamic>? ?? [];
                      final expiry =
                          client['valid_till']?.toString().split('T').first;
                      return Card(
                        child: ExpansionTile(
                          title: Text(client['legal_name'].toString()),
                          subtitle: Text(
                              '${client['client_code']} · ${client['status']} · ${outlets.length} outlets'),
                          trailing: client['paid_revenue'] == null
                              ? null
                              : Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                        "Paid revenue · ${client['paid_revenue']}"),
                                    Text(
                                        "Your share (${client['commission_rate']}%) · ${client['seller_share']}"),
                                  ],
                                ),
                          children: [
                            ListTile(
                              leading: const Icon(Icons.event_outlined),
                              title: Text(expiry == null
                                  ? 'No active license'
                                  : 'License expires $expiry'),
                              trailing: OutlinedButton.icon(
                                icon: const Icon(Icons.history),
                                label: const Text('Renewal History & Invoices'),
                                onPressed: () => showDialog<void>(
                                  context: context,
                                  builder: (_) => RenewalHistoryDialog(
                                    tenantId: client['id'].toString(),
                                    tenantName: client['legal_name'].toString(),
                                  ),
                                ),
                              ),
                            ),
                            if (client['status'] == 'ACTIVE' && expiry != null)
                              ListTile(
                                leading: const Icon(Icons.more_time),
                                title: const Text(
                                    '30-day extension available within 10 days of expiry'),
                                trailing: TextButton(
                                  onPressed: _extending
                                      ? null
                                      : () => _extendLicense(
                                          client['id'].toString()),
                                  child: const Text('Extend License'),
                                ),
                              ),
                            for (final outlet in outlets)
                              ListTile(
                                leading: const Icon(Icons.store_outlined),
                                title: Text(outlet['name'].toString()),
                                subtitle: Text([
                                  outlet['code'],
                                  outlet['country']
                                ].whereType<String>().join(' · ')),
                                trailing: Text(outlet['active'] == true
                                    ? 'Active'
                                    : 'Inactive'),
                              ),
                          ],
                        ),
                      );
                    },
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
