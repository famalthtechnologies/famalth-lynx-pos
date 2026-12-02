import 'package:flutter_test/flutter_test.dart';
import 'package:retailpos/core/currency/currency_service.dart';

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
}
