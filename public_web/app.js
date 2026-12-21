const $ = (id) => document.getElementById(id);

const BANGLA_LETTERS = [
  'অ', 'আ', 'ই', 'ঈ', 'উ', 'ঊ', 'ঋ', 'এ', 'ঐ', 'ও', 'ঔ',
  'ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ', 'ছ', 'জ', 'ঝ', 'ঞ',
  'ট', 'ঠ', 'ড', 'ঢ', 'ণ', 'ত', 'থ', 'দ', 'ধ', 'ন',
  'প', 'ফ', 'ব', 'ভ', 'ম', 'য', 'র', 'ল', 'শ', 'ষ', 'স', 'হ',
  'ড়', 'ঢ়', 'য়',
];
const BANGLA_ORDER = 'অআইঈউঊঋএঐওঔকখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহড়ঢ়য়ৎংঃঁ';

let allCategories = [];
let allWords = [];
let allRecitations = [];
let selectedLetter = null;
let selectedCategoryId = null;
let searchQuery = '';
let showAllWords = false;
let bookmarkedIds = new Set(JSON.parse(localStorage.getItem('promito_bookmarks') || '[]'));
let activeAudio = null;

function toBanglaDigits(n) {
  const map = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(n ?? 0).replace(/\d/g, (d) => map[d]);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function compareBangla(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const ia = BANGLA_ORDER.indexOf(a[i]);
    const ib = BANGLA_ORDER.indexOf(b[i]);
    if (ia !== -1 && ib !== -1) {
      if (ia !== ib) return ia - ib;
    } else if (a[i] !== b[i]) {
      return a[i].localeCompare(b[i], 'bn');
    }
  }
  return a.length - b.length;
}

function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(window.__pubToast);
  window.__pubToast = setTimeout(() => t.classList.add('hidden'), 2600);
}

// ==================== THEME & MOBILE NAV ====================
function applyTheme(isDark) {
  document.body.classList.toggle('dark', isDark);
  $('themeIcon').textContent = isDark ? '🌙' : '☀️';
  $('themeLabel').textContent = isDark ? 'রাত' : 'দিন';
  localStorage.setItem('promito_dark', isDark ? '1' : '0');
}

applyTheme(localStorage.getItem('promito_dark') === '1');
$('themeToggleBtn').addEventListener('click', () => {
  applyTheme(!document.body.classList.contains('dark'));
});

$('mobileMenuBtn').addEventListener('click', () => {
  $('navLinks').classList.toggle('open');
});

document.querySelectorAll('.nav-link').forEach((link) => {
  link.addEventListener('click', () => {
    $('navLinks').classList.remove('open');
    document.querySelectorAll('.nav-link').forEach((l) => l.classList.remove('active'));
    link.classList.add('active');
  });
});

