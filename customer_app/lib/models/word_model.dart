class CategoryModel {
  final int id;
  final String nameBn;
  final String slug;
  final String icon;
  final String colorHex;
  final int wordCount;

  CategoryModel({
    required this.id,
    required this.nameBn,
    required this.slug,
    required this.icon,
    required this.colorHex,
    required this.wordCount,
  });

  factory CategoryModel.fromJson(Map<String, dynamic> json) {
    return CategoryModel(
      id: (json['id'] as num).toInt(),
      nameBn: json['name_bn']?.toString() ?? '',
      slug: json['slug']?.toString() ?? '',
      icon: json['icon']?.toString() ?? 'book',
      colorHex: json['color']?.toString() ?? '#0F766E',
      wordCount: (json['word_count'] as num?)?.toInt() ?? 0,
    );
  }
}

class WordEntry {
  final int id;
  final String word;
  final String correctSpelling;
  final String incorrectSpelling;
  final String pronunciationBn;
  final String pronunciationIpa;
  final String meaning;
  final String exampleSentence;
  final String ruleNote;
  final int? categoryId;
  final String categoryName;
  final String categoryColor;
  final String audioUrl;
  final int playCount;
  final bool isFeatured;

  WordEntry({
    required this.id,
    required this.word,
    required this.correctSpelling,
    required this.incorrectSpelling,
    required this.pronunciationBn,
    required this.pronunciationIpa,
    required this.meaning,
    required this.exampleSentence,
    required this.ruleNote,
    required this.categoryId,
    required this.categoryName,
    required this.categoryColor,
    required this.audioUrl,
    required this.playCount,
    required this.isFeatured,
  });

  factory WordEntry.fromJson(Map<String, dynamic> json) {
    return WordEntry(
      id: (json['id'] as num).toInt(),
      word: json['word']?.toString() ?? '',
      correctSpelling: json['correct_spelling']?.toString() ?? '',
      incorrectSpelling: json['incorrect_spelling']?.toString() ?? '',
      pronunciationBn: json['pronunciation_bn']?.toString() ?? '',
      pronunciationIpa: json['pronunciation_ipa']?.toString() ?? '',
      meaning: json['meaning']?.toString() ?? '',
      exampleSentence: json['example_sentence']?.toString() ?? '',
      ruleNote: json['rule_note']?.toString() ?? '',
      categoryId: (json['category_id'] as num?)?.toInt(),
      categoryName: json['category_name']?.toString() ?? '',
      categoryColor: json['category_color']?.toString() ?? '#0F766E',
      audioUrl: json['audio_url']?.toString() ?? '',
      playCount: (json['play_count'] as num?)?.toInt() ?? 0,
      isFeatured: json['is_featured'] == 1 || json['is_featured'] == true,
    );
  }
}
