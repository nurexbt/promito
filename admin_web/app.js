const API_BASE =
  window.location.protocol === 'file:' ||
  (window.location.port && window.location.port !== '3000')
    ? 'http://localhost:3000'
    : '';

let authToken = localStorage.getItem('admin_token') || '';
let categories = [];
let words = [];
let recordedBlob = null;
let removeExistingAudio = false;
let mediaRecorder = null;
let recordingChunks = [];
let recInterval = null;
let recSeconds = 0;

// Helpers
const $ = (id) => document.getElementById(id);

function toBanglaDigits(num) {
  const map = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num ?? 0).replace(/\d/g, (d) => map[d]);
}

function showToast(msg, isError = false) {
  const toast = $('toast');
  toast.textContent = msg;
  toast.className = `toast${isError ? ' error' : ''}`;
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3200);
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const res = await fetch(`${API_BASE}${url}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && authToken) {
      logout();
    }
    throw new Error(data.error || 'সার্ভার ত্রুটি হয়েছে');
  }
  return data;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==================== AUTH ====================
async function checkSession() {
  if (!authToken) {
    showLogin();
    return;
  }
  try {
    const { admin } = await apiFetch('/api/admin/me');
    $('adminDisplayName').textContent = admin.display_name || admin.username;
    showDashboard();
    await loadAllData();
  } catch {
    showLogin();
  }
}

function showLogin() {
  $('loginView').classList.remove('hidden');
  $('dashboardView').classList.add('hidden');
}

function showDashboard() {
  $('loginView').classList.add('hidden');
  $('dashboardView').classList.remove('hidden');
}

function logout() {
  authToken = '';
  localStorage.removeItem('admin_token');
  showLogin();
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginError').classList.add('hidden');
  const username = $('loginUsername').value.trim();
  const password = $('loginPassword').value;
  try {
    const res = await apiFetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    authToken = res.token;
    localStorage.setItem('admin_token', authToken);
    $('adminDisplayName').textContent = res.admin.display_name || res.admin.username;
    showDashboard();
    await loadAllData();
    showToast('অ্যাডমিন পোর্টালে স্বাগতম!');
  } catch (err) {
    $('loginError').textContent = err.message;
    $('loginError').classList.remove('hidden');
  }
});

$('logoutBtn').addEventListener('click', logout);

// ==================== NAVIGATION ====================
function switchTab(tabName) {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  $('tabWords').classList.toggle('active', tabName === 'words');
  $('tabAdd').classList.toggle('active', tabName === 'add');
  $('tabCategories').classList.toggle('active', tabName === 'categories');
  $('tabAiScan').classList.toggle('active', tabName === 'aiScan');
  $('tabRecitations').classList.toggle('active', tabName === 'recitations');
  $('tabVoiceStudio').classList.toggle('active', tabName === 'voiceStudio');

  const titles = {
    words: 'শব্দ ও প্রমিত উচ্চারণ তালিকা',
    add: $('editWordId').value ? 'শব্দ সম্পাদনা করুন' : 'নতুন শব্দ ও উচ্চারণ যোগ করুন',
    categories: 'ক্যাটাগরি ব্যবস্থাপনা',
    aiScan: 'AI স্মার্ট স্ক্যানার (ইমেজ ও PDF)',
    recitations: 'আবৃত্তি ও কবিতা ব্যবস্থাপনা',
    voiceStudio: 'কণ্ঠস্বর স্টুডিও (১ মিনিটের ভয়েস ক্লোনিং)',
  };
  $('pageTitle').textContent = titles[tabName] || '';
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

$('quickAddBtn').addEventListener('click', () => {
  resetWordForm();
  switchTab('add');
});

// ==================== LOAD DATA ====================
async function loadAllData() {
  await Promise.all([loadStats(), loadCategories(), loadWords(), loadAiSettings(), loadRecitations(), loadVoiceStudio()]);
}

async function loadStats() {
  const stats = await apiFetch('/api/stats');
  $('statWords').textContent = toBanglaDigits(stats.wordsCount);
  $('statAudio').textContent = toBanglaDigits(stats.withAudioCount);
  $('statCategories').textContent = toBanglaDigits(stats.categoriesCount);
  $('statPlays').textContent = toBanglaDigits(stats.totalPlays);
}

async function loadCategories() {
  categories = await apiFetch('/api/categories');

  const filterSelect = $('filterCategory');
  const formSelect = $('fCategory');
  const aiSelect = $('aiTargetCategory');
  filterSelect.innerHTML = '<option value="">সব ক্যাটাগরি</option>';
  formSelect.innerHTML = '<option value="">ক্যাটাগরি নির্বাচন করুন</option>';
  if (aiSelect) aiSelect.innerHTML = '<option value="">ক্যাটাগরি (ঐচ্ছিক)</option>';

  categories.forEach((cat) => {
    const opt1 = document.createElement('option');
    opt1.value = cat.id;
    opt1.textContent = `${cat.name_bn} (${toBanglaDigits(cat.word_count || 0)})`;
    filterSelect.appendChild(opt1);

    const opt2 = document.createElement('option');
    opt2.value = cat.id;
    opt2.textContent = cat.name_bn;
    formSelect.appendChild(opt2);

    if (aiSelect) {
      const opt3 = document.createElement('option');
      opt3.value = cat.id;
      opt3.textContent = cat.name_bn;
      aiSelect.appendChild(opt3);
    }
  });

  renderCategoriesTable();
}

async function loadWords() {
  const search = $('searchInput').value.trim();
  const catId = $('filterCategory').value;
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (catId) params.set('category_id', catId);

  words = await apiFetch(`/api/words?${params.toString()}`);
  renderWordsTable();
}

const BANGLA_LETTERS = [
  'অ', 'আ', 'ই', 'ঈ', 'উ', 'ঊ', 'ঋ', 'এ', 'ঐ', 'ও', 'ঔ',
  'ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ', 'ছ', 'জ', 'ঝ', 'ঞ',
  'ট', 'ঠ', 'ড', 'ঢ', 'ণ', 'ত', 'থ', 'দ', 'ধ', 'ন',
  'প', 'ফ', 'ব', 'ভ', 'ম', 'য', 'র', 'ল', 'শ', 'ষ', 'স', 'হ',
  'ড়', 'ঢ়', 'য়',
];

function initLetterFilter() {
  const sel = $('filterLetter');
  if (!sel) return;
  BANGLA_LETTERS.forEach((ch) => {
    const opt = document.createElement('option');
    opt.value = ch;
    opt.textContent = ch;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', renderWordsTable);
}

function compareBangla(a, b) {
  const order = 'অআইঈউঊঋএঐওঔকখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহড়ঢ়য়ৎংঃঁ';
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const ia = order.indexOf(a[i]);
    const ib = order.indexOf(b[i]);
    if (ia !== -1 && ib !== -1) {
      if (ia !== ib) return ia - ib;
    } else if (a[i] !== b[i]) {
      return a[i].localeCompare(b[i], 'bn');
    }
  }
  return a.length - b.length;
}

let selectedWordIds = new Set();

function getFilteredWordsList() {
  const selectedLetter = $('filterLetter') ? $('filterLetter').value : '';
  let list = [...words];
  if (selectedLetter) {
    const startsWith = list.filter((w) => (w.correct_spelling || '').startsWith(selectedLetter));
    list = startsWith.length > 0
      ? startsWith
      : list.filter((w) => (w.correct_spelling || '').includes(selectedLetter));
  }
  list.sort((a, b) => compareBangla(a.correct_spelling || '', b.correct_spelling || ''));
  return list;
}

function updateBulkDeleteWordsUi(visibleList) {
  const bulkBtn = $('bulkDeleteWordsBtn');
  const selectAllCb = $('selectAllWords');
  const existingIds = new Set(words.map((w) => w.id));
  for (const id of Array.from(selectedWordIds)) {
    if (!existingIds.has(id)) selectedWordIds.delete(id);
  }

  if (bulkBtn) {
    if (selectedWordIds.size > 0) {
      bulkBtn.classList.remove('hidden');
      bulkBtn.textContent = `নির্বাচিত মুছুন (${toBanglaDigits(selectedWordIds.size)})`;
    } else {
      bulkBtn.classList.add('hidden');
    }
  }

  if (selectAllCb) {
    if (!visibleList.length) {
      selectAllCb.checked = false;
      selectAllCb.indeterminate = false;
    } else {
      const checkedCount = visibleList.filter((w) => selectedWordIds.has(w.id)).length;
      selectAllCb.checked = checkedCount === visibleList.length;
      selectAllCb.indeterminate = checkedCount > 0 && checkedCount < visibleList.length;
    }
  }
}

window.toggleWordSelection = (id, checked) => {
  if (checked) {
    selectedWordIds.add(id);
  } else {
    selectedWordIds.delete(id);
  }
  updateBulkDeleteWordsUi(getFilteredWordsList());
};

function renderWordsTable() {
  const tbody = $('wordsTableBody');
  const list = getFilteredWordsList();
  updateBulkDeleteWordsUi(list);

  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">কোনো শব্দ পাওয়া যায়নি।</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((w) => {
      const catBadge = w.category_name
        ? `<span class="cat-pill"><span class="cat-dot" style="background:${escapeHtml(w.category_color || '#0F766E')}"></span>${escapeHtml(w.category_name)}</span>`
        : '<span style="color:#888">—</span>';

      const audioBtn = w.audio_url
        ? `<button class="btn-play-sm" onclick="playWordAudio('${escapeHtml(w.audio_url)}')">▶ শুনুন</button>`
        : `<span style="color:#9ca3af;font-size:0.82rem">অডিও নেই</span>`;

      const isChecked = selectedWordIds.has(w.id);

      return `
      <tr>
        <td><input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleWordSelection(${w.id}, this.checked)" /></td>
        <td>
          <div class="word-title">
            ${escapeHtml(w.correct_spelling)}
            ${w.is_featured ? '<span class="featured-star" title="নির্বাচিত শব্দ">★</span>' : ''}
          </div>
          ${w.meaning ? `<div style="font-size:0.82rem;color:#6b645c;max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(w.meaning)}</div>` : ''}
        </td>
        <td>${w.incorrect_spelling ? `<span class="wrong-spelling">${escapeHtml(w.incorrect_spelling)}</span>` : '—'}</td>
        <td>
          <div class="pron-bn">${escapeHtml(w.pronunciation_bn)}</div>
          ${w.pronunciation_ipa ? `<div class="pron-ipa">${escapeHtml(w.pronunciation_ipa)}</div>` : ''}
        </td>
        <td>${catBadge}</td>
        <td>${audioBtn}</td>
        <td>${toBanglaDigits(w.play_count || 0)}</td>
        <td class="text-right">
          <button class="btn btn-ghost btn-sm" onclick="editWord(${w.id})">সম্পাদনা</button>
          <button class="btn btn-danger-ghost btn-sm" onclick="deleteWord(${w.id}, '${escapeHtml(w.correct_spelling)}')">মুছুন</button>
        </td>
      </tr>
    `;
    })
    .join('');
}

function renderCategoriesTable() {
  const tbody = $('categoriesTableBody');
  if (!categories.length) {
    tbody.innerHTML = '<tr><td colspan="3" class="empty-cell">কোনো ক্যাটাগরি নেই।</td></tr>';
    return;
  }
  tbody.innerHTML = categories
    .map(
      (c) => `
      <tr>
        <td>
          <span class="cat-pill">
            <span class="cat-dot" style="background:${escapeHtml(c.color || '#0F766E')}"></span>
            ${escapeHtml(c.name_bn)}
          </span>
        </td>
        <td>${toBanglaDigits(c.word_count || 0)} টি শব্দ</td>
        <td class="text-right">
          <button class="btn btn-danger-ghost btn-sm" onclick="deleteCategory(${c.id}, '${escapeHtml(c.name_bn)}')">মুছুন</button>
        </td>
      </tr>
    `
    )
    .join('');
}

// Search & Filter
let searchDebounce = null;
$('searchInput').addEventListener('input', () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(loadWords, 250);
});
$('filterCategory').addEventListener('change', loadWords);

// Audio Playback in Table
let activeAudio = null;
window.playWordAudio = (url) => {
  if (activeAudio) {
    activeAudio.pause();
  }
  activeAudio = new Audio(url);
  activeAudio.play().catch(() => showToast('অডিও চালাতে সমস্যা হয়েছে', true));
};

window.speakFallback = (text) => {
  if (!('speechSynthesis' in window)) {
    showToast('এই ব্রাউজারে TTS সাপোর্ট নেই', true);
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'bn-BD';
  utter.rate = 0.85;
  window.speechSynthesis.speak(utter);
};

// ==================== AUDIO RECORDING & UPLOAD ====================
$('recordBtn').addEventListener('click', async () => {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordingChunks = [];
    mediaRecorder = new MediaRecorder(stream);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordingChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(recInterval);
      $('recordBtn').classList.remove('recording');
      $('recordBtnText').textContent = 'পুনরায় রেকর্ড করুন';

      recordedBlob = new Blob(recordingChunks, { type: 'audio/webm' });
      removeExistingAudio = false;
      $('fAudioFile').value = '';
      $('fileDropLabel').textContent = 'ফাইল বেছে নিন (MP3, WAV, M4A, WebM)';

      const url = URL.createObjectURL(recordedBlob);
      $('audioPreviewPlayer').src = url;
      $('audioPreviewBox').classList.remove('hidden');
      showToast('ভয়েস রেকর্ড সম্পন্ন হয়েছে!');
    };

    mediaRecorder.start();
    recSeconds = 0;
    $('recordTimer').textContent = '00:00';
    $('recordBtn').classList.add('recording');
    $('recordBtnText').textContent = 'রেকর্ড বন্ধ করুন';

    recInterval = setInterval(() => {
      recSeconds += 1;
      const m = String(Math.floor(recSeconds / 60)).padStart(2, '0');
      const s = String(recSeconds % 60).padStart(2, '0');
      $('recordTimer').textContent = `${m}:${s}`;
    }, 1000);
  } catch {
    showToast('মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি। ফাইল আপলোড ব্যবহার করুন।', true);
  }
});

$('fAudioFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  recordedBlob = null;
  removeExistingAudio = false;
  $('fileDropLabel').textContent = `নির্বাচিত: ${file.name}`;
  const url = URL.createObjectURL(file);
  $('audioPreviewPlayer').src = url;
  $('audioPreviewBox').classList.remove('hidden');
});

$('clearAudioBtn').addEventListener('click', () => {
  recordedBlob = null;
  $('fAudioFile').value = '';
  $('fileDropLabel').textContent = 'ফাইল বেছে নিন (MP3, WAV, M4A, WebM)';
  $('audioPreviewPlayer').src = '';
  $('audioPreviewBox').classList.add('hidden');
  if ($('editWordId').value) {
    removeExistingAudio = true;
  }
});

// ==================== WORD FORM SUBMIT / EDIT / DELETE ====================
function resetWordForm() {
  $('editWordId').value = '';
  $('wordForm').reset();
  recordedBlob = null;
  removeExistingAudio = false;
  $('fileDropLabel').textContent = 'ফাইল বেছে নিন (MP3, WAV, M4A, WebM)';
  $('audioPreviewPlayer').src = '';
  $('audioPreviewBox').classList.add('hidden');
  $('formHeading').textContent = 'নতুন বাংলা শব্দ ও উচ্চারণ যোগ করুন';
  $('navAddLabel').textContent = 'নতুন শব্দ যোগ করুন';
  $('saveWordBtn').textContent = 'শব্দ ও উচ্চারণ সংরক্ষণ করুন';
  $('cancelEditBtn').classList.add('hidden');
}

$('cancelEditBtn').addEventListener('click', () => {
  resetWordForm();
  switchTab('words');
});

window.editWord = (id) => {
  const w = words.find((item) => item.id === id);
  if (!w) return;

  resetWordForm();
  $('editWordId').value = w.id;
  $('fWord').value = w.word || '';
  $('fCorrect').value = w.correct_spelling || '';
  $('fIncorrect').value = w.incorrect_spelling || '';
  $('fCategory').value = w.category_id || '';
  $('fPronBn').value = w.pronunciation_bn || '';
  $('fPronIpa').value = w.pronunciation_ipa || '';
  $('fMeaning').value = w.meaning || '';
  $('fExample').value = w.example_sentence || '';
  $('fRule').value = w.rule_note || '';
  $('fFeatured').checked = Boolean(w.is_featured);

  if (w.audio_url) {
    $('audioPreviewPlayer').src = w.audio_url;
    $('audioPreviewBox').classList.remove('hidden');
  }

  $('formHeading').textContent = `"${w.correct_spelling}" সম্পাদনা করুন`;
  $('navAddLabel').textContent = 'শব্দ সম্পাদনা';
  $('saveWordBtn').textContent = 'পরিবর্তন সংরক্ষণ করুন';
  $('cancelEditBtn').classList.remove('hidden');
  switchTab('add');
};

window.deleteWord = async (id, label) => {
  if (!confirm(`আপনি কি নিশ্চিতভাবে "${label}" শব্দটি মুছে ফেলতে চান?`)) return;
  try {
    await apiFetch(`/api/admin/words/${id}`, { method: 'DELETE' });
    selectedWordIds.delete(id);
    showToast('শব্দটি মুছে ফেলা হয়েছে।');
    await loadAllData();
  } catch (err) {
    showToast(err.message, true);
  }
};

if ($('selectAllWords')) {
  $('selectAllWords').addEventListener('change', (e) => {
    const checked = e.target.checked;
    const list = getFilteredWordsList();
    list.forEach((w) => {
      if (checked) {
        selectedWordIds.add(w.id);
      } else {
        selectedWordIds.delete(w.id);
      }
    });
    renderWordsTable();
  });
}

if ($('bulkDeleteWordsBtn')) {
  $('bulkDeleteWordsBtn').addEventListener('click', async () => {
    const ids = Array.from(selectedWordIds);
    if (!ids.length) return;
    if (!confirm(`আপনি কি নিশ্চিতভাবে নির্বাচিত ${toBanglaDigits(ids.length)}টি শব্দ একসাথে মুছে ফেলতে চান?`)) {
      return;
    }
    const btn = $('bulkDeleteWordsBtn');
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/admin/words/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      selectedWordIds.clear();
      showToast(`${toBanglaDigits(res.deleted)}টি শব্দ মুছে ফেলা হয়েছে।`);
      await loadAllData();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
}

$('wordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = $('editWordId').value;
  const formData = new FormData();
  formData.append('word', $('fWord').value.trim());
  formData.append('correct_spelling', $('fCorrect').value.trim());
  formData.append('incorrect_spelling', $('fIncorrect').value.trim());
  formData.append('category_id', $('fCategory').value);
  formData.append('pronunciation_bn', $('fPronBn').value.trim());
  formData.append('pronunciation_ipa', $('fPronIpa').value.trim());
  formData.append('meaning', $('fMeaning').value.trim());
  formData.append('example_sentence', $('fExample').value.trim());
  formData.append('rule_note', $('fRule').value.trim());
  formData.append('is_featured', $('fFeatured').checked ? '1' : '0');

  const fileInput = $('fAudioFile');
  if (fileInput.files && fileInput.files[0]) {
    formData.append('audio', fileInput.files[0]);
  } else if (recordedBlob) {
    formData.append('audio', recordedBlob, `recording-${Date.now()}.webm`);
  } else if (removeExistingAudio) {
    formData.append('remove_audio', '1');
  }

  const btn = $('saveWordBtn');
  btn.disabled = true;
  try {
    if (editId) {
      await apiFetch(`/api/admin/words/${editId}`, { method: 'PUT', body: formData });
      showToast('শব্দটি সফলভাবে আপডেট হয়েছে!');
    } else {
      await apiFetch('/api/admin/words', { method: 'POST', body: formData });
      showToast('নতুন শব্দ সফলভাবে যোগ হয়েছে!');
    }
    resetWordForm();
    await loadAllData();
    switchTab('words');
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// ==================== CATEGORIES ====================
$('categoryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name_bn = $('catName').value.trim();
  const color = $('catColor').value;
  try {
    await apiFetch('/api/admin/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name_bn, color }),
    });
    $('catName').value = '';
    showToast('নতুন ক্যাটাগরি যোগ হয়েছে!');
    await loadAllData();
  } catch (err) {
    showToast(err.message, true);
  }
});

window.deleteCategory = async (id, name) => {
  if (!confirm(`"${name}" ক্যাটাগরিটি মুছে ফেলবেন?`)) return;
  try {
    await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
    showToast('ক্যাটাগরি মুছে ফেলা হয়েছে।');
    await loadAllData();
  } catch (err) {
    showToast(err.message, true);
  }
};

// ==================== PASSWORD MODAL ====================
$('openPasswordModalBtn').addEventListener('click', () => {
  $('passwordModal').classList.remove('hidden');
});

$('closePasswordModalBtn').addEventListener('click', () => {
  $('passwordModal').classList.add('hidden');
});

$('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/admin/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: $('curPass').value,
        newPassword: $('newPass').value,
      }),
    });
    $('passwordForm').reset();
    $('passwordModal').classList.add('hidden');
    showToast('পাসওয়ার্ড পরিবর্তন সম্পন্ন হয়েছে!');
  } catch (err) {
    showToast(err.message, true);
  }
});

// ==================== AI SCANNER (IMAGE / PDF) ====================
let aiScannedItems = [];

function normalizeBanglaKey(str) {
  return (str || '').toString().normalize('NFC').trim().replace(/\s+/g, ' ');
}

function appendUniqueAiItems(rawItems, pageIdx = 0, overrideBox = null) {
  const existingKeys = new Set(
    aiScannedItems.map((i) => normalizeBanglaKey(i.correct_spelling)).filter(Boolean)
  );
  const seenPronunciations = new Set(
    aiScannedItems
      .map((i) => normalizeBanglaKey(i.pronunciation_bn))
      .filter((p) => p && !existingKeys.has(p))
  );
  const dbKeys = new Set(
    (typeof allWords !== 'undefined' && Array.isArray(allWords) ? allWords : [])
      .map((w) => normalizeBanglaKey(w.correct_spelling || w.word))
      .filter(Boolean)
  );

  let addedCount = 0;
  let skippedDupCount = 0;

  for (const item of rawItems || []) {
    const correct = normalizeBanglaKey(item.correct_spelling || item.word || '');
    const pronBn = normalizeBanglaKey(item.pronunciation_bn || '');
    if (!correct) continue;

    // Skip if already in aiScannedItems or if this "word" is actually another word's pronunciation
    if (existingKeys.has(correct) || (seenPronunciations.has(correct) && (correct === pronBn || !pronBn))) {
      skippedDupCount++;
      continue;
    }

    const alreadyExists = Boolean(item.already_exists) || dbKeys.has(correct);
    existingKeys.add(correct);
    if (pronBn && pronBn !== correct) {
      seenPronunciations.add(pronBn);
    }

    aiScannedItems.push({
      selected: !alreadyExists,
      already_exists: alreadyExists,
      correct_spelling: correct,
      incorrect_spelling: normalizeBanglaKey(item.incorrect_spelling || '') === correct
        ? ''
        : normalizeBanglaKey(item.incorrect_spelling || ''),
      pronunciation_bn: pronBn,
      pronunciation_ipa: normalizeBanglaKey(item.pronunciation_ipa || ''),
      meaning: normalizeBanglaKey(item.meaning || ''),
      example_sentence: normalizeBanglaKey(item.example_sentence || ''),
      rule_note: normalizeBanglaKey(item.rule_note || ''),
      box_2d: overrideBox || item.box_2d || null,
      pageIdx,
    });
    addedCount++;
  }

  return { addedCount, skippedDupCount };
}

async function loadAiSettings() {
  try {
    const res = await apiFetch('/api/admin/ai-settings');
    const badge = $('aiKeyStatusBadge');
    if (res.hasKey) {
      badge.textContent = `✓ API Key সংযুক্ত (${res.maskedKey})`;
      badge.style.background = '#e6f4f1';
      badge.style.color = '#0f766e';
    } else {
      badge.textContent = '⚠ API Key সেট করা নেই';
      badge.style.background = '#fef3c7';
      badge.style.color = '#92400e';
    }
  } catch {
    // ignore
  }
}

$('aiKeyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const apiKey = $('aiApiKeyInput').value.trim();
  if (!apiKey) return;
  try {
    await apiFetch('/api/admin/ai-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    });
    $('aiApiKeyInput').value = '';
    showToast('Gemini API Key সংরক্ষণ করা হয়েছে!');
    await loadAiSettings();
  } catch (err) {
    showToast(err.message, true);
  }
});

let aiMissedItems = [];
let aiPdfPages = []; // [{ pageNum, url, blob }]
let aiCurrentPageIdx = 0;
let aiPreviewUrl = '';
let aiCropRect = null; // { x, y, w, h } in displayed px
let aiDragStart = null;
let aiHighlightedIdx = -1;

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

function renderAiPageTabs() {
  const tabs = $('aiPageTabs');
  if (!tabs) return;
  if (aiPdfPages.length <= 1) {
    tabs.classList.add('hidden');
    tabs.innerHTML = '';
    return;
  }
  tabs.classList.remove('hidden');
  tabs.innerHTML = aiPdfPages
    .map(
      (p, idx) => `
      <button type="button"
              class="btn btn-sm ${idx === aiCurrentPageIdx ? 'btn-primary' : 'btn-ghost'}"
              onclick="selectAiPage(${idx})">
        পৃষ্ঠা ${toBanglaDigits(p.pageNum)}
      </button>
    `
    )
    .join('');
}

window.selectAiPage = (idx) => {
  if (!aiPdfPages[idx]) return;
  aiCurrentPageIdx = idx;
  clearAiCropSelection();
  $('aiPreviewImg').src = aiPdfPages[idx].url;
  renderAiPageTabs();
  renderAiOverlays();
};

function clearAiCropSelection() {
  aiCropRect = null;
  $('aiCropBox').classList.add('hidden');
  $('aiClearCropBtn').classList.add('hidden');
  $('aiScanRegionBtn').classList.add('hidden');
}

function renderAiOverlays() {
  const layer = $('aiOverlayLayer');
  const legend = $('aiLegend');
  if (!layer) return;

  const isImgVisible = !$('aiImagePreviewWrap').classList.contains('hidden');
  if (!isImgVisible) {
    layer.innerHTML = '';
    if (legend) legend.classList.add('hidden');
    return;
  }

  let html = '';
  let hasAnyBox = false;

  aiScannedItems.forEach((item, idx) => {
    if (aiPdfPages.length > 0 && item.pageIdx !== undefined && item.pageIdx !== aiCurrentPageIdx) {
      return;
    }
    const b = item.box_2d;
    if (!Array.isArray(b) || b.length !== 4) return;
    hasAnyBox = true;
    const [ymin, xmin, ymax, xmax] = b;
    const top = Math.max(0, ymin / 10);
    const left = Math.max(0, xmin / 10);
    const height = Math.max(1.5, (ymax - ymin) / 10);
    const width = Math.max(2, (xmax - xmin) / 10);
    const activeCls = aiHighlightedIdx === idx ? ' active' : '';
    html += `
      <div class="ai-word-box${activeCls}" style="top:${top}%;left:${left}%;width:${width}%;height:${height}%"
           title="${escapeHtml(item.correct_spelling)}"
           onclick="focusAiRow(${idx})">
        <span class="ai-word-tag">${toBanglaDigits(idx + 1)}</span>
      </div>
    `;
  });

  aiMissedItems.forEach((m, idx) => {
    if (aiPdfPages.length > 0 && m.pageIdx !== undefined && m.pageIdx !== aiCurrentPageIdx) {
      return;
    }
    const b = m.box_2d;
    if (!Array.isArray(b) || b.length !== 4) return;
    hasAnyBox = true;
    const [ymin, xmin, ymax, xmax] = b;
    const top = Math.max(0, ymin / 10);
    const left = Math.max(0, xmin / 10);
    const height = Math.max(1.5, (ymax - ymin) / 10);
    const width = Math.max(2, (xmax - xmin) / 10);
    html += `
      <div class="ai-missed-box" style="top:${top}%;left:${left}%;width:${width}%;height:${height}%"
           title="${escapeHtml(m.reason || 'অস্পষ্ট অংশ')}"
           onclick="rescanMissedBox(${idx})">
        <span class="ai-missed-tag">⚠ ${toBanglaDigits(idx + 1)}</span>
      </div>
    `;
  });

  layer.innerHTML = html;
  if (legend) legend.classList.toggle('hidden', !hasAnyBox);
}

window.focusAiRow = (idx) => {
  aiHighlightedIdx = idx;
  renderAiOverlays();
  renderAiResults();
  const row = document.getElementById(`aiRow-${idx}`);
  if (row) {
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
};

function renderAiMissedPanel() {
  const panel = $('aiMissedPanel');
  const list = $('aiMissedList');
  if (!panel || !list) return;
  if (!aiMissedItems.length) {
    panel.classList.add('hidden');
    list.innerHTML = '';
    return;
  }
  panel.classList.remove('hidden');
  list.innerHTML = aiMissedItems
    .map(
      (m, idx) => `
      <div class="ai-missed-item">
        <div>
          <strong style="color:#be123c">⚠ ${toBanglaDigits(idx + 1)}. ${escapeHtml(m.label || 'অস্পষ্ট অংশ')}</strong>
          <div style="font-size:0.86rem;color:#6b645c">কারণ: ${escapeHtml(m.reason || 'লেখা ঝাপসা বা অস্পষ্ট')}</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${Array.isArray(m.box_2d) && m.box_2d.length === 4 ? `<button type="button" class="btn btn-ghost btn-sm" onclick="rescanMissedBox(${idx})">পুনরায় স্ক্যান</button>` : ''}
          <button type="button" class="btn btn-primary btn-sm" onclick="addMissedAsWord(${idx})">+ শব্দ হিসেবে যোগ</button>
        </div>
      </div>
    `
    )
    .join('');
}

window.addMissedAsWord = (idx) => {
  const m = aiMissedItems[idx];
  if (!m) return;
  aiScannedItems.push({
    selected: true,
    correct_spelling: m.label || '',
    incorrect_spelling: '',
    pronunciation_bn: '',
    pronunciation_ipa: '',
    meaning: '',
    example_sentence: '',
    rule_note: '',
    box_2d: m.box_2d || null,
  });
  aiMissedItems.splice(idx, 1);
  renderAiMissedPanel();
  renderAiResults();
  renderAiOverlays();
  focusAiRow(aiScannedItems.length - 1);
};

window.rescanMissedBox = async (idx) => {
  const m = aiMissedItems[idx];
  if (!m || !Array.isArray(m.box_2d) || m.box_2d.length !== 4) return;
  const img = $('aiPreviewImg');
  if (!img || !img.naturalWidth) return;

  const [ymin, xmin, ymax, xmax] = m.box_2d;
  const sx = Math.max(0, (xmin / 1000) * img.naturalWidth - 10);
  const sy = Math.max(0, (ymin / 1000) * img.naturalHeight - 10);
  const sw = Math.min(img.naturalWidth - sx, ((xmax - xmin) / 1000) * img.naturalWidth + 20);
  const sh = Math.min(img.naturalHeight - sy, ((ymax - ymin) / 1000) * img.naturalHeight + 20);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw));
  canvas.height = Math.max(1, Math.round(sh));
  canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  showToast('মিসিং অংশটি পুনরায় স্ক্যান হচ্ছে...');
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const formData = new FormData();
    formData.append('file', blob, 'missed-rescan.png');
    formData.append('hint', 'এই জুম করা অংশের বাংলা শব্দটি যত্নসহকারে পড়ে বের করো');
    const res = await apiFetch('/api/admin/ai-scan', { method: 'POST', body: formData });
    const { addedCount, skippedDupCount } = appendUniqueAiItems(res.items || [], aiCurrentPageIdx, m.box_2d);
    if (addedCount > 0 || skippedDupCount > 0) {
      aiMissedItems.splice(idx, 1);
      renderAiMissedPanel();
      renderAiResults();
      renderAiOverlays();
      showToast(
        addedCount > 0
          ? `মিসিং অংশ থেকে ${toBanglaDigits(addedCount)}টি শব্দ উদ্ধার হয়েছে!`
          : 'শব্দটি ইতিমধ্যে তালিকায় রয়েছে (ডুপ্লিকেট বাদ দেওয়া হয়েছে)।'
      );
    } else {
      showToast('অংশটি এখনো অস্পষ্ট—"+ শব্দ হিসেবে যোগ" দিয়ে হাতে লিখুন।', true);
    }
  } catch (err) {
    showToast(err.message, true);
  }
};

$('aiFileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  $('aiFileLabel').textContent = file ? `নির্বাচিত: ${file.name}` : 'ফাইল বেছে নিন (সর্বোচ্চ ২০ MB)';
  clearAiCropSelection();

  aiPdfPages.forEach((p) => URL.revokeObjectURL(p.url));
  aiPdfPages = [];
  aiCurrentPageIdx = 0;

  if (aiPreviewUrl) {
    URL.revokeObjectURL(aiPreviewUrl);
    aiPreviewUrl = '';
  }

  if (!file) {
    $('aiFilePreviewCard').classList.add('hidden');
    return;
  }

  $('aiFilePreviewCard').classList.remove('hidden');

  if (file.type === 'application/pdf' && window.pdfjsLib) {
    $('aiPreviewPdf').classList.add('hidden');
    $('aiImagePreviewWrap').classList.remove('hidden');
    $('aiPreviewHint').textContent = 'PDF-এর প্রতিটি পৃষ্ঠা প্রস্তুত করা হচ্ছে...';
    try {
      const buf = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.0 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        const url = URL.createObjectURL(blob);
        aiPdfPages.push({ pageNum, url, blob });
      }
      if (aiPdfPages.length > 0) {
        $('aiPreviewImg').src = aiPdfPages[0].url;
        renderAiPageTabs();
        $('aiPreviewHint').textContent = `মোট ${toBanglaDigits(aiPdfPages.length)}টি পৃষ্ঠা লোড হয়েছে। "AI দিয়ে স্ক্যান করুন" চাপলে প্রতিটি পৃষ্ঠা আলাদাভাবে স্ক্যান হবে।`;
      }
    } catch {
      aiPreviewUrl = URL.createObjectURL(file);
      $('aiImagePreviewWrap').classList.add('hidden');
      $('aiPreviewPdf').classList.remove('hidden');
      $('aiPreviewPdf').src = aiPreviewUrl;
    }
  } else if (file.type === 'application/pdf') {
    aiPreviewUrl = URL.createObjectURL(file);
    $('aiImagePreviewWrap').classList.add('hidden');
    $('aiPreviewPdf').classList.remove('hidden');
    $('aiPreviewPdf').src = aiPreviewUrl;
  } else {
    aiPreviewUrl = URL.createObjectURL(file);
    $('aiPreviewPdf').classList.add('hidden');
    $('aiImagePreviewWrap').classList.remove('hidden');
    $('aiPreviewImg').src = aiPreviewUrl;
    renderAiPageTabs();
    $('aiPreviewHint').textContent = 'ছবির ওপর আঙুল বা মাউস দিয়ে ড্র্যাগ করে কোনো মিসিং অংশ মার্ক করে পুনরায় স্ক্যান করতে পারবেন।';
  }
});

// Pointer drag-to-mark on image preview (works on both Desktop mouse & Mobile touch)
const cropStage = $('aiImagePreviewWrap');
cropStage.addEventListener('pointerdown', (e) => {
  const rect = $('aiPreviewImg').getBoundingClientRect();
  aiDragStart = {
    x: Math.max(0, Math.min(e.clientX - rect.left, rect.width)),
    y: Math.max(0, Math.min(e.clientY - rect.top, rect.height)),
  };
  aiCropRect = { x: aiDragStart.x, y: aiDragStart.y, w: 0, h: 0 };
  const box = $('aiCropBox');
  box.style.left = `${aiDragStart.x}px`;
  box.style.top = `${aiDragStart.y}px`;
  box.style.width = '0px';
  box.style.height = '0px';
  box.classList.remove('hidden');
  cropStage.setPointerCapture(e.pointerId);
});

cropStage.addEventListener('pointermove', (e) => {
  if (!aiDragStart) return;
  const rect = $('aiPreviewImg').getBoundingClientRect();
  const curX = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
  const curY = Math.max(0, Math.min(e.clientY - rect.top, rect.height));
  const x = Math.min(aiDragStart.x, curX);
  const y = Math.min(aiDragStart.y, curY);
  const w = Math.abs(curX - aiDragStart.x);
  const h = Math.abs(curY - aiDragStart.y);
  aiCropRect = { x, y, w, h };

  const box = $('aiCropBox');
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
  box.style.width = `${w}px`;
  box.style.height = `${h}px`;
});

cropStage.addEventListener('pointerup', () => {
  if (!aiDragStart) return;
  aiDragStart = null;
  if (aiCropRect && aiCropRect.w > 12 && aiCropRect.h > 12) {
    $('aiClearCropBtn').classList.remove('hidden');
    $('aiScanRegionBtn').classList.remove('hidden');
  } else {
    clearAiCropSelection();
  }
});

$('aiClearCropBtn').addEventListener('click', clearAiCropSelection);

$('aiScanRegionBtn').addEventListener('click', async () => {
  if (!aiCropRect || aiCropRect.w < 12 || aiCropRect.h < 12) return;
  const img = $('aiPreviewImg');
  const scaleX = img.naturalWidth / img.clientWidth;
  const scaleY = img.naturalHeight / img.clientHeight;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(aiCropRect.w * scaleX);
  canvas.height = Math.round(aiCropRect.h * scaleY);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(
    img,
    aiCropRect.x * scaleX,
    aiCropRect.y * scaleY,
    aiCropRect.w * scaleX,
    aiCropRect.h * scaleY,
    0,
    0,
    canvas.width,
    canvas.height
  );

  const btn = $('aiScanRegionBtn');
  btn.disabled = true;
  btn.textContent = 'মার্ক করা অংশ স্ক্যান হচ্ছে...';

  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const formData = new FormData();
    formData.append('file', blob, 'marked-region.png');
    formData.append('hint', $('aiHintInput').value.trim() || 'এই মার্ক করা অংশের সবগুলো বাংলা শব্দ বের করো');

    const res = await apiFetch('/api/admin/ai-scan', {
      method: 'POST',
      body: formData,
    });

    const { addedCount, skippedDupCount } = appendUniqueAiItems(res.items || [], aiCurrentPageIdx);

    if (addedCount === 0 && skippedDupCount === 0) {
      showToast('মার্ক করা অংশে কোনো শব্দ পাওয়া যায়নি।', true);
    } else if (addedCount === 0) {
      clearAiCropSelection();
      showToast('মার্ক করা শব্দগুলো ইতিমধ্যে তালিকায় রয়েছে (ডুপ্লিকেট বাদ দেওয়া হয়েছে)।');
    } else {
      renderAiResults();
      renderAiOverlays();
      clearAiCropSelection();
      showToast(`আরও ${toBanglaDigits(addedCount)}টি নতুন শব্দ যুক্ত হয়েছে!`);
    }
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'মার্ক করা অংশ স্ক্যান করুন';
  }
});

$('aiScanForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = $('aiFileInput').files[0];
  if (!file) {
    showToast('অনুগ্রহ করে একটি ইমেজ বা PDF ফাইল নির্বাচন করুন।', true);
    return;
  }

  const btn = $('aiScanBtn');
  btn.disabled = true;
  aiScannedItems = [];
  aiMissedItems = [];
  aiHighlightedIdx = -1;

  try {
    const hint = $('aiHintInput').value.trim();

    if (aiPdfPages.length > 0) {
      // Page-by-page scanning for maximum accuracy on multi-page PDFs
      $('aiFilePreviewCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      for (let i = 0; i < aiPdfPages.length; i++) {
        btn.textContent = `পৃষ্ঠা ${toBanglaDigits(i + 1)}/${toBanglaDigits(aiPdfPages.length)} স্ক্যান হচ্ছে...`;
        selectAiPage(i);

        const formData = new FormData();
        formData.append('file', aiPdfPages[i].blob, `page-${i + 1}.png`);
        formData.append('hint', hint);

        const res = await apiFetch('/api/admin/ai-scan', {
          method: 'POST',
          body: formData,
        });

        appendUniqueAiItems(res.items || [], i);
        const pageMissed = (Array.isArray(res.missed) ? res.missed : []).map((m) => ({
          ...m,
          pageIdx: i,
        }));

        aiMissedItems = [...aiMissedItems, ...pageMissed];
        renderAiOverlays();
        renderAiMissedPanel();
        renderAiResults();
      }
    } else {
      btn.textContent = 'AI স্ক্যান করছে... অনুগ্রহ করে অপেক্ষা করুন';
      const formData = new FormData();
      formData.append('file', file);
      formData.append('hint', hint);

      const res = await apiFetch('/api/admin/ai-scan', {
        method: 'POST',
        body: formData,
      });

      appendUniqueAiItems(res.items || [], 0);
      aiMissedItems = Array.isArray(res.missed) ? res.missed : [];

      renderAiOverlays();
      renderAiMissedPanel();
      renderAiResults();
      $('aiFilePreviewCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    if (aiScannedItems.length === 0) {
      showToast('ফাইল থেকে কোনো বাংলা শব্দ পাওয়া যায়নি। ছবিতে মার্ক করে বা "+ মিসিং শব্দ" দিয়ে যোগ করুন।', true);
      $('aiResultsCard').classList.remove('hidden');
    } else {
      showToast(`মোট ${toBanglaDigits(aiScannedItems.length)}টি শব্দ পাওয়া গেছে!`);
    }
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'AI দিয়ে স্ক্যান করুন';
  }
});

function renderAiResults() {
  const card = $('aiResultsCard');
  const tbody = $('aiResultsBody');
  card.classList.remove('hidden');
  if (!aiScannedItems.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">কোনো শব্দ নেই। "+ মিসিং শব্দ যোগ করুন" বাটনে ক্লিক করুন।</td></tr>';
    return;
  }
  tbody.innerHTML = aiScannedItems
    .map(
      (item, idx) => `
      <tr id="aiRow-${idx}" class="${aiHighlightedIdx === idx ? 'ai-row-highlight' : ''}" onclick="aiHighlightedIdx=${idx}; renderAiOverlays();">
        <td><input type="checkbox" ${item.selected ? 'checked' : ''} onchange="aiScannedItems[${idx}].selected = this.checked" /></td>
        <td>
          <span class="cat-pill" style="background:#dcfce7;color:#15803d">${toBanglaDigits(idx + 1)}</span>
          ${item.already_exists ? '<span class="cat-pill" style="background:#fef3c7;color:#b45309;font-size:11px;display:inline-block;margin-top:4px">ডাটাবেজে আছে</span>' : ''}
        </td>
        <td><input type="text" value="${escapeHtml(item.correct_spelling)}" oninput="aiScannedItems[${idx}].correct_spelling = this.value" placeholder="শুদ্ধ বানান" style="width:130px" /></td>
        <td><input type="text" value="${escapeHtml(item.incorrect_spelling)}" oninput="aiScannedItems[${idx}].incorrect_spelling = this.value" placeholder="ভুল বানান" style="width:120px" /></td>
        <td><input type="text" value="${escapeHtml(item.pronunciation_bn)}" oninput="aiScannedItems[${idx}].pronunciation_bn = this.value" placeholder="প্রমিত উচ্চারণ" style="width:140px" /></td>
        <td><input type="text" value="${escapeHtml(item.pronunciation_ipa)}" oninput="aiScannedItems[${idx}].pronunciation_ipa = this.value" placeholder="IPA" style="width:110px" class="font-latin" /></td>
        <td><input type="text" value="${escapeHtml(item.meaning)}" oninput="aiScannedItems[${idx}].meaning = this.value" placeholder="অর্থ" style="width:180px" /></td>
        <td><button type="button" class="btn btn-danger-ghost btn-sm" onclick="aiScannedItems.splice(${idx}, 1); renderAiResults(); renderAiOverlays();">✕</button></td>
      </tr>
    `
    )
    .join('');
}

$('aiAddRowBtn').addEventListener('click', () => {
  aiScannedItems.push({
    selected: true,
    correct_spelling: '',
    incorrect_spelling: '',
    pronunciation_bn: '',
    pronunciation_ipa: '',
    meaning: '',
    example_sentence: '',
    rule_note: '',
  });
  renderAiResults();
});

$('aiSelectAll').addEventListener('change', (e) => {
  const checked = e.target.checked;
  aiScannedItems.forEach((item) => {
    item.selected = checked;
  });
  renderAiResults();
});

$('aiSaveBulkBtn').addEventListener('click', async () => {
  const selected = aiScannedItems.filter((i) => i.selected && i.correct_spelling.trim() && i.pronunciation_bn.trim());
  if (!selected.length) {
    showToast('সংরক্ষণের জন্য কমপক্ষে একটি শব্দ নির্বাচন করুন।', true);
    return;
  }
  const btn = $('aiSaveBulkBtn');
  btn.disabled = true;
  try {
    const res = await apiFetch('/api/admin/words/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: selected,
        category_id: $('aiTargetCategory').value || null,
      }),
    });
    const rejectedCount = Number(res.rejected || res.skipped || 0);
    const msg =
      rejectedCount > 0
        ? `${toBanglaDigits(res.inserted)}টি নতুন শব্দ যুক্ত হয়েছে (${toBanglaDigits(rejectedCount)}টি ডুপ্লিকেট বাতিল করা হয়েছে)।`
        : `${toBanglaDigits(res.inserted)}টি শব্দ ডাটাবেসে যুক্ত হয়েছে!`;
    showToast(msg);
    aiScannedItems = [];
    $('aiResultsCard').classList.add('hidden');
    $('aiScanForm').reset();
    $('aiFileLabel').textContent = 'ফাইল বেছে নিন (সর্বোচ্চ ২০ MB)';
    await loadAllData();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// ==================== RECITATIONS (আবৃত্তি ও কবিতা) ====================
let recitations = [];
let recRecordedBlob = null;
let recRemoveAudio = false;
let recMediaRecorder = null;
let recAudioChunks = [];
let recTimerInt = null;
let recTimerSec = 0;

async function loadRecitations() {
  try {
    recitations = await apiFetch('/api/recitations');
    renderRecitationsTable();
  } catch {
    // ignore
  }
}

function renderRecitationsTable() {
  const tbody = $('recitationsTableBody');
  if (!recitations.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">কোনো কবিতা পাওয়া যায়নি।</td></tr>';
    return;
  }
  tbody.innerHTML = recitations
    .map((r) => {
      const audioBtn = r.audio_url
        ? `<button class="btn-play-sm" onclick="playWordAudio('${escapeHtml(r.audio_url)}')">▶ শুনুন</button>`
        : `<button class="btn-play-sm" style="background:#f3efe7;color:#6b645c" onclick="speakFallback('${escapeHtml(r.title)}')">🔊 TTS</button>`;
      return `
      <tr>
        <td>
          <div class="word-title">${escapeHtml(r.title)} ${r.is_featured ? '<span class="featured-star">★</span>' : ''}</div>
        </td>
        <td>${escapeHtml(r.poet || '—')}</td>
        <td>${escapeHtml(r.reciter || '—')}</td>
        <td>${audioBtn}</td>
        <td>${toBanglaDigits(r.play_count || 0)}</td>
        <td class="text-right">
          <button class="btn btn-ghost btn-sm" onclick="editRecitation(${r.id})">সম্পাদনা</button>
          <button class="btn btn-danger-ghost btn-sm" onclick="deleteRecitation(${r.id}, '${escapeHtml(r.title)}')">মুছুন</button>
        </td>
      </tr>
    `;
    })
    .join('');
}

$('recRecordBtn').addEventListener('click', async () => {
  if (recMediaRecorder && recMediaRecorder.state === 'recording') {
    recMediaRecorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recAudioChunks = [];
    recMediaRecorder = new MediaRecorder(stream);

    recMediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) recAudioChunks.push(e.data);
    };

    recMediaRecorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(recTimerInt);
      $('recRecordBtn').classList.remove('recording');
      $('recRecordBtnText').textContent = 'পুনরায় রেকর্ড করুন';

      recRecordedBlob = new Blob(recAudioChunks, { type: 'audio/webm' });
      recRemoveAudio = false;
      $('rAudioFile').value = '';
      $('rFileDropLabel').textContent = 'ফাইল বেছে নিন (MP3, WAV, M4A, WebM)';
      $('rAudioPreviewPlayer').src = URL.createObjectURL(recRecordedBlob);
      $('rAudioPreviewBox').classList.remove('hidden');
      showToast('আবৃত্তি রেকর্ড সম্পন্ন হয়েছে!');
    };

    recMediaRecorder.start();
    recTimerSec = 0;
    $('recRecordTimer').textContent = '00:00';
    $('recRecordBtn').classList.add('recording');
    $('recRecordBtnText').textContent = 'রেকর্ড বন্ধ করুন';

    recTimerInt = setInterval(() => {
      recTimerSec += 1;
      const m = String(Math.floor(recTimerSec / 60)).padStart(2, '0');
      const s = String(recTimerSec % 60).padStart(2, '0');
      $('recRecordTimer').textContent = `${m}:${s}`;
    }, 1000);
  } catch {
    showToast('মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি।', true);
  }
});

$('rAudioFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  recRecordedBlob = null;
  recRemoveAudio = false;
  $('rFileDropLabel').textContent = `নির্বাচিত: ${file.name}`;
  $('rAudioPreviewPlayer').src = URL.createObjectURL(file);
  $('rAudioPreviewBox').classList.remove('hidden');
});

$('rClearAudioBtn').addEventListener('click', () => {
  recRecordedBlob = null;
  $('rAudioFile').value = '';
  $('rFileDropLabel').textContent = 'ফাইল বেছে নিন (MP3, WAV, M4A, WebM)';
  $('rAudioPreviewPlayer').src = '';
  $('rAudioPreviewBox').classList.add('hidden');
  if ($('editRecId').value) recRemoveAudio = true;
});

function resetRecForm() {
  $('editRecId').value = '';
  $('recitationForm').reset();
  recRecordedBlob = null;
  recRemoveAudio = false;
  $('rFileDropLabel').textContent = 'ফাইল বেছে নিন (MP3, WAV, M4A, WebM)';
  $('rAudioPreviewPlayer').src = '';
  $('rAudioPreviewBox').classList.add('hidden');
  $('recFormHeading').textContent = 'নতুন কবিতা ও আবৃত্তি যুক্ত করুন';
  $('saveRecBtn').textContent = 'কবিতা ও আবৃত্তি সংরক্ষণ করুন';
  $('recCancelEditBtn').classList.add('hidden');
}

$('recCancelEditBtn').addEventListener('click', resetRecForm);

window.editRecitation = (id) => {
  const r = recitations.find((item) => item.id === id);
  if (!r) return;
  resetRecForm();
  $('editRecId').value = r.id;
  $('rTitle').value = r.title || '';
  $('rPoet').value = r.poet || '';
  $('rReciter').value = r.reciter || '';
  $('rPoemText').value = r.poem_text || '';
  $('rPronNotes').value = r.pronunciation_notes || '';
  $('rFeatured').checked = Boolean(r.is_featured);
  if (r.audio_url) {
    $('rAudioPreviewPlayer').src = r.audio_url;
    $('rAudioPreviewBox').classList.remove('hidden');
  }
  $('recFormHeading').textContent = `"${r.title}" সম্পাদনা করুন`;
  $('saveRecBtn').textContent = 'পরিবর্তন সংরক্ষণ করুন';
  $('recCancelEditBtn').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.deleteRecitation = async (id, title) => {
  if (!confirm(`আপনি কি নিশ্চিতভাবে "${title}" কবিতাটি মুছে ফেলবেন?`)) return;
  try {
    await apiFetch(`/api/admin/recitations/${id}`, { method: 'DELETE' });
    showToast('কবিতাটি মুছে ফেলা হয়েছে।');
    await loadRecitations();
  } catch (err) {
    showToast(err.message, true);
  }
};

$('recitationForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = $('editRecId').value;
  const formData = new FormData();
  formData.append('title', $('rTitle').value.trim());
  formData.append('poet', $('rPoet').value.trim());
  formData.append('reciter', $('rReciter').value.trim());
  formData.append('poem_text', $('rPoemText').value.trim());
  formData.append('pronunciation_notes', $('rPronNotes').value.trim());
  formData.append('is_featured', $('rFeatured').checked ? '1' : '0');

  const fileInput = $('rAudioFile');
  if (fileInput.files && fileInput.files[0]) {
    formData.append('audio', fileInput.files[0]);
  } else if (recRecordedBlob) {
    formData.append('audio', recRecordedBlob, `recitation-${Date.now()}.webm`);
  } else if (recRemoveAudio) {
    formData.append('remove_audio', '1');
  }

  const btn = $('saveRecBtn');
  btn.disabled = true;
  try {
    if (editId) {
      await apiFetch(`/api/admin/recitations/${editId}`, { method: 'PUT', body: formData });
      showToast('কবিতাটি আপডেট হয়েছে!');
    } else {
      await apiFetch('/api/admin/recitations', { method: 'POST', body: formData });
      showToast('নতুন কবিতা ও আবৃত্তি যুক্ত হয়েছে!');
    }
    resetRecForm();
    await loadRecitations();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// ==================== VOICE STUDIO (১ মিনিটের কণ্ঠস্বর) ====================
let vsRecordedBlob = null;
let vsMediaRecorder = null;
let vsChunks = [];
let vsTimerInt = null;
let vsTimerSec = 0;

async function loadVoiceStudio() {
  try {
    const res = await apiFetch('/api/admin/voice-studio');
    const badge = $('vsStatusBadge');
    if (res.clonedVoiceId) {
      badge.textContent = `✓ কণ্ঠস্বর ক্লোন সক্রিয় (${res.clonedVoiceName || 'Admin Voice'})`;
      badge.style.background = '#e6f4f1';
      badge.style.color = '#0f766e';
    } else if (res.sampleUrl) {
      badge.textContent = '✓ ১ মিনিটের নমুনা সংরক্ষিত (API Key দিন)';
      badge.style.background = '#fef3c7';
      badge.style.color = '#92400e';
    } else {
      badge.textContent = 'নমুনা কণ্ঠস্বর যুক্ত নেই';
      badge.style.background = '#f3efe7';
      badge.style.color = '#6b645c';
    }

    if (res.sampleUrl) {
      $('vsPreviewPlayer').src = res.sampleUrl;
      $('vsPreviewBox').classList.remove('hidden');
    }
  } catch {
    // ignore
  }
}

$('vsKeyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const apiKey = $('vsApiKeyInput').value.trim();
  if (!apiKey) return;
  try {
    await apiFetch('/api/admin/voice-studio/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    });
    $('vsApiKeyInput').value = '';
    showToast('ElevenLabs API Key সংরক্ষণ করা হয়েছে!');
    await loadVoiceStudio();
  } catch (err) {
    showToast(err.message, true);
  }
});

$('vsRecordBtn').addEventListener('click', async () => {
  if (vsMediaRecorder && vsMediaRecorder.state === 'recording') {
    vsMediaRecorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    vsChunks = [];
    vsMediaRecorder = new MediaRecorder(stream);

    vsMediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) vsChunks.push(e.data);
    };

    vsMediaRecorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(vsTimerInt);
      $('vsRecordBtn').classList.remove('recording');
      $('vsRecordBtnText').textContent = 'পুনরায় রেকর্ড করুন';

      vsRecordedBlob = new Blob(vsChunks, { type: 'audio/webm' });
      $('vsAudioFile').value = '';
      $('vsFileDropLabel').textContent = 'ফাইল বেছে নিন (MP3, WAV, M4A)';
      $('vsPreviewPlayer').src = URL.createObjectURL(vsRecordedBlob);
      $('vsPreviewBox').classList.remove('hidden');
      showToast('রেকর্ডিং সম্পন্ন! এবার "কণ্ঠস্বর সংরক্ষণ ও ক্লোন করুন" চাপুন।');
    };

    vsMediaRecorder.start();
    vsTimerSec = 0;
    $('vsRecordTimer').textContent = '00:00';
    $('vsRecordBtn').classList.add('recording');
    $('vsRecordBtnText').textContent = 'রেকর্ড বন্ধ করুন';

    vsTimerInt = setInterval(() => {
      vsTimerSec += 1;
      const m = String(Math.floor(vsTimerSec / 60)).padStart(2, '0');
      const s = String(vsTimerSec % 60).padStart(2, '0');
      $('vsRecordTimer').textContent = `${m}:${s}`;
    }, 1000);
  } catch {
    showToast('মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি। অডিও ফাইল আপলোড করুন।', true);
  }
});

$('vsAudioFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  vsRecordedBlob = null;
  $('vsFileDropLabel').textContent = `নির্বাচিত: ${file.name}`;
  $('vsPreviewPlayer').src = URL.createObjectURL(file);
  $('vsPreviewBox').classList.remove('hidden');
});

$('vsSaveSampleBtn').addEventListener('click', async () => {
  const fileInput = $('vsAudioFile');
  const formData = new FormData();
  if (fileInput.files && fileInput.files[0]) {
    formData.append('audio', fileInput.files[0]);
  } else if (vsRecordedBlob) {
    formData.append('audio', vsRecordedBlob, `admin-voice-${Date.now()}.webm`);
  } else {
    showToast('প্রথমে ১ মিনিটের বক্তব্য রেকর্ড বা আপলোড করুন।', true);
    return;
  }

  const btn = $('vsSaveSampleBtn');
  btn.disabled = true;
  btn.textContent = 'সংরক্ষণ ও ক্লোন হচ্ছে...';
  try {
    const res = await apiFetch('/api/admin/voice-studio/sample', {
      method: 'POST',
      body: formData,
    });
    showToast(res.message || 'কণ্ঠস্বর সংরক্ষিত হয়েছে!');
    await loadVoiceStudio();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'কণ্ঠস্বর সংরক্ষণ ও ক্লোন করুন';
  }
});

$('vsGenerateAllBtn').addEventListener('click', async () => {
  const btn = $('vsGenerateAllBtn');
  btn.disabled = true;
  btn.textContent = 'অডিও তৈরি হচ্ছে...';
  try {
    const res = await apiFetch('/api/admin/voice-studio/generate-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 15 }),
    });
    showToast(res.message || 'অডিও তৈরি সম্পন্ন!');
    await loadAllData();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'সব শব্দের অডিও তৈরি করুন';
  }
});

// Init
initLetterFilter();
checkSession();
