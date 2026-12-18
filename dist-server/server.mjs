// server.ts
import "dotenv/config";
import express from "express";
import http from "node:http";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

// server/signaling.ts
import crypto from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";

// server/matchmaking.ts
var AGE_INDEX = {
  "18-24": 0,
  "25-34": 1,
  "35-44": 2,
  "45+": 3
};
var MOOD_AFFINITY = {
  Happy: ["Happy", "Excited", "Curious", "Relaxed"],
  Sad: ["Thoughtful", "Lonely", "Relaxed", "Sad"],
  Bored: ["Curious", "Excited", "Bored", "Happy"],
  Curious: ["Curious", "Thoughtful", "Excited", "Happy"],
  Relaxed: ["Relaxed", "Thoughtful", "Happy", "Curious"],
  Excited: ["Excited", "Happy", "Curious", "Bored"],
  Thoughtful: ["Thoughtful", "Curious", "Relaxed", "Sad"],
  Lonely: ["Lonely", "Thoughtful", "Relaxed", "Sad"]
};
function getRelaxationStage(waitMs) {
  if (waitMs >= 25e3) return 3;
  if (waitMs >= 15e3) return 2;
  if (waitMs >= 7e3) return 1;
  return 0;
}
function sanitizePreferences(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.ageConfirmed18Plus !== true) return null;
  const validAges = ["18-24", "25-34", "35-44", "45+"];
  if (!validAges.includes(raw.ageBracket)) return null;
  const interests = Array.isArray(raw.interests) ? raw.interests.filter((i) => typeof i === "string").map((i) => i.trim().toLowerCase().slice(0, 24)).filter((i) => i.length > 0).slice(0, 5) : [];
  return {
    ...raw,
    countryCode: typeof raw.countryCode === "string" ? raw.countryCode.trim().toUpperCase().slice(0, 4) : "",
    region: typeof raw.region === "string" ? raw.region.trim().slice(0, 32) : "",
    interests
  };
}
function computeCompatibility(a, b, now = Date.now()) {
  if (a.connectionId === b.connectionId) {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.clientToken === b.clientToken) {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.blockedTokens.has(b.clientToken) || b.blockedTokens.has(a.clientToken)) {
    return { compatible: false, score: 0, reasons: [] };
  }
  const maxWaitMs = Math.max(now - a.joinedAt, now - b.joinedAt);
  const stage = getRelaxationStage(maxWaitMs);
  const reasons = [];
  let score = 0;
  const ageDiff = Math.abs(AGE_INDEX[a.preferences.ageBracket] - AGE_INDEX[b.preferences.ageBracket]);
  if (ageDiff === 0) {
    score += 25;
    reasons.push("Same age bracket");
  } else if (ageDiff === 1) {
    score += 17;
    reasons.push("Adjacent age bracket");
  } else if (stage >= 2 || a.preferences.matchingMode === "random_global" || b.preferences.matchingMode === "random_global") {
    score += 6;
  } else {
    return { compatible: false, score: 0, reasons: [] };
  }
  const langA = a.preferences.language;
  const langB = b.preferences.language;
  if (langA === langB) {
    score += 25;
    if (langA !== "Any language") reasons.push(`Shared language: ${langA}`);
  } else if (langA === "Any language" || langB === "Any language") {
    score += 18;
    reasons.push("Flexible language preference");
  } else if (langA === "\u09AC\u09BE\u0982\u09B2\u09BE" && langB === "Banglish" || langA === "Banglish" && langB === "\u09AC\u09BE\u0982\u09B2\u09BE") {
    score += 20;
    reasons.push("Compatible Bangla/Banglish");
  } else if (stage >= 2) {
    score += 5;
  } else {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.preferences.mood === b.preferences.mood) {
    score += 18;
    reasons.push(`Matching mood: ${a.preferences.mood}`);
  } else if (MOOD_AFFINITY[a.preferences.mood]?.includes(b.preferences.mood) || MOOD_AFFINITY[b.preferences.mood]?.includes(a.preferences.mood)) {
    score += 12;
    reasons.push("Complementary mood");
  } else if (stage >= 1) {
    score += 5;
  }
  if (a.preferences.intention === b.preferences.intention) {
    score += 16;
    reasons.push(`Aligned goal: ${a.preferences.intention}`);
  } else if (a.preferences.intention === "Just listen" && b.preferences.intention === "Share experiences" || b.preferences.intention === "Just listen" && a.preferences.intention === "Share experiences") {
    score += 16;
    reasons.push("Listener & sharer match");
  } else if (a.preferences.matchingMode === b.preferences.matchingMode) {
    score += 10;
  }
  const locMatch = checkLocationPreference(a.preferences, b.preferences, stage);
  if (!locMatch.ok) {
    return { compatible: false, score: 0, reasons: [] };
  }
  score += locMatch.points;
  if (locMatch.reason) reasons.push(locMatch.reason);
  const sharedInterests = a.preferences.interests.filter(
    (item) => b.preferences.interests.includes(item)
  );
  if (sharedInterests.length > 0) {
    score += Math.min(8, sharedInterests.length * 4);
    reasons.push(`Shared interest: ${sharedInterests.slice(0, 2).join(", ")}`);
  }
  if (a.preferences.matchingMode === "same_interest" && sharedInterests.length === 0 && stage < 2) {
    return { compatible: false, score: 0, reasons: [] };
  }
  const minThreshold = stage === 0 ? 45 : stage === 1 ? 30 : stage === 2 ? 10 : 1;
  if (score < minThreshold) {
    return { compatible: false, score, reasons };
  }
  return { compatible: true, score: Math.min(100, score), reasons };
}
function checkLocationPreference(a, b, stage) {
  const needsCountry = (p) => (p.locationMode === "same_country" || p.locationMode === "manual_country") && p.countryCode;
  const needsRegion = (p) => p.locationMode === "same_region" && p.region;
  if (needsCountry(a) || needsCountry(b)) {
    const codeA = a.countryCode;
    const codeB = b.countryCode;
    if (codeA && codeB && codeA === codeB) {
      return { ok: true, points: 8, reason: `Country match (${codeA})` };
    }
    if (stage >= 2) {
      return { ok: true, points: 2 };
    }
    return { ok: false, points: 0 };
  }
  if (needsRegion(a) || needsRegion(b)) {
    if (a.region && b.region && a.region === b.region) {
      return { ok: true, points: 7, reason: `Region match (${a.region})` };
    }
    if (stage >= 2) {
      return { ok: true, points: 2 };
    }
    return { ok: false, points: 0 };
  }
  return { ok: true, points: 6 };
}
function buildPeerSummary(prefs) {
  const regionLabel = prefs.locationMode === "anywhere" ? "Global" : prefs.countryCode ? prefs.countryCode : prefs.region || "Global";
  return {
    ageBracket: prefs.ageBracket,
    mood: prefs.mood,
    feeling: prefs.feeling,
    intention: prefs.intention,
    language: prefs.language,
    interests: prefs.interests.slice(0, 5),
    regionLabel
  };
}
var MatchmakingEngine = class {
  constructor() {
    this.queue = /* @__PURE__ */ new Map();
    this.sessionBlocks = /* @__PURE__ */ new Map();
  }
  enqueue(participant) {
    const existingBlocks = this.sessionBlocks.get(participant.clientToken);
    if (existingBlocks) {
      for (const tok of existingBlocks) {
        participant.blockedTokens.add(tok);
      }
    }
    this.queue.set(participant.connectionId, participant);
  }
  dequeue(connectionId) {
    return this.queue.delete(connectionId);
  }
  updateMode(connectionId, matchingMode) {
    const item = this.queue.get(connectionId);
    if (!item) return false;
    item.preferences = { ...item.preferences, matchingMode };
    return true;
  }
  recordBlock(tokenA, tokenB) {
    if (!tokenA || !tokenB || tokenA === tokenB) return;
    if (!this.sessionBlocks.has(tokenA)) this.sessionBlocks.set(tokenA, /* @__PURE__ */ new Set());
    if (!this.sessionBlocks.has(tokenB)) this.sessionBlocks.set(tokenB, /* @__PURE__ */ new Set());
    this.sessionBlocks.get(tokenA).add(tokenB);
    this.sessionBlocks.get(tokenB).add(tokenA);
  }
  getQueueSize() {
    return this.queue.size;
  }
  getQueueSnapshot(connectionId, now = Date.now()) {
    const item = this.queue.get(connectionId);
    if (!item) return null;
    const waitMs = Math.max(0, now - item.joinedAt);
    const relaxationStage = getRelaxationStage(waitMs);
    let position = 1;
    for (const other of this.queue.values()) {
      if (other.joinedAt < item.joinedAt) position++;
    }
    const notes = {
      0: "Searching for high-compatibility match...",
      1: "Expanding mood & interest compatibility...",
      2: "Relaxing regional & language filters...",
      3: "Matching with any available compatible peer..."
    };
    return {
      position,
      queueSize: this.queue.size,
      waitMs,
      relaxationStage,
      note: notes[relaxationStage]
    };
  }
  findMatches(now = Date.now()) {
    const participants = Array.from(this.queue.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    const matchedIds = /* @__PURE__ */ new Set();
    const results = [];
    for (let i = 0; i < participants.length; i++) {
      const a = participants[i];
      if (matchedIds.has(a.connectionId)) continue;
      let bestPartner = null;
      let bestScore = -1;
      let bestReasons = [];
      for (let j = i + 1; j < participants.length; j++) {
        const b = participants[j];
        if (matchedIds.has(b.connectionId)) continue;
        const evalResult = computeCompatibility(a, b, now);
        if (evalResult.compatible && evalResult.score > bestScore) {
          bestScore = evalResult.score;
          bestPartner = b;
          bestReasons = evalResult.reasons;
        }
      }
      if (bestPartner) {
        matchedIds.add(a.connectionId);
        matchedIds.add(bestPartner.connectionId);
        this.queue.delete(a.connectionId);
        this.queue.delete(bestPartner.connectionId);
        results.push({
          initiator: a,
          responder: bestPartner,
          score: bestScore,
          reasons: bestReasons
        });
      }
    }
    return results;
  }
  pruneStaleState(activeConnectionIds, maxBlockTokens = 5e3) {
    for (const connId of this.queue.keys()) {
      if (!activeConnectionIds.has(connId)) {
        this.queue.delete(connId);
      }
    }
    if (this.sessionBlocks.size > maxBlockTokens) {
      const overflow = this.sessionBlocks.size - maxBlockTokens;
      let removed = 0;
      for (const key of this.sessionBlocks.keys()) {
        this.sessionBlocks.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }
  clear() {
    this.queue.clear();
    this.sessionBlocks.clear();
  }
};

// server/presence.ts
var DEFAULT_PRESENCE_TTL_MS = 45e3;
function sanitizePresenceKey(raw, fallbackConnectionId) {
  if (typeof raw === "string") {
    const cleaned = raw.trim();
    if (/^[a-zA-Z0-9_-]{16,64}$/.test(cleaned)) {
      return cleaned;
    }
  }
  return `conn_${fallbackConnectionId}`;
}
var PresenceTracker = class {
  constructor(staleTimeoutMs = DEFAULT_PRESENCE_TTL_MS) {
    this.byConnection = /* @__PURE__ */ new Map();
    this.byPresenceKey = /* @__PURE__ */ new Map();
    this.activeCallRooms = /* @__PURE__ */ new Set();
    this.lastEmitted = null;
    this.staleTimeoutMs = staleTimeoutMs;
  }
  register(connectionId, rawPresenceKey, now = Date.now()) {
    const presenceKey = sanitizePresenceKey(rawPresenceKey, connectionId);
    const existing = this.byConnection.get(connectionId);
    if (existing) {
      if (existing.presenceKey === presenceKey) {
        existing.lastHeartbeatAt = now;
        return false;
      }
      this.removeFromKeyGroup(existing.presenceKey, connectionId);
      existing.presenceKey = presenceKey;
      existing.lastHeartbeatAt = now;
    } else {
      this.byConnection.set(connectionId, {
        connectionId,
        presenceKey,
        lastHeartbeatAt: now
      });
    }
    if (!this.byPresenceKey.has(presenceKey)) {
      this.byPresenceKey.set(presenceKey, /* @__PURE__ */ new Set());
    }
    this.byPresenceKey.get(presenceKey).add(connectionId);
    return true;
  }
  heartbeat(connectionId, now = Date.now()) {
    const rec = this.byConnection.get(connectionId);
    if (rec) {
      rec.lastHeartbeatAt = now;
    }
  }
  unregister(connectionId) {
    const rec = this.byConnection.get(connectionId);
    if (!rec) return false;
    this.byConnection.delete(connectionId);
    this.removeFromKeyGroup(rec.presenceKey, connectionId);
    return true;
  }
  setRoomCallActive(roomId, active) {
    if (!roomId) return false;
    if (active) {
      if (this.activeCallRooms.has(roomId)) return false;
      this.activeCallRooms.add(roomId);
      return true;
    }
    return this.activeCallRooms.delete(roomId);
  }
  clearRoom(roomId) {
    return this.activeCallRooms.delete(roomId);
  }
  collectStaleConnections(now = Date.now()) {
    const stale = [];
    for (const [connectionId, rec] of this.byConnection.entries()) {
      if (now - rec.lastHeartbeatAt > this.staleTimeoutMs) {
        stale.push(connectionId);
      }
    }
    return stale;
  }
  getOnlineCount() {
    return this.byPresenceKey.size;
  }
  getSocketCount() {
    return this.byConnection.size;
  }
  getActiveCallsCount() {
    return this.activeCallRooms.size;
  }
  computeStats(waitingCount, activeConversationsCount, now = Date.now()) {
    return {
      online: this.getOnlineCount(),
      waiting: Math.max(0, waitingCount),
      activeConversations: Math.max(0, activeConversationsCount),
      activeCalls: this.getActiveCallsCount(),
      updatedAt: now
    };
  }
  hasChanged(next) {
    if (!this.lastEmitted) return true;
    return this.lastEmitted.online !== next.online || this.lastEmitted.waiting !== next.waiting || this.lastEmitted.activeConversations !== next.activeConversations || this.lastEmitted.activeCalls !== next.activeCalls;
  }
  markEmitted(stats) {
    this.lastEmitted = { ...stats };
  }
  clear() {
    this.byConnection.clear();
    this.byPresenceKey.clear();
    this.activeCallRooms.clear();
    this.lastEmitted = null;
  }
  removeFromKeyGroup(presenceKey, connectionId) {
    const group = this.byPresenceKey.get(presenceKey);
    if (!group) return;
    group.delete(connectionId);
    if (group.size === 0) {
      this.byPresenceKey.delete(presenceKey);
    }
  }
};

// server/env.ts
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
var DEFAULT_STUN_URLS = [
  "stun:stun.l.google.com:19302",
  "stun:stun1.l.google.com:19302"
];
function cleanPlaceholder(value, placeholders) {
  if (!value) return void 0;
  const trimmed = value.trim();
  if (!trimmed) return void 0;
  if (placeholders.includes(trimmed)) return void 0;
  return trimmed;
}
function parseAndValidateEnv(env = process.env) {
  const warnings = [];
  const errors = [];
  const nodeEnv = (env.NODE_ENV || "development").trim();
  const isProduction = nodeEnv === "production";
  const rawPort = (env.PORT || "3000").trim();
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push("PORT must be an integer between 1 and 65535.");
  }
  let appUrl;
  const cleanedAppUrl = cleanPlaceholder(env.APP_URL, ["MY_APP_URL"]);
  if (cleanedAppUrl) {
    try {
      const parsed = new URL(cleanedAppUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors.push("APP_URL must start with http:// or https://.");
      } else {
        appUrl = parsed.origin;
      }
    } catch {
      errors.push("APP_URL must be a valid URL (for example https://your-service.onrender.com).");
    }
  }
  const allowedOrigins = [];
  const rawAllowed = (env.ALLOWED_ORIGINS || "").trim();
  if (rawAllowed.length > 0) {
    for (const part of rawAllowed.split(",")) {
      const entry = part.trim();
      if (!entry) continue;
      try {
        const parsed = new URL(entry);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          errors.push("Each entry in ALLOWED_ORIGINS must use http:// or https://.");
        } else {
          if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
            warnings.push("ALLOWED_ORIGINS entry had a path/query stripped to origin only.");
          }
          if (!allowedOrigins.includes(parsed.origin)) {
            allowedOrigins.push(parsed.origin);
          }
        }
      } catch {
        errors.push("Each entry in ALLOWED_ORIGINS must be a valid origin URL.");
      }
    }
  }
  const stunUrls = [];
  const rawStun = (env.STUN_URLS || "").trim();
  if (rawStun.length > 0) {
    for (const part of rawStun.split(",")) {
      const entry = part.trim();
      if (!entry) continue;
      if (!/^stuns?:/i.test(entry)) {
        errors.push("Each entry in STUN_URLS must start with stun: or stuns:.");
      } else {
        stunUrls.push(entry);
      }
    }
  }
  const resolvedStunUrls = stunUrls.length > 0 ? stunUrls : [...DEFAULT_STUN_URLS];
  const turnUrl = cleanPlaceholder(env.TURN_URL, []);
  let turnConfigured = false;
  let turnCredentialsComplete = false;
  if (turnUrl) {
    if (!/^turns?:/i.test(turnUrl)) {
      errors.push("TURN_URL must start with turn: or turns:.");
    } else {
      turnConfigured = true;
      const hasUser = Boolean(env.TURN_USERNAME && env.TURN_USERNAME.trim().length > 0);
      const hasCred = Boolean(env.TURN_CREDENTIAL && env.TURN_CREDENTIAL.trim().length > 0);
      turnCredentialsComplete = hasUser && hasCred;
      if (!turnCredentialsComplete) {
        warnings.push(
          "TURN_URL is set, but TURN_USERNAME and/or TURN_CREDENTIAL is missing. Most TURN relays will reject authentication."
        );
      }
    }
  }
  const redisUrlConfigured = Boolean(env.REDIS_URL && env.REDIS_URL.trim().length > 0);
  if (redisUrlConfigured) {
    warnings.push(
      "REDIS_URL is configured, but this release operates in single-instance volatile memory mode and does not connect to Redis."
    );
  }
  const rawRetention = (env.REPORT_RETENTION_HOURS || "24").trim();
  const parsedRetention = Number(rawRetention);
  let reportRetentionHours = 24;
  if (!Number.isFinite(parsedRetention) || parsedRetention < 1 || parsedRetention > 168) {
    errors.push("REPORT_RETENTION_HOURS must be a number between 1 and 168.");
  } else {
    reportRetentionHours = parsedRetention;
  }
  const rawHops = (env.TRUST_PROXY_HOPS ?? "1").trim();
  const trustProxyHops = Number(rawHops);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
    errors.push("TRUST_PROXY_HOPS must be an integer between 0 and 5.");
  }
  const cfProxyEnabled = (env.CF_PROXY_ENABLED || "").trim().toLowerCase() === "true";
  if (cfProxyEnabled && trustProxyHops < 2) {
    warnings.push(
      "CF_PROXY_ENABLED is true while TRUST_PROXY_HOPS < 2. Behind Cloudflare + Render, set TRUST_PROXY_HOPS=2."
    );
  }
  const geminiConfigured = Boolean(cleanPlaceholder(env.GEMINI_API_KEY, ["MY_GEMINI_API_KEY"]));
  if (isProduction) {
    if (!turnConfigured) {
      warnings.push(
        "TURN_URL is not configured. Running in STUN-only P2P + E2EE WebSocket fallback mode; Relay-Only IP privacy mode is unavailable."
      );
    }
    if (allowedOrigins.length === 0 && !appUrl) {
      warnings.push(
        "ALLOWED_ORIGINS and APP_URL are not set. Origin checks will match Host/X-Forwarded-Host headers only."
      );
    }
    if (env.NODE_ENV === "production" && !rawStun) {
    }
  }
  if (errors.length > 0) {
    throw new Error(`Invalid server configuration:
- ${errors.join("\n- ")}`);
  }
  return {
    nodeEnv,
    isProduction,
    port,
    appUrl,
    allowedOrigins,
    stunUrls: resolvedStunUrls,
    turnUrl,
    turnConfigured,
    turnCredentialsComplete,
    redisUrlConfigured,
    reportRetentionHours,
    trustProxyHops,
    cfProxyEnabled,
    buildTimestamp: (env.BUILD_TIMESTAMP || (/* @__PURE__ */ new Date()).toISOString()).trim(),
    geminiConfigured,
    warnings
  };
}
function normalizeIp(raw) {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  if (candidate.startsWith("::ffff:")) {
    const mapped = candidate.slice(7);
    if (net.isIP(mapped) === 4) {
      return mapped;
    }
  }
  return net.isIP(candidate) !== 0 ? candidate : null;
}
function extractTrustedClientIp(params) {
  if (params.cfProxyEnabled && params.cfConnectingIp) {
    const cfRaw = Array.isArray(params.cfConnectingIp) ? params.cfConnectingIp[0] : params.cfConnectingIp;
    const cfIp = normalizeIp(cfRaw);
    if (cfIp) return cfIp;
  }
  if (params.trustProxyHops > 0 && params.xForwardedFor) {
    const xffHeader = Array.isArray(params.xForwardedFor) ? params.xForwardedFor.join(",") : params.xForwardedFor;
    const parts = xffHeader.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) {
      const idx = Math.max(0, parts.length - params.trustProxyHops);
      const hopIp = normalizeIp(parts[idx]);
      if (hopIp) return hopIp;
    }
  }
  return normalizeIp(params.remoteAddress) || "unknown";
}
function resolveStaticDistDir(moduleDir, cwd = process.cwd()) {
  const candidates = [
    path.resolve(moduleDir, "dist"),
    path.resolve(moduleDir, "../dist"),
    path.resolve(cwd, "dist")
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return path.basename(moduleDir) === "dist-server" ? candidates[1] : candidates[0];
}

// server/signaling.ts
var MAX_SIGNAL_BYTES = 64 * 1024;
var MAX_RELAY_BYTES = 32 * 1024;
var RATE_LIMIT_WINDOW_MS = 1e4;
var RATE_LIMIT_MAX_MSGS = 80;
var ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1e3;
var HEARTBEAT_INTERVAL_MS = 2e4;
var STATS_BROADCAST_DEBOUNCE_MS = 250;
var RESUME_GRACE_MS = 3e4;
var REMATCH_WINDOW_MS = 6e4;
var SKIP_WINDOW_MS = 6e4;
var SKIP_FREE_LIMIT = 8;
function buildIceServersFromEnv(env = process.env) {
  const stunRaw = (env.STUN_URLS || "").trim();
  const parsedStun = stunRaw ? stunRaw.split(",").map((s) => s.trim()).filter((s) => /^stuns?:/i.test(s)) : [];
  const stunUrls = parsedStun.length > 0 ? parsedStun : [...DEFAULT_STUN_URLS];
  const servers = [];
  if (stunUrls.length > 0) {
    servers.push({ urls: stunUrls });
  }
  const turnUrl = (env.TURN_URL || "").trim();
  if (turnUrl && /^turns?:/i.test(turnUrl)) {
    servers.push({
      urls: turnUrl,
      username: env.TURN_USERNAME?.trim() || void 0,
      credential: env.TURN_CREDENTIAL?.trim() || void 0
    });
  }
  return servers;
}
function isOriginAllowed(originHeader, hostHeader, allowedOriginsEnv, appUrlEnv) {
  if (!originHeader) return false;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  if (allowedOriginsEnv && allowedOriginsEnv.trim().length > 0) {
    const allowed = allowedOriginsEnv.split(",").map((s) => s.trim()).filter(Boolean);
    if (allowed.includes(parsedOrigin.origin)) return true;
  }
  if (appUrlEnv && appUrlEnv.startsWith("http")) {
    try {
      const appUrl = new URL(appUrlEnv);
      if (appUrl.origin === parsedOrigin.origin) return true;
    } catch {
    }
  }
  if (hostHeader) {
    const cleanHost = hostHeader.split(",")[0].trim();
    if (parsedOrigin.host === cleanHost) return true;
    if ((cleanHost.startsWith("localhost") || cleanHost.startsWith("127.0.0.1") || cleanHost.startsWith("0.0.0.0")) && (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1")) {
      return true;
    }
  }
  return false;
}
var SignalingService = class {
  constructor(reportRetentionHours = Number(process.env.REPORT_RETENTION_HOURS || "24"), options) {
    this.matchmaking = new MatchmakingEngine();
    this.presence = new PresenceTracker();
    this.connections = /* @__PURE__ */ new Map();
    this.rooms = /* @__PURE__ */ new Map();
    this.pendingResumes = /* @__PURE__ */ new Map();
    this.pendingRematches = /* @__PURE__ */ new Map();
    this.reports = /* @__PURE__ */ new Map();
    this.ipRateLimits = /* @__PURE__ */ new Map();
    this.skipHistoryByIp = /* @__PURE__ */ new Map();
    this.processSalt = crypto.randomBytes(32);
    this.startedAt = Date.now();
    this.totalVisits = 0;
    this.totalMatches = 0;
    this.totalMessages = 0;
    this.peakOnline = 0;
    this.wss = null;
    this.matchLoopTimer = null;
    this.sweepTimer = null;
    this.heartbeatTimer = null;
    this.statsBroadcastTimer = null;
    this.resumeGraceMs = options?.resumeGraceMs ?? RESUME_GRACE_MS;
    this.rematchWindowMs = options?.rematchWindowMs ?? REMATCH_WINDOW_MS;
    const safeHours = Number.isFinite(reportRetentionHours) && reportRetentionHours > 0 ? Math.min(reportRetentionHours, 168) : 24;
    this.reportRetentionMs = safeHours * 60 * 60 * 1e3;
  }
  hashIp(rawIp) {
    return crypto.createHmac("sha256", this.processSalt).update(rawIp || "unknown").digest("hex").slice(0, 16);
  }
  attach(server) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_SIGNAL_BYTES
    });
    server.on("upgrade", (req, socket, head) => {
      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (reqUrl.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      const origin = req.headers.origin;
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      if (!isOriginAllowed(origin, host, process.env.ALLOWED_ORIGINS, process.env.APP_URL)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      const trustHopsRaw = Number(process.env.TRUST_PROXY_HOPS ?? "1");
      const trustProxyHops = Number.isInteger(trustHopsRaw) && trustHopsRaw >= 0 && trustHopsRaw <= 5 ? trustHopsRaw : 1;
      const cfProxyEnabled = (process.env.CF_PROXY_ENABLED || "").trim().toLowerCase() === "true";
      const rawIp = extractTrustedClientIp({
        cfConnectingIp: req.headers["cf-connecting-ip"],
        xForwardedFor: req.headers["x-forwarded-for"],
        remoteAddress: req.socket.remoteAddress,
        trustProxyHops,
        cfProxyEnabled
      });
      const ipHash = this.hashIp(rawIp);
      if (!this.checkRateLimit(this.ipRateLimits, ipHash, 120, 6e4)) {
        socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws, ipHash);
      });
    });
    this.matchLoopTimer = setInterval(() => this.runMatchCycle(), 1e3);
    this.sweepTimer = setInterval(() => this.sweepExpiredState(), 6e4);
    this.heartbeatTimer = setInterval(() => this.runHeartbeatSweep(), HEARTBEAT_INTERVAL_MS);
    return this.wss;
  }
  stop() {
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
            conn.ws.close(1001, "Server shutting down");
          } else {
            conn.ws.terminate();
          }
        } catch {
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
  getGlobalStats(now = Date.now()) {
    const stats = this.presence.computeStats(
      this.matchmaking.getQueueSize(),
      this.rooms.size,
      now
    );
    if (stats.online > this.peakOnline) {
      this.peakOnline = stats.online;
    }
    return stats;
  }
  getAggregateCounters(now = Date.now()) {
    const stats = this.getGlobalStats(now);
    if (stats.online > this.peakOnline) {
      this.peakOnline = stats.online;
    }
    return {
      totalVisits: this.totalVisits,
      totalMatches: this.totalMatches,
      totalMessages: this.totalMessages,
      peakOnline: this.peakOnline,
      uptimeSec: Math.round((now - this.startedAt) / 1e3)
    };
  }
  getOperationalHealth() {
    const turnUrl = (process.env.TURN_URL || "").trim();
    const turnConfigured = Boolean(turnUrl && /^turns?:/i.test(turnUrl));
    const redisConfigured = Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
    return {
      websocket: this.wss ? "ok" : "stopped",
      matchmaking: "ok",
      turn: turnConfigured ? "configured" : "unconfigured",
      redis: redisConfigured ? "configured_unused_single_instance" : "disabled_single_instance",
      aggregates: this.getGlobalStats(),
      counters: this.getAggregateCounters()
    };
  }
  scheduleStatsBroadcast(force = false) {
    if (this.statsBroadcastTimer) return;
    this.statsBroadcastTimer = setTimeout(() => {
      this.statsBroadcastTimer = null;
      const stats = this.getGlobalStats();
      if (!force && !this.presence.hasChanged(stats)) return;
      this.presence.markEmitted(stats);
      const frame = JSON.stringify({ type: "presence:stats", stats });
      for (const conn of this.connections.values()) {
        if (conn.ws.readyState === WebSocket.OPEN) {
          conn.ws.send(frame);
        }
      }
    }, STATS_BROADCAST_DEBOUNCE_MS);
  }
  runHeartbeatSweep() {
    const now = Date.now();
    for (const conn of Array.from(this.connections.values())) {
      if (!conn.isAlive) {
        conn.ws.terminate();
        this.cleanupConnection(conn.id, "peer_disconnected");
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
      this.cleanupConnection(staleId, "timeout");
    }
  }
  checkRateLimit(bucketMap, key, maxCount, windowMs) {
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
  handleConnection(ws, ipHash) {
    const connectionId = crypto.randomUUID();
    const ctx = {
      id: connectionId,
      ws,
      clientToken: "",
      roomId: null,
      ipHash,
      msgTimestamps: [],
      lastSeenSeq: -1,
      isAlive: true
    };
    this.connections.set(connectionId, ctx);
    this.presence.register(connectionId);
    this.totalVisits += 1;
    const initialStats = this.getGlobalStats();
    this.send(ws, {
      type: "hello",
      connectionId,
      iceServers: buildIceServersFromEnv(),
      serverTime: Date.now(),
      stats: initialStats
    });
    this.scheduleStatsBroadcast();
    ws.on("pong", () => {
      ctx.isAlive = true;
      this.presence.heartbeat(connectionId);
    });
    ws.on("message", (rawData) => {
      const text = typeof rawData === "string" ? rawData : rawData.toString("utf8");
      if (Buffer.byteLength(text, "utf8") > MAX_SIGNAL_BYTES) {
        this.send(ws, { type: "error", code: "PAYLOAD_TOO_LARGE", message: "Signaling payload too large." });
        return;
      }
      const now = Date.now();
      ctx.msgTimestamps = ctx.msgTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (ctx.msgTimestamps.length >= RATE_LIMIT_MAX_MSGS) {
        this.send(ws, { type: "error", code: "RATE_LIMITED", message: "Too many signaling messages." });
        return;
      }
      ctx.msgTimestamps.push(now);
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        this.send(ws, { type: "error", code: "INVALID_JSON", message: "Invalid signaling message." });
        return;
      }
      this.handleClientMessage(ctx, msg);
    });
    ws.on("close", () => {
      this.cleanupConnection(connectionId, "peer_disconnected");
    });
    ws.on("error", () => {
      this.cleanupConnection(connectionId, "peer_disconnected");
    });
  }
  handleClientMessage(ctx, msg) {
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;
    ctx.isAlive = true;
    this.presence.heartbeat(ctx.id);
    switch (msg.type) {
      case "ping": {
        this.send(ctx.ws, { type: "pong", ts: typeof msg.ts === "number" ? msg.ts : Date.now() });
        break;
      }
      case "presence:register": {
        this.presence.register(ctx.id, msg.presenceKey);
        this.send(ctx.ws, { type: "presence:stats", stats: this.getGlobalStats() });
        this.scheduleStatsBroadcast();
        break;
      }
      case "session:call_state": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) return;
        const changed = this.presence.setRoomCallActive(msg.roomId, Boolean(msg.active));
        if (changed) {
          this.scheduleStatsBroadcast();
        }
        break;
      }
      case "queue:join": {
        if (ctx.roomId) {
          this.terminateRoom(ctx.roomId, ctx.id, "peer_left");
        }
        const skipCheck = this.checkSkipCooldown(ctx.ipHash);
        if (!skipCheck.allowed) {
          this.send(ctx.ws, {
            type: "error",
            code: "SKIP_RATE_LIMITED",
            message: `Too many rapid match skips. Please wait ${skipCheck.cooldownSec}s.`,
            cooldownSec: skipCheck.cooldownSec
          });
          return;
        }
        const prefs = sanitizePreferences(msg.preferences);
        if (!prefs) {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_PREFERENCES",
            message: "Valid 18+ confirmation and preferences are required."
          });
          return;
        }
        const clientToken = typeof msg.clientToken === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.clientToken) ? msg.clientToken : crypto.randomUUID();
        ctx.clientToken = clientToken;
        const blocked = new Set(
          Array.isArray(msg.blockedTokens) ? msg.blockedTokens.filter((t) => typeof t === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(t)).slice(0, 100) : []
        );
        this.matchmaking.enqueue({
          connectionId: ctx.id,
          clientToken,
          preferences: prefs,
          blockedTokens: blocked,
          joinedAt: Date.now()
        });
        this.runMatchCycle();
        const status = this.matchmaking.getQueueSnapshot(ctx.id);
        if (status) {
          this.send(ctx.ws, { type: "queue:status", ...status });
        }
        this.scheduleStatsBroadcast();
        break;
      }
      case "queue:cancel": {
        if (this.matchmaking.dequeue(ctx.id)) {
          this.scheduleStatsBroadcast();
        }
        break;
      }
      case "queue:mode": {
        if (typeof msg.matchingMode === "string") {
          this.matchmaking.updateMode(ctx.id, msg.matchingMode);
          const status = this.matchmaking.getQueueSnapshot(ctx.id);
          if (status) {
            this.send(ctx.ws, { type: "queue:status", ...status });
          }
        }
        break;
      }
      case "session:counter_msg": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) return;
        if (this.checkRateLimit(this.ipRateLimits, `msgcnt:${ctx.id}`, 40, 1e4)) {
          this.totalMessages += 1;
        }
        break;
      }
      case "session:resume": {
        this.handleSessionResume(ctx, msg.roomId, msg.resumeToken);
        break;
      }
      case "session:rematch_request": {
        this.handleRematchRequest(ctx, msg.rematchId, msg.rematchToken);
        break;
      }
      case "signal:ecdh": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: "error",
            code: "UNAUTHORIZED_ROOM",
            message: "Not authorized for this signaling room."
          });
          return;
        }
        const jwk = msg.publicKeyJwk;
        if (!jwk || typeof jwk !== "object" || jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_ECDH_KEY",
            message: "Invalid ECDH P-256 public key payload."
          });
          return;
        }
        this.send(peer.ws, msg);
        break;
      }
      case "signal:offer":
      case "signal:answer":
      case "signal:ice": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: "error",
            code: "UNAUTHORIZED_ROOM",
            message: "Not authorized for this signaling room."
          });
          return;
        }
        this.send(peer.ws, msg);
        break;
      }
      case "signal:relay_envelope": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: "error",
            code: "UNAUTHORIZED_ROOM",
            message: "Not authorized for this signaling room."
          });
          return;
        }
        const validChannel = msg.channel === "text" || msg.channel === "media" || msg.channel === "game";
        if (!validChannel || typeof msg.ciphertext !== "string" || typeof msg.iv !== "string" || msg.iv.length < 8 || msg.iv.length > 64 || msg.ciphertext.length < 16 || msg.ciphertext.length > MAX_RELAY_BYTES) {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_RELAY_ENVELOPE",
            message: "Relay envelope invalid or oversized."
          });
          return;
        }
        if (typeof msg.seq !== "number" || !Number.isInteger(msg.seq) || msg.seq < 1) {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_RELAY_SEQ",
            message: "Relay envelope sequence number is required."
          });
          return;
        }
        if (msg.seq <= ctx.lastSeenSeq) {
          this.send(ctx.ws, {
            type: "error",
            code: "REPLAY_DETECTED",
            message: "Out-of-order or replayed envelope rejected."
          });
          return;
        }
        ctx.lastSeenSeq = msg.seq;
        if (msg.channel === "text") {
          this.totalMessages += 1;
        }
        this.send(peer.ws, msg);
        break;
      }
      case "session:block": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (peer && ctx.clientToken && peer.clientToken) {
          this.matchmaking.recordBlock(ctx.clientToken, peer.clientToken);
        }
        if (ctx.roomId) {
          this.terminateRoom(ctx.roomId, ctx.id, "blocked");
        }
        break;
      }
      case "session:leave": {
        if (!ctx.roomId || ctx.roomId !== msg.roomId) return;
        const reason = msg.reason === "panic" ? "panic" : msg.reason === "block" ? "blocked" : "peer_left";
        if (reason === "blocked") {
          const peer = this.getVerifiedPeer(ctx, msg.roomId);
          if (peer && ctx.clientToken && peer.clientToken) {
            this.matchmaking.recordBlock(ctx.clientToken, peer.clientToken);
          }
        }
        const allowRematch = msg.reason === "leave" || msg.reason === "next";
        this.terminateRoom(ctx.roomId, ctx.id, reason, allowRematch);
        break;
      }
    }
  }
  getVerifiedPeer(ctx, roomId) {
    if (!roomId || ctx.roomId !== roomId) return null;
    const room = this.rooms.get(roomId);
    if (!room) return null;
    if (!room.participants.includes(ctx.id)) return null;
    room.lastActivityAt = Date.now();
    const peerId = room.participants[0] === ctx.id ? room.participants[1] : room.participants[0];
    return this.connections.get(peerId) || null;
  }
  runMatchCycle() {
    const now = Date.now();
    const matches = this.matchmaking.findMatches(now);
    for (const m of matches) {
      const connA = this.connections.get(m.initiator.connectionId);
      const connB = this.connections.get(m.responder.connectionId);
      if (!connA || !connB) continue;
      const roomId = crypto.randomUUID();
      const resumeTokenA = crypto.randomBytes(16).toString("hex");
      const resumeTokenB = crypto.randomBytes(16).toString("hex");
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
        lastActivityAt: now
      });
      this.totalMatches += 1;
      this.send(connA.ws, {
        type: "match:found",
        roomId,
        role: "initiator",
        peerSummary: buildPeerSummary(m.responder.preferences),
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.responder.clientToken,
        resumeToken: resumeTokenA
      });
      this.send(connB.ws, {
        type: "match:found",
        roomId,
        role: "responder",
        peerSummary: buildPeerSummary(m.initiator.preferences),
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.initiator.clientToken,
        resumeToken: resumeTokenB
      });
    }
    if (matches.length > 0) {
      this.scheduleStatsBroadcast();
    }
    for (const conn of this.connections.values()) {
      if (!conn.roomId) {
        const status = this.matchmaking.getQueueSnapshot(conn.id, now);
        if (status) {
          this.send(conn.ws, { type: "queue:status", ...status });
        }
      }
    }
  }
  checkSkipCooldown(ipHash, now = Date.now()) {
    let record = this.skipHistoryByIp.get(ipHash);
    if (!record) {
      record = { timestamps: [], cooldownUntil: 0, strikes: 0 };
      this.skipHistoryByIp.set(ipHash, record);
    }
    if (now < record.cooldownUntil) {
      return { allowed: false, cooldownSec: Math.ceil((record.cooldownUntil - now) / 1e3) };
    }
    record.timestamps = record.timestamps.filter((t) => now - t < SKIP_WINDOW_MS);
    if (record.timestamps.length >= SKIP_FREE_LIMIT) {
      record.strikes += 1;
      const cooldownSec = Math.min(30, 5 * Math.pow(2, record.strikes - 1));
      record.cooldownUntil = now + cooldownSec * 1e3;
      return { allowed: false, cooldownSec };
    }
    record.timestamps.push(now);
    return { allowed: true, cooldownSec: 0 };
  }
  handleSessionResume(ctx, roomId, resumeToken) {
    const pending = this.pendingResumes.get(roomId);
    if (!pending || Date.now() >= pending.expiresAt || pending.droppedResumeToken !== resumeToken) {
      this.send(ctx.ws, {
        type: "error",
        code: "RESUME_EXPIRED",
        message: "Previous session expired and could not be resumed."
      });
      return;
    }
    const stayingConn = this.connections.get(pending.stayingConnId);
    clearTimeout(pending.timer);
    this.pendingResumes.delete(roomId);
    if (!stayingConn) {
      this.send(ctx.ws, {
        type: "error",
        code: "RESUME_PEER_GONE",
        message: "The other person already left."
      });
      return;
    }
    const participants = ["", ""];
    const resumeTokens = ["", ""];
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
      lastActivityAt: Date.now()
    });
    this.send(ctx.ws, { type: "session:resumed", roomId });
    this.send(stayingConn.ws, { type: "session:peer_resumed", roomId });
    this.scheduleStatsBroadcast();
  }
  handleRematchRequest(ctx, rematchId, rematchToken) {
    const entry = this.pendingRematches.get(rematchId);
    if (!entry || Date.now() >= entry.expiresAt) {
      this.pendingRematches.delete(rematchId);
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "expired" });
      return;
    }
    const peerIdx = entry.peers.findIndex((p) => p.token === rematchToken);
    if (peerIdx === -1) {
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "expired" });
      return;
    }
    const requester = entry.peers[peerIdx];
    const other = entry.peers[peerIdx === 0 ? 1 : 0];
    requester.requested = true;
    requester.connId = ctx.id;
    if (!other.requested) {
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "waiting" });
      const otherConn = this.connections.get(other.connId);
      if (otherConn) {
        this.send(otherConn.ws, { type: "session:rematch_status", rematchId, status: "peer_requested" });
      }
      return;
    }
    this.pendingRematches.delete(rematchId);
    const connA = this.connections.get(entry.peers[0].connId);
    const connB = this.connections.get(entry.peers[1].connId);
    if (!connA || !connB) {
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "expired" });
      return;
    }
    const roomId = crypto.randomUUID();
    const resumeTokenA = crypto.randomBytes(16).toString("hex");
    const resumeTokenB = crypto.randomBytes(16).toString("hex");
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
      lastActivityAt: Date.now()
    });
    this.totalMatches += 1;
    this.send(connA.ws, {
      type: "match:found",
      roomId,
      role: "initiator",
      peerSummary: buildPeerSummary(entry.peers[1].preferences),
      compatibilityScore: 100,
      compatibilityReasons: ["Mutual rematch"],
      peerAnonToken: entry.peers[1].clientToken,
      resumeToken: resumeTokenA
    });
    this.send(connB.ws, {
      type: "match:found",
      roomId,
      role: "responder",
      peerSummary: buildPeerSummary(entry.peers[0].preferences),
      compatibilityScore: 100,
      compatibilityReasons: ["Mutual rematch"],
      peerAnonToken: entry.peers[0].clientToken,
      resumeToken: resumeTokenB
    });
    this.scheduleStatsBroadcast();
  }
  terminateRoom(roomId, actingConnId, reason, allowRematch = false) {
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
          this.send(stayingConn.ws, { type: "session:ended", roomId, reason });
        }
      }
      return;
    }
    this.rooms.delete(roomId);
    this.presence.clearRoom(roomId);
    let rematchId;
    let rematchTokens;
    let rematchExpiresAt;
    if (allowRematch && reason === "peer_left" && room.preferences[0] && room.preferences[1]) {
      rematchId = crypto.randomUUID();
      rematchTokens = [
        crypto.randomBytes(16).toString("hex"),
        crypto.randomBytes(16).toString("hex")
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
            requested: false
          },
          {
            connId: room.participants[1],
            clientToken: room.clientTokens[1],
            token: rematchTokens[1],
            preferences: room.preferences[1],
            requested: false
          }
        ]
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
          type: "session:ended",
          roomId,
          reason,
          ...rematchId && rematchTokens && rematchExpiresAt ? {
            rematchId,
            rematchToken: rematchTokens[i],
            rematchExpiresAt
          } : {}
        });
      } else if (rematchId && rematchTokens && rematchExpiresAt) {
        this.send(conn.ws, {
          type: "session:ended",
          roomId,
          reason,
          rematchId,
          rematchToken: rematchTokens[i],
          rematchExpiresAt
        });
      }
    }
    this.scheduleStatsBroadcast();
  }
  cleanupConnection(connectionId, reason) {
    this.matchmaking.dequeue(connectionId);
    const conn = this.connections.get(connectionId);
    if (conn?.roomId) {
      const room = this.rooms.get(conn.roomId);
      if (room && (reason === "peer_disconnected" || reason === "timeout")) {
        const droppedIdx = room.participants[0] === connectionId ? 0 : 1;
        const stayingIdx = droppedIdx === 0 ? 1 : 0;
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
                type: "session:ended",
                roomId: heldRoomId,
                reason: "peer_disconnected"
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
            timer
          });
          this.send(stayingConn.ws, {
            type: "session:peer_reconnecting",
            roomId: heldRoomId,
            graceSec: Math.round(this.resumeGraceMs / 1e3)
          });
        }
      } else {
        this.terminateRoom(conn.roomId, connectionId, reason);
      }
    }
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
  submitAbuseReport(input) {
    const ipHash = this.hashIp(input.ipRaw || "unknown");
    if (!this.checkRateLimit(this.ipRateLimits, `report:${ipHash}`, 10, 60 * 60 * 1e3)) {
      return { ok: false, error: "Too many reports submitted recently." };
    }
    const reason = (input.reason || "").trim().slice(0, 80);
    if (!reason) {
      return { ok: false, error: "Report reason is required." };
    }
    const details = (input.details || "").trim().slice(0, 1e3);
    const evidence = Array.isArray(input.selectedEvidence) ? input.selectedEvidence.slice(0, 10).map((item) => ({
      sender: item.sender === "peer" ? "peer" : "self",
      text: String(item.text || "").slice(0, 500),
      createdAt: Number(item.createdAt) || Date.now()
    })) : [];
    const now = Date.now();
    const reportId = `RPT-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const expiresAt = now + this.reportRetentionMs;
    this.reports.set(reportId, {
      reportId,
      createdAt: now,
      expiresAt,
      reason,
      details,
      selectedEvidence: evidence,
      roomRefHash: input.roomId ? this.hashIp(input.roomId) : "none"
    });
    return { ok: true, reportId, expiresAt };
  }
  getReportCountForTests() {
    return this.reports.size;
  }
  sweepExpiredState() {
    const now = Date.now();
    for (const [id, rpt] of this.reports.entries()) {
      if (now >= rpt.expiresAt) {
        this.reports.delete(id);
      }
    }
    for (const [roomId, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.terminateRoom(roomId, "", "timeout");
      }
    }
    for (const [key, timestamps] of this.ipRateLimits.entries()) {
      const windowMs = key.startsWith("report:") ? 60 * 60 * 1e3 : 6e4;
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
    for (const [ipHash, rec] of this.skipHistoryByIp.entries()) {
      rec.timestamps = rec.timestamps.filter((t) => now - t < SKIP_WINDOW_MS);
      if (rec.timestamps.length === 0 && now >= rec.cooldownUntil) {
        this.skipHistoryByIp.delete(ipHash);
      }
    }
    this.matchmaking.pruneStaleState(new Set(this.connections.keys()));
  }
  send(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
};

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var APP_VERSION = process.env.npm_package_version || "1.0.0";
var ALLOWED_TRANSLATION_TARGETS = /* @__PURE__ */ new Set(["English", "\u09AC\u09BE\u0982\u09B2\u09BE", "Banglish", "Hindi", "Arabic"]);
async function createAppServer() {
  const config = parseAndValidateEnv(process.env);
  for (const warning of config.warnings) {
    console.warn(`[STRANGER//LINK] ${warning}`);
  }
  const app = express();
  const startedAt = Date.now();
  app.set("trust proxy", config.trustProxyHops);
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));
  const signaling = new SignalingService(config.reportRetentionHours);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Permissions-Policy",
      "camera=(self), microphone=(self), geolocation=(), interest-cohort=()"
    );
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' blob: data:",
      "media-src 'self' blob: mediastream:",
      "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com",
      "worker-src 'self' blob:",
      "manifest-src 'self'"
    ].join("; ");
    res.setHeader(
      "Content-Security-Policy",
      config.isProduction ? csp.replace(" 'unsafe-eval'", "") : csp
    );
    const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
    if (config.isProduction && isHttps) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    if (req.method !== "GET" && req.method !== "HEAD") {
      const origin = req.headers.origin;
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const hasClientHeader = req.headers["x-strangerlink-client"] === "1";
      if (!hasClientHeader || origin && !isOriginAllowed(origin, host, process.env.ALLOWED_ORIGINS, process.env.APP_URL)) {
        res.status(403).json({ error: "Origin or CSRF verification failed." });
        return;
      }
    }
    next();
  });
  app.get("/api/health", (_req, res) => {
    const ops = signaling.getOperationalHealth();
    res.json({
      ok: ops.websocket === "ok",
      status: ops.websocket === "ok" ? "healthy" : "degraded",
      mode: "single-instance-ephemeral",
      version: APP_VERSION,
      buildTimestamp: config.buildTimestamp,
      uptimeSec: Math.round((Date.now() - startedAt) / 1e3),
      queueActive: true,
      services: {
        websocket: ops.websocket,
        matchmaking: ops.matchmaking,
        turn: ops.turn,
        redis: ops.redis
      },
      aggregates: {
        online: ops.aggregates.online,
        waiting: ops.aggregates.waiting,
        activeConversations: ops.aggregates.activeConversations,
        activeCalls: ops.aggregates.activeCalls
      },
      counters: {
        totalVisits: ops.counters.totalVisits,
        totalMatches: ops.counters.totalMatches,
        totalMessages: ops.counters.totalMessages,
        peakOnline: ops.counters.peakOnline,
        uptimeSec: Math.round((Date.now() - startedAt) / 1e3)
      },
      countersResetOnRestart: true
    });
  });
  app.get("/api/stats", (_req, res) => {
    res.json(signaling.getGlobalStats());
  });
  app.post("/api/report", (req, res) => {
    const rawIp = extractTrustedClientIp({
      cfConnectingIp: req.headers["cf-connecting-ip"],
      xForwardedFor: req.headers["x-forwarded-for"],
      remoteAddress: req.socket.remoteAddress,
      trustProxyHops: config.trustProxyHops,
      cfProxyEnabled: config.cfProxyEnabled
    });
    const result = signaling.submitAbuseReport({
      reason: req.body?.reason,
      details: req.body?.details,
      roomId: req.body?.roomId,
      selectedEvidence: req.body?.selectedEvidence,
      ipRaw: rawIp
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({
      reportId: result.reportId,
      expiresAt: result.expiresAt,
      retentionPolicy: "Report evidence is isolated from ordinary chat memory and automatically purged after the disclosed retention window."
    });
  });
  app.post("/api/translate", async (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 600) : "";
    const requestedLang = typeof req.body?.targetLang === "string" ? req.body.targetLang.trim() : "English";
    const targetLang = ALLOWED_TRANSLATION_TARGETS.has(requestedLang) ? requestedLang : "English";
    const userConsented = req.body?.explicitConsent === true;
    if (!userConsented) {
      res.status(400).json({ error: "Explicit user consent is required before external translation." });
      return;
    }
    if (!text) {
      res.status(400).json({ error: "Text is required." });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      res.status(503).json({
        error: "Cloud translation API key is not configured. Use on-device phrase translation instead."
      });
      return;
    }
    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Translate the following short chat message into ${targetLang}. If it is Banglish (Bengali written in Latin script), interpret and translate naturally. Output only the translated text with no extra commentary.

Message: ${text}`
      });
      res.json({ translated: (response.text || "").trim() });
    } catch {
      res.status(502).json({ error: "Translation service unavailable. Use local phrase helper." });
    }
  });
  const server = http.createServer(app);
  signaling.attach(server);
  if (!config.isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveStaticDistDir(__dirname);
    const assetsDir = path2.join(distDir, "assets");
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path2.basename(filePath);
          if (filePath.endsWith(".html") || base === "sw.js" || base === "registerSW.js" || base === "manifest.webmanifest") {
            res.setHeader("Cache-Control", "no-store");
          } else if (filePath.startsWith(assetsDir)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          } else {
            res.setHeader("Cache-Control", "public, max-age=86400");
          }
        }
      })
    );
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  return { app, server, signaling, config };
}
var isMain = process.argv[1] && path2.resolve(process.argv[1]) === path2.resolve(__filename);
if (isMain) {
  createAppServer().then(({ server, signaling, config }) => {
    const httpServer = server.listen(config.port, "0.0.0.0", () => {
      console.log(
        `STRANGER//LINK v${APP_VERSION} (${config.nodeEnv}) listening on http://0.0.0.0:${config.port}`
      );
    });
    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`STRANGER//LINK received ${signal}, closing ephemeral sessions cleanly...`);
      signaling.stop();
      if (typeof httpServer.closeIdleConnections === "function") {
        httpServer.closeIdleConnections();
      }
      httpServer.close(() => {
        process.exit(0);
      });
      setTimeout(() => {
        if (typeof httpServer.closeAllConnections === "function") {
          httpServer.closeAllConnections();
        }
        process.exit(0);
      }, 5e3).unref();
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  }).catch((err) => {
    const message = err instanceof Error ? err.message : "Fatal startup error.";
    console.error(`[STRANGER//LINK] Startup aborted:
${message}`);
    process.exit(1);
  });
}
export {
  createAppServer
};
