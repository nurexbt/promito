const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  initDatabase,
  queryAll,
  queryOne,
  runSql,
  getLastInsertId,
  normalizeBanglaText,
} = require('./db');

function findDuplicateWord(wordText, excludeId = null) {
  const key = normalizeBanglaText(wordText);
  if (!key) return null;
  if (excludeId !== null && !Number.isNaN(Number(excludeId))) {
    return queryOne(
      'SELECT id, correct_spelling FROM words WHERE (correct_spelling = ? OR word = ?) AND id != ?',
      [key, key, Number(excludeId)]
    );
  }
  return queryOne(
    'SELECT id, correct_spelling FROM words WHERE correct_spelling = ? OR word = ?',
    [key, key]
  );
}

function getExistingWordSet() {
  const rows = queryAll('SELECT word, correct_spelling FROM words');
  const set = new Set();
  for (const r of rows) {
    const c = normalizeBanglaText(r.correct_spelling || r.word);
    if (c) set.add(c);
  }
  return set;
}

function cleanAndDeduplicateScanItems(rawItems) {
  const items = Array.isArray(rawItems) ? rawItems : [];
  const existingSet = getExistingWordSet();
  const byWord = new Map();
  const seenPronunciations = new Set();
  let duplicatesRemoved = 0;

  for (const raw of items) {
    const correct = normalizeBanglaText(raw?.correct_spelling || raw?.word || '');
    const incorrect = normalizeBanglaText(raw?.incorrect_spelling || '');
    const pronBn = normalizeBanglaText(raw?.pronunciation_bn || '');
    const pronIpa = normalizeBanglaText(raw?.pronunciation_ipa || '');
    const meaning = normalizeBanglaText(raw?.meaning || '');
    const example = normalizeBanglaText(raw?.example_sentence || '');
    const ruleNote = normalizeBanglaText(raw?.rule_note || '');

    if (!correct) continue;

    // If Gemini mistakenly extracted a pronunciation-column string as a standalone word
    // (where correct === pronBn or it matches a pronunciation already captured for another word)
    if (seenPronunciations.has(correct) && (correct === pronBn || !pronBn || correct.includes('্\u200C'))) {
      duplicatesRemoved++;
      continue;
    }

    if (pronBn && pronBn !== correct) {
      seenPronunciations.add(pronBn);
    }

    if (byWord.has(correct)) {
      duplicatesRemoved++;
      const prev = byWord.get(correct);
      if (!prev.incorrect_spelling && incorrect && incorrect !== correct) {
        prev.incorrect_spelling = incorrect;
      }
      if ((!prev.pronunciation_bn || prev.pronunciation_bn === correct) && pronBn) {
        prev.pronunciation_bn = pronBn;
      }
      if (!prev.pronunciation_ipa && pronIpa) prev.pronunciation_ipa = pronIpa;
      if (!prev.meaning && meaning) prev.meaning = meaning;
      continue;
    }

    byWord.set(correct, {
      correct_spelling: correct,
      incorrect_spelling: incorrect === correct ? '' : incorrect,
      pronunciation_bn: pronBn,
      pronunciation_ipa: pronIpa,
      meaning,
      example_sentence: example,
      rule_note: ruleNote,
      box_2d: Array.isArray(raw?.box_2d) ? raw.box_2d : null,
      already_exists: existingSet.has(correct),
    });
  }

  return {
    items: Array.from(byWord.values()),
    duplicatesRemoved,
  };
}

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'bangla-uccaron-admin-secret-2026';

