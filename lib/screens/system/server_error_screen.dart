import 'package:flutter/material.dart';
import 'package:retailpos/screens/splash_screen.dart';

import '../../core/auth/session_guard.dart';
import '../../core/config/app_config.dart';
import '../../core/config/restartServer.dart';
import '../dashboard/server_config_screen.dart';

class ServerErrorScreen extends StatefulWidget {
  const ServerErrorScreen({super.key, this.serverMessage});

  final String? serverMessage;

  @override
  State<ServerErrorScreen> createState() => _ServerErrorScreenState();
}

class _ServerErrorScreenState extends State<ServerErrorScreen> {
  bool _isRetrying = false;
  bool _retryFailed = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.cloud_off, size: 80, color: Colors.red),
            const SizedBox(height: 20),
            Text(
              widget.serverMessage?.isNotEmpty == true
                  ? 'Server needs attention'
                  : 'Server Not Running',
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 10),
            Text(
              "${(widget.serverMessage?.isNotEmpty ?? false) ? widget.serverMessage : 'Could not connect to:'}\n${AppConfig.baseUrl}",
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.grey),
            ),
            if (AppConfig.isLocalServer) ...[
              const SizedBox(height: 12),
              const Text(
                'Retry checks the installed Local Server and its configured port.',
                textAlign: TextAlign.center,
              ),
            ],
            if (_retryFailed) ...[
              const SizedBox(height: 12),
              Text(
                AppConfig.isLocalServer
                    ? 'The local server did not respond. Open Famalth Lynx Local Server to check its startup status.'
                    : 'The server did not respond. Check the server address and connection.',
                textAlign: TextAlign.center,
              ),
            ],
            const SizedBox(height: 30),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                OutlinedButton.icon(
                  onPressed: _isRetrying
                      ? null
                      : () async {
                          final signedIn = await SessionGuard.hasActiveLoginSession();
                          if (!context.mounted) return;
                          if (signedIn) {
                            final confirmed = await showDialog<bool>(
                              context: context,
                              builder: (dialogContext) => AlertDialog(
                                title: const Text('Sign out to edit the server?'),
                                actions: [
                                  TextButton(
                                    onPressed: () => Navigator.pop(dialogContext, false),
                                    child: const Text('Cancel'),
                                  ),
                                  FilledButton(
                                    onPressed: () => Navigator.pop(dialogContext, true),
                                    child: const Text('Sign out and edit'),
                                  ),
                                ],
                              ),
                            );
                            if (confirmed != true || !context.mounted) return;
                            await SessionGuard.clearForConfigurationRecovery();
                            if (!context.mounted) return;
                          }
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => const ServerConfigScreen(
                                nextScreen: SplashScreen(),
                              ),
                            ),
                          );
                        },
                  icon: const Icon(Icons.edit),
                  label: const Text("Edit Config"),
                ),
                const SizedBox(width: 16),
                FilledButton.icon(
                  onPressed: _isRetrying
                      ? null
                      : () async {
                          setState(() {
                            _isRetrying = true;
                            _retryFailed = false;
                          });

                          final connected = await ServerBootstrapper.ensureServerIsRunning();
                          if (!context.mounted) return;
                          if (connected) {
                            Navigator.pushAndRemoveUntil(
                              context,
                              MaterialPageRoute(
                                builder: (context) => const SplashScreen(),
                              ),
                              (Route<dynamic> route) => false,
                            );
                            return;
                          }
                          setState(() {
                            _isRetrying = false;
                            _retryFailed = true;
                          });
                        },
                  icon: _isRetrying
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            color: Colors.white,
                            strokeWidth: 2,
                          ),
                        )
                      : const Icon(Icons.refresh),
                  label: Text(_isRetrying ? "Retrying..." : "Retry Connection"),
                ),
              ],
            )
          ],
        ),
      ),
    );
  }
}

