import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:open_file/open_file.dart';
import 'package:printing/printing.dart';
import 'package:pdf/widgets.dart' as pw;

import '../../controllers/inventory/item_controller.dart';
import '../../core/currency/currency_service.dart';
import '../../core/printing/item_barcode_labels.dart';
import '../../core/printing/pos_invoice_printer.dart';
import '../../core/utils/file_download_helper.dart';
import '../../models/inventory/item_model.dart';

class ItemBarcodeManagerScreen extends StatefulWidget {
  final List<Item> items;
  final ItemController itemController;
  final ValueChanged<List<Item>> onItemsUpdated;

  const ItemBarcodeManagerScreen({
    super.key,
    required this.items,
    required this.itemController,
    required this.onItemsUpdated,
  });

  @override
  State<ItemBarcodeManagerScreen> createState() =>
      _ItemBarcodeManagerScreenState();
}

class _ItemBarcodeManagerScreenState extends State<ItemBarcodeManagerScreen> {
  final TextEditingController _searchCtrl = TextEditingController();
  final Map<int, bool> _selected = {};
  final Map<int, TextEditingController> _qtyCtrls = {};

  // Controllers for label metadata matching Image 1
  final TextEditingController _batchNoCtrl =
      TextEditingController(text: 'BKJ2501');
  final TextEditingController _mfgDateCtrl =
      TextEditingController(text: '16 MAY 2025');
  final TextEditingController _expiryDateCtrl =
      TextEditingController(text: '16 NOV 2025');
  final TextEditingController _countryCtrl =
      TextEditingController(text: 'INDIA');

  bool _selectAllVisible = false;
  bool _regenerateExisting = false;
  ItemLabelSize _labelSize = ItemLabelSize.standard;
  ItemLabelPaper _paper = ItemLabelPaper.a4;
  bool _printPrice = false;
  bool _busy = false;

  // Checkbox toggles (default enabled for complete metadata sticker)
  bool _printItemName = true;
  bool _printBatchNo = true;
  bool _printMfgDate = true;
  bool _printExpiryDate = true;
  bool _printCountry = true;

