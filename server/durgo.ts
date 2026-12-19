import crypto from 'node:crypto';

export const MIN_ADMIN_TOKEN_LENGTH = 32;
export const ADMIN_LOCKOUT_THRESHOLD = 5;
export const ADMIN_LOCKOUT_MS = 15 * 60 * 1000;
export const ADMIN_CANARY_LOCKOUT_MS = 60 * 60 * 1000;
export const ADMIN_SESSION_TTL_MS = 15 * 60 * 1000;
export const ADMIN_COOKIE_NAME = 'sl_adm_sid';
export const FEED_CURSOR_TTL_MS = 5 * 60 * 1000;
export const FEED_MAX_PAGE_SIZE = 25;
export const POW_CHALLENGE_TTL_MS = 2 * 60 * 1000;
export const POW_DEFAULT_DIFFICULTY = 3; // 3 leading hex zeros (~4k SHA-256 hashes, ~10ms in browser)
export const MAX_TARPIT_DELAY_MS = 2_500;
export const MIN_AUTH_FAIL_FLOOR_MS = 75;

const WEAK_TOKEN_PATTERNS = [
  /^(.)\1+$/,
  /password/i,
  /changeme/i,
  /strangerlink/i,
  /admin123/i,
  /123456789/,
  /qwerty/i,
  /secret/i,
  /test[-_]?token/i,
  /example/i,
];

export interface SecurityCounters {
  authFailures: number;
  honeypotHits: number;
  throttledSessions: number;
  blockedPayloads: number;
  canaryTriggers: number;
  scrapePatterns: number;
  wsRateLimited: number;
}

export interface AdminSessionRecord {
  id: string;
  ipHash: string;
  createdAt: number;
  expiresAt: number;
}

export interface PowChallenge {
  id: string;
  nonce: string;
  difficulty: number;
  expiresAt: number;
  scope: 'post' | 'report';
}

export interface FieldSchema {
  type: 'string' | 'boolean' | 'number' | 'array';
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  enumValues?: readonly string[];
  pattern?: RegExp;
  allowEmpty?: boolean;
  maxItems?: number;
  itemType?: 'string' | 'object';
}

export type StrictObjectSchema = Record<string, FieldSchema>;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Validates ADMIN_TOKEN strength:
 * - Minimum 32 characters
 * - Rejects common weak strings / repeated characters
 * - Requires at least 2 character classes or 12+ unique characters (high entropy)
 */
export function validateAdminTokenStrength(
  token: string | undefined,
): { ok: boolean; reason?: string } {
  const clean = (token || '').trim();
  if (!clean) {
    return { ok: false, reason: 'ADMIN_TOKEN is missing.' };
  }
  if (clean.length < MIN_ADMIN_TOKEN_LENGTH) {
    return {
      ok: false,
      reason: `ADMIN_TOKEN must be at least ${MIN_ADMIN_TOKEN_LENGTH} characters long.`,
    };
  }
  for (const pat of WEAK_TOKEN_PATTERNS) {
    if (pat.test(clean)) {
      return { ok: false, reason: 'ADMIN_TOKEN matches a weak or predictable pattern.' };
    }
  }
  const uniqueChars = new Set(clean).size;
  if (uniqueChars < 12) {
    return {
      ok: false,
      reason: 'ADMIN_TOKEN has insufficient entropy (use a random 32+ character secret).',
    };
  }
  return { ok: true };
}

/**
 * Constant-time string comparison using SHA-256 digests so even differing input
 * lengths do not leak length information via timing.
 */
