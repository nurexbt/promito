import 'dart:async';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/word_model.dart';
import '../models/recitation_model.dart';
import '../services/api_service.dart';
import '../services/audio_service.dart';
import '../utils/bangla_sort.dart';
import 'word_detail_screen.dart';
import 'recitation_detail_screen.dart';

class HomeScreen extends StatefulWidget {
  final VoidCallback onToggleTheme;
  final bool isDarkMode;

  const HomeScreen({
    super.key,
    required this.onToggleTheme,
    required this.isDarkMode,
  });

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _navIndex = 2; // Start on Home (Center Red Button)
  int _activeBarSlot = 2; // Center Home button active by default
  List<CategoryModel> _categories = [];
  List<WordEntry> _words = [];
  List<WordEntry> _allWords = [];
  List<RecitationModel> _recitations = [];
  Set<int> _bookmarkedIds = {};
  int? _selectedCategoryId;
  String? _selectedLetter;
  String _searchQuery = '';
  bool _showSuggestions = false;
  bool _showGuide = true;
  bool _loading = true;
  String? _error;
  int? _playingWordId;
  int? _playingRecId;
  Timer? _searchDebounce;
  final TextEditingController _searchCtrl = TextEditingController();
  final ScrollController _exploreScrollCtrl = ScrollController();

