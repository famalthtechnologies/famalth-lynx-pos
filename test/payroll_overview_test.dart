import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:retailpos/core/currency/currency_service.dart';
import 'package:retailpos/screens/hrms/payroll_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('Calculate Preview lines up and totals the ledger through Net Pay',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1600, 1200);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    Map<String, dynamic> employee(String name, int multiplier) => {
          'employee_name': name,
          'prorated_salary': 100 * multiplier,
          'gross_pay': 100 * multiplier,
          'total_deductions': 20 * multiplier,
          'net_pay': 80 * multiplier,
          'components_breakdown': {
            'attendance_analytics': {
              'salary_days': 20,
              'less_hours_debit_amount': 5 * multiplier,
              'unpaid_leave_deduction_amount': 30 * multiplier,
            },
            'payroll_calculation': {
              'basic_earning': 60 * multiplier,
              'penalty_deduction': 5 * multiplier,
              'salary_components': [
                {'name': 'Allowance', 'nature': 'Earning', 'amount': 40 * multiplier},
                {'name': 'Equipment', 'nature': 'Deduction', 'amount': 10 * multiplier},
              ],
            },
          },
        };

    await http.runWithClient(() async {
      await tester.pumpWidget(const MaterialApp(home: PayrollScreen()));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Calculate Preview'));
      await tester.pumpAndSettle();

      final table = tester.widget<DataTable>(find.byType(DataTable));
      expect(table.rows, hasLength(3));
      expect(table.rows.every((row) => row.cells.length == table.columns.length),
          isTrue);
      final labels = table.columns.map((column) => (column.label as Text).data).toList();
      String? cell(DataRow row, String label) =>
          (row.cells[labels.indexOf(label)].child as Text).data;
      final first = table.rows.first;
      final total = table.rows.last;
      expect(cell(first, 'Basic Earning'), CurrencyService.format(60));
      expect(cell(first, 'Equipment'), CurrencyService.format(10));
      expect(cell(total, 'Employee'), 'Total (2)');
      expect(cell(total, 'Paid Days'), '40.0');
      expect(cell(total, 'Basic Earning'), CurrencyService.format(180));
      expect(cell(total, 'Allowance'), CurrencyService.format(120));
      expect(cell(total, 'Unpaid Leave Impact'), CurrencyService.format(90));
      expect(cell(total, 'Gross Pay'), CurrencyService.format(300));
      expect(cell(total, 'Total Deductions'), CurrencyService.format(60));
      expect(labels.last, 'Net Pay');
      expect(cell(total, 'Net Pay'), CurrencyService.format(240));
    }, () => MockClient((request) async {
      final rows = request.url.path == '/api/hrms/payroll/preview'
          ? [employee('Asha', 1), employee('Ravi', 2)]
          : [];
      return http.Response(jsonEncode({'success': true, 'data': rows}), 200,
          headers: {'content-type': 'application/json'});
    }));
  });

  testWidgets('saved payroll totals use one run and split short-hours deductions',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1600, 1200);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    final approved = {
      'id': 1,
      'employee_name': 'Asha',
      'payrollRun': {'id': 1, 'status': 'Approved'},
      'prorated_salary': 100,
      'gross_pay': 100,
      'shortage_penalties': 15,
      'total_deductions': 15,
      'net_pay': 85,
      'components_breakdown': {
        'Basic Pay': 70,
        'Allowance': 30,
        'attendance_analytics': {'less_hours_debit_amount': 5},
      },
    };

    await http.runWithClient(() async {
      await tester.pumpWidget(const MaterialApp(home: PayrollScreen()));
      await tester.pumpAndSettle();

      final table = tester.widget<DataTable>(find.byType(DataTable));
      String? cell(DataRow row, String label) {
        final column = table.columns.indexWhere(
          (column) => column.label is Text && (column.label as Text).data == label,
        );
        return (row.cells[column].child as Text).data;
      }

      expect(table.rows, hasLength(2));
      expect(cell(table.rows.first, 'Basic Earning'), CurrencyService.format(70));
      expect(cell(table.rows.last, 'Penalties/Shortage'), CurrencyService.format(10));
      expect(cell(table.rows.last, 'Less Hours Ded.'), CurrencyService.format(5));
      expect(cell(table.rows.last, 'Net Pay'), CurrencyService.format(85));
      expect(find.text('Calculate Preview'), findsNothing);
    }, () => MockClient((request) async {
      final rows = request.url.path == '/api/hrms/payroll/history'
          ? [
              {...approved, 'id': 2, 'payrollRun': {'id': 2, 'status': 'Draft'}, 'net_pay': 900},
              approved,
            ]
          : [];
      return http.Response(jsonEncode({'success': true, 'data': rows}), 200,
          headers: {'content-type': 'application/json'});
    }));
  });
}
