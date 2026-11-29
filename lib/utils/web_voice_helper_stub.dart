class WebVoiceHelper {
  static bool get isSupported => false;

  static void startListening({
    required void Function(String transcript) onResult,
    required void Function(String error) onError,
    required void Function() onDone,
  }) {
    onError('Voice input is supported in Web browsers (Chrome / Edge / Safari).');
    onDone();
  }

  static void stopListening() {}
}
