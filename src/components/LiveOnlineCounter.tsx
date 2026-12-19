import React, { memo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { UI_STRINGS, type UiLocale } from '../core/i18n';
import type { GlobalPresenceStats } from '../core/types';

export type PresenceStatus = 'connecting' | 'live' | 'unavailable';

interface LiveOnlineCounterProps {
  stats: GlobalPresenceStats | null;
  status: PresenceStatus;
  locale?: UiLocale;
  wakingUp?: boolean;
  compact?: boolean;
}

export const LiveOnlineCounter: React.FC<LiveOnlineCounterProps> = memo(
  ({ stats, status, locale = 'bn', wakingUp = false, compact = false }) => {
    const prefersReducedMotion = useReducedMotion();
    const strings = UI_STRINGS[locale];
    const isLive = status === 'live' && stats !== null;

    if (!isLive) {
      return (
        <div
          role="status"
          aria-live="polite"
          data-testid="live-online-counter"
          className="inline-flex items-center gap-2.5 rounded-full border border-[var(--text-primary)]/12 bg-[var(--surface)] px-4 py-2"
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full shrink-0 ${
              wakingUp || status === 'connecting' ? 'bg-[var(--accent-connection)] animate-pulse' : 'bg-[var(--text-muted)]'
            }`}
          />
          <span className="text-xs font-medium text-[var(--text-muted)]">
            {wakingUp ? strings.wakingUpLabel : strings.unavailableOnline}
          </span>
        </div>
      );
    }

    const isLow = stats.online < 5;
    const onlineLabel = stats.online === 1 ? strings.onlineSingular : strings.onlinePlural;

    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="live-online-counter"
        className="flex flex-col items-center gap-2"
      >
        <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--accent-connection)]/35 bg-[var(--surface)] px-4 py-2">
          <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
            {!prefersReducedMotion && (
              <motion.span
                className="absolute inline-flex h-full w-full rounded-full bg-[var(--accent-connection)] opacity-60"
                animate={{ scale: [1, 1.9, 1], opacity: [0.6, 0, 0.6] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              />
            )}
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--accent-connection)]" />
          </span>

          <div className="flex items-baseline gap-1.5">
            <span className="relative inline-flex overflow-hidden font-mono-tabular text-base font-semibold text-[var(--text-primary)] leading-none">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={stats.online}
                  data-testid="live-online-count"
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: 'easeOut' }}
                  className="inline-block"
                >
                  {stats.online.toLocaleString()}
                </motion.span>
              </AnimatePresence>
            </span>
            <span className="text-xs font-medium text-[var(--text-primary)]/90 leading-none">
              {onlineLabel}
            </span>
          </div>
        </div>

        {!compact && (
          <div className="text-center space-y-1">
            {isLow ? (
              <p className="text-xs text-[var(--text-muted)]" data-testid="low-online-invitation">
                {strings.lowOnlineInvitation}
              </p>
            ) : (
              <div
                data-testid="live-online-breakdown"
                className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)] font-mono-tabular"
              >
                <span>
                  <strong className="font-medium text-[var(--text-primary)]">
                    {stats.waiting.toLocaleString()}
                  </strong>{' '}
                  {strings.waitingLabel}
                </span>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span>
                  <strong className="font-medium text-[var(--text-primary)]">
                    {stats.activeConversations.toLocaleString()}
                  </strong>{' '}
                  {strings.activeChatsLabel}
                </span>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span>
                  <strong className="font-medium text-[var(--text-primary)]">
                    {stats.activeCalls.toLocaleString()}
                  </strong>{' '}
                  {strings.activeCallsLabel}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  },
);
LiveOnlineCounter.displayName = 'LiveOnlineCounter';
