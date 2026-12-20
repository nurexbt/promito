import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../models/word_model.dart';
import '../models/recitation_model.dart';

class ApiService {
  static const _serverUrlKey = 'custom_server_url';
  static const _cacheCategoriesKey = 'cached_categories_v1';
  static const _cacheWordsKey = 'cached_words_v1';
  static const _cacheRecitationsKey = 'cached_recitations_v1';

  static bool isOfflineMode = true;
  static Map<String, dynamic>? _seedCache;

  static String get defaultBaseUrl {
    if (kIsWeb) return 'http://localhost:3000';
    if (defaultTargetPlatform == TargetPlatform.android) {
      return 'http://10.0.2.2:3000';
    }
    return 'http://localhost:3000';
  }

  static Future<String> getBaseUrl() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_serverUrlKey);
    if (saved != null && saved.trim().isNotEmpty) {
      return saved.trim().replaceAll(RegExp(r'/$'), '');
    }
    return defaultBaseUrl;
  }

  static Future<Map<String, dynamic>> _loadBundledSeed() async {
    if (_seedCache != null) return _seedCache!;
    final raw = await rootBundle.loadString('assets/offline_seed.json');
    _seedCache = jsonDecode(raw) as Map<String, dynamic>;
    return _seedCache!;
  }

  /// Instant offline-first load (reads from local cache or bundled offline_seed.json).
  static Future<List<CategoryModel>> fetchCategoriesOffline() async {
    final prefs = await SharedPreferences.getInstance();
    final cached = prefs.getString(_cacheCategoriesKey);
    if (cached != null) {
      final List data = jsonDecode(cached) as List;
      return data.map((e) => CategoryModel.fromJson(e)).toList();
    }
    final seed = await _loadBundledSeed();
    final List seedCats = (seed['categories'] as List?) ?? [];
    return seedCats.map((e) => CategoryModel.fromJson(e)).toList();
  }

  static Future<List<WordEntry>> fetchWordsOffline({
    String search = '',
    int? categoryId,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    List<WordEntry> allWords;
    final cached = prefs.getString(_cacheWordsKey);
    if (cached != null) {
      final List data = jsonDecode(cached) as List;
      allWords = data.map((e) => WordEntry.fromJson(e)).toList();
    } else {
      final seed = await _loadBundledSeed();
      final List seedWords = (seed['words'] as List?) ?? [];
      allWords = seedWords.map((e) => WordEntry.fromJson(e)).toList();
    }

    final q = search.trim().toLowerCase();
    return allWords.where((w) {
      if (categoryId != null && w.categoryId != categoryId) return false;
      if (q.isNotEmpty) {
        final match = w.word.toLowerCase().contains(q) ||
            w.correctSpelling.toLowerCase().contains(q) ||
            w.incorrectSpelling.toLowerCase().contains(q) ||
            w.pronunciationBn.toLowerCase().contains(q) ||
            w.meaning.toLowerCase().contains(q);
        if (!match) return false;
      }
      return true;
    }).toList();
  }

  static Future<List<RecitationModel>> fetchRecitationsOffline({String search = ''}) async {
    final prefs = await SharedPreferences.getInstance();
    List<RecitationModel> allRecs;
    final cached = prefs.getString(_cacheRecitationsKey);
    if (cached != null) {
      final List data = jsonDecode(cached) as List;
      allRecs = data.map((e) => RecitationModel.fromJson(e)).toList();
    } else {
      final seed = await _loadBundledSeed();
      final List seedRecs = (seed['recitations'] as List?) ?? [];
      allRecs = seedRecs.map((e) => RecitationModel.fromJson(e)).toList();
    }

    final q = search.trim().toLowerCase();
    if (q.isEmpty) return allRecs;
    return allRecs.where((r) {
      return r.title.toLowerCase().contains(q) ||
          r.poet.toLowerCase().contains(q) ||
          r.reciter.toLowerCase().contains(q) ||
          r.poemText.toLowerCase().contains(q);
    }).toList();
  }

  /// Silently syncs latest data from Admin Server when connected. Returns true if synced.
  static Future<bool> syncFromServerSilently() async {
    try {
      final base = await getBaseUrl();
      final prefs = await SharedPreferences.getInstance();

      final responses = await Future.wait([
        http.get(Uri.parse('$base/api/categories')).timeout(const Duration(seconds: 3)),
        http.get(Uri.parse('$base/api/words')).timeout(const Duration(seconds: 3)),
        http.get(Uri.parse('$base/api/recitations')).timeout(const Duration(seconds: 3)),
      ]);

      if (responses[0].statusCode == 200 &&
          responses[1].statusCode == 200 &&
          responses[2].statusCode == 200) {
        await prefs.setString(_cacheCategoriesKey, responses[0].body);
        await prefs.setString(_cacheWordsKey, responses[1].body);
        await prefs.setString(_cacheRecitationsKey, responses[2].body);
        isOfflineMode = false;
        return true;
      }
    } catch (_) {
      // No server/internet — stay seamlessly in offline mode
    }
    isOfflineMode = true;
    return false;
  }

  static Future<void> recordPlay(int wordId) async {
    try {
      final base = await getBaseUrl();
      await http
          .post(Uri.parse('$base/api/words/$wordId/play'))
          .timeout(const Duration(seconds: 2));
    } catch (_) {}
  }

  static Future<void> recordRecitationPlay(int id) async {
    try {
      final base = await getBaseUrl();
      await http
          .post(Uri.parse('$base/api/recitations/$id/play'))
          .timeout(const Duration(seconds: 2));
    } catch (_) {}
  }
}
