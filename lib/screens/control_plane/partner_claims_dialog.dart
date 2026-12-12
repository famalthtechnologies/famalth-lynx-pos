import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';

class PartnerClaimsDialog extends StatefulWidget {
  const PartnerClaimsDialog({super.key, required this.isReseller});

  final bool isReseller;

  @override
  State<PartnerClaimsDialog> createState() => _PartnerClaimsDialogState();
}

class _PartnerClaimsDialogState extends State<PartnerClaimsDialog> {
  static const _path = '/api/v1/control-plane/partner-claims';
  String _query = '';
  String? _feedback;
  String? _referralCode;
  bool _busy = false;
  List<dynamic> _claims = [];
  List<dynamic> _matches = [];

  @override
  void initState() {
    super.initState();
    _run(() async {
      await _loadClaims();
      if (!widget.isReseller || !mounted) return;
      final result = await ApiClient.get('$_path/referral-code');
      if (mounted)
        setState(() => _referralCode = result['data']['code'] as String?);
    });
  }

  Future<void> _run(Future<void> Function() action) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _feedback = null;
    });
    try {
      await action();
    } catch (error) {
      if (mounted) setState(() => _feedback = error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadClaims() async {
    final result = await ApiClient.get(_path);
    if (mounted) setState(() => _claims = result['data'] as List<dynamic>);
  }

  Future<void> _search() async {
    final query = _query.trim();
    if (query.length < 3) {
      setState(() => _feedback = 'Enter at least 3 characters to search.');
      return;
    }
    await _run(() async {
      setState(() => _matches = []);
      final result = await ApiClient.get(
        '$_path/directory?q=${Uri.encodeQueryComponent(query)}',
      );
      if (!mounted) return;
      setState(() {
        _matches = result['data'] as List<dynamic>;
        if (_matches.isEmpty) _feedback = 'No matching properties.';
      });
    });
  }

  Future<void> _request(dynamic property) async {
    var note = '';
    final submit = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Request claim for ${property['property_name']}'),
        content: TextField(
          decoration: const InputDecoration(
              labelText: 'Note for main admin (optional)'),
          maxLength: 2000,
          maxLines: 3,
          onChanged: (value) => note = value,
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel')),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Send consent request'),
          ),
        ],
      ),
    );
    if (!mounted || submit != true) return;
    await _run(() async {
      await ApiClient.post(_path, {'tenantId': property['id'], 'note': note});
      if (!mounted) return;
      setState(() {
        _matches =
            _matches.where((item) => item['id'] != property['id']).toList();
        _feedback = 'Consent request sent to the registered email.';
      });
      await _loadClaims();
    });
  }

  Future<void> _approve(dynamic claim) => _run(() async {
        await ApiClient.post('$_path/${claim['id']}/approve', {});
        if (mounted) setState(() => _feedback = 'Partner approved.');
        await _loadClaims();
      });

  Future<void> _recordCall(dynamic claim) async {
    var detail = '';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Registered owner verification'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Call ${claim['callback_phone']} and ask the business owner '
              'whether they authorize ${claim['reseller_name']} as their partner.',
            ),
            TextField(
              decoration: const InputDecoration(labelText: 'Call notes'),
              maxLength: 2000,
              maxLines: 3,
              onChanged: (value) => detail = value.trim(),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel')),
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Reject claim'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Owner confirmed'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed == null) return;
    if (detail.isEmpty) {
      setState(() => _feedback = 'Enter call notes to record the result.');
      return;
    }
    await _run(() async {
      await ApiClient.post('$_path/${claim['id']}/admin-call', {
        'confirmed': confirmed,
        'detail': detail,
      });
      await _loadClaims();
    });
  }

  Widget? _claimAction(dynamic claim) {
    if (widget.isReseller) return null;
    if (claim['status'] == 'CLIENT_VERIFIED') {
      return FilledButton(
        onPressed: _busy ? null : () => _approve(claim),
        child: const Text('Approve'),
      );
    }
    if (claim['manual_followup'] == true && claim['callback_phone'] != null) {
      return OutlinedButton(
        onPressed: _busy ? null : () => _recordCall(claim),
        child: const Text('Record call'),
      );
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(
          widget.isReseller ? 'Client Directory & Claims' : 'Partner Claims'),
      content: SizedBox(
        width: 640,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (widget.isReseller) ...[
                if (_referralCode != null)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Partner referral code'),
                    subtitle: SelectableText(_referralCode!),
                  ),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        enabled: !_busy,
                        decoration: const InputDecoration(
                            labelText: 'Business name, city, or phone'),
                        textInputAction: TextInputAction.search,
                        onChanged: (value) => _query = value,
                        onSubmitted: (_) => _search(),
                      ),
                    ),
                    TextButton(
                        onPressed: _busy ? null : _search,
                        child: const Text('Search')),
                  ],
                ),
                for (final property in _matches)
                  ListTile(
                    title: Text(property['property_name'].toString()),
                    subtitle: Text([
                      if (property['city'] != null) property['city'],
                      property['status'],
                      property['claimed'] == true ? 'Claimed' : 'Unclaimed',
                    ].join(' · ')),
                    trailing: property['can_claim'] == true
                        ? TextButton(
                            onPressed: _busy ? null : () => _request(property),
                            child: const Text('Request Claim'),
                          )
                        : null,
                  ),
              ],
              if (_busy) const LinearProgressIndicator(),
              if (_feedback != null) Text(_feedback!),
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(widget.isReseller ? 'My Claims' : 'Pending Claims'),
                trailing: IconButton(
                  tooltip: 'Refresh claims',
                  onPressed: _busy ? null : () => _run(_loadClaims),
                  icon: const Icon(Icons.refresh),
                ),
              ),
              if (_claims.isEmpty && !_busy)
                const Text('No claims to display.'),
              for (final claim in _claims)
                ListTile(
                  title: Text(claim['property_name'].toString()),
                  subtitle: Text([
                    if (claim['reseller_name'] != null) claim['reseller_name'],
                    claim['status'].toString().replaceAll('_', ' '),
                    if ((claim['note'] ?? '').toString().isNotEmpty)
                      claim['note'],
                  ].join('\n')),
                  trailing: _claimAction(claim),
                ),
            ],
          ),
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
