import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { SignalingService, isOriginAllowed } from './signaling';

test('Origin validation prevents cross-site WebSocket hijacking', () => {
  assert.equal(isOriginAllowed('https://stranger.link', 'stranger.link', undefined), true);
  assert.equal(isOriginAllowed('https://evil-attacker.com', 'stranger.link', undefined), false);
  assert.equal(isOriginAllowed(undefined, 'localhost:3000', undefined), false);
  assert.equal(isOriginAllowed('http://localhost:3000', 'localhost:3000', undefined), true);
});

test('Signaling server blocks cross-origin upgrade, isolates rooms, and detects replay envelopes', async () => {
  const server = http.createServer();
  const signaling = new SignalingService(24);
  signaling.attach(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `ws://127.0.0.1:${addr.port}/ws`;

  // 1. Cross-origin WebSocket upgrade must fail with 403
  await assert.rejects(async () => {
    await new Promise((resolve, reject) => {
      const badWs = new WebSocket(baseUrl, { origin: 'https://malicious.example' });
      badWs.on('open', resolve);
      badWs.on('error', reject);
    });
  });

  // 2. Same-origin two clients join and get matched
  const wsA = new WebSocket(baseUrl, { origin: `http://127.0.0.1:${addr.port}` });
  const wsB = new WebSocket(baseUrl, { origin: `http://127.0.0.1:${addr.port}` });
  const wsC = new WebSocket(baseUrl, { origin: `http://127.0.0.1:${addr.port}` });

  try {
    const msgsA: Array<Record<string, unknown>> = [];
    const msgsC: Array<Record<string, unknown>> = [];

    wsA.on('message', (d) => msgsA.push(JSON.parse(d.toString())));
    wsC.on('message', (d) => msgsC.push(JSON.parse(d.toString())));

    await Promise.all([
      new Promise((r) => wsA.on('open', r)),
      new Promise((r) => wsB.on('open', r)),
      new Promise((r) => wsC.on('open', r)),
    ]);

    const prefs = {
      ageBracket: '18-24',
      ageConfirmed18Plus: true,
      mood: 'Curious',
      feeling: 'Calm',
      intention: 'Casual conversation',
      locationMode: 'anywhere',
      countryCode: '',
      region: '',
      language: 'English',
      interests: [],
      matchingMode: 'mood_compatible',
    };

    wsA.send(JSON.stringify({ type: 'queue:join', clientToken: 'client-aaaa-1111', preferences: prefs, blockedTokens: [] }));
    wsB.send(JSON.stringify({ type: 'queue:join', clientToken: 'client-bbbb-2222', preferences: prefs, blockedTokens: [] }));

    await new Promise((r) => setTimeout(r, 150));

    const matchA = msgsA.find((m) => m.type === 'match:found');
    assert.ok(matchA, 'Peer A should receive match:found');
    const roomId = String(matchA.roomId);

    // 3. Unauthorized third client C attempts to hijack room
    wsC.send(JSON.stringify({ type: 'signal:offer', roomId, sdp: { type: 'offer', sdp: 'fake' } }));
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(msgsC.some((m) => m.type === 'error' && m.code === 'UNAUTHORIZED_ROOM'));

    // 4. Hardened envelope validation & replay sequence check on relay_envelope
    const validIv = 'AAAAAAAAAAAA';
    const validCiphertext = 'BBBBBBBBBBBBBBBBBBBBBBBB';
    wsA.send(JSON.stringify({ type: 'signal:relay_envelope', roomId, iv: 'abc', ciphertext: 'def', channel: 'text', seq: 1 }));
    wsA.send(JSON.stringify({ type: 'signal:relay_envelope', roomId, iv: validIv, ciphertext: validCiphertext, channel: 'text', seq: 0 }));
    wsA.send(JSON.stringify({ type: 'signal:ecdh', roomId, epoch: 1, publicKeyJwk: { kty: 'RSA', n: 'bad' } }));
    wsA.send(JSON.stringify({ type: 'signal:relay_envelope', roomId, iv: validIv, ciphertext: validCiphertext, channel: 'text', seq: 1 }));
    wsA.send(JSON.stringify({ type: 'signal:relay_envelope', roomId, iv: validIv, ciphertext: validCiphertext, channel: 'text', seq: 1 }));
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(msgsA.some((m) => m.type === 'error' && m.code === 'INVALID_RELAY_ENVELOPE'));
    assert.ok(msgsA.some((m) => m.type === 'error' && m.code === 'INVALID_RELAY_SEQ'));
    assert.ok(msgsA.some((m) => m.type === 'error' && m.code === 'INVALID_ECDH_KEY'));
    assert.ok(msgsA.some((m) => m.type === 'error' && m.code === 'REPLAY_DETECTED'));

    // 4b. Operational health endpoint data exposes aggregates only (no IPs or client tokens)
    const opHealth = signaling.getOperationalHealth();
    assert.equal(opHealth.websocket, 'ok');
    assert.equal(opHealth.matchmaking, 'ok');
    assert.equal(typeof opHealth.aggregates.online, 'number');
    assert.equal(typeof opHealth.aggregates.activeConversations, 'number');
    assert.equal(JSON.stringify(opHealth).includes('client-aaaa-1111'), false);
    assert.equal(JSON.stringify(opHealth).includes('127.0.0.1'), false);

    // 5. Abuse report submission
    const reportRes = signaling.submitAbuseReport({
      reason: 'Harassment',
      details: 'Test abuse report',
      roomId,
      selectedEvidence: [{ sender: 'peer', text: 'bad text', createdAt: Date.now() }],
      ipRaw: '127.0.0.1',
    });
    assert.equal(reportRes.ok, true);
    assert.equal(signaling.getReportCountForTests(), 1);
  } finally {
    wsA.close();
    wsB.close();
    wsC.close();
    signaling.stop();
    server.close();
  }
});

test('Live presence counter deduplicates tabs, ignores queue inflation, tracks calls, and exposes no identities', async () => {
  const server = http.createServer();
  const signaling = new SignalingService(24);
  signaling.attach(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `ws://127.0.0.1:${addr.port}/ws`;
  const origin = `http://127.0.0.1:${addr.port}`;

  const wsTab1 = new WebSocket(baseUrl, { origin });
  const wsTab2 = new WebSocket(baseUrl, { origin });
  const wsPeer = new WebSocket(baseUrl, { origin });

  try {
    const msgsTab1: Array<Record<string, unknown>> = [];
    wsTab1.on('message', (d) => msgsTab1.push(JSON.parse(d.toString())));

    await Promise.all([
      new Promise((r) => wsTab1.on('open', r)),
      new Promise((r) => wsTab2.on('open', r)),
      new Promise((r) => wsPeer.on('open', r)),
    ]);

    // Register two tabs with same volatile key, one distinct peer
    const sharedKey = 'aaaa1111bbbb2222cccc3333dddd4444';
    const peerKey = 'eeee5555ffff6666aaaa7777bbbb8888';

    wsTab1.send(JSON.stringify({ type: 'presence:register', presenceKey: sharedKey }));
    wsTab2.send(JSON.stringify({ type: 'presence:register', presenceKey: sharedKey }));
    wsPeer.send(JSON.stringify({ type: 'presence:register', presenceKey: peerKey }));

    await new Promise((r) => setTimeout(r, 350));

    const dedupStats = signaling.getGlobalStats();
    assert.equal(dedupStats.online, 2, 'Two tabs sharing a presence key must count as 1 user');
    assert.deepEqual(Object.keys(dedupStats).sort(), [
      'activeCalls',
      'activeConversations',
      'online',
      'updatedAt',
      'waiting',
    ]);

    // Joining queue must NOT inflate online count
    const prefs = {
      ageBracket: '25-34',
      ageConfirmed18Plus: true,
      mood: 'Calm',
      feeling: 'Relaxed',
      intention: 'Casual conversation',
      locationMode: 'anywhere',
      countryCode: '',
      region: '',
      language: 'English',
      interests: [],
      matchingMode: 'mood_compatible',
    };
    wsTab1.send(JSON.stringify({ type: 'queue:join', clientToken: 'tok-tab1-1111', preferences: prefs, blockedTokens: [] }));
    await new Promise((r) => setTimeout(r, 150));

    const waitingStats = signaling.getGlobalStats();
    assert.equal(waitingStats.online, 2);
    assert.equal(waitingStats.waiting, 1);

    // Match peer with tab1 -> activeConversations becomes 1, waiting becomes 0
    wsPeer.send(JSON.stringify({ type: 'queue:join', clientToken: 'tok-peer-2222', preferences: prefs, blockedTokens: [] }));
    await new Promise((r) => setTimeout(r, 200));

    const matchMsg = msgsTab1.find((m) => m.type === 'match:found');
    assert.ok(matchMsg);
    const roomId = String(matchMsg.roomId);

    const chatStats = signaling.getGlobalStats();
    assert.equal(chatStats.online, 2);
    assert.equal(chatStats.waiting, 0);
    assert.equal(chatStats.activeConversations, 1);

    // Mark call active -> activeCalls becomes 1
    wsTab1.send(JSON.stringify({ type: 'session:call_state', roomId, active: true }));
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(signaling.getGlobalStats().activeCalls, 1);

    // Disconnect peer -> room cleared, activeCalls & activeConversations drop to 0, online drops to 1
    wsPeer.close();
    await new Promise((r) => setTimeout(r, 350));
    const afterDisconnect = signaling.getGlobalStats();
    assert.equal(afterDisconnect.online, 1);
    assert.equal(afterDisconnect.activeConversations, 0);
    assert.equal(afterDisconnect.activeCalls, 0);

    // Close remaining tabs -> online drops to 0
    wsTab1.close();
    wsTab2.close();
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(signaling.getGlobalStats().online, 0);

    // Hello frame must include real stats
    assert.ok(msgsTab1.some((m) => m.type === 'hello' && typeof m.stats === 'object'));
  } finally {
    wsTab1.close();
    wsTab2.close();
    wsPeer.close();
    signaling.stop();
    server.close();
  }
});

