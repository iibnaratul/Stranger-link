import React, { memo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { GlobalPresenceStats } from '../core/types';

export type PresenceStatus = 'connecting' | 'live' | 'unavailable';

interface LiveOnlineCounterProps {
  stats: GlobalPresenceStats | null;
  status: PresenceStatus;
}

export const LiveOnlineCounter: React.FC<LiveOnlineCounterProps> = memo(({ stats, status }) => {
  const prefersReducedMotion = useReducedMotion();
  const isLive = status === 'live' && stats !== null;

  if (!isLive) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="live-online-counter"
        className="inline-flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#101115] px-3.5 py-2.5"
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-zinc-500 shrink-0" />
        <span className="text-xs sm:text-sm font-medium tracking-wide text-zinc-400">
          Online count unavailable
        </span>
      </div>
    );
  }

  const onlineLabel = stats.online === 1 ? 'PERSON ONLINE NOW' : 'PEOPLE ONLINE NOW';
  const chatLabel = stats.activeConversations === 1 ? 'active chat' : 'active chats';
  const callLabel = stats.activeCalls === 1 ? 'live call' : 'live calls';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="live-online-counter"
      className="space-y-2"
    >
      <div className="inline-flex items-center gap-2.5 rounded-xl border border-emerald-500/25 bg-[#101115] px-3.5 py-2.5">
        <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
          {!prefersReducedMotion && (
            <motion.span
              className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60"
              animate={{ scale: [1, 1.9, 1], opacity: [0.6, 0, 0.6] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
        </span>

        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="relative inline-flex overflow-hidden font-mono-tabular text-base sm:text-lg font-semibold text-white leading-none">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={stats.online}
                data-testid="live-online-count"
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: 'easeOut' }}
                className="inline-block"
              >
                {stats.online.toLocaleString()}
              </motion.span>
            </AnimatePresence>
          </span>
          <span className="text-[11px] sm:text-xs font-semibold tracking-[0.08em] text-zinc-200 leading-none">
            {onlineLabel}
          </span>
        </div>
      </div>

      <div
        data-testid="live-online-breakdown"
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400 font-mono-tabular"
      >
        <span>
          <strong className="font-medium text-zinc-200">{stats.waiting.toLocaleString()}</strong>{' '}
          waiting for match
        </span>
        <span aria-hidden="true" className="text-zinc-600">·</span>
        <span>
          <strong className="font-medium text-zinc-200">
            {stats.activeConversations.toLocaleString()}
          </strong>{' '}
          {chatLabel}
        </span>
        <span aria-hidden="true" className="text-zinc-600">·</span>
        <span>
          <strong className="font-medium text-zinc-200">{stats.activeCalls.toLocaleString()}</strong>{' '}
          {callLabel}
        </span>
      </div>
      <p className="text-[10px] text-zinc-500">
        Counts active temporary browser presences (tabs deduplicated in memory; no IP or cookies).
      </p>
    </div>
  );
});
LiveOnlineCounter.displayName = 'LiveOnlineCounter';
