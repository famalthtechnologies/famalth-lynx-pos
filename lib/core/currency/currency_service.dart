import 'package:intl/intl.dart';
import '../../models/inventory/settings/system_settings_model.dart';

class CurrencyService {
  static String _symbol = '₹';
  static String _code = 'INR';
  static String _position = 'BEFORE'; // 'BEFORE' or 'AFTER'
  static int _decimals = 2;

  static String get symbol => _symbol;
  static String get code => _code;
  static String get position => _position;
  static int get decimals => _decimals;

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
    final sym = _symbol.trim();
    if (sym.isEmpty) return false;
    // Single character symbols ($, ₹, £, €, ¥, ৳, ₱, ₩, etc.) have no space
    if (sym.length == 1) return false;
    // Multi-letter currency codes / words (KSh, AED, USD, KES, Rs., etc.) have a space
    return true;
  }

  static void updateFromSettings(SystemSettings settings) {
    _symbol = settings.baseCurrencySymbol.isNotEmpty ? settings.baseCurrencySymbol : '₹';
    _code = settings.baseCurrencyCode.isNotEmpty ? settings.baseCurrencyCode : 'INR';
    _position = settings.currencySymbolPosition;
    _decimals = settings.currencyDecimals;
  }

  static NumberFormat get currencyFormat => NumberFormat.currency(
        locale: _code == 'INR' ? 'en_IN' : 'en_US',
        name: _code,
        symbol: _symbol,
        customPattern: _currencyPattern,
        decimalDigits: _decimals,
      );

  static String get _currencyPattern {
    final number = _code == 'INR' ? '#,##,##0' : '#,##0';
    final space = _hasSpacing ? ' ' : '';
    return _position == 'AFTER' ? '$number$space¤' : '¤$space$number';
  }

  static NumberFormat get compactCurrencyFormat => _position == 'AFTER'
      ? currencyFormat
      : NumberFormat.compactCurrency(
        locale: _code == 'INR' ? 'en_IN' : 'en_US',
        symbol: _hasSpacing ? '$_symbol ' : _symbol,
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
    final d = (decimals ?? _decimals).clamp(0, 20);
    final formattedAmount = numValue.toDouble().toStringAsFixed(d);
    final sym = (symbol ?? _symbol).trim();
    final hasSpace = sym.length > 1;
    final space = hasSpace ? ' ' : '';
    if ((position ?? _position) == 'AFTER') {
      return '$formattedAmount$space$sym';
    } else {
      return '$sym$space$formattedAmount';
    }
  }
}
