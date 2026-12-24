const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'bangla_uccaron.sqlite');

let db = null;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function saveDb() {
  if (!db) return;
  ensureDir(DATA_DIR);
  const data = db.export();
  const buffer = Buffer.from(data);
  const tmpPath = DB_PATH + '.tmp';
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, DB_PATH);
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function runSql(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  stmt.step();
  stmt.free();
  saveDb();
}

function normalizeBanglaText(value) {
  return (value || '').toString().normalize('NFC').trim().replace(/\s+/g, ' ');
}

function deduplicateWordsTable() {
  const rows = queryAll(
    `SELECT id, word, correct_spelling, audio_url, is_featured
     FROM words
     ORDER BY
       CASE WHEN TRIM(COALESCE(audio_url, '')) != '' THEN 0 ELSE 1 END,
       is_featured DESC,
       id ASC`
  );
  const seen = new Set();
  const duplicateIds = [];

  for (const row of rows) {
    const key = normalizeBanglaText(row.correct_spelling || row.word);
    if (!key) continue;
    if (seen.has(key)) {
      duplicateIds.push(row.id);
    } else {
      seen.add(key);
      if (row.correct_spelling !== key || row.word !== key) {
        db.run('UPDATE words SET word = ?, correct_spelling = ? WHERE id = ?', [
          key,
          key,
          row.id,
        ]);
      }
    }
  }

  for (const dupId of duplicateIds) {
    db.run('DELETE FROM words WHERE id = ?', [dupId]);
  }

  if (duplicateIds.length > 0) {
    console.log(`Removed ${duplicateIds.length} duplicate word(s) before enforcing unique index.`);
  }

  db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_words_unique_correct_spelling ON words(correct_spelling)');
}

function getLastInsertId() {
  const row = queryOne('SELECT last_insert_rowid() AS id');
  return row ? row.id : null;
}

