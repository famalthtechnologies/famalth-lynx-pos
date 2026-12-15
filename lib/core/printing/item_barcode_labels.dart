import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

enum ItemLabelSize {
  small('Small • 38 × 25 mm', 38, 25, 9),
  standard('Standard • 50 × 30 mm', 50, 30, 10),
  large('Large • 70 × 40 mm', 70, 40, 12);

  const ItemLabelSize(this.title, this.widthMm, this.heightMm, this.fontSize);

  final String title;
  final double widthMm;
  final double heightMm;
  final double fontSize;
}

enum ItemLabelPaper {
  a4('A4 sheet'),
  labelRoll('Thermal label roll (selected label size)'),
  roll58('58 mm thermal roll', 58),
  roll80('80 mm thermal roll', 80);

  const ItemLabelPaper(this.title, [this.rollWidthMm]);

  final String title;
  final double? rollWidthMm;

  bool supports(ItemLabelSize size) =>
      rollWidthMm == null || size.widthMm <= rollWidthMm!;

  PdfPageFormat pageFormat(ItemLabelSize size) {
    if (this == a4) return PdfPageFormat.a4;
    return PdfPageFormat(
      (rollWidthMm ?? size.widthMm) * PdfPageFormat.mm,
      size.heightMm * PdfPageFormat.mm,
    );
  }
}

class ItemBarcodeLabel {
  const ItemBarcodeLabel({
    required this.barcode,
    required this.quantity,
    this.name,
    this.price,
    this.packContents,
    this.details = const [],
  });

  final String barcode;
  final int quantity;
  final String? name;
  final String? price;
  final String? packContents;
  final List<String> details;

  pw.Widget _build(ItemLabelSize size, {required bool outline}) {
    final font = size.fontSize;
    return pw.Container(
      width: size.widthMm * PdfPageFormat.mm,
      height: size.heightMm * PdfPageFormat.mm,
      padding: const pw.EdgeInsets.symmetric(
        horizontal: 2.5 * PdfPageFormat.mm,
        vertical: 1.2 * PdfPageFormat.mm,
      ),
      decoration:
          outline ? pw.BoxDecoration(border: pw.Border.all(width: 0.5)) : null,
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.stretch,
        children: [
          if (name != null) _line(name!, font * 0.93, bold: true),
          for (int i = 0; i < details.length; i += 2)
            pw.Row(
              children: [
                pw.Expanded(child: _line(details[i], font * 0.7)),
                if (i + 1 < details.length) ...[
                  pw.SizedBox(width: 3),
                  pw.Expanded(child: _line(details[i + 1], font * 0.7)),
                ],
              ],
            ),
          pw.SizedBox(height: 1.5),
          pw.Expanded(
            child: pw.Padding(
              padding: const pw.EdgeInsets.symmetric(
                  horizontal: 1 * PdfPageFormat.mm),
              child: pw.BarcodeWidget(
                barcode: pw.Barcode.code128(),
                data: barcode,
                drawText: false,
              ),
            ),
          ),
          _line(barcode, font * 0.76, centered: true),
          if (price != null || packContents != null)
            pw.Row(
              children: [
                if (price != null)
                  pw.Expanded(
                    child:
                        _line(price!, font * 1.15, bold: true, centered: true),
                  ),
                if (price != null && packContents != null)
                  pw.SizedBox(width: 4),
                if (packContents != null)
                  pw.Expanded(
                    child: _line(packContents!, font * 0.86, centered: true),
                  ),
              ],
            ),
        ],
      ),
    );
  }

  pw.Widget _line(
    String value,
    double fontSize, {
    bool bold = false,
    bool centered = false,
  }) {
    return pw.SizedBox(
      height: fontSize * 1.1,
      child: pw.FittedBox(
        fit: pw.BoxFit.scaleDown,
        alignment: centered ? pw.Alignment.center : pw.Alignment.centerLeft,
        child: pw.Text(value,
            style: pw.TextStyle(
              fontSize: fontSize,
              fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
            )),
      ),
    );
  }
}

void addItemBarcodeLabelPages(
  pw.Document pdf, {
  required ItemLabelPaper paper,
  required ItemLabelSize size,
  required List<ItemBarcodeLabel> labels,
}) {
  if (labels.isEmpty || !paper.supports(size)) {
    throw ArgumentError('Select printable labels that fit the paper.');
  }

  final format = paper.pageFormat(size);
  if (paper == ItemLabelPaper.a4) {
    final stickers = [
      for (final label in labels)
        for (int copy = 0; copy < label.quantity; copy++)
          label._build(size, outline: true),
    ];
    pdf.addPage(
      pw.MultiPage(
        maxPages: stickers.length,
        pageFormat: format,
        margin: const pw.EdgeInsets.all(10),
        build: (_) => [pw.Wrap(spacing: 6, runSpacing: 6, children: stickers)],
      ),
    );
    return;
  }

  for (final label in labels) {
    for (int copy = 0; copy < label.quantity; copy++) {
      pdf.addPage(
        pw.Page(
          pageFormat: format,
          margin: pw.EdgeInsets.zero,
          build: (_) => pw.Center(child: label._build(size, outline: false)),
        ),
      );
    }
  }
}
