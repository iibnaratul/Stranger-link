import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  AggregateCounters,
  ChatDurationBuckets,
  ClientSignalMessage,
  GlobalPresenceStats,
  IceServerConfig,
  RefCounters,
  ServerSignalMessage,
  UserPreferences,
  WaitDurationBuckets,
} from '../src/core/types';
import { getDhakaAddaStatus } from '../src/core/adda';
import { sanitizeAlias, sanitizeMoodLine } from '../src/core/identity';
import { InMemoryFeedStore, type FeedStore } from './feedStore';
import {
  MatchmakingEngine,
  buildPeerSummary,
  sanitizePreferences,
} from './matchmaking';
import { PresenceTracker } from './presence';
import { DEFAULT_STUN_URLS, extractTrustedClientIp } from './env';
import { DurgoGuard, hasDangerousObjectKeys, type SecurityCounters } from './durgo';

interface ConnectionContext {
  id: string;
  ws: WebSocket;
  clientToken: string;
  roomId: string | null;
  ipHash: string;
  msgTimestamps: number[];
  lastSeenSeq: number;
  isAlive: boolean;
  refCounted: boolean;
  authorRef: string;
  alias: string;
  mood: string;
  allowDirectChat: boolean;
}

interface PendingHandoffEntry {
  handoffId: string;
  fromConnId: string;
  toConnId: string;
  fromPreferences: UserPreferences;
  fromClientToken: string;
  expiresAt: number;
}

interface ActiveRoom {
  roomId: string;
  participants: [string, string]; // [initiatorConnId, responderConnId]
  clientTokens: [string, string];
  preferences: [UserPreferences | null, UserPreferences | null];
  resumeTokens: [string, string];
  createdAt: number;
  lastActivityAt: number;
}

interface PendingResumeEntry {
  roomId: string;
  stayingConnId: string;
  stayingRoleIdx: 0 | 1;
  droppedRoleIdx: 0 | 1;
  droppedResumeToken: string;
  stayingResumeToken: string;
  clientTokens: [string, string];
  preferences: [UserPreferences | null, UserPreferences | null];
  expiresAt: number;
  timer: NodeJS.Timeout;
}

interface PendingRematchEntry {
  rematchId: string;
  expiresAt: number;
  peers: [
    {
      connId: string;
      clientToken: string;
      token: string;
      preferences: UserPreferences;
      requested: boolean;
    },
    {
      connId: string;
      clientToken: string;
      token: string;
      preferences: UserPreferences;
      requested: boolean;
    },
  ];
}

export interface AbuseReportRecord {
  reportId: string;
  createdAt: number;
  expiresAt: number;
  reason: string;
  details: string;
  selectedEvidence: Array<{ sender: string; text: string; createdAt: number }>;
  roomRefHash: string;
}

const MAX_SIGNAL_BYTES = 64 * 1024;
const MAX_RELAY_BYTES = 32 * 1024;
const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX_MSGS = 80;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 20_000;
const STATS_BROADCAST_DEBOUNCE_MS = 250;
const RESUME_GRACE_MS = 30_000;
const REMATCH_WINDOW_MS = 60_000;
const SKIP_WINDOW_MS = 60_000;
const SKIP_FREE_LIMIT = 8;
const MAX_WS_CONNS_PER_IP = 8;

export function buildIceServersFromEnv(env = process.env): IceServerConfig[] {
  const stunRaw = (env.STUN_URLS || '').trim();
  const parsedStun = stunRaw
    ? stunRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^stuns?:/i.test(s))
    : [];
  const stunUrls = parsedStun.length > 0 ? parsedStun : [...DEFAULT_STUN_URLS];
  const servers: IceServerConfig[] = [];
  if (stunUrls.length > 0) {
    servers.push({ urls: stunUrls });
  }
  const turnUrl = (env.TURN_URL || '').trim();
  if (turnUrl && /^turns?:/i.test(turnUrl)) {
    servers.push({
      urls: turnUrl,
      username: env.TURN_USERNAME?.trim() || undefined,
      credential: env.TURN_CREDENTIAL?.trim() || undefined,
    });
  }
  return servers;
}

export function isOriginAllowed(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedOriginsEnv: string | undefined,
  appUrlEnv?: string,
): boolean {
  if (!originHeader) return false;
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  if (allowedOriginsEnv && allowedOriginsEnv.trim().length > 0) {
    const allowed = allowedOriginsEnv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowed.includes(parsedOrigin.origin)) return true;
  }

  if (appUrlEnv && appUrlEnv.startsWith('http')) {
    try {
      const appUrl = new URL(appUrlEnv);
      if (appUrl.origin === parsedOrigin.origin) return true;
    } catch {
      // ignore invalid APP_URL
    }
  }

  if (hostHeader) {
    const cleanHost = hostHeader.split(',')[0].trim();
    if (parsedOrigin.host === cleanHost) return true;
    if (
      (cleanHost.startsWith('localhost') || cleanHost.startsWith('127.0.0.1') || cleanHost.startsWith('0.0.0.0')) &&
      (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
    ) {
      return true;
    }
  }

  return false;
}

export class SignalingService {
  readonly matchmaking = new MatchmakingEngine();
  readonly presence = new PresenceTracker();
  readonly feedStore: FeedStore;
  readonly durgo: DurgoGuard;
  private connections = new Map<string, ConnectionContext>();
  private rooms = new Map<string, ActiveRoom>();
  private pendingResumes = new Map<string, PendingResumeEntry>();
  private pendingRematches = new Map<string, PendingRematchEntry>();
  private pendingHandoffs = new Map<string, PendingHandoffEntry>();
  private reports = new Map<string, AbuseReportRecord>();
  private ipRateLimits = new Map<string, number[]>();
  private skipHistoryByIp = new Map<string, { timestamps: number[]; cooldownUntil: number; strikes: number }>();
  private readonly processSalt = crypto.randomBytes(32);
  private readonly startedAt = Date.now();
  private readonly lastRestartAt = new Date(this.startedAt).toISOString();
  private totalVisits = 0;
  private totalMatches = 0;
  private totalMessages = 0;
  private peakOnline = 0;
  private matchWaitBuckets: WaitDurationBuckets = { lt5s: 0, '5to15s': 0, '15to60s': 0, gt60s: 0 };
  private chatDurationBuckets: ChatDurationBuckets = { lt1m: 0, '1to5m': 0, '5to15m': 0, gt15m: 0 };
  private refCounters: RefCounters = { group: 0, fb: 0, wa: 0, other: 0 };
  private totalSkips = 0;
  private totalRoomEnds = 0;
  private wss: WebSocketServer | null = null;
  private matchLoopTimer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private statsBroadcastTimer: NodeJS.Timeout | null = null;
  private readonly reportRetentionMs: number;
  private readonly resumeGraceMs: number;
  private readonly rematchWindowMs: number;