  @override
  void initState() {
    super.initState();
    _loadBookmarks();
    _loadData();
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _searchCtrl.dispose();
    _exploreScrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadBookmarks() async {
    final prefs = await SharedPreferences.getInstance();
    final list = prefs.getStringList('bookmarked_words') ?? [];
    setState(() {
      _bookmarkedIds = list.map((e) => int.tryParse(e) ?? -1).where((e) => e > 0).toSet();
    });
  }

  Future<void> _toggleBookmark(int wordId) async {
    final prefs = await SharedPreferences.getInstance();
    setState(() {
      if (_bookmarkedIds.contains(wordId)) {
        _bookmarkedIds.remove(wordId);
      } else {
        _bookmarkedIds.add(wordId);
      }
    });
    await prefs.setStringList(
      'bookmarked_words',
      _bookmarkedIds.map((e) => e.toString()).toList(),
    );
  }

  List<WordEntry> _applySortAndLetterFilter(List<WordEntry> input) {
    var list = List<WordEntry>.from(input);
    if (_selectedLetter != null && _selectedLetter!.isNotEmpty) {
      final startsWith = list
          .where((w) => w.correctSpelling.startsWith(_selectedLetter!))
          .toList();
      list = startsWith.isNotEmpty
          ? startsWith
          : list
              .where((w) => w.correctSpelling.contains(_selectedLetter!))
              .toList();
    }
    list.sort((a, b) => compareBanglaWords(a.correctSpelling, b.correctSpelling));
    return list;
  }

  Future<void> _loadData() async {
    try {
      final results = await Future.wait([
        ApiService.fetchCategoriesOffline(),
        ApiService.fetchWordsOffline(),
        ApiService.fetchWordsOffline(
          search: _searchQuery,
          categoryId: _selectedCategoryId,
        ),
        ApiService.fetchRecitationsOffline(),
      ]);
      if (!mounted) return;
      final all = List<WordEntry>.from(results[1] as List<WordEntry>)
        ..sort((a, b) => compareBanglaWords(a.correctSpelling, b.correctSpelling));
      final filtered = _applySortAndLetterFilter(results[2] as List<WordEntry>);

      setState(() {
        _categories = results[0] as List<CategoryModel>;
        _allWords = all;
        _words = filtered;
        _recitations = results[3] as List<RecitationModel>;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
      });
    }

    // Silently check for updates from Admin Server in the background
    final synced = await ApiService.syncFromServerSilently();
    if (synced && mounted) {
      final fresh = await Future.wait([
        ApiService.fetchCategoriesOffline(),
        ApiService.fetchWordsOffline(),
        ApiService.fetchWordsOffline(
          search: _searchQuery,
          categoryId: _selectedCategoryId,
        ),
        ApiService.fetchRecitationsOffline(),
      ]);
      if (!mounted) return;
      final all = List<WordEntry>.from(fresh[1] as List<WordEntry>)
        ..sort((a, b) => compareBanglaWords(a.correctSpelling, b.correctSpelling));
      final filtered = _applySortAndLetterFilter(fresh[2] as List<WordEntry>);
      setState(() {
        _categories = fresh[0] as List<CategoryModel>;
        _allWords = all;
        _words = filtered;
        _recitations = fresh[3] as List<RecitationModel>;
      });
    }
  }

  Future<void> _playQuick(WordEntry w) async {
    setState(() => _playingWordId = w.id);
    await PronunciationAudioService.instance.playWord(w);
    await Future.delayed(const Duration(milliseconds: 1200));
    if (mounted && _playingWordId == w.id) {
      setState(() => _playingWordId = null);
    }
  }

  Color _parseHexColor(String hex) {
    final clean = hex.replaceAll('#', '');
    if (clean.length == 6) {
      return Color(int.parse('FF$clean', radix: 16));
    }
    return const Color(0xFF0F766E);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            _buildGlobalHeader(context),
            Expanded(
              child: IndexedStack(
                index: _navIndex,
                children: [
                  _buildExploreTab(), // 0: শব্দকোষ
                  _buildRecitationsTab(), // 1: আবৃত্তি
                  _buildHomeTab(), // 2: হোম (কেন্দ্রীয় বাটন)
                  _buildBookmarksTab(), // 3: সংরক্ষিত
                  _buildSettingsTab(), // 4: সেটিংস
                ],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: _buildBeautifulBottomNav(context),
    );
  }

  Widget _buildGlobalHeader(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const bdGreen = Color(0xFF006A4E);
    const bdRed = Color(0xFFF42A41);

    return Container(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 10),
      decoration: BoxDecoration(
        color: Theme.of(context).scaffoldBackgroundColor,
        border: Border(
          bottom: BorderSide(
            color: bdGreen.withValues(alpha: isDark ? 0.25 : 0.1),
          ),
        ),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 11,
                      height: 11,
                      margin: const EdgeInsets.only(right: 8),
                      decoration: const BoxDecoration(
                        color: bdRed,
                        shape: BoxShape.circle,
                      ),
                    ),
                    Text(
                      'প্রমিত',
                      style: GoogleFonts.notoSerifBengali(
                        fontSize: 25,
                        fontWeight: FontWeight.w700,
                        color: isDark ? const Color(0xFF34D399) : bdGreen,
                      ),
                    ),
                    if (ApiService.isOfflineMode) ...[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: bdGreen.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          'অফলাইন',
                          style: GoogleFonts.hindSiliguri(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w600,
                            color: isDark ? const Color(0xFF34D399) : bdGreen,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                Text(
                  'বাংলা শুদ্ধ বানান ও প্রমিত উচ্চারণ',
                  style: GoogleFonts.hindSiliguri(
                    fontSize: 13,
                    color: Theme.of(context)
                        .colorScheme
                        .onSurface
                        .withValues(alpha: 0.68),
                  ),
                ),
                Text(
                  'voiceover.bd-এর একটি অ্যাপ্লিকেশন',
                  style: GoogleFonts.hindSiliguri(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: bdRed,
                  ),
                ),
              ],
            ),
          ),

          // Stylish Animated Day/Night Toggle Pill
          GestureDetector(
            onTap: widget.onToggleTheme,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 280),
              curve: Curves.easeOutCubic,
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: widget.isDarkMode
                      ? [const Color(0xFF1E293B), const Color(0xFF0F172A)]
                      : [const Color(0xFFFEF3C7), const Color(0xFFFDE68A)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(999),
                border: Border.all(
                  color: widget.isDarkMode
                      ? const Color(0xFF38BDF8).withValues(alpha: 0.45)
                      : const Color(0xFFF59E0B).withValues(alpha: 0.5),
                  width: 1.2,
                ),
                boxShadow: [
                  BoxShadow(
                    color: (widget.isDarkMode
                            ? const Color(0xFF0F172A)
                            : const Color(0xFFF59E0B))
                        .withValues(alpha: 0.2),
                    blurRadius: 10,
                    offset: const Offset(0, 3),
                  ),
                ],
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    widget.isDarkMode
                        ? Icons.nights_stay_rounded
                        : Icons.wb_sunny_rounded,
                    size: 18,
                    color: widget.isDarkMode
                        ? const Color(0xFF7DD3FC)
                        : const Color(0xFFD97706),
                  ),
                  const SizedBox(width: 5),
                  Text(
                    widget.isDarkMode ? 'রাত' : 'দিন',
                    style: GoogleFonts.hindSiliguri(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: widget.isDarkMode
                          ? Colors.white
                          : const Color(0xFF92400E),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBeautifulBottomNav(BuildContext context) {
    const bdGreen = Color(0xFF006A4E);
    const bdGreenDark = Color(0xFF00523C);
    const bdRed = Color(0xFFF42A41);

    Widget buildSideItem({
      required int slot,
      required int targetNavIndex,
      required IconData icon,
      required IconData activeIcon,
      required String label,
      bool scrollToWords = false,
    }) {
      final isSelected = _activeBarSlot == slot;
      return Expanded(
        child: GestureDetector(
          onTap: () {
            setState(() {
              _activeBarSlot = slot;
              _navIndex = targetNavIndex;
            });
            if (scrollToWords && _exploreScrollCtrl.hasClients) {
              _exploreScrollCtrl.animateTo(
                220,
                duration: const Duration(milliseconds: 300),
                curve: Curves.easeOut,
              );
            }
          },
          behavior: HitTestBehavior.opaque,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 220),
            margin: const EdgeInsets.symmetric(horizontal: 3, vertical: 6),
            padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 4),
            decoration: BoxDecoration(
              color: isSelected
                  ? Colors.white.withValues(alpha: 0.2)
                  : Colors.transparent,
              borderRadius: BorderRadius.circular(8), // Low border radius
              border: isSelected
                  ? Border.all(
                      color: Colors.white.withValues(alpha: 0.35),
                      width: 1,
                    )
                  : null,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  isSelected ? activeIcon : icon,
                  size: 20,
                  color: isSelected
                      ? Colors.white
                      : Colors.white.withValues(alpha: 0.78),
                ),
                const SizedBox(height: 2),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.hindSiliguri(
                    fontSize: 11,
                    fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                    color: isSelected
                        ? Colors.white
                        : Colors.white.withValues(alpha: 0.82),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return SafeArea(
      top: false,
      child: Container(
        margin: const EdgeInsets.fromLTRB(12, 4, 12, 10),
        padding: const EdgeInsets.symmetric(horizontal: 6),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: [bdGreen, bdGreenDark],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(10), // Flag-style low radius
          boxShadow: [
            BoxShadow(
              color: bdGreen.withValues(alpha: 0.38),
              blurRadius: 18,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            buildSideItem(
              slot: 0,
              targetNavIndex: 0,
              icon: Icons.menu_book_outlined,
              activeIcon: Icons.menu_book_rounded,
              label: 'শব্দকোষ',
              scrollToWords: true,
            ),
            buildSideItem(
              slot: 1,
              targetNavIndex: 1,
              icon: Icons.auto_stories_outlined,
              activeIcon: Icons.auto_stories_rounded,
              label: 'আবৃত্তি',
            ),

            // CENTER ROUND RED HOME BUTTON (Bangladesh Flag Sun)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
              child: GestureDetector(
                onTap: () {
                  setState(() {
                    _activeBarSlot = 2;
                    _navIndex = 2; // Dedicated Home Tab
                  });
                },
                child: Container(
                  width: 56,
                  height: 56,
                  decoration: BoxDecoration(
                    color: bdRed,
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.85),
                      width: _activeBarSlot == 2 ? 2.2 : 1.2,
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: bdRed.withValues(alpha: 0.5),
                        blurRadius: 12,
                        offset: const Offset(0, 3),
                      ),
                    ],
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(
                        Icons.home_rounded,
                        size: 22,
                        color: Colors.white,
                      ),
                      Text(
                        'হোম',
                        style: GoogleFonts.hindSiliguri(
                          fontSize: 10,
                          height: 1.05,
                          fontWeight: FontWeight.w700,
                          color: Colors.white,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),

            buildSideItem(
              slot: 3,
              targetNavIndex: 3,
              icon: Icons.bookmark_border_rounded,
              activeIcon: Icons.bookmark_rounded,
              label: 'সংরক্ষিত',
            ),
            buildSideItem(
              slot: 4,
              targetNavIndex: 4,
              icon: Icons.tune_rounded,
              activeIcon: Icons.tune_rounded,
              label: 'সেটিংস',
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildHomeTab() {
    final featuredList = _allWords.where((w) => w.isFeatured).toList();
    final spotlight = featuredList.isNotEmpty
        ? featuredList.first
        : (_allWords.isNotEmpty ? _allWords.first : null);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const bdGreen = Color(0xFF006A4E);
    const bdRed = Color(0xFFF42A41);

    return RefreshIndicator(
      onRefresh: _loadData,
      color: bdGreen,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(0, 8, 0, 28),
        children: [
          _buildSpecialHomeOverview(),

          if (spotlight != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 14, 20, 8),
              child: _buildSpotlightCard(spotlight),
            ),

          // Quick Navigation Cards to Dictionary & Recitations
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 10, 20, 10),
            child: Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () => setState(() {
                      _activeBarSlot = 0;
                      _navIndex = 0;
                    }),
                    style: FilledButton.styleFrom(
                      backgroundColor: bdGreen,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    icon: const Icon(Icons.search_rounded),
                    label: Text(
                      'শব্দকোষ খুঁজুন',
                      style: GoogleFonts.hindSiliguri(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => setState(() {
                      _activeBarSlot = 1;
                      _navIndex = 1;
                    }),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: bdRed,
                      side: BorderSide(color: bdRed.withValues(alpha: 0.5)),
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    icon: const Icon(Icons.auto_stories_rounded),
                    label: Text(
                      'কবিতা ও আবৃত্তি',
                      style: GoogleFonts.hindSiliguri(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
              ],
            ),
          ),

          // Voiceover BD Initiative Banner
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 0),
            child: Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: isDark ? const Color(0xFF10241D) : Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: bdGreen.withValues(alpha: 0.18),
                ),
              ),
              child: Row(
                children: [
                  Container(
                    width: 42,
                    height: 42,
                    decoration: BoxDecoration(
                      color: bdRed.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.mic_rounded, color: bdRed),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'ভয়েসওভার বিডি-এর একটি উদ্যোগ',
                          style: GoogleFonts.hindSiliguri(
                            fontWeight: FontWeight.w700,
                            fontSize: 14,
                            color: isDark ? Colors.white : bdGreen,
                          ),
                        ),
                        Text(
                          'শুদ্ধ বাংলা বানান ও প্রমিত উচ্চারণ সবার কাছে সহজলভ্য করতে voiceover.bd-এর পক্ষ থেকে এই অ্যাপ্লিকেশনটি তৈরি করা হয়েছে।',
                          style: GoogleFonts.hindSiliguri(
                            fontSize: 12.2,
                            color: Theme.of(context)
                                .colorScheme
                                .onSurface
                                .withValues(alpha: 0.7),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildExploreTab() {
    return RefreshIndicator(
      onRefresh: _loadData,
      color: const Color(0xFF006A4E),
      child: CustomScrollView(
        controller: _exploreScrollCtrl,
        slivers: [
          const SliverToBoxAdapter(child: SizedBox(height: 8)),

          // Search Box + Live Suggestions
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
              child: Column(
                children: [
                  TextField(
                    controller: _searchCtrl,
                    onChanged: (val) {
                      setState(() {
                        _showSuggestions = val.trim().isNotEmpty;
                      });
                      _searchDebounce?.cancel();
                      _searchDebounce = Timer(const Duration(milliseconds: 180), () {
                        _searchQuery = val;
                        _loadData();
                      });
                    },
                    decoration: InputDecoration(
                      hintText: 'শব্দ, শুদ্ধ বানান বা উচ্চারণ খুঁজুন...',
                      prefixIcon: const Icon(Icons.search_rounded, color: Color(0xFF006A4E)),
                      suffixIcon: _searchCtrl.text.isNotEmpty
                          ? IconButton(
                              icon: const Icon(Icons.close_rounded),
                              onPressed: () {
                                _searchCtrl.clear();
                                setState(() {
                                  _searchQuery = '';
                                  _showSuggestions = false;
                                });
                                _loadData();
                              },
                            )
                          : null,
                      filled: true,
                      fillColor: Theme.of(context).cardColor,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(16),
                        borderSide: BorderSide(
                          color: const Color(0xFF006A4E).withValues(alpha: 0.25),
                        ),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(16),
                        borderSide: BorderSide(
                          color: const Color(0xFF006A4E).withValues(alpha: 0.22),
                        ),
                      ),
                    ),
                  ),
                  if (_showSuggestions && _searchCtrl.text.trim().isNotEmpty)
                    _buildSearchSuggestions(),
                ],
              ),
            ),
          ),

          // Bangla Alphabet Bar (স্বরবর্ণ অ-ঔ ও ব্যঞ্জনবর্ণ ক-য়)
          SliverToBoxAdapter(
            child: SizedBox(
              height: 44,
              child: ListView.separated(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                scrollDirection: Axis.horizontal,
                itemCount: banglaLetters.length + 1,
                separatorBuilder: (_, __) => const SizedBox(width: 6),
                itemBuilder: (context, index) {
                  if (index == 0) {
                    final selected = _selectedLetter == null;
                    return GestureDetector(
                      onTap: () {
                        setState(() => _selectedLetter = null);
                        _loadData();
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                        decoration: BoxDecoration(
                          color: selected
                              ? const Color(0xFFF42A41)
                              : Theme.of(context).cardColor,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: selected
                                ? const Color(0xFFF42A41)
                                : const Color(0xFF006A4E).withValues(alpha: 0.22),
                          ),
                        ),
                        child: Center(
                          child: Text(
                            'সব বর্ণ',
                            style: GoogleFonts.hindSiliguri(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: selected
                                  ? Colors.white
                                  : Theme.of(context).colorScheme.onSurface,
                            ),
                          ),
                        ),
                      ),
                    );
                  }
                  final letter = banglaLetters[index - 1];
                  final selected = _selectedLetter == letter;
                  return GestureDetector(
                    onTap: () {
                      setState(() {
                        _selectedLetter = selected ? null : letter;
                      });
                      _loadData();
                    },
                    child: Container(
                      width: 38,
                      decoration: BoxDecoration(
                        color: selected
                            ? const Color(0xFF006A4E)
                            : Theme.of(context).cardColor,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: selected
                              ? const Color(0xFF006A4E)
                              : const Color(0xFF006A4E).withValues(alpha: 0.2),
                        ),
                      ),
                      child: Center(
                        child: Text(
                          letter,
                          style: GoogleFonts.notoSerifBengali(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: selected
                                ? Colors.white
                                : Theme.of(context).colorScheme.onSurface,
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ),

          const SliverToBoxAdapter(child: SizedBox(height: 8)),

          // Category Chips
          if (_categories.isNotEmpty)
            SliverToBoxAdapter(
              child: SizedBox(
                height: 48,
                child: ListView.separated(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  scrollDirection: Axis.horizontal,
                  itemCount: _categories.length + 1,
                  separatorBuilder: (_, __) => const SizedBox(width: 8),
                  itemBuilder: (context, index) {
                    if (index == 0) {
                      final selected = _selectedCategoryId == null;
                      return ChoiceChip(
                        label: const Text('সব শব্দ'),
                        selected: selected,
                        onSelected: (_) {
                          setState(() => _selectedCategoryId = null);
                          _loadData();
                        },
                      );
                    }
                    final cat = _categories[index - 1];
                    final selected = _selectedCategoryId == cat.id;
                    return ChoiceChip(
                      avatar: CircleAvatar(
                        backgroundColor: _parseHexColor(cat.colorHex),
                        radius: 5,
                      ),
                      label: Text(cat.nameBn),
                      selected: selected,
                      onSelected: (_) {
                        setState(() => _selectedCategoryId = selected ? null : cat.id);
                        _loadData();
                      },
                    );
                  },
                ),
              ),
            ),

          const SliverToBoxAdapter(child: SizedBox(height: 8)),

          // Content State
          if (_loading)
            const SliverFillRemaining(
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            SliverFillRemaining(
              child: Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.cloud_off_rounded, size: 52, color: Colors.grey),
                      const SizedBox(height: 12),
                      Text(
                        _error!,
                        textAlign: TextAlign.center,
                        style: GoogleFonts.hindSiliguri(fontSize: 15),
                      ),
                      const SizedBox(height: 14),
                      FilledButton.icon(
                        onPressed: _loadData,
                        icon: const Icon(Icons.refresh_rounded),
                        label: const Text('পুনরায় চেষ্টা করুন'),
                      ),
                    ],
                  ),
                ),
              ),
            )
          else if (_words.isEmpty)
            SliverFillRemaining(
              child: Center(
                child: Text(
                  'কোনো শব্দ পাওয়া যায়নি।',
                  style: GoogleFonts.hindSiliguri(fontSize: 16, color: Colors.grey),
                ),
              ),
            )
          else
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 24),
              sliver: SliverList.separated(
                itemCount: _words.length,
                separatorBuilder: (_, __) => const SizedBox(height: 12),
                itemBuilder: (context, index) => _buildWordCard(_words[index]),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildSpotlightCard(WordEntry w) {
    return GestureDetector(
      onTap: () => _openDetail(w),
      child: Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: [Color(0xFF006A4E), Color(0xFF004D38)],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(22),
          boxShadow: [
            BoxShadow(
              color: const Color(0xFF006A4E).withValues(alpha: 0.28),
              blurRadius: 18,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF42A41),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '★ আজকের নির্বাচিত শব্দ',
                      style: GoogleFonts.hindSiliguri(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: Colors.white,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    w.correctSpelling,
                    style: GoogleFonts.notoSerifBengali(
                      fontSize: 30,
                      fontWeight: FontWeight.w700,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'প্রমিত উচ্চারণ: ${w.pronunciationBn}',
                    style: GoogleFonts.hindSiliguri(
                      fontSize: 15,
                      color: const Color(0xFFCCFBF1),
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
            if (w.audioUrl.isNotEmpty)
              IconButton.filled(
                onPressed: () => _playQuick(w),
                style: IconButton.styleFrom(
                  backgroundColor: Colors.white,
                  foregroundColor: const Color(0xFF006A4E),
                  padding: const EdgeInsets.all(14),
                ),
                icon: Icon(
                  _playingWordId == w.id
                      ? Icons.graphic_eq_rounded
                      : Icons.volume_up_rounded,
                  size: 28,
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildWordCard(WordEntry w) {
    final isBookmarked = _bookmarkedIds.contains(w.id);
    final isPlaying = _playingWordId == w.id;

    return InkWell(
      onTap: () => _openDetail(w),
      borderRadius: BorderRadius.circular(18),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Theme.of(context).cardColor,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: Theme.of(context).dividerColor.withValues(alpha: 0.2),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 10,
                        children: [
                          Text(
                            w.correctSpelling,
                            style: GoogleFonts.notoSerifBengali(
                              fontSize: 22,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (w.incorrectSpelling.isNotEmpty)
                            Text(
                              w.incorrectSpelling,
                              style: GoogleFonts.hindSiliguri(
                                fontSize: 13.5,
                                color: const Color(0xFFBE123C),
                                decoration: TextDecoration.lineThrough,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 10, vertical: 3),
                            decoration: BoxDecoration(
                              color: const Color(0xFF0F766E).withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              w.pronunciationBn,
                              style: GoogleFonts.hindSiliguri(
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                                color: const Color(0xFF0F766E),
                              ),
                            ),
                          ),
                          if (w.pronunciationIpa.isNotEmpty) ...[
                            const SizedBox(width: 8),
                            Text(
                              w.pronunciationIpa,
                              style: GoogleFonts.inter(
                                fontSize: 12.5,
                                color: Colors.grey,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: Icon(
                    isBookmarked
                        ? Icons.bookmark_rounded
                        : Icons.bookmark_border_rounded,
                    color: isBookmarked ? const Color(0xFFB45309) : Colors.grey,
                  ),
                  onPressed: () => _toggleBookmark(w.id),
                ),
                if (w.audioUrl.isNotEmpty)
                  IconButton.filledTonal(
                    onPressed: () => _playQuick(w),
                    icon: Icon(
                      isPlaying ? Icons.graphic_eq_rounded : Icons.volume_up_rounded,
                      color: const Color(0xFF006A4E),
                    ),
                  ),
              ],
            ),
            if (w.meaning.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                w.meaning,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: GoogleFonts.hindSiliguri(
                  fontSize: 14,
                  color: Theme.of(context)
                      .colorScheme
                      .onSurface
                      .withValues(alpha: 0.72),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildBookmarksTab() {
    final saved = _words.where((w) => _bookmarkedIds.contains(w.id)).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 10),
          child: Text(
            'সংরক্ষিত শব্দসমূহ',
            style: GoogleFonts.notoSerifBengali(
              fontSize: 24,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        Expanded(
          child: saved.isEmpty
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.bookmark_border_rounded,
                          size: 56, color: Colors.grey),
                      const SizedBox(height: 10),
                      Text(
                        'এখনো কোনো শব্দ সংরক্ষণ করা হয়নি।',
                        style: GoogleFonts.hindSiliguri(
                            fontSize: 15.5, color: Colors.grey),
                      ),
                    ],
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                  itemCount: saved.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 12),
                  itemBuilder: (context, index) => _buildWordCard(saved[index]),
                ),
        ),
      ],
    );
  }

  Widget _buildSettingsTab() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const bdGreen = Color(0xFF006A4E);
    const bdRed = Color(0xFFF42A41);

    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          'সেটিংস ও থিম',
          style: GoogleFonts.notoSerifBengali(
            fontSize: 24,
            fontWeight: FontWeight.w700,
            color: isDark ? Colors.white : bdGreen,
          ),
        ),
        const SizedBox(height: 16),
        Card(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          child: SwitchListTile(
            secondary: Icon(
              widget.isDarkMode ? Icons.dark_mode_rounded : Icons.light_mode_rounded,
              color: widget.isDarkMode ? bdRed : bdGreen,
            ),
            title: Text(
              'ডার্ক মোড',
              style: GoogleFonts.hindSiliguri(fontWeight: FontWeight.w600),
            ),
            subtitle: Text(
              widget.isDarkMode ? 'রাতের আরামদায়ক ডার্ক থিম চালু আছে' : 'দিনের উজ্জ্বল লাইট থিম চালু আছে',
              style: GoogleFonts.hindSiliguri(fontSize: 12.5),
            ),
            value: widget.isDarkMode,
            activeColor: bdGreen,
            onChanged: (_) => widget.onToggleTheme(),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 34,
                      height: 22,
                      decoration: BoxDecoration(
                        color: bdGreen,
                        borderRadius: BorderRadius.circular(5),
                      ),
                      child: Center(
                        child: Container(
                          width: 11,
                          height: 11,
                          decoration: const BoxDecoration(
                            color: bdRed,
                            shape: BoxShape.circle,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'বাংলাদেশ পতাকা থিম (ডিফল্ট)',
                        style: GoogleFonts.hindSiliguri(
                          fontWeight: FontWeight.w700,
                          fontSize: 15.5,
                        ),
                      ),
                    ),
                    const Icon(Icons.check_circle_rounded, color: bdGreen),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'গাঢ় সবুজ (#006A4E) এবং লাল বৃত্ত (#F42A41) রঙে সাজানো।',
                  style: GoogleFonts.hindSiliguri(
                    fontSize: 13,
                    color: Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.65),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          child: ListTile(
            leading: const Icon(Icons.sync_rounded, color: bdGreen),
            title: Text(
              'ডেটা রিফ্রেশ করুন',
              style: GoogleFonts.hindSiliguri(fontWeight: FontWeight.w600),
            ),
            subtitle: Text(
              '${_words.length}টি শব্দ ও ${_recitations.length}টি কবিতা লোড রয়েছে',
              style: GoogleFonts.hindSiliguri(fontSize: 12.5),
            ),
            trailing: FilledButton(
              onPressed: _loadData,
              style: FilledButton.styleFrom(backgroundColor: bdGreen),
              child: const Text('রিফ্রেশ'),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.support_agent_rounded, color: bdRed),
                    const SizedBox(width: 8),
                    Text(
                      'সহায়তা ও পরামর্শের জন্য যোগাযোগ',
                      style: GoogleFonts.hindSiliguri(
                        fontWeight: FontWeight.w700,
                        fontSize: 15.5,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    const Icon(Icons.language_rounded, size: 18, color: bdGreen),
                    const SizedBox(width: 8),
                    SelectableText(
                      'admin.voiceover.bd',
                      style: GoogleFonts.inter(
                        fontWeight: FontWeight.w600,
                        color: bdGreen,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Row(
                  children: [
                    const Icon(Icons.phone_rounded, size: 18, color: bdRed),
                    const SizedBox(width: 8),
                    SelectableText(
                      '01644015169',
                      style: GoogleFonts.inter(
                        fontWeight: FontWeight.w600,
                        color: bdRed,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 28),
        Center(
          child: Column(
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 10,
                    height: 10,
                    margin: const EdgeInsets.only(right: 6),
                    decoration: const BoxDecoration(
                      color: bdRed,
                      shape: BoxShape.circle,
                    ),
                  ),
                  Text(
                    'প্রমিত',
                    style: GoogleFonts.notoSerifBengali(
                      fontSize: 20,
                      fontWeight: FontWeight.w700,
                      color: bdGreen,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'voiceover.bd-এর একটি অ্যাপ্লিকেশন',
                style: GoogleFonts.hindSiliguri(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: bdRed,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'ভার্সন ২.৩.০',
                style: GoogleFonts.hindSiliguri(
                  fontSize: 11.5,
                  color: Theme.of(context)
                      .colorScheme
                      .onSurface
                      .withValues(alpha: 0.5),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildRecitationsTab() {
    return RefreshIndicator(
      onRefresh: _loadData,
      color: const Color(0xFFB45309),
      child: CustomScrollView(
        slivers: [
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'কবিতা ও আবৃত্তি',
                    style: GoogleFonts.notoSerifBengali(
                      fontSize: 26,
                      fontWeight: FontWeight.w700,
                      color: const Color(0xFFB45309),
                    ),
                  ),
                  Text(
                    'প্রমিত উচ্চারণে বাংলা কবিতা পড়ুন ও শুনুন',
                    style: GoogleFonts.hindSiliguri(
                      fontSize: 13.5,
                      color: Theme.of(context)
                          .colorScheme
                          .onSurface
                          .withValues(alpha: 0.65),
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_recitations.isEmpty)
            SliverFillRemaining(
              child: Center(
                child: Text(
                  'এখনো কোনো কবিতা যুক্ত করা হয়নি।',
                  style: GoogleFonts.hindSiliguri(fontSize: 16, color: Colors.grey),
                ),
              ),
            )
          else
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(20, 6, 20, 24),
              sliver: SliverList.separated(
                itemCount: _recitations.length,
                separatorBuilder: (_, __) => const SizedBox(height: 12),
                itemBuilder: (context, index) {
                  final r = _recitations[index];
                  final isPlaying = _playingRecId == r.id;
                  return InkWell(
                    onTap: () {
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => RecitationDetailScreen(recitation: r),
                        ),
                      );
                    },
                    borderRadius: BorderRadius.circular(18),
                    child: Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: Theme.of(context).cardColor,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(
                          color: Theme.of(context)
                              .dividerColor
                              .withValues(alpha: 0.2),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      r.title,
                                      style: GoogleFonts.notoSerifBengali(
                                        fontSize: 20,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    if (r.poet.isNotEmpty)
                                      Text(
                                        'কবি: ${r.poet}',
                                        style: GoogleFonts.hindSiliguri(
                                          fontSize: 13.5,
                                          color: const Color(0xFFB45309),
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              if (r.audioUrl.isNotEmpty)
                                IconButton.filledTonal(
                                  onPressed: () async {
                                    if (isPlaying) {
                                      await PronunciationAudioService.instance
                                          .stop();
                                      if (mounted) {
                                        setState(() => _playingRecId = null);
                                      }
                                    } else {
                                      setState(() => _playingRecId = r.id);
                                      await PronunciationAudioService.instance
                                          .playRecitation(r);
                                    }
                                  },
                                  icon: Icon(
                                    isPlaying
                                        ? Icons.stop_rounded
                                        : Icons.play_arrow_rounded,
                                    color: const Color(0xFFB45309),
                                  ),
                                ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(
                            r.poemText,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.notoSerifBengali(
                              fontSize: 14.5,
                              height: 1.6,
                              color: Theme.of(context)
                                  .colorScheme
                                  .onSurface
                                  .withValues(alpha: 0.72),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }

  String _toBanglaDigits(int n) {
    const map = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    return n
        .toString()
        .split('')
        .map((c) => int.tryParse(c) != null ? map[int.parse(c)] : c)
        .join();
  }

  Widget _buildSpecialHomeOverview() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const bdGreen = Color(0xFF006A4E);
    const bdRed = Color(0xFFF42A41);

    final stats = [
      ('মোট শব্দ', '${_toBanglaDigits(_allWords.length)}+', Icons.menu_book_rounded, bdGreen),
      ('প্রমিত উচ্চারণ', '${_toBanglaDigits(_allWords.length)}+', Icons.record_voice_over_rounded, bdRed),
      ('আবৃত্তি ও কবিতা', '${_toBanglaDigits(_recitations.length)}টি', Icons.auto_stories_rounded, const Color(0xFFB45309)),
      ('ক্যাটাগরি', '${_toBanglaDigits(_categories.length)}টি', Icons.grid_view_rounded, const Color(0xFF0369A1)),
    ];

    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Live Stats Strip
          Row(
            children: stats.map((s) {
              final (label, value, icon, color) = s;
              return Expanded(
                child: Container(
                  margin: const EdgeInsets.symmetric(horizontal: 3),
                  padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
                  decoration: BoxDecoration(
                    color: Theme.of(context).cardColor,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: color.withValues(alpha: isDark ? 0.35 : 0.18),
                    ),
                  ),
                  child: Column(
                    children: [
                      Icon(icon, size: 18, color: color),
                      const SizedBox(height: 4),
                      Text(
                        value,
                        style: GoogleFonts.notoSerifBengali(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: color,
                        ),
                      ),
                      Text(
                        label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: GoogleFonts.hindSiliguri(
                          fontSize: 10.5,
                          color: Theme.of(context)
                              .colorScheme
                              .onSurface
                              .withValues(alpha: 0.7),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }).toList(),
          ),

          const SizedBox(height: 12),

          // Collapsible Special Guide Card
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: isDark
                  ? const Color(0xFF0D241C)
                  : const Color(0xFFEAF5F0),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(
                color: bdGreen.withValues(alpha: 0.22),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                InkWell(
                  onTap: () => setState(() => _showGuide = !_showGuide),
                  child: Row(
                    children: [
                      Container(
                        width: 26,
                        height: 26,
                        decoration: const BoxDecoration(
                          color: bdRed,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(Icons.info_outline_rounded,
                            size: 15, color: Colors.white),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'কেন ‘প্রমিত’ অ্যাপ ও কোথায় কী খুঁজবেন?',
                          style: GoogleFonts.hindSiliguri(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: isDark ? Colors.white : bdGreen,
                          ),
                        ),
                      ),
                      Icon(
                        _showGuide
                            ? Icons.keyboard_arrow_up_rounded
                            : Icons.keyboard_arrow_down_rounded,
                        color: bdGreen,
                      ),
                    ],
                  ),
                ),
                if (_showGuide) ...[
                  const SizedBox(height: 10),
                  Text(
                    '• কেন ব্যবহার করবেন: বাংলা বানানের প্রচলিত ভুল এড়িয়ে শুদ্ধ বানান ও প্রমিত উচ্চারণ সহজে শেখা ও শোনার জন্য।\n'
                    '• কাদের কাজে লাগবে: শিক্ষার্থী, শিক্ষক, সংবাদপাঠক, আবৃত্তিকার ও শুদ্ধ বাংলাপ্রেমী সবার দৈনন্দিন চর্চায়।\n'
                    '• কোথায় কী খুঁজবেন: উপরের সার্চ বা অ–য় বর্ণ বারে শব্দ খুঁজুন, ‘আবৃত্তি’ মেনুতে কবিতা শুনুন এবং ‘সংরক্ষিত’ মেনুতে প্রিয় শব্দ সেভ রাখুন।',
                    style: GoogleFonts.hindSiliguri(
                      fontSize: 12.8,
                      height: 1.55,
                      color: Theme.of(context)
                          .colorScheme
                          .onSurface
                          .withValues(alpha: 0.85),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSearchSuggestions() {
    final q = _searchCtrl.text.trim().toLowerCase();
    final matches = _allWords
        .where((w) =>
            w.correctSpelling.toLowerCase().contains(q) ||
            w.incorrectSpelling.toLowerCase().contains(q) ||
            w.pronunciationBn.toLowerCase().contains(q))
        .take(6)
        .toList();

    if (matches.isEmpty) return const SizedBox.shrink();

    return Container(
      margin: const EdgeInsets.only(top: 6),
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: const Color(0xFF006A4E).withValues(alpha: 0.25),
        ),
        boxShadow: [
          BoxShadow(
            color: const Color(0xFF006A4E).withValues(alpha: 0.12),
            blurRadius: 16,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      child: Column(
        children: matches.map((w) {
          return ListTile(
            dense: true,
            leading: const Icon(Icons.search_rounded, size: 18, color: Color(0xFF006A4E)),
            title: Text(
              w.correctSpelling,
              style: GoogleFonts.notoSerifBengali(
                fontWeight: FontWeight.w700,
                fontSize: 16,
              ),
            ),
            subtitle: Text(
              'উচ্চারণ: ${w.pronunciationBn}',
              style: GoogleFonts.hindSiliguri(
                fontSize: 12.5,
                color: const Color(0xFF006A4E),
              ),
            ),
            trailing: const Icon(Icons.arrow_forward_ios_rounded, size: 14),
            onTap: () {
              FocusScope.of(context).unfocus();
              setState(() => _showSuggestions = false);
              _openDetail(w);
            },
          );
        }).toList(),
      ),
    );
  }

  void _openDetail(WordEntry w) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => WordDetailScreen(
          word: w,
          isBookmarked: _bookmarkedIds.contains(w.id),
          onToggleBookmark: () => _toggleBookmark(w.id),
        ),
      ),
    );
  }
}
