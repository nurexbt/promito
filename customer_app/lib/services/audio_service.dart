import 'package:audioplayers/audioplayers.dart';
import 'package:flutter_tts/flutter_tts.dart';
import '../models/word_model.dart';
import '../models/recitation_model.dart';
import 'api_service.dart';

class PronunciationAudioService {
  PronunciationAudioService._();
  static final PronunciationAudioService instance = PronunciationAudioService._();

  final AudioPlayer _player = AudioPlayer();
  final FlutterTts _tts = FlutterTts();
  bool _ttsInitialized = false;

  Future<void> _initTts() async {
    if (_ttsInitialized) return;
    try {
      await _tts.setLanguage('bn-BD');
      await _tts.setPitch(1.0);
    } catch (_) {
      // Fallback if bn-BD unavailable
    }
    _ttsInitialized = true;
  }

  Future<void> stop() async {
    await _player.stop();
    await _tts.stop();
  }

  /// Plays the admin-uploaded audio if available; otherwise uses Bengali TTS.
  Future<bool> playWord(WordEntry word, {bool slow = false}) async {
    await stop();
    ApiService.recordPlay(word.id);

    if (word.audioUrl.isNotEmpty) {
      try {
        final base = await ApiService.getBaseUrl();
        final fullUrl = word.audioUrl.startsWith('http')
            ? word.audioUrl
            : '$base${word.audioUrl}';
        await _player.setPlaybackRate(slow ? 0.75 : 1.0);
        await _player.play(UrlSource(fullUrl));
        return true;
      } catch (_) {
        // Fallback to TTS if network audio fails
      }
    }

    await _initTts();
    await _tts.setSpeechRate(slow ? 0.35 : 0.48);
    await _tts.speak(word.correctSpelling);
    return false;
  }

  Future<bool> playRecitation(RecitationModel recitation, {bool slow = false}) async {
    await stop();
    ApiService.recordRecitationPlay(recitation.id);

    if (recitation.audioUrl.isNotEmpty) {
      try {
        final base = await ApiService.getBaseUrl();
        final fullUrl = recitation.audioUrl.startsWith('http')
            ? recitation.audioUrl
            : '$base${recitation.audioUrl}';
        await _player.setPlaybackRate(slow ? 0.78 : 1.0);
        await _player.play(UrlSource(fullUrl));
        return true;
      } catch (_) {
        // Fallback to TTS
      }
    }

    await _initTts();
    await _tts.setSpeechRate(slow ? 0.35 : 0.45);
    await _tts.speak('${recitation.title}। ${recitation.poemText}');
    return false;
  }
}
