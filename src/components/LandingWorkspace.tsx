import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRight,
  Bell,
  BellRing,
  ChevronDown,
  Flame,
  Lock,
  MessageCircle,
  Plus,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AGE_BRACKETS,
  COUNTRY_OPTIONS,
  FEELING_OPTIONS,
  INTENTION_OPTIONS,
  INTEREST_LABELS_BN,
  LANGUAGE_OPTIONS,
  LOCATION_MODES,
  MATCHING_MODES,
  MAX_INTERESTS,
  MOOD_OPTIONS,
  REGION_OPTIONS,
  SUGGESTED_INTERESTS,
} from '../core/preferences';
import { UI_STRINGS, type UiLocale } from '../core/i18n';
import {
  getDailyQuestion,
  getDhakaAddaStatus,
  getSavedAddaReminderDate,
  saveAddaReminderDate,
  type PersonalLocalStats,
} from '../core/adda';
import { formatPostChatInviteText } from '../core/conversationControls';
import type { GlobalPresenceStats, UserPreferences } from '../core/types';
import type { NetworkHealthSnapshot } from '../core/networkHealth';
import { LiveOnlineCounter, type PresenceStatus } from './LiveOnlineCounter';
import { PWAInstallButton } from './PWAInstallButton';
import { ShareButtons } from './ShareButtons';

interface RematchState {
  rematchId: string;
  rematchToken: string;
  expiresAt: number;
  status: 'idle' | 'waiting' | 'peer_requested' | 'expired';
}

interface LandingWorkspaceProps {
  locale: UiLocale;
  preferences: UserPreferences;
  age18Accepted: boolean;
  onChange: (next: UserPreferences) => void;
  onStartChatting: () => void;
  onRequestRematch: () => void;
  onOpenSettings: () => void;
  onOpenArchitecture: () => void;
  onOpenReport: () => void;
  onOpenWhatsNew?: () => void;
  lowBandwidthMode: boolean;
  endedReason: string | null;
  rematch: RematchState | null;
  completedChatsCount: number;
  serverWakingUp: boolean;
  serverRestartBanner: { messageBn: string; messageEn: string; graceSec: number } | null;
  skipCooldownSec: number;
  personalStats: PersonalLocalStats;
  globalStats: GlobalPresenceStats | null;
  presenceStatus: PresenceStatus;
  networkHealth: NetworkHealthSnapshot;
}

