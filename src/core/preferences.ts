import type {
  AgeBracket,
  FeelingOption,
  IntentionOption,
  LanguageOption,
  LocationMode,
  MatchingMode,
  MoodOption,
  SafetySettings,
  UserPreferences,
} from './types';

export const AGE_BRACKETS: AgeBracket[] = ['18-24', '25-34', '35-44', '45+'];

export const MOOD_OPTIONS: MoodOption[] = [
  'Happy',
  'Sad',
  'Bored',
  'Curious',
  'Relaxed',
  'Excited',
  'Thoughtful',
  'Lonely',
];

export const FEELING_OPTIONS: FeelingOption[] = [
  'Calm',
  'Restless',
  'Hopeful',
  'Overwhelmed',
  'Reflective',
  'Playful',
  'Grateful',
  'Stressed',
];

export const INTENTION_OPTIONS: IntentionOption[] = [
  'Casual conversation',
  'Deep conversation',
  'Make someone smile',
  'Practice a language',
  'Discuss ideas',
  'Share experiences',
  'Play games',
  'Just listen',
];

export const LOCATION_MODES: Array<{ value: LocationMode; label: string }> = [
  { value: 'anywhere', label: 'Anywhere in the world' },
  { value: 'same_country', label: 'Same country' },
  { value: 'same_region', label: 'Same region' },
  { value: 'manual_country', label: 'Manually selected country' },
];

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  'English',
  'বাংলা',
  'Banglish',
  'Hindi',
  'Arabic',
  'Any language',
];

export const MATCHING_MODES: Array<{ value: MatchingMode; label: string; hint: string }> = [
  { value: 'mood_compatible', label: 'Mood-compatible', hint: 'Balances mood, age, and intention' },
  { value: 'same_interest', label: 'Same-interest', hint: 'Prioritizes overlapping topics' },
  { value: 'random_global', label: 'Random global', hint: 'Fastest match across regions' },
  { value: 'language_practice', label: 'Language-practice', hint: 'Matches language goals' },
  { value: 'deep_talk', label: 'Deep-talk', hint: 'Thoughtful & reflective peers' },
  { value: 'casual', label: 'Casual', hint: 'Light, easygoing conversations' },
  { value: 'game_mode', label: 'Game mode', hint: 'Peers ready for mini-games' },
];

export const MAX_INTERESTS = 6;

export const SUGGESTED_INTERESTS = [
  'music',
  'technology',
  'books',
  'philosophy',
  'movies',
  'coding',
  'travel',
  'gaming',
  'art',
  'late-night thoughts',
  'cricket',
  'food',
];

export const INTEREST_LABELS_BN: Record<string, string> = {
  music: 'গান',
  technology: 'প্রযুক্তি',
  books: 'বই',
  philosophy: 'দর্শন',
  movies: 'সিনেমা',
  coding: 'কোডিং',
  travel: 'ভ্রমণ',
  gaming: 'গেমিং',
  art: 'আর্ট',
  'late-night thoughts': 'রাতজাগা চিন্তা',
  cricket: 'ক্রিকেট',
  food: 'খাবার',
};

export const REGION_OPTIONS = [
  'South Asia',
  'Southeast Asia',
  'East Asia',
  'Middle East',
  'Europe',
  'North America',
  'Latin America',
  'Africa',
  'Oceania',
];

export const COUNTRY_OPTIONS = [
  { code: 'BD', name: 'Bangladesh' },
  { code: 'IN', name: 'India' },
  { code: 'PK', name: 'Pakistan' },
  { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'CA', name: 'Canada' },
  { code: 'DE', name: 'Germany' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'SG', name: 'Singapore' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'AU', name: 'Australia' },
  { code: 'JP', name: 'Japan' },
];

export const AGE_18_STORAGE_KEY = 'strangerlink_age_18_confirmed_v1';

export function readAge18Accepted(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(AGE_18_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAge18Accepted(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(AGE_18_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors in restricted/private browsers
  }
}

export function createDefaultPreferences(ageConfirmed = false): UserPreferences {
  return {
    ageBracket: '18-24',
    ageConfirmed18Plus: ageConfirmed,
    mood: 'Curious',
    feeling: 'Calm',
    intention: 'Casual conversation',
    locationMode: 'anywhere',
    countryCode: '',
    region: 'South Asia',
    language: 'Any language',
    interests: [],
    matchingMode: 'mood_compatible',
  };
}

/**
 * Prepares preferences for one-tap matchmaking:
 * - Always marks ageConfirmed18Plus = true (invoked directly by the Start Chatting action).
 * - Never blocks on optional location/country fields; falls back cleanly to 'anywhere'.
 */
export function prepareQuickStartPreferences(prefs: UserPreferences): UserPreferences {
  const needsCountry =
    (prefs.locationMode === 'manual_country' || prefs.locationMode === 'same_country') &&
    !prefs.countryCode;
  return {
    ...prefs,
    ageConfirmed18Plus: true,
    locationMode: needsCountry ? 'anywhere' : prefs.locationMode,
  };
}

export function createDefaultSafetySettings(): SafetySettings {
  return {
    relayOnlyIce: false,
    lowBandwidthMode: false,
    blurIncomingMedia: true,
    defaultExpiration: '1m',
    privateModeNoCache: true,
    moderationLevel: 'standard',
    allowCloudTranslation: false,
  };
}

export function generateEphemeralClientToken(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function validatePreferencesForQueue(prefs: UserPreferences): { valid: boolean; error?: string } {
  if (!prefs.ageConfirmed18Plus) {
    return { valid: false, error: 'You must confirm that you are 18 or older to enter matchmaking.' };
  }
  if ((prefs.locationMode === 'manual_country' || prefs.locationMode === 'same_country') && !prefs.countryCode) {
    return { valid: false, error: 'Select a country code or switch location preference to Anywhere.' };
  }
  return { valid: true };
}
