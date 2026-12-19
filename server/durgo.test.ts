import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
  ADMIN_LOCKOUT_THRESHOLD,
  ADMIN_SESSION_TTL_MS,
  DurgoGuard,
  detectAttackPayload,
  validateAdminTokenStrength,
  validateStrictObject,
} from './durgo';
import { IsolatedMediaStore, sanitizeUploadedImageDataUrl } from './mediaSanitizer';
import { SignalingService } from './signaling';
import { createAppServer } from '../server';

const STRONG_TOKEN = 'K8#vN2$mQ9@pL4!wR7&zT1*cB6^yF3%x';

// Helper to compute CRC32 for building valid synthetic PNG chunks
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeMinimalPngWithTextMetadata(commentText: string): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0); // width 1
  ihdr.writeUInt32BE(1, 4); // height 1
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const tEXt = makePngChunk('tEXt', Buffer.from(`Comment\0${commentText}`, 'latin1'));
  const idat = makePngChunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0]));
  const iend = makePngChunk('IEND', Buffer.alloc(0));
  return Buffer.concat([sig, makePngChunk('IHDR', ihdr), tEXt, idat, iend]);
}

test('DURGO enforces strong 32+ char ADMIN_TOKEN, 5-fail lockout, canary trap, and IP-bound cookies', () => {
  assert.equal(validateAdminTokenStrength('').ok, false);
  assert.equal(validateAdminTokenStrength('too-short').ok, false);
  assert.equal(validateAdminTokenStrength('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa').ok, false);
  assert.equal(validateAdminTokenStrength('password-password-password-password-1234').ok, false);
  assert.equal(validateAdminTokenStrength(STRONG_TOKEN).ok, true);

  const durgo = new DurgoGuard(undefined, 1_000_000);
  const ipHash = durgo.hashIp('203.0.113.5');
  const otherIp = durgo.hashIp('198.51.100.9');

  // 5 consecutive failures trigger 15-min lockout + exponential backoff
  for (let i = 0; i < ADMIN_LOCKOUT_THRESHOLD; i += 1) {
    const res = durgo.authenticateAdminRequest({
      authHeader: 'Bearer wrong-token-value',
      cookieHeader: undefined,
      configuredToken: STRONG_TOKEN,
      ipHash,
      now: 1_000_000 + i * 100,
    });
    assert.equal(res.ok, false);
    if (i === ADMIN_LOCKOUT_THRESHOLD - 1) {
      assert.equal(res.lockedOut, true);
    }
  }
  assert.equal(durgo.isAdminLockedOut(ipHash, 1_000_500), true);
  // Valid token rejected while locked out
  const locked = durgo.authenticateAdminRequest({
    authHeader: `Bearer ${STRONG_TOKEN}`,
    cookieHeader: undefined,
    configuredToken: STRONG_TOKEN,
    ipHash,
    now: 1_000_600,
  });
  assert.equal(locked.ok, false);

  // Canary token triggers instant 60-min lockout + aggregate alert counter
  const canaryIp = durgo.hashIp('192.0.2.44');
  const canaryAttempt = durgo.authenticateAdminRequest({
    authHeader: `Bearer ${durgo.canaryToken}`,
    cookieHeader: undefined,
    configuredToken: STRONG_TOKEN,
    ipHash: canaryIp,
    now: 2_000_000,
  });
  assert.equal(canaryAttempt.ok, false);
  assert.equal(canaryAttempt.lockedOut, true);
  assert.equal(durgo.getSecurityCounters().canaryTriggers, 1);

  // IP-bound short-lived cookie session
  const sess = durgo.createAdminSession(otherIp, 2_000_000);
  assert.equal(durgo.verifyAdminSessionCookie(sess.id, otherIp, 2_001_000), true);
  assert.equal(durgo.verifyAdminSessionCookie(sess.id, ipHash, 2_001_000), false);
  assert.equal(durgo.verifyAdminSessionCookie(sess.id, otherIp, 2_000_000 + ADMIN_SESSION_TTL_MS + 1), false);
});