export function safeEqualConstantTime(supplied: string, expected: string): boolean {
  const digestA = crypto.createHash('sha256').update(supplied, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Recursively rejects prototype-pollution keys and Mongo/NoSQL operator keys ($gt, $ne, etc.).
 */
export function hasDangerousObjectKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousObjectKeys(item, depth + 1));
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key) || key.startsWith('$')) {
      return true;
    }
    const nested = (value as Record<string, unknown>)[key];
    if (hasDangerousObjectKeys(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Strict object schema validator:
 * - Rejects non-objects, arrays, prototype-pollution keys, and unknown fields
 * - Checks exact types, lengths, enums, and patterns
 */
export function validateStrictObject(
  body: unknown,
  schema: StrictObjectSchema,
): { ok: boolean; error?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Invalid request payload.' };
  }
  if (hasDangerousObjectKeys(body)) {
    return { ok: false, error: 'Forbidden keys detected.' };
  }
  const record = body as Record<string, unknown>;
  const allowedKeys = new Set(Object.keys(schema));
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      return { ok: false, error: 'Unexpected field in request payload.' };
    }
  }
  for (const [key, rule] of Object.entries(schema)) {
    const val = record[key];
    if (val === undefined || val === null) {
      if (rule.required) {
        return { ok: false, error: 'Missing required field.' };
      }
      continue;
    }
    if (rule.type === 'string') {
      if (typeof val !== 'string') return { ok: false, error: 'Invalid field type.' };
      if (!rule.allowEmpty && rule.required && val.trim().length === 0) {
        return { ok: false, error: 'Required field cannot be empty.' };
      }
      if (rule.minLength !== undefined && val.length < rule.minLength) {
        return { ok: false, error: 'Field length below minimum.' };
      }
      if (rule.maxLength !== undefined && val.length > rule.maxLength) {
        return { ok: false, error: 'Field exceeds maximum length.' };
      }
      if (rule.enumValues && !rule.enumValues.includes(val)) {
        return { ok: false, error: 'Invalid field value.' };
      }
      if (rule.pattern && !rule.pattern.test(val)) {
        return { ok: false, error: 'Field format invalid.' };
      }
    } else if (rule.type === 'boolean') {
      if (typeof val !== 'boolean') return { ok: false, error: 'Invalid field type.' };
    } else if (rule.type === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { ok: false, error: 'Invalid field type.' };
      }
    } else if (rule.type === 'array') {
      if (!Array.isArray(val)) return { ok: false, error: 'Invalid field type.' };
      if (rule.maxItems !== undefined && val.length > rule.maxItems) {
        return { ok: false, error: 'List exceeds maximum allowed size.' };
      }
      if (rule.itemType === 'string' && val.some((x) => typeof x !== 'string')) {
        return { ok: false, error: 'Invalid list item type.' };
      }
      if (
        rule.itemType === 'object' &&
        val.some((x) => !x || typeof x !== 'object' || Array.isArray(x))
      ) {
        return { ok: false, error: 'Invalid list item type.' };
      }
    }
  }
  return { ok: true };
}

const ATTACK_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'xss_script', regex: /<\s*script\b|javascript\s*:|vbscript\s*:|on(?:error|load|click|mouseover)\s*=/i },
  { name: 'sqli', regex: /(?:\bunion\s+(?:all\s+)?select\b|\bdrop\s+table\b|\bdelete\s+from\b|\binsert\s+into\b|'\s*or\s+'?1'?\s*=\s*'?1|--\s*$|;\s*select\b)/i },
  { name: 'path_traversal', regex: /(?:\.\.[/\\]|%2e%2e[%2f%5c]|\/etc\/passwd|\\windows\\system32)/i },
  { name: 'cmd_injection', regex: /(?:;\s*(?:cat|ls|id|whoami|curl|wget|nc|bash|sh)\b|\$\([^)]+\)|`[^`]{1,80}`)/i },
  { name: 'null_byte', regex: /\x00|%00/i },
];

/**
 * Checks raw strings/paths/queries for classic injection and probing signatures.
 * Never logs or echoes attacker input.
 */
export function detectAttackPayload(input: string): string | null {
  if (!input) return null;
  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    // keep raw string if malformed percent-encoding (itself suspicious)
  }
  for (const pat of ATTACK_PATTERNS) {
    if (pat.regex.test(input) || pat.regex.test(decoded)) {
      return pat.name;
    }
  }
  return null;
}

export function buildHoneypotHtml(): string {
  return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="robots" content="noindex,nofollow" />
<title>এখানে কিছু নেই</title>
</head>
<body style="background:#0b0e1a;color:#e8ecfa;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center;padding:24px;">
<main>
<h1 style="font-size:28px;margin-bottom:10px;color:#7c8cff;">ধরা পড়েছো 👀</h1>
<p style="font-size:16px;color:#8e99b5;max-width:380px;line-height:1.6;">এখানে কিছু নেই। কোনো গোপন দরজা, কোনো ডেটাবেস, কোনো পাসওয়ার্ড — কিছুই না। ভালো থেকো।</p>
</main>
</body>
</html>`;
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return part.slice(idx + 1).trim() || null;
    }
  }
  return null;
}

/**
 * DURGO ("দুর্গ") — Centralized in-memory security engine.
 * Stores zero raw IPs, zero user content, zero attacker PII — aggregate counters only.
 */
