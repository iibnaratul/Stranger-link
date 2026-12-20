/**
 * Helpers for ephemeral conversation controls:
 * - Pre-send personal information advisory warnings (English & Bangla digits, bKash/Nagad,
 *   Facebook/Instagram links, email, phone, and address heuristics — runs strictly on-device).
 * - Progressive spam / link-flood cooldown guard (zero content stored beyond short memory window).
 * - Share text & URL builders (Facebook / WhatsApp).
 * - Conversation timer formatting.
 * - Optional gentle notification sound using Web Audio (zero external assets).
 */

import type { UiLocale } from './i18n';
import { formatAddaShareNote, getDhakaAddaStatus } from './adda';

export interface PersonalInfoWarning {
  detected: boolean;
  reasons: string[];
}

const BANGLA_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeBanglaDigits(input: string): string {
  return (input || '').replace(/[০-৯]/g, (ch) => BANGLA_DIGIT_MAP[ch] ?? ch);
}

const WORD_DIGITS: Record<string, string> = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  shunno: '0',
  shunyo: '0',
  ek: '1',
  dui: '2',
  tin: '3',
  char: '4',
  pach: '5',
  choy: '6',
  shat: '7',
  aat: '8',
  noy: '9',
  'শূন্য': '0',
  'এক': '1',
  'দুই': '2',
  'তিন': '3',
  'চার': '4',
  'পাঁচ': '5',
  'ছয়': '6',
  'সাত': '7',
  'আট': '8',
  'নয়': '9',
};

