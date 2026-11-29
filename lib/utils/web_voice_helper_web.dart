import 'dart:js_interop';
import 'dart:js_interop_unsafe';

@JS('window')
external JSObject get _window;

class WebVoiceHelper {
  static JSObject? _recognition;

  static bool get isSupported {
    return _window.hasProperty('SpeechRecognition'.toJS).toDart ||
        _window.hasProperty('webkitSpeechRecognition'.toJS).toDart;
  }

  static void startListening({
    required void Function(String transcript) onResult,
    required void Function(String error) onError,
    required void Function() onDone,
  }) {
    try {
      final ctorName = _window.hasProperty('SpeechRecognition'.toJS).toDart
          ? 'SpeechRecognition'
          : (_window.hasProperty('webkitSpeechRecognition'.toJS).toDart
              ? 'webkitSpeechRecognition'
              : '');
      if (ctorName.isEmpty) {
        onError('Voice recognition not supported in this browser.');
        onDone();
        return;
      }
      final ctor = _window.getProperty<JSFunction>(ctorName.toJS);
      final rec = ctor.callAsConstructor<JSObject>();
      _recognition = rec;
      rec.setProperty('lang'.toJS, 'en-IN'.toJS);
      rec.setProperty('interimResults'.toJS, false.toJS);
      rec.setProperty('maxAlternatives'.toJS, 1.toJS);

      rec.setProperty(
        'onresult'.toJS,
        ((JSObject event) {
          try {
            final results = event.getProperty<JSObject>('results'.toJS);
            final first = results.getProperty<JSObject>('0'.toJS);
            final alt = first.getProperty<JSObject>('0'.toJS);
            final transcript = alt.getProperty<JSString>('transcript'.toJS).toDart;
            if (transcript.trim().isNotEmpty) {
              onResult(transcript.trim());
            }
          } catch (_) {}
        }).toJS,
      );

      rec.setProperty(
        'onerror'.toJS,
        ((JSObject err) {
          String msg = 'Voice recognition error';
          try {
            msg = err.getProperty<JSString>('error'.toJS).toDart;
          } catch (_) {}
          onError(msg);
          onDone();
        }).toJS,
      );

      rec.setProperty(
        'onend'.toJS,
        (() {
          onDone();
        }).toJS,
      );

      rec.callMethod('start'.toJS);
    } catch (e) {
      onError('Unable to start voice recognition: $e');
      onDone();
    }
  }

  static void stopListening() {
    try {
      _recognition?.callMethod('stop'.toJS);
    } catch (_) {}
  }
}
