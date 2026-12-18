import test from 'node:test';
import assert from 'node:assert/strict';
import { SpamTracker, moderateText } from './moderation';

test('moderateText detects English, Bangla, and Banglish threats/harassment', () => {
  const en = moderateText('I will find you and hurt you');
  assert.equal(en.flagged, true);
  assert.equal(en.severity, 'critical');

  const bn = moderateText('তোমাকে মেরে ফেলব');
  assert.equal(bn.flagged, true);
  assert.equal(bn.severity, 'critical');

  const banglish = moderateText('tui bokachoda nude pathao');
  assert.equal(banglish.flagged, true);
  assert.equal(banglish.severity, 'critical');
});

test('moderateText detects Bangladesh phone numbers, URLs, and repeated spam', () => {
  const phone = moderateText('Call me at +8801712345678');
  assert.equal(phone.flagged, true);
  assert.ok(phone.categories.includes('Phone Number'));

  const link = moderateText('Check https://bit.ly/something', 'strict');
  assert.equal(link.flagged, true);
  assert.equal(link.severity, 'warning');

  const tracker = new SpamTracker();
  assert.equal(moderateText('hey', 'standard', tracker).flagged, false);
  assert.equal(moderateText('hey', 'standard', tracker).flagged, false);
  const third = moderateText('hey', 'standard', tracker);
  assert.equal(third.flagged, true);
  assert.ok(third.categories.includes('Spam / Flood'));
});