async function initDatabase() {
  ensureDir(DATA_DIR);
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT DEFAULT 'অ্যাডমিন',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name_bn TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      icon TEXT DEFAULT 'book',
      color TEXT DEFAULT '#0F766E'
    );

    CREATE TABLE IF NOT EXISTS words (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      word TEXT NOT NULL,
      correct_spelling TEXT NOT NULL,
      incorrect_spelling TEXT DEFAULT '',
      pronunciation_bn TEXT NOT NULL,
      pronunciation_ipa TEXT DEFAULT '',
      meaning TEXT DEFAULT '',
      example_sentence TEXT DEFAULT '',
      rule_note TEXT DEFAULT '',
      category_id INTEGER,
      audio_url TEXT DEFAULT '',
      play_count INTEGER DEFAULT 0,
      is_featured INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS recitations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      poet TEXT DEFAULT '',
      reciter TEXT DEFAULT '',
      poem_text TEXT NOT NULL,
      pronunciation_notes TEXT DEFAULT '',
      audio_url TEXT DEFAULT '',
      play_count INTEGER DEFAULT 0,
      is_featured INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const now = new Date().toISOString();

  // Seed default admin if none exists
  const adminCount = queryOne('SELECT COUNT(*) AS count FROM admins');
  if (!adminCount || adminCount.count === 0) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.run(
      'INSERT INTO admins (username, password_hash, display_name, created_at) VALUES (?, ?, ?, ?)',
      ['admin', hash, 'প্রধান অ্যাডমিন', now]
    );
  }

  // Seed default categories if none exist
  const catCount = queryOne('SELECT COUNT(*) AS count FROM categories');
  if (!catCount || catCount.count === 0) {
    const categories = [
      ['দৈনন্দিন শব্দ', 'daily-words', 'sparkles', '#0F766E'],
      ['যুক্তাক্ষর ও সন্ধি', 'juktakkhor', 'layers', '#B45309'],
      ['ভুল ও শুদ্ধ বানান', 'spelling-fix', 'check-circle', '#BE123C'],
      ['সাহিত্য ও সংস্কৃতি', 'literature', 'feather', '#4338CA'],
      ['বিদেশি ও তৎসম শব্দ', 'loanwords', 'globe', '#0369A1'],
      ['প্রমিত উচ্চারণ বিধি', 'phonetics', 'volume-2', '#15803D'],
    ];
    for (const [name_bn, slug, icon, color] of categories) {
      db.run(
        'INSERT INTO categories (name_bn, slug, icon, color) VALUES (?, ?, ?, ?)',
        [name_bn, slug, icon, color]
      );
    }
  }

  // Seed curated Bangla words if empty
  const wordCount = queryOne('SELECT COUNT(*) AS count FROM words');
  if (!wordCount || wordCount.count === 0) {
    const sampleWords = [
      {
        word: 'আহ্বান',
        correct_spelling: 'আহ্বান',
        incorrect_spelling: 'আহবান',
        pronunciation_bn: 'আওভান্',
        pronunciation_ipa: '/aɔbʱan/',
        meaning: 'ডাক, আমন্ত্রণ বা কোনো মহৎ কাজের জন্য উদাত্ত আহ্বান।',
        example_sentence: 'সত্য ও সুন্দরের পথে সবাইকে আহ্বান জানানো হলো।',
        rule_note: 'হ্ + ব যুক্তবর্ণের পর স্বরধ্বনি থাকলে প্রমিত বাংলায় এর উচ্চারণ অনেকটা "ওভ/উভ" ধ্বনির মতো হয়।',
        category_id: 2,
        is_featured: 1,
      },
      {
        word: 'অধ্যক্ষ',
        correct_spelling: 'অধ্যক্ষ',
        incorrect_spelling: 'অধক্ষ / অধ্যাক্ষ',
        pronunciation_bn: 'ওদ্‌ধোক্‌খো',
        pronunciation_ipa: '/od̪d̪ʱokʰːo/',
        meaning: 'কলেজ বা প্রতিষ্ঠানের প্রধান, তত্ত্বাবধায়ক।',
        example_sentence: 'কলেজের অধ্যক্ষ মহোদয় অনুষ্ঠানে বক্তব্য রাখলেন।',
        rule_note: 'শব্দের আদিতে "অ"-এর পর য-ফলা যুক্ত ব্যঞ্জন থাকলে "অ"-এর উচ্চারণ "ও"-কারের মতো হয়।',
        category_id: 6,
        is_featured: 1,
      },
      {
        word: 'ব্রাহ্মণ',
        correct_spelling: 'ব্রাহ্মণ',
        incorrect_spelling: 'ব্রাম্মণ / ব্রাহমন',
        pronunciation_bn: 'ব্রাম্‌হোন্',
        pronunciation_ipa: '/bramɦon/',
        meaning: 'সনাতন ধর্মীয় বর্ণব্যবস্থার একটি শ্রেণি বা বেদজ্ঞ।',
        example_sentence: 'প্রাচীন সাহিত্যে পণ্ডিত ব্রাহ্মণদের উল্লেখ পাওয়া যায়।',
        rule_note: 'হ্ম যুক্তাক্ষরের (হ্ + ম) প্রমিত উচ্চারণ "ম্‌হ" (নাসিক্য-ঘোষ ধ্বনি)।',
        category_id: 2,
        is_featured: 0,
      },
      {
        word: 'মধ্যাহ্ন',
        correct_spelling: 'মধ্যাহ্ন',
        incorrect_spelling: 'মধ্যাহ্ণ / মধ্যাহন',
        pronunciation_bn: 'মোদ্‌ধান্‌হো',
        pronunciation_ipa: '/mod̪d̪ʱanɦo/',
        meaning: 'দুপুরবেলা, দিনের মধ্যভাগ।',
        example_sentence: 'মধ্যাহ্নের প্রখর রোদে চারদিক নিস্তব্ধ হয়ে আছে।',
        rule_note: 'হ্ + ন (হ্ন) থাকলে প্রমিত উচ্চারণে "ন্‌হ" শোনা যায়; মূর্ধন্য-ণ (হ্ণ) নয়, দন্ত্য-ন হবে।',
        category_id: 3,
        is_featured: 1,
      },
      {
        word: 'ক্ষণিক',
        correct_spelling: 'ক্ষণিক',
        incorrect_spelling: 'ক্ষনিক / খনিক',
        pronunciation_bn: 'খোনিক্',
        pronunciation_ipa: '/kʰonik/',
        meaning: 'অল্প সময় স্থায়ী, মুহূর্তমাত্র।',
        example_sentence: 'ক্ষণিকের দেখাতেই মন ভরে গেল।',
        rule_note: 'শব্দের শুরুতে "ক্ষ"-এর উচ্চারণ মহাপ্রাণ "খ"-এর মতো হয় এবং পরবর্তী "ই"-কারের কারণে "অ" ধ্বনি "ও"-কারে পরিণত হয়।',
        category_id: 6,
        is_featured: 0,
      },
      {
        word: 'সান্ত্বনা',
        correct_spelling: 'সান্ত্বনা',
        incorrect_spelling: 'শান্তনা / সান্তনা',
        pronunciation_bn: 'শান্‌তোনা',
        pronunciation_ipa: '/ʃant̪ona/',
        meaning: 'দুঃখ বা শোকে আশ্বাস ও সহানুভূতি প্রদান।',
        example_sentence: 'বিপদের সময় প্রিয়জনের সান্ত্বনা অনেক বড় শক্তি দেয়।',
        rule_note: 'বানানে দন্ত্য-স এবং "ন্ত্ব" (ন্ + ত্ + ব) যুক্তবর্ণ হয়, কিন্তু ব-ফলা অনুচ্চারিত থাকে।',
        category_id: 3,
        is_featured: 1,
      },
      {
        word: 'লক্ষ্মী',
        correct_spelling: 'লক্ষ্মী',
        incorrect_spelling: 'লক্ষী / লখী',
        pronunciation_bn: 'লোক্‌খি',
        pronunciation_ipa: '/lokkʰi/',
        meaning: 'সৌভাগ্য, শ্রী, ধনসম্পদের অধিষ্ঠাত্রী দেবী।',
        example_sentence: 'বাংলার ঘরে ঘরে লক্ষ্মীপূজা একটি ঐতিহ্যবাহী উৎসব।',
        rule_note: 'ক্ষ্ম (ক্ + ষ্ + ম) যুক্তবর্ণে "ম"-ফলা থাকলে তা পূর্ববর্তী ব্যঞ্জনকে দ্বিত্ব ও সামান্য অনুনাসিক করে।',
        category_id: 4,
        is_featured: 0,
      },
      {
        word: 'উচ্ছ্বাস',
        correct_spelling: 'উচ্ছ্বাস',
        incorrect_spelling: 'উচ্ছাস / উছ্বাস',
        pronunciation_bn: 'উচ্‌ছাশ্',
        pronunciation_ipa: '/utʃtʃʰaʃ/',
        meaning: 'আনন্দ বা আবেগের প্রবল প্রকাশ।',
        example_sentence: 'বিজয়ের খবরে সবার মনে আনন্দের উচ্ছ্বাস বয়ে গেল।',
        rule_note: 'উৎ + শ্বাস = উচ্ছ্বাস। এখানে ব-ফলা যুক্ত থাকলেও উচ্চারিত হয় না।',
        category_id: 3,
        is_featured: 0,
      },
      {
        word: 'অপরাহ্ণ',
        correct_spelling: 'অপরাহ্ণ',
        incorrect_spelling: 'অপরাহ্ন / অপরাহন',
        pronunciation_bn: 'অপোরান্‌হো',
        pronunciation_ipa: '/ɔporanɦo/',
        meaning: 'দুপুরের পরবর্তী সময়, বিকেলবেলা।',
        example_sentence: 'শরতের অপরাহ্ণে নদীর তীরে হাঁটতে খুব ভালো লাগে।',
        rule_note: '"অপর" শব্দের পর "র"-ধ্বনি থাকায় ণত্ব বিধান অনুসারে "অহ্ণ" (হ্ + ণ) হয়।',
        category_id: 3,
        is_featured: 0,
      },
      {
        word: 'মনীষী',
        correct_spelling: 'মনীষী',
        incorrect_spelling: 'মনিষী / মনিসী',
        pronunciation_bn: 'মোনিশি',
        pronunciation_ipa: '/moniʃi/',
        meaning: 'গভীর প্রজ্ঞাবান পণ্ডিত, দার্শনিক বা চিন্তাবিদ।',
        example_sentence: 'বাংলার মনীষীরা সমাজ সংস্কারে অগ্রণী ভূমিকা রেখেছেন।',
        rule_note: 'ন-তে দীর্ঘ ঈ-কার (নী) এবং ষ-তে দীর্ঘ ঈ-কার (ষী) — উভয়ই দীর্ঘ ঈ-কার যুক্ত।',
        category_id: 4,
        is_featured: 0,
      },
      {
        word: 'বিজ্ঞপ্তি',
        correct_spelling: 'বিজ্ঞপ্তি',
        incorrect_spelling: 'বিঙ্গপ্তি / বিগ্যপ্তি',
        pronunciation_bn: 'বিগ্‌গোঁপ্‌তি',
        pronunciation_ipa: '/bigɡõpti/',
        meaning: 'সর্বসাধারণের অবগতির জন্য প্রকাশিত আনুষ্ঠানিক ঘোষণা।',
        example_sentence: 'বিশ্ববিদ্যালয়ের ওয়েবসাইটে নতুন ভর্তি বিজ্ঞপ্তি প্রকাশিত হয়েছে।',
        rule_note: 'শব্দের মধ্যে "জ্ঞ" (জ্ + ঞ) যুক্তবর্ণের প্রমিত উচ্চারণ "গ্‌গ" এবং সামান্য অনুনাসিক।',
        category_id: 1,
        is_featured: 1,
      },
      {
        word: 'কৃতজ্ঞতা',
        correct_spelling: 'কৃতজ্ঞতা',
        incorrect_spelling: 'কৃতগ্যতা / ক্রি্তজ্ঞতা',
        pronunciation_bn: 'ক্রিতোগ্‌গোঁতা',
        pronunciation_ipa: '/krit̪oɡɡõt̪a/',
        meaning: 'উপকারীর উপকার স্বীকার করার মহৎ গুণ।',
        example_sentence: 'শিক্ষকের প্রতি আন্তরিক কৃতজ্ঞতা প্রকাশ করছি।',
        rule_note: 'ঋ-কারের প্রমিত বাংলা উচ্চারণ "রি"-কারের মতো এবং "জ্ঞ" মধ্যস্থলে "গ্‌গোঁ" রূপে উচ্চারিত হয়।',
        category_id: 1,
        is_featured: 0,
      },
    ];

    const alphabetWords = require('./alphabet_words');
    for (const w of [...sampleWords, ...alphabetWords]) {
      db.run(
        `INSERT INTO words (
          word, correct_spelling, incorrect_spelling, pronunciation_bn,
          pronunciation_ipa, meaning, example_sentence, rule_note,
          category_id, audio_url, play_count, is_featured, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          w.word,
          w.correct_spelling,
          w.incorrect_spelling,
          w.pronunciation_bn,
          w.pronunciation_ipa,
          w.meaning,
          w.example_sentence,
          w.rule_note,
          w.category_id,
          '',
          0,
          w.is_featured,
          now,
          now,
        ]
      );
    }
  }

  // Seed classic Bangla recitations if empty
  const recCount = queryOne('SELECT COUNT(*) AS count FROM recitations');
  if (!recCount || recCount.count === 0) {
    const sampleRecitations = [
      {
        title: 'আবার আসিব ফিরে',
        poet: 'জীবনানন্দ দাশ',
        reciter: 'প্রমিত আবৃত্তি',
        poem_text:
          'আবার আসিব ফিরে ধানসিঁড়িটির তীরে— এই বাংলায়\nহয়তো মানুষ নয়— হয়তো বা শঙ্খচিল শালিখের বেশে,\nহয়তো ভোরের কাক হয়ে এই কার্তিকের নবান্নের দেশে\nকুয়াশার বুকে ভেসে একদিন আসিব এ কাঁঠাল-ছায়ায়;',
        pronunciation_notes:
          '• ধানসিঁড়িটির -> ধান্‌শিঁড়িটির্\n• শঙ্খচিল -> শঙ্‌খোচিল্\n• কার্তিকের -> কার্‌তিকে‌র্\n• নবান্নের -> নবান্‌নে‌র্',
        is_featured: 1,
      },
      {
        title: 'নির্ঝরের স্বপ্নভঙ্গ (অংশবিশেষ)',
        poet: 'রবীন্দ্রনাথ ঠাকুর',
        reciter: 'প্রমিত আবৃত্তি',
        poem_text:
          'আজি এ প্রভাতে রবির কর\nকেমনে পশিল প্রাণের পর,\nকেমনে পশিল গুহার আঁধারে প্রভাতপাখির গান!\nনা জানি কেন রে এত দিন পরে জাগিয়া উঠিল প্রাণ।',
        pronunciation_notes:
          '• নির্ঝরের -> নির্‌ঝোরে‌র্\n• স্বপ্নভঙ্গ -> শপ্‌নো‌ভঙ্‌গো\n• প্রভাতে -> প্রোভাতে\n• আঁধারে -> আঁধারে (সানুনাসিক)',
        is_featured: 0,
      },
      {
        title: 'কবর (অংশবিশেষ)',
        poet: 'জসীমউদ্‌দীন',
        reciter: 'প্রমিত আবৃত্তি',
        poem_text:
          'এইখানে তোর দাদির কবর ডালিম-গাছের তলে,\nতিরিশ বছর ভিজায়ে রেখেছি দুই নয়নের জলে।\nএতটুকু তারে ঘরে এনেছিনু সোনার মতন মুখ,\nপুতুলের বিয়ে ভেঙে গেল বলে কেঁদে ভাসাইত বুক।',
        pronunciation_notes:
          '• তিরিশ -> তিরিশ্\n• ভিজায়ে -> ভিজায়ে\n• এনেছিনু -> এনেছিনু\n• পুতুলের -> পুতুলে‌র্',
        is_featured: 0,
      },
    ];

    for (const r of sampleRecitations) {
      db.run(
        `INSERT INTO recitations (
          title, poet, reciter, poem_text, pronunciation_notes,
          audio_url, play_count, is_featured, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, '', 0, ?, ?, ?)`,
        [r.title, r.poet, r.reciter, r.poem_text, r.pronunciation_notes, r.is_featured, now, now]
      );
    }
  }

  deduplicateWordsTable();
  saveDb();
  return {
    queryAll,
    queryOne,
    runSql,
    getLastInsertId,
  };
}

module.exports = {
  initDatabase,
  queryAll,
  queryOne,
  runSql,
  getLastInsertId,
  normalizeBanglaText,
};
