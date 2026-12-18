import type { ModerationResult } from './types';
import { normalizeBanglaDigits } from './conversationControls';

const ENGLISH_THREAT_PATTERNS = [
  /\b(kill you|murder you|hurt you|stab you|doxx|swat you|i will find you)\b/i,
  /\b(send nudes|naked pic|show body|cam sex|sext)\b/i,
  /\b(suicide|kill yourself|kys)\b/i,
];

const BANGLA_MODERATION_PATTERNS = [
  /(মেরে ফেলব|খুন করব|হুমকি|ধর্ষণ|নগ্ন ছবি|সেক্স চ্যাট|বাজে ছবি|চোদ|মাগী|খানকি|বালের|হারামজাদা)/i,
];

const BANGLISH_MODERATION_PATTERNS = [
  /\b(mere felbo|khun korbo|bokachoda|khanki|magi|chuda|chudi|baler|haramjada|nude pathao|nangta chobi|sex korba|body dekhao)\b/i,
];

const URL_PATTERN =
  /\b((https?:\/\/|www\.)[^\s/$.?#].[^\s]*|t\.me\/[^\s]+|bit\.ly\/[^\s]+|tinyurl\.com\/[^\s]+|(?:facebook|fb|instagram)\.(?:com|me)\/[^\s]+)\b/i;

const PHONE_PATTERN = /(?:\+?880\s?1[3-9]\d{2}[-\s]?\d{6}|\b01[3-9]\d{2}[-\s]?\d{6}\b|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,5})/g;

export class SpamTracker {
  private recentHashes: Array<{ text: string; ts: number }> = [];

  recordAndCheck(text: string, now = Date.now()): { isSpam: boolean; reason?: string } {
    const normalized = text.trim().toLowerCase();
    this.recentHashes = this.recentHashes.filter((entry) => now - entry.ts < 15_000);
    const sameCount = this.recentHashes.filter((e) => e.text === normalized).length;
    this.recentHashes.push({ text: normalized, ts: now });

    if (sameCount >= 2 && normalized.length > 0) {
      return { isSpam: true, reason: 'Repeated identical message detected.' };
    }
    if (this.recentHashes.length > 10) {
      return { isSpam: true, reason: 'Rapid message flood detected.' };
    }
    return { isSpam: false };
  }

  clear(): void {
    this.recentHashes = [];
  }
}

export function moderateText(
  text: string,
  level: 'standard' | 'strict' = 'standard',
  spamTracker?: SpamTracker,
): ModerationResult {
  const categories: string[] = [];
  const matches: string[] = [];
  let severity: ModerationResult['severity'] = 'none';

  const trimmed = text.trim();
  if (!trimmed) {
    return { flagged: false, severity: 'none', categories: [], matches: [], recommendation: '' };
  }

  for (const pat of ENGLISH_THREAT_PATTERNS) {
    const m = trimmed.match(pat);
    if (m) {
      categories.push('Threat / Sexual / Safety');
      matches.push(m[0]);
      severity = 'critical';
    }
  }

  for (const pat of BANGLA_MODERATION_PATTERNS) {
    const m = trimmed.match(pat);
    if (m) {
      categories.push('Bangla Abuse / Safety');
      matches.push(m[0]);
      severity = 'critical';
    }
  }

  for (const pat of BANGLISH_MODERATION_PATTERNS) {
    const m = trimmed.match(pat);
    if (m) {
      categories.push('Banglish Harassment / Safety');
      matches.push(m[0]);
      severity = 'critical';
    }
  }

  const urlMatch = trimmed.match(URL_PATTERN);
  if (urlMatch) {
    categories.push('External Link');
    matches.push(urlMatch[0]);
    if (severity === 'none') severity = level === 'strict' ? 'warning' : 'advisory';
  }

  const phoneMatches = normalizeBanglaDigits(trimmed).match(PHONE_PATTERN);
  if (phoneMatches && phoneMatches.length > 0) {
    categories.push('Phone Number');
    matches.push(phoneMatches[0]);
    if (severity === 'none') severity = 'warning';
  }

  if (spamTracker) {
    const spam = spamTracker.recordAndCheck(trimmed);
    if (spam.isSpam) {
      categories.push('Spam / Flood');
      matches.push(spam.reason || 'Spam');
      if (severity === 'none' || severity === 'advisory') severity = 'warning';
    }
  }

  if (categories.length === 0) {
    return { flagged: false, severity: 'none', categories: [], matches: [], recommendation: '' };
  }

  const recommendation =
    severity === 'critical'
      ? 'High-risk content detected. You can block, report, or use Panic Exit immediately.'
      : severity === 'warning'
        ? 'Caution: avoid sharing phone numbers, external links, or spam.'
        : 'External link detected. Verify safety before trusting external destinations.';

  return {
    flagged: true,
    severity,
    categories: Array.from(new Set(categories)),
    matches: matches.slice(0, 3),
    recommendation,
  };
}
