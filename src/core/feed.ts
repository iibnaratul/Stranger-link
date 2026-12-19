/**
 * Shared types and pure helpers for the "ছায়া" anonymous daily feed.
 * Enforces strict privacy rules:
 * - Chronological only (no algorithmic ranking).
 * - Public views never expose like/শুনলাম counts; only the post author sees their private count.
 * - Strict 280-char limit, 24h auto-expiry, PII blocking (Bangla + English digits/bKash/links).
 * - Client-side EXIF stripping via canvas re-encode to JPEG (<= 1 MB).
 */

import { detectPersonalInfoBeforeSend } from './conversationControls';
import { toBanglaDigits } from './identity';
import { moderateText } from './moderation';

export const FEED_POST_MAX_LEN = 280;
export const FEED_MAX_IMAGE_BYTES = 1_048_576; // 1 MB
export const FEED_RATE_LIMIT_PER_HOUR = 5;
export const FEED_RATE_LIMIT_PER_DAY = 30;
export const FEED_AUTO_HIDE_REPORTS = 3;
export const FEED_POST_TTL_MS = 24 * 60 * 60 * 1000;

export interface PublicFeedPost {
  id: string;
  authorRef: string; // daily HMAC opaque ref (for blocking/public card lookup — never raw authorKey)
  alias: string;
  mood: string;
  text: string;
  imageDataUrl?: string;
  createdAt: number;
  expiresAt: number;
  isDailyAnswer: boolean;
  dailyQuestionText?: string;
  allowDirectChat: boolean;
  authorOnline: boolean;
  isMine: boolean;
  hasShunlamByMe: boolean;
  shunlamCount?: number; // Strictly populated ONLY when isMine === true
  hidden?: boolean;
  reportCount?: number; // Strictly populated ONLY for authenticated admin moderation views
}

export interface PublicAliasCard {
  authorRef: string;
  alias: string;
  mood: string;
  postsToday: number;
  allowDirectChat: boolean;
  online: boolean;
}

export interface FeedValidationResult {
  ok: boolean;
  errorBn?: string;
  errorEn?: string;
  reasons?: string[];
}

export function validateFeedPostText(text: string): FeedValidationResult {
  const clean = (text || '').trim();
  if (!clean) {
    return {
      ok: false,
      errorBn: 'কিছু লিখে তারপর পোস্ট করো।',
      errorEn: 'Write something before posting.',
    };
  }
  if (clean.length > FEED_POST_MAX_LEN) {
    return {
      ok: false,
      errorBn: `সর্বোচ্চ ${toBanglaDigits(FEED_POST_MAX_LEN)} অক্ষরের মধ্যে লেখো।`,
      errorEn: `Keep posts within ${FEED_POST_MAX_LEN} characters.`,
    };
  }

  const pii = detectPersonalInfoBeforeSend(clean);
  if (pii.detected) {
    return {
      ok: false,
      errorBn: `নিরাপত্তার জন্য ফোন নম্বর, বিকাশ/নগদ বা লিংক পোস্ট করা যাবে না (${pii.reasons.join(', ')})।`,
      errorEn: `Blocked for your safety: phone numbers, wallet numbers, or links are not allowed (${pii.reasons.join(', ')}).`,
      reasons: pii.reasons,
    };
  }

  const mod = moderateText(clean, 'strict');
  if (mod.severity === 'critical') {
    return {
      ok: false,
      errorBn: 'হুমকি বা আপত্তিকর ভাষা পোস্ট করা যাবে না।',
      errorEn: 'Threats or abusive content are not allowed.',
      reasons: mod.categories,
    };
  }

  return { ok: true };
}

export function formatRelativeTimeBn(createdAt: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - createdAt) / 1000));
  if (diffSec < 60) return 'এইমাত্র';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${toBanglaDigits(mins)} মিনিট আগে`;
  const hrs = Math.floor(mins / 60);
  return `${toBanglaDigits(hrs)} ঘণ্টা আগে`;
}

export function formatRemainingTtlBn(expiresAt: number, now = Date.now()): string {
  const diffMs = Math.max(0, expiresAt - now);
  const hrs = Math.floor(diffMs / 3_600_000);
  if (hrs >= 1) return `${toBanglaDigits(hrs)} ঘণ্টা বাকি`;
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  return `${toBanglaDigits(mins)} মিনিট বাকি`;
}

/**
 * Strips EXIF/GPS metadata by redrawing the selected image onto a fresh HTML canvas
 * and encoding as JPEG/WebP guaranteed <= FEED_MAX_IMAGE_BYTES (1 MB).
 */
export async function stripImageExifAndCompress(
  file: File,
  dataSaver = false,
): Promise<{ ok: boolean; dataUrl?: string; sizeBytes?: number; error?: string }> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return { ok: false, error: 'শুধু JPG, PNG বা WebP ছবি দেওয়া যাবে।' };
  }
  if (file.size > 12 * 1024 * 1024) {
    return { ok: false, error: 'ছবিটা অনেক বড় (সর্বোচ্চ ১২ MB ইনপুট)।' };
  }

  const bitmap = await createImageBitmap(file);
  try {
    const maxEdge = dataSaver ? 800 : 1200;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, error: 'ছবি প্রক্রিয়া করা যায়নি।' };
    ctx.drawImage(bitmap, 0, 0, width, height);

    const qualities = dataSaver ? [0.68, 0.52, 0.38] : [0.82, 0.68, 0.54, 0.4];
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      const base64Part = dataUrl.split(',')[1] || '';
      const approxBytes = Math.ceil((base64Part.length * 3) / 4);
      if (approxBytes <= FEED_MAX_IMAGE_BYTES) {
        return { ok: true, dataUrl, sizeBytes: approxBytes };
      }
    }
    return { ok: false, error: 'ছবিটা ১ MB-এর নিচে নামানো যায়নি। অন্য ছবি চেষ্টা করো।' };
  } finally {
    bitmap.close();
  }
}
