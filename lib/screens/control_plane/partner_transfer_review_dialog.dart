import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';

class PartnerTransferReviewPanel extends StatefulWidget {
  final VoidCallback onRefresh;
  const PartnerTransferReviewPanel(
      {required this.onRefresh, super.key, required this.onApproved});
  final VoidCallback onApproved;

  @override
  State<PartnerTransferReviewPanel> createState() =>
      _PartnerTransferReviewPanelState();
}

class _PartnerTransferReviewPanelState
    extends State<PartnerTransferReviewPanel> {
  static const _path = '/api/v1/control-plane/partner-claims/transfers';
  late Future<dynamic> _data = _loadRequests();
  bool _busy = false;
  String? _error;

  Future<dynamic> _loadRequests() async {
    final result = await ApiClient.get(_path);
    if (mounted) widget.onRefresh();
    return result;
  }

  Future<void> _review(dynamic ticket, bool approved) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ApiClient.post(
          '$_path/${ticket['id']}/review', {'approved': approved});
      if (mounted && approved) widget.onApproved();
      if (mounted) setState(() => _data = _loadRequests());
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text("Partner Transfer Tickets"),
          trailing: IconButton(
            tooltip: 'Refresh',
            onPressed:
                _busy ? null : () => setState(() => _data = _loadRequests()),
            icon: const Icon(Icons.refresh),
          ),
        ),
        Expanded(
          child: FutureBuilder<dynamic>(
            future: _data,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done || _busy)
                return const Align(
                    alignment: Alignment.topCenter,
                    child: LinearProgressIndicator());
              if (snapshot.hasError) return Text(snapshot.error.toString());
              final tickets = snapshot.data['data'] as List<dynamic>;
              return SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_error != null) Text(_error!),
                    if (tickets.isEmpty)
                      const Text('No pending transfer tickets.'),
                    for (final ticket in tickets)
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(ticket['legal_name'].toString(),
                                  style:
                                      Theme.of(context).textTheme.titleMedium),
                              Text(
                                  "From ${ticket['current_partner']} to ${ticket['requested_partner']}"),
                              Text(ticket['reason'].toString()),
                              Wrap(
                                spacing: 8,
                                children: [
                                  FilledButton(
                                      onPressed: () => _review(ticket, true),
                                      child: const Text('Approve Transfer')),
                                  TextButton(
                                      onPressed: () => _review(ticket, false),
                                      child: const Text('Decline')),
                                ],
                              ),
                            ],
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
    );
  }
}
