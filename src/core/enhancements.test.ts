import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEATURED_STARTERS,
  ICEBREAKER_POOL,
  SessionIcebreakerPicker,
} from './icebreakers';
import {
  MessageSpamGuard,
  buildShareUrls,
  detectPersonalInfoBeforeSend,
  formatShareText,
  normalizeBanglaDigits,
} from './conversationControls';
import { moderateText } from './moderation';

test('Icebreaker pool has 50+ unique starters and never repeats within a session', () => {
  assert.ok(ICEBREAKER_POOL.length >= 50, `Expected 50+ icebreakers, got ${ICEBREAKER_POOL.length}`);
  const unique = new Set(ICEBREAKER_POOL);
  assert.equal(unique.size, ICEBREAKER_POOL.length, 'Icebreaker pool must have zero duplicates');

  for (const starter of FEATURED_STARTERS) {
    assert.ok(unique.has(starter), `Featured starter missing from pool: ${starter}`);
  }

  const picker = new SessionIcebreakerPicker();
  const seen = new Set<string>();
  for (let round = 0; round < 10; round++) {
    const trio = picker.pickThree();
    assert.equal(trio.length, 3);
    for (const item of trio) {
      assert.equal(seen.has(item), false, `Repeated icebreaker within session: ${item}`);
      seen.add(item);
    }
  }
});

test('PII detector flags Bangla & English bKash/phone, social links, emails, and addresses without blocking casual text', () => {
  assert.equal(normalizeBanglaDigits('০১৭১২৩৪৫৬৭৮'), '01712345678');

  // Bangla-digit phone / bKash
  const bnBkash = detectPersonalInfoBeforeSend('আমার বিকাশ নাম্বার ০১৭১২-৩৪৫৬৭৮');
  assert.equal(bnBkash.detected, true);
  assert.ok(bnBkash.reasons.some((r) => r.toLowerCase().includes('bkash')));

  // English-digit bKash / mobile
  const enPhone = detectPersonalInfoBeforeSend('text me on 01811223344');
  assert.equal(enPhone.detected, true);

  // Facebook & Instagram links
  assert.equal(detectPersonalInfoBeforeSend('add me fb.com/someuser123').detected, true);
  assert.equal(detectPersonalInfoBeforeSend('https://instagram.com/someone').detected, true);

  // Address heuristics
  assert.equal(detectPersonalInfoBeforeSend('My place is House 12 Road 5 Dhanmondi').detected, true);
  assert.equal(detectPersonalInfoBeforeSend('বাসা ১২ রোড ৪ মিরপুর').detected, true);

  // Casual Bangla/Banglish/English chat must NOT false-positive
  assert.equal(detectPersonalInfoBeforeSend('আজকের দিন কেমন গেল?').detected, false);
  assert.equal(detectPersonalInfoBeforeSend('raat jege ki korcho?').detected, false);
  assert.equal(detectPersonalInfoBeforeSend('Hope your evening is calm and peaceful').detected, false);

  // Moderation also detects Bangla digits phone number
  const modBn = moderateText('call ০১৯১১০০০০১১');
  assert.equal(modBn.flagged, true);
  assert.ok(modBn.categories.includes('Phone Number'));
});

test('MessageSpamGuard applies progressive cooldowns for repeated messages and link flooding', () => {
  const guard = new MessageSpamGuard();
  const t0 = 1_000_000;

  // Repeated identical messages trigger progressive cooldown
  assert.equal(guard.check('hello there', t0).allowed, true);
  assert.equal(guard.check('hello there', t0 + 500).allowed, true);
  const block1 = guard.check('hello there', t0 + 1000);
  assert.equal(block1.allowed, false);
  assert.ok(block1.cooldownSec >= 3);

  // Wait past first cooldown; second violation doubles cooldown
  const afterCooldown = t0 + 1000 + block1.cooldownSec * 1000 + 100;
  const block2 = guard.check('hello there', afterCooldown);
  assert.equal(block2.allowed, false);
  assert.ok(block2.cooldownSec > block1.cooldownSec);

  // Link flooding guard
  const linkGuard = new MessageSpamGuard();
  assert.equal(linkGuard.check('check https://a.example', t0).allowed, true);
  assert.equal(linkGuard.check('check https://b.example', t0 + 500).allowed, true);
  assert.equal(linkGuard.check('check https://c.example', t0 + 1000).allowed, true);
  const linkBlocked = linkGuard.check('check https://d.example', t0 + 1500);
  assert.equal(linkBlocked.allowed, false);
});

test('Share helpers produce Bangla text with live count and valid WhatsApp/Facebook URLs', () => {
  const text = formatShareText('bn', 12);
  assert.ok(text.includes('12'));
  assert.ok(text.includes('STRANGER//LINK'));

  const urls = buildShareUrls(text, 'https://example.com');
  assert.ok(urls.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(urls.facebook.startsWith('https://www.facebook.com/sharer/sharer.php?'));
});
