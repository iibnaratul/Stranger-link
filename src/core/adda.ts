/**
 * Update v2 core helpers (pure, zero tracking, zero external dependencies):
 * - Daily "আড্ডার সময়" (22:00 Asia/Dhaka, UTC+6, no DST) countdown & active check
 * - Daily Question ("আজকের প্রশ্ন") rotating pool (Bangla first)
 * - Invite ref parameter parser (?ref=group|fb|wa)
 * - Local-only personal stats (visits, chats) surviving server restarts
 * - First-match safety tip dismissed flag (localStorage only)
 */

export const ADDA_HOUR_DHAKA = 22; // 22:00–22:59 Asia/Dhaka (UTC+6)
export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export interface AddaStatus {
  isActive: boolean;
  labelBn: string;
  labelEn: string;
  countdownSec: number;
  formattedCountdown: string;
  dhakaHour: number;
  dhakaMinute: number;
  dhakaDateKey: string; // YYYY-MM-DD in Asia/Dhaka
  nextStartMs: number;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function formatCountdownHMS(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

/**
 * Computes exact Asia/Dhaka (UTC+6, Bangladesh observes no DST) status for the
 * daily 22:00–22:59 "আড্ডার সময়" hour.
 */
export function getDhakaAddaStatus(now: Date | number = Date.now()): AddaStatus {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const dhakaNow = new Date(nowMs + DHAKA_OFFSET_MS);

  const year = dhakaNow.getUTCFullYear();
  const month = dhakaNow.getUTCMonth();
  const date = dhakaNow.getUTCDate();
  const hour = dhakaNow.getUTCHours();
  const minute = dhakaNow.getUTCMinutes();

  const dhakaDateKey = `${year}-${pad2(month + 1)}-${pad2(date)}`;
  const isActive = hour === ADDA_HOUR_DHAKA;

  let nextStartDhakaUtcMs = Date.UTC(year, month, date, ADDA_HOUR_DHAKA, 0, 0, 0) - DHAKA_OFFSET_MS;
  if (hour >= ADDA_HOUR_DHAKA + 1) {
    // 23:00 or later — next adda is tomorrow 22:00 Dhaka
    nextStartDhakaUtcMs = Date.UTC(year, month, date + 1, ADDA_HOUR_DHAKA, 0, 0, 0) - DHAKA_OFFSET_MS;
  }

  let countdownSec = 0;
  if (isActive) {
    // Remaining seconds in the active hour (until 23:00 Dhaka)
    const endOfAddaUtcMs = Date.UTC(year, month, date, ADDA_HOUR_DHAKA + 1, 0, 0, 0) - DHAKA_OFFSET_MS;
    countdownSec = Math.max(0, Math.ceil((endOfAddaUtcMs - nowMs) / 1000));
  } else {
    countdownSec = Math.max(0, Math.ceil((nextStartDhakaUtcMs - nowMs) / 1000));
  }

  return {
    isActive,
    labelBn: isActive ? 'আড্ডা চলছে 🔥' : 'আজ রাত ১০টার আড্ডা',
    labelEn: isActive ? 'Adda is live 🔥' : 'Daily Adda at 10 PM BD',
    countdownSec,
    formattedCountdown: formatCountdownHMS(countdownSec),
    dhakaHour: hour,
    dhakaMinute: minute,
    dhakaDateKey,
    nextStartMs: isActive ? nowMs : nextStartDhakaUtcMs,
  };
}

export function formatAddaShareNote(locale: 'bn' | 'banglish' | 'en', status: AddaStatus): string {
  if (locale === 'en') {
    return status.isActive
      ? `The 10 PM BD Adda is live right now 🔥`
      : `Join tonight's 10 PM BD (22:00 Asia/Dhaka) Adda!`;
  }
  return status.isActive
    ? `এখনই রাত ১০টার আড্ডা চলছে 🔥`
    : `আজ রাত ১০টার আড্ডায় (২২:০০ বাংলাদেশ সময়) দেখা হবে!`;
}

export const DAILY_QUESTIONS: readonly string[] = [
  'আজকের দিনে কোন ছোট মুহূর্তটা তোমার মন একটু হালকা করেছে?',
  'রাত জাগলে তোমার মাথায় সবচেয়ে বেশি কোন চিন্তা ঘোরে?',
  'জীবনের কোন সিদ্ধান্তটা আবার নিতে পারলে অন্যভাবে নিতে?',
  'শেষ কবে কারো সাথে মন খুলে কোনো ভনিতা ছাড়া কথা বলেছো?',
  'এমন একটা গান বলো যেটা শুনলে পুরোনো কোনো সময় মনে পড়ে যায়।',
  'তুমি যখন একদম চুপচাপ থাকো, তখন আসলে কী ভাবো?',
  'ছোটবেলার কোন একটা জিনিস আজকের জীবনে খুব মিস করো?',
  'বৃষ্টির দিনে চা আর খিচুড়ি ছাড়া তোমার আর কী ভালো লাগে?',
  'কোন অভ্যাসটা নিজেকে বদলে দিয়েছে বলে মনে হয়?',
  'আজকে যদি কোনো দায়িত্ব না থাকতো, তাহলে পুরো দিন কী করতে?',
  'অচেনা কারো কাছ থেকে শোনা সবচেয়ে ভালো কথাটা কী ছিল?',
  'তোমার শহরের কোন রাস্তাটা বা জায়গাটা তোমার সবচেয়ে শান্ত লাগে?',
  'কোন বই বা সিনেমাটা শেষ করার পরও অনেকদিন মাথায় ছিল?',
  'এই মুহূর্তে কাকে একটা "ধন্যবাদ" বলতে ইচ্ছা করছে, কিন্তু বলা হচ্ছে না?',
];

export function getDailyQuestion(now: Date | number = Date.now()): {
  question: string;
  dateKey: string;
  index: number;
} {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const dhakaNow = new Date(nowMs + DHAKA_OFFSET_MS);
  const year = dhakaNow.getUTCFullYear();
  const month = dhakaNow.getUTCMonth();
  const date = dhakaNow.getUTCDate();
  const dayNumber = Math.floor(Date.UTC(year, month, date) / 86_400_000);
  const index = Math.abs(dayNumber) % DAILY_QUESTIONS.length;
  const dateKey = `${year}-${pad2(month + 1)}-${pad2(date)}`;
  return {
    question: DAILY_QUESTIONS[index],
    dateKey,
    index,
  };
}

export type RefSource = 'group' | 'fb' | 'wa';

export function parseRefParam(search: string): RefSource | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    const raw = (params.get('ref') || '').trim().toLowerCase();
    if (raw === 'group' || raw === 'fb' || raw === 'wa') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export interface PersonalLocalStats {
  visits: number;
  chats: number;
}

const PERSONAL_STATS_KEY = 'strangerlink_personal_stats_v1';
const SAFETY_TIP_KEY = 'strangerlink_safety_tip_seen_v1';
const ADDA_REMINDER_KEY = 'strangerlink_adda_reminder_date_v1';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getSafeStorage(override?: StorageLike): StorageLike | null {
  if (override) return override;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPersonalStats(storage?: StorageLike): PersonalLocalStats {
  const s = getSafeStorage(storage);
  if (!s) return { visits: 0, chats: 0 };
  try {
    const raw = s.getItem(PERSONAL_STATS_KEY);
    if (!raw) return { visits: 0, chats: 0 };
    const parsed = JSON.parse(raw) as Partial<PersonalLocalStats>;
    return {
      visits: Number.isFinite(parsed.visits) && Number(parsed.visits) > 0 ? Math.floor(Number(parsed.visits)) : 0,
      chats: Number.isFinite(parsed.chats) && Number(parsed.chats) > 0 ? Math.floor(Number(parsed.chats)) : 0,
    };
  } catch {
    return { visits: 0, chats: 0 };
  }
}

export function recordPersonalVisit(storage?: StorageLike): PersonalLocalStats {
  const s = getSafeStorage(storage);
  const current = readPersonalStats(storage);
  const next: PersonalLocalStats = { ...current, visits: current.visits + 1 };
  if (s) {
    try {
      s.setItem(PERSONAL_STATS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function recordPersonalChat(storage?: StorageLike): PersonalLocalStats {
  const s = getSafeStorage(storage);
  const current = readPersonalStats(storage);
  const next: PersonalLocalStats = { ...current, chats: current.chats + 1 };
  if (s) {
    try {
      s.setItem(PERSONAL_STATS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function isFirstMatchSafetyDismissed(storage?: StorageLike): boolean {
  const s = getSafeStorage(storage);
  if (!s) return false;
  try {
    return s.getItem(SAFETY_TIP_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissFirstMatchSafety(storage?: StorageLike): void {
  const s = getSafeStorage(storage);
  if (!s) return;
  try {
    s.setItem(SAFETY_TIP_KEY, '1');
  } catch {
    // ignore
  }
}

export function getSavedAddaReminderDate(storage?: StorageLike): string | null {
  const s = getSafeStorage(storage);
  if (!s) return null;
  try {
    return s.getItem(ADDA_REMINDER_KEY);
  } catch {
    return null;
  }
}

export function saveAddaReminderDate(dateKey: string, storage?: StorageLike): void {
  const s = getSafeStorage(storage);
  if (!s) return;
  try {
    s.setItem(ADDA_REMINDER_KEY, dateKey);
  } catch {
    // ignore
  }
}
