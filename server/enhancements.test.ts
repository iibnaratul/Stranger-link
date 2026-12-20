import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { SignalingService } from './signaling';
import { computeCompatibility } from './matchmaking';

const basePrefs = {
  ageBracket: '18-24' as const,
  ageConfirmed18Plus: true,
  mood: 'Curious' as const,
  feeling: 'Calm' as const,
  intention: 'Casual conversation' as const,
  locationMode: 'anywhere' as const,
  countryCode: '',
  region: '',
  language: 'বাংলা' as const,
  interests: [],
  matchingMode: 'mood_compatible' as const,
};

test('Matchmaking prefers same language initially and falls back to anyone after 15s', () => {
  const now = 100_000;
  const bnUser = {
    connectionId: 'c1',
    clientToken: 'tok-bn-111111',
    preferences: { ...basePrefs, language: 'বাংলা' as const },
    blockedTokens: new Set<string>(),
    joinedAt: now,
  };
  const enUser = {
    connectionId: 'c2',
    clientToken: 'tok-en-222222',
    preferences: { ...basePrefs, language: 'English' as const },
    blockedTokens: new Set<string>(),
    joinedAt: now,
  };

  // At t=0, strict language preference prevents mismatch
  const immediate = computeCompatibility(bnUser, enUser, now);
  assert.equal(immediate.compatible, false);

  // At t=15s, language filter relaxes and matches both users
  const after15s = computeCompatibility(bnUser, enUser, now + 15_000);
  assert.equal(after15s.compatible, true);
});

