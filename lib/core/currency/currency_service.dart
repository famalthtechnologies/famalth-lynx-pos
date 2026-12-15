import 'dart:async';
import 'package:intl/intl.dart';
import '../../models/inventory/settings/system_settings_model.dart';

class CurrencyService {
  static String _symbol = '';
  static String _code = 'XXX';
  static String billingCountry = '';
  static String _position = 'BEFORE'; // 'BEFORE' or 'AFTER'
  static int _decimals = 2;

  static final Object _receiptCurrencyKey = Object();
  static String? get _receiptCode => Zone.current[_receiptCurrencyKey] as String?;
  static String get code => _receiptCode ?? _code;
  static String get symbol => _receiptCode == null ? _symbol : code;
  static String get position => _receiptCode == null ? _position : 'BEFORE';
  static int get decimals => _receiptCode == null
      ? _decimals
      : NumberFormat.currency(name: code).decimalDigits ?? 2;

  // Keep concurrent print jobs independent of each other and of the live POS settings.
  static T withReceiptCurrency<T>(String? snapshot, T Function() render) {
    final value = snapshot?.trim().toUpperCase();
    if (value == null || value == 'XXX' || !RegExp(r'^[A-Z]{3}$').hasMatch(value)) {
      return render();
    }
    return runZoned(render, zoneValues: {_receiptCurrencyKey: value});
  }

  static void setCurrency(String? symbol, [String? code, String? position, int? decimals]) {
    if (symbol != null && symbol.trim().isNotEmpty) {
      _symbol = symbol.trim();
    }
    if (code != null && code.trim().isNotEmpty) {
      _code = code.trim().toUpperCase();
    }
    if (position != null && position.trim().isNotEmpty) {
      _position = position.trim();
    }
    if (decimals != null) {
      _decimals = decimals;
    }
  }

  static bool get _hasSpacing {
    final sym = symbol.trim();
    if (sym.isEmpty) return false;
    // Single character symbols ($, ₹, £, €, ¥, ৳, ₱, ₩, etc.) have no space
    if (sym.length == 1) return false;
    // Multi-letter currency codes / words (KSh, AED, USD, KES, Rs., etc.) have a space
    return true;
  }

  static void updateFromSettings(SystemSettings settings) {
    billingCountry = settings.billingCountry;
    _symbol = settings.baseCurrencySymbol;
    _code = settings.baseCurrencyCode.isNotEmpty ? settings.baseCurrencyCode : 'XXX';
    _position = settings.currencySymbolPosition;
    _decimals = settings.currencyDecimals;
  }

  static NumberFormat get currencyFormat => NumberFormat.currency(
        locale: code == 'INR' ? 'en_IN' : 'en_US',
        name: code,
        symbol: symbol,
        customPattern: _currencyPattern,
        decimalDigits: CurrencyService.decimals,
      );

  static String get _currencyPattern {
    final number = code == 'INR' ? '#,##,##0' : '#,##0';
    final space = _hasSpacing ? ' ' : '';
    return position == 'AFTER' ? '$number$space¤' : '¤$space$number';
  }

  static NumberFormat get compactCurrencyFormat => position == 'AFTER'
      ? currencyFormat
      : NumberFormat.compactCurrency(
        locale: code == 'INR' ? 'en_IN' : 'en_US',
        symbol: _hasSpacing ? '$symbol ' : symbol,
      );

  static String format(dynamic amount, [int? decimals]) =>
      formatFor(amount, decimals: decimals);

  static String formatWithSymbol(dynamic amount, String overrideSymbol, [int? decimals]) =>
      formatFor(amount, symbol: overrideSymbol, decimals: decimals);

  static String formatFor(
    dynamic amount, {
    String? symbol,
    String? position,
    int? decimals,
  }) {
    final num numValue = amount is num ? amount : (num.tryParse(amount?.toString() ?? '0') ?? 0);
    final d = (decimals ?? CurrencyService.decimals).clamp(0, 20);
    final formattedAmount = numValue.toDouble().toStringAsFixed(d);
    final sym = (symbol ?? CurrencyService.symbol).trim();
    final hasSpace = sym.length > 1;
    final space = hasSpace ? ' ' : '';
    if ((position ?? CurrencyService.position) == 'AFTER') {
      return '$formattedAmount$space$sym';
    } else {
      return '$sym$space$formattedAmount';
    }
  }
}
