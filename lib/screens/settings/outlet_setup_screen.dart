import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:retailpos/screens/auth/login_screen.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../controllers/public/outlet_controller.dart';
import '../../controllers/public/recovery_controller.dart';
import '../../controllers/settings/theme_controller.dart';
import '../../core/config/app_config.dart';
import '../../core/config/outlet_registration_countries.dart';
import '../../core/permissions/module_capability.dart';
import '../../core/theme/app_theme.dart';
import '../../core/settings/local_preferences.dart';
import '../../core/utils/file_download_helper.dart';
import '../recovery/backup_service.dart';

enum SetupMode { newClient, existingClient, recoverId, restoreLocal }

enum FlowStep { initial, otpVerification }

class OutletSetupScreen extends StatefulWidget {
  const OutletSetupScreen({super.key});

  @override
  State<OutletSetupScreen> createState() => _OutletSetupScreenState();
}

class _OutletSetupScreenState extends State<OutletSetupScreen> {
  final _formKey = GlobalKey<FormState>();

  // Base Fields
  final _outletCode = TextEditingController();
  final _outletName = TextEditingController();
  static const _otherCountryOption = 'OTHER';
  static final _countryEntries = [
    for (final country in outletRegistrationCountries.entries)
      DropdownMenuEntry(value: country.key, label: country.value),
    const DropdownMenuEntry(value: _otherCountryOption, label: 'Other'),
  ];
  final _partnerReferral = TextEditingController();
  String? _verifiedSetupToken;
  final _countrySearch = TextEditingController();
  final _otherCountry = TextEditingController();
  String? _selectedCountry;

  String get _registrationCountry {
    if (_countrySearch.text.trim().isEmpty) return '';
    if (_selectedCountry != _otherCountryOption) {
      return outletRegistrationCountries[_selectedCountry] ?? '';
    }
    final customCountry = _otherCountry.text.trim();
    return customCountry.isEmpty ? 'Other' : customCountry;
  }
  String _outletType = 'RETAIL';
  String _businessModule = 'RETAIL';
  Set<String> _selectedModules = {'RETAIL', 'INVENTORY'};

  // Enterprise Recovery Fields
  final _contactEmail = TextEditingController();
  final _contactPhone = TextEditingController();
  final _recoveryPin = TextEditingController();
  final _taxId = TextEditingController();
  bool _isEmailVerified = false;
  bool _isOtpSentForSetup = false;
  final _setupOtpCode = TextEditingController();

  // OTP Verification Field
  final _otpCode = TextEditingController();

  // State Management
  SetupMode _mode = SetupMode.newClient;
  FlowStep _step = FlowStep.initial;

  bool _isLoading = false;
  bool _isRestoringLocalEnc = false;
  bool _obscurePin = true;
  bool _forgotPinMode = false;
  String? _archiveChallenge;
  String? _restoreEncName;
  List<int>? _restoreEncBytes;

  // Link Without Restore State
  bool _restoreDatabaseOnLink = false;
  bool _acceptedPrivacy = false;

  static const _privacyUrl = 'https://www.famalth.com/legal/privacy-policy';
  static const _termsUrl = 'https://www.famalth.com/legal/terms-of-use';
  static const _supportUrl = 'https://www.famalth.com/support';

