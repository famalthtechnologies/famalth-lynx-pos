import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as path;
import 'package:retailpos/core/config/restartServer.dart';

void main() {
  test('selects only an installation configured for the requested port', () async {
    final root = await Directory.systemTemp.createTemp('lynx-retry-test-');
    addTearDown(() async {
      final resolved = await root.resolveSymbolicLinks();
      final temp = await Directory.systemTemp.resolveSymbolicLinks();
      if (path.isWithin(temp, resolved)) {
        await Directory(resolved).delete(recursive: true);
      }
    });

    Future<String> createInstallation(String name, String? port) async {
      final directory = await Directory(path.join(root.path, name)).create();
      await File(path.join(directory.path, 'server.exe')).create();
      if (port != null) {
        await File(path.join(directory.path, 'server_port.txt')).writeAsString(port);
      }
      return directory.path;
    }

    final other = await createInstallation('other-server', '3000');
    final ours = await createInstallation('our-server', '3001\n');
    final unknown = await createInstallation('missing-port', null);
    expect(await ServerBootstrapper.findBackendForPort([other, unknown, ours], 3001), ours);
    expect(await ServerBootstrapper.findBackendForPort([other, unknown], 3001), isNull);
  });
}
