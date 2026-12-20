import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, CheckCircle2, Loader2, ShieldCheck, X } from 'lucide-react';
import { UI_STRINGS, type UiLocale } from '../core/i18n';
import { getDailyQuestion, getDhakaAddaStatus } from '../core/adda';
import type { PublicFeedPost } from '../core/feed';
import { MATCHING_MODES } from '../core/preferences';
import { playSubtleNotificationChime } from '../core/conversationControls';
import type {
  GlobalPresenceStats,
  MatchingMode,
  PeerPublicSummary,
  SessionLifecycleState,
} from '../core/types';
import type { NetworkHealthSnapshot } from '../core/networkHealth';
import { NetworkHealthIndicator } from './NetworkHealthIndicator';
import { SoloWaitingGame } from './SoloWaitingGame';

interface MatchmakingScreenProps {
  locale: UiLocale;
  lifecycle: SessionLifecycleState;
  globalStats: GlobalPresenceStats | null;
  queueStatus: {
    position: number;
    queueSize: number;
    waitMs: number;
    relaxationStage: 0 | 1 | 2 | 3;
    note: string;
  } | null;
  currentMode: MatchingMode;
  peerSummary: PeerPublicSummary | null;
  compatibilityScore: number;
  compatibilityReasons: string[];
  networkHealth?: NetworkHealthSnapshot;
  onSwitchMode: (mode: MatchingMode) => void;
  onCancel: () => void;
  feedPreviewPosts?: PublicFeedPost[];
  onOpenFeedTab?: () => void;
}

const LIFECYCLE_STEPS: Array<{ state: SessionLifecycleState; label: string }> = [
  { state: 'WAITING', label: 'Queueing' },
  { state: 'MATCH_FOUND', label: 'Match Found' },
  { state: 'NEGOTIATING', label: 'Securing' },
  { state: 'ENCRYPTION_READY', label: 'Ready' },
];