test('DURGO rejects unknown fields, prototype pollution, NoSQL operators, and injection payloads', () => {
  const schema = {
    text: { type: 'string' as const, required: true, minLength: 1, maxLength: 100 },
    flag: { type: 'boolean' as const },
  };
  assert.equal(validateStrictObject({ text: 'hello', flag: true }, schema).ok, true);
  assert.equal(validateStrictObject({ text: 'hello', extra: 1 }, schema).ok, false);
  assert.equal(validateStrictObject({ text: 'hello', $ne: '' }, schema).ok, false);
  const protoObj = JSON.parse('{"text":"hi","__proto__":{"polluted":true}}');
  assert.equal(validateStrictObject(protoObj, schema).ok, false);

  assert.ok(detectAttackPayload('<script>alert(1)</script>'));
  assert.ok(detectAttackPayload("' OR '1'='1"));
  assert.ok(detectAttackPayload('../../etc/passwd'));
  assert.ok(detectAttackPayload('; cat /etc/passwd'));
  assert.equal(detectAttackPayload('রাত জেগে তারা দেখছি আজ।'), null);
});

test('Media sanitizer strips PNG metadata chunks, rejects polyglot payloads, and isolates filenames', () => {
  const cleanPng = makeMinimalPngWithTextMetadata('GPS_SECRET_EXIF_DATA');
  const res = sanitizeUploadedImageDataUrl(`data:image/png;base64,${cleanPng.toString('base64')}`);
  assert.equal(res.ok, true);
  assert.ok(res.buffer);
  assert.equal(res.buffer!.toString('latin1').includes('GPS_SECRET_EXIF_DATA'), false);

  // Polyglot: trailing PHP payload after IEND must be rejected
  const polyglot = Buffer.concat([cleanPng, Buffer.from('<?php system($_GET["c"]); ?>', 'ascii')]);
  const badRes = sanitizeUploadedImageDataUrl(`data:image/png;base64,${polyglot.toString('base64')}`);
  assert.equal(badRes.ok, false);

  // Isolated store rejects traversal filenames and accepts random hex filenames only
  const store = new IsolatedMediaStore();
  const fname = store.store('image/png', 'png', res.buffer!, 60_000);
  assert.match(fname, /^m_[a-f0-9]{32}\.png$/);
  assert.ok(store.get(fname));
  assert.equal(store.get('../../etc/passwd'), null);
});

test('DURGO Proof-of-Work challenge, expiring feed cursor, and rotating IP salt', () => {
  const durgo = new DurgoGuard(undefined, 1_000_000);
  const h1 = durgo.hashIp('203.0.113.10', 1_000_000);
  const h2 = durgo.hashIp('203.0.113.10', 1_000_000 + 25 * 60 * 60 * 1000);
  assert.notEqual(h1, h2, 'IP hash must rotate with daily salt');

  // Proof-of-work valid solve + replay rejection
  const ch = durgo.createPowChallenge('post', 2, 1_000_000);
  let sol = '';
  for (let i = 0; i < 10_000; i += 1) {
    const cand = i.toString(36);
    const digest = crypto.createHash('sha256').update(`${ch.nonce}:${cand}`).digest('hex');
    if (digest.startsWith('00')) {
      sol = cand;
      break;
    }
  }
  assert.ok(sol);
  assert.equal(durgo.verifyPowSolution(ch.id, sol, 'post', 1_001_000), true);
  assert.equal(durgo.verifyPowSolution(ch.id, sol, 'post', 1_001_000), false, 'PoW must be one-time use');

  // Expiring feed pagination cursor
  const cursor = durgo.issueFeedCursor(5_000_000, 2_000_000);
  assert.equal(durgo.verifyFeedCursor(cursor, h2, 2_001_000).ok, true);
  assert.equal(durgo.verifyFeedCursor(cursor, h2, 2_000_000 + 6 * 60 * 1000).ok, false);
  assert.equal(durgo.verifyFeedCursor(`${cursor}tamper`, h2, 2_001_000).ok, false);
  assert.ok(durgo.getSecurityCounters().scrapePatterns >= 1);
});

