import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { SignalingService, isOriginAllowed } from './server/signaling';
import {
  extractTrustedClientIp,
  parseAndValidateEnv,
  resolveStaticDistDir,
} from './server/env';
import {
  buildOfflineSkyPayload,
  describeSkyFromWmo,
  findSkyCityById,
  type SameSkyPayload,
} from './src/core/sameSky';
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_MS,
  FEED_MAX_PAGE_SIZE,
  MIN_AUTH_FAIL_FLOOR_MS,
  buildHoneypotHtml,
  detectAttackPayload,
  parseCookieValue,
  sleepMs,
  validateStrictObject,
} from './server/durgo';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_VERSION = process.env.npm_package_version || '1.0.0';
const ALLOWED_TRANSLATION_TARGETS = new Set(['English', 'বাংলা', 'Banglish', 'Hindi', 'Arabic']);

const REPORT_SCHEMA = {
  reason: { type: 'string' as const, required: true, minLength: 1, maxLength: 80 },
  details: { type: 'string' as const, maxLength: 1000, allowEmpty: true },
  roomId: { type: 'string' as const, maxLength: 80, allowEmpty: true },
  selectedEvidence: { type: 'array' as const, maxItems: 10, itemType: 'object' as const },
};

const FEED_POST_SCHEMA = {
  alias: { type: 'string' as const, maxLength: 60, allowEmpty: true },
  mood: { type: 'string' as const, maxLength: 120, allowEmpty: true },
  text: { type: 'string' as const, required: true, minLength: 1, maxLength: 320 },
  imageDataUrl: { type: 'string' as const, maxLength: 1_500_000, allowEmpty: true },
  isDailyAnswer: { type: 'boolean' as const },
  dailyQuestionText: { type: 'string' as const, maxLength: 200, allowEmpty: true },
  allowDirectChat: { type: 'boolean' as const },
  ageConfirmed18Plus: { type: 'boolean' as const, required: true },
  authorKey: { type: 'string' as const, pattern: /^[a-zA-Z0-9_-]{12,64}$/ },
  powChallengeId: { type: 'string' as const, maxLength: 40 },
  powSolution: { type: 'string' as const, maxLength: 64 },
};

const FEED_REPORT_SCHEMA = {
  reason: { type: 'string' as const, required: true, minLength: 1, maxLength: 80 },
  details: { type: 'string' as const, maxLength: 400, allowEmpty: true },
  roomId: { type: 'string' as const, maxLength: 80, allowEmpty: true },
  selectedEvidence: { type: 'array' as const, maxItems: 10, itemType: 'object' as const },
  powChallengeId: { type: 'string' as const, maxLength: 40 },
  powSolution: { type: 'string' as const, maxLength: 64 },
};

const ADMIN_SESSION_SCHEMA = {
  token: { type: 'string' as const, required: true, minLength: 1, maxLength: 256 },
};

const ADMIN_ACTION_SCHEMA = {
  action: { type: 'string' as const, required: true, enumValues: ['hide', 'restore', 'delete'] as const },
};

const TRANSLATE_SCHEMA = {
  text: { type: 'string' as const, required: true, minLength: 1, maxLength: 600 },
  targetLang: { type: 'string' as const, maxLength: 24 },
  explicitConsent: { type: 'boolean' as const, required: true },
};

const EMPTY_OBJECT_SCHEMA = {};

