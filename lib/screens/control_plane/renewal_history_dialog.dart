import 'package:flutter/material.dart';
import 'package:printing/printing.dart';

import '../../core/api/api_client.dart';

class RenewalHistoryDialog extends StatefulWidget {
  const RenewalHistoryDialog({
    super.key,
    required this.tenantId,
    required this.tenantName,
  });

  final String tenantId;
  final String tenantName;

  @override
  State<RenewalHistoryDialog> createState() => _RenewalHistoryDialogState();
}

class _RenewalHistoryDialogState extends State<RenewalHistoryDialog> {
  late Future<dynamic> _history;
  bool _printing = false;
  String? _printError;

  String get _path =>
      '/api/v1/control-plane/tenants/${widget.tenantId}/renewals';

  @override
  void initState() {
    super.initState();
    _history = ApiClient.get(_path);
  }

  String _timestamp(BuildContext context, dynamic value) {
    final date = DateTime.tryParse(value?.toString() ?? '')?.toLocal();
    if (date == null) return 'Date unavailable';
    final labels = MaterialLocalizations.of(context);
    return '${labels.formatMediumDate(date)} at '
        '${labels.formatTimeOfDay(TimeOfDay.fromDateTime(date))}';
  }

  Future<void> _reprint(dynamic invoice) async {
    setState(() {
      _printing = true;
      _printError = null;
    });
    try {
      final bytes =
          await ApiClient.getPdf('$_path/invoices/${invoice['id']}/pdf');
      if (!mounted) return;
      await Printing.layoutPdf(
        name: invoice['invoice_number'].toString(),
        onLayout: (_) async => bytes,
      );
    } catch (_) {
      if (mounted) {
        setState(() => _printError = 'Could not open the bill for printing.');
      }
    } finally {
      if (mounted) setState(() => _printing = false);
    }
  }

  Widget _printButton(dynamic invoice) => TextButton.icon(
        onPressed: _printing ? null : () => _reprint(invoice),
        icon: const Icon(Icons.print_outlined),
        label: const Text('Reprint Bill'),
      );

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('Renewal History · ${widget.tenantName}'),
      content: SizedBox(
        width: 700,
        child: FutureBuilder<dynamic>(
          future: _history,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return const LinearProgressIndicator();
            }
            if (snapshot.hasError) {
              return TextButton.icon(
                onPressed: () =>
                    setState(() => _history = ApiClient.get(_path)),
                icon: const Icon(Icons.refresh),
                label: const Text('Could not load history. Retry'),
              );
            }
            final data = snapshot.data['data'];
            final renewals = data['renewals'] as List<dynamic>;
            final bills = data['invoices'] as List<dynamic>;
            final invoices = {for (final bill in bills) bill['id']: bill};
            final linked =
                renewals.map((renewal) => renewal['invoice_id']).toSet();
            final otherBills =
                bills.where((bill) => !linked.contains(bill['id']));
            return SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_printing) const LinearProgressIndicator(),
                  if (_printError != null) Text(_printError!),
                  if (renewals.isEmpty)
                    const Text('No recorded license renewals.'),
                  for (final renewal in renewals)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text('${renewal['days_added']} days added'),
                      subtitle: Text([
                        _timestamp(context, renewal['renewed_at']),
                        'Expiry moved from ${renewal['previous_expiry']} to ${renewal['renewed_until']}',
                        if (invoices.containsKey(renewal['invoice_id']))
                          invoices[renewal['invoice_id']]['invoice_number']
                              .toString(),
                      ].join('\n')),
                      trailing: invoices.containsKey(renewal['invoice_id'])
                          ? _printButton(invoices[renewal['invoice_id']])
                          : null,
                    ),
                  if (otherBills.isNotEmpty) ...[
                    const Divider(),
                    Text('Other Bills',
                        style: Theme.of(context).textTheme.titleMedium),
                    for (final bill in otherBills)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(bill['invoice_number'].toString()),
                        subtitle: Text([
                          if (bill['paid_at'] != null)
                            'Paid ${_timestamp(context, bill['paid_at'])}'
                          else if (bill['created_at'] != null)
                            'Issued ${_timestamp(context, bill['created_at'])}',
                          '${bill['billing_period_start']} to ${bill['billing_period_end']}',
                          bill['status'].toString(),
                        ].join(' · ')),
                        trailing: _printButton(bill),
                      ),
                  ],
                ],
              ),
            );
          },
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close')),
      ],
    );
  }
}
