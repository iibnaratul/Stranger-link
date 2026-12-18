import React, { memo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Activity, ChevronDown, ChevronUp } from 'lucide-react';
import {
  formatLatencyLabel,
  type NetworkHealthSnapshot,
  type NetworkHealthStatus,
} from '../core/networkHealth';

interface NetworkHealthIndicatorProps {
  health: NetworkHealthSnapshot;
  compact?: boolean;
}

const STATUS_STYLES: Record<
  NetworkHealthStatus,
  { dot: string; text: string; border: string; pulse?: boolean }
> = {
  CONNECTED: {
    dot: 'bg-emerald-400',
    text: 'text-emerald-300',
    border: 'border-emerald-500/25',
  },
  CONNECTING: {
    dot: 'bg-blue-400',
    text: 'text-blue-300',
    border: 'border-blue-500/25',
  },
  RECONNECTING: {
    dot: 'bg-amber-400',
    text: 'text-amber-300',
    border: 'border-amber-500/35',
    pulse: true,
  },
  UNSTABLE: {
    dot: 'bg-orange-400',
    text: 'text-orange-300',
    border: 'border-orange-500/35',
    pulse: true,
  },
  DISCONNECTED: {
    dot: 'bg-rose-500',
    text: 'text-rose-300',
    border: 'border-rose-500/35',
  },
  UNKNOWN: {
    dot: 'bg-zinc-500',
    text: 'text-zinc-300',
    border: 'border-white/10',
  },
};

export const NetworkHealthIndicator: React.FC<NetworkHealthIndicatorProps> = memo(
  ({ health, compact = false }) => {
    const prefersReducedMotion = useReducedMotion();
    const [expanded, setExpanded] = useState(false);
    const style = STATUS_STYLES[health.status];
    const latencyText = formatLatencyLabel(health.latencyMs);

    const lastAckLabel = health.lastAckAt
      ? new Date(health.lastAckAt).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : 'N/A';

    if (compact) {
      return (
        <div className="relative">
          <button
            type="button"
            data-testid="network-health-indicator"
            aria-expanded={expanded}
            aria-label={`Network health ${health.status}, latency ${latencyText}`}
            onClick={() => setExpanded((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-xl border bg-[#24201C] px-2.5 py-1.5 text-[11px] font-medium transition-colors min-h-[36px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544] ${style.border}`}
          >
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              {style.pulse && !prefersReducedMotion && (
                <motion.span
                  className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${style.dot}`}
                  animate={{ scale: [1, 1.9, 1], opacity: [0.6, 0, 0.6] }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                />
              )}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${style.dot}`} />
            </span>
            <span className={`tracking-wide font-semibold ${style.text}`}>{health.status}</span>
            <span aria-hidden="true" className="text-[#5C554C]">·</span>
            <span className="font-mono-tabular text-[#F5F1EB]">{latencyText}</span>
            {expanded ? (
              <ChevronUp className="h-3 w-3 text-[#ABA397]" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3 text-[#ABA397]" aria-hidden="true" />
            )}
          </button>

          {expanded && (
            <div
              role="region"
              aria-label="Network Health Diagnostics"
              className="absolute right-0 mt-2 w-64 rounded-xl border border-[#F5F1EB]/12 bg-[#1B1815] p-3.5 text-xs shadow-2xl z-40 space-y-2"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Activity className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
                  Network Health
                </span>
                <span className={`font-semibold ${style.text}`}>{health.status}</span>
              </div>
              <dl className="space-y-1.5 text-[11px] font-mono-tabular">
                <div className="flex justify-between">
                  <dt className="text-zinc-400">WebSocket state</dt>
                  <dd className="text-zinc-200 uppercase">{health.wsState}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-400">Median RTT</dt>
                  <dd className="text-zinc-200">
                    {latencyText} ({health.qualityLabel})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-400">Last heartbeat</dt>
                  <dd className="text-zinc-200">{lastAckLabel}</dd>
                </div>
                {health.reconnectAttempt > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-amber-300">Reconnect</dt>
                    <dd className="text-amber-200">Attempt {health.reconnectAttempt}...</dd>
                  </div>
                )}
              </dl>
              <p className="text-[10px] text-zinc-500 leading-snug pt-1 border-t border-white/10">
                Local diagnostic only — kept in memory, never logged or shared with third parties.
              </p>
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="network-health-indicator"
        className={`rounded-xl border bg-[#101115] px-3.5 py-2.5 space-y-1.5 ${style.border}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-zinc-400">
            NETWORK HEALTH
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              {style.pulse && !prefersReducedMotion && (
                <motion.span
                  className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${style.dot}`}
                  animate={{ scale: [1, 1.9, 1], opacity: [0.6, 0, 0.6] }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                />
              )}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${style.dot}`} />
            </span>
            <span className={`font-semibold tracking-wide ${style.text}`}>{health.status}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular text-zinc-300">
          {health.status === 'RECONNECTING' && health.reconnectAttempt > 0 ? (
            <span className="text-amber-200">Attempt {health.reconnectAttempt}...</span>
          ) : (
            <span>
              Latency: <strong className="font-medium text-white">{latencyText}</strong>
              {health.qualityLabel !== 'N/A' && (
                <span className="text-zinc-400"> ({health.qualityLabel})</span>
              )}
            </span>
          )}
          <span className="text-[11px] text-zinc-500">
            WS: {health.wsState.toUpperCase()}
            {health.lastAckAt ? ` · ACK ${lastAckLabel}` : ''}
          </span>
        </div>
      </div>
    );
  },
);
NetworkHealthIndicator.displayName = 'NetworkHealthIndicator';
