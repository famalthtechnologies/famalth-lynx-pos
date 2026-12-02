import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:retailpos/controllers/restaurant/restaurant_controller.dart';
import 'package:retailpos/core/currency/currency_service.dart';
import 'package:retailpos/screens/restaurant/reservation_report_screen.dart';

class _RestaurantFixture extends RestaurantController {
  @override
  Future<void> loadReservations() async {
    reservations = [
      {
        'status': 'Cancelled',
        'customer_name': 'Test guest',
        'hall_charges': 5000,
        'items_total': 1000,
        'total_cost': 6000,
        'advance_paid': 500,
        'advance_refunded': 200,
        'advance_refund_pending': 300,
      },
    ];
    notifyListeners();
  }
}

void main() {
  testWidgets('cancelled reservations show refunded and pending advance amounts',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1920, 1080);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    await tester.pumpWidget(
      ChangeNotifierProvider<RestaurantController>(
        create: (_) => _RestaurantFixture(),
        child: const MaterialApp(home: ReservationReportScreen()),
      ),
    );
    await tester.pumpAndSettle();

    final table = tester.widget<DataTable>(find.byType(DataTable));
    final refundColumn = table.columns.indexWhere(
      (column) => (column.label as Text).data == 'Advance Refunded',
    );
    expect(refundColumn, greaterThanOrEqualTo(0));
    final amounts = table.rows.single.cells[refundColumn].child as Column;
    expect(
      amounts.children.map((child) => (child as Text).data),
      [CurrencyService.format(200), 'Pending ${CurrencyService.format(300)}'],
    );
    expect(find.text(CurrencyService.format(0)), findsOneWidget);
    expect(find.text(CurrencyService.format(5500)), findsNothing);

    final view = find.byTooltip('View Quotation');
    await tester.ensureVisible(view);
    await tester.tap(view);
    await tester.pumpAndSettle();
    final dialog = find.byType(AlertDialog);
    expect(find.descendant(of: dialog, matching: find.text('Advance Refunded')),
        findsOneWidget);
    expect(find.descendant(of: dialog, matching: find.text('Refund Pending')),
        findsOneWidget);
    expect(find.descendant(of: dialog, matching: find.text(CurrencyService.format(200))),
        findsOneWidget);
    expect(find.descendant(of: dialog, matching: find.text(CurrencyService.format(300))),
        findsOneWidget);
    expect(find.descendant(of: dialog, matching: find.text('Balance Payable')),
        findsNothing);
  });
}
