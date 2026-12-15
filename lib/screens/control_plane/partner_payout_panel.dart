import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/api_client.dart';

class PartnerPayoutPanel extends StatefulWidget {
  const PartnerPayoutPanel(
      {super.key, this.owner = false, this.historyOnly = false});

  final bool owner;
  final bool historyOnly;

  @override
  State<PartnerPayoutPanel> createState() => _PartnerPayoutPanelState();
}

class _PartnerPayoutPanelState extends State<PartnerPayoutPanel> {
  static const _base = '/api/v1/control-plane/partner-onboarding';
  static const _accent = Color(0xFF0284C7);

  late Future<dynamic> _data = _load();
  bool _busy = false;

  Future<dynamic> _load() => ApiClient.get(
      '$_base/${widget.owner ? 'payout-admin' : 'payout-profile'}');

  Future<void> _refresh() async {
    final next = _load();
    if (mounted) {
      setState(() {
        _data = next;
      });
    }
    await next;
  }

  Future<void> _save(String path, Map<String, dynamic> body) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await ApiClient.post('$_base/$path', body);
      if (!mounted) return;
      await _refresh();
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Saved')));
    } catch (error) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitBank([dynamic existingAccount]) async {
    final form = GlobalKey<FormState>();
    final values = <String, String>{};
    if (existingAccount != null && existingAccount['id'] != null) {
      setState(() => _busy = true);
      try {
        final res = await ApiClient.get('$_base/payout-profile/${existingAccount['id']}');
        final d = res?['data'] as Map<String, dynamic>? ?? {};
        values['holder'] = (d['holder'] ?? '').toString().trim();
        values['bank'] = (d['bank'] ?? existingAccount['bank_name'] ?? '').toString().trim();
        values['account'] = (d['account'] ?? '').toString().trim();
        values['routing'] = (d['routing'] ?? '').toString().trim();
        values['address'] = (d['address'] ?? '').toString().trim();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.toString())),
          );
        }
        if (mounted) setState(() => _busy = false);
        return;
      } finally {
        if (mounted) setState(() => _busy = false);
      }
    }
    if (!mounted) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        icon: const Icon(Icons.account_balance_outlined, color: _accent),
        title: Text(existingAccount != null ? 'Update payout bank account' : 'Link a payout bank account'),
        content: SizedBox(
          width: 420,
          child: Form(
            key: form,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _field(values, 'holder', 'Account holder *'),
                  _field(values, 'bank', 'Bank name *'),
                  _field(values, 'account', 'Account number or IBAN *'),
                  _field(values, 'routing', 'Routing code, IFSC or SWIFT *'),
                  _field(values, 'address', 'Bank / Beneficiary Address *', maxLines: 2),
                ],
              ),
            ),
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(dialog),
              child: const Text('Cancel')),
          FilledButton(
              onPressed: () {
                if (form.currentState!.validate()) Navigator.pop(dialog, true);
              },
              child: const Text('Submit for approval')),
        ],
      ),
    );
    if (mounted && confirmed == true) await _save('payout-profile', values);
  }

  Widget _field(Map<String, String> values, String key, String label, {int maxLines = 1}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: TextFormField(
        initialValue: values[key] ?? '',
        maxLines: maxLines,
        decoration: InputDecoration(
            labelText: label, border: const OutlineInputBorder()),
        onChanged: (value) => values[key] = value.trim(),
        validator: (value) =>
            (value?.trim().isEmpty ?? true) ? 'Required' : null,
      ),
    );
  }

  Future<void> _reviewBank(dynamic bank) async {
    final id = bank['id'];
    try {
      final result = await ApiClient.get('$_base/payout-admin/bank/$id');
      if (!mounted) return;
      final info = result['data'];
      final status = (bank['status'] ?? 'PENDING').toString().toUpperCase();
      final statusColor = status == 'APPROVED'
          ? const Color(0xFF059669)
          : (status == 'DECLINED' ? Colors.red : const Color(0xFFD97706));
      final rows = <MapEntry<String, String>>[
        MapEntry('Account Holder', (info['holder'] ?? '—').toString()),
        MapEntry('Bank Name', (bank['bank_name'] ?? '—').toString()),
        MapEntry('Account / IBAN', (info['account'] ?? '—').toString()),
        MapEntry('Routing / IFSC / SWIFT', (info['routing'] ?? '—').toString()),
        MapEntry('Bank / Beneficiary Address', (info['address'] ?? '—').toString()),
      ];
      final decision = await showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          titlePadding: const EdgeInsets.fromLTRB(24, 20, 24, 12),
          contentPadding: const EdgeInsets.fromLTRB(24, 0, 24, 16),
          actionsPadding: const EdgeInsets.fromLTRB(24, 0, 24, 18),
          title: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFEEF2FF),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(Icons.account_balance_rounded, color: Color(0xFF4F46E5), size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      bank['bank_name'].toString(),
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
                    ),
                    const Text(
                      'Partner Payout Bank Verification',
                      style: TextStyle(fontSize: 12, color: Color(0xFF64748B), fontWeight: FontWeight.w500),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: statusColor.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: statusColor.withValues(alpha: 0.4)),
                ),
                child: Text(status, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: statusColor)),
              ),
            ],
          ),
          content: SizedBox(
            width: 520,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Container(
                decoration: BoxDecoration(
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: DataTable(
                  headingRowHeight: 38,
                  dataRowMinHeight: 42,
                  dataRowMaxHeight: 68,
                  headingRowColor: WidgetStateProperty.all(const Color(0xFFF1F5F9)),
                  dividerThickness: 0.8,
                  columns: const [
                    DataColumn(
                      label: Text('Field', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: Color(0xFF475569))),
                    ),
                    DataColumn(
                      label: Text('Details', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: Color(0xFF475569))),
                    ),
                  ],
                  rows: [
                    for (var i = 0; i < rows.length; i++)
                      DataRow(
                        color: WidgetStateProperty.all(
                          i.isEven ? const Color(0xFFF8FAFC) : Colors.white,
                        ),
                        cells: [
                          DataCell(
                            Text(
                              rows[i].key,
                              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Color(0xFF64748B)),
                            ),
                          ),
                          DataCell(
                            SelectableText(
                              rows[i].value,
                              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(dialog),
                child: const Text('Close')),
            if (bank['status'] == 'PENDING') ...[
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(foregroundColor: Colors.red, side: const BorderSide(color: Colors.red)),
                onPressed: () => Navigator.pop(dialog, false),
                icon: const Icon(Icons.close_rounded, size: 16),
                label: const Text('Decline'),
              ),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: const Color(0xFF059669)),
                onPressed: () => Navigator.pop(dialog, true),
                icon: const Icon(Icons.check_circle_outline_rounded, size: 16),
                label: const Text('Approve Account'),
              ),
            ],
          ],
        ),
      );
      if (mounted && decision != null)
        await _save('payout-admin/bank/$id', {'approved': decision});
    } catch (error) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error.toString())));
    }
  }

  Future<void> _recordPayment(dynamic invoice, dynamic bank) async {
    final form = GlobalKey<FormState>();
    final fields = <String, String>{};
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        icon: const Icon(Icons.payments_outlined, color: _accent),
        title: const Text('Record seller payment'),
        content: SizedBox(
          width: 460,
          child: Form(
            key: form,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                    "${invoice['legal_name']} · ${invoice['client_code']} · ${invoice['billing_month']}"),
                Text(
                    "Seller payout · ${invoice['currency']} ${invoice['share']}"),
                Text(
                    "Approved account · ${bank['bank_name']} •••• ${bank['account_last_four']}"),
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Text(
                      'Enter the bank reference after completing the transfer.'),
                ),
                _field(fields, 'reference', 'Bank transfer reference'),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(dialog),
              child: const Text('Cancel')),
          FilledButton(
              onPressed: () {
                if (form.currentState!.validate()) Navigator.pop(dialog, true);
              },
              child: const Text('Mark as paid')),
        ],
      ),
    );
    if (mounted && confirmed == true) {
      await _save("payout-admin/pay/${invoice['id']}", {
        'bankId': bank['id'],
        'amount': invoice['share'].toString(),
        'currency': invoice['currency'],
        'reference': fields['reference'],
      });
    }
  }

  Widget _history(List<dynamic> history) {
    if (history.isEmpty) return const Text('No seller payments recorded.');
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        headingRowColor: const WidgetStatePropertyAll(Color(0xFFE0F2FE)),
        columns: [
          if (widget.owner) const DataColumn(label: Text('Seller')),
          for (final label in [
            'Client code',
            'Billing month',
            'Revenue before tax',
            'Payout',
            'Paid date',
            'Transfer reference'
          ])
            DataColumn(label: Text(label)),
        ],
        rows: [
          for (final item in history)
            DataRow(cells: [
              if (widget.owner) DataCell(Text(item['company_name'].toString())),
              DataCell(Text(item['client_code'].toString())),
              DataCell(Text(item['billing_month'].toString())),
              DataCell(Text("${item['currency']} ${item['pre_tax_revenue']}")),
              DataCell(Text("${item['currency']} ${item['amount']}")),
              DataCell(Text(item['paid_at'].toString().split('T').first)),
              DataCell(SelectableText(item['transfer_reference'].toString())),
            ]),
        ],
      ),
    );
  }

  Widget _profile(
      dynamic seller, List<dynamic> accounts, List<dynamic> invoices) {
    final bank = accounts.where((a) => a['status'] == 'APPROVED').firstOrNull;
    final totals = <String, double>{};
    final outstanding = <String, double>{};
    for (final invoice in invoices) {
      final currency = invoice['currency'].toString();
      final paid = invoice['client_status'] == 'PAID';
      final group = paid ? totals : outstanding;
      group[currency] = (group[currency] ?? 0) +
          (double.tryParse(invoice['subtotal'].toString()) ?? 0);
    }
    String format(Map<String, double> amounts) => amounts.isEmpty
        ? 'None'
        : amounts.entries
            .map((entry) => '${entry.key} ${entry.value.toStringAsFixed(2)}')
            .join(' · ');
    final code = (seller['reseller_code'] ?? '').toString().trim();
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const CircleAvatar(
                backgroundColor: Color(0xFFEEF2FF),
                child: Icon(Icons.person_outline, color: Color(0xFF4F46E5)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          seller['company_name'].toString(),
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Color(0xFF0F172A)),
                        ),
                        if (code.isNotEmpty)
                          InkWell(
                            borderRadius: BorderRadius.circular(8),
                            onTap: () {
                              Clipboard.setData(ClipboardData(text: code));
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('Copied Partner Code: $code')),
                              );
                            },
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: const Color(0xFFEEF2FF),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: const Color(0xFFC7D2FE)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(code, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: Color(0xFF3730A3))),
                                  const SizedBox(width: 4),
                                  const Icon(Icons.copy_rounded, size: 12, color: Color(0xFF4F46E5)),
                                ],
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Text(
                      "${seller['email']} · ${seller['active_clients']} active clients · ${seller['commission_rate']}% share",
                      style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Paid client revenue awaiting settlement: ${format(totals)}',
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5, color: Color(0xFF0F172A)),
                ),
                const SizedBox(height: 2),
                Text(
                  'Unpaid client invoices before tax: ${format(outstanding)}',
                  style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                ),
              ],
            ),
          ),
          for (final account in accounts)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.account_balance_outlined, color: Color(0xFF4F46E5)),
              title: Text("${account['bank_name']} •••• ${account['account_last_four']}", style: const TextStyle(fontWeight: FontWeight.w600)),
              trailing: OutlinedButton(
                onPressed: _busy ? null : () => _reviewBank(account),
                child: Text(account['status'] == 'PENDING' ? 'Review account' : 'View linked account'),
              ),
            ),
          for (final invoice in invoices)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text("${invoice['legal_name']} · ${invoice['client_code']}", style: const TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text("${invoice['billing_month']} · ${invoice['invoice_number']} · Pre-tax ${invoice['currency']} ${invoice['subtotal']}"),
              trailing: invoice['client_status'] == 'PAID' &&
                      bank != null &&
                      (double.tryParse(invoice['share'].toString()) ?? 0) > 0
                  ? FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: const Color(0xFF059669)),
                      onPressed: _busy ? null : () => _recordPayment(invoice, bank),
                      child: const Text('Record payout'),
                    )
                  : Chip(
                      label: Text(invoice['client_status'] == 'PAID'
                          ? (bank == null ? 'Bank approval required' : 'No commission due')
                          : 'Client unpaid'),
                    ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        ListTile(
          title: Text(
              widget.historyOnly ? 'Seller payment history' : 'Seller payouts'),
          trailing: IconButton(
              onPressed: _busy ? null : _refresh,
              icon: const Icon(Icons.refresh),
              tooltip: 'Refresh'),
        ),
        if (_busy) const LinearProgressIndicator(),
        Expanded(
          child: FutureBuilder<dynamic>(
            future: _data,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done) {
                return const Center(child: CircularProgressIndicator());
              }
              if (snapshot.hasError)
                return Center(child: Text(snapshot.error.toString()));
              final data = snapshot.data['data'];
              final accounts = data['accounts'] as List<dynamic>;
              return ListView(
                padding: const EdgeInsets.all(12),
                children: [
                  if (widget.historyOnly || !widget.owner) ...[
                    if (!widget.owner) ...[
                      Align(
                        alignment: Alignment.centerLeft,
                        child: FilledButton.icon(
                          onPressed: _busy ? null : _submitBank,
                          icon: const Icon(Icons.account_balance_outlined),
                          label: const Text('Add or update bank account'),
                        ),
                      ),
                      if (accounts.isEmpty)
                        Container(
                          margin: const EdgeInsets.only(top: 10),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFFE2E8F0)),
                          ),
                          child: const Text(
                            'No payout bank account linked yet. Click "Add or update bank account" to submit your bank details for Console approval.',
                            style: TextStyle(color: Color(0xFF64748B), fontSize: 13),
                          ),
                        ),
                      for (final account in accounts) ...[
                        Container(
                          margin: const EdgeInsets.only(top: 10),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFFE2E8F0)),
                          ),
                          child: Material(
                            color: Colors.transparent,
                            child: ListTile(
                              leading: const Icon(Icons.account_balance_outlined, color: Color(0xFF4F46E5)),
                              title: Text("${account['bank_name']} •••• ${account['account_last_four']}", style: const TextStyle(fontWeight: FontWeight.w700)),
                              subtitle: Text(
                                'Submitted: ${(account['submitted_at'] ?? '').toString().split('T').first}',
                                style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                              ),
                              trailing: Wrap(
                                spacing: 8,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Chip(
                                    backgroundColor: account['status'] == 'APPROVED'
                                        ? const Color(0xFFECFDF5)
                                        : (account['status'] == 'DECLINED'
                                            ? const Color(0xFFFEF2F2)
                                            : const Color(0xFFFFFBEB)),
                                    label: Text(
                                      account['status'].toString(),
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w700,
                                        color: account['status'] == 'APPROVED'
                                            ? const Color(0xFF059669)
                                            : (account['status'] == 'DECLINED'
                                                ? Colors.red
                                                : const Color(0xFFD97706)),
                                      ),
                                    ),
                                  ),
                                  OutlinedButton.icon(
                                    onPressed: _busy ? null : () => _submitBank(account),
                                    icon: const Icon(Icons.edit_outlined, size: 15),
                                    label: const Text('Edit'),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(height: 16),
                      const Text(
                        'Pending Payouts (Awaiting Console Review)',
                        style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5, color: Color(0xFF0F172A)),
                      ),
                      const SizedBox(height: 6),
                      if ((data['pending_payouts'] as List? ?? []).isEmpty)
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFFE2E8F0)),
                          ),
                          child: const Text(
                            'No pending payouts awaiting Console review.',
                            style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                          ),
                        )
                      else
                        for (final p in (data['pending_payouts'] as List))
                          Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFFBEB),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: const Color(0xFFFDE68A)),
                            ),
                            child: Material(
                              color: Colors.transparent,
                              child: ListTile(
                                leading: const Icon(Icons.hourglass_top_rounded, color: Color(0xFFD97706)),
                                title: Text("${p['legal_name']} (${p['client_code']})", style: const TextStyle(fontWeight: FontWeight.w700)),
                                subtitle: Text("${p['billing_month']} · ${p['invoice_number']} · Pre-tax ${p['currency']} ${p['pre_tax_revenue']}"),
                                trailing: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      "${p['currency']} ${p['share_amount']}",
                                      style: const TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF92400E)),
                                    ),
                                    const Text(
                                      'Pending Console Review',
                                      style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFFB45309)),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                      const SizedBox(height: 16),
                      const Text(
                        'Completed Payouts from Famalth',
                        style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5, color: Color(0xFF0F172A)),
                      ),
                      const SizedBox(height: 6),
                    ],
                    _history(data['history'] as List<dynamic>),
                  ] else ...[
                    if ((data['profiles'] as List).isEmpty)
                      const Text('No approved sellers.'),
                    for (final seller in data['profiles'])
                      _profile(
                        seller,
                        accounts
                            .where(
                                (entry) => entry['reseller_id'] == seller['id'])
                            .toList(),
                        (data['due'] as List)
                            .where(
                                (entry) => entry['reseller_id'] == seller['id'])
                            .toList(),
                      ),
                  ],
                ],
              );
            },
          ),
        ),
      ],
    );
  }
}
