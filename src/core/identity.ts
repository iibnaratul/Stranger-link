/**
 * Unified daily anonymous identity, preferences, night-mode detection,
 * and local-only storage helpers for STRANGER//LINK.
 *
 * Privacy contract:
 * - No accounts, emails, phone numbers, or permanent visitor IDs.
 * - Daily alias and ephemeral authorKey rotate automatically at 00:00 Asia/Dhaka.
 * - All state is stored only in browser localStorage and can be wiped instantly.
 */

import { DHAKA_OFFSET_MS } from './adda';
import type { UiLocale } from './i18n';

export type AppTab = 'chat' | 'feed' | 'profile';
export type ThemeIntensity = 'calm' | 'standard' | 'vivid';

export interface DailyIdentity {
  alias: string;
  mood: string;
  authorKey: string;
  dateKey: string; // YYYY-MM-DD in Asia/Dhaka
  rerollsUsed: number;
  allowDirectChat: boolean;
}

export interface LocalAppSettings {
  themeIntensity: ThemeIntensity;
  reducedMotion: boolean;
  dataSaver: boolean;
  notifyAdda: boolean;
  notifyMatch: boolean;
  notifyShunlam: boolean;
}

export interface NightAddaStatus {
  isNightAdda: boolean;
  dhakaHour: number;
  labelBn: string;
  labelEn: string;
}

export const MAX_ALIAS_REROLLS_PER_DAY = 3;
export const MOOD_LINE_MAX_LEN = 60;

export const IDENTITY_STORAGE_KEY = 'strangerlink_daily_identity_v1';
export const APP_SETTINGS_KEY = 'strangerlink_app_settings_v1';
export const SAVED_POSTS_KEY = 'strangerlink_saved_posts_v1';
export const FEED_DRAFT_KEY = 'strangerlink_feed_draft_v1';
export const FEED_BLOCKED_AUTHORS_KEY = 'strangerlink_blocked_authors_v1';
export const FEED_PERSONAL_STATS_KEY = 'strangerlink_feed_stats_v1';
export const FIRST_VISIT_SAFETY_KEY = 'strangerlink_first_visit_safety_v1';
export const LAST_SHUNLAM_SEEN_KEY = 'strangerlink_last_shunlam_seen_v1';

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

const ALIAS_PREFIXES_BN: readonly string[] = [
  'রাতজাগা',
  'নীরবচাঁদ',
  'মেঘলাদিন',
  'কফিরকাপ',
  'বৃষ্টিফোঁটা',
  'আকাশচারী',
  'ছায়াপথ',
  'নিশাচর',
  'গোধূলি',
  'তারাগোনা',
  'ঝরাপাতা',
  'ধোঁয়াশা',
  'একাকীপথ',
  'নদীকূল',
  'ভোরেরপাখি',
  'কবিতারখাতা',
  'সন্ধ্যাতারা',
  'খামখেয়ালী',
  'আড্ডাবাজ',
  'সুরেরছায়া',
];

export const DEFAULT_MOOD_SUGGESTIONS: readonly string[] = [
  'আজ শুধু শুনতে এসেছি',
  'রাত জেগে আড্ডা দিচ্ছি',
  'মনটা একটু হালকা করতে চাই',
  'চা হাতে ভাবছি',
  'চুপচাপ পড়ছি',
];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

function getStorage(override?: StorageLike): StorageLike | null {
  if (override) return override;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function toBanglaDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

export function getDhakaDateKey(now: Date | number = Date.now()): string {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const dhaka = new Date(nowMs + DHAKA_OFFSET_MS);
  return `${dhaka.getUTCFullYear()}-${pad2(dhaka.getUTCMonth() + 1)}-${pad2(dhaka.getUTCDate())}`;
}

export function getDhakaHour(now: Date | number = Date.now()): number {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const dhaka = new Date(nowMs + DHAKA_OFFSET_MS);
  return dhaka.getUTCHours();
}

/**
 * Night mode "রাতজাগাদের আসর": active 22:00–01:59 Asia/Dhaka (hours 22, 23, 0, 1).
 * Optional overrideHour (0..23) supports deterministic testing.
 */
export function getNightAddaStatus(
  now: Date | number = Date.now(),
  overrideHour?: number | null,
): NightAddaStatus {
  const hour =
    typeof overrideHour === 'number' && Number.isInteger(overrideHour) && overrideHour >= 0 && overrideHour <= 23
      ? overrideHour
      : getDhakaHour(now);
  const isNightAdda = hour >= 22 || hour < 2;
  return {
    isNightAdda,
    dhakaHour: hour,
    labelBn: 'রাতজাগাদের আসর',
    labelEn: 'Late-Night Gathering',
  };
}

export function parseMockHourFromSearch(search: string): number | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    const raw = params.get('mockHour');
    if (raw === null || raw.trim() === '') return null;
    const num = Number(raw);
    if (Number.isInteger(num) && num >= 0 && num <= 23) return num;
    return null;
  } catch {
    return null;
  }
}