  Future<void> _openLegalUrl(String url) async {
    final uri = Uri.parse(url);
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  final outletCtrl = OutletController();
  final recoveryCtrl = RecoveryController();
  bool get _isLocalSetupServer => AppConfig.isLocalServer;
  bool get _supportsSetupRestore => _isLocalSetupServer;

  @override
  void initState() {
    super.initState();
    _generateAndSetNewCode();
  }

  @override
  void dispose() {
    _outletCode.dispose();
    _outletName.dispose();
    _partnerReferral.dispose();
    _countrySearch.dispose();
    _otherCountry.dispose();
    _contactEmail.dispose();
    _contactPhone.dispose();
    _recoveryPin.dispose();
    _taxId.dispose();
    _otpCode.dispose();
    _setupOtpCode.dispose();
    super.dispose();
  }

  // ================= STATE SWITCHERS =================

  void _generateAndSetNewCode() {
    final now = DateTime.now();
    String two(int n) => n.toString().padLeft(2, '0');
    _outletCode.text =
        "OUTLET${now.year}${two(now.month)}${two(now.day)}${two(now.hour)}${two(now.minute)}";
  }

  void _switchMode(SetupMode newMode) {
    setState(() {
      _mode = newMode;
      _step = FlowStep.initial;
      _forgotPinMode = false;

      _formKey.currentState?.reset();
      _outletName.clear();
      _selectedCountry = null;
      _partnerReferral.clear();
      _verifiedSetupToken = null;
      _countrySearch.clear();
      _otherCountry.clear();
      _contactEmail.clear();
      _contactPhone.clear();
      _recoveryPin.clear();
      _taxId.clear();
      _otpCode.clear();
      _setupOtpCode.clear();
      _isEmailVerified = false;
      _isOtpSentForSetup = false;
      _archiveChallenge = null;
      _restoreEncName = null;
      _restoreEncBytes = null;

      if (newMode == SetupMode.newClient) {
        _generateAndSetNewCode();
      } else {
        _outletCode.clear();
      }
    });
  }

  // ================= API ACTIONS =================

  Future<void> _saveNew() async {
    if (!_formKey.currentState!.validate()) return;

    if (!_isEmailVerified) {
      _showError("Please verify your contact email address before proceeding.");
      return;
    }

    setState(() => _isLoading = true);

    try {
      final partnerCode = _partnerReferral.text.trim();
      final isActivationCode = RegExp(r'^[a-fA-F0-9]{64}$').hasMatch(partnerCode);
      final res = await outletCtrl.createOutlet({
        'outlet_code': _outletCode.text.trim(),
        'outlet_name': _outletName.text.trim(),
        'country': _registrationCountry,
        if (partnerCode.isNotEmpty) ...{
          if (isActivationCode) 'partner_activation_code': partnerCode,
          if (!isActivationCode) 'referral_code': partnerCode,
          'setup_token': _verifiedSetupToken,
        },
        'outlet_type': _outletType,
        'business_module': _businessModule,
        'contact_email': _contactEmail.text.trim(),
        'contact_phone': _contactPhone.text.trim(),
        'recovery_pin': _recoveryPin.text.trim(),
        'tax_id': _taxId.text.trim(),
      });

      Map<String, dynamic>? dataMap;
      if (res['data'] is Map<String, dynamic>) {
        dataMap = res['data'] as Map<String, dynamic>;
      } else if (res['data'] is Map) {
        dataMap = Map<String, dynamic>.from(res['data']);
      }

      Map<String, dynamic>? adminCreds;
      if (dataMap?['admin_credentials'] is Map) {
        adminCreds = Map<String, dynamic>.from(dataMap!['admin_credentials']);
      } else if (res['admin_credentials'] is Map) {
        adminCreds = Map<String, dynamic>.from(res['admin_credentials']);
      }

      final adminUsername = adminCreds?['username']?.toString() ??
          res['admin_username']?.toString() ??
          dataMap?['admin_username']?.toString() ??
          'admin_${_outletCode.text.trim()}';

      final adminPassword = adminCreds?['password']?.toString() ??
          res['admin_password']?.toString() ??
          dataMap?['admin_password']?.toString() ??
          '';

      final code = _outletCode.text.trim();
      final currentOutlets = List<String>.from(AppConfig.outlets);
      if (!currentOutlets.contains(code)) {
        currentOutlets.add(code);
        await AppConfig.saveConfig(AppConfig.baseUrl, currentOutlets);
      }
      // Ensure newly created property triggers onboarding checklist
      await LocalPreferences.setOnboardingCompleted(code, false);

      if (!mounted) return;

      await _showCredentialsDialog(
        code,
        adminUsername,
        adminPassword,
        sheetPending: dataMap?['sheet_synced'] == false,
      );
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _verifyExistingPin() async {
    if (_outletCode.text.trim().isEmpty || _recoveryPin.text.trim().isEmpty) {
      _showError("Please enter both Business ID and Recovery PIN.");
      return;
    }

    setState(() => _isLoading = true);

    try {
      final verifyRes = await recoveryCtrl.verifyPin(
        _outletCode.text.trim(),
        _recoveryPin.text.trim(),
      );

      if (verifyRes['success'] == true) {
        await _completeExistingClientFlow(verifyRes);
      } else {
        throw verifyRes['message'] ?? "PIN verification failed.";
      }
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _completeExistingClientFlow(
    Map<String, dynamic> verification,
  ) async {
    if (_isLocalSetupServer || (_supportsSetupRestore && _restoreDatabaseOnLink)) {
      final token = verification['recovery_token']?.toString().trim() ?? '';
      if (token.isEmpty) {
        throw Exception('Verify this outlet again before starting recovery.');
      }
      await recoveryCtrl.executeRecovery(
        token,
        skipRestore: !_restoreDatabaseOnLink,
      );
    }

    await _submitExistingClient();
  }

  Future<void> _submitExistingClient([String? customCode]) async {
    final code = (customCode ?? _outletCode.text).trim();
    if (code.isEmpty) {
      _showError("Please enter or select an Outlet / Business ID.");
      return;
    }

    try {
      final currentOutlets = List<String>.from(AppConfig.outlets);
      if (!currentOutlets.contains(code)) {
        currentOutlets.add(code);
        await AppConfig.saveConfig(AppConfig.baseUrl, currentOutlets);
      }
      await LocalPreferences.setLastOutletCode(code);

      if (!mounted) return;
      _showLinkCompleteDialog();
    } catch (e) {
      _showError("Device link failed: ${e.toString()}");
    }
  }

  Future<void> _requestOtpForExisting({bool isResend = false}) async {
    if (_outletCode.text.trim().isEmpty) {
      _showError("Please enter a Business ID first.");
      return;
    }

    setState(() => _isLoading = true);

    try {
      final response = await recoveryCtrl.requestOtp(
        outletCode: _outletCode.text.trim(),
        provisionBackupKey: _isLocalSetupServer && _restoreDatabaseOnLink,
      );

      if (!mounted) return;

      setState(() => _step = FlowStep.otpVerification);

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isResend
                ? "OTP Resent Successfully!"
                : (response['message'] ?? "OTP sent to registered contact!"),
          ),
          backgroundColor: const Color(0xFF059669),
        ),
      );
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _verifyOtpAndLink() async {
    if (_otpCode.text.trim().isEmpty) {
      _showError("Please enter the 6-digit OTP code.");
      return;
    }

    setState(() => _isLoading = true);

    try {
      final response = await recoveryCtrl.verifyOtp(
        outletCode: _outletCode.text.trim(),
        otp: _otpCode.text.trim(),
      );

      if (response['success'] == true) {
        await _completeExistingClientFlow(response);
      } else {
        throw response['message'] ?? "OTP verification failed.";
      }
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _findOutletAndSendOtp({bool isResend = false}) async {
    final contactStr = _contactEmail.text.trim();
    if (contactStr.isEmpty) {
      _showError("Please enter your registered Email or Phone.");
      return;
    }

    setState(() => _isLoading = true);

    try {
      final response = await recoveryCtrl.requestOtp(contactStr: contactStr);

      if (!mounted) return;

      setState(() => _step = FlowStep.otpVerification);

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isResend
                ? "OTP Resent Successfully!"
                : (response['message'] ?? "OTP sent to your registered contact!"),
          ),
          backgroundColor: const Color(0xFF059669),
        ),
      );
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _verifyRecoveryOtp() async {
    if (_otpCode.text.trim().isEmpty) {
      _showError("Please enter the 6-digit OTP code.");
      return;
    }

    setState(() => _isLoading = true);

    try {
      final response = await recoveryCtrl.verifyOtp(
        contactStr: _contactEmail.text.trim(),
        otp: _otpCode.text.trim(),
      );

      List<dynamic> recoveredOutlets =
          response['data']['outlets'] ?? [response['data']];

      if (!mounted) return;

      _showRecoveredOutletsDialog(recoveredOutlets);
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  void _showError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Row(
          children: [
            const Icon(Icons.error_outline, color: Colors.white, size: 20),
            const SizedBox(width: 10),
            Expanded(child: Text(message.replaceAll('Exception:', '').trim())),
          ],
        ),
        backgroundColor: const Color(0xFFDC2626),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    );
  }

  Future<void> _sendSetupOtp(Color primaryColor) async {
    final email = _contactEmail.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      _showError("Please enter a valid email address first.");
      return;
    }

    setState(() => _isLoading = true);
    try {
      String msg;
      if (_mode == SetupMode.restoreLocal) {
        final name = _restoreEncName;
        final bytes = _restoreEncBytes;
        if (name == null || bytes == null) {
          throw Exception('Select a .fambak backup archive first.');
        }
        final response = await BackupService.requestArchiveRestoreOtp(email, name, bytes);
        if (response['success'] != true || response['challenge'] is! String) {
          throw Exception(response['message'] ?? 'Could not request a restore code.');
        }
        if (!mounted || _restoreEncBytes != bytes || _mode != SetupMode.restoreLocal) return;
        _archiveChallenge = response['challenge'] as String;
        msg = response['message'].toString();
      } else {
        msg = await outletCtrl.sendSetupOtp(email);
      }

      if (!mounted) return;
      setState(() => _isOtpSentForSetup = true);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Row(
            children: [
              const Icon(Icons.mark_email_read_outlined, color: Colors.white, size: 20),
              const SizedBox(width: 10),
              Expanded(child: Text(msg)),
            ],
          ),
          backgroundColor: primaryColor,
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        ),
      );
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _verifySetupOtp() async {
    if (_setupOtpCode.text.trim().isEmpty) {
      _showError("Please enter the OTP code received on your email.");
      return;
    }

    setState(() => _isLoading = true);
    try {
      if (_mode == SetupMode.restoreLocal) {
        final challenge = _archiveChallenge;
        if (challenge == null) throw Exception('Request a restore code first.');
        await BackupService.verifyArchiveRestoreOtp(challenge, _setupOtpCode.text.trim());
        if (!mounted || _archiveChallenge != challenge) return;
      } else {
        _verifiedSetupToken = await outletCtrl.verifySetupOtp(_contactEmail.text.trim(), _setupOtpCode.text.trim());
      }

      if (!mounted) return;
      setState(() {
        _isEmailVerified = true;
        _isOtpSentForSetup = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Row(
            children: [
              Icon(Icons.verified, color: Colors.white, size: 20),
              SizedBox(width: 10),
              Text('Email verified successfully!'),
            ],
          ),
          backgroundColor: const Color(0xFF059669),
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        ),
      );
    } catch (e) {
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  void _resetEmailVerification() {
    setState(() {
      _archiveChallenge = null;
      _isEmailVerified = false;
      _isOtpSentForSetup = false;
      _setupOtpCode.clear();
    });
  }

  Future<void> _pickRestoreEncFile() async {
    final result = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['fambak'],
      withData: true,
    );
    if (result == null || result.files.isEmpty) return;
    final file = result.files.first;
    final name = file.name.trim();
    final lowerName = name.toLowerCase();
    if (!lowerName.endsWith('.fambak')) {
      _showError('Select a .fambak backup archive.');
      return;
    }

    final bytes = file.bytes ??
        (file.path != null ? await File(file.path!).readAsBytes() : null);
    if (bytes == null || bytes.isEmpty) {
      _showError('Selected backup file is empty or unreadable.');
      return;
    }
    if (!mounted || _mode != SetupMode.restoreLocal) return;
    _resetEmailVerification();
    setState(() {
      _restoreEncName = name;
      _restoreEncBytes = bytes;
    });
  }

  Future<void> _restoreFromLocalEnc() async {
    if (_restoreEncName == null ||
        _restoreEncName!.isEmpty ||
        _restoreEncBytes == null ||
        _restoreEncBytes!.isEmpty) {
      _showError('Please select a valid .fambak backup archive first.');
      return;
    }

    final challenge = _archiveChallenge;
    if (!_isEmailVerified || challenge == null) {
      _showError('Security Verification Required: Please enter your admin email and verify OTP before restoring.');
      return;
    }

    setState(() => _isRestoringLocalEnc = true);
    try {
      final res = await BackupService.restoreFromLocalEnc(
        fileName: _restoreEncName!,
        bytes: _restoreEncBytes!,
        challenge: challenge,
      );
      if (!mounted) return;

      final restoredCode = (res['outlet_code'] ?? '').toString().trim();
      if (restoredCode.isNotEmpty) {
        await LocalPreferences.setLastOutletCode(restoredCode);
        final currentOutlets = List<String>.from(AppConfig.outlets);
        if (!currentOutlets.contains(restoredCode)) {
          currentOutlets.insert(0, restoredCode);
        }
        await AppConfig.saveConfig(AppConfig.baseUrl, currentOutlets);
      }

      bool enableCloud = false;
      await showDialog(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => StatefulBuilder(
          builder: (context, setDialogState) => AlertDialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            title: const Row(
              children: [
                Icon(Icons.check_circle_rounded, color: Color(0xFF059669), size: 28),
                SizedBox(width: 10),
                Text("Restore Complete"),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Outlet backup (.fambak) restored successfully!',
                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF0FDF4),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFBBF7D0)),
                    ),
                    child: const Row(
                      children: [
                        Icon(Icons.auto_fix_high, size: 18, color: Color(0xFF16A34A)),
                        SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            "Schema migrations and missing columns/tables were automatically healed.",
                            style: TextStyle(fontSize: 12, color: Color(0xFF15803D), fontWeight: FontWeight.w500),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (restoredCode.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEFF6FF),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFBFDBFE)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.storefront_rounded, size: 20, color: Color(0xFF2563EB)),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  "Auto-Linked Outlet Code:",
                                  style: TextStyle(fontSize: 11, color: Color(0xFF64748B)),
                                ),
                                Text(
                                  restoredCode,
                                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF1E40AF)),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFFBEB),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFFDE68A)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.cloud_off_rounded, size: 18, color: Color(0xFFD97706)),
                            SizedBox(width: 8),
                            Text(
                              "Cloud Backup: Disabled by Default",
                              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12.5, color: Color(0xFF92400E)),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          "Automatic cloud backup is turned off after database restoration to protect snapshots.",
                          style: TextStyle(fontSize: 11.5, color: Color(0xFF78350F)),
                        ),
                        const SizedBox(height: 8),
                        Material(
                          color: Colors.transparent,
                          child: CheckboxListTile(
                            contentPadding: EdgeInsets.zero,
                            dense: true,
                            value: enableCloud,
                            title: const Text(
                              "Enable Cloud Backup for this restored outlet now",
                              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                            ),
                            onChanged: (val) {
                              setDialogState(() {
                                enableCloud = val ?? false;
                              });
                            },
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    "Workstation is now configured and linked. Proceed to login with your credentials.",
                    style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                  ),
                ],
              ),
            ),
            actions: [
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF059669),
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                onPressed: () async {
                  if (enableCloud) {
                    try {
                      await BackupService.toggleCloudSync(true);
                    } catch (_) {}
                  }
                  if (!context.mounted) return;
                  Navigator.pushAndRemoveUntil(
                    context,
                    MaterialPageRoute(
                      builder: (context) => LoginScreen(
                        initialOutletCode: restoredCode.isNotEmpty ? restoredCode : null,
                      ),
                    ),
                    (route) => false,
                  );
                },
                child: const Text("Proceed to Login"),
              ),
            ],
          ),
        ),
      );
    } catch (e) {
      if (mounted) _resetEmailVerification();
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _isRestoringLocalEnc = false);
    }
  }

  // ================= MAIN DESKTOP / MOBILE BUILD =================

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final themeCtrl = context.watch<ThemeController?>();
    final themeKey = themeCtrl?.themeKey ?? AppTheme.famalthClassic;
    final heroColors = AppTheme.getHeroGradientColors(themeKey);

    final size = MediaQuery.of(context).size;
    final isDesktop = size.width >= 960;
    final isWideDesktop = size.width >= 1200;

    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      body: SafeArea(
        child: Container(
          width: double.infinity,
          height: double.infinity,
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [
                Color(0xFFF8FAFC),
                Color(0xFFEFF6FF),
                Color(0xFFF1F5F9),
              ],
            ),
          ),
          child: Center(
            child: SingleChildScrollView(
              padding: EdgeInsets.symmetric(
                horizontal: isDesktop ? 32 : 16,
                vertical: isDesktop ? 36 : 16,
              ),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: isWideDesktop ? 1220 : (isDesktop ? 1060 : 640),
                ),
                child: isDesktop
                    ? _buildDesktopLayout(scheme, heroColors)
                    : _buildMobileLayout(scheme, heroColors),
              ),
            ),
          ),
        ),
      ),
    );
  }

  // ---------------- DESKTOP SPLIT VIEW ----------------
  Widget _buildDesktopLayout(ColorScheme scheme, List<Color> heroColors) {
    final gradientColors = heroColors.isNotEmpty
        ? heroColors
        : [scheme.primary, scheme.primary.withValues(alpha: 0.85), scheme.secondary];

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: [
          BoxShadow(
            color: scheme.primary.withValues(alpha: 0.08),
            blurRadius: 36,
            offset: const Offset(0, 14),
          ),
          BoxShadow(
            color: scheme.secondary.withValues(alpha: 0.04),
            blurRadius: 18,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          Positioned.fill(
            child: FractionallySizedBox(
              alignment: Alignment.centerLeft,
              widthFactor: 0.42,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: gradientColors,
                  ),
                ),
              ),
            ),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Left Hero & Mode Showcase (Matched with Sales Screen Theme)
              Expanded(
                flex: 42,
                child: _buildLeftHeroPanel(scheme),
              ),
              // Right Form Panel
              Expanded(
                flex: 58,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 40, vertical: 36),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        _buildFormHeader(scheme),
                        const SizedBox(height: 24),
                        _buildDynamicFormBody(scheme),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: FractionallySizedBox(
              alignment: Alignment.centerLeft,
              widthFactor: 0.42,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(32, 0, 32, 22),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      '© Famalth',
                      style: TextStyle(fontSize: 11.5, color: Color(0xFFBFDBFE), fontWeight: FontWeight.w500),
                    ),
                    Wrap(
                      spacing: 14,
                      children: [
                        InkWell(
                          onTap: () => _openLegalUrl(_supportUrl),
                          borderRadius: BorderRadius.circular(4),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 3, vertical: 2),
                            child: Text('Help', style: TextStyle(fontSize: 11.5, color: Colors.white, fontWeight: FontWeight.w500)),
                          ),
                        ),
                        InkWell(
                          onTap: () => _openLegalUrl(_privacyUrl),
                          borderRadius: BorderRadius.circular(4),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 3, vertical: 2),
                            child: Text('Privacy', style: TextStyle(fontSize: 11.5, color: Colors.white, fontWeight: FontWeight.w500)),
                          ),
                        ),
                        InkWell(
                          onTap: () => _openLegalUrl(_termsUrl),
                          borderRadius: BorderRadius.circular(4),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 3, vertical: 2),
                            child: Text('Terms', style: TextStyle(fontSize: 11.5, color: Colors.white, fontWeight: FontWeight.w500)),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ---------------- MOBILE / TABLET SINGLE COLUMN VIEW ----------------
  Widget _buildMobileLayout(ColorScheme scheme, List<Color> heroColors) {
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: [
          BoxShadow(
            color: scheme.primary.withValues(alpha: 0.08),
            blurRadius: 24,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _buildMobileTopBrandHeader(scheme),
            const SizedBox(height: 20),
            _buildModeSelectorTabs(scheme),
            const SizedBox(height: 24),
            _buildFormHeader(scheme),
            const SizedBox(height: 20),
            _buildDynamicFormBody(scheme),
          ],
        ),
      ),
    );
  }

  // ---------------- LEFT HERO PANEL (MATCHED WITH SALES SCREEN) ----------------
  Widget _buildLeftHeroPanel(ColorScheme scheme) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 36, vertical: 40),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Brand Logo & System Pill
          Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.12),
                      blurRadius: 10,
                      offset: const Offset(0, 3),
                    ),
                  ],
                ),
                child: Icon(Icons.storefront_rounded, color: scheme.primary, size: 26),
              ),
              const SizedBox(width: 14),
              const Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    "FAMALTH LYNX",
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.2,
                    ),
                  ),
                  Text(
                    "Enterprise Business OS",
                    style: TextStyle(
                      color: Color(0xFFE0E7FF),
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
              const Spacer(),
              if (AppConfig.outlets.isNotEmpty)
                IconButton(
                  tooltip: "Back to App",
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.arrow_back_rounded, color: Colors.white),
                ),
            ],
          ),
          const SizedBox(height: 18),
          const Text(
            "Setup & Provisioning",
            style: TextStyle(
              color: Colors.white,
              fontSize: 22,
              fontWeight: FontWeight.bold,
              letterSpacing: -0.5,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            "Choose a provisioning mode to configure your outlet workstation.",
            style: TextStyle(
              color: Color(0xFFE0E7FF),
              fontSize: 12.5,
              height: 1.35,
            ),
          ),
          const SizedBox(height: 16),

          // Interactive Setup Mode Cards
          _buildHeroModeCard(
            scheme: scheme,
            mode: SetupMode.newClient,
            title: "New Registration",
            subtitle: "Create a new business outlet with auto-generated ID",
            icon: Icons.add_business_rounded,
            badge: "Recommended",
          ),
          const SizedBox(height: 10),
          _buildHeroModeCard(
            scheme: scheme,
            mode: SetupMode.existingClient,
            title: "Link Existing Outlet",
            subtitle: "Connect this workstation using your Business ID & PIN",
            icon: Icons.link_rounded,
          ),
          const SizedBox(height: 10),
          _buildHeroModeCard(
            scheme: scheme,
            mode: SetupMode.recoverId,
            title: "Find Business ID",
            subtitle: "Look up your outlet code via registered email or mobile",
            icon: Icons.search_rounded,
          ),
          if (_supportsSetupRestore) ...[
            const SizedBox(height: 10),
            _buildHeroModeCard(
              scheme: scheme,
              mode: SetupMode.restoreLocal,
              title: "Restore Backup / Snapshot",
              subtitle: "Disaster recovery from a .fambak backup",
              icon: Icons.restore_rounded,
            ),
          ],

          const SizedBox(height: 24),

          // Enterprise Protection Footer
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: Colors.white.withValues(alpha: 0.2)),
            ),
            child: const Row(
              children: [
                Icon(Icons.shield_outlined, color: Color(0xFF38BDF8), size: 22),
                SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        "Enterprise Protection Active",
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Text(
                        "Bcrypt 12 Hashing · Multi-Tenant Isolation",
                        style: TextStyle(
                          color: Color(0xFFE0E7FF),
                          fontSize: 11,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: Colors.white.withValues(alpha: 0.14)),
            ),
            child: const Row(
              children: [
                Icon(Icons.auto_awesome_outlined, color: Color(0xFF93C5FD), size: 17),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    "One unified OS to run, scale, and protect every outlet.",
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      height: 1.35,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 44),
        ],
      ),
    );
  }

  Widget _buildHeroModeCard({
    required ColorScheme scheme,
    required SetupMode mode,
    required String title,
    required String subtitle,
    required IconData icon,
    String? badge,
  }) {
    final isSelected = _mode == mode;

    return InkWell(
      onTap: () => _switchMode(mode),
      borderRadius: BorderRadius.circular(14),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: isSelected
              ? Colors.white.withValues(alpha: 0.22)
              : Colors.white.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: isSelected
                ? Colors.white
                : Colors.white.withValues(alpha: 0.15),
            width: isSelected ? 1.5 : 1.0,
          ),
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: isSelected
                    ? Colors.white
                    : Colors.white.withValues(alpha: 0.15),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(
                icon,
                color: isSelected ? scheme.primary : Colors.white,
                size: 20,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text(
                        title,
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 13.5,
                          fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                        ),
                      ),
                      if (badge != null) ...[
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFF10B981),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            badge,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 9.5,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    subtitle,
                    style: TextStyle(
                      color: isSelected
                          ? Colors.white
                          : const Color(0xFFE0E7FF),
                      fontSize: 11.5,
                    ),
                  ),
                ],
              ),
            ),
            if (isSelected)
              const Icon(Icons.check_circle_rounded, color: Colors.white, size: 20),
          ],
        ),
      ),
    );
  }

  // ---------------- MOBILE HEADER & TABS ----------------
  Widget _buildMobileTopBrandHeader(ColorScheme scheme) {
    return Row(
      children: [
        Container(
          width: 38,
          height: 38,
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: [scheme.primary, scheme.secondary],
            ),
            borderRadius: BorderRadius.circular(10),
          ),
          child: const Icon(Icons.storefront_rounded, color: Colors.white, size: 22),
        ),
        const SizedBox(width: 12),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              "FAMALTH LYNX",
              style: TextStyle(
                color: scheme.primary,
                fontSize: 15,
                fontWeight: FontWeight.w800,
                letterSpacing: 1,
              ),
            ),
            const Text(
              "Enterprise Outlet Setup",
              style: TextStyle(
                color: Color(0xFF64748B),
                fontSize: 11.5,
              ),
            ),
          ],
        ),
        const Spacer(),
        if (AppConfig.outlets.isNotEmpty)
          IconButton(
            icon: const Icon(Icons.close_rounded, color: Color(0xFF64748B)),
            onPressed: () => Navigator.pop(context),
          ),
      ],
    );
  }

  Widget _buildModeSelectorTabs(ColorScheme scheme) {
    final options = <_ModeOption>[
      const _ModeOption(
        mode: SetupMode.newClient,
        label: "New Outlet",
        icon: Icons.add_business_rounded,
      ),
      const _ModeOption(
        mode: SetupMode.existingClient,
        label: "Link Device",
        icon: Icons.link_rounded,
      ),
      const _ModeOption(
        mode: SetupMode.recoverId,
        label: "Find ID",
        icon: Icons.search_rounded,
      ),
      if (_supportsSetupRestore)
        const _ModeOption(
          mode: SetupMode.restoreLocal,
          label: "Restore",
          icon: Icons.restore_rounded,
        ),
    ];

    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: const Color(0xFFF1F5F9),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Row(
        children: options.map((opt) {
          final isSelected = _mode == opt.mode;
          return Expanded(
            child: InkWell(
              onTap: () => _switchMode(opt.mode),
              borderRadius: BorderRadius.circular(8),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
                decoration: BoxDecoration(
                  color: isSelected ? Colors.white : Colors.transparent,
                  borderRadius: BorderRadius.circular(8),
                  boxShadow: isSelected
                      ? [
                          BoxShadow(
                            color: scheme.primary.withValues(alpha: 0.08),
                            blurRadius: 4,
                            offset: const Offset(0, 2),
                          ),
                        ]
                      : null,
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      opt.icon,
                      size: 15,
                      color: isSelected
                          ? scheme.primary
                          : const Color(0xFF64748B),
                    ),
                    const SizedBox(width: 4),
                    Flexible(
                      child: Text(
                        opt.label,
                        maxLines: 1,
                        softWrap: false,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: isSelected ? FontWeight.bold : FontWeight.w500,
                          color: isSelected
                              ? scheme.primary
                              : const Color(0xFF475569),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  // ---------------- FORM HEADER ----------------
  Widget _buildFormHeader(ColorScheme scheme) {
    String title;
    String subtitle;
    IconData icon;

    switch (_mode) {
      case SetupMode.newClient:
        title = "Create Business Profile";
        subtitle = "Fill in your store details to initialize your local and cloud database.";
        icon = Icons.domain_add_rounded;
        break;
      case SetupMode.existingClient:
        title = _step == FlowStep.otpVerification
            ? "Two-Factor Verification"
            : "Link Existing Workstation";
        subtitle = _step == FlowStep.otpVerification
            ? "Enter the 6-digit one-time passcode sent to your registered contact."
            : "Enter your registered Business ID and PIN to synchronize this terminal.";
        icon = Icons.devices_rounded;
        break;
      case SetupMode.recoverId:
        title = _step == FlowStep.otpVerification
            ? "Verify Identity"
            : "Recover Business ID";
        subtitle = _step == FlowStep.otpVerification
            ? "Enter the code sent to your email/phone to view your Business ID."
            : "Search by your registered email or phone to locate your account.";
        icon = Icons.vpn_key_rounded;
        break;
      case SetupMode.restoreLocal:
        title = "Restore Backup (.fambak)";
        subtitle = "Select a .fambak outlet archive to restore local data.";
        icon = Icons.settings_backup_restore_rounded;
        break;
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: const Color(0xFFEFF6FF),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFDBEAFE)),
          ),
          child: Icon(icon, color: scheme.primary, size: 24),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0F172A),
                  letterSpacing: -0.3,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                subtitle,
                style: const TextStyle(
                  fontSize: 12.5,
                  color: Color(0xFF64748B),
                  height: 1.3,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildDynamicFormBody(ColorScheme scheme) {
    switch (_mode) {
      case SetupMode.newClient:
        return _buildNewSetupForm(scheme);
      case SetupMode.existingClient:
        return _buildExistingClientForm(scheme);
      case SetupMode.recoverId:
        return _buildRecoverIdForm(scheme);
      case SetupMode.restoreLocal:
        return _buildRestoreLocalForm(scheme);
    }
  }

  // ---------------- 1. FORM: NEW OUTLET REGISTRATION ----------------
  Widget _buildNewSetupForm(ColorScheme scheme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _buildSectionTitle("1. Business Identity", Icons.store_rounded, scheme),
        const SizedBox(height: 12),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: _modernInputField(
                controller: _outletCode,
                label: "Business ID (Auto-Generated)",
                hint: "OUTLET...",
                icon: Icons.tag_rounded,
                readOnly: true,
                scheme: scheme,
                suffixIcon: IconButton(
                  icon: const Icon(Icons.copy_rounded, size: 18),
                  tooltip: "Copy ID",
                  onPressed: () {
                    Clipboard.setData(ClipboardData(text: _outletCode.text));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Business ID Copied to Clipboard')),
                    );
                  },
                ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: _modernInputField(
                controller: _outletName,
                label: "Business / Outlet Name *",
                hint: "e.g. Royal Grand Hotel & Spa",
                icon: Icons.business_rounded,
                required: true,
                scheme: scheme,
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: _modernDropdown(scheme)),
            const SizedBox(width: 14),
            Expanded(child: _modernModuleSelector(scheme)),
          ],
        ),
        const SizedBox(height: 14),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: DropdownMenuFormField<String>(
                controller: _countrySearch,
                enabled: !_isLoading,
                label: const Text('Country (optional)'),
                hintText: 'Select country',
                leadingIcon: const Icon(Icons.public_rounded, size: 19),
                expandedInsets: EdgeInsets.zero,
                menuHeight: 320,
                enableFilter: true,
                requestFocusOnTap: true,
                inputDecorationTheme: InputDecorationTheme(
                  filled: true,
                  fillColor: const Color(0xFFF8FAFC),
                  floatingLabelBehavior: FloatingLabelBehavior.always,
                  labelStyle: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: BorderSide(color: scheme.primary, width: 1.5),
                  ),
                ),
                dropdownMenuEntries: _countryEntries,
                filterCallback: (entries, search) {
                  final query = search.trim().toLowerCase();
                  return entries.where((entry) =>
                      entry.value == _otherCountryOption ||
                      entry.label.toLowerCase().contains(query) ||
                      entry.value.toLowerCase() == query).toList();
                },
                onSelected: (value) => setState(() => _selectedCountry = value),
                validator: (value) {
                  if (_countrySearch.text.trim().isEmpty) return null;
                  final label = value == _otherCountryOption
                      ? 'Other'
                      : outletRegistrationCountries[value];
                  if (label == null || _countrySearch.text.trim() != label) {
                    return 'Select a country or choose Other.';
                  }
                  return null;
                },
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: _modernInputField(
                controller: _partnerReferral,
                label: 'Partner Referral Code (Opt)',
                hint: 'Enter or paste partner code',
                icon: Icons.handshake_outlined,
                scheme: scheme,
                required: false,
                validator: (value) {
                  final code = value?.trim() ?? '';
                  return code.isEmpty || RegExp(r'^(?:[A-Za-z0-9-]{1,50}|[a-fA-F0-9]{64})$').hasMatch(code)
                      ? null
                      : 'Enter a valid partner referral or activation code.';
                },
              ),
            ),
          ],
        ),
        if (_selectedCountry == _otherCountryOption) ...[
          const SizedBox(height: 12),
          _modernInputField(
            controller: _otherCountry,
            label: 'Country name (optional)',
            hint: 'Enter your country or territory',
            icon: Icons.edit_location_alt_outlined,
            scheme: scheme,
            required: false,
            validator: (value) {
              final country = value?.trim() ?? '';
              if (country.length > 100) {
                return 'Enter a country name of up to 100 characters.';
              }
              return null;
            },
          ),
        ],
        if (_businessModule.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 4,
            children: ModuleCapability.parseModules(_businessModule)
                .where((m) => m != 'ALL')
                .map((m) {
              return Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xFFEFF6FF),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: const Color(0xFFBFDBFE)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.check_circle_rounded, size: 12, color: Color(0xFF2563EB)),
                    const SizedBox(width: 4),
                    Text(
                      m,
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF1E40AF)),
                    ),
                  ],
                ),
              );
            }).toList(),
          ),
        ],
        const SizedBox(height: 24),
        _buildSectionTitle("2. Security & Verification", Icons.admin_panel_settings_rounded, scheme),
        const SizedBox(height: 12),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: _modernInputField(
                controller: _recoveryPin,
                label: "Master Recovery PIN (Min 4 Digits) *",
                hint: "Create a secret PIN",
                icon: Icons.lock_outline_rounded,
                obscureText: _obscurePin,
                scheme: scheme,
                suffixIcon: IconButton(
                  icon: Icon(_obscurePin ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                  onPressed: () => setState(() => _obscurePin = !_obscurePin),
                ),
                validator: (v) =>
                    v == null || v.trim().length < 4 ? "Min 4 characters required." : null,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: _modernInputField(
                controller: _contactPhone,
                label: "Contact Mobile / WhatsApp (Opt)",
                hint: "+91 98765 43210",
                icon: Icons.phone_android_rounded,
                required: false,
                scheme: scheme,
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        // Email Verification Card
        _buildEmailVerificationCard(scheme),
        const SizedBox(height: 14),
        Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Checkbox(
              value: _acceptedPrivacy,
              activeColor: scheme.primary,
              onChanged: (val) => setState(() => _acceptedPrivacy = val ?? false),
            ),
            Expanded(
              child: Text.rich(
                TextSpan(
                  style: const TextStyle(fontSize: 12.5, color: Color(0xFF475569)),
                  children: [
                    const TextSpan(text: 'I accept the '),
                    TextSpan(
                      text: 'Privacy Policy',
                      style: TextStyle(
                        color: scheme.primary,
                        fontWeight: FontWeight.w600,
                        decoration: TextDecoration.underline,
                      ),
                      recognizer: TapGestureRecognizer()..onTap = () => _openLegalUrl(_privacyUrl),
                    ),
                    const TextSpan(text: ' and '),
                    TextSpan(
                      text: 'Terms of Use',
                      style: TextStyle(
                        color: scheme.primary,
                        fontWeight: FontWeight.w600,
                        decoration: TextDecoration.underline,
                      ),
                      recognizer: TapGestureRecognizer()..onTap = () => _openLegalUrl(_termsUrl),
                    ),
                    const TextSpan(text: '.'),
                  ],
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        _buildActionButton(
          "Complete Setup & Launch Business",
          Icons.rocket_launch_rounded,
          scheme,
          () {
            if (!_isEmailVerified) {
              _showError(
                "Please verify your contact email address before completing registration.",
              );
              return;
            }
            if (!_acceptedPrivacy) {
              _showError(
                "Please accept the Privacy Policy and Terms of Use before completing registration.",
              );
              return;
            }
            _saveNew();
          },
        ),
      ],
    );
  }

  Widget _buildEmailVerificationCard(ColorScheme scheme) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: _isEmailVerified
            ? const Color(0xFFF0FDF4)
            : (_isOtpSentForSetup ? const Color(0xFFEFF6FF) : const Color(0xFFF8FAFC)),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: _isEmailVerified
              ? const Color(0xFFBBF7D0)
              : (_isOtpSentForSetup ? const Color(0xFFBFDBFE) : const Color(0xFFE2E8F0)),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                _isEmailVerified
                    ? Icons.verified_user_rounded
                    : (_isOtpSentForSetup ? Icons.mark_email_unread_rounded : Icons.mail_outline_rounded),
                color: _isEmailVerified
                    ? const Color(0xFF16A34A)
                    : (_isOtpSentForSetup ? scheme.primary : const Color(0xFF475569)),
                size: 20,
              ),
              const SizedBox(width: 8),
              Text(
                "Registered Admin Email Verification",
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: _isEmailVerified
                      ? const Color(0xFF166534)
                      : const Color(0xFF0F172A),
                ),
              ),
              const Spacer(),
              if (_isEmailVerified)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: const Color(0xFFDCFCE7),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.check, size: 13, color: Color(0xFF15803D)),
                      SizedBox(width: 4),
                      Text(
                        "Verified",
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF15803D),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                flex: 3,
                child: _modernInputField(
                  controller: _contactEmail,
                  label: "Admin Email *",
                  hint: "admin@hotel.com",
                  icon: Icons.alternate_email_rounded,
                  required: true,
                  readOnly: _isEmailVerified || _isOtpSentForSetup,
                  scheme: scheme,
                ),
              ),
              const SizedBox(width: 10),
              if (_isEmailVerified)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    onPressed: _resetEmailVerification,
                    icon: const Icon(Icons.edit_outlined, size: 16),
                    label: const Text("Change"),
                  ),
                )
              else if (_isOtpSentForSetup)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    onPressed: _resetEmailVerification,
                    icon: const Icon(Icons.edit_outlined, size: 16),
                    label: const Text("Edit"),
                  ),
                )
              else
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: scheme.primary,
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    onPressed: _isLoading ? null : () => _sendSetupOtp(scheme.primary),
                    icon: const Icon(Icons.send_rounded, size: 16),
                    label: const Text("Send Code"),
                  ),
                ),
            ],
          ),
          if (_isOtpSentForSetup && !_isEmailVerified) ...[
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  flex: 3,
                  child: _modernInputField(
                    controller: _setupOtpCode,
                    label: "Enter 6-Digit Email Code *",
                    hint: "123456",
                    icon: Icons.pin_outlined,
                    isNumber: true,
                    required: true,
                    scheme: scheme,
                  ),
                ),
                const SizedBox(width: 10),
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF059669),
                      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    onPressed: _isLoading ? null : _verifySetupOtp,
                    icon: const Icon(Icons.check_circle_outline_rounded, size: 18),
                    label: const Text("Verify Code"),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  // ---------------- 2. FORM: LINK EXISTING OUTLET ----------------
  Widget _buildExistingClientForm(ColorScheme scheme) {
    if (_step == FlowStep.otpVerification) {
      return _buildOtpVerificationSection(
        (_supportsSetupRestore && _restoreDatabaseOnLink)
            ? "Verify & Recover Full Database"
            : "Verify & Link Terminal",
        _verifyOtpAndLink,
        () => _requestOtpForExisting(isResend: true),
        scheme,
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_supportsSetupRestore) ...[
          _buildLinkingModeSelector(scheme),
          const SizedBox(height: 12),
        ],
        _modernInputField(
          controller: _outletCode,
          label: "Business ID *",
          hint: "e.g. OUTLET20260901",
          icon: Icons.tag_rounded,
          scheme: scheme,
        ),
        const SizedBox(height: 16),
        if (!_forgotPinMode) ...[
          _modernInputField(
            controller: _recoveryPin,
            label: "Recovery Master PIN *",
            hint: "Enter your 4+ digit security PIN",
            icon: Icons.lock_outline_rounded,
            obscureText: _obscurePin,
            scheme: scheme,
            suffixIcon: IconButton(
              icon: Icon(_obscurePin ? Icons.visibility_outlined : Icons.visibility_off_outlined),
              onPressed: () => setState(() => _obscurePin = !_obscurePin),
            ),
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              onPressed: () => setState(() => _forgotPinMode = true),
              icon: const Icon(Icons.help_outline_rounded, size: 16),
              label: const Text("Forgot PIN? Verify with Email/SMS OTP"),
            ),
          ),
          const SizedBox(height: 16),
          _buildActionButton(
            (_supportsSetupRestore && _restoreDatabaseOnLink)
                ? "Verify & Restore System"
                : "Verify & Link Workstation (No Restore)",
            Icons.sync_rounded,
            scheme,
            _verifyExistingPin,
          ),
        ] else ...[
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFFEFF6FF),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFFBFDBFE)),
            ),
            child: Row(
              children: [
                Icon(Icons.info_outline_rounded, color: scheme.primary, size: 20),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    "We will send a one-time passcode to the registered contact on file for this Business ID.",
                    style: TextStyle(color: Color(0xFF1E40AF), fontSize: 12.5),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: () => setState(() => _forgotPinMode = false),
              child: const Text("I remember my PIN"),
            ),
          ),
          const SizedBox(height: 12),
          _buildActionButton(
            "Send Verification Passcode",
            Icons.send_rounded,
            scheme,
            _requestOtpForExisting,
          ),
        ],
      ],
    );
  }

  Widget _buildLinkingModeSelector(ColorScheme scheme) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: const BorderSide(color: Color(0xFFE2E8F0)),
        ),
        clipBehavior: Clip.antiAlias,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                "Linking Mode:",
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.bold, color: Color(0xFF1E293B)),
              ),
              const SizedBox(height: 4),
              RadioListTile<bool>(
                value: false,
                groupValue: _restoreDatabaseOnLink,
                contentPadding: EdgeInsets.zero,
                dense: true,
                activeColor: const Color(0xFF059669),
                title: const Row(
                  children: [
                    Icon(Icons.link_rounded, size: 18, color: Color(0xFF059669)),
                    SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        "Link Workstation Only (Recommended - No DB Overwrite)",
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF0F172A)),
                      ),
                    ),
                  ],
                ),
                subtitle: const Text(
                  "Keeps existing local database untouched. Quickly links terminal to selected outlet without downloading or overwriting database.",
                  style: TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
                ),
                onChanged: (val) => setState(() => _restoreDatabaseOnLink = val ?? false),
              ),
              const Divider(height: 12),
              RadioListTile<bool>(
                value: true,
                groupValue: _restoreDatabaseOnLink,
                contentPadding: EdgeInsets.zero,
                dense: true,
                activeColor: const Color(0xFFD97706),
                title: const Row(
                  children: [
                    Icon(Icons.cloud_download_rounded, size: 18, color: Color(0xFFD97706)),
                    SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        "Download & Restore Outlet Backup (.fambak)",
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF0F172A)),
                      ),
                    ),
                  ],
                ),
                subtitle: Text(
                  _isLocalSetupServer
                      ? "Restores the latest .fambak for this outlet from Google Drive."
                      : "Restores the latest Famalth cloud snapshot after email verification.",
                  style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
                ),
                onChanged: (val) => setState(() {
                  _restoreDatabaseOnLink = val ?? true;
                  if (_restoreDatabaseOnLink) _forgotPinMode = true;
                }),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // ---------------- 3. FORM: RECOVER BUSINESS ID ----------------
  Widget _buildRecoverIdForm(ColorScheme scheme) {
    if (_step == FlowStep.otpVerification) {
      return _buildOtpVerificationSection(
        "Verify OTP & Retrieve Business ID",
        _verifyRecoveryOtp,
        () => _findOutletAndSendOtp(isResend: true),
        scheme,
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFFFFFBEB),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFFDE68A)),
          ),
          child: const Row(
            children: [
              Icon(Icons.lightbulb_outline_rounded, color: Color(0xFFD97706), size: 22),
              SizedBox(width: 10),
              Expanded(
                child: Text(
                  "Forgot your Business ID? Enter your registered email or phone to search the cloud registry.",
                  style: TextStyle(color: Color(0xFF92400E), fontSize: 12.5, height: 1.3),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        _modernInputField(
          controller: _contactEmail,
          label: "Registered Email or Phone *",
          hint: "admin@hotel.com or +91 9876543210",
          icon: Icons.search_rounded,
          scheme: scheme,
        ),
        const SizedBox(height: 24),
        _buildActionButton(
          "Lookup Outlets & Send OTP",
          Icons.manage_search_rounded,
          scheme,
          _findOutletAndSendOtp,
        ),
      ],
    );
  }

  // ---------------- 4. FORM: RESTORE SNAPSHOT ----------------
  Widget _buildRestoreLocalForm(ColorScheme scheme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFFEFF6FF),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFBFDBFE)),
          ),
          child: Row(
            children: [
              Icon(Icons.folder_zip_outlined, color: scheme.primary, size: 22),
              const SizedBox(width: 10),
              const Expanded(
                child: Text(
                  "Select a .fambak backup and verify the outlet’s registered admin email to restore it on this workstation.",
                  style: TextStyle(color: Color(0xFF1E40AF), fontSize: 12.5),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        InkWell(
          onTap: _isRestoringLocalEnc ? null : _pickRestoreEncFile,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: _restoreEncName != null ? scheme.primary : const Color(0xFFCBD5E1),
                width: _restoreEncName != null ? 1.5 : 1.0,
              ),
            ),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: _restoreEncName != null ? const Color(0xFFDBEAFE) : const Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Icon(
                    _restoreEncName != null ? Icons.file_present_rounded : Icons.upload_file_rounded,
                    color: _restoreEncName != null ? scheme.primary : const Color(0xFF64748B),
                    size: 24,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _restoreEncName ?? "Click to browse secured .fambak archive",
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: _restoreEncName != null ? const Color(0xFF0F172A) : const Color(0xFF475569),
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        _restoreEncName != null
                            ? "${(_restoreEncBytes?.length ?? 0) ~/ 1024} KB · Secured outlet archive (.fambak)"
                            : "Supports Famalth proprietary secured outlet archives (.fambak)",
                        style: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                      ),
                    ],
                  ),
                ),
                OutlinedButton(
                  onPressed: _isRestoringLocalEnc ? null : _pickRestoreEncFile,
                  child: Text(_restoreEncName != null ? "Change" : "Browse"),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 18),
        _buildEmailVerificationCard(scheme),
        const SizedBox(height: 24),
        _buildActionButton(
          _isRestoringLocalEnc
              ? "Restoring Backup..."
              : (!_isEmailVerified
                  ? "Verify Email OTP to Unlock Restore"
                  : (_restoreEncName != null
                      ? "Restore Selected Backup (.fambak)"
                      : "Restore Backup (.fambak)")),
          _isEmailVerified ? Icons.restore_page_rounded : Icons.lock_outline_rounded,
          scheme,
          _isRestoringLocalEnc ? () {} : _restoreFromLocalEnc,
        ),
      ],
    );
  }

  // ---------------- SHARED UI COMPONENTS ----------------

  Widget _buildSectionTitle(String title, IconData icon, ColorScheme scheme) {
    return Row(
      children: [
        Icon(icon, size: 18, color: scheme.primary),
        const SizedBox(width: 8),
        Text(
          title,
          style: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0F172A),
            letterSpacing: -0.2,
          ),
        ),
      ],
    );
  }

  Widget _modernInputField({
    required TextEditingController controller,
    required String label,
    required String hint,
    required IconData icon,
    required ColorScheme scheme,
    bool readOnly = false,
    bool obscureText = false,
    bool required = true,
    bool isNumber = false,
    Widget? suffixIcon,
    TextInputAction textInputAction = TextInputAction.next,
    String? Function(String?)? validator,
  }) {
    return TextFormField(
      controller: controller,
      readOnly: readOnly,
      obscureText: obscureText,
      keyboardType: isNumber ? TextInputType.number : TextInputType.text,
      textInputAction: textInputAction,
      style: TextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w500,
        color: readOnly ? const Color(0xFF64748B) : const Color(0xFF0F172A),
      ),
      validator: validator ??
          (required
              ? (v) => v == null || v.trim().isEmpty ? "Required field" : null
              : null),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        labelStyle: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
        hintStyle: const TextStyle(fontSize: 13, color: Color(0xFF94A3B8)),
        prefixIcon: Icon(icon, size: 20, color: const Color(0xFF64748B)),
        suffixIcon: suffixIcon,
        filled: true,
        fillColor: readOnly ? const Color(0xFFF1F5F9) : const Color(0xFFF8FAFC),
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: scheme.primary, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFEF4444)),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFEF4444), width: 1.5),
        ),
      ),
    );
  }

  Widget _modernDropdown(ColorScheme scheme) {
    return DropdownButtonFormField<String>(
      isExpanded: true,
      initialValue: _outletType,
      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: Color(0xFF0F172A)),
      decoration: InputDecoration(
        labelText: "Business Type",
        labelStyle: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
        prefixIcon: const Icon(Icons.category_rounded, size: 20, color: Color(0xFF64748B)),
        filled: true,
        fillColor: const Color(0xFFF8FAFC),
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: scheme.primary, width: 1.5),
        ),
      ),
      items: const [
        DropdownMenuItem(value: 'HOTEL', child: Text('Hotel & Lodging')),
        DropdownMenuItem(value: 'RESTAURANT', child: Text('Restaurant & Dining')),
        DropdownMenuItem(value: 'CAFE', child: Text('Cafe & Bakery')),
        DropdownMenuItem(value: 'BAR', child: Text('Bar & Lounge')),
        DropdownMenuItem(value: 'MART', child: Text('Supermarket & Mart')),
        DropdownMenuItem(value: 'KIRANA', child: Text('Kirana & Grocery')),
        DropdownMenuItem(value: 'RETAIL', child: Text('Retail Store')),
        DropdownMenuItem(value: 'CLOTHES', child: Text('Apparel & Fashion')),
        DropdownMenuItem(value: 'SHOES', child: Text('Footwear Store')),
        DropdownMenuItem(value: 'MEDICAL', child: Text('Pharmacy & Medical')),
        DropdownMenuItem(value: 'WAREHOUSE', child: Text('Warehouse & Logistics')),
        DropdownMenuItem(value: 'PARTS', child: Text('Spare Parts Seller')),
        DropdownMenuItem(value: 'MACHINERY', child: Text('Industrial Machinery')),
        DropdownMenuItem(value: 'PETS', child: Text('Pet Care & Supplies')),
        DropdownMenuItem(value: 'SOFTWARE', child: Text('IT & Digital Services')),
      ],
      onChanged: (v) {
        if (v == null) return;
        setState(() {
          _outletType = v;
          if (_outletType == 'RETAIL' ||
              const {
                'MART',
                'KIRANA',
                'CLOTHES',
                'SHOES',
                'PARTS',
                'MACHINERY',
                'PETS',
                'SOFTWARE'
              }.contains(_outletType)) {
            _selectedModules = {'RETAIL', 'INVENTORY'};
            _businessModule = 'RETAIL';
          } else if (const {'RESTAURANT', 'CAFE', 'BAR'}.contains(_outletType)) {
            _selectedModules = {'RESTAURANT', 'INVENTORY'};
            _businessModule = 'RESTAURANT';
          } else if (_outletType == 'MEDICAL') {
            _selectedModules = {'CLINIC', 'INVENTORY'};
            _businessModule = 'CLINIC';
          } else if (_outletType == 'WAREHOUSE') {
            _selectedModules = {'INVENTORY'};
            _businessModule = 'INVENTORY';
          } else if (_outletType == 'HOTEL') {
            _selectedModules = {'RETAIL', 'RESTAURANT', 'INVENTORY', 'ACCOUNTING', 'HRMS'};
            _businessModule = 'ALL';
          }
        });
      },
    );
  }

  Widget _modernModuleSelector(ColorScheme scheme) {
    final displayTitle = ModuleCapability.formatDisplayModules(_businessModule);
    return InkWell(
      onTap: () => _showModuleSelectorModal(scheme),
      borderRadius: BorderRadius.circular(12),
      child: InputDecorator(
        decoration: InputDecoration(
          labelText: "Feature Set & Active Modules *",
          labelStyle: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
          floatingLabelBehavior: FloatingLabelBehavior.always,
          prefixIcon: const Icon(Icons.widgets_rounded, size: 20, color: Color(0xFF64748B)),
          filled: true,
          fillColor: const Color(0xFFF8FAFC),
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: BorderSide(color: scheme.primary, width: 1.5),
          ),
        ),
        child: Row(
          children: [
            Expanded(
              child: Text(
                displayTitle,
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: Color(0xFF0F172A)),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: scheme.primary.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.tune_rounded, size: 13, color: scheme.primary),
                  const SizedBox(width: 4),
                  Text(
                    'Select',
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: scheme.primary),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showModuleSelectorModal(ColorScheme scheme) {
    showDialog(
      context: context,
      builder: (ctx) {
        Set<String> tempSelected = Set.from(_selectedModules);
        if (tempSelected.isEmpty) {
          tempSelected = ModuleCapability.parseModules(_businessModule).where((m) => m != 'ALL').toSet();
        }

        final allModulesDef = [
          {
            'key': 'RETAIL',
            'name': 'Retail POS & Billing Counter',
            'desc': 'Counter POS, Fast Checkout, Customer App & Delivery Orders',
            'icon': Icons.point_of_sale_rounded,
            'color': const Color(0xFF10B981),
          },
          {
            'key': 'RESTAURANT',
            'name': 'Restaurant & Dining (KDS/KOTs)',
            'desc': 'Dine-In Tables, Captain Floor, KDS Kitchen Display & KOT History',
            'icon': Icons.restaurant_rounded,
            'color': Colors.orange,
          },
          {
            'key': 'INVENTORY',
            'name': 'Stock & Warehouse Management',
            'desc': 'Item Master, Stock Issue, Goods Receiving (GRN), PO & Suppliers',
            'icon': Icons.inventory_2_rounded,
            'color': Colors.blue,
          },
          {
            'key': 'CLINIC',
            'name': 'Clinic & OPD Healthcare',
            'desc': 'Doctor Appointments, Patient OPD Consultations & Pharmacy Stock',
            'icon': Icons.local_hospital_rounded,
            'color': const Color(0xFF0D9488),
          },
          {
            'key': 'ACCOUNTING',
            'name': 'Finance & Accounting Hub',
            'desc': 'Chart of Accounts, Journal/Payment Vouchers, Ledger & Balance Sheet',
            'icon': Icons.account_balance_rounded,
            'color': const Color(0xFF7C3AED),
          },
          {
            'key': 'HRMS',
            'name': 'HRMS & Staff Management',
            'desc': 'Employee Profiles, Shifts, Attendance Tracking & Monthly Payroll',
            'icon': Icons.badge_rounded,
            'color': const Color(0xFF6366F1),
          },
        ];

        return StatefulBuilder(
          builder: (context, setDialogState) {
            void applySinglePreset(String preset) {
              setDialogState(() {
                if (preset == 'ALL') {
                  tempSelected = {'RETAIL', 'RESTAURANT', 'INVENTORY', 'CLINIC', 'ACCOUNTING', 'HRMS'};
                } else if (preset == 'RETAIL') {
                  tempSelected = {'RETAIL'};
                } else if (preset == 'RETAIL_INVENTORY') {
                  tempSelected = {'RETAIL', 'INVENTORY'};
                } else if (preset == 'RESTAURANT') {
                  tempSelected = {'RESTAURANT'};
                } else if (preset == 'RESTAURANT_INVENTORY') {
                  tempSelected = {'RESTAURANT', 'INVENTORY'};
                } else if (preset == 'CLINIC') {
                  tempSelected = {'CLINIC'};
                } else if (preset == 'CLINIC_INVENTORY') {
                  tempSelected = {'CLINIC', 'INVENTORY'};
                } else if (preset == 'INVENTORY') {
                  tempSelected = {'INVENTORY'};
                } else if (preset == 'ACCOUNTING') {
                  tempSelected = {'ACCOUNTING'};
                } else if (preset == 'HRMS') {
                  tempSelected = {'HRMS'};
                }
              });
            }

            return Dialog(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 680, maxHeight: 720),
                child: Padding(
                  padding: const EdgeInsets.all(24.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: scheme.primary.withOpacity(0.1),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Icon(Icons.widgets_rounded, color: scheme.primary, size: 24),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: const [
                                Text(
                                  "Select Business Feature Modules",
                                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Color(0xFF0F172A)),
                                ),
                                SizedBox(height: 2),
                                Text(
                                  "Choose a single module or multiple modules for this business outlet",
                                  style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.close),
                            onPressed: () => Navigator.pop(context),
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      const Text(
                        "Quick Presets (Single Click):",
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF475569)),
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          ActionChip(
                            avatar: const Icon(Icons.point_of_sale_outlined, size: 14),
                            label: const Text('Retail POS Only', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('RETAIL'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.shopping_bag_outlined, size: 14),
                            label: const Text('POS + Stock', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('RETAIL_INVENTORY'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.restaurant_outlined, size: 14),
                            label: const Text('Restaurant Only', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('RESTAURANT'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.restaurant_menu_outlined, size: 14),
                            label: const Text('Restaurant + Stock', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('RESTAURANT_INVENTORY'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.local_hospital_outlined, size: 14),
                            label: const Text('Clinic / OPD Only', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('CLINIC'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.medical_services_outlined, size: 14),
                            label: const Text('Clinic + Pharmacy', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('CLINIC_INVENTORY'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.inventory_2_outlined, size: 14),
                            label: const Text('Inventory Only', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('INVENTORY'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.account_balance_outlined, size: 14),
                            label: const Text('Accounts Only', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('ACCOUNTING'),
                          ),
                          ActionChip(
                            avatar: const Icon(Icons.badge_outlined, size: 14),
                            label: const Text('HRMS Only', style: TextStyle(fontSize: 12)),
                            onPressed: () => applySinglePreset('HRMS'),
                          ),
                          ActionChip(
                            backgroundColor: const Color(0xFFEDE9FE),
                            avatar: const Icon(Icons.all_inclusive, size: 14, color: Color(0xFF7C3AED)),
                            label: const Text('All Modules', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF7C3AED))),
                            onPressed: () => applySinglePreset('ALL'),
                          ),
                        ],
                      ),
                      const Divider(height: 24),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            "Module Selection (${tempSelected.length} of ${allModulesDef.length} active):",
                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF1E293B)),
                          ),
                          Row(
                            children: [
                              TextButton(
                                onPressed: () {
                                  setDialogState(() {
                                    tempSelected = allModulesDef.map((m) => m['key'] as String).toSet();
                                  });
                                },
                                child: const Text('Select All', style: TextStyle(fontSize: 12)),
                              ),
                              TextButton(
                                onPressed: () {
                                  setDialogState(() {
                                    tempSelected.clear();
                                  });
                                },
                                child: const Text('Clear', style: TextStyle(fontSize: 12, color: Colors.grey)),
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Expanded(
                        child: ListView.separated(
                          shrinkWrap: true,
                          itemCount: allModulesDef.length,
                          separatorBuilder: (_, __) => const SizedBox(height: 8),
                          itemBuilder: (ctx, i) {
                            final m = allModulesDef[i];
                            final key = m['key'] as String;
                            final name = m['name'] as String;
                            final desc = m['desc'] as String;
                            final icon = m['icon'] as IconData;
                            final color = m['color'] as Color;
                            final isChecked = tempSelected.contains(key);

                            return InkWell(
                              onTap: () {
                                setDialogState(() {
                                  if (isChecked) {
                                    tempSelected.remove(key);
                                  } else {
                                    tempSelected.add(key);
                                  }
                                });
                              },
                              borderRadius: BorderRadius.circular(12),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                                decoration: BoxDecoration(
                                  color: isChecked ? color.withOpacity(0.06) : const Color(0xFFF8FAFC),
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: isChecked ? color : const Color(0xFFE2E8F0),
                                    width: isChecked ? 1.5 : 1,
                                  ),
                                ),
                                child: Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(8),
                                      decoration: BoxDecoration(
                                        color: isChecked ? color : const Color(0xFFE2E8F0),
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      child: Icon(icon, size: 20, color: isChecked ? Colors.white : const Color(0xFF64748B)),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            name,
                                            style: TextStyle(
                                              fontSize: 13,
                                              fontWeight: FontWeight.bold,
                                              color: isChecked ? const Color(0xFF0F172A) : const Color(0xFF64748B),
                                            ),
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            desc,
                                            style: const TextStyle(fontSize: 11, color: Color(0xFF64748B)),
                                          ),
                                        ],
                                      ),
                                    ),
                                    Checkbox(
                                      value: isChecked,
                                      activeColor: color,
                                      onChanged: (val) {
                                        setDialogState(() {
                                          if (val == true) {
                                            tempSelected.add(key);
                                          } else {
                                            tempSelected.remove(key);
                                          }
                                        });
                                      },
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                      const SizedBox(height: 16),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          OutlinedButton(
                            onPressed: () => Navigator.pop(context),
                            child: const Text('Cancel'),
                          ),
                          const SizedBox(width: 12),
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: scheme.primary,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            icon: const Icon(Icons.check, size: 18),
                            label: const Text('Confirm Modules', style: TextStyle(fontWeight: FontWeight.bold)),
                            onPressed: () {
                              if (tempSelected.isEmpty) {
                                tempSelected.add('RETAIL');
                              }
                              setState(() {
                                _selectedModules = Set.from(tempSelected);
                                if (_selectedModules.length == allModulesDef.length) {
                                  _businessModule = 'ALL';
                                } else if (_selectedModules.length == 1) {
                                  _businessModule = _selectedModules.first;
                                } else {
                                  _businessModule = _selectedModules.join(',');
                                }
                              });
                              Navigator.pop(context);
                            },
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }

  Widget _buildOtpVerificationSection(
      String buttonLabel, VoidCallback onSubmit, VoidCallback onResend, ColorScheme scheme) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFFF0FDF4),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFBBF7D0)),
          ),
          child: const Row(
            children: [
              Icon(Icons.mark_email_read_rounded, color: Color(0xFF16A34A), size: 22),
              SizedBox(width: 12),
              Expanded(
                child: Text(
                  "A verification code has been dispatched. Enter it below to complete authentication.",
                  style: TextStyle(color: Color(0xFF166534), fontSize: 13),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        _modernInputField(
          controller: _otpCode,
          label: "6-Digit Passcode *",
          hint: "123456",
          icon: Icons.pin_outlined,
          isNumber: true,
          scheme: scheme,
          validator: (v) => v == null || v.length < 4 ? "Invalid OTP code" : null,
        ),
        const SizedBox(height: 12),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            TextButton.icon(
              onPressed: () => setState(() => _step = FlowStep.initial),
              icon: const Icon(Icons.arrow_back_rounded, size: 16),
              label: const Text("Edit Details"),
            ),
            TextButton.icon(
              onPressed: _isLoading ? null : onResend,
              icon: const Icon(Icons.refresh_rounded, size: 16),
              label: const Text("Resend Code"),
            ),
          ],
        ),
        const SizedBox(height: 16),
        _buildActionButton(buttonLabel, Icons.check_circle_rounded, scheme, onSubmit),
      ],
    );
  }

  Widget _buildActionButton(String label, IconData icon, ColorScheme scheme, VoidCallback onPressed) {
    return SizedBox(
      width: double.infinity,
      height: 50,
      child: FilledButton.icon(
        style: FilledButton.styleFrom(
          backgroundColor: scheme.primary,
          elevation: 2,
          shadowColor: scheme.primary.withValues(alpha: 0.4),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
        onPressed: (_isLoading || _isRestoringLocalEnc) ? null : onPressed,
        icon: (_isLoading || _isRestoringLocalEnc)
            ? const SizedBox(
                height: 20,
                width: 20,
                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
              )
            : Icon(icon, size: 20),
        label: (_isLoading || _isRestoringLocalEnc)
            ? const SizedBox.shrink()
            : Text(
                label,
                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
              ),
      ),
    );
  }

  // ================= MODALS & DIALOGS =================

  void _showLinkCompleteDialog() {
    final scheme = Theme.of(context).colorScheme;
    final didRestore = _supportsSetupRestore && _restoreDatabaseOnLink;
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (context) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Row(
          children: [
            const Icon(Icons.check_circle_rounded, color: Color(0xFF16A34A), size: 28),
            const SizedBox(width: 12),
            Text(didRestore ? "System Restored & Linked" : "Workstation Linked Successfully"),
          ],
        ),
        content: Text(
          didRestore
              ? "The database backup was restored with migrations applied and this outlet is ready."
              : "Your workstation has been linked directly to this outlet without modifying existing database records.",
          style: const TextStyle(color: Color(0xFF475569)),
        ),
        actions: [
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: scheme.primary,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            onPressed: () {
              Navigator.pushAndRemoveUntil(
                context,
                MaterialPageRoute(builder: (context) => const LoginScreen()),
                (route) => false,
              );
            },
            child: const Text("Proceed to Login"),
          ),
        ],
      ),
    );
  }

  Future<void> _showRecoveredOutletsDialog(List<dynamic> outlets) async {
    final scheme = Theme.of(context).colorScheme;
    int? selectedIndex = outlets.length == 1 ? 0 : null;

    await showDialog(
      context: context,
      barrierDismissible: false,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) {
          return AlertDialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
            title: Row(
              children: [
                Icon(Icons.fact_check_rounded, color: scheme.primary),
                const SizedBox(width: 12),
                const Text('Select Business Outlet', style: TextStyle(fontWeight: FontWeight.bold)),
              ],
            ),
            content: SizedBox(
              width: 480,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFEFF6FF),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFDBEAFE)),
                    ),
                    child: const Text(
                      "The following business outlets were located under your verified account. Choose the outlet to link to this workstation:",
                      style: TextStyle(color: Color(0xFF1E40AF), fontSize: 12.5),
                    ),
                  ),
                  const SizedBox(height: 16),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 320),
                    child: Container(
                      decoration: BoxDecoration(
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: ListView.separated(
                        shrinkWrap: true,
                        itemCount: outlets.length,
                        separatorBuilder: (_, __) => const Divider(height: 1, color: Color(0xFFE2E8F0)),
                        itemBuilder: (context, index) {
                          final outlet = outlets[index];
                          final code = outlet['outlet_code'] ?? 'UNKNOWN';
                          final name = outlet['property_name'] ?? 'Unknown Outlet';
                          final isSelected = selectedIndex == index;

                          return InkWell(
                            onTap: () => setDialogState(() => selectedIndex = index),
                            child: Container(
                              color: isSelected ? const Color(0xFFEFF6FF) : Colors.transparent,
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              child: Row(
                                children: [
                                  Icon(
                                    isSelected
                                        ? Icons.radio_button_checked_rounded
                                        : Icons.radio_button_off_rounded,
                                    color: isSelected ? scheme.primary : const Color(0xFF94A3B8),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          name,
                                          style: TextStyle(
                                            fontWeight: isSelected ? FontWeight.w700 : FontWeight.w600,
                                            color: const Color(0xFF0F172A),
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          "ID: $code",
                                          style: const TextStyle(
                                            color: Color(0xFF64748B),
                                            fontSize: 12,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text("Cancel"),
              ),
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: scheme.primary,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                onPressed: selectedIndex == null
                    ? null
                    : () {
                        final selectedCode = outlets[selectedIndex!]['outlet_code'];
                        Navigator.pop(context);
                        setState(() {
                          _outletCode.text = selectedCode;
                          _mode = SetupMode.existingClient;
                          _step = FlowStep.initial;
                          _forgotPinMode = false;
                        });
                      },
                child: const Text("Use Selected Outlet"),
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _showCredentialsDialog(
      String outletCode, String username, String password, {bool sheetPending = false}) async {
    final scheme = Theme.of(context).colorScheme;
    final String exportText =
        "=== SYSTEM SETUP CREDENTIALS ===\nDate: ${DateTime.now().toString().split('.')[0]}\nBusiness ID: $outletCode\nAdmin Username: $username\nAdmin Password: $password\n================================\nPlease keep this file secure.";

    return showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (BuildContext context) {
        bool hasSaved = false;
        return StatefulBuilder(
          builder: (context, setState) {
            return AlertDialog(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
              title: const Row(
                children: [
                  Icon(Icons.verified_rounded, color: Color(0xFF16A34A), size: 30),
                  SizedBox(width: 12),
                  Text('Setup Complete & Credentials Ready', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
                ],
              ),
              content: SizedBox(
                width: 480,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEFF6FF),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFBFDBFE)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.mark_email_read_rounded, color: Color(0xFF2563EB), size: 22),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              _contactEmail.text.trim().isNotEmpty
                                  ? "Login credentials have been sent to: ${_contactEmail.text.trim()}"
                                  : "Credentials generated. Please save or copy them before logging in.",
                              style: const TextStyle(color: Color(0xFF1E40AF), fontSize: 12.5, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (sheetPending) ...[
                      const SizedBox(height: 12),
                      const Text('Outlet saved. Google Sheets sync is pending.'),
                    ],
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFFFBEB),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFFDE68A)),
                      ),
                      child: const Row(
                        children: [
                          Icon(Icons.warning_amber_rounded, color: Color(0xFFD97706), size: 22),
                          SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              "Save these credentials now. The password is encrypted and cannot be displayed again.",
                              style: TextStyle(color: Color(0xFF92400E), fontSize: 12.5),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                      ),
                      child: Column(
                        children: [
                          _credentialRow('Business ID', outletCode),
                          const Divider(height: 20, color: Color(0xFFE2E8F0)),
                          _credentialRow('Username', username),
                          const Divider(height: 20, color: Color(0xFFE2E8F0)),
                          _credentialRow('Password', password),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              actionsPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 18),
              actions: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        OutlinedButton.icon(
                          onPressed: () {
                            Clipboard.setData(ClipboardData(text: exportText));
                            setState(() => hasSaved = true);
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Credentials copied to clipboard!'),
                                backgroundColor: Color(0xFF059669),
                              ),
                            );
                          },
                          icon: const Icon(Icons.copy_rounded, size: 18),
                          label: const Text("Copy"),
                        ),
                        const SizedBox(width: 10),
                        OutlinedButton.icon(
                          onPressed: () async {
                            try {
                              final success = await saveOrDownloadTextFile(
                                filename: 'Admin_Credentials_$outletCode.txt',
                                content: exportText,
                              );
                              setState(() => hasSaved = true);
                              if (!context.mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(success
                                      ? 'Credentials file downloaded successfully (.txt)!'
                                      : 'Credentials copied to clipboard.'),
                                  backgroundColor: const Color(0xFF059669),
                                ),
                              );
                            } catch (_) {
                              setState(() => hasSaved = true);
                            }
                          },
                          icon: const Icon(Icons.download_rounded, size: 18),
                          label: const Text("Save File (.txt)"),
                        ),
                      ],
                    ),
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: scheme.primary,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      onPressed: hasSaved
                          ? () => Navigator.pushReplacement(
                                context,
                                MaterialPageRoute(
                                  builder: (context) => LoginScreen(
                                    initialOutletCode: outletCode,
                                    initialUsername: username,
                                    initialPassword: password,
                                    initialRole: 'ADMIN',
                                  ),
                                ),
                              )
                          : null,
                      icon: const Icon(Icons.arrow_forward_rounded, size: 18),
                      label: const Text("Continue to Login"),
                    ),
                  ],
                ),
              ],
            );
          },
        );
      },
    );
  }

  Widget _credentialRow(String label, String value) {
    return Row(
      children: [
        SizedBox(
          width: 110,
          child: Text(
            label,
            style: const TextStyle(
              color: Color(0xFF64748B),
              fontWeight: FontWeight.w600,
              fontSize: 13,
            ),
          ),
        ),
        Expanded(
          child: SelectableText(
            value,
            style: const TextStyle(
              fontWeight: FontWeight.w700,
              fontSize: 15,
              color: Color(0xFF0F172A),
              letterSpacing: 0.5,
            ),
          ),
        ),
      ],
    );
  }
}

class _ModeOption {
  final SetupMode mode;
  final String label;
  final IconData icon;

  const _ModeOption({
    required this.mode,
    required this.label,
    required this.icon,
  });
}
