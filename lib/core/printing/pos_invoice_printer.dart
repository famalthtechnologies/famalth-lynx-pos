import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:convert';

import 'package:intl/intl.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../../models/common/property_info_model.dart';
import '../../models/inventory/sale_item_model.dart';
import '../../models/inventory/sale_order_model.dart';
import '../../models/inventory/tax_breakdown_model.dart';
import '../../models/inventory/settings/system_settings_model.dart';
import 'device_printer_routing.dart';
import '../config/app_brand.dart';
import '../config/date_time_service.dart';
import '../utils/timezone_utils.dart';
import '../../utils/branding_storage.dart';
import '../../controllers/settings/system_settings_controller.dart';
import '../../controllers/settings/property_info_controller.dart';
import '../currency/currency_service.dart';
import '../utils/country_tax_helper.dart';
import '../billing/pos_billing_engine.dart';

class PosInvoicePrinter {
  static String _cleanTaxIdDisplay(String rawVal, String label) {
    var v = rawVal.trim();
    if (v.isEmpty || v == '--' || v == '-') return '$label: --';
    final prefixes = [
      'KRA PIN / GSTIN:',
      'KRA PIN / VAT:',
      'KRA PIN:',
      '$label:',
      'GSTIN:',
      'VAT:',
      'PIN:',
      'TAX ID:',
    ];
    for (final p in prefixes) {
      if (v.toUpperCase().startsWith(p.toUpperCase())) {
        v = v.substring(p.length).trim();
      }
    }
    return v.isEmpty ? '$label: --' : '$label: $v';
  }

  static String _cleanPanDisplay(String rawVal, String label) {
    var v = rawVal.trim();
    if (v.isEmpty || v == '--' || v == '-') return '$label: --';
    final prefixes = [
      'REG / PAN:',
      '$label:',
      'PAN:',
      'REG:',
      'CPR:',
    ];
    for (final p in prefixes) {
      if (v.toUpperCase().startsWith(p.toUpperCase())) {
        v = v.substring(p.length).trim();
      }
    }
    return v.isEmpty ? '$label: --' : '$label: $v';
  }

  PosInvoicePrinter._();
  static const PdfColor _thermalPrimary = PdfColors.black;
  static const PdfColor _thermalSecondary = PdfColors.grey800;
  static const PdfColor _thermalDivider = PdfColors.grey500;
  static const Map<String, double> _thermalWidths = {
    'THERMAL_58': 58,
    'THERMAL_72': 72,
    'THERMAL_76': 76,
    'THERMAL_80': 80,
  };

  static String formatTzDate(DateTime dt) =>
      TimeZoneUtils.formatInTimeZone(dt, DateTimeService.instance.currentTimeZone, pattern: 'dd-MMM-yyyy');
  static String formatTzTime(DateTime dt) =>
      TimeZoneUtils.formatInTimeZone(dt, DateTimeService.instance.currentTimeZone, pattern: 'hh:mm a');
  static String formatTzDateTime(DateTime dt) =>
      TimeZoneUtils.formatInTimeZone(dt, DateTimeService.instance.currentTimeZone, pattern: 'dd-MMM-yyyy hh:mm a');

  static final DateFormat _date = DateFormat('dd-MMM-yyyy');
  static final DateFormat _time = DateFormat('hh:mm a');
  static final DateFormat _dateTime = DateFormat('dd-MMM-yyyy hh:mm a');

  static bool _isThermalFormat(String billFormat) {
    final f = billFormat.toUpperCase();
    return _thermalWidths.containsKey(billFormat) || f.contains('THERMAL') || f.contains('80MM') || f.contains('76MM') || f.contains('72MM') || f.contains('58MM');
  }

  static PdfPageFormat _thermalSheetFor(String billFormat, [String? configWidth]) {
    double widthMm = 80;
    if (configWidth != null && configWidth.isNotEmpty) {
      final cw = configWidth.toLowerCase();
      if (cw.contains('58')) widthMm = 58;
      else if (cw.contains('72')) widthMm = 72;
      else if (cw.contains('76')) widthMm = 76;
      else if (cw.contains('80')) widthMm = 80;
    } else {
      final f = billFormat.toUpperCase();
      widthMm = _thermalWidths[billFormat] ??
          (f.contains('58') ? 58 : (f.contains('72') ? 72 : (f.contains('76') ? 76 : 80)));
    }
    final horizontalMargin = widthMm <= 58 ? 2.0 : 3.0;
    return PdfPageFormat(
      widthMm * PdfPageFormat.mm,
      297 * PdfPageFormat.mm,
      marginLeft: horizontalMargin * PdfPageFormat.mm,
      marginRight: horizontalMargin * PdfPageFormat.mm,
      marginTop: 4 * PdfPageFormat.mm,
      marginBottom: 4 * PdfPageFormat.mm,
    );
  }

  /// Returns the [PdfPageFormat] that matches [billFormat].
  /// Thermal formats (THERMAL_58 / 72 / 76 / 80) return the correct narrow
  /// roll width; everything else returns [PdfPageFormat.a4].
  static PdfPageFormat pageFormatFor(String billFormat, [String? configWidth]) {
    if (_isThermalFormat(billFormat)) return _thermalSheetFor(billFormat, configWidth);
    if (billFormat.toUpperCase().contains("A5")) return PdfPageFormat.a5;
    return PdfPageFormat.a4;
  }

  static pw.Font? _cachedRegular;
  static pw.Font? _cachedBold;
  static pw.Font? _cachedItalic;
  static pw.Font? _cachedBoldItalic;
  static bool _isFallbackFont = false;

  /// Loads and caches Unicode-compatible TrueType fonts (Noto Sans / Roboto)
  /// so that currency symbols such as ₹ (Indian Rupee), € (Euro), ₽, etc.
  /// are rendered properly without falling back to broken glyphs or WinAnsi limitations.
  static Future<({pw.Font regular, pw.Font bold, pw.Font italic, pw.Font boldItalic})> getInvoiceFonts() async {
    if (_cachedRegular != null && _cachedBold != null && _cachedItalic != null && _cachedBoldItalic != null) {
      return (regular: _cachedRegular!, bold: _cachedBold!, italic: _cachedItalic!, boldItalic: _cachedBoldItalic!);
    }
    try {
      final reg = await PdfGoogleFonts.notoSansRegular();
      final bld = await PdfGoogleFonts.notoSansBold();
      final itl = await PdfGoogleFonts.notoSansItalic();
      final bldItl = await PdfGoogleFonts.notoSansBoldItalic();
      _cachedRegular = reg;
      _cachedBold = bld;
      _cachedItalic = itl;
      _cachedBoldItalic = bldItl;
      _isFallbackFont = reg is! pw.TtfFont;
      return (regular: reg, bold: bld, italic: itl, boldItalic: bldItl);
    } catch (_) {
      try {
        final reg = await PdfGoogleFonts.robotoRegular();
        final bld = await PdfGoogleFonts.robotoBold();
        final itl = await PdfGoogleFonts.robotoItalic();
        final bldItl = await PdfGoogleFonts.robotoBoldItalic();
        _cachedRegular = reg;
        _cachedBold = bld;
        _cachedItalic = itl;
        _cachedBoldItalic = bldItl;
        _isFallbackFont = reg is! pw.TtfFont;
        return (regular: reg, bold: bld, italic: itl, boldItalic: bldItl);
      } catch (_) {
        _isFallbackFont = true;
        final reg = _cachedRegular ?? pw.Font.helvetica();
        final bld = _cachedBold ?? pw.Font.helveticaBold();
        final itl = _cachedItalic ?? pw.Font.helveticaOblique();
        final bldItl = _cachedBoldItalic ?? pw.Font.helveticaBoldOblique();
        return (regular: reg, bold: bld, italic: itl, boldItalic: bldItl);
      }
    }
  }

  /// Creates a [pw.Document] pre-configured with Unicode TrueType fonts
  /// so currency symbols (₹, €, $, £, ¥, etc.) render properly across all PDFs.
  static Future<pw.Document> createDocument() async {
    final fonts = await getInvoiceFonts();
    return pw.Document(
      theme: pw.ThemeData.withFont(
        base: fonts.regular,
        bold: fonts.bold,
        italic: fonts.italic,
        boldItalic: fonts.boldItalic,
      ),
    );
  }

  static Future<void> printSaleInvoice({
    required SaleOrder order,
    required PropertyInfo? property,
    Printer? printer,
    bool directPrint = false,
    String cashierName = 'System',
    String? terminalNo,
    String? cashierId,
    double? amountReceived,
    double? changeDue,
    String? sellerStateCode,
    String? buyerState,
    String? buyerStateCode,
    String bankName = '',
    String bankAccountNo = '',
    String bankIfscCode = '',
    String termsAndConditions =
        'Goods once sold will not be taken back or exchanged.',
    String thankYouMessage = 'Thank you for your business.',
    String authorizedSignatureLabel = 'Authorized Signatory',
    SystemSettings? settings,
  }) async {
    final pdfBytes = await buildSaleInvoicePdf(
      order: order,
      property: property,
      cashierName: cashierName,
      terminalNo: terminalNo,
      cashierId: cashierId,
      amountReceived: amountReceived,
      changeDue: changeDue,
      sellerStateCode: sellerStateCode,
      buyerState: buyerState,
      buyerStateCode: buyerStateCode,
      bankName: bankName,
      bankAccountNo: bankAccountNo,
      bankIfscCode: bankIfscCode,
      termsAndConditions: termsAndConditions,
      thankYouMessage: thankYouMessage,
      authorizedSignatureLabel: authorizedSignatureLabel,
      settings: settings,
    );

    if (directPrint && printer != null) {
      await Printing.directPrintPdf(
        printer: printer,
        name: order.saleNo,
        onLayout: (_) async => pdfBytes,
      );
      return;
    }

    await Printing.layoutPdf(name: order.saleNo, onLayout: (_) async => pdfBytes);
  }

  static Future<Uint8List> buildSaleInvoicePdf({
    required SaleOrder order,
    required PropertyInfo? property,
    String cashierName = 'System',
    String? terminalNo,
    String? cashierId,
    double? amountReceived,
    double? changeDue,
    String? sellerStateCode,
    String? buyerState,
    String? buyerStateCode,
    String bankName = '',
    String bankAccountNo = '',
    String bankIfscCode = '',
    String termsAndConditions =
        'Goods once sold will not be taken back or exchanged.',
    String thankYouMessage = 'Thank you for your business.',
    String authorizedSignatureLabel = 'Authorized Signatory',
    int copyCount = 1,
    SystemSettings? settings,
  }) async {
    SystemSettings? sysSettings = settings;
    if (sysSettings == null) {
      final settingsCtrl = SystemSettingsController();
      await settingsCtrl.load();
      sysSettings = settingsCtrl.settings;
    }

    PropertyInfo? prop = property;
    if (prop == null) {
      final propCtrl = PropertyInfoController();
      await propCtrl.load();
      prop = propCtrl.data;
    }

    final receiptConfig = sysSettings?.receiptTemplateConfig ?? {};
    final a4Config = sysSettings?.a4TemplateConfig ?? {};
    final a5Config = sysSettings?.a5TemplateConfig ?? {};
    final bool showBrandName = receiptConfig['show_brand'] ?? (sysSettings?.showBrandName ?? true);
    final bool enableTokenSystem = receiptConfig['show_token'] ?? (sysSettings?.enableTokenSystem ?? false);

    final fonts = await getInvoiceFonts();
    final document = pw.Document(
      theme: pw.ThemeData.withFont(
        base: fonts.regular,
        bold: fonts.bold,
        italic: fonts.italic,
        boldItalic: fonts.boldItalic,
      ),
    );
    final logo = await BrandingStorage.loadPdfLogo(prop?.logoPath);
    final invoiceData = _InvoiceContext(
      order: order,
      property: prop,
      cashierName: cashierName,
      terminalNo: terminalNo,
      cashierId: cashierId,
      amountReceived: amountReceived,
      changeDue: changeDue,
      sellerStateCode: sellerStateCode ?? _stateCodeFor(prop?.state),
      buyerState: buyerState ?? _deriveBuyerState(order, prop),
      buyerStateCode: buyerStateCode ??
          _stateCodeFor(buyerState) ??
          _stateCodeFromGstin(order.customerGstin) ??
          _stateCodeFor(_deriveBuyerState(order, prop)),
      bankName: (a4Config['bank_name']?.toString().trim().isNotEmpty == true)
          ? a4Config['bank_name'].toString().trim()
          : (bankName.isNotEmpty ? bankName : (prop?.bankName ?? '')),
      bankAccountNo: (a4Config['bank_account_no']?.toString().trim().isNotEmpty == true)
          ? a4Config['bank_account_no'].toString().trim()
          : (bankAccountNo.isNotEmpty ? bankAccountNo : (prop?.bankAccNo ?? '')),
      bankIfscCode: (a4Config['bank_ifsc']?.toString().trim().isNotEmpty == true)
          ? a4Config['bank_ifsc'].toString().trim()
          : (bankIfscCode.isNotEmpty ? bankIfscCode : (prop?.bankIfsc ?? '')),
      termsAndConditions: (receiptConfig['terms_and_conditions']?.toString().trim().isNotEmpty == true)
          ? receiptConfig['terms_and_conditions'].toString().trim()
          : ((a4Config['terms_and_conditions']?.toString().trim().isNotEmpty == true)
              ? a4Config['terms_and_conditions'].toString().trim()
              : (prop?.termsAndConditions.isNotEmpty == true ? prop!.termsAndConditions : termsAndConditions)),
      thankYouMessage: (receiptConfig['footer_note']?.toString().trim().isNotEmpty == true)
          ? receiptConfig['footer_note'].toString().trim()
          : ((a4Config['footer_note']?.toString().trim().isNotEmpty == true)
              ? a4Config['footer_note'].toString().trim()
              : (prop?.thermalFooterNote.isNotEmpty == true ? prop!.thermalFooterNote : thankYouMessage)),
      authorizedSignatureLabel: (a4Config['signatory_label']?.toString().trim().isNotEmpty == true)
          ? a4Config['signatory_label'].toString().trim()
          : authorizedSignatureLabel,
      showBrandName: showBrandName,
      enableTokenSystem: enableTokenSystem,
      receiptTemplateConfig: receiptConfig,
      a4TemplateConfig: a4Config,
      a5TemplateConfig: a5Config,
      regularFont: fonts.regular,
      boldFont: fonts.bold,
    );

    final String thermalWidthSetting = (receiptConfig['thermal_width'] ?? '').toString();

    final int numCopies = copyCount > 1 ? copyCount : 1;
    final String activeBillFormat = (order.billFormat.trim().isNotEmpty && order.billFormat.trim().toUpperCase() != 'STANDARD')
        ? order.billFormat.trim()
        : ((sysSettings?.billFormat.trim().isNotEmpty == true) ? sysSettings!.billFormat.trim() : 'A4');
    final bool isA5 = activeBillFormat.toUpperCase().contains('A5');
    final bool isThermal = _isThermalFormat(activeBillFormat);
    for (int c = 0; c < numCopies; c++) {
      if (isThermal) {
        document.addPage(
          pw.MultiPage(
            pageFormat: _thermalSheetFor(activeBillFormat, thermalWidthSetting),
            build: (_) => [_buildThermalReceipt(invoiceData, logo)],
          ),
        );
      } else if (isA5) {
        document.addPage(
          pw.MultiPage(
            pageFormat: PdfPageFormat.a5,
            margin: const pw.EdgeInsets.fromLTRB(16, 16, 16, 20),
            footer: (_) => pw.Align(
              alignment: pw.Alignment.centerRight,
              child: pw.Text(
                'Generated on ${_dateTime.format(DateTime.now())}',
                style: const pw.TextStyle(fontSize: 7, color: PdfColors.grey700),
              ),
            ),
            build: (_) => [_buildA5Invoice(invoiceData, logo)],
          ),
        );
      } else {
        document.addPage(
          pw.MultiPage(
            pageFormat: PdfPageFormat.a4,
            margin: const pw.EdgeInsets.fromLTRB(24, 24, 24, 30),
            footer: (_) => pw.Align(
              alignment: pw.Alignment.centerRight,
              child: pw.Text(
                'Generated on ${_dateTime.format(DateTime.now())}',
                style: const pw.TextStyle(fontSize: 8, color: PdfColors.grey700),
              ),
            ),
            build: (_) => [_buildA4Invoice(invoiceData, logo)],
          ),
        );
      }
    }

    return document.save();
  }

