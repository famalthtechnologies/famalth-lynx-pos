import 'dart:typed_data';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../../main.dart';
import '../../screens/auth/login_screen.dart';
import '../../screens/mobile_billing/mobile_billing_auth_screen.dart';
import '../../screens/control_plane/control_plane_login_screen.dart';
import '../auth/control_plane_storage.dart';
import '../auth/token_storage.dart';
import '../config/app_config.dart';

class ApiClient {
  static String get baseUrl => AppConfig.baseUrl;

  static Uri _uri(String path) {
    // Avoid accidental double slashes when baseUrl ends with '/' and path starts with '/'.
    // Also supports users configuring baseUrl with/without trailing slash.
    if (path.startsWith('http://') || path.startsWith('https://')) {
      return Uri.parse(path);
    }
    final base = Uri.parse(AppConfig.baseUrl);
    return base.resolve(path);
  }

  // ---------------- COMMON HEADERS ----------------
  static Future<Map<String, String>> _headers([String? path, String? overrideToken]) async {
    String? token;
    final cleanPath = (path ?? '').trim();
    final isControlPlaneRoute = cleanPath.contains('api/v1/control-plane') || isAdminConsole;
    final isPublicCpRoute = cleanPath.contains('auth/login') ||
        cleanPath.contains('auth/request-owner-setup-otp') ||
        cleanPath.contains('auth/setup-status') ||
        cleanPath.contains('auth/initialize-master') ||
        cleanPath.contains('auth/recover-username') ||
        cleanPath.contains('auth/forgot-password') ||
        cleanPath.contains('license-and-rm-status') ||
        cleanPath.contains('register-property');

    if (overrideToken != null && overrideToken.isNotEmpty) {
      token = overrideToken;
    } else if (isControlPlaneRoute) {
      token = await ControlPlaneStorage.getToken();
      // Only client-facing CP routes (like license warning banner or POS ticket creation) fallback to merchant token
      if (token == null && (isPublicCpRoute || cleanPath.contains('support/tickets'))) {
        token = await TokenStorage.read();
      }
    } else {
      token = await TokenStorage.read();
    }

    final userMap = await TokenStorage.getUser();
    final int activeOutletId = int.tryParse((userMap?['outlet_id'] ?? userMap?['outletId'] ?? userMap?['property_id'] ?? userMap?['propertyId'] ?? 1).toString()) ?? 1;
    final String outletCode = (userMap?['outlet_code'] ?? userMap?['outletCode'] ?? (AppConfig.outlets.isNotEmpty ? AppConfig.outlets.first : '')).toString().trim();

    return {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
      'x-outlet-id': activeOutletId.toString(),
      'outlet_id': activeOutletId.toString(),
      if (outletCode.isNotEmpty) 'x-outlet-code': outletCode,
      if (outletCode.isNotEmpty) 'outlet_code': outletCode,
      if (isAdminConsole || isControlPlaneRoute) 'x-client-type': 'enterprise-console',
      if (isAdminConsole || isControlPlaneRoute) 'x-control-plane': 'true',
    };
  }

  static Duration _resolveTimeout(String path, Duration? customTimeout) {
    if (customTimeout != null) return customTimeout;
    final lower = path.toLowerCase();
    if (lower.contains('recovery') ||
        lower.contains('restore') ||
        lower.contains('backup') ||
        lower.contains('drive') ||
        lower.contains('sync') ||
        lower.contains('purge') ||
        lower.contains('retention') ||
        lower.contains('snapshot') ||
        lower.contains('audit') ||
        lower.contains('migrate') ||
        lower.contains('import') ||
        lower.contains('export')) {
      return const Duration(minutes: 15);
    }
    return const Duration(seconds: 90);
  }

  // ---------------- GET ----------------
  static Future<dynamic> get(
    String path, {
    Map<String, dynamic>? queryParams,
    bool silent = false,
    Duration? timeout,
    String? token,
  }) async {
    Uri uri = _uri(path);
    if (queryParams != null && queryParams.isNotEmpty) {
      final mergedParams = Map<String, String>.from(uri.queryParameters);
      queryParams.forEach((k, v) {
        if (v != null) mergedParams[k] = v.toString();
      });
      uri = uri.replace(queryParameters: mergedParams);
    }
    final response = await http.get(
      uri,
      headers: await _headers(path, token),
    ).timeout(_resolveTimeout(path, timeout));
    return _handleResponse(response, path: path, silent: silent);
  }

