import 'package:flutter/material.dart';

import '../core/api/api_client.dart';

class ClientPartnerDialog extends StatefulWidget {
  const ClientPartnerDialog({super.key});

  @override
  State<ClientPartnerDialog> createState() => _ClientPartnerDialogState();
}

class _ClientPartnerDialogState extends State<ClientPartnerDialog> {
  static const _path = '/api/v1/public/client-partner';
  final _code = TextEditingController();
  final _reason = TextEditingController();
  late Future<dynamic> _data = ApiClient.get(_path);
  bool _busy = false;
  bool _showTransfer = false;
  String? _message;

  @override
  void dispose() {
    _code.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _send(
      String route, Map<String, dynamic> body, String message) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await ApiClient.post('$_path$route', body);
      if (!mounted) return;
      setState(() {
        _message = message;
        _showTransfer = false;
        _data = ApiClient.get(_path);
      });
    } catch (error) {
      if (mounted) setState(() => _message = error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Famalth Partner Requests'),
      content: SizedBox(
        width: 560,
        child: FutureBuilder<dynamic>(
          future: _data,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done || _busy) {
              return const LinearProgressIndicator();
            }
            if (snapshot.hasError) return Text(snapshot.error.toString());
            final data = snapshot.data['data'];
            final claims = data['claims'] as List<dynamic>;
            final transfer = data['transfer'];
            return SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (_message != null) Text(_message!),
                  if (claims.isEmpty)
                    const Text('No partner consent requests are pending.'),
                  for (final claim in claims)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                                '${claim['reseller_name']} requests to be your official Famalth Partner & Support Provider. Did they onboard or assist you?'),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              children: [
                                FilledButton(
                                  onPressed: () => _send(
                                      '/claims/${claim['id']}',
                                      {'confirmed': true},
                                      'Partner confirmed. The claim is waiting for software owner approval.'),
                                  child: const Text('Yes, Confirm Partner'),
                                ),
                                OutlinedButton(
                                  onPressed: () => _send(
                                      '/claims/${claim['id']}',
                                      {'confirmed': false},
                                      'Partner request declined.'),
                                  child: const Text("No, I Don't Know Them"),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  if (data['assigned'] == true) ...[
                    const Divider(),
                    if (transfer != null)
                      Text('Latest transfer ticket · ${transfer['status']}'),
                    if (transfer?['status'] != 'PENDING' && !_showTransfer)
                      OutlinedButton(
                        onPressed: () => setState(() => _showTransfer = true),
                        child: const Text('Change Partner'),
                      ),
                    if (_showTransfer) ...[
                      TextField(
                          controller: _code,
                          decoration: const InputDecoration(
                              labelText: 'New partner referral code'),
                          maxLength: 50),
                      TextField(
                          controller: _reason,
                          decoration: const InputDecoration(
                              labelText: 'Reason for transfer'),
                          maxLength: 1000,
                          maxLines: 2),
                      FilledButton(
                        onPressed: () => _send(
                            '/transfer',
                            {
                              'referralCode': _code.text.trim(),
                              'reason': _reason.text.trim()
                            },
                            'Transfer ticket submitted for software owner review.'),
                        child: const Text('Submit Transfer Ticket'),
                      ),
                    ],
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
