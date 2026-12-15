import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/api_client.dart';
import '../../core/config/outlet_registration_countries.dart';

const _path = '/api/v1/control-plane/partner-onboarding';

String _accountType(Object? value) =>
    value == 'ORGANIZATION' ? 'Organization' : 'Individual';

const _statusLabels = {
  'PENDING_ACCESS_APPROVAL': 'Waiting for software owner access approval.',
  'KYC_REQUIRED':
      'Access approved. Complete the KYC review with the software owner.',
  'PENDING_KYC_APPROVAL':
      'Awaiting KYC review. Use your reference when sharing documents with Famalth.',
  'ACTIVE_RESELLER':
      'Partner approved. Sign in to the console with your email and password.',
  'REJECTED': 'The software owner declined this application.',
};

class PartnerRegistrationDialog extends StatefulWidget {
  const PartnerRegistrationDialog({super.key});

  @override
  State<PartnerRegistrationDialog> createState() =>
      _PartnerRegistrationDialogState();
}

class _PartnerRegistrationDialogState extends State<PartnerRegistrationDialog> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _organization = TextEditingController();
  final _taxId = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _address = TextEditingController();
  final _code = TextEditingController();
  final _password = TextEditingController();
  String? _kycReference;
  String _type = 'INDIVIDUAL';
  String? _country;
  String? _id;
  String? _status;
  String? _error;
  bool _statusMode = false;
  bool _busy = false;

  @override
  void dispose() {
    for (final controller in [
      _name,
      _organization,
      _taxId,
      _email,
      _phone,
      _address,
      _code,
      _password,
    ]) {
      controller.dispose();
    }
    super.dispose();
  }

  Map<String, String> get _credentials => {
        'email': _email.text.trim(),
        'password': _password.text,
      };

  Future<void> _submit() async {
    if (_busy || !_form.currentState!.validate()) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_status == 'KYC_REQUIRED') {
        final result = await ApiClient.post('$_path/kyc', {
          ..._credentials,
        });
        if (mounted) _applyStatus(result['data']);
      } else if (_statusMode) {
        final result = await ApiClient.post('$_path/status', _credentials);
        if (mounted) _applyStatus(result['data']);
      } else if (_id != null) {
        final result = await ApiClient.post('$_path/verify-email', {
          'id': _id,
          'code': _code.text.trim(),
          'password': _password.text,
        });
        if (mounted) _applyStatus(result['data']);
      } else {
        final result = await ApiClient.post('$_path/applications', {
          'accountType': _type,
          'fullName': _name.text.trim(),
          'organizationName': _organization.text.trim(),
          if (_type == 'ORGANIZATION') 'taxId': _taxId.text.trim(),
          'email': _email.text.trim(),
          'phone': _phone.text.trim(),
          'address': _address.text.trim(),
          'country': _country,
        });
        if (mounted) setState(() => _id = result['data']['id'] as String);
      }
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _applyStatus(dynamic data) {
    setState(() {
      _status = data['status'] as String;
      _kycReference = data['kyc_reference'] as String?;
      if (data['emailSent'] == false) {
        _error =
            'Your status was saved, but the notification email could not be sent.';
      }
    });
  }

  Widget _field(
    String label,
    TextEditingController controller, {
    bool secret = false,
    TextInputType? keyboard,
    int? length,
    bool digits = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: TextFormField(
        controller: controller,
        enabled: !_busy,
        obscureText: secret,
        keyboardType: keyboard,
        maxLength: length,
        inputFormatters:
            digits ? [FilteringTextInputFormatter.digitsOnly] : null,
        decoration: InputDecoration(
            labelText: label, border: const OutlineInputBorder()),
        validator: (value) =>
            (value?.trim().isEmpty ?? true) ? 'Required' : null,
      ),
    );
  }

  String get _submitLabel {
    if (_status == 'KYC_REQUIRED') return 'Submit for KYC Review';
    if (_statusMode) return 'Check Status';
    return _id != null ? 'Verify Email' : 'Send Verification Code';
  }

  @override
  Widget build(BuildContext context) {
    final hasAction = _status == null || _status == 'KYC_REQUIRED';
    return AlertDialog(
      title:
          Text(_statusMode ? 'Partner Application' : 'Register as a Partner'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Form(
            key: _form,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (_status != null) Text(_statusLabels[_status] ?? _status!),
                if (_kycReference != null)
                  SelectableText('KYC reference · $_kycReference'),
                if (_status == 'KYC_REQUIRED') ...[
                  const Text(
                      'Submit to generate your KYC reference and notify you by email.'),
                ] else if (_status == null && _statusMode) ...[
                  _field('Registration email', _email,
                      keyboard: TextInputType.emailAddress),
                  _field('Partner password', _password, secret: true),
                ] else if (_status == null && _id != null) ...[
                  Text(
                      'Enter the six-digit code sent to ${_email.text.trim()}.'),
                  const SizedBox(height: 12),
                  _field('Verification code', _code,
                      keyboard: TextInputType.number, digits: true, length: 6),
                  _field(
                      'Create a password (at least 10 characters)', _password,
                      secret: true),
                ] else if (_status == null) ...[
                  DropdownButtonFormField<String>(
                    initialValue: _type,
                    decoration: const InputDecoration(
                        labelText: 'Account type',
                        border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(
                          value: 'INDIVIDUAL', child: Text('Individual')),
                      DropdownMenuItem(
                          value: 'ORGANIZATION', child: Text('Organization')),
                    ],
                    onChanged: _busy
                        ? null
                        : (value) => setState(() => _type = value ?? _type),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Text(_type == 'ORGANIZATION'
                        ? 'For businesses that invoice their own clients.'
                        : 'For individual partners whose clients are billed by Famalth.'),
                  ),
                  _field('Full name', _name),
                  if (_type == 'ORGANIZATION') ...[
                    _field('Organization name', _organization),
                    _field('Organization Tax ID', _taxId, length: 100),
                  ],
                  _field('Email', _email, keyboard: TextInputType.emailAddress),
                  _field('Phone', _phone, keyboard: TextInputType.phone),
                  _field('Address *', _address, length: 500),
                  DropdownMenuFormField<String>(
                    enabled: !_busy,
                    label: const Text('Country (optional)'),
                    hintText: 'Select or search for a country',
                    enableFilter: true,
                    requestFocusOnTap: true,
                    expandedInsets: EdgeInsets.zero,
                    menuHeight: 300,
                    dropdownMenuEntries: [
                      for (final country in outletRegistrationCountries.values)
                        DropdownMenuEntry(value: country, label: country),
                    ],
                    onSelected: (value) => _country = value,
                  ),
                ],
                if (_busy) const LinearProgressIndicator(),
                if (_error != null)
                  Text(_error!,
                      style: TextStyle(
                          color: Theme.of(context).colorScheme.error)),
              ],
            ),
          ),
        ),
      ),
      actions: [
        if (!_busy && _id == null && _status == null)
          TextButton(
            onPressed: () => setState(() {
              _statusMode = !_statusMode;
              _error = null;
            }),
            child: Text(
                _statusMode ? 'New Registration' : 'Check Application Status'),
          ),
        TextButton(
            onPressed: _busy ? null : () => Navigator.pop(context),
            child: const Text('Close')),
        if (hasAction)
          FilledButton(
              onPressed: _busy ? null : _submit, child: Text(_submitLabel)),
      ],
    );
  }
}

