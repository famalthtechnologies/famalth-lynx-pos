import 'package:shared_preferences/shared_preferences.dart';
import 'control_plane_storage.dart';
import 'token_storage.dart';

/// Centralized check to determine if any app in the suite currently has an
/// active authenticated user session. Used to restrict server endpoint changes
/// to pre-login screens only.
class SessionGuard {
  static bool _isCompanionSessionKey(String key) =>
      key == 'delivery_logged_in_customer' ||
      key == 'delivery_logged_in_rider' ||
      key == 'transport_driver_token' ||
      key == 'clinic_patient_profile' ||
      key == 'dining_auth_token' ||
      key.startsWith('dining_auth_token_') ||
      key == 'dining_customer_profile' ||
      key.startsWith('dining_customer_profile_');

  static Future<void> clearForConfigurationRecovery() async {
    await TokenStorage.clear();
    await ControlPlaneStorage.clear();
    final prefs = await SharedPreferences.getInstance();
    for (final key in prefs.getKeys().where(_isCompanionSessionKey)) {
      await prefs.remove(key);
    }
  }

  static Future<bool> hasActiveLoginSession() async {
    try {
      // 1. Standard POS, Mobile Billing, Waiter, Supplier, Employee HRMS
      final token = await TokenStorage.read();
      if (token != null && token.isNotEmpty) {
        return true;
      }

      // 2. Master Control Plane
      if (await ControlPlaneStorage.isAuthenticated()) {
        return true;
      }

      final prefs = await SharedPreferences.getInstance();

      for (final key in prefs.getKeys().where(_isCompanionSessionKey)) {
        final val = prefs.getString(key);
        if (val != null && val.trim().isNotEmpty) {
          return true;
        }
      }
    } catch (_) {
      // Fail open only if SharedPreferences cannot be read; normal path handles all keys.
    }
    return false;
  }
}
