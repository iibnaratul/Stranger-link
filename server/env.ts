import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { validateAdminTokenStrength } from './durgo';

export interface ValidatedRuntimeConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  appUrl?: string;
  allowedOrigins: string[];
  stunUrls: string[];
  turnUrl?: string;
  turnConfigured: boolean;
  turnCredentialsComplete: boolean;
  redisUrlConfigured: boolean;
  reportRetentionHours: number;
  trustProxyHops: number;
  cfProxyEnabled: boolean;
  buildTimestamp: string;
  geminiConfigured: boolean;
  adminTokenConfigured: boolean;
  warnings: string[];
}

export const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
];

function cleanPlaceholder(value: string | undefined, placeholders: string[]): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (placeholders.includes(trimmed)) return undefined;
  return trimmed;
}

/**
 * Validates and normalizes all runtime environment variables without ever
 * printing secret values in errors or warnings.
 */
export function parseAndValidateEnv(
  env: NodeJS.ProcessEnv = process.env,
): ValidatedRuntimeConfig {
  const warnings: string[] = [];
  const errors: string[] = [];
  const nodeEnv = (env.NODE_ENV || 'development').trim();
  const isProduction = nodeEnv === 'production';

  // PORT (runtime, optional locally, injected automatically by Render)
  const rawPort = (env.PORT || '3000').trim();
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('PORT must be an integer between 1 and 65535.');
  }

  // APP_URL (runtime, optional; accepts single public origin)
  let appUrl: string | undefined;
  const cleanedAppUrl = cleanPlaceholder(env.APP_URL, ['MY_APP_URL']);
  if (cleanedAppUrl) {
    try {
      const parsed = new URL(cleanedAppUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.push('APP_URL must start with http:// or https://.');
      } else {
        appUrl = parsed.origin;
      }
    } catch {
      errors.push('APP_URL must be a valid URL (for example https://your-service.onrender.com).');
    }
  }

  // ALLOWED_ORIGINS (runtime, optional comma-separated origins)
  const allowedOrigins: string[] = [];
  const rawAllowed = (env.ALLOWED_ORIGINS || '').trim();
  if (rawAllowed.length > 0) {
    for (const part of rawAllowed.split(',')) {
      const entry = part.trim();
      if (!entry) continue;
      try {
        const parsed = new URL(entry);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          errors.push('Each entry in ALLOWED_ORIGINS must use http:// or https://.');
        } else {
          if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
            warnings.push('ALLOWED_ORIGINS entry had a path/query stripped to origin only.');
          }
          if (!allowedOrigins.includes(parsed.origin)) {
            allowedOrigins.push(parsed.origin);
          }
        }
      } catch {
        errors.push('Each entry in ALLOWED_ORIGINS must be a valid origin URL.');
      }
    }
  }

  // STUN_URLS (runtime, optional comma-separated stun:/stuns: URLs)
  const stunUrls: string[] = [];
  const rawStun = (env.STUN_URLS || '').trim();
  if (rawStun.length > 0) {
    for (const part of rawStun.split(',')) {
      const entry = part.trim();
      if (!entry) continue;
      if (!/^stuns?:/i.test(entry)) {
        errors.push('Each entry in STUN_URLS must start with stun: or stuns:.');
      } else {
        stunUrls.push(entry);
      }
    }
  }
  const resolvedStunUrls = stunUrls.length > 0 ? stunUrls : [...DEFAULT_STUN_URLS];

  // TURN_URL / TURN_USERNAME / TURN_CREDENTIAL (runtime, optional; secret credentials never printed)
  const turnUrl = cleanPlaceholder(env.TURN_URL, []);
  let turnConfigured = false;
  let turnCredentialsComplete = false;
  if (turnUrl) {
    if (!/^turns?:/i.test(turnUrl)) {
      errors.push('TURN_URL must start with turn: or turns:.');
    } else {
      turnConfigured = true;
      const hasUser = Boolean(env.TURN_USERNAME && env.TURN_USERNAME.trim().length > 0);
      const hasCred = Boolean(env.TURN_CREDENTIAL && env.TURN_CREDENTIAL.trim().length > 0);
      turnCredentialsComplete = hasUser && hasCred;
      if (!turnCredentialsComplete) {
        warnings.push(
          'TURN_URL is set, but TURN_USERNAME and/or TURN_CREDENTIAL is missing. Most TURN relays will reject authentication.',
        );
      }
    }
  }

  // REDIS_URL (optional, reserved for future multi-instance scaling; unused in single-instance mode)
  const redisUrlConfigured = Boolean(env.REDIS_URL && env.REDIS_URL.trim().length > 0);
  if (redisUrlConfigured) {
    warnings.push(
      'REDIS_URL is configured, but this release operates in single-instance volatile memory mode and does not connect to Redis.',
    );
  }

  // REPORT_RETENTION_HOURS (runtime, optional, 1–168h, default 24)
  const rawRetention = (env.REPORT_RETENTION_HOURS || '24').trim();
  const parsedRetention = Number(rawRetention);
  let reportRetentionHours = 24;
  if (!Number.isFinite(parsedRetention) || parsedRetention < 1 || parsedRetention > 168) {
    errors.push('REPORT_RETENTION_HOURS must be a number between 1 and 168.');
  } else {
    reportRetentionHours = parsedRetention;
  }

  // TRUST_PROXY_HOPS (runtime, optional, 0–5, default 1 for Render direct; use 2 for Cloudflare -> Render)
  const rawHops = (env.TRUST_PROXY_HOPS ?? '1').trim();
  const trustProxyHops = Number(rawHops);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
    errors.push('TRUST_PROXY_HOPS must be an integer between 0 and 5.');
  }

  // CF_PROXY_ENABLED (runtime, optional; only trust CF-Connecting-IP when explicitly proxied through Cloudflare)
  const cfProxyEnabled = (env.CF_PROXY_ENABLED || '').trim().toLowerCase() === 'true';
  if (cfProxyEnabled && trustProxyHops < 2) {
    warnings.push(
      'CF_PROXY_ENABLED is true while TRUST_PROXY_HOPS < 2. Behind Cloudflare + Render, set TRUST_PROXY_HOPS=2.',
    );
  }

  // GEMINI_API_KEY (runtime secret, optional; only used for explicit opt-in translation)
  const geminiConfigured = Boolean(cleanPlaceholder(env.GEMINI_API_KEY, ['MY_GEMINI_API_KEY']));

  // ADMIN_TOKEN (runtime secret; required & >=32 chars in production, strength-checked whenever set)
  const rawAdminToken = cleanPlaceholder(env.ADMIN_TOKEN, []);
  let adminTokenConfigured = false;
  if (rawAdminToken) {
    const check = validateAdminTokenStrength(rawAdminToken);
    if (!check.ok) {
      errors.push(check.reason || 'ADMIN_TOKEN is too weak.');
    } else {
      adminTokenConfigured = true;
    }
  } else if (isProduction) {
    errors.push('ADMIN_TOKEN is required in production (minimum 32 high-entropy characters).');
  } else {
    warnings.push(
      'ADMIN_TOKEN is not set in development. Admin moderation endpoints remain locked (HTTP 404).',
    );
  }

  // Production advisories (never fail startup for optional zero-budget services)
  if (isProduction) {
    if (!turnConfigured) {
      warnings.push(
        'TURN_URL is not configured. Running in STUN-only P2P + E2EE WebSocket fallback mode; Relay-Only IP privacy mode is unavailable.',
      );
    }
    if (allowedOrigins.length === 0 && !appUrl) {
      warnings.push(
        'ALLOWED_ORIGINS and APP_URL are not set. Origin checks will match Host/X-Forwarded-Host headers only.',
      );
    }
    if (env.NODE_ENV === 'production' && !rawStun) {
      // Defaults are active — purely informational
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid server configuration:\n- ${errors.join('\n- ')}`);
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
    buildTimestamp: (env.BUILD_TIMESTAMP || new Date().toISOString()).trim(),
    geminiConfigured,
    adminTokenConfigured,
    warnings,
  };
}

function normalizeIp(raw: string | undefined): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  // Strip IPv4-mapped IPv6 prefix if present
  if (candidate.startsWith('::ffff:')) {
    const mapped = candidate.slice(7);
    if (net.isIP(mapped) === 4) {
      return mapped;
    }
  }
  return net.isIP(candidate) !== 0 ? candidate : null;
}

/**
 * Extracts a client IP while respecting trusted proxy hop count.
 * Never blindly trusts the leftmost X-Forwarded-For entry (which clients can spoof).
 */
export function extractTrustedClientIp(params: {
  cfConnectingIp?: string | string[];
  xForwardedFor?: string | string[];
  remoteAddress?: string;
  trustProxyHops: number;
  cfProxyEnabled: boolean;
}): string {
  // Only trust CF-Connecting-IP when explicitly configured behind Cloudflare
  if (params.cfProxyEnabled && params.cfConnectingIp) {
    const cfRaw = Array.isArray(params.cfConnectingIp)
      ? params.cfConnectingIp[0]
      : params.cfConnectingIp;
    const cfIp = normalizeIp(cfRaw);
    if (cfIp) return cfIp;
  }

  // Right-to-left selection based on trusted reverse-proxy hop count
  if (params.trustProxyHops > 0 && params.xForwardedFor) {
    const xffHeader = Array.isArray(params.xForwardedFor)
      ? params.xForwardedFor.join(',')
      : params.xForwardedFor;
    const parts = xffHeader
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const idx = Math.max(0, parts.length - params.trustProxyHops);
      const hopIp = normalizeIp(parts[idx]);
      if (hopIp) return hopIp;
    }
  }

  return normalizeIp(params.remoteAddress) || 'unknown';
}

/**
 * Resolves the built Vite dist/ folder whether started via `tsx server.ts`
 * (repo root) or `node dist-server/server.mjs` (nested dist-server/).
 */
export function resolveStaticDistDir(moduleDir: string, cwd = process.cwd()): string {
  const candidates = [
    path.resolve(moduleDir, 'dist'),
    path.resolve(moduleDir, '../dist'),
    path.resolve(cwd, 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return path.basename(moduleDir) === 'dist-server' ? candidates[1] : candidates[0];
}
