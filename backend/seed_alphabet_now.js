const alphabetWords = require('./alphabet_words');

const BASE_URL = 'http://localhost:3000';

async function seedLiveServer() {
  // 1. Login as admin
  const loginRes = await fetch(`${BASE_URL}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' }),
  });

  if (!loginRes.ok) {
    throw new Error('অ্যাডমিন লগইন ব্যর্থ হয়েছে।');
  }
  const { token } = await loginRes.json();

  // 2. Fetch existing words to avoid duplicates
  const existingRes = await fetch(`${BASE_URL}/api/words`);
  const existingWords = await existingRes.json();
  const existingSet = new Set(existingWords.map((w) => w.word.trim()));

  let added = 0;
  let skipped = 0;

  for (const item of alphabetWords) {
    if (existingSet.has(item.word.trim())) {
      skipped++;
      continue;
    }

    const res = await fetch(`${BASE_URL}/api/admin/words`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(item),
    });

    if (res.ok) {
      added++;
      existingSet.add(item.word.trim());
    } else {
      const err = await res.text();
      console.error(`Failed to add ${item.word}:`, err);
    }
  }

  console.log(`Done! Added: ${added}, Skipped (already existed): ${skipped}, Total in DB: ${existingSet.size}`);
}

seedLiveServer().catch((err) => {
  console.error(err);
  process.exit(1);
});
