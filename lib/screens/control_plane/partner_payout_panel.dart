import 'package:flutter/material.dart';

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

  void _refresh() => setState(() => _data = _load());

  Future<void> _save(String path, Map<String, dynamic> body) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await ApiClient.post('$_base/$path', body);
      if (!mounted) return;
      _refresh();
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

  Future<void> _submitBank() async {
    final form = GlobalKey<FormState>();
    final values = <String, String>{};
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        icon: const Icon(Icons.account_balance_outlined, color: _accent),
        title: const Text('Link a payout bank account'),
        content: SizedBox(
          width: 420,
          child: Form(
            key: form,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _field(values, 'holder', 'Account holder'),
                  _field(values, 'bank', 'Bank name'),
                  _field(values, 'account', 'Account number or IBAN'),
                  _field(values, 'routing', 'Routing code, IFSC or SWIFT'),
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

  Widget _field(Map<String, String> values, String key, String label) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: TextFormField(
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
      final decision = await showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          icon: const Icon(Icons.account_balance_outlined, color: _accent),
          title: Text(bank['bank_name'].toString()),
          content: SelectableText(
            "Account holder · ${info['holder']}\nAccount · ${info['account']}\nRouting · ${info['routing']}",
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(dialog),
                child: const Text('Close')),
            if (bank['status'] == 'PENDING') ...[
              TextButton(
                  onPressed: () => Navigator.pop(dialog, false),
                  child: const Text('Decline')),
              FilledButton(
                  onPressed: () => Navigator.pop(dialog, true),
                  child: const Text('Approve account')),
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
    return Card(
      color: const Color(0xFFF8FAFC),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            ListTile(
              leading: const CircleAvatar(
                backgroundColor: Color(0xFFE0F2FE),
                child: Icon(Icons.person_outline, color: _accent),
              ),
              title: Text(seller['company_name'].toString(),
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Text(
                  "${seller['email']} · ${seller['active_clients']} active clients · ${seller['commission_rate']}% share"),
            ),
            ListTile(
              title: Text(
                  'Paid client revenue awaiting settlement · ${format(totals)}'),
              subtitle: Text(
                  'Unpaid client invoices before tax · ${format(outstanding)}'),
            ),
            for (final account in accounts)
              ListTile(
                leading: const Icon(Icons.account_balance_outlined),
                title: Text(
                    "${account['bank_name']} •••• ${account['account_last_four']}"),
                trailing: OutlinedButton(
                  onPressed: _busy ? null : () => _reviewBank(account),
                  child: Text(account['status'] == 'PENDING'
                      ? 'Review account'
                      : 'View linked account'),
                ),
              ),
            for (final invoice in invoices)
              ListTile(
                title: Text(
                    "${invoice['legal_name']} · ${invoice['client_code']}"),
                subtitle: Text(
                    "${invoice['billing_month']} · ${invoice['invoice_number']} · Pre-tax ${invoice['currency']} ${invoice['subtotal']}"),
                trailing: invoice['client_status'] == 'PAID' &&
                        bank != null &&
                        (double.tryParse(invoice['share'].toString()) ?? 0) > 0
                    ? FilledButton(
                        onPressed:
                            _busy ? null : () => _recordPayment(invoice, bank),
                        child: const Text('Record payout'),
                      )
                    : Chip(
                        label: Text(invoice['client_status'] == 'PAID'
                            ? (bank == null
                                ? 'Bank approval required'
                                : 'No commission due')
                            : 'Client unpaid')),
              ),
          ],
        ),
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
                      for (final account in accounts)
                        Card(
                            child: ListTile(
                          title: Text(
                              "${account['bank_name']} •••• ${account['account_last_four']}"),
                          trailing:
                              Chip(label: Text(account['status'].toString())),
                        )),
                      const ListTile(title: Text('Payments from Famalth')),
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
