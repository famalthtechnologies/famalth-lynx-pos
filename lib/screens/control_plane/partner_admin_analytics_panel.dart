import 'dart:convert';

import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/utils/file_download_helper.dart';

class PartnerAdminAnalyticsPanel extends StatefulWidget {
  const PartnerAdminAnalyticsPanel({super.key, this.onRefresh});

  final VoidCallback? onRefresh;

  @override
  State<PartnerAdminAnalyticsPanel> createState() =>
      _PartnerAdminAnalyticsPanelState();
}

class _PartnerAdminAnalyticsPanelState
    extends State<PartnerAdminAnalyticsPanel> {
  static const _navy = Color(0xFF0F172A);
  static const _indigo = Color(0xFF4F46E5);
  static const _emerald = Color(0xFF059669);
  static const _amber = Color(0xFFD97706);
  static const _border = Color(0xFFE2E8F0);

  bool _loading = true;
  bool _busy = false;
  String? _error;
  Map<String, dynamic> _exchange = {'usd_to_inr': 92.40};
  List<Map<String, dynamic>> _sellers = [];
  List<Map<String, dynamic>> _requests = [];
  List<Map<String, dynamic>> _commissionRequests = [];
  Map<String, dynamic> _commissionStats = {};
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ApiClient.get(
        '/api/v1/control-plane/partner-onboarding/admin-analytics',
      );
      if (!mounted) return;
      final data = res?['data'] ?? {};
      setState(() {
        _exchange = Map<String, dynamic>.from(
          data['exchange'] ?? {'usd_to_inr': 92.40},
        );
        _sellers = (data['sellers'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        _requests = (data['profile_requests'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        _commissionRequests = (data['commission_requests'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        _commissionStats = Map<String, dynamic>.from(
          data['commission_request_stats'] ?? {},
        );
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

  double _num(dynamic v) => double.tryParse(v?.toString() ?? '0') ?? 0.0;
  String _usd(dynamic v) => '\$${_num(v).toStringAsFixed(2)}';
  String _inr(dynamic v) => '₹${_num(v).toStringAsFixed(2)}';

  Future<void> _viewAdminDocument(Map<String, dynamic> doc) async {
    try {
      final res = await ApiClient.get('/api/v1/control-plane/partner-onboarding/admin-profile-documents/${doc['id']}');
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
            title: Text('$name (${data['company_name'] ?? ''})', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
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

  Future<void> _deleteAdminDocument(String docId) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Text('Delete Partner Document?'),
        content: const Text('This verification document will be permanently deleted.'),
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
      await ApiClient.delete('/api/v1/control-plane/partner-onboarding/admin-profile-documents/$docId');
      if (!mounted) return;
      await _load();
      widget.onRefresh?.call();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Document deleted from console.')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _reviewCommissionRequest(
    Map<String, dynamic> req,
    bool approve,
  ) async {
    if (_busy) return;
    final rateCtrl = TextEditingController(
      text: _num(req['requested_rate']).toStringAsFixed(2),
    );
    final noteCtrl = TextEditingController();
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(approve ? 'Approve Higher Share Request' : 'Reject Higher Share Request'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Partner: ${req['company_name']} (${req['reseller_code']})\nCurrent: ${_num(req['current_rate']).toStringAsFixed(2)}% → Requested: ${_num(req['requested_rate']).toStringAsFixed(2)}%',
                style: const TextStyle(fontSize: 13),
              ),
              if ((req['reason'] ?? '').toString().trim().isNotEmpty) ...[
                const SizedBox(height: 8),
                Text('Reason: ${req['reason']}', style: const TextStyle(fontSize: 12, color: Color(0xFF475569))),
              ],
              if (approve) ...[
                const SizedBox(height: 12),
                TextField(
                  controller: rateCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: 'Approved Share (%)',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ],
              const SizedBox(height: 12),
              TextField(
                controller: noteCtrl,
                maxLines: 2,
                decoration: InputDecoration(
                  labelText: approve ? 'Approval Note (Optional)' : 'Rejection Reason (Optional)',
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: approve ? _emerald : Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(approve ? 'Approve Share' : 'Reject Request'),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await ApiClient.post(
        '/api/v1/control-plane/partner-onboarding/admin-commission-requests/${req['id']}',
        {
          'approved': approve,
          if (approve) 'approvedRate': double.tryParse(rateCtrl.text.trim()),
          'adminNote': noteCtrl.text.trim(),
        },
      );
      if (!mounted) return;
      await _load();
      widget.onRefresh?.call();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: approve ? _emerald : Colors.red,
          content: Text(approve ? 'Higher share approved & partner emailed.' : 'Higher share request rejected.'),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reviewProfileRequest(
    Map<String, dynamic> req,
    bool approve,
  ) async {
    if (_busy) return;
    double? nextRate;
    if (approve) {
      final rateCtrl = TextEditingController(
        text: _num(req['commission_rate'] ?? 15).toStringAsFixed(2),
      );
      final confirm = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Text('Approve Profile & Send Agreement'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Company: ${req['company_name']}\nTax ID: ${req['tax_id']}\nContact: ${req['contact_name']} (${req['phone']})',
                  style: const TextStyle(fontSize: 13),
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: rateCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: 'Commission Rate (%) for Partner Agreement',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: _emerald),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Approve & Email Agreement'),
            ),
          ],
        ),
      );
      if (confirm != true || !mounted) return;
      nextRate = double.tryParse(rateCtrl.text.trim());
    }

    setState(() => _busy = true);
    try {
      await ApiClient.post(
        '/api/v1/control-plane/partner-onboarding/admin-profile-requests/${req['id']}',
        {
          'approved': approve,
          if (nextRate != null) 'commissionRate': nextRate,
        },
      );
      if (!mounted) return;
      await _load();
      widget.onRefresh?.call();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: approve ? _emerald : _amber,
          content: Text(
            approve
                ? 'Profile approved & Partner Agreement email sent.'
                : 'Profile upgrade request declined.',
          ),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.red, content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator(color: _indigo));
    }
    if (_error != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!, style: const TextStyle(color: Colors.red)),
            const SizedBox(height: 12),
            FilledButton(onPressed: _load, child: const Text('Retry')),
          ],
        ),
      );
    }

    final usdToInr = _num(_exchange['usd_to_inr']);
    final pendingReqs = _requests.where((r) => r['status'] == 'PENDING').toList();
    final filteredSellers = _sellers.where((s) {
      if (_search.isEmpty) return true;
      return '${s['company_name']} ${s['reseller_code']} ${s['email']} ${s['tax_id']}'
          .toLowerCase()
          .contains(_search);
    }).toList();

    final totalRevUsd = _sellers.fold<double>(0, (s, r) => s + _num(r['total_revenue_usd']));
    final totalShareUsd = _sellers.fold<double>(0, (s, r) => s + _num(r['seller_share_usd']));
    final totalClients = _sellers.fold<int>(0, (s, r) => s + (int.tryParse('${r['total_clients']}') ?? 0));

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Seller Revenue, Clients & Profile Approvals',
                style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: _navy),
              ),
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: const Color(0xFFECFDF5),
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: const Color(0xFFA7F3D0)),
                    ),
                    child: Text(
                      '1 USD = ₹${usdToInr.toStringAsFixed(2)}',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF065F46)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton(
                    tooltip: 'Refresh',
                    onPressed: _load,
                    icon: const Icon(Icons.refresh_rounded),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 14),

          // Summary Row
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _kpiBox('Active Sellers', '${_sellers.length}', 'Clients joined: $totalClients', _indigo),
              _kpiBox('Total Seller Revenue', _usd(totalRevUsd), '≈ ${_inr(totalRevUsd * usdToInr)}', const Color(0xFF0284C7)),
              _kpiBox('Total Commission Share', _usd(totalShareUsd), '≈ ${_inr(totalShareUsd * usdToInr)}', _emerald),
              _kpiBox('Pending Profile Upgrades', '${pendingReqs.length}', 'Awaiting Console approval', _amber),
              _kpiBox(
                'Higher Share Requests',
                '${_commissionStats['total'] ?? _commissionRequests.length}',
                '${_commissionStats['pending'] ?? 0} pending · ${_commissionStats['approved'] ?? 0} approved · ${_commissionStats['rejected'] ?? 0} rejected',
                const Color(0xFF7C3AED),
              ),
            ],
          ),
          const SizedBox(height: 20),

          if (_commissionRequests.isNotEmpty) ...[
            const Text(
              'Higher Revenue Share Requests (Partner Tracking)',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: _navy),
            ),
            const SizedBox(height: 10),
            for (final cr in _commissionRequests)
              Builder(
                builder: (context) {
                  final st = (cr['status'] ?? 'PENDING').toString().toUpperCase();
                  final isPending = st == 'PENDING';
                  final color = st == 'APPROVED' ? _emerald : (st == 'REJECTED' ? Colors.red : _amber);
                  final bg = st == 'APPROVED'
                      ? const Color(0xFFECFDF5)
                      : (st == 'REJECTED' ? const Color(0xFFFEF2F2) : const Color(0xFFFFFBEB));
                  return Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: bg,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: color.withValues(alpha: 0.35)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                '${cr['company_name']} (${cr['reseller_code']}) · Active Clients: ${cr['active_clients'] ?? 0}',
                                style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: _navy),
                              ),
                            ),
                            if (isPending) ...[
                              TextButton(
                                onPressed: _busy ? null : () => _reviewCommissionRequest(cr, false),
                                child: const Text('Reject', style: TextStyle(color: Colors.red)),
                              ),
                              const SizedBox(width: 6),
                              FilledButton.icon(
                                style: FilledButton.styleFrom(backgroundColor: _emerald),
                                onPressed: _busy ? null : () => _reviewCommissionRequest(cr, true),
                                icon: const Icon(Icons.check_circle_outline, size: 16),
                                label: const Text('Approve'),
                              ),
                            ] else
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(color: color),
                                ),
                                child: Text(st, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: color)),
                              ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Current Share: ${_num(cr['current_rate']).toStringAsFixed(2)}% → Requested: ${_num(cr['requested_rate']).toStringAsFixed(2)}%${cr['approved_rate'] != null ? ' · Approved: ${_num(cr['approved_rate']).toStringAsFixed(2)}%' : ''}',
                          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Color(0xFF334155)),
                        ),
                        if ((cr['reason'] ?? '').toString().trim().isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Text('Reason: ${cr['reason']}', style: const TextStyle(fontSize: 12, color: Color(0xFF475569))),
                          ),
                        if ((cr['admin_note'] ?? '').toString().trim().isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Text('Console Note: ${cr['admin_note']}', style: TextStyle(fontSize: 12, color: color, fontWeight: FontWeight.w600)),
                          ),
                      ],
                    ),
                  );
                },
              ),
            const SizedBox(height: 16),
          ],

          // Pending Profile & Tax ID Upgrade Requests
          if (pendingReqs.isNotEmpty) ...[
            const Text(
              'Pending Profile & Tax ID Upgrade Approvals',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: _navy),
            ),
            const SizedBox(height: 10),
            for (final req in pendingReqs)
              Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFFDE68A)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            '${req['company_name']} (${req['reseller_code']})',
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5, color: _navy),
                          ),
                        ),
                        TextButton(
                          onPressed: _busy ? null : () => _reviewProfileRequest(req, false),
                          child: const Text('Decline', style: TextStyle(color: Colors.red)),
                        ),
                        const SizedBox(width: 8),
                        FilledButton.icon(
                          style: FilledButton.styleFrom(backgroundColor: _emerald),
                          onPressed: _busy ? null : () => _reviewProfileRequest(req, true),
                          icon: const Icon(Icons.check_circle_outline, size: 16),
                          label: const Text('Approve & Send Agreement'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Requested Tax ID: ${req['tax_id'] ?? '—'} (Current: ${req['current_tax_id'] ?? '—'}) · Contact: ${req['contact_name']} · Phone: ${req['phone']} · Country: ${req['country']}',
                      style: const TextStyle(fontSize: 12.5, color: Color(0xFF334155)),
                    ),
                    if ((req['address'] ?? '').toString().trim().isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text('Address: ${req['address']}', style: const TextStyle(fontSize: 12, color: Color(0xFF334155))),
                      ),
                    if ((req['notes'] ?? '').toString().trim().isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text('Notes: ${req['notes']}', style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                      ),
                    _buildLinkedDocumentsSection((req['documents'] as List? ?? [])),
                  ],
                ),
              ),
            const SizedBox(height: 16),
          ],

          // Search Sellers
          TextField(
            decoration: InputDecoration(
              filled: true,
              fillColor: Colors.white,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              prefixIcon: const Icon(Icons.search),
              hintText: 'Search sellers by name, code, email, or Tax ID...',
              isDense: true,
            ),
            onChanged: (v) => setState(() => _search = v.trim().toLowerCase()),
          ),
          const SizedBox(height: 14),

          // Per-Seller Analytics + Month/Year History + Clients Joined
          for (final seller in filteredSellers)
            _buildSellerCard(seller),
        ],
      ),
    );
  }

  Widget _kpiBox(String label, String value, String sub, Color color) {
    return Container(
      width: 225,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: _border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 12, color: Color(0xFF64748B), fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          Text(value, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: color)),
          const SizedBox(height: 2),
          Text(sub, style: const TextStyle(fontSize: 11.5, color: Color(0xFF475569))),
        ],
      ),
    );
  }

  Widget _buildSellerCard(Map<String, dynamic> seller) {
    final monthly = (seller['monthly_history'] as List? ?? []);
    final yearly = (seller['yearly_history'] as List? ?? []);
    final clients = (seller['clients'] as List? ?? []);

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: _border),
      ),
      child: ExpansionTile(
        leading: const CircleAvatar(
          backgroundColor: Color(0xFFEEF2FF),
          child: Icon(Icons.storefront_rounded, color: _indigo, size: 20),
        ),
        title: Text(
          '${seller['company_name']} (${seller['reseller_code']})',
          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5, color: _navy),
        ),
        subtitle: Text(
          'Tax ID: ${seller['tax_id'] ?? '—'} · Address: ${(seller['address'] ?? '').toString().trim().isEmpty ? '—' : seller['address']} · Commission: ${_num(seller['commission_rate']).toStringAsFixed(2)}% · Clients: ${seller['active_clients']} active / ${seller['inactive_clients']} inactive',
          style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
        ),
        trailing: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(
              'Rev: ${_usd(seller['total_revenue_usd'])}',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: _navy),
            ),
            Text(
              'Share: ${_usd(seller['seller_share_usd'])} (${_inr(seller['seller_share_inr'])})',
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 11, color: _emerald),
            ),
          ],
        ),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        children: [
          const Divider(),
          _buildLinkedDocumentsSection((seller['documents'] as List? ?? [])),
          const SizedBox(height: 10),
          if (yearly.isNotEmpty) ...[
            const Align(
              alignment: Alignment.centerLeft,
              child: Text('Year-wise Revenue History', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
            ),
            const SizedBox(height: 6),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: DataTable(
                headingRowHeight: 34,
                dataRowMinHeight: 34,
                dataRowMaxHeight: 40,
                columns: const [
                  DataColumn(label: Text('Year')),
                  DataColumn(label: Text('Revenue (USD)')),
                  DataColumn(label: Text('Revenue (INR)')),
                  DataColumn(label: Text('Seller Share (USD)')),
                  DataColumn(label: Text('Seller Share (INR)')),
                ],
                rows: [
                  for (final y in yearly)
                    DataRow(cells: [
                      DataCell(Text('${y['year']}', style: const TextStyle(fontWeight: FontWeight.bold))),
                      DataCell(Text(_usd(y['revenue_usd']))),
                      DataCell(Text(_inr(y['revenue_inr']))),
                      DataCell(Text(_usd(y['share_usd']), style: const TextStyle(color: _emerald, fontWeight: FontWeight.bold))),
                      DataCell(Text(_inr(y['share_inr']))),
                    ]),
                ],
              ),
            ),
            const SizedBox(height: 12),
          ],
          if (monthly.isNotEmpty) ...[
            const Align(
              alignment: Alignment.centerLeft,
              child: Text('Month-wise Revenue History', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
            ),
            const SizedBox(height: 6),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: DataTable(
                headingRowHeight: 34,
                dataRowMinHeight: 34,
                dataRowMaxHeight: 40,
                columns: const [
                  DataColumn(label: Text('Month')),
                  DataColumn(label: Text('Revenue (USD)')),
                  DataColumn(label: Text('Revenue (INR)')),
                  DataColumn(label: Text('Seller Share (USD)')),
                  DataColumn(label: Text('Seller Share (INR)')),
                ],
                rows: [
                  for (final m in monthly)
                    DataRow(cells: [
                      DataCell(Text('${m['month']}', style: const TextStyle(fontWeight: FontWeight.bold))),
                      DataCell(Text(_usd(m['revenue_usd']))),
                      DataCell(Text(_inr(m['revenue_inr']))),
                      DataCell(Text(_usd(m['share_usd']), style: const TextStyle(color: _emerald, fontWeight: FontWeight.bold))),
                      DataCell(Text(_inr(m['share_inr']))),
                    ]),
                ],
              ),
            ),
            const SizedBox(height: 12),
          ],
          Align(
            alignment: Alignment.centerLeft,
            child: Text(
              'Clients Joined by Seller (${clients.length})',
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
            ),
          ),
          const SizedBox(height: 6),
          if (clients.isEmpty)
            const Align(
              alignment: Alignment.centerLeft,
              child: Text('No clients joined yet.', style: TextStyle(fontSize: 12, color: Color(0xFF64748B))),
            )
          else
            for (final c in clients)
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: Icon(
                  c['status'] == 'ACTIVE' ? Icons.check_circle_outline : Icons.pause_circle_outline,
                  color: c['status'] == 'ACTIVE' ? _emerald : _amber,
                  size: 18,
                ),
                title: Text('${c['legal_name']} (${c['client_code']})', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                subtitle: Text('${c['contact_email'] ?? '—'} · ${c['contact_phone'] ?? '—'} · ${c['country'] ?? '—'}', style: const TextStyle(fontSize: 11.5)),
                trailing: Text(
                  '${c['status']}',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 11,
                    color: c['status'] == 'ACTIVE' ? _emerald : _amber,
                  ),
                ),
              ),
        ],
      ),
    );
  }

  Widget _buildLinkedDocumentsSection(List docs) {
    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: _border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.folder_shared_outlined, size: 16, color: _indigo),
              SizedBox(width: 6),
              Text(
                'Linked Verification Documents (Auto-deleted 30 days after verification)',
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: _navy),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (docs.isEmpty)
            const Text('No verification documents uploaded.', style: TextStyle(fontSize: 12, color: Color(0xFF64748B)))
          else
            ...docs.map((raw) {
              final doc = Map<String, dynamic>.from(raw as Map);
              final status = (doc['verification_status'] ?? 'PENDING').toString();
              final exp = (doc['expires_at'] ?? '').toString();
              final expText = exp.length >= 10 ? ' · Auto-deletes: ${exp.substring(0, 10)}' : '';
              final sizeKb = ((num.tryParse('${doc['file_size']}') ?? 0) / 1024).toStringAsFixed(1);
              return Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: _border),
                ),
                child: Row(
                  children: [
                    Icon(
                      (doc['mime_type'] ?? '').toString().contains('pdf') ? Icons.picture_as_pdf_rounded : Icons.image_rounded,
                      color: _indigo,
                      size: 18,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('${doc['file_name']} (${doc['document_type']})', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: _navy)),
                          Text('$sizeKb KB · $status$expText', style: const TextStyle(fontSize: 11, color: Color(0xFF64748B))),
                        ],
                      ),
                    ),
                    TextButton.icon(
                      onPressed: () => _viewAdminDocument(doc),
                      icon: const Icon(Icons.visibility_outlined, size: 15),
                      label: const Text('View'),
                    ),
                    IconButton(
                      onPressed: () => _deleteAdminDocument(doc['id'].toString()),
                      icon: const Icon(Icons.delete_outline_rounded, color: Colors.red, size: 17),
                      tooltip: 'Delete Document',
                    ),
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }
}
