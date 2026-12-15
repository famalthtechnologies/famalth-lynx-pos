import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter/foundation.dart';
import 'dart:convert';
import 'dart:io';
import 'package:retailpos/screens/recovery/backup_service.dart';
import 'package:provider/provider.dart';
import 'package:printing/printing.dart';

import '../../controllers/settings/app_branding_controller.dart';
import '../../controllers/settings/system_settings_controller.dart';
import '../../controllers/settings/theme_controller.dart';
import '../../controllers/settings/ui_preferences_controller.dart';
import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';
import '../../core/config/app_brand.dart';
import '../../core/config/app_config.dart';
import '../../core/config/date_time_service.dart';
import '../../core/utils/timezone_utils.dart';
import '../../core/theme/app_theme.dart';
import '../../core/settings/local_preferences.dart';
import '../../core/currency/currency_service.dart';
import '../../models/auth/permission_service.dart';
import '../../models/inventory/billing_charge_model.dart';
import '../../models/inventory/settings/system_settings_model.dart';
import '../../models/settings/app_branding_model.dart';
import '../../core/printing/device_printer_routing.dart';
import '../../controllers/sales/sales_controller.dart';
import '../../controllers/public/outlet_controller.dart';
import '../../core/permissions/module_capability.dart';
import '../../widgets/storage_backup_card.dart';
import 'document_sequence_screen.dart';
import 'commission_rules_screen.dart';
import 'happy_hour_config_screen.dart';
import 'bill_value_promo_config_screen.dart';
import 'property_info_screen.dart';
import 'vendor_marketplace_settings_screen.dart';
import 'outlet_detail_modification_screen.dart';
import 'outlet_hierarchy_linking_screen.dart';
import 'receipt_template_designer_screen.dart';
import 'tax_group_setup_screen.dart';
import 'payment_gateways_screen.dart';
import '../../models/inventory/tax_group_model.dart';
import '../../controllers/public/outlet_controller.dart';
import '../../core/auth/token_storage.dart';
import '../dashboard/server_config_screen.dart';
import '../dashboard/cloud_migration_screen.dart';
import 'package:file_picker/file_picker.dart';
import '../../widgets/app_setup_qr_dialog.dart';
import '../../widgets/relationship_manager_card.dart';

class CountryPreset {
  final String name;
  final String symbol;
  final String code;
  final String timezone;
  final String label;

  const CountryPreset({
    required this.name,
    required this.symbol,
    required this.code,
    required this.timezone,
    required this.label,
  });
}