// ==================== AUDIO PLAYBACK ====================
function stopAllAudio() {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

window.playWord = (id, slow = false) => {
  const w = allWords.find((x) => x.id === id);
  if (!w) return;
  stopAllAudio();
  fetch(`/api/words/${id}/play`, { method: 'POST' }).catch(() => {});

  if (w.audio_url) {
    activeAudio = new Audio(w.audio_url);
    activeAudio.playbackRate = slow ? 0.75 : 1.0;
    activeAudio.play().catch(() => speakBangla(w.correct_spelling, slow));
  } else {
    speakBangla(w.correct_spelling, slow);
  }
};

window.playRecitation = (id, slow = false) => {
  const r = allRecitations.find((x) => x.id === id);
  if (!r) return;
  stopAllAudio();
  fetch(`/api/recitations/${id}/play`, { method: 'POST' }).catch(() => {});

  if (r.audio_url) {
    activeAudio = new Audio(r.audio_url);
    activeAudio.playbackRate = slow ? 0.78 : 1.0;
    activeAudio.play().catch(() => speakBangla(`${r.title}। ${r.poem_text}`, slow));
  } else {
    speakBangla(`${r.title}। ${r.poem_text}`, slow);
  }
};

function speakBangla(text, slow = false) {
  if (!('speechSynthesis' in window)) {
    showToast('এই ব্রাউজারে ভয়েস সাপোর্ট নেই');
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'bn-BD';
  utter.rate = slow ? 0.65 : 0.9;
  window.speechSynthesis.speak(utter);
}

// ==================== LOAD & RENDER ====================
async function initData() {
  try {
    const [cats, words, recs] = await Promise.all([
      fetch('/api/categories').then((r) => r.json()),
      fetch('/api/words').then((r) => r.json()),
      fetch('/api/recitations').then((r) => r.json()),
    ]);
    allCategories = Array.isArray(cats) ? cats : [];
    allWords = (Array.isArray(words) ? words : []).sort((a, b) =>
      compareBangla(a.correct_spelling || '', b.correct_spelling || '')
    );
    allRecitations = Array.isArray(recs) ? recs : [];

    renderHero();
    renderAlphabetBar();
    renderCategoryBar();
    renderWordsList();
    renderRecitations();
    renderBookmarks();
  } catch {
    showToast('ডেটা লোড করতে সমস্যা হয়েছে');
  }
}

function renderHero() {
  $('statWords').textContent = `${toBanglaDigits(allWords.length)}+`;
  $('statPron').textContent = `${toBanglaDigits(allWords.length)}+`;
  $('statRecs').textContent = `${toBanglaDigits(allRecitations.length)}টি`;
  $('statCats').textContent = `${toBanglaDigits(allCategories.length)}টি`;
}

// Animated Real App Screenshot Carousel
(function initPhoneSlider() {
  const slides = document.querySelectorAll('#phoneSlider .phone-slide');
  const dots = document.querySelectorAll('#phoneDots .p-dot');
  if (!slides.length) return;

  let currentSlide = 0;
  function showSlide(idx) {
    currentSlide = idx;
    slides.forEach((s, i) => s.classList.toggle('active', i === idx));
    dots.forEach((d, i) => d.classList.toggle('active', i === idx));
  }

  dots.forEach((dot) => {
    dot.addEventListener('click', () => {
      showSlide(Number(dot.dataset.slide || 0));
    });
  });

  setInterval(() => {
    showSlide((currentSlide + 1) % slides.length);
  }, 3000);
})();

document.querySelectorAll('.mobile-flag-nav a[data-mnav]').forEach((a) => {
  a.addEventListener('click', () => {
    document.querySelectorAll('.mobile-flag-nav a[data-mnav]').forEach((x) => x.classList.remove('active'));
    a.classList.add('active');
  });
});

function renderAlphabetBar() {
  const bar = $('alphabetBar');
  let html = `<button type="button" class="alpha-chip all ${selectedLetter === null ? 'active' : ''}" onclick="selectLetter(null)">সব বর্ণ</button>`;
  BANGLA_LETTERS.forEach((ch) => {
    html += `<button type="button" class="alpha-chip ${selectedLetter === ch ? 'active' : ''}" onclick="selectLetter('${ch}')">${ch}</button>`;
  });
  bar.innerHTML = html;
}

window.selectLetter = (ch) => {
  selectedLetter = selectedLetter === ch ? null : ch;
  renderAlphabetBar();
  renderWordsList();
};

function renderCategoryBar() {
  const bar = $('categoryBar');
  let html = `<button type="button" class="cat-chip ${selectedCategoryId === null ? 'active' : ''}" onclick="selectCategory(null)">সব শব্দ</button>`;
  allCategories.forEach((c) => {
    html += `<button type="button" class="cat-chip ${selectedCategoryId === c.id ? 'active' : ''}" onclick="selectCategory(${c.id})">${escapeHtml(c.name_bn)}</button>`;
  });
  bar.innerHTML = html;
}

window.selectCategory = (id) => {
  selectedCategoryId = selectedCategoryId === id ? null : id;
  renderCategoryBar();
  renderWordsList();
};

function getFilteredWords() {
  let list = [...allWords];
  if (selectedCategoryId !== null) {
    list = list.filter((w) => w.category_id === selectedCategoryId);
  }
  if (selectedLetter) {
    const starts = list.filter((w) => (w.correct_spelling || '').startsWith(selectedLetter));
    list = starts.length > 0 ? starts : list.filter((w) => (w.correct_spelling || '').includes(selectedLetter));
  }
  if (searchQuery.trim()) {
    const q = searchQuery.trim().toLowerCase();
    list = list.filter(
      (w) =>
        (w.correct_spelling || '').toLowerCase().includes(q) ||
        (w.incorrect_spelling || '').toLowerCase().includes(q) ||
        (w.pronunciation_bn || '').toLowerCase().includes(q) ||
        (w.meaning || '').toLowerCase().includes(q)
    );
  }
  return list;
}

function buildWordCardHtml(w) {
  const isSaved = bookmarkedIds.has(w.id);
  return `
    <div class="word-card" onclick="openWordDetail(${w.id})">
      <div class="word-card-top">
        <div>
          <div>
            <span class="word-main">${escapeHtml(w.correct_spelling)}</span>
            ${w.incorrect_spelling ? `<span class="word-wrong">${escapeHtml(w.incorrect_spelling)}</span>` : ''}
          </div>
          <div class="pron-pill">${escapeHtml(w.pronunciation_bn)}</div>
          ${w.pronunciation_ipa ? `<span class="muted-sm" style="margin-left:6px">${escapeHtml(w.pronunciation_ipa)}</span>` : ''}
        </div>
        <div class="card-actions" onclick="event.stopPropagation()">
          <button type="button" class="icon-btn-soft" onclick="toggleBookmark(${w.id})" title="সংরক্ষণ">${isSaved ? '🔖' : '📑'}</button>
          ${w.audio_url ? `<button type="button" class="icon-btn-soft" onclick="playWord(${w.id})" title="শুনুন">🔊</button>` : ''}
        </div>
      </div>
      ${w.meaning ? `<div class="word-meaning">${escapeHtml(w.meaning)}</div>` : ''}
    </div>
  `;
}

function renderWordsList() {
  const list = getFilteredWords();
  const isFiltering = Boolean(searchQuery.trim()) || selectedLetter !== null || selectedCategoryId !== null;
  const displayList = !isFiltering && !showAllWords ? list.slice(0, 20) : list;

  $('wordResultCount').textContent = !isFiltering && !showAllWords && list.length > 20
    ? `প্রথম ${toBanglaDigits(20)}টি দেখানো হচ্ছে (মোট ${toBanglaDigits(list.length)}টি)`
    : `মোট ${toBanglaDigits(list.length)}টি শব্দ`;

  const el = $('wordsList');
  const wrap = $('showMoreWordsWrap');
  const btn = $('showAllWordsBtn');

  if (!list.length) {
    el.innerHTML = '<div class="word-card" style="grid-column:1/-1;text-align:center;color:var(--muted)">কোনো শব্দ পাওয়া যায়নি।</div>';
    if (wrap) wrap.classList.add('hidden');
    return;
  }

  el.innerHTML = displayList.map(buildWordCardHtml).join('');

  if (wrap && btn) {
    if (!isFiltering && list.length > 20) {
      wrap.classList.remove('hidden');
      btn.textContent = showAllWords
        ? 'কম শব্দ দেখুন (প্রথম ২০টি)'
        : `সব শব্দ দেখুন (${toBanglaDigits(list.length)}টি)`;
    } else {
      wrap.classList.add('hidden');
    }
  }
}

if ($('showAllWordsBtn')) {
  $('showAllWordsBtn').addEventListener('click', () => {
    showAllWords = !showAllWords;
    renderWordsList();
  });
}

function renderRecitations() {
  const el = $('recitationsList');
  if (!allRecitations.length) {
    el.innerHTML = '<div class="word-card" style="grid-column:1/-1;text-align:center;color:var(--muted)">এখনো কোনো কবিতা যুক্ত করা হয়নি।</div>';
    return;
  }
  el.innerHTML = allRecitations
    .map(
      (r) => `
      <div class="word-card" onclick="openRecitationDetail(${r.id})">
        <div class="word-card-top">
          <div>
            <div class="word-main" style="font-size:1.25rem">${escapeHtml(r.title)}</div>
            ${r.poet ? `<div style="font-size:0.86rem;color:#b45309;font-weight:600">কবি: ${escapeHtml(r.poet)}</div>` : ''}
          </div>
          ${r.audio_url ? `<button type="button" class="icon-btn-soft" style="color:#b45309" onclick="event.stopPropagation(); playRecitation(${r.id})" title="শুনুন">▶</button>` : ''}
        </div>
        <div class="word-meaning" style="white-space:pre-line">${escapeHtml((r.poem_text || '').split('\n').slice(0, 2).join('\n'))}</div>
      </div>
    `
    )
    .join('');
}

function renderBookmarks() {
  const saved = allWords.filter((w) => bookmarkedIds.has(w.id));
  $('bmCountBadge').textContent = toBanglaDigits(saved.length);
  const el = $('bookmarksList');
  if (!saved.length) {
    el.innerHTML = '<div class="word-card" style="grid-column:1/-1;text-align:center;color:var(--muted)">এখনো কোনো শব্দ সংরক্ষণ করা হয়নি। যেকোনো শব্দের 📑 আইকনে ক্লিক করে সংরক্ষণ করুন।</div>';
    return;
  }
  el.innerHTML = saved.map(buildWordCardHtml).join('');
}

window.toggleBookmark = (id) => {
  if (bookmarkedIds.has(id)) {
    bookmarkedIds.delete(id);
    showToast('সংরক্ষিত তালিকা থেকে সরানো হয়েছে');
  } else {
    bookmarkedIds.add(id);
    showToast('শব্দটি সংরক্ষণ করা হয়েছে!');
  }
  localStorage.setItem('promito_bookmarks', JSON.stringify([...bookmarkedIds]));
  renderWordsList();
  renderBookmarks();
};

// ==================== SEARCH SUGGESTIONS ====================
$('dictSearchInput').addEventListener('input', (e) => {
  searchQuery = e.target.value;
  $('dictClearBtn').classList.toggle('hidden', !searchQuery.trim());
  renderWordsList();

  const box = $('dictSuggestions');
  const q = searchQuery.trim().toLowerCase();
  if (!q) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const matches = allWords
    .filter(
      (w) =>
        (w.correct_spelling || '').toLowerCase().includes(q) ||
        (w.incorrect_spelling || '').toLowerCase().includes(q) ||
        (w.pronunciation_bn || '').toLowerCase().includes(q)
    )
    .slice(0, 6);

  if (!matches.length) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = matches
    .map(
      (w) => `
      <div class="suggestion-item" onclick="openWordDetail(${w.id}); $('dictSuggestions').classList.add('hidden');">
        <div>
          <strong>${escapeHtml(w.correct_spelling)}</strong>
          <div class="muted-sm">উচ্চারণ: ${escapeHtml(w.pronunciation_bn)}</div>
        </div>
        <span>→</span>
      </div>
    `
    )
    .join('');
});

$('dictClearBtn').addEventListener('click', () => {
  $('dictSearchInput').value = '';
  searchQuery = '';
  $('dictClearBtn').classList.add('hidden');
  $('dictSuggestions').classList.add('hidden');
  renderWordsList();
});

// ==================== DETAIL MODALS ====================
window.openWordDetail = (id) => {
  const w = allWords.find((x) => x.id === id);
  if (!w) return;
  $('detailBody').innerHTML = `
    <div class="detail-hero">
      ${w.category_name ? `<div class="spotlight-pill" style="background:rgba(255,255,255,0.2)">${escapeHtml(w.category_name)}</div>` : ''}
      <h2>${escapeHtml(w.correct_spelling)}</h2>
      ${w.incorrect_spelling ? `<div style="color:#fecdd3;text-decoration:line-through">প্রচলিত ভুল: ${escapeHtml(w.incorrect_spelling)}</div>` : ''}
      ${w.audio_url ? `
      <div class="detail-play-row">
        <button type="button" class="btn-white" onclick="playWord(${w.id}, false)">🔊 উচ্চারণ শুনুন</button>
        <button type="button" class="btn-ghost-white" onclick="playWord(${w.id}, true)">🐢 ধীরে শুনুন</button>
      </div>` : ''}
    </div>
    <div class="detail-box">
      <h5>প্রমিত উচ্চারণ</h5>
      <div style="font-size:1.35rem;font-weight:700;color:var(--bd-green)">${escapeHtml(w.pronunciation_bn)}</div>
      ${w.pronunciation_ipa ? `<div class="muted-sm">IPA: ${escapeHtml(w.pronunciation_ipa)}</div>` : ''}
    </div>
    ${w.meaning ? `<div class="detail-box"><h5>শব্দের অর্থ</h5><div>${escapeHtml(w.meaning)}</div></div>` : ''}
    ${w.example_sentence ? `<div class="detail-box"><h5>উদাহরণ বাক্য</h5><div style="font-style:italic">“${escapeHtml(w.example_sentence)}”</div></div>` : ''}
    ${w.rule_note ? `<div class="detail-box" style="background:#fef3c7;color:#78350f"><h5>বানান ও উচ্চারণ বিধি</h5><div>${escapeHtml(w.rule_note)}</div></div>` : ''}
  `;
  $('detailModal').classList.remove('hidden');
};

window.openRecitationDetail = (id) => {
  const r = allRecitations.find((x) => x.id === id);
  if (!r) return;
  $('detailBody').innerHTML = `
    <div class="detail-hero" style="background:linear-gradient(135deg,#7c2d12,#b45309)">
      <h2>${escapeHtml(r.title)}</h2>
      ${r.poet ? `<div style="color:#fef3c7">কবি: ${escapeHtml(r.poet)}</div>` : ''}
      ${r.reciter ? `<div style="font-size:0.84rem;opacity:0.85">আবৃত্তি: ${escapeHtml(r.reciter)}</div>` : ''}
      ${r.audio_url ? `
      <div class="detail-play-row">
        <button type="button" class="btn-white" style="color:#92400e" onclick="playRecitation(${r.id}, false)">▶ আবৃত্তি শুনুন</button>
        <button type="button" class="btn-ghost-white" onclick="playRecitation(${r.id}, true)">🐢 ধীরে</button>
        <button type="button" class="btn-ghost-white" onclick="stopAllAudio()">⏹ থামান</button>
      </div>` : ''}
    </div>
    <div class="detail-box" style="white-space:pre-line;font-family:'Noto Serif Bengali',serif;font-size:1.12rem;line-height:1.9">
      ${escapeHtml(r.poem_text)}
    </div>
    ${r.pronunciation_notes ? `<div class="detail-box" style="white-space:pre-line"><h5>কঠিন শব্দের প্রমিত উচ্চারণ</h5><div>${escapeHtml(r.pronunciation_notes)}</div></div>` : ''}
  `;
  $('detailModal').classList.remove('hidden');
};

function closeModal() {
  stopAllAudio();
  $('detailModal').classList.add('hidden');
}

$('detailCloseBtn').addEventListener('click', closeModal);
$('detailBackdrop').addEventListener('click', closeModal);

initData();
