class PurchaseOrderReport {
  final int id;
  final String poNo;
  final String supplierName;
  final String status;
  final double totalAmount;
  final double taxableAmount;
  final double gstAmount;
  final double roundOffAmount;
  final DateTime poDate;

  PurchaseOrderReport({
    required this.id,
    required this.poNo,
    required this.supplierName,
    required this.status,
    required this.totalAmount,
    this.taxableAmount = 0.0,
    this.gstAmount = 0.0,
    this.roundOffAmount = 0.0,
    required this.poDate,
  });

  factory PurchaseOrderReport.fromJson(Map<String, dynamic> json) {
    return PurchaseOrderReport(
      id: json['id'],
      poNo: json['po_no'] ?? '',
      supplierName: json['supplier_name'] ?? '',
      status: json['status'] ?? '',
      totalAmount: double.tryParse(json['total_amount'].toString()) ?? 0,
      taxableAmount: double.tryParse((json['taxable_amount'] ?? 0).toString()) ?? 0,
      gstAmount: double.tryParse((json['gst_amount'] ?? 0).toString()) ?? 0,
      roundOffAmount: double.tryParse((json['round_off_amount'] ?? 0).toString()) ?? 0,
      poDate: DateTime.parse(json['po_date']),
    );
  }
}