test('Mutual rematch reconnects same pair within 60s and aggregate counters stay privacy-safe', async () => {
  const server = http.createServer();
  const signaling = new SignalingService(24, { resumeGraceMs: 5000, rematchWindowMs: 5000 });
  signaling.attach(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `ws://127.0.0.1:${addr.port}/ws`;
  const origin = `http://127.0.0.1:${addr.port}`;

  const wsA = new WebSocket(baseUrl, { origin });
  const wsB = new WebSocket(baseUrl, { origin });

  try {
    const msgsA: Array<Record<string, unknown>> = [];
    const msgsB: Array<Record<string, unknown>> = [];
    wsA.on('message', (d) => msgsA.push(JSON.parse(d.toString())));
    wsB.on('message', (d) => msgsB.push(JSON.parse(d.toString())));

    await Promise.all([
      new Promise((r) => wsA.on('open', r)),
      new Promise((r) => wsB.on('open', r)),
    ]);

    wsA.send(JSON.stringify({ type: 'queue:join', clientToken: 'rematch-aaa-111', preferences: basePrefs, blockedTokens: [] }));
    wsB.send(JSON.stringify({ type: 'queue:join', clientToken: 'rematch-bbb-222', preferences: basePrefs, blockedTokens: [] }));
    await new Promise((r) => setTimeout(r, 150));

    const matchA = msgsA.find((m) => m.type === 'match:found');
    const matchB = msgsB.find((m) => m.type === 'match:found');
    assert.ok(matchA && matchB);
    const roomId = String(matchA.roomId);

    // Send a relay text message and P2P counter ping -> increments totalMessages without storing content
    wsA.send(JSON.stringify({
      type: 'signal:relay_envelope',
      roomId,
      iv: 'AAAAAAAAAAAA',
      ciphertext: 'BBBBBBBBBBBBBBBBBBBBBBBB',
      channel: 'text',
      seq: 1,
    }));
    wsB.send(JSON.stringify({ type: 'session:counter_msg', roomId }));
    await new Promise((r) => setTimeout(r, 100));

    const counters = signaling.getAggregateCounters();
    assert.equal(counters.totalVisits, 2);
    assert.equal(counters.totalMatches, 1);
    assert.equal(counters.totalMessages, 2);
    assert.ok(counters.peakOnline >= 2);
    assert.equal(JSON.stringify(counters).includes('rematch-aaa'), false);

    // Leave cleanly -> both receive rematch credentials
    wsA.send(JSON.stringify({ type: 'session:leave', roomId, reason: 'leave' }));
    await new Promise((r) => setTimeout(r, 120));

    const endA = msgsA.find((m) => m.type === 'session:ended');
    const endB = msgsB.find((m) => m.type === 'session:ended');
    assert.ok(endA?.rematchId && endA?.rematchToken);
    assert.ok(endB?.rematchId && endB?.rematchToken);

    // Mutual rematch within window: single tap stays SILENT to peer B, waiting only to peer A
    wsA.send(JSON.stringify({ type: 'session:rematch_request', rematchId: endA.rematchId, rematchToken: endA.rematchToken }));
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(msgsA.some((m) => m.type === 'session:rematch_status' && m.status === 'waiting'));
    assert.equal(
      msgsB.some((m) => m.type === 'session:rematch_status'),
      false,
      'Single rematch tap must remain completely silent to the other peer',
    );

    wsB.send(JSON.stringify({ type: 'session:rematch_request', rematchId: endB.rematchId, rematchToken: endB.rematchToken }));
    await new Promise((r) => setTimeout(r, 120));

    const matchesA = msgsA.filter((m) => m.type === 'match:found');
    assert.equal(matchesA.length, 2, 'Mutual rematch should create a second fresh match');
    assert.notEqual(matchesA[1].roomId, roomId, 'Rematch roomId must be fresh');
  } finally {
    wsA.close();
    wsB.close();
    signaling.stop();
    server.close();
  }
});

test('Unexpected disconnect holds room for resume grace window and restores match on valid token', async () => {
  const server = http.createServer();
  const signaling = new SignalingService(24, { resumeGraceMs: 4000, rematchWindowMs: 5000 });
  signaling.attach(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `ws://127.0.0.1:${addr.port}/ws`;
  const origin = `http://127.0.0.1:${addr.port}`;

  const wsA = new WebSocket(baseUrl, { origin });
  const wsB = new WebSocket(baseUrl, { origin });
  let wsB2: WebSocket | null = null;

  try {
    const msgsA: Array<Record<string, unknown>> = [];
    const msgsB: Array<Record<string, unknown>> = [];
    wsA.on('message', (d) => msgsA.push(JSON.parse(d.toString())));
    wsB.on('message', (d) => msgsB.push(JSON.parse(d.toString())));

    await Promise.all([
      new Promise((r) => wsA.on('open', r)),
      new Promise((r) => wsB.on('open', r)),
    ]);

    wsA.send(JSON.stringify({ type: 'queue:join', clientToken: 'resume-aaa-111', preferences: basePrefs, blockedTokens: [] }));
    wsB.send(JSON.stringify({ type: 'queue:join', clientToken: 'resume-bbb-222', preferences: basePrefs, blockedTokens: [] }));
    await new Promise((r) => setTimeout(r, 150));

    const matchB = msgsB.find((m) => m.type === 'match:found');
    assert.ok(matchB?.roomId && matchB?.resumeToken);
    const roomId = String(matchB.roomId);
    const resumeToken = String(matchB.resumeToken);

    // Drop peer B unexpectedly
    wsB.close();
    await new Promise((r) => setTimeout(r, 120));

    assert.ok(msgsA.some((m) => m.type === 'session:peer_reconnecting'));
    assert.equal(signaling.getGlobalStats().activeConversations, 0);

    // Reconnect peer B2 and resume with matching token
    wsB2 = new WebSocket(baseUrl, { origin });
    const msgsB2: Array<Record<string, unknown>> = [];
    wsB2.on('message', (d) => msgsB2.push(JSON.parse(d.toString())));
    await new Promise((r) => wsB2!.on('open', r));

    wsB2.send(JSON.stringify({ type: 'session:resume', roomId, resumeToken }));
    await new Promise((r) => setTimeout(r, 120));

    assert.ok(msgsB2.some((m) => m.type === 'session:resumed' && m.roomId === roomId));
    assert.ok(msgsA.some((m) => m.type === 'session:peer_resumed' && m.roomId === roomId));
    assert.equal(signaling.getGlobalStats().activeConversations, 1);
  } finally {
    wsA.close();
    wsB.close();
    wsB2?.close();
    signaling.stop();
    server.close();
  }
});