class PartnerReviewPanel extends StatefulWidget {
  final VoidCallback onRefresh;
  const PartnerReviewPanel(
      {required this.onRefresh, this.rejected = false, super.key});
  final bool rejected;

  @override
  State<PartnerReviewPanel> createState() => _PartnerReviewPanelState();
}

class _PartnerReviewPanelState extends State<PartnerReviewPanel> {
  late Future<dynamic> _reviews;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _reviews = _loadRequests();
  }

  Future<dynamic> _loadRequests() async {
    final result = await ApiClient.get(
        widget.rejected ? '$_path/review?view=rejected' : '$_path/review');
    if (mounted) widget.onRefresh();
    return result;
  }

  Future<void> _review(dynamic row, String action) async {
    double? commissionRate;
    if (action == 'approve_kyc' || action == 'set_commission') {
      final form = GlobalKey<FormState>();
      commissionRate = await showDialog<double>(
        context: context,
        builder: (ctx) => AlertDialog(
          icon: const Icon(Icons.percent_rounded, color: Color(0xFF0284C7)),
          title: const Text('Seller revenue share'),
          content: Form(
            key: form,
            child: TextFormField(
              initialValue: row['commission_rate']?.toString(),
              keyboardType:
                  const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(
                  labelText: 'Commission',
                  suffixText: '%',
                  border: OutlineInputBorder()),
              validator: (value) {
                final text = value?.trim() ?? '';
                if (!RegExp(r'^\d{1,3}(\.\d{1,2})?$').hasMatch(text) ||
                    double.parse(text) > 100)
                  return 'Enter 0–100 with up to two decimal places.';
                return null;
              },
              onSaved: (value) => commissionRate = double.parse(value!.trim()),
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Cancel')),
            FilledButton(
                onPressed: () {
                  if (form.currentState!.validate()) {
                    form.currentState!.save();
                    Navigator.pop(ctx, commissionRate);
                  }
                },
                child: const Text('Continue')),
          ],
        ),
      );
      if (!mounted || commissionRate == null) return;
    }
    if (action == 'approve_kyc' || action == 'reject' || action == 'reopen') {
      final confirm = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(action == 'reopen'
              ? 'Reopen application?'
              : action == 'reject'
                  ? 'Decline application?'
                  : 'Confirm completed KYC review'),
          content: Text(action == 'reopen'
              ? 'The system will email the applicant a fresh reference and queue the application for KYC review.'
              : action == 'reject'
                  ? 'The applicant will see that their application was declined.'
                  : 'Approve only after checking the documents associated with ${row['kyc_reference']}.'),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel')),
            FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Confirm')),
          ],
        ),
      );
      if (!mounted || confirm != true) return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await ApiClient.post('$_path/review/${row['id']}', {
        'action': action,
        if (commissionRate != null) 'commissionRate': commissionRate
      });
      if (mounted) {
        setState(() {
          if (result['data']['emailSent'] == false) {
            _error =
                'Review saved, but the partner notification email could not be sent.';
          }
          _reviews = _loadRequests();
        });
      }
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
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFFE2E8F0)),
          ),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: widget.rejected ? const Color(0xFFFEF2F2) : const Color(0xFFEEF2FF),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(
                  widget.rejected ? Icons.history_toggle_off_rounded : Icons.verified_user_outlined,
                  color: widget.rejected ? const Color(0xFFDC2626) : const Color(0xFF4F46E5),
                  size: 18,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      widget.rejected ? 'Rejected KYC History' : 'Resellers & KYC Governance',
                      style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
                    ),
                    Text(
                      widget.rejected
                          ? 'Review declined partner applications or reopen them for verification'
                          : 'Approve partner onboarding, manage revenue share %, and copy Partner Codes',
                      style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    ),
                  ],
                ),
              ),
              OutlinedButton.icon(
                onPressed: _busy ? null : () => setState(() => _reviews = _loadRequests()),
                icon: const Icon(Icons.refresh_rounded, size: 16),
                label: const Text('Refresh'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Expanded(
          child: FutureBuilder<dynamic>(
            future: _reviews,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done || _busy)
                return const Align(
                    alignment: Alignment.topCenter,
                    child: LinearProgressIndicator());
              if (snapshot.hasError)
                return const Text('Could not load partner applications.');
              final rows = snapshot.data['data'] as List<dynamic>;
              return SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (_error != null) Text(_error!),
                    if (rows.isEmpty)
                      Text(widget.rejected
                          ? 'No rejected applications.'
                          : 'No applications awaiting review.'),
                    for (final row in rows)
                      _buildEnterpriseReviewCard(context, row),
                  ],
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _buildEnterpriseReviewCard(BuildContext context, dynamic row) {
    final isActive = row['status'] == 'ACTIVE_RESELLER';
    final isDeclined = row['status'] == 'REJECTED';
    final code = (row['reseller_code'] ?? '').toString().trim();
    final statusLabel = isActive ? 'Active Reseller' : (_statusLabels[row['status']] ?? row['status'].toString());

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
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              CircleAvatar(
                backgroundColor: isActive
                    ? const Color(0xFFDCFCE7)
                    : (isDeclined ? const Color(0xFFFEF2F2) : const Color(0xFFEEF2FF)),
                child: Icon(
                  isActive ? Icons.verified_rounded : (isDeclined ? Icons.cancel_outlined : Icons.business_outlined),
                  color: isActive
                      ? const Color(0xFF059669)
                      : (isDeclined ? const Color(0xFFDC2626) : const Color(0xFF4F46E5)),
                  size: 20,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 4,
                      children: [
                        Text(
                          (row['organization_name'] ?? row['full_name']).toString(),
                          style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(
                            color: isActive
                                ? const Color(0xFFDCFCE7)
                                : (isDeclined ? const Color(0xFFFEF2F2) : const Color(0xFFFEF3C7)),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            statusLabel,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: isActive
                                  ? const Color(0xFF166534)
                                  : (isDeclined ? const Color(0xFF991B1B) : const Color(0xFF92400E)),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${_accountType(row['account_type'])}${(row['country'] ?? '').toString().isEmpty ? '' : ' · ${row['country']}'} · ${row['full_name']} · ${row['email']} · ${row['phone']}',
                      style: const TextStyle(fontSize: 12.5, color: Color(0xFF475569)),
                    ),
                  ],
                ),
              ),
              if (widget.rejected && row['status'] == 'REJECTED')
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: const Color(0xFF4F46E5)),
                  onPressed: () => _review(row, 'reopen'),
                  icon: const Icon(Icons.replay_rounded, size: 16),
                  label: const Text('Reopen for Review'),
                )
              else if (!widget.rejected && isActive)
                OutlinedButton.icon(
                  icon: const Icon(Icons.percent_rounded, size: 16),
                  onPressed: () => _review(row, 'set_commission'),
                  label: Text('Revenue share ${row['commission_rate'] ?? 0}%'),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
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
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: const Color(0xFFEEF2FF),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFC7D2FE)),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.qr_code_2_rounded, size: 15, color: Color(0xFF4F46E5)),
                        const SizedBox(width: 6),
                        Text(
                          'Partner Code: $code',
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF3730A3)),
                        ),
                        const SizedBox(width: 6),
                        const Icon(Icons.copy_rounded, size: 13, color: Color(0xFF4F46E5)),
                      ],
                    ),
                  ),
                ),
              if (row['account_type'] == 'ORGANIZATION')
                _metaChip('Tax ID', (row['tax_id'] ?? 'Not provided').toString()),
              if ((row['address'] ?? '').toString().trim().isNotEmpty)
                _metaChip('Address', row['address'].toString()),
              if (row['kyc_reference'] != null)
                _metaChip('KYC Ref', row['kyc_reference'].toString()),
              if (widget.rejected && row['rejected_at'] != null)
                _metaChip('Rejected', row['rejected_at'].toString().split('T').first),
            ],
          ),
          if (!widget.rejected && !isActive) ...[
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton(
                  onPressed: () => _review(row, 'reject'),
                  child: const Text('Decline', style: TextStyle(color: Colors.red)),
                ),
                const SizedBox(width: 8),
                if (row['status'] == 'PENDING_ACCESS_APPROVAL')
                  FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: const Color(0xFF4F46E5)),
                    onPressed: () => _review(row, 'approve_access'),
                    child: const Text('Approve Access'),
                  ),
                if (row['status'] == 'PENDING_KYC_APPROVAL')
                  FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: const Color(0xFF059669)),
                    onPressed: () => _review(row, 'approve_kyc'),
                    child: const Text('Approve KYC & Send Agreement'),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _metaChip(String label, String value) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Text(
        '$label: $value',
        style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: Color(0xFF334155)),
      ),
    );
  }
}
