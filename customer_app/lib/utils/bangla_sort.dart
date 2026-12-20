const List<String> banglaLetters = [
  'অ', 'আ', 'ই', 'ঈ', 'উ', 'ঊ', 'ঋ', 'এ', 'ঐ', 'ও', 'ঔ',
  'ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ', 'ছ', 'জ', 'ঝ', 'ঞ',
  'ট', 'ঠ', 'ড', 'ঢ', 'ণ', 'ত', 'থ', 'দ', 'ধ', 'ন',
  'প', 'ফ', 'ব', 'ভ', 'ম', 'য', 'র', 'ল', 'শ', 'ষ', 'স', 'হ',
  'ড়', 'ঢ়', 'য়',
];

const String _banglaOrder =
    'অআইঈউঊঋএঐওঔকখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহড়ঢ়য়ৎংঃঁ';

int compareBanglaWords(String a, String b) {
  final len = a.length < b.length ? a.length : b.length;
  for (int i = 0; i < len; i++) {
    final ia = _banglaOrder.indexOf(a[i]);
    final ib = _banglaOrder.indexOf(b[i]);
    if (ia != -1 && ib != -1) {
      if (ia != ib) return ia - ib;
    } else if (a[i] != b[i]) {
      return a[i].compareTo(b[i]);
    }
  }
  return a.length.compareTo(b.length);
}
