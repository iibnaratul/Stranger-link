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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_VERSION = process.env.npm_package_version || '1.0.0';
const ALLOWED_TRANSLATION_TARGETS = new Set(['English', 'বাংলা', 'Banglish', 'Hindi', 'Arabic']);

export async function createAppServer() {
  const config = parseAndValidateEnv(process.env);
  for (const warning of config.warnings) {
    console.warn(`[STRANGER//LINK] ${warning}`);
  }

  const app = express();
  const startedAt = Date.now();
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const signaling = new SignalingService(config.reportRetentionHours);

  // Privacy-preserving security headers across HTML, static assets, and API responses.
  // Keep consistent through Cloudflare (do not weaken or duplicate CSP/HSTS/Permissions-Policy at the edge).
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), geolocation=(), interest-cohort=()',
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
      "manifest-src 'self'",
    ].join('; ');
    // Tighter script policy in production (no unsafe-eval)
    res.setHeader(
      'Content-Security-Policy',
      config.isProduction ? csp.replace(" 'unsafe-eval'", '') : csp,
    );

    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (config.isProduction && isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict zero-cache & CSRF origin validation on API routes
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const hasClientHeader = req.headers['x-strangerlink-client'] === '1';
      if (
        !hasClientHeader ||
        (origin && !isOriginAllowed(origin, host, process.env.ALLOWED_ORIGINS, process.env.APP_URL))
      ) {
        res.status(403).json({ error: 'Origin or CSRF verification failed.' });
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const ops = signaling.getOperationalHealth();
    res.json({
      ok: ops.websocket === 'ok',
      status: ops.websocket === 'ok' ? 'healthy' : 'degraded',
      mode: 'single-instance-ephemeral',
      version: APP_VERSION,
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
    });
  });

  app.get('/api/stats', (_req, res) => {
    res.json(signaling.getGlobalStats());
  });

  app.post('/api/report', (req, res) => {
    const rawIp = extractTrustedClientIp({
      cfConnectingIp: req.headers['cf-connecting-ip'],
      xForwardedFor: req.headers['x-forwarded-for'],
      remoteAddress: req.socket.remoteAddress,
      trustProxyHops: config.trustProxyHops,
      cfProxyEnabled: config.cfProxyEnabled,
    });

    const result = signaling.submitAbuseReport({
      reason: req.body?.reason,
      details: req.body?.details,
      roomId: req.body?.roomId,
      selectedEvidence: req.body?.selectedEvidence,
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

  // Explicit opt-in translation endpoint (only invoked when user explicitly chooses cloud translation)
  app.post('/api/translate', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 600) : '';
    const requestedLang = typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim() : 'English';
    const targetLang = ALLOWED_TRANSLATION_TARGETS.has(requestedLang) ? requestedLang : 'English';
    const userConsented = req.body?.explicitConsent === true;

    if (!userConsented) {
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
            // Never cache HTML shell, service worker, or manifest at Cloudflare edge
            res.setHeader('Cache-Control', 'no-store');
          } else if (filePath.startsWith(assetsDir)) {
            // Vite content-hashed assets are safe to cache aggressively at CDN edge
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            // Icons / static PWA graphics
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
          `STRANGER//LINK v${APP_VERSION} (${config.nodeEnv}) listening on http://0.0.0.0:${config.port}`,
        );
      });

      let shuttingDown = false;
      const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`STRANGER//LINK received ${signal}, closing ephemeral sessions cleanly...`);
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

      process.on('SIGTERM', () => shutdown('SIGTERM'));
      process.on('SIGINT', () => shutdown('SIGINT'));
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Fatal startup error.';
      console.error(`[STRANGER//LINK] Startup aborted:\n${message}`);
      process.exit(1);
    });
}
