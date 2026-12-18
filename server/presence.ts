import type { GlobalPresenceStats } from '../src/core/types';

export interface PresenceRecord {
  connectionId: string;
  presenceKey: string;
  lastHeartbeatAt: number;
}

export interface EphemeralAggregateCounters {
  online: number;
  waiting: number;
  activeConversations: number;
  activeCalls: number;
}

/**
 * Interface for optional multi-instance ephemeral counter scaling (e.g. Redis with strict TTL).
 * Implementations must never persist individual identities, IPs, or connection histories.
 */
export interface PresenceAdapter {
  publishStats(stats: GlobalPresenceStats): Promise<void>;
  subscribeStats(handler: (stats: GlobalPresenceStats) => void): () => void;
}

export class InMemoryPresenceAdapter implements PresenceAdapter {
  private listeners = new Set<(stats: GlobalPresenceStats) => void>();

  async publishStats(stats: GlobalPresenceStats): Promise<void> {
    for (const listener of this.listeners) {
      listener(stats);
    }
  }

  subscribeStats(handler: (stats: GlobalPresenceStats) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }
}

/**
 * Redis TTL adapter sketch for multi-instance deployments (persistence disabled).
 * Expects only ephemeral instance aggregate hashes with short TTL (e.g. 45s).
 * No individual visitor IDs, IPs, or connection histories are stored.
 */
export function buildRedisInstanceKey(instanceId: string): string {
  return `strangerlink:presence:instance:${instanceId}`;
}

export const DEFAULT_PRESENCE_TTL_MS = 45_000;

export function sanitizePresenceKey(raw: unknown, fallbackConnectionId: string): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim();
    if (/^[a-zA-Z0-9_-]{16,64}$/.test(cleaned)) {
      return cleaned;
    }
  }
  return `conn_${fallbackConnectionId}`;
}

export class PresenceTracker {
  private byConnection = new Map<string, PresenceRecord>();
  private byPresenceKey = new Map<string, Set<string>>();
  private activeCallRooms = new Set<string>();
  private lastEmitted: GlobalPresenceStats | null = null;
  private readonly staleTimeoutMs: number;

  constructor(staleTimeoutMs = DEFAULT_PRESENCE_TTL_MS) {
    this.staleTimeoutMs = staleTimeoutMs;
  }

  register(connectionId: string, rawPresenceKey?: unknown, now = Date.now()): boolean {
    const presenceKey = sanitizePresenceKey(rawPresenceKey, connectionId);
    const existing = this.byConnection.get(connectionId);

    if (existing) {
      if (existing.presenceKey === presenceKey) {
        existing.lastHeartbeatAt = now;
        return false;
      }
      // Remove from previous group before reassigning
      this.removeFromKeyGroup(existing.presenceKey, connectionId);
      existing.presenceKey = presenceKey;
      existing.lastHeartbeatAt = now;
    } else {
      this.byConnection.set(connectionId, {
        connectionId,
        presenceKey,
        lastHeartbeatAt: now,
      });
    }

    if (!this.byPresenceKey.has(presenceKey)) {
      this.byPresenceKey.set(presenceKey, new Set());
    }
    this.byPresenceKey.get(presenceKey)!.add(connectionId);
    return true;
  }

  heartbeat(connectionId: string, now = Date.now()): void {
    const rec = this.byConnection.get(connectionId);
    if (rec) {
      rec.lastHeartbeatAt = now;
    }
  }

  unregister(connectionId: string): boolean {
    const rec = this.byConnection.get(connectionId);
    if (!rec) return false;
    this.byConnection.delete(connectionId);
    this.removeFromKeyGroup(rec.presenceKey, connectionId);
    return true;
  }

  setRoomCallActive(roomId: string, active: boolean): boolean {
    if (!roomId) return false;
    if (active) {
      if (this.activeCallRooms.has(roomId)) return false;
      this.activeCallRooms.add(roomId);
      return true;
    }
    return this.activeCallRooms.delete(roomId);
  }

  clearRoom(roomId: string): boolean {
    return this.activeCallRooms.delete(roomId);
  }

  collectStaleConnections(now = Date.now()): string[] {
    const stale: string[] = [];
    for (const [connectionId, rec] of this.byConnection.entries()) {
      if (now - rec.lastHeartbeatAt > this.staleTimeoutMs) {
        stale.push(connectionId);
      }
    }
    return stale;
  }

  getOnlineCount(): number {
    return this.byPresenceKey.size;
  }

  getSocketCount(): number {
    return this.byConnection.size;
  }

  getActiveCallsCount(): number {
    return this.activeCallRooms.size;
  }

  computeStats(
    waitingCount: number,
    activeConversationsCount: number,
    now = Date.now(),
  ): GlobalPresenceStats {
    return {
      online: this.getOnlineCount(),
      waiting: Math.max(0, waitingCount),
      activeConversations: Math.max(0, activeConversationsCount),
      activeCalls: this.getActiveCallsCount(),
      updatedAt: now,
    };
  }

  hasChanged(next: GlobalPresenceStats): boolean {
    if (!this.lastEmitted) return true;
    return (
      this.lastEmitted.online !== next.online ||
      this.lastEmitted.waiting !== next.waiting ||
      this.lastEmitted.activeConversations !== next.activeConversations ||
      this.lastEmitted.activeCalls !== next.activeCalls
    );
  }

  markEmitted(stats: GlobalPresenceStats): void {
    this.lastEmitted = { ...stats };
  }

  clear(): void {
    this.byConnection.clear();
    this.byPresenceKey.clear();
    this.activeCallRooms.clear();
    this.lastEmitted = null;
  }

  private removeFromKeyGroup(presenceKey: string, connectionId: string): void {
    const group = this.byPresenceKey.get(presenceKey);
    if (!group) return;
    group.delete(connectionId);
    if (group.size === 0) {
      this.byPresenceKey.delete(presenceKey);
    }
  }
}
