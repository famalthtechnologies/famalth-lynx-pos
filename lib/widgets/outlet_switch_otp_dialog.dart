import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/auth/auth_service.dart';

Future<bool> switchOutletWithVerification(
  BuildContext context,
  dynamic outletId,
  String outletName,
) async {
  final requiresOtp = await AuthService.requestOutletSwitchOtp(outletId);
  if (!context.mounted) return false;
  if (!requiresOtp) return AuthService.switchOutlet(outletId);

  return await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (_) => _OutletSwitchOtpDialog(
          outletId: outletId,
          outletName: outletName,
        ),
      ) ??
      false;
}

class _OutletSwitchOtpDialog extends StatefulWidget {
  const _OutletSwitchOtpDialog({
    required this.outletId,
    required this.outletName,
  });

  final dynamic outletId;
  final String outletName;

  @override
  State<_OutletSwitchOtpDialog> createState() => _OutletSwitchOtpDialogState();
}

class _OutletSwitchOtpDialogState extends State<_OutletSwitchOtpDialog> {
  final _code = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _verify() async {
    if (_busy || _code.text.length != 6) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final switched = await AuthService.switchOutlet(
        widget.outletId,
        otp: _code.text,
      );
      if (mounted) Navigator.of(context).pop(switched);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = error.toString().replaceFirst('Exception: ', '');
        });
      }
    }
  }

  Future<void> _resend() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await AuthService.requestOutletSwitchOtp(widget.outletId);
      if (mounted) _code.clear();
    } catch (error) {
      if (mounted) _error = error.toString().replaceFirst('Exception: ', '');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_busy,
      child: AlertDialog(
        title: Text('Verify access to ${widget.outletName}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Enter the six-digit code sent to the outlet’s registered email.',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              enabled: !_busy,
              autofocus: true,
              keyboardType: TextInputType.number,
              autofillHints: const [AutofillHints.oneTimeCode],
              inputFormatters: [
                FilteringTextInputFormatter.digitsOnly,
                LengthLimitingTextInputFormatter(6),
              ],
              decoration: InputDecoration(
                labelText: 'Verification code',
                errorText: _error,
                errorMaxLines: 3,
              ),
              onChanged: (_) => setState(() => _error = null),
              onSubmitted: (_) => _verify(),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: _busy ? null : () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: _busy ? null : _resend,
            child: const Text('Resend code'),
          ),
          FilledButton(
            onPressed: _busy || _code.text.length != 6 ? null : _verify,
            child: Text(_busy ? 'Please wait…' : 'Verify and switch'),
          ),
        ],
      ),
    );
  }
}
