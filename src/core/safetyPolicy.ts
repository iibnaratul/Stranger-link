/**
 * Progressive local safety policy:
 * - First small slip -> clear warning quoting the exact message (no ban).
 * - Repeat slip within 30 days -> short escalating cooldown ban.
 * - Serious violation -> strict immediate cooldown.
 * - Clean slate automatically resets after 30 clean days.
 * - Report thank-you flag shown gently on the user's next visit (zero report content stored).
 */

export const SAFETY_STRIKES_KEY = 'strangerlink_safety_strikes_v1';
export const REPORT_THANKS_KEY = 'strangerlink_report_thanks_v1';
export const CLEAN_RESET_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export type SlipSeverity = 'minor' | 'serious';

export interface SafetyStrikeRecord {
  strikes: number;
  lastSlipAt: number;
  cooldownUntil: number;
  lastExcerpt?: string;
}

export interface SafetyActionResult {
  action: 'warning' | 'ban';
  messageBn: string;
  messageEn: string;
  excerpt: string;
  cooldownSec: number;
  strikes: number;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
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

export function readSafetyRecord(now = Date.now(), storage?: StorageLike): SafetyStrikeRecord {
  const s = getStorage(storage);
  if (!s) return { strikes: 0, lastSlipAt: 0, cooldownUntil: 0 };
  try {
    const raw = s.getItem(SAFETY_STRIKES_KEY);
    if (!raw) return { strikes: 0, lastSlipAt: 0, cooldownUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<SafetyStrikeRecord>;
    const lastSlipAt = Number.isFinite(parsed.lastSlipAt) ? Number(parsed.lastSlipAt) : 0;
    const cooldownUntil = Number.isFinite(parsed.cooldownUntil) ? Number(parsed.cooldownUntil) : 0;
    const strikes = Number.isFinite(parsed.strikes) ? Math.max(0, Math.floor(Number(parsed.strikes))) : 0;

    // Reset completely after 30 clean days
    if (lastSlipAt > 0 && now - lastSlipAt >= CLEAN_RESET_WINDOW_MS && now >= cooldownUntil) {
      s.removeItem(SAFETY_STRIKES_KEY);
      return { strikes: 0, lastSlipAt: 0, cooldownUntil: 0 };
    }
    return {
      strikes,
      lastSlipAt,
      cooldownUntil,
      lastExcerpt: typeof parsed.lastExcerpt === 'string' ? parsed.lastExcerpt : undefined,
    };
  } catch {
    return { strikes: 0, lastSlipAt: 0, cooldownUntil: 0 };
  }
}

export function getActiveBanRemainingSec(now = Date.now(), storage?: StorageLike): number {
  const rec = readSafetyRecord(now, storage);
  if (rec.cooldownUntil <= now) return 0;
  return Math.max(1, Math.ceil((rec.cooldownUntil - now) / 1000));
}

export function recordSafetySlip(
  severity: SlipSeverity,
  exactText: string,
  reasonLabel: string,
  now = Date.now(),
  storage?: StorageLike,
): SafetyActionResult {
  const s = getStorage(storage);
  const current = readSafetyRecord(now, storage);
  const excerpt = (exactText || '').trim().replace(/\s+/g, ' ').slice(0, 90);

  let nextStrikes = current.strikes + 1;
  let cooldownSec = 0;
  let action: 'warning' | 'ban' = 'warning';

  if (severity === 'serious') {
    nextStrikes = Math.max(nextStrikes, 2);
    cooldownSec = current.strikes >= 2 ? 24 * 60 * 60 : 30 * 60;
    action = 'ban';
  } else if (nextStrikes === 1) {
    // First small slip: warning only, zero ban
    cooldownSec = 0;
    action = 'warning';
  } else if (nextStrikes === 2) {
    // Repeat within 30 days: short 5-min cooldown
    cooldownSec = 5 * 60;
    action = 'ban';
  } else if (nextStrikes === 3) {
    cooldownSec = 30 * 60;
    action = 'ban';
  } else {
    cooldownSec = 24 * 60 * 60;
    action = 'ban';
  }

  const nextRecord: SafetyStrikeRecord = {
    strikes: nextStrikes,
    lastSlipAt: now,
    cooldownUntil: cooldownSec > 0 ? now + cooldownSec * 1000 : 0,
    lastExcerpt: excerpt,
  };

  if (s) {
    try {
      s.setItem(SAFETY_STRIKES_KEY, JSON.stringify(nextRecord));
    } catch {
      // ignore storage errors
    }
  }

  const minsLabel =
    cooldownSec >= 3600
      ? `${Math.ceil(cooldownSec / 3600)} ঘণ্টা`
      : `${Math.max(1, Math.ceil(cooldownSec / 60))} মিনিট`;
  const minsLabelEn =
    cooldownSec >= 3600
      ? `${Math.ceil(cooldownSec / 3600)}h`
      : `${Math.max(1, Math.ceil(cooldownSec / 60))}m`;

  if (action === 'warning') {
    return {
      action: 'warning',
      excerpt,
      cooldownSec: 0,
      strikes: nextStrikes,
      messageBn: `সতর্কবার্তা (প্রথম বার): "${excerpt}" — ${reasonLabel}। পরের ৩০ দিনে আবার হলে সাময়িক বিরতি দেওয়া হবে।`,
      messageEn: `Warning (1st time): "${excerpt}" — ${reasonLabel}. Repeating within 30 days will trigger a short pause.`,
    };
  }

  return {
    action: 'ban',
    excerpt,
    cooldownSec,
    strikes: nextStrikes,
    messageBn:
      severity === 'serious'
        ? `গুরুতর নিয়ম ভঙ্গের কারণে (${reasonLabel}) ${minsLabel} সাময়িক বিরতি চালু হয়েছে।`
        : `৩০ দিনের মধ্যে আবার নিয়ম ভঙ্গ হয়েছে (${reasonLabel})। ${minsLabel} সাময়িক বিরতি দেওয়া হয়েছে।`,
    messageEn:
      severity === 'serious'
        ? `Serious safety violation (${reasonLabel}). Paused for ${minsLabelEn}.`
        : `Repeated violation within 30 days (${reasonLabel}). Short pause for ${minsLabelEn}.`,
  };
}

export function formatBanCountdownBn(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${h} ঘণ্টা ${m} মিনিট`;
  }
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function clearSafetyStrikes(storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.removeItem(SAFETY_STRIKES_KEY);
  } catch {
    // ignore
  }
}

// Report thank-you flag shown gently on the user's NEXT visit (zero report data stored)
export function markReportSubmittedForNextVisit(storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.setItem(REPORT_THANKS_KEY, 'pending');
  } catch {
    // ignore
  }
}

export function readReportThankYouPending(storage?: StorageLike): boolean {
  const s = getStorage(storage);
  if (!s) return false;
  try {
    const val = s.getItem(REPORT_THANKS_KEY);
    if (val === 'pending') {
      // Transition to 'ready' on the current session? Better: caller promotes or clears on visit/dismiss.
      return false;
    }
    return val === 'show';
  } catch {
    return false;
  }
}

/**
 * Call once on app boot: promotes a 'pending' flag from a previous visit into 'show'
 * so the thank-you banner appears gently on the NEXT visit (never the same session).
 */
export function promoteReportThankYouOnVisit(storage?: StorageLike): boolean {
  const s = getStorage(storage);
  if (!s) return false;
  try {
    const val = s.getItem(REPORT_THANKS_KEY);
    if (val === 'pending' || val === 'show') {
      s.setItem(REPORT_THANKS_KEY, 'show');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function dismissReportThankYou(storage?: StorageLike): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.removeItem(REPORT_THANKS_KEY);
  } catch {
    // ignore
  }
}