export const LandingWorkspace: React.FC<LandingWorkspaceProps> = ({
  locale,
  preferences,
  age18Accepted,
  onChange,
  onStartChatting,
  onRequestRematch,
  onOpenSettings,
  onOpenArchitecture,
  onOpenReport,
  onOpenWhatsNew,
  endedReason,
  rematch,
  completedChatsCount,
  serverWakingUp,
  serverRestartBanner,
  skipCooldownSec,
  personalStats,
  globalStats,
  presenceStatus,
  networkHealth,
}) => {
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [customInterest, setCustomInterest] = useState('');
  const [rematchRemainingSec, setRematchRemainingSec] = useState(0);
  const [addaStatus, setAddaStatus] = useState(() => getDhakaAddaStatus());
  const [reminderSavedDate, setReminderSavedDate] = useState<string | null>(() =>
    getSavedAddaReminderDate(),
  );
  const [reminderNote, setReminderNote] = useState<string | null>(null);
  const strings = UI_STRINGS[locale];
  const dailyQuestion = getDailyQuestion();

  useEffect(() => {
    const id = setInterval(() => {
      const next = getDhakaAddaStatus();
      setAddaStatus(next);
      if (
        next.isActive &&
        reminderSavedDate === next.dhakaDateKey &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        try {
          new window.Notification('আড্ডা চলছে 🔥 — STRANGER//LINK', {
            body: 'রাত ১০টার আড্ডা শুরু হয়েছে! এখনই কথা বলো।',
          });
          setReminderSavedDate('notified_' + next.dhakaDateKey);
          saveAddaReminderDate('notified_' + next.dhakaDateKey);
        } catch {
          // ignore notification restrictions
        }
      }
    }, 1000);
    return () => clearInterval(id);
  }, [reminderSavedDate]);

  const handleEnableAddaReminder = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setReminderNote(
        locale === 'en'
          ? 'Browser notifications are not supported on this device.'
          : 'এই ব্রাউজারে নোটিফিকেশন সাপোর্ট নেই।',
      );
      return;
    }
    try {
      let perm = window.Notification.permission;
      if (perm === 'default') {
        perm = await window.Notification.requestPermission();
      }
      if (perm === 'granted') {
        saveAddaReminderDate(addaStatus.dhakaDateKey);
        setReminderSavedDate(addaStatus.dhakaDateKey);
        setReminderNote(
          locale === 'en'
            ? 'Reminder enabled for 10 PM BD while this tab stays open.'
            : 'রিমাইন্ডার চালু হয়েছে — ট্যাব খোলা থাকলে রাত ১০টায় জানানো হবে।',
        );
      } else {
        setReminderNote(
          locale === 'en'
            ? 'Notification permission denied in browser settings.'
            : 'ব্রাউজার সেটিংস থেকে নোটিফিকেশন অনুমতি দেওয়া হয়নি।',
        );
      }
    } catch {
      setReminderNote(
        locale === 'en'
          ? 'Could not enable notification reminder.'
          : 'রিমাইন্ডার চালু করা যায়নি।',
      );
    }
  };

  const reminderActiveToday =
    reminderSavedDate === addaStatus.dhakaDateKey ||
    reminderSavedDate === 'notified_' + addaStatus.dhakaDateKey;
  const qrUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/?ref=group`
      : 'https://stranger-link.onrender.com/?ref=group';

  useEffect(() => {
    if (!rematch) {
      setRematchRemainingSec(0);
      return;
    }
    const tick = () => {
      setRematchRemainingSec(Math.max(0, Math.ceil((rematch.expiresAt - Date.now()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [rematch]);

  const toggleInterest = (tag: string) => {
    const exists = preferences.interests.includes(tag);
    if (exists) {
      onChange({
        ...preferences,
        interests: preferences.interests.filter((t) => t !== tag),
      });
    } else if (preferences.interests.length < MAX_INTERESTS) {
      onChange({
        ...preferences,
        interests: [...preferences.interests, tag],
      });
    }
  };

  const addCustomInterest = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customInterest.trim().toLowerCase().slice(0, 24);
    if (!clean) return;
    if (!preferences.interests.includes(clean) && preferences.interests.length < MAX_INTERESTS) {
      onChange({
        ...preferences,
        interests: [...preferences.interests, clean],
      });
    }
    setCustomInterest('');
  };

  // Simple connected dot on landing (technical latency details stay inside chat/settings)
  const simpleDot =
    networkHealth.status === 'CONNECTED'
      ? { color: 'bg-[var(--status-safe)]', label: strings.connectedDot }
      : networkHealth.status === 'DISCONNECTED'
        ? { color: 'bg-[var(--danger)]', label: strings.offlineDot }
        : networkHealth.status === 'RECONNECTING' || networkHealth.status === 'UNSTABLE'
          ? { color: 'bg-[var(--status-wait)] animate-pulse', label: strings.reconnectingDot }
          : { color: 'bg-[var(--accent-live)] animate-pulse', label: serverWakingUp ? strings.wakingUpLabel : strings.connectingDot };

  const addaGlow = addaStatus.isActive || addaStatus.countdownSec <= 1800;

  const prefSummary = `${preferences.mood} · ${preferences.intention} · ${preferences.language}`;
  const showRematchCard = rematch && rematchRemainingSec > 0 && rematch.status !== 'expired';
  const showPostChatPwaPrompt = completedChatsCount >= 1 && Boolean(endedReason);

  return (
    <div className="relative min-h-[calc(100vh-3.5rem)] overflow-hidden">
      {/* Subtle CSS-only drifting stars (pauses under prefers-reduced-motion) */}
      <div className="ambient-stars" aria-hidden="true" />

      <main
        id="top"
        className="relative z-10 mx-auto max-w-2xl px-4 sm:px-6 pb-24 md:pb-6 pt-6 sm:pt-10 flex flex-col min-h-[calc(100vh-3.5rem)] anim-fade-slide"
      >
        {/* Cold-start wake-up skeleton banner (Render free 15m idle wake) */}
        {serverWakingUp && (
          <div
            role="status"
            data-testid="cold-start-skeleton"
            className="glass-panel mb-5 rounded-2xl border border-[var(--status-wait)]/40 p-4 flex items-center gap-3"
          >
            <span className="h-3 w-3 rounded-full bg-[var(--status-wait)] animate-pulse shrink-0" aria-hidden="true" />
            <div className="space-y-0.5 text-left">
              <p className="text-sm font-semibold text-[var(--text-primary)]">সার্ভার জাগছে…</p>
              <p className="text-xs text-[var(--text-muted)]">
                {locale === 'en'
                  ? 'Auto-retrying in the background — usually ready in 10–25 seconds.'
                  : 'স্বয়ংক্রিয়ভাবে আবার যুক্ত হচ্ছে — সাধারণত ১০–২৫ সেকেন্ড লাগে।'}
              </p>
            </div>
          </div>
        )}

        {/* Graceful server restarting notice */}
        {serverRestartBanner && (
          <div
            role="status"
            data-testid="server-restarting-banner"
            className="mb-5 rounded-2xl border border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/10 px-4 py-3 text-xs text-[var(--text-primary)]"
          >
            {locale === 'en' ? serverRestartBanner.messageEn : serverRestartBanner.messageBn}
          </div>
        )}

        {/* Post-chat ended banner + 60s Rematch + Invitation-only share + Post-chat PWA install */}
        {endedReason && (
          <div
            role="status"
            data-testid="post-chat-card"
            className="glass-panel mb-6 rounded-2xl p-4 space-y-3 anim-fade-slide"
          >
            <p className="text-xs text-[var(--text-muted)]">{endedReason}</p>

            {showRematchCard && rematch && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--text-primary)]/8 pt-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{strings.rematchTitle}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {rematch.status === 'waiting'
                      ? strings.rematchWaiting
                      : rematch.status === 'peer_requested'
                        ? strings.rematchPeerReady
                        : strings.rematchSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="rematch-btn"
                  disabled={rematch.status === 'waiting'}
                  onClick={onRequestRematch}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] disabled:opacity-60 min-h-[48px] cursor-pointer anim-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {rematch.status === 'waiting'
                    ? `${rematchRemainingSec}s`
                    : `${strings.rematchBtn} (${rematchRemainingSec}s)`}
                </button>
              </div>
            )}

            {/* Post-chat share card: strictly invitation only — never chat content */}
            <div className="border-t border-[var(--text-primary)]/8 pt-3 space-y-2 text-center">
              <p className="text-[11px] text-[var(--text-muted)]">
                {locale === 'en'
                  ? 'Invite friends (only the link & Adda time are shared — never chat content):'
                  : 'বন্ধুদের আমন্ত্রণ জানাও (শুধু লিংক আর আড্ডার সময় শেয়ার হবে, কোনো চ্যাট না):'}
              </p>
              <ShareButtons
                locale={locale}
                onlineCount={globalStats?.online ?? null}
                compact
                customText={formatPostChatInviteText(locale)}
              />
            </div>

            {/* PWA install prompt appears ONLY after first completed chat — NEVER on initial landing */}
            {showPostChatPwaPrompt && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--text-primary)]/8 pt-3">
                <span className="text-xs text-[var(--text-muted)]">
                  {locale === 'bn'
                    ? 'এক ট্যাপেই আবার আসতে অ্যাপটি ইনস্টল করো'
                    : 'Enjoyed the chat? Add StrangerLink for one-tap access'}
                </span>
                <PWAInstallButton />
              </div>
            )}
          </div>
        )}

        {/* Skip cooldown notice if triggered */}
        {skipCooldownSec > 0 && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-[var(--accent-connection)]/35 bg-[var(--accent-connection)]/10 px-4 py-2.5 text-xs text-[var(--text-primary)]"
          >
            {strings.skipCooldownNotice(skipCooldownSec)}
          </div>
        )}

        {/* Above-the-fold Hero — zero scroll needed on 390×844 mobile */}
        <section className="flex flex-col items-center text-center space-y-5 sm:space-y-6">
          <div className="inline-flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <span className={`h-2 w-2 rounded-full ${simpleDot.color}`} aria-hidden="true" />
            <span>{simpleDot.label}</span>
          </div>

          <div className="space-y-2.5">
            <h1 className="font-display text-[2rem] sm:text-5xl font-semibold tracking-tight text-[var(--text-primary)] leading-[1.15] text-balance">
              {strings.heroHeadline}
            </h1>
            <p className="text-sm sm:text-base font-medium text-[var(--text-muted)]">
              {strings.heroEnglishSub}
            </p>
            <p className="text-sm sm:text-base text-[var(--text-primary)]/80 max-w-md mx-auto pt-0.5">
              {strings.heroSubtext}
            </p>
          </div>

          {/* Pulsing Live Online Presence Badge */}
          <div className="w-full flex justify-center pt-1">
            <LiveOnlineCounter
              stats={globalStats}
              status={presenceStatus}
              locale={locale}
              wakingUp={serverWakingUp}
            />
          </div>

          {/* Primary One-Tap CTA (56px+ height) + Integrated 18+ notice */}
          <div className="w-full max-w-md space-y-2.5 pt-1">
            <button
              type="button"
              onClick={onStartChatting}
              data-testid="start-chatting-cta"
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-2xl bg-[var(--accent-connection)] px-6 py-4 text-base font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] transition-all min-h-[58px] shadow-lg shadow-[var(--accent-connection)]/20 cursor-pointer anim-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"
            >
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{strings.startCta}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>

            <p data-testid="age-18-notice" className="text-[11px] text-[var(--text-muted)] leading-relaxed px-2">
              {age18Accepted ? strings.age18ConfirmedHint : strings.age18ShortNotice}
            </p>
          </div>

          {/* 3 Short Icon Rows replacing long privacy paragraphs */}
          <ul
            aria-label="Core privacy promises"
            className="flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-5 pt-2 text-xs text-[var(--text-muted)]"
          >
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true">🔒</span>
              <span>{strings.trustEncrypted}</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true">👻</span>
              <span>{strings.trustNoAccounts}</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true">💨</span>
              <span>{strings.trustVanishes}</span>
            </li>
          </ul>

          {/* Daily "আড্ডার সময়" (22:00 Asia/Dhaka) + "আজকের প্রশ্ন" (Daily Question) */}
          <div className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-left">
            <div
              data-testid="adda-time-card"
              className={`glass-panel rounded-2xl p-4 space-y-2.5 ${
                addaStatus.isActive
                  ? 'border-[var(--accent-connection)]/60 bg-[var(--accent-connection)]/12'
                  : ''
              } ${addaGlow ? 'anim-adda-glow' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-connection)]">
                  <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>আড্ডার সময়</span>
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">22:00 BD</span>
              </div>

              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {addaStatus.isActive ? 'আড্ডা চলছে 🔥' : 'রাত ১০টায় সবাই একসাথে'}
                </p>
                <p
                  data-testid="adda-countdown"
                  className="font-mono-tabular text-lg font-semibold text-[var(--accent-connection)]"
                >
                  {addaStatus.formattedCountdown}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {addaStatus.isActive
                    ? locale === 'en'
                      ? 'Remaining in tonight’s Adda hour'
                      : 'আজকের আড্ডার বাকি সময়'
                    : locale === 'en'
                      ? 'Until 10 PM Asia/Dhaka'
                      : 'বাংলাদেশ সময় রাত ১০টা শুরু হতে বাকি'}
                </p>
              </div>

              {!addaStatus.isActive && (
                <button
                  type="button"
                  data-testid="adda-reminder-btn"
                  onClick={() => void handleEnableAddaReminder()}
                  aria-label="রাত ১০টার আড্ডার জন্য ব্রাউজার রিমাইন্ডার চালু করো"
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-connection)]/35 bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-connection)]/15 min-h-[48px] cursor-pointer"
                >
                  {reminderActiveToday ? (
                    <BellRing className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
                  ) : (
                    <Bell className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
                  )}
                  <span>
                    {reminderActiveToday
                      ? locale === 'en'
                        ? 'Reminder On'
                        : 'রিমাইন্ডার চালু আছে'
                      : locale === 'en'
                        ? 'Remind me (no push server)'
                        : 'রিমাইন্ডার দাও'}
                  </span>
                </button>
              )}
              {reminderNote && <p className="text-[11px] text-[var(--text-muted)]">{reminderNote}</p>}
            </div>

            <div
              data-testid="daily-question-card"
              className="glass-panel rounded-2xl p-4 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-connection)]">
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>আজকের প্রশ্ন</span>
                </span>
                <p className="text-sm font-medium text-[var(--text-primary)] leading-relaxed">
                  “{dailyQuestion.question}”
                </p>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {locale === 'en'
                  ? 'Appears first when you match today.'
                  : 'ম্যাচ হলেই প্রথম চিপ হিসেবে থাকবে।'}
              </p>
            </div>
          </div>

          {/* Collapsed Optional Preferences */}
          <div id="preferences" className="w-full max-w-xl pt-3">
            <button
              type="button"
              aria-expanded={preferencesOpen}
              aria-controls="optional-preferences-panel"
              onClick={() => setPreferencesOpen((open) => !open)}
              data-testid="toggle-optional-preferences"
              className="glass-card w-full inline-flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-xs text-[var(--text-muted)] hover:border-[var(--text-primary)]/25 transition-colors min-h-[48px] cursor-pointer anim-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-connection)] shrink-0" aria-hidden="true" />
                <span className="font-medium text-[var(--text-primary)] shrink-0">{strings.preferencesToggle}</span>
                <span className="text-[var(--text-muted)] truncate hidden sm:inline">· {prefSummary}</span>
              </span>
              <ChevronDown
                className={`h-4 w-4 text-[var(--text-muted)] shrink-0 transition-transform ${
                  preferencesOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {preferencesOpen && (
              <section
                id="optional-preferences-panel"
                aria-label="Optional Matching Preferences"
                className="glass-panel mt-3 rounded-2xl p-5 text-left space-y-5 anim-fade-slide"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--text-primary)]/8 pb-3">
                  <p className="text-xs text-[var(--text-muted)]">
                    Optional — skip anytime to match instantly with defaults.
                  </p>
                  <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">18+ Only</span>
                </div>

                {/* Age Bracket */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[var(--text-primary)]">Age bracket</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {AGE_BRACKETS.map((age) => {
                      const active = preferences.ageBracket === age;
                      return (
                        <button
                          key={age}
                          type="button"
                          onClick={() => onChange({ ...preferences, ageBracket: age })}
                          className={`rounded-xl border px-3 py-2 text-sm font-medium transition-colors min-h-[42px] cursor-pointer ${
                            active
                              ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--text-primary)]'
                              : 'border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {age}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Mood & Feeling */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-[var(--text-primary)]">Current mood</label>
                    <div className="flex flex-wrap gap-1.5">
                      {MOOD_OPTIONS.map((mood) => {
                        const active = preferences.mood === mood;
                        return (
                          <button
                            key={mood}
                            type="button"
                            onClick={() => onChange({ ...preferences, mood })}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[38px] cursor-pointer ${
                              active
                                ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--text-primary)]'
                                : 'border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {mood}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-[var(--text-primary)]">Current feeling</label>
                    <div className="flex flex-wrap gap-1.5">
                      {FEELING_OPTIONS.map((feeling) => {
                        const active = preferences.feeling === feeling;
                        return (
                          <button
                            key={feeling}
                            type="button"
                            onClick={() => onChange({ ...preferences, feeling })}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[38px] cursor-pointer ${
                              active
                                ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--text-primary)]'
                                : 'border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {feeling}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Conversation Intention */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[var(--text-primary)]">
                    Conversation intention
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {INTENTION_OPTIONS.map((intention) => {
                      const active = preferences.intention === intention;
                      return (
                        <button
                          key={intention}
                          type="button"
                          onClick={() => onChange({ ...preferences, intention })}
                          className={`rounded-xl border px-2.5 py-2 text-xs font-medium text-left transition-colors min-h-[42px] cursor-pointer ${
                            active
                              ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--text-primary)]'
                              : 'border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {intention}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Location & Language */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label htmlFor="location-select" className="block text-xs font-medium text-[var(--text-primary)]">
                      Location preference (no GPS)
                    </label>
                    <select
                      id="location-select"
                      value={preferences.locationMode}
                      onChange={(e) =>
                        onChange({
                          ...preferences,
                          locationMode: e.target.value as UserPreferences['locationMode'],
                        })
                      }
                      className="w-full rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] min-h-[42px]"
                    >
                      {LOCATION_MODES.map((loc) => (
                        <option key={loc.value} value={loc.value}>
                          {loc.label}
                        </option>
                      ))}
                    </select>

                    {(preferences.locationMode === 'manual_country' ||
                      preferences.locationMode === 'same_country') && (
                      <select
                        aria-label="Select country"
                        value={preferences.countryCode}
                        onChange={(e) => onChange({ ...preferences, countryCode: e.target.value })}
                        className="w-full rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] min-h-[42px]"
                      >
                        <option value="">Choose country (or leave blank for Anywhere)</option>
                        {COUNTRY_OPTIONS.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    )}

                    {preferences.locationMode === 'same_region' && (
                      <select
                        aria-label="Select region"
                        value={preferences.region}
                        onChange={(e) => onChange({ ...preferences, region: e.target.value })}
                        className="w-full rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] min-h-[42px]"
                      >
                        {REGION_OPTIONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="language-select" className="block text-xs font-medium text-[var(--text-primary)]">
                      Preferred language
                    </label>
                    <select
                      id="language-select"
                      value={preferences.language}
                      onChange={(e) =>
                        onChange({
                          ...preferences,
                          language: e.target.value as UserPreferences['language'],
                        })
                      }
                      className="w-full rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] min-h-[42px]"
                    >
                      {LANGUAGE_OPTIONS.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>

                    <label htmlFor="mode-select" className="block text-xs font-medium text-[var(--text-primary)] pt-1">
                      Matching mode
                    </label>
                    <select
                      id="mode-select"
                      value={preferences.matchingMode}
                      onChange={(e) =>
                        onChange({
                          ...preferences,
                          matchingMode: e.target.value as UserPreferences['matchingMode'],
                        })
                      }
                      className="w-full rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] min-h-[42px]"
                    >
                      {MATCHING_MODES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Interests */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-[var(--text-primary)]">
                      {locale === 'en'
                        ? `Optional interests (pick 3–${MAX_INTERESTS})`
                        : `পছন্দের টপিক (৩–${MAX_INTERESTS}টি বেছে নাও)`}
                    </label>
                    <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                      {preferences.interests.length}/{MAX_INTERESTS}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTED_INTERESTS.map((tag) => {
                      const active = preferences.interests.includes(tag);
                      const bnLabel = INTEREST_LABELS_BN[tag];
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleInterest(tag)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[38px] cursor-pointer anim-press ${
                            active
                              ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/18 text-[var(--text-primary)]'
                              : 'border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {locale === 'en' || !bnLabel ? tag : `${bnLabel} · ${tag}`}
                        </button>
                      );
                    })}
                  </div>
                  <form onSubmit={addCustomInterest} className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={customInterest}
                      onChange={(e) => setCustomInterest(e.target.value)}
                      placeholder="Add custom topic..."
                      aria-label="Add custom interest"
                      maxLength={24}
                      className="flex-1 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] min-h-[42px]"
                    />
                    <button
                      type="submit"
                      aria-label="Add interest"
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[42px] cursor-pointer"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add
                    </button>
                  </form>
                  {preferences.interests.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {preferences.interests.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleInterest(tag)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/10 px-2.5 py-1 text-xs text-[var(--text-primary)] cursor-pointer"
                        >
                          <span>{tag}</span>
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onStartChatting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-connection)] px-5 py-3 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] min-h-[46px] cursor-pointer"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  {strings.startCta}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </section>
            )}
          </div>

          {/* Share Buttons (Facebook / WhatsApp with live Bangla count & tonight's adda time) */}
          <div className="pt-2">
            <ShareButtons locale={locale} onlineCount={globalStats?.online ?? null} refTag="fb" />
          </div>
        </section>

        {/* QR code card for stories/screenshots + local-only personal stats */}
        <section className="glass-card mt-6 w-full max-w-xl mx-auto grid grid-cols-1 sm:grid-cols-[auto_1fr] items-center gap-4 rounded-2xl p-4">
          <div
            data-testid="landing-qr-code"
            className="mx-auto sm:mx-0 rounded-xl bg-white p-2.5 w-fit"
          >
            <QRCodeSVG value={qrUrl} size={96} level="M" />
          </div>
          <div className="text-center sm:text-left space-y-1.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {locale === 'en' ? 'Scan to join tonight’s Adda' : 'স্ক্রিনশট বা স্টোরির জন্য QR কোড'}
            </p>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              {locale === 'en'
                ? 'Generated right in your browser — share in stories or group chats.'
                : 'তোমার ফোনেই তৈরি হয়েছে — বন্ধুদের সাথে শেয়ার করতে স্ক্যান বা স্ক্রিনশট নাও।'}
            </p>
            <p
              data-testid="personal-local-stats"
              className="text-[11px] font-mono-tabular text-[var(--text-muted)] pt-0.5"
            >
              {locale === 'en'
                ? `Saved only on this device: ${personalStats.visits} visits · ${personalStats.chats} chats`
                : `শুধু এই ফোনেই জমা: ${personalStats.visits} বার আসা · ${personalStats.chats} টি আড্ডা`}
            </p>
          </div>
        </section>

        {/* Below-the-fold Collapsed Privacy & Security Accordion */}
        <section id="guarantees" className="mt-6 w-full max-w-xl mx-auto">
          <button
            type="button"
            aria-expanded={privacyOpen}
            aria-controls="privacy-security-accordion"
            onClick={() => setPrivacyOpen((open) => !open)}
            className="glass-card w-full inline-flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-xs text-[var(--text-muted)] hover:border-[var(--text-primary)]/25 transition-colors min-h-[48px] cursor-pointer anim-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
          >
            <span className="inline-flex items-center gap-2">
              <Shield className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
              <span className="font-medium text-[var(--text-primary)]">{strings.privacyAccordionTitle}</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${
                privacyOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {privacyOpen && (
            <div
              id="privacy-security-accordion"
              className="glass-panel mt-3 rounded-2xl p-5 space-y-4 text-xs text-[var(--text-muted)] leading-relaxed anim-fade-slide"
            >
              <div className="space-y-1.5">
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  Honest Privacy Boundaries
                </h2>
                <p>
                  No accounts, friend lists, or server chat logs. Only a non-identifying 18+ flag
                  (and your UI language preference) may be saved in browser localStorage. Aggregate
                  visit/match counters live in volatile RAM and reset when the server restarts.
                  Browsers cannot block OS screenshots or hide IP metadata from STUN/TURN relays.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  Verified Ephemeral Cryptography
                </h2>
                <p>
                  Every match generates fresh ECDH P-256 keys, derives separate AES-256-GCM keys via
                  HKDF-SHA256 for text, media, and games, and includes a 6-part Safety Number to
                  verify session integrity.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[38px] cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
                  Privacy &amp; Relay Controls
                </button>
                <button
                  type="button"
                  onClick={onOpenArchitecture}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[38px] cursor-pointer"
                >
                  <Shield className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
                  Security &amp; Limits
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Minimal Footer */}
        <footer className="mt-auto pt-6 border-t border-[var(--text-primary)]/8 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] text-[var(--text-muted)]">
          <span>{strings.footerAge}</span>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <button
            type="button"
            onClick={onOpenArchitecture}
            className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {strings.footerSafety}
          </button>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <button
            type="button"
            onClick={onOpenReport}
            className="hover:text-[var(--danger)] transition-colors cursor-pointer"
          >
            {strings.footerReport}
          </button>
          {onOpenWhatsNew && (
            <>
              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
              <button
                type="button"
                data-testid="open-whats-new-btn"
                onClick={onOpenWhatsNew}
                className="inline-flex items-center gap-1 hover:text-[var(--accent-connection)] transition-colors cursor-pointer"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>{locale === 'en' ? "What's New" : 'নতুন কী এসেছে'}</span>
              </button>
            </>
          )}
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <span>{strings.footerMadeIn}</span>
        </footer>
      </main>
    </div>
  );
};