class SettingsScreen extends StatefulWidget {
  final int initialIndex;
  const SettingsScreen({super.key, this.initialIndex = 0});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> with TickerProviderStateMixin {
  TabController? _tabController;
  int _currentTabIndex = 0;

  void _initTabController(int count, [int? targetIndex]) {
    final prevIndex = targetIndex ?? _tabController?.index ?? _currentTabIndex;
    _tabController?.removeListener(_handleTabSelection);
    _tabController?.dispose();
    final newIndex = prevIndex.clamp(0, count - 1);
    _tabController = TabController(
      length: count,
      vsync: this,
      initialIndex: newIndex,
    );
    _currentTabIndex = newIndex;
    _tabController!.addListener(_handleTabSelection);
  }

  void _handleTabSelection() {
    if (_tabController != null && !_tabController!.indexIsChanging) {
      _currentTabIndex = _tabController!.index;
      // Reload system settings dynamically when switching to Security & Gateways tab
      if (_currentTabIndex == 1 && mounted) {
        context.read<SystemSettingsController>().load();
      }
    }
  }

  String _currentMachineId = LocalPreferences.getSystemHardwareId();
  bool _oldStyleBilling = false;
  static const List<CountryPreset> _countryPresets = [
    CountryPreset(
      name: 'India',
      symbol: '₹',
      code: 'INR',
      timezone: 'Asia/Kolkata',
      label: '🇮🇳 India (INR - ₹)',
    ),
    CountryPreset(
      name: 'United States',
      symbol: '\$',
      code: 'USD',
      timezone: 'America/New_York',
      label: '🇺🇸 United States (USD - \$)',
    ),
    CountryPreset(
      name: 'China',
      symbol: '¥',
      code: 'CNY',
      timezone: 'Asia/Shanghai',
      label: 'China (CNY - ¥)',
    ),
    CountryPreset(
      name: 'Japan',
      symbol: '¥',
      code: 'JPY',
      timezone: 'Asia/Tokyo',
      label: 'Japan (JPY - ¥)',
    ),
    CountryPreset(
      name: 'Germany',
      symbol: '€',
      code: 'EUR',
      timezone: 'Europe/Berlin',
      label: 'Germany (EUR - €)',
    ),
    CountryPreset(
      name: 'France',
      symbol: '€',
      code: 'EUR',
      timezone: 'Europe/Paris',
      label: 'France (EUR - €)',
    ),
    CountryPreset(
      name: 'Italy',
      symbol: '€',
      code: 'EUR',
      timezone: 'Europe/Rome',
      label: 'Italy (EUR - €)',
    ),
    CountryPreset(
      name: 'Russia',
      symbol: '₽',
      code: 'RUB',
      timezone: 'Europe/Moscow',
      label: 'Russia (RUB - ₽)',
    ),
    CountryPreset(
      name: 'Eurozone',
      symbol: '€',
      code: 'EUR',
      timezone: 'Europe/Paris',
      label: '🇪🇺 Eurozone (EUR - €)',
    ),
    CountryPreset(
      name: 'United Kingdom',
      symbol: '£',
      code: 'GBP',
      timezone: 'Europe/London',
      label: '🇬🇧 United Kingdom (GBP - £)',
    ),
    CountryPreset(
      name: 'United Arab Emirates',
      symbol: 'AED',
      code: 'AED',
      timezone: 'Asia/Dubai',
      label: '🇦🇪 United Arab Emirates (AED)',
    ),
    CountryPreset(
      name: 'Kenya',
      symbol: 'KSh',
      code: 'KES',
      timezone: 'Africa/Nairobi',
      label: '🇰🇪 Kenya (KES - KSh)',
    ),
    CountryPreset(
      name: 'Canada',
      symbol: '\$',
      code: 'CAD',
      timezone: 'America/Toronto',
      label: '🇨🇦 Canada (CAD - \$)',
    ),
    CountryPreset(
      name: 'Australia',
      symbol: '\$',
      code: 'AUD',
      timezone: 'Australia/Sydney',
      label: '🇦🇺 Australia (AUD - \$)',
    ),
    CountryPreset(
      name: 'Singapore',
      symbol: '\$',
      code: 'SGD',
      timezone: 'Asia/Singapore',
      label: '🇸🇬 Singapore (SGD - \$)',
    ),
    CountryPreset(
      name: 'Saudi Arabia',
      symbol: 'SAR',
      code: 'SAR',
      timezone: 'Asia/Riyadh',
      label: '🇸🇦 Saudi Arabia (SAR)',
    ),
    CountryPreset(
      name: 'South Africa',
      symbol: 'R',
      code: 'ZAR',
      timezone: 'Africa/Johannesburg',
      label: '🇿🇦 South Africa (ZAR - R)',
    ),
    CountryPreset(
      name: 'Nigeria',
      symbol: '₦',
      code: 'NGN',
      timezone: 'Africa/Lagos',
      label: '🇳🇬 Nigeria (NGN - ₦)',
    ),
    CountryPreset(
      name: 'Philippines',
      symbol: '₱',
      code: 'PHP',
      timezone: 'Asia/Manila',
      label: '🇵🇭 Philippines (PHP - ₱)',
    ),
  ];
  static const _taxModes = [
    'CGST_SGST',
    'IGST',
    'US_SALES_TAX',
    'COMPOSITE',
    'VAT',
    'VAT_CTL',
    'VAT_ONLY',
    'CESS',
    'CUSTOM',
    'NONE',
  ];
  static const _taxTypes = ['GST', 'VAT', 'SALES_TAX', 'US_SALES_TAX', 'CESS', 'OTHER'];
  static const _printModes = [
    'PRINT_DIALOG',
    'ASK_BEFORE_PRINT',
    'DIRECT_DEFAULT',
  ];
  List<Printer> _printers = const [];
  bool _loadingPrinters = false;
  bool _showNotifications = true;
  bool _showExpiryAlerts = true;
  bool _requireDepartmentForNonStockable = false;
  String _currentActiveModule = 'ALL';
  Set<String> _selectedCustomModules = {};
  bool _didLoadBranding = false;
  bool _isCreatingEncBackup = false;
  bool _isCreatingFambakBackup = false;
  AppBrandingModel _branding = AppBrandingModel.defaults();
  List<Map<String, dynamic>> _settingsSaleSources = [];
  List<Map<String, dynamic>> _settingsPaymentMethods = [];
  bool _loadingSettingsData = false;

  bool get _isAdmin => PermissionService.user?.role == 'ADMIN';

  int _calculateTabCount(String? module) {
    final showBillingAndPrint = ModuleCapability.hasBilling(module) ||
        ModuleCapability.hasRetail(module) ||
        ModuleCapability.hasRestaurant(module) ||
        ModuleCapability.hasClinic(module);
    final showShortcuts = ModuleCapability.hasBilling(module) || ModuleCapability.hasRetail(module);
    final showSaleAndPayment = ModuleCapability.hasBilling(module) || ModuleCapability.hasRetail(module);
    final showPromosAndConfigs = ModuleCapability.hasBilling(module) || ModuleCapability.hasRetail(module);
    final showMarketplace = ModuleCapability.hasRetail(module) || ModuleCapability.hasInventory(module);
    int count = 5; // Operations, Security, Appearance, Branding, Business Module
    if (showBillingAndPrint) count++;
    if (showShortcuts) count++;
    if (showSaleAndPayment) count++;
    if (showPromosAndConfigs) count++;
    if (showMarketplace) count++;
    return count;
  }

  @override
  void initState() {
    super.initState();
    _currentTabIndex = widget.initialIndex;
    final count = _calculateTabCount(_currentActiveModule);
    _initTabController(count, widget.initialIndex);
    Future.microtask(() => context.read<SystemSettingsController>().load());
    Future.microtask(
        () => context.read<AppBrandingController>().loadFromServer());
    Future.microtask(_loadPrinters);
    Future.microtask(_loadLocalPreferences);
    Future.microtask(_loadSettingsData);
  }

  @override
  void dispose() {
    _tabController?.removeListener(_handleTabSelection);
    _tabController?.dispose();
    super.dispose();
  }

  Future<void> _loadLocalPreferences() async {
    final showNotifications = await LocalPreferences.getShowNotifications();
    final showExpiryAlerts = await LocalPreferences.getShowExpiryAlerts();
    final requireDept = await LocalPreferences.getRequireDepartmentForNonStockable();
    final machineId = await LocalPreferences.getMachineId();
    final userMap = await TokenStorage.getUser();
    final storedMod = await TokenStorage.getBusinessModule();
    final rawMod = storedMod.isNotEmpty
        ? storedMod
        : (userMap?['business_module'] ?? userMap?['outlet_module'] ?? '').toString().trim().toUpperCase();
    final oType = (userMap?['outlet_type'] ?? '').toString().trim().toUpperCase();
    String mod = rawMod;
    if (mod.isEmpty) {
      if (oType == 'RETAIL' ||
          oType == 'RETAIL STORE' ||
          const {'MART', 'KIRANA', 'CLOTHES', 'SHOES', 'PARTS', 'MACHINERY', 'PETS', 'SOFTWARE', 'SUPERMARKET', 'SHOP'}.contains(oType)) {
        mod = 'RETAIL';
      } else if (const {'RESTAURANT', 'CAFE', 'BAR', 'DINING'}.contains(oType)) {
        mod = 'RESTAURANT';
      } else if (const {'CLINIC', 'HOSPITAL', 'DOCTOR', 'MEDICAL'}.contains(oType)) {
        mod = 'CLINIC';
      } else if (const {'WAREHOUSE', 'LOGISTICS', 'INVENTORY'}.contains(oType)) {
        mod = 'INVENTORY';
      } else {
        mod = 'RETAIL';
      }
    }
    if (!mounted) return;
    setState(() {
      _showNotifications = showNotifications;
      _showExpiryAlerts = showExpiryAlerts;
      _requireDepartmentForNonStockable = requireDept;
      _currentActiveModule = mod;
      _selectedCustomModules = ModuleCapability.parseModules(mod).where((m) => m != 'ALL').toSet();
      _currentMachineId = machineId;
    });
    try {
      final prefs = await SharedPreferences.getInstance();
      final oldStyle = prefs.getBool('pos_old_style_billing') ?? false;
      if (mounted) {
        setState(() => _oldStyleBilling = oldStyle);
      }
    } catch (_) {}
  }

  String getMachineBillPrinter(SystemSettings s, String machineId) {
    final mKey = machineId.trim().toUpperCase();
    final machineData = s.devicePrinterMappings[mKey] is Map
        ? s.devicePrinterMappings[mKey]
        : s.devicePrinterMappings['DEFAULT'];
    if (machineData is Map) {
      return (machineData['bill_printer'] ?? '').toString();
    }
    return '';
  }

  void setMachineBillPrinter(SystemSettings s, String machineId, String printerName) {
    final mKey = machineId.trim().toUpperCase();
    final current = s.devicePrinterMappings[mKey] is Map
        ? Map<String, dynamic>.from(s.devicePrinterMappings[mKey])
        : <String, dynamic>{};
    current['bill_printer'] = printerName;
    s.devicePrinterMappings[mKey] = current;
  }

  String getMachineTokenPrinter(SystemSettings s, String machineId, String station) {
    final mKey = machineId.trim().toUpperCase();
    final machineData = s.devicePrinterMappings[mKey] is Map
        ? s.devicePrinterMappings[mKey]
        : s.devicePrinterMappings['DEFAULT'];
    if (machineData is Map && machineData['tokens'] is Map) {
      final tokensMap = Map<String, dynamic>.from(machineData['tokens']);
      return (tokensMap[station] ?? '').toString();
    }
    return '';
  }

  void setMachineTokenPrinter(SystemSettings s, String machineId, String station, String printerName) {
    final mKey = machineId.trim().toUpperCase();
    final currentMachine = s.devicePrinterMappings[mKey] is Map
        ? Map<String, dynamic>.from(s.devicePrinterMappings[mKey])
        : <String, dynamic>{};
    final currentTokens = currentMachine['tokens'] is Map
        ? Map<String, dynamic>.from(currentMachine['tokens'])
        : <String, dynamic>{};
    currentTokens[station] = printerName;
    currentMachine['tokens'] = currentTokens;
    s.devicePrinterMappings[mKey] = currentMachine;
  }

  Future<void> _openFavoritesManager() async {
    final favorites = (await LocalPreferences.getFavoriteDrawerItems()).toSet();
    final allFeatures = [
      {'label': 'Purchase Order', 'category': 'Operations'},
      {'label': 'Item Request', 'category': 'Operations'},
      {'label': 'Receive from Vendor', 'category': 'Operations'},
      {'label': 'Retail Sales', 'category': 'Operations'},
      {'label': 'Stock Dispatch', 'category': 'Operations'},
      {'label': 'Stock Transfer', 'category': 'Operations'},
      {'label': 'Stock Adjustment', 'category': 'Operations'},
      {'label': 'Master Items', 'category': 'Masters'},
      {'label': 'Departments', 'category': 'Masters'},
      {'label': 'Vendors / Suppliers', 'category': 'Masters'},
      {'label': 'Customers / Debtors', 'category': 'Masters'},
      {'label': 'Stock View', 'category': 'Stock View'},
      {'label': 'Reports', 'category': 'Reports'},
      {'label': 'System Settings', 'category': 'System'},
    ];

    if (!mounted) return;

    showDialog(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            final theme = Theme.of(context);
            final isDark = theme.brightness == Brightness.dark;

            return AlertDialog(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              title: const Row(
                children: [
                  Icon(Icons.star_rounded, color: Color(0xFFFFB800)),
                  SizedBox(width: 8),
                  Text('Navigation Favorites', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                ],
              ),
              content: SizedBox(
                width: 420,
                height: 440,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Check the features you want pinned directly to the top FAVORITES section in your sidebar drawer:',
                      style: TextStyle(fontSize: 12, color: isDark ? Colors.white70 : const Color(0xFF64748B)),
                    ),
                    const SizedBox(height: 10),
                    Expanded(
                      child: ListView(
                        children: allFeatures.map((item) {
                          final label = item['label']!;
                          final category = item['category']!;
                          final isFav = favorites.contains(label);

                          return CheckboxListTile(
                            dense: true,
                            value: isFav,
                            activeColor: const Color(0xFFFFB800),
                            title: Text(label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                            subtitle: Text(category, style: const TextStyle(fontSize: 11)),
                            onChanged: (val) async {
                              setDialogState(() {
                                if (isFav) {
                                  favorites.remove(label);
                                } else {
                                  favorites.add(label);
                                }
                              });
                              await LocalPreferences.setFavoriteDrawerItems(favorites.toList());
                            },
                          );
                        }).toList(),
                      ),
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: const Text('Save & Done', style: TextStyle(fontWeight: FontWeight.bold)),
                ),
              ],
            );
          },
        );
      },
    );
  }

  Future<void> _loadPrinters() async {
    setState(() => _loadingPrinters = true);
    try {
      final printers = await Printing.listPrinters();
      if (!mounted) return;

      final Set<String> seen = {};
      final List<Printer> uniquePrinters = [];
      for (final p in printers) {
        final key = (p.url.isNotEmpty ? p.url : p.name).trim().toLowerCase();
        final nameKey = p.name.trim().toLowerCase();
        if (nameKey.isNotEmpty && !seen.contains(key) && !seen.contains(nameKey)) {
          seen.add(key);
          seen.add(nameKey);
          uniquePrinters.add(p);
        }
      }

      setState(() => _printers = uniquePrinters);
    } catch (_) {
      if (!mounted) return;
      setState(() => _printers = const []);
    } finally {
      if (mounted) {
        setState(() => _loadingPrinters = false);
      }
    }
  }

  Future<void> _pickBackgroundImage() async {
    try {
      final result = await FilePicker.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['png', 'jpg', 'jpeg', 'webp'],
        withData: true,
      );

      if (result != null && result.files.isNotEmpty) {
        final file = result.files.single;
        String? base64Image;

        if (file.bytes != null && file.bytes!.isNotEmpty) {
          final ext = (file.extension ?? 'png').toLowerCase();
          final mime = ext == 'jpg' ? 'jpeg' : ext;
          base64Image = 'data:image/$mime;base64,${base64Encode(file.bytes!)}';
        } else if (file.path != null && file.path!.isNotEmpty && !kIsWeb) {
          final ioFile = File(file.path!);
          if (ioFile.existsSync()) {
            final bytes = ioFile.readAsBytesSync();
            final ext = (file.extension ?? 'png').toLowerCase();
            final mime = ext == 'jpg' ? 'jpeg' : ext;
            base64Image = 'data:image/$mime;base64,${base64Encode(bytes)}';
          }
        }

        if (base64Image != null && base64Image.isNotEmpty) {
          setState(() {
            _branding = _branding.copyWith(homeBgImagePath: base64Image);
          });
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to pick image: $e')),
        );
      }
    }
  }

  Future<void> _showClearTransactionDataDialog() async {
    final modules = [
      {'key': 'SALES', 'label': 'Sales & Invoices'},
      {'key': 'INVENTORY', 'label': 'Stock Ledger'},
      {'key': 'PURCHASES', 'label': 'Purchases & GRNs'},
      {'key': 'FINANCE', 'label': 'Expenses & Cash'},
      {'key': 'HRMS', 'label': 'Attendance & Payroll'},
      {'key': 'CLINIC', 'label': 'Clinic & OPD Visits'},
      {'key': 'AUDIT_LOGS', 'label': 'Audit Logs'},
    ];

    final masterModules = [
      {'key': 'RETAIL_MASTERS', 'label': 'Retail Masters'},
      {'key': 'HR_MASTERS', 'label': 'HR & Payroll Masters (Incl. Employees)'},
      {'key': 'CLINIC_MASTERS', 'label': 'Clinic Masters'},
      {'key': 'RESTAURANT_MASTERS', 'label': 'Restaurant Masters'},
      {'key': 'USERS', 'label': 'Users (Excl. admin_<outlet>)'},
    ];

    final selectedModules = {'SALES', 'INVENTORY', 'PURCHASES', 'FINANCE', 'HRMS', 'CLINIC', 'AUDIT_LOGS'};
    String dateFilterType = 'OLDER_THAN';
    int olderThanYears = 5;
    DateTime? startDate;
    DateTime? endDate;
    bool createBackupFirst = true;
    bool emailBackupToOperator = true;
    bool resetSettingsToDefault = false;
    String recipientEmail = '';
    final confirmController = TextEditingController();

    int previewRecordCount = 0;
    List<Map<String, dynamic>> previewBreakdown = [];
    bool isPreviewLoading = false;
    String? previewError;
    bool hasStartedInitialFetch = false;
    bool isFetching = false;
    String? dialogAlertMessage;
    String dialogAlertType = 'ERROR';
    bool isPurgeInProgress = false;

    try {
      final user = await TokenStorage.getUser();
      if (user != null && user['email'] != null) {
        recipientEmail = user['email'].toString();
      }
    } catch (_) {}

    await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            void fetchPreview() async {
              if (isFetching) return;
              isFetching = true;
              setDialogState(() {
                isPreviewLoading = true;
                previewError = null;
              });
              try {
                final preview = await BackupService.previewRetentionPurge(
                  dateFilterType: dateFilterType,
                  olderThanYears: olderThanYears,
                  startDate: startDate,
                  endDate: endDate,
                  modules: selectedModules.toList(),
                );
                if (dialogContext.mounted) {
                  setDialogState(() {
                    previewRecordCount = (preview['totalMatchingRecords'] as num?)?.toInt() ?? 0;
                    final rawBd = (preview['breakdown'] as List?) ?? [];
                    previewBreakdown = rawBd.map((e) => Map<String, dynamic>.from(e as Map)).toList();
                    isPreviewLoading = false;
                  });
                }
              } catch (e) {
                if (dialogContext.mounted) {
                  setDialogState(() {
                    previewError = e.toString();
                    dialogAlertMessage = e.toString().replaceFirst('Exception: ', '');
                    dialogAlertType = 'ERROR';
                    isPreviewLoading = false;
                  });
                }
              } finally {
                isFetching = false;
              }
            }

            if (!hasStartedInitialFetch) {
              hasStartedInitialFetch = true;
              Future.microtask(fetchPreview);
            }

            return Dialog(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 580),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 44,
                            height: 44,
                            decoration: BoxDecoration(
                              color: Colors.red.withValues(alpha: 0.1),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Icon(Icons.auto_delete_rounded, color: Colors.red, size: 24),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  'Data Retention & Scoped Purge',
                                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 17),
                                ),
                                Text(
                                  'Manage statutory retention policy or prune historical transactions',
                                  style: TextStyle(color: Colors.grey.shade600, fontSize: 12),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.close),
                            onPressed: isPurgeInProgress ? null : () => Navigator.pop(dialogContext, false),
                          ),
                        ],
                      ),
                      const SizedBox(height: 18),

                      // INLINE DIALOG ALERT / STATUS BANNER
                      if (dialogAlertMessage != null) ...[
                        Container(
                          margin: const EdgeInsets.only(bottom: 14),
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                          decoration: BoxDecoration(
                            color: dialogAlertType == 'SUCCESS'
                                ? const Color(0xFFECFDF5)
                                : (dialogAlertType == 'INFO' ? const Color(0xFFF0F9FF) : const Color(0xFFFEF2F2)),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: dialogAlertType == 'SUCCESS'
                                  ? const Color(0xFFA7F3D0)
                                  : (dialogAlertType == 'INFO' ? const Color(0xFFBAE6FD) : const Color(0xFFFECACA)),
                            ),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                dialogAlertType == 'SUCCESS'
                                    ? Icons.check_circle_outline
                                    : (dialogAlertType == 'INFO' ? Icons.info_outline : Icons.error_outline),
                                size: 18,
                                color: dialogAlertType == 'SUCCESS'
                                    ? const Color(0xFF059669)
                                    : (dialogAlertType == 'INFO' ? const Color(0xFF0284C7) : const Color(0xFFDC2626)),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  dialogAlertMessage!,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w600,
                                    color: dialogAlertType == 'SUCCESS'
                                        ? const Color(0xFF065F46)
                                        : (dialogAlertType == 'INFO' ? const Color(0xFF0369A1) : const Color(0xFF991B1B)),
                                  ),
                                ),
                              ),
                              if (!isPurgeInProgress)
                                InkWell(
                                  onTap: () => setDialogState(() => dialogAlertMessage = null),
                                  borderRadius: BorderRadius.circular(12),
                                  child: const Padding(
                                    padding: EdgeInsets.all(4),
                                    child: Icon(Icons.close, size: 16, color: Colors.grey),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ],

                      // Retention / Date Range Filter Section
                      const Text('1. Retention Policy & Date Filter:', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                      const SizedBox(height: 8),
                      Container(
                        decoration: BoxDecoration(
                          border: Border.all(color: Colors.grey.withValues(alpha: 0.2)),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Column(
                          children: [
                            RadioListTile<String>(
                              dense: true,
                              title: const Text('Older than 5 Years (Standard 5-Year Data Policy)', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                              subtitle: const Text('Complies with corporate audit standards. Preserves recent 5 years of activity.', style: TextStyle(fontSize: 11)),
                              value: 'OLDER_THAN',
                              groupValue: dateFilterType == 'OLDER_THAN' && olderThanYears == 5 ? 'OLDER_THAN' : '',
                              onChanged: isPurgeInProgress ? null : (_) {
                                setDialogState(() {
                                  dateFilterType = 'OLDER_THAN';
                                  olderThanYears = 5;
                                });
                                fetchPreview();
                              },
                            ),
                            const Divider(height: 1),
                            RadioListTile<String>(
                              dense: true,
                              title: const Text('Older than 3 Years', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                              value: 'OLDER_THAN_3',
                              groupValue: dateFilterType == 'OLDER_THAN' && olderThanYears == 3 ? 'OLDER_THAN_3' : '',
                              onChanged: isPurgeInProgress ? null : (_) {
                                setDialogState(() {
                                  dateFilterType = 'OLDER_THAN';
                                  olderThanYears = 3;
                                });
                                fetchPreview();
                              },
                            ),
                            const Divider(height: 1),
                            RadioListTile<String>(
                              dense: true,
                              title: const Text('Custom Date Range', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                              value: 'CUSTOM_RANGE',
                              groupValue: dateFilterType,
                              onChanged: isPurgeInProgress ? null : (_) {
                                setDialogState(() {
                                  dateFilterType = 'CUSTOM_RANGE';
                                  startDate ??= DateTime.now().subtract(const Duration(days: 365 * 2));
                                  endDate ??= DateTime.now().subtract(const Duration(days: 30));
                                });
                                fetchPreview();
                              },
                            ),
                            if (dateFilterType == 'CUSTOM_RANGE') ...[
                              Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                                child: Row(
                                  children: [
                                    Expanded(
                                      child: OutlinedButton.icon(
                                        icon: const Icon(Icons.date_range, size: 16),
                                        label: Text(startDate != null ? '${startDate!.day}/${startDate!.month}/${startDate!.year}' : 'Start Date'),
                                        onPressed: isPurgeInProgress ? null : () async {
                                          final picked = await showDatePicker(
                                            context: context,
                                            initialDate: startDate ?? DateTime(2020),
                                            firstDate: DateTime(2000),
                                            lastDate: DateTime.now(),
                                          );
                                          if (picked != null) {
                                            setDialogState(() => startDate = picked);
                                            fetchPreview();
                                          }
                                        },
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    const Text('to', style: TextStyle(fontSize: 12)),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: OutlinedButton.icon(
                                        icon: const Icon(Icons.date_range, size: 16),
                                        label: Text(endDate != null ? '${endDate!.day}/${endDate!.month}/${endDate!.year}' : 'End Date'),
                                        onPressed: isPurgeInProgress ? null : () async {
                                          final picked = await showDatePicker(
                                            context: context,
                                            initialDate: endDate ?? DateTime.now(),
                                            firstDate: DateTime(2000),
                                            lastDate: DateTime.now(),
                                          );
                                          if (picked != null) {
                                            setDialogState(() => endDate = picked);
                                            fetchPreview();
                                          }
                                        },
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                            const Divider(height: 1),
                            RadioListTile<String>(
                              dense: true,
                              title: const Text('All Historical Transactions (Complete Wipe)', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Colors.red)),
                              subtitle: const Text('Permanently purges all transactional tables for this outlet.', style: TextStyle(fontSize: 11)),
                              value: 'ALL_DATA',
                              groupValue: dateFilterType,
                              onChanged: isPurgeInProgress ? null : (_) {
                                setDialogState(() {
                                  dateFilterType = 'ALL_DATA';
                                });
                                fetchPreview();
                              },
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),

                      // Module Multi-Select
                      const Text('2. Modules to Include in Purge:', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: modules.map((m) {
                          final key = m['key'] as String;
                          final isSel = selectedModules.contains(key);
                          return FilterChip(
                            label: Text(m['label'] as String, style: TextStyle(fontSize: 12, color: isSel ? Colors.red.shade900 : null)),
                            selected: isSel,
                            selectedColor: Colors.red.withValues(alpha: 0.15),
                            checkmarkColor: Colors.red.shade900,
                            onSelected: isPurgeInProgress ? null : (selected) {
                              setDialogState(() {
                                if (selected) {
                                  selectedModules.add(key);
                                } else {
                                  selectedModules.remove(key);
                                }
                              });
                              fetchPreview();
                            },
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 14),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text(
                            '3. Master Data & Users to Purge (Outlet-Scoped):',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12.5),
                          ),
                          TextButton(
                            onPressed: isPurgeInProgress
                                ? null
                                : () {
                                    setDialogState(() {
                                      final allMasterKeys = masterModules.map((m) => m['key'] as String).toSet();
                                      final hasAll = allMasterKeys.every((k) => selectedModules.contains(k));
                                      if (hasAll) {
                                        selectedModules.removeAll(allMasterKeys);
                                      } else {
                                        selectedModules.addAll(allMasterKeys);
                                      }
                                    });
                                    fetchPreview();
                                  },
                            style: TextButton.styleFrom(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            child: Text(
                              masterModules.every((m) => selectedModules.contains(m['key']))
                                  ? 'Deselect All Masters'
                                  : 'Delete All Master Data',
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Colors.red),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: masterModules.map((m) {
                          final key = m['key'] as String;
                          final isSel = selectedModules.contains(key);
                          return FilterChip(
                            label: Text(m['label'] as String, style: TextStyle(fontSize: 12, color: isSel ? Colors.red.shade900 : null)),
                            selected: isSel,
                            selectedColor: Colors.red.withValues(alpha: 0.15),
                            checkmarkColor: Colors.red.shade900,
                            onSelected: isPurgeInProgress ? null : (selected) {
                              setDialogState(() {
                                if (selected) {
                                  selectedModules.add(key);
                                } else {
                                  selectedModules.remove(key);
                                }
                              });
                              fetchPreview();
                            },
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 14),

                      // Dry-Run Preview Badge
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        decoration: BoxDecoration(
                          color: previewRecordCount > 0 ? Colors.orange.withValues(alpha: 0.1) : Colors.green.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(
                            color: previewRecordCount > 0 ? Colors.orange.shade300 : Colors.green.shade300,
                          ),
                        ),
                        child: Row(
                          children: [
                            if (isPreviewLoading)
                              const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                            else
                              Icon(
                                previewRecordCount > 0 ? Icons.warning_amber_rounded : Icons.check_circle_outline,
                                size: 18,
                                color: previewRecordCount > 0 ? Colors.orange.shade800 : Colors.green.shade800,
                              ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    isPreviewLoading
                                        ? 'Scanning database matching this policy...'
                                        : (previewRecordCount > 0
                                            ? '$previewRecordCount records will be permanently removed'
                                            : 'No records found matching this retention criteria.'),
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: previewRecordCount > 0 ? Colors.orange.shade900 : Colors.green.shade900,
                                    ),
                                  ),
                                  if (!isPreviewLoading && previewRecordCount > 0 && previewBreakdown.isNotEmpty) ...[
                                    const SizedBox(height: 4),
                                    Text(
                                      previewBreakdown
                                          .map((b) => '${b['table']}: ${b['count']}')
                                          .join(' • '),
                                      style: TextStyle(
                                        fontSize: 10.5,
                                        color: Colors.orange.shade800,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),

                      // Mandatory Pre-Purge Safety Backup Card
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.blue.withValues(alpha: 0.05),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: Colors.blue.withValues(alpha: 0.2)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Icon(Icons.shield_outlined, color: Colors.blue, size: 18),
                                const SizedBox(width: 8),
                                const Text('Automatic Safety Backup', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12.5, color: Colors.blue)),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Before deleting historical records, we strongly advise saving an encrypted snapshot archive so your data can be restored if needed.',
                              style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                            ),
                            const SizedBox(height: 8),
                            InkWell(
                              onTap: isPurgeInProgress ? null : () => setDialogState(() => createBackupFirst = !createBackupFirst),
                              child: Row(
                                children: [
                                  Checkbox(
                                    value: createBackupFirst,
                                    visualDensity: VisualDensity.compact,
                                    onChanged: isPurgeInProgress ? null : (v) => setDialogState(() => createBackupFirst = v ?? true),
                                  ),
                                  const Expanded(
                                    child: Text(
                                      'Create safety backup snapshot before deleting (Recommended)',
                                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (createBackupFirst) ...[
                              InkWell(
                                onTap: isPurgeInProgress ? null : () => setDialogState(() => emailBackupToOperator = !emailBackupToOperator),
                                child: Row(
                                  children: [
                                    Checkbox(
                                      value: emailBackupToOperator,
                                      visualDensity: VisualDensity.compact,
                                      onChanged: isPurgeInProgress ? null : (v) => setDialogState(() => emailBackupToOperator = v ?? true),
                                    ),
                                    const Expanded(
                                      child: Text(
                                        'Email backup download link to operator inbox',
                                        style: TextStyle(fontSize: 12),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),
                      InkWell(
                        onTap: isPurgeInProgress ? null : () => setDialogState(() => resetSettingsToDefault = !resetSettingsToDefault),
                        child: Row(
                          children: [
                            Checkbox(
                              value: resetSettingsToDefault,
                              visualDensity: VisualDensity.compact,
                              onChanged: isPurgeInProgress ? null : (v) => setDialogState(() => resetSettingsToDefault = v ?? false),
                            ),
                            const Expanded(
                              child: Text(
                                'Reset sequences & outlet settings to default (Preserves Property Info, Outlet Info, Admin, Gmail & WhatsApp config)',
                                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),

                      // Confirmation Input
                      const Text('Type DELETE CONFIRMED to verify:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12)),
                      const SizedBox(height: 6),
                      TextField(
                        controller: confirmController,
                        enabled: !isPurgeInProgress,
                        decoration: const InputDecoration(
                          hintText: 'DELETE CONFIRMED',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                        onChanged: (_) {
                          if (dialogAlertMessage != null && dialogAlertType == 'ERROR') {
                            setDialogState(() => dialogAlertMessage = null);
                          }
                        },
                      ),
                      const SizedBox(height: 16),

                      // Action Buttons
                      Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          TextButton(
                            onPressed: isPurgeInProgress ? null : () => Navigator.pop(dialogContext, false),
                            child: const Text('Cancel'),
                          ),
                          const SizedBox(width: 12),
                          FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: Colors.red.shade700,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            icon: isPurgeInProgress
                                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                : const Icon(Icons.delete_forever, size: 18),
                            label: Text(
                              isPurgeInProgress
                                  ? 'Processing...'
                                  : (createBackupFirst ? 'Backup & Purge' : 'Purge Data'),
                            ),
                            onPressed: isPurgeInProgress ? null : () async {
                              final text = confirmController.text.trim().toUpperCase();
                              if (text != 'DELETE CONFIRMED' && text != 'DELETE ALL DATA') {
                                setDialogState(() {
                                  dialogAlertMessage = 'Please type DELETE CONFIRMED to verify';
                                  dialogAlertType = 'ERROR';
                                });
                                return;
                              }

                              setDialogState(() {
                                isPurgeInProgress = true;
                                dialogAlertMessage = createBackupFirst
                                    ? 'Securing safety backup snapshot and purging records... Please wait.'
                                    : 'Purging records... Please wait.';
                                dialogAlertType = 'INFO';
                              });

                              try {
                                final currentOutletCode = await TokenStorage.getOutletCode();
                                final res = await BackupService.executeRetentionPurge(
                                  confirmText: text,
                                  dateFilterType: dateFilterType,
                                  olderThanYears: olderThanYears,
                                  startDate: startDate,
                                  endDate: endDate,
                                  modules: selectedModules.toList(),
                                  backupFirst: createBackupFirst,
                                  resetSettingsToDefault: resetSettingsToDefault,
                                  recipientEmail: emailBackupToOperator ? recipientEmail : null,
                                  outletCode: currentOutletCode,
                                  allOutlets: false,
                                );

                                if (res['success'] == true) {
                                  final totalDel = res['total_deleted'] ?? 0;
                                  final policy = res['retention_policy'] ?? 'Retention';
                                  final backupMsg = res['backup_secured'] == true
                                      ? ' • Safety backup: ${res['backup_filename'] ?? ""}'
                                      : '';

                                  if (dialogContext.mounted) {
                                    setDialogState(() {
                                      isPurgeInProgress = false;
                                      dialogAlertMessage = '✓ Purge complete: $totalDel records removed ($policy)$backupMsg';
                                      dialogAlertType = 'SUCCESS';
                                    });
                                    await Future.delayed(const Duration(milliseconds: 1800));
                                    if (dialogContext.mounted) {
                                      Navigator.pop(dialogContext, true);
                                    }
                                  }
                                } else {
                                  if (dialogContext.mounted) {
                                    setDialogState(() {
                                      isPurgeInProgress = false;
                                      dialogAlertMessage = res['message'] ?? 'Failed to execute retention purge';
                                      dialogAlertType = 'ERROR';
                                    });
                                  }
                                }
                              } catch (err) {
                                if (dialogContext.mounted) {
                                  setDialogState(() {
                                    isPurgeInProgress = false;
                                    dialogAlertMessage = err.toString().replaceFirst('Exception: ', '');
                                    dialogAlertType = 'ERROR';
                                  });
                                }
                              }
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

  void showErrorSnackbar(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Colors.red,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<SystemSettingsController>();
    final themeCtrl = context.watch<ThemeController>();
    final uiPrefsCtrl = context.watch<UiPreferencesController>();
    final brandingCtrl = context.watch<AppBrandingController>();

    if (!_didLoadBranding && !brandingCtrl.loading) {
      _didLoadBranding = true;
      _branding = brandingCtrl.branding;
    }

    if (ctrl.loading || ctrl.settings == null) {
      return const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
    }

    final s = ctrl.settings!;
    final selectedPrinterValue = _printers.any(
      (printer) => printer.url == s.defaultPrinterUrl,
    )
        ? s.defaultPrinterUrl
        : null;

    Future<void> saveAllSettings() async {
      await LocalPreferences.setShowNotifications(_showNotifications);
      await LocalPreferences.setShowExpiryAlerts(_showExpiryAlerts);
      await LocalPreferences.setRequireDepartmentForNonStockable(_requireDepartmentForNonStockable);
      s.requireDepartmentForNonStockable = _requireDepartmentForNonStockable;
      await ctrl.save(s);
      await brandingCtrl.save(
        _branding.copyWith(themeKey: themeCtrl.themeKey),
      );
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Settings saved successfully')),
      );
    }

    Widget buildSaveBar() {
      return Align(
        alignment: Alignment.centerRight,
        child: FilledButton.icon(
          style: FilledButton.styleFrom(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
          icon: const Icon(Icons.save),
          label: const Text('Save Settings'),
          onPressed: saveAllSettings,
        ),
      );
    }

    Widget buildTabBody(List<Widget> sections, BoxConstraints constraints) {
      final horizontalPadding = constraints.maxWidth >= 1200 ? 40.0 : 20.0;
      return ListView(
        padding: EdgeInsets.symmetric(
          horizontal: horizontalPadding,
          vertical: 24,
        ),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1180),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ...sections,
                  const SizedBox(height: 24),
                  buildSaveBar(),
                ],
              ),
            ),
          ),
        ],
      );
    }

    final showBillingAndPrint = ModuleCapability.hasBilling(_currentActiveModule) ||
        ModuleCapability.hasRetail(_currentActiveModule) ||
        ModuleCapability.hasRestaurant(_currentActiveModule) ||
        ModuleCapability.hasClinic(_currentActiveModule);
    final showShortcuts = ModuleCapability.hasBilling(_currentActiveModule) || ModuleCapability.hasRetail(_currentActiveModule);
    final showSaleAndPayment = ModuleCapability.hasBilling(_currentActiveModule) || ModuleCapability.hasRetail(_currentActiveModule);
    final showPromosAndConfigs = ModuleCapability.hasBilling(_currentActiveModule) || ModuleCapability.hasRetail(_currentActiveModule);
    final showMarketplace = ModuleCapability.hasRetail(_currentActiveModule) || ModuleCapability.hasInventory(_currentActiveModule);
    final hasBilling = ModuleCapability.hasBilling(_currentActiveModule) || ModuleCapability.hasRetail(_currentActiveModule);
    final hasInventory = ModuleCapability.hasInventory(_currentActiveModule);
    final tabCount = _calculateTabCount(_currentActiveModule);
    if (_tabController == null || _tabController!.length != tabCount) {
      _initTabController(tabCount, _currentTabIndex);
    }

    return Scaffold(
      backgroundColor: Theme.of(context).brightness == Brightness.dark
          ? const Color(0xFF121214)
          : const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Settings'),
        bottom: TabBar(
          controller: _tabController,
          isScrollable: true,
          tabs: [
            const Tab(text: 'Operations'),
            const Tab(text: 'Security & Gateways'),
            const Tab(text: 'Appearance'),
            if (showBillingAndPrint) const Tab(text: 'Billing & Print'),
            const Tab(text: 'Branding'),
            if (showShortcuts) const Tab(text: 'Keyboard Shortcuts'),
            if (showSaleAndPayment) const Tab(text: 'Sale & Payment'),
            if (showPromosAndConfigs) const Tab(text: 'Promos & Configs'),
            if (showMarketplace) const Tab(text: 'Marketplace & Vendor'),
            const Tab(text: 'Business Module'),
          ],
        ),
      ),
      body: LayoutBuilder(
        builder: (context, constraints) {
          return TabBarView(
            controller: _tabController,
            children: [
                // 1. OPERATIONS TAB
                buildTabBody([
                  _customSection(
                    'Store Registration & Business Profile',
                    'Update store name, legal name, address, GSTIN, FSSAI, mobile, and thermal receipt notes.',
                    [
                      _settingRow(
                        title: 'Update Registration Info',
                        description: 'Edit store registration details, logo, contact, tax numbers, and receipt footer note',
                        isLast: false,
                        control: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFFFF7A1A),
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          onPressed: () => Navigator.push(
                            context,
                            MaterialPageRoute(builder: (_) => const OutletDetailModificationScreen()),
                          ),
                          icon: const Icon(Icons.edit_note_rounded, size: 18),
                          label: const Text('Update Registration Info', style: TextStyle(fontWeight: FontWeight.bold)),
                        ),
                      ),
                      _settingRow(
                        title: 'Master & Child Outlet Linking',
                        description: 'Configure Master Outlet and create or link child outlets for stock transfers',
                        isLast: true,
                        control: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: Colors.blue,
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          onPressed: () => Navigator.push(
                            context,
                            MaterialPageRoute(builder: (_) => const OutletHierarchyLinkingScreen()),
                          ),
                          icon: const Icon(Icons.account_tree_rounded, size: 18),
                          label: const Text('Master & Child Outlets', style: TextStyle(fontWeight: FontWeight.bold)),
                        ),
                      ),
                      const RelationshipManagerCard(),
                    ],
                  ),
                  _customSection(
                    'Regional, Country & Currency Settings',
                    'Configure store country, base currency symbol, ISO currency code, and timezone for all bills and reports.',
                    [
                      _settingRow(
                        title: 'Country Preset & Quick Setup',
                        description: 'Select a country preset to auto-fill Currency Symbol, ISO Code, and Software Timezone, or choose Custom for manual setup.',
                        control: SizedBox(
                          width: 340,
                          child: Builder(
                            builder: (context) {
                              final matchedPreset = _countryPresets.where((p) =>
                                  p.name.toLowerCase() == s.billingCountry.trim().toLowerCase() ||
                                  p.code.toUpperCase() == s.baseCurrencyCode.trim().toUpperCase()
                              ).firstOrNull;
                              final currentValue = matchedPreset != null ? matchedPreset.name : 'CUSTOM';

                              return DropdownButtonFormField<String>(
                                key: ValueKey('countryPreset-$currentValue'),
                                value: currentValue,
                                isExpanded: true,
                                decoration: const InputDecoration(
                                  contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                ),
                                items: [
                                  ..._countryPresets.map((preset) => DropdownMenuItem<String>(
                                    value: preset.name,
                                    child: Text(preset.label, overflow: TextOverflow.ellipsis),
                                  )),
                                  const DropdownMenuItem<String>(
                                    value: 'CUSTOM',
                                    child: Text('⚙️ Custom / Manual Country & Currency'),
                                  ),
                                ],
                                onChanged: (val) {
                                  if (val == null) return;
                                  if (val != 'CUSTOM') {
                                    final preset = _countryPresets.firstWhere((p) => p.name == val);
                                    setState(() {
                                      s.billingCountry = preset.name;
                                      s.baseCurrencySymbol = preset.symbol;
                                      s.baseCurrencyCode = preset.code;
                                      s.currencyDecimals = preset.code == 'JPY' ? 0 : 2;
                                      if (TimeZoneUtils.supportedTimeZones.any((tz) => tz.id == preset.timezone)) {
                                        s.timeZone = preset.timezone;
                                      }
                                    });
                                    CurrencyService.updateFromSettings(s);
                                  }
                                },
                              );
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Billing Country',
                        description: 'Country name used for invoice compliance and tax headers (e.g. USA, India, Kenya, UK, UAE)',
                        control: SizedBox(
                          width: 340,
                          child: TextFormField(
                            key: ValueKey('bCountry-${s.billingCountry}'),
                            initialValue: s.billingCountry,
                            decoration: const InputDecoration(
                              hintText: 'e.g. United States, India, UK',
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            onChanged: (v) {
                              s.billingCountry = v.trim().isEmpty ? 'India' : v.trim();
                              CurrencyService.updateFromSettings(s);
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Base Currency Symbol',
                        description: 'Currency symbol displayed on POS checkout, invoices, receipts, and financial reports (e.g. \$, ₹, £, AED, KSh, €)',
                        control: SizedBox(
                          width: 340,
                          child: TextFormField(
                            key: ValueKey('bSym-${s.baseCurrencySymbol}'),
                            initialValue: s.baseCurrencySymbol,
                            decoration: const InputDecoration(
                              hintText: 'e.g. \$, ₹, £, AED, KSh, €',
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            onChanged: (v) {
                              s.baseCurrencySymbol = v.trim();
                              CurrencyService.updateFromSettings(s);
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Base Currency Code',
                        description: 'ISO Currency Code for multi-currency compatibility (e.g. USD, INR, GBP, EUR, AED, KES)',
                        control: SizedBox(
                          width: 340,
                          child: TextFormField(
                            key: ValueKey('bCode-${s.baseCurrencyCode}'),
                            initialValue: s.baseCurrencyCode,
                            decoration: const InputDecoration(
                              hintText: 'e.g. USD, INR, GBP, EUR, AED',
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            onChanged: (v) {
                              s.baseCurrencyCode = v.trim().toUpperCase();
                              CurrencyService.updateFromSettings(s);
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Software Time Zone',
                        description: 'All dates, bill timestamps, and transactions in the software will convert according to the selected time zone.',
                        control: SizedBox(
                          width: 340,
                          child: DropdownButtonFormField<String>(
                            key: ValueKey('bTz-${s.timeZone}'),
                            value: TimeZoneUtils.supportedTimeZones.any((tz) => tz.id == s.timeZone)
                                ? s.timeZone
                                : TimeZoneUtils.defaultTimeZone,
                            decoration: const InputDecoration(
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            isExpanded: true,
                            items: TimeZoneUtils.supportedTimeZones
                                .map((tz) => DropdownMenuItem<String>(
                                      value: tz.id,
                                      child: Text(
                                        tz.fullDisplayName,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontSize: 13),
                                      ),
                                    ))
                                .toList(),
                            onChanged: (val) {
                              if (val != null) {
                                setState(() {
                                  s.timeZone = val;
                                });
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Currency Symbol Position',
                        description: 'Position of currency symbol relative to transaction amounts',
                        control: SizedBox(
                          width: 340,
                          child: DropdownButtonFormField<String>(
                            value: (s.currencySymbolPosition == 'AFTER') ? 'AFTER' : 'BEFORE',
                            isExpanded: true,
                            decoration: const InputDecoration(contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                            items: const [
                              DropdownMenuItem(
                                value: 'BEFORE',
                                child: Text('Prefix (e.g. \$100.00 / ₹100.00)'),
                              ),
                              DropdownMenuItem(
                                value: 'AFTER',
                                child: Text('Suffix (e.g. 100.00\$ / 100.00 KSh)'),
                              ),
                            ],
                            onChanged: (val) {
                              if (val != null) {
                                setState(() => s.currencySymbolPosition = val);
                                CurrencyService.updateFromSettings(s);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Currency Decimals',
                        description: 'Number of decimal places displayed for amounts (e.g. 2 for 100.00, 0 for 100)',
                        control: SizedBox(
                          width: 340,
                          child: DropdownButtonFormField<int>(
                            value: s.currencyDecimals,
                            isExpanded: true,
                            decoration: const InputDecoration(contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                            items: const [
                              DropdownMenuItem(value: 2, child: Text('2 Decimals (e.g. 100.00)')),
                              DropdownMenuItem(value: 0, child: Text('0 Decimals (e.g. 100)')),
                              DropdownMenuItem(value: 3, child: Text('3 Decimals (e.g. 100.000)')),
                            ],
                            onChanged: (val) {
                              if (val != null) {
                                setState(() => s.currencyDecimals = val);
                                CurrencyService.updateFromSettings(s);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Live Time Zone Preview',
                        description: 'Current software date and time in selected time zone',
                        isLast: true,
                        control: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: Theme.of(context).primaryColor.withOpacity(0.08),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: Theme.of(context).primaryColor.withOpacity(0.3),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.access_time_filled,
                                size: 18,
                                color: Theme.of(context).primaryColor,
                              ),
                              const SizedBox(width: 8),
                              Text(
                                TimeZoneUtils.formatNowInTimeZone(
                                  s.timeZone,
                                  pattern: 'dd-MMM-yyyy  hh:mm:ss a',
                                ),
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  color: Theme.of(context).primaryColor,
                                  fontSize: 13,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (hasInventory || hasBilling)
                    _customSection(
                      hasInventory ? 'Inventory Settings' : 'Catalog & POS Settings',
                      hasInventory
                          ? 'Configure behaviors and triggers for product inventory management.'
                          : 'Configure item catalog behaviors, negative stock, and POS sales settings.',
                      [
                        if (hasInventory) ...[
                          _settingRow(
                            title: 'Enable Auto Reorder Alert',
                            description: 'Notify when stock falls below specified reorder thresholds',
                            control: Switch.adaptive(
                              value: s.autoReorder,
                              onChanged: (v) => setState(() => s.autoReorder = v),
                            ),
                          ),
                          _settingRow(
                            title: 'Direct Department Issue for Non-Stockable Items',
                            description: 'Show Department option in Vendor Receive Order (GRN) to issue non-stockable items directly upon receipt. When disabled, Department is hidden and not required.',
                            control: Switch.adaptive(
                              value: _requireDepartmentForNonStockable,
                              onChanged: (v) => setState(() {
                                _requireDepartmentForNonStockable = v;
                                s.requireDepartmentForNonStockable = v;
                              }),
                            ),
                          ),
                        ],
                        _settingRow(
                          title: 'Allow Negative Stock',
                          description: hasInventory
                              ? 'Allow issue/sale transactions even if current stock is zero or insufficient'
                              : 'Allow sale transactions even if current stock is zero or insufficient (by default ON when inventory is inactive)',
                          isLast: !hasBilling,
                          control: Switch.adaptive(
                            value: s.allowNegativeStock,
                            onChanged: (v) => setState(() => s.allowNegativeStock = v),
                          ),
                        ),
                        if (hasBilling) ...[
                          _settingRow(
                            title: 'Show Item Images in Sales',
                            description: 'Display item photographs directly on the POS sale screen',
                            control: Switch.adaptive(
                              value: s.enableItemImagesInSales,
                              onChanged: (v) => setState(() => s.enableItemImagesInSales = v),
                            ),
                          ),
                          _settingRow(
                            title: 'Enable Salesperson Tagging',
                            description: 'Show salesperson selector and calculate commission on sale',
                            control: Switch.adaptive(
                              value: s.enableSalespersonTagging,
                              onChanged: (v) => setState(() => s.enableSalespersonTagging = v),
                            ),
                          ),
                          _settingRow(
                            title: 'Enable Old-Style Billing (Scan & Row Mode)',
                            description: 'Hide product grid & cart list; scan items directly into full-width Windows-style rows',
                            isLast: true,
                            control: Switch.adaptive(
                              value: _oldStyleBilling,
                              onChanged: (v) async {
                                setState(() => _oldStyleBilling = v);
                                final prefs = await SharedPreferences.getInstance();
                                await prefs.setBool('pos_old_style_billing', v);
                              },
                            ),
                          ),
                        ],
                      ],
                    ),
                  if (hasBilling)
                    _customSection(
                      'Subscription Delivery',
                      'Manage automated workflows for daily recurring orders.',
                      [
                      _settingRow(
                        title: 'Enable Home Delivery Subscription (From App or Store)',
                        description: 'Enable home delivery subscriptions when subscribing from the Customer App or from the Store',
                        isLast: !s.enableAppSubscription,
                        control: Switch.adaptive(
                          value: s.enableAppSubscription,
                          onChanged: (v) => setState(() {
                            s.enableAppSubscription = v;
                            if (!v) {
                              s.subDeliveryChargeEnabled = false;
                            }
                          }),
                        ),
                      ),
                      if (s.enableAppSubscription) ...[
                        _settingRow(
                          title: 'Apply Delivery Charges for Subscription',
                          description: 'Enable additional home delivery charges on subscription orders',
                          isLast: !s.subDeliveryChargeEnabled,
                          control: Switch.adaptive(
                            value: s.subDeliveryChargeEnabled,
                            onChanged: (v) => setState(() => s.subDeliveryChargeEnabled = v),
                          ),
                        ),
                        if (s.subDeliveryChargeEnabled) ...[
                          _settingRow(
                            title: 'Delivery Charges Name',
                            description: 'Label shown on receipts and reports (e.g. Home Delivery Charges)',
                            control: SizedBox(
                              width: 280,
                              child: TextFormField(
                                initialValue: s.subDeliveryChargeName,
                                decoration: const InputDecoration(contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                                onChanged: (v) => s.subDeliveryChargeName = v.trim(),
                              ),
                            ),
                          ),
                          _settingRow(
                            title: 'Delivery Charge Type',
                            description: 'Charge structure: Flat fee per day or percentage of daily subtotal',
                            control: SizedBox(
                              width: 280,
                              child: DropdownButtonFormField<String>(
                                value: s.subDeliveryChargeType,
                                decoration: const InputDecoration(contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                                items: const [
                                  DropdownMenuItem(value: 'FLAT', child: Text('Flat Rate per Day')),
                                  DropdownMenuItem(value: 'PERCENTAGE', child: Text('Percentage of Subtotal')),
                                ],
                                onChanged: (val) {
                                  if (val != null) {
                                    setState(() => s.subDeliveryChargeType = val);
                                  }
                                },
                              ),
                            ),
                          ),
                          _settingRow(
                            title: 'Delivery Charge Value',
                            description: 'Daily charge amount (in the configured currency or % depending on type)',
                            control: SizedBox(
                              width: 280,
                              child: TextFormField(
                                initialValue: s.subDeliveryChargeAmount.toString(),
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                decoration: const InputDecoration(contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                                onChanged: (v) => s.subDeliveryChargeAmount = double.tryParse(v.trim()) ?? 0.0,
                              ),
                            ),
                          ),
                          _settingRow(
                            title: 'GST on Delivery Charges (%)',
                            description: 'Tax rate applicable specifically to subscription delivery charges',
                            control: SizedBox(
                              width: 280,
                              child: TextFormField(
                                initialValue: s.subDeliveryChargeGstPercent.toString(),
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                decoration: const InputDecoration(contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                                onChanged: (v) => s.subDeliveryChargeGstPercent = double.tryParse(v.trim()) ?? 0.0,
                              ),
                            ),
                          ),
                          _settingRow(
                            title: 'Free Delivery Threshold Amount',
                            description: 'Subscriptions with daily value (subtotal + tax per day) above this threshold will have free delivery (0 to disable)',
                            isLast: true,
                            control: SizedBox(
                              width: 280,
                              child: TextFormField(
                                initialValue: s.subDeliveryFreeAbove.toString(),
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                decoration: const InputDecoration(contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                                onChanged: (v) => s.subDeliveryFreeAbove = double.tryParse(v.trim()) ?? 0.0,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ],
                  ),
                  if (hasInventory)
                    _customSection(
                      'Approval Rules',
                      'Set authorization constraints for warehouse managers.',
                      [
                        _settingRow(
                          title: 'Damage Approval Required',
                          description: 'Require manager approval/authorization before writing off damaged items',
                          isLast: true,
                          control: Switch.adaptive(
                            value: s.damageApprovalRequired,
                            onChanged: (v) => setState(() => s.damageApprovalRequired = v),
                          ),
                        ),
                      ],
                    ),
                  _customSection(
                    'Audit & Compliance',
                    'Maintain system logs and dashboard communication.',
                    [
                      _settingRow(
                        title: 'Enable Audit Log',
                        description: 'Log all warehouse stock updates, edits, and deletions for security review',
                        control: Switch.adaptive(
                          value: s.enableAuditLog,
                          onChanged: (v) => setState(() => s.enableAuditLog = v),
                        ),
                      ),
                      _settingRow(
                        title: 'Show Notifications',
                        description: 'Show app alerts and desktop warnings in the administrator console',
                        control: Switch.adaptive(
                          value: _showNotifications,
                          onChanged: (v) => setState(() => _showNotifications = v),
                        ),
                      ),
                      if (hasInventory)
                        _settingRow(
                          title: 'Stock Expiry Alerts (6-Hourly)',
                          description: 'Display 6-hourly critical stock expiry warnings and popup banners',
                          control: Switch.adaptive(
                            value: _showExpiryAlerts,
                            onChanged: (v) => setState(() => _showExpiryAlerts = v),
                          ),
                        ),
                      _settingRow(
                        title: 'Customize Navigation Favorites',
                        description: 'Select features to pin directly to the FAVORITES section in your sidebar drawer',
                        isLast: true,
                        control: ElevatedButton.icon(
                          onPressed: _openFavoritesManager,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFFFFB800).withOpacity(0.15),
                            foregroundColor: const Color(0xFFD97706),
                            elevation: 0,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          icon: const Icon(Icons.star_rounded, size: 16, color: Color(0xFFFFB800)),
                          label: const Text('Manage Favorites', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                        ),
                      ),
                    ],
                  ),
                ], constraints),

                // 2. SECURITY & GATEWAYS TAB
                buildTabBody([
                  _customSection(
                    'Companion Apps & Staff Setup QR',
                    'Scan or print QR standees to instantly connect Waiter, Billing, Rider, Retailer, and Customer apps to this server (Cloud & LAN).',
                    [
                      _settingRow(
                        title: 'Staff Companion Apps (Universal Setup QR)',
                        description: 'Generate & print QR standee so Waiter, Billing, Rider, and Retailer apps auto-configure without manual typing.',
                        isLast: false,
                        control: FilledButton.icon(
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF059669),
                            foregroundColor: Colors.white,
                          ),
                          onPressed: () async {
                            final targetUrl = (kIsWeb || AppConfig.isCloudServer)
                                ? AppConfig.baseUrl
                                : await AppConfig.getLanServerUrl();
                            if (context.mounted) {
                              AppSetupQrDialog.show(context, mode: AppSetupQrMode.staff, serverUrl: targetUrl);
                            }
                          },
                          icon: const Icon(Icons.qr_code_2_rounded, size: 18),
                          label: const Text('Generate Staff QR Standee'),
                        ),
                      ),
                      _settingRow(
                        title: 'Customer Store & Order QR (Family & Friends)',
                        description: 'Generate QR code for customer self-ordering, online catalog, appointment booking, and digital dining.',
                        isLast: true,
                        control: FilledButton.icon(
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF0284C7),
                            foregroundColor: Colors.white,
                          ),
                          onPressed: () async {
                            final targetUrl = (kIsWeb || AppConfig.isCloudServer)
                                ? AppConfig.baseUrl
                                : await AppConfig.getLanServerUrl();
                            if (context.mounted) {
                              AppSetupQrDialog.show(context, mode: AppSetupQrMode.customer, serverUrl: targetUrl);
                            }
                          },
                          icon: const Icon(Icons.storefront_rounded, size: 18),
                          label: const Text('Share Customer Store QR'),
                        ),
                      ),
                    ],
                  ),
                  _customSection(
                    'Storage & Tenant Backups',
                    'Enterprise storage analytics, portable outlet snapshots, and server migration.',
                    [
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: StorageBackupCard(
                          onBackupChanged: () {
                            context.read<SystemSettingsController>().load();
                          },
                        ),
                      ),
                    ],
                  ),
                  _customSection(
                    'Data & Security',
                    'Manage your cloud configuration and manual system backups.',
                    [
                      _settingRow(
                        title: 'Enable Cloud Backup',
                        description: 'Automatically create hourly backups and sync your store data to the Cloud',
                        control: Switch.adaptive(
                          value: s.isCloudEnabled,
                          onChanged: (bool newValue) async {
                            setState(() => s.isCloudEnabled = newValue);
                            final success = await BackupService.toggleCloudSync(newValue);
                            ctrl.save(s);
                            if (mounted) {
                              if (success) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(newValue
                                        ? 'Cloud backup enabled successfully!'
                                        : 'Cloud backup paused.'),
                                    backgroundColor: newValue ? Colors.green : Colors.orange,
                                  ),
                                );
                              } else {
                                setState(() => s.isCloudEnabled = !newValue);
                                showErrorSnackbar('Failed to update setting. Check internet.');
                              }
                            }
                          },
                        ),
                      ),
                      _settingRow(
                        title: 'Create Manual Backup',
                        description: 'Export an isolated, secured backup archive (.fambak) for your outlet to your Downloads folder.',
                        control: Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          children: [
                            FilledButton.icon(
                              style: FilledButton.styleFrom(
                                backgroundColor: const Color(0xFFEF4444),
                                foregroundColor: Colors.white,
                              ),
                              onPressed: _isCreatingFambakBackup
                                  ? null
                                  : () async {
                                      setState(() => _isCreatingFambakBackup = true);
                                      try {
                                        final savedPath = await BackupService.createAndSaveLocalFambakBackup(scope: 'OUTLET');
                                        if (!mounted) return;
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          SnackBar(
                                            content: Text('Outlet .fambak backup saved: ' + savedPath),
                                            backgroundColor: Colors.green,
                                          ),
                                        );
                                      } catch (e) {
                                        if (!mounted) return;
                                        showErrorSnackbar('Failed to create .fambak backup: ' + e.toString());
                                      } finally {
                                        if (mounted) {
                                          setState(() => _isCreatingFambakBackup = false);
                                        }
                                      }
                                    },
                              icon: _isCreatingFambakBackup
                                  ? const SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                    )
                                  : const Icon(Icons.archive_outlined, size: 18),
                              label: Text(_isCreatingFambakBackup ? 'Exporting...' : 'Create .fambak Backup'),
                            ),
                          ],
                        ),
                      ),
                      if (AppConfig.isLocalServer)
                        _settingRow(
                          title: '1-Click Migrate Store to Cloud',
                          description: 'Seamlessly upload all local store products, customers, and invoices to your online cloud instance.',
                          isLast: true,
                          control: FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: const Color(0xFF0284C7),
                              foregroundColor: Colors.white,
                            ),
                            onPressed: () {
                              Navigator.push(
                                context,
                                MaterialPageRoute(builder: (_) => const CloudMigrationScreen()),
                              );
                            },
                            icon: const Icon(Icons.rocket_launch_rounded, size: 18),
                            label: const Text('Start Migration Wizard'),
                          ),
                        ),
                    ],
                  ),
                  _customSection(
                    'Payment Gateways & Digital Wallets',
                    'Configure UPI, Stripe, Square, Razorpay, PayPal, M-Pesa, and POS settlement modes in the unified Payment & Settlement Management console.',
                    [
                      _settingRow(
                        title: 'Payment & Settlement Management',
                        description: 'Configure multi-country payment gateways (India UPI/Razorpay, USA Stripe/Square, Europe PayPal, Africa M-Pesa), POS settlement modes, and payment methods',
                        isLast: true,
                        control: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF0B5CAD),
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          onPressed: () => Navigator.push(
                            context,
                            MaterialPageRoute(builder: (_) => const PaymentGatewaysScreen()),
                          ).then((_) => _loadSettingsData()),
                          icon: const Icon(Icons.account_balance_wallet, size: 16),
                          label: const Text('Open Payment Management'),
                        ),
                      ),
                    ],
                  ),
                  if (_isAdmin)
                    _customSection(
                      'Danger Zone',
                      'High-risk administrative operations.',
                      [
                        _settingRow(
                          title: 'Clear All Transaction Data',
                          description: 'Wipes transaction logs, sales, GRNs, and ledger items. Master catalogs are preserved.',
                          isLast: true,
                          control: FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: Colors.red,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                            ),
                            onPressed: _showClearTransactionDataDialog,
                            icon: const Icon(Icons.delete_forever, size: 18),
                            label: const Text('Clear Transaction Data'),
                          ),
                        ),
                      ],
                    ),
                ], constraints),

                // 2. APPEARANCE TAB
                buildTabBody([
                  _customSection(
                    'Design System Presets',
                    'Quickly format layout shapes to match enterprise guidelines.',
                    [
                      _settingRow(
                        title: 'Microsoft Fluent Preset',
                        description: 'Instantly apply compact, flat-edged buttons and rectangular inputs for a sleek workspace layout.',
                        isLast: true,
                        control: FilledButton(
                          onPressed: () async {
                            await themeCtrl.updateTheme(AppTheme.microsoftFluent);
                            await uiPrefsCtrl.updateTouchMode(false);
                            await uiPrefsCtrl.updateTextfieldSize('compact');
                            await uiPrefsCtrl.updateTextfieldBorderStyle('rectangular');
                            await uiPrefsCtrl.updateCardColorStyle('white');
                            await uiPrefsCtrl.updateCardBorderStyle('flat');
                            await uiPrefsCtrl.updateButtonBorderStyle('flat');

                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('Microsoft Fluent Preset theme applied!')),
                              );
                            }
                          },
                          child: const Text('Apply Preset'),
                        ),
                      ),
                    ],
                  ),
                  _customSection(
                    'Interface Customization',
                    'Configure spacing, sizing parameters, shapes, and color configurations.',
                    [
                      _settingRow(
                        title: 'Touch Screen Mode',
                        description: 'Increases size of tap targets and adjusts list spacing for touchscreen users',
                        control: Switch.adaptive(
                          value: uiPrefsCtrl.touchMode,
                          onChanged: (v) => uiPrefsCtrl.updateTouchMode(v),
                        ),
                      ),
                      _settingRow(
                        title: 'On-Screen Virtual Keyboard',
                        description: 'Show virtual keyboard on touch input focus. Turn off if you use a physical keyboard or barcode scanner.',
                        control: Switch.adaptive(
                          value: !uiPrefsCtrl.virtualKeyboardDisabled,
                          onChanged: (v) => uiPrefsCtrl.updateVirtualKeyboardDisabled(!v),
                        ),
                      ),
                      _settingRow(
                        title: 'Default Startup Screen',
                        description: 'Determine which dashboard loads first upon log-in',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: uiPrefsCtrl.defaultStartupScreen,
                            items: const [
                              DropdownMenuItem(value: 'INVENTORY_DASHBOARD', child: Text('Warehouse Dashboard')),
                              DropdownMenuItem(value: 'RETAIL_SALES', child: Text('Retail Dashboard')),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                uiPrefsCtrl.updateDefaultStartupScreen(value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Application Palette Theme',
                        description: 'Change the overall theme color scheme of the console',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: AppTheme.availableThemes.containsKey(themeCtrl.themeKey)
                                ? themeCtrl.themeKey
                                : AppTheme.famalthClassic,
                            items: AppTheme.availableThemes.entries
                                .map((entry) => DropdownMenuItem(value: entry.key, child: Text(entry.value)))
                                .toList(),
                            onChanged: (value) {
                              if (value != null) {
                                themeCtrl.updateTheme(value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Textfield Spacing Density',
                        description: 'Select heights for forms, search fields, and transaction rows',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: uiPrefsCtrl.textfieldSize,
                            items: const [
                              DropdownMenuItem(value: 'extra_compact', child: Text('Extra Compact')),
                              DropdownMenuItem(value: 'compact', child: Text('Compact')),
                              DropdownMenuItem(value: 'normal', child: Text('Normal (Default)')),
                              DropdownMenuItem(value: 'comfortable', child: Text('Comfortable')),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                uiPrefsCtrl.updateTextfieldSize(value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Textfield Border Styling',
                        description: 'Modify input text field corner visual properties',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: uiPrefsCtrl.textfieldBorderStyle,
                            items: const [
                              DropdownMenuItem(value: 'rounded', child: Text('Rounded Borders')),
                              DropdownMenuItem(value: 'rectangular', child: Text('Rectangular Borders')),
                              DropdownMenuItem(value: 'underlined', child: Text('Underlined Only')),
                              DropdownMenuItem(value: 'none', child: Text('No Borders (Borderless)')),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                uiPrefsCtrl.updateTextfieldBorderStyle(value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Global Card Background Color',
                        description: 'Fine-tune color tint and card panel backgrounds',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: uiPrefsCtrl.cardColorStyle,
                            items: const [
                              DropdownMenuItem(value: 'soft', child: Text('Soft Surface')),
                              DropdownMenuItem(value: 'white', child: Text('Plain White')),
                              DropdownMenuItem(value: 'tint', child: Text('Theme Tint')),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                uiPrefsCtrl.updateCardColorStyle(value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Global Card Shape',
                        description: 'Select corner radius attributes for details cards and containers',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: uiPrefsCtrl.cardBorderStyle,
                            items: const [
                              DropdownMenuItem(value: 'rounded', child: Text('Rounded Corners')),
                              DropdownMenuItem(value: 'less_rounded', child: Text('Less Rounded')),
                              DropdownMenuItem(value: 'flat', child: Text('Flat (Sharp Corners)')),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                uiPrefsCtrl.updateCardBorderStyle(value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Global Button Shape',
                        description: 'Modify corner roundness configurations for interactive button surfaces',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: uiPrefsCtrl.buttonBorderStyle,
                            items: const [
                              DropdownMenuItem(value: 'rounded', child: Text('Rounded Corners')),
                              DropdownMenuItem(value: 'less_rounded', child: Text('Less Rounded')),
                              DropdownMenuItem(value: 'flat', child: Text('Flat (Sharp Corners)')),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                uiPrefsCtrl.updateButtonBorderStyle(value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Global Text Size Scale',
                        description: 'Change core app system font scale attributes',
                        isLast: true,
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: uiPrefsCtrl.fontSizeAdjustment,
                            items: const [
                              DropdownMenuItem(value: 'small', child: Text('Small')),
                              DropdownMenuItem(value: 'normal', child: Text('Normal (Default)')),
                              DropdownMenuItem(value: 'large', child: Text('Large')),
                              DropdownMenuItem(value: 'extra_large', child: Text('Extra Large')),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                uiPrefsCtrl.updateFontSizeAdjustment(value);
                              }
                            },
                          ),
                        ),
                      ),
                    ],
                  ),
                ], constraints),

                // 3. BILLING & PRINT TAB
                if (showBillingAndPrint)
                  buildTabBody([
                  _customSection(
                    'Printing Config',
                    'Receipt printing triggers, defaults, and printer outputs.',
                    [
                      _settingRow(
                        title: 'Auto Print on Save',
                        description: 'Directly send receipt print task immediately upon document save',
                        control: Switch.adaptive(
                          value: s.autoPrintOnSave,
                          onChanged: (v) => setState(() => s.autoPrintOnSave = v),
                        ),
                      ),
                      _settingRow(
                        title: 'A4 Invoice, 80mm Bill & KOT Template Designer',
                        description: 'Customize full A4 tax invoices, 80mm/58mm thermal receipts, and kitchen KOT tickets with live interactive previews',
                        control: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF0B5CAD),
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          onPressed: () => Navigator.push(
                            context,
                            MaterialPageRoute(builder: (_) => const ReceiptTemplateDesignerScreen()),
                          ),
                          icon: const Icon(Icons.palette_rounded, size: 18),
                          label: const Text('Template Designer', style: TextStyle(fontWeight: FontWeight.bold)),
                        ),
                      ),
                      _settingRow(
                        title: 'Invoicing Print Mode',
                        description: 'Select printing dialog workflow trigger style',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            value: s.printMode,
                            items: _printModes
                                .map((mode) => DropdownMenuItem(
                                      value: mode,
                                      child: Text(
                                        mode == 'PRINT_DIALOG'
                                            ? 'Open Print Dialog'
                                            : mode == 'ASK_BEFORE_PRINT'
                                                ? 'Ask Yes / No'
                                                : 'Direct Print (Selected Printer)',
                                      ),
                                    ))
                                .toList(),
                            onChanged: (value) {
                              if (value != null) {
                                setState(() => s.printMode = value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Number of Bill Print Copies',
                        description: 'Default copies printed for each bill checkout (1, 2, 3...)',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<int>(
                            value: s.billCopiesCount,
                            items: List.generate(5, (i) => i + 1)
                                .map((val) => DropdownMenuItem(
                                      value: val,
                                      child: Text('$val Cop${val > 1 ? "ies" : "y"}'),
                                    ))
                                .toList(),
                            onChanged: (value) {
                              if (value != null) {
                                setState(() => s.billCopiesCount = value);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Default Printer Device',
                        description: 'Target printer for system defaults or silent printing',
                        isLast: true,
                        control: SizedBox(
                          width: 280,
                          child: Row(
                            children: [
                              Expanded(
                                child: DropdownButtonFormField<String>(
                                  isExpanded: true,
                                  value: selectedPrinterValue,
                                  items: _printers
                                      .where((p) => p.url.trim().isNotEmpty)
                                      .map((printer) => DropdownMenuItem(
                                            value: printer.url,
                                            child: Text(
                                              printer.name + (printer.isDefault ? ' (System Default)' : ''),
                                              overflow: TextOverflow.ellipsis,
                                              maxLines: 1,
                                            ),
                                          ))
                                      .toList(),
                                  onChanged: (value) {
                                    final printer = _printers.cast<Printer?>().firstWhere(
                                          (entry) => entry?.url == value,
                                          orElse: () => null,
                                        );
                                    setState(() {
                                      s.defaultPrinterUrl = value ?? '';
                                      s.defaultPrinterName = printer?.name ?? '';
                                    });
                                  },
                                ),
                              ),
                              const SizedBox(width: 8),
                              IconButton(
                                onPressed: _loadingPrinters ? null : _loadPrinters,
                                icon: _loadingPrinters
                                    ? const SizedBox(
                                        width: 16,
                                        height: 16,
                                        child: CircularProgressIndicator(strokeWidth: 2),
                                      )
                                    : const Icon(Icons.refresh, size: 20),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                  _customSection(
                    'Device Identity & Machine Printer Routing',
                    'Configure Machine ID and per-device bill printer mapping for multi-terminal food court / retail setups.',
                    [
                      _settingRow(
                        title: 'This Machine / Terminal ID',
                        description: 'Auto-detected Hardware Device ID: ${LocalPreferences.getSystemHardwareId()}. Select active terminal ID for this device.',
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            isExpanded: true,
                            value: DevicePrinterRouting.getKnownMachineIds(s).contains(_currentMachineId)
                                ? _currentMachineId
                                : DevicePrinterRouting.getKnownMachineIds(s).first,
                            decoration: const InputDecoration(
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            items: DevicePrinterRouting.getKnownMachineIds(s)
                                .map((m) => DropdownMenuItem(
                                      value: m,
                                      child: Text(m == LocalPreferences.getSystemHardwareId() ? '$m (This Device)' : m),
                                    ))
                                .toList(),
                            onChanged: (v) {
                              if (v != null && v.isNotEmpty) {
                                setState(() {
                                  _currentMachineId = v;
                                });
                                LocalPreferences.setMachineId(v);
                              }
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Bill Printer for $_currentMachineId',
                        description: 'Specific printer assigned to print customer checkout invoices from this machine',
                        isLast: true,
                        control: SizedBox(
                          width: 280,
                          child: DropdownButtonFormField<String>(
                            isExpanded: true,
                            value: _printers.any((p) => p.name == DevicePrinterRouting.getBillPrinter(s, _currentMachineId))
                                ? DevicePrinterRouting.getBillPrinter(s, _currentMachineId)
                                : null,
                            decoration: const InputDecoration(
                              hintText: 'Use Outlet Default',
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            items: [
                              const DropdownMenuItem(value: '', child: Text('Use Outlet Default')),
                              ..._printers
                                  .where((p) => p.name.trim().isNotEmpty)
                                  .map((printer) => DropdownMenuItem(
                                        value: printer.name,
                                        child: Text(printer.name, overflow: TextOverflow.ellipsis),
                                      )),
                            ],
                            onChanged: (val) {
                              setState(() {
                                DevicePrinterRouting.setBillPrinter(s, _currentMachineId, val ?? '');
                              });
                            },
                          ),
                        ),
                      ),
                    ],
                  ),
                  _customSection(
                    'Token System (Sweet Shop / Food Court Case)',
                    'Generate sequential Token Numbers on bills and print station token slips per counter.',
                    [
                      _settingRow(
                        title: 'Enable Token System',
                        description: 'Automatically allocate Token Numbers (e.g. TK-101) on checkout and print token slips',
                        control: Switch.adaptive(
                          value: s.enableTokenSystem,
                          onChanged: (v) => setState(() => s.enableTokenSystem = v),
                        ),
                      ),
                      if (s.enableTokenSystem) ...[
                        _settingRow(
                          title: 'Token Slip Copy Count',
                          description: 'Default token slips printed for pickup counters if not overridden in station routing (1, 2, 3...)',
                          control: SizedBox(
                            width: 280,
                            child: DropdownButtonFormField<int>(
                              value: s.tokenCopiesCount,
                              items: List.generate(5, (i) => i + 1)
                                  .map((val) => DropdownMenuItem(
                                        value: val,
                                        child: Text('$val Cop${val > 1 ? "ies" : "y"}'),
                                      ))
                                  .toList(),
                              onChanged: (val) {
                                if (val != null) {
                                  setState(() => s.tokenCopiesCount = val);
                                }
                              },
                            ),
                          ),
                        ),
                        _settingRow(
                          title: 'Configure Token Sequence',
                          description: 'Set Token number prefixes, start numbers, and daily reset rules',
                          control: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF0D9488),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                            ),
                            onPressed: () => Navigator.push(
                              context,
                              MaterialPageRoute(builder: (_) => const DocumentSequenceScreen()),
                            ),
                            icon: const Icon(Icons.numbers, size: 16),
                            label: const Text('Configure Token Sequence'),
                          ),
                        ),
                        _settingRow(
                          title: 'Station Token Printer Routing',
                          description: 'Map physical printers & copy counts for Item Master locations dynamically per machine',
                          isLast: true,
                          control: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF0B5CAD),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                            ),
                            onPressed: () => DevicePrinterRouting.showRoutingDialog(
                              context: context,
                              settings: s,
                              sectionKey: 'tokens',
                              title: 'Station Token Printer Routing',
                              currentMachineId: _currentMachineId,
                              onSaved: () => setState(() {}),
                            ),
                            icon: const Icon(Icons.print, size: 16),
                            label: const Text('Map Token Station Printers'),
                          ),
                        ),
                      ],
                    ],
                  ),
                  _customSection(
                    'Restaurant Billing & Settlement Workflow',
                    'Choose how restaurant dine-in tables and food orders are settled: direct immediate payment (like Retail) or print bill first and settle later.',
                    [
                      _settingRow(
                        title: 'Restaurant Settlement Mode',
                        description: s.restaurantSettlementMode == 'DIRECT'
                            ? '⚡ Direct Settlement (Retailer Style): When cashier checks out a restaurant order or table, payment is tendered directly, bill is marked COMPLETED immediately, and table is freed.'
                            : '🖨️ Settlement After Bill Print (Dine-in Flow): Clicking Print Bill generates customer provisional bill (RUNNING/PRINTED status). Final payment is settled later from the Reprint / Modify Sales Bill screen.',
                        isLast: true,
                        control: SizedBox(
                          width: 320,
                          child: DropdownButtonFormField<String>(
                            isExpanded: true,
                            value: s.restaurantSettlementMode == 'AFTER_BILL_PRINT' ? 'AFTER_BILL_PRINT' : 'DIRECT',
                            decoration: const InputDecoration(
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            items: const [
                              DropdownMenuItem(
                                value: 'DIRECT',
                                child: Text('⚡ Direct Settlement (Retail Style)', style: TextStyle(fontWeight: FontWeight.w600)),
                              ),
                              DropdownMenuItem(
                                value: 'AFTER_BILL_PRINT',
                                child: Text('🖨️ Settlement After Bill Print (Dine-in)', style: TextStyle(fontWeight: FontWeight.w600)),
                              ),
                            ],
                            onChanged: (val) {
                              if (val != null) {
                                setState(() => s.restaurantSettlementMode = val);
                              }
                            },
                          ),
                        ),
                      ),
                    ],
                  ),
                  _customSection(
                    'Global Invoicing Details',
                    'Configure standard tax regimes, invoice formats, and country rules.',
                    [
                      _settingRow(
                        title: 'Billing Country',
                        description: 'Country name used for invoice compliance and tax headers (e.g. USA, India, Kenya, UK, UAE)',
                        control: SizedBox(
                          width: 280,
                          child: TextFormField(
                            key: ValueKey('gInvoicingCountry-${s.billingCountry}'),
                            initialValue: s.billingCountry,
                            decoration: const InputDecoration(
                              hintText: 'e.g. United States, India, UK',
                              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            ),
                            onChanged: (value) {
                              final country = value.trim().isEmpty ? 'India' : value.trim();
                              s.billingCountry = country;
                              CurrencyService.updateFromSettings(s);
                            },
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Tax Groups & Sub-Tax Components',
                        description: 'Build custom Tax Groups and add stacked sub-tax components (State Tax, City Tax, Transit Tax, GST, PST, CTL)',
                        isLast: true,
                        control: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF2563EB),
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          onPressed: () => Navigator.push(
                            context,
                            MaterialPageRoute(builder: (_) => const TaxGroupSetupScreen()),
                          ).then((_) => _loadSettingsData()),
                          icon: const Icon(Icons.account_balance_wallet, size: 16),
                          label: const Text('Manage Tax Groups & Components'),
                        ),
                      ),
                    ],
                  ),
                  _customSection(
                    'Default Billing Charges',
                    'Configure auto-applied packaging, delivery, or custom surcharges.',
                    [
                      ...List.generate(
                        s.defaultCharges.length,
                        (index) => Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 8.0),
                          child: _chargeTile(
                            s.defaultCharges[index],
                            onChanged: (updated) {
                              setState(() => s.defaultCharges[index] = updated);
                            },
                            onDelete: s.defaultCharges.length <= 1
                                ? null
                                : () {
                                    setState(() => s.defaultCharges.removeAt(index));
                                  },
                          ),
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.only(left: 20.0, bottom: 16.0, top: 8.0),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: OutlinedButton.icon(
                            onPressed: () {
                              setState(() {
                                s.defaultCharges.add(
                                  const BillingCharge(
                                    name: 'Custom',
                                    code: 'CUSTOM',
                                    amount: 0,
                                    calculationValue: 0,
                                    taxable: false,
                                    autoApply: false,
                                    isEnabled: false,
                                    taxType: 'GST',
                                    taxPercent: 0,
                                  ),
                                );
                              });
                            },
                            icon: const Icon(Icons.add, size: 18),
                            label: const Text('Add Charge Rule'),
                          ),
                        ),
                      ),
                    ],
                  ),
                ], constraints),

                // 4. BRANDING TAB
                buildTabBody([
                  _customSection(
                    'Store Branding & Support Metadata',
                    'Customize invoice labels, support emails, contact phone lines, and websites.',
                    [
                      _settingRow(
                        title: 'Company / Organization Name',
                        description: 'Primary legal business name printed at the top of bills',
                        control: SizedBox(
                          width: 280,
                          child: TextFormField(
                            key: ValueKey('branding-company-${_branding.companyName}'),
                            initialValue: _branding.companyName,
                            onChanged: (value) => _branding = _branding.copyWith(companyName: value),
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Product / System Name',
                        description: 'Primary label for title bars and login screens',
                        control: SizedBox(
                          width: 280,
                          child: TextFormField(
                            key: ValueKey('branding-product-${_branding.productName}'),
                            initialValue: _branding.productName,
                            onChanged: (value) => _branding = _branding.copyWith(productName: value),
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Powered By Tagline',
                        description: 'Brand attribution tagline printed at the bottom of bills and title bars',
                        control: SizedBox(
                          width: 280,
                          child: TextFormField(
                            key: ValueKey('branding-powered-${_branding.poweredByLabel}'),
                            initialValue: _branding.poweredByLabel,
                            decoration: InputDecoration(
                              hintText: 'e.g. Powered by ${_branding.companyName}',
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                              ),
                            ),
                            onChanged: (value) => _branding = _branding.copyWith(poweredByLabel: value),
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Support Desk Email',
                        description: 'Target contact email address for customer tickets',
                        control: SizedBox(
                          width: 280,
                          child: TextFormField(
                            key: ValueKey('branding-email-${_branding.supportEmail}'),
                            initialValue: _branding.supportEmail,
                            onChanged: (value) => _branding = _branding.copyWith(supportEmail: value),
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Support Desk Phone',
                        description: 'Contact helpline phone number shown on support panels',
                        control: SizedBox(
                          width: 280,
                          child: TextFormField(
                            key: ValueKey('branding-phone-${_branding.supportPhone}'),
                            initialValue: _branding.supportPhone,
                            onChanged: (value) => _branding = _branding.copyWith(supportPhone: value),
                          ),
                        ),
                      ),
                      _settingRow(
                        title: 'Support Website URL',
                        description: 'Reference business website domain linked in footer',
                        isLast: true,
                        control: SizedBox(
                          width: 280,
                          child: TextFormField(
                            key: ValueKey('branding-web-${_branding.supportWebsite}'),
                            initialValue: _branding.supportWebsite,
                            onChanged: (value) => _branding = _branding.copyWith(supportWebsite: value),
                          ),
                        ),
                      ),
                    ],
                  ),
                ], constraints),

                // 5. KEYBOARD SHORTCUTS TAB
                if (showShortcuts)
                  buildTabBody([
                  _customSection(
                    'Keyboard Shortcuts Guide',
                    'Use hotkeys to quickly navigate screens without using a mouse.',
                    [
                      Padding(
                        padding: const EdgeInsets.all(20.0),
                        child: _buildKeyboardShortcutsSection(Theme.of(context)),
                      ),
                    ],
                  ),
                ], constraints),

                // 6. SALE & PAYMENT TAB
                if (showSaleAndPayment)
                  buildTabBody([
                    _customSection(
                      'Sale Channels & Payment Options',
                      'Manage customized sale channels and payment options used during checkouts.',
                      [
                        if (_loadingSettingsData)
                          const Padding(
                            padding: EdgeInsets.all(24.0),
                            child: Center(child: CircularProgressIndicator()),
                          )
                        else ...[
                          _saleSourcesSettingsSection(),
                          const Divider(),
                          _paymentMethodsSettingsSection(),
                        ]
                      ],
                    ),
                  ], constraints),

                // 8. PROMOS & CONFIGS TAB
                if (showPromosAndConfigs)
                  _buildPromosAndConfigsTab(buildTabBody, constraints),

                // 9. MARKETPLACE & VENDOR TAB
                if (showMarketplace)
                  const VendorMarketplaceSettingsView(),

                // 10. BUSINESS MODULE TAB
                _buildBusinessModuleTab(buildTabBody, constraints),
              ],
            );
          },
        ),
      );
  }

  Widget _buildPromosAndConfigsTab(
      Widget Function(List<Widget>, BoxConstraints) buildTabBody,
      BoxConstraints constraints) {
    return buildTabBody([
      _customSection(
        'Promotions, Discounts & Commission Rules',
        'Configure outlet-wide discount ceilings, automated happy hour pricing, bill value promos, and salesperson commissions.',
        [
          _settingRow(
            title: 'Outlet Maximum Manual Discount (%)',
            description: 'Set maximum manual discount percentage allowed across all billing terminals in this outlet',
            control: OutlinedButton.icon(
              onPressed: () => _showOutletMaxDiscountDialog(),
              icon: const Icon(Icons.percent_rounded, size: 18),
              label: const Text('Outlet Max Discount %'),
            ),
          ),
          _settingRow(
            title: 'Happy Hour Pricing',
            description: 'Configure automated time-based happy hour discounts and pricing rules',
            control: OutlinedButton.icon(
              onPressed: () {
                Navigator.push(
                  context,
                  MaterialPageRoute(builder: (context) => const HappyHourConfigScreen()),
                );
              },
              icon: const Icon(Icons.alarm_on_rounded, size: 18),
              label: const Text('Configure Happy Hour'),
            ),
          ),
          _settingRow(
            title: 'Bill Value Promotions',
            description: 'Set up bill amount threshold discounts and promotional schemes',
            control: OutlinedButton.icon(
              onPressed: () {
                Navigator.push(
                  context,
                  MaterialPageRoute(builder: (context) => const BillValuePromoConfigScreen()),
                );
              },
              icon: const Icon(Icons.discount_rounded, size: 18),
              label: const Text('Configure Promos'),
            ),
          ),
          _settingRow(
            title: 'Sales Commission Rules',
            description: 'Manage commission rules and incentive structures for staff and sales channels',
            isLast: true,
            control: OutlinedButton.icon(
              onPressed: () {
                Navigator.push(
                  context,
                  MaterialPageRoute(builder: (context) => const CommissionRulesScreen()),
                );
              },
              icon: const Icon(Icons.rule_folder_rounded, size: 18),
              label: const Text('Configure Commissions'),
            ),
          ),
        ],
      ),
    ], constraints);
  }

    Future<void> _changeModuleSuite(String value) async {
    final ok = await OutletController().updateBusinessModule(value);
    if (ok) {
      final userMap = await TokenStorage.getUser();
      if (userMap != null) {
        userMap['business_module'] = value;
        userMap['outlet_module'] = value;
        await TokenStorage.saveUser(userMap);
      }
      final outletCode = await TokenStorage.getOutletCode();
      if (outletCode != null && outletCode.isNotEmpty) {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString('brand_module_$outletCode', value);
      }
      final newCount = _calculateTabCount(value);
      final targetIndex = newCount - 1; // Explicitly stay on Business Module tab
      _initTabController(newCount, targetIndex);
      final hasInv = ModuleCapability.hasInventory(value);
      final settingsCtrl = context.read<SystemSettingsController>();
      if (settingsCtrl.settings != null) {
        settingsCtrl.settings!.allowNegativeStock = !hasInv;
      }
      setState(() {
        _currentActiveModule = value;
        _selectedCustomModules = ModuleCapability.parseModules(value).where((m) => m != 'ALL').toSet();
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Business Modules updated to ${ModuleCapability.formatDisplayModules(value)}. Navigation menus refreshed.'),
            backgroundColor: const Color(0xFF10B981),
          ),
        );
      }
    } else {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Failed to update Business Module'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  Widget _buildBusinessModuleTab(
      Widget Function(List<Widget>, BoxConstraints) buildTabBody,
      BoxConstraints constraints) {
    final activeModulesList = ModuleCapability.parseModules(_currentActiveModule).where((m) => m != 'ALL').toList();
    final activeTitle = ModuleCapability.formatDisplayModules(_currentActiveModule);

    final allModulesDef = [
      {
        'key': 'RETAIL',
        'name': 'Retail POS & Counter Billing',
        'desc': 'Point of Sale counter, barcode scanner, hold/draft bills, and online delivery portal',
        'icon': Icons.point_of_sale_rounded,
        'color': const Color(0xFF10B981),
        'features': [
          'Enterprise Counter Billing & POS',
          'Hold Bills & Draft Sales',
          'Sales Bill Modify & Reprint',
          'Online Orders & Delivery Portal',
          'Customer CRM & Loyalty Program',
        ]
      },
      {
        'key': 'RESTAURANT',
        'name': 'Restaurant & Dining (KDS/KOTs)',
        'desc': 'Kitchen Display System (KDS), Table Designer, Floor Plan, Captain & Waiter Floor',
        'icon': Icons.restaurant_rounded,
        'color': Colors.orange,
        'features': [
          'Kitchen Display System (KDS Live Screen)',
          'Floor Plan & Dining Table Configurator',
          'Captain Dashboard & Waiter Handheld',
          'Table Reservations & Running Orders',
          'Kitchen Order Tickets (KOTs History)',
        ]
      },
      {
        'key': 'INVENTORY',
        'name': 'Stock & Warehouse Management',
        'desc': 'Item Master, Stock Issue, Goods Receiving (GRN), Purchase Orders, and Warehouse Transfers',
        'icon': Icons.inventory_2_rounded,
        'color': Colors.blue,
        'features': [
          'Item Master, Barcodes & Units',
          'Purchase Orders & Goods Receiving (GRN)',
          'Location Stock Transfers & Dispatches',
          'Damage Items & Wastage Registry',
          'Product Assembly & Recipe BOM',
        ]
      },
      {
        'key': 'CLINIC',
        'name': 'Clinic & OPD Healthcare',
        'desc': 'Doctor Appointments, Patient OPD Consultations, Medical Prescriptions & Pharmacy',
        'icon': Icons.local_hospital_rounded,
        'color': const Color(0xFF0D9488),
        'features': [
          'Doctor Directory & Specialist Profiles',
          'Patient Reception & Appointments',
          'Clinical Notes & Doctor Consultations',
          'Medical Prescriptions with Medicine Stock',
          'OPD Queue & Healthcare Billing',
        ]
      },
      {
        'key': 'ACCOUNTING',
        'name': 'Finance & Accounting Hub',
        'desc': 'Double-entry accounting, Chart of Accounts, Vouchers, Bank Accounts, and Balance Sheets',
        'icon': Icons.account_balance_rounded,
        'color': const Color(0xFF7C3AED),
        'features': [
          'Chart of Accounts & Ledgers',
          'Accounting Vouchers (Contra, Payment, Receipt, Journal)',
          'Company Bank Accounts & Cash Registry',
          'Trial Balance, Profit & Loss & Balance Sheet',
          'Financial Analytics & Expense Tracking',
        ]
      },
      {
        'key': 'HRMS',
        'name': 'HRMS & Staff Management',
        'desc': 'Employee Master, Shifts & Roster, Biometric Attendance Sync, and Monthly Payroll',
        'icon': Icons.badge_rounded,
        'color': const Color(0xFF6366F1),
        'features': [
          'Employee Directory & KYC Profiles',
          'Shifts & Weekly Roster Scheduler',
          'Punch-In / Out Attendance Logs',
          'Biometric Integration (ZKTeco/eSSL & Push)',
          'Leave Requests & Monthly Payroll Run',
        ]
      },
    ];

    void applyPreset(String preset) {
      if (preset == 'ALL') {
        _changeModuleSuite('ALL');
      } else if (preset == 'RETAIL') {
        _changeModuleSuite('RETAIL');
      } else if (preset == 'RETAIL_INVENTORY') {
        _changeModuleSuite('RETAIL,INVENTORY');
      } else if (preset == 'RESTAURANT') {
        _changeModuleSuite('RESTAURANT');
      } else if (preset == 'RESTAURANT_INVENTORY') {
        _changeModuleSuite('RESTAURANT,INVENTORY');
      } else if (preset == 'CLINIC') {
        _changeModuleSuite('CLINIC');
      } else if (preset == 'CLINIC_INVENTORY') {
        _changeModuleSuite('CLINIC,INVENTORY');
      } else if (preset == 'INVENTORY') {
        _changeModuleSuite('INVENTORY');
      } else if (preset == 'ACCOUNTING') {
        _changeModuleSuite('ACCOUNTING');
      } else if (preset == 'HRMS') {
        _changeModuleSuite('HRMS');
      }
    }

    return buildTabBody([
      // 1. Current Active Suite Banner
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFE2E8F0)),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withOpacity(0.02),
              blurRadius: 10,
              offset: const Offset(0, 4),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEFF6FF),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Icon(Icons.widgets_rounded, color: Color(0xFF2563EB), size: 26),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Active Workstation Feature Suite',
                        style: TextStyle(fontSize: 12, color: Color(0xFF64748B), fontWeight: FontWeight.bold),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        activeTitle,
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Color(0xFF0F172A)),
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xFFECFDF5),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: const Color(0xFFA7F3D0)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(width: 8, height: 8, decoration: const BoxDecoration(shape: BoxShape.circle, color: Color(0xFF10B981))),
                      const SizedBox(width: 6),
                      Text(
                        '${activeModulesList.length} Active Modules',
                        style: const TextStyle(color: Color(0xFF065F46), fontSize: 12, fontWeight: FontWeight.bold),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: activeModulesList.map((modKey) {
                final match = allModulesDef.firstWhere((m) => m['key'] == modKey, orElse: () => {
                  'name': modKey,
                  'color': const Color(0xFF2563EB),
                });
                final color = match['color'] as Color;
                return Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(
                    color: color.withOpacity(0.08),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: color.withOpacity(0.3)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.check_circle_rounded, size: 14, color: color),
                      const SizedBox(width: 6),
                      Text(
                        match['name'] as String,
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: color),
                      ),
                    ],
                  ),
                );
              }).toList(),
            ),
          ],
        ),
      ),
      const SizedBox(height: 20),

      // 2. Quick Presets Section
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '1. Quick Module Presets (Single Click)',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF1E293B)),
            ),
            const SizedBox(height: 4),
            const Text(
              'Switch to a standard business suite with 1 click',
              style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 10,
              runSpacing: 8,
              children: [
                ActionChip(
                  avatar: const Icon(Icons.point_of_sale_outlined, size: 16),
                  label: const Text('🛒 Retail POS Only'),
                  backgroundColor: _currentActiveModule == 'RETAIL' ? const Color(0xFFD1FAE5) : Colors.white,
                  onPressed: () => applyPreset('RETAIL'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.shopping_bag_outlined, size: 16),
                  label: const Text('🛍️ POS + Stock'),
                  backgroundColor: _currentActiveModule == 'RETAIL,INVENTORY' ? const Color(0xFFD1FAE5) : Colors.white,
                  onPressed: () => applyPreset('RETAIL_INVENTORY'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.restaurant_outlined, size: 16),
                  label: const Text('🍽️ Restaurant Only'),
                  backgroundColor: _currentActiveModule == 'RESTAURANT' ? const Color(0xFFFFEDD5) : Colors.white,
                  onPressed: () => applyPreset('RESTAURANT'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.restaurant_menu_outlined, size: 16),
                  label: const Text('🍽️ Restaurant + Stock'),
                  backgroundColor: _currentActiveModule == 'RESTAURANT,INVENTORY' ? const Color(0xFFFFEDD5) : Colors.white,
                  onPressed: () => applyPreset('RESTAURANT_INVENTORY'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.local_hospital_outlined, size: 16),
                  label: const Text('🩺 Clinic / OPD Only'),
                  backgroundColor: _currentActiveModule == 'CLINIC' ? const Color(0xFFCCFBF1) : Colors.white,
                  onPressed: () => applyPreset('CLINIC'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.medical_services_outlined, size: 16),
                  label: const Text('🩺 Clinic + Pharmacy'),
                  backgroundColor: _currentActiveModule == 'CLINIC,INVENTORY' ? const Color(0xFFCCFBF1) : Colors.white,
                  onPressed: () => applyPreset('CLINIC_INVENTORY'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.inventory_2_outlined, size: 16),
                  label: const Text('📦 Inventory Only (Warehouse & PO)'),
                  backgroundColor: _currentActiveModule == 'INVENTORY' ? const Color(0xFFDBEAFE) : Colors.white,
                  onPressed: () => applyPreset('INVENTORY'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.account_balance_outlined, size: 16),
                  label: const Text('📊 Finance & Accounts Hub'),
                  backgroundColor: _currentActiveModule == 'ACCOUNTING' ? const Color(0xFFEDE9FE) : Colors.white,
                  onPressed: () => applyPreset('ACCOUNTING'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.badge_outlined, size: 16),
                  label: const Text('👥 HRMS & Attendance Only'),
                  backgroundColor: _currentActiveModule == 'HRMS' ? const Color(0xFFE0E7FF) : Colors.white,
                  onPressed: () => applyPreset('HRMS'),
                ),
                ActionChip(
                  avatar: const Icon(Icons.all_inclusive, size: 16, color: Color(0xFF7C3AED)),
                  label: const Text('🌐 Full Enterprise Suite (All Modules)', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF7C3AED))),
                  backgroundColor: _currentActiveModule == 'ALL' ? const Color(0xFFEDE9FE) : Colors.white,
                  onPressed: () => applyPreset('ALL'),
                ),
              ],
            ),
          ],
        ),
      ),
      const SizedBox(height: 20),

      // 3. Custom Multi-Module Suite Selector (Checkbox Grid)
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: const [
                    Text(
                      '2. Custom Multi-Module Selection',
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF1E293B)),
                    ),
                    SizedBox(height: 4),
                    Text(
                      'Select any custom combination of modules for this outlet',
                      style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    ),
                  ],
                ),
                Row(
                  children: [
                    TextButton(
                      onPressed: () {
                        setState(() {
                          _selectedCustomModules = allModulesDef.map((m) => m['key'] as String).toSet();
                        });
                      },
                      child: const Text('Select All', style: TextStyle(fontSize: 12)),
                    ),
                    TextButton(
                      onPressed: () {
                        setState(() {
                          _selectedCustomModules = {'RETAIL'};
                        });
                      },
                      child: const Text('Reset', style: TextStyle(fontSize: 12, color: Colors.grey)),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 14),
            ListView.separated(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: allModulesDef.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (ctx, i) {
                final m = allModulesDef[i];
                final key = m['key'] as String;
                final name = m['name'] as String;
                final desc = m['desc'] as String;
                final icon = m['icon'] as IconData;
                final color = m['color'] as Color;
                final isChecked = _selectedCustomModules.contains(key);

                return InkWell(
                  onTap: () {
                    setState(() {
                      if (isChecked) {
                        if (_selectedCustomModules.length > 1) {
                          _selectedCustomModules.remove(key);
                        }
                      } else {
                        _selectedCustomModules.add(key);
                      }
                    });
                  },
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    decoration: BoxDecoration(
                      color: isChecked ? color.withOpacity(0.05) : const Color(0xFFF8FAFC),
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
                        const SizedBox(width: 14),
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
                            setState(() {
                              if (val == true) {
                                _selectedCustomModules.add(key);
                              } else {
                                if (_selectedCustomModules.length > 1) {
                                  _selectedCustomModules.remove(key);
                                }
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
            const SizedBox(height: 16),
            Align(
              alignment: Alignment.centerRight,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF2563EB),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                icon: const Icon(Icons.save_rounded, size: 18),
                label: Text(
                  'Apply ${_selectedCustomModules.length} Selected Modules',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                ),
                onPressed: () {
                  if (_selectedCustomModules.isEmpty) {
                    _selectedCustomModules.add('RETAIL');
                  }
                  String targetValue;
                  if (_selectedCustomModules.length == allModulesDef.length) {
                    targetValue = 'ALL';
                  } else if (_selectedCustomModules.length == 1) {
                    targetValue = _selectedCustomModules.first;
                  } else {
                    targetValue = _selectedCustomModules.join(',');
                  }
                  _changeModuleSuite(targetValue);
                },
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 20),

      // 4. Detailed Module Features Breakdown
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '3. Module Feature Suite Reference',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF1E293B)),
            ),
            const SizedBox(height: 14),
            ...allModulesDef.map((m) {
              final key = m['key'] as String;
              final name = m['name'] as String;
              final color = m['color'] as Color;
              final features = m['features'] as List<String>;
              final isEnabled = activeModulesList.contains(key) || _currentActiveModule == 'ALL';

              return Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: _moduleCard(
                  title: name,
                  badgeColor: color,
                  isSelected: isEnabled,
                  features: features,
                  onTap: () => applyPreset(key),
                ),
              );
            }).toList(),
          ],
        ),
      ),
    ], constraints);
  }

  Widget _moduleCard({
    required String title,
    required Color badgeColor,
    required bool isSelected,
    required List<String> features,
    VoidCallback? onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isSelected ? badgeColor.withOpacity(0.08) : Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: isSelected ? badgeColor : const Color(0xFFE2E8F0),
          width: isSelected ? 2 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: isSelected ? badgeColor : const Color(0xFF1E293B),
                ),
              ),
              const Spacer(),
              if (isSelected)
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: badgeColor,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Text(
                    'ACTIVE MODULE',
                    style: TextStyle(
                        color: Colors.white,
                        fontSize: 10,
                        fontWeight: FontWeight.bold),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: features.map((f) {
              return Chip(
                label: Text(f, style: const TextStyle(fontSize: 11)),
                padding: const EdgeInsets.all(2),
                materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                backgroundColor: const Color(0xFFF1F5F9),
              );
            }).toList(),
          ),
        ],
      ),
    ),
  );
  }

  List<TaxGroup> _loadedTaxGroups = [];

  Future<void> _loadSettingsData() async {
    setState(() => _loadingSettingsData = true);
    try {
      final salesCtrl = SalesController();
      final sources = await salesCtrl.listSaleSources();
      final methods = await salesCtrl.listPaymentMethods();
      List<TaxGroup> groups = [];
      try {
        final taxGroupsRes = await ApiClient.get(ApiEndpoints.taxGroups);
        if (taxGroupsRes['success'] == true && taxGroupsRes['data'] != null) {
          final raw = taxGroupsRes['data'] as List;
          groups = raw.map((e) => TaxGroup.fromJson(Map<String, dynamic>.from(e))).toList();
        }
      } catch (_) {}
      setState(() {
        _settingsSaleSources = sources;
        _settingsPaymentMethods = methods;
        _loadedTaxGroups = groups;
      });
    } catch (_) {}
    setState(() => _loadingSettingsData = false);
  }

  Future<void> _toggleSourceActive(int id, String name, bool val) async {
    try {
      final salesCtrl = SalesController();
      await salesCtrl.updateSaleSource(id, name: name, isActive: val);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Sale source status updated')),
      );
      _loadSettingsData();
    } catch (e) {
      showErrorSnackbar(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _deleteSource(int id) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete Sale Source'),
        content: const Text('Are you sure you want to delete this sale source? This will fail if it has already been used in sales.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Delete', style: TextStyle(color: Colors.red))),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      final salesCtrl = SalesController();
      await salesCtrl.deleteSaleSource(id);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Sale source deleted successfully')),
      );
      _loadSettingsData();
    } catch (e) {
      showErrorSnackbar(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _showAddEditSourceDialog({Map<String, dynamic>? source}) async {
    final isEdit = source != null;
    final nameCtrl = TextEditingController(text: isEdit ? source['name'] : '');
    final commissionCtrl = TextEditingController(text: isEdit ? (source['commission_rate'] ?? 0.0).toString() : '0.0');
    final gstCtrl = TextEditingController(text: isEdit ? (source['gst_rate_on_commission'] ?? 0.0).toString() : '0.0');
    final tdsCtrl = TextEditingController(text: isEdit ? (source['tds_rate'] ?? 0.0).toString() : '0.0');
    final tcsCtrl = TextEditingController(text: isEdit ? (source['tcs_rate'] ?? 0.0).toString() : '0.0');

    await showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(isEdit ? 'Edit Sale Source' : 'Add Sale Source'),
        content: SizedBox(
          width: 320,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(labelText: 'Source Name', hintText: 'e.g. Flipkart, Amazon, Meesho'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: commissionCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'Commission Rate (%)', hintText: '0.00'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: gstCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'GST on Commission (%)', hintText: '0.00'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: tdsCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'TDS Rate (%)', hintText: '0.00'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: tcsCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: 'TCS Rate (%)', hintText: '0.00'),
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final name = nameCtrl.text.trim();
              if (name.isEmpty) return;
              final commission = double.tryParse(commissionCtrl.text.trim()) ?? 0.0;
              final gst = double.tryParse(gstCtrl.text.trim()) ?? 0.0;
              final tds = double.tryParse(tdsCtrl.text.trim()) ?? 0.0;
              final tcs = double.tryParse(tcsCtrl.text.trim()) ?? 0.0;

              try {
                final salesCtrl = SalesController();
                if (isEdit) {
                  await salesCtrl.updateSaleSource(
                    source['id'],
                    name: name,
                    isActive: source['is_active'] == true,
                    commissionRate: commission,
                    gstRateOnCommission: gst,
                    tdsRate: tds,
                    tcsRate: tcs,
                  );
                } else {
                  await salesCtrl.createSaleSource(
                    name,
                    commissionRate: commission,
                    gstRateOnCommission: gst,
                    tdsRate: tds,
                    tcsRate: tcs,
                  );
                }
                if (context.mounted) Navigator.pop(context);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(isEdit ? 'Sale source updated' : 'Sale source added')),
                );
                _loadSettingsData();
              } catch (e) {
                showErrorSnackbar(e.toString().replaceFirst('Exception: ', ''));
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  Future<void> _togglePaymentMethodActive(int id, String name, bool val) async {
    try {
      final salesCtrl = SalesController();
      await salesCtrl.updatePaymentMethod(id, name: name, isActive: val);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Payment method status updated')),
      );
      _loadSettingsData();
    } catch (e) {
      showErrorSnackbar(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _deletePaymentMethod(int id) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete Payment Method'),
        content: const Text('Are you sure you want to delete this payment method? This will fail if it has already been used in sales.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Delete', style: TextStyle(color: Colors.red))),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      final salesCtrl = SalesController();
      await salesCtrl.deletePaymentMethod(id);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Payment method deleted successfully')),
      );
      _loadSettingsData();
    } catch (e) {
      showErrorSnackbar(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _showAddEditPaymentMethodDialog({Map<String, dynamic>? method}) async {
    final isEdit = method != null;
    final nameCtrl = TextEditingController(text: isEdit ? method['name'] : '');
    await showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(isEdit ? 'Edit Payment Method' : 'Add Payment Method'),
        content: TextField(
          controller: nameCtrl,
          decoration: const InputDecoration(labelText: 'Payment Method Name', hintText: 'e.g. PHONEPE, GPAY, PAYTM'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final name = nameCtrl.text.trim();
              if (name.isEmpty) return;
              try {
                final salesCtrl = SalesController();
                if (isEdit) {
                  await salesCtrl.updatePaymentMethod(method['id'], name: name, isActive: method['is_active'] == true);
                } else {
                  await salesCtrl.createPaymentMethod(name);
                }
                if (context.mounted) Navigator.pop(context);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(isEdit ? 'Payment method updated' : 'Payment method added')),
                );
                _loadSettingsData();
              } catch (e) {
                showErrorSnackbar(e.toString().replaceFirst('Exception: ', ''));
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  Widget _saleSourcesSettingsSection() {
    final theme = Theme.of(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20.0, vertical: 12.0),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Sale Sources / Channels',
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
              ),
              FilledButton.icon(
                onPressed: () => _showAddEditSourceDialog(),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Add Source'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        _settingsSaleSources.isEmpty
            ? const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(child: Text('No custom sale sources added yet.')),
              )
            : ListView.separated(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: _settingsSaleSources.length,
                separatorBuilder: (_, __) => const Divider(height: 1),
                itemBuilder: (context, index) {
                  final src = _settingsSaleSources[index];
                  final isSystem = src['is_system'] == true;
                  final isActive = src['is_active'] == true;

                  return ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 20),
                    title: Text(src['name'].toString()),
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (isSystem)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              color: Colors.blue.withOpacity(0.1),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: const Text(
                              'System',
                              style: TextStyle(color: Colors.blue, fontSize: 11, fontWeight: FontWeight.bold),
                            ),
                          ),
                        const SizedBox(width: 8),
                        Switch.adaptive(
                          value: isActive,
                          onChanged: isSystem
                              ? null
                              : (val) => _toggleSourceActive(src['id'], src['name'], val),
                        ),
                        IconButton(
                          icon: const Icon(Icons.edit_outlined),
                          onPressed: isSystem
                              ? null
                              : () => _showAddEditSourceDialog(source: src),
                        ),
                        IconButton(
                          icon: const Icon(Icons.delete_outline, color: Colors.red),
                          onPressed: isSystem
                              ? null
                              : () => _deleteSource(src['id']),
                        ),
                      ],
                    ),
                  );
                },
              ),
      ],
    );
  }

  Widget _paymentMethodsSettingsSection() {
    final theme = Theme.of(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20.0, vertical: 12.0),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Payment Methods',
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
              ),
              FilledButton.icon(
                onPressed: () => _showAddEditPaymentMethodDialog(),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Add Method'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        _settingsPaymentMethods.isEmpty
            ? const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(child: Text('No custom payment methods added yet.')),
              )
            : ListView.separated(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: _settingsPaymentMethods.length,
                separatorBuilder: (_, __) => const Divider(height: 1),
                itemBuilder: (context, index) {
                  final method = _settingsPaymentMethods[index];
                  final isSystem = method['is_system'] == true;
                  final isActive = method['is_active'] == true;
                  final isCash = method['name'].toString().toUpperCase() == 'CASH';

                  return ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 20),
                    title: Text(
                      method['name'].toString(),
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        color: (isCash || isActive) ? null : Colors.grey.shade600,
                      ),
                    ),
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (isSystem)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              color: Colors.blue.withOpacity(0.1),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              isCash ? 'Primary' : 'System',
                              style: const TextStyle(color: Colors.blue, fontSize: 11, fontWeight: FontWeight.bold),
                            ),
                          ),
                        const SizedBox(width: 8),
                        Tooltip(
                          message: isCash ? 'Cash is primary and cannot be disabled' : (isActive ? 'Disable Method' : 'Enable Method'),
                          child: Switch.adaptive(
                            value: isCash ? true : isActive,
                            onChanged: isCash
                                ? null
                                : (val) => _togglePaymentMethodActive(method['id'], method['name'], val),
                          ),
                        ),
                        if (!isCash) ...[
                          IconButton(
                            icon: const Icon(Icons.edit_outlined),
                            tooltip: 'Rename Method',
                            onPressed: () => _showAddEditPaymentMethodDialog(method: method),
                          ),
                          IconButton(
                            icon: const Icon(Icons.delete_outline, color: Colors.red),
                            tooltip: 'Delete Method',
                            onPressed: () => _deletePaymentMethod(method['id']),
                          ),
                        ],
                      ],
                    ),
                  );
                },
              ),
      ],
    );
  }

  // ---------------- UPGRADED LAYOUT BUILDERS ----------------

  Widget _customSection(String title, String? description, List<Widget> rows) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 4, bottom: 10, top: 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.bold,
                  fontSize: 16,
                  color: theme.colorScheme.onSurface,
                ),
              ),
              if (description != null) ...[
                const SizedBox(height: 4),
                Text(
                  description,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: isDark ? Colors.white54 : const Color(0xFF64748B),
                  ),
                ),
              ],
            ],
          ),
        ),
        Container(
          decoration: BoxDecoration(
            color: theme.colorScheme.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: isDark ? Colors.white10 : const Color(0xFFE2E8F0),
              width: 1,
            ),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withOpacity(isDark ? 0.2 : 0.02),
                blurRadius: 12,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: Column(
            children: rows,
          ),
        ),
        const SizedBox(height: 12),
      ],
    );
  }

  Widget _settingRow({
    required String title,
    required String description,
    required Widget control,
    bool isLast = false,
  }) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                        fontSize: 14.5,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      description,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: isDark ? Colors.white38 : const Color(0xFF64748B),
                        height: 1.3,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 24),
              control,
            ],
          ),
        ),
        if (!isLast)
          Divider(
            color: isDark ? Colors.white10 : const Color(0xFFF1F5F9),
            height: 1,
            thickness: 1,
            indent: 20,
            endIndent: 20,
          ),
      ],
    );
  }

  Widget _chargeTile(
    BillingCharge charge, {
    required ValueChanged<BillingCharge> onChanged,
    VoidCallback? onDelete,
  }) {
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: charge.name,
                    decoration: const InputDecoration(labelText: 'Charge Name'),
                    onChanged: (value) => onChanged(
                      charge.copyWith(
                        name: value,
                        code: value.toUpperCase().replaceAll(' ', '_'),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                SizedBox(
                  width: 130,
                  child: TextFormField(
                    initialValue: charge.calculationValue.toStringAsFixed(
                      charge.calculationValue % 1 == 0 ? 0 : 2,
                    ),
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(
                      labelText: charge.calculationType == 'PERCENT' ? 'Percent' : 'Amount',
                    ),
                    onChanged: (value) => onChanged(
                      charge.copyWith(
                        amount: charge.calculationType == 'PERCENT'
                            ? charge.amount
                            : (double.tryParse(value.trim()) ?? 0),
                        calculationValue: double.tryParse(value.trim()) ?? 0,
                      ),
                    ),
                  ),
                ),
                if (onDelete != null) ...[
                  const SizedBox(width: 8),
                  IconButton(
                    onPressed: onDelete,
                    icon: const Icon(Icons.delete_outline, color: Colors.red),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Auto Apply'),
                    value: charge.autoApply,
                    onChanged: (value) => onChanged(charge.copyWith(autoApply: value, isEnabled: value)),
                  ),
                ),
                Expanded(
                  child: SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Taxable'),
                    value: charge.taxable,
                    onChanged: (value) => onChanged(charge.copyWith(taxable: value)),
                  ),
                ),
                Expanded(
                  child: SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Enabled'),
                    value: charge.isEnabled,
                    onChanged: (value) => onChanged(charge.copyWith(isEnabled: value)),
                  ),
                ),
              ],
            ),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: charge.calculationType,
                    decoration: const InputDecoration(labelText: 'Charge Type'),
                    items: const [
                      DropdownMenuItem(
                        value: 'AMOUNT',
                        child: Text('Fixed Amount'),
                      ),
                      DropdownMenuItem(
                        value: 'PERCENT',
                        child: Text('Percentage'),
                      ),
                    ],
                    onChanged: (value) {
                      if (value == null) return;
                      onChanged(
                        charge.copyWith(
                          calculationType: value,
                          amount: value == 'PERCENT' ? charge.amount : charge.calculationValue,
                        ),
                      );
                    },
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Builder(
                    builder: (context) {
                      final items = <DropdownMenuItem<String>>[];
                      final knownValues = <String>{};

                      // Add NONE / Exempt option
                      knownValues.add('NONE');
                      items.add(const DropdownMenuItem(
                        value: 'NONE',
                        child: Text('None / Tax Exempt (0%)'),
                      ));

                      // Strictly show only created Tax Groups!
                      for (final g in _loadedTaxGroups) {
                        final key = g.groupCode != null && g.groupCode!.trim().isNotEmpty
                            ? g.groupCode!.trim().toUpperCase()
                            : (g.groupName.trim().isNotEmpty ? g.groupName.trim() : g.id);
                        if (!knownValues.contains(key)) {
                          knownValues.add(key);
                          items.add(
                            DropdownMenuItem(
                              value: key,
                              child: Text(
                                '${g.groupName} (${g.totalRate.toStringAsFixed(2)}%)',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          );
                        }
                      }

                      String selectedVal = charge.taxType.trim();
                      if (!knownValues.contains(selectedVal)) {
                        final match = _loadedTaxGroups.where((g) =>
                            g.groupName.trim().toLowerCase() == selectedVal.toLowerCase() ||
                            g.id == selectedVal ||
                            (g.groupCode != null && g.groupCode!.trim().toUpperCase() == selectedVal.toUpperCase())).firstOrNull;
                        if (match != null) {
                          selectedVal = match.groupCode != null && match.groupCode!.trim().isNotEmpty
                              ? match.groupCode!.trim().toUpperCase()
                              : match.groupName;
                        } else {
                          selectedVal = 'NONE';
                        }
                      }

                      return DropdownButtonFormField<String>(
                        key: ValueKey('chargeTax-${charge.code}-$selectedVal'),
                        value: selectedVal,
                        isExpanded: true,
                        decoration: const InputDecoration(labelText: 'Charge Tax Selection / Group'),
                        items: items,
                        onChanged: charge.taxable
                            ? (value) {
                                if (value != null) {
                                  if (value == 'NONE') {
                                    onChanged(charge.copyWith(
                                      taxType: 'NONE',
                                      taxGroupId: null,
                                      taxGroup: null,
                                      taxPercent: 0.0,
                                    ));
                                    return;
                                  }
                                  final matchGroup = _loadedTaxGroups.where((g) {
                                    final key = g.groupCode != null && g.groupCode!.trim().isNotEmpty
                                        ? g.groupCode!.trim().toUpperCase()
                                        : (g.groupName.trim().isNotEmpty ? g.groupName.trim() : g.id);
                                    return key == value;
                                  }).firstOrNull;

                                  if (matchGroup != null) {
                                    onChanged(charge.copyWith(
                                      taxType: value,
                                      taxGroupId: matchGroup.id,
                                      taxGroup: matchGroup,
                                      taxPercent: matchGroup.totalRate,
                                    ));
                                  } else {
                                    onChanged(charge.copyWith(
                                      taxType: value,
                                      taxGroupId: null,
                                      taxGroup: null,
                                    ));
                                  }
                                }
                              }
                            : null,
                      );
                    },
                  ),
                ),
                const SizedBox(width: 12),
                SizedBox(
                  width: 140,
                  child: TextFormField(
                    initialValue: charge.taxPercent.toStringAsFixed(
                      charge.taxPercent % 1 == 0 ? 0 : 2,
                    ),
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    enabled: charge.taxable,
                    decoration: const InputDecoration(labelText: 'Tax %'),
                    onChanged: (value) => onChanged(
                      charge.copyWith(
                        taxPercent: double.tryParse(value.trim()) ?? 0,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildKeyboardShortcutsSection(ThemeData theme) {
    Widget shortcutRow(String keyCombination, String actionDescription) {
      final isDark = theme.brightness == Brightness.dark;

      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: isDark ? const Color(0xFF1E2024) : Colors.grey.shade100,
                borderRadius: BorderRadius.circular(6),
                border: Border.all(color: isDark ? Colors.white10 : Colors.grey.shade300),
                boxShadow: const [
                  BoxShadow(
                    color: Colors.black12,
                    offset: Offset(0, 1.5),
                    blurRadius: 1,
                  )
                ],
              ),
              child: Text(
                keyCombination,
                style: TextStyle(
                  fontFamily: 'monospace',
                  fontWeight: FontWeight.bold,
                  fontSize: 13,
                  color: isDark ? Colors.white70 : Colors.black87,
                ),
              ),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Text(
                actionDescription,
                style: TextStyle(
                  fontSize: 13.5,
                  color: isDark ? Colors.white60 : Colors.black87,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Use hotkeys to quickly navigate through screens and control operations without using a mouse.',
          style: TextStyle(fontStyle: FontStyle.italic, color: Colors.grey),
        ),
        const SizedBox(height: 16),
        const Text(
          'Global Navigation Shortcuts (Anywhere)',
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Colors.blue),
        ),
        const Divider(),
        shortcutRow('Alt + S', 'Open Settings Panel'),
        shortcutRow('Alt + B', 'Open Retail POS Billing Console'),
        shortcutRow('Alt + I', 'Open Item Master'),
        shortcutRow('Alt + W', 'Open WhatsApp Integration Dashboard'),
        shortcutRow('Alt + H', 'Open Help & Support Panel'),
        shortcutRow('Alt + P', 'Open Purchase Order Console'),
        shortcutRow('Alt + G', 'Open Goods Receiving (GRN) Screen'),
        shortcutRow('Alt + R', 'Open Sales Report Console'),
        shortcutRow('Alt + C', 'Open Daily Closing Report Console'),
        shortcutRow('Alt + Y', 'Open Supplier Payments Report'),
        shortcutRow('Alt + F', 'Open Finance / Cash Ledger Console'),
        shortcutRow('Alt + A', 'Open Brand Analysis Report'),
        shortcutRow('Alt + K', 'Open Store Analysis / Stock Balance'),
        shortcutRow('Alt + D', 'Open Damage Item Console'),
        const SizedBox(height: 20),
        const Text(
          'POS Billing / Cart Shortcuts',
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Colors.blue),
        ),
        const Divider(),
        shortcutRow('Ctrl + F', 'Focus & search product in barcode scanner input field'),
        shortcutRow('F2', 'Trigger Checkout Payment dialog directly'),
        shortcutRow('Delete', 'Remove the currently selected/highlighted cart line item (or last item if none selected)'),
        shortcutRow('Escape', 'Close checkout popup / Clear barcode scanner input'),
      ],
    );
  }

  Future<void> _showOutletMaxDiscountDialog() async {
    final currentMax = await LocalPreferences.getMaxDiscountPercent();
    final ctrl = TextEditingController(text: currentMax.toStringAsFixed(0));
    if (!mounted) return;
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Outlet Max Manual Discount (%)'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Set the maximum manual discount percentage allowed across all billing terminals in this outlet.',
              style: TextStyle(fontSize: 13, color: Colors.grey),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: ctrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Max Discount Percentage (%)',
                border: OutlineInputBorder(),
                suffixText: '%',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () async {
              final val = double.tryParse(ctrl.text.trim()) ?? 100.0;
              try {
                await ApiClient.post(ApiEndpoints.settings, {
                  'outlet_max_discount_percent': val,
                });
              } catch (_) {}
              await LocalPreferences.setMaxDiscountPercent(val);
              if (!mounted) return;
              Navigator.pop(ctx);
              ScaffoldMessenger.of(context).showSnackBar(SnackBar(
                content: Text('Outlet max discount saved to database (${val.toStringAsFixed(0)}%)'),
                backgroundColor: Colors.green,
              ));
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }
}
