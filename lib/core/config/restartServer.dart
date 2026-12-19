import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:path/path.dart' as path;
import 'package:retailpos/core/config/app_config.dart';

class ServerBootstrapper {
  static const _backendRegistryKey =
      r'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{8C07A1B8-7BE7-4F73-9A89-42D8F7B9D323}_is1';

  static Future<String?> _installedBackendDirectory() async {
    try {
      final result = await Process.run('reg.exe', [
        'query', _backendRegistryKey, '/v', 'InstallLocation', '/reg:64',
      ]);
      if (result.exitCode == 0) {
        return RegExp(r'^\s*InstallLocation\s+REG_SZ\s+(.+)$', multiLine: true)
            .firstMatch(result.stdout.toString())?.group(1)?.trim();
      }
    } catch (_) {}
    return null;
  }

  static Future<bool> ensureServerIsRunning() async {
    if (kIsWeb) return _pingServer(AppConfig.baseUrl);

    final String serverUrl = AppConfig.baseUrl;

    // 1. Try to ping the server first
    if (await _pingServer(serverUrl)) {
      return true;
    }

    // 2. NETWORK CHECK: Are we the Host or a Client / Cloud connection?
    if (!AppConfig.isLocalServer) {
      debugPrint("Client/Cloud Mode: Cannot reach server at $serverUrl. Local wake up skipped.");
      return false;
    }

    // 3. If we are the local Host machine, wake up the local server process!
    if (!kIsWeb && Platform.isWindows) {
      try {
        final installedDirectory = await _installedBackendDirectory();
        final directories = [
          if (installedDirectory != null) installedDirectory,
          '${Platform.environment['SystemDrive'] ?? 'C:'}\\FamalthLynxLocalServer',
          File(Platform.resolvedExecutable).parent.path,
        ];
        final appDir = directories.cast<String?>().firstWhere(
          (directory) => directory != null &&
              File(path.join(directory, 'server.exe')).existsSync(),
          orElse: () => null,
        );
        if (appDir == null) return false;

        final portFile = File(path.join(appDir, 'server_port.txt'));
        final port = await portFile.exists()
            ? int.tryParse((await portFile.readAsString()).trim())
            : null;
        final installedUrl = port != null && port > 0 && port <= 65535
            ? 'http://127.0.0.1:$port'
            : serverUrl;

        Future<bool> connect() async {
          if (!await _pingServer(installedUrl)) return false;
          if (installedUrl != serverUrl) {
            await AppConfig.saveConfig(installedUrl, AppConfig.outlets);
          }
          return true;
        }

        if (installedUrl != serverUrl && await connect()) return true;
        if (AppConfig.isStorePackage) return false;

        final vbsPath = path.join(appDir, 'run_hidden.vbs');
        final exePath = path.join(appDir, 'server.exe');
        if (File(vbsPath).existsSync()) {
          await Process.start(
            'wscript.exe',
            [vbsPath],
            workingDirectory: appDir,
            mode: ProcessStartMode.detached,
          );
        } else if (File(exePath).existsSync()) {
          await Process.start(
            exePath,
            [],
            workingDirectory: appDir,
            mode: ProcessStartMode.detached,
          );
        } else {
          debugPrint("No server executable or vbs found in $appDir");
          return false;
        }

        final wait = Stopwatch()..start();
        while (wait.elapsed < const Duration(seconds: 45)) {
          await Future.delayed(const Duration(seconds: 1));
          if (await connect()) return true;
        }
      } catch (e) {
        debugPrint("Failed to start local server: $e");
        return false;
      }
    }

    return false;
  }

  static Future<bool> _pingServer(String baseUrl) async {
    try {
      final res = await http
          .get(Uri.parse('$baseUrl/health'))
          .timeout(const Duration(seconds: 2));

      return res.statusCode == 200 || res.statusCode == 503;
    } catch (_) {
      return false;
    }
  }
}