export class DurgoGuard {
  private currentSalt: Buffer;
  private previousSalt: Buffer | null = null;
  private saltRotatedAt: number;
  private readonly saltRotateMs = 24 * 60 * 60 * 1000;

  // Ephemeral canary secrets planted ONLY in decoy responses
  readonly canaryToken: string;
  readonly canaryEnvSecret: string;

  // Admin brute-force lockouts per ipHash
  private adminFailures = new Map<
    string,
    { count: number; lockedUntil: number; lastAttemptAt: number }
  >();
  private adminSessions = new Map<string, AdminSessionRecord>();

  // Honeypot repeat prober counts per ipHash
  private honeypotAttempts = new Map<string, { count: number; lastAt: number }>();

  // Progressive rate-limit & bot-timing buckets per key
  private rateBuckets = new Map<string, number[]>();
  private botLastReqAt = new Map<string, number>();
  private botScoreByIp = new Map<string, { score: number; updatedAt: number }>();
  private pageHitsByIp = new Map<string, number[]>();

  // Proof-of-Work challenges
  private powChallenges = new Map<string, PowChallenge>();

  // Aggregate-only security counters (reset on server restart)
  private counters: SecurityCounters = {
    authFailures: 0,
    honeypotHits: 0,
    throttledSessions: 0,
    blockedPayloads: 0,
    canaryTriggers: 0,
    scrapePatterns: 0,
    wsRateLimited: 0,
  };

  constructor(initialSalt?: Buffer, now = Date.now()) {
    this.currentSalt = initialSalt ?? crypto.randomBytes(32);
    this.saltRotatedAt = now;
    this.canaryToken = `sl_canary_${crypto.randomBytes(16).toString('hex')}`;
    this.canaryEnvSecret = `sk_decoy_${crypto.randomBytes(16).toString('hex')}`;
  }

  private maybeRotateSalt(now: number): void {
    if (now - this.saltRotatedAt >= this.saltRotateMs) {
      this.previousSalt = this.currentSalt;
      this.currentSalt = crypto.randomBytes(32);
      this.saltRotatedAt = now;
    }
  }

  /**
   * Produces a salted, rotating HMAC-SHA256 IP hash. Raw IPs are never stored or logged.
   */
  hashIp(rawIp: string, now = Date.now()): string {
    this.maybeRotateSalt(now);
    return crypto
      .createHmac('sha256', this.currentSalt)
      .update(rawIp || 'unknown')
      .digest('hex')
      .slice(0, 20);
  }

  /**
   * Checks whether an untrusted string matches any planted canary credential.
   * Any hit triggers an instant 60-minute lockout + aggregate counter bump.
   */
  checkAndHandleCanary(supplied: string | undefined, ipHash: string, now = Date.now()): boolean {
    if (!supplied) return false;
    const hit =
      safeEqualConstantTime(supplied, this.canaryToken) ||
      safeEqualConstantTime(supplied, this.canaryEnvSecret) ||
      supplied.includes(this.canaryToken) ||
      supplied.includes(this.canaryEnvSecret);
    if (hit) {
      this.counters.canaryTriggers += 1;
      this.counters.authFailures += 1;
      this.adminFailures.set(ipHash, {
        count: ADMIN_LOCKOUT_THRESHOLD + 5,
        lockedUntil: now + ADMIN_CANARY_LOCKOUT_MS,
        lastAttemptAt: now,
      });
      return true;
    }
    return false;
  }

  isAdminLockedOut(ipHash: string, now = Date.now()): boolean {
    const rec = this.adminFailures.get(ipHash);
    if (!rec) return false;
    if (rec.lockedUntil > now) return true;
    if (now - rec.lastAttemptAt > ADMIN_LOCKOUT_MS) {
      this.adminFailures.delete(ipHash);
    }
    return false;
  }

  recordAdminFailure(ipHash: string, now = Date.now()): { lockedOut: boolean; backoffMs: number } {
    this.counters.authFailures += 1;
    const prev = this.adminFailures.get(ipHash) || { count: 0, lockedUntil: 0, lastAttemptAt: now };
    const nextCount = prev.count + 1;
    const lockedOut = nextCount >= ADMIN_LOCKOUT_THRESHOLD;
    const lockedUntil = lockedOut ? now + ADMIN_LOCKOUT_MS : prev.lockedUntil;
    this.adminFailures.set(ipHash, { count: nextCount, lockedUntil, lastAttemptAt: now });
    const backoffMs = Math.min(2_000, 100 * Math.pow(2, Math.min(nextCount - 1, 5)));
    return { lockedOut, backoffMs };
  }