  constructor(
    reportRetentionHours = Number(process.env.REPORT_RETENTION_HOURS || '24'),
    options?: { resumeGraceMs?: number; rematchWindowMs?: number; feedStore?: FeedStore; durgo?: DurgoGuard },
  ) {
    this.durgo = options?.durgo ?? new DurgoGuard(this.processSalt);
    this.feedStore = options?.feedStore ?? new InMemoryFeedStore(this.processSalt);
    this.resumeGraceMs = options?.resumeGraceMs ?? RESUME_GRACE_MS;
    this.rematchWindowMs = options?.rematchWindowMs ?? REMATCH_WINDOW_MS;
    const safeHours = Number.isFinite(reportRetentionHours) && reportRetentionHours > 0
      ? Math.min(reportRetentionHours, 168)
      : 24;
    this.reportRetentionMs = safeHours * 60 * 60 * 1000;
  }

  getOnlineAuthorRefs(): Set<string> {
    const refs = new Set<string>();
    for (const conn of this.connections.values()) {
      if (conn.authorRef && conn.allowDirectChat && !conn.roomId) {
        refs.add(conn.authorRef);
      }
    }
    return refs;
  }

  getOnlineAuthorInfo(
    authorRef: string,
  ): { online: boolean; alias?: string; mood?: string; allowDirectChat?: boolean } {
    for (const conn of this.connections.values()) {
      if (conn.authorRef === authorRef) {
        return {
          online: !conn.roomId && conn.allowDirectChat,
          alias: conn.alias,
          mood: conn.mood,
          allowDirectChat: conn.allowDirectChat,
        };
      }
    }
    return { online: false };
  }

  hashIp(rawIp: string): string {
    return this.durgo.hashIp(rawIp);
  }

