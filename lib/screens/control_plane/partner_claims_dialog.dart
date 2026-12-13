import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';
import '../../core/utils/file_download_helper.dart';

class PartnerClaimsDialog extends StatefulWidget {
  const PartnerClaimsDialog(
      {super.key, required this.isReseller, this.onApproved, this.onRefresh});
  final VoidCallback? onRefresh;
  final VoidCallback? onApproved;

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
    if (mounted) {
      setState(() => _claims = result['data'] as List<dynamic>);
      widget.onRefresh?.call();
    }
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
      final result = await ApiClient.post(
          _path, {'tenantId': property['id'], 'note': note});
      if (!mounted) return;
      setState(() {
        _matches =
            _matches.where((item) => item['id'] != property['id']).toList();
        final delivery = result['data'];
        final channels = [
          'Famalth Lynx Dashboard',
          if (delivery['emailSent'] == true) 'email',
        ];
        _feedback = 'Consent request available via ${channels.join(', ')}.';
      });
      await _loadClaims();
    });
  }

  Future<void> _approve(dynamic claim) => _run(() async {
        await ApiClient.post('$_path/${claim['id']}/approve', {});
        if (mounted) {
          widget.onApproved?.call();
          setState(() => _feedback = 'Partner approved.');
        }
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

  Future<void> _submitEmailCode(dynamic claim) async {
    var code = '';
    final submit = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Verify client email consent'),
        content: TextField(
          keyboardType: TextInputType.number,
          maxLength: 6,
          decoration: const InputDecoration(
              labelText: 'Code shared by the registered client owner'),
          onChanged: (value) => code = value.trim(),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel')),
          FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Verify Consent')),
        ],
      ),
    );
    if (!mounted || submit != true) return;
    await _run(() async {
      await ApiClient.post(
          '$_path/${claim['id']}/email-consent', {'code': code});
      await _loadClaims();
    });
  }

  Future<void> _uploadProof(dynamic claim) async {
    final type = await showDialog<String>(
      context: context,
      builder: (context) => SimpleDialog(
        title: const Text('Choose evidence type'),
        children: [
          SimpleDialogOption(
              onPressed: () => Navigator.pop(context, 'PAYMENT_PROOF'),
              child: const Text('Payment proof')),
          SimpleDialogOption(
              onPressed: () => Navigator.pop(context, 'SIGNED_ONBOARDING_SLIP'),
              child: const Text('Signed onboarding slip')),
        ],
      ),
    );
    if (!mounted || type == null) return;
    await _run(() async {
      final selected = await FilePicker.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg'],
        withData: true,
      );
      if (selected == null) return;
      final bytes = selected.files.single.bytes;
      if (bytes == null || bytes.isEmpty || bytes.length > 2 * 1024 * 1024) {
        throw Exception('Choose a PDF, PNG or JPEG file up to 2 MB.');
      }
      await ApiClient.post('$_path/${claim['id']}/proof', {
        'proofType': type,
        'content': base64Encode(bytes),
      });
      await _loadClaims();
    });
  }

  Future<void> _downloadProof(dynamic claim) => _run(() async {
        final response = await ApiClient.get('$_path/${claim['id']}/proof');
        final data = response['data'];
        final extension = switch (data['media_type']) {
          'image/png' => 'png',
          'image/jpeg' => 'jpg',
          _ => 'pdf',
        };
        await saveOrDownloadBinaryFile(
          filename: 'partner-claim-${claim['id']}.$extension',
          bytes: base64Decode(data['content'] as String),
        );
      });

  Widget? _claimAction(dynamic claim) {
    if (widget.isReseller) {
      if (claim['status'] != 'PENDING_CLIENT') return null;
      return PopupMenuButton<String>(
        enabled: !_busy,
        tooltip: 'Claim actions',
        onSelected: (action) {
          if (action == 'proof') {
            _uploadProof(claim);
          } else {
            _submitEmailCode(claim);
          }
        },
        itemBuilder: (_) => [
          if (claim['email_otp_available'] == true)
            const PopupMenuItem(
                value: 'email', child: Text('Enter email code')),
          PopupMenuItem(
              value: 'proof',
              child: Text(claim['has_proof'] == true
                  ? 'Replace proof'
                  : 'Upload proof')),
        ],
      );
    }
    if (claim['status'] == 'CLIENT_VERIFIED') {
      return FilledButton(
        onPressed: _busy ? null : () => _approve(claim),
        child: const Text('Approve'),
      );
    }
    if (claim['manual_followup'] == true &&
        (claim['callback_phone'] != null || claim['proof_type'] != null)) {
      return PopupMenuButton<String>(
        enabled: !_busy,
        tooltip: 'Manual follow-up',
        onSelected: (action) {
          if (action == 'proof') {
            _downloadProof(claim);
          } else {
            _recordCall(claim);
          }
        },
        itemBuilder: (_) => [
          if (claim['proof_type'] != null)
            const PopupMenuItem(
                value: 'proof', child: Text('Download review proof')),
          if (claim['callback_phone'] != null)
            const PopupMenuItem(
                value: 'call', child: Text('Record verification call')),
        ],
      );
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final content = SingleChildScrollView(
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
            if (_referralCode != null)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: () => showDialog<void>(
                    context: context,
                    builder: (_) => const PartnerClientInviteDialog(),
                  ),
                  icon: const Icon(Icons.person_add_alt_1_outlined),
                  label: const Text('Add New Client'),
                ),
              ),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    enabled: !_busy,
                    decoration: InputDecoration(
                      filled: true,
                      fillColor: Colors.white,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(10),
                        borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                      ),
                      prefixIcon: const Icon(Icons.search_rounded),
                      labelText: 'Business name, city, or phone',
                      isDense: true,
                    ),
                    textInputAction: TextInputAction.search,
                    onChanged: (value) => _query = value,
                    onSubmitted: (_) => _search(),
                  ),
                ),
                const SizedBox(width: 10),
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: const Color(0xFF4F46E5)),
                  onPressed: _busy ? null : _search,
                  icon: const Icon(Icons.search, size: 16),
                  label: const Text('Search'),
                ),
              ],
            ),
            const SizedBox(height: 10),
            for (final property in _matches)
              Container(
                margin: const EdgeInsets.only(bottom: 8),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: ListTile(
                  leading: const CircleAvatar(
                    backgroundColor: Color(0xFFEEF2FF),
                    child: Icon(Icons.storefront_rounded, color: Color(0xFF4F46E5), size: 18),
                  ),
                  title: Text(property['property_name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text([
                    if (property['city'] != null) property['city'],
                    property['status'],
                    property['claimed'] == true ? 'Claimed' : 'Unclaimed',
                  ].join(' · ')),
                  trailing: property['can_claim'] == true
                      ? FilledButton.tonal(
                          onPressed: _busy ? null : () => _request(property),
                          child: const Text('Request Claim'),
                        )
                      : null,
                ),
              ),
          ],
          if (_busy) const LinearProgressIndicator(),
          if (_feedback != null)
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFF0F9FF),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFBAE6FD)),
              ),
              child: Text(_feedback!, style: const TextStyle(color: Color(0xFF0369A1), fontSize: 12.5, fontWeight: FontWeight.w600)),
            ),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEEF2FF),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.handshake_outlined, color: Color(0xFF4F46E5), size: 18),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            widget.isReseller ? 'My Partner Claims' : 'Pending Partner Claims',
                            style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
                          ),
                          Text(
                            '${_claims.length} record(s) · Client ownership & verification queue',
                            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                          ),
                        ],
                      ),
                    ),
                    OutlinedButton.icon(
                      onPressed: _busy ? null : () => _run(_loadClaims),
                      icon: const Icon(Icons.refresh_rounded, size: 16),
                      label: const Text('Refresh'),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                const Divider(height: 1),
                const SizedBox(height: 14),
                if (_claims.isEmpty && !_busy)
                  Container(
                    padding: const EdgeInsets.symmetric(vertical: 32, horizontal: 20),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: Column(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: const BoxDecoration(
                            color: Color(0xFFEEF2FF),
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(Icons.inbox_outlined, color: Color(0xFF4F46E5), size: 28),
                        ),
                        const SizedBox(height: 10),
                        const Text(
                          'No Pending Claims',
                          style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'Partner ownership claims and client verification requests will appear here.',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                        ),
                      ],
                    ),
                  ),
                for (final claim in _claims)
                  Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: ListTile(
                      leading: const CircleAvatar(
                        backgroundColor: Color(0xFFE0F2FE),
                        child: Icon(Icons.verified_user_outlined, color: Color(0xFF0284C7), size: 18),
                      ),
                      title: Text(claim['property_name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text([
                        if (claim['reseller_name'] != null) claim['reseller_name'],
                        claim['status'].toString().replaceAll('_', ' '),
                        if ((claim['note'] ?? '').toString().isNotEmpty) claim['note'],
                      ].join('\n')),
                      trailing: _claimAction(claim),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
    if (!widget.isReseller) return content;
    return AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      title: const Text('Client Directory & Claims', style: TextStyle(fontWeight: FontWeight.w800)),
      content: SizedBox(width: 660, child: content),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close')),
      ],
    );
  }
}

