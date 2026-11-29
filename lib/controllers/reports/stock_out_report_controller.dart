import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';
import '../../core/config/date_time_service.dart';

class StockOutReportController extends ChangeNotifier {
  bool loading = false;

  List<dynamic> originalData = []; // Full DB data
  List<dynamic> data = []; // Filtered data

  double totalNet = 0;
  double totalTax = 0;
  double totalAfterTax = 0;

  DateTime fromDate = DateTimeService.instance.nowInTimeZone;
  DateTime toDate = DateTimeService.instance.nowInTimeZone;

  String reportType = 'detail';

  // Local filters
  String? selectedDepartment;
  String? selectedItem;

  Future<void> load() async {
    loading = true;
    notifyListeners();

    final res = await ApiClient.get(
      '${ApiEndpoints.stockOutReport}'
      '?from_date=${DateFormat('yyyy-MM-dd').format(fromDate)}'
      '&to_date=${DateFormat('yyyy-MM-dd').format(toDate)}'
      '&type=$reportType',
    );

    originalData = res['data'];
    data = List.from(originalData);

    _calculateTotal(reportType);

    loading = false;
    notifyListeners();
  }

  void applyLocalFilter() {
    data = originalData.where((e) {
      final matchDept =
          selectedDepartment == null || e['department'] == selectedDepartment;

      final matchItem = selectedItem == null || e['item_name'] == selectedItem;

      return matchDept && matchItem;
    }).toList();

    _calculateTotal(reportType);
    notifyListeners();
  }

  void _calculateTotal(reportType) {
    totalNet = 0.0;
    totalTax = 0.0;
    totalAfterTax = 0.0;
    for (final e in data) {
      final amount = reportType == "summary"
          ? (double.tryParse(e['total_amount']?.toString() ?? "") ?? 0.0)
          : (double.tryParse(e['amount']?.toString() ?? "") ?? 0.0);
      final taxPct = double.tryParse(e['tax']?.toString() ?? "") ?? 0.0;
      final taxAmt = double.tryParse(e['tax_amount']?.toString() ?? "") ?? (amount * taxPct / 100.0);
      final afterTax = double.tryParse(e['total_after_tax']?.toString() ?? "") ?? (amount + taxAmt);
      totalNet += amount;
      totalTax += taxAmt;
      totalAfterTax += afterTax;
    }
  }

  List<String> get departments => originalData
      .map((e) => e['department']?.toString() ?? '')
      .toSet()
      .where((e) => e.isNotEmpty)
      .toList();

  List<String> get items => originalData
      .map((e) => e['item_name']?.toString() ?? '')
      .toSet()
      .where((e) => e.isNotEmpty)
      .toList();
}
