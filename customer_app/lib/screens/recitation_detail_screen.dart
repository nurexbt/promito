import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../models/recitation_model.dart';
import '../services/audio_service.dart';

class RecitationDetailScreen extends StatefulWidget {
  final RecitationModel recitation;

  const RecitationDetailScreen({super.key, required this.recitation});

  @override
  State<RecitationDetailScreen> createState() => _RecitationDetailScreenState();
}

class _RecitationDetailScreenState extends State<RecitationDetailScreen> {
  bool _isPlaying = false;

  @override
  void dispose() {
    PronunciationAudioService.instance.stop();
    super.dispose();
  }

  Future<void> _play({bool slow = false}) async {
    setState(() => _isPlaying = true);
    await PronunciationAudioService.instance.playRecitation(
      widget.recitation,
      slow: slow,
    );
  }

  Future<void> _stop() async {
    await PronunciationAudioService.instance.stop();
    if (mounted) setState(() => _isPlaying = false);
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.recitation;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          'কবিতা ও আবৃত্তি',
          style: GoogleFonts.hindSiliguri(fontWeight: FontWeight.w600),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 36),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Hero Header Card
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: isDark
                      ? [const Color(0xFF3B1D36), const Color(0xFF1F1627)]
                      : [const Color(0xFF7C2D12), const Color(0xFFB45309)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(26),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFFB45309).withValues(alpha: 0.28),
                    blurRadius: 22,
                    offset: const Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                children: [
                  Text(
                    r.title,
                    textAlign: TextAlign.center,
                    style: GoogleFonts.notoSerifBengali(
                      fontSize: 28,
                      fontWeight: FontWeight.w700,
                      color: Colors.white,
                    ),
                  ),
                  if (r.poet.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      'কবি: ${r.poet}',
                      style: GoogleFonts.hindSiliguri(
                        fontSize: 15,
                        color: const Color(0xFFFEF3C7),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                  if (r.reciter.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(
                      'আবৃত্তি: ${r.reciter}',
                      style: GoogleFonts.hindSiliguri(
                        fontSize: 13,
                        color: Colors.white.withValues(alpha: 0.8),
                      ),
                    ),
                  ],
                  if (r.audioUrl.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    Wrap(
                      alignment: WrapAlignment.center,
                      spacing: 10,
                      runSpacing: 10,
                      children: [
                        ElevatedButton.icon(
                          onPressed: _isPlaying ? _stop : () => _play(slow: false),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: Colors.white,
                            foregroundColor: const Color(0xFF92400E),
                            padding: const EdgeInsets.symmetric(
                                horizontal: 20, vertical: 13),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(16),
                            ),
                          ),
                          icon: Icon(
                            _isPlaying ? Icons.stop_rounded : Icons.play_arrow_rounded,
                          ),
                          label: Text(
                            _isPlaying ? 'থামান' : 'আবৃত্তি শুনুন',
                            style: GoogleFonts.hindSiliguri(
                              fontWeight: FontWeight.w700,
                              fontSize: 15.5,
                            ),
                          ),
                        ),
                        OutlinedButton.icon(
                          onPressed: () => _play(slow: true),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: BorderSide(
                              color: Colors.white.withValues(alpha: 0.55),
                            ),
                            padding: const EdgeInsets.symmetric(
                                horizontal: 14, vertical: 13),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(16),
                            ),
                          ),
                          icon: const Icon(Icons.slow_motion_video_rounded, size: 20),
                          label: Text(
                            'ধীরে',
                            style: GoogleFonts.hindSiliguri(fontWeight: FontWeight.w600),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),

            const SizedBox(height: 20),

            // Poem Text Card
            Container(
              padding: const EdgeInsets.all(22),
              decoration: BoxDecoration(
                color: Theme.of(context).cardColor,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: Theme.of(context).dividerColor.withValues(alpha: 0.2),
                ),
              ),
              child: Text(
                r.poemText,
                style: GoogleFonts.notoSerifBengali(
                  fontSize: 18.5,
                  height: 1.85,
                ),
              ),
            ),

            if (r.pronunciationNotes.isNotEmpty) ...[
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: isDark
                      ? const Color(0xFF132A27)
                      : const Color(0xFFE6F4F1),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(
                    color: const Color(0xFF0F766E).withValues(alpha: 0.25),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.record_voice_over_rounded,
                            color: Color(0xFF0F766E), size: 20),
                        const SizedBox(width: 8),
                        Text(
                          'কবিতার কঠিন শব্দের প্রমিত উচ্চারণ',
                          style: GoogleFonts.hindSiliguri(
                            fontWeight: FontWeight.w700,
                            fontSize: 15,
                            color: const Color(0xFF0F766E),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      r.pronunciationNotes,
                      style: GoogleFonts.hindSiliguri(fontSize: 15, height: 1.7),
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
