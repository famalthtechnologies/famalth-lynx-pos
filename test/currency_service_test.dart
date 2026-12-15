import 'package:flutter_test/flutter_test.dart';
import 'package:retailpos/core/currency/currency_service.dart';
import 'package:retailpos/core/utils/country_tax_helper.dart';

void main() {
  tearDown(() => CurrencyService.setCurrency('₹', 'INR', 'BEFORE', 2));

  test('configured symbol, position and precision apply to amounts and reports', () {
    CurrencyService.setCurrency('KSh', 'KES', 'AFTER', 3);

    expect(CurrencyService.format(1234.5), '1234.500 KSh');
    expect(CurrencyService.currencyFormat.format(1234.5), '1,234.500 KSh');
    expect(CurrencyService.formatWithSymbol(5, 'KES'), '5.000 KES');

    CurrencyService.setCurrency('€', 'EUR', 'BEFORE', 2);

    expect(CurrencyService.format(1234.5), '€1234.50');
    expect(CurrencyService.currencyFormat.format(1234.5), '€1,234.50');
  });

  test('outlet formatting can be applied without changing the app currency', () {
    CurrencyService.setCurrency('£', 'GBP', 'BEFORE', 2);

    expect(
      CurrencyService.formatFor(12.5, symbol: 'AED', position: 'AFTER', decimals: 1),
      '12.5 AED',
    );
    expect(CurrencyService.format(12.5), '£12.50');
  });

  test('simultaneous receipt jobs keep the original currency and precision', () async {
    CurrencyService.setCurrency('₹', 'INR', 'BEFORE', 2);
    final totals = await Future.wait([
      CurrencyService.withReceiptCurrency('JPY', () async {
        await Future<void>.delayed(Duration.zero);
        return CurrencyService.format(1234);
      }),
      CurrencyService.withReceiptCurrency('CNY', () async {
        await Future<void>.delayed(Duration.zero);
        return CurrencyService.format(12.5);
      }),
    ]);

    expect(totals, ['JPY 1234', 'CNY 12.50']);
    expect(CurrencyService.format(12.5), '₹12.50');
  });

  test('the ten audited countries have local tax labels', () {
    const labels = {
      'United States': 'Sales Tax',
      'China': 'VAT',
      'Germany': 'VAT',
      'Japan': 'Consumption Tax',
      'United Kingdom': 'VAT',
      'India': 'GST',
      'France': 'VAT',
      'Russia': 'VAT',
      'Italy': 'VAT',
      'Canada': 'GST/HST',
    };
    for (final entry in labels.entries) {
      expect(CountryTaxHelper.taxName(entry.key), entry.value);
      expect(CountryTaxHelper.isIndiaCountry(entry.key), entry.key == 'India');
    }
  });
}
