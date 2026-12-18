import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  ClientSignalMessage,
  GlobalPresenceStats,
  IceServerConfig,
  ServerSignalMessage,
} from '../src/core/types';
import {
  MatchmakingEngine,
  buildPeerSummary,
  sanitizePreferences,
} from './matchmaking';
import { PresenceTracker } from './presence';
import { DEFAULT_STUN_URLS, extractTrustedClientIp } from './env';

interface ConnectionContext {
  id: string;
  ws: WebSocket;
  clientToken: string;
  roomId: string | null;
  ipHash: string;
  msgTimestamps: number[];
  lastSeenSeq: number;
  isAlive: boolean;
}

interface ActiveRoom {
  roomId: string;
  participants: [string, string]; // [initiatorConnId, responderConnId]
  createdAt: number;
  lastActivityAt: number;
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
  private connections = new Map<string, ConnectionContext>();
  private rooms = new Map<string, ActiveRoom>();
  private reports = new Map<string, AbuseReportRecord>();
  private ipRateLimits = new Map<string, number[]>();
  private readonly processSalt = crypto.randomBytes(32);
  private wss: WebSocketServer | null = null;
  private matchLoopTimer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private statsBroadcastTimer: NodeJS.Timeout | null = null;
  private readonly reportRetentionMs: number;

  constructor(reportRetentionHours = Number(process.env.REPORT_RETENTION_HOURS || '24')) {
    const safeHours = Number.isFinite(reportRetentionHours) && reportRetentionHours > 0
      ? Math.min(reportRetentionHours, 168)
      : 24;
    this.reportRetentionMs = safeHours * 60 * 60 * 1000;
  }

  hashIp(rawIp: string): string {
    return crypto
      .createHmac('sha256', this.processSalt)
      .update(rawIp || 'unknown')
      .digest('hex')
      .slice(0, 16);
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
      if (!this.checkRateLimit(this.ipRateLimits, ipHash, 120, 60_000)) {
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
    this.matchmaking.clear();
    this.presence.clear();
    this.connections.clear();
    this.rooms.clear();
    this.ipRateLimits.clear();
    this.reports.clear();
  }

  getGlobalStats(now = Date.now()): GlobalPresenceStats {
    return this.presence.computeStats(
      this.matchmaking.getQueueSize(),
      this.rooms.size,
      now,
    );
  }

  getOperationalHealth(): {
    websocket: 'ok' | 'stopped';
    matchmaking: 'ok';
    turn: 'configured' | 'unconfigured';
    redis: 'disabled_single_instance' | 'configured_unused_single_instance';
    aggregates: GlobalPresenceStats;
  } {
    const turnUrl = (process.env.TURN_URL || '').trim();
    const turnConfigured = Boolean(turnUrl && /^turns?:/i.test(turnUrl));
    const redisConfigured = Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
    return {
      websocket: this.wss ? 'ok' : 'stopped',
      matchmaking: 'ok',
      turn: turnConfigured ? 'configured' : 'unconfigured',
      redis: redisConfigured ? 'configured_unused_single_instance' : 'disabled_single_instance',
      aggregates: this.getGlobalStats(),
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
    };
    this.connections.set(connectionId, ctx);
    this.presence.register(connectionId);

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
        this.send(ws, { type: 'error', code: 'PAYLOAD_TOO_LARGE', message: 'Signaling payload too large.' });
        return;
      }

      const now = Date.now();
      ctx.msgTimestamps = ctx.msgTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (ctx.msgTimestamps.length >= RATE_LIMIT_MAX_MSGS) {
        this.send(ws, { type: 'error', code: 'RATE_LIMITED', message: 'Too many signaling messages.' });
        return;
      }
      ctx.msgTimestamps.push(now);

      let msg: ClientSignalMessage;
      try {
        msg = JSON.parse(text) as ClientSignalMessage;
      } catch {
        this.send(ws, { type: 'error', code: 'INVALID_JSON', message: 'Invalid signaling message.' });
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
        this.send(ctx.ws, { type: 'presence:stats', stats: this.getGlobalStats() });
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
        this.terminateRoom(ctx.roomId, ctx.id, reason);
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
      connA.roomId = roomId;
      connB.roomId = roomId;
      connA.lastSeenSeq = -1;
      connB.lastSeenSeq = -1;

      this.rooms.set(roomId, {
        roomId,
        participants: [connA.id, connB.id],
        createdAt: now,
        lastActivityAt: now,
      });

      this.send(connA.ws, {
        type: 'match:found',
        roomId,
        role: 'initiator',
        peerSummary: buildPeerSummary(m.responder.preferences),
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.responder.clientToken,
      });

      this.send(connB.ws, {
        type: 'match:found',
        roomId,
        role: 'responder',
        peerSummary: buildPeerSummary(m.initiator.preferences),
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.initiator.clientToken,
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

  private terminateRoom(
    roomId: string,
    actingConnId: string,
    reason: 'peer_left' | 'peer_disconnected' | 'panic' | 'blocked' | 'timeout',
  ): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    this.rooms.delete(roomId);
    this.presence.clearRoom(roomId);

    for (const participantId of room.participants) {
      const conn = this.connections.get(participantId);
      if (!conn) continue;
      conn.roomId = null;
      conn.lastSeenSeq = -1;
      if (participantId !== actingConnId) {
        this.send(conn.ws, {
          type: 'session:ended',
          roomId,
          reason,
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
      this.terminateRoom(conn.roomId, connectionId, reason);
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
    this.matchmaking.pruneStaleState(new Set(this.connections.keys()));
  }

  private send(ws: WebSocket, payload: ServerSignalMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
}