export const MatchmakingScreen: React.FC<MatchmakingScreenProps> = ({
  locale,
  lifecycle,
  globalStats,
  queueStatus,
  currentMode,
  peerSummary,
  compatibilityScore,
  compatibilityReasons,
  networkHealth,
  onSwitchMode,
  onCancel,
  feedPreviewPosts = [],
  onOpenFeedTab,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const titleBackupRef = useRef<string>('STRANGER//LINK');
  const flashTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const strings = UI_STRINGS[locale];
  const addaStatus = getDhakaAddaStatus();
  const dailyQuestion = getDailyQuestion();

  useEffect(() => {
    if (typeof document !== 'undefined') {
      titleBackupRef.current = document.title;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => {
      clearInterval(timer);
      if (flashTimerRef.current) {
        clearInterval(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      if (typeof document !== 'undefined') {
        document.title = titleBackupRef.current;
      }
    };
  }, [lifecycle]);

  // Flash tab title & play gentle chime on match when user enabled "notify me"
  useEffect(() => {
    if (notifyEnabled && lifecycle === 'MATCH_FOUND') {
      playSubtleNotificationChime();
      if (typeof document !== 'undefined') {
        let on = false;
        flashTimerRef.current = setInterval(() => {
          on = !on;
          document.title = on ? '🔥 ম্যাচ পাওয়া গেছে! — STRANGER//LINK' : titleBackupRef.current;
        }, 700);
        setTimeout(() => {
          if (flashTimerRef.current) {
            clearInterval(flashTimerRef.current);
            flashTimerRef.current = null;
          }
          document.title = titleBackupRef.current;
        }, 12_000);
      }
    }
  }, [lifecycle, notifyEnabled]);

  const activeIdx = LIFECYCLE_STEPS.findIndex((s) => s.state === lifecycle);
  const queueLooksSolo =
    lifecycle === 'WAITING' && (!queueStatus || queueStatus.queueSize <= 1);
  const onlineCount = globalStats?.online ?? null;
  const showNotifyOffer = lifecycle === 'WAITING' && elapsedSec >= 60;

  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-2xl flex-col items-center justify-center px-4 py-6">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="glass-panel w-full rounded-2xl p-5 sm:p-7 space-y-5 anim-fade-slide"
      >
        {/* Lifecycle Stepper */}
        <div className="grid grid-cols-4 gap-2 text-center">
          {LIFECYCLE_STEPS.map((step, idx) => {
            const done = activeIdx > idx || lifecycle === 'ENCRYPTION_READY';
            const current = activeIdx === idx;
            return (
              <div key={step.state} className="space-y-1.5">
                <div
                  className={`h-1 rounded-full transition-colors ${
                    done || current ? 'bg-[var(--accent-connection)]' : 'bg-[var(--text-primary)]/10'
                  }`}
                />
                <span
                  className={`block text-[11px] font-medium ${
                    done || current ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Center Signal Visual */}
        <div className="flex flex-col items-center text-center space-y-2.5 py-2">
          <div
            className={`relative flex h-16 w-16 items-center justify-center rounded-full border border-[var(--accent-connection)]/35 bg-[var(--accent-connection)]/10 ${
              lifecycle === 'MATCH_FOUND' || lifecycle === 'NEGOTIATING' ? 'anim-ring-ripple' : ''
            }`}
          >
            {lifecycle === 'ENCRYPTION_READY' ? (
              <ShieldCheck className="h-8 w-8 text-[var(--status-safe)]" aria-hidden="true" />
            ) : lifecycle === 'MATCH_FOUND' || lifecycle === 'NEGOTIATING' ? (
              <CheckCircle2 className="h-8 w-8 text-[var(--accent-connection)]" aria-hidden="true" />
            ) : (
              <Loader2 className="h-8 w-8 text-[var(--accent-connection)] animate-spin" aria-hidden="true" />
            )}
          </div>
          {lifecycle === 'WAITING' && (
            <div className="inline-flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2 w-2 rounded-full bg-[var(--accent-live)] anim-breathe" />
              <span className="h-2 w-2 rounded-full bg-[var(--accent-connection)] anim-breathe" />
              <span className="h-2 w-2 rounded-full bg-[var(--accent-live)] anim-breathe" />
            </div>
          )}

          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[var(--text-primary)]">
            {lifecycle === 'WAITING' && strings.waitingTitle}
            {lifecycle === 'MATCH_FOUND' && 'Match found!'}
            {lifecycle === 'NEGOTIATING' && 'Securing encrypted channel…'}
            {lifecycle === 'ENCRYPTION_READY' && 'Ephemeral keys verified'}
          </h2>

          {lifecycle === 'WAITING' && (
            <div className="space-y-2 text-xs text-[var(--text-muted)]">
              {onlineCount !== null && (
                <p className="text-sm text-[var(--text-primary)]/90">{strings.waitingOnlineLine(onlineCount)}</p>
              )}
              {queueLooksSolo ? (
                <div
                  data-testid="solo-queue-notice"
                  className="rounded-xl border border-[var(--accent-connection)]/25 bg-[var(--accent-connection)]/8 px-4 py-2.5 text-xs text-[var(--text-primary)]/90 space-y-1"
                >
                  <p>
                    {locale === 'en'
                      ? 'You are the first one here right now — someone new should join soon.'
                      : 'এই মুহূর্তে তুমিই প্রথম — একটু পরেই নতুন কেউ যোগ দেবে।'}
                  </p>
                  <p className="text-[var(--accent-connection)] font-medium">
                    {addaStatus.isActive
                      ? locale === 'en'
                        ? 'Adda is live right now 🔥'
                        : 'এখনই রাত ১০টার আড্ডা চলছে 🔥'
                      : locale === 'en'
                        ? `Peak Adda at 10 PM BD (in ${addaStatus.formattedCountdown})`
                        : `রাত ১০টার আড্ডায় অনেকেই আসবে (${addaStatus.formattedCountdown} বাকি)`}
                  </p>
                </div>
              ) : (
                <p>{strings.waitingEstimateFast}</p>
              )}
              {queueStatus && (
                <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  {locale === 'en'
                    ? `Position ${queueStatus.position}/${queueStatus.queueSize} · Elapsed ${elapsedSec}s`
                    : `সিরিয়াল ${queueStatus.position}/${queueStatus.queueSize} · অপেক্ষা ${elapsedSec}s`}
                  {queueStatus.relaxationStage >= 2
                    ? locale === 'en'
                      ? ' · All languages open'
                      : ' · সব ভাষা চালু'
                    : ''}
                </p>
              )}
            </div>
          )}

          {/* After 60s waiting, offer tab flash + chime notification */}
          {showNotifyOffer && (
            <button
              type="button"
              data-testid="notify-me-btn"
              onClick={() => setNotifyEnabled((v) => !v)}
              aria-label="ম্যাচ হলে ট্যাব ও শব্দে জানাও"
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold min-h-[48px] cursor-pointer transition-colors ${
                notifyEnabled
                  ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)] text-[var(--text-on-accent)]'
                  : 'border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/12 text-[var(--accent-connection)] hover:bg-[var(--accent-connection)]/20'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span>
                {notifyEnabled
                  ? locale === 'en'
                    ? 'Notify enabled (sound + tab flash)'
                    : 'চালু হয়েছে — ম্যাচ হলে শব্দ ও ট্যাব ফ্ল্যাশ হবে'
                  : locale === 'en'
                    ? 'Notify me when matched'
                    : 'ম্যাচ হলে আমাকে জানিও'}
              </span>
            </button>
          )}

          {peerSummary && (
            <div className="w-full rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] p-4 text-left space-y-1.5 mt-1">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Compatibility Score</span>
                <span className="font-mono-tabular text-[var(--accent-connection)] font-semibold">
                  {compatibilityScore}%
                </span>
              </div>
              <p className="text-sm text-[var(--text-primary)]">
                {peerSummary.ageBracket} · {peerSummary.mood} · {peerSummary.feeling} ·{' '}
                {peerSummary.language}
              </p>
              {compatibilityReasons.length > 0 && (
                <p className="text-xs text-[var(--text-muted)]">
                  Matched on: {compatibilityReasons.join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Rotating Solo mini-games / riddles / icebreaker previews */}
        {lifecycle === 'WAITING' && <SoloWaitingGame locale={locale} />}

        {/* Empty queue companion: Today's Question + Adda Countdown + ছায়া Preview */}
        {lifecycle === 'WAITING' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left" data-testid="empty-queue-preview">
            <div className="glass-card rounded-xl p-3 space-y-1">
              <p className="text-[11px] font-semibold text-[var(--accent-connection)]">আজকের প্রশ্ন</p>
              <p className="text-xs text-[var(--text-primary)] leading-relaxed">“{dailyQuestion.question}”</p>
            </div>
            <div
              className={`glass-card rounded-xl p-3 space-y-1 ${
                addaStatus.isActive || addaStatus.countdownSec <= 1800 ? 'anim-adda-glow' : ''
              }`}
            >
              <p className="text-[11px] font-semibold text-[var(--accent-connection)]">আড্ডার সময় (২২:০০ BD)</p>
              <p className="font-mono-tabular text-base font-semibold text-[var(--text-primary)]">
                {addaStatus.formattedCountdown}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {addaStatus.isActive ? 'আড্ডা চলছে 🔥' : 'রাত ১০টায় সবাই একসাথে'}
              </p>
            </div>
            {feedPreviewPosts.length > 0 && (
              <div className="glass-card rounded-xl p-3 space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-[var(--accent-connection)]">ছায়া ফিড থেকে</p>
                  {onOpenFeedTab && (
                    <button
                      type="button"
                      onClick={onOpenFeedTab}
                      className="text-[11px] text-[var(--text-muted)] underline hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      সব দেখো
                    </button>
                  )}
                </div>
                {feedPreviewPosts.slice(0, 2).map((post) => (
                  <p key={post.id} className="text-xs text-[var(--text-secondary)] truncate">
                    <span className="font-semibold text-[var(--accent-connection)] mr-1">{post.alias}:</span>
                    {post.text}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Quick Matching Modes */}
        {lifecycle === 'WAITING' && (
          <div className="space-y-2 border-t border-[var(--text-primary)]/8 pt-4">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {locale === 'en'
                ? 'Switch mode without leaving queue:'
                : 'লাইন না ছেড়েই মোড বদলাও:'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {MATCHING_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => onSwitchMode(m.value)}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors min-h-[42px] cursor-pointer ${
                    currentMode === m.value
                      ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--text-primary)]'
                      : 'border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {networkHealth ? (
            <NetworkHealthIndicator health={networkHealth} compact />
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onCancel}
            aria-label="অপেক্ষা বাতিল করো"
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[48px] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            {strings.waitingCancel}
          </button>
        </div>
      </motion.div>
    </main>
  );
};