function randomInt(maxExclusive: number): number {
  try {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] % maxExclusive;
  } catch {
    return Math.floor(Math.random() * maxExclusive);
  }
}

function generateDailyAuthorKey(): string {
  try {
    const bytes = new Uint8Array(12);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function generateDailyAlias(excludeAlias?: string): string {
  for (let i = 0; i < 6; i++) {
    const prefix = ALIAS_PREFIXES_BN[randomInt(ALIAS_PREFIXES_BN.length)];
    const num = randomInt(90) + 10; // 10..99
    const candidate = `${prefix}-${toBanglaDigits(num)}`;
    if (candidate !== excludeAlias) return candidate;
  }
  return `${ALIAS_PREFIXES_BN[0]}-${toBanglaDigits(randomInt(900) + 100)}`;
}

export function sanitizeMoodLine(input: string): string {
  return (input || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MOOD_LINE_MAX_LEN);
}

export function sanitizeAlias(input: unknown): string {
  if (typeof input !== 'string') return 'বেনামী-০০';
  const clean = input
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 32);
  return clean || 'বেনামী-০০';
}

export function createFreshDailyIdentity(now: Date | number = Date.now()): DailyIdentity {
  return {
    alias: generateDailyAlias(),
    mood: '',
    authorKey: generateDailyAuthorKey(),
    dateKey: getDhakaDateKey(now),
    rerollsUsed: 0,
    allowDirectChat: true,
  };
}

export function loadOrRotateDailyIdentity(
  now: Date | number = Date.now(),
  storage?: StorageLike,
): DailyIdentity {
  const s = getStorage(storage);
  const today = getDhakaDateKey(now);
  if (s) {
    try {
      const raw = s.getItem(IDENTITY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DailyIdentity>;
        if (
          parsed.dateKey === today &&
          typeof parsed.alias === 'string' &&
          parsed.alias.trim().length > 0 &&
          typeof parsed.authorKey === 'string' &&
          /^[a-zA-Z0-9_-]{12,64}$/.test(parsed.authorKey)
        ) {
          return {
            alias: sanitizeAlias(parsed.alias),
            mood: sanitizeMoodLine(typeof parsed.mood === 'string' ? parsed.mood : ''),
            authorKey: parsed.authorKey,
            dateKey: today,
            rerollsUsed:
              typeof parsed.rerollsUsed === 'number' && parsed.rerollsUsed >= 0
                ? Math.min(MAX_ALIAS_REROLLS_PER_DAY, Math.floor(parsed.rerollsUsed))
                : 0,
            allowDirectChat: parsed.allowDirectChat !== false,
          };
        }
      }
    } catch {
      // regenerate cleanly on corrupted localStorage
    }
  }
  const fresh = createFreshDailyIdentity(now);
  saveDailyIdentity(fresh, storage);
  return fresh;
}

export function saveDailyIdentity(identity: DailyIdentity, storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(IDENTITY_STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // ignore storage quota errors
  }
}

export function rerollDailyAlias(
  current: DailyIdentity,
  now: Date | number = Date.now(),
  storage?: StorageLike,
): { ok: boolean; identity: DailyIdentity; remaining: number } {
  const today = getDhakaDateKey(now);
  const base = current.dateKey === today ? current : createFreshDailyIdentity(now);
  if (base.rerollsUsed >= MAX_ALIAS_REROLLS_PER_DAY) {
    return { ok: false, identity: base, remaining: 0 };
  }
  const next: DailyIdentity = {
    ...base,
    alias: generateDailyAlias(base.alias),
    rerollsUsed: base.rerollsUsed + 1,
  };
  saveDailyIdentity(next, storage);
  return { ok: true, identity: next, remaining: MAX_ALIAS_REROLLS_PER_DAY - next.rerollsUsed };
}

export function createDefaultAppSettings(): LocalAppSettings {
  return {
    themeIntensity: 'standard',
    reducedMotion: false,
    dataSaver: false,
    notifyAdda: false,
    notifyMatch: false,
    notifyShunlam: false,
  };
}

export function readAppSettings(storage?: StorageLike): LocalAppSettings {
  const defaults = createDefaultAppSettings();
  const s = getStorage(storage);
  if (!s) return defaults;
  try {
    const raw = s.getItem(APP_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<LocalAppSettings>;
    const themeIntensity: ThemeIntensity =
      parsed.themeIntensity === 'calm' || parsed.themeIntensity === 'vivid'
        ? parsed.themeIntensity
        : 'standard';
    return {
      themeIntensity,
      reducedMotion: parsed.reducedMotion === true,
      dataSaver: parsed.dataSaver === true,
      notifyAdda: parsed.notifyAdda === true,
      notifyMatch: parsed.notifyMatch === true,
      notifyShunlam: parsed.notifyShunlam === true,
    };
  } catch {
    return defaults;
  }
}

export function saveAppSettings(settings: LocalAppSettings, storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(APP_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function readSavedPostIds(storage?: StorageLike): string[] {
  const s = getStorage(storage);
  if (!s) return [];
  try {
    const raw = s.getItem(SAVED_POSTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, 100)
      : [];
  } catch {
    return [];
  }
}

export function saveSavedPostIds(ids: string[], storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(SAVED_POSTS_KEY, JSON.stringify(Array.from(new Set(ids)).slice(0, 100)));
  } catch {
    // ignore
  }
}

/**
 * Saved posts die with the post: remove any bookmarked IDs no longer present in active posts.
 */
export function pruneSavedPostIds(savedIds: string[], activePostIds: Set<string>): string[] {
  return savedIds.filter((id) => activePostIds.has(id));
}

export function readFeedDraft(storage?: StorageLike): string {
  const s = getStorage(storage);
  if (!s) return '';
  try {
    return (s.getItem(FEED_DRAFT_KEY) || '').slice(0, 280);
  } catch {
    return '';
  }
}

export function saveFeedDraft(draft: string, storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    if (!draft) s.removeItem(FEED_DRAFT_KEY);
    else s.setItem(FEED_DRAFT_KEY, draft.slice(0, 280));
  } catch {
    // ignore
  }
}

export function readBlockedAuthors(storage?: StorageLike): string[] {
  const s = getStorage(storage);
  if (!s) return [];
  try {
    const raw = s.getItem(FEED_BLOCKED_AUTHORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, 200)
      : [];
  } catch {
    return [];
  }
}

export function saveBlockedAuthors(ids: string[], storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(FEED_BLOCKED_AUTHORS_KEY, JSON.stringify(Array.from(new Set(ids)).slice(0, 200)));
  } catch {
    // ignore
  }
}

export interface FeedPersonalStats {
  posts: number;
  shunlamReceived: number;
}

export function readFeedPersonalStats(storage?: StorageLike): FeedPersonalStats {
  const s = getStorage(storage);
  if (!s) return { posts: 0, shunlamReceived: 0 };
  try {
    const raw = s.getItem(FEED_PERSONAL_STATS_KEY);
    if (!raw) return { posts: 0, shunlamReceived: 0 };
    const parsed = JSON.parse(raw) as Partial<FeedPersonalStats>;
    return {
      posts: Number.isFinite(parsed.posts) && Number(parsed.posts) > 0 ? Math.floor(Number(parsed.posts)) : 0,
      shunlamReceived:
        Number.isFinite(parsed.shunlamReceived) && Number(parsed.shunlamReceived) > 0
          ? Math.floor(Number(parsed.shunlamReceived))
          : 0,
    };
  } catch {
    return { posts: 0, shunlamReceived: 0 };
  }
}

export function saveFeedPersonalStats(stats: FeedPersonalStats, storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(FEED_PERSONAL_STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

export function isFirstVisitSafetyDismissed(storage?: StorageLike): boolean {
  const s = getStorage(storage);
  if (!s) return false;
  try {
    return s.getItem(FIRST_VISIT_SAFETY_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissFirstVisitSafety(storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(FIRST_VISIT_SAFETY_KEY, '1');
  } catch {
    // ignore
  }
}

export function readLastShunlamSeen(storage?: StorageLike): number {
  const s = getStorage(storage);
  if (!s) return 0;
  try {
    const raw = Number(s.getItem(LAST_SHUNLAM_SEEN_KEY) || '0');
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  } catch {
    return 0;
  }
}

export function saveLastShunlamSeen(count: number, storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(LAST_SHUNLAM_SEEN_KEY, String(Math.max(0, Math.floor(count))));
  } catch {
    // ignore
  }
}

/**
 * Clears all STRANGER//LINK data stored in browser localStorage.
 */
export function clearAllLocalData(storage?: StorageLike): number {
  const s = getStorage(storage);
  if (!s) return 0;
  const keysToRemove: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k && k.startsWith('strangerlink_')) {
      keysToRemove.push(k);
    }
  }
  for (const k of keysToRemove) {
    try {
      s.removeItem(k);
    } catch {
      // ignore
    }
  }
  return keysToRemove.length;
}

export function getTabLabel(tab: AppTab, locale: UiLocale): string {
  if (locale === 'en') {
    if (tab === 'chat') return 'Adda';
    if (tab === 'feed') return 'Chhaya';
    return 'Me';
  }
  if (locale === 'banglish') {
    if (tab === 'chat') return 'Adda';
    if (tab === 'feed') return 'Chhaya';
    return 'Ami';
  }
  if (tab === 'chat') return 'আড্ডা';
  if (tab === 'feed') return 'ছায়া';
  return 'আমি';
}