const UPLOADS_DIR = path.join(__dirname, 'uploads', 'audio');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ADMIN_WEB_DIR = path.join(__dirname, '..', 'admin_web');
const PUBLIC_WEB_DIR = path.join(__dirname, '..', 'public_web');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.webm';
    const safeExt = ['.mp3', '.wav', '.m4a', '.ogg', '.webm', '.aac'].includes(ext)
      ? ext
      : '.webm';
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    cb(null, `pronunciation-${unique}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 30 * 1024 * 1024 }, // 30 MB max
  fileFilter: (req, file, cb) => {
    if (
      file.mimetype.startsWith('audio/') ||
      file.mimetype === 'video/webm' ||
      file.mimetype === 'application/octet-stream'
    ) {
      cb(null, true);
    } else {
      cb(new Error('শুধুমাত্র অডিও ফাইল আপলোড করা যাবে।'));
    }
  },
});

const aiUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB max for images/PDF
  fileFilter: (req, file, cb) => {
    const ok =
      file.mimetype.startsWith('image/') ||
      file.mimetype === 'application/pdf';
    if (ok) {
      cb(null, true);
    } else {
      cb(new Error('শুধুমাত্র ইমেজ (JPG/PNG/WebP) বা PDF ফাইল আপলোড করা যাবে।'));
    }
  },
});

function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'অনুমোদন প্রয়োজন (Unauthorized)' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.admin = payload;
    next();
  } catch {
    return res.status(401).json({ error: 'সেশন মেয়াদোত্তীর্ণ হয়েছে, পুনরায় লগইন করুন।' });
  }
}

function removeAudioFileIfLocal(audioUrl) {
  if (!audioUrl || !audioUrl.startsWith('/uploads/audio/')) return;
  const filename = path.basename(audioUrl);
  const fullPath = path.join(UPLOADS_DIR, filename);
  if (fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup error
    }
  }
}

function safeParseScanJson(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Recover complete objects from truncated JSON arrays
    const items = [];
    const missed = [];

    const extractObjects = (sectionText) => {
      const objs = [];
      let depth = 0;
      let start = -1;
      let inStr = false;
      let esc = false;
      for (let i = 0; i < sectionText.length; i++) {
        const ch = sectionText[i];
        if (inStr) {
          if (esc) {
            esc = false;
          } else if (ch === '\\') {
            esc = true;
          } else if (ch === '"') {
            inStr = false;
          }
          continue;
        }
        if (ch === '"') {
          inStr = true;
        } else if (ch === '{') {
          if (depth === 0) start = i;
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0 && start !== -1) {
            try {
              objs.push(JSON.parse(sectionText.slice(start, i + 1)));
            } catch {
              // skip malformed object
            }
            start = -1;
          }
        }
      }
      return objs;
    };

    const itemsIdx = cleaned.indexOf('"items"');
    const missedIdx = cleaned.indexOf('"missed"');
    if (itemsIdx !== -1) {
      const itemsSlice =
        missedIdx !== -1 && missedIdx > itemsIdx
          ? cleaned.slice(itemsIdx, missedIdx)
          : cleaned.slice(itemsIdx);
      items.push(...extractObjects(itemsSlice));
    }
    if (missedIdx !== -1) {
      missed.push(...extractObjects(cleaned.slice(missedIdx)));
    }
    return { items, missed };
  }
}

async function startServer() {
  await initDatabase();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  // Serve uploaded audio files
  app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

  // Direct Android APK Download
  app.get('/download/app', (req, res) => {
    const apkPath = path.join(__dirname, 'uploads', 'Promito.apk');
    if (fs.existsSync(apkPath)) {
      return res.download(apkPath, 'Promito.apk');
    }
    res.status(404).send('APK file not found on server.');
  });

  // Serve Admin Portal at /admin/
  app.use('/admin', (req, res, next) => {
    if (req.originalUrl === '/admin') return res.redirect('/admin/');
    next();
  });
  if (fs.existsSync(ADMIN_WEB_DIR)) {
    app.use('/admin', express.static(ADMIN_WEB_DIR));
  }

  // Serve Public Customer Web App at /
  if (fs.existsSync(PUBLIC_WEB_DIR)) {
    app.use(express.static(PUBLIC_WEB_DIR));
  }

  // ==================== PUBLIC API (For Customer App) ====================

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'bangla-uccaron-api', timestamp: new Date().toISOString() });
  });

  app.get('/api/stats', (req, res) => {
    const wordsCount = queryOne('SELECT COUNT(*) AS count FROM words')?.count || 0;
    const categoriesCount = queryOne('SELECT COUNT(*) AS count FROM categories')?.count || 0;
    const totalPlays = queryOne('SELECT COALESCE(SUM(play_count), 0) AS total FROM words')?.total || 0;
    const withAudioCount =
      queryOne("SELECT COUNT(*) AS count FROM words WHERE audio_url != ''")?.count || 0;
    const recitationsCount =
      queryOne('SELECT COUNT(*) AS count FROM recitations')?.count || 0;
    res.json({
      wordsCount,
      categoriesCount,
      totalPlays,
      withAudioCount,
      recitationsCount,
    });
  });

  app.get('/api/categories', (req, res) => {
    const rows = queryAll(`
      SELECT c.*, COUNT(w.id) AS word_count
      FROM categories c
      LEFT JOIN words w ON w.category_id = c.id
      GROUP BY c.id
      ORDER BY c.id ASC
    `);
    res.json(rows);
  });

  app.get('/api/words', (req, res) => {
    const { search = '', category_id = '', featured = '' } = req.query;
    const conditions = [];
    const params = [];

    if (search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(w.word LIKE ? OR w.correct_spelling LIKE ? OR w.incorrect_spelling LIKE ? OR w.pronunciation_bn LIKE ? OR w.meaning LIKE ?)'
      );
      params.push(q, q, q, q, q);
    }

    if (category_id && !Number.isNaN(Number(category_id))) {
      conditions.push('w.category_id = ?');
      params.push(Number(category_id));
    }

    if (featured === '1' || featured === 'true') {
      conditions.push('w.is_featured = 1');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = queryAll(
      `
      SELECT w.*, c.name_bn AS category_name, c.color AS category_color
      FROM words w
      LEFT JOIN categories c ON c.id = w.category_id
      ${whereClause}
      ORDER BY w.is_featured DESC, w.id DESC
    `,
      params
    );

    res.json(rows);
  });

  app.get('/api/words/:id', (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid word ID' });
    }
    const row = queryOne(
      `
      SELECT w.*, c.name_bn AS category_name, c.color AS category_color
      FROM words w
      LEFT JOIN categories c ON c.id = w.category_id
      WHERE w.id = ?
    `,
      [id]
    );
    if (!row) {
      return res.status(404).json({ error: 'শব্দটি পাওয়া যায়নি' });
    }
    res.json(row);
  });

  app.post('/api/words/:id/play', (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid word ID' });
    }
    const existing = queryOne('SELECT id, play_count FROM words WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'শব্দটি পাওয়া যায়নি' });
    }
    runSql('UPDATE words SET play_count = play_count + 1 WHERE id = ?', [id]);
    res.json({ id, play_count: (existing.play_count || 0) + 1 });
  });

  // ==================== ADMIN-ONLY AUTH & MANAGEMENT API ====================

  app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'ইউজারনেম এবং পাসওয়ার্ড দিন।' });
    }
    const admin = queryOne('SELECT * FROM admins WHERE username = ?', [username.trim()]);
    if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
      return res.status(401).json({ error: 'ভুল ইউজারনেম বা পাসওয়ার্ড।' });
    }
    const token = jwt.sign(
      { id: admin.id, username: admin.username, display_name: admin.display_name },
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({
      token,
      admin: {
        id: admin.id,
        username: admin.username,
        display_name: admin.display_name,
      },
    });
  });

  app.get('/api/admin/me', requireAdmin, (req, res) => {
    res.json({ admin: req.admin });
  });

  app.post('/api/admin/change-password', requireAdmin, (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
    }
    const admin = queryOne('SELECT * FROM admins WHERE id = ?', [req.admin.id]);
    if (!admin || !bcrypt.compareSync(currentPassword, admin.password_hash)) {
      return res.status(401).json({ error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' });
    }
    const newHash = bcrypt.hashSync(newPassword, 10);
    runSql('UPDATE admins SET password_hash = ? WHERE id = ?', [newHash, admin.id]);
    res.json({ ok: true, message: 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।' });
  });

  app.post('/api/admin/words', requireAdmin, upload.single('audio'), (req, res) => {
    try {
      const {
        word = '',
        correct_spelling = '',
        incorrect_spelling = '',
        pronunciation_bn = '',
        pronunciation_ipa = '',
        meaning = '',
        example_sentence = '',
        rule_note = '',
        category_id = '',
        is_featured = '0',
      } = req.body || {};

      const cleanWord = normalizeBanglaText(word || correct_spelling);
      const cleanCorrect = normalizeBanglaText(correct_spelling || cleanWord);
      const cleanPronBn = normalizeBanglaText(pronunciation_bn);

      if (!cleanWord || !cleanPronBn) {
        if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
        return res.status(400).json({
          error: 'মূল শব্দ এবং প্রমিত উচ্চারণ (বাংলায়) অবশ্যই দিতে হবে।',
        });
      }

      if (findDuplicateWord(cleanCorrect)) {
        if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
        return res.status(409).json({
          error: `"${cleanCorrect}" শব্দটি ইতিমধ্যে ডাটাবেজে রয়েছে (ডুপ্লিকেট এন্ট্রি অনুমোদিত নয়)।`,
        });
      }

      const audioUrl = req.file ? `/uploads/audio/${req.file.filename}` : '';
      const catId = category_id && !Number.isNaN(Number(category_id)) ? Number(category_id) : null;
      const featuredInt = is_featured === '1' || is_featured === 'true' || is_featured === true ? 1 : 0;
      const now = new Date().toISOString();

      runSql(
        `INSERT INTO words (
          word, correct_spelling, incorrect_spelling, pronunciation_bn,
          pronunciation_ipa, meaning, example_sentence, rule_note,
          category_id, audio_url, play_count, is_featured, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [
          cleanWord,
          cleanCorrect,
          incorrect_spelling.trim(),
          cleanPronBn,
          pronunciation_ipa.trim(),
          meaning.trim(),
          example_sentence.trim(),
          rule_note.trim(),
          catId,
          audioUrl,
          featuredInt,
          now,
          now,
        ]
      );

      const id = getLastInsertId();
      const created = queryOne(
        `SELECT w.*, c.name_bn AS category_name, c.color AS category_color
         FROM words w LEFT JOIN categories c ON c.id = w.category_id WHERE w.id = ?`,
        [id]
      );
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({ error: err.message || 'শব্দ যোগ করতে সমস্যা হয়েছে।' });
    }
  });

  app.put('/api/admin/words/:id', requireAdmin, upload.single('audio'), (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid word ID' });
    }
    const existing = queryOne('SELECT * FROM words WHERE id = ?', [id]);
    if (!existing) {
      if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
      return res.status(404).json({ error: 'শব্দটি পাওয়া যায়নি' });
    }

    const {
      word = existing.word,
      correct_spelling = existing.correct_spelling,
      incorrect_spelling = existing.incorrect_spelling,
      pronunciation_bn = existing.pronunciation_bn,
      pronunciation_ipa = existing.pronunciation_ipa,
      meaning = existing.meaning,
      example_sentence = existing.example_sentence,
      rule_note = existing.rule_note,
      category_id = existing.category_id,
      is_featured = existing.is_featured,
      remove_audio = '0',
    } = req.body || {};

    const cleanWord = normalizeBanglaText(word || correct_spelling);
    const cleanCorrect = normalizeBanglaText(correct_spelling || cleanWord);
    const cleanPronBn = normalizeBanglaText(pronunciation_bn);
    if (!cleanWord || !cleanPronBn) {
      if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
      return res.status(400).json({
        error: 'মূল শব্দ এবং প্রমিত উচ্চারণ (বাংলায়) অবশ্যই দিতে হবে।',
      });
    }
    if (findDuplicateWord(cleanCorrect, id)) {
      if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
      return res.status(409).json({
        error: `"${cleanCorrect}" শব্দটি ইতিমধ্যে ডাটাবেজে রয়েছে (ডুপ্লিকেট এন্ট্রি অনুমোদিত নয়)।`,
      });
    }

    let audioUrl = existing.audio_url;
    if (req.file) {
      removeAudioFileIfLocal(existing.audio_url);
      audioUrl = `/uploads/audio/${req.file.filename}`;
    } else if (remove_audio === '1' || remove_audio === 'true') {
      removeAudioFileIfLocal(existing.audio_url);
      audioUrl = '';
    }

    const catId = category_id && !Number.isNaN(Number(category_id)) ? Number(category_id) : null;
    const featuredInt =
      is_featured === '1' || is_featured === 'true' || is_featured === 1 || is_featured === true
        ? 1
        : 0;
    const now = new Date().toISOString();

    runSql(
      `UPDATE words SET
        word = ?, correct_spelling = ?, incorrect_spelling = ?,
        pronunciation_bn = ?, pronunciation_ipa = ?, meaning = ?,
        example_sentence = ?, rule_note = ?, category_id = ?,
        audio_url = ?, is_featured = ?, updated_at = ?
      WHERE id = ?`,
      [
        word.trim(),
        correct_spelling.trim(),
        incorrect_spelling.trim(),
        pronunciation_bn.trim(),
        pronunciation_ipa.trim(),
        meaning.trim(),
        example_sentence.trim(),
        rule_note.trim(),
        catId,
        audioUrl,
        featuredInt,
        now,
        id,
      ]
    );

    const updated = queryOne(
      `SELECT w.*, c.name_bn AS category_name, c.color AS category_color
       FROM words w LEFT JOIN categories c ON c.id = w.category_id WHERE w.id = ?`,
      [id]
    );
    res.json(updated);
  });

  app.post('/api/admin/words/bulk-delete', requireAdmin, (req, res) => {
    const { ids = [] } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'মুছে ফেলার জন্য কোনো শব্দ নির্বাচন করা হয়নি।' });
    }
    let deleted = 0;
    for (const rawId of ids) {
      const id = Number(rawId);
      if (Number.isNaN(id)) continue;
      const existing = queryOne('SELECT id, audio_url FROM words WHERE id = ?', [id]);
      if (!existing) continue;
      removeAudioFileIfLocal(existing.audio_url);
      runSql('DELETE FROM words WHERE id = ?', [id]);
      deleted++;
    }
    res.json({ ok: true, deleted });
  });

  app.delete('/api/admin/words/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid word ID' });
    }
    const existing = queryOne('SELECT * FROM words WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'শব্দটি পাওয়া যায়নি' });
    }
    removeAudioFileIfLocal(existing.audio_url);
    runSql('DELETE FROM words WHERE id = ?', [id]);
    res.json({ ok: true, id });
  });

  app.post('/api/admin/categories', requireAdmin, (req, res) => {
    const { name_bn, color = '#0F766E', icon = 'book' } = req.body || {};
    if (!name_bn || !name_bn.trim()) {
      return res.status(400).json({ error: 'ক্যাটাগরির নাম দিন।' });
    }
    const slug = `cat-${Date.now()}`;
    runSql('INSERT INTO categories (name_bn, slug, icon, color) VALUES (?, ?, ?, ?)', [
      name_bn.trim(),
      slug,
      icon,
      color,
    ]);
    const id = getLastInsertId();
    res.status(201).json(queryOne('SELECT * FROM categories WHERE id = ?', [id]));
  });

  app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid category ID' });
    }
    runSql('UPDATE words SET category_id = NULL WHERE category_id = ?', [id]);
    runSql('DELETE FROM categories WHERE id = ?', [id]);
    res.json({ ok: true, id });
  });

  // ==================== AI SCANNER (IMAGE / PDF -> WORDS) ====================

  app.get('/api/admin/ai-settings', requireAdmin, (req, res) => {
    const row = queryOne("SELECT value FROM settings WHERE key = 'gemini_api_key'");
    const rawKey = (row?.value || process.env.GEMINI_API_KEY || '').trim();
    const masked =
      rawKey.length > 8
        ? `${rawKey.slice(0, 6)}...${rawKey.slice(-4)}`
        : rawKey
          ? '****'
          : '';
    res.json({ hasKey: Boolean(rawKey), maskedKey: masked });
  });

  app.post('/api/admin/ai-settings', requireAdmin, (req, res) => {
    const { apiKey = '' } = req.body || {};
    const clean = apiKey.trim();
    if (!clean) {
      return res.status(400).json({ error: 'Gemini API Key দিন।' });
    }
    const existing = queryOne("SELECT key FROM settings WHERE key = 'gemini_api_key'");
    if (existing) {
      runSql("UPDATE settings SET value = ? WHERE key = 'gemini_api_key'", [clean]);
    } else {
      runSql("INSERT INTO settings (key, value) VALUES ('gemini_api_key', ?)", [clean]);
    }
    res.json({ ok: true, message: 'Gemini API Key সংরক্ষণ করা হয়েছে।' });
  });

  app.post('/api/admin/ai-scan', requireAdmin, aiUpload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'অনুগ্রহ করে একটি ইমেজ বা PDF ফাইল দিন।' });
      }
      const row = queryOne("SELECT value FROM settings WHERE key = 'gemini_api_key'");
      const apiKey = (row?.value || process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        return res.status(400).json({
          error: 'প্রথমে Gemini API Key সেট করুন (AI সেটিংস থেকে বিনামূল্যে যোগ করা যাবে)।',
        });
      }

      const base64Data = req.file.buffer.toString('base64');
      const mimeType = req.file.mimetype;
      const hint = (req.body?.hint || '').trim();

      const prompt = `আপনি একজন বাংলা ভাষাতত্ত্ববিদ ও প্রমিত বাংলা বানান-উচ্চারণ এবং OCR বিশেষজ্ঞ।
প্রদত্ত পৃষ্ঠাটি (বাম কলাম ও ডান কলাম—উপর থেকে নিচ পর্যন্ত) খুঁটিয়ে পড়ে দৃশ্যমান **প্রতিটি স্পষ্ট বাংলা শব্দ/ভুক্তি** বের করুন। একটি স্পষ্ট শব্দও বাদ দেবেন না।
- **গুরুত্বপূর্ণ নিয়ম (টেবিল/সারণি ফরম্যাট):** পৃষ্ঠাটি যদি টেবিল আকারে থাকে—যেমন:
  - ১ম কলাম: **শুদ্ধ বানান** (যেমন: "উত্তরকালীন", "উত্তরণ", "উত্তরপুরুষ")
  - ২য় কলাম: **ভুল বানান** (যেমন: "উত্তরকালিন", "উত্তরন", "উত্তরপুরুস")
  - ৩য় কলাম: **প্রমিত উচ্চারণ** (যেমন: "উত্‌তর্‌কালিন্‌", "উত্‌তরোন্‌", "উত্‌তর্‌পুরুশ্‌")
  তবে **প্রতিটি সারি (row) মিলে মাত্র একটি (১টি) item** তৈরি করবেন। কখনোই ২য় কলাম (ভুল বানান) বা ৩য় কলাম (প্রমিত উচ্চারণ)-এর শব্দকে আলাদা "correct_spelling" হিসেবে নেবেন না!
- প্রমিত উচ্চারণ কলামের শব্দে হসন্ত ("্‌") থাকে—এগুলো কেবল "pronunciation_bn"-এ বসবে, কখনোই "correct_spelling"-এ নয়।
- একই পৃষ্ঠায় কোনো শব্দকে দুইবার বা ডুপ্লিকেট করে "items"-এ দেবেন না। প্রতিটি অনন্য শুদ্ধ শব্দ একবারই থাকবে।
- যদি পৃষ্ঠায় কোনো শব্দ ও তার অর্থ/উচ্চারণ পাশাপাশি ছাপা থাকে (যেমন: "অগ্নিবৃষ্টি (আগুন বর্ষণ) ওগ্‌নিব্‌রিশ্‌টি"), তবে সেটিও একটিই item হিসেবে শুদ্ধ বানান, অর্থ ও প্রমিত উচ্চারণ অনুযায়ী নিন।
- যদি কোনো অংশ ঝাপসা বা অস্পষ্ট হয়, তবুও বাকি সব স্পষ্ট শব্দগুলো অবশ্যই "items"-এ দেবেন, এবং কেবল অস্পষ্ট অংশটি "missed"-এ দেবেন।
- প্রতিটি শব্দের জন্য "box_2d": [ymin, xmin, ymax, xmax] (0-1000 স্কেলে) দিন।
- দ্রুত ও সম্পূর্ণ আউটপুটের জন্য "example_sentence" ও "rule_note" খালি ("") রাখতে পারেন।
${hint ? `অতিরিক্ত নির্দেশনা: ${hint}` : ''}

অবশ্যই নিচের JSON ফরম্যাটে উত্তর দিন:
{
  "items": [
    {
      "correct_spelling": "শুদ্ধ বাংলা বানান",
      "incorrect_spelling": "",
      "pronunciation_bn": "বাংলায় প্রমিত উচ্চারণ",
      "pronunciation_ipa": "",
      "meaning": "সংক্ষিপ্ত বাংলা অর্থ",
      "example_sentence": "",
      "rule_note": "",
      "box_2d": [100, 120, 130, 300]
    }
  ],
  "missed": [
    {
      "label": "অস্পষ্ট অংশ",
      "reason": "কেন মিসিং হলো (যেমন: লেখা ঝাপসা বা কোণা কাটা পড়েছে)",
      "box_2d": [400, 200, 450, 350]
    }
  ]
}`;

      const modelsToTry = [
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash',
        'gemini-2.5-flash-lite',
      ];

      let geminiRes = null;
      let geminiJson = {};
      let lastErrorMsg = 'Gemini AI থেকে উত্তর পাওয়া যায়নি।';

      for (const modelName of modelsToTry) {
        geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    {
                      inline_data: {
                        mime_type: mimeType,
                        data: base64Data,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.15,
                maxOutputTokens: 65536,
              },
            }),
          }
        );

        geminiJson = await geminiRes.json().catch(() => ({}));
        if (geminiRes.ok) {
          break;
        }
        lastErrorMsg = geminiJson?.error?.message || lastErrorMsg;
        // Retry next model on temporary high demand (503/429) or unavailable model (404/400)
        if (![400, 404, 429, 503].includes(geminiRes.status)) {
          break;
        }
      }

      if (!geminiRes || !geminiRes.ok) {
        return res.status(502).json({ error: lastErrorMsg });
      }

      const textOut = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      const parsed = safeParseScanJson(textOut);

      const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
      const missed = Array.isArray(parsed.missed) ? parsed.missed : [];
      const { items, duplicatesRemoved } = cleanAndDeduplicateScanItems(rawItems);
      res.json({ items, missed, duplicates_removed: duplicatesRemoved });
    } catch (err) {
      res.status(500).json({ error: err.message || 'AI স্ক্যান করতে সমস্যা হয়েছে।' });
    }
  });

  app.post('/api/admin/words/bulk', requireAdmin, (req, res) => {
    const { items = [], category_id = null } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'সংরক্ষণের জন্য কোনো শব্দ নির্বাচন করা হয়নি।' });
    }
    const catId = category_id && !Number.isNaN(Number(category_id)) ? Number(category_id) : null;
    const now = new Date().toISOString();
    const existingSet = getExistingWordSet();
    let inserted = 0;
    let rejectedDuplicates = 0;
    let rejectedInvalid = 0;
    const rejectedWords = [];

    for (const item of items) {
      const correct = normalizeBanglaText(item.correct_spelling || item.word || '');
      const pronBn = normalizeBanglaText(item.pronunciation_bn || '');
      if (!correct || !pronBn) {
        rejectedInvalid++;
        continue;
      }

      if (existingSet.has(correct)) {
        rejectedDuplicates++;
        rejectedWords.push(correct);
        continue;
      }

      const incorrect = normalizeBanglaText(item.incorrect_spelling || '');
      runSql(
        `INSERT INTO words (
          word, correct_spelling, incorrect_spelling, pronunciation_bn,
          pronunciation_ipa, meaning, example_sentence, rule_note,
          category_id, audio_url, play_count, is_featured, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0, ?, ?)`,
        [
          correct,
          correct,
          incorrect === correct ? '' : incorrect,
          pronBn,
          normalizeBanglaText(item.pronunciation_ipa || ''),
          normalizeBanglaText(item.meaning || ''),
          normalizeBanglaText(item.example_sentence || ''),
          normalizeBanglaText(item.rule_note || ''),
          catId,
          now,
          now,
        ]
      );
      existingSet.add(correct);
      inserted++;
    }

    res.status(201).json({
      ok: true,
      inserted,
      rejected: rejectedDuplicates,
      skipped: rejectedDuplicates,
      rejected_invalid: rejectedInvalid,
      rejected_words: rejectedWords.slice(0, 50),
    });
  });

  // ==================== RECITATIONS (আবৃত্তি - PUBLIC & ADMIN) ====================

  app.get('/api/recitations', (req, res) => {
    const { search = '' } = req.query;
    const conditions = [];
    const params = [];
    if (search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push('(title LIKE ? OR poet LIKE ? OR reciter LIKE ? OR poem_text LIKE ?)');
      params.push(q, q, q, q);
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = queryAll(
      `SELECT * FROM recitations ${whereClause} ORDER BY is_featured DESC, id DESC`,
      params
    );
    res.json(rows);
  });

  app.get('/api/recitations/:id', (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });
    const row = queryOne('SELECT * FROM recitations WHERE id = ?', [id]);
    if (!row) return res.status(404).json({ error: 'কবিতাটি পাওয়া যায়নি' });
    res.json(row);
  });

  app.post('/api/recitations/:id/play', (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });
    const existing = queryOne('SELECT id, play_count FROM recitations WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'কবিতাটি পাওয়া যায়নি' });
    runSql('UPDATE recitations SET play_count = play_count + 1 WHERE id = ?', [id]);
    res.json({ id, play_count: (existing.play_count || 0) + 1 });
  });

  app.post('/api/admin/recitations', requireAdmin, upload.single('audio'), (req, res) => {
    try {
      const {
        title = '',
        poet = '',
        reciter = '',
        poem_text = '',
        pronunciation_notes = '',
        is_featured = '0',
      } = req.body || {};

      if (!title.trim() || !poem_text.trim()) {
        if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
        return res.status(400).json({ error: 'কবিতার নাম এবং কবিতার টেক্সট অবশ্যই দিতে হবে।' });
      }

      const audioUrl = req.file ? `/uploads/audio/${req.file.filename}` : '';
      const featuredInt = is_featured === '1' || is_featured === 'true' ? 1 : 0;
      const now = new Date().toISOString();

      runSql(
        `INSERT INTO recitations (
          title, poet, reciter, poem_text, pronunciation_notes,
          audio_url, play_count, is_featured, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [
          title.trim(),
          poet.trim(),
          reciter.trim(),
          poem_text.trim(),
          pronunciation_notes.trim(),
          audioUrl,
          featuredInt,
          now,
          now,
        ]
      );

      const id = getLastInsertId();
      res.status(201).json(queryOne('SELECT * FROM recitations WHERE id = ?', [id]));
    } catch (err) {
      res.status(500).json({ error: err.message || 'কবিতা যোগ করতে সমস্যা হয়েছে।' });
    }
  });

  app.put('/api/admin/recitations/:id', requireAdmin, upload.single('audio'), (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });
    const existing = queryOne('SELECT * FROM recitations WHERE id = ?', [id]);
    if (!existing) {
      if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
      return res.status(404).json({ error: 'কবিতাটি পাওয়া যায়নি' });
    }

    const {
      title = existing.title,
      poet = existing.poet,
      reciter = existing.reciter,
      poem_text = existing.poem_text,
      pronunciation_notes = existing.pronunciation_notes,
      is_featured = existing.is_featured,
      remove_audio = '0',
    } = req.body || {};

    const cleanWord = normalizeBanglaText(word || correct_spelling);
    const cleanCorrect = normalizeBanglaText(correct_spelling || cleanWord);
    const cleanPronBn = normalizeBanglaText(pronunciation_bn);
    if (!cleanWord || !cleanPronBn) {
      if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
      return res.status(400).json({
        error: 'মূল শব্দ এবং প্রমিত উচ্চারণ (বাংলায়) অবশ্যই দিতে হবে।',
      });
    }
    if (findDuplicateWord(cleanCorrect, id)) {
      if (req.file) removeAudioFileIfLocal(`/uploads/audio/${req.file.filename}`);
      return res.status(409).json({
        error: `"${cleanCorrect}" শব্দটি ইতিমধ্যে ডাটাবেজে রয়েছে (ডুপ্লিকেট এন্ট্রি অনুমোদিত নয়)।`,
      });
    }

    let audioUrl = existing.audio_url;
    if (req.file) {
      removeAudioFileIfLocal(existing.audio_url);
      audioUrl = `/uploads/audio/${req.file.filename}`;
    } else if (remove_audio === '1' || remove_audio === 'true') {
      removeAudioFileIfLocal(existing.audio_url);
      audioUrl = '';
    }

    const featuredInt =
      is_featured === '1' || is_featured === 'true' || is_featured === 1 || is_featured === true
        ? 1
        : 0;
    const now = new Date().toISOString();

    runSql(
      `UPDATE recitations SET
        title = ?, poet = ?, reciter = ?, poem_text = ?,
        pronunciation_notes = ?, audio_url = ?, is_featured = ?, updated_at = ?
      WHERE id = ?`,
      [
        title.trim(),
        poet.trim(),
        reciter.trim(),
        poem_text.trim(),
        pronunciation_notes.trim(),
        audioUrl,
        featuredInt,
        now,
        id,
      ]
    );

    res.json(queryOne('SELECT * FROM recitations WHERE id = ?', [id]));
  });

  app.delete('/api/admin/recitations/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });
    const existing = queryOne('SELECT * FROM recitations WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'কবিতাটি পাওয়া যায়নি' });
    removeAudioFileIfLocal(existing.audio_url);
    runSql('DELETE FROM recitations WHERE id = ?', [id]);
    res.json({ ok: true, id });
  });

  // ==================== VOICE STUDIO & CLONING (১ মিনিটের কণ্ঠস্বর) ====================

  const getSetting = (key) => queryOne('SELECT value FROM settings WHERE key = ?', [key])?.value || '';
  const setSetting = (key, value) => {
    const existing = queryOne('SELECT key FROM settings WHERE key = ?', [key]);
    if (existing) {
      runSql('UPDATE settings SET value = ? WHERE key = ?', [String(value || ''), key]);
    } else {
      runSql('INSERT INTO settings (key, value) VALUES (?, ?)', [key, String(value || '')]);
    }
  };

  app.get('/api/admin/voice-studio', requireAdmin, (req, res) => {
    const sampleUrl = getSetting('admin_voice_sample_url');
    const apiKey = getSetting('elevenlabs_api_key').trim();
    const clonedVoiceId = getSetting('elevenlabs_voice_id').trim();
    const clonedVoiceName = getSetting('elevenlabs_voice_name').trim();
    const maskedKey =
      apiKey.length > 8 ? `${apiKey.slice(0, 6)}...${apiKey.slice(-4)}` : apiKey ? '****' : '';

    res.json({
      sampleUrl,
      hasElevenLabsKey: Boolean(apiKey),
      maskedKey,
      clonedVoiceId,
      clonedVoiceName,
    });
  });

  async function cloneSampleWithElevenLabs(apiKey, filename, mimetype) {
    const filePath = path.join(UPLOADS_DIR, filename);
    if (!fs.existsSync(filePath)) return { voiceId: '', error: 'নমুনা ফাইল পাওয়া যায়নি' };
    const fileBuffer = fs.readFileSync(filePath);
    const form = new FormData();
    form.append('name', 'Promito Admin Voice');
    form.append('description', 'Bangla pronunciation voice cloned from 1-minute sample');
    form.append('files', new Blob([fileBuffer], { type: mimetype || 'audio/webm' }), filename);

    const elRes = await fetch('https://api.elevenlabs.io/v1/voices/add', {
      method: 'POST',
      headers: { 'xi-api-key': apiKey },
      body: form,
    });
    const elJson = await elRes.json().catch(() => ({}));
    if (elRes.ok && elJson.voice_id) {
      setSetting('elevenlabs_voice_id', elJson.voice_id);
      setSetting('elevenlabs_voice_name', 'Promito Admin Voice');
      return { voiceId: elJson.voice_id, error: '' };
    }
    return {
      voiceId: '',
      error: elJson?.detail?.message || elJson?.detail || 'ElevenLabs API ত্রুটি',
    };
  }

  app.post('/api/admin/voice-studio/settings', requireAdmin, async (req, res) => {
    const { apiKey = '' } = req.body || {};
    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      return res.status(400).json({ error: 'ElevenLabs API Key দিন।' });
    }
    setSetting('elevenlabs_api_key', cleanKey);

    let msg = 'ElevenLabs API Key সংরক্ষণ করা হয়েছে।';
    const existingSample = getSetting('admin_voice_sample_url');
    if (existingSample) {
      try {
        const result = await cloneSampleWithElevenLabs(cleanKey, path.basename(existingSample), 'audio/webm');
        if (result.voiceId) {
          msg = 'API Key সেভ হয়েছে এবং আপনার পূর্বের রেকর্ডকৃত কণ্ঠস্বর সফলভাবে ক্লোন হয়েছে!';
        } else {
          msg = `API Key সেভ হয়েছে, তবে ক্লোনিংয়ে সমস্যা: ${result.error}`;
        }
      } catch (e) {
        msg = `API Key সেভ হয়েছে, তবে ক্লোনিংয়ে সমস্যা: ${e.message}`;
      }
    }
    res.json({ ok: true, message: msg });
  });

  app.post('/api/admin/voice-studio/sample', requireAdmin, upload.single('audio'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'অনুগ্রহ করে ১ মিনিটের কণ্ঠস্বর রেকর্ড বা আপলোড করুন।' });
      }
      const oldSample = getSetting('admin_voice_sample_url');
      if (oldSample) removeAudioFileIfLocal(oldSample);

      const sampleUrl = `/uploads/audio/${req.file.filename}`;
      setSetting('admin_voice_sample_url', sampleUrl);

      const apiKey = getSetting('elevenlabs_api_key').trim();
      let clonedVoiceId = '';
      let cloneMessage = 'আপনার কণ্ঠস্বর নমুনা সংরক্ষিত হয়েছে।';

      if (apiKey) {
        try {
          const filePath = path.join(UPLOADS_DIR, req.file.filename);
          const fileBuffer = fs.readFileSync(filePath);
          const form = new FormData();
          form.append('name', 'Promito Admin Voice');
          form.append('description', 'Bangla pronunciation voice cloned from 1-minute sample');
          form.append('files', new Blob([fileBuffer], { type: req.file.mimetype || 'audio/webm' }), req.file.filename);

          const elRes = await fetch('https://api.elevenlabs.io/v1/voices/add', {
            method: 'POST',
            headers: { 'xi-api-key': apiKey },
            body: form,
          });
          const elJson = await elRes.json().catch(() => ({}));
          if (elRes.ok && elJson.voice_id) {
            clonedVoiceId = elJson.voice_id;
            setSetting('elevenlabs_voice_id', clonedVoiceId);
            setSetting('elevenlabs_voice_name', 'Promito Admin Voice');
            cloneMessage = 'আপনার কণ্ঠস্বর সফলভাবে ক্লোন হয়েছে! এখন সব শব্দের অডিও তৈরি করতে পারবেন।';
          } else {
            cloneMessage = `নমুনা সংরক্ষিত হয়েছে, তবে ভয়েস ক্লোনিং API ত্রুটি: ${elJson?.detail?.message || elJson?.detail || 'যাচাই করুন'}`;
          }
        } catch (elErr) {
          cloneMessage = `নমুনা সংরক্ষিত হয়েছে, তবে ElevenLabs সংযোগে সমস্যা: ${elErr.message}`;
        }
      }

      res.json({ ok: true, sampleUrl, clonedVoiceId, message: cloneMessage });
    } catch (err) {
      res.status(500).json({ error: err.message || 'ভয়েস নমুনা সংরক্ষণে সমস্যা হয়েছে।' });
    }
  });

  app.post('/api/admin/voice-studio/generate-all', requireAdmin, async (req, res) => {
    try {
      const apiKey = getSetting('elevenlabs_api_key').trim();
      const voiceId = getSetting('elevenlabs_voice_id').trim();
      if (!apiKey || !voiceId) {
        return res.status(400).json({
          error: 'প্রথমে ElevenLabs API Key সেট করুন এবং ১ মিনিটের কণ্ঠস্বর নমুনা দিয়ে ভয়েস ক্লোন করুন।',
        });
      }

      const limit = Math.min(25, Math.max(1, Number(req.body?.limit || 15)));
      const pendingWords = queryAll(
        "SELECT id, correct_spelling, pronunciation_bn FROM words WHERE audio_url = '' OR audio_url IS NULL LIMIT ?",
        [limit]
      );

      if (pendingWords.length === 0) {
        return res.json({ ok: true, generated: 0, remaining: 0, message: 'সবগুলো শব্দের অডিও আগেই তৈরি করা আছে!' });
      }

      let generated = 0;
      for (const w of pendingWords) {
        const ttsRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            text: w.correct_spelling,
            model_id: 'eleven_multilingual_v2',
            voice_settings: { stability: 0.6, similarity_boost: 0.85 },
          }),
        });

        if (ttsRes.ok) {
          const arrBuf = await ttsRes.arrayBuffer();
          const filename = `cloned-${w.id}-${Date.now()}.mp3`;
          fs.writeFileSync(path.join(UPLOADS_DIR, filename), Buffer.from(arrBuf));
          runSql('UPDATE words SET audio_url = ?, updated_at = ? WHERE id = ?', [
            `/uploads/audio/${filename}`,
            new Date().toISOString(),
            w.id,
          ]);
          generated++;
        }
      }

      const remaining =
        queryOne("SELECT COUNT(*) AS count FROM words WHERE audio_url = '' OR audio_url IS NULL")?.count || 0;

      res.json({
        ok: true,
        generated,
        remaining,
        message: `${generated}টি শব্দের জন্য আপনার কণ্ঠে অডিও তৈরি হয়েছে! (বাকি: ${remaining}টি)`,
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'অডিও জেনারেট করতে সমস্যা হয়েছে।' });
    }
  });

  // Privacy Policy route
  app.get('/privacy', (req, res) => {
    const privacyPath = path.join(PUBLIC_WEB_DIR, 'privacy.html');
    if (fs.existsSync(privacyPath)) return res.sendFile(privacyPath);
    res.status(404).send('Not found');
  });

  // Fallback: /admin/* -> Admin Portal, everything else -> Public Customer Web App
  app.get('/admin/*', (req, res) => {
    const adminIndex = path.join(ADMIN_WEB_DIR, 'index.html');
    if (fs.existsSync(adminIndex)) {
      res.sendFile(adminIndex);
    } else {
      res.status(404).send('Admin Web Portal not found.');
    }
  });

  app.get('*', (req, res) => {
    const pubIndex = path.join(PUBLIC_WEB_DIR, 'index.html');
    if (fs.existsSync(pubIndex)) {
      res.sendFile(pubIndex);
    } else {
      res.status(404).send('Web Portal not found.');
    }
  });

  // JSON error handler for Multer / Express errors
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(err.status || 400).json({
      error: err.message || 'সার্ভারে অনুরোধ প্রক্রিয়াকরণে সমস্যা হয়েছে।',
    });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bangla Uccaron Server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