  attach(server: HttpServer): WebSocketServer {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_SIGNAL_BYTES,
    });

    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      if (!isOriginAllowed(origin, host, process.env.ALLOWED_ORIGINS, process.env.APP_URL)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const trustHopsRaw = Number(process.env.TRUST_PROXY_HOPS ?? '1');
      const trustProxyHops =
        Number.isInteger(trustHopsRaw) && trustHopsRaw >= 0 && trustHopsRaw <= 5
          ? trustHopsRaw
          : 1;
      const cfProxyEnabled = (process.env.CF_PROXY_ENABLED || '').trim().toLowerCase() === 'true';
      const rawIp = extractTrustedClientIp({
        cfConnectingIp: req.headers['cf-connecting-ip'],
        xForwardedFor: req.headers['x-forwarded-for'],
        remoteAddress: req.socket.remoteAddress,
        trustProxyHops,
        cfProxyEnabled,
      });
      const ipHash = this.hashIp(rawIp);
      let activeForIp = 0;
      for (const conn of this.connections.values()) {
        if (conn.ipHash === ipHash) activeForIp += 1;
      }
      if (activeForIp >= MAX_WS_CONNS_PER_IP) {
        this.durgo.recordWsRateLimited();
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!this.checkRateLimit(this.ipRateLimits, ipHash, 120, 60_000)) {
        this.durgo.recordWsRateLimited();
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss!.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws, ipHash);
      });
    });

    this.matchLoopTimer = setInterval(() => this.runMatchCycle(), 1000);
    this.sweepTimer = setInterval(() => this.sweepExpiredState(), 60_000);
    this.heartbeatTimer = setInterval(() => this.runHeartbeatSweep(), HEARTBEAT_INTERVAL_MS);
    return this.wss;
  }

  stop(): void {
    if (this.matchLoopTimer) {
      clearInterval(this.matchLoopTimer);
      this.matchLoopTimer = null;
    }
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.statsBroadcastTimer) {
      clearTimeout(this.statsBroadcastTimer);
      this.statsBroadcastTimer = null;
    }
    if (this.wss) {
      for (const conn of this.connections.values()) {
        try {
          if (conn.ws.readyState === WebSocket.OPEN) {
            conn.ws.close(1001, 'Server shutting down');
          } else {
            conn.ws.terminate();
          }
        } catch {
          // ignore close errors during shutdown
        }
      }
      this.wss.close();
      this.wss = null;
    }
    for (const entry of this.pendingResumes.values()) {
      clearTimeout(entry.timer);
    }
    this.pendingResumes.clear();
    this.pendingRematches.clear();
    this.skipHistoryByIp.clear();
    this.matchmaking.clear();
    this.presence.clear();
    this.connections.clear();
    this.rooms.clear();
    this.ipRateLimits.clear();
    this.reports.clear();
  }

  getGlobalStats(now = Date.now()): GlobalPresenceStats {
    const stats = this.presence.computeStats(
      this.matchmaking.getQueueSize(),
      this.rooms.size,
      now,
    );
    if (stats.online > this.peakOnline) {
      this.peakOnline = stats.online;
    }
    return stats;
  }

  getAggregateCounters(now = Date.now()): AggregateCounters {
    const stats = this.getGlobalStats(now);
    if (stats.online > this.peakOnline) {
      this.peakOnline = stats.online;
    }
    return {
      totalVisits: this.totalVisits,
      totalMatches: this.totalMatches,
      totalMessages: this.totalMessages,
      peakOnline: this.peakOnline,
      uptimeSec: Math.round((now - this.startedAt) / 1000),
    };
  }

  recordWaitBucket(waitMs: number): void {
    const sec = Math.max(0, waitMs / 1000);
    if (sec < 5) this.matchWaitBuckets.lt5s += 1;
    else if (sec < 15) this.matchWaitBuckets['5to15s'] += 1;
    else if (sec < 60) this.matchWaitBuckets['15to60s'] += 1;
    else this.matchWaitBuckets.gt60s += 1;
  }

  recordChatDurationBucket(durationMs: number): void {
    const sec = Math.max(0, durationMs / 1000);
    if (sec < 60) this.chatDurationBuckets.lt1m += 1;
    else if (sec < 300) this.chatDurationBuckets['1to5m'] += 1;
    else if (sec < 900) this.chatDurationBuckets['5to15m'] += 1;
    else this.chatDurationBuckets.gt15m += 1;
  }

  getSkipRate(): number {
    if (this.totalRoomEnds <= 0) return 0;
    return Math.round((this.totalSkips / this.totalRoomEnds) * 1000) / 1000;
  }

  broadcastServerRestarting(graceSec = 5): number {
    const payload: ServerSignalMessage = {
      type: 'session:server_restarting',
      graceSec,
      messageBn: 'সার্ভার আপডেট হচ্ছে — কয়েক সেকেন্ডে আবার চালু হবে।',
      messageEn: 'Server is restarting for an update — back in a few seconds.',
    };
    const frame = JSON.stringify(payload);
    let sent = 0;
    for (const conn of this.connections.values()) {
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(frame);
        sent += 1;
      }
    }
    return sent;
  }

  getOperationalHealth(now = Date.now()): {
    websocket: 'ok' | 'stopped';
    matchmaking: 'ok';
    turn: 'configured' | 'unconfigured';
    redis: 'disabled_single_instance' | 'configured_unused_single_instance';
    aggregates: GlobalPresenceStats;
    counters: AggregateCounters;
    matchWaitBuckets: WaitDurationBuckets;
    chatDurationBuckets: ChatDurationBuckets;
    skipRate: number;
    refCounters: RefCounters;
    lastRestartAt: string;
    addaActive: boolean;
    security: SecurityCounters;
  } {
    const turnUrl = (process.env.TURN_URL || '').trim();
    const turnConfigured = Boolean(turnUrl && /^turns?:/i.test(turnUrl));
    const redisConfigured = Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
    return {
      websocket: this.wss ? 'ok' : 'stopped',
      matchmaking: 'ok',
      turn: turnConfigured ? 'configured' : 'unconfigured',
      redis: redisConfigured ? 'configured_unused_single_instance' : 'disabled_single_instance',
      aggregates: this.getGlobalStats(now),
      counters: this.getAggregateCounters(now),
      matchWaitBuckets: { ...this.matchWaitBuckets },
      chatDurationBuckets: { ...this.chatDurationBuckets },
      skipRate: this.getSkipRate(),
      refCounters: { ...this.refCounters },
      lastRestartAt: this.lastRestartAt,
      addaActive: getDhakaAddaStatus(now).isActive,
      security: this.durgo.getSecurityCounters(),
    };
  }

  scheduleStatsBroadcast(force = false): void {
    if (this.statsBroadcastTimer) return;
    this.statsBroadcastTimer = setTimeout(() => {
      this.statsBroadcastTimer = null;
      const stats = this.getGlobalStats();
      if (!force && !this.presence.hasChanged(stats)) return;
      this.presence.markEmitted(stats);
      const frame = JSON.stringify({ type: 'presence:stats', stats } satisfies ServerSignalMessage);
      for (const conn of this.connections.values()) {
        if (conn.ws.readyState === WebSocket.OPEN) {
          conn.ws.send(frame);
        }
      }
    }, STATS_BROADCAST_DEBOUNCE_MS);
  }

  private runHeartbeatSweep(): void {
    const now = Date.now();
    for (const conn of Array.from(this.connections.values())) {
      if (!conn.isAlive) {
        conn.ws.terminate();
        this.cleanupConnection(conn.id, 'peer_disconnected');
        continue;
      }
      conn.isAlive = false;
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.ping();
      }
    }

    const staleIds = this.presence.collectStaleConnections(now);
    for (const staleId of staleIds) {
      const conn = this.connections.get(staleId);
      if (conn) {
        conn.ws.terminate();
      }
      this.cleanupConnection(staleId, 'timeout');
    }
  }

  private checkRateLimit(
    bucketMap: Map<string, number[]>,
    key: string,
    maxCount: number,
    windowMs: number,
  ): boolean {
    const now = Date.now();
    const arr = (bucketMap.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= maxCount) {
      bucketMap.set(key, arr);
      return false;
    }
    arr.push(now);
    bucketMap.set(key, arr);
    return true;
  }

  private handleConnection(ws: WebSocket, ipHash: string): void {
    const connectionId = crypto.randomUUID();
    const ctx: ConnectionContext = {
      id: connectionId,
      ws,
      clientToken: '',
      roomId: null,
      ipHash,
      msgTimestamps: [],
      lastSeenSeq: -1,
      isAlive: true,
      refCounted: false,
      authorRef: '',
      alias: 'বেনামী',
      mood: '',
      allowDirectChat: true,
    };
    this.connections.set(connectionId, ctx);
    this.presence.register(connectionId);
    this.totalVisits += 1;

    const initialStats = this.getGlobalStats();
    this.send(ws, {
      type: 'hello',
      connectionId,
      iceServers: buildIceServersFromEnv(),
      serverTime: Date.now(),
      stats: initialStats,
    });
    this.scheduleStatsBroadcast();

    ws.on('pong', () => {
      ctx.isAlive = true;
      this.presence.heartbeat(connectionId);
    });

    ws.on('message', (rawData) => {
      const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
      if (Buffer.byteLength(text, 'utf8') > MAX_SIGNAL_BYTES) {
        this.durgo.recordBlockedPayload();
        this.send(ws, { type: 'error', code: 'PAYLOAD_TOO_LARGE', message: 'Signaling payload too large.' });
        return;
      }

      const now = Date.now();
      ctx.msgTimestamps = ctx.msgTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (ctx.msgTimestamps.length >= RATE_LIMIT_MAX_MSGS) {
        this.durgo.recordWsRateLimited();
        this.send(ws, { type: 'error', code: 'RATE_LIMITED', message: 'Too many signaling messages.' });
        return;
      }
      ctx.msgTimestamps.push(now);

      let msg: ClientSignalMessage;
      try {
        msg = JSON.parse(text) as ClientSignalMessage;
      } catch {
        this.durgo.recordBlockedPayload();
        this.send(ws, { type: 'error', code: 'INVALID_JSON', message: 'Invalid signaling message.' });
        return;
      }
      if (!msg || typeof msg !== 'object' || hasDangerousObjectKeys(msg)) {
        this.durgo.recordBlockedPayload();
        this.send(ws, { type: 'error', code: 'INVALID_PAYLOAD', message: 'Invalid signaling message.' });
        return;
      }

      this.handleClientMessage(ctx, msg);
    });

    ws.on('close', () => {
      this.cleanupConnection(connectionId, 'peer_disconnected');
    });

    ws.on('error', () => {
      this.cleanupConnection(connectionId, 'peer_disconnected');
    });
  }

  handleClientMessage(ctx: ConnectionContext, msg: ClientSignalMessage): void {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    ctx.isAlive = true;
    this.presence.heartbeat(ctx.id);

    switch (msg.type) {
      case 'ping': {
        this.send(ctx.ws, { type: 'pong', ts: typeof msg.ts === 'number' ? msg.ts : Date.now() });
        break;
      }

      case 'presence:register': {
        this.presence.register(ctx.id, msg.presenceKey);
        if (typeof msg.authorKey === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.authorKey)) {
          ctx.authorRef = this.feedStore.deriveAuthorRef(msg.authorKey);
        }
        if (typeof msg.alias === 'string') {
          ctx.alias = sanitizeAlias(msg.alias);
        }
        if (typeof msg.mood === 'string') {
          ctx.mood = sanitizeMoodLine(msg.mood);
        }
        if (typeof msg.allowDirectChat === 'boolean') {
          ctx.allowDirectChat = msg.allowDirectChat;
        }
        if (!ctx.refCounted) {
          ctx.refCounted = true;
          if (msg.ref === 'group' || msg.ref === 'fb' || msg.ref === 'wa') {
            this.refCounters[msg.ref] += 1;
          } else {
            this.refCounters.other += 1;
          }
        }
        this.send(ctx.ws, { type: 'presence:stats', stats: this.getGlobalStats() });
        this.scheduleStatsBroadcast();
        break;
      }

      case 'identity:update': {
        if (typeof msg.authorKey === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.authorKey)) {
          ctx.authorRef = this.feedStore.deriveAuthorRef(msg.authorKey);
        }
        ctx.alias = sanitizeAlias(msg.alias);
        ctx.mood = sanitizeMoodLine(msg.mood);
        ctx.allowDirectChat = Boolean(msg.allowDirectChat);
        break;
      }

      case 'chat_handoff:request': {
        const handoffId = `hof_${crypto.randomBytes(6).toString('hex')}`;
        const prefs = sanitizePreferences(msg.preferences);
        if (!prefs) {
          this.send(ctx.ws, { type: 'chat_handoff:status', handoffId, status: 'offline' });
          return;
        }
        const clientToken =
          typeof msg.clientToken === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.clientToken)
            ? msg.clientToken
            : crypto.randomUUID();
        ctx.clientToken = clientToken;

        const targetConn = Array.from(this.connections.values()).find(
          (c) => c.id !== ctx.id && c.authorRef === msg.targetAuthorRef && c.allowDirectChat && !c.roomId,
        );
        if (!targetConn) {
          this.send(ctx.ws, { type: 'chat_handoff:status', handoffId, status: 'offline' });
          return;
        }
        const expiresAt = Date.now() + 45_000;
        this.pendingHandoffs.set(handoffId, {
          handoffId,
          fromConnId: ctx.id,
          toConnId: targetConn.id,
          fromPreferences: prefs,
          fromClientToken: clientToken,
          expiresAt,
        });
        this.send(ctx.ws, { type: 'chat_handoff:status', handoffId, status: 'sent' });
        this.send(targetConn.ws, {
          type: 'chat_handoff:incoming',
          handoffId,
          fromAlias: ctx.alias || 'বেনামী',
          fromMood: ctx.mood || '',
          expiresAt,
        });
        break;
      }

      case 'chat_handoff:respond': {
        const entry = this.pendingHandoffs.get(msg.handoffId);
        if (!entry || Date.now() >= entry.expiresAt || entry.toConnId !== ctx.id) {
          this.pendingHandoffs.delete(msg.handoffId);
          this.send(ctx.ws, { type: 'chat_handoff:status', handoffId: msg.handoffId, status: 'expired' });
          return;
        }
        this.pendingHandoffs.delete(msg.handoffId);
        const fromConn = this.connections.get(entry.fromConnId);
        if (!fromConn || fromConn.roomId || ctx.roomId) {
          this.send(ctx.ws, { type: 'chat_handoff:status', handoffId: msg.handoffId, status: 'offline' });
          return;
        }
        if (!msg.accept) {
          this.send(fromConn.ws, { type: 'chat_handoff:status', handoffId: msg.handoffId, status: 'declined' });
          return;
        }
        const responderPrefs = (msg.preferences && sanitizePreferences(msg.preferences)) || entry.fromPreferences;
        const responderToken =
          typeof msg.clientToken === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.clientToken)
            ? msg.clientToken
            : crypto.randomUUID();
        ctx.clientToken = responderToken;
        this.matchmaking.dequeue(fromConn.id);
        this.matchmaking.dequeue(ctx.id);
        const roomId = crypto.randomUUID();
        const resumeTokenA = crypto.randomBytes(16).toString('hex');
        const resumeTokenB = crypto.randomBytes(16).toString('hex');
        fromConn.roomId = roomId;
        ctx.roomId = roomId;
        fromConn.lastSeenSeq = -1;
        ctx.lastSeenSeq = -1;
        this.rooms.set(roomId, {
          roomId,
          participants: [fromConn.id, ctx.id],
          clientTokens: [entry.fromClientToken, responderToken],
          preferences: [entry.fromPreferences, responderPrefs],
          resumeTokens: [resumeTokenA, resumeTokenB],
          createdAt: Date.now(),
          lastActivityAt: Date.now(),
        });
        this.totalMatches += 1;
        this.send(fromConn.ws, {
          type: 'match:found',
          roomId,
          role: 'initiator',
          peerSummary: buildPeerSummary(responderPrefs),
          peerAlias: ctx.alias,
          peerMood: ctx.mood,
          compatibilityScore: 100,
          compatibilityReasons: ['ছায়া থেকে সরাসরি আড্ডা'],
          peerAnonToken: responderToken,
          resumeToken: resumeTokenA,
        });
        this.send(ctx.ws, {
          type: 'match:found',
          roomId,
          role: 'responder',
          peerSummary: buildPeerSummary(entry.fromPreferences),
          peerAlias: fromConn.alias,
          peerMood: fromConn.mood,
          compatibilityScore: 100,
          compatibilityReasons: ['ছায়া থেকে সরাসরি আড্ডা'],
          peerAnonToken: entry.fromClientToken,
          resumeToken: resumeTokenB,
        });
        this.scheduleStatsBroadcast();
        break;
      }

      case 'session:call_state': {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) return;
        const changed = this.presence.setRoomCallActive(msg.roomId, Boolean(msg.active));
        if (changed) {
          this.scheduleStatsBroadcast();
        }
        break;
      }

      case 'queue:join': {
        if (ctx.roomId) {
          this.terminateRoom(ctx.roomId, ctx.id, 'peer_left');
        }
        // Check progressive skip/match-cycling cooldown per hashed IP (aggregate only, zero content)
        const skipCheck = this.checkSkipCooldown(ctx.ipHash);
        if (!skipCheck.allowed) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'SKIP_RATE_LIMITED',
            message: `Too many rapid match skips. Please wait ${skipCheck.cooldownSec}s.`,
            cooldownSec: skipCheck.cooldownSec,
          });
          return;
        }
        const prefs = sanitizePreferences(msg.preferences);
        if (!prefs) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'INVALID_PREFERENCES',
            message: 'Valid 18+ confirmation and preferences are required.',
          });
          return;
        }
        const clientToken =
          typeof msg.clientToken === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.clientToken)
            ? msg.clientToken
            : crypto.randomUUID();
        ctx.clientToken = clientToken;
        const blocked = new Set<string>(
          Array.isArray(msg.blockedTokens)
            ? msg.blockedTokens
                .filter((t): t is string => typeof t === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(t))
                .slice(0, 100)
            : [],
        );
        this.matchmaking.enqueue({
          connectionId: ctx.id,
          clientToken,
          preferences: prefs,
          blockedTokens: blocked,
          joinedAt: Date.now(),
        });
        this.runMatchCycle();
        const status = this.matchmaking.getQueueSnapshot(ctx.id);
        if (status) {
          this.send(ctx.ws, { type: 'queue:status', ...status });
        }
        this.scheduleStatsBroadcast();
        break;
      }

      case 'queue:cancel': {
        if (this.matchmaking.dequeue(ctx.id)) {
          this.scheduleStatsBroadcast();
        }
        break;
      }

      case 'queue:mode': {
        if (typeof msg.matchingMode === 'string') {
          this.matchmaking.updateMode(ctx.id, msg.matchingMode);
          const status = this.matchmaking.getQueueSnapshot(ctx.id);
          if (status) {
            this.send(ctx.ws, { type: 'queue:status', ...status });
          }
        }
        break;
      }

      case 'session:counter_msg': {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) return;
        if (this.checkRateLimit(this.ipRateLimits, `msgcnt:${ctx.id}`, 40, 10_000)) {
          this.totalMessages += 1;
        }
        break;
      }

      case 'session:resume': {
        this.handleSessionResume(ctx, msg.roomId, msg.resumeToken);
        break;
      }

      case 'session:rematch_request': {
        this.handleRematchRequest(ctx, msg.rematchId, msg.rematchToken);
        break;
      }

      case 'signal:ecdh': {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'UNAUTHORIZED_ROOM',
            message: 'Not authorized for this signaling room.',
          });
          return;
        }
        const jwk = msg.publicKeyJwk;
        if (
          !jwk ||
          typeof jwk !== 'object' ||
          jwk.kty !== 'EC' ||
          jwk.crv !== 'P-256' ||
          typeof jwk.x !== 'string' ||
          typeof jwk.y !== 'string'
        ) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'INVALID_ECDH_KEY',
            message: 'Invalid ECDH P-256 public key payload.',
          });
          return;
        }
        this.send(peer.ws, msg as unknown as ServerSignalMessage);
        break;
      }

      case 'signal:offer':
      case 'signal:answer':
      case 'signal:ice': {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'UNAUTHORIZED_ROOM',
            message: 'Not authorized for this signaling room.',
          });
          return;
        }
        this.send(peer.ws, msg as unknown as ServerSignalMessage);
        break;
      }

      case 'signal:relay_envelope': {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'UNAUTHORIZED_ROOM',
            message: 'Not authorized for this signaling room.',
          });
          return;
        }
        const validChannel = msg.channel === 'text' || msg.channel === 'media' || msg.channel === 'game';
        if (
          !validChannel ||
          typeof msg.ciphertext !== 'string' ||
          typeof msg.iv !== 'string' ||
          msg.iv.length < 8 ||
          msg.iv.length > 64 ||
          msg.ciphertext.length < 16 ||
          msg.ciphertext.length > MAX_RELAY_BYTES
        ) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'INVALID_RELAY_ENVELOPE',
            message: 'Relay envelope invalid or oversized.',
          });
          return;
        }
        if (typeof msg.seq !== 'number' || !Number.isInteger(msg.seq) || msg.seq < 1) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'INVALID_RELAY_SEQ',
            message: 'Relay envelope sequence number is required.',
          });
          return;
        }
        if (msg.seq <= ctx.lastSeenSeq) {
          this.send(ctx.ws, {
            type: 'error',
            code: 'REPLAY_DETECTED',
            message: 'Out-of-order or replayed envelope rejected.',
          });
          return;
        }
        ctx.lastSeenSeq = msg.seq;
        if (msg.channel === 'text') {
          this.totalMessages += 1;
        }
        this.send(peer.ws, msg as unknown as ServerSignalMessage);
        break;
      }

      case 'session:block': {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (peer && ctx.clientToken && peer.clientToken) {
          this.matchmaking.recordBlock(ctx.clientToken, peer.clientToken);
        }
        if (ctx.roomId) {
          this.terminateRoom(ctx.roomId, ctx.id, 'blocked');
        }
        break;
      }

      case 'session:leave': {
        if (!ctx.roomId || ctx.roomId !== msg.roomId) return;
        const reason = msg.reason === 'panic' ? 'panic' : msg.reason === 'block' ? 'blocked' : 'peer_left';
        if (reason === 'blocked') {
          const peer = this.getVerifiedPeer(ctx, msg.roomId);
          if (peer && ctx.clientToken && peer.clientToken) {
            this.matchmaking.recordBlock(ctx.clientToken, peer.clientToken);
          }
        }
        const allowRematch = msg.reason === 'leave' || msg.reason === 'next';
        this.terminateRoom(ctx.roomId, ctx.id, reason, allowRematch, msg.reason === 'next');
        break;
      }
    }
  }

  getVerifiedPeer(ctx: ConnectionContext, roomId: string): ConnectionContext | null {
    if (!roomId || ctx.roomId !== roomId) return null;
    const room = this.rooms.get(roomId);
    if (!room) return null;
    if (!room.participants.includes(ctx.id)) return null;
    room.lastActivityAt = Date.now();
    const peerId = room.participants[0] === ctx.id ? room.participants[1] : room.participants[0];
    return this.connections.get(peerId) || null;
  }

  private runMatchCycle(): void {
    const now = Date.now();
    const matches = this.matchmaking.findMatches(now);
    for (const m of matches) {
      const connA = this.connections.get(m.initiator.connectionId);
      const connB = this.connections.get(m.responder.connectionId);
      if (!connA || !connB) continue;

      const roomId = crypto.randomUUID();
      const resumeTokenA = crypto.randomBytes(16).toString('hex');
      const resumeTokenB = crypto.randomBytes(16).toString('hex');
      connA.roomId = roomId;
      connB.roomId = roomId;
      connA.lastSeenSeq = -1;
      connB.lastSeenSeq = -1;

      this.rooms.set(roomId, {
        roomId,
        participants: [connA.id, connB.id],
        clientTokens: [m.initiator.clientToken, m.responder.clientToken],
        preferences: [m.initiator.preferences, m.responder.preferences],
        resumeTokens: [resumeTokenA, resumeTokenB],
        createdAt: now,
        lastActivityAt: now,
      });
      this.totalMatches += 1;
      this.recordWaitBucket(now - m.initiator.joinedAt);
      this.recordWaitBucket(now - m.responder.joinedAt);

      this.send(connA.ws, {
        type: 'match:found',
        roomId,
        role: 'initiator',
        peerSummary: buildPeerSummary(m.responder.preferences),
        peerAlias: connB.alias,
        peerMood: connB.mood,
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.responder.clientToken,
        resumeToken: resumeTokenA,
      });

      this.send(connB.ws, {
        type: 'match:found',
        roomId,
        role: 'responder',
        peerSummary: buildPeerSummary(m.initiator.preferences),
        peerAlias: connA.alias,
        peerMood: connA.mood,
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.initiator.clientToken,
        resumeToken: resumeTokenB,
      });
    }

    if (matches.length > 0) {
      this.scheduleStatsBroadcast();
    }

    // Broadcast queue progress to remaining waiters
    for (const conn of this.connections.values()) {
      if (!conn.roomId) {
        const status = this.matchmaking.getQueueSnapshot(conn.id, now);
        if (status) {
          this.send(conn.ws, { type: 'queue:status', ...status });
        }
      }
    }
  }

  private checkSkipCooldown(ipHash: string, now = Date.now()): { allowed: boolean; cooldownSec: number } {
    let record = this.skipHistoryByIp.get(ipHash);
    if (!record) {
      record = { timestamps: [], cooldownUntil: 0, strikes: 0 };
      this.skipHistoryByIp.set(ipHash, record);
    }
    if (now < record.cooldownUntil) {
      return { allowed: false, cooldownSec: Math.ceil((record.cooldownUntil - now) / 1000) };
    }
    record.timestamps = record.timestamps.filter((t) => now - t < SKIP_WINDOW_MS);
    if (record.timestamps.length >= SKIP_FREE_LIMIT) {
      record.strikes += 1;
      const cooldownSec = Math.min(30, 5 * Math.pow(2, record.strikes - 1));
      record.cooldownUntil = now + cooldownSec * 1000;
      return { allowed: false, cooldownSec };
    }
    record.timestamps.push(now);
    return { allowed: true, cooldownSec: 0 };
  }

  private handleSessionResume(ctx: ConnectionContext, roomId: string, resumeToken: string): void {
    const pending = this.pendingResumes.get(roomId);
    if (!pending || Date.now() >= pending.expiresAt || pending.droppedResumeToken !== resumeToken) {
      this.send(ctx.ws, {
        type: 'error',
        code: 'RESUME_EXPIRED',
        message: 'Previous session expired and could not be resumed.',
      });
      return;
    }

    const stayingConn = this.connections.get(pending.stayingConnId);
    clearTimeout(pending.timer);
    this.pendingResumes.delete(roomId);

    if (!stayingConn) {
      this.send(ctx.ws, {
        type: 'error',
        code: 'RESUME_PEER_GONE',
        message: 'The other person already left.',
      });
      return;
    }

    const participants: [string, string] = ['', ''];
    const resumeTokens: [string, string] = ['', ''];
    participants[pending.stayingRoleIdx] = stayingConn.id;
    participants[pending.droppedRoleIdx] = ctx.id;
    resumeTokens[pending.stayingRoleIdx] = pending.stayingResumeToken;
    resumeTokens[pending.droppedRoleIdx] = pending.droppedResumeToken;

    ctx.roomId = roomId;
    ctx.clientToken = pending.clientTokens[pending.droppedRoleIdx];
    ctx.lastSeenSeq = -1;
    stayingConn.roomId = roomId;

    this.rooms.set(roomId, {
      roomId,
      participants,
      clientTokens: pending.clientTokens,
      preferences: pending.preferences,
      resumeTokens,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    });

    this.send(ctx.ws, { type: 'session:resumed', roomId });
    this.send(stayingConn.ws, { type: 'session:peer_resumed', roomId });
    this.scheduleStatsBroadcast();
  }

  private handleRematchRequest(ctx: ConnectionContext, rematchId: string, rematchToken: string): void {
    const entry = this.pendingRematches.get(rematchId);
    if (!entry || Date.now() >= entry.expiresAt) {
      this.pendingRematches.delete(rematchId);
      this.send(ctx.ws, { type: 'session:rematch_status', rematchId, status: 'expired' });
      return;
    }

    const peerIdx = entry.peers.findIndex((p) => p.token === rematchToken);
    if (peerIdx === -1) {
      this.send(ctx.ws, { type: 'session:rematch_status', rematchId, status: 'expired' });
      return;
    }

    const requester = entry.peers[peerIdx];
    const other = entry.peers[peerIdx === 0 ? 1 : 0];
    requester.requested = true;
    requester.connId = ctx.id;

    if (!other.requested) {
      this.send(ctx.ws, { type: 'session:rematch_status', rematchId, status: 'waiting' });
      const otherConn = this.connections.get(other.connId);
      if (otherConn) {
        this.send(otherConn.ws, { type: 'session:rematch_status', rematchId, status: 'peer_requested' });
      }
      return;
    }

    // Mutual rematch accepted — create a brand new room with fresh opaque IDs & keys
    this.pendingRematches.delete(rematchId);
    const connA = this.connections.get(entry.peers[0].connId);
    const connB = this.connections.get(entry.peers[1].connId);
    if (!connA || !connB) {
      this.send(ctx.ws, { type: 'session:rematch_status', rematchId, status: 'expired' });
      return;
    }

    const roomId = crypto.randomUUID();
    const resumeTokenA = crypto.randomBytes(16).toString('hex');
    const resumeTokenB = crypto.randomBytes(16).toString('hex');
    connA.roomId = roomId;
    connB.roomId = roomId;
    connA.lastSeenSeq = -1;
    connB.lastSeenSeq = -1;

    this.rooms.set(roomId, {
      roomId,
      participants: [connA.id, connB.id],
      clientTokens: [entry.peers[0].clientToken, entry.peers[1].clientToken],
      preferences: [entry.peers[0].preferences, entry.peers[1].preferences],
      resumeTokens: [resumeTokenA, resumeTokenB],
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    });
    this.totalMatches += 1;

    this.send(connA.ws, {
      type: 'match:found',
      roomId,
      role: 'initiator',
      peerSummary: buildPeerSummary(entry.peers[1].preferences),
      compatibilityScore: 100,
      compatibilityReasons: ['Mutual rematch'],
      peerAnonToken: entry.peers[1].clientToken,
      resumeToken: resumeTokenA,
    });
    this.send(connB.ws, {
      type: 'match:found',
      roomId,
      role: 'responder',
      peerSummary: buildPeerSummary(entry.peers[0].preferences),
      compatibilityScore: 100,
      compatibilityReasons: ['Mutual rematch'],
      peerAnonToken: entry.peers[0].clientToken,
      resumeToken: resumeTokenB,
    });
    this.scheduleStatsBroadcast();
  }

  private terminateRoom(
    roomId: string,
    actingConnId: string,
    reason: 'peer_left' | 'peer_disconnected' | 'panic' | 'blocked' | 'timeout',
    allowRematch = false,
    wasSkip = false,
  ): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      const pending = this.pendingResumes.get(roomId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingResumes.delete(roomId);
        const stayingConn = this.connections.get(pending.stayingConnId);
        if (stayingConn && stayingConn.id !== actingConnId) {
          stayingConn.roomId = null;
          stayingConn.lastSeenSeq = -1;
          this.send(stayingConn.ws, { type: 'session:ended', roomId, reason });
        }
      }
      return;
    }

    this.rooms.delete(roomId);
    this.presence.clearRoom(roomId);
    this.recordChatDurationBucket(Date.now() - room.createdAt);
    this.totalRoomEnds += 1;
    if (wasSkip) {
      this.totalSkips += 1;
    }

    // Build a 60s volatile mutual rematch entry ONLY for clean non-blocked/non-panic leaves
    let rematchId: string | undefined;
    let rematchTokens: [string, string] | undefined;
    let rematchExpiresAt: number | undefined;
    if (
      allowRematch &&
      (reason === 'peer_left') &&
      room.preferences[0] &&
      room.preferences[1]
    ) {
      rematchId = crypto.randomUUID();
      rematchTokens = [
        crypto.randomBytes(16).toString('hex'),
        crypto.randomBytes(16).toString('hex'),
      ];
      rematchExpiresAt = Date.now() + this.rematchWindowMs;
      this.pendingRematches.set(rematchId, {
        rematchId,
        expiresAt: rematchExpiresAt,
        peers: [
          {
            connId: room.participants[0],
            clientToken: room.clientTokens[0],
            token: rematchTokens[0],
            preferences: room.preferences[0],
            requested: false,
          },
          {
            connId: room.participants[1],
            clientToken: room.clientTokens[1],
            token: rematchTokens[1],
            preferences: room.preferences[1],
            requested: false,
          },
        ],
      });
    }

    for (let i = 0; i < room.participants.length; i++) {
      const participantId = room.participants[i];
      const conn = this.connections.get(participantId);
      if (!conn) continue;
      conn.roomId = null;
      conn.lastSeenSeq = -1;
      if (participantId !== actingConnId) {
        this.send(conn.ws, {
          type: 'session:ended',
          roomId,
          reason,
          ...(rematchId && rematchTokens && rematchExpiresAt
            ? {
                rematchId,
                rematchToken: rematchTokens[i],
                rematchExpiresAt,
              }
            : {}),
        });
      } else if (rematchId && rematchTokens && rematchExpiresAt) {
        // Also share rematch credentials with the acting peer who clicked End/Leave so either can tap first
        this.send(conn.ws, {
          type: 'session:ended',
          roomId,
          reason,
          rematchId,
          rematchToken: rematchTokens[i],
          rematchExpiresAt,
        });
      }
    }
    this.scheduleStatsBroadcast();
  }

  private cleanupConnection(
    connectionId: string,
    reason: 'peer_left' | 'peer_disconnected' | 'panic' | 'blocked' | 'timeout',
  ): void {
    this.matchmaking.dequeue(connectionId);
    const conn = this.connections.get(connectionId);
    if (conn?.roomId) {
      const room = this.rooms.get(conn.roomId);
      // Unexpected drop: move room into 30s resume grace while reporting activeConversations honestly as 0
      if (room && (reason === 'peer_disconnected' || reason === 'timeout')) {
        const droppedIdx: 0 | 1 = room.participants[0] === connectionId ? 0 : 1;
        const stayingIdx: 0 | 1 = droppedIdx === 0 ? 1 : 0;
        const stayingConn = this.connections.get(room.participants[stayingIdx]);
        this.rooms.delete(room.roomId);
        this.presence.clearRoom(room.roomId);
        if (stayingConn) {
          const heldRoomId = room.roomId;
          const timer = setTimeout(() => {
            const pending = this.pendingResumes.get(heldRoomId);
            if (!pending) return;
            this.pendingResumes.delete(heldRoomId);
            const peerStillHere = this.connections.get(pending.stayingConnId);
            if (peerStillHere) {
              peerStillHere.roomId = null;
              peerStillHere.lastSeenSeq = -1;
              this.send(peerStillHere.ws, {
                type: 'session:ended',
                roomId: heldRoomId,
                reason: 'peer_disconnected',
              });
            }
            this.scheduleStatsBroadcast();
          }, this.resumeGraceMs);
          timer.unref?.();

          this.pendingResumes.set(heldRoomId, {
            roomId: heldRoomId,
            stayingConnId: stayingConn.id,
            stayingRoleIdx: stayingIdx,
            droppedRoleIdx: droppedIdx,
            droppedResumeToken: room.resumeTokens[droppedIdx],
            stayingResumeToken: room.resumeTokens[stayingIdx],
            clientTokens: room.clientTokens,
            preferences: room.preferences,
            expiresAt: Date.now() + this.resumeGraceMs,
            timer,
          });

          this.send(stayingConn.ws, {
            type: 'session:peer_reconnecting',
            roomId: heldRoomId,
            graceSec: Math.round(this.resumeGraceMs / 1000),
          });
        }
      } else {
        this.terminateRoom(conn.roomId, connectionId, reason);
      }
    }

    // If a staying peer also disconnects during a resume grace window, clear it cleanly
    for (const [heldRoomId, pending] of this.pendingResumes.entries()) {
      if (pending.stayingConnId === connectionId) {
        clearTimeout(pending.timer);
        this.pendingResumes.delete(heldRoomId);
      }
    }

    this.presence.unregister(connectionId);
    this.connections.delete(connectionId);
    this.scheduleStatsBroadcast();
  }

  submitAbuseReport(input: {
    reason: string;
    details: string;
    roomId?: string;
    selectedEvidence?: Array<{ sender: string; text: string; createdAt: number }>;
    ipRaw?: string;
  }): { ok: boolean; reportId?: string; expiresAt?: number; error?: string } {
    const ipHash = this.hashIp(input.ipRaw || 'unknown');
    if (!this.checkRateLimit(this.ipRateLimits, `report:${ipHash}`, 10, 60 * 60 * 1000)) {
      return { ok: false, error: 'Too many reports submitted recently.' };
    }
    const reason = (input.reason || '').trim().slice(0, 80);
    if (!reason) {
      return { ok: false, error: 'Report reason is required.' };
    }
    const details = (input.details || '').trim().slice(0, 1000);
    const evidence = Array.isArray(input.selectedEvidence)
      ? input.selectedEvidence
          .slice(0, 10)
          .map((item) => ({
            sender: item.sender === 'peer' ? 'peer' : 'self',
            text: String(item.text || '').slice(0, 500),
            createdAt: Number(item.createdAt) || Date.now(),
          }))
      : [];

    const now = Date.now();
    const reportId = `RPT-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const expiresAt = now + this.reportRetentionMs;

    this.reports.set(reportId, {
      reportId,
      createdAt: now,
      expiresAt,
      reason,
      details,
      selectedEvidence: evidence,
      roomRefHash: input.roomId ? this.hashIp(input.roomId) : 'none',
    });

    return { ok: true, reportId, expiresAt };
  }

  getReportCountForTests(): number {
    return this.reports.size;
  }

  private sweepExpiredState(): void {
    const now = Date.now();
    for (const [id, rpt] of this.reports.entries()) {
      if (now >= rpt.expiresAt) {
        this.reports.delete(id);
      }
    }
    for (const [roomId, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.terminateRoom(roomId, '', 'timeout');
      }
    }
    // Prune expired IP rate-limit buckets so memory remains bounded over long uptimes
    for (const [key, timestamps] of this.ipRateLimits.entries()) {
      const windowMs = key.startsWith('report:') ? 60 * 60 * 1000 : 60_000;
      const active = timestamps.filter((t) => now - t < windowMs);
      if (active.length === 0) {
        this.ipRateLimits.delete(key);
      } else {
        this.ipRateLimits.set(key, active);
      }
    }
    for (const [id, rematch] of this.pendingRematches.entries()) {
      if (now >= rematch.expiresAt) {
        this.pendingRematches.delete(id);
      }
    }
    for (const [id, handoff] of this.pendingHandoffs.entries()) {
      if (now >= handoff.expiresAt) {
        this.pendingHandoffs.delete(id);
      }
    }
    this.feedStore.pruneExpired(now);
    this.durgo.pruneExpired(now);
    for (const [ipHash, rec] of this.skipHistoryByIp.entries()) {
      rec.timestamps = rec.timestamps.filter((t) => now - t < SKIP_WINDOW_MS);
      if (rec.timestamps.length === 0 && now >= rec.cooldownUntil) {
        this.skipHistoryByIp.delete(ipHash);
      }
    }
    this.matchmaking.pruneStaleState(new Set(this.connections.keys()));
  }

  private send(ws: WebSocket, payload: ServerSignalMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
}