  static pw.Widget _buildThermalReceipt(
      _InvoiceContext data, pw.MemoryImage? logo) {
    final order = data.order;
    final cfg = data.receiptTemplateConfig;
    _currentShowCurrency = (cfg['show_currency_symbol'] == true || cfg['show_currency'] == true);

    // Dynamic typography scaling based on font_size in template config
    final String fontSizeSetting = (cfg['font_size'] ?? 'MEDIUM').toString().toUpperCase();
    double scale = 1.0;
    if (fontSizeSetting == 'SMALL') scale = 0.85;
    if (fontSizeSetting == 'LARGE') scale = 1.25;

    final regular = data.regularFont ?? _cachedRegular ?? pw.Font.helvetica();
    final bold = data.boldFont ?? _cachedBold ?? pw.Font.helveticaBold();
    final bodyStyle =
        pw.TextStyle(font: regular, fontSize: 8.9 * scale, color: _thermalSecondary);
    final emphasisStyle =
        pw.TextStyle(font: bold, fontSize: 9.6 * scale, color: _thermalPrimary);
    final storeStyle =
        pw.TextStyle(font: bold, fontSize: 12.8 * scale, color: _thermalPrimary);
    final grandStyle =
        pw.TextStyle(font: bold, fontSize: 14 * scale, color: _thermalPrimary);
    final totalItems = order.items.length;
    final roundOff = _billRoundOff(order);
    final subscriptionAdjustment = _subscriptionAdjustmentAmount(order);
    final savingsAmount = _displaySavingsAmount(order);
    final itemGroupedTaxes = _adjustedItemGroupedTaxes(order, _groupedTaxBreakup(order));
    final chargeGroupedTaxes = _groupedChargeTaxBreakup(order);
    final hasTaxData = itemGroupedTaxes.isNotEmpty;
    final hasChargeTaxData = chargeGroupedTaxes.isNotEmpty;
    final chargeTaxSummaryTotal = _groupTaxTotal(chargeGroupedTaxes);
    final cgstTotal = _taxAmountFromBreakup(itemGroupedTaxes, 'CGST') +
        _taxAmountFromBreakup(chargeGroupedTaxes, 'CGST');
    final sgstTotal = _taxAmountFromBreakup(itemGroupedTaxes, 'SGST') +
        _taxAmountFromBreakup(chargeGroupedTaxes, 'SGST');
    final igstTotal = _taxAmountFromBreakup(itemGroupedTaxes, 'IGST') +
        _taxAmountFromBreakup(chargeGroupedTaxes, 'IGST');
    final displayNetPayable = _displayNetPayable(
      order,
      chargeTaxTotal: chargeTaxSummaryTotal,
      summaryTaxTotal: cgstTotal + sgstTotal + igstTotal,
      subscriptionAdjustment: subscriptionAdjustment,
    );

    final bool showToken = cfg['show_token'] ?? (data.enableTokenSystem);
    final String billUpiId = (cfg['upi_id']?.toString().trim().isNotEmpty == true)
        ? cfg['upi_id'].toString().trim()
        : (data.property?.upiId ?? '').trim();
    final String billUpiPayee = (cfg['upi_payee_name']?.toString().trim().isNotEmpty == true)
        ? cfg['upi_payee_name'].toString().trim()
        : (data.property?.upiPayeeName.isNotEmpty == true
            ? data.property!.upiPayeeName.trim()
            : (data.property?.legalName.isNotEmpty == true ? data.property!.legalName.trim() : (data.property?.propertyName ?? '')));
    final String billBankName = (cfg['bank_name']?.toString().trim().isNotEmpty == true)
        ? cfg['bank_name'].toString().trim()
        : (data.property?.bankName ?? '').trim();
    final String billBankAccNo = (cfg['bank_account_no']?.toString().trim().isNotEmpty == true)
        ? cfg['bank_account_no'].toString().trim()
        : (data.property?.bankAccNo ?? '').trim();
    final String billBankIfsc = (cfg['bank_ifsc']?.toString().trim().isNotEmpty == true)
        ? cfg['bank_ifsc'].toString().trim()
        : (data.property?.bankIfsc ?? '').trim();

    return pw.DefaultTextStyle(
      style: bodyStyle,
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.stretch,
        children: [
          buildStandardThermalHeader(
            property: data.property,
            logo: logo,
            fontRegular: regular,
            fontBold: bold,
            country: order.billingCountry,
            receiptTemplateConfig: cfg,
            scale: scale,
          ),
          pw.Center(
            child: pw.Column(
              children: [
                pw.SizedBox(height: 4 * scale),
                pw.Text(
                  _receiptTitle(order, hasTaxData, cfg['invoice_title']?.toString() ?? data.receiptTemplateConfig['invoice_title']?.toString()),
                  style: emphasisStyle,
                ),
                if (showToken && !_isRestaurantOrder(order) && (order.tokenNo ?? '').trim().isNotEmpty) ...[
                  pw.SizedBox(height: 4 * scale),
                  pw.Container(
                    padding: pw.EdgeInsets.symmetric(vertical: 3 * scale, horizontal: 8),
                    decoration: pw.BoxDecoration(
                      border: pw.Border.all(color: PdfColors.black, width: 1.5),
                      borderRadius: const pw.BorderRadius.all(pw.Radius.circular(2)),
                    ),
                    child: pw.Text(
                      'TOKEN NO: ${order.tokenNo!.trim()}',
                      style: pw.TextStyle(font: bold, fontSize: 15 * scale, color: PdfColors.black),
                    ),
                  ),
                ],
              ],
            ),
          ),
          _dashedDivider(),
          if (_refundStamp(order).isNotEmpty) ...[
            pw.Container(
              margin: const pw.EdgeInsets.symmetric(vertical: 4),
              padding: const pw.EdgeInsets.all(4),
              decoration: pw.BoxDecoration(
                border: pw.Border.all(color: PdfColors.black, width: 1.5),
              ),
              child: pw.Center(
                child: pw.Text(
                  _refundStamp(order),
                  style: pw.TextStyle(font: bold, fontSize: 11, color: PdfColors.black),
                ),
              ),
            ),
            _dashedDivider(),
          ],
          _thermalMetaRow(
            _receiptNumberLabel(order),
            order.saleNo,
            'Date',
            formatTzDate(order.saleDate),
          ),
          if (_isActualOrder(order) && order.orderId != null && order.hasBillNo)
            _thermalMetaRow(
              'Order No',
              '#${order.orderId}',
              '',
              '',
            ),
          if (_exchangeAgainstBillNo(order).isNotEmpty)
            _thermalMetaRow(
              'Against Bill No',
              _exchangeAgainstBillNo(order),
              '',
              '',
            ),
          if (cfg['show_cashier'] ?? true)
            _thermalMetaRow(
              'Cashier',
              data.cashierName.trim().isEmpty
                  ? 'System'
                  : data.cashierName.trim(),
              'Time',
              formatTzTime(order.saleDate),
            ),
          if ((cfg['show_customer'] ?? true) && ((order.customerName ?? '').trim().isNotEmpty ||
              (order.customerPhone ?? '').trim().isNotEmpty))
            _thermalMetaRow(
              'Customer',
              (order.customerName ?? '').trim().isEmpty
                  ? 'Walk-in'
                  : order.customerName!.trim(),
              'Phone',
              (order.customerPhone ?? '').trim().isEmpty
                  ? '--'
                  : order.customerPhone!.trim(),
            ),
          if ((order.customerGstin ?? '').trim().isNotEmpty)
            _thermalMetaRow(_taxIdLabel(order.billingCountry), order.customerGstin!.trim(), '', ''),
          if ((order.doctorName ?? '').trim().isNotEmpty ||
              (order.patientName ?? '').trim().isNotEmpty)
            _thermalMetaRow(
              'Dr. Name',
              (order.doctorName ?? '').trim().isEmpty
                  ? '--'
                  : order.doctorName!.trim(),
              'Patient',
              (order.patientName ?? '').trim().isEmpty
                  ? '--'
                  : order.patientName!.trim(),
            ),
          if (_isIgstMode(order.billingTaxMode) || (data.buyerState != null && data.buyerState!.isNotEmpty))
            _thermalMetaRow(
              'Place of Supply',
              data.buyerState != null && data.buyerState!.isNotEmpty
                  ? _titleCase(data.buyerState!)
                  : 'Local',
              'State Code',
              data.buyerState != null && data.buyerState!.isNotEmpty
                  ? (data.buyerStateCode ?? '-')
                  : (data.sellerStateCode ?? '-'),
            ),
          if (_cleanAddressForPrint(order.customerAddress).isNotEmpty)
            pw.Padding(
              padding: const pw.EdgeInsets.symmetric(vertical: 1),
              child: pw.Row(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Text(
                    'Address: ',
                    style: pw.TextStyle(
                      font: regular,
                      fontSize: 8,
                      color: _thermalSecondary,
                    ),
                  ),
                  pw.Expanded(
                    child: pw.Text(
                      _cleanAddressForPrint(order.customerAddress),
                      style: pw.TextStyle(
                        font: regular,
                        fontSize: 8,
                        color: _thermalSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          if ((order.voucherCode ?? '').trim().isNotEmpty)
            _thermalMetaRow('Voucher', order.voucherCode!.trim(), '', ''),
          if ((order.voucherFooterMessage ?? '').trim().isNotEmpty)
            pw.Padding(
              padding: const pw.EdgeInsets.symmetric(vertical: 2),
              child: pw.Text(
                order.voucherFooterMessage!.trim(),
                style: emphasisStyle,
                textAlign: pw.TextAlign.center,
              ),
            ),
          _dashedDivider(),
          pw.Table(
            columnWidths: const {
              0: pw.FlexColumnWidth(6),
              1: pw.FlexColumnWidth(3),
            },
            children: [
              pw.TableRow(
                children: [
                  _thermalHeaderCell(
                    'ITEM DETAILS',
                    align: pw.TextAlign.left,
                    style: emphasisStyle,
                  ),
                  _thermalHeaderCell(
                    'NET TOTAL',
                    align: pw.TextAlign.right,
                    style: emphasisStyle,
                  ),
                ],
              ),
            ],
          ),
          pw.SizedBox(height: 3),
          ...order.items.map((item) => _thermalItemRow(
                item,
                order,
                cfg['show_brand'] ?? data.showBrandName,
                showHsn: cfg['show_hsn_code'] ?? true,
                showDiscounts: cfg['show_item_discounts'] ?? true,
              )),
          _dashedDivider(),
          _thermalValueRow('Total Items', '$totalItems'),
          _thermalValueRow('Total Qty', order.totalQty % 1 == 0 ? order.totalQty.toInt().toString() : order.totalQty.toStringAsFixed(2)),
          ...(() {
            final double preTaxSum = order.items
                .where((item) => !item.isTaxInclusive && item.taxPercent > 0)
                .fold<double>(0, (sum, item) => sum + (item.rate > 0 ? (item.qty * item.rate) : (item.qty * _displayRate(item))));
            final double postTaxPreTaxSum = order.items
                .where((item) => item.isTaxInclusive && item.taxPercent > 0)
                .fold<double>(0, (sum, item) {
                  final rate = item.rate > 0 ? item.rate : _displayRate(item);
                  return sum + ((item.qty * rate) / (1 + item.taxPercent / 100));
                });
            final double postTaxGrossSum = order.items
                .where((item) => item.isTaxInclusive && item.taxPercent > 0)
                .fold<double>(0, (sum, item) => sum + (item.rate > 0 ? (item.qty * item.rate) : (item.qty * _displayRate(item))));
            final double nonTaxableSum = order.items
                .where((item) => item.taxPercent <= 0)
                .fold<double>(0, (sum, item) => sum + (item.rate > 0 ? (item.qty * item.rate) : (item.qty * _displayRate(item))));

            final bool isIndia = CountryTaxHelper.isIndiaCountry(order.billingCountry);
            final bool allInclusive = order.items.isNotEmpty && order.items.every((item) => item.isTaxInclusive);
            final String subtotalLabel = allInclusive ? 'Subtotal (Incl. ${CountryTaxHelper.taxName(order.billingCountry, order.billingTaxMode)})' : 'Subtotal';
            final double grossSub = _grossItemsSubtotal(order);
            final double rawSubtotal = grossSub > 0.0009
                ? grossSub
                : (order.subTotal > 0.0009 ? order.subTotal : (preTaxSum + postTaxGrossSum + nonTaxableSum));

            String? subTotalNote;
            final List<String> noteParts = [];
            if (preTaxSum > 0) noteParts.add('Pre-tax: ${_money(preTaxSum)}');
            if (postTaxGrossSum > 0) noteParts.add('Post-tax: ${_money(postTaxGrossSum)}');
            if (nonTaxableSum > 0) noteParts.add('Non-taxable: ${_money(nonTaxableSum)}');
            if (noteParts.length > 1) {
              subTotalNote = '(${noteParts.join(', ')})';
            }

            return [
              _thermalAmountRow(subtotalLabel, rawSubtotal),
              if (subTotalNote != null)
                pw.Container(
                  alignment: pw.Alignment.centerLeft,
                  margin: const pw.EdgeInsets.only(bottom: 2),
                  child: pw.Text(
                    subTotalNote,
                    style: pw.TextStyle(
                      fontSize: 7,
                      fontStyle: pw.FontStyle.italic,
                      color: PdfColors.grey700,
                    ),
                  ),
                ),
              if (savingsAmount > 0.0009) ...[
                _thermalAmountRow(_savingLabel(order), savingsAmount),
                ...(() {
                  final schemeSubtitle = _resolveSchemeSavingsSubtitle(order, savingsAmount);
                  if (schemeSubtitle != null && schemeSubtitle.isNotEmpty) {
                    return [
                      pw.Container(
                        alignment: pw.Alignment.centerLeft,
                        margin: const pw.EdgeInsets.only(top: 0.5, bottom: 2),
                        child: pw.Text(
                          schemeSubtitle,
                          style: pw.TextStyle(
                            fontSize: 7.0,
                            fontStyle: pw.FontStyle.italic,
                            fontWeight: pw.FontWeight.normal,
                            color: PdfColors.grey700,
                          ),
                        ),
                      ),
                    ];
                  }
                  return <pw.Widget>[];
                })(),
              ],
              if (allInclusive)
                _thermalAmountRow('Net Amount (Incl. ${CountryTaxHelper.taxName(order.billingCountry, order.billingTaxMode)})', (rawSubtotal - savingsAmount).clamp(0.0, double.infinity)),
              if (order.refundAmount > 0) ...[
                _dashedDivider(),
                _thermalAmountRow('Refunded Amt', order.refundAmount),
                _thermalAmountRow('Net Payable', order.netAmount - order.refundAmount),
              ],
              if (order.loyaltyPointsRedeemed > 0 &&
                  order.loyaltyDiscountAmount > 0)
                pw.Text(
                  'Savings by points redeemed: ${order.loyaltyPointsRedeemed} points (- ${order.loyaltyDiscountAmount.toStringAsFixed(2)})',
                  style: emphasisStyle,
                ),
              if (hasTaxData) _dashedDivider(),
              if (hasTaxData) ...[
                _thermalAmountRow('Taxable Value', _adjustedItemTaxableTotal(order)),
                _thermalAmountRow('Total Tax', _groupTaxTotal(itemGroupedTaxes) + chargeTaxSummaryTotal),
              ],
            ];
          })(),
          ...order.charges.where((charge) => charge.amount > 0).map(
                (charge) => _thermalAmountRow(
                  charge.name,
                  charge.amount,
                ),
              ),
          if ((cfg['show_tax_breakup'] ?? true) && hasTaxData && itemGroupedTaxes.isNotEmpty) ...[
            pw.SizedBox(height: 4),
            pw.Text('Tax Breakup - Items', style: emphasisStyle),
            pw.SizedBox(height: 3),
            ..._groupedTaxBreakup(order).map(
              (tax) => _thermalTaxSummaryRow(
                tax.label,
                tax.taxableAmount,
                tax.taxAmount,
              ),
            ),
          ],
          if ((cfg['show_tax_breakup'] ?? true) && hasChargeTaxData) ...[
            pw.SizedBox(height: 4),
            pw.Text('Tax Breakup - Charges', style: emphasisStyle),
            pw.SizedBox(height: 3),
            ...chargeGroupedTaxes.map(
              (tax) => _thermalTaxSummaryRow(
                tax.label,
                tax.taxableAmount,
                tax.taxAmount,
              ),
            ),
          ],
          if (roundOff.abs() > 0.0009)
            _thermalAmountRow(
              'Round Off',
              roundOff,
            ),
          if (subscriptionAdjustment > 0.0009)
            _thermalAmountRow('Subscription Adjustment', -subscriptionAdjustment),
          _dashedDivider(),
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text('NET PAYABLE', style: grandStyle),
              pw.Text(_money(displayNetPayable), style: grandStyle),
            ],
          ),
          pw.SizedBox(height: 5),
          ...(() {
            final rawStatus = order.status.trim().toUpperCase();
            final rawMode = order.paymentMode.trim().toUpperCase();
            final bool isUnsettled = rawMode == 'UNSETTLED' || rawStatus == 'PRINTED' || rawStatus == 'RUNNING' || (rawStatus == 'DRAFT' && rawMode != 'CREDIT');

            if (isUnsettled) {
              return [
                _thermalMetaRow(
                  'Payment Status',
                  'UNSETTLED / RUNNING',
                  'Amount Paid',
                  _money(order.amountPaid),
                ),
                _thermalMetaRow(
                  'Balance Due',
                  _money(order.balanceDue > 0 ? order.balanceDue : displayNetPayable),
                  '',
                  '',
                ),
                pw.SizedBox(height: 3),
                pw.Container(
                  width: double.infinity,
                  padding: const pw.EdgeInsets.symmetric(vertical: 2, horizontal: 4),
                  decoration: pw.BoxDecoration(
                    border: pw.Border.all(color: PdfColors.grey700, width: 0.5),
                  ),
                  child: pw.Text(
                    '*** AWAITING CASHIER SETTLEMENT ***',
                    style: emphasisStyle.copyWith(fontSize: 8.5),
                    textAlign: pw.TextAlign.center,
                  ),
                ),
              ];
            }

            final pmts = _calculateActualPayments(order, data.amountReceived);
            final splits = _parseSplitPayments(order);
            if (splits.length > 1) {
              final nonCreditPaid = splits
                  .where((s) => s['method'].toString().toUpperCase() != 'CREDIT' && s['method'].toString().toUpperCase() != 'DUE')
                  .fold<double>(0, (sum, s) => sum + (s['amount'] as double));
              final creditDueAmt = splits
                  .where((s) => s['method'].toString().toUpperCase() == 'CREDIT' || s['method'].toString().toUpperCase() == 'DUE')
                  .fold<double>(0, (sum, s) => sum + (s['amount'] as double));

              return [
                _thermalMetaRow(
                  'Payment Mode',
                  'SPLIT PAYMENT (${splits.length} Modes)',
                  _isRefundedOrder(order)
                      ? 'Refund'
                      : (pmts['refund']! > 0 ? 'Refund (CASH)' : 'Refund'),
                  _money(pmts['refund']!),
                ),
                pw.SizedBox(height: 3),
                pw.Text('--- PAYMENT BREAKDOWN (SPLIT BILL) ---', style: emphasisStyle.copyWith(fontSize: 8.5), textAlign: pw.TextAlign.center),
                pw.SizedBox(height: 2),
                ...splits.map((s) => _thermalMetaRow(
                  '${s['method']}',
                  _money(s['amount']),
                  '',
                  '',
                )),
                if (pmts['advanceCreated']! > 0.009)
                  _thermalMetaRow('Add to Advance', _money(pmts['advanceCreated']!), '', ''),
                if (_refundTimestamp(order).isNotEmpty)
                  _thermalMetaRow('Refunded On', _refundTimestamp(order), '', ''),
                if (nonCreditPaid > 0)
                  _thermalMetaRow('Total Received', _money(nonCreditPaid), '', ''),
                if (creditDueAmt > 0)
                  _thermalMetaRow('Balance Due (Credit)', _money(creditDueAmt), '', ''),
              ];
            }

            if (rawMode == 'CREDIT') {
              final double initialPaid = order.initialAmountPaid > 0
                  ? order.initialAmountPaid
                  : (order.amountPaid > 0 && order.repayments.isEmpty && order.balanceDue > 0 ? order.amountPaid : 0.0);
              final double dueAmt = order.balanceDue > 0 ? order.balanceDue : math.max(0.0, displayNetPayable - initialPaid);

              if (order.repayments.isNotEmpty) {
                final repaymentRows = <pw.Widget>[
                  _thermalMetaRow(
                    'Payment',
                    _displayPaymentMode(order),
                    'Initial Paid',
                    _money(initialPaid),
                  ),
                ];
                for (final rep in order.repayments) {
                  final rMode = (rep['payment_mode'] ?? 'REPAYMENT').toString().toUpperCase();
                  final rAmt = double.tryParse((rep['amount'] ?? 0).toString()) ?? 0.0;
                  repaymentRows.add(_thermalMetaRow(
                    'Repaid ($rMode)',
                    _money(rAmt),
                    '',
                    '',
                  ));
                }
                repaymentRows.add(_thermalMetaRow(
                  'Total Paid',
                  _money(order.amountPaid),
                  'Balance Due',
                  _money(order.balanceDue),
                ));
                return repaymentRows;
              }

              return [
                _thermalMetaRow(
                  'Payment',
                  'CREDIT',
                  _isRefundedOrder(order)
                      ? 'Refund'
                      : (pmts['refund']! > 0 ? 'Refund (CASH)' : 'Refund'),
                  _money(pmts['refund']!),
                ),
                if (initialPaid > 0)
                  _thermalMetaRow(
                    'Received',
                    _money(initialPaid),
                    'Balance Due (Credit)',
                    _money(dueAmt),
                  )
                else
                  _thermalMetaRow(
                    'Balance Due (Credit)',
                    _money(dueAmt),
                    '',
                    '',
                  ),
                if (_refundTimestamp(order).isNotEmpty)
                  _thermalMetaRow('Refunded On', _refundTimestamp(order), '', ''),
              ];
            }

            return [
              _thermalMetaRow(
                'Payment',
                _displayPaymentMode(order),
                _isRefundedOrder(order)
                    ? 'Refund'
                    : (pmts['refund']! > 0 ? 'Refund (CASH)' : 'Refund'),
                _money(pmts['refund']!),
              ),
              if (pmts['advanceCreated']! > 0.009)
                _thermalMetaRow(
                  'Add to Advance',
                  _money(pmts['advanceCreated']!),
                  '',
                  '',
                ),
              if (_refundTimestamp(order).isNotEmpty)
                _thermalMetaRow('Refunded On', _refundTimestamp(order), '', ''),
              if (pmts['received']! > 0)
                _thermalMetaRow(
                  'Received',
                  _money(pmts['received']!),
                  '',
                  '',
                ),
            ];
          })(),
          pw.SizedBox(height: 8),
          pw.Center(
            child: pw.BarcodeWidget(
              barcode: pw.Barcode.code128(),
              data: order.saleNo,
              width: 138,
              height: 30,
              drawText: false,
            ),
          ),
          pw.SizedBox(height: 4),
          pw.Center(child: pw.Text(order.saleNo, style: emphasisStyle)),
          pw.SizedBox(height: 6),
          if ((order.notes ?? '').trim().isNotEmpty)
            pw.Text(
              'Note: ${order.notes!.trim()}',
              textAlign: pw.TextAlign.center,
            ),
          if ((order.notes ?? '').trim().isNotEmpty) pw.SizedBox(height: 4),

          // --- Custom Thermal Receipt Footer ---
          // UPI QR Code Section (if enabled)
          if (CurrencyService.code == 'INR' && (cfg['show_upi_qr'] ?? (data.property?.printUpiQr == true)) && billUpiId.isNotEmpty) ...[
            pw.SizedBox(height: 6 * scale),
            pw.Center(
              child: pw.BarcodeWidget(
                barcode: pw.Barcode.qrCode(),
                data: 'upi://pay?pa=$billUpiId&pn=${Uri.encodeComponent(billUpiPayee)}&am=${order.netAmount.toStringAsFixed(2)}&tr=${order.saleNo}&cu=INR',
                width: 65 * scale,
                height: 65 * scale,
              ),
            ),
            pw.SizedBox(height: 3 * scale),
            pw.Text('Scan to Pay via UPI', style: emphasisStyle.copyWith(fontSize: 8.5 * scale), textAlign: pw.TextAlign.center),
            pw.Text('UPI ID: $billUpiId', style: bodyStyle.copyWith(fontSize: 8 * scale), textAlign: pw.TextAlign.center),
            pw.SizedBox(height: 4 * scale),
          ],

          // Bank Details Section (if enabled)
          if ((cfg['show_bank_details'] ?? (data.property?.printBankDetails == true)) && 
              (billBankName.isNotEmpty || billBankAccNo.isNotEmpty)) ...[
            pw.SizedBox(height: 4 * scale),
            pw.Text('--- Bank Details ---', style: emphasisStyle.copyWith(fontSize: 8.5 * scale), textAlign: pw.TextAlign.center),
            if (billBankName.isNotEmpty)
              pw.Text('Bank: $billBankName', style: bodyStyle.copyWith(fontSize: 8 * scale), textAlign: pw.TextAlign.center),
            if (billBankAccNo.isNotEmpty)
              pw.Text('A/c No: $billBankAccNo', style: bodyStyle.copyWith(fontSize: 8 * scale), textAlign: pw.TextAlign.center),
            if (billBankIfsc.isNotEmpty)
              pw.Text('IFSC: $billBankIfsc', style: bodyStyle.copyWith(fontSize: 8 * scale), textAlign: pw.TextAlign.center),
            pw.SizedBox(height: 6 * scale),
          ],

          if ((data.termsAndConditions).trim().isNotEmpty) ...[
            pw.SizedBox(height: 4 * scale),
            pw.Text(
              data.termsAndConditions.trim(),
              style: pw.TextStyle(font: regular, fontSize: 8.0 * scale, color: PdfColors.grey700),
              textAlign: pw.TextAlign.center,
            ),
            pw.SizedBox(height: 4 * scale),
          ],

          if (data.thankYouMessage.trim().isNotEmpty)
            pw.Text(
              data.thankYouMessage.trim(),
              style: pw.TextStyle(font: bold, fontSize: 9.0 * scale, color: PdfColors.black),
              textAlign: pw.TextAlign.center,
            ),
          
          if (cfg['show_reseller_footer'] ?? true) ...[
            pw.SizedBox(height: 6 * scale),
            pw.Center(
              child: pw.Text(
                '--- ${_resellerFooterText(cfg)} ---',
                style: pw.TextStyle(font: regular, fontSize: 7.5 * scale, color: PdfColors.grey600),
              ),
            ),
          ],
          if (order.luckyDrawVouchers != null && order.luckyDrawVouchers!.isNotEmpty) ...[
            pw.SizedBox(height: 8),
            _buildThermalVoucherTicketEmbedded(order, order.luckyDrawVouchers!, regular, bold, data.property, isCustomerCopy: true),
            pw.SizedBox(height: 8),
            _buildThermalVoucherTicketEmbedded(order, order.luckyDrawVouchers!, regular, bold, data.property, isCustomerCopy: false),
            pw.SizedBox(height: 8),
          ],
        ],
      ),
    );
  }

  static String _resellerFooterText(Map<String, dynamic> cfg) {
    String text = '';
    final custom = cfg['reseller_footer_text']?.toString().trim();
    if (custom != null && custom.isNotEmpty) {
      text = custom.startsWith('---') ? custom.replaceAll('---', '').trim() : custom;
    } else {
      final brand = AppBrand.poweredByLabel.trim();
      if (brand.isNotEmpty) {
        text = brand;
      } else {
        final company = AppBrand.companyName.trim();
        if (company.isNotEmpty) {
          text = 'Powered by $company';
        } else {
          text = 'Powered by Famalth Lynx Cloud';
        }
      }
    }
    // Clean unsupported PDF font unicode characters like bullets '•' to standard ASCII '|'
    return text.replaceAll('•', '|').replaceAll('·', '-').trim();
  }

  static pw.Widget _buildA5Invoice(_InvoiceContext data, pw.MemoryImage? logo) {
    final order = data.order;
    final a5Cfg = data.a5TemplateConfig.isNotEmpty ? data.a5TemplateConfig : data.a4TemplateConfig;
    _currentShowCurrency = (a5Cfg['show_currency_symbol'] == true || a5Cfg['show_currency'] == true);
    final sellerState = data.property?.state ?? '';
    final buyerName = (order.customerName ?? '').trim().isEmpty
        ? 'Walk-in Customer'
        : order.customerName!.trim();
    final amountInWords = _amountInWords(order.netAmount);

    final String a5FontSizeSetting = (a5Cfg['font_size'] ?? 'MEDIUM').toString().toUpperCase();
    double a5Scale = 0.82;
    if (a5FontSizeSetting == 'SMALL') a5Scale = 0.70;
    if (a5FontSizeSetting == 'LARGE') a5Scale = 0.96;

    PdfColor themeColor = PdfColor.fromHex('#0B5CAD');
    final String themeKey = (a5Cfg['theme_color'] ?? 'BLUE').toString().toUpperCase();
    if (themeKey == 'SLATE') themeColor = PdfColor.fromHex('#1E293B');
    if (themeKey == 'EMERALD') themeColor = PdfColor.fromHex('#047857');
    if (themeKey == 'CRIMSON') themeColor = PdfColor.fromHex('#991B1B');

    final bool a5ShowLogo = a5Cfg['show_logo'] ?? true;
    final bool a5ShowAddress = a5Cfg['show_address'] ?? true;
    final bool a5ShowContact = a5Cfg['show_contact'] ?? true;
    final bool a5ShowTaxReg = a5Cfg['show_tax_reg'] ?? true;
    final bool a5ShowBuyerDetails = a5Cfg['show_buyer_details'] ?? true;
    final bool a5ShowShippingDetails = a5Cfg['show_shipping_details'] ?? true;
    final bool a5ShowHsnCode = a5Cfg['show_hsn_code'] ?? true;
    final bool a5ShowBrand = a5Cfg['show_brand'] ?? true;
    final bool a5ShowItemDiscount = a5Cfg['show_item_discount'] ?? true;
    final bool a5ShowTaxBreakup = a5Cfg['show_tax_breakup'] ?? true;
    final bool a5ShowAmountInWords = a5Cfg['show_amount_in_words'] ?? true;
    final bool a5ShowBankDetails = a5Cfg['show_bank_details'] ?? true;
    final bool a5ShowQrCode = a5Cfg['show_qr_code'] ?? true;
    final bool a5ShowTerms = a5Cfg['show_terms'] ?? true;
    final bool a5ShowSignatureBox = a5Cfg['show_signature_box'] ?? true;
    final bool a5ShowPaymentMode = a5Cfg['show_payment_mode'] ?? true;
    final bool a5ShowPlaceOfSupply = a5Cfg['show_place_of_supply'] ?? true;
    final bool a5ShowCashier = a5Cfg['show_cashier'] ?? true;
    final bool a5ShowFssai = a5Cfg['show_fssai'] ?? true;
    final bool a5ShowDrugLicense = a5Cfg['show_drug_license'] ?? (a5Cfg['show_dl_no'] ?? true);
    final String a5Fssai = (a5Cfg['fssai_no']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['fssai_no'].toString().trim()
        : (data.property?.fssaiNo ?? '').trim();
    final String a5Dl = (a5Cfg['drug_license_no']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['drug_license_no'].toString().trim()
        : ((a5Cfg['dl_no']?.toString().trim().isNotEmpty == true)
            ? a5Cfg['dl_no'].toString().trim()
            : (data.property?.drugLicenseNo ?? '').trim());
    final bool a5ShowReseller = a5Cfg['show_reseller_footer'] ?? true;
    final String a5Reseller = _resellerFooterText(a5Cfg);

    final String a5BankName = (a5Cfg['bank_name']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['bank_name'].toString().trim()
        : data.bankName;
    final String a5BankAccNo = (a5Cfg['bank_account_no']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['bank_account_no'].toString().trim()
        : data.bankAccountNo;
    final String a5BankIfsc = (a5Cfg['bank_ifsc']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['bank_ifsc'].toString().trim()
        : data.bankIfscCode;
    final String a5Mpesa = (a5Cfg['digital_payment']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['digital_payment'].toString().trim()
        : ((a5Cfg['mpesa_paybill']?.toString().trim().isNotEmpty == true)
            ? a5Cfg['mpesa_paybill'].toString().trim()
            : (data.a4TemplateConfig['digital_payment']?.toString().trim() ??
                (data.a4TemplateConfig['mpesa_paybill']?.toString().trim() ?? '')));
    final String a5Terms = (a5Cfg['terms_and_conditions']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['terms_and_conditions'].toString().trim()
        : data.termsAndConditions;
    final String a5Signatory = (a5Cfg['signatory_label']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['signatory_label'].toString().trim()
        : data.authorizedSignatureLabel;
    final String a5Footer = (a5Cfg['footer_note']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['footer_note'].toString().trim()
        : data.thankYouMessage;

    final sellerName = (a5Cfg['header_title']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['header_title'].toString().trim()
        : (data.property?.legalName.isNotEmpty == true
            ? data.property!.legalName
            : data.property?.propertyName ?? AppBrand.productName);
    
    final sellerAddressStr = (a5Cfg['header_subtext']?.toString().trim().isNotEmpty == true)
        ? a5Cfg['header_subtext'].toString().trim()
        : _sellerAddress(data);

    final hasTaxData = _hasTaxData(order);

    return pw.Column(
      crossAxisAlignment: pw.CrossAxisAlignment.stretch,
      children: [
        pw.Container(
          padding: pw.EdgeInsets.all(8 * a5Scale),
          decoration: pw.BoxDecoration(
            border: pw.Border.all(color: themeColor, width: 1.2),
          ),
          child: pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              if (a5ShowLogo) ...[
                pw.Container(
                  width: 54 * a5Scale,
                  height: 54 * a5Scale,
                  alignment: pw.Alignment.center,
                  decoration: pw.BoxDecoration(
                    border: pw.Border.all(color: themeColor.luminance > 0.5 ? PdfColors.grey400 : themeColor),
                  ),
                  child: logo == null
                      ? pw.Text(
                          'LOGO',
                          style: pw.TextStyle(
                            fontSize: 8.5 * a5Scale,
                            fontWeight: pw.FontWeight.bold,
                          ),
                        )
                      : pw.Padding(
                          padding: pw.EdgeInsets.all(4 * a5Scale),
                          child: pw.Image(logo, fit: pw.BoxFit.contain),
                        ),
                ),
                pw.SizedBox(width: 8 * a5Scale),
              ],
              pw.Expanded(
                child: pw.Center(
                  child: pw.Column(
                    mainAxisSize: pw.MainAxisSize.min,
                    children: [
                      pw.Text(
                        _receiptTitle(order, hasTaxData, a5Cfg['invoice_title']?.toString() ?? data.receiptTemplateConfig['invoice_title']?.toString())
                            .replaceFirst('BILL', 'INVOICE')
                            .replaceFirst('RECEIPT', 'INVOICE'),
                        style: pw.TextStyle(
                          fontSize: 15 * a5Scale,
                          fontWeight: pw.FontWeight.bold,
                          color: themeColor,
                        ),
                      ),
                      if (data.enableTokenSystem && (order.tokenNo ?? '').trim().isNotEmpty) ...[
                        pw.SizedBox(height: 3 * a5Scale),
                        pw.Container(
                          padding: pw.EdgeInsets.symmetric(horizontal: 7 * a5Scale, vertical: 3 * a5Scale),
                          decoration: pw.BoxDecoration(
                            border: pw.Border.all(color: PdfColors.black, width: 1.2),
                            borderRadius: const pw.BorderRadius.all(pw.Radius.circular(3)),
                          ),
                          child: pw.Text(
                            'TOKEN NO: ${order.tokenNo!.trim()}',
                            style: pw.TextStyle(
                              fontSize: 11 * a5Scale,
                              fontWeight: pw.FontWeight.bold,
                              color: PdfColors.black,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              pw.SizedBox(width: 8 * a5Scale),
              pw.SizedBox(
                width: 170 * a5Scale,
                child: pw.Column(
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    pw.Text(
                      sellerName,
                      style: pw.TextStyle(
                        fontSize: 9.5 * a5Scale,
                        fontWeight: pw.FontWeight.bold,
                        color: themeColor,
                      ),
                    ),
                    pw.SizedBox(height: 2 * a5Scale),
                    if (a5ShowAddress && sellerAddressStr.isNotEmpty)
                      pw.Text(sellerAddressStr,
                          style: pw.TextStyle(fontSize: 7.2 * a5Scale)),
                    if (a5ShowContact) ...[
                      if ((a5Cfg['show_phone'] ?? (data.property?.printMobile != false)) &&
                          ((a5Cfg['phone']?.toString().trim().isNotEmpty == true) || (data.property?.mobile ?? '').isNotEmpty))
                        pw.Text('Contact: ${(a5Cfg['phone']?.toString().trim().isNotEmpty == true) ? a5Cfg['phone'].toString().trim() : data.property!.mobile}',
                            style: pw.TextStyle(fontSize: 7.2 * a5Scale)),
                      if ((a5Cfg['show_email'] ?? (data.property?.printEmail != false)) &&
                          ((a5Cfg['email']?.toString().trim().isNotEmpty == true) || (data.property?.email ?? '').isNotEmpty))
                        pw.Text('Email: ${(a5Cfg['email']?.toString().trim().isNotEmpty == true) ? a5Cfg['email'].toString().trim() : data.property!.email}',
                            style: pw.TextStyle(fontSize: 7.2 * a5Scale)),
                      if ((a5Cfg['show_website'] ?? (data.property?.printWebsite != false)) &&
                          ((a5Cfg['website']?.toString().trim().isNotEmpty == true) || (data.property?.website ?? '').isNotEmpty))
                        pw.Text('Website: ${(a5Cfg['website']?.toString().trim().isNotEmpty == true) ? a5Cfg['website'].toString().trim() : data.property!.website}',
                            style: pw.TextStyle(fontSize: 7.2 * a5Scale)),
                    ],
                    if (a5ShowTaxReg) ...[
                      pw.Text(
                        _cleanTaxIdDisplay((a5Cfg['tax_reg_no']?.toString().trim().isNotEmpty == true) ? a5Cfg['tax_reg_no'].toString().trim() : (((data.property?.gstNo ?? '').trim().isEmpty) ? '--' : data.property!.gstNo.trim()), _taxIdLabel(order.billingCountry)),
                        style: pw.TextStyle(
                          fontSize: 7.2 * a5Scale,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                      if ((a5Cfg['pan_no']?.toString().trim().isNotEmpty == true) || (data.property?.panNo ?? '').trim().isNotEmpty)
                        pw.Text(
                          _cleanPanDisplay((a5Cfg['pan_no']?.toString().trim().isNotEmpty == true) ? a5Cfg['pan_no'].toString().trim() : data.property!.panNo.trim(), _businessRegLabel(order.billingCountry)),
                          style: pw.TextStyle(fontSize: 7.2 * a5Scale),
                        ),
                    ],
                    if (a5ShowFssai && a5Fssai.isNotEmpty && _isIndiaCountry(order.billingCountry))
                      pw.Text(
                        'FSSAI: $a5Fssai',
                        style: pw.TextStyle(fontSize: 7.2 * a5Scale),
                      ),
                    if (a5ShowDrugLicense && a5Dl.isNotEmpty)
                      pw.Text(
                        'DL No: $a5Dl',
                        style: pw.TextStyle(
                          fontSize: 7.2 * a5Scale,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                    pw.Text(
                      'State: ${sellerState.isEmpty ? '--' : sellerState} / ${data.sellerStateCode ?? '--'}',
                      style: pw.TextStyle(fontSize: 7.2 * a5Scale),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        pw.SizedBox(height: 8),
        if (_refundStamp(order).isNotEmpty)
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            margin: const pw.EdgeInsets.only(bottom: 8),
            decoration: pw.BoxDecoration(
              color: order.status == 'CANCELLED' ? PdfColors.red100 : PdfColors.orange100,
              border: pw.Border.all(color: order.status == 'CANCELLED' ? PdfColors.red500 : PdfColors.orange500),
            ),
            child: pw.Center(
              child: pw.Text(
                _refundStamp(order),
                style: pw.TextStyle(
                  fontSize: 10,
                  fontWeight: pw.FontWeight.bold,
                  color: order.status == 'CANCELLED' ? PdfColors.red700 : PdfColors.orange700,
                ),
              ),
            ),
          ),
        if (order.status == 'DRAFT')
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            margin: const pw.EdgeInsets.only(bottom: 8),
            decoration: pw.BoxDecoration(
              color: PdfColors.grey200,
              border: pw.Border.all(color: PdfColors.grey500),
            ),
            child: pw.Text(
              'Draft copy for preparation only. Final payment and tax invoice pending.',
              style: const pw.TextStyle(fontSize: 8),
            ),
          ),
        pw.Container(
          decoration: pw.BoxDecoration(
            border: pw.Border.all(color: PdfColors.grey600),
          ),
          child: pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              pw.Expanded(
                child: pw.Padding(
                  padding: const pw.EdgeInsets.all(6),
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text(
                        'Invoice Info',
                        style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8),
                      ),
                      pw.SizedBox(height: 4),
                      _a4MetaRow(
                        _receiptNumberLabel(order),
                        order.saleNo,
                      ),
                      if (data.enableTokenSystem && !_isRestaurantOrder(order) && (order.tokenNo ?? '').trim().isNotEmpty)
                        _a4MetaRow('Token No', order.tokenNo!.trim()),
                      if (_isActualOrder(order) && order.orderId != null && order.hasBillNo)
                        _a4MetaRow('Order No', '#${order.orderId}'),
                      if (_exchangeAgainstBillNo(order).isNotEmpty)
                        _a4MetaRow('Against Bill No', _exchangeAgainstBillNo(order)),
                      _a4MetaRow(
                        'Invoice Dt/Tm',
                        formatTzDateTime(order.saleDate),
                      ),
                      if (a5ShowCashier)
                        _a4MetaRow(
                          'Cashier/Terminal',
                          '${data.cashierId ?? data.cashierName}${(data.terminalNo ?? '').trim().isNotEmpty ? ' / ${data.terminalNo}' : ''}',
                        ),
                      if (a5ShowPaymentMode)
                        _a4MetaRow('Payment Method', _displayPaymentMode(order)),
                      if (a5ShowPlaceOfSupply)
                        _a4MetaRow(
                          'Place of Supply',
                          data.buyerState != null && data.buyerState!.isNotEmpty
                              ? '${_titleCase(data.buyerState!)}${data.buyerStateCode != null ? ' / ${data.buyerStateCode}' : ''}'
                              : '-',
                        ),
                    ],
                  ),
                ),
              ),
              if (a5ShowBuyerDetails) ...[
                pw.Container(
                  width: 1,
                  color: PdfColors.grey600,
                  height: 90,
                ),
                pw.Expanded(
                  child: pw.Padding(
                    padding: const pw.EdgeInsets.all(6),
                    child: pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        pw.Text(
                          'Billed To',
                          style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8),
                        ),
                        pw.SizedBox(height: 4),
                        _a4MetaRow('Customer', buyerName),
                        _a4MetaRow(
                          'Address',
                          _cleanAddressForPrint(order.customerAddress).isEmpty
                              ? '--'
                              : _cleanAddressForPrint(order.customerAddress),
                        ),
                        _a4MetaRow(
                          'Phone',
                          (order.customerPhone ?? '').trim().isEmpty
                              ? '--'
                              : order.customerPhone!.trim(),
                        ),
                        if ((order.customerGstin ?? '').trim().isNotEmpty &&
                            (order.customerGstin ?? '').trim().toUpperCase() != 'URD' &&
                            (order.customerGstin ?? '').trim().toUpperCase() != 'N/A' &&
                            (order.customerGstin ?? '').trim() != '--' &&
                            (order.customerGstin ?? '').trim() != '-')
                          _a4MetaRow(
                            'GSTIN',
                            order.customerGstin!.trim(),
                          ),
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        pw.SizedBox(height: 8),
        _buildA4ItemsTable(
          order,
          showBrand: a5ShowBrand,
          showHsnCode: a5ShowHsnCode,
          showItemDiscount: a5ShowItemDiscount,
          showTaxBreakup: a5ShowTaxBreakup,
          scale: a5Scale,
          themeColor: themeColor,
        ),
        pw.SizedBox(height: 6),

        pw.Row(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Expanded(
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                children: [
                  // Payment Details Box
                  if (a5ShowBankDetails && ((a5BankName.isNotEmpty || a5BankAccNo.isNotEmpty) || (CurrencyService.code == 'INR' && a5ShowQrCode && (data.property?.upiId ?? '').trim().isNotEmpty))) ...[
                    pw.Container(
                      padding: const pw.EdgeInsets.all(6),
                      decoration: pw.BoxDecoration(
                        border: pw.Border.all(color: PdfColors.grey300, width: 0.5),
                        borderRadius: const pw.BorderRadius.all(pw.Radius.circular(4)),
                        color: PdfColors.grey50,
                      ),
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text('PAYMENT DETAILS', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 7, color: PdfColors.blueGrey800)),
                          pw.SizedBox(height: 3),
                          pw.Row(
                            crossAxisAlignment: pw.CrossAxisAlignment.start,
                            children: [
                              if (a5BankName.isNotEmpty || a5BankAccNo.isNotEmpty)
                                pw.Expanded(
                                  child: pw.Column(
                                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                                    children: [
                                      pw.Text('Bank Transfer (NEFT/IMPS):', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 6.5, color: PdfColors.grey700)),
                                      pw.Text('Bank: $a5BankName', style: const pw.TextStyle(fontSize: 6.5)),
                                      pw.Text('A/C No: $a5BankAccNo', style: const pw.TextStyle(fontSize: 6.5)),
                                      if (a5BankIfsc.isNotEmpty)
                                        pw.Text('IFSC: $a5BankIfsc', style: const pw.TextStyle(fontSize: 6.5)),
                                      if (a5Mpesa.isNotEmpty)
                                        pw.Text(a5Mpesa, style: const pw.TextStyle(fontSize: 6.5)),
                                    ],
                                  ),
                                ),
                              if (CurrencyService.code == 'INR' && a5ShowQrCode && (data.property?.upiId ?? '').trim().isNotEmpty) ...[
                                pw.SizedBox(width: 6),
                                pw.Column(
                                  children: [
                                    pw.BarcodeWidget(
                                      barcode: pw.Barcode.qrCode(),
                                      data: 'upi://pay?pa=${data.property!.upiId.trim()}&pn=${Uri.encodeComponent(data.property!.upiPayeeName.isNotEmpty ? data.property!.upiPayeeName.trim() : sellerName)}&am=${order.netAmount.toStringAsFixed(2)}&tr=${order.saleNo}&cu=INR',
                                      width: 42,
                                      height: 42,
                                    ),
                                    pw.SizedBox(height: 2),
                                    pw.Text('Scan UPI', style: const pw.TextStyle(fontSize: 5.5, color: PdfColors.grey600)),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                    pw.SizedBox(height: 6),
                  ],
                  // Terms and Conditions Box
                  if (a5ShowTerms && a5Terms.isNotEmpty)
                    pw.Container(
                      padding: const pw.EdgeInsets.all(6),
                      decoration: pw.BoxDecoration(
                        border: pw.Border.all(color: PdfColors.grey300, width: 0.5),
                        borderRadius: const pw.BorderRadius.all(pw.Radius.circular(4)),
                        color: PdfColors.grey50,
                      ),
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text('TERMS & CONDITIONS', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 6.5, color: PdfColors.blueGrey800)),
                          pw.SizedBox(height: 2),
                          pw.Text(
                            a5Terms,
                            style: const pw.TextStyle(fontSize: 6, color: PdfColors.grey700),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            pw.SizedBox(width: 8),
            pw.Expanded(
              child: _buildTotalsBox(order, showTaxBreakup: a5ShowTaxBreakup, scale: a5Scale),
            ),
          ],
        ),
        if (a5ShowAmountInWords) ...[
          pw.SizedBox(height: 4),
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 6, vertical: 3.5),
            decoration: pw.BoxDecoration(
              border: pw.Border.all(color: PdfColors.grey300, width: 0.5),
              borderRadius: const pw.BorderRadius.all(pw.Radius.circular(3)),
              color: PdfColors.grey50,
            ),
            child: pw.RichText(
              text: pw.TextSpan(
                children: [
                  pw.TextSpan(text: 'Amount in Words: ', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 7, color: PdfColors.blueGrey900)),
                  pw.TextSpan(text: amountInWords, style: pw.TextStyle(fontSize: 7, fontStyle: pw.FontStyle.italic, color: PdfColors.grey900)),
                ],
              ),
            ),
          ),
        ],
        pw.SizedBox(height: 8),
        pw.Row(
          mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
          crossAxisAlignment: pw.CrossAxisAlignment.end,
          children: [
            pw.Expanded(
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  if (a5Footer.isNotEmpty)
                    pw.Text(
                      a5Footer,
                      style: pw.TextStyle(fontStyle: pw.FontStyle.italic, fontSize: 7, color: PdfColors.grey700),
                    ),
                  if (a5ShowReseller && a5Reseller.isNotEmpty) ...[
                    pw.SizedBox(height: 2),
                    pw.Text(
                      a5Reseller,
                      style: const pw.TextStyle(fontSize: 6, color: PdfColors.grey500),
                    ),
                  ],
                ],
              ),
            ),
            if (a5ShowSignatureBox)
              pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.end,
                children: [
                  if (data.property?.printDigitalSignature == true) ...[
                    pw.Container(
                      padding: const pw.EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                      margin: const pw.EdgeInsets.only(bottom: 2),
                      decoration: pw.BoxDecoration(
                        border: pw.Border.all(color: PdfColors.green600, width: 0.7),
                        borderRadius: const pw.BorderRadius.all(pw.Radius.circular(3)),
                        color: PdfColors.green50,
                      ),
                      child: pw.Text(
                        'DIGITALLY SIGNED',
                        style: pw.TextStyle(color: PdfColors.green700, fontSize: 5.5, fontWeight: pw.FontWeight.bold),
                      ),
                    ),
                    if (a5ShowCashier)
                        pw.Text('Cashier: ${data.cashierName}', style: const pw.TextStyle(fontSize: 6, color: PdfColors.grey600)),
                    pw.SizedBox(height: 2),
                  ] else ...[
                    pw.SizedBox(height: 14),
                  ],
                  pw.Container(width: 120, height: 0.5, color: PdfColors.grey400),
                  pw.SizedBox(height: 2),
                  pw.Text(a5Signatory, style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 7, color: PdfColors.blueGrey900)),
                ],
              ),
          ],
        ),
      ],
    );
  }

  static pw.Widget _buildA4Invoice(_InvoiceContext data, pw.MemoryImage? logo) {
    final order = data.order;
    final a4Cfg = data.a4TemplateConfig;
    _currentShowCurrency = (a4Cfg['show_currency_symbol'] == true || a4Cfg['show_currency'] == true);
    final sellerState = data.property?.state ?? '';
    final buyerName = (order.customerName ?? '').trim().isEmpty
        ? 'Walk-in Customer'
        : order.customerName!.trim();
    final amountInWords = _amountInWords(order.netAmount);

    final String a4FontSizeSetting = (a4Cfg['font_size'] ?? 'MEDIUM').toString().toUpperCase();
    double a4Scale = 1.0;
    if (a4FontSizeSetting == 'SMALL') a4Scale = 0.85;
    if (a4FontSizeSetting == 'LARGE') a4Scale = 1.18;

    PdfColor themeColor = PdfColor.fromHex('#0B5CAD');
    final String themeKey = (a4Cfg['theme_color'] ?? 'BLUE').toString().toUpperCase();
    if (themeKey == 'SLATE') themeColor = PdfColor.fromHex('#1E293B');
    if (themeKey == 'EMERALD') themeColor = PdfColor.fromHex('#047857');
    if (themeKey == 'CRIMSON') themeColor = PdfColor.fromHex('#991B1B');

    final bool a4ShowLogo = a4Cfg['show_logo'] ?? true;
    final bool a4ShowAddress = a4Cfg['show_address'] ?? true;
    final bool a4ShowContact = a4Cfg['show_contact'] ?? true;
    final bool a4ShowTaxReg = a4Cfg['show_tax_reg'] ?? true;
    final bool a4ShowBuyerDetails = a4Cfg['show_buyer_details'] ?? true;
    final bool a4ShowShippingDetails = a4Cfg['show_shipping_details'] ?? true;
    final bool a4ShowHsnCode = a4Cfg['show_hsn_code'] ?? true;
    final bool a4ShowBrand = a4Cfg['show_brand'] ?? true;
    final bool a4ShowItemDiscount = a4Cfg['show_item_discount'] ?? true;
    final bool a4ShowTaxBreakup = a4Cfg['show_tax_breakup'] ?? true;
    final bool a4ShowAmountInWords = a4Cfg['show_amount_in_words'] ?? true;
    final bool a4ShowBankDetails = a4Cfg['show_bank_details'] ?? true;
    final bool a4ShowQrCode = a4Cfg['show_qr_code'] ?? true;
    final bool a4ShowTerms = a4Cfg['show_terms'] ?? true;
    final bool a4ShowSignatureBox = a4Cfg['show_signature_box'] ?? true;
    final bool a4ShowPaymentMode = a4Cfg['show_payment_mode'] ?? true;
    final bool a4ShowPlaceOfSupply = a4Cfg['show_place_of_supply'] ?? true;
    final bool a4ShowCashier = a4Cfg['show_cashier'] ?? true;
    final bool a4ShowReseller = a4Cfg['show_reseller_footer'] ?? true;
    final String a4Reseller = _resellerFooterText(a4Cfg);
    final bool a4ShowFssai = a4Cfg['show_fssai'] ?? true;
    final bool a4ShowDrugLicense = a4Cfg['show_drug_license'] ?? (a4Cfg['show_dl_no'] ?? true);
    final String a4Fssai = (a4Cfg['fssai_no']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['fssai_no'].toString().trim()
        : (data.property?.fssaiNo ?? '').trim();
    final String a4Dl = (a4Cfg['drug_license_no']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['drug_license_no'].toString().trim()
        : ((a4Cfg['dl_no']?.toString().trim().isNotEmpty == true)
            ? a4Cfg['dl_no'].toString().trim()
            : (data.property?.drugLicenseNo ?? '').trim());

    final String a4BankName = (a4Cfg['bank_name']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['bank_name'].toString().trim()
        : data.bankName;
    final String a4BankAccNo = (a4Cfg['bank_account_no']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['bank_account_no'].toString().trim()
        : data.bankAccountNo;
    final String a4BankIfsc = (a4Cfg['bank_ifsc']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['bank_ifsc'].toString().trim()
        : data.bankIfscCode;
    final String a4Mpesa = (a4Cfg['digital_payment']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['digital_payment'].toString().trim()
        : ((a4Cfg['mpesa_paybill']?.toString().trim().isNotEmpty == true)
            ? a4Cfg['mpesa_paybill'].toString().trim()
            : '');
    final String a4Terms = (a4Cfg['terms_and_conditions']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['terms_and_conditions'].toString().trim()
        : data.termsAndConditions;
    final String a4Signatory = (a4Cfg['signatory_label']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['signatory_label'].toString().trim()
        : data.authorizedSignatureLabel;
    final String a4Footer = (a4Cfg['footer_note']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['footer_note'].toString().trim()
        : data.thankYouMessage;

    final sellerName = (a4Cfg['header_title']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['header_title'].toString().trim()
        : (data.property?.legalName.isNotEmpty == true
            ? data.property!.legalName
            : data.property?.propertyName ?? AppBrand.productName);
    
    final sellerAddressStr = (a4Cfg['header_subtext']?.toString().trim().isNotEmpty == true)
        ? a4Cfg['header_subtext'].toString().trim()
        : _sellerAddress(data);

    final hasTaxData = _hasTaxData(order);

    return pw.Column(
      crossAxisAlignment: pw.CrossAxisAlignment.stretch,
      children: [
        pw.Container(
          padding: pw.EdgeInsets.all(12 * a4Scale),
          decoration: pw.BoxDecoration(
            border: pw.Border.all(color: themeColor, width: 1.5),
          ),
          child: pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              if (a4ShowLogo) ...[
                pw.Container(
                  width: 74 * a4Scale,
                  height: 74 * a4Scale,
                  alignment: pw.Alignment.center,
                  decoration: pw.BoxDecoration(
                    border: pw.Border.all(color: themeColor.luminance > 0.5 ? PdfColors.grey400 : themeColor),
                  ),
                  child: logo == null
                      ? pw.Text(
                          'LOGO',
                          style: pw.TextStyle(
                            fontSize: 10 * a4Scale,
                            fontWeight: pw.FontWeight.bold,
                          ),
                        )
                      : pw.Padding(
                          padding: pw.EdgeInsets.all(6 * a4Scale),
                          child: pw.Image(logo, fit: pw.BoxFit.contain),
                        ),
                ),
                pw.SizedBox(width: 12 * a4Scale),
              ],
              pw.Expanded(
                child: pw.Center(
                  child: pw.Column(
                    mainAxisSize: pw.MainAxisSize.min,
                    children: [
                      pw.Text(
                        _receiptTitle(order, hasTaxData, a4Cfg['invoice_title']?.toString() ?? data.receiptTemplateConfig['invoice_title']?.toString())
                            .replaceFirst('BILL', 'INVOICE')
                            .replaceFirst('RECEIPT', 'INVOICE'),
                        style: pw.TextStyle(
                          fontSize: 20 * a4Scale,
                          fontWeight: pw.FontWeight.bold,
                          color: themeColor,
                        ),
                      ),
                      if (data.enableTokenSystem && (order.tokenNo ?? '').trim().isNotEmpty) ...[
                        pw.SizedBox(height: 4 * a4Scale),
                        pw.Container(
                          padding: pw.EdgeInsets.symmetric(horizontal: 10 * a4Scale, vertical: 4 * a4Scale),
                          decoration: pw.BoxDecoration(
                            border: pw.Border.all(color: PdfColors.black, width: 1.5),
                            borderRadius: const pw.BorderRadius.all(pw.Radius.circular(3)),
                          ),
                          child: pw.Text(
                            'TOKEN NO: ${order.tokenNo!.trim()}',
                            style: pw.TextStyle(
                              fontSize: 14 * a4Scale,
                              fontWeight: pw.FontWeight.bold,
                              color: PdfColors.black,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              pw.SizedBox(width: 12 * a4Scale),
              pw.SizedBox(
                width: 220 * a4Scale,
                child: pw.Column(
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    pw.Text(
                      sellerName,
                      style: pw.TextStyle(
                        fontSize: 12 * a4Scale,
                        fontWeight: pw.FontWeight.bold,
                        color: themeColor,
                      ),
                    ),
                    pw.SizedBox(height: 3 * a4Scale),
                    if (a4ShowAddress && sellerAddressStr.isNotEmpty)
                      pw.Text(sellerAddressStr,
                          style: pw.TextStyle(fontSize: 8.8 * a4Scale)),
                    if (a4ShowContact) ...[
                      if ((a4Cfg['show_phone'] ?? (data.property?.printMobile != false)) &&
                          ((a4Cfg['phone']?.toString().trim().isNotEmpty == true) || (data.property?.mobile ?? '').isNotEmpty))
                        pw.Text('Contact: ${(a4Cfg['phone']?.toString().trim().isNotEmpty == true) ? a4Cfg['phone'].toString().trim() : data.property!.mobile}',
                            style: pw.TextStyle(fontSize: 8.8 * a4Scale)),
                      if ((a4Cfg['show_email'] ?? (data.property?.printEmail != false)) &&
                          ((a4Cfg['email']?.toString().trim().isNotEmpty == true) || (data.property?.email ?? '').isNotEmpty))
                        pw.Text('Email: ${(a4Cfg['email']?.toString().trim().isNotEmpty == true) ? a4Cfg['email'].toString().trim() : data.property!.email}',
                            style: pw.TextStyle(fontSize: 8.8 * a4Scale)),
                      if ((a4Cfg['show_website'] ?? (data.property?.printWebsite != false)) &&
                          ((a4Cfg['website']?.toString().trim().isNotEmpty == true) || (data.property?.website ?? '').isNotEmpty))
                        pw.Text('Website: ${(a4Cfg['website']?.toString().trim().isNotEmpty == true) ? a4Cfg['website'].toString().trim() : data.property!.website}',
                            style: pw.TextStyle(fontSize: 8.8 * a4Scale)),
                    ],
                    if (a4ShowTaxReg) ...[
                      pw.Text(
                        _cleanTaxIdDisplay((a4Cfg['tax_reg_no']?.toString().trim().isNotEmpty == true) ? a4Cfg['tax_reg_no'].toString().trim() : (((data.property?.gstNo ?? '').trim().isEmpty) ? '--' : data.property!.gstNo.trim()), _taxIdLabel(order.billingCountry)),
                        style: pw.TextStyle(
                          fontSize: 8.8 * a4Scale,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                      if ((a4Cfg['pan_no']?.toString().trim().isNotEmpty == true) || (data.property?.panNo ?? '').trim().isNotEmpty)
                        pw.Text(
                          _cleanPanDisplay((a4Cfg['pan_no']?.toString().trim().isNotEmpty == true) ? a4Cfg['pan_no'].toString().trim() : data.property!.panNo.trim(), _businessRegLabel(order.billingCountry)),
                          style: pw.TextStyle(fontSize: 8.8 * a4Scale),
                        ),
                    ],
                    if (a4ShowFssai && a4Fssai.isNotEmpty && _isIndiaCountry(order.billingCountry))
                      pw.Text(
                        'FSSAI: $a4Fssai',
                        style: pw.TextStyle(fontSize: 8.8 * a4Scale),
                      ),
                    if (a4ShowDrugLicense && a4Dl.isNotEmpty)
                      pw.Text(
                        'DL No: $a4Dl',
                        style: pw.TextStyle(
                          fontSize: 8.8 * a4Scale,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                    pw.Text(
                      'State: ${sellerState.isEmpty ? '--' : sellerState} / ${data.sellerStateCode ?? '--'}',
                      style: pw.TextStyle(fontSize: 8.8 * a4Scale),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        pw.SizedBox(height: 12),
        if (_refundStamp(order).isNotEmpty)
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            margin: const pw.EdgeInsets.only(bottom: 10),
            decoration: pw.BoxDecoration(
              color: order.status == 'CANCELLED' ? PdfColors.red100 : PdfColors.orange100,
              border: pw.Border.all(color: order.status == 'CANCELLED' ? PdfColors.red500 : PdfColors.orange500),
            ),
            child: pw.Center(
              child: pw.Text(
                _refundStamp(order),
                style: pw.TextStyle(
                  fontSize: 12,
                  fontWeight: pw.FontWeight.bold,
                  color: order.status == 'CANCELLED' ? PdfColors.red700 : PdfColors.orange700,
                ),
              ),
            ),
          ),
        if (order.status == 'DRAFT')
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            margin: const pw.EdgeInsets.only(bottom: 10),
            decoration: pw.BoxDecoration(
              color: PdfColors.grey200,
              border: pw.Border.all(color: PdfColors.grey500),
            ),
            child: pw.Text(
              'Draft copy for preparation only. Final payment and tax invoice pending.',
              style: const pw.TextStyle(fontSize: 9.5),
            ),
          ),
        pw.Container(
          decoration: pw.BoxDecoration(
            border: pw.Border.all(color: PdfColors.grey600),
          ),
          child: pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              pw.Expanded(
                child: pw.Padding(
                  padding: const pw.EdgeInsets.all(10),
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text(
                        'Invoice Info',
                        style: pw.TextStyle(fontWeight: pw.FontWeight.bold),
                      ),
                      pw.SizedBox(height: 6),
                      _a4MetaRow(
                        _receiptNumberLabel(order),
                        order.saleNo,
                      ),
                      if (data.enableTokenSystem && !_isRestaurantOrder(order) && (order.tokenNo ?? '').trim().isNotEmpty)
                        _a4MetaRow('Token No', order.tokenNo!.trim()),
                      if (_isActualOrder(order) && order.orderId != null && order.hasBillNo)
                        _a4MetaRow('Order No', '#${order.orderId}'),
                      if (_exchangeAgainstBillNo(order).isNotEmpty)
                        _a4MetaRow('Against Bill No', _exchangeAgainstBillNo(order)),
                      _a4MetaRow(
                        'Invoice Dt/Tm',
                        formatTzDateTime(order.saleDate),
                      ),
                      if (a4ShowCashier)
                        _a4MetaRow(
                          'Cashier/Terminal',
                          '${data.cashierId ?? data.cashierName}${(data.terminalNo ?? '').trim().isNotEmpty ? ' / ${data.terminalNo}' : ''}',
                        ),
                      if (a4ShowPaymentMode)
                        _a4MetaRow('Payment Method', _displayPaymentMode(order)),
                      if (_refundTimestamp(order).isNotEmpty)
                        _a4MetaRow('Refunded On', _refundTimestamp(order)),
                      if (a4ShowPlaceOfSupply)
                        _a4MetaRow(
                          'Place of Supply',
                          data.buyerState != null && data.buyerState!.isNotEmpty
                              ? '${_titleCase(data.buyerState!)}${data.buyerStateCode != null ? ' / ${data.buyerStateCode}' : ''}'
                              : '-',
                        ),
                    ],
                  ),
                ),
              ),
              if (a4ShowBuyerDetails) ...[
                pw.Container(
                  width: 1,
                  color: PdfColors.grey600,
                  height: 110,
                ),
                pw.Expanded(
                  child: pw.Padding(
                    padding: const pw.EdgeInsets.all(10),
                    child: pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        pw.Text(
                          'Billed To',
                          style: pw.TextStyle(fontWeight: pw.FontWeight.bold),
                        ),
                        pw.SizedBox(height: 6),
                        _a4MetaRow('Customer', buyerName),
                        _a4MetaRow(
                          'Address',
                          _cleanAddressForPrint(order.customerAddress).isEmpty
                              ? '--'
                              : _cleanAddressForPrint(order.customerAddress),
                        ),
                        _a4MetaRow(
                          'Phone',
                          (order.customerPhone ?? '').trim().isEmpty
                              ? '--'
                              : order.customerPhone!.trim(),
                        ),
                        if ((order.customerGstin ?? '').trim().isNotEmpty &&
                            (order.customerGstin ?? '').trim().toUpperCase() != 'URD' &&
                            (order.customerGstin ?? '').trim().toUpperCase() != 'N/A' &&
                            (order.customerGstin ?? '').trim() != '--' &&
                            (order.customerGstin ?? '').trim() != '-')
                          _a4MetaRow(
                            'GSTIN',
                            order.customerGstin!.trim(),
                          ),
                        if ((order.doctorName ?? '').trim().isNotEmpty)
                          _a4MetaRow('Doctor', order.doctorName!.trim()),
                        if ((order.patientName ?? '').trim().isNotEmpty)
                          _a4MetaRow('Patient', order.patientName!.trim()),
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        pw.SizedBox(height: 12),
        _buildA4ItemsTable(
          order,
          showBrand: a4ShowBrand,
          showHsnCode: a4ShowHsnCode,
          showItemDiscount: a4ShowItemDiscount,
          showTaxBreakup: a4ShowTaxBreakup,
          scale: a4Scale,
          themeColor: themeColor,
        ),
        pw.SizedBox(height: 10),

        pw.Row(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Expanded(
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                children: [
                  // Payment Details Box (Bank Transfer + UPI QR side-by-side)
                  if (a4ShowBankDetails || (CurrencyService.code == 'INR' && a4ShowQrCode && (data.property?.upiId ?? '').trim().isNotEmpty)) ...[
                    pw.Container(
                      padding: const pw.EdgeInsets.all(8),
                      decoration: pw.BoxDecoration(
                        border: pw.Border.all(color: PdfColors.grey300, width: 0.5),
                        borderRadius: const pw.BorderRadius.all(pw.Radius.circular(6)),
                        color: PdfColors.grey50,
                      ),
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text('PAYMENT DETAILS', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8, color: PdfColors.blueGrey800)),
                          pw.SizedBox(height: 5),
                          pw.Row(
                            crossAxisAlignment: pw.CrossAxisAlignment.start,
                            children: [
                              // Bank Details
                              if (a4ShowBankDetails && (a4BankName.isNotEmpty || a4BankAccNo.isNotEmpty))
                                pw.Expanded(
                                  child: pw.Column(
                                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                                    children: [
                                      pw.Text('Bank Transfer (NEFT/IMPS):', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 7.5, color: PdfColors.grey700)),
                                      pw.SizedBox(height: 2),
                                      pw.Text('Bank: $a4BankName', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)),
                                      pw.Text('A/c No: $a4BankAccNo', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)),
                                      if (a4BankIfsc.isNotEmpty)
                                        pw.Text('IFSC: $a4BankIfsc', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)),
                                      if (a4Mpesa.isNotEmpty)
                                        pw.Text(a4Mpesa, style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)),
                                    ],
                                  ),
                                ),

                              // Divider between NEFT and UPI QR
                              if (a4ShowBankDetails && (a4BankName.isNotEmpty || a4BankAccNo.isNotEmpty) &&
                                  CurrencyService.code == 'INR' && a4ShowQrCode && (data.property?.upiId ?? '').trim().isNotEmpty)
                                pw.Container(width: 0.5, height: 48, color: PdfColors.grey300, margin: const pw.EdgeInsets.symmetric(horizontal: 10)),

                              // UPI QR Code
                              if (CurrencyService.code == 'INR' && a4ShowQrCode && (data.property?.upiId ?? '').trim().isNotEmpty)
                                pw.Row(
                                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                                  children: [
                                    pw.BarcodeWidget(
                                      barcode: pw.Barcode.qrCode(),
                                      data: 'upi://pay?pa=${data.property!.upiId.trim()}&pn=${Uri.encodeComponent(data.property!.upiPayeeName.isNotEmpty ? data.property!.upiPayeeName.trim() : sellerName)}&am=${order.netAmount.toStringAsFixed(2)}&tr=${order.saleNo}&cu=INR',
                                      width: 48,
                                      height: 48,
                                    ),
                                    pw.SizedBox(width: 8),
                                    pw.Column(
                                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                                      children: [
                                        pw.Text('Scan to Pay (UPI):', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 7.5, color: PdfColors.grey700)),
                                        pw.SizedBox(height: 2),
                                        pw.Text('UPI ID: ${data.property!.upiId.trim()}', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)),
                                        if (data.property!.upiPayeeName.isNotEmpty)
                                          pw.Text('Payee: ${data.property!.upiPayeeName.trim()}', style: const pw.TextStyle(fontSize: 7, color: PdfColors.grey600)),
                                      ],
                                    ),
                                  ],
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    pw.SizedBox(height: 8),
                  ],

                  // Terms & Conditions Block
                  if (a4ShowTerms && a4Terms.isNotEmpty)
                    pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        pw.Text('Terms & Conditions:', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8, color: PdfColors.blueGrey800)),
                        pw.SizedBox(height: 2),
                        ...a4Terms.split('\n').where((t) => t.trim().isNotEmpty).map(
                              (term) => pw.Text(
                                term.trim(),
                                style: const pw.TextStyle(fontSize: 7, color: PdfColors.grey700),
                              ),
                            ),
                        if ((order.notes ?? '').trim().isNotEmpty) ...[
                          pw.SizedBox(height: 4),
                          pw.Text(
                            'Note: ${order.notes!.trim()}',
                            style: pw.TextStyle(fontSize: 7, fontWeight: pw.FontWeight.bold, color: PdfColors.grey800),
                          ),
                        ],
                      ],
                    ),
                ],
              ),
            ),
            pw.SizedBox(width: 12),
            pw.SizedBox(
              width: 240,
              child: _buildTotalsBox(order, showTaxBreakup: a4ShowTaxBreakup, scale: a4Scale),
            ),
          ],
        ),
        if (a4ShowAmountInWords) ...[
          pw.SizedBox(height: 6),
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 4.5),
            decoration: pw.BoxDecoration(
              border: pw.Border.all(color: PdfColors.grey300, width: 0.6),
              borderRadius: const pw.BorderRadius.all(pw.Radius.circular(4)),
              color: PdfColors.grey50,
            ),
            child: pw.RichText(
              text: pw.TextSpan(
                children: [
                  pw.TextSpan(text: 'Amount in Words: ', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8, color: PdfColors.blueGrey900)),
                  pw.TextSpan(text: amountInWords, style: pw.TextStyle(fontSize: 8, fontStyle: pw.FontStyle.italic, color: PdfColors.grey900)),
                ],
              ),
            ),
          ),
        ],
        if (a4Footer.isNotEmpty) ...[
          pw.SizedBox(height: 10),
          pw.Text(
            a4Footer,
            style: pw.TextStyle(fontStyle: pw.FontStyle.italic, fontSize: 8, color: PdfColors.grey700),
            textAlign: pw.TextAlign.center,
          ),
        ],
        if (a4ShowReseller && a4Reseller.isNotEmpty) ...[
          pw.SizedBox(height: 3),
          pw.Text(
            a4Reseller,
            style: const pw.TextStyle(fontSize: 6.5, color: PdfColors.grey500),
            textAlign: pw.TextAlign.center,
          ),
        ],
        pw.SizedBox(height: 25),
        
        // Professional Signature Lines
        if (a4ShowSignatureBox)
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              // Customer Signature
              pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Container(width: 130, height: 0.5, color: PdfColors.grey400),
                  pw.SizedBox(height: 3),
                  pw.Text('Customer Signature', style: pw.TextStyle(fontSize: 8, color: PdfColors.grey700)),
                ],
              ),
              // Authorized Signatory
              pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.end,
                children: [
                  if (data.property?.printDigitalSignature == true) ...[
                    pw.Container(
                      padding: const pw.EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      margin: const pw.EdgeInsets.only(bottom: 2),
                      decoration: pw.BoxDecoration(
                        border: pw.Border.all(color: PdfColors.green600, width: 0.8),
                        borderRadius: const pw.BorderRadius.all(pw.Radius.circular(3)),
                        color: PdfColors.green50,
                      ),
                      child: pw.Text(
                        'DIGITALLY SIGNED',
                        style: pw.TextStyle(color: PdfColors.green700, fontSize: 6, fontWeight: pw.FontWeight.bold),
                      ),
                    ),
                    if (a4ShowCashier)
                        pw.Text('Cashier: ${data.cashierName}', style: const pw.TextStyle(fontSize: 7, color: PdfColors.grey600)),
                    pw.SizedBox(height: 2),
                  ] else ...[
                    pw.SizedBox(height: 18),
                  ],
                  pw.Container(width: 150, height: 0.5, color: PdfColors.grey400),
                  pw.SizedBox(height: 3),
                  pw.Text(a4Signatory, style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8, color: PdfColors.blueGrey900)),
                ],
              ),
            ],
          ),
      ],
    );
  }

  static bool _isIgstMode(String mode) {
    final m = mode.trim().toUpperCase();
    return m == 'IGST' ||
        m.startsWith('IGST') ||
        m.contains('INTERSTATE') ||
        m.contains('INTER_STATE') ||
        m.contains('INTER STATE');
  }

  static bool _isInterStateSale(SaleOrder order) {
    if (order.igstAmount > 0) return true;
    final mode = order.billingTaxMode.trim().toUpperCase();
    if (_isIgstMode(mode)) return true;
    return false;
  }

  static pw.Widget _buildA4ItemsTable(
    SaleOrder order, {
    required bool showBrand,
    bool showHsnCode = true,
    bool showItemDiscount = true,
    bool showTaxBreakup = true,
    double scale = 1.0,
    PdfColor? themeColor,
  }) {
    final hasTaxData = _hasTaxData(order);
    final bool isIndia = CountryTaxHelper.isIndiaCountry(order.billingCountry);
    final bool isInterState = isIndia && _isInterStateSale(order);
    final String taxName = CountryTaxHelper.taxName(order.billingCountry, order.billingTaxMode);

    final bool hasExplicitSingleTax = order.items.any((item) =>
        item.taxGroup != null ||
        item.taxType.toUpperCase().contains('SALES_TAX') ||
        item.taxType.toUpperCase().contains('VAT') ||
        item.taxType.toUpperCase().contains('COMPOSITE') ||
        item.taxBreakup.any((tb) =>
            tb.label.toUpperCase().contains('SALES TAX') ||
            tb.label.toUpperCase().contains('VAT') ||
            tb.code.toUpperCase().contains('SALES_TAX') ||
            tb.code.toUpperCase().contains('VAT')));

    final bool isDualGst = isIndia &&
        !isInterState &&
        order.billingTaxMode != 'VAT' &&
        order.billingTaxMode != 'SALES_TAX' &&
        order.billingTaxMode != 'SINGLE' &&
        !hasExplicitSingleTax;

    final List<String> headers = ['S.No', 'Description of Goods'];
    if (showHsnCode) headers.add('HSN / SAC Code');
    headers.add('Qty');
    headers.add('Unit');
    headers.add('Unit Rate');
    if (showItemDiscount) headers.add('Discount');
    if (hasTaxData) {
      headers.add('Taxable Value');
      if (showTaxBreakup) {
        if (isDualGst) {
          headers.add('CGST (Rate% & Amt)');
          headers.add('SGST/UTGST (Rate% & Amt)');
        } else {
          headers.add('${isInterState ? 'IGST' : (taxName.isNotEmpty ? taxName : 'Tax')} (Rate% & Amt)');
        }
      } else {
        headers.add('Tax (Rate% & Amt)');
      }
      headers.add('Total Amount');
    } else {
      headers.add('Amount');
    }

    final data = order.items.asMap().entries.map((entry) {
      final index = entry.key;
      final item = entry.value;
      bool isReturned = false;
      bool isExchanged = false;
      if (order.returnedItems != null && order.returnedItems!.isNotEmpty) {
        for (var rit in order.returnedItems!) {
          if (rit['item_id']?.toString() == item.itemId.toString() ||
              rit['item_name']?.toString().toUpperCase() == item.itemName.toUpperCase() ||
              rit['item_code']?.toString() == item.itemCode) {
            if (order.returnType == 'EXCHANGE') {
              isExchanged = true;
            } else {
              isReturned = true;
            }
          }
        }
      }
      final suffix = isReturned ? ' (REFUNDED)' : (isExchanged ? ' (EXCHANGED)' : '');

      final rawBrand = (showBrand && item.brand != null && item.brand!.trim().isNotEmpty) ? item.brand!.trim() : '';
      final rawItemName = item.itemName.trim();
      String cleanItemName = rawItemName;
      if (!showBrand && item.brand != null && item.brand!.trim().isNotEmpty) {
        final b = item.brand!.trim();
        if (cleanItemName.toLowerCase().startsWith('${b.toLowerCase()} - ')) {
          cleanItemName = cleanItemName.substring(b.length + 3).trim();
        } else if (cleanItemName.toLowerCase().startsWith('${b.toLowerCase()}-')) {
          cleanItemName = cleanItemName.substring(b.length + 1).trim();
        } else if (cleanItemName.toLowerCase().startsWith(b.toLowerCase()) && cleanItemName.length > b.length) {
          cleanItemName = cleanItemName.substring(b.length).trim();
        }
      }
      final baseName = cleanItemName.isNotEmpty
          ? cleanItemName
          : (rawItemName.isNotEmpty
              ? rawItemName
              : (item.itemCode.trim().isNotEmpty ? item.itemCode.trim() : (item.brand?.trim() ?? 'Item #${index + 1}')));
      final bool alreadyHasBrand = rawBrand.isNotEmpty && baseName.toLowerCase().startsWith(rawBrand.toLowerCase());
      final brandStr = (rawBrand.isNotEmpty && !alreadyHasBrand) ? '$rawBrand - ' : '';
      final List mods = item.modifierDetails ?? [];
      final String modsStr = mods.isNotEmpty ? '\n* Mods: ${mods.join(", ")}' : '';
      final String remarkStr = (item.itemRemark != null && item.itemRemark!.trim().isNotEmpty) ? '\n* Note: ${item.itemRemark!.trim()}' : '';
      final itemScheme = _resolveItemSchemeName(order, item);
      final String schemeStr = (itemScheme != null && itemScheme.isNotEmpty) ? '\n* Scheme: $itemScheme' : '';
      final name =
          ((item.isSchemeFree || item.isAdvanceFree) ? '$brandStr$baseName (FREE)$suffix' : '$brandStr$baseName$suffix') + schemeStr + modsStr + remarkStr;

      final List<String> row = ['${index + 1}', name];
      if (showHsnCode) {
        row.add(item.hsnSacCode.trim().isNotEmpty ? item.hsnSacCode.trim() : item.itemCode.trim());
      }
      row.add(_qty(item.qty));
      row.add(item.unit);
      row.add(item.isTaxInclusive ? '${_money(_displayRate(item))} (Incl.)' : _money(_displayRate(item)));
      if (showItemDiscount) {
        row.add(_money(item.lineDiscount));
      }

      if (hasTaxData) {
        row.add(_money(_taxableAmountForItem(item)));
        if (showTaxBreakup) {
          if (isDualGst) {
            final cgstRate = _taxRate(order, item, 'CGST');
            final cgstAmt = _taxAmount(order, item, 'CGST');
            final sgstRate = _taxRate(order, item, 'SGST');
            final sgstAmt = _taxAmount(order, item, 'SGST');

            final effCgstRate = (cgstRate == '-' && item.taxPercent > 0)
                ? '${_formatTaxPercent(item.taxPercent / 2)}%'
                : cgstRate;
            final effCgstAmt = (cgstAmt <= 0 && item.taxAmount > 0)
                ? item.taxAmount / 2
                : cgstAmt;
            final effSgstRate = (sgstRate == '-' && item.taxPercent > 0)
                ? '${_formatTaxPercent(item.taxPercent / 2)}%'
                : sgstRate;
            final effSgstAmt = (sgstAmt <= 0 && item.taxAmount > 0)
                ? item.taxAmount / 2
                : sgstAmt;

            row.add(item.taxPercent <= 0 ? 'NIL' : '$effCgstRate / ${_money(effCgstAmt)}${item.isTaxInclusive ? ' (Incl.)' : ''}');
            row.add(item.taxPercent <= 0 ? 'NIL' : '$effSgstRate / ${_money(effSgstAmt)}${item.isTaxInclusive ? ' (Incl.)' : ''}');
          } else {
            row.add(item.taxPercent <= 0 ? 'NIL' : '${_formatTaxPercent(item.taxPercent)}% / ${_money(item.taxAmount)}${item.isTaxInclusive ? ' (Incl.)' : ''}');
          }
        } else {
          row.add(item.taxPercent <= 0 ? 'NIL' : '${_formatTaxPercent(item.taxPercent)}% / ${_money(item.taxAmount)}${item.isTaxInclusive ? ' (Incl.)' : ''}');
        }
        row.add(_money(_displayItemLineTotal(item)));
      } else {
        row.add(_money(_displayItemLineTotal(item)));
      }

      return row;
    }).toList();

    final Map<int, pw.TableColumnWidth> columnWidths = {};
    int colIdx = 0;
    columnWidths[colIdx++] = pw.FixedColumnWidth(22 * scale);
    columnWidths[colIdx++] = pw.FlexColumnWidth(3.2);
    if (showHsnCode) {
      columnWidths[colIdx++] = pw.FixedColumnWidth(48 * scale);
    }
    columnWidths[colIdx++] = pw.FixedColumnWidth(26 * scale);
    columnWidths[colIdx++] = pw.FixedColumnWidth(24 * scale);
    columnWidths[colIdx++] = pw.FixedColumnWidth(42 * scale);
    if (showItemDiscount) {
      columnWidths[colIdx++] = pw.FixedColumnWidth(44 * scale);
    }
    if (hasTaxData) {
      columnWidths[colIdx++] = pw.FixedColumnWidth(50 * scale);
      if (showTaxBreakup) {
        if (isDualGst) {
          columnWidths[colIdx++] = pw.FixedColumnWidth(58 * scale);
          columnWidths[colIdx++] = pw.FixedColumnWidth(58 * scale);
        } else {
          columnWidths[colIdx++] = pw.FixedColumnWidth(65 * scale);
        }
      } else {
        columnWidths[colIdx++] = pw.FixedColumnWidth(54 * scale);
      }
      columnWidths[colIdx++] = pw.FixedColumnWidth(54 * scale);
    } else {
      columnWidths[colIdx++] = pw.FixedColumnWidth(54 * scale);
    }

    final PdfColor headerBgColor = (themeColor != null)
        ? PdfColor(themeColor.red, themeColor.green, themeColor.blue, 0.08).flatten()
        : const PdfColor(0.95, 0.96, 0.98);

    final PdfColor tableBorderColor = (themeColor != null)
        ? PdfColor(themeColor.red, themeColor.green, themeColor.blue, 0.35).flatten()
        : PdfColors.grey400;

    return pw.TableHelper.fromTextArray(
      headers: headers,
      data: data,
      cellAlignment: pw.Alignment.centerLeft,
      headerDecoration: pw.BoxDecoration(color: headerBgColor),
      headerStyle: pw.TextStyle(
        fontSize: 8 * scale,
        fontWeight: pw.FontWeight.bold,
        color: PdfColor.fromHex('#1E293B'),
      ),
      cellStyle: pw.TextStyle(fontSize: 7.3 * scale),
      border: pw.TableBorder.all(color: tableBorderColor, width: 0.5),
      cellPadding: pw.EdgeInsets.symmetric(horizontal: 4 * scale, vertical: 5 * scale),
      columnWidths: columnWidths,
    );
  }

  static pw.Widget _buildTotalsBox(SaleOrder order, {bool showTaxBreakup = true, double scale = 1.0}) {
    final hasTaxData = _hasTaxData(order);
    final roundOff = _billRoundOff(order);
    final subscriptionAdjustment = _subscriptionAdjustmentAmount(order);
    final savingsAmount = _displaySavingsAmount(order);
    final savingsLabel = _savingLabel(order);
    final itemGroupedTaxes = _adjustedItemGroupedTaxes(order, _groupedTaxBreakup(order));
    final chargeGroupedTaxes = _groupedChargeTaxBreakup(order);
    final chargeTaxSummaryTotal = _groupTaxTotal(chargeGroupedTaxes);
    final bool isIndia = CountryTaxHelper.isIndiaCountry(order.billingCountry);
    final cgstTotal = _taxAmountFromBreakup(itemGroupedTaxes, 'CGST') +
        _taxAmountFromBreakup(chargeGroupedTaxes, 'CGST');
    final sgstTotal = _taxAmountFromBreakup(itemGroupedTaxes, 'SGST') +
        _taxAmountFromBreakup(chargeGroupedTaxes, 'SGST');
    final igstTotal = _taxAmountFromBreakup(itemGroupedTaxes, 'IGST') +
        _taxAmountFromBreakup(chargeGroupedTaxes, 'IGST');
    final summaryTaxTotal = isIndia
        ? (cgstTotal + sgstTotal + igstTotal)
        : (_groupTaxTotal(itemGroupedTaxes) + chargeTaxSummaryTotal);
    final displayNetPayable = _displayNetPayable(
      order,
      chargeTaxTotal: chargeTaxSummaryTotal,
      summaryTaxTotal: summaryTaxTotal,
      subscriptionAdjustment: subscriptionAdjustment,
    );
    final bool allInclusive = order.items.isNotEmpty && order.items.every((item) => item.isTaxInclusive);
    return pw.Container(
      width: double.infinity,
      padding: const pw.EdgeInsets.all(10),
      decoration: pw.BoxDecoration(
        border: pw.Border.all(color: PdfColors.grey500),
      ),
      child: pw.Column(
        children: [
          if (allInclusive) ...[
            _a4AmountRow(
              'Subtotal (Incl. GST)',
              order.items.fold<double>(0, (sum, item) => sum + (item.rate > 0 ? (item.qty * item.rate) : (item.qty * _displayRate(item)))),
            ),
            if (savingsAmount > 0.0009) ...[
              _a4AmountRow(savingsLabel, savingsAmount),
              ...(() {
                final schemeSubtitle = _resolveSchemeSavingsSubtitle(order, savingsAmount);
                if (schemeSubtitle != null && schemeSubtitle.isNotEmpty) {
                  return [
                    pw.Container(
                      alignment: pw.Alignment.centerRight,
                      margin: const pw.EdgeInsets.only(top: 0.5, bottom: 2),
                      child: pw.Text(
                        schemeSubtitle,
                        style: pw.TextStyle(
                          fontSize: 7.5,
                          fontStyle: pw.FontStyle.italic,
                          fontWeight: pw.FontWeight.normal,
                          color: PdfColors.grey700,
                        ),
                      ),
                    ),
                  ];
                }
                return <pw.Widget>[];
              })(),
            ],
            _a4AmountRow(
              'Net Amount (Incl. GST)',
              order.items.fold<double>(0, (sum, item) => sum + (item.rate > 0 ? (item.qty * item.rate) : (item.qty * _displayRate(item)))) - savingsAmount,
            ),
            if (order.loyaltyPointsRedeemed > 0 &&
                order.loyaltyDiscountAmount > 0)
              pw.Padding(
                padding: const pw.EdgeInsets.symmetric(vertical: 2),
                child: pw.Text(
                  'Savings by points redeemed: ${order.loyaltyPointsRedeemed} points (- ${order.loyaltyDiscountAmount.toStringAsFixed(2)})',
                  style: pw.TextStyle(
                    fontSize: 9,
                    fontWeight: pw.FontWeight.bold,
                  ),
                ),
              ),
            if (hasTaxData) _a4AmountRow('Taxable Value', _adjustedItemTaxableTotal(order)),
            if (hasTaxData) ...[
              if (showTaxBreakup)
                ...itemGroupedTaxes.map((tax) => _a4AmountRow('Total ${tax.label} Amount', tax.taxAmount))
              else
                _a4AmountRow('Total Tax', summaryTaxTotal),
            ],
          ] else ...[
            _a4AmountRow(
              'Subtotal',
              _grossItemsSubtotal(order) > 0.0009
                  ? _grossItemsSubtotal(order)
                  : (order.subTotal > 0.0009 ? order.subTotal : _adjustedItemTaxableTotal(order)),
            ),
            if (savingsAmount > 0.0009) ...[
              _a4AmountRow(savingsLabel, savingsAmount),
              ...(() {
                final schemeSubtitle = _resolveSchemeSavingsSubtitle(order, savingsAmount);
                if (schemeSubtitle != null && schemeSubtitle.isNotEmpty) {
                  return [
                    pw.Container(
                      alignment: pw.Alignment.centerRight,
                      margin: const pw.EdgeInsets.only(top: 0.5, bottom: 2),
                      child: pw.Text(
                        schemeSubtitle,
                        style: pw.TextStyle(
                          fontSize: 7.5,
                          fontStyle: pw.FontStyle.italic,
                          fontWeight: pw.FontWeight.normal,
                          color: PdfColors.grey700,
                        ),
                      ),
                    ),
                  ];
                }
                return <pw.Widget>[];
              })(),
            ],
            if (order.loyaltyPointsRedeemed > 0 &&
                order.loyaltyDiscountAmount > 0)
              pw.Padding(
                padding: const pw.EdgeInsets.symmetric(vertical: 2),
                child: pw.Text(
                  'Savings by points redeemed: ${order.loyaltyPointsRedeemed} points (- ${order.loyaltyDiscountAmount.toStringAsFixed(2)})',
                  style: pw.TextStyle(
                    fontSize: 9,
                    fontWeight: pw.FontWeight.bold,
                  ),
                ),
              ),
            if (hasTaxData) _a4AmountRow('Taxable Value', _adjustedItemTaxableTotal(order)),
            if (hasTaxData) ...[
              if (showTaxBreakup)
                ...itemGroupedTaxes.map((tax) => _a4AmountRow('Total ${tax.label} Amount', tax.taxAmount))
              else
                _a4AmountRow('Total Tax', summaryTaxTotal),
            ],
          ],
          if (roundOff.abs() > 0.0009)
            _a4AmountRow(
              'Round Off',
              roundOff,
            ),
          if (subscriptionAdjustment > 0.0009)
            _a4AmountRow('Subscription Adjustment', -subscriptionAdjustment),
          pw.Divider(height: 10),
          _a4AmountRow('Grand Total', displayNetPayable, bold: true),
          if (_isRefundedOrder(order)) ...[
            pw.Divider(height: 10),
            _a4AmountRow('Refunded Amount', _refundAmountForDisplay(order)),
            _a4AmountRow(
              'Net Payable',
              displayNetPayable - _refundAmountForDisplay(order),
              bold: true,
            ),
          ],
          ...(() {
            final rawMode = order.paymentMode.trim().toUpperCase();
            final splits = _parseSplitPayments(order);
            if (splits.length > 1) {
              final nonCreditPaid = splits
                  .where((s) => s['method'].toString().toUpperCase() != 'CREDIT' && s['method'].toString().toUpperCase() != 'DUE')
                  .fold<double>(0, (sum, s) => sum + (s['amount'] as double));
              final creditDueAmt = splits
                  .where((s) => s['method'].toString().toUpperCase() == 'CREDIT' || s['method'].toString().toUpperCase() == 'DUE')
                  .fold<double>(0, (sum, s) => sum + (s['amount'] as double));
              final pmts = _calculateActualPayments(order);
              return [
                pw.Divider(height: 10),
                _a4ValueRow('Payment Mode', 'SPLIT (${splits.length} Modes)', bold: true),
                ...splits.map((s) => _a4AmountRow('  - ${s['method']}', s['amount'] as double)),
                if (nonCreditPaid > 0) _a4AmountRow('Total Received', nonCreditPaid, bold: true),
                if (creditDueAmt > 0) _a4AmountRow('Balance Due (Credit)', creditDueAmt, bold: true),
                if (pmts['refund']! > 0) _a4AmountRow('Refund (CASH)', pmts['refund']!),
                if (pmts['advanceCreated']! > 0.009) _a4AmountRow('Added to Advance', pmts['advanceCreated']!),
              ];
            }
            if (rawMode == 'CREDIT') {
              final double initialPaid = order.initialAmountPaid > 0
                  ? order.initialAmountPaid
                  : (order.amountPaid > 0 && order.repayments.isEmpty && order.balanceDue > 0 ? order.amountPaid : 0.0);
              final double dueAmt = order.balanceDue > 0 ? order.balanceDue : math.max(0.0, displayNetPayable - initialPaid);
              return [
                pw.Divider(height: 10),
                _a4ValueRow('Payment Mode', 'CREDIT', bold: true),
                if (initialPaid > 0) _a4AmountRow('Received', initialPaid),
                _a4AmountRow('Balance Due (Credit)', dueAmt, bold: true),
              ];
            }
            final pmts = _calculateActualPayments(order);
            return [
              if (pmts['received']! > 0) ...[
                pw.Divider(height: 10),
                _a4AmountRow(
                  order.paymentMode.isNotEmpty
                      ? 'Received (${order.paymentMode})'
                      : 'Received',
                  pmts['received']!,
                ),
              ],
              if (pmts['refund']! > 0)
                _a4AmountRow('Refund (CASH)', pmts['refund']!),
              if (pmts['advanceCreated']! > 0.009)
                _a4AmountRow('Added to Advance', pmts['advanceCreated']!),
            ];
          })(),
        ],
      ),
    );
  }

  static String? _resolveOrderSchemeName(SaleOrder order) {
    if (order.schemeName != null && order.schemeName!.trim().isNotEmpty) {
      return order.schemeName!.trim();
    }
    if (order.selectedSchemes.isNotEmpty) {
      final names = order.selectedSchemes
          .map((s) => s.schemeName.trim())
          .where((name) => name.isNotEmpty)
          .toSet()
          .join(', ');
      if (names.isNotEmpty) return names;
    }
    return null;
  }

  static String? _resolveItemSchemeName(SaleOrder order, SaleItem item) {
    if (item.appliedSchemeId != null) {
      for (final s in order.selectedSchemes) {
        if (s.id == item.appliedSchemeId && s.schemeName.trim().isNotEmpty) {
          return s.schemeName.trim();
        }
      }
    }
    for (final s in order.selectedSchemes) {
      if (s.itemId != null && s.itemId == item.itemId && s.schemeName.trim().isNotEmpty) {
        return s.schemeName.trim();
      }
    }
    final orderScheme = _resolveOrderSchemeName(order);
    if (orderScheme != null && orderScheme.isNotEmpty) {
      if (item.isSchemeFree || item.lineDiscount > 0.001 || order.items.length == 1 || item.schemeApplicable) {
        if (item.lineDiscount > 0.001 || item.isSchemeFree || order.schemeDiscount > 0.001) {
          return orderScheme;
        }
      }
    }
    return null;
  }

  static String? _resolveSchemeSavingsSubtitle(SaleOrder order, double savingsAmount) {
    final schemeName = _resolveOrderSchemeName(order);
    double? pct;

    for (final s in order.selectedSchemes) {
      if (s.discountType.toUpperCase() == 'PERCENT' && s.discountValue > 0) {
        pct = s.discountValue;
        break;
      }
      if (s.schemeType.toUpperCase() == 'BUY_X_GET_Y' && (s.minQty + s.freeQty) > 0) {
        pct = (s.freeQty / (s.minQty + s.freeQty)) * 100;
        break;
      }
    }

    if (pct == null || pct <= 0) {
      final gross = _grossItemsSubtotal(order);
      if (gross > 0 && savingsAmount > 0) {
        final calc = (savingsAmount / gross) * 100;
        if (calc >= 0.5 && calc <= 100) {
          pct = calc;
        }
      }
    }

    final bool hasScheme = (schemeName != null && schemeName.isNotEmpty) ||
        order.schemeDiscount > 0.0009 ||
        order.items.any((i) => i.isSchemeFree || (i.appliedSchemeId != null && i.lineDiscount > 0.0009));

    if (!hasScheme && pct == null) return null;

    final pctStr = (pct != null && pct > 0)
        ? (pct % 1 == 0 ? '${pct.toInt()}%' : '${pct.toStringAsFixed(1)}%')
        : null;

    if (pctStr != null && schemeName != null && schemeName.isNotEmpty) {
      return 'Scheme Discount @ $pctStr ($schemeName)';
    } else if (pctStr != null) {
      return 'Scheme Discount @ $pctStr';
    } else if (schemeName != null && schemeName.isNotEmpty) {
      return 'Scheme Discount: $schemeName';
    }
    return null;
  }

  static String _savingLabel(SaleOrder order) {
    if (_couponSavingsAmount(order) > 0.0009) {
      return 'Coupon Discount';
    }
    if (order.schemeDiscount > 0.0009) {
      return 'Scheme Discount';
    }
    return 'Total Savings';
  }

  static bool _isIndiaCountry(String? country) {
    if (country == null || country.trim().isEmpty) {
      return CurrencyService.symbol == '₹' || CurrencyService.code == 'INR';
    }
    final c = country.trim().toLowerCase();
    if (c == 'usa' || c == 'united states' || c == 'kenya' || c == 'uk' || c == 'united kingdom' || c == 'uae') {
      return false;
    }
    if (c == 'india') return true;
    return CurrencyService.symbol == '₹' || CurrencyService.code == 'INR';
  }

  static String _taxIdLabel([String? country]) {
    final c = (country ?? '').trim().toLowerCase();
    if (c == 'usa' || c == 'united states') return 'Tax ID';
    if (c == 'kenya') return 'PIN';
    if (c == 'uk' || c == 'united kingdom') return 'VAT Reg No';
    if (c == 'uae') return 'TRN';
    if (c == 'india' || _isIndiaCountry(country)) return 'GSTIN';
    if (CurrencyService.symbol == '\$') return 'Tax ID';
    if (CurrencyService.code == 'KES') return 'PIN';
    if (CurrencyService.symbol == '£') return 'VAT Reg No';
    if (CurrencyService.code == 'AED') return 'TRN';
    return 'Tax ID';
  }

  static String _businessRegLabel([String? country]) {
    final c = (country ?? '').trim().toLowerCase();
    if (c == 'usa' || c == 'united states') return 'State Tax ID';
    if (c == 'kenya') return 'Business Reg No';
    if (c == 'uk' || c == 'united kingdom') return 'CRN';
    if (c == 'uae') return 'Trade License';
    if (c == 'india' || _isIndiaCountry(country)) return 'PAN';
    if (CurrencyService.symbol == '\$') return 'State Tax ID';
    if (CurrencyService.code == 'KES') return 'Business Reg No';
    if (CurrencyService.symbol == '£') return 'CRN';
    if (CurrencyService.code == 'AED') return 'Trade License';
    return 'State Tax ID';
  }

  static bool _isExchangeOrder(SaleOrder order) {
    final paymentMode = order.paymentMode.trim().toUpperCase();
    return order.returnType == 'EXCHANGE' || paymentMode == 'EXCHANGE';
  }

  static String _receiptTitle(SaleOrder order, bool hasTaxData, [String? customTitle]) {
    if (_isExchangeOrder(order)) {
      return 'EXCHANGE RECEIPT';
    }
    if (order.status == 'CANCELLED') {
      return 'CANCELLED BILL';
    }
    if (_isRefundedOrder(order)) {
      return 'REFUNDED BILL';
    }
    final isDraft = order.status == 'DRAFT' ||
        order.saleNo.trim().toUpperCase().startsWith('DRAFT-');
    if (isDraft) {
      return 'DRAFT / ESTIMATE BILL';
    }
    if (customTitle != null && customTitle.trim().isNotEmpty) {
      return customTitle.trim().toUpperCase();
    }
    return hasTaxData ? 'TAX INVOICE' : 'INVOICE';
  }

  static String _receiptNumberLabel(SaleOrder order) {
    final isDraft = order.status == 'DRAFT' ||
        order.saleNo.trim().toUpperCase().startsWith('DRAFT-');
    if (isDraft) {
      return 'Draft No';
    }
    if (order.hasBillNo) {
      return 'Bill No';
    }
    final sNo = order.saleNo.trim();
    if (sNo.isNotEmpty && !sNo.startsWith('#') && int.tryParse(sNo) == null) {
      return 'Bill No';
    }
    if ((order.exchangeAgainstBillNo ?? '').trim().isNotEmpty) {
      return 'Bill No';
    }
    return 'Order No';
  }

  static List<Map<String, dynamic>> _parseSplitPayments(SaleOrder order) {
    final rawStatus = order.status.trim().toUpperCase();
    final rawMode = order.paymentMode.trim().toUpperCase();
    if (rawMode == 'UNSETTLED' || rawStatus == 'PRINTED' || rawStatus == 'RUNNING' || rawStatus == 'DRAFT') {
      return [];
    }

    final List<Map<String, dynamic>> result = [];
    String ref = (order.paymentReference ?? '').trim();
    if (ref.startsWith('POSPAY:')) {
      ref = ref.substring(7).trim();
    }

    if (ref.startsWith('[') && ref.endsWith(']')) {
      try {
        final List decoded = jsonDecode(ref);
        for (final item in decoded) {
          if (item is Map) {
            final String method = (item['method'] ?? item['mode'] ?? 'CASH').toString().toUpperCase().trim();
            final double amt = double.tryParse((item['amount'] ?? 0).toString()) ?? 0.0;
            if (amt > 0) {
              result.add({'method': method, 'amount': amt});
            }
          }
        }
      } catch (_) {}
    }

    if (result.isEmpty && (order.notes ?? '').contains('Payment:')) {
      try {
        final notesStr = order.notes!;
        final pIdx = notesStr.indexOf('Payment:');
        if (pIdx != -1) {
          final pSub = notesStr.substring(pIdx + 8).split('\n').first;
          final parts = pSub.contains(',') ? pSub.split(',') : pSub.split('|');
          for (final part in parts) {
            final cleanPart = part.trim();
            if (cleanPart.toLowerCase().contains('retail round off') || cleanPart.toLowerCase().contains('round off')) {
              continue;
            }
            final tokens = cleanPart.split(RegExp(r'\s+'));
            if (tokens.length >= 2) {
              final String mode = tokens.first.toUpperCase().trim();
              final double amt = double.tryParse(tokens.last.replaceAll(',', '')) ?? 0.0;
              if (amt > 0 && mode != 'RETAIL') {
                result.add({'method': mode, 'amount': amt});
              }
            }
          }
        }
      } catch (_) {}
    }

    if (order.repayments.isNotEmpty) {
      final double balDue = order.balanceDue;
      final int creditIdx = result.indexWhere((r) => r['method'] == 'CREDIT');
      if (creditIdx != -1 || result.isEmpty) {
        if (creditIdx != -1) {
          result.removeAt(creditIdx);
        }
        for (final rep in order.repayments) {
          final mode = (rep['payment_mode'] ?? rep['paymentMode'] ?? 'CASH').toString().toUpperCase().trim();
          final amt = double.tryParse((rep['amount'] ?? 0).toString()) ?? 0.0;
          if (amt > 0.009) {
            final existIdx = result.indexWhere((r) => r['method'] == mode);
            if (existIdx != -1) {
              result[existIdx]['amount'] = (result[existIdx]['amount'] as double) + amt;
            } else {
              result.add({'method': mode, 'amount': amt});
            }
          }
        }
        if (balDue > 0.009) {
          result.add({'method': 'CREDIT', 'amount': balDue});
        }
      }
    }

    return result;
  }

  static String _displayPaymentMode(SaleOrder order) {
    final rawStatus = order.status.trim().toUpperCase();
    final rawMode = order.paymentMode.trim().toUpperCase();
    if (rawMode == 'UNSETTLED' || rawStatus == 'PRINTED' || rawStatus == 'RUNNING' || (rawStatus == 'DRAFT' && rawMode != 'CREDIT')) {
      return 'UNSETTLED (Awaiting Payment)';
    }
    if (_isExchangeOrder(order)) {
      return 'EXCHANGE';
    }
    final splits = _parseSplitPayments(order);
    if (splits.length > 1) {
      return 'SPLIT PAYMENT (${splits.length} Modes)';
    }
    if (splits.length == 1) {
      final singleMode = splits[0]['method'] as String;
      if (singleMode != 'CREDIT' && rawMode == 'CREDIT') {
        return '$singleMode (REPAID)';
      }
    }
    if (rawMode == 'CREDIT') {
      if (order.balanceDue <= 0.009) {
        return 'CREDIT (FULLY REPAID)';
      } else if (order.repayments.isNotEmpty || order.amountPaid > (order.initialAmountPaid > 0 ? order.initialAmountPaid : 0)) {
        return 'CREDIT (PARTIALLY REPAID)';
      }
    }
    return rawMode;
  }

  static String _exchangeAgainstBillNo(SaleOrder order) {
    return (order.exchangeAgainstBillNo ?? '').trim();
  }

  static bool _isActualOrder(SaleOrder order) {
    // 1. Table order or KOT order is a restaurant order
    if (order.tableId != null) return true;
    if (order.kotIds != null && order.kotIds!.isNotEmpty) return true;

    final type = order.orderType.toUpperCase().trim();
    final source = (order.saleSource ?? '').toUpperCase().trim();

    // 2. Check if explicitly an App or Online or Delivery or Restaurant order
    final isAppOrOnline = type.contains('APP') ||
        type.contains('ONLINE') ||
        type.contains('SWIGGY') ||
        type.contains('ZOMATO') ||
        type.contains('DELIVERY') ||
        type.contains('UBER') ||
        source.contains('APP') ||
        source.contains('ONLINE');

    final isRestaurant = type.contains('DINE') ||
        type.contains('TABLE') ||
        type.contains('ROOM') ||
        type.contains('KOT');

    if (isAppOrOnline || isRestaurant) {
      return true;
    }

    // Otherwise, Retail / Store / Counter / POS sales return false (hide Order No)
    return false;
  }

  static bool _isRestaurantOrder(SaleOrder order) {
    if (order.tableId != null) return true;
    if (order.kotIds != null && order.kotIds!.isNotEmpty) return true;
    final type = order.orderType.toUpperCase().trim();
    return type.contains('DINE') || type.contains('TABLE') || type.contains('ROOM') || type.contains('KOT') || type.contains('RESTAURANT');
  }

  static String _refundStamp(SaleOrder order) {
    if (order.status == 'CANCELLED') {
      return '*** CANCELLED ***';
    }
    if (_isExchangeOrder(order)) {
      return '*** EXCHANGED ***';
    }
    if (_isRefundedOrder(order)) {
      return '*** REFUNDED ***';
    }
    return '';
  }

  static String _refundTimestamp(SaleOrder order) {
    final dt = order.refundPaidAt;
    if (dt == null) return '';
    return formatTzDateTime(dt);
  }

  static bool _isRefundedOrder(SaleOrder order) {
    final refundStatus = _refundStatus(order);
    return refundStatus == 'REFUNDED' ||
        refundStatus == 'PARTIALLY_REFUNDED' ||
        refundStatus == 'PAID' ||
        order.refundAmount > 0 ||
        order.refundPaidAt != null;
  }

  static String _refundStatus(SaleOrder order) {
    return (order.refundStatus ?? '').trim().toUpperCase();
  }

  static double _refundAmountForDisplay(SaleOrder order, [double? fallback]) {
    if (order.refundAmount > 0) {
      return order.refundAmount;
    }
    if (_isRefundedOrder(order) && (fallback ?? 0) > 0) {
      return fallback!;
    }
    if (_isRefundedOrder(order)) {
      return order.netAmount;
    }
    return order.changeAmount > 0 ? order.changeAmount : (fallback ?? 0.0);
  }

  static Map<String, double> _calculateActualPayments(SaleOrder order, [double? fallbackAmountReceived]) {
    final mode = order.paymentMode.trim().toUpperCase();
    double totalReceived = 0.0;
    if (mode == 'CREDIT') {
      totalReceived = order.initialAmountPaid > 0
          ? order.initialAmountPaid
          : (order.repayments.isNotEmpty ? order.amountPaid : 0.0);
    } else {
      totalReceived = fallbackAmountReceived ?? order.amountPaid;
    }

    final ref = (order.paymentReference ?? '').trim();
    if (ref.startsWith('POSPAY:')) {
      try {
        final rawJson = ref.substring(7);
        final dynamic decoded = jsonDecode(rawJson);
        if (decoded is List) {
          double sum = 0;
          for (final entry in decoded) {
            if (entry is Map) {
              final m = (entry['method'] ?? entry['mode'] ?? '').toString().toUpperCase().trim();
              if (m != 'CREDIT' && m != 'DUE') {
                sum += double.tryParse((entry['amount'] ?? 0).toString()) ?? 0.0;
              }
            }
          }
          if (sum > 0 || decoded.isNotEmpty) {
            totalReceived = sum;
          }
        }
      } catch (_) {}
    }

    final netPayable = order.netAmount;
    final refund = order.changeAmount;
    final advanceCreated = math.max(totalReceived - netPayable - refund, 0.0);

    return {
      'received': totalReceived,
      'refund': refund,
      'advanceCreated': advanceCreated,
    };
  }

  static bool _hasTaxData(SaleOrder order) {
    if (order.totalTax > 0.0009 ||
        order.cgstAmount > 0.0009 ||
        order.sgstAmount > 0.0009 ||
        order.igstAmount > 0.0009 ||
        order.chargeTaxTotal > 0.0009) {
      return true;
    }
    return _sourceTaxBreakup(order).any((tax) => tax.taxAmount.abs() > 0.0009) ||
        (order.items.any((item) => item.taxPercent > 0) && _adjustedItemTaxableTotal(order) > 0.0009);
  }

  static double _billRoundOff(SaleOrder order) {
    if (order.roundOffAmount.abs() > 0.0009 && order.roundOffAmount.abs() <= 0.99) {
      return order.roundOffAmount;
    }
    final computedTotal = _displayNetPayable(order);
    final diff = computedTotal - computedTotal.roundToDouble();
    if (diff.abs() > 0.50) {
      return 0.0;
    }
    return double.parse(diff.toStringAsFixed(2));
  }

  static pw.Widget _partyCard({
    required String title,
    required List<String> lines,
  }) {
    final filteredLines = lines
        .map((line) => line.trim())
        .where((line) => line.isNotEmpty)
        .toList();

    return pw.Container(
      padding: const pw.EdgeInsets.all(10),
      decoration: pw.BoxDecoration(
        border: pw.Border.all(color: PdfColors.grey500),
      ),
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          pw.Text(title, style: pw.TextStyle(fontWeight: pw.FontWeight.bold)),
          pw.SizedBox(height: 6),
          ...filteredLines.map(
            (line) => pw.Padding(
              padding: const pw.EdgeInsets.only(bottom: 3),
              child: pw.Text(line, style: const pw.TextStyle(fontSize: 9)),
            ),
          ),
        ],
      ),
    );
  }

  static pw.Widget _thermalItemRow(SaleItem item, SaleOrder order, bool showBrand, {bool showHsn = true, bool showDiscounts = true}) {
    bool isReturned = false;
    bool isExchanged = false;
    if (order.returnedItems != null && order.returnedItems!.isNotEmpty) {
      for (var rit in order.returnedItems!) {
        if (rit['item_id']?.toString() == item.itemId.toString() ||
            rit['item_name']?.toString().toUpperCase() == item.itemName.toUpperCase() ||
            rit['item_code']?.toString() == item.itemCode) {
          if (order.returnType == 'EXCHANGE') {
            isExchanged = true;
          } else {
            isReturned = true;
          }
        }
      }
    }
    final suffix = isReturned ? ' (REFUNDED)' : (isExchanged ? ' (EXCHANGED)' : '');

    final hsnOrCode = item.hsnSacCode.trim().isNotEmpty
        ? item.hsnSacCode.trim()
        : item.itemCode.trim();

    // 1. Group Qty, Unit, and Rate together beautifully
    final qtyUnitRate =
        '${_qty(item.qty)} ${item.unit.trim()} x ${_money(_displayRate(item))}${item.isTaxInclusive ? ' (Incl.)' : ''}';

    double itemDiscount = (item.isSchemeFree || item.isAdvanceFree) ? 0.0 : item.lineDiscount;
    if (itemDiscount <= 0 && !item.isSchemeFree && !item.isAdvanceFree && item.taxPercent > 0.001) {
      final double grossExclusive = item.isTaxInclusive
          ? (item.qty * item.rate) / (1 + item.taxPercent / 100)
          : (item.qty * item.rate);
      final diff = grossExclusive - item.taxableAmount;
      if (diff > 0.01 && item.taxableAmount > 0.001) {
        itemDiscount = diff;
      }
    }

    // 2. Build the secondary detail string separated by pipes (|) for a clean look
    final detailParts = <String>[
      if (showHsn && hsnOrCode.isNotEmpty) 'HSN $hsnOrCode',
      qtyUnitRate,
      if (item.isSchemeFree || item.isAdvanceFree) 'FREE',
      if (item.taxPercent > 0)
        '${_taxPrefix(order, item)}${_taxPrefix(order, item).contains('%') ? '' : ' ${_formatTaxPercent(item.taxPercent)}%'}${item.isTaxInclusive ? ' (Incl.)' : ''}'
            '${item.taxAmount > 0 ? ' = ${_money(item.taxAmount)}' : ''}'
      else
        () {
          final prefix = _taxPrefix(order, item).trim();
          if (prefix.toUpperCase().contains('NIL')) {
            return prefix;
          }
          return '$prefix 0% (NIL)';
        }(),
      if (showDiscounts && itemDiscount > 0.01) 'Disc ${_money(itemDiscount)}',
    ];

    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 3.0),
      // Switching from Table to Column+Row prevents layout crashes on thermal paper
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          // Top Row: Item Name (Expands) and Line Total (Right Aligned)
          pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Expanded(
                child: pw.Text(
                  () {
                    final String rawBrand = (showBrand && item.brand != null && item.brand!.trim().isNotEmpty) ? item.brand!.trim() : '';
                    final String rawName = item.itemName.trim();
                    String cleanItemName = rawName;
                    if (!showBrand && item.brand != null && item.brand!.trim().isNotEmpty) {
                      final b = item.brand!.trim();
                      if (cleanItemName.toLowerCase().startsWith('${b.toLowerCase()} - ')) {
                        cleanItemName = cleanItemName.substring(b.length + 3).trim();
                      } else if (cleanItemName.toLowerCase().startsWith('${b.toLowerCase()}-')) {
                        cleanItemName = cleanItemName.substring(b.length + 1).trim();
                      } else if (cleanItemName.toLowerCase().startsWith(b.toLowerCase()) && cleanItemName.length > b.length) {
                        cleanItemName = cleanItemName.substring(b.length).trim();
                      }
                    }
                    final String baseName = cleanItemName.isNotEmpty ? cleanItemName : (rawName.isNotEmpty ? rawName : (item.itemCode.trim().isNotEmpty ? item.itemCode.trim() : (item.brand?.trim() ?? 'Item')));
                    final bool alreadyHasBrand = rawBrand.isNotEmpty && baseName.toLowerCase().startsWith(rawBrand.toLowerCase());
                    final String displayName = (rawBrand.isNotEmpty && !alreadyHasBrand) ? '$rawBrand - $baseName' : baseName;
                    final bool isFree = item.isSchemeFree || item.isAdvanceFree;
                    return isFree ? '$displayName (FREE)$suffix' : '$displayName$suffix';
                  }(),
                  style: pw.TextStyle(
                    fontWeight: pw.FontWeight.bold,
                    fontSize: 8.7,
                    color: _thermalPrimary,
                  ),
                  softWrap: true,
                ),
              ),
              pw.SizedBox(width: 8),
              pw.Text(
                _money(_displayItemLineTotal(item)),
                style: pw.TextStyle(
                  fontWeight: pw.FontWeight.bold,
                  fontSize: 8.7,
                  color: _thermalPrimary,
                ),
              ),
            ],
          ),

          pw.SizedBox(height: 1.5), // Tiny gap between name and details

          ...(() {
            final itemScheme = _resolveItemSchemeName(order, item);
            if (itemScheme != null && itemScheme.isNotEmpty) {
              return [
                pw.Padding(
                  padding: const pw.EdgeInsets.only(top: 0.5, bottom: 1.5),
                  child: pw.Text(
                    'Scheme: $itemScheme',
                    style: pw.TextStyle(
                      fontSize: 6.8,
                      fontStyle: pw.FontStyle.italic,
                      fontWeight: pw.FontWeight.normal,
                      color: PdfColors.grey700,
                    ),
                  ),
                ),
              ];
            }
            return <pw.Widget>[];
          })(),

          // Bottom Row: The details (HSN, Qty + Unit + Rate, Taxes, etc.)
          pw.Text(
            detailParts
                .join('  |  '), // Pipes make it easy to read on narrow paper
            style: pw.TextStyle(
              fontSize: 7.8,
              color: _thermalSecondary,
            ),
            softWrap: true,
          ),
          if (item.modifierDetails != null && item.modifierDetails!.isNotEmpty)
            pw.Padding(
              padding: const pw.EdgeInsets.only(top: 1.5),
              child: pw.Text(
                '* Mods: ${item.modifierDetails!.join(", ")}',
                style: pw.TextStyle(
                  fontSize: 7.5,
                  fontWeight: pw.FontWeight.bold,
                  color: PdfColors.blue800,
                ),
              ),
            ),
          if (item.itemRemark != null && item.itemRemark!.trim().isNotEmpty)
            pw.Padding(
              padding: const pw.EdgeInsets.only(top: 1),
              child: pw.Text(
                '* Note: ${item.itemRemark!.trim()}',
                style: pw.TextStyle(
                  fontSize: 7.2,
                  fontStyle: pw.FontStyle.italic,
                  color: PdfColors.grey700,
                ),
              ),
            ),
        ],
      ),
    );
  }

  static pw.Widget _thermalHeaderCell(
    String label, {
    pw.TextAlign align = pw.TextAlign.center,
    pw.TextStyle? style,
  }) {
    return pw.Padding(
      padding: const pw.EdgeInsets.only(bottom: 2),
      child: pw.Text(
        label,
        textAlign: align,
        style: style,
      ),
    );
  }

  static pw.Widget _thermalMetaRow(
    String leftLabel,
    String leftValue,
    String rightLabel,
    String rightValue,
  ) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 1),
      child: pw.Row(
        children: [
          pw.Expanded(
            child: pw.Text(
              '$leftLabel: $leftValue',
              style: pw.TextStyle(
                  fontSize: 8.1, color: _thermalSecondary),
              softWrap: true,
            ),
          ),
          if (rightLabel.isNotEmpty)
            pw.SizedBox(
              width: 92,
              child: pw.Text(
                '$rightLabel: $rightValue',
                textAlign: pw.TextAlign.right,
                style: pw.TextStyle(
                    fontSize: 8.1, color: _thermalSecondary),
                softWrap: true,
              ),
            ),
        ],
      ),
    );
  }

  static pw.Widget _thermalAmountRow(String label, double value,
      {bool bold = false}) {
    final style = pw.TextStyle(
      fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
      fontSize: bold ? 9.4 : 8.5,
      color: bold ? _thermalPrimary : _thermalSecondary,
    );
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 1),
      child: pw.Row(
        children: [
          pw.Expanded(
            child: pw.Text(
              label,
              style: style,
              maxLines: 1,
            ),
          ),
          pw.SizedBox(
            width: 86,
            child: pw.Text(
              _money(value),
              style: style,
              textAlign: pw.TextAlign.right,
            ),
          ),
        ],
      ),
    );
  }

  static pw.Widget _thermalValueRow(String label, String value,
      {bool bold = false}) {
    final style = pw.TextStyle(
      fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
      fontSize: bold ? 9.4 : 8.5,
      color: bold ? _thermalPrimary : _thermalSecondary,
    );
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 1),
      child: pw.Row(
        children: [
          pw.Expanded(
            child: pw.Text(
              label,
              style: style,
              maxLines: 1,
            ),
          ),
          pw.SizedBox(
            width: 86,
            child: pw.Text(
              value,
              style: style,
              textAlign: pw.TextAlign.right,
            ),
          ),
        ],
      ),
    );
  }

  static pw.Widget _thermalTaxSummaryRow(
      String label, double taxable, double tax) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 1),
      child: pw.Table(
        columnWidths: const {
          0: pw.FlexColumnWidth(4),
          1: pw.FlexColumnWidth(3),
          2: pw.FlexColumnWidth(3),
        },
        children: [
          pw.TableRow(
            children: [
              pw.Text(
                label,
                style: pw.TextStyle(
                  fontSize: 7.8,
                  color: _thermalSecondary,
                ),
              ),
              pw.Text(
                _money(taxable),
                textAlign: pw.TextAlign.right,
                style: pw.TextStyle(
                  fontSize: 7.8,
                  color: _thermalSecondary,
                ),
              ),
              pw.Text(
                _money(tax),
                textAlign: pw.TextAlign.right,
                style: pw.TextStyle(
                  fontSize: 7.8,
                  color: _thermalSecondary,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  static pw.Widget _a4MetaRow(String label, String value) {
    return pw.Padding(
      padding: const pw.EdgeInsets.only(bottom: 4),
      child: pw.Row(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          pw.SizedBox(
            width: 64,
            child: pw.Text(
              label,
              style:
                  pw.TextStyle(fontSize: 8.5, fontWeight: pw.FontWeight.bold),
            ),
          ),
          pw.Expanded(
            child: pw.Text(
              value,
              style: const pw.TextStyle(fontSize: 8.5),
              textAlign: pw.TextAlign.right,
            ),
          ),
        ],
      ),
    );
  }

  static pw.Widget _a4AmountRow(String label, double value,
      {bool bold = false}) {
    final style = pw.TextStyle(
      fontSize: 9,
      fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
    );
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 2),
      child: pw.Row(
        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
        children: [
          pw.Text(label, style: style),
          pw.Text(_money(value), style: style),
        ],
      ),
    );
  }

  static pw.Widget _a4ValueRow(String label, String value,
      {bool bold = false}) {
    final style = pw.TextStyle(
      fontSize: 9,
      fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
    );
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 2),
      child: pw.Row(
        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
        children: [
          pw.Text(label, style: style),
          pw.Text(value, style: style),
        ],
      ),
    );
  }

  static pw.Widget _dashedDivider() {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 5),
      child: pw.Divider(
        height: 0,
        thickness: 0.7,
        borderStyle: pw.BorderStyle.dashed,
        color: _thermalDivider,
      ),
    );
  }

  static String _sellerAddress(_InvoiceContext data) {
    final property = data.property;
    if (property == null) return '';
    return [
      property.address,
      property.city,
      property.pinCode,
    ].where((part) => part.trim().isNotEmpty).join(', ');
  }

  static bool _currentShowCurrency = false;

  static String _money(double value, [bool? showCurrency]) {
    final useCurrency = showCurrency ?? _currentShowCurrency;
    if (useCurrency) return formatMoney(value);
    return NumberFormat.decimalPatternDigits(
      locale: CurrencyService.code == 'INR' ? 'en_IN' : 'en_US',
      decimalDigits: CurrencyService.decimals,
    ).format(value);
  }

  static String formatMoney(num value) => _isFallbackFont
      ? CurrencyService.formatWithSymbol(value, CurrencyService.code)
      : CurrencyService.format(value);

  static String _qty(double value) =>
      value % 1 == 0 ? value.toStringAsFixed(0) : value.toStringAsFixed(2);

  static String _formatTaxPercent(double value) {
    return value % 1 == 0 ? value.toStringAsFixed(0) : value.toStringAsFixed(2);
  }

  static double _itemGrossValueWithTax(SaleItem item) {
    final baseRate = (item.originalRate != null && item.originalRate! > 0)
        ? item.originalRate!
        : ((item.referenceRate > 0) ? item.referenceRate : item.rate);
    final baseAmount = baseRate * item.qty;
    final isInclusive = item.isTaxInclusive || item.taxType.trim().toUpperCase().contains('INCLUSIVE');
    if (isInclusive) {
      if (baseAmount > 0.0009) return baseAmount;
      if (item.lineTotal > 0.0009) return item.lineTotal;
      return item.taxableAmount > 0.0009 ? item.taxableAmount : 0.0;
    } else {
      if (item.taxPercent > 0) {
        return baseAmount > 0.0009 ? (baseAmount * (1.0 + item.taxPercent / 100.0)) : item.lineTotal;
      }
      if (baseAmount > 0.0009) return baseAmount;
      return item.lineTotal > 0.0009 ? item.lineTotal : item.taxableAmount;
    }
  }

  static double _subscriptionAdjustmentAmount(SaleOrder order) {
    return order.items.fold<double>(
      0,
      (sum, item) => item.isAdvanceFree ? sum + _itemGrossValueWithTax(item) : sum,
    );
  }

  static double _appSubscriptionDiscountAmount(SaleOrder order) {
    return order.items.fold<double>(
      0,
      (sum, item) => item.isAdvanceFree ? sum + (_displayRate(item) * item.qty) : sum,
    );
  }

  static double _appSubscriptionTaxAdjustmentAmount(SaleOrder order) {
    return order.items.fold<double>(
      0,
      (sum, item) {
        if (!item.isAdvanceFree) return sum;
        final isInclusive = item.isTaxInclusive ||
            item.taxType.trim().toUpperCase().contains('INCLUSIVE') ||
            order.billingTaxMode.trim().toUpperCase().contains('INCLUSIVE') ||
            (order.items.isNotEmpty && order.items.every((i) => i.isTaxInclusive));
        if (isInclusive) {
          return sum;
        }
        return sum + ((_displayRate(item) * item.qty) * item.taxPercent / 100);
      },
    );
  }

  static double _groupTaxableTotal(List<TaxBreakdown> taxes) {
    double sum = 0;
    for (final tax in taxes) {
      final code = tax.code.toUpperCase();
      // Skip secondary component lines that share the primary taxable base (e.g. SGST/UTGST in CGST+SGST, CITY_TAX/COUNTY_TAX in multi-tier sales tax)
      if (code == 'SGST' || code == 'UTGST' || code == 'CITY_TAX' || code == 'COUNTY_TAX') {
        continue;
      }
      sum += tax.taxableAmount;
    }
    if (sum <= 0.0009 && taxes.isNotEmpty) {
      return taxes.first.taxableAmount;
    }
    return sum;
  }

  static double _adjustedItemTaxableTotal(SaleOrder order) {
    // 1. Calculate taxable total strictly from items with tax (> 0)
    double taxableItemsSum = 0.0;
    for (final item in order.items) {
      if (item.taxPercent > 0 || item.taxAmount > 0 || item.taxBreakup.isNotEmpty || item.taxGroup != null) {
        taxableItemsSum += _displayItemTaxableAmount(order, item);
      }
    }
    if (taxableItemsSum > 0.0009) {
      return taxableItemsSum;
    }
    // 2. Fallback to grouped tax breakup
    final grouped = _groupedTaxBreakup(order);
    if (grouped.isNotEmpty) {
      final groupedTotal = _groupTaxableTotal(grouped);
      if (groupedTotal > 0.0009) return groupedTotal;
    }
    // 3. Fallback: if order.taxableAmount included non-taxable items, subtract them
    final nonTaxableSum = order.items
        .where((item) => item.taxPercent <= 0 && item.taxAmount <= 0)
        .fold<double>(0, (sum, item) => sum + (item.rate > 0 ? (item.qty * item.rate) : (item.qty * _displayRate(item))));
    final hasSubscriptionItems = order.items.any((item) => item.isAdvanceFree);
    if (order.taxableAmount > 0.0009 && !hasSubscriptionItems) {
      if (nonTaxableSum > 0.0009 && order.taxableAmount >= nonTaxableSum) {
        return (order.taxableAmount - nonTaxableSum).clamp(0.0, double.infinity);
      }
      return order.taxableAmount;
    }
    return 0.0;
  }

  static List<TaxBreakdown> _adjustedItemGroupedTaxes(SaleOrder order, List<TaxBreakdown> original) {
    return original;
  }

  static double _couponSavingsAmount(SaleOrder order) {
    if (order.couponDiscountAmount > 0.0009) {
      return order.couponDiscountAmount;
    }

    final gatewayDetails = order.paymentGatewayDetails;
    if (gatewayDetails != null) {
      final gatewayCoupon = double.tryParse(
            gatewayDetails['coupon_discount_amount']?.toString() ?? '0',
          ) ??
          0.0;
      if (gatewayCoupon > 0.0009) {
        return gatewayCoupon;
      }
    }

    final chargeCoupon = order.charges.fold<double>(0, (sum, charge) {
      final code = charge.code.trim().toUpperCase();
      final name = charge.name.trim().toUpperCase();
      if (code == 'COUPON_DISCOUNT' || name.contains('COUPON DISCOUNT')) {
        return sum + charge.amount.abs();
      }
      return sum;
    });
    if (chargeCoupon > 0.0009) {
      return chargeCoupon;
    }

    return 0.0;
  }

  static double _displaySavingsAmount(SaleOrder order) {
    final coupon = _couponSavingsAmount(order);
    if (coupon > 0.0009) {
      return coupon;
    }
    final hasSubscriptionItems = order.items.any((item) => item.isAdvanceFree) ||
        order.paymentMode.trim().toUpperCase() == 'SUBSCRIPTION';
    if (hasSubscriptionItems) {
      final lineDiscount = order.items.fold<double>(
        0,
        (sum, item) => item.isAdvanceFree ? sum : sum + item.lineDiscount,
      );
      return lineDiscount > 0.0009 ? lineDiscount : 0.0;
    }
    if (order.schemeDiscount > 0.0009) {
      return order.schemeDiscount;
    }
    final lineDiscount = order.items.fold<double>(
      0,
      (sum, item) => sum + item.lineDiscount,
    );
    if (lineDiscount > 0.0009) {
      return lineDiscount;
    }
    final subAdj = _subscriptionAdjustmentAmount(order);
    final realManualDiscount = (order.manualDiscountAmount - subAdj).clamp(0.0, double.infinity);
    if (realManualDiscount > 0.0009) {
      return realManualDiscount;
    }
    return 0.0;
  }

  static bool _showSubscriptionAdjustmentRow(SaleOrder order, double subscriptionAdjustment) {
    return order.paymentMode.trim().toUpperCase() == 'SUBSCRIPTION' && subscriptionAdjustment > 0.0009;
  }

  static double _itemTaxableTotal(SaleOrder order) {
    return order.items.fold<double>(
      0,
      (sum, item) => sum + _displayItemTaxableAmount(order, item),
    );
  }

  static List<TaxBreakdown> _groupedChargeTaxBreakup(SaleOrder order) {
    final billingMode = order.billingTaxMode.trim().toUpperCase();
    final grouped = <String, TaxBreakdown>{};

    void addTax(TaxBreakdown tax) {
      PosBillingEngine.accumulateTax(grouped, tax);
    }

    for (final charge in order.charges) {
      final taxableAmount = charge.amount.abs();
      final taxAmount = taxableAmount * charge.taxPercent / 100.0;
      if (taxableAmount <= 0 || taxAmount <= 0) continue;

      if (charge.taxBreakup.isNotEmpty) {
        for (final tax in charge.taxBreakup) {
          addTax(tax);
        }
        continue;
      }

      if (charge.taxGroup != null && charge.taxGroup!.components.isNotEmpty) {
        for (final comp in charge.taxGroup!.components) {
          final compAmount = taxableAmount * comp.rate / 100;
          final rawCompName = comp.componentName.trim();
          final compName = _cleanTaxComponentName(rawCompName, fallback: comp.componentCode.isNotEmpty ? comp.componentCode : 'TAX');
          addTax(
            TaxBreakdown(
              code: comp.componentCode.isNotEmpty ? comp.componentCode : 'TAX',
              label: '$compName (${_formatTaxPercent(comp.rate)}%)',
              taxType: comp.componentCode,
              rate: comp.rate,
              taxableAmount: taxableAmount,
              taxAmount: compAmount,
            ),
          );
        }
        continue;
      }

      final normalizedType = charge.taxType.trim().toUpperCase();

      if (normalizedType.contains('USA') ||
          normalizedType.contains('US_') ||
          normalizedType.contains('SALES') ||
          normalizedType == 'COMPOSITE' ||
          billingMode == 'US_SALES_TAX' ||
          billingMode == 'SALES_TAX') {
        final stateRate = charge.taxPercent > 1.0 ? double.parse((charge.taxPercent - 1.0).toStringAsFixed(2)) : charge.taxPercent;
        final cityRate = charge.taxPercent > 1.0 ? 1.0 : 0.0;

        addTax(
          TaxBreakdown(
            code: 'STATE_TAX',
            label: 'STATE SALES TAX (${_formatTaxPercent(stateRate)}%)',
            taxType: 'STATE_TAX',
            rate: stateRate,
            taxableAmount: taxableAmount,
            taxAmount: taxableAmount * stateRate / 100,
          ),
        );
        if (cityRate > 0) {
          addTax(
            TaxBreakdown(
              code: 'CITY_TAX',
              label: 'CITY TAX (${_formatTaxPercent(cityRate)}%)',
              taxType: 'CITY_TAX',
              rate: cityRate,
              taxableAmount: taxableAmount,
              taxAmount: taxableAmount * cityRate / 100,
            ),
          );
        }
        continue;
      }

      if (_isIgstMode(billingMode) || normalizedType == 'IGST') {
        addTax(
          TaxBreakdown(
            code: 'IGST',
            label: 'IGST ${_formatTaxPercent(charge.taxPercent)}%',
            taxType: 'GST',
            rate: charge.taxPercent,
            taxableAmount: taxableAmount,
            taxAmount: taxAmount,
          ),
        );
        continue;
      }

      if (billingMode == 'VAT' || normalizedType == 'VAT') {
        addTax(
          TaxBreakdown(
            code: 'VAT',
            label: 'VAT ${_formatTaxPercent(charge.taxPercent)}%',
            taxType: 'VAT',
            rate: charge.taxPercent,
            taxableAmount: taxableAmount,
            taxAmount: taxAmount,
          ),
        );
        continue;
      }

      if (normalizedType == 'CESS') {
        addTax(
          TaxBreakdown(
            code: 'CESS',
            label: 'CESS ${_formatTaxPercent(charge.taxPercent)}%',
            taxType: 'CESS',
            rate: charge.taxPercent,
            taxableAmount: taxableAmount,
            taxAmount: taxAmount,
          ),
        );
        continue;
      }

      if (normalizedType != 'GST' && normalizedType != 'CGST_SGST' && billingMode != 'CGST_SGST') {
        addTax(
          TaxBreakdown(
            code: normalizedType.isNotEmpty ? normalizedType : 'TAX',
            label: '${normalizedType.isNotEmpty ? normalizedType : "Tax"} (${_formatTaxPercent(charge.taxPercent)}%)',
            taxType: normalizedType.isNotEmpty ? normalizedType : 'TAX',
            rate: charge.taxPercent,
            taxableAmount: taxableAmount,
            taxAmount: taxAmount,
          ),
        );
        continue;
      }

      final halfRate = charge.taxPercent / 2;
      final halfTaxAmount = taxAmount / 2;
      addTax(
        TaxBreakdown(
          code: 'CGST',
          label: 'CGST ${_formatTaxPercent(halfRate)}%',
          taxType: 'GST',
          rate: halfRate,
          taxableAmount: taxableAmount,
          taxAmount: halfTaxAmount,
        ),
      );
      addTax(
        TaxBreakdown(
          code: 'SGST',
          label: 'SGST/UTGST ${_formatTaxPercent(halfRate)}%',
          taxType: 'GST',
          rate: halfRate,
          taxableAmount: taxableAmount,
          taxAmount: halfTaxAmount,
        ),
      );
    }
    return grouped.values.toList();
  }


  static double _displayItemTaxableAmount(SaleOrder order, SaleItem item) {
    if (item.taxPercent <= 0 && item.taxAmount <= 0) {
      return 0.0;
    }
    if (item.taxableAmount > 0.0009) {
      return item.taxableAmount;
    }
    final taxable = _taxableAmountForItem(item);
    final isFree = item.isSchemeFree || item.isAdvanceFree;
    if (isFree || item.lineDiscount > 0.0009 || taxable <= 0.0009) {
      return taxable;
    }
    final totalLineDiscount = order.items.fold<double>(0, (sum, i) => sum + i.lineDiscount);
    if (totalLineDiscount > 0.0009) {
      return taxable;
    }
    final totalOrderDiscount = order.manualDiscountAmount + order.schemeDiscount + order.totalDiscount;
    if (totalOrderDiscount > 0.0009) {
      final grossItemTotal = order.items.where((i) => !(i.isSchemeFree || i.isAdvanceFree)).fold<double>(
        0,
        (sum, entry) => sum + entry.amount,
      );
      if (grossItemTotal > 0.0009) {
        final discountShare = math.min(taxable, (item.amount / grossItemTotal) * totalOrderDiscount);
        return math.max(0, taxable - discountShare);
      }
    }
    if (order.couponDiscountAmount > 0.0009) {
      final grossItemTotal = order.items.where((i) => !(i.isSchemeFree || i.isAdvanceFree)).fold<double>(
        0,
        (sum, entry) => sum + entry.amount,
      );
      if (grossItemTotal > 0.0009) {
        final couponShare = math.min(taxable, (item.amount / grossItemTotal) * order.couponDiscountAmount);
        return math.max(0, taxable - couponShare);
      }
    }
    return taxable;
  }

  static double _displayNetPayable(
    SaleOrder order, {
    double? itemTaxableTotal,
    double? chargeTaxTotal,
    double? summaryTaxTotal,
    double? subscriptionAdjustment,
  }) {
    if (order.netAmount.abs() <= 0.0009 &&
        (order.items.isNotEmpty ||
            order.manualDiscountAmount > 0 ||
            order.totalDiscount > 0 ||
            order.schemeDiscount > 0)) {
      return 0.0;
    }
    if (order.netAmount > 0.0009) {
      return order.netAmount;
    }
    final itemBase = itemTaxableTotal ?? _itemTaxableTotal(order);
    final chargeBase = order.chargeTotal;
    final chargeTax = chargeTaxTotal ?? _groupTaxTotal(_groupedChargeTaxBreakup(order));
    final bool isIndia = CountryTaxHelper.isIndiaCountry(order.billingCountry);
    final summaryTax = summaryTaxTotal ?? (isIndia
        ? (_taxAmountFromBreakup(_groupedTaxBreakup(order), 'CGST') +
            _taxAmountFromBreakup(_groupedTaxBreakup(order), 'SGST') +
            _taxAmountFromBreakup(_groupedTaxBreakup(order), 'IGST') +
            _taxAmountFromBreakup(_groupedChargeTaxBreakup(order), 'CGST') +
            _taxAmountFromBreakup(_groupedChargeTaxBreakup(order), 'SGST') +
            _taxAmountFromBreakup(_groupedChargeTaxBreakup(order), 'IGST'))
        : (_groupTaxTotal(_groupedTaxBreakup(order)) +
            _groupTaxTotal(_groupedChargeTaxBreakup(order))));
    final subscription = subscriptionAdjustment ?? _subscriptionAdjustmentAmount(order);
    return math.max(0, itemBase + chargeBase + chargeTax + summaryTax - subscription);
  }

  static double _groupTaxTotal(List<TaxBreakdown> taxes) {
    return taxes.fold<double>(0, (sum, tax) => sum + tax.taxAmount);
  }

  static List<TaxBreakdown> _sourceTaxBreakup(SaleOrder order) {
    final hasSubscriptionItems = order.items.any((item) => item.isAdvanceFree);
    if (order.taxBreakup.isNotEmpty && !hasSubscriptionItems) {
      return order.taxBreakup;
    }
    return order.items
        .expand((item) => _itemTaxBreakup(order, item))
        .toList(growable: false);
  }

  static List<TaxBreakdown> _groupedTaxBreakup(SaleOrder order) {
    final grouped = <String, TaxBreakdown>{};
    for (final item in order.items) {
      for (final tax in _itemTaxBreakup(order, item)) {
        PosBillingEngine.accumulateTax(grouped, tax);
      }
    }
    return grouped.values.toList();
  }

  static List<TaxBreakdown> _itemTaxBreakup(SaleOrder order, SaleItem item) {
    final taxPercent = item.taxPercent;
    if (taxPercent <= 0) return const <TaxBreakdown>[];

    final double taxableAmount;
    final double taxAmount;
    final isTaxInclusive = item.isTaxInclusive ||
        item.taxType.trim().toUpperCase().contains('INCLUSIVE') ||
        order.billingTaxMode.trim().toUpperCase().contains('INCLUSIVE') ||
        (order.items.isNotEmpty && order.items.every((i) => i.isTaxInclusive));
    if (item.isAdvanceFree) {
      final gross = item.referenceRate > 0
          ? item.referenceRate * item.qty
          : (item.taxableAmount > 0 ? (item.taxableAmount + item.taxAmount) : item.amount);
      if (isTaxInclusive && taxPercent > 0) {
        taxableAmount = gross / (1 + taxPercent / 100);
        taxAmount = gross - taxableAmount;
      } else {
        taxableAmount = gross;
        taxAmount = taxableAmount * taxPercent / 100;
      }
    } else {
      taxableAmount = _displayItemTaxableAmount(order, item);
      taxAmount = taxableAmount * taxPercent / 100;
    }
    if (taxableAmount <= 0) return const <TaxBreakdown>[];

    final bool isIndia = CountryTaxHelper.isIndiaCountry(order.billingCountry);
    final billingMode = order.billingTaxMode.trim().toUpperCase();
    final bool isIgst = _isIgstMode(billingMode);

    // Inter-State supply: If IGST mode is selected, all GST-taxable items MUST be taxed as IGST at full rate
    if (isIgst) {
      return [
        TaxBreakdown(
          code: 'IGST',
          label: 'IGST (${_formatTaxPercent(taxPercent)}%)',
          taxType: 'GST',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }

    if (item.taxGroup != null && item.taxGroup!.components.isNotEmpty) {
      final list = <TaxBreakdown>[];
      for (final comp in item.taxGroup!.components) {
        final compAmount = taxableAmount * comp.rate / 100;
        final rawCompName = comp.componentName.trim();
        final compName = _cleanTaxComponentName(rawCompName, fallback: isIndia ? 'GST' : 'Sales Tax');
        list.add(
          TaxBreakdown(
            code: comp.componentCode.isNotEmpty ? comp.componentCode : 'TAX',
            label: '$compName (${_formatTaxPercent(comp.rate)}%)',
            taxType: comp.componentCode,
            rate: comp.rate,
            taxableAmount: taxableAmount,
            taxAmount: compAmount,
          ),
        );
      }
      return list;
    }

    if (item.taxBreakup.isNotEmpty) {
      final hasRawTaxGroup = item.taxBreakup.any((t) =>
          t.code.toUpperCase().contains('TAX_GROUP') ||
          t.label.toUpperCase().contains('TAX_GROUP'));
      if (!hasRawTaxGroup) {
        return item.taxBreakup.map((t) {
          final cleanedLabel = t.label
              .replaceAll(RegExp(r'\s*\(\s*\d+(\.\d+)?%\s*\)\s*\(\s*\d+(\.\d+)?%\s*\)', caseSensitive: false), ' (${_formatTaxPercent(t.rate)}%)')
              .trim();
          if (cleanedLabel != t.label) {
            return TaxBreakdown(
              code: t.code,
              label: cleanedLabel,
              taxType: t.taxType,
              rate: t.rate,
              taxableAmount: t.taxableAmount,
              taxAmount: t.taxAmount,
            );
          }
          return t;
        }).toList();
      }
    }

    final normalizedType = item.taxType.trim().toUpperCase();

    if (normalizedType == 'US_SALES_TAX' ||
        normalizedType == 'COMPOSITE' ||
        normalizedType == 'SALES_TAX') {
      final stateRate = taxPercent > 1.0 ? double.parse((taxPercent - 1.0).toStringAsFixed(2)) : taxPercent;
      final cityRate = taxPercent > 1.0 ? 1.0 : 0.0;

      return [
        TaxBreakdown(
          code: 'STATE_TAX',
          label: 'STATE SALES TAX (${_formatTaxPercent(stateRate)}%)',
          taxType: 'STATE_TAX',
          rate: stateRate,
          taxableAmount: taxableAmount,
          taxAmount: taxableAmount * stateRate / 100,
        ),
        if (cityRate > 0)
          TaxBreakdown(
            code: 'CITY_TAX',
            label: 'CITY TAX (${_formatTaxPercent(cityRate)}%)',
            taxType: 'CITY_TAX',
            rate: cityRate,
            taxableAmount: taxableAmount,
            taxAmount: taxableAmount * cityRate / 100,
          ),
      ];
    }
    if (normalizedType == 'VAT') {
      return [
        TaxBreakdown(
          code: 'VAT',
          label: 'VAT ${_formatTaxPercent(taxPercent)}%',
          taxType: 'VAT',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }
    if (normalizedType == 'CESS') {
      return [
        TaxBreakdown(
          code: 'CESS',
          label: 'CESS ${_formatTaxPercent(taxPercent)}%',
          taxType: 'CESS',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }
    if (normalizedType == 'GST' || normalizedType == 'CGST_SGST' || (isIndia && (billingMode == 'CGST_SGST' || billingMode.isEmpty))) {
      final halfRate = taxPercent / 2;
      final halfAmount = taxAmount / 2;
      return [
        TaxBreakdown(
          code: 'CGST',
          label: 'CGST ${_formatTaxPercent(halfRate)}%',
          taxType: 'GST',
          rate: halfRate,
          taxableAmount: taxableAmount,
          taxAmount: halfAmount,
        ),
        TaxBreakdown(
          code: 'SGST',
          label: 'SGST/UTGST ${_formatTaxPercent(halfRate)}%',
          taxType: 'GST',
          rate: halfRate,
          taxableAmount: taxableAmount,
          taxAmount: halfAmount,
        ),
      ];
    }
    if (normalizedType == 'IGST') {
      return [
        TaxBreakdown(
          code: 'IGST',
          label: 'IGST ${_formatTaxPercent(taxPercent)}%',
          taxType: 'GST',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }
    if (normalizedType == 'OTHER' || normalizedType == 'CUSTOM') {
      return [
        TaxBreakdown(
          code: 'CUSTOM',
          label: 'Custom Tax ${_formatTaxPercent(taxPercent)}%',
          taxType: 'CUSTOM',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }
    if (_isIgstMode(billingMode)) {
      return [
        TaxBreakdown(
          code: 'IGST',
          label: 'IGST ${_formatTaxPercent(taxPercent)}%',
          taxType: 'GST',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }

    if (billingMode == 'VAT') {
      return [
        TaxBreakdown(
          code: 'VAT',
          label: 'VAT ${_formatTaxPercent(taxPercent)}%',
          taxType: 'VAT',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }

    if (!isIndia) {
      final tName = CountryTaxHelper.taxName(order.billingCountry, billingMode);
      return [
        TaxBreakdown(
          code: 'SALES_TAX',
          label: '$tName ${_formatTaxPercent(taxPercent)}%',
          taxType: 'SALES_TAX',
          rate: taxPercent,
          taxableAmount: taxableAmount,
          taxAmount: taxAmount,
        ),
      ];
    }

    final halfRate = taxPercent / 2;
    final halfAmount = taxAmount / 2;
    return [
      TaxBreakdown(
        code: 'CGST',
        label: 'CGST ${_formatTaxPercent(halfRate)}%',
        taxType: 'GST',
        rate: halfRate,
        taxableAmount: taxableAmount,
        taxAmount: halfAmount,
      ),
      TaxBreakdown(
        code: 'SGST',
        label: 'SGST/UTGST ${_formatTaxPercent(halfRate)}%',
        taxType: 'GST',
        rate: halfRate,
        taxableAmount: taxableAmount,
        taxAmount: halfAmount,
      ),
    ];
  }

  static String _cleanTaxComponentName(String raw, {String fallback = 'TAX'}) {
    if (raw.trim().isEmpty) return fallback;
    final cleaned = raw
        .replaceAll(RegExp(r'\s*\(\s*\d+(\.\d+)?%\s*\)', caseSensitive: false), '')
        .replaceAll(RegExp(r'\s*\b\d+(\.\d+)?%\s*$', caseSensitive: false), '')
        .trim();
    if (cleaned.isEmpty ||
        cleaned.toUpperCase().contains('TAX_GROUP') ||
        cleaned.toUpperCase().contains('TAX_DEFAULT') ||
        cleaned.toUpperCase() == 'DEFAULT') {
      return fallback;
    }
    return cleaned;
  }

  static String _taxPrefix(SaleOrder order, SaleItem item) {
    final bool isIndia = CountryTaxHelper.isIndiaCountry(order.billingCountry);
    if (item.taxGroup != null) {
      final name = item.taxGroup!.groupName.trim();
      if (name.isNotEmpty &&
          !name.toUpperCase().contains('TAX_GROUP') &&
          !name.toUpperCase().contains('TAX_DEFAULT') &&
          name.toUpperCase() != 'DEFAULT') {
        // Remove duplicate trailing rate/percentage so "GST 5%" doesn't become "GST 5% 5%"
        final cleaned = name
            .replaceAll(RegExp(r'\s*\(\s*NILL?\s*\)\s*', caseSensitive: false), '')
            .replaceAll(RegExp(r'\s*\(\s*\d+(\.\d+)?%\s*\)\s*$', caseSensitive: false), '')
            .replaceAll(RegExp(r'\s*\b\d+(\.\d+)?%\s*$', caseSensitive: false), '')
            .replaceAll(RegExp(r'\s*\bNILL?\b\s*', caseSensitive: false), '')
            .replaceAll(RegExp(r'[_]+'), ' ')
            .trim();
        final cleanWord = cleaned.replaceAll(RegExp(r'\s+\d+(\.\d+)?\s*$', caseSensitive: false), '').trim();
        if (cleanWord.isNotEmpty) {
          return cleanWord;
        }
        if (cleaned.isNotEmpty) {
          return cleaned;
        }
      }

      final code = (item.taxGroup!.groupCode ?? '').trim();
      if (code.isNotEmpty &&
          !code.toUpperCase().contains('TAX_GROUP') &&
          !code.toUpperCase().contains('TAX_DEFAULT') &&
          code.toUpperCase() != 'DEFAULT') {
        final codeCleaned = code
            .replaceAll(RegExp(r'[_0-9\.]+$'), '')
            .replaceAll(RegExp(r'[_]+'), ' ')
            .trim();
        if (codeCleaned.isNotEmpty) {
          return codeCleaned;
        }
      }
    }
    final normType = item.taxType.trim().toUpperCase();
    if (normType == 'GST' ||
        normType == 'CGST_SGST' ||
        normType == 'IGST' ||
        normType == 'GST_INCLUSIVE' ||
        normType.startsWith('GST')) {
      return 'GST';
    }
    if (normType == 'US_SALES_TAX' ||
        normType == 'COMPOSITE' ||
        normType == 'SALES_TAX' ||
        normType.contains('SALES')) {
      return 'Sales Tax';
    }
    if (normType == 'VAT' ||
        normType == 'VAT_ONLY' ||
        normType == 'VAT_CTL' ||
        normType.startsWith('VAT')) {
      return 'VAT';
    }
    if (normType == 'CESS') return 'CESS';
    if (normType == 'TAX_GROUP') {
      return isIndia ? 'GST' : 'Tax';
    }
    if (normType == 'CUSTOM' || normType == 'OTHER') return 'Tax';
    if (normType == 'NONE') return 'Tax';
    if (order.billingTaxMode == 'VAT') return 'VAT';
    if (order.billingTaxMode == 'SALES_TAX' || order.billingTaxMode == 'US_SALES_TAX') return 'Sales Tax';
    if (order.billingTaxMode == 'NONE') return 'Tax';
    return isIndia ? 'GST' : 'Tax';
  }

  static TaxBreakdown? _itemTaxForCode(SaleOrder order, SaleItem item, String code) {
    for (final tax in _itemTaxBreakup(order, item)) {
      if (tax.code == code) return tax;
    }
    return null;
  }

  static String _taxRate(SaleOrder order, SaleItem item, String code) {
    final entry = _itemTaxForCode(order, item, code);
    if (entry == null || entry.rate <= 0) return '-';
    return '${entry.rate % 1 == 0 ? entry.rate.toStringAsFixed(0) : entry.rate.toStringAsFixed(2)}%';
  }

  static double _taxAmount(SaleOrder order, SaleItem item, String code) {
    return _itemTaxForCode(order, item, code)?.taxAmount ?? 0;
  }

  static double _taxableAmountForItem(SaleItem item) {
    if (item.taxPercent <= 0 && item.taxAmount <= 0) {
      return 0.0;
    }
    final itemRate = (item.rate > 0)
        ? item.rate
        : ((item.referenceRate > 0)
            ? item.referenceRate
            : (item.originalRate != null && item.originalRate! > 0 ? item.originalRate! : 0.0));
    final itemGrossAmount = itemRate * item.qty;
    if (item.lineDiscount >= itemGrossAmount && itemGrossAmount > 0) {
      return 0.0;
    }
    if (item.taxableAmount.abs() > 0.0009) return item.taxableAmount;
    final gross = math.max(0.0, itemGrossAmount - item.lineDiscount);
    if (item.isTaxInclusive && item.taxPercent > 0 && gross > 0) {
      return gross / (1 + item.taxPercent / 100);
    }
    if (gross > 0) return gross;
    return 0.0;
  }

  static double _displayRate(SaleItem item) {
    if (item.rate > 0) return item.rate;
    if (item.originalRate != null && item.originalRate! > 0) return item.originalRate!;
    if (item.referenceRate > 0) return item.referenceRate;
    return item.rate;
  }

  static double _displayItemLineTotal(SaleItem item) {
    if (item.isSchemeFree || item.isAdvanceFree) {
      return 0.0;
    }
    return item.lineTotal;
  }

  static double _grossItemsSubtotal(SaleOrder order) {
    return order.items.fold<double>(
      0,
      (acc, item) => acc + (_displayRate(item) * item.qty),
    );
  }

  static double _taxAmountFromBreakup(List<TaxBreakdown> taxes, String code) {
    return taxes
        .where((tax) => tax.code == code)
        .fold<double>(0, (sum, tax) => sum + tax.taxAmount);
  }

  static String _truncate(String value, int length) {
    final normalized = value.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (normalized.length <= length) return normalized;
    return '${normalized.substring(0, length - 1)}…';
  }

  static pw.Widget buildStandardA4Header({
    required PropertyInfo? property,
    required pw.MemoryImage? logo,
    pw.Widget? rightWidget,
    String? country,
  }) {
    final sellerName = property?.legalName.isNotEmpty == true
        ? property!.legalName
        : property?.propertyName ?? '';

    return pw.Container(
      padding: const pw.EdgeInsets.only(bottom: 8),
      decoration: const pw.BoxDecoration(
        border: pw.Border(
          bottom: pw.BorderSide(color: PdfColors.blueGrey800, width: 2),
        ),
      ),
      child: pw.Row(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          if (logo != null)
            pw.Container(
              width: 60,
              height: 60,
              margin: const pw.EdgeInsets.only(right: 12),
              child: pw.Image(logo, fit: pw.BoxFit.contain),
            ),
          pw.Expanded(
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                pw.Text(
                  sellerName,
                  style: pw.TextStyle(
                    fontSize: 15,
                    fontWeight: pw.FontWeight.bold,
                    color: PdfColors.blueGrey900,
                  ),
                ),
                pw.SizedBox(height: 2),
                if (property?.address != null && property!.address.isNotEmpty)
                  pw.Text(property.address, style: const pw.TextStyle(fontSize: 8, color: PdfColors.grey800)),
                pw.SizedBox(height: 2),
                
                // Contact Details Row
                () {
                  final contactWidgets = <pw.Widget>[];
                  if (property != null && property.printMobile != false && property.mobile.isNotEmpty) {
                    contactWidgets.add(pw.Text('Phone: ${property.mobile}', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey700)));
                  }
                  if (property != null && property.printEmail != false && property.email.isNotEmpty) {
                    contactWidgets.add(pw.Text('Email: ${property.email}', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey700)));
                  }
                  if (property != null && property.printWebsite != false && property.website.isNotEmpty) {
                    contactWidgets.add(pw.Text('Web: ${property.website}', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey700)));
                  }
                  
                  if (contactWidgets.isEmpty) return pw.SizedBox();
                  
                  final List<pw.Widget> result = [];
                  for (int i = 0; i < contactWidgets.length; i++) {
                    result.add(contactWidgets[i]);
                    if (i < contactWidgets.length - 1) {
                      result.add(
                        pw.Padding(
                          padding: const pw.EdgeInsets.symmetric(horizontal: 5),
                          child: pw.Text('|', style: const pw.TextStyle(color: PdfColors.grey400, fontSize: 7.5)),
                        ),
                      );
                    }
                  }
                  return pw.Row(children: result);
                }(),
                
                pw.SizedBox(height: 1.5),
                
                // Tax ID / State Tax ID / FSSAI / DL No Row
                () {
                  final certWidgets = <pw.Widget>[];
                  if (property != null && property.gstNo.isNotEmpty) {
                    certWidgets.add(pw.Text('${_taxIdLabel(country)}: ${property.gstNo}', style: pw.TextStyle(fontSize: 7.5, fontWeight: pw.FontWeight.bold, color: PdfColors.blueGrey900)));
                  }
                  if (property != null && property.panNo.isNotEmpty) {
                    certWidgets.add(pw.Text('${_businessRegLabel(country)}: ${property.panNo}', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)));
                  }
                  if (property != null && property.fssaiNo.isNotEmpty && _isIndiaCountry(country)) {
                    certWidgets.add(pw.Text('FSSAI: ', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)));
                  }
                  if (property != null && property.drugLicenseNo.isNotEmpty) {
                    certWidgets.add(pw.Text('DL No: ', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey800)));
                  }
                  if (certWidgets.isEmpty) return pw.SizedBox();
                  
                  final List<pw.Widget> result = [];
                  for (int i = 0; i < certWidgets.length; i++) {
                    result.add(certWidgets[i]);
                    if (i < certWidgets.length - 1) {
                      result.add(
                        pw.Padding(
                          padding: const pw.EdgeInsets.symmetric(horizontal: 5),
                          child: pw.Text('|', style: pw.TextStyle(color: PdfColors.grey400, fontSize: 7.5)),
                        ),
                      );
                    }
                  }
                  return pw.Row(children: result);
                }(),
              ],
            ),
          ),
          if (rightWidget != null) ...[
            pw.SizedBox(width: 16),
            rightWidget,
          ],
        ],
      ),
    );
  }

  static pw.Widget buildStandardThermalHeader({
    required PropertyInfo? property,
    required pw.MemoryImage? logo,
    required pw.Font fontRegular,
    required pw.Font fontBold,
    String? country,
    Map<String, dynamic>? receiptTemplateConfig,
    double scale = 1.0,
  }) {
    final cfg = receiptTemplateConfig ?? {};
    final bool showLogo = cfg['show_logo'] ?? true;
    final bool showAddress = cfg['show_address'] ?? true;
    final bool showPhone = cfg['show_phone'] ?? (property?.printMobile ?? true);
    final bool showEmail = cfg['show_email'] ?? (property?.printEmail ?? true);

    final String headerTitle = (cfg['header_title']?.toString().trim().isNotEmpty == true)
        ? cfg['header_title'].toString().trim()
        : (property?.propertyName ?? '');
    final String headerSubtext = (cfg['header_subtext']?.toString().trim().isNotEmpty == true)
        ? cfg['header_subtext'].toString().trim()
        : (property?.address ?? '');
    final rawTaxReg = (cfg['tax_reg_no']?.toString().trim() ?? '');
    final bool isDummyPlaceholder = rawTaxReg.contains('P051234567Z') ||
        rawTaxReg.contains('P051987654X') ||
        rawTaxReg.contains('P059988776Z') ||
        rawTaxReg.toUpperCase().contains('TAX_DEFAULT') ||
        rawTaxReg == 'KRA PIN / VAT:' ||
        rawTaxReg == 'KRA PIN / GSTIN:';

    String resolvedTaxLine = '';
    if (rawTaxReg.isNotEmpty && !isDummyPlaceholder) {
      final countryLabel = _taxIdLabel(country);
      if (rawTaxReg.startsWith('KRA PIN / VAT:') || rawTaxReg.startsWith('KRA PIN / GSTIN:')) {
        final val = rawTaxReg.split(':').last.trim();
        resolvedTaxLine = '$countryLabel: $val';
      } else {
        resolvedTaxLine = rawTaxReg;
      }
    } else if (property != null && property.gstNo.isNotEmpty && !property.gstNo.toUpperCase().contains('TAX_DEFAULT')) {
      resolvedTaxLine = '${_taxIdLabel(country)}: ${property.gstNo.trim()}';
    }

    final bodyStyle = pw.TextStyle(font: fontRegular, fontSize: 8.9 * scale, color: _thermalSecondary);
    final storeStyle = pw.TextStyle(font: fontBold, fontSize: 12.8 * scale, color: _thermalPrimary);

    return pw.DefaultTextStyle(
      style: bodyStyle,
      child: pw.Center(
        child: pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.center,
          children: [
            if (showLogo && logo != null)
              pw.Container(
                width: 44 * scale,
                height: 44 * scale,
                margin: pw.EdgeInsets.only(bottom: 4 * scale),
                child: pw.Image(logo, fit: pw.BoxFit.contain),
              ),
            if (headerTitle.isNotEmpty)
              pw.Text(
                headerTitle,
                textAlign: pw.TextAlign.center,
                style: storeStyle,
              ),
            if (showAddress && headerSubtext.isNotEmpty)
              pw.Padding(
                padding: pw.EdgeInsets.only(top: 2 * scale),
                child: pw.Text(
                  headerSubtext,
                  textAlign: pw.TextAlign.center,
                ),
              ),
            if (showPhone &&
                ((cfg['phone']?.toString().trim().isNotEmpty == true) || (property != null && property.printMobile != false && property.mobile.isNotEmpty)))
              pw.Text(
                'Phone: ${(cfg['phone']?.toString().trim().isNotEmpty == true) ? cfg['phone'].toString().trim() : property!.mobile}',
                textAlign: pw.TextAlign.center,
              ),
            if (showEmail &&
                ((cfg['email']?.toString().trim().isNotEmpty == true) || (property != null && property.printEmail != false && property.email.isNotEmpty)))
              pw.Text(
                'Email: ${(cfg['email']?.toString().trim().isNotEmpty == true) ? cfg['email'].toString().trim() : property!.email}',
                textAlign: pw.TextAlign.center,
              ),
            if ((cfg['show_website'] ?? (property?.printWebsite != false)) &&
                ((cfg['website']?.toString().trim().isNotEmpty == true) || (property != null && property.website.isNotEmpty)))
              pw.Text(
                'Website: ${(cfg['website']?.toString().trim().isNotEmpty == true) ? cfg['website'].toString().trim() : property!.website}',
                textAlign: pw.TextAlign.center,
              ),
            if (resolvedTaxLine.isNotEmpty)
              pw.Padding(
                padding: pw.EdgeInsets.only(top: 2 * scale),
                child: pw.Text(
                  resolvedTaxLine,
                  textAlign: pw.TextAlign.center,
                  style: pw.TextStyle(font: fontBold, fontSize: 9.0 * scale, color: _thermalPrimary),
                ),
              ),
            if (property != null) ...[
              if (property.panNo.isNotEmpty)
                pw.Text(
                  '${_businessRegLabel(country)}: ${property.panNo}',
                  textAlign: pw.TextAlign.center,
                ),
              () {
                final bool showDl = cfg['show_drug_license'] ?? (cfg['show_dl_no'] ?? true);
                final String dlVal = (cfg['drug_license_no']?.toString().trim().isNotEmpty == true)
                    ? cfg['drug_license_no'].toString().trim()
                    : ((cfg['dl_no']?.toString().trim().isNotEmpty == true)
                        ? cfg['dl_no'].toString().trim()
                        : (property.drugLicenseNo).trim());
                if (showDl && dlVal.isNotEmpty) {
                  return pw.Text('DL No: ', textAlign: pw.TextAlign.center);
                }
                return pw.SizedBox.shrink();
              }(),
              () {
                final bool showFssai = cfg['show_fssai'] ?? true;
                final String fssaiVal = (cfg['fssai_no']?.toString().trim().isNotEmpty == true)
                    ? cfg['fssai_no'].toString().trim()
                    : (property.fssaiNo).trim();
                if (showFssai && fssaiVal.isNotEmpty && _isIndiaCountry(country)) {
                  return pw.Text('FSSAI: ', textAlign: pw.TextAlign.center);
                }
                return pw.SizedBox.shrink();
              }(),
            ],
          ],
        ),
      ),
    );
  }

  static Future<void> printAccountingVoucherReceipt({
    required String voucherNo,
    required String voucherType,
    required String dateStr,
    required String partyName,
    required String paymentMode,
    required double amount,
    String note = '',
    String? referenceNo,
    List<dynamic> lines = const [],
  }) async {
    final propertyCtrl = PropertyInfoController();
    await propertyCtrl.load();
    final property = propertyCtrl.data;
    final logo = await BrandingStorage.loadPdfLogo(property?.logoPath);

    await Printing.layoutPdf(
      name: 'Voucher_${voucherNo.replaceAll('/', '_')}',
      onLayout: (format) async {
        final fonts = await getInvoiceFonts();
        final pdf = pw.Document(
          theme: pw.ThemeData.withFont(
            base: fonts.regular,
            bold: fonts.bold,
            italic: fonts.italic,
            boldItalic: fonts.boldItalic,
          ),
        );
        final bold = fonts.bold;
        final regular = fonts.regular;

        pw.Widget divider() => pw.Container(
              margin: const pw.EdgeInsets.symmetric(vertical: 4),
              width: double.infinity,
              height: 1,
              color: PdfColors.black,
            );

        pw.Widget kvLine(String label, String value, {bool boldFont = false}) {
          final style = pw.TextStyle(
            fontSize: 9,
            fontWeight: boldFont ? pw.FontWeight.bold : pw.FontWeight.normal,
          );
          return pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text(label, style: style),
              pw.Text(value, style: style),
            ],
          );
        }

        pdf.addPage(
          pw.MultiPage(
            pageFormat: const PdfPageFormat(
              80 * PdfPageFormat.mm,
              220 * PdfPageFormat.mm,
              marginLeft: 3 * PdfPageFormat.mm,
              marginRight: 3 * PdfPageFormat.mm,
              marginTop: 4 * PdfPageFormat.mm,
              marginBottom: 4 * PdfPageFormat.mm,
            ),
            build: (context) => [
              buildStandardThermalHeader(
                property: property,
                logo: logo,
                fontRegular: regular,
                fontBold: bold,
              ),
              pw.SizedBox(height: 4),
              pw.Center(
                child: pw.Text(
                  '${voucherType.toUpperCase()} VOUCHER',
                  style: pw.TextStyle(
                    fontSize: 11,
                    fontWeight: pw.FontWeight.bold,
                  ),
                ),
              ),
              divider(),
              kvLine('Voucher No:', voucherNo, boldFont: true),
              kvLine('Date:', dateStr),
              kvLine('Party / Account:', partyName.isNotEmpty ? partyName : 'General Account'),
              kvLine('Payment Mode:', paymentMode),
              if (referenceNo != null && referenceNo.isNotEmpty)
                kvLine('Reference No:', referenceNo),
              divider(),
              if (lines.isNotEmpty) ...[
                pw.Text('LEDGER BREAKDOWN:',
                    style: pw.TextStyle(fontSize: 8.5, fontWeight: pw.FontWeight.bold)),
                pw.SizedBox(height: 2),
                ...lines.map((l) {
                  final lineMap = l is Map ? l : (l.toJson != null ? l.toJson() : {});
                  final lineType = (lineMap['line_type'] ?? lineMap['lineType'] ?? 'DEBIT').toString().toUpperCase();
                  final accName = (lineMap['account_name'] ?? lineMap['accountName'] ?? '').toString();
                  final dr = double.tryParse((lineMap['debit_amount'] ?? lineMap['debitAmount'] ?? 0).toString()) ?? 0;
                  final cr = double.tryParse((lineMap['credit_amount'] ?? lineMap['creditAmount'] ?? 0).toString()) ?? 0;
                  final lineAmt = dr > 0 ? dr : cr;
                  final prefix = lineType == 'DEBIT' ? 'Dr' : 'Cr';
                  return pw.Row(
                    mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                    children: [
                      pw.Expanded(
                        child: pw.Text('[$prefix] $accName', style: const pw.TextStyle(fontSize: 8.5)),
                      ),
                      pw.Text(CurrencyService.format(lineAmt), style: const pw.TextStyle(fontSize: 8.5)),
                    ],
                  );
                }),
                divider(),
              ],
              kvLine('Total Amount:', CurrencyService.format(amount), boldFont: true),
              divider(),
              if (note.isNotEmpty) ...[
                pw.Text('Narration / Note:', style: pw.TextStyle(fontSize: 8, fontWeight: pw.FontWeight.bold)),
                pw.Text(note, style: const pw.TextStyle(fontSize: 8)),
                divider(),
              ],
              pw.SizedBox(height: 12),
              pw.Center(
                child: pw.Text(
                  'Signature / Authorized Sign',
                  style: pw.TextStyle(fontSize: 8.5, fontWeight: pw.FontWeight.bold),
                ),
              ),
              pw.SizedBox(height: 4),
              pw.Center(
                child: pw.Text(
                  'Thank you!',
                  style: const pw.TextStyle(fontSize: 8),
                ),
              ),
            ],
          ),
        );
        return pdf.save();
      },
    );
  }

  static String _cleanAddressForPrint(String? rawAddress) {
    if (rawAddress == null || rawAddress.trim().isEmpty) return '';
    String address = rawAddress.trim();
    
    if (address.toLowerCase().startsWith('state:')) {
      final stateVal = address.substring(6).trim();
      return stateVal.isEmpty ? '' : stateVal;
    }

    while (true) {
      final stateIndex = address.toLowerCase().lastIndexOf(', state:');
      if (stateIndex != -1) {
        address = address.substring(0, stateIndex).trim();
      } else {
        break;
      }
    }
    
    return address.trim();
  }

  static String _deriveBuyerState(SaleOrder order, PropertyInfo? property) {
    final gstStateCode = _stateCodeFromGstin(order.customerGstin);
    if (gstStateCode != null) {
      return _stateNameByCode[gstStateCode] ?? '';
    }

    final address = order.customerAddress ?? '';
    for (final state in _stateCodes.keys) {
      if (address.toLowerCase().contains(state.toLowerCase())) {
        return state;
      }
    }

    return '';
  }

  static String? _stateCodeFromGstin(String? gstin) {
    if (gstin == null) return null;
    final normalized = gstin.trim();
    if (normalized.length < 2) return null;
    final code = normalized.substring(0, 2);
    return _stateNameByCode.containsKey(code) ? code : null;
  }

  static String? _stateCodeFor(String? state) {
    if (state == null || state.trim().isEmpty) return null;
    return _stateCodes[state.trim().toLowerCase()];
  }

  static String _amountInWords(double amount, [String? currencyCode]) {
    final curCode = currencyCode ?? CurrencyService.code;
    final String majorUnit;
    final String minorUnit;

    switch (curCode.toUpperCase()) {
      case 'INR':
        majorUnit = 'Indian Rupees';
        minorUnit = 'Paise';
        break;
      case 'USD':
        majorUnit = 'US Dollars';
        minorUnit = 'Cents';
        break;
      case 'EUR':
        majorUnit = 'Euros';
        minorUnit = 'Cents';
        break;
      case 'GBP':
        majorUnit = 'Pounds';
        minorUnit = 'Pence';
        break;
      case 'KES':
        majorUnit = 'Kenyan Shillings';
        minorUnit = 'Cents';
        break;
      case 'AED':
        majorUnit = 'UAE Dirhams';
        minorUnit = 'Fils';
        break;
      case 'JPY':
        majorUnit = 'Japanese Yen';
        minorUnit = '';
        break;
      default:
        majorUnit = curCode.isNotEmpty ? curCode : 'Units';
        minorUnit = 'Cents';
    }

    final mainVal = amount.floor();
    final subVal = ((amount - mainVal) * 100).round();
    final mainWords = _numberToWords(mainVal);
    final subWords = (subVal > 0 && minorUnit.isNotEmpty) ? ' and ${_numberToWords(subVal)} $minorUnit' : '';
    return '$majorUnit $mainWords$subWords Only';
  }

  static String _numberToWords(int number) {
    if (number == 0) return 'Zero';

    final parts = <String>[];
    final segments = [
      (10000000, 'Crore'),
      (100000, 'Lakh'),
      (1000, 'Thousand'),
      (100, 'Hundred'),
    ];

    var remaining = number;
    for (final (value, label) in segments) {
      if (remaining >= value) {
        parts.add('${_numberToWords(remaining ~/ value)} $label');
        remaining %= value;
      }
    }

    if (remaining > 0) {
      if (parts.isNotEmpty) {
        parts.add(remaining < 100
            ? 'and ${_twoDigitWords(remaining)}'
            : _twoDigitWords(remaining));
      } else {
        parts.add(_twoDigitWords(remaining));
      }
    }

    return parts.join(' ').trim();
  }

  static String _twoDigitWords(int number) {
    const units = [
      '',
      'One',
      'Two',
      'Three',
      'Four',
      'Five',
      'Six',
      'Seven',
      'Eight',
      'Nine',
      'Ten',
      'Eleven',
      'Twelve',
      'Thirteen',
      'Fourteen',
      'Fifteen',
      'Sixteen',
      'Seventeen',
      'Eighteen',
      'Nineteen',
    ];
    const tens = [
      '',
      '',
      'Twenty',
      'Thirty',
      'Forty',
      'Fifty',
      'Sixty',
      'Seventy',
      'Eighty',
      'Ninety',
    ];

    if (number < 20) return units[number];
    if (number < 100) {
      final suffix = number % 10 == 0 ? '' : ' ${units[number % 10]}';
      return '${tens[number ~/ 10]}$suffix'.trim();
    }
    final remainder = number % 100;
    final hundredPart = '${units[number ~/ 100]} Hundred';
    if (remainder == 0) return hundredPart;
    return '$hundredPart and ${_twoDigitWords(remainder)}';
  }

  static const Map<String, String> _stateCodes = {
    'jammu and kashmir': '01',
    'himachal pradesh': '02',
    'punjab': '03',
    'chandigarh': '04',
    'uttarakhand': '05',
    'haryana': '06',
    'delhi': '07',
    'rajasthan': '08',
    'uttar pradesh': '09',
    'bihar': '10',
    'sikkim': '11',
    'arunachal pradesh': '12',
    'nagaland': '13',
    'manipur': '14',
    'mizoram': '15',
    'tripura': '16',
    'meghalaya': '17',
    'assam': '18',
    'west bengal': '19',
    'jharkhand': '20',
    'odisha': '21',
    'chhattisgarh': '22',
    'madhya pradesh': '23',
    'gujarat': '24',
    'daman and diu': '25',
    'dadra and nagar haveli and daman and diu': '26',
    'maharashtra': '27',
    'andhra pradesh': '37',
    'karnataka': '29',
    'goa': '30',
    'lakshadweep': '31',
    'kerala': '32',
    'tamil nadu': '33',
    'puducherry': '34',
    'andaman and nicobar islands': '35',
    'telangana': '36',
    'ladakh': '38',
  };

  static final Map<String, String> _stateNameByCode = {
    for (final entry in _stateCodes.entries) entry.value: _titleCase(entry.key),
  };

  static Future<void> printCreditNote({
    required Map<String, dynamic> creditNote,
    required PropertyInfo? property,
    Printer? printer,
    bool directPrint = false,
  }) async {
    final pdfBytes = await buildCreditNotePdf(
      creditNote: creditNote,
      property: property,
    );

    if (directPrint && printer != null) {
      await Printing.directPrintPdf(
        printer: printer,
        name: creditNote['credit_note_no'] ?? 'CreditNote',
        onLayout: (_) async => pdfBytes,
      );
      return;
    }

    await Printing.layoutPdf(name: creditNote['credit_note_no'] ?? 'CreditNote', onLayout: (_) async => pdfBytes);
  }

  static Map<String, dynamic>? _findSaleItem(Map<String, dynamic>? originalSale, Map<String, dynamic> it) {
    if (originalSale == null) return null;
    final saleItems = originalSale['items'];
    if (saleItems is! List) return null;
    final itId = it['item_id']?.toString();
    final itCode = it['item_code']?.toString();
    for (final sItem in saleItems) {
      if (sItem is Map) {
        if (itId != null && itId.isNotEmpty && sItem['item_id']?.toString() == itId) {
          return Map<String, dynamic>.from(sItem);
        }
        if (itCode != null && itCode.isNotEmpty && sItem['item_code']?.toString() == itCode) {
          return Map<String, dynamic>.from(sItem);
        }
      }
    }
    return null;
  }

  static List<TaxBreakdown> _resolveCnItemTaxBreakup(
    Map<String, dynamic> it, {
    String? billingTaxMode,
    String? billingCountry,
    Map<String, dynamic>? originalSaleItem,
  }) {
    final List<TaxBreakdown> results = [];
    final rawTaxable = double.tryParse((it['taxable_amount'] ?? 0).toString()) ?? 0.0;
    final taxPercent = double.tryParse((it['tax_percent'] ?? 0).toString()) ?? 0.0;
    final taxAmount = double.tryParse((it['tax_amount'] ?? 0).toString()) ?? 0.0;
    final total = double.tryParse((it['line_total'] ?? 0).toString()) ?? 0.0;
    final qty = double.tryParse((it['qty'] ?? 0).toString()) ?? 0.0;
    final isIndia = CountryTaxHelper.isIndiaCountry(billingCountry);
    final mode = (billingTaxMode ?? it['billing_tax_mode'] ?? '').toString().trim().toUpperCase();

    dynamic breakupRaw = it['tax_breakup'];
    if ((breakupRaw == null || (breakupRaw is List && breakupRaw.isEmpty)) && originalSaleItem != null) {
      breakupRaw = originalSaleItem['tax_breakup'];
    }

    if (breakupRaw is List && breakupRaw.isNotEmpty) {
      final origQty = double.tryParse((originalSaleItem?['qty'] ?? 0).toString()) ?? 0.0;
      final scale = (origQty > 0 && qty > 0 && (origQty - qty).abs() > 0.001) ? (qty / origQty) : 1.0;

      for (final b in breakupRaw) {
        if (b is Map) {
          final code = (b['code'] ?? b['tax_type'] ?? '').toString().trim().toUpperCase();
          final label = (b['label'] ?? b['name'] ?? b['code'] ?? 'Tax').toString().trim();
          final rate = double.tryParse((b['rate'] ?? b['tax_rate'] ?? 0).toString()) ?? 0.0;
          final taxable = (double.tryParse((b['taxable_amount'] ?? b['taxableAmount'] ?? 0).toString()) ?? rawTaxable) * scale;
          double amt = (double.tryParse((b['tax_amount'] ?? b['taxAmount'] ?? b['amount'] ?? 0).toString()) ?? 0.0) * scale;
          if (amt <= 0 && rate > 0 && taxable > 0) {
            amt = double.parse((taxable * rate / 100.0).toStringAsFixed(2));
          }
          final taxType = (b['tax_type'] ?? b['taxType'] ?? 'TAX').toString().trim();
          results.add(TaxBreakdown(
            code: code.isNotEmpty ? code : 'TAX',
            label: label,
            taxType: taxType,
            rate: rate,
            taxableAmount: taxable,
            taxAmount: amt,
          ));
        }
      }
    }

    final bool hasOnlyGstBreakup = results.isNotEmpty && results.every((t) => t.code == 'CGST' || t.code == 'SGST' || t.code == 'IGST');
    final bool originalSaleHasNonGst = originalSaleItem != null &&
        originalSaleItem['tax_breakup'] is List &&
        (originalSaleItem['tax_breakup'] as List).any((b) =>
            b is Map && !['CGST', 'SGST', 'IGST', 'UTGST', 'GST'].contains((b['code'] ?? '').toString().trim().toUpperCase()));

    if (hasOnlyGstBreakup && originalSaleHasNonGst) {
      results.clear();
      final origQty = double.tryParse((originalSaleItem['qty'] ?? 0).toString()) ?? 0.0;
      final scale = (origQty > 0 && qty > 0) ? (qty / origQty) : 1.0;
      for (final b in (originalSaleItem['tax_breakup'] as List)) {
        if (b is Map) {
          final code = (b['code'] ?? b['tax_type'] ?? '').toString().trim().toUpperCase();
          final label = (b['label'] ?? b['name'] ?? b['code'] ?? 'Tax').toString().trim();
          final rate = double.tryParse((b['rate'] ?? b['tax_rate'] ?? 0).toString()) ?? 0.0;
          final taxable = (double.tryParse((b['taxable_amount'] ?? b['taxableAmount'] ?? 0).toString()) ?? rawTaxable) * scale;
          double amt = (double.tryParse((b['tax_amount'] ?? b['taxAmount'] ?? b['amount'] ?? 0).toString()) ?? 0.0) * scale;
          if (amt <= 0 && rate > 0 && taxable > 0) {
            amt = double.parse((taxable * rate / 100.0).toStringAsFixed(2));
          }
          final taxType = (b['tax_type'] ?? b['taxType'] ?? 'TAX').toString().trim();
          results.add(TaxBreakdown(
            code: code.isNotEmpty ? code : 'TAX',
            label: label,
            taxType: taxType,
            rate: rate,
            taxableAmount: taxable,
            taxAmount: amt,
          ));
        }
      }
    }

    if (results.isNotEmpty) {
      return results;
    }

    final effectiveTax = taxAmount > 0
        ? taxAmount
        : (rawTaxable > 0 && taxPercent > 0
            ? double.parse((rawTaxable * taxPercent / 100.0).toStringAsFixed(2))
            : (total > 0 && taxPercent > 0
                ? double.parse((total - (total / (1 + (taxPercent / 100.0)))).toStringAsFixed(2))
                : 0.0));

    if (effectiveTax <= 0 && taxPercent <= 0) {
      return const [];
    }

    final isIgst = isIndia && _isIgstMode(mode);
    final isDualGst = isIndia && !isIgst && mode != 'VAT' && mode != 'SALES_TAX' && mode != 'SINGLE';

    if (isDualGst) {
      final halfTax = double.parse((effectiveTax / 2.0).toStringAsFixed(2));
      final halfRate = taxPercent / 2.0;
      return [
        TaxBreakdown(
          code: 'CGST',
          label: 'CGST',
          taxType: 'GST',
          rate: halfRate,
          taxableAmount: rawTaxable,
          taxAmount: halfTax,
        ),
        TaxBreakdown(
          code: 'SGST',
          label: 'SGST',
          taxType: 'GST',
          rate: halfRate,
          taxableAmount: rawTaxable,
          taxAmount: double.parse((effectiveTax - halfTax).toStringAsFixed(2)),
        ),
      ];
    } else if (isIgst) {
      return [
        TaxBreakdown(
          code: 'IGST',
          label: 'IGST',
          taxType: 'GST',
          rate: taxPercent,
          taxableAmount: rawTaxable,
          taxAmount: effectiveTax,
        ),
      ];
    } else {
      final taxName = CountryTaxHelper.taxName(billingCountry, billingTaxMode);
      final label = taxName.isNotEmpty ? taxName : (mode.isNotEmpty ? mode : 'Tax');
      return [
        TaxBreakdown(
          code: mode.isNotEmpty ? mode : 'TAX',
          label: label,
          taxType: mode.isNotEmpty ? mode : 'TAX',
          rate: taxPercent,
          taxableAmount: rawTaxable,
          taxAmount: effectiveTax,
        ),
      ];
    }
  }

  static Map<String, double> _resolveCnItemTaxes(
    Map<String, dynamic> it, {
    String? billingTaxMode,
    String? billingCountry,
    Map<String, dynamic>? originalSaleItem,
  }) {
    final taxes = _resolveCnItemTaxBreakup(
      it,
      billingTaxMode: billingTaxMode,
      billingCountry: billingCountry,
      originalSaleItem: originalSaleItem,
    );

    double cgst = 0.0;
    double sgst = 0.0;
    double igst = 0.0;
    double totalTax = 0.0;

    for (final t in taxes) {
      totalTax += t.taxAmount;
      if (t.code == 'CGST') cgst += t.taxAmount;
      if (t.code == 'SGST' || t.code == 'UTGST') sgst += t.taxAmount;
      if (t.code == 'IGST') igst += t.taxAmount;
    }

    return {
      'cgst': cgst,
      'sgst': sgst,
      'igst': igst,
      'tax': totalTax,
    };
  }

  static Future<Uint8List> buildCreditNotePdf({
    required Map<String, dynamic> creditNote,
    required PropertyInfo? property,
  }) async {
    final fonts = await getInvoiceFonts();
    final document = pw.Document(
      theme: pw.ThemeData.withFont(
        base: fonts.regular,
        bold: fonts.bold,
        italic: fonts.italic,
        boldItalic: fonts.boldItalic,
      ),
    );
    final logo = await BrandingStorage.loadPdfLogo(property?.logoPath);

    final originalSale = creditNote['sale'] is Map ? creditNote['sale'] as Map<String, dynamic> : null;
    final billFormat = originalSale?['bill_format']?.toString() ?? 'A4';

    if (_isThermalFormat(billFormat)) {
      document.addPage(
        pw.MultiPage(
          pageFormat: _thermalSheetFor(billFormat),
          build: (_) => [_buildThermalCreditNoteReceipt(creditNote, property, logo, fontRegular: fonts.regular, fontBold: fonts.bold)],
        ),
      );
    } else {
      final cnNo = creditNote['credit_note_no']?.toString() ?? '';
      final cnDateRaw = creditNote['credit_note_date']?.toString() ?? '';
      final cnDate = DateTimeService.instance.parseToConfiguredTimeZone(cnDateRaw);

      final billingTaxMode = creditNote['billing_tax_mode']?.toString() ??
          originalSale?['billing_tax_mode']?.toString() ??
          creditNote['billingTaxMode']?.toString() ??
          originalSale?['billingTaxMode']?.toString() ??
          'CGST_SGST';

      var originalSaleNo = creditNote['sale'] is Map
          ? (creditNote['sale']['sale_no']?.toString() ?? '')
          : '';
      if (originalSaleNo.isEmpty && creditNote['sale_no'] != null) {
        originalSaleNo = creditNote['sale_no'].toString();
      }
      if (originalSaleNo.isEmpty) {
        final notesStr = (creditNote['notes'] ?? '').toString();
        final match = RegExp(r'bill\s+([A-Za-z0-9\-_]+)', caseSensitive: false).firstMatch(notesStr);
        if (match != null) {
          originalSaleNo = match.group(1) ?? '';
        }
      }
      final originalSaleDateRaw = creditNote['sale'] is Map
          ? (creditNote['sale']['sale_date']?.toString() ?? '')
          : '';
      final originalSaleDate = DateTimeService.instance.parseToConfiguredTimeZone(originalSaleDateRaw);

      final customerName = creditNote['customer_name']?.toString() ?? 'Walk-in Customer';
      final customerPhone = creditNote['customer_phone']?.toString() ?? '--';
      final customerGstin = creditNote['customer_gstin']?.toString() ?? '';

      final sellerName = property?.legalName.isNotEmpty == true
          ? property!.legalName
          : property?.propertyName ?? AppBrand.productName;

      final sellerAddressLines = [
        if ((property?.address ?? '').isNotEmpty) property!.address,
        if ((property?.city ?? '').isNotEmpty || (property?.pinCode ?? '').isNotEmpty)
          '${property?.city ?? ''} ${property?.pinCode ?? ''}'.trim(),
      ].join(', ');

      final itemsList = (creditNote['items'] as List? ?? const []).cast<Map<String, dynamic>>();

      final billingCountry = creditNote['billing_country']?.toString() ??
          originalSale?['billing_country']?.toString() ??
          'India';
      final bool isIndia = CountryTaxHelper.isIndiaCountry(billingCountry);
      final String taxName = CountryTaxHelper.taxName(billingCountry, billingTaxMode);

      bool hasExplicitNonGst = false;
      for (final it in itemsList) {
        final taxes = _resolveCnItemTaxBreakup(
          it,
          billingTaxMode: billingTaxMode,
          billingCountry: billingCountry,
          originalSaleItem: _findSaleItem(originalSale, it),
        );
        for (final t in taxes) {
          final c = t.code.toUpperCase();
          final l = t.label.toUpperCase();
          if (c != 'CGST' && c != 'SGST' && c != 'UTGST' && c != 'IGST' && c != 'GST') {
            hasExplicitNonGst = true;
          }
          if (l.contains('SALES TAX') || l.contains('VAT') || l.contains('CITY') || l.contains('STATE') || l.contains('CESS')) {
            if (!l.contains('GST')) hasExplicitNonGst = true;
          }
        }
      }

      final bool isInterStateGst = isIndia && _isIgstMode(billingTaxMode) && !hasExplicitNonGst;
      final bool isDualGst = isIndia &&
          !isInterStateGst &&
          billingTaxMode != 'VAT' &&
          billingTaxMode != 'SALES_TAX' &&
          billingTaxMode != 'SINGLE' &&
          !hasExplicitNonGst;

      final Map<String, double> groupedCnTaxes = {};
      for (final it in itemsList) {
        final taxes = _resolveCnItemTaxBreakup(
          it,
          billingTaxMode: billingTaxMode,
          billingCountry: billingCountry,
          originalSaleItem: _findSaleItem(originalSale, it),
        );
        for (final t in taxes) {
          final label = t.label.isNotEmpty ? t.label : (t.code.isNotEmpty ? t.code : taxName);
          groupedCnTaxes[label] = (groupedCnTaxes[label] ?? 0.0) + t.taxAmount;
        }
      }

      double derivedTotalCgst = double.tryParse((creditNote['cgst_amount'] ?? 0).toString()) ?? 0.0;
      double derivedTotalSgst = double.tryParse((creditNote['sgst_amount'] ?? 0).toString()) ?? 0.0;
      double derivedTotalIgst = double.tryParse((creditNote['igst_amount'] ?? 0).toString()) ?? 0.0;
      double derivedTotalTax = double.tryParse((creditNote['total_tax'] ?? 0).toString()) ?? 0.0;
      double derivedTaxableTotal = 0.0;
      double derivedNonTaxableTotal = 0.0;
      double sumItemCgst = 0.0;
      double sumItemSgst = 0.0;
      double sumItemIgst = 0.0;
      double sumItemTax = 0.0;

      for (final it in itemsList) {
        final qty = double.tryParse((it['qty'] ?? 0).toString()) ?? 0.0;
        final rawTaxable = double.tryParse((it['taxable_amount'] ?? 0).toString()) ?? 0.0;
        final taxPercent = double.tryParse((it['tax_percent'] ?? 0).toString()) ?? 0.0;
        final itTaxes = _resolveCnItemTaxes(
          it,
          billingTaxMode: billingTaxMode,
          billingCountry: billingCountry,
          originalSaleItem: _findSaleItem(originalSale, it),
        );
        final itTax = itTaxes['tax'] ?? 0.0;

        if (taxPercent > 0 || itTax > 0) {
          derivedTaxableTotal += rawTaxable;
        } else if (qty > 0) {
          derivedNonTaxableTotal += rawTaxable > 0 ? rawTaxable : (double.tryParse((it['line_total'] ?? 0).toString()) ?? 0.0);
        }

        sumItemCgst += itTaxes['cgst'] ?? 0.0;
        sumItemSgst += itTaxes['sgst'] ?? 0.0;
        sumItemIgst += itTaxes['igst'] ?? 0.0;
        sumItemTax += itTax;
      }

      if (isDualGst) {
        if (derivedTotalCgst <= 0 && derivedTotalSgst <= 0) {
          derivedTotalCgst = sumItemCgst;
          derivedTotalSgst = sumItemSgst;
        }
      } else if (isInterStateGst) {
        if (derivedTotalIgst <= 0) {
          derivedTotalIgst = sumItemIgst;
        }
      } else {
        derivedTotalCgst = 0;
        derivedTotalSgst = 0;
        derivedTotalIgst = 0;
      }

      if (derivedTotalTax <= 0) {
        derivedTotalTax = sumItemTax > 0
            ? sumItemTax
            : (isDualGst
                ? (derivedTotalCgst + derivedTotalSgst)
                : (isInterStateGst ? derivedTotalIgst : groupedCnTaxes.values.fold(0.0, (s, a) => s + a)));
      }
      if (groupedCnTaxes.isEmpty && derivedTotalTax > 0) {
        groupedCnTaxes[taxName.isNotEmpty ? taxName : 'Tax'] = derivedTotalTax;
      }

      document.addPage(
        pw.MultiPage(
          pageFormat: PdfPageFormat.a4,
          margin: const pw.EdgeInsets.fromLTRB(24, 24, 24, 30),
          build: (_) => [
            // Header Row
            pw.Container(
              padding: const pw.EdgeInsets.all(12),
              decoration: pw.BoxDecoration(
                border: pw.Border.all(color: PdfColors.blueGrey700, width: 1),
              ),
              child: pw.Row(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Container(
                    width: 74,
                    height: 74,
                    alignment: pw.Alignment.center,
                    decoration: pw.BoxDecoration(
                      border: pw.Border.all(color: PdfColors.blueGrey700),
                    ),
                    child: logo == null
                        ? pw.Text(
                            'LOGO',
                            style: pw.TextStyle(
                              fontSize: 10,
                              fontWeight: pw.FontWeight.bold,
                            ),
                          )
                        : pw.Padding(
                            padding: const pw.EdgeInsets.all(6),
                            child: pw.Image(logo, fit: pw.BoxFit.contain),
                          ),
                  ),
                  pw.SizedBox(width: 12),
                  pw.Expanded(
                    child: pw.Center(
                      child: pw.Text(
                        'CREDIT NOTE',
                        style: pw.TextStyle(fontSize: 18, fontWeight: pw.FontWeight.bold),
                      ),
                    ),
                  ),
                  pw.SizedBox(width: 12),
                  pw.SizedBox(
                    width: 170,
                    child: pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        _a4MetaCNRow('CN Number', cnNo),
                        _a4MetaCNRow('Credit Note Dt', _date.format(cnDate)),
                        _a4MetaCNRow('Original Inv No', originalSaleNo),
                        _a4MetaCNRow('Original Inv Dt', _date.format(originalSaleDate)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            pw.SizedBox(height: 12),

            // Seller and Buyer Row
            pw.Row(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                pw.Expanded(
                  child: pw.Container(
                    padding: const pw.EdgeInsets.all(8),
                    decoration: pw.BoxDecoration(
                      border: pw.Border.all(color: PdfColors.grey400),
                    ),
                    child: pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        pw.Text('Details of Seller', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9.5)),
                        pw.SizedBox(height: 4),
                        pw.Text(sellerName, style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9)),
                        pw.Text(sellerAddressLines, style: const pw.TextStyle(fontSize: 8.5)),
                        if (property?.printMobile != false && (property?.mobile ?? '').isNotEmpty) pw.Text('Phone: ${property!.mobile}', style: const pw.TextStyle(fontSize: 8.5)),
                        if (property?.printEmail != false && (property?.email ?? '').isNotEmpty) pw.Text('Email: ${property!.email}', style: const pw.TextStyle(fontSize: 8.5)),
                        if (property?.printWebsite != false && (property?.website ?? '').isNotEmpty) pw.Text('Website: ${property!.website}', style: const pw.TextStyle(fontSize: 8.5)),
                        if ((property?.gstNo ?? '').isNotEmpty) pw.Text('${_taxIdLabel()}: ${property!.gstNo}', style: const pw.TextStyle(fontSize: 8.5)),
                        if ((property?.panNo ?? '').isNotEmpty) pw.Text('${_businessRegLabel()}: ${property!.panNo}', style: const pw.TextStyle(fontSize: 8.5)),
                        if ((property?.drugLicenseNo ?? '').isNotEmpty) pw.Text('DL No: ${property!.drugLicenseNo}', style: const pw.TextStyle(fontSize: 8.5)),
                      ],
                    ),
                  ),
                ),
                pw.SizedBox(width: 12),
                pw.Expanded(
                  child: pw.Container(
                    padding: const pw.EdgeInsets.all(8),
                    decoration: pw.BoxDecoration(
                      border: pw.Border.all(color: PdfColors.grey400),
                    ),
                    child: pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        pw.Text('Details of Buyer', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9.5)),
                        pw.SizedBox(height: 4),
                        pw.Text(customerName, style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9)),
                        pw.Text('Phone: $customerPhone', style: const pw.TextStyle(fontSize: 8.5)),
                        if (customerGstin.isNotEmpty && customerGstin.toUpperCase() != 'URD' && customerGstin.toUpperCase() != 'N/A')
                          pw.Text('${_taxIdLabel()}: $customerGstin', style: const pw.TextStyle(fontSize: 8.5)),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            pw.SizedBox(height: 12),

            // Items Table
            pw.Table.fromTextArray(
              headers: isDualGst
                  ? const [
                      'S.No',
                      'Description of Goods',
                      'Qty',
                      'Rate',
                      'Taxable Value',
                      'GST %',
                      'CGST',
                      'SGST',
                      'Total Amount'
                    ]
                  : isInterStateGst
                      ? const [
                          'S.No',
                          'Description of Goods',
                          'Qty',
                          'Rate',
                          'Taxable Value',
                          'GST %',
                          'IGST',
                          'Total Amount'
                        ]
                      : [
                          'S.No',
                          'Description of Goods',
                          'Qty',
                          'Rate',
                          'Taxable Value',
                          '${taxName.isNotEmpty ? taxName : 'Tax'} %',
                          '${taxName.isNotEmpty ? taxName : 'Tax'} Amt',
                          'Total Amount'
                        ],
              data: List.generate(itemsList.length, (index) {
                final it = itemsList[index];
                final qty = double.tryParse((it['qty'] ?? 0).toString()) ?? 0.0;
                final rate = double.tryParse((it['rate'] ?? 0).toString()) ?? 0.0;
                final taxable = double.tryParse((it['taxable_amount'] ?? 0).toString()) ?? 0.0;
                final taxPercent = double.tryParse((it['tax_percent'] ?? 0).toString()) ?? 0.0;
                final total = double.tryParse((it['line_total'] ?? 0).toString()) ?? 0.0;

                final itTaxes = _resolveCnItemTaxes(
                  it,
                  billingTaxMode: billingTaxMode,
                  billingCountry: billingCountry,
                  originalSaleItem: _findSaleItem(originalSale, it),
                );
                final cgst = itTaxes['cgst'] ?? 0.0;
                final sgst = itTaxes['sgst'] ?? 0.0;
                final igst = itTaxes['igst'] ?? 0.0;
                final itTaxTotal = itTaxes['tax'] ?? 0.0;

                final isNonTaxable = taxPercent <= 0 && itTaxTotal <= 0;
                final displayTaxable = isNonTaxable ? 0.0 : taxable;

                final taxPctStr = taxPercent > 0
                    ? '${taxPercent % 1 == 0 ? taxPercent.toStringAsFixed(0) : taxPercent.toStringAsFixed(2)}%'
                    : '-';

                if (isDualGst) {
                  return [
                    '${index + 1}',
                    '${it['item_name'] ?? ''}',
                    qty.toStringAsFixed(2),
                    rate.toStringAsFixed(2),
                    displayTaxable.toStringAsFixed(2),
                    taxPctStr,
                    cgst > 0 ? cgst.toStringAsFixed(2) : '-',
                    sgst > 0 ? sgst.toStringAsFixed(2) : '-',
                    total.toStringAsFixed(2),
                  ];
                } else if (isInterStateGst) {
                  return [
                    '${index + 1}',
                    '${it['item_name'] ?? ''}',
                    qty.toStringAsFixed(2),
                    rate.toStringAsFixed(2),
                    displayTaxable.toStringAsFixed(2),
                    taxPctStr,
                    igst > 0 ? igst.toStringAsFixed(2) : '-',
                    total.toStringAsFixed(2),
                  ];
                } else {
                  return [
                    '${index + 1}',
                    '${it['item_name'] ?? ''}',
                    qty.toStringAsFixed(2),
                    rate.toStringAsFixed(2),
                    displayTaxable.toStringAsFixed(2),
                    taxPctStr,
                    itTaxTotal > 0 ? itTaxTotal.toStringAsFixed(2) : '-',
                    total.toStringAsFixed(2),
                  ];
                }
              }),
              headerStyle: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8.5),
              cellStyle: const pw.TextStyle(fontSize: 8),
              columnWidths: isDualGst
                  ? const {
                      0: pw.FixedColumnWidth(25),
                      1: pw.FlexColumnWidth(4),
                      2: pw.FixedColumnWidth(35),
                      3: pw.FixedColumnWidth(45),
                      4: pw.FixedColumnWidth(55),
                      5: pw.FixedColumnWidth(40),
                      6: pw.FixedColumnWidth(45),
                      7: pw.FixedColumnWidth(45),
                      8: pw.FixedColumnWidth(65),
                    }
                  : isInterStateGst
                      ? const {
                          0: pw.FixedColumnWidth(25),
                          1: pw.FlexColumnWidth(4),
                          2: pw.FixedColumnWidth(35),
                          3: pw.FixedColumnWidth(45),
                          4: pw.FixedColumnWidth(55),
                          5: pw.FixedColumnWidth(40),
                          6: pw.FixedColumnWidth(45),
                          7: pw.FixedColumnWidth(65),
                        }
                      : const {
                          0: pw.FixedColumnWidth(25),
                          1: pw.FlexColumnWidth(4),
                          2: pw.FixedColumnWidth(35),
                          3: pw.FixedColumnWidth(45),
                          4: pw.FixedColumnWidth(55),
                          5: pw.FixedColumnWidth(45),
                          6: pw.FixedColumnWidth(50),
                          7: pw.FixedColumnWidth(65),
                        },
              cellAlignment: pw.Alignment.centerRight,
              cellAlignments: {
                0: pw.Alignment.center,
                1: pw.Alignment.centerLeft,
              },
            ),
            pw.SizedBox(height: 12),

            // Bottom Section
            pw.Row(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                pw.Expanded(
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                    children: [
                      pw.Container(
                        padding: const pw.EdgeInsets.all(10),
                        decoration: pw.BoxDecoration(
                          border: pw.Border.all(color: PdfColors.grey500),
                        ),
                        child: pw.Column(
                          crossAxisAlignment: pw.CrossAxisAlignment.start,
                          children: [
                            pw.Text(
                              'Amount in Words',
                              style: pw.TextStyle(fontWeight: pw.FontWeight.bold),
                            ),
                            pw.SizedBox(height: 5),
                            pw.Text(
                              _amountInWords(double.tryParse((creditNote['net_amount'] ?? 0).toString()) ?? 0.0),
                              style: const pw.TextStyle(fontSize: 9),
                            ),
                          ],
                        ),
                      ),
                      pw.SizedBox(height: 10),
                      pw.Text(
                        'Notes: ${creditNote['notes'] ?? ''}',
                        style: const pw.TextStyle(fontSize: 9, color: PdfColors.grey800),
                      ),
                    ],
                  ),
                ),
                pw.SizedBox(width: 12),
                pw.SizedBox(
                  width: 240,
                  child: pw.Container(
                    padding: const pw.EdgeInsets.all(8),
                    decoration: pw.BoxDecoration(
                      border: pw.Border.all(color: PdfColors.grey600),
                    ),
                    child: pw.Column(
                      children: [
                        _a4MetaCNRow('Total Qty Returned', '${double.tryParse((creditNote['total_qty'] ?? 0).toString())?.toStringAsFixed(2)}'),
                        _a4MetaCNRow('Taxable Value', derivedTaxableTotal.toStringAsFixed(2)),
                        if (derivedNonTaxableTotal > 0)
                          _a4MetaCNRow('Non-taxable Amount', derivedNonTaxableTotal.toStringAsFixed(2)),
                        if (isDualGst) ...[
                          if (derivedTotalCgst > 0)
                            _a4MetaCNRow('Total CGST', derivedTotalCgst.toStringAsFixed(2)),
                          if (derivedTotalSgst > 0)
                            _a4MetaCNRow('Total SGST', derivedTotalSgst.toStringAsFixed(2)),
                        ] else if (isInterStateGst) ...[
                          if (derivedTotalIgst > 0)
                            _a4MetaCNRow('Total IGST', derivedTotalIgst.toStringAsFixed(2)),
                        ] else ...[
                          for (final entry in groupedCnTaxes.entries)
                            _a4MetaCNRow('Total ${entry.key}', entry.value.toStringAsFixed(2)),
                        ],
                        _a4MetaCNRow('Total Tax', derivedTotalTax.toStringAsFixed(2)),
                        pw.Divider(),
                        pw.Row(
                          mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                          children: [
                            pw.Text('REFUND VALUE', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 10)),
                            pw.Text(
                              _money(double.tryParse((creditNote['net_amount'] ?? 0).toString()) ?? 0.0),
                              style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 11),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            pw.SizedBox(height: 24),
            pw.Row(
              children: [
                pw.Spacer(),
                pw.Expanded(
                  child: pw.Container(
                    height: 48,
                    padding: const pw.EdgeInsets.all(6),
                    decoration: pw.BoxDecoration(
                      border: pw.Border.all(color: PdfColors.grey500),
                    ),
                    child: pw.Align(
                      alignment: pw.Alignment.bottomCenter,
                      child: pw.Text(
                        'Authorized Signatory',
                        style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    }

    return document.save();
  }

  static pw.Widget _buildThermalCreditNoteReceipt(
      Map<String, dynamic> creditNote, PropertyInfo? property, pw.MemoryImage? logo,
      {pw.Font? fontRegular, pw.Font? fontBold}) {
    final regular = fontRegular ?? _cachedRegular ?? pw.Font.helvetica();
    final bold = fontBold ?? _cachedBold ?? pw.Font.helveticaBold();
    final bodyStyle =
        pw.TextStyle(font: regular, fontSize: 8.9, color: _thermalSecondary);
    final emphasisStyle =
        pw.TextStyle(font: bold, fontSize: 9.6, color: _thermalPrimary);
    final storeStyle =
        pw.TextStyle(font: bold, fontSize: 12.8, color: _thermalPrimary);
    final grandStyle =
        pw.TextStyle(font: bold, fontSize: 14, color: _thermalPrimary);

    final cnNo = creditNote['credit_note_no']?.toString() ?? '';
    final cnDateRaw = creditNote['credit_note_date']?.toString() ?? '';
    final cnDate = DateTimeService.instance.parseToConfiguredTimeZone(cnDateRaw);

    final originalSaleNo = creditNote['sale'] is Map
        ? (creditNote['sale']['sale_no']?.toString() ?? '')
        : '';
    final originalSaleDateRaw = creditNote['sale'] is Map
        ? (creditNote['sale']['sale_date']?.toString() ?? '')
        : '';
    final originalSaleDate = DateTimeService.instance.parseToConfiguredTimeZone(originalSaleDateRaw);

    final customerName = creditNote['customer_name']?.toString() ?? 'Walk-in Customer';
    final customerPhone = creditNote['customer_phone']?.toString() ?? '--';
    final customerGstin = creditNote['customer_gstin']?.toString() ?? '';

    final itemsList = (creditNote['items'] as List? ?? const []).cast<Map<String, dynamic>>();

    final originalSale = creditNote['sale'] is Map ? creditNote['sale'] as Map<String, dynamic> : null;
    final billingTaxMode = creditNote['billing_tax_mode']?.toString() ??
        creditNote['sale']?['billing_tax_mode']?.toString() ??
        creditNote['billingTaxMode']?.toString() ??
        originalSale?['billing_tax_mode']?.toString() ??
        'CGST_SGST';
    final billingCountry = creditNote['billing_country']?.toString() ??
        originalSale?['billing_country']?.toString() ??
        'India';
    final bool isIndia = CountryTaxHelper.isIndiaCountry(billingCountry);
    final String taxName = CountryTaxHelper.taxName(billingCountry, billingTaxMode);

    bool hasExplicitNonGst = false;
    for (final it in itemsList) {
      final taxes = _resolveCnItemTaxBreakup(
        it,
        billingTaxMode: billingTaxMode,
        billingCountry: billingCountry,
        originalSaleItem: _findSaleItem(originalSale, it),
      );
      for (final t in taxes) {
        final c = t.code.toUpperCase();
        final l = t.label.toUpperCase();
        if (c != 'CGST' && c != 'SGST' && c != 'UTGST' && c != 'IGST' && c != 'GST') {
          hasExplicitNonGst = true;
        }
        if (l.contains('SALES TAX') || l.contains('VAT') || l.contains('CITY') || l.contains('STATE') || l.contains('CESS')) {
          if (!l.contains('GST')) hasExplicitNonGst = true;
        }
      }
    }

    final bool isInterStateGst = isIndia && _isIgstMode(billingTaxMode) && !hasExplicitNonGst;
    final bool isDualGst = isIndia &&
        !isInterStateGst &&
        billingTaxMode != 'VAT' &&
        billingTaxMode != 'SALES_TAX' &&
        billingTaxMode != 'SINGLE' &&
        !hasExplicitNonGst;

    final Map<String, double> groupedCnTaxes = {};
    for (final it in itemsList) {
      final taxes = _resolveCnItemTaxBreakup(
        it,
        billingTaxMode: billingTaxMode,
        billingCountry: billingCountry,
        originalSaleItem: _findSaleItem(originalSale, it),
      );
      for (final t in taxes) {
        final label = t.label.isNotEmpty ? t.label : (t.code.isNotEmpty ? t.code : taxName);
        groupedCnTaxes[label] = (groupedCnTaxes[label] ?? 0.0) + t.taxAmount;
      }
    }

    double derivedTotalCgst = double.tryParse((creditNote['cgst_amount'] ?? 0).toString()) ?? 0.0;
    double derivedTotalSgst = double.tryParse((creditNote['sgst_amount'] ?? 0).toString()) ?? 0.0;
    double derivedTotalIgst = double.tryParse((creditNote['igst_amount'] ?? 0).toString()) ?? 0.0;
    double derivedTotalTax = double.tryParse((creditNote['total_tax'] ?? 0).toString()) ?? 0.0;
    double derivedTaxableTotal = 0.0;
    double derivedNonTaxableTotal = 0.0;
    double sumItemCgst = 0.0;
    double sumItemSgst = 0.0;
    double sumItemIgst = 0.0;
    double sumItemTax = 0.0;

    for (final it in itemsList) {
      final qty = double.tryParse((it['qty'] ?? 0).toString()) ?? 0.0;
      final rawTaxable = double.tryParse((it['taxable_amount'] ?? 0).toString()) ?? 0.0;
      final taxPercent = double.tryParse((it['tax_percent'] ?? 0).toString()) ?? 0.0;
      final itTaxes = _resolveCnItemTaxes(
        it,
        billingTaxMode: billingTaxMode,
        billingCountry: billingCountry,
        originalSaleItem: _findSaleItem(originalSale, it),
      );
      final itTax = itTaxes['tax'] ?? 0.0;

      if (taxPercent > 0 || itTax > 0) {
        derivedTaxableTotal += rawTaxable;
      } else if (qty > 0) {
        derivedNonTaxableTotal += rawTaxable > 0 ? rawTaxable : (double.tryParse((it['line_total'] ?? 0).toString()) ?? 0.0);
      }

      sumItemCgst += itTaxes['cgst'] ?? 0.0;
      sumItemSgst += itTaxes['sgst'] ?? 0.0;
      sumItemIgst += itTaxes['igst'] ?? 0.0;
      sumItemTax += itTax;
    }

    if (isDualGst) {
      if (derivedTotalCgst <= 0 && derivedTotalSgst <= 0) {
        derivedTotalCgst = sumItemCgst;
        derivedTotalSgst = sumItemSgst;
      }
    } else if (isInterStateGst) {
      if (derivedTotalIgst <= 0) {
        derivedTotalIgst = sumItemIgst;
      }
    } else {
      derivedTotalCgst = 0;
      derivedTotalSgst = 0;
      derivedTotalIgst = 0;
    }

    if (derivedTotalTax <= 0) {
      derivedTotalTax = sumItemTax > 0
          ? sumItemTax
          : (isDualGst
              ? (derivedTotalCgst + derivedTotalSgst)
              : (isInterStateGst ? derivedTotalIgst : groupedCnTaxes.values.fold(0.0, (s, a) => s + a)));
    }
    if (groupedCnTaxes.isEmpty && derivedTotalTax > 0) {
      groupedCnTaxes[taxName.isNotEmpty ? taxName : 'Tax'] = derivedTotalTax;
    }

    return pw.DefaultTextStyle(
      style: bodyStyle,
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.stretch,
        children: [
          pw.Center(
            child: pw.Column(
              children: [
                pw.Container(
                  width: logo == null ? 0 : 44,
                  height: logo == null ? 0 : 44,
                  margin: pw.EdgeInsets.only(bottom: logo == null ? 0 : 4),
                  child: logo == null
                      ? null
                      : pw.Image(logo, fit: pw.BoxFit.contain),
                ),
                pw.Text(
                  property?.legalName.isNotEmpty == true
                      ? property!.legalName
                      : property?.propertyName ?? AppBrand.productName,
                  textAlign: pw.TextAlign.center,
                  style: storeStyle,
                ),
                if (property?.address != null && property!.address.isNotEmpty)
                  pw.Padding(
                    padding: const pw.EdgeInsets.only(top: 2),
                    child: pw.Text(
                      property.address,
                      textAlign: pw.TextAlign.center,
                    ),
                  ),
                if (property?.printMobile != false && (property?.mobile ?? '').isNotEmpty)
                  pw.Text(
                    'Phone: ${property!.mobile}',
                    textAlign: pw.TextAlign.center,
                  ),
                if (property?.printEmail != false && (property?.email ?? '').isNotEmpty)
                  pw.Text(
                    'Email: ${property!.email}',
                    textAlign: pw.TextAlign.center,
                  ),
                if (property?.printWebsite != false && (property?.website ?? '').isNotEmpty)
                  pw.Text(
                    'Website: ${property!.website}',
                    textAlign: pw.TextAlign.center,
                  ),
                if ((property?.gstNo ?? '').isNotEmpty)
                  pw.Text(
                    '${_taxIdLabel()}: ${property!.gstNo}',
                    textAlign: pw.TextAlign.center,
                  ),
                if ((property?.panNo ?? '').isNotEmpty)
                  pw.Text(
                    '${_businessRegLabel()}: ${property!.panNo}',
                    textAlign: pw.TextAlign.center,
                  ),
                if ((property?.drugLicenseNo ?? '').isNotEmpty)
                  pw.Text(
                    'DL No: ${property!.drugLicenseNo}',
                    textAlign: pw.TextAlign.center,
                  ),
                pw.SizedBox(height: 4),
                pw.Text(
                  'CREDIT NOTE',
                  style: emphasisStyle.copyWith(fontSize: 11),
                ),
                pw.Text(
                  isIndia ? 'GST COMPLIANT' : 'TAX COMPLIANT',
                  style: bodyStyle.copyWith(fontSize: 7.5),
                ),
              ],
            ),
          ),
          pw.SizedBox(height: 6),
          pw.Divider(color: _thermalDivider, thickness: 0.8),
          
          // CN and Sale Details
          _thermalRow('CN No:', cnNo, bold: true),
          _thermalRow('CN Date:', formatTzDate(cnDate)),
          _thermalRow('Orig Bill No:', originalSaleNo),
          _thermalRow('Orig Bill Date:', formatTzDate(originalSaleDate)),
          pw.Divider(color: _thermalDivider, thickness: 0.8),

          // Customer Details
          if (customerName.isNotEmpty) _thermalRow('Customer:', customerName),
          if (customerPhone != '--') _thermalRow('Phone:', customerPhone),
          if (customerGstin.isNotEmpty && customerGstin.toUpperCase() != 'URD' && customerGstin.toUpperCase() != 'N/A')
            _thermalRow('${_taxIdLabel()}:', customerGstin),
          pw.Divider(color: _thermalDivider, thickness: 0.8),

          // Table Header
          pw.Row(
            children: [
              pw.Expanded(child: pw.Text('Item Description', style: emphasisStyle)),
              pw.Container(width: 35, alignment: pw.Alignment.centerRight, child: pw.Text('Qty', style: emphasisStyle)),
              pw.Container(width: 45, alignment: pw.Alignment.centerRight, child: pw.Text('Rate', style: emphasisStyle)),
              pw.Container(width: 50, alignment: pw.Alignment.centerRight, child: pw.Text('Total', style: emphasisStyle)),
            ],
          ),
          pw.Divider(color: _thermalDivider, thickness: 0.5),

          // Items List
          ...itemsList.map((it) {
            final name = it['item_name'] ?? '';
            final qty = double.tryParse((it['qty'] ?? 0).toString()) ?? 0.0;
            final rate = double.tryParse((it['rate'] ?? 0).toString()) ?? 0.0;
            final total = double.tryParse((it['line_total'] ?? 0).toString()) ?? 0.0;

            return pw.Padding(
              padding: const pw.EdgeInsets.symmetric(vertical: 2),
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Text(name, style: emphasisStyle.copyWith(fontSize: 8.5)),
                  pw.Row(
                    children: [
                      pw.Spacer(),
                      pw.Container(
                        width: 35,
                        alignment: pw.Alignment.centerRight,
                        child: pw.Text(qty.toStringAsFixed(2)),
                      ),
                      pw.Container(
                        width: 45,
                        alignment: pw.Alignment.centerRight,
                        child: pw.Text(rate.toStringAsFixed(2)),
                      ),
                      pw.Container(
                        width: 50,
                        alignment: pw.Alignment.centerRight,
                        child: pw.Text(total.toStringAsFixed(2)),
                      ),
                    ],
                  ),
                ],
              ),
            );
          }),

          pw.Divider(color: _thermalDivider, thickness: 0.8),

          // Totals
          _thermalRow('Total Qty Returned:', '${double.tryParse((creditNote['total_qty'] ?? 0).toString())?.toStringAsFixed(2)}'),
          _thermalRow('Taxable Value:', derivedTaxableTotal.toStringAsFixed(2)),
          if (derivedNonTaxableTotal > 0)
            _thermalRow('Non-taxable Amount:', derivedNonTaxableTotal.toStringAsFixed(2)),
          if (isDualGst) ...[
            if (derivedTotalCgst > 0) _thermalRow('Total CGST:', derivedTotalCgst.toStringAsFixed(2)),
            if (derivedTotalSgst > 0) _thermalRow('Total SGST/UTGST:', derivedTotalSgst.toStringAsFixed(2)),
          ] else if (isInterStateGst) ...[
            if (derivedTotalIgst > 0) _thermalRow('Total IGST:', derivedTotalIgst.toStringAsFixed(2)),
          ] else ...[
            for (final entry in groupedCnTaxes.entries)
              _thermalRow('${entry.key}:', entry.value.toStringAsFixed(2)),
          ],
          _thermalRow('Total Tax:', derivedTotalTax.toStringAsFixed(2)),
          pw.Divider(color: _thermalDivider, thickness: 0.5),

          // Grand Total / Refund
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text('REFUND VALUE:', style: emphasisStyle.copyWith(fontSize: 11)),
              pw.Text(
                _money(double.tryParse((creditNote['net_amount'] ?? 0).toString()) ?? 0.0),
                style: grandStyle,
              ),
            ],
          ),
          pw.Divider(color: _thermalDivider, thickness: 0.8),

          // Amount in Words & Notes
          pw.Text('Amount in Words:', style: emphasisStyle.copyWith(fontSize: 8)),
          pw.Text(_amountInWords(double.tryParse((creditNote['net_amount'] ?? 0).toString()) ?? 0.0), style: bodyStyle.copyWith(fontSize: 8)),
          if ((creditNote['notes'] ?? '').toString().isNotEmpty) ...[
            pw.SizedBox(height: 4),
            pw.Text('Notes: ${creditNote['notes']}', style: bodyStyle.copyWith(fontSize: 8)),
          ],
          
          pw.SizedBox(height: 15),
          pw.Center(
            child: pw.Text('Authorized Signatory', style: emphasisStyle.copyWith(fontSize: 8)),
          ),
          pw.SizedBox(height: 10),
          pw.Center(
            child: pw.Text('Thank You', style: emphasisStyle.copyWith(fontSize: 9)),
          ),
        ],
      ),
    );
  }

  static pw.Widget _thermalRow(String label, String value, {bool bold = false}) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 1),
      child: pw.Row(
        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
        children: [
          pw.Text(label, style: bold ? pw.TextStyle(fontWeight: pw.FontWeight.bold) : null),
          pw.Text(value, style: bold ? pw.TextStyle(fontWeight: pw.FontWeight.bold) : null),
        ],
      ),
    );
  }

  static pw.Widget _a4MetaCNRow(String label, String value) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 2),
      child: pw.Row(
        children: [
          pw.Text(
            '$label: ',
            style: pw.TextStyle(fontSize: 8.8, fontWeight: pw.FontWeight.bold),
          ),
          pw.Expanded(
            child: pw.Text(
              value,
              style: const pw.TextStyle(fontSize: 8.8),
              textAlign: pw.TextAlign.right,
            ),
          ),
        ],
      ),
    );
  }

  static String _titleCase(String value) {
    return value
        .split(' ')
        .where((part) => part.isNotEmpty)
        .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
        .join(' ');
  }

  static Future<void> printRefundReceipt({
    required Map<String, dynamic> order,
    required PropertyInfo? property,
    required double refundAmt,
    required String refundTxnId,
    required String refundedAt,
    required String pmDetails,
    required String gateway,
    String? creditNoteNo,
  }) async {
    final pdfBytes = await buildRefundReceiptPdf(
      order: order,
      property: property,
      refundAmt: refundAmt,
      refundTxnId: refundTxnId,
      refundedAt: refundedAt,
      pmDetails: pmDetails,
      gateway: gateway,
      creditNoteNo: creditNoteNo,
    );
    await Printing.layoutPdf(name: 'Refund_${order['sale_no'] ?? refundTxnId}', onLayout: (_) async => pdfBytes);
  }

  static Future<Uint8List> buildRefundReceiptPdf({
    required Map<String, dynamic> order,
    required PropertyInfo? property,
    required double refundAmt,
    required String refundTxnId,
    required String refundedAt,
    required String pmDetails,
    required String gateway,
    String? creditNoteNo,
  }) async {
    final fonts = await getInvoiceFonts();
    final document = pw.Document(
      theme: pw.ThemeData.withFont(
        base: fonts.regular,
        bold: fonts.bold,
        italic: fonts.italic,
        boldItalic: fonts.boldItalic,
      ),
    );
    final pageFormat = _thermalSheetFor('THERMAL_80');
    final formattedDate = refundedAt.isNotEmpty ? refundedAt : DateTimeService.instance.formatNow('dd-MMM-yyyy hh:mm a');

    document.addPage(
      pw.MultiPage(
        pageFormat: pageFormat,
        build: (_) => [
          pw.Column(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              pw.Center(
                child: pw.Column(
                  children: [
                    pw.Text(
                      property?.propertyName ?? AppBrand.companyName,
                      style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 11),
                    ),
                    if (property?.address != null && property!.address.isNotEmpty)
                      pw.Text(property.address, style: const pw.TextStyle(fontSize: 7.5), textAlign: pw.TextAlign.center),
                    if (property?.printMobile != false && property?.mobile != null && property!.mobile.isNotEmpty)
                      pw.Text('Phone: ${property.mobile}', style: const pw.TextStyle(fontSize: 7.5)),
                    if (property?.printEmail != false && property?.email != null && property!.email.isNotEmpty)
                      pw.Text('Email: ${property.email}', style: const pw.TextStyle(fontSize: 7.5)),
                    if (property?.printWebsite != false && property?.website != null && property!.website.isNotEmpty)
                      pw.Text('Website: ${property.website}', style: const pw.TextStyle(fontSize: 7.5)),
                    if (property?.gstNo != null && property!.gstNo.isNotEmpty)
                      pw.Text('${_taxIdLabel()}: ${property.gstNo}', style: const pw.TextStyle(fontSize: 7.5)),
                    if (property?.panNo != null && property!.panNo.isNotEmpty)
                      pw.Text('${_businessRegLabel()}: ${property.panNo}', style: const pw.TextStyle(fontSize: 7.5)),
                  ],
                ),
              ),
              pw.SizedBox(height: 6),
              pw.Center(
                child: pw.Text(
                  'ONLINE REFUND RECEIPT',
                  style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9.5),
                ),
              ),
              pw.SizedBox(height: 4),
              _thermalDividerWidget(),
              pw.SizedBox(height: 4),
              
              _thermalReceiptRow('Refund Date:', formattedDate),
              _thermalReceiptRow('Refund Txn ID:', refundTxnId),
              if (order['status'] == 'CANCELLED')
                _thermalReceiptRow('Order No:', '#${order['id'] ?? 'N/A'}')
              else if (order['status'] == 'DELIVERED')
                _thermalReceiptRow('Bill No:', '${order['bill_no'] ?? order['id'] ?? 'N/A'}')
              else
                _thermalReceiptRow('Original Order ID:', '#${order['id'] ?? 'N/A'}'),
              if (creditNoteNo != null && creditNoteNo.isNotEmpty && creditNoteNo != 'N/A')
                _thermalReceiptRow('Credit Note No:', creditNoteNo),
              _thermalReceiptRow('Gateway Provider:', gateway),
              _thermalReceiptRow('Payment Method:', pmDetails),
              
              pw.SizedBox(height: 4),
              _thermalDividerWidget(),
              pw.SizedBox(height: 4),
              
              pw.Text('Customer Info:', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8)),
              pw.SizedBox(height: 2),
              pw.Text('Name: ${order['customer_name'] ?? 'N/A'}', style: const pw.TextStyle(fontSize: 7.5)),
              pw.Text('Phone: ${order['customer_phone'] ?? 'N/A'}', style: const pw.TextStyle(fontSize: 7.5)),
              if (order['customer_address'] != null && order['customer_address'].toString().isNotEmpty)
                pw.Text('Address: ${order['customer_address']}', style: const pw.TextStyle(fontSize: 7.5)),
                
              pw.SizedBox(height: 4),
              _thermalDividerWidget(),
              pw.SizedBox(height: 4),

              _thermalReceiptRow('Original Amount Paid:', CurrencyService.format(double.tryParse(order['net_amount']?.toString() ?? '0.0') ?? 0.0)),
              _thermalReceiptRow('Refunded Amount:', CurrencyService.format(refundAmt), isBold: true),
              
              pw.SizedBox(height: 6),
              _thermalDividerWidget(),
              pw.SizedBox(height: 6),
              
              pw.Center(
                child: pw.Column(
                  children: [
                    pw.Text(
                      'The refund amount will be credited back to your source account/card/UPI within 3 business days.',
                      style: pw.TextStyle(fontSize: 6.8, fontStyle: pw.FontStyle.italic),
                      textAlign: pw.TextAlign.center,
                    ),
                    pw.SizedBox(height: 4),
                    pw.Text(
                      'Thank you for your business.',
                      style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 7.5),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );

    return document.save();
  }

  static pw.Widget _thermalDividerWidget() {
    return pw.Container(
      height: 1,
      decoration: const pw.BoxDecoration(
        border: pw.Border(
          bottom: pw.BorderSide(width: 0.8, style: pw.BorderStyle.dashed, color: PdfColors.black),
        ),
      ),
    );
  }

  static pw.Widget _thermalReceiptRow(String label, String value, {bool isBold = false}) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 1.5),
      child: pw.Row(
        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
        children: [
          pw.Text(label, style: pw.TextStyle(fontSize: 7.5, fontWeight: isBold ? pw.FontWeight.bold : pw.FontWeight.normal)),
          pw.Text(value, style: pw.TextStyle(fontSize: 7.5, fontWeight: isBold ? pw.FontWeight.bold : pw.FontWeight.normal)),
        ],
      ),
    );
  }

  static pw.Widget _buildScissorsIcon() {
    return pw.Container(
      width: 16,
      height: 8,
      child: pw.Stack(
        alignment: pw.Alignment.center,
        children: [
          pw.Positioned(
            left: 0,
            top: 0,
            child: pw.Container(
              width: 4,
              height: 4,
              decoration: pw.BoxDecoration(
                shape: pw.BoxShape.circle,
                border: pw.Border.all(width: 0.8, color: PdfColors.black),
              ),
            ),
          ),
          pw.Positioned(
            left: 0,
            bottom: 0,
            child: pw.Container(
              width: 4,
              height: 4,
              decoration: pw.BoxDecoration(
                shape: pw.BoxShape.circle,
                border: pw.Border.all(width: 0.8, color: PdfColors.black),
              ),
            ),
          ),
          pw.Positioned(
            left: 3,
            top: 1.5,
            child: pw.Transform.rotate(
              angle: 0.25,
              child: pw.Container(
                width: 10,
                height: 0.8,
                color: PdfColors.black,
              ),
            ),
          ),
          pw.Positioned(
            left: 3,
            bottom: 1.5,
            child: pw.Transform.rotate(
              angle: -0.25,
              child: pw.Container(
                width: 10,
                height: 0.8,
                color: PdfColors.black,
              ),
            ),
          ),
        ],
      ),
    );
  }

  static pw.Widget _buildCutLineWithScissors() {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 4),
      child: pw.Row(
        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
        children: [
          pw.Expanded(
            child: pw.Divider(
              height: 0,
              thickness: 0.7,
              borderStyle: pw.BorderStyle.dashed,
              color: PdfColors.black,
            ),
          ),
          pw.Padding(
            padding: const pw.EdgeInsets.symmetric(horizontal: 6),
            child: _buildScissorsIcon(),
          ),
          pw.Expanded(
            child: pw.Divider(
              height: 0,
              thickness: 0.7,
              borderStyle: pw.BorderStyle.dashed,
              color: PdfColors.black,
            ),
          ),
        ],
      ),
    );
  }

  static pw.Widget _buildThermalVoucherTicketEmbedded(
    SaleOrder order,
    List<dynamic> vouchers,
    pw.Font regular,
    pw.Font bold,
    PropertyInfo? property, {
    required bool isCustomerCopy,
  }) {
    if (vouchers.isEmpty) return pw.SizedBox();

    final firstVoucher = Map<String, dynamic>.from(vouchers.first as Map);
    final bodyStyle = pw.TextStyle(font: regular, fontSize: 8.5, color: _thermalSecondary);
    final boldStyle = pw.TextStyle(font: bold, fontSize: 8.5, color: _thermalPrimary);
    final titleStyle = pw.TextStyle(font: bold, fontSize: 10.0, color: _thermalPrimary);

    final campaignName = firstVoucher['campaign_name']?.toString() ?? 'Lucky Draw';
    final campaignDesc = firstVoucher['campaign_description']?.toString() ?? '';
    final customerPhone = firstVoucher['customer_phone']?.toString() ?? '--';
    final customerName = firstVoucher['customer_name']?.toString() ?? 'Walk-in';
    final billNo = order.saleNo;

    // Group voucher codes
    final List<String> codes = vouchers.map((v) {
      final vMap = Map<String, dynamic>.from(v as Map);
      return (vMap['code'] ?? vMap['voucher_code'] ?? '').toString();
    }).where((c) => c.isNotEmpty).toList();

    // Store Info
    final String storeName = property?.propertyName ?? '';
    final String storeAddress = property?.address ?? '';
    final String storeCity = property?.city ?? '';
    final String storePin = property?.pinCode ?? '';
    final String storePhone = property?.printMobile != false ? (property?.mobile ?? '') : '';
    final String cityPin = '$storeCity $storePin'.trim();

    return pw.Column(
      crossAxisAlignment: pw.CrossAxisAlignment.stretch,
      children: [
        _buildCutLineWithScissors(),
        pw.SizedBox(height: 4),
        // Rounded grey container with thin border - watermark style background
        pw.Container(
          padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: pw.BoxDecoration(
            color: PdfColors.grey100, // Halftone background watermark representation
            borderRadius: pw.BorderRadius.circular(6),
            border: pw.Border.all(color: PdfColors.grey300, width: 0.8),
          ),
          child: pw.Column(
            crossAxisAlignment: pw.CrossAxisAlignment.stretch,
            children: [
              if (storeName.isNotEmpty) ...[
                pw.Text(
                  storeName.toUpperCase(),
                  style: pw.TextStyle(font: bold, fontSize: 9.5, color: _thermalPrimary),
                  textAlign: pw.TextAlign.center,
                ),
                pw.SizedBox(height: 1.5),
              ],
              if (storeAddress.isNotEmpty) ...[
                pw.Text(
                  storeAddress,
                  style: pw.TextStyle(font: regular, fontSize: 7.0, color: _thermalSecondary),
                  textAlign: pw.TextAlign.center,
                ),
                pw.SizedBox(height: 1.5),
              ],
              if (cityPin.isNotEmpty) ...[
                pw.Text(
                  cityPin,
                  style: pw.TextStyle(font: regular, fontSize: 7.0, color: _thermalSecondary),
                  textAlign: pw.TextAlign.center,
                ),
                pw.SizedBox(height: 1.5),
              ],
              if (storePhone.isNotEmpty) ...[
                pw.Text(
                  'Phone: $storePhone',
                  style: pw.TextStyle(font: regular, fontSize: 7.0, color: _thermalSecondary),
                  textAlign: pw.TextAlign.center,
                ),
                pw.SizedBox(height: 3),
              ],
              pw.Text(
                isCustomerCopy ? 'LUCKY DRAW TICKET (CUSTOMER COPY)' : 'LUCKY DRAW TICKET (STORE COPY)',
                style: titleStyle,
                textAlign: pw.TextAlign.center,
              ),
              if (campaignDesc.isNotEmpty) ...[
                pw.SizedBox(height: 3),
                pw.Text(
                  campaignDesc,
                  style: pw.TextStyle(font: regular, fontSize: 7.5, color: _thermalSecondary),
                  textAlign: pw.TextAlign.center,
                ),
              ],
              pw.SizedBox(height: 6),
              pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  pw.Text('Campaign:', style: boldStyle),
                  pw.Text(campaignName, style: bodyStyle),
                ],
              ),
              pw.SizedBox(height: 3),
              pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  pw.Text('Bill No:', style: boldStyle),
                  pw.Text(billNo, style: bodyStyle),
                ],
              ),
              pw.SizedBox(height: 3),
              pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  pw.Text('Customer Name:', style: boldStyle),
                  pw.Text(customerName, style: bodyStyle),
                ],
              ),
              pw.SizedBox(height: 3),
              pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  pw.Text('Customer Phone:', style: boldStyle),
                  pw.Text(customerPhone, style: bodyStyle),
                ],
              ),
              pw.SizedBox(height: 4),
              pw.Divider(height: 0, thickness: 0.5, color: PdfColors.grey300),
              pw.SizedBox(height: 4),
              pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  pw.Text('Ticket Code:', style: boldStyle),
                  pw.Text(codes.isNotEmpty ? codes.first : 'LD-A7X9-123', style: pw.TextStyle(font: bold, fontSize: 10.0, color: _thermalPrimary)),
                ],
              ),
              pw.SizedBox(height: 6),
              if (isCustomerCopy)
                pw.Text(
                  'Keep this bill safe to claim your prize!',
                  style: pw.TextStyle(font: regular, fontSize: 7.5, color: _thermalSecondary),
                  textAlign: pw.TextAlign.center,
                )
              else
                pw.Padding(
                  padding: const pw.EdgeInsets.only(top: 8),
                  child: pw.Row(
                    mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                    children: [
                      pw.Text('Customer: _________', style: pw.TextStyle(font: regular, fontSize: 7.5, color: _thermalSecondary)),
                      pw.Text('Cashier: _________', style: pw.TextStyle(font: regular, fontSize: 7.5, color: _thermalSecondary)),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  static Future<Uint8List> buildKotPdf({
    required Map<String, dynamic> kot,
    required List<dynamic> items,
    required String locationName,
    Map<String, dynamic>? kotTemplateConfig,
    SystemSettings? settings,
  }) async {
    final pdf = await createDocument();
    final cfg = kotTemplateConfig ?? settings?.kotTemplateConfig ?? {};

    final String kottypeLower = (kot['kottype'] ?? '').toString().toLowerCase();
    final String serviceTypeLower = (kot['service_type'] ?? '').toString().toLowerCase();
    final String remarksLower = (kot['remarks'] ?? '').toString().toLowerCase();
    final bool isNc = kottypeLower == 'nc' || serviceTypeLower.contains('nc') || remarksLower.contains('nc');

    final String rawHeader = (cfg['header_title']?.toString() ?? '').trim();
    final String headerTitle = rawHeader.isNotEmpty ? rawHeader : 'KITCHEN ORDER TICKET';
    final String footerNote = (cfg['footer_note']?.toString() ?? '').trim();

    final bool showStation = cfg['show_station'] ?? true;
    final bool showTable = cfg['show_table'] ?? true;
    final bool showGuests = cfg['show_guests'] ?? true;
    final bool showWaiter = cfg['show_waiter'] ?? true;
    final bool showTimestamp = cfg['show_timestamp'] ?? true;
    final bool showNotes = cfg['show_notes'] ?? true;
    final bool showBrand = cfg['show_brand'] ?? true;
    final bool showCutLine = cfg['show_cut_line'] ?? true;
    final String fontSizeSetting = (cfg['font_size'] ?? 'MEDIUM').toString().toUpperCase();

    double scale = 1.0;
    if (fontSizeSetting == 'SMALL') scale = 0.85;
    if (fontSizeSetting == 'LARGE') scale = 1.25;

    final String tableName = isNc ? 'NC Order' : (kot['table']?['table_name'] ?? kot['table_name'] ?? 'Takeaway');
    final String subHeader = isNc ? '*** NC ORDER (NO CHARGE) ***' : '*** PACKING K O T ***';
    final String nowStr = DateTime.now().toString().substring(0, 16);
    final String kotNo = (kot['kot_number'] ?? kot['kot_no'] ?? '#KOT-${kot['id']}').toString();
    final String waiterName = (kot['waiter_name'] ?? kot['server_name'] ?? kot['captain_name'] ?? '').toString();
    final String guestsCount = (kot['guest_count'] ?? kot['pax'] ?? '').toString();

    double totalQty = 0;
    for (final item in items) {
      totalQty += double.tryParse(item['quantity']?.toString() ?? item['qty']?.toString() ?? '0') ?? 0.0;
    }

    pdf.addPage(
      pw.Page(
        pageFormat: const PdfPageFormat(80 * PdfPageFormat.mm, double.infinity, marginAll: 4 * PdfPageFormat.mm),
        build: (pw.Context context) {
          return pw.Column(
            crossAxisAlignment: pw.CrossAxisAlignment.stretch,
            children: [
              pw.Center(
                child: pw.Text(
                  headerTitle,
                  style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 13 * scale),
                ),
              ),
              if (showStation && locationName.isNotEmpty)
                pw.Container(
                  margin: pw.EdgeInsets.symmetric(vertical: 3 * scale),
                  padding: pw.EdgeInsets.symmetric(horizontal: 8 * scale, vertical: 3 * scale),
                  decoration: pw.BoxDecoration(
                    border: pw.Border.all(color: PdfColors.black, width: 1.5),
                    borderRadius: const pw.BorderRadius.all(pw.Radius.circular(4)),
                  ),
                  child: pw.Center(
                    child: pw.Text(
                      'LOCATION / STATION: ${locationName.toUpperCase()}',
                      style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 11.5 * scale, color: PdfColors.black),
                    ),
                  ),
                ),
              pw.Center(
                child: pw.Text(
                  subHeader,
                  style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 11 * scale),
                ),
              ),
              pw.SizedBox(height: 6 * scale),
              pw.Divider(thickness: 1, borderStyle: pw.BorderStyle.dashed),
              pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  if (showTable)
                    pw.Text('TABLE: $tableName', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 12 * scale)),
                  pw.Text('KOT: $kotNo', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9 * scale)),
                ],
              ),
              if ((showWaiter && waiterName.isNotEmpty) || (showGuests && guestsCount.isNotEmpty))
                pw.Row(
                  mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                  children: [
                    if (showWaiter && waiterName.isNotEmpty)
                      pw.Text('Server: $waiterName', style: pw.TextStyle(fontSize: 8.5 * scale)),
                    if (showGuests && guestsCount.isNotEmpty)
                      pw.Text('Guests: $guestsCount', style: pw.TextStyle(fontSize: 8.5 * scale)),
                  ],
                ),
              if (showTimestamp)
                pw.Text('Time: $nowStr', style: pw.TextStyle(fontSize: 9 * scale)),
              pw.Divider(thickness: 1, borderStyle: pw.BorderStyle.dashed),
              pw.Row(
                children: [
                  pw.SizedBox(width: 32 * scale, child: pw.Text('QTY', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 10 * scale))),
                  pw.Expanded(child: pw.Text('ITEM DESCRIPTION', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 10 * scale))),
                ],
              ),
              pw.Divider(thickness: 0.5),
              ...items.map((item) {
                final double q = double.tryParse(item['quantity']?.toString() ?? item['qty']?.toString() ?? '0') ?? 0.0;
                final String qtyStr = (q % 1 == 0) ? q.toInt().toString() : q.toStringAsFixed(1);
                final String itemBrand = (item['brand'] ?? item['brand_name'] ?? item['item_brand'] ?? item['item']?['brand'] ?? '').toString().trim();
                final String rawName = (item['item_name'] ?? item['itemName'] ?? '').toString();
                final String displayName = (showBrand && itemBrand.isNotEmpty) ? '$rawName ($itemBrand)' : rawName;
                final String remark = (item['notes'] ?? item['item_remark'] ?? '').toString();

                return pw.Padding(
                  padding: pw.EdgeInsets.symmetric(vertical: 3 * scale),
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Row(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.SizedBox(
                            width: 32 * scale,
                            child: pw.Text(
                              '[ $qtyStr ]',
                              style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 12 * scale),
                            ),
                          ),
                          pw.Expanded(
                            child: pw.Text(
                              displayName,
                              style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 11 * scale),
                            ),
                          ),
                        ],
                      ),
                      if (showNotes && remark.isNotEmpty)
                        pw.Padding(
                          padding: pw.EdgeInsets.only(left: 32 * scale, top: 1),
                          child: pw.Text('* Note: $remark', style: pw.TextStyle(fontSize: 9 * scale, fontStyle: pw.FontStyle.italic)),
                        ),
                    ],
                  ),
                );
              }),
              pw.Divider(thickness: 1, borderStyle: pw.BorderStyle.dashed),
              pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  pw.Text('Total Qty:', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 10 * scale)),
                  pw.Text((totalQty % 1 == 0) ? totalQty.toInt().toString() : totalQty.toStringAsFixed(1),
                      style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 12 * scale)),
                ],
              ),
              if (footerNote.isNotEmpty) ...[
                pw.SizedBox(height: 4 * scale),
                pw.Center(
                  child: pw.Text(
                    footerNote,
                    style: pw.TextStyle(fontSize: 8.5 * scale, fontStyle: pw.FontStyle.italic),
                  ),
                ),
              ],
              if (showCutLine) ...[
                pw.SizedBox(height: 10 * scale),
                pw.Row(
                  children: [
                    pw.Text('✂', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 11 * scale)),
                    pw.SizedBox(width: 4),
                    pw.Expanded(
                      child: pw.Divider(thickness: 1, borderStyle: pw.BorderStyle.dashed),
                    ),
                    pw.SizedBox(width: 4),
                    pw.Text('CUT HERE', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 8 * scale)),
                    pw.SizedBox(width: 4),
                    pw.Expanded(
                      child: pw.Divider(thickness: 1, borderStyle: pw.BorderStyle.dashed),
                    ),
                    pw.SizedBox(width: 4),
                    pw.Text('✂', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 11 * scale)),
                  ],
                ),
              ],
              pw.SizedBox(height: 6 * scale),
            ],
          );
        },
      ),
    );
    return pdf.save();
  }

  static Future<Uint8List> buildTokenTicketPdf({
    required SaleOrder order,
    required PropertyInfo? property,
    required String stationLocation,
    required List<SaleItem> stationItems,
    SystemSettings? settings,
    Map<String, dynamic>? tokenTemplateConfig,
    int copyCount = 1,
  }) async {
    final fonts = await getInvoiceFonts();
    final document = pw.Document(
      theme: pw.ThemeData.withFont(
        base: fonts.regular,
        bold: fonts.bold,
        italic: fonts.italic,
        boldItalic: fonts.boldItalic,
      ),
    );
    final regular = fonts.regular;
    final bold = fonts.bold;

    final config = tokenTemplateConfig ?? settings?.tokenTemplateConfig ?? {};
    final String headerTitle = (config['header_title']?.toString() ?? 'ORDER TOKEN').trim();
    final String subTitle = (config['sub_title']?.toString() ?? 'PLEASE WAIT FOR YOUR TURN').trim();
    final String counterTitle = (config['counter_title']?.toString() ?? 'COUNTER #1').trim();
    final String footerNote = (config['footer_note']?.toString() ?? 'Present this token when collecting your order').trim();
    final String badgeStyle = (config['badge_style']?.toString() ?? 'INVERTED_BOX').trim();
    final String fontSizeMode = (config['font_size']?.toString() ?? 'MEDIUM').trim();
    final String paperWidthMode = (config['paper_width']?.toString() ?? '80mm').trim();

    final bool showStoreName = config['show_store_name'] != false;
    final bool showBigNumber = config['show_big_number'] != false;
    final bool showOrderNo = config['show_order_no'] != false;
    final bool showTimestamp = config['show_timestamp'] != false;
    final bool showCounter = config['show_counter'] != false;
    final bool showCustomer = config['show_customer'] != false;
    final bool showItemsSummary = config['show_items_summary'] != false;
    final bool showItemCount = config['show_item_count'] != false;
    final bool showBarcode = config['show_barcode'] != false;
    final bool showCutLine = config['show_cut_line'] != false;

    final double fontScale = fontSizeMode == 'LARGE'
        ? 1.2
        : (fontSizeMode == 'SMALL' ? 0.85 : 1.0);

    final pageFormat = paperWidthMode == '58mm'
        ? const PdfPageFormat(58 * PdfPageFormat.mm, double.infinity, marginAll: 3 * PdfPageFormat.mm)
        : _thermalSheetFor(order.billFormat);

    final tokenNoStr = (order.tokenNo ?? '').trim().isNotEmpty
        ? order.tokenNo!.trim()
        : 'TK-${(order.orderId ?? 101).toString().padLeft(3, '0')}';

    pw.Widget buildTokenBadge() {
      if (badgeStyle == 'BORDER_BOX') {
        return pw.Container(
          padding: pw.EdgeInsets.symmetric(vertical: 8 * fontScale, horizontal: 12),
          decoration: pw.BoxDecoration(
            border: pw.Border.all(color: PdfColors.black, width: 2),
            borderRadius: const pw.BorderRadius.all(pw.Radius.circular(6)),
          ),
          child: pw.Column(
            children: [
              pw.Text(
                'TOKEN NUMBER',
                style: pw.TextStyle(font: bold, fontSize: 9 * fontScale, color: PdfColors.grey800, letterSpacing: 1.2),
              ),
              pw.SizedBox(height: 3),
              pw.Text(
                tokenNoStr,
                style: pw.TextStyle(font: bold, fontSize: 28 * fontScale, color: PdfColors.black),
              ),
            ],
          ),
        );
      } else if (badgeStyle == 'CIRCLE') {
        return pw.Container(
          padding: pw.EdgeInsets.symmetric(vertical: 10 * fontScale, horizontal: 16),
          decoration: pw.BoxDecoration(
            shape: pw.BoxShape.circle,
            border: pw.Border.all(color: PdfColors.black, width: 2.5),
          ),
          child: pw.Column(
            children: [
              pw.Text(
                'TOKEN',
                style: pw.TextStyle(font: bold, fontSize: 8 * fontScale, color: PdfColors.grey800),
              ),
              pw.Text(
                tokenNoStr,
                style: pw.TextStyle(font: bold, fontSize: 26 * fontScale, color: PdfColors.black),
              ),
            ],
          ),
        );
      } else if (badgeStyle == 'MINIMAL') {
        return pw.Container(
          padding: pw.EdgeInsets.symmetric(vertical: 6 * fontScale, horizontal: 10),
          decoration: const pw.BoxDecoration(
            border: pw.Border(
              top: pw.BorderSide(color: PdfColors.black, width: 1.5),
              bottom: pw.BorderSide(color: PdfColors.black, width: 1.5),
            ),
          ),
          child: pw.Column(
            children: [
              pw.Text(
                'TOKEN NO: $tokenNoStr',
                style: pw.TextStyle(font: bold, fontSize: 22 * fontScale, color: PdfColors.black),
              ),
            ],
          ),
        );
      } else {
        // INVERTED_BOX
        return pw.Container(
          padding: pw.EdgeInsets.symmetric(vertical: 8 * fontScale, horizontal: 12),
          decoration: const pw.BoxDecoration(
            color: PdfColors.black,
            borderRadius: pw.BorderRadius.all(pw.Radius.circular(6)),
          ),
          child: pw.Column(
            children: [
              pw.Text(
                'TOKEN NUMBER',
                style: pw.TextStyle(font: bold, fontSize: 9 * fontScale, color: PdfColors.white, letterSpacing: 1.2),
              ),
              pw.SizedBox(height: 3),
              pw.Text(
                tokenNoStr,
                style: pw.TextStyle(font: bold, fontSize: 28 * fontScale, color: PdfColors.white),
              ),
            ],
          ),
        );
      }
    }

    for (int c = 0; c < math.max(1, copyCount); c++) {
      document.addPage(
        pw.MultiPage(
          pageFormat: pageFormat,
          margin: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 8),
          build: (_) => [
            pw.DefaultTextStyle(
              style: pw.TextStyle(font: regular, fontSize: 9 * fontScale, color: PdfColors.black),
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                children: [
                  // 1. SHOP HEADER
                  if (showStoreName) ...[
                    pw.Center(
                      child: pw.Text(
                        property?.propertyName.trim().isNotEmpty == true
                            ? property!.propertyName.trim().toUpperCase()
                            : AppBrand.productName.toUpperCase(),
                        style: pw.TextStyle(font: bold, fontSize: 12 * fontScale, color: PdfColors.black),
                        textAlign: pw.TextAlign.center,
                      ),
                    ),
                    pw.SizedBox(height: 2),
                  ],
                  if (headerTitle.isNotEmpty)
                    pw.Center(
                      child: pw.Container(
                        padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                        decoration: const pw.BoxDecoration(
                          color: PdfColors.grey200,
                          borderRadius: pw.BorderRadius.all(pw.Radius.circular(3)),
                        ),
                        child: pw.Text(
                          headerTitle.toUpperCase(),
                          style: pw.TextStyle(font: bold, fontSize: 9 * fontScale, color: PdfColors.black),
                        ),
                      ),
                    ),
                  if (subTitle.isNotEmpty) ...[
                    pw.SizedBox(height: 2),
                    pw.Center(
                      child: pw.Text(
                        subTitle,
                        style: pw.TextStyle(font: regular, fontSize: 7.5 * fontScale, color: PdfColors.grey700),
                        textAlign: pw.TextAlign.center,
                      ),
                    ),
                  ],
                  pw.SizedBox(height: 6),

                  // 2. TOKEN NUMBER BADGE
                  if (showBigNumber) buildTokenBadge(),
                  if (showCounter && counterTitle.isNotEmpty) ...[
                    pw.SizedBox(height: 4),
                    pw.Center(
                      child: pw.Text(
                        counterTitle.toUpperCase(),
                        style: pw.TextStyle(font: bold, fontSize: 10 * fontScale, color: PdfColors.black),
                      ),
                    ),
                  ],
                  pw.SizedBox(height: 6),
                  _dashedDivider(),

                  // 3. META DETAILS (BILL NO, STATION, TIME, CUSTOMER)
                  if (showOrderNo)
                    _thermalMetaRow('Bill No', order.saleNo, 'Station', stationLocation),
                  if (showTimestamp)
                    _thermalMetaRow('Date', formatTzDate(order.saleDate), 'Time', formatTzTime(order.saleDate)),
                  if (showCustomer && (order.customerName ?? '').trim().isNotEmpty)
                    _thermalMetaRow('Customer', order.customerName!.trim(), '', ''),
                  if (showItemCount)
                    _thermalMetaRow('Total Items', '${stationItems.length}', 'Total Qty', '${stationItems.fold<double>(0, (sum, it) => sum + it.qty)}'),
                  _dashedDivider(),

                  // 4. ITEM TABLE HEADER & LIST
                  if (showItemsSummary && stationItems.isNotEmpty) ...[
                    pw.Table(
                      columnWidths: const {
                        0: pw.FlexColumnWidth(2),
                        1: pw.FlexColumnWidth(7),
                      },
                      children: [
                        pw.TableRow(
                          children: [
                            _thermalHeaderCell('QTY', align: pw.TextAlign.left, style: pw.TextStyle(font: bold, fontSize: 8.5 * fontScale)),
                            _thermalHeaderCell('ITEM DESCRIPTION', align: pw.TextAlign.left, style: pw.TextStyle(font: bold, fontSize: 8.5 * fontScale)),
                          ],
                        ),
                      ],
                    ),
                    pw.SizedBox(height: 3),
                    ...stationItems.map((item) {
                      final qtyStr = item.qty % 1 == 0 ? item.qty.toInt().toString() : item.qty.toStringAsFixed(2);
                      return pw.Padding(
                        padding: const pw.EdgeInsets.symmetric(vertical: 2.5),
                        child: pw.Row(
                          crossAxisAlignment: pw.CrossAxisAlignment.start,
                          children: [
                            pw.SizedBox(
                              width: 32,
                              child: pw.Text('${qtyStr}x', style: pw.TextStyle(font: bold, fontSize: 10 * fontScale)),
                            ),
                            pw.Expanded(
                              child: pw.Column(
                                crossAxisAlignment: pw.CrossAxisAlignment.start,
                                children: [
                                  pw.Text(
                                    '${item.itemName}${(item.brand != null && item.brand!.trim().isNotEmpty) ? " (${item.brand!.trim()})" : ""}',
                                    style: pw.TextStyle(font: bold, fontSize: 9.5 * fontScale),
                                  ),
                                  if (item.modifierDetails != null && item.modifierDetails!.isNotEmpty)
                                    pw.Text('* Mods: ${item.modifierDetails!.join(", ")}', style: pw.TextStyle(font: bold, fontSize: 8 * fontScale, color: PdfColors.blue800, fontStyle: pw.FontStyle.italic)),
                                  if ((item.itemRemark ?? item.notes ?? '').trim().isNotEmpty)
                                    pw.Text('Note: ${(item.itemRemark ?? item.notes)!.trim()}', style: pw.TextStyle(font: regular, fontSize: 8 * fontScale, color: PdfColors.grey700)),
                                ],
                              ),
                            ),
                          ],
                        ),
                      );
                    }),
                    _dashedDivider(),
                  ],

                  // 5. BARCODE & FOOTER INSTRUCTIONS
                  if (showBarcode) ...[
                    pw.SizedBox(height: 2),
                    pw.Center(
                      child: pw.SizedBox(
                        height: 26 * fontScale,
                        width: 140,
                        child: pw.BarcodeWidget(
                          barcode: pw.Barcode.code128(),
                          data: tokenNoStr,
                          drawText: false,
                        ),
                      ),
                    ),
                    pw.SizedBox(height: 4),
                  ],
                  if (footerNote.isNotEmpty)
                    pw.Center(
                      child: pw.Text(
                        footerNote,
                        style: pw.TextStyle(font: bold, fontSize: 8 * fontScale),
                        textAlign: pw.TextAlign.center,
                      ),
                    ),
                  if (showCutLine) ...[
                    pw.SizedBox(height: 6),
                    pw.Row(
                      children: [
                        pw.Text('✂', style: pw.TextStyle(font: bold, fontSize: 9 * fontScale)),
                        pw.SizedBox(width: 4),
                        pw.Expanded(child: _dashedDivider()),
                        pw.SizedBox(width: 4),
                        pw.Text('CUT HERE', style: pw.TextStyle(font: bold, fontSize: 7 * fontScale)),
                        pw.SizedBox(width: 4),
                        pw.Expanded(child: _dashedDivider()),
                        pw.SizedBox(width: 4),
                        pw.Text('✂', style: pw.TextStyle(font: bold, fontSize: 9 * fontScale)),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      );
    }
    return document.save();
  }

  static Future<Uint8List> buildAppointmentTokenPdf({
    required Map<String, dynamic> appointment,
    PropertyInfo? property,
    SystemSettings? settings,
    Map<String, dynamic>? tokenTemplateConfig,
  }) async {
    final fonts = await getInvoiceFonts();
    final document = pw.Document(
      theme: pw.ThemeData.withFont(
        base: fonts.regular,
        bold: fonts.bold,
        italic: fonts.italic,
        boldItalic: fonts.boldItalic,
      ),
    );
    final regular = fonts.regular;
    final bold = fonts.bold;

    final clinicName = (property?.propertyName ?? 'Healthcare Clinic').trim();
    final clinicPhone = (property?.mobile ?? '').trim();
    final clinicAddress = (property?.address ?? '').trim();

    final tokenNo = appointment['token_number'] ?? appointment['token_no'] ?? appointment['id'] ?? '1';
    final patientName = (appointment['patient_name'] ?? 'Walk-in Patient').toString();
    final patientPhone = (appointment['patient_phone'] ?? '').toString();
    final patientAge = appointment['patient_age']?.toString() ?? '';
    final patientGender = (appointment['patient_gender'] ?? '').toString();
    final doctorName = (appointment['doctor_name'] ?? 'Doctor').toString();
    final department = (appointment['department'] ?? appointment['speciality'] ?? '').toString();
    final apptDate = (appointment['appointment_date'] ?? '').toString();
    final apptTime = (appointment['appointment_time'] ?? '').toString();
    final reason = (appointment['reason_for_visit'] ?? '').toString();

    document.addPage(
      pw.Page(
        pageFormat: const PdfPageFormat(80 * PdfPageFormat.mm, double.infinity, marginAll: 4 * PdfPageFormat.mm),
        build: (pw.Context context) {
          return pw.Container(
            padding: const pw.EdgeInsets.all(6),
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.center,
              children: [
                pw.Text(clinicName, style: pw.TextStyle(font: bold, fontSize: 14), textAlign: pw.TextAlign.center),
                if (clinicAddress.isNotEmpty)
                  pw.Text(clinicAddress, style: pw.TextStyle(font: regular, fontSize: 8), textAlign: pw.TextAlign.center),
                if (clinicPhone.isNotEmpty)
                  pw.Text('Tel: $clinicPhone', style: pw.TextStyle(font: regular, fontSize: 8), textAlign: pw.TextAlign.center),
                pw.Divider(thickness: 1, borderStyle: pw.BorderStyle.dashed),
                pw.SizedBox(height: 2),
                pw.Container(
                  padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                  decoration: pw.BoxDecoration(
                    border: pw.Border.all(color: PdfColors.black, width: 1),
                    borderRadius: pw.BorderRadius.circular(4),
                  ),
                  child: pw.Text('APPOINTMENT TOKEN', style: pw.TextStyle(font: bold, fontSize: 11)),
                ),
                pw.SizedBox(height: 6),
                pw.Container(
                  padding: const pw.EdgeInsets.symmetric(horizontal: 20, vertical: 6),
                  decoration: pw.BoxDecoration(
                    color: PdfColors.grey200,
                    borderRadius: pw.BorderRadius.circular(6),
                    border: pw.Border.all(color: PdfColors.black, width: 1.5),
                  ),
                  child: pw.Text('#$tokenNo', style: pw.TextStyle(font: bold, fontSize: 28)),
                ),
                pw.SizedBox(height: 6),
                pw.Divider(thickness: 0.8),
                pw.Align(
                  alignment: pw.Alignment.centerLeft,
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Row(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text('Patient: ', style: pw.TextStyle(font: bold, fontSize: 9)),
                          pw.Expanded(child: pw.Text(patientName, style: pw.TextStyle(font: bold, fontSize: 9))),
                        ],
                      ),
                      if (patientAge.isNotEmpty || patientGender.isNotEmpty)
                        pw.Padding(
                          padding: const pw.EdgeInsets.only(top: 1),
                          child: pw.Text('Age/Gender: $patientAge ${patientGender.isNotEmpty ? "/ $patientGender" : ""}', style: pw.TextStyle(font: regular, fontSize: 8)),
                        ),
                      if (patientPhone.isNotEmpty)
                        pw.Padding(
                          padding: const pw.EdgeInsets.only(top: 1),
                          child: pw.Text('Phone: $patientPhone', style: pw.TextStyle(font: regular, fontSize: 8)),
                        ),
                      pw.SizedBox(height: 4),
                      pw.Row(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text('Consultant: ', style: pw.TextStyle(font: bold, fontSize: 9)),
                          pw.Expanded(child: pw.Text(doctorName, style: pw.TextStyle(font: bold, fontSize: 9))),
                        ],
                      ),
                      if (department.isNotEmpty)
                        pw.Padding(
                          padding: const pw.EdgeInsets.only(top: 1),
                          child: pw.Text('Dept: $department', style: pw.TextStyle(font: regular, fontSize: 8)),
                        ),
                      pw.SizedBox(height: 4),
                      pw.Row(
                        children: [
                          pw.Text('Date & Slot: ', style: pw.TextStyle(font: bold, fontSize: 8)),
                          pw.Text('$apptDate  $apptTime', style: pw.TextStyle(font: regular, fontSize: 8)),
                        ],
                      ),
                      if (reason.isNotEmpty)
                        pw.Padding(
                          padding: const pw.EdgeInsets.only(top: 2),
                          child: pw.Text('Visit: $reason', style: pw.TextStyle(font: regular, fontSize: 8)),
                        ),
                      if (appointment['is_package_session'] == true ||
                          (appointment['payment_status'] ?? '').toString().toUpperCase() == 'PACKAGE_INCLUDED' ||
                          (appointment['package_name'] ?? '').toString().isNotEmpty) ...[
                        pw.SizedBox(height: 4),
                        pw.Container(
                          width: double.infinity,
                          padding: const pw.EdgeInsets.all(5),
                          decoration: pw.BoxDecoration(
                            color: PdfColors.grey100,
                            borderRadius: pw.BorderRadius.circular(4),
                            border: pw.Border.all(color: PdfColors.grey400, width: 0.8),
                          ),
                          child: pw.Column(
                            crossAxisAlignment: pw.CrossAxisAlignment.start,
                            children: [
                              pw.Row(
                                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                                children: [
                                  pw.Text('THERAPY PACKAGE SESSION', style: pw.TextStyle(font: bold, fontSize: 8)),
                                  pw.Text('COVERED (PRE-PAID)', style: pw.TextStyle(font: bold, fontSize: 8, color: PdfColors.green800)),
                                ],
                              ),
                              pw.SizedBox(height: 2),
                              pw.Text('Plan: ${appointment['package_name'] ?? 'Therapy Package'}', style: pw.TextStyle(font: bold, fontSize: 8)),
                              pw.Text('Session: #${appointment['session_number'] ?? '1'} of ${appointment['total_package_sessions'] ?? '6'}', style: pw.TextStyle(font: regular, fontSize: 8)),
                            ],
                          ),
                        ),
                      ] else ...[
                        pw.SizedBox(height: 3),
                        pw.Row(
                          mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                          children: [
                            pw.Text('Fee Status: ', style: pw.TextStyle(font: bold, fontSize: 8)),
                            pw.Text(
                              (appointment['payment_status'] ?? '').toString().toUpperCase() == 'PAID'
                                  ? 'PAID'
                                  : 'PAY LATER / DUE',
                              style: pw.TextStyle(font: bold, fontSize: 8),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                pw.Divider(thickness: 0.8),
                pw.SizedBox(height: 2),
                pw.Text('Please wait for your token to be called.', style: pw.TextStyle(font: regular, fontSize: 8), textAlign: pw.TextAlign.center),
                pw.Text('Thank you!', style: pw.TextStyle(font: bold, fontSize: 9), textAlign: pw.TextAlign.center),
                pw.SizedBox(height: 4),
                pw.Text('Printed: ${DateFormat("dd-MMM-yyyy hh:mm a").format(DateTime.now())}', style: pw.TextStyle(font: regular, fontSize: 7, color: PdfColors.grey700), textAlign: pw.TextAlign.center),
              ],
            ),
          );
        },
      ),
    );

    return document.save();
  }

  static Future<void> printAppointmentToken({
    required Map<String, dynamic> appointment,
    PropertyInfo? property,
    SystemSettings? settings,
  }) async {
    try {
      final pdfBytes = await buildAppointmentTokenPdf(
        appointment: appointment,
        property: property,
        settings: settings,
      );

      final tokenNo = appointment['token_number'] ?? appointment['token_no'] ?? appointment['id'] ?? '1';
      await Printing.layoutPdf(
        onLayout: (format) async => pdfBytes,
        name: 'Appointment_Token_$tokenNo.pdf',
      );
    } catch (_) {}
  }

  static Future<void> printTokenTickets({
    required SaleOrder order,
    required PropertyInfo? property,
    required SystemSettings settings,
    required String currentMachineId,
  }) async {
    if (!settings.enableTokenSystem || order.items.isEmpty || _isRestaurantOrder(order)) return;

    final allMappings = DevicePrinterRouting.getSectionMappings(settings, 'tokens');
    final Map<String, List<SaleItem>> stationGroups = {};

    if (allMappings.isNotEmpty) {
      final configuredLocs = allMappings
          .map((m) => m.location.trim())
          .where((l) => l.isNotEmpty)
          .toList();

      for (final item in order.items) {
        final loc = (item.location ?? '').trim();
        String? targetLoc;
        if (loc.isNotEmpty) {
          for (final cLoc in configuredLocs) {
            if (cLoc.toLowerCase() == loc.toLowerCase()) {
              targetLoc = cLoc;
              break;
            }
          }
        }
        targetLoc ??= configuredLocs.first;
        stationGroups.putIfAbsent(targetLoc, () => []).add(item);
      }
    } else {
      stationGroups['General Counter'] = List.from(order.items);
    }

    if (stationGroups.isEmpty) return;

    final availablePrinters = await Printing.listPrinters();
    final deviceMappings = settings.devicePrinterMappings;
    final machineKey = currentMachineId.trim().toUpperCase();
    final Map<String, dynamic> machinePrinters = deviceMappings[machineKey] is Map
        ? Map<String, dynamic>.from(deviceMappings[machineKey])
        : (deviceMappings['DEFAULT'] is Map ? Map<String, dynamic>.from(deviceMappings['DEFAULT']) : {});

    final Map<String, dynamic> tokenStationPrinters = machinePrinters['tokens'] is Map
        ? Map<String, dynamic>.from(machinePrinters['tokens'])
        : {};

    for (final entry in stationGroups.entries) {
      final stationName = entry.key;
      final items = entry.value;

      final routings = DevicePrinterRouting.resolvePrinters(
        settings: settings,
        machineId: currentMachineId,
        sectionKey: 'tokens',
        location: stationName,
      );

      for (final routingInfo in routings) {
        final targetPrinterName = routingInfo.printer.trim();
        final copyCount = routingInfo.copies > 0 ? routingInfo.copies : settings.tokenCopiesCount;

        Printer? matchedPrinter;
        if (targetPrinterName.isNotEmpty) {
          matchedPrinter = availablePrinters.firstWhere(
            (p) => p.name.toLowerCase() == targetPrinterName.toLowerCase() || p.url.toLowerCase() == targetPrinterName.toLowerCase(),
            orElse: () => availablePrinters.isNotEmpty ? availablePrinters.first : Printer(name: targetPrinterName, url: targetPrinterName),
          );
        } else if (availablePrinters.isNotEmpty) {
          matchedPrinter = availablePrinters.first;
        }

        final pdfBytes = await buildTokenTicketPdf(
          order: order,
          property: property,
          settings: settings,
          tokenTemplateConfig: settings.tokenTemplateConfig,
          stationLocation: stationName,
          stationItems: items,
          copyCount: copyCount,
        );

        if (matchedPrinter != null) {
          try {
            await Printing.directPrintPdf(
              printer: matchedPrinter,
              name: 'TOKEN-${order.tokenNo ?? order.saleNo}-$stationName',
              onLayout: (_) async => pdfBytes,
            );
          } catch (_) {
            await Printing.layoutPdf(
              name: 'TOKEN-${order.tokenNo ?? order.saleNo}-$stationName',
              onLayout: (_) async => pdfBytes,
            );
          }
        } else {
          await Printing.layoutPdf(
            name: 'TOKEN-${order.tokenNo ?? order.saleNo}-$stationName',
            onLayout: (_) async => pdfBytes,
          );
        }
      }
    }
  }
}

class _InvoiceContext {
  final SaleOrder order;
  final PropertyInfo? property;
  final String cashierName;
  final String? terminalNo;
  final String? cashierId;
  final double? amountReceived;
  final double? changeDue;
  final String? sellerStateCode;
  final String? buyerState;
  final String? buyerStateCode;
  final String bankName;
  final String bankAccountNo;
  final String bankIfscCode;
  final String termsAndConditions;
  final String thankYouMessage;
  final String authorizedSignatureLabel;
  final bool showBrandName;
  final bool enableTokenSystem;
  final Map<String, dynamic> receiptTemplateConfig;
  final Map<String, dynamic> a4TemplateConfig;
  final Map<String, dynamic> a5TemplateConfig;
  final pw.Font? regularFont;
  final pw.Font? boldFont;

  const _InvoiceContext({
    required this.order,
    required this.property,
    required this.cashierName,
    required this.terminalNo,
    required this.cashierId,
    required this.amountReceived,
    required this.changeDue,
    required this.sellerStateCode,
    required this.buyerState,
    required this.buyerStateCode,
    required this.bankName,
    required this.bankAccountNo,
    required this.bankIfscCode,
    required this.termsAndConditions,
    required this.thankYouMessage,
    required this.authorizedSignatureLabel,
    required this.showBrandName,
    required this.enableTokenSystem,
    this.receiptTemplateConfig = const {},
    this.a4TemplateConfig = const {},
    this.a5TemplateConfig = const {},
    this.regularFont,
    this.boldFont,
  });
}
