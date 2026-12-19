import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_ALIAS_REROLLS_PER_DAY,
  clearAllLocalData,
  generateDailyAlias,
  getDhakaDateKey,
  getNightAddaStatus,
  loadOrRotateDailyIdentity,
  parseMockHourFromSearch,
  pruneSavedPostIds,
  readAppSettings,
  readFeedDraft,
  rerollDailyAlias,
  saveAppSettings,
  saveFeedDraft,
  type StorageLike,
} from './identity';
import { validateFeedPostText } from './feed';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

test('daily anonymous alias persists within same Dhaka day and rotates next day', () => {
  const storage = createMemoryStorage();
  const day1 = Date.UTC(2026, 11, 19, 10, 0, 0); // 16:00 Dhaka
  const id1 = loadOrRotateDailyIdentity(day1, storage);
  assert.match(id1.alias, /-[০-৯]{2,3}$/);
  assert.equal(id1.dateKey, getDhakaDateKey(day1));

  // Same day returns identical alias and authorKey
  const id1Again = loadOrRotateDailyIdentity(day1 + 3_600_000, storage);
  assert.equal(id1Again.alias, id1.alias);
  assert.equal(id1Again.authorKey, id1.authorKey);

  // Next Dhaka day rotates both alias and authorKey cleanly
  const day2 = Date.UTC(2026, 11, 19, 19, 0, 0); // 01:00 Dhaka next day
  const id2 = loadOrRotateDailyIdentity(day2, storage);
  assert.notEqual(id2.dateKey, id1.dateKey);
  assert.notEqual(id2.authorKey, id1.authorKey);
  assert.equal(id2.rerollsUsed, 0);
});

test('alias reroll enforces max 3 rerolls per day', () => {
  const storage = createMemoryStorage();
  const now = Date.UTC(2026, 11, 19, 10, 0, 0);
  let id = loadOrRotateDailyIdentity(now, storage);
  for (let i = 1; i <= MAX_ALIAS_REROLLS_PER_DAY; i++) {
    const res = rerollDailyAlias(id, now, storage);
    assert.equal(res.ok, true);
    assert.equal(res.remaining, MAX_ALIAS_REROLLS_PER_DAY - i);
    id = res.identity;
  }
  const blocked = rerollDailyAlias(id, now, storage);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(generateDailyAlias(id.alias).length > 3);
});

test('night adda mode activates strictly between 22:00 and 01:59 Asia/Dhaka', () => {
  // 21:59 Dhaka = 15:59 UTC
  assert.equal(getNightAddaStatus(Date.UTC(2026, 11, 19, 15, 59)).isNightAdda, false);
  // 22:00 Dhaka = 16:00 UTC
  assert.equal(getNightAddaStatus(Date.UTC(2026, 11, 19, 16, 0)).isNightAdda, true);
  // 01:30 Dhaka = 19:30 UTC
  assert.equal(getNightAddaStatus(Date.UTC(2026, 11, 19, 19, 30)).isNightAdda, true);
  // 02:00 Dhaka = 20:00 UTC
  assert.equal(getNightAddaStatus(Date.UTC(2026, 11, 19, 20, 0)).isNightAdda, false);
  // Mock hour override
  assert.equal(getNightAddaStatus(Date.now(), 23).isNightAdda, true);
  assert.equal(parseMockHourFromSearch('?mockHour=23'), 23);
  assert.equal(parseMockHourFromSearch('?mockHour=29'), null);
});

test('feed validator blocks phone numbers, Bangla-digit bKash numbers, and links while allowing casual posts', () => {
  assert.equal(validateFeedPostText('আজকে বৃষ্টির রাতে চা খেতে ইচ্ছা করছে।').ok, true);
  assert.equal(validateFeedPostText('আমার নাম্বার 01712345678 কল করো').ok, false);
  assert.equal(validateFeedPostText('বিকাশ ০১৭১২৩৪৫৬৭৮ এ পাঠাও').ok, false);
  assert.equal(validateFeedPostText('Visit https://example.com now').ok, false);
  assert.equal(validateFeedPostText('a'.repeat(281)).ok, false);
});

test('saved posts prune expired entries, drafts persist, and clearAllLocalData wipes strangerlink keys only', () => {
  const storage = createMemoryStorage();
  storage.setItem('other_app_key', 'keep-me');
  saveFeedDraft('অসমাপ্ত লেখা', storage);
  assert.equal(readFeedDraft(storage), 'অসমাপ্ত লেখা');

  saveAppSettings(
    {
      themeIntensity: 'vivid',
      reducedMotion: true,
      dataSaver: true,
      notifyAdda: false,
      notifyMatch: true,
      notifyShunlam: false,
    },
    storage,
  );
  const loaded = readAppSettings(storage);
  assert.equal(loaded.themeIntensity, 'vivid');
  assert.equal(loaded.reducedMotion, true);
  assert.equal(loaded.dataSaver, true);

  assert.deepEqual(pruneSavedPostIds(['p1', 'p2', 'p3'], new Set(['p2'])), ['p2']);

  const removed = clearAllLocalData(storage);
  assert.ok(removed >= 2);
  assert.equal(readFeedDraft(storage), '');
  assert.equal(storage.getItem('other_app_key'), 'keep-me');
});
