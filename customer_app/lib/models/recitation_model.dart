class RecitationModel {
  final int id;
  final String title;
  final String poet;
  final String reciter;
  final String poemText;
  final String pronunciationNotes;
  final String audioUrl;
  final int playCount;
  final bool isFeatured;

  RecitationModel({
    required this.id,
    required this.title,
    required this.poet,
    required this.reciter,
    required this.poemText,
    required this.pronunciationNotes,
    required this.audioUrl,
    required this.playCount,
    required this.isFeatured,
  });

  factory RecitationModel.fromJson(Map<String, dynamic> json) {
    return RecitationModel(
      id: (json['id'] as num).toInt(),
      title: json['title']?.toString() ?? '',
      poet: json['poet']?.toString() ?? '',
      reciter: json['reciter']?.toString() ?? '',
      poemText: json['poem_text']?.toString() ?? '',
      pronunciationNotes: json['pronunciation_notes']?.toString() ?? '',
      audioUrl: json['audio_url']?.toString() ?? '',
      playCount: (json['play_count'] as num?)?.toInt() ?? 0,
      isFeatured: json['is_featured'] == 1 || json['is_featured'] == true,
    );
  }
}