  @override
  void initState() {
    super.initState();
    for (final item in widget.items) {
      _selected[item.id] = false;
      _qtyCtrls[item.id] = TextEditingController(text: '1');
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _batchNoCtrl.dispose();
    _mfgDateCtrl.dispose();
    _expiryDateCtrl.dispose();
    _countryCtrl.dispose();
    for (final controller in _qtyCtrls.values) {
      controller.dispose();
    }
    super.dispose();
  }

  List<Item> get _filteredItems {
    final query = _searchCtrl.text.trim().toLowerCase();
    if (query.isEmpty) return widget.items;
    return widget.items.where((item) {
      return item.itemName.toLowerCase().contains(query) ||
          item.itemCode.toLowerCase().contains(query) ||
          item.barcode.toLowerCase().contains(query);
    }).toList();
  }

  Future<void> _toggleSelectAll(bool value) async {
    setState(() {
      _selectAllVisible = value;
      for (final item in _filteredItems) {
        _selected[item.id] = value;
      }
    });
  }

  int _qtyFor(Item item) {
    final value = int.tryParse(_qtyCtrls[item.id]?.text.trim() ?? '');
    return value == null || value < 1 ? 1 : value;
  }

  String _priceWithSellingUnit(Item item, String amount) {
    final unit = item.unit.trim();
    return unit.isEmpty ? '$amount (unit not set)' : '$amount / $unit';
  }

  String? _packContents(Item item, Map<String, Item> itemsByCode) {
    final looseCode = item.looseItemCode.trim().toUpperCase();
    if (!item.packQty.isFinite || item.packQty <= 0 || looseCode.isEmpty) {
      return null;
    }
    final looseUnit = itemsByCode[looseCode]?.unit.trim();
    if (looseUnit == null || looseUnit.isEmpty) return null;
    final qty = item.packQty.truncateToDouble() == item.packQty
        ? item.packQty.toStringAsFixed(0)
        : item.packQty.toString();
    return 'Pack: $qty $looseUnit';
  }

  Future<void> _generateBarcodeLabels() async {
    final selectedItems =
        widget.items.where((item) => _selected[item.id] == true).toList();
    if (selectedItems.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select at least one item to generate barcode labels')),
      );
      return;
    }

    final paper = _paper;
    final size = _labelSize;
    final printName = _printItemName;
    final printPrice = _printPrice;
    final quantities = {for (final item in selectedItems) item.id: _qtyFor(item)};
    final details = [
      if (_printBatchNo && _batchNoCtrl.text.trim().isNotEmpty)
        'Batch: ${_batchNoCtrl.text.trim()}',
      if (_printMfgDate && _mfgDateCtrl.text.trim().isNotEmpty)
        'Packed: ${_mfgDateCtrl.text.trim()}',
      if (_printExpiryDate && _expiryDateCtrl.text.trim().isNotEmpty)
        'Best before: ${_expiryDateCtrl.text.trim()}',
      if (_printCountry && _countryCtrl.text.trim().isNotEmpty)
        'Origin: ${_countryCtrl.text.trim()}',
    ];

    setState(() => _busy = true);
    try {
      final updatedItems = await widget.itemController.generateBarcodes(
        itemIds: selectedItems.map((item) => item.id).toList(),
        forceRegenerate: _regenerateExisting,
      );
      if (!mounted) return;

      final updatedById = {for (final item in updatedItems) item.id: item};
      final itemsByCode = {
        for (final item in widget.items) item.itemCode.trim().toUpperCase(): item,
        for (final item in updatedItems) item.itemCode.trim().toUpperCase(): item,
      };
      final printableItems = selectedItems
          .map((item) => updatedById[item.id] ?? item)
          .where((item) => item.barcode.trim().isNotEmpty)
          .toList();

      widget.onItemsUpdated(
        widget.items
            .map((item) => updatedById[item.id] ?? item)
            .toList(growable: false),
      );

      if (printableItems.isEmpty) {
        throw StateError('No barcodes are available for the selected items.');
      }

      final pdf = await PosInvoicePrinter.createDocument();
      addItemBarcodeLabelPages(
        pdf,
        paper: paper,
        size: size,
        labels: [
          for (final item in printableItems)
            ItemBarcodeLabel(
              barcode: item.barcode.trim(),
              quantity: quantities[item.id]!,
              name: printName && item.itemName.trim().isNotEmpty
                  ? item.itemName.trim()
                  : null,
              price: printPrice
                  ? _priceWithSellingUnit(
                      item, PosInvoicePrinter.formatMoney(item.retailSalePrice))
                  : null,
              packContents: _packContents(item, itemsByCode),
              details: details,
            ),
        ],
      );
      final bytes = await pdf.save();
      if (!mounted) return;

      if (paper != ItemLabelPaper.a4) {
        await Printing.layoutPdf(
          name: 'Item barcode labels',
          format: paper.pageFormat(size),
          dynamicLayout: false,
          usePrinterSettings: true,
          forceCustomPrintPaper: true,
          onLayout: (_) async => bytes,
        );
        return;
      }

      final fileName =
          'item_barcode_labels_${DateTime.now().millisecondsSinceEpoch}.pdf';
      final path = await saveOrDownloadBinaryFile(filename: fileName, bytes: bytes);
      if (path == null) throw StateError('Could not save the barcode label PDF.');
      if (!kIsWeb) await OpenFile.open(path);

      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Barcode label PDF saved: $path'),
          backgroundColor: const Color(0xFF008060),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString()), backgroundColor: Colors.red),
      );
    } finally {
      if (mounted) {
        setState(() => _busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _filteredItems;
    final selectedCount =
        widget.items.where((item) => _selected[item.id] == true).length;
    final sampleItem = items
        .where((item) => _selected[item.id] == true)
        .firstOrNull ?? items.firstOrNull;

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Barcode Label Generator',
              style: TextStyle(
                color: Color(0xFF0F172A),
                fontSize: 18,
                fontWeight: FontWeight.bold,
              ),
            ),
            Text(
              'Enterprise Custom Label Printing Suite',
              style: TextStyle(
                color: Color(0xFF64748B),
                fontSize: 12,
                fontWeight: FontWeight.normal,
              ),
            ),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 16.0),
            child: FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFF008060),
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(8),
                ),
              ),
              onPressed: _busy ? null : _generateBarcodeLabels,
              icon: _busy
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(
                          strokeWidth: 2, color: Colors.white),
                    )
                  : const Icon(Icons.print, size: 18),
              label: Text(
                _busy
                    ? 'Generating...'
                    : _paper == ItemLabelPaper.a4
                        ? 'Print Barcode PDF'
                        : 'Print Thermal Labels',
              ),
            ),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // ── Top Control & Options Panel ──────────────────────────────────
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFE2E8F0)),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withOpacity(0.02),
                    blurRadius: 8,
                    offset: const Offset(0, 2),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      // Search Item
                      Expanded(
                        flex: 3,
                        child: TextField(
                          controller: _searchCtrl,
                          decoration: InputDecoration(
                            hintText: 'Search items by name, code or barcode...',
                            prefixIcon: const Icon(Icons.search, size: 20),
                            isDense: true,
                            contentPadding: const EdgeInsets.symmetric(
                                horizontal: 12, vertical: 12),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
                            ),
                          ),
                          onChanged: (_) => setState(() {}),
                        ),
                      ),
                      const SizedBox(width: 16),
                      // Label Size Dropdown
                      Expanded(
                        flex: 2,
                        child: DropdownButtonFormField<ItemLabelSize>(
                          key: ValueKey(_paper),
                          isExpanded: true,
                          initialValue: _labelSize,
                          decoration: InputDecoration(
                            labelText: 'Label Size',
                            isDense: true,
                            contentPadding: const EdgeInsets.symmetric(
                                horizontal: 12, vertical: 8),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                            ),
                          ),
                          items: ItemLabelSize.values
                              .where(_paper.supports)
                              .map((size) => DropdownMenuItem(
                                    value: size,
                                    child: Text(size.title, overflow: TextOverflow.ellipsis),
                                  ))
                              .toList(),
                          onChanged: (value) {
                            if (value != null) {
                              setState(() => _labelSize = value);
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<ItemLabelPaper>(
                    initialValue: _paper,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Printer paper',
                      border: OutlineInputBorder(),
                    ),
                    items: ItemLabelPaper.values
                        .map((paper) => DropdownMenuItem(
                              value: paper,
                              child: Text(paper.title),
                            ))
                        .toList(),
                    onChanged: (value) {
                      if (value == null) return;
                      setState(() {
                        _paper = value;
                        if (!value.supports(_labelSize)) {
                          _labelSize = ItemLabelSize.standard;
                        }
                      });
                    },
                  ),
                  if (_paper != ItemLabelPaper.a4) ...[
                    const SizedBox(height: 8),
                    Text(
                      'Select ${_paper.rollWidthMm?.toStringAsFixed(0) ?? _labelSize.widthMm.toStringAsFixed(0)} × ${_labelSize.heightMm.toStringAsFixed(0)} mm paper in the printer settings.',
                    ),
                  ],
                  const SizedBox(height: 16),
                  const Divider(height: 1),
                  const SizedBox(height: 14),

                  const Text(
                    'Label fields',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF334155),
                    ),
                  ),
                  const SizedBox(height: 12),

                  // ── Enterprise Option Grid: Checkbox FIRST -> Label -> Value ──
                  Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    children: [
                      // 0. Item Name
                      _buildOptionTile(
                        value: _printItemName,
                        onChanged: (val) =>
                            setState(() => _printItemName = val ?? false),
                        label: 'PRINT ITEM NAME',
                      ),
                      _buildOptionTile(
                        value: _printPrice,
                        onChanged: (val) =>
                            setState(() => _printPrice = val ?? false),
                        label: 'SHOW PRICE WITH CURRENCY',
                      ),
                      // 1. Batch No
                      _buildOptionTile(
                        value: _printBatchNo,
                        onChanged: (val) =>
                            setState(() => _printBatchNo = val ?? false),
                        label: 'BATCH NO.',
                        controller: _batchNoCtrl,
                        hintText: 'BKJ2501',
                      ),
                      // 2. Packed On
                      _buildOptionTile(
                        value: _printMfgDate,
                        onChanged: (val) =>
                            setState(() => _printMfgDate = val ?? false),
                        label: 'PACKED ON',
                        controller: _mfgDateCtrl,
                        hintText: '16 MAY 2025',
                      ),
                      // 3. Best Before / Expiry
                      _buildOptionTile(
                        value: _printExpiryDate,
                        onChanged: (val) =>
                            setState(() => _printExpiryDate = val ?? false),
                        label: 'BEST BEFORE',
                        controller: _expiryDateCtrl,
                        hintText: '16 NOV 2025',
                      ),
                      // 4. Country of Origin
                      _buildOptionTile(
                        value: _printCountry,
                        onChanged: (val) =>
                            setState(() => _printCountry = val ?? false),
                        label: 'COUNTRY OF ORIGIN',
                        controller: _countryCtrl,
                        hintText: 'INDIA',
                      ),
                      // 5. Select All Visible
                      _buildOptionTile(
                        value: _selectAllVisible,
                        onChanged: (val) => _toggleSelectAll(val ?? false),
                        label: 'Select All Visible Items',
                      ),
                      // 6. Regenerate Existing
                      _buildOptionTile(
                        value: _regenerateExisting,
                        onChanged: (val) =>
                            setState(() => _regenerateExisting = val ?? false),
                        label: 'Force Regenerate Barcodes',
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // ── Live Sticker Preview & Selection Table ───────────────────────
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Live Sticker Preview Card matching Image 1
                SizedBox(
                  width: 320,
                  child: Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withOpacity(0.02),
                          blurRadius: 8,
                          offset: const Offset(0, 2),
                        ),
                      ],
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.remove_red_eye_outlined,
                                size: 18, color: Color(0xFF008060)),
                            SizedBox(width: 8),
                            Text(
                              'Live Sticker Label Preview',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                                color: Color(0xFF0F172A),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        _buildLiveStickerCard(sampleItem),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 20),

                // Selected Items Table
                Expanded(
                  child: Container(
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: Column(
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 16, vertical: 12),
                          decoration: const BoxDecoration(
                            color: Color(0xFFF8FAFC),
                            borderRadius:
                                BorderRadius.vertical(top: Radius.circular(12)),
                          ),
                          child: Row(
                            children: [
                              Text(
                                '$selectedCount Item(s) Selected',
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                  color: Color(0xFF0F172A),
                                ),
                              ),
                              const Spacer(),
                              const Text(
                                'Set print quantity for each item',
                                style: TextStyle(
                                    fontSize: 12, color: Color(0xFF64748B)),
                              ),
                            ],
                          ),
                        ),
                        const Divider(height: 1),
                        SizedBox(
                          height: 380,
                          child: ListView.separated(
                            itemCount: items.length,
                            separatorBuilder: (_, __) =>
                                const Divider(height: 1),
                            itemBuilder: (context, index) {
                              final item = items[index];
                              final selected = _selected[item.id] ?? false;
                              return ListTile(
                                leading: Checkbox(
                                  value: selected,
                                  activeColor: const Color(0xFF008060),
                                  onChanged: (value) {
                                    setState(() {
                                      _selected[item.id] = value ?? false;
                                      if (!(value ?? false)) {
                                        _selectAllVisible = false;
                                      }
                                    });
                                  },
                                ),
                                title: Text(
                                  item.itemName,
                                  style: const TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 14),
                                ),
                                subtitle: Text(
                                  'Code: ${item.itemCode} | Barcode: ${item.barcode.trim().isEmpty ? "Auto-generate" : item.barcode}',
                                  style: const TextStyle(fontSize: 12),
                                ),
                                trailing: SizedBox(
                                  width: 95,
                                  child: TextField(
                                    controller: _qtyCtrls[item.id],
                                    enabled: selected,
                                    keyboardType: TextInputType.number,
                                    textAlign: TextAlign.center,
                                    decoration: InputDecoration(
                                      labelText: 'Print Qty',
                                      isDense: true,
                                      border: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                    ),
                                  ),
                                ),
                              );
                            },
                          ),
                        ),
                      ],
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

  /// Enterprise Option Tile: Checkbox FIRST -> Label -> Value
  Widget _buildOptionTile({
    required bool value,
    required ValueChanged<bool?> onChanged,
    required String label,
    TextEditingController? controller,
    String? hintText,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: value ? const Color(0xFFF0FDF4) : Colors.white,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: value ? const Color(0xFF008060) : const Color(0xFFCBD5E1),
          width: value ? 1.5 : 1,
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          // 1. FIRST CHECKBOX
          SizedBox(
            width: 22,
            height: 22,
            child: Checkbox(
              value: value,
              onChanged: onChanged,
              activeColor: const Color(0xFF008060),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
            ),
          ),
          const SizedBox(width: 8),
          // 2. THEN LABEL
          InkWell(
            onTap: () => onChanged(!value),
            child: Text(
              label,
              style: TextStyle(
                fontSize: 12,
                fontWeight: value ? FontWeight.bold : FontWeight.w600,
                color: value ? const Color(0xFF0F172A) : const Color(0xFF475569),
              ),
            ),
          ),
          // 3. THEN VALUE INPUT
          if (controller != null && value) ...[
            const SizedBox(width: 8),
            const Text(':',
                style: TextStyle(
                    fontWeight: FontWeight.bold, color: Color(0xFF64748B))),
            const SizedBox(width: 8),
            SizedBox(
              width: 120,
              height: 32,
              child: TextField(
                controller: controller,
                style:
                    const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                decoration: InputDecoration(
                  hintText: hintText,
                  isDense: true,
                  contentPadding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                  fillColor: Colors.white,
                  filled: true,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(6),
                    borderSide: const BorderSide(color: Color(0xFF94A3B8)),
                  ),
                ),
                onChanged: (_) => setState(() {}),
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Builds Live On-Screen Sticker Card matching Image 1
  Widget _buildLiveStickerCard(Item? sampleItem) {
    final packContents = sampleItem == null
        ? null
        : _packContents(sampleItem, {
            for (final item in widget.items)
              item.itemCode.trim().toUpperCase(): item,
          });
    final barcodeText = sampleItem != null && sampleItem.barcode.trim().isNotEmpty
        ? sampleItem.barcode.trim()
        : '8906123450128';

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFBEB), // Sticker cream tint matching Image 1
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFFD97706), width: 1.2),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (_printItemName && (sampleItem?.itemName.trim().isNotEmpty ?? true))
            _buildLiveMetaRow('ITEM NAME', sampleItem?.itemName.trim() ?? 'Sample Product'),
          if (_printBatchNo && _batchNoCtrl.text.trim().isNotEmpty)
            _buildLiveMetaRow('BATCH NO.', _batchNoCtrl.text.trim()),
          if (_printMfgDate && _mfgDateCtrl.text.trim().isNotEmpty)
            _buildLiveMetaRow('PACKED ON', _mfgDateCtrl.text.trim()),
          if (_printExpiryDate && _expiryDateCtrl.text.trim().isNotEmpty)
            _buildLiveMetaRow('BEST BEFORE', _expiryDateCtrl.text.trim()),
          if (_printCountry && _countryCtrl.text.trim().isNotEmpty)
            _buildLiveMetaRow('COUNTRY OF ORIGIN', _countryCtrl.text.trim()),
          const SizedBox(height: 10),
          Center(
            child: Column(
              children: [
                if (pw.Barcode.code128().isValid(barcodeText))
                  Container(
                    height: 48,
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    color: Colors.white,
                    child: CustomPaint(painter: _BarcodePainter(barcodeText)),
                  ),
                const SizedBox(height: 4),
                Text(
                  barcodeText,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                    letterSpacing: 2,
                    color: Color(0xFF1E293B),
                  ),
                ),
                if (_printPrice && sampleItem != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    _priceWithSellingUnit(
                      sampleItem, CurrencyService.format(sampleItem.retailSalePrice)),
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                ],
                if (packContents != null) Text(packContents),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildLiveMetaRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        children: [
          SizedBox(
            width: 140,
            child: Text(
              label,
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w900,
                color: Color(0xFF1E293B),
                letterSpacing: 0.5,
              ),
            ),
          ),
          const Text(
            ': ',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.bold,
              color: Color(0xFF1E293B),
            ),
          ),
          Expanded(
            child: Text(
              value.toUpperCase(),
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w800,
                color: Color(0xFF1E293B),
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}

class _BarcodePainter extends CustomPainter {
  const _BarcodePainter(this.barcode);

  final String barcode;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final paint = Paint()..color = Colors.black;
    final bars = pw.Barcode.code128().make(
      barcode,
      width: size.width,
      height: size.height,
      drawText: false,
    );
    for (final bar in bars.whereType<pw.BarcodeBar>().where((bar) => bar.black)) {
      canvas.drawRect(
        Rect.fromLTWH(bar.left, bar.top, bar.width, bar.height),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _BarcodePainter oldDelegate) =>
      barcode != oldDelegate.barcode;
}
