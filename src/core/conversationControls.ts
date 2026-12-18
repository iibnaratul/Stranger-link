/**
 * Helpers for ephemeral conversation controls:
 * - Pre-send personal information advisory warnings (runs strictly on-device).
 * - Conversation timer formatting.
 * - Optional gentle notification sound using Web Audio (zero external assets).
 */

export interface PersonalInfoWarning {
  detected: boolean;
  reasons: string[];
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_RE = /(?:\+?\d[\d\s\-()]{7,}\d)/;
const URL_RE = /(?:https?:\/\/|www\.)\S+/i;

export function detectPersonalInfoBeforeSend(text: string): PersonalInfoWarning {
  const sample = (text || '').trim();
  if (!sample) return { detected: false, reasons: [] };

  const reasons: string[] = [];
  if (EMAIL_RE.test(sample)) reasons.push('email address');
  if (PHONE_RE.test(sample)) reasons.push('phone number');
  if (URL_RE.test(sample)) reasons.push('external link');

  return {
    detected: reasons.length > 0,
    reasons,
  };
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
