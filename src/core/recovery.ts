export interface NetworkProfile {
  online: boolean;
  effectiveType: 'slow-2g' | '2g' | '3g' | '4g' | 'unknown';
  rttMs: number | null;
  saveData: boolean;
  recommendLowBandwidth: boolean;
}

export function detectNetworkProfile(): NetworkProfile {
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as {
          connection?: { effectiveType?: string; rtt?: number; saveData?: boolean };
        }).connection
      : undefined;

  const effectiveType = (conn?.effectiveType as NetworkProfile['effectiveType']) || 'unknown';
  const rttMs = typeof conn?.rtt === 'number' ? conn.rtt : null;
  const saveData = Boolean(conn?.saveData);
  const recommendLowBandwidth =
    saveData ||
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    effectiveType === '3g' ||
    (rttMs !== null && rttMs > 300);

  return {
    online,
    effectiveType,
    rttMs,
    saveData,
    recommendLowBandwidth,
  };
}

export class NetworkRecoveryManager {
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  getAttempt(): number {
    return this.attempt;
  }

  getNextDelayMs(): number {
    const base = Math.min(12_000, 800 * Math.pow(1.6, this.attempt));
    const jitter = Math.round(Math.random() * 400);
    this.attempt += 1;
    return base + jitter;
  }

  schedule(fn: () => void): void {
    this.cancel();
    const delay = this.getNextDelayMs();
    this.timer = setTimeout(fn, delay);
  }

  reset(): void {
    this.attempt = 0;
    this.cancel();
  }

  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