  static Future<Uint8List> getPdf(String path) async {
    final response = await http.get(
      _uri(path),
      headers: await _headers(path, null),
    ).timeout(_resolveTimeout(path, null));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      _handleResponse(response, path: path);
      throw Exception('Could not load invoice PDF.');
    }
    if (!(response.headers['content-type'] ?? '').startsWith('application/pdf')) {
      throw Exception('The server did not return an invoice PDF.');
    }
    return response.bodyBytes;
  }

  // ---------------- POST ----------------
  static Future<dynamic> post(
    String path,
    dynamic body, {
    bool silent = false,
    Duration? timeout,
    String? token,
  }) async {
    final response = await http.post(
      _uri(path),
      headers: await _headers(path, token),
      body: jsonEncode(body),
    ).timeout(_resolveTimeout(path, timeout));
    return _handleResponse(response, path: path, silent: silent);
  }

  static Future<dynamic> postZip(
    String path,
    Stream<List<int>> bytes,
    int length, {
    required Duration timeout,
    String contentType = 'application/zip',
  }) async {
    final client = http.Client();
    try {
      final request = http.StreamedRequest('POST', _uri(path))
        ..headers.addAll(await _headers(path))
        ..headers['Content-Type'] = contentType
        ..contentLength = length;
      final response = await Future.wait([
        client.send(request).then(http.Response.fromStream),
        request.sink.addStream(bytes).then((_) => request.sink.close()),
      ], eagerError: true).timeout(timeout);
      final uploadResponse = response.first as http.Response;
      if (uploadResponse.statusCode == 500 &&
          uploadResponse.body.contains('Cannot destructure property') &&
          uploadResponse.body.contains('base64') &&
          uploadResponse.body.contains('req.body')) {
        throw Exception(
          'The destination server uses an older restore API. Update the server to a release that supports streamed ZIP restores, then retry.',
        );
      }
      return _handleResponse(uploadResponse, path: path);
    } finally {
      client.close();
    }
  }

  // ---------------- PUT ----------------
  static Future<dynamic> put(
    String path,
    Map body, {
    bool silent = false,
    Duration? timeout,
    String? token,
  }) async {
    final response = await http.put(
      _uri(path),
      headers: await _headers(path, token),
      body: jsonEncode(body),
    ).timeout(_resolveTimeout(path, timeout));
    return _handleResponse(response, path: path, silent: silent);
  }

  // ---------------- PATCH ----------------
  static Future<dynamic> patch(
    String path,
    dynamic body, {
    bool silent = false,
    Duration? timeout,
    String? token,
  }) async {
    final response = await http.patch(
      _uri(path),
      headers: await _headers(path, token),
      body: jsonEncode(body),
    ).timeout(_resolveTimeout(path, timeout));
    return _handleResponse(response, path: path, silent: silent);
  }

  // ---------------- DELETE ----------------
  static Future<dynamic> delete(
    String path, {
    Map? body,
    bool silent = false,
    Duration? timeout,
    String? token,
  }) async {
    final response = await http.delete(
      _uri(path),
      headers: await _headers(path, token),
      body: body != null ? jsonEncode(body) : null,
    ).timeout(_resolveTimeout(path, timeout));
    return _handleResponse(response, path: path, silent: silent);
  }

  static bool isAdminConsole = false;
  static bool _isMaintenanceDialogOpen = false;

  static void showMaintenanceLockoutDialog({
    String? title,
    String? message,
    int? remainingMinutes,
  }) {
    // Maintenance lockout is strictly for store clients / terminals, NEVER for Admin Console!
    if (isAdminConsole) return;
    if (_isMaintenanceDialogOpen) return;

    final context = globalNavigatorKey.currentContext;
    if (context == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        showMaintenanceLockoutDialog(
          title: title,
          message: message,
          remainingMinutes: remainingMinutes,
        );
      });
      return;
    }

    _isMaintenanceDialogOpen = true;

    final resolvedTitle = (title != null && title.trim().isNotEmpty)
        ? title.trim()
        : 'System Under Scheduled Maintenance';
    final resolvedMessage = (message != null && message.trim().isNotEmpty)
        ? message.trim()
        : 'Scheduled system optimization is in progress. Store operations are temporarily paused.';
    final resolvedMinutes = remainingMinutes ?? 30;

    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (BuildContext ctx) {
        return PopScope(
          canPop: false,
          child: AlertDialog(
            backgroundColor: Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            icon: const Icon(Icons.engineering_rounded, color: Color(0xFFD97706), size: 48),
            title: Text(
              resolvedTitle,
              textAlign: TextAlign.center,
              style: const TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF0F172A), fontSize: 18),
            ),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  resolvedMessage,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Color(0xFF475569), fontSize: 13, height: 1.5),
                ),
                const SizedBox(height: 16),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFFDE68A)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.access_time_filled_rounded, size: 20, color: Color(0xFFD97706)),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          resolvedMinutes > 0
                              ? 'Estimated downtime: ~$resolvedMinutes mins remaining. Store operations are paused.'
                              : 'System maintenance is active. Store operations are temporarily paused.',
                          style: const TextStyle(fontSize: 12, color: Color(0xFF92400E), fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            actions: [
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFDC2626),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  icon: const Icon(Icons.logout_rounded, size: 18),
                  label: const Text('Log Out', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                  onPressed: () async {
                    _isMaintenanceDialogOpen = false;
                    await TokenStorage.clear();
                    await ControlPlaneStorage.clear();
                    final nav = globalNavigatorKey.currentState;
                    if (nav != null) {
                      final targetScreen = ApiClient.appHomeWidget ??
                          (AppConfig.isMobileBilling
                              ? const MobileBillingAuthScreen()
                              : (isAdminConsole
                                  ? const ControlPlaneLoginScreen()
                                  : const LoginScreen()));
                      nav.pushAndRemoveUntil(
                        MaterialPageRoute(builder: (_) => targetScreen),
                        (route) => false,
                      );
                    }
                  },
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  // ---------------- LICENSE EXPIRED LOCKOUT DIALOG ----------------
  static bool _isLicenseExpiredDialogOpen = false;

  static void showLicenseExpiredLockoutDialog({String? message}) {
    if (isAdminConsole) return;
    if (_isLicenseExpiredDialogOpen) return;

    final context = globalNavigatorKey.currentContext;
    if (context == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        showLicenseExpiredLockoutDialog(message: message);
      });
      return;
    }

    _isLicenseExpiredDialogOpen = true;

    final resolvedMessage = (message != null && message.trim().isNotEmpty)
        ? message.trim()
        : 'Software license has expired. Cloud subscription requires renewal to continue.';

    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (BuildContext ctx) {
        return PopScope(
          canPop: false,
          child: AlertDialog(
            backgroundColor: Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            icon: const Icon(Icons.lock_clock_rounded, color: Color(0xFFDC2626), size: 48),
            title: const Text(
              'Enterprise License Expired',
              textAlign: TextAlign.center,
              style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF0F172A), fontSize: 18),
            ),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  resolvedMessage,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Color(0xFF475569), fontSize: 13, height: 1.5),
                ),
                const SizedBox(height: 16),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF2F2),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFFECACA)),
                  ),
                  child: const Row(
                    children: [
                      Icon(Icons.info_outline, size: 18, color: Color(0xFFDC2626)),
                      SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Your access has been locked by administration. Please renew your subscription to restore service.',
                          style: TextStyle(fontSize: 11.5, color: Color(0xFF991B1B)),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            actions: [
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFDC2626),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  icon: const Icon(Icons.logout_rounded, size: 18),
                  label: const Text('Log Out Immediately', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                  onPressed: () async {
                    _isLicenseExpiredDialogOpen = false;
                    await TokenStorage.clear();
                    await ControlPlaneStorage.clear();
                    final nav = globalNavigatorKey.currentState;
                    if (nav != null) {
                      final targetScreen = ApiClient.appHomeWidget ??
                          (AppConfig.isMobileBilling
                              ? const MobileBillingAuthScreen()
                              : const LoginScreen());
                      nav.pushAndRemoveUntil(
                        MaterialPageRoute(builder: (_) => targetScreen),
                        (route) => false,
                      );
                    }
                  },
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  // ---------------- AUTOMATIC SESSION EXPIRATION & RELOGIN HANDLER ----------------
  static Widget? appHomeWidget;
  static bool _isHandlingSessionExpired = false;

  static Future<void> handleSessionExpired({String? reason}) async {
    if (_isHandlingSessionExpired) return;
    _isHandlingSessionExpired = true;

    try {
      // Clear stored sessions
      await TokenStorage.clear();
      await ControlPlaneStorage.clear();

      final message = reason ?? 'Session expired. Please log in again.';
      showErrorSnackbar(message);

      final nav = globalNavigatorKey.currentState;
      if (nav != null) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          final targetScreen = ApiClient.appHomeWidget ??
              (AppConfig.isMobileBilling
                  ? MobileBillingAuthScreen(notice: message)
                  : (isAdminConsole
                      ? const ControlPlaneLoginScreen()
                      : const LoginScreen()));

          nav.pushAndRemoveUntil(
            MaterialPageRoute(builder: (_) => targetScreen),
            (route) => false,
          );
        });
      }
    } catch (_) {
    } finally {
      Future.delayed(const Duration(seconds: 4), () {
        _isHandlingSessionExpired = false;
      });
    }
  }

  static Future<void> checkSessionValidityOnResume() async {
    try {
      final rawToken = await TokenStorage.getRawToken();
      if (rawToken != null && rawToken.isNotEmpty) {
        if (TokenStorage.isExpired(rawToken)) {
          await handleSessionExpired(
            reason: 'Session expired while inactive. Please log in again.',
          );
        }
      }
    } catch (_) {}
  }

  // ---------------- RESPONSE HANDLER ----------------
  static dynamic _handleResponse(
    http.Response response, {
    String? path,
    bool silent = false,
  }) {
    if (response.body.isEmpty) {
      if (!silent) showErrorSnackbar('Empty server response');
      throw Exception('Empty server response');
    }
    final data = jsonDecode(response.body);
    if (response.statusCode >= 400 || (data is Map && data['success'] == false)) {
      if (response.statusCode == 503 || (data is Map && data['maintenance'] == true)) {
        // Admin console is strictly exempt from client terminal lockout
        if (isAdminConsole) {
          return {
            'success': true,
            'maintenance': true,
            'title': (data is Map ? data['title'] : null) ?? 'System Under Scheduled Maintenance',
            'message': (data is Map ? data['message'] : null) ?? 'Scheduled system optimization is in progress.',
            'remainingMinutes': data is Map ? data['remainingMinutes'] : 30,
            'data': data is Map && data['data'] != null ? data['data'] : data,
          };
        }

        final title = (data is Map ? data['title'] : null) ?? 'System Under Scheduled Maintenance';
        final message = (data is Map ? data['message'] : null) ??
            'Scheduled system optimization is in progress. Store operations are temporarily paused.';
        final rawRemaining = data is Map ? data['remainingMinutes'] : null;
        final remaining = rawRemaining is num
            ? rawRemaining.toInt()
            : (int.tryParse(rawRemaining?.toString() ?? '') ?? 30);
        final notice = '⚠️ $title: $message (~$remaining mins remaining)';

        // Present non-dismissible lockout dialog with Log Out option only
        showMaintenanceLockoutDialog(
          title: title.toString(),
          message: message.toString(),
          remainingMinutes: remaining,
        );

        // Return controlled maintenance payload without throwing unhandled exception
        return {
          'success': false,
          'maintenance': true,
          'message': notice,
          'title': title,
          'remainingMinutes': remaining,
          'data': null,
        };
      }

      final String errorMessage = (data is Map ? (data['error'] ?? data['message']) : null)?.toString() ?? "API Error";
      final String errorCode = (data is Map ? (data['error_code'] ?? data['error']) : null)?.toString() ?? "";

      final cleanPath = (path ?? '').toLowerCase().trim();
      final isAuthLoginPath = cleanPath.contains('/auth/login') ||
          cleanPath.contains('/auth/pin-login') ||
          cleanPath.contains('/auth/qr-login') ||
          cleanPath.contains('/auth/quick-users') ||
          cleanPath.contains('/auth/request-owner-setup-otp') ||
          cleanPath.contains('/auth/forgot-password') ||
          cleanPath.contains('/auth/recover-username') ||
          cleanPath.contains('employee-auth') ||
          cleanPath.contains('/login') ||
          cleanPath.contains('/auth/');

      final lowerMsg = errorMessage.toLowerCase();
      final lowerCode = errorCode.toLowerCase();

      final bool isCredentialsError = lowerMsg.contains('password') ||
          lowerMsg.contains('credential') ||
          lowerMsg.contains('invalid pin') ||
          lowerMsg.contains('incorrect pin') ||
          lowerMsg.contains('user not found') ||
          lowerMsg.contains('invalid user') ||
          lowerMsg.contains('inactive account') ||
          lowerMsg.contains('outlet code is required') ||
          lowerMsg.contains('invalid or inactive outlet') ||
          lowerMsg.contains('role not authorized') ||
          lowerCode == 'invalid_credentials' ||
          lowerCode == 'wrong_password';

      final bool isVerificationError = (path?.contains('verify') ?? false) ||
          lowerMsg.contains('pin') ||
          lowerMsg.contains('otp') ||
          lowerMsg.contains('supervisor') ||
          response.body.contains('"authorized":false');
      final bool isSessionExpired = !isAuthLoginPath &&
          !isCredentialsError &&
          !isVerificationError &&
          (response.statusCode == 401 ||
              lowerCode == 'session_expired' ||
              lowerCode == 'invalid_token' ||
              lowerCode == 'token_expired' ||
              lowerCode == 'control_plane_unauthorized' ||
              lowerMsg.contains('session expired') ||
              lowerMsg.contains('token expired') ||
              lowerMsg.contains('jwt expired') ||
              lowerMsg.contains('no token provided') ||
              lowerMsg.contains('unauthorized staff request') ||
              (response.statusCode == 403 && (lowerMsg.contains('session') || lowerMsg.contains('token'))));

      final bool isLicenseExpired = response.statusCode == 403 &&
          (lowerCode == 'license_expired' ||
              lowerMsg.contains('license expired') ||
              (data is Map && data['license_status'] == 'EXPIRED'));

      if (isLicenseExpired && !isAuthLoginPath) {
        showLicenseExpiredLockoutDialog(message: errorMessage);
      } else if (isSessionExpired && !isAuthLoginPath) {
        handleSessionExpired(reason: 'Session expired. Please log in again.');
      } else if (!isSessionExpired && !isLicenseExpired && !silent) {
        showErrorSnackbar(errorMessage);
      }

      throw Exception(errorMessage);
    }

    return data;
  }
}

