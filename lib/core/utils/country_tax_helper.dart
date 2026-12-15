import '../currency/currency_service.dart';

class CountryTaxHelper {
  CountryTaxHelper._();

  static String normalizeCountryCode(String? country) {
    if (country == null || country.trim().isEmpty) {
      final configured = CurrencyService.billingCountry.trim();
      return configured.isEmpty ? '' : normalizeCountryCode(configured);
    }
    final c = country.trim().toUpperCase();
    if (c == 'US' || c == 'USA' || c == 'UNITED STATES' || c == 'UNITED STATES OF AMERICA') return 'US';
    if (c == 'IN' || c == 'IND' || c == 'INDIA') return 'IN';
    if (c == 'KE' || c == 'KEN' || c == 'KENYA') return 'KE';
    if (c == 'GB' || c == 'UK' || c == 'UNITED KINGDOM' || c == 'GREAT BRITAIN') return 'GB';
    if (c == 'AE' || c == 'UAE' || c == 'UNITED ARAB EMIRATES') return 'AE';
    if (c == 'CA' || c == 'CAN' || c == 'CANADA') return 'CA';
    if (c == 'AU' || c == 'AUS' || c == 'AUSTRALIA') return 'AU';
    if (c == 'TZ' || c == 'TZA' || c == 'TANZANIA') return 'TZ';
    if (c == 'UG' || c == 'UGA' || c == 'UGANDA') return 'UG';
    if (c == 'RW' || c == 'RWA' || c == 'RWANDA') return 'RW';
    if (c == 'ZA' || c == 'ZAF' || c == 'SOUTH AFRICA') return 'ZA';
    if (c == 'NG' || c == 'NGA' || c == 'NIGERIA') return 'NG';
    const names = {
      'CHINA': 'CN', 'GERMANY': 'DE', 'JAPAN': 'JP', 'FRANCE': 'FR',
      'RUSSIA': 'RU', 'RUSSIAN FEDERATION': 'RU', 'ITALY': 'IT',
      'EUROZONE': 'EU',
    };
    if (names.containsKey(c)) return names[c]!;
    if (c.length == 2) return c;
    return c;
  }

  static String getDefaultCountryCode([String? country]) {
    return normalizeCountryCode(country);
  }

  static bool isIndiaCountry(String? country) {
    final normalized = normalizeCountryCode(country);
    return normalized == 'IN';
  }

  static String taxName([String? country, String? taxMode]) {
    final mode = (taxMode ?? '').trim().toUpperCase();
    if (isIndiaCountry(country)) {
      if (mode == 'IGST') return 'IGST';
      return 'GST';
    }
    final code = normalizeCountryCode(country);
    if (code == 'US') return 'Sales Tax';
    if (code == 'CA') return 'GST/HST';
    if (code == 'JP') return 'Consumption Tax';
    if (['CN', 'DE', 'GB', 'FR', 'RU', 'IT', 'EU', 'KE', 'AE'].contains(code)) {
      return 'VAT';
    }
    return 'Tax';
  }

  static String taxPercentLabel([String? country, String? taxMode]) {
    return '${taxName(country, taxMode)} %';
  }

  static String taxAmountLabel([String? country, String? taxMode]) {
    return '${taxName(country, taxMode)} Amt';
  }

  static String taxIdLabel([String? country]) {
    final norm = normalizeCountryCode(country);
    if (norm == 'US') return 'Tax ID';
    if (norm == 'KE') return 'PIN';
    if (norm == 'GB') return 'VAT Reg No';
    if (norm == 'AE') return 'TRN';
    if (norm == 'IN') return 'GSTIN';
    if (norm == 'CA') return 'GST/HST Registration No.';
    if (norm == 'JP') return 'Issuer Registration No.';
    if (['DE', 'FR', 'IT', 'EU'].contains(norm)) return 'VAT ID';
    return 'Tax ID';
  }

  static String businessRegLabel([String? country]) {
    final norm = normalizeCountryCode(country);
    if (norm == 'US') return 'State Tax ID';
    if (norm == 'KE') return 'Business Reg No';
    if (norm == 'GB') return 'CRN';
    if (norm == 'AE') return 'Trade License';
    if (norm == 'IN') return 'PAN';
    return 'Business Registration No.';
  }
}
