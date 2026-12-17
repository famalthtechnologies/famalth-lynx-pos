import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../api/api_client.dart';
import '../auth/token_storage.dart';
import '../config/app_config.dart';
import '../settings/local_preferences.dart';

class CloudMigrationService {
  /// Test reachability and compatibility of the destination cloud server
  static Future<Map<String, dynamic>> testCloudConnection(String cloudUrl) async {
    String cleanUrl = cloudUrl.trim();
    if (cleanUrl.endsWith('/')) {
      cleanUrl = cleanUrl.substring(0, cleanUrl.length - 1);
    }

    try {
      final uri = Uri.parse('$cleanUrl/api/public/migration/ping');
      final response = await http.get(uri).timeout(const Duration(seconds: 8));

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        return {
          'success': true,
          'message': data['message'] ?? 'Cloud Server Connected',
          'version': data['version'] ?? '2.0',
          'supported_modes': data['supported_modes'] ?? ['MERGE_OUTLET'],
        };
      } else {
        return {
          'success': false,
          'message': 'Cloud server returned error code ${response.statusCode}',
        };
      }
    } catch (e) {
      debugPrint('[MIGRATION] Ping failed: $e');
      return {
        'success': false,
        'message': 'Could not connect to Cloud Server: $e',
      };
    }
  }

  /// Request a 6-digit migration verification OTP sent to the registered outlet email
  static Future<Map<String, dynamic>> requestMigrationOtp({
    required String serverUrl,
    required String outletCode,
    String scope = 'OUTLET',
    bool forCloudUpload = false,
  }) async {
    String cleanUrl = serverUrl.trim();
    if (cleanUrl.endsWith('/')) {
      cleanUrl = cleanUrl.substring(0, cleanUrl.length - 1);
    }

    try {
      final uri = Uri.parse('$cleanUrl/api/public/migration/request-otp');
      final response = await http.post(
        uri,
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'outlet_code': outletCode,
          'scope': 'OUTLET',
          if (forCloudUpload) 'purpose': 'IMPORT',
        }),
      ).timeout(const Duration(seconds: 15));

      final data = jsonDecode(response.body);
      if (response.statusCode == 200 && data['success'] == true) {
        return {
          'success': true,
          'message': data['message'] ?? 'Security OTP sent to registered email.',
          'masked_email': data['masked_email'] ?? '',
        };
      } else {
        return {
          'success': false,
          'message': data['message'] ?? 'Failed to send verification OTP.',
        };
      }
    } catch (e) {
      debugPrint('[MIGRATION] OTP Request failed: $e');
      return {
        'success': false,
        'message': 'Could not connect to server for OTP verification: $e',
      };
    }
  }

  /// Verify the 6-digit security OTP with the server
  static Future<Map<String, dynamic>> verifyMigrationOtp({
    required String serverUrl,
    required String outletCode,
    required String otp,
    String scope = 'OUTLET',
  }) async {
    String cleanUrl = serverUrl.trim();
    if (cleanUrl.endsWith('/')) {
      cleanUrl = cleanUrl.substring(0, cleanUrl.length - 1);
    }

    try {
      final uri = Uri.parse('$cleanUrl/api/public/migration/verify-otp');
      final response = await http.post(
        uri,
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'outlet_code': outletCode,
          'scope': 'OUTLET',
          'otp': otp.trim(),
        }),
      ).timeout(const Duration(seconds: 10));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200 && data['success'] == true,
        'message': data['message'] ?? 'Invalid OTP code.',
      };
    } catch (e) {
      debugPrint('[MIGRATION] OTP Verify failed: $e');
      return {
        'success': false,
        'message': 'Could not verify OTP: $e',
      };
    }
  }

  /// Package and export all local store data from the offline backend
  static Future<Map<String, dynamic>> exportLocalStoreBundle({
    String? outletCode,
    String scope = 'OUTLET',
    String? otp,
  }) async {
    try {
      final resolvedCode = (outletCode != null && outletCode.trim().isNotEmpty)
          ? outletCode.trim()
          : (await TokenStorage.getOutletCode() ?? '');
      final res = await ApiClient.post('/api/public/migration/export-bundle', {
        'outlet_code': resolvedCode,
        'scope': 'OUTLET',
        if (otp != null && otp.isNotEmpty) 'otp': otp,
      });

      if (res['success'] == true && res['bundle'] != null) {
        return {
          'success': true,
          'bundle': res['bundle'],
          'stats': res['stats'] ?? {},
        };
      } else {
        return {
          'success': false,
          'message': res['message'] ?? 'Failed to export local data bundle',
        };
      }
    } catch (e) {
      debugPrint('[MIGRATION] Export failed: $e');
      return {
        'success': false,
        'message': 'Export failed: $e',
      };
    }
  }

  /// Upload the bundle to the target cloud server for automated ingestion
  static Future<Map<String, dynamic>> uploadAndMigrateToCloud({
    required String cloudUrl,
    required Map<String, dynamic> bundle,
    String? targetOutletCode,
    String? adminPassword,
    String mode = "MERGE_OUTLET",
    String? otp,
  }) async {
    String cleanUrl = cloudUrl.trim();
    if (cleanUrl.endsWith('/')) {
      cleanUrl = cleanUrl.substring(0, cleanUrl.length - 1);
    }

    try {
      final uri = Uri.parse('$cleanUrl/api/public/migration/import-bundle');
      final bodyPayload = jsonEncode({
        'bundle': bundle,
        'mode': mode,
        'target_outlet_code': targetOutletCode,
        'admin_password': adminPassword,
        if (otp != null && otp.isNotEmpty) 'otp': otp,
      });

      final response = await http.post(
        uri,
        headers: {'Content-Type': 'application/json'},
        body: bodyPayload,
      ).timeout(const Duration(minutes: 5));

      if (response.statusCode == 413) {
        return {
          'success': false,
          'message': 'The upload exceeds the cloud server’s size limit.',
        };
      }
      final data = jsonDecode(response.body);

      if (response.statusCode == 200 && data['success'] == true) {
        return {
          'success': true,
          'message': data['message'] ?? 'Migration completed successfully!',
          'deferred_stock_transfers': data['deferred_stock_transfers'] ?? [],
          'outlet_code': data['outlet_code'],
          'token': data['token'],
          'user': data['user'],
          'stats': data['stats'] ?? {},
        };
      } else {
        return {
          'success': false,
          'message': data['message'] ?? 'Cloud ingestion error (HTTP ${response.statusCode})',
        };
      }
    } catch (e) {
      debugPrint('[MIGRATION] Cloud import failed: $e');
      return {
        'success': false,
        'message': 'Transmission to cloud server failed: $e',
      };
    }
  }

  /// Finish migration by switching application configuration to the new Cloud Server URL
  static Future<void> completeCloudMigrationSwitch({
    required String cloudUrl,
    required String outletCode,
    String? token,
    Map<String, dynamic>? user,
  }) async {
    String cleanUrl = cloudUrl.trim();
    if (cleanUrl.endsWith('/')) {
      cleanUrl = cleanUrl.substring(0, cleanUrl.length - 1);
    }

    // Ensure config is fresh from disk before mutating
    await AppConfig.loadConfig();

    // Preserve all existing outlets. Never unlink or drop other linked outlets!
    final currentOutlets = List<String>.from(AppConfig.outlets);
    if (outletCode.isNotEmpty) {
      if (!currentOutlets.contains(outletCode)) {
        currentOutlets.insert(0, outletCode);
      } else {
        // Bring newly switched outlet to the top of the list
        currentOutlets.remove(outletCode);
        currentOutlets.insert(0, outletCode);
      }
    }

    await AppConfig.saveConfig(
      cleanUrl,
      currentOutlets.isNotEmpty ? currentOutlets : (outletCode.isNotEmpty ? [outletCode] : []),
    );

    await TokenStorage.clear();
    if (token != null && token.isNotEmpty) {
      await TokenStorage.save(token, cleanUrl);
    }
    if (user != null) {
      await TokenStorage.saveUser(user);
    }
    if (outletCode.isNotEmpty) {
      await TokenStorage.saveOutletCode(outletCode);
      await LocalPreferences.setLastOutletCode(outletCode);
    }
  }

  /// The active offline server, or this workstation when the app is on cloud.
  static String get offlineDestinationUrl {
    final host = Uri.tryParse(AppConfig.baseUrl)?.host.toLowerCase();
    if (host == 'localhost' || host == '127.0.0.1' || host == '::1' ||
        AppConfig.isClientPc) {
      return AppConfig.baseUrl;
    }
    return 'http://127.0.0.1:3000';
  }

  /// Pull the cloud outlet into the offline backend.
  static Future<Map<String, dynamic>> pullOnlineToOffline({
    required String cloudUrl,
    required String offlineUrl,
    required String outletCode,
    String? adminPassword,
    String scope = 'OUTLET',
    String? otp,
  }) async {
    try {
      final uri = Uri.parse(offlineUrl).resolve('/api/public/migration/sync-online-to-offline');
      final response = await http.post(
        uri,
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'cloud_url': cloudUrl,
          'outlet_code': outletCode,
          'admin_password': adminPassword,
          'scope': scope,
          if (otp != null && otp.isNotEmpty) 'otp': otp,
        }),
      ).timeout(const Duration(minutes: 5));
      final res = jsonDecode(response.body);

      if (response.statusCode == 200 && res['success'] == true) {
        return {
          'success': true,
          'message': res['message'] ?? 'Online data downloaded and restored offline successfully!',
          'deferred_stock_transfers': res['deferred_stock_transfers'] ?? [],
          'outlet_code': res['outlet_code'] ?? outletCode,
          'token': res['token'],
          'user': res['user'],
          'stats': res['stats'] ?? {},
        };
      } else {
        return {
          'success': false,
          'message': res['message'] ?? 'Offline server returned HTTP ${response.statusCode}.',
        };
      }
    } catch (e) {
      debugPrint('[MIGRATION] Pull online to offline failed: $e');
      return {
        'success': false,
        'message': 'Could not complete the restore at $offlineUrl: $e',
      };
    }
  }
}