  clearAdminFailures(ipHash: string): void {
    this.adminFailures.delete(ipHash);
  }

  createAdminSession(ipHash: string, now = Date.now()): AdminSessionRecord {
    const id = crypto.randomBytes(24).toString('base64url');
    const session: AdminSessionRecord = {
      id,
      ipHash,
      createdAt: now,
      expiresAt: now + ADMIN_SESSION_TTL_MS,
    };
    this.adminSessions.set(id, session);
    return session;
  }

  verifyAdminSessionCookie(cookieId: string | null, ipHash: string, now = Date.now()): boolean {
    if (!cookieId) return false;
    if (this.checkAndHandleCanary(cookieId, ipHash, now)) return false;
    const session = this.adminSessions.get(cookieId);
    if (!session) return false;
    if (now >= session.expiresAt) {
      this.adminSessions.delete(cookieId);
      return false;
    }
    // Strictly IP-bound session cookie
    if (!safeEqualConstantTime(session.ipHash, ipHash)) {
      this.counters.authFailures += 1;
      return false;
    }
    return true;
  }

  revokeAdminSession(cookieId: string | null): void {
    if (cookieId) this.adminSessions.delete(cookieId);
  }

  /**
   * Authenticates an admin request using either:
   * 1) IP-bound short-lived session cookie, OR
   * 2) Authorization: Bearer <ADMIN_TOKEN> (constant-time SHA-256 comparison).
   * Always returns identical failure shape so callers cannot enumerate config/path/token state.
   */
  authenticateAdminRequest(params: {
    authHeader: string | undefined;
    cookieHeader: string | undefined;
    configuredToken: string | undefined;
    ipHash: string;
    now?: number;
  }): { ok: boolean; via: 'cookie' | 'bearer' | 'none'; backoffMs: number; lockedOut: boolean } {
    const now = params.now ?? Date.now();
    if (this.isAdminLockedOut(params.ipHash, now)) {
      this.counters.authFailures += 1;
      return { ok: false, via: 'none', backoffMs: 250, lockedOut: true };
    }

    const cookieId = parseCookieValue(params.cookieHeader, ADMIN_COOKIE_NAME);
    if (cookieId && this.verifyAdminSessionCookie(cookieId, params.ipHash, now)) {
      return { ok: true, via: 'cookie', backoffMs: 0, lockedOut: false };
    }

    const expected = (params.configuredToken || '').trim();
    const strength = validateAdminTokenStrength(expected);
    if (params.authHeader) {
      const supplied = params.authHeader.startsWith('Bearer ')
        ? params.authHeader.slice(7).trim()
        : params.authHeader.trim();
      if (this.checkAndHandleCanary(supplied, params.ipHash, now)) {
        return { ok: false, via: 'none', backoffMs: 400, lockedOut: true };
      }
      if (strength.ok && supplied && safeEqualConstantTime(supplied, expected)) {
        this.clearAdminFailures(params.ipHash);
        return { ok: true, via: 'bearer', backoffMs: 0, lockedOut: false };
      }
      const fail = this.recordAdminFailure(params.ipHash, now);
      return { ok: false, via: 'none', backoffMs: fail.backoffMs, lockedOut: fail.lockedOut };
    }

    const fail = this.recordAdminFailure(params.ipHash, now);
    return { ok: false, via: 'none', backoffMs: fail.backoffMs, lockedOut: fail.lockedOut };
  }

  /**
   * Tracks honeypot hit and computes progressive tarpit delay (capped).
   */
  recordHoneypotHit(ipHash: string, now = Date.now()): { attempts: number; delayMs: number } {
    this.counters.honeypotHits += 1;
    const prev = this.honeypotAttempts.get(ipHash);
    const count = prev && now - prev.lastAt < 30 * 60_000 ? prev.count + 1 : 1;
    this.honeypotAttempts.set(ipHash, { count, lastAt: now });
    const delayMs = Math.min(MAX_TARPIT_DELAY_MS, Math.max(150, count * 220));
    return { attempts: count, delayMs };
  }

  recordBlockedPayload(): void {
    this.counters.blockedPayloads += 1;
  }

  recordWsRateLimited(): void {
    this.counters.wsRateLimited += 1;
  }

