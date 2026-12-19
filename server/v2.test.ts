import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { SignalingService } from './signaling.ts';
import { createDefaultPreferences } from '../src/core/preferences.ts';

function openWs(port: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Origin: `http://127.0.0.1:${port}` },
    });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitForType(ws: WebSocket, type: string, timeoutMs = 4000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error(`Timed out waiting for WS message type=${type}`));
    }, timeoutMs);
    const onMsg = (raw: Buffer | string) => {
      const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
      if (parsed.type === type) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
  });
}

test('SignalingService tracks aggregate v2 wait/duration buckets, skipRate, refCounters, lastRestartAt, and broadcasts server_restarting', async () => {
  const server = http.createServer();
  const signaling = new SignalingService(24);
  signaling.attach(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;

  let wsA: WebSocket | null = null;
  let wsB: WebSocket | null = null;
  try {
    wsA = await openWs(port);
    wsB = await openWs(port);

    wsA.send(JSON.stringify({ type: 'presence:register', presenceKey: 'tab-a-key-12345', ref: 'fb' }));
    wsB.send(JSON.stringify({ type: 'presence:register', presenceKey: 'tab-b-key-12345', ref: 'wa' }));
    // Second register on same socket must NOT double-count ref
    wsA.send(JSON.stringify({ type: 'presence:register', presenceKey: 'tab-a-key-12345', ref: 'group' }));

    const prefs = { ...createDefaultPreferences(true), ageConfirmed18Plus: true };
    const matchPromiseA = waitForType(wsA, 'match:found');
    const matchPromiseB = waitForType(wsB, 'match:found');

    wsA.send(JSON.stringify({
      type: 'queue:join',
      clientToken: 'token_client_a_123456',
      preferences: prefs,
      blockedTokens: [],
    }));
    wsB.send(JSON.stringify({
      type: 'queue:join',
      clientToken: 'token_client_b_123456',
      preferences: prefs,
      blockedTokens: [],
    }));

    const [matchA] = await Promise.all([matchPromiseA, matchPromiseB]);
    const roomId = String(matchA.roomId);
    assert.ok(roomId.length > 5);

    // Leave with reason='next' to record skipRate & chatDurationBuckets
    const endedPromiseB = waitForType(wsB, 'session:ended');
    wsA.send(JSON.stringify({ type: 'session:leave', roomId, reason: 'next' }));
    await endedPromiseB;

    const restartPromiseA = waitForType(wsA, 'session:server_restarting');
    const notified = signaling.broadcastServerRestarting(5);
    assert.equal(notified, 2);
    const restartMsg = await restartPromiseA;
    assert.equal(restartMsg.graceSec, 5);
    assert.match(String(restartMsg.messageBn), /সার্ভার আপডেট হচ্ছে/);

    const health = signaling.getOperationalHealth();
    assert.deepEqual(health.refCounters, { group: 0, fb: 1, wa: 1, other: 0 });
    assert.equal(health.matchWaitBuckets.lt5s, 2);
    assert.equal(health.chatDurationBuckets.lt1m, 1);
    assert.equal(health.skipRate, 1);
    assert.ok(typeof health.lastRestartAt === 'string' && health.lastRestartAt.includes('T'));
    assert.equal(typeof health.addaActive, 'boolean');
  } finally {
    wsA?.close();
    wsB?.close();
    signaling.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
