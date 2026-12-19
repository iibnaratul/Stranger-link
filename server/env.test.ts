import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  DEFAULT_STUN_URLS,
  extractTrustedClientIp,
  parseAndValidateEnv,
  resolveStaticDistDir,
} from './env';
import { buildIceServersFromEnv } from './signaling';
import { hasConfiguredTurnServer } from '../src/core/webrtc';

const STRONG_TEST_ADMIN = 'xK9#mP2$vL7@nQ4!wR8&zT5*cB1^yF6%';

test('parseAndValidateEnv applies safe zero-budget STUN-only defaults without requiring optional TURN secrets', () => {
  const cfg = parseAndValidateEnv({ NODE_ENV: 'production', ADMIN_TOKEN: STRONG_TEST_ADMIN });
  assert.equal(cfg.isProduction, true);
  assert.equal(cfg.port, 3000);
  assert.deepEqual(cfg.stunUrls, DEFAULT_STUN_URLS);
  assert.equal(cfg.turnConfigured, false);
  assert.equal(cfg.redisUrlConfigured, false);
  assert.equal(cfg.trustProxyHops, 1);
  assert.equal(cfg.cfProxyEnabled, false);
  assert.equal(cfg.reportRetentionHours, 24);
  assert.ok(cfg.warnings.some((w) => w.includes('STUN-only')));
});

test('parseAndValidateEnv accepts Render + Cloudflare Free origins and never leaks secret values in warnings', () => {
  const superSecret = 'SUPER_SECRET_TURN_CRED_987654';
  const cfg = parseAndValidateEnv({
    NODE_ENV: 'production',
    ADMIN_TOKEN: STRONG_TEST_ADMIN,
    PORT: '10000',
    APP_URL: 'https://chat.example.org',
    ALLOWED_ORIGINS: 'https://chat.example.org, https://stranger-link.onrender.com',
    TRUST_PROXY_HOPS: '2',
    CF_PROXY_ENABLED: 'true',
    TURN_URL: 'turns:turn.example.org:5349',
    TURN_USERNAME: 'relayuser',
    TURN_CREDENTIAL: superSecret,
  });
  assert.equal(cfg.port, 10000);
  assert.equal(cfg.appUrl, 'https://chat.example.org');
  assert.deepEqual(cfg.allowedOrigins, [
    'https://chat.example.org',
    'https://stranger-link.onrender.com',
  ]);
  assert.equal(cfg.turnConfigured, true);
  assert.equal(cfg.turnCredentialsComplete, true);
  assert.equal(JSON.stringify(cfg).includes(superSecret), false);
});

test('parseAndValidateEnv fails fast on invalid PORT, ALLOWED_ORIGINS, STUN_URLS, TURN_URL, and never prints secrets', () => {
  assert.throws(
    () => parseAndValidateEnv({ PORT: '99999' }),
    /PORT must be an integer/,
  );
  assert.throws(
    () => parseAndValidateEnv({ ALLOWED_ORIGINS: 'not-a-url' }),
    /ALLOWED_ORIGINS/,
  );
  assert.throws(
    () => parseAndValidateEnv({ STUN_URLS: 'http://wrong.example' }),
    /stun: or stuns:/,
  );
  assert.throws(
    () => parseAndValidateEnv({ TURN_URL: 'https://wrong.example', TURN_CREDENTIAL: 'TOPSECRET' }),
    (err: Error) => err.message.includes('turn: or turns:') && !err.message.includes('TOPSECRET'),
  );
  assert.throws(
    () => parseAndValidateEnv({ TRUST_PROXY_HOPS: '10' }),
    /TRUST_PROXY_HOPS/,
  );
  assert.throws(
    () => parseAndValidateEnv({ NODE_ENV: 'production' }),
    /ADMIN_TOKEN is required/,
  );
  assert.throws(
    () => parseAndValidateEnv({ NODE_ENV: 'development', ADMIN_TOKEN: 'short-weak' }),
    /at least 32/,
  );
});

test('extractTrustedClientIp ignores spoofed leftmost X-Forwarded-For and honors Cloudflare header only when enabled', () => {
  // Direct Render (1 hop): rightmost entry is added by Render; leftmost is attacker-spoofable
  assert.equal(
    extractTrustedClientIp({
      xForwardedFor: '9.9.9.9, 203.0.113.10',
      cfConnectingIp: '1.1.1.1',
      trustProxyHops: 1,
      cfProxyEnabled: false,
    }),
    '203.0.113.10',
  );

  // Behind Cloudflare -> Render (2 hops) with CF_PROXY_ENABLED=true
  assert.equal(
    extractTrustedClientIp({
      xForwardedFor: '9.9.9.9, 198.51.100.7, 172.70.1.5',
      cfConnectingIp: '198.51.100.7',
      trustProxyHops: 2,
      cfProxyEnabled: true,
    }),
    '198.51.100.7',
  );

  // Invalid CF-Connecting-IP falls back safely to right-to-left XFF hop
  assert.equal(
    extractTrustedClientIp({
      xForwardedFor: '9.9.9.9, 198.51.100.7, 172.70.1.5',
      cfConnectingIp: 'invalid-ip',
      trustProxyHops: 2,
      cfProxyEnabled: true,
    }),
    '198.51.100.7',
  );
});

test('STUN-only ICE server configuration accurately reports no TURN server configured', () => {
  const stunOnly = buildIceServersFromEnv({ STUN_URLS: 'stun:stun.l.google.com:19302' });
  assert.equal(hasConfiguredTurnServer(stunOnly), false);

  const withTurn = buildIceServersFromEnv({
    STUN_URLS: 'stun:stun.l.google.com:19302',
    TURN_URL: 'turns:turn.example.org:5349',
  });
  assert.equal(hasConfiguredTurnServer(withTurn), true);
});

test('resolveStaticDistDir resolves dist/ cleanly from nested dist-server directory', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-dist-test-'));
  try {
    const fakeDist = path.join(tmpRoot, 'dist');
    const fakeDistServer = path.join(tmpRoot, 'dist-server');
    fs.mkdirSync(fakeDist, { recursive: true });
    fs.mkdirSync(fakeDistServer, { recursive: true });
    fs.writeFileSync(path.join(fakeDist, 'index.html'), '<!doctype html>');
    assert.equal(resolveStaticDistDir(fakeDistServer, tmpRoot), fakeDist);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