function collapseSpokenDigits(input: string): string {
  const tokens = normalizeBanglaDigits(input).toLowerCase().split(/[\s,.\-_/()]+/);
  let run = '';
  let bestRun = '';
  for (const raw of tokens) {
    const t = raw.trim();
    if (/^\d+$/.test(t)) {
      run += t;
    } else if (WORD_DIGITS[t]) {
      run += WORD_DIGITS[t];
    } else {
      if (run.length > bestRun.length) bestRun = run;
      run = '';
    }
  }
  if (run.length > bestRun.length) bestRun = run;
  return bestRun;
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+\s?(?:@|\(at\)|\bat\b)\s?[a-zA-Z0-9.-]+\s?(?:\.|\bdot\b)\s?[a-zA-Z]{2,}/i;
const BD_MOBILE_OR_BKASH_RE = /(?:\+?880[\s\-().]*1[3-9](?:[\s\-().]*\d){8}|\b0[\s\-().]*1[\s\-().]*[3-9](?:[\s\-().]*\d){8}\b)/;
const GENERIC_PHONE_RE = /(?:\+?\d[\d\s\-().]{8,}\d)/;
const BKASH_KEYWORD_RE = /(?:\b(?:bkash|b-kash|nagad|rocket)\b|(?:^|[\s.,;:!?()\-])(?:বিকাশ|নগদ|রকেট)(?=$|[\s.,;:!?()\-]))/i;
const SOCIAL_LINK_RE =
  /(?:https?:\/\/)?(?:www\.|m\.|mbasic\.)?(?:facebook\.com|fb\.com|fb\.me|instagram\.com|instagr\.am|t\.me|wa\.me|snapchat\.com|tiktok\.com|twitter\.com|x\.com|linkedin\.com)\/\S+/i;
const SOCIAL_HANDLE_OR_ASK_RE =
  /(?:\b(?:my|your|ur)\s+(?:fb|facebook|insta|instagram|ig|wa|whatsapp|tg|telegram|snap|snapchat|imo|email|gmail|num|number|id)\b|\b(?:give|send|share|drop|dm|add)\s+(?:me\s+)?(?:your\s+|ur\s+)?(?:fb|facebook|insta|instagram|ig|wa|whatsapp|tg|telegram|snap|snapchat|imo|email|gmail|phone|num|number|id|link)\b|\b(?:fb|facebook|insta|instagram|ig|whatsapp|wa|telegram|tg|snapchat|imo)(?:\s+(?:id|link|number|num|handle|username|dao|de|dite|dewa|lagbe|ache|ta|te)\b|\s*[:=-]\s*@?[a-z0-9._-]{3,})|(?:ফেসবুক|এফবি|ইনস্টা|ইনস্টাগ্রাম|হোয়াটসঅ্যাপ|ইমো|টেলিগ্রাম|জিমেইল|ইমেইল|ফোন\s*নম্বর|নাম্বার|আইডি)\s*(?:দাও|দে|দেবে|দিতে|বলি|পাঠাও|আছে|কী|কি|লাগবে|শেয়ার))/i;
const BARE_EMAIL_HINT_RE = /\b[a-z0-9._%+-]+\s*(?:gmail|yahoo|hotmail|outlook)\s*(?:dot|\.)\s*com\b/i;
const URL_RE = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|me|bd|xyz|app|link|info|ly)\/\S*/i;
const ADDRESS_RE =
  /(?:\b(?:house|flat|apt|apartment|road|rd|sector|block|lane|thana|upazila|district|zip\s*code|postal\s*code)\b[\s:#.,-]*[\w\d/-]+|(?:বাসা|ফ্ল্যাট|রোড|সেক্টর|থানা|জেলা|গ্রাম|ডাকঘর)\s*[:#\-]?\s*[\u0980-\u09FF\w\d]+|ব্লক\s*(?:[:#\-]\s*[\u0980-\u09FF\w\d]+|[A-Za-z0-9০-৯]{1,3}(?:\s|$)))/i;

export function detectPersonalInfoBeforeSend(text: string): PersonalInfoWarning {
  const sample = (text || '').trim();
  if (!sample) return { detected: false, reasons: [] };

  const normalized = normalizeBanglaDigits(sample);
  const reasons: string[] = [];

  if (EMAIL_RE.test(sample) || BARE_EMAIL_HINT_RE.test(sample)) {
    reasons.push('ইমেইল / email');
  }

  const spokenDigits = collapseSpokenDigits(sample);
  const hasSpokenPhone =
    /^01[3-9]\d{8}$/.test(spokenDigits) ||
    /^8801[3-9]\d{8}$/.test(spokenDigits) ||
    spokenDigits.length >= 10;

  const hasBdMobile = BD_MOBILE_OR_BKASH_RE.test(normalized);
  const hasBkashHint = BKASH_KEYWORD_RE.test(sample);
  if ((hasBdMobile || hasSpokenPhone) && hasBkashHint) {
    reasons.push('বিকাশ/নগদ (bKash/Nagad)');
  } else if (hasBdMobile || hasSpokenPhone) {
    reasons.push('ফোন নম্বর / phone');
  } else if (GENERIC_PHONE_RE.test(normalized)) {
    reasons.push('ফোন নম্বর / phone');
  } else if (hasBkashHint && /\d{4,}/.test(normalized)) {
    reasons.push('বিকাশ/নগদ (bKash/Nagad)');
  }

  if (SOCIAL_LINK_RE.test(sample)) {
    reasons.push('FB/IG/সোশ্যাল লিংক');
  } else if (URL_RE.test(sample)) {
    reasons.push('বাইরের লিংক / URL');
  }

  if (SOCIAL_HANDLE_OR_ASK_RE.test(sample) && !reasons.includes('FB/IG/সোশ্যাল লিংক')) {
    reasons.push('সোশ্যাল আইডি বা যোগাযোগ তথ্য চাওয়া/দেওয়া');
  }

  if (ADDRESS_RE.test(sample)) {
    reasons.push('বাসার ঠিকানা / address');
  }

  return {
    detected: reasons.length > 0,
    reasons,
  };
}

/**
 * Progressive auto-throttle for outgoing messages:
 * - Blocks/cools repeated identical messages and link flooding.
 * - Keeps only volatile timestamps and short normalized hashes in memory.
 */
export interface SpamCheckResult {
  allowed: boolean;
  cooldownSec: number;
  reason?: string;
}

const LINK_EXTRACT_RE = /(?:https?:\/\/|www\.|fb\.com|facebook\.com|instagram\.com|t\.me\/)\S+/gi;

export class MessageSpamGuard {
  private history: Array<{ fingerprint: string; ts: number; hasLink: boolean }> = [];
  private strikes = 0;
  private cooldownUntil = 0;

  check(text: string, now = Date.now()): SpamCheckResult {
    if (now < this.cooldownUntil) {
      return {
        allowed: false,
        cooldownSec: Math.ceil((this.cooldownUntil - now) / 1000),
        reason: 'Auto-throttle cooldown active',
      };
    }

    const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
    const hasLink = LINK_EXTRACT_RE.test(normalized);
    LINK_EXTRACT_RE.lastIndex = 0;

    this.history = this.history.filter((entry) => now - entry.ts < 30_000);
    const identicalCount = this.history.filter((e) => e.fingerprint === normalized).length;
    const recentLinkCount = this.history.filter((e) => e.hasLink).length;

    let violation: string | null = null;
    if (normalized.length > 0 && identicalCount >= 2) {
      violation = 'repeated identical messages';
    } else if (hasLink && recentLinkCount >= 3) {
      violation = 'rapid link flooding';
    } else if (this.history.length >= 14) {
      violation = 'sending too rapidly';
    }

    if (violation) {
      this.strikes += 1;
      const cooldownSec = Math.min(30, 3 * Math.pow(2, this.strikes - 1));
      this.cooldownUntil = now + cooldownSec * 1000;
      return { allowed: false, cooldownSec, reason: violation };
    }

    this.history.push({ fingerprint: normalized, ts: now, hasLink });
    if (this.strikes > 0 && this.history.length <= 2) {
      this.strikes -= 1;
    }
    return { allowed: true, cooldownSec: 0 };
  }

  reset(): void {
    this.history = [];
    this.strikes = 0;
    this.cooldownUntil = 0;
  }
}

export function formatShareText(
  locale: UiLocale,
  onlineCount: number | null,
  now: Date | number = Date.now(),
): string {
  const hasCount = typeof onlineCount === 'number' && onlineCount > 0;
  const addaNote = formatAddaShareNote(locale, getDhakaAddaStatus(now));
  if (locale === 'en') {
    return hasCount
      ? `Late night and want to talk to someone real? ${onlineCount} people online right now on STRANGER//LINK — ${addaNote} No accounts, encrypted, vanishes when you leave.`
      : `Late night and want to talk to someone real? ${addaNote} Try STRANGER//LINK — no accounts, encrypted, vanishes when you leave.`;
  }
  return hasCount
    ? `রাত জেগে আড্ডা দেওয়ার কেউ আছে? এখনই ${onlineCount.toLocaleString()} জন অনলাইনে আছে STRANGER//LINK-এ! ${addaNote} কোনো অ্যাকাউন্ট না, কোনো নাম না — শুধু কথা।`
    : `রাত জেগে আড্ডা দেওয়ার কেউ আছে? ${addaNote} কোনো অ্যাকাউন্ট না, কোনো নাম না — শুধু কথা। এখনই ট্রাই করো STRANGER//LINK!`;
}

/**
 * Post-chat share copy — strictly shares only the invitation, never any chat content.
 */
export function formatPostChatInviteText(
  locale: UiLocale,
  now: Date | number = Date.now(),
): string {
  const addaNote = formatAddaShareNote(locale, getDhakaAddaStatus(now));
  if (locale === 'en') {
    return `Just had an anonymous heart-to-heart on STRANGER//LINK. ${addaNote} Come join — zero accounts, encrypted, ephemeral.`;
  }
  return `STRANGER//LINK-এ দারুণ একটা বেনামী আড্ডা দিলাম। ${addaNote} কোনো অ্যাকাউন্ট বা নাম ছাড়াই চলে এসো!`;
}

export function buildShareUrls(text: string, appUrl: string): {
  whatsapp: string;
  facebook: string;
} {
  const safeUrl = appUrl || 'https://stranger-link.onrender.com';
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${text}\n${safeUrl}`)}`;
  const facebook = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(safeUrl)}&quote=${encodeURIComponent(text)}`;
  return { whatsapp, facebook };
}

export function formatElapsedTime(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const SESSION_REMINDER_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Timer Off' },
  { value: 5, label: '5 min reminder' },
  { value: 15, label: '15 min reminder' },
  { value: 30, label: '30 min reminder' },
  { value: 60, label: '60 min reminder' },
];

export function playSubtleNotificationChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.03, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Ignore autoplay restrictions
  }
}
