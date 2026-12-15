import '../../models/auth/permission_service.dart';
import '../api/api_client.dart';
import '../api/endpoints.dart';
import 'token_storage.dart';

class AuthService {
  static Future<LoginResult> login(
      String username, String password, String roleNew, String oltCode) async {
    try {
      final res = await ApiClient.post(
        ApiEndpoints.login,
        {
          'username': username,
          'password': password,
          'role': roleNew,
          'outlet_code': oltCode,
        },
      );

      if (res == null) throw Exception("No response from server");

      if (res['success'] != true) {
        if (res['maintenance'] == true) {
          return LoginResult(
            success: false,
            licenseStatus: 'MAINTENANCE',
            daysRemaining: 0,
            message: res['message'] ?? 'System Under Scheduled Maintenance',
          );
        }
        if (res['license_status'] == 'EXPIRED') {
          return LoginResult(
            success: false,
            licenseStatus: 'EXPIRED',
            daysRemaining: 0,
            message: res['message'] ?? 'License expired',
          );
        }
        throw Exception(res['message'] ?? "Login failed");
      }

      if (res['license_status'] == 'EXPIRED') {
        ApiClient.showLicenseExpiredLockoutDialog(
          message: res['message']?.toString() ?? 'Software license has expired. Cloud subscription requires renewal to continue.',
        );
        return LoginResult(
          success: false,
          licenseStatus: 'EXPIRED',
          daysRemaining: 0,
          message: res['message'] ?? 'Software license has expired. Cloud subscription requires renewal to continue.',
        );
      }

      final token = res['token'];
      if (token == null) throw Exception("Token not received from server");

      final user = res['user'] ?? {};
      final role = user['role'] ?? '';
      final permissions = List<String>.from(user['permissions'] ?? <String>[]);

      PermissionService.init(
        role: role,
        permissions: permissions,
      );

      await Future.wait([
        TokenStorage.save(token),
        TokenStorage.saveRole(role),
        TokenStorage.savePermissions(permissions),
        TokenStorage.saveUser(user),
        TokenStorage.saveLoginTime(),
      ]);

      return LoginResult(
        success: true,
        licenseStatus: res['license_status'] ?? 'VALID',
        daysRemaining: res['days_remaining'] ?? 999,
        message: 'Success',
      );
    } catch (e) {
      throw Exception(e.toString().replaceAll('Exception:', '').trim());
    }
  }

  static Future<LoginResult> pinLogin(
      String pin, String oltCode, {String? username, String? role}) async {
    try {
      final res = await ApiClient.post(
        ApiEndpoints.pinLogin,
        {
          'pin': pin,
          'outlet_code': oltCode,
          if (username != null && username.isNotEmpty) 'username': username,
          if (role != null && role.isNotEmpty) 'role': role,
        },
      );

      if (res == null) throw Exception("No response from server");

      if (res['success'] != true) {
        if (res['maintenance'] == true) {
          return LoginResult(
            success: false,
            licenseStatus: 'MAINTENANCE',
            daysRemaining: 0,
            message: res['message'] ?? 'System Under Scheduled Maintenance',
          );
        }
        if (res['license_status'] == 'EXPIRED') {
          return LoginResult(
            success: false,
            licenseStatus: 'EXPIRED',
            daysRemaining: 0,
            message: res['message'] ?? 'License expired',
          );
        }
        throw Exception(res['message'] ?? "PIN Login failed");
      }

      if (res['license_status'] == 'EXPIRED') {
        ApiClient.showLicenseExpiredLockoutDialog(
          message: res['message']?.toString() ?? 'Software license has expired. Cloud subscription requires renewal to continue.',
        );
        return LoginResult(
          success: false,
          licenseStatus: 'EXPIRED',
          daysRemaining: 0,
          message: res['message'] ?? 'Software license has expired. Cloud subscription requires renewal to continue.',
        );
      }

      final token = res['token'];
      if (token == null) throw Exception("Token not received from server");

      final user = res['user'] ?? {};
      final userRole = user['role'] ?? '';
      final permissions = List<String>.from(user['permissions'] ?? <String>[]);

      PermissionService.init(
        role: userRole,
        permissions: permissions,
      );

      await Future.wait([
        TokenStorage.save(token),
        TokenStorage.saveRole(userRole),
        TokenStorage.savePermissions(permissions),
        TokenStorage.saveUser(user),
        TokenStorage.saveLoginTime(),
      ]);

      return LoginResult(
        success: true,
        licenseStatus: res['license_status'] ?? 'VALID',
        daysRemaining: res['days_remaining'] ?? 999,
        message: 'Success',
      );
    } catch (e) {
      throw Exception(e.toString().replaceAll('Exception:', '').trim());
    }
  }

