import 'package:flutter_test/flutter_test.dart';
import 'package:retailpos/core/config/app_config.dart';
import 'package:retailpos/core/services/cloud_migration_service.dart';

void main() {
  test('cloud download resolves to the offline backend', () {
    final original = AppConfig.baseUrl;
    addTearDown(() => AppConfig.baseUrl = original);

    AppConfig.baseUrl = 'https://lynx.famalth.com';
    expect(CloudMigrationService.offlineDestinationUrl, 'http://127.0.0.1:3000');

    AppConfig.baseUrl = 'http://localhost:3001';
    expect(CloudMigrationService.offlineDestinationUrl, 'http://localhost:3001');

    AppConfig.baseUrl = 'http://192.168.1.5:3000';
    expect(
      CloudMigrationService.offlineDestinationUrl,
      'http://192.168.1.5:3000',
    );
  });
}
