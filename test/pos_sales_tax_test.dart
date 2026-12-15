import 'package:flutter_test/flutter_test.dart';
import 'package:retailpos/core/billing/pos_billing_engine.dart';
import 'package:retailpos/models/inventory/sale_item_model.dart';

void main() {
  test('local checkout allocates invoice-level tax rounding across lines', () {
    final invoice = PosBillingEngine.compute(
      items: List.generate(3, (index) => SaleItem(
        itemId: index + 1, itemCode: 'TEST-$index', itemName: 'Test item',
        barcode: '', unit: 'ea', qty: 1, rate: 4, taxPercent: 10, taxType: 'VAT',
      )),
      taxMode: 'EXCLUSIVE', taxPrecision: 0, schemeDiscountAmount: 0,
      manualDiscountAmount: 0, charges: const [],
    );
    expect(invoice.items.map((item) => item.taxAmount), [0, 1, 0]);
    expect(invoice.totalTax, 1);
    expect(invoice.netAmount, 13);
  });

  test('checkout keeps a configured sales tax as a single rate', () {
    for (final taxType in ['SALES_TAX', 'COMPOSITE', 'GST']) {
      final invoice = PosBillingEngine.compute(
        items: [
          SaleItem(
            itemId: 1,
            itemCode: 'TEST',
            itemName: 'Test item',
            barcode: '',
            unit: 'ea',
            qty: 1,
            rate: 100,
            taxType: taxType,
            taxPercent: 8.25,
          ),
        ],
        taxMode: 'US_SALES_TAX',
        schemeDiscountAmount: 0,
        manualDiscountAmount: 0,
        charges: const [],
      );
      expect(invoice.taxSummary.single.code, 'SALES_TAX');
      expect(invoice.taxSummary.single.rate, 8.25);
      expect(invoice.totalTax, 8.25);
    }
  });
}
