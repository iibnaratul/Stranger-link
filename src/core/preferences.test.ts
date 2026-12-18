import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGE_18_STORAGE_KEY,
  createDefaultPreferences,
  prepareQuickStartPreferences,
  readAge18Accepted,
  saveAge18Accepted,
  validatePreferencesForQueue,
} from './preferences';

test('Default preferences use Any language and non-blocking values for fast global matching', () => {
  const defaults = createDefaultPreferences();
  assert.equal(defaults.ageConfirmed18Plus, false);
  assert.equal(defaults.language, 'Any language');
  assert.equal(defaults.locationMode, 'anywhere');
});

test('prepareQuickStartPreferences confirms 18+ and prevents incomplete optional country from blocking queue', () => {
  const withEmptyCountry = {
    ...createDefaultPreferences(false),
    mood: 'Thoughtful' as const,
    locationMode: 'manual_country' as const,
    countryCode: '',
  };
  const ready = prepareQuickStartPreferences(withEmptyCountry);
  assert.equal(ready.ageConfirmed18Plus, true);
  assert.equal(ready.mood, 'Thoughtful');
  assert.equal(ready.locationMode, 'anywhere');
  assert.equal(validatePreferencesForQueue(ready).valid, true);

  const withValidCountry = {
    ...createDefaultPreferences(false),
    locationMode: 'same_country' as const,
    countryCode: 'BD',
  };
  const readyCountry = prepareQuickStartPreferences(withValidCountry);
  assert.equal(readyCountry.locationMode, 'same_country');
  assert.equal(readyCountry.countryCode, 'BD');
});

test('Age 18+ localStorage helpers handle unavailable storage gracefully', () => {
  assert.equal(readAge18Accepted(), false);
  assert.doesNotThrow(() => saveAge18Accepted());
  assert.equal(AGE_18_STORAGE_KEY, 'strangerlink_age_18_confirmed_v1');
});
