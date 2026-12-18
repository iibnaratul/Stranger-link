/**
 * Local, privacy-preserving WebSocket network health diagnostics.
 *
 * Guarantees:
 * - Uses genuine server pong acknowledgements to compute round-trip latency (RTT).
 * - Never reports 0 ms when no real measurement exists (uses null -> "N/A").
 * - Rolling median smooths transient spikes.
 * - Memory-only: zero localStorage, IndexedDB, IP analytics, or third-party telemetry.
 */

export type NetworkHealthStatus =
  | 'CONNECTED'
  | 'CONNECTING'
  | 'RECONNECTING'
  | 'UNSTABLE'
  | 'DISCONNECTED'
  | 'UNKNOWN';

export type LatencyQualityLabel = 'Excellent' | 'Good' | 'Fair' | 'Poor' | 'N/A';

export interface LatencyThresholds {
  excellentMaxMs: number;
  goodMaxMs: number;
  fairMaxMs: number;
}

export const DEFAULT_LATENCY_THRESHOLDS: LatencyThresholds = {
  excellentMaxMs: 79, // < 80 ms
  goodMaxMs: 150, // 80–150 ms
  fairMaxMs: 300, // 151–300 ms; > 300 ms is Poor
};

export interface NetworkHealthSnapshot {
  status: NetworkHealthStatus;
  wsState: 'connecting' | 'open' | 'closing' | 'closed' | 'unknown';
  latencyMs: number | null;
  latestRttMs: number | null;
  qualityLabel: LatencyQualityLabel;
  reconnectAttempt: number;
  lastAckAt: number | null;
  missedPings: number;
  offline: boolean;
}

export function classifyLatency(
  latencyMs: number | null,
  thresholds: LatencyThresholds = DEFAULT_LATENCY_THRESHOLDS,
): LatencyQualityLabel {
  if (latencyMs === null || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return 'N/A';
  }
  if (latencyMs <= thresholds.excellentMaxMs) return 'Excellent';
  if (latencyMs <= thresholds.goodMaxMs) return 'Good';
  if (latencyMs <= thresholds.fairMaxMs) return 'Fair';
  return 'Poor';
}

export function computeRollingMedian(samples: number[]): number | null {
  const valid = samples.filter((n) => Number.isFinite(n) && n >= 0);
  if (valid.length === 0) return null;
  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return Math.round(sorted[mid]);
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function formatLatencyLabel(latencyMs: number | null): string {
  if (latencyMs === null || !Number.isFinite(latencyMs)) return 'N/A';
  return `${Math.max(1, Math.round(latencyMs))} ms`;
}

export function createInitialNetworkHealthSnapshot(): NetworkHealthSnapshot {
  return {
    status: 'CONNECTING',
    wsState: 'connecting',
    latencyMs: null,
    latestRttMs: null,
    qualityLabel: 'N/A',
    reconnectAttempt: 0,
    lastAckAt: null,
    missedPings: 0,
    offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
  };
}

export class NetworkHealthTracker {
  private readonly maxSamples: number;
  private readonly thresholds: LatencyThresholds;
  private readonly pendingPings = new Map<number, number>();
  private samples: number[] = [];
  private wsState: NetworkHealthSnapshot['wsState'] = 'connecting';
  private reconnectAttempt = 0;
  private lastAckAt: number | null = null;
  private latestRttMs: number | null = null;
  private missedPings = 0;
  private offline = false;
  private hasEverConnected = false;

  constructor(options?: { maxSamples?: number; thresholds?: LatencyThresholds }) {
    this.maxSamples = Math.max(3, Math.min(options?.maxSamples ?? 7, 15));
    this.thresholds = options?.thresholds ?? DEFAULT_LATENCY_THRESHOLDS;
  }

  recordPingSent(pingTs: number, monotonicNow = performanceNow()): void {
    // Bound pending map so abrupt packet loss never leaks memory
    if (this.pendingPings.size >= 16) {
      const oldestKey = this.pendingPings.keys().next().value;
      if (oldestKey !== undefined) {
        this.pendingPings.delete(oldestKey);
        this.missedPings += 1;
      }
    }
    this.pendingPings.set(pingTs, monotonicNow);
  }

  recordPongReceived(
    pingTs: number,
    monotonicNow = performanceNow(),
    wallNow = Date.now(),
  ): boolean {
    const sentAt = this.pendingPings.get(pingTs);
    if (sentAt === undefined) {
      // Ignore unsolicited or stale pongs so latency cannot be spoofed
      return false;
    }
    this.pendingPings.delete(pingTs);

    const rawRtt = monotonicNow - sentAt;
    if (!Number.isFinite(rawRtt) || rawRtt < 0 || rawRtt > 60_000) {
      return false;
    }

    const rttMs = Math.max(1, Math.round(rawRtt));
    this.latestRttMs = rttMs;
    this.samples.push(rttMs);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    this.lastAckAt = wallNow;
    this.missedPings = 0;
    return true;
  }

  expireStalePings(monotonicNow = performanceNow(), timeoutMs = 8_000): boolean {
    let expiredAny = false;
    for (const [ts, sentAt] of this.pendingPings.entries()) {
      if (monotonicNow - sentAt > timeoutMs) {
        this.pendingPings.delete(ts);
        this.missedPings += 1;
        expiredAny = true;
      }
    }
    return expiredAny;
  }

  setWsState(state: NetworkHealthSnapshot['wsState']): void {
    this.wsState = state;
    if (state === 'open') {
      this.hasEverConnected = true;
      this.reconnectAttempt = 0;
    } else if (state === 'closed') {
      this.pendingPings.clear();
    }
  }

  setReconnectAttempt(attempt: number): void {
    this.reconnectAttempt = Math.max(0, attempt);
  }

  setOffline(offline: boolean): void {
    this.offline = offline;
    if (offline) {
      this.pendingPings.clear();
    }
  }

  resetMeasurements(): void {
    this.pendingPings.clear();
    this.samples = [];
    this.latestRttMs = null;
    this.missedPings = 0;
    this.lastAckAt = null;
  }

  getSnapshot(): NetworkHealthSnapshot {
    const medianMs = computeRollingMedian(this.samples);
    const qualityLabel = classifyLatency(medianMs, this.thresholds);

    let status: NetworkHealthStatus;
    if (this.offline) {
      status = 'DISCONNECTED';
    } else if (this.wsState === 'connecting') {
      status = this.reconnectAttempt > 0 || this.hasEverConnected ? 'RECONNECTING' : 'CONNECTING';
    } else if (this.wsState === 'closed' || this.wsState === 'closing') {
      status = this.reconnectAttempt > 0 ? 'RECONNECTING' : 'DISCONNECTED';
    } else if (this.wsState === 'open') {
      if (
        this.missedPings >= 1 ||
        (medianMs !== null && medianMs > this.thresholds.fairMaxMs)
      ) {
        status = 'UNSTABLE';
      } else {
        status = 'CONNECTED';
      }
    } else {
      status = 'UNKNOWN';
    }

    return {
      status,
      wsState: this.wsState,
      latencyMs: medianMs,
      latestRttMs: this.latestRttMs,
      qualityLabel,
      reconnectAttempt: this.reconnectAttempt,
      lastAckAt: this.lastAckAt,
      missedPings: this.missedPings,
      offline: this.offline,
    };
  }
}

function performanceNow(): number {
  if (typeof globalThis.performance !== 'undefined' && typeof globalThis.performance.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}
