import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Loader2, ShieldCheck, X } from 'lucide-react';
import { UI_STRINGS, type UiLocale } from '../core/i18n';
import { MATCHING_MODES } from '../core/preferences';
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
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const strings = UI_STRINGS[locale];

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [lifecycle]);

  const activeIdx = LIFECYCLE_STEPS.findIndex((s) => s.state === lifecycle);
  const queueLooksSolo =
    lifecycle === 'WAITING' && (!queueStatus || queueStatus.queueSize <= 1);
  const onlineCount = globalStats?.online ?? null;

  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-2xl flex-col items-center justify-center px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-5 sm:p-7 space-y-5"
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
                    done || current ? 'bg-[#F5B544]' : 'bg-[#F5F1EB]/10'
                  }`}
                />
                <span
                  className={`block text-[11px] font-medium ${
                    done || current ? 'text-[#F5F1EB]' : 'text-[#ABA397]'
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
          <div className="relative flex h-16 w-16 items-center justify-center rounded-full border border-[#F5B544]/35 bg-[#F5B544]/10">
            {lifecycle === 'ENCRYPTION_READY' ? (
              <ShieldCheck className="h-8 w-8 text-[#F5B544]" aria-hidden="true" />
            ) : lifecycle === 'MATCH_FOUND' || lifecycle === 'NEGOTIATING' ? (
              <CheckCircle2 className="h-8 w-8 text-[#F5B544]" aria-hidden="true" />
            ) : (
              <Loader2 className="h-8 w-8 text-[#F5B544] animate-spin" aria-hidden="true" />
            )}
          </div>

          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#F5F1EB]">
            {lifecycle === 'WAITING' && strings.waitingTitle}
            {lifecycle === 'MATCH_FOUND' && 'Match found!'}
            {lifecycle === 'NEGOTIATING' && 'Securing encrypted channel…'}
            {lifecycle === 'ENCRYPTION_READY' && 'Ephemeral keys verified'}
          </h2>

          {lifecycle === 'WAITING' && (
            <div className="space-y-1 text-xs text-[#ABA397]">
              {onlineCount !== null && (
                <p className="text-sm text-[#F5F1EB]/90">{strings.waitingOnlineLine(onlineCount)}</p>
              )}
              <p>
                {queueLooksSolo ? strings.waitingEstimateSolo : strings.waitingEstimateFast}
              </p>
              {queueStatus && (
                <p className="font-mono-tabular text-[11px] text-[#ABA397]">
                  Position {queueStatus.position}/{queueStatus.queueSize} · {elapsedSec}s
                  {queueStatus.relaxationStage >= 2 ? ' · All languages open' : ''}
                </p>
              )}
            </div>
          )}

          {peerSummary && (
            <div className="w-full rounded-xl border border-[#F5F1EB]/10 bg-[#24201C] p-4 text-left space-y-1.5 mt-1">
              <div className="flex items-center justify-between text-xs text-[#ABA397]">
                <span>Compatibility Score</span>
                <span className="font-mono-tabular text-[#F5B544] font-semibold">
                  {compatibilityScore}%
                </span>
              </div>
              <p className="text-sm text-[#F5F1EB]">
                {peerSummary.ageBracket} · {peerSummary.mood} · {peerSummary.feeling} ·{' '}
                {peerSummary.language}
              </p>
              {compatibilityReasons.length > 0 && (
                <p className="text-xs text-[#ABA397]">
                  Matched on: {compatibilityReasons.join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Solo mini-game while waiting in queue so waiting isn't dead */}
        {lifecycle === 'WAITING' && <SoloWaitingGame locale={locale} />}

        {/* Quick Matching Modes */}
        {lifecycle === 'WAITING' && (
          <div className="space-y-2 border-t border-[#F5F1EB]/8 pt-4">
            <p className="text-xs font-medium text-[#ABA397]">
              Switch mode without leaving queue:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {MATCHING_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => onSwitchMode(m.value)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[36px] cursor-pointer ${
                    currentMode === m.value
                      ? 'border-[#F5B544] bg-[#F5B544]/15 text-[#F5F1EB]'
                      : 'border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397] hover:text-[#F5F1EB]'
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
            className="inline-flex items-center gap-2 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-4 py-2.5 text-xs font-medium text-[#F5F1EB] hover:bg-[#2F2A25] min-h-[42px] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            {strings.waitingCancel}
          </button>
        </div>
      </motion.div>
    </main>
  );
};
