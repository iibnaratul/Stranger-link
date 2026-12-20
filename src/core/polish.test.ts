import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLEAN_RESET_WINDOW_MS,
  dismissReportThankYou,
  formatBanCountdownBn,
  getActiveBanRemainingSec,
  markReportSubmittedForNextVisit,
  promoteReportThankYouOnVisit,
  recordSafetySlip,
} from './safetyPolicy';
import {
  CHAT_BACKUP_TTL_MS,
  clearChatBackup,
  restoreChatBackup,
  saveChatBackup,
} from './ephemeralBackup';
import { detectPersonalInfoBeforeSend } from './conversationControls';
import { buildSharedInterestIcebreaker } from './icebreakers';
import type { EphemeralMessage } from './types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('Safety policy: first minor slip warns with exact excerpt, repeat in 30d pauses, clean reset after 30d', () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;

  const first = recordSafetySlip('minor', 'আমার নাম্বার 01712345678', 'Phone number', t0, storage);
  assert.equal(first.action, 'warning');
  assert.equal(first.cooldownSec, 0);
  assert.match(first.messageBn, /01712345678/);
  assert.equal(getActiveBanRemainingSec(t0, storage), 0);

  const second = recordSafetySlip('minor', 'fb id dao', 'Social ID', t0 + 10_000, storage);
  assert.equal(second.action, 'ban');
  assert.ok(second.cooldownSec > 0);
  assert.ok(getActiveBanRemainingSec(t0 + 10_000, storage) > 0);
  assert.match(formatBanCountdownBn(125), /02:05/);

  // After 30 clean days, strike count resets to 1st warning again
  const tAfterClean = t0 + 10_000 + CLEAN_RESET_WINDOW_MS + 1000;
  assert.equal(getActiveBanRemainingSec(tAfterClean, storage), 0);
  const fresh = recordSafetySlip('minor', 'insta link?', 'Social ID', tAfterClean, storage);
  assert.equal(fresh.action, 'warning');
  assert.equal(fresh.strikes, 1);
});

test('Safety policy: serious slip triggers immediate strict pause', () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;
  const res = recordSafetySlip('serious', 'harmful threat', 'Threat', t0, storage);
  assert.equal(res.action, 'ban');
  assert.ok(res.cooldownSec >= 30 * 60);
});

test('Report thank-you flag appears only on the next visit', () => {
  const storage = createMemoryStorage();
  assert.equal(promoteReportThankYouOnVisit(storage), false);

  markReportSubmittedForNextVisit(storage);
  // Next visit promotes pending -> show
  assert.equal(promoteReportThankYouOnVisit(storage), true);
  dismissReportThankYou(storage);
  assert.equal(promoteReportThankYouOnVisit(storage), false);
});

test('Ephemeral chat backup saves text only, expires after 2 minutes, and clears instantly', () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;
  const msgs: EphemeralMessage[] = [
    {
      id: 'm1',
      sender: 'self',
      kind: 'text',
      text: 'হ্যালো বন্ধু',
      createdAt: t0,
      expiration: '1m',
      reactions: [],
      deliveryState: 'sent',
    },
    {
      id: 'm2',
      sender: 'peer',
      kind: 'photo',
      createdAt: t0 + 1000,
      expiration: 'view_once',
      reactions: [],
      deliveryState: 'delivered',
    },
  ];

  saveChatBackup('room-1', 'রাতজাগা-৪২', msgs, t0, storage);
  const restored = restoreChatBackup(t0 + 30_000, storage);
  assert.ok(restored);
  assert.equal(restored.peerAlias, 'রাতজাগা-৪২');
  assert.equal(restored.messages.length, 1);
  assert.equal(restored.messages[0].text, 'হ্যালো বন্ধু');

  // Auto-expires after 2 minutes
  assert.equal(restoreChatBackup(t0 + CHAT_BACKUP_TTL_MS + 1000, storage), null);

  // Instant wipe
  saveChatBackup('room-1', 'রাতজাগা-৪২', msgs, t0, storage);
  clearChatBackup(storage);
  assert.equal(restoreChatBackup(t0 + 1000, storage), null);
});

test('Enhanced PII/ID detector blocks obfuscated contact details and asks, allows casual numbers', () => {
  const blockedSamples = [
    'call me 017 1234 5678',
    '০১৭১২৩৪৫৬৭৮',
    'zero one seven one two three four five six seven eight',
    'my email is test (at) gmail dot com',
    'give me your fb id please',
    'তোমার ইনস্টা আইডি দাও',
    'whatsapp number dao',
    'check https://example.com',
  ];
  for (const sample of blockedSamples) {
    const res = detectPersonalInfoBeforeSend(sample);
    assert.equal(res.detected, true, `Expected blocked for: ${sample}`);
  }

  const allowedSamples = [
    'I am 22 years old',
    'আজ রাত ২টা বাজে ঘুম আসছে না',
    'cha er dam 50 taka',
    'See you in 2026 maybe',
    'I watched 3 movies today',
  ];
  for (const sample of allowedSamples) {
    const res = detectPersonalInfoBeforeSend(sample);
    assert.equal(res.detected, false, `Expected allowed for: ${sample}`);
  }
});

test('Shared interest icebreaker returns tailored Bangla starter or null when empty', () => {
  assert.equal(buildSharedInterestIcebreaker([]), null);
  const starter = buildSharedInterestIcebreaker(['music']);
  assert.ok(typeof starter === 'string' && starter.length > 5);
  const custom = buildSharedInterestIcebreaker(['astrophysics']);
  assert.ok(custom && custom.includes('astrophysics'));
});