class PartnerClientInviteDialog extends StatefulWidget {
  const PartnerClientInviteDialog({super.key});

  @override
  State<PartnerClientInviteDialog> createState() =>
      _PartnerClientInviteDialogState();
}

class _PartnerClientInviteDialogState extends State<PartnerClientInviteDialog> {
  String _email = '';
  String? _message;
  bool _busy = false;
  bool _sent = false;

  Future<void> _send() async {
    if (_email.trim().isEmpty) {
      setState(() => _message = 'Enter the new client owner’s email.');
      return;
    }
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await ApiClient.post(
          '/api/v1/control-plane/partner-claims/client-invites',
          {'email': _email.trim()});
      if (mounted)
        setState(() {
          _sent = true;
          _message =
              'Invitation sent. The client owner can accept it in New Registration.';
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
      title: const Text('Add New Client'),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!_sent)
              TextField(
                enabled: !_busy,
                keyboardType: TextInputType.emailAddress,
                decoration:
                    const InputDecoration(labelText: 'New client owner email'),
                onChanged: (value) => _email = value,
              ),
            if (_message != null) Text(_message!),
            if (_busy) const LinearProgressIndicator(),
          ],
        ),
      ),
      actions: [
        TextButton(
            onPressed: _busy ? null : () => Navigator.pop(context),
            child: const Text('Close')),
        if (!_sent)
          FilledButton(
              onPressed: _busy ? null : _send,
              child: const Text('Send Activation Link')),
      ],
    );
  }
}
