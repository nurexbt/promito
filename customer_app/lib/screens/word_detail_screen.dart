import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../models/word_model.dart';
import '../services/audio_service.dart';

class WordDetailScreen extends StatefulWidget {
  final WordEntry word;
  final bool isBookmarked;
  final VoidCallback onToggleBookmark;

  const WordDetailScreen({
    super.key,
    required this.word,
    required this.isBookmarked,
    required this.onToggleBookmark,
  });

  @override
  State<WordDetailScreen> createState() => _WordDetailScreenState();
}

class _WordDetailScreenState extends State<WordDetailScreen>
    with SingleTickerProviderStateMixin {
  late bool _bookmarked;
  bool _isPlaying = false;
  late AnimationController _pulseController;

  @override
  void initState() {
    super.initState();
    _bookmarked = widget.isBookmarked;
    _pulseController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 800),
    );
  }

  @override
  void dispose() {
    _pulseController.dispose();
    PronunciationAudioService.instance.stop();
    super.dispose();
  }

  Future<void> _play({bool slow = false}) async {
    setState(() => _isPlaying = true);
    _pulseController.repeat(reverse: true);
    await PronunciationAudioService.instance.playWord(widget.word, slow: slow);
    await Future.delayed(const Duration(milliseconds: 1400));
    if (mounted) {
      _pulseController.stop();
      _pulseController.reset();
      setState(() => _isPlaying = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = widget.word;
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          'শব্দ ও প্রমিত উচ্চারণ',
          style: GoogleFonts.hindSiliguri(fontWeight: FontWeight.w600),
        ),
        actions: [
          IconButton(
            tooltip: 'সংরক্ষণ করুন',
            icon: Icon(
              _bookmarked ? Icons.bookmark_rounded : Icons.bookmark_border_rounded,
              color: _bookmarked ? const Color(0xFFB45309) : null,
            ),
            onPressed: () {
              setState(() => _bookmarked = !_bookmarked);
              widget.onToggleBookmark();
            },
          ),
          const SizedBox(width: 6),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 36),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Hero Word Card
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: isDark
                      ? [const Color(0xFF0A3325), const Color(0xFF091D16)]
                      : [const Color(0xFF006A4E), const Color(0xFF004D38)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(26),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF006A4E).withValues(alpha: 0.28),
                    blurRadius: 24,
                    offset: const Offset(0, 12),
                  ),
                ],
              ),
              child: Column(
                children: [
                  if (w.categoryName.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        w.categoryName,
                        style: GoogleFonts.hindSiliguri(
                          color: Colors.white,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  const SizedBox(height: 16),
                  Text(
                    w.correctSpelling,
                    textAlign: TextAlign.center,
                    style: GoogleFonts.notoSerifBengali(
                      fontSize: 42,
                      fontWeight: FontWeight.w700,
                      color: Colors.white,
                      height: 1.2,
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (w.incorrectSpelling.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                      decoration: BoxDecoration(
                        color: Colors.black.withValues(alpha: 0.18),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        'প্রচলিত ভুল: ${w.incorrectSpelling}',
                        style: GoogleFonts.hindSiliguri(
                          color: const Color(0xFFFECDD3),
                          fontSize: 13.5,
                          decoration: TextDecoration.lineThrough,
                          decorationColor: const Color(0xFFFECDD3),
                        ),
                      ),
                    ),
                  if (w.audioUrl.isNotEmpty) ...[
                    const SizedBox(height: 22),

                    // Audio Play Buttons
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        ScaleTransition(
                          scale: Tween(begin: 1.0, end: 1.06).animate(_pulseController),
                          child: ElevatedButton.icon(
                            onPressed: () => _play(slow: false),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: Colors.white,
                              foregroundColor: const Color(0xFF006A4E),
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 22, vertical: 14),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(16),
                              ),
                              elevation: 0,
                            ),
                            icon: Icon(
                              _isPlaying
                                  ? Icons.graphic_eq_rounded
                                  : Icons.volume_up_rounded,
                            ),
                            label: Text(
                              _isPlaying ? 'শোনা হচ্ছে...' : 'উচ্চারণ শুনুন',
                              style: GoogleFonts.hindSiliguri(
                                fontWeight: FontWeight.w700,
                                fontSize: 16,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        OutlinedButton.icon(
                          onPressed: () => _play(slow: true),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: BorderSide(
                              color: Colors.white.withValues(alpha: 0.5),
                            ),
                            padding: const EdgeInsets.symmetric(
                                horizontal: 14, vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(16),
                            ),
                          ),
                          icon: const Icon(Icons.slow_motion_video_rounded, size: 20),
                          label: Text(
                            'ধীরে',
                            style: GoogleFonts.hindSiliguri(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),

            const SizedBox(height: 20),

            // Pronunciation Box
            _InfoCard(
              icon: Icons.record_voice_over_rounded,
              iconColor: const Color(0xFF0F766E),
              title: 'প্রমিত উচ্চারণ',
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    w.pronunciationBn,
                    style: GoogleFonts.notoSerifBengali(
                      fontSize: 26,
                      fontWeight: FontWeight.w700,
                      color: const Color(0xFF0F766E),
                    ),
                  ),
                  if (w.pronunciationIpa.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      'IPA: ${w.pronunciationIpa}',
                      style: GoogleFonts.inter(
                        fontSize: 14,
                        color: theme.colorScheme.onSurface.withValues(alpha: 0.65),
                      ),
                    ),
                  ],
                ],
              ),
            ),

            if (w.meaning.isNotEmpty) ...[
              const SizedBox(height: 14),
              _InfoCard(
                icon: Icons.menu_book_rounded,
                iconColor: const Color(0xFF4338CA),
                title: 'শব্দের অর্থ',
                child: Text(
                  w.meaning,
                  style: GoogleFonts.hindSiliguri(fontSize: 16, height: 1.6),
                ),
              ),
            ],

            if (w.exampleSentence.isNotEmpty) ...[
              const SizedBox(height: 14),
              _InfoCard(
                icon: Icons.format_quote_rounded,
                iconColor: const Color(0xFF0369A1),
                title: 'উদাহরণ বাক্য',
                child: Text(
                  '“${w.exampleSentence}”',
                  style: GoogleFonts.notoSerifBengali(
                    fontSize: 16.5,
                    fontStyle: FontStyle.italic,
                    height: 1.65,
                  ),
                ),
              ),
            ],

            if (w.ruleNote.isNotEmpty) ...[
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: isDark
                      ? const Color(0xFF2D2212)
                      : const Color(0xFFFEF3C7).withValues(alpha: 0.65),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(
                    color: const Color(0xFFB45309).withValues(alpha: 0.3),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.lightbulb_rounded,
                            color: Color(0xFFB45309), size: 20),
                        const SizedBox(width: 8),
                        Text(
                          'বানান ও উচ্চারণ বিধি',
                          style: GoogleFonts.hindSiliguri(
                            fontWeight: FontWeight.w700,
                            fontSize: 15,
                            color: isDark
                                ? const Color(0xFFFCD34D)
                                : const Color(0xFF92400E),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      w.ruleNote,
                      style: GoogleFonts.hindSiliguri(
                        fontSize: 15,
                        height: 1.6,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _InfoCard extends StatelessWidget {
  final IconData icon;
  final Color iconColor;
  final String title;
  final Widget child;

  const _InfoCard({
    required this.icon,
    required this.iconColor,
    required this.title,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(18),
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
            children: [
              Icon(icon, color: iconColor, size: 20),
              const SizedBox(width: 8),
              Text(
                title,
                style: GoogleFonts.hindSiliguri(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: Theme.of(context)
                      .colorScheme
                      .onSurface
                      .withValues(alpha: 0.68),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          child,
        ],
      ),
    );
  }
}
