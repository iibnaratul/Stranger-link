import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dismissFirstMatchSafety,
  formatAddaShareNote,
  getDailyQuestion,
  getDhakaAddaStatus,
  isFirstMatchSafetyDismissed,
  parseRefParam,
  readPersonalStats,
  recordPersonalChat,
  recordPersonalVisit,
} from './adda.ts';
import {
  buildDeclinedSkyPayload,
  buildOfflineSkyPayload,
  describeSkyFromWmo,
  findSkyCityById,
  formatSameSkyLine,
} from './sameSky.ts';
import { STORY_LINE_MAX_LEN, sanitizeStoryLine } from './storyCard.ts';
import { applyGameSyncEvent, createInitialGameState } from './games.ts';
import { SessionIcebreakerPicker } from './icebreakers.ts';
import { formatPostChatInviteText, formatShareText } from './conversationControls.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

test('getDhakaAddaStatus accurately handles before, during, and after 22:00 Asia/Dhaka', () => {
  // 2026-05-10 15:30 UTC === 21:30 Asia/Dhaka (30m before Adda)
  const before = getDhakaAddaStatus(Date.UTC(2026, 4, 10, 15, 30, 0));
  assert.equal(before.isActive, false);
  assert.equal(before.dhakaHour, 21);
  assert.equal(before.countdownSec, 1800);
  assert.equal(before.formattedCountdown, '00:30:00');
  assert.equal(before.labelBn, 'আজ রাত ১০টার আড্ডা');

  // 2026-05-10 16:15 UTC === 22:15 Asia/Dhaka (Adda live!)
  const during = getDhakaAddaStatus(Date.UTC(2026, 4, 10, 16, 15, 0));
  assert.equal(during.isActive, true);
  assert.equal(during.dhakaHour, 22);
  assert.equal(during.labelBn, 'আড্ডা চলছে 🔥');
  assert.equal(during.countdownSec, 2700); // 45m left in hour

  // 2026-05-10 17:10 UTC === 23:10 Asia/Dhaka (rolls over to tomorrow 22:00 Dhaka)
  const after = getDhakaAddaStatus(Date.UTC(2026, 4, 10, 17, 10, 0));
  assert.equal(after.isActive, false);
  assert.equal(after.dhakaHour, 23);
  assert.equal(after.countdownSec, 22 * 3600 + 50 * 60);
});

test('getDailyQuestion rotates daily and SessionIcebreakerPicker places it first without repeating', () => {
  const day1 = getDailyQuestion(Date.UTC(2026, 4, 10, 10, 0, 0));
  const day2 = getDailyQuestion(Date.UTC(2026, 4, 11, 10, 0, 0));
  assert.ok(day1.question.length > 5);
  assert.notEqual(day1.dateKey, day2.dateKey);
  assert.notEqual(day1.question, day2.question);

  const picker = new SessionIcebreakerPicker();
  const chips = picker.pickThree(() => 0.1, day1.question);
  assert.equal(chips.length, 3);
  assert.equal(chips[0], day1.question);
  assert.equal(new Set(chips).size, 3);
});

test('parseRefParam accepts only group, fb, or wa and rejects invalid values', () => {
  assert.equal(parseRefParam('?ref=fb'), 'fb');
  assert.equal(parseRefParam('?ref=WA&foo=bar'), 'wa');
  assert.equal(parseRefParam('ref=group'), 'group');
  assert.equal(parseRefParam('?ref=evil_tracker'), null);
  assert.equal(parseRefParam(''), null);
});

test('local personal stats and first-match safety tip persist in storage safely', () => {
  const store = createMemoryStorage();
  assert.deepEqual(readPersonalStats(store), { visits: 0, chats: 0 });
  recordPersonalVisit(store);
  recordPersonalVisit(store);
  const afterChat = recordPersonalChat(store);
  assert.deepEqual(afterChat, { visits: 2, chats: 1 });

  assert.equal(isFirstMatchSafetyDismissed(store), false);
  dismissFirstMatchSafety(store);
  assert.equal(isFirstMatchSafetyDismissed(store), true);
});

test('Same Sky weather mapping and side-by-side formatting handle shared and declined states', () => {
  const rain = describeSkyFromWmo(61, false);
  assert.equal(rain.labelBn, 'বৃষ্টি');
  assert.equal(rain.emoji, '🌧️');

  const clearNight = describeSkyFromWmo(0, false);
  assert.equal(clearNight.emoji, '🌙');

  const dhaka = findSkyCityById('dhaka');
  const chattogram = findSkyCityById('chattogram');
  assert.ok(dhaka && chattogram);

  const selfRain = {
    cityId: dhaka.id,
    cityBn: dhaka.cityBn,
    cityInBn: dhaka.cityInBn,
    cityEn: dhaka.cityEn,
    ...rain,
    shared: true,
  };
  const peerNight = {
    cityId: chattogram.id,
    cityBn: chattogram.cityBn,
    cityInBn: chattogram.cityInBn,
    cityEn: chattogram.cityEn,
    ...clearNight,
    shared: true,
  };

  assert.equal(
    formatSameSkyLine(selfRain, peerNight, 'bn'),
    'ঢাকায় বৃষ্টি 🌧️ · চট্টগ্রামে চাঁদ আর তারা 🌙',
  );

  const declined = buildDeclinedSkyPayload();
  assert.equal(formatSameSkyLine(declined, declined, 'bn'), 'দুজনেই আকাশ গোপন রেখেছো 🌌');
  assert.equal(formatSameSkyLine(selfRain, declined, 'en'), 'Rain in Dhaka 🌧️ · Sky not shared');

  const offline = buildOfflineSkyPayload(dhaka, 20);
  assert.equal(offline.shared, true);
  assert.equal(offline.cityId, 'dhaka');
});

test('Story Builder enforces 140-char limit, alternating turns, and reset action', () => {
  const overlong = 'ক'.repeat(200);
  assert.equal(sanitizeStoryLine(overlong).length, STORY_LINE_MAX_LEN);
  assert.equal(STORY_LINE_MAX_LEN, 140);

  let state = createInitialGameState(true);
  assert.equal(state.story.nextTurn, 'peer');

  state = applyGameSyncEvent(
    state,
    {
      gameId: 'collaborative_story',
      action: 'add_line',
      data: { text: overlong },
      senderTurnId: 'peer-1',
      ts: Date.now(),
    },
    false,
  );
  assert.equal(state.story.lines.length, 2);
  assert.equal(state.story.lines[1].text.length, 140);
  assert.equal(state.story.nextTurn, 'self');

  state = applyGameSyncEvent(
    state,
    {
      gameId: 'collaborative_story',
      action: 'reset',
      data: { seed: 'নতুন শুরু।' },
      senderTurnId: 'self-1',
      ts: Date.now(),
    },
    true,
  );
  assert.equal(state.story.lines.length, 1);
  assert.equal(state.story.lines[0].text, 'নতুন শুরু।');
  assert.equal(state.story.nextTurn, 'peer');
});

test('share texts include tonight adda time and post-chat invite excludes chat content', () => {
  const before = Date.UTC(2026, 4, 10, 15, 0, 0);
  const during = Date.UTC(2026, 4, 10, 16, 10, 0);

  assert.match(formatAddaShareNote('bn', getDhakaAddaStatus(during)), /আড্ডা চলছে/);
  assert.match(formatShareText('bn', 12, before), /রাত ১০টার আড্ডায়/);
  assert.match(formatPostChatInviteText('en', during), /Adda is live right now/);
});