  static Future<LoginResult> qrLogin(String qrToken, String oltCode) async {
    try {
      final res = await ApiClient.post(
        ApiEndpoints.qrLogin,
        {
          'qr_token': qrToken,
          'outlet_code': oltCode,
        },
      );

      if (res == null) throw Exception("No response from server");

      if (res['success'] != true) {
        if (res['maintenance'] == true) {
          return LoginResult(
            success: false,
            licenseStatus: 'MAINTENANCE',
            daysRemaining: 0,
            message: res['message'] ?? 'System Under Scheduled Maintenance',
          );
        }
        if (res['license_status'] == 'EXPIRED') {
          return LoginResult(
            success: false,
            licenseStatus: 'EXPIRED',
            daysRemaining: 0,
            message: res['message'] ?? 'License expired',
          );
        }
        throw Exception(res['message'] ?? "QR Badge Login failed");
      }

      if (res['license_status'] == 'EXPIRED') {
        ApiClient.showLicenseExpiredLockoutDialog(
          message: res['message']?.toString() ?? 'Software license has expired. Cloud subscription requires renewal to continue.',
        );
        return LoginResult(
          success: false,
          licenseStatus: 'EXPIRED',
          daysRemaining: 0,
          message: res['message'] ?? 'Software license has expired. Cloud subscription requires renewal to continue.',
        );
      }

      final token = res['token'];
      if (token == null) throw Exception("Token not received from server");

      final user = res['user'] ?? {};
      final userRole = user['role'] ?? '';
      final permissions = List<String>.from(user['permissions'] ?? <String>[]);

      PermissionService.init(
        role: userRole,
        permissions: permissions,
      );

      await Future.wait([
        TokenStorage.save(token),
        TokenStorage.saveRole(userRole),
        TokenStorage.savePermissions(permissions),
        TokenStorage.saveUser(user),
        TokenStorage.saveLoginTime(),
      ]);

      return LoginResult(
        success: true,
        licenseStatus: res['license_status'] ?? 'VALID',
        daysRemaining: res['days_remaining'] ?? 999,
        message: 'Success',
      );
    } catch (e) {
      throw Exception(e.toString().replaceAll('Exception:', '').trim());
    }
  }

  static Future<bool> requestOutletSwitchOtp(dynamic targetOutletId) async {
    final res = await ApiClient.post(
      '/api/auth/switch-outlet/request-otp',
      {'target_outlet_id': targetOutletId},
      silent: true,
    );
    if (res?['success'] != true) {
      throw Exception(res?['message'] ?? 'Could not request the outlet verification code.');
    }
    return res['requires_otp'] == true;
  }

  static Future<bool> switchOutlet(dynamic targetOutletId, {String? otp}) async {
    try {
      final res = await ApiClient.post(
        '/api/auth/switch-outlet',
        {'target_outlet_id': targetOutletId, if (otp != null) 'otp': otp},
        silent: true,
      );

      if (res == null || res['success'] != true) {
        throw Exception(res?['message'] ?? 'Failed to switch outlet');
      }

      if (res['license_status'] == 'EXPIRED') {
        ApiClient.showLicenseExpiredLockoutDialog(
          message: res['message']?.toString() ?? 'Software license has expired. Cloud subscription requires renewal to continue.',
        );
        return false;
      }

      final token = res['token'];
      final user = res['user'] ?? {};
      final role = user['role'] ?? '';
      final permissions = List<String>.from(user['permissions'] ?? <String>[]);

      PermissionService.init(
        role: role,
        permissions: permissions,
      );

      await TokenStorage.save(token);
      await TokenStorage.saveRole(role);
      await TokenStorage.savePermissions(permissions);
      await TokenStorage.saveUser(user);
      await TokenStorage.saveLoginTime();

      return true;
    } catch (e) {
      throw Exception(e.toString().replaceAll('Exception:', '').trim());
    }
  }

  static Future<void> logout() async {
    await TokenStorage.clear();
  }
}

class LoginResult {
  final bool success;
  final String licenseStatus;
  final int daysRemaining;
  final String message;

  LoginResult({
    required this.success,
    required this.licenseStatus,
    required this.daysRemaining,
    required this.message,
  });
}