export async function createAppServer() {
  const config = parseAndValidateEnv(process.env);
  for (const warning of config.warnings) {
    console.warn(`[STRANGER//LINK] ${warning}`);
  }

  const app = express();
  const startedAt = Date.now();
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.disable('etag');

  // Larger body parser ONLY for feed post creation (supports EXIF-stripped <=1MB base64 image)
  app.use('/api/feed/posts', express.json({ limit: '1600kb', strict: true }));
  app.use(express.json({ limit: '64kb', strict: true }));

  const signaling = new SignalingService(config.reportRetentionHours);
  const { durgo } = signaling;

  // Reject malformed JSON cleanly without leaking stack traces or parser internals
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err) {
      const errType = (err as { type?: string }).type;
      if (errType === 'entity.parse.failed' || errType === 'entity.too.large') {
        durgo.recordBlockedPayload();
        res.status(errType === 'entity.too.large' ? 413 : 400).json({ error: 'Invalid request body.' });
        return;
      }
    }
    next(err);
  });

  // Helper to extract trusted salted/rotating hashed IP without ever storing or logging raw IPs
  const getHashedIp = (req: express.Request): string =>
    durgo.hashIp(
      extractTrustedClientIp({
        cfConnectingIp: req.headers['cf-connecting-ip'],
        xForwardedFor: req.headers['x-forwarded-for'],
        remoteAddress: req.socket.remoteAddress,
        trustProxyHops: config.trustProxyHops,
        cfProxyEnabled: config.cfProxyEnabled,
      }),
    );

  const isHttpsReq = (req: express.Request): boolean =>
    req.secure || req.headers['x-forwarded-proto'] === 'https';

  const sendUniformAdminNotFound = async (
    res: express.Response,
    startedMs: number,
    extraDelayMs = 0,
  ): Promise<void> => {
    const jitter = Math.floor(Math.random() * 25);
    const target = Math.max(MIN_AUTH_FAIL_FLOOR_MS + jitter, extraDelayMs);
    const elapsed = Date.now() - startedMs;
    if (target > elapsed) {
      await sleepMs(target - elapsed);
    }
    res.status(404).json({ error: 'Not found.' });
  };

  // Strict security headers across HTML, static assets, and API responses.
  app.use((req, res, next) => {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const hostname = rawHost.split(':')[0];
    const isAiStudioPreview =
      !config.isProduction ||
      hostname.endsWith('.run.app') ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!isAiStudioPreview) {
      // Full clickjacking & cross-origin isolation on standalone production domains (Render / custom domain)
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    } else {
      // Allow same-site assets & framing inside AI Studio preview iframe (prevents "refused to connect")
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()',
    );

    const frameAncestors = isAiStudioPreview
      ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.run.app"
      : "frame-ancestors 'none'";

    const baseCsp = config.isProduction
      ? [
          "default-src 'self'",
          "base-uri 'self'",
          "form-action 'self'",
          frameAncestors,
          "object-src 'none'",
          "script-src 'self'",
          "style-src 'self' https://fonts.googleapis.com",
          "style-src-attr 'unsafe-inline'",
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' blob: data:",
          "media-src 'self' blob: mediastream:",
          "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com",
          "worker-src 'self' blob:",
          "manifest-src 'self'",
          "require-trusted-types-for 'script'",
          "trusted-types default",
        ].join('; ')
      : [
          "default-src 'self'",
          "base-uri 'self'",
          "form-action 'self'",
          frameAncestors,
          "object-src 'none'",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' blob: data:",
          "media-src 'self' blob: mediastream:",
          "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com",
          "worker-src 'self' blob:",
          "manifest-src 'self'",
        ].join('; ');

    res.setHeader('Content-Security-Policy', baseCsp);

    if (config.isProduction && isHttpsReq(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // Honeypot Decoy Layer (lawful, defensive, zero attacker PII stored)
  // ---------------------------------------------------------------------------
  const HONEYPOT_HTML_PATHS = [
    '/admin',
    '/admin/',
    '/wp-admin',
    '/wp-admin/*',
    '/wp-login.php',
    '/phpmyadmin',
    '/administrator',
    '/panel',
  ];
  app.all(HONEYPOT_HTML_PATHS, async (req, res) => {
    const ipHash = getHashedIp(req);
    const { delayMs } = durgo.recordHoneypotHit(ipHash);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    await sleepMs(delayMs);
    res.status(404).type('html').send(buildHoneypotHtml());
  });

  app.all(['/.env', '/.env.*', '/.git', '/.git/*'], async (req, res) => {
    const ipHash = getHashedIp(req);
    const { delayMs } = durgo.recordHoneypotHit(ipHash);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    await sleepMs(delayMs);
    res.status(200).type('text/plain').send(durgo.buildDecoyEnvText());
  });

  app.all(['/api/admin/login', '/api/v1/admin', '/api/export', '/api/dump'], async (req, res) => {
    const ipHash = getHashedIp(req);
    const { delayMs } = durgo.recordHoneypotHit(ipHash);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    await sleepMs(delayMs);
    res.status(200).json(durgo.buildDecoyAdminJson());
  });

  // Robots policy discouraging scraping of API/decoy routes
  app.get('/robots.txt', (_req, res) => {
    res
      .type('text/plain')
      .send('User-agent: *\nDisallow: /api/\nDisallow: /ws\nDisallow: /admin\n');
  });

  // Strict zero-cache, probe detection, and CSRF origin validation on API routes
  app.use('/api', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    const ipHash = getHashedIp(req);
    // Block classic injection / traversal probes in URL path & query string
    const attack = detectAttackPayload(req.originalUrl || req.url);
    if (attack) {
      durgo.recordBlockedPayload();
      const { delayMs } = durgo.recordHoneypotHit(ipHash);
      await sleepMs(Math.min(delayMs, 800));
      res.status(400).json({ error: 'Invalid request.' });
      return;
    }

    // Silent shadow-throttle for bot-like timing or header anomalies (exempt health check)
    if (req.path !== '/health') {
      const bot = durgo.evaluateBotThrottle({
        ipHash,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
      });
      if (bot.throttle) {
        await sleepMs(bot.delayMs);
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const hasClientHeader = req.headers['x-strangerlink-client'] === '1';
      if (
        !hasClientHeader ||
        (origin && !isOriginAllowed(origin, host, process.env.ALLOWED_ORIGINS, process.env.APP_URL))
      ) {
        durgo.recordBlockedPayload();
        res.status(403).json({ error: 'Origin or CSRF verification failed.' });
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const ops = signaling.getOperationalHealth();
    const sec = ops.security;
    res.json({
      ok: ops.websocket === 'ok',
      status: ops.websocket === 'ok' ? 'healthy' : 'degraded',
      mode: 'single-instance-ephemeral',
      buildTimestamp: config.buildTimestamp,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      queueActive: true,
      services: {
        websocket: ops.websocket,
        matchmaking: ops.matchmaking,
        turn: ops.turn,
        redis: ops.redis,
      },
      aggregates: {
        online: ops.aggregates.online,
        waiting: ops.aggregates.waiting,
        activeConversations: ops.aggregates.activeConversations,
        activeCalls: ops.aggregates.activeCalls,
      },
      counters: {
        totalVisits: ops.counters.totalVisits,
        totalMatches: ops.counters.totalMatches,
        totalMessages: ops.counters.totalMessages,
        peakOnline: ops.counters.peakOnline,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      },
      countersResetOnRestart: true,
      matchWaitBuckets: ops.matchWaitBuckets,
      chatDurationBuckets: ops.chatDurationBuckets,
      skipRate: ops.skipRate,
      refCounters: ops.refCounters,
      lastRestartAt: ops.lastRestartAt,
      addaActive: ops.addaActive,
      ...signaling.feedStore.getAggregateStats(),
      // DURGO aggregate-only security counters (zero IPs, zero content, zero identities)
      authFailures: sec.authFailures,
      honeypotHits: sec.honeypotHits,
      throttledSessions: sec.throttledSessions,
      blockedPayloads: sec.blockedPayloads,
      security: sec,
    });
  });

  // Isolated sanitized media serving endpoint (random filenames, nosniff, sandbox CSP)
  app.get('/api/media/:filename', (req, res) => {
    const filename = typeof req.params.filename === 'string' ? req.params.filename : '';
    const entry = signaling.feedStore.getMediaEntry(filename);
    if (!entry) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    res.setHeader('Content-Type', entry.mime);
    res.setHeader('Content-Disposition', `inline; filename="${entry.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(entry.buffer);
  });

  // City-level, opt-in weather cache for "একই আকাশ" (Same Sky).
  const weatherCache = new Map<string, { payload: SameSkyPayload; expiresAt: number }>();
  const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;

  app.get('/api/weather', async (req, res) => {
    const cityId = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
    const city = findSkyCityById(cityId);
    if (!city) {
      res.status(400).json({ error: 'Unknown city identifier.' });
      return;
    }

    const cached = weatherCache.get(city.id);
    if (cached && Date.now() < cached.expiresAt) {
      res.json(cached.payload);
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=weather_code,is_day`;
      const upstream = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      const data = (await upstream.json()) as {
        current?: { weather_code?: number; is_day?: number };
      };
      const wmo = typeof data.current?.weather_code === 'number' ? data.current.weather_code : -1;
      const isDay = data.current?.is_day === 1;
      const cond = describeSkyFromWmo(wmo, isDay);
      const payload: SameSkyPayload = {
        cityId: city.id,
        cityBn: city.cityBn,
        cityInBn: city.cityInBn,
        cityEn: city.cityEn,
        labelBn: cond.labelBn,
        labelEn: cond.labelEn,
        emoji: cond.emoji,
        shared: true,
      };
      weatherCache.set(city.id, { payload, expiresAt: Date.now() + WEATHER_CACHE_TTL_MS });
      res.json(payload);
    } catch {
      const fallback = buildOfflineSkyPayload(city);
      weatherCache.set(city.id, { payload: fallback, expiresAt: Date.now() + 60_000 });
      res.json(fallback);
    }
  });

  app.get('/api/stats', (_req, res) => {
    res.json(signaling.getGlobalStats());
  });

  app.post('/api/report', (req, res) => {
    const schemaCheck = validateStrictObject(req.body, REPORT_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }

    const rawIp = extractTrustedClientIp({
      cfConnectingIp: req.headers['cf-connecting-ip'],
      xForwardedFor: req.headers['x-forwarded-for'],
      remoteAddress: req.socket.remoteAddress,
      trustProxyHops: config.trustProxyHops,
      cfProxyEnabled: config.cfProxyEnabled,
    });

    const result = signaling.submitAbuseReport({
      reason: req.body.reason,
      details: req.body.details || '',
      roomId: req.body.roomId,
      selectedEvidence: req.body.selectedEvidence,
      ipRaw: rawIp,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    res.status(201).json({
      reportId: result.reportId,
      expiresAt: result.expiresAt,
      retentionPolicy:
        'Report evidence is isolated from ordinary chat memory and automatically purged after the disclosed retention window.',
    });
  });

  // "ছায়া" anonymous daily feed endpoints (in-memory behind FeedStore interface)
  app.get('/api/feed/posts', (req, res) => {
    const ipHash = getHashedIp(req);
    if (!durgo.checkRateLimit(`feed_read:${ipHash}`, 90, 60_000)) {
      res.status(429).json({ error: 'অনেক দ্রুত অনুরোধ পাঠানো হচ্ছে। একটু অপেক্ষা করো।' });
      return;
    }

    const rawAuthorKey =
      typeof req.headers['x-author-key'] === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(req.headers['x-author-key'])
        ? req.headers['x-author-key']
        : '';
    const viewerAuthorRef = rawAuthorKey ? signaling.feedStore.deriveAuthorRef(rawAuthorKey) : undefined;
    signaling.feedStore.recordVisitor(viewerAuthorRef || ipHash);

    const filterParam = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const filter = filterParam === 'daily' || filterParam === 'mine' ? filterParam : 'all';
    const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : FEED_MAX_PAGE_SIZE;
    const limit = Number.isInteger(rawLimit)
      ? Math.min(FEED_MAX_PAGE_SIZE, Math.max(1, rawLimit))
      : FEED_MAX_PAGE_SIZE;

    let beforeTs: number | undefined;
    if (typeof req.query.cursor === 'string' && req.query.cursor.trim()) {
      const verified = durgo.verifyFeedCursor(req.query.cursor.trim(), ipHash);
      if (!verified.ok) {
        res.status(400).json({ error: 'পেইজিনেশন টোকেন মেয়াদোত্তীর্ণ বা অবৈধ।' });
        return;
      }
      beforeTs = verified.beforeTs;
    }

    const fetched = signaling.feedStore.listPosts({
      viewerAuthorRef,
      query,
      filter,
      onlineRefs: signaling.getOnlineAuthorRefs(),
      beforeTs,
      limit: limit + 1,
    });
    const hasMore = fetched.length > limit;
    const posts = hasMore ? fetched.slice(0, limit) : fetched;
    const nextCursor =
      hasMore && posts.length > 0 ? durgo.issueFeedCursor(posts[posts.length - 1].createdAt) : null;
    const myShunlamTotal = viewerAuthorRef ? signaling.feedStore.getMyShunlamTotal(viewerAuthorRef) : 0;

    res.json({
      posts,
      nextCursor,
      myAuthorRef: viewerAuthorRef || null,
      myShunlamTotal,
      storageMode: 'ephemeral-memory',
      resetNoticeBn: 'পোস্টগুলো ২৪ ঘণ্টা পর অথবা সার্ভার রিস্টার্ট হলে স্বয়ংক্রিয়ভাবে মুছে যায়।',
    });
  });

  app.post('/api/feed/posts', (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, FEED_POST_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (detectAttackPayload(req.body.text || '')) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: 'নিরাপত্তার কারণে এই লেখা পোস্ট করা যায়নি।' });
      return;
    }
    if (!durgo.checkRateLimit(`post_ip:${ipHash}`, 12, 10 * 60_000)) {
      res.status(429).json({ error: 'একটু অপেক্ষা করে আবার পোস্ট করো।' });
      return;
    }

    // Lightweight PoW challenge only when abuse threshold trips (invisible to normal users)
    if (durgo.shouldRequirePow(ipHash, 'post')) {
      const okPow = durgo.verifyPowSolution(req.body.powChallengeId, req.body.powSolution, 'post');
      if (!okPow) {
        const challenge = durgo.createPowChallenge('post');
        res.status(428).json({ error: 'Verification required.', powChallenge: challenge });
        return;
      }
    }

    const rawAuthorKey =
      typeof req.headers['x-author-key'] === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(req.headers['x-author-key'])
        ? req.headers['x-author-key']
        : typeof req.body.authorKey === 'string'
          ? req.body.authorKey
          : '';
    if (!rawAuthorKey) {
      res.status(400).json({ error: 'দৈনিক পরিচয় কী পাওয়া যায়নি।' });
      return;
    }
    if (req.body.ageConfirmed18Plus !== true) {
      res.status(400).json({ error: 'পোস্ট করতে ১৮+ নিশ্চিতকরণ প্রয়োজন।' });
      return;
    }

    const result = signaling.feedStore.createPost({
      authorKey: rawAuthorKey,
      ipHash,
      alias: typeof req.body.alias === 'string' ? req.body.alias : 'বেনামী',
      mood: typeof req.body.mood === 'string' ? req.body.mood : '',
      text: req.body.text,
      imageDataUrl: typeof req.body.imageDataUrl === 'string' ? req.body.imageDataUrl : undefined,
      isDailyAnswer: req.body.isDailyAnswer === true,
      dailyQuestionText:
        typeof req.body.dailyQuestionText === 'string' ? req.body.dailyQuestionText : undefined,
      allowDirectChat: req.body.allowDirectChat !== false,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    durgo.recordPowTripAction(ipHash, 'post');
    res.status(201).json({ post: result.post });
  });

  app.post('/api/feed/posts/:id/shunlam', (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body ?? {}, EMPTY_OBJECT_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (!durgo.checkRateLimit(`shunlam:${ipHash}`, 40, 60_000)) {
      res.status(429).json({ error: 'একটু ধীরে চেষ্টা করো।' });
      return;
    }
    const rawAuthorKey =
      typeof req.headers['x-author-key'] === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(req.headers['x-author-key'])
        ? req.headers['x-author-key']
        : '';
    const reactorRef = rawAuthorKey ? signaling.feedStore.deriveAuthorRef(rawAuthorKey) : ipHash;
    const result = signaling.feedStore.toggleShunlam(req.params.id, reactorRef);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ active: result.active });
  });

  app.post('/api/feed/posts/:id/report', (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, FEED_REPORT_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (!durgo.checkRateLimit(`feed_report:${ipHash}`, 10, 10 * 60_000)) {
      res.status(429).json({ error: 'অনেক রিপোর্ট পাঠানো হয়েছে। একটু পরে চেষ্টা করো।' });
      return;
    }
    if (durgo.shouldRequirePow(ipHash, 'report')) {
      const okPow = durgo.verifyPowSolution(req.body.powChallengeId, req.body.powSolution, 'report');
      if (!okPow) {
        const challenge = durgo.createPowChallenge('report');
        res.status(428).json({ error: 'Verification required.', powChallenge: challenge });
        return;
      }
    }

    const result = signaling.feedStore.reportPost(
      req.params.id,
      ipHash,
      req.body.reason,
      req.body.details || '',
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    durgo.recordPowTripAction(ipHash, 'report');
    res.status(201).json({
      reportId: result.reportId,
      autoHidden: result.autoHidden,
      expiresAt: Date.now() + 86_400_000,
    });
  });

  app.get('/api/feed/authors/:authorRef', async (req, res) => {
    const startMs = Date.now();
    const ref = typeof req.params.authorRef === 'string' ? req.params.authorRef.trim() : '';
    if (!/^[a-f0-9]{12,32}$/.test(ref)) {
      await sendUniformAdminNotFound(res, startMs);
      return;
    }
    const onlineInfo = signaling.getOnlineAuthorInfo(ref);
    const card = signaling.feedStore.getPublicAliasCard(ref, onlineInfo);
    if (!card) {
      await sendUniformAdminNotFound(res, startMs);
      return;
    }
    res.json({ card });
  });

  // ---------------------------------------------------------------------------
  // Admin Fortress (IP-bound 15-min HttpOnly SameSite=Strict cookie + constant-time Bearer)
  // Always returns uniform 404 shape + floor timing on wrong path/token/lockout.
  // ---------------------------------------------------------------------------
  app.post('/api/admin/session', async (req, res) => {
    const startMs = Date.now();
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, ADMIN_SESSION_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      await sendUniformAdminNotFound(res, startMs, 120);
      return;
    }
    const auth = durgo.authenticateAdminRequest({
      authHeader: `Bearer ${req.body.token}`,
      cookieHeader: undefined,
      configuredToken: process.env.ADMIN_TOKEN,
      ipHash,
    });
    if (!auth.ok) {
      await sendUniformAdminNotFound(res, startMs, auth.backoffMs);
      return;
    }
    const session = durgo.createAdminSession(ipHash);
    const secureFlag = config.isProduction || isHttpsReq(req) ? '; Secure' : '';
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_COOKIE_NAME}=${encodeURIComponent(session.id)}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${Math.floor(ADMIN_SESSION_TTL_MS / 1000)}${secureFlag}`,
    );
    res.json({ ok: true, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/logout', (req, res) => {
    const cookieId = parseCookieValue(req.headers.cookie, ADMIN_COOKIE_NAME);
    durgo.revokeAdminSession(cookieId);
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0`,
    );
    res.json({ ok: true });
  });

  app.get('/api/admin/moderation', async (req, res) => {
    const startMs = Date.now();
    const ipHash = getHashedIp(req);
    const auth = durgo.authenticateAdminRequest({
      authHeader: req.headers.authorization,
      cookieHeader: req.headers.cookie,
      configuredToken: process.env.ADMIN_TOKEN,
      ipHash,
    });
    if (!auth.ok) {
      await sendUniformAdminNotFound(res, startMs, auth.backoffMs);
      return;
    }
    res.json({
      posts: signaling.feedStore.listForAdmin(),
      aggregates: signaling.feedStore.getAggregateStats(),
      security: durgo.getSecurityCounters(),
    });
  });

  app.post('/api/admin/posts/:id/action', async (req, res) => {
    const startMs = Date.now();
    const ipHash = getHashedIp(req);
    const auth = durgo.authenticateAdminRequest({
      authHeader: req.headers.authorization,
      cookieHeader: req.headers.cookie,
      configuredToken: process.env.ADMIN_TOKEN,
      ipHash,
    });
    if (!auth.ok) {
      await sendUniformAdminNotFound(res, startMs, auth.backoffMs);
      return;
    }
    const schemaCheck = validateStrictObject(req.body, ADMIN_ACTION_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    const result = signaling.feedStore.applyAdminAction(req.params.id, req.body.action);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, action: req.body.action });
  });

  // Catch-all for unknown /api/admin/* paths returning identical 404 shape + floor timing
  app.all('/api/admin/*', async (_req, res) => {
    await sendUniformAdminNotFound(res, Date.now());
  });

  // Explicit opt-in translation endpoint
  app.post('/api/translate', async (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, TRANSLATE_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (!durgo.checkRateLimit(`translate:${ipHash}`, 20, 60_000)) {
      res.status(429).json({ error: 'Too many translation requests.' });
      return;
    }

    const text = req.body.text.trim().slice(0, 600);
    const requestedLang = typeof req.body.targetLang === 'string' ? req.body.targetLang.trim() : 'English';
    const targetLang = ALLOWED_TRANSLATION_TARGETS.has(requestedLang) ? requestedLang : 'English';

    if (req.body.explicitConsent !== true) {
      res.status(400).json({ error: 'Explicit user consent is required before external translation.' });
      return;
    }
    if (!text) {
      res.status(400).json({ error: 'Text is required.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'Cloud translation API key is not configured. Use on-device phrase translation instead.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Translate the following short chat message into ${targetLang}. If it is Banglish (Bengali written in Latin script), interpret and translate naturally. Output only the translated text with no extra commentary.\n\nMessage: ${text}`,
      });
      res.json({ translated: (response.text || '').trim() });
    } catch {
      res.status(502).json({ error: 'Translation service unavailable. Use local phrase helper.' });
    }
  });

  const server = http.createServer(app);
  signaling.attach(server);

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveStaticDistDir(__dirname);
    const assetsDir = path.join(distDir, 'assets');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            filePath.endsWith('.html') ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-store');
          } else if (filePath.startsWith(assetsDir)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, server, signaling, config };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  createAppServer()
    .then(({ server, signaling, config }) => {
      const httpServer = server.listen(config.port, '0.0.0.0', () => {
        console.log(
          `STRANGER//LINK (${config.nodeEnv}) listening on http://0.0.0.0:${config.port}`,
        );
      });

      let shuttingDown = false;
      const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`STRANGER//LINK received ${signal}, notifying clients and closing ephemeral sessions cleanly...`);
        const notified = signaling.broadcastServerRestarting(5);
        const finalize = () => {
          signaling.stop();
          if (typeof httpServer.closeIdleConnections === 'function') {
            httpServer.closeIdleConnections();
          }
          httpServer.close(() => {
            process.exit(0);
          });
          setTimeout(() => {
            if (typeof httpServer.closeAllConnections === 'function') {
              httpServer.closeAllConnections();
            }
            process.exit(0);
          }, 5_000).unref();
        };
        if (notified > 0) {
          setTimeout(finalize, 350).unref();
        } else {
          finalize();
        }
      };

      process.on('SIGTERM', () => shutdown('SIGTERM'));
      process.on('SIGINT', () => shutdown('SIGINT'));
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Fatal startup error.';
      console.error(`[STRANGER//LINK] Startup aborted:\n${message}`);
      process.exit(1);
    });
}