test('WebSocket signaling throttles message floods and blocks prototype pollution keys', async () => {
  const server = http.createServer();
  const signaling = new SignalingService(24);
  signaling.attach(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const origin = `http://127.0.0.1:${port}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
  const received: Array<Record<string, unknown>> = [];

  try {
    await new Promise((r) => ws.on('open', r));
    ws.on('message', (d) => received.push(JSON.parse(d.toString())));

    ws.send('{"type":"ping","__proto__":{"x":1}}');
    for (let i = 0; i < 95; i += 1) {
      ws.send(JSON.stringify({ type: 'ping', ts: i }));
    }
    await new Promise((r) => setTimeout(r, 250));

    assert.ok(received.some((m) => m.code === 'INVALID_PAYLOAD'));
    assert.ok(received.some((m) => m.code === 'RATE_LIMITED'));
    assert.ok(signaling.durgo.getSecurityCounters().wsRateLimited >= 1);
  } finally {
    ws.close();
    signaling.stop();
    server.close();
  }
});

test('Production HTTP server serves strict CSP (no unsafe-inline scripts), honeypot decoys, uniform admin 404, and security counters', async () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    ADMIN_TOKEN: process.env.ADMIN_TOKEN,
  };
  process.env.NODE_ENV = 'production';
  process.env.ADMIN_TOKEN = STRONG_TOKEN;

  const { server, signaling } = await createAppServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Health endpoint + strict security headers on standalone production domain
    const healthRes = await fetch(`${base}/api/health`, {
      headers: { 'X-Forwarded-Host': 'chat.example.org' },
    });
    assert.equal(healthRes.status, 200);
    const csp = healthRes.headers.get('content-security-policy') || '';
    const directives = Object.fromEntries(
      csp.split(';').map((part) => {
        const trimmed = part.trim();
        const sp = trimmed.indexOf(' ');
        return sp === -1 ? [trimmed, ''] : [trimmed.slice(0, sp), trimmed.slice(sp + 1)];
      }),
    );
    assert.equal(directives['script-src'], "'self'");
    assert.equal(directives['style-src'], "'self' https://fonts.googleapis.com");
    assert.equal(directives['frame-ancestors'], "'none'");
    assert.ok(csp.includes("require-trusted-types-for 'script'"));
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-powered-by'), null);

    // 1b. AI Studio *.run.app preview host allows embedding inside AI Studio iframe
    const previewRes = await fetch(`${base}/api/health`, {
      headers: { 'X-Forwarded-Host': 'ais-dev-preview.asia-southeast1.run.app' },
    });
    assert.equal(previewRes.headers.get('x-frame-options'), null);
    assert.ok((previewRes.headers.get('content-security-policy') || '').includes('https://aistudio.google.com'));

    // 2. Honeypot decoy returns Bangla "ধরা পড়েছো" and increments honeypotHits
    const hpRes = await fetch(`${base}/admin`, { headers: { 'User-Agent': 'durgo-test-browser/1.0' } });
    assert.equal(hpRes.status, 404);
    const hpHtml = await hpRes.text();
    assert.ok(hpHtml.includes('ধরা পড়েছো'));

    // 3. Decoy /.env plants canary token
    const envRes = await fetch(`${base}/.env`, { headers: { 'User-Agent': 'durgo-test-browser/1.0' } });
    const envText = await envRes.text();
    assert.ok(envText.includes('sl_canary_'));

    // 4. SQLi/XSS/path traversal probe blocked on /api
    const sqliRes = await fetch(`${base}/api/feed/posts?q=%27%20OR%20%271%27=%271`, {
      headers: { 'User-Agent': 'durgo-test-browser/1.0' },
    });
    assert.equal(sqliRes.status, 400);

    // 5. Wrong admin path vs wrong admin token return identical 404 JSON shape + timing floor
    const t0 = Date.now();
    const wrongPathRes = await fetch(`${base}/api/admin/nonexistent`, {
      headers: { 'User-Agent': 'durgo-test-browser/1.0' },
    });
    const wrongPathMs = Date.now() - t0;
    const wrongPathBody = await wrongPathRes.json();

    const t1 = Date.now();
    const wrongTokRes = await fetch(`${base}/api/admin/moderation`, {
      headers: { Authorization: 'Bearer wrong-token-value', 'User-Agent': 'durgo-test-browser/1.0' },
    });
    const wrongTokMs = Date.now() - t1;
    const wrongTokBody = await wrongTokRes.json();

    assert.equal(wrongPathRes.status, 404);
    assert.equal(wrongTokRes.status, 404);
    assert.deepEqual(wrongPathBody, wrongTokBody);
    assert.ok(wrongPathMs >= 65 && wrongTokMs >= 65);

    // 6. Health reflects aggregate security counters cleanly with zero raw IPs or secrets
    const healthData = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
    assert.ok(Number(healthData.honeypotHits) >= 2);
    assert.ok(Number(healthData.blockedPayloads) >= 1);
    assert.ok(Number(healthData.authFailures) >= 1);
    assert.equal(JSON.stringify(healthData).includes(STRONG_TOKEN), false);
    assert.equal(JSON.stringify(healthData).includes('127.0.0.1'), false);
    assert.equal(healthData.version, undefined);
  } finally {
    signaling.stop();
    server.close();
    process.env.NODE_ENV = prevEnv.NODE_ENV;
    process.env.ADMIN_TOKEN = prevEnv.ADMIN_TOKEN;
  }
});