void showErrorSnackbar(String message) {
  final isLockout = message.contains('Lockout') ||
      message.contains('Locked') ||
      message.contains('Blocked') ||
      message.toLowerCase().contains('temporarily locked');
  final isSessionExpired = message.toLowerCase().contains('session expired') ||
      message.toLowerCase().contains('relogin required');

  globalSnackbarKey.currentState?.showSnackBar(
    SnackBar(
      content: Row(
        children: [
          if (isLockout) ...[
            const Icon(Icons.lock_clock, color: Colors.white, size: 24),
            const SizedBox(width: 12),
          ] else if (isSessionExpired) ...[
            const Icon(Icons.timer_off_rounded, color: Colors.white, size: 24),
            const SizedBox(width: 12),
          ],
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                fontWeight: (isLockout || isSessionExpired) ? FontWeight.bold : FontWeight.normal,
                fontSize: (isLockout || isSessionExpired) ? 13.5 : 13,
              ),
            ),
          ),
        ],
      ),
      backgroundColor: isLockout
          ? Colors.red.shade800
          : (isSessionExpired ? const Color(0xFFDC2626) : Colors.red.shade600),
      behavior: SnackBarBehavior.floating,
      duration: Duration(seconds: isLockout ? 10 : (isSessionExpired ? 5 : 4)),
    ),
  );
}