  /**
   * Returns decoy credentials response for honeypot login routes.
   * Contains a unique canary token — clearly fake & monitored strictly via aggregate counters.
   */
  buildDecoyAdminJson(): Record<string, unknown> {
    return {
      ok: true,
      session: this.canaryToken,
      note: 'ধরা পড়েছো 👀 — এই টোকেনটি নকল।',
      expiresIn: 3600,
    };
  }

  buildDecoyEnvText(): string {
    return `# decoy config — ধরা পড়েছো 👀
APP_ENV=honeypot
ADMIN_TOKEN=${this.canaryToken}
API_SECRET=${this.canaryEnvSecret}
DATABASE_URL=postgres://decoy:none@127.0.0.1:1/nothing
`;
  }

  /**
   * Progressive sliding-window rate limiter keyed by scope + ipHash/session.
   */
  checkRateLimit(key: string, maxCount: number, windowMs: number, now = Date.now()): boolean {
    const arr = (this.rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= maxCount) {
      this.rateBuckets.set(key, arr);
      this.counters.throttledSessions += 1;
      return false;
    }
    arr.push(now);
    this.rateBuckets.set(key, arr);
    return true;
  }

  /**
   * Detects bot-like request timing/header anomalies and returns a silent shadow-throttle delay.
   * Never returns an error message explaining the detection rule.
   */
  evaluateBotThrottle(params: {
    ipHash: string;
    userAgent: string | undefined;
    now?: number;
  }): { throttle: boolean; delayMs: number } {
    const now = params.now ?? Date.now();
    const prevScoreObj = this.botScoreByIp.get(params.ipHash);
    let score = prevScoreObj && now - prevScoreObj.updatedAt < 5 * 60_000 ? prevScoreObj.score : 0;

    // Anomalous or missing User-Agent
    const ua = (params.userAgent || '').trim();
    if (!ua || ua.length < 10) {
      score += 2;
    } else if (/sqlmap|nikto|nmap|dirbuster|gobuster|masscan|acunetix|nuclei/i.test(ua)) {
      score += 5;
      this.counters.blockedPayloads += 1;
    }

    // Impossible rapid timing burst (< 70ms gap repeatedly)
    const lastTs = this.botLastReqAt.get(params.ipHash);
    if (lastTs && now - lastTs < 70) {
      score += 1;
    } else if (score > 0 && lastTs && now - lastTs > 5_000) {
      score = Math.max(0, score - 1);
    }
    this.botLastReqAt.set(params.ipHash, now);
    this.botScoreByIp.set(params.ipHash, { score, updatedAt: now });

    if (score >= 4) {
      this.counters.throttledSessions += 1;
      return { throttle: true, delayMs: Math.min(900, score * 120) };
    }
    return { throttle: false, delayMs: 0 };
  }

  /**
   * Proof-of-Work challenge generator and verifier (only invoked when abuse threshold trips).
   */
  createPowChallenge(scope: 'post' | 'report', difficulty = POW_DEFAULT_DIFFICULTY, now = Date.now()): PowChallenge {
    const id = `pow_${crypto.randomBytes(8).toString('hex')}`;
    const nonce = crypto.randomBytes(16).toString('hex');
    const challenge: PowChallenge = {
      id,
      nonce,
      difficulty,
      expiresAt: now + POW_CHALLENGE_TTL_MS,
      scope,
    };
    this.powChallenges.set(id, challenge);
    return challenge;
  }

  verifyPowSolution(
    challengeId: string | undefined,
    solution: string | undefined,
    scope: 'post' | 'report',
    now = Date.now(),
  ): boolean {
    if (!challengeId || !solution || solution.length > 64) return false;
    const challenge = this.powChallenges.get(challengeId);
    if (!challenge || challenge.scope !== scope || now >= challenge.expiresAt) {
      if (challenge) this.powChallenges.delete(challengeId);
      return false;
    }
    const hash = crypto
      .createHash('sha256')
      .update(`${challenge.nonce}:${solution}`, 'utf8')
      .digest('hex');
    const prefix = '0'.repeat(challenge.difficulty);
    if (!hash.startsWith(prefix)) return false;
    // One-time use challenge
    this.powChallenges.delete(challengeId);
    return true;
  }

