import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InMemoryFeedStore,
  validateImageDataUrl,
  verifyAdminBearerToken,
} from './feedStore';
import { FEED_POST_TTL_MS } from '../src/core/feed';

test('InMemoryFeedStore handles create, search, private shunlam, 24h expiry, and aggregates', () => {
  const store = new InMemoryFeedStore(undefined, 1_700_000_000_000);
  const now = 1_700_000_000_000;

  const p1 = store.createPost({
    authorKey: 'author_key_one_1234',
    ipHash: 'ip_a',
    alias: 'রাতজাগা-৪২',
    mood: 'আজ শুধু শুনতে এসেছি',
    text: 'রাতের আকাশ আজ খুব শান্ত লাগছে।',
    isDailyAnswer: true,
    dailyQuestionText: 'আজকের প্রশ্ন?',
    now,
  });
  assert.equal(p1.ok, true);
  assert.equal(p1.post?.shunlamCount, 0);

  // Non-author cannot see shunlamCount
  const otherRef = store.deriveAuthorRef('author_key_two_5678');
  const toggleRes = store.toggleShunlam(p1.post!.id, otherRef, now + 100);
  assert.equal(toggleRes.ok, true);
  assert.equal(toggleRes.active, true);

  const publicList = store.listPosts({ viewerAuthorRef: otherRef, now: now + 200 });
  assert.equal(publicList.length, 1);
  assert.equal(publicList[0].shunlamCount, undefined);
  assert.equal(publicList[0].hasShunlamByMe, true);

  // Author sees private shunlamCount = 1
  const authorRef = store.deriveAuthorRef('author_key_one_1234');
  const authorList = store.listPosts({ viewerAuthorRef: authorRef, now: now + 200 });
  assert.equal(authorList[0].shunlamCount, 1);

  // Keyword search
  assert.equal(store.listPosts({ query: 'আকাশ', now: now + 200 }).length, 1);
  assert.equal(store.listPosts({ query: 'নেইএমনশব্দ', now: now + 200 }).length, 0);

  // PII blocked server-side (Bangla digits)
  const badPii = store.createPost({
    authorKey: 'author_key_two_5678',
    ipHash: 'ip_b',
    alias: 'মেঘলাদিন-১১',
    mood: '',
    text: 'বিকাশ ০১৭১২৩৪৫৬৭৮',
    now,
  });
  assert.equal(badPii.ok, false);
  assert.equal(badPii.status, 400);

  // Aggregate counters
  store.recordVisitor('v1', now);
  store.recordVisitor('v2', now);
  assert.deepEqual(store.getAggregateStats(now), {
    postsToday: 1,
    reportsToday: 0,
    hidesToday: 0,
    feedVisitorsToday: 2,
  });

  // 24h auto-expiry removes post cleanly
  assert.equal(store.listPosts({ now: now + FEED_POST_TTL_MS + 1000 }).length, 0);
});

test('InMemoryFeedStore enforces 5/hour rate limit and 3 distinct reports auto-hide', () => {
  const store = new InMemoryFeedStore(undefined, 1_700_000_000_000);
  const now = 1_700_000_000_000;
  let lastId = '';

  for (let i = 0; i < 5; i++) {
    const res = store.createPost({
      authorKey: 'rate_test_author_123',
      ipHash: 'ip_rate',
      alias: 'কফিরকাপ-১০',
      mood: '',
      text: `টেস্ট পোস্ট নম্বর ${i + 1}`,
      now: now + i * 1000,
    });
    assert.equal(res.ok, true);
    lastId = res.post!.id;
  }
  const sixth = store.createPost({
    authorKey: 'rate_test_author_123',
    ipHash: 'ip_rate',
    alias: 'কফিরকাপ-১০',
    mood: '',
    text: 'ষষ্ঠ পোস্ট ব্লক হওয়া উচিত',
    now: now + 6000,
  });
  assert.equal(sixth.ok, false);
  assert.equal(sixth.status, 429);

  // Same reporter reporting 3 times counts as 1
  store.reportPost(lastId, 'rep_1', 'Spam', '', now);
  store.reportPost(lastId, 'rep_1', 'Spam', '', now);
  assert.equal(store.listPosts({ now }).length, 5);

  // 2nd distinct reporter
  store.reportPost(lastId, 'rep_2', 'Harassment', '', now);
  assert.equal(store.listPosts({ now }).length, 5);

  // 3rd distinct reporter auto-hides post
  const third = store.reportPost(lastId, 'rep_3', 'Abuse', '', now);
  assert.equal(third.autoHidden, true);
  assert.equal(store.listPosts({ now }).length, 4);
  assert.equal(store.getAggregateStats(now).hidesToday, 1);
  assert.equal(store.getAggregateStats(now).reportsToday, 3);

  // Admin restore brings post back, delete removes permanently
  const restore = store.applyAdminAction(lastId, 'restore', now);
  assert.equal(restore.ok, true);
  assert.equal(store.listPosts({ now }).length, 5);

  const del = store.applyAdminAction(lastId, 'delete', now);
  assert.equal(del.ok, true);
  assert.equal(store.listPosts({ now }).length, 4);
});

test('validateImageDataUrl rejects fake headers and verifyAdminBearerToken guards strong ADMIN_TOKEN with uniform 404', () => {
  const fakePng = `data:image/png;base64,${Buffer.from('not-really-a-png-file').toString('base64')}`;
  assert.equal(validateImageDataUrl(fakePng).ok, false);
  assert.equal(validateImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').ok, false);

  const strongSecret = 'z9!Q2#wE4$rT6%yU8^iO0&pA1*sD3(fG5)';
  assert.equal(verifyAdminBearerToken('Bearer secret', '').status, 404);
  assert.equal(verifyAdminBearerToken('Bearer short', 'short').status, 404);
  assert.equal(verifyAdminBearerToken('Bearer wrong', strongSecret).status, 404);
  assert.equal(verifyAdminBearerToken(`Bearer ${strongSecret}`, strongSecret).ok, true);
});
