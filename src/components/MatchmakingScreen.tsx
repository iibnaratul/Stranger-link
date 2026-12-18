import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Loader2, ShieldCheck, X } from 'lucide-react';
import { MATCHING_MODES } from '../core/preferences';
import type { MatchingMode, PeerPublicSummary, SessionLifecycleState } from '../core/types';
import type { NetworkHealthSnapshot } from '../core/networkHealth';
import { NetworkHealthIndicator } from './NetworkHealthIndicator';

interface MatchmakingScreenProps {
  lifecycle: SessionLifecycleState;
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
  { state: 'NEGOTIATING', label: 'WebRTC & ECDH' },
  { state: 'ENCRYPTION_READY', label: 'Keys Verified' },
];

export const MatchmakingScreen: React.FC<MatchmakingScreenProps> = ({
  lifecycle,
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

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [lifecycle]);

  const activeIdx = LIFECYCLE_STEPS.findIndex((s) => s.state === lifecycle);

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-2xl flex-col items-center justify-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full rounded-2xl border border-white/10 bg-[#101115] p-6 sm:p-8 space-y-6"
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
                    done ? 'bg-blue-500' : current ? 'bg-violet-500' : 'bg-white/10'
                  }`}
                />
                <span
                  className={`block text-[11px] font-medium ${
                    done || current ? 'text-zinc-200' : 'text-zinc-500'
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Center Signal Visual */}
        <div className="flex flex-col items-center text-center space-y-3 py-4">
          <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-violet-500/30 bg-violet-500/10">
            {lifecycle === 'ENCRYPTION_READY' ? (
              <ShieldCheck className="h-9 w-9 text-blue-400" aria-hidden="true" />
            ) : lifecycle === 'MATCH_FOUND' || lifecycle === 'NEGOTIATING' ? (
              <CheckCircle2 className="h-9 w-9 text-violet-400" aria-hidden="true" />
            ) : (
              <Loader2 className="h-9 w-9 text-violet-400 animate-spin" aria-hidden="true" />
            )}
          </div>

          <h2 className="font-display text-2xl font-semibold text-white">
            {lifecycle === 'WAITING' && 'Searching for a compatible stranger'}
            {lifecycle === 'MATCH_FOUND' && 'Match found'}
            {lifecycle === 'NEGOTIATING' && 'Establishing encrypted peer channel'}
            {lifecycle === 'ENCRYPTION_READY' && 'Ephemeral keys verified'}
          </h2>

          {lifecycle === 'WAITING' && queueStatus && (
            <div className="space-y-1">
              <p className="text-sm text-zinc-300">{queueStatus.note}</p>
              <p className="text-xs font-mono-tabular text-zinc-400">
                Queue position {queueStatus.position} of {queueStatus.queueSize} · Elapsed {elapsedSec}s · Relaxation stage {queueStatus.relaxationStage}/3
              </p>
            </div>
          )}

          {peerSummary && (
            <div className="w-full rounded-xl border border-white/10 bg-[#17181f] p-4 text-left space-y-2 mt-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Compatibility Score</span>
                <span className="font-mono-tabular text-violet-300 font-semibold">
                  {compatibilityScore}%
                </span>
              </div>
              <p className="text-sm text-white">
                {peerSummary.ageBracket} · {peerSummary.mood} · {peerSummary.feeling} · {peerSummary.language}
              </p>
              {compatibilityReasons.length > 0 && (
                <p className="text-xs text-zinc-400">
                  Matched on: {compatibilityReasons.join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Alternative Matching Modes while Waiting */}
        {lifecycle === 'WAITING' && (
          <div className="space-y-2 border-t border-white/10 pt-5">
            <p className="text-xs font-medium text-zinc-400">
              Switch matching mode without leaving queue:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {MATCHING_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => onSwitchMode(m.value)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[36px] ${
                    currentMode === m.value
                      ? 'border-violet-500 bg-violet-500/20 text-white'
                      : 'border-white/10 bg-[#17181f] text-zinc-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {networkHealth ? (
            <NetworkHealthIndicator health={networkHealth} compact />
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#17181f] px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/10 min-h-[44px]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            Cancel Matching
          </button>
        </div>
      </motion.div>
    </main>
  );
};