  shouldRequirePow(ipHash: string, scope: 'post' | 'report', now = Date.now()): boolean {
    const bot = this.botScoreByIp.get(ipHash);
    if (bot && now - bot.updatedAt < 5 * 60_000 && bot.score >= 3) {
      return true;
    }
    const bucketKey = `pow_trip:${scope}:${ipHash}`;
    const hits = (this.rateBuckets.get(bucketKey) || []).filter((t) => now - t < 10 * 60_000);
    return scope === 'post' ? hits.length >= 3 : hits.length >= 4;
  }

  recordPowTripAction(ipHash: string, scope: 'post' | 'report', now = Date.now()): void {
    const bucketKey = `pow_trip:${scope}:${ipHash}`;
    const hits = (this.rateBuckets.get(bucketKey) || []).filter((t) => now - t < 10 * 60_000);
    hits.push(now);
    this.rateBuckets.set(bucketKey, hits);
  }

  /**
   * Issues an expiring HMAC-signed feed pagination cursor (5-min TTL) to deter scraping.
   */
  issueFeedCursor(beforeTs: number, now = Date.now()): string {
    const payload = Buffer.from(
      JSON.stringify({ b: beforeTs, e: now + FEED_CURSOR_TTL_MS }),
      'utf8',
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.currentSalt)
      .update(`cursor:${payload}`)
      .digest('base64url')
      .slice(0, 22);
    return `${payload}.${sig}`;
  }

  verifyFeedCursor(cursor: string, ipHash: string, now = Date.now()): { ok: boolean; beforeTs?: number } {
    const hits = (this.pageHitsByIp.get(ipHash) || []).filter((t) => now - t < 60_000);
    hits.push(now);
    this.pageHitsByIp.set(ipHash, hits);
    if (hits.length > 20) {
      this.counters.scrapePatterns += 1;
    }

    const parts = cursor.split('.');
    if (parts.length !== 2) {
      this.counters.scrapePatterns += 1;
      return { ok: false };
    }
    const [payload, suppliedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.currentSalt)
      .update(`cursor:${payload}`)
      .digest('base64url')
      .slice(0, 22);
    const validSig = safeEqualConstantTime(suppliedSig, expectedSig);
    if (!validSig && this.previousSalt) {
      const prevSig = crypto
        .createHmac('sha256', this.previousSalt)
        .update(`cursor:${payload}`)
        .digest('base64url')
        .slice(0, 22);
      if (!safeEqualConstantTime(suppliedSig, prevSig)) {
        this.counters.scrapePatterns += 1;
        return { ok: false };
      }
    } else if (!validSig) {
      this.counters.scrapePatterns += 1;
      return { ok: false };
    }
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        b?: number;
        e?: number;
      };
      if (typeof parsed.b !== 'number' || typeof parsed.e !== 'number' || now >= parsed.e) {
        return { ok: false };
      }
      return { ok: true, beforeTs: parsed.b };
    } catch {
      return { ok: false };
    }
  }

  getSecurityCounters(): SecurityCounters {
    return { ...this.counters };
  }

  pruneExpired(now = Date.now()): void {
    for (const [id, sess] of this.adminSessions.entries()) {
      if (now >= sess.expiresAt) this.adminSessions.delete(id);
    }
    for (const [id, ch] of this.powChallenges.entries()) {
      if (now >= ch.expiresAt) this.powChallenges.delete(id);
    }
    for (const [ip, rec] of this.adminFailures.entries()) {
      if (now > rec.lockedUntil && now - rec.lastAttemptAt > ADMIN_LOCKOUT_MS) {
        this.adminFailures.delete(ip);
      }
    }
    for (const [key, arr] of this.rateBuckets.entries()) {
      const kept = arr.filter((t) => now - t < 15 * 60_000);
      if (kept.length === 0) this.rateBuckets.delete(key);
      else this.rateBuckets.set(key, kept);
    }
    for (const [ip, rec] of this.honeypotAttempts.entries()) {
      if (now - rec.lastAt > 30 * 60_000) this.honeypotAttempts.delete(ip);
    }
    for (const [ip, arr] of this.pageHitsByIp.entries()) {
      const kept = arr.filter((t) => now - t < 60_000);
      if (kept.length === 0) this.pageHitsByIp.delete(ip);
      else this.pageHitsByIp.set(ip, kept);
    }
    for (const [ip, rec] of this.botScoreByIp.entries()) {
      if (now - rec.updatedAt > 10 * 60_000) this.botScoreByIp.delete(ip);
    }
    for (const [ip, ts] of this.botLastReqAt.entries()) {
      if (now - ts > 10 * 60_000) this.botLastReqAt.delete(ip);
    }
  }
}

export async function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}
