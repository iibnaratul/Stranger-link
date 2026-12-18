import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PresenceTracker,
  InMemoryPresenceAdapter,
  buildRedisInstanceKey,
  sanitizePresenceKey,
} from './presence';
import type { GlobalPresenceStats } from '../src/core/types';

test('PresenceTracker deduplicates multiple tabs sharing a volatile presence key', () => {
  const tracker = new PresenceTracker(30_000);
  const sharedKey = 'abcdef0123456789abcdef0123456789';

  tracker.register('conn-1', sharedKey, 1000);
  assert.equal(tracker.getOnlineCount(), 1);
  assert.equal(tracker.getSocketCount(), 1);

  // Second tab in same browser context registers same key
  tracker.register('conn-2', sharedKey, 1500);
  assert.equal(tracker.getOnlineCount(), 1);
  assert.equal(tracker.getSocketCount(), 2);

  // Closing one tab keeps user online
  tracker.unregister('conn-1');
  assert.equal(tracker.getOnlineCount(), 1);
  assert.equal(tracker.getSocketCount(), 1);

  // Closing last tab decrements online count to zero
  tracker.unregister('conn-2');
  assert.equal(tracker.getOnlineCount(), 0);
  assert.equal(tracker.getSocketCount(), 0);
});

test('PresenceTracker prevents duplicate counts during reconnect and counts distinct keys separately', () => {
  const tracker = new PresenceTracker(30_000);
  const keyA = '1111111111111111aaaaaaaabbbbbbbb';
  const keyB = '2222222222222222ccccccccdddddddd';

  tracker.register('conn-a1', keyA, 1000);
  tracker.register('conn-b1', keyB, 1000);
  assert.equal(tracker.getOnlineCount(), 2);

  // Reconnect registers new socket with same key before old socket finishes closing
  tracker.register('conn-a2', keyA, 1200);
  assert.equal(tracker.getOnlineCount(), 2);
  tracker.unregister('conn-a1');
  assert.equal(tracker.getOnlineCount(), 2);

  // Reassigning a connection's key cleanly moves it out of the old group
  tracker.register('conn-a2', '3333333333333333eeeeeeeeffffffff', 1300);
  assert.equal(tracker.getOnlineCount(), 2);
});

test('sanitizePresenceKey rejects short, malformed, or non-string keys', () => {
  assert.equal(sanitizePresenceKey('short', 'c99'), 'conn_c99');
  assert.equal(sanitizePresenceKey('bad key with spaces!!@@##', 'c99'), 'conn_c99');
  assert.equal(sanitizePresenceKey(12345, 'c99'), 'conn_c99');
  assert.equal(sanitizePresenceKey('valid_token_1234567890', 'c99'), 'valid_token_1234567890');
});

test('PresenceTracker detects stale connections past TTL without dropping fresh ones', () => {
  const tracker = new PresenceTracker(10_000);
  tracker.register('fresh', 'aaaaaaaaaaaaaaaa1111111111111111', 20_000);
  tracker.register('stale', 'bbbbbbbbbbbbbbbb2222222222222222', 1_000);

  tracker.heartbeat('fresh', 25_000);
  const stale = tracker.collectStaleConnections(26_000);
  assert.deepEqual(stale, ['stale']);
});

test('PresenceTracker computes exact aggregate stats, tracks calls, and suppresses unchanged broadcasts', () => {
  const tracker = new PresenceTracker(30_000);
  tracker.register('c1', 'aaaaaaaaaaaaaaaa0000000000000001', 100);
  tracker.register('c2', 'bbbbbbbbbbbbbbbb0000000000000002', 100);

  assert.equal(tracker.setRoomCallActive('room-1', true), true);
  assert.equal(tracker.setRoomCallActive('room-1', true), false);

  const stats1 = tracker.computeStats(0, 1, 500);
  assert.deepEqual(stats1, {
    online: 2,
    waiting: 0,
    activeConversations: 1,
    activeCalls: 1,
    updatedAt: 500,
  });
  assert.equal(tracker.hasChanged(stats1), true);
  tracker.markEmitted(stats1);

  // Only updatedAt changed — should suppress broadcast
  const statsSame = tracker.computeStats(0, 1, 900);
  assert.equal(tracker.hasChanged(statsSame), false);

  // Clearing room clears active call
  assert.equal(tracker.clearRoom('room-1'), true);
  const statsAfter = tracker.computeStats(1, 0, 1000);
  assert.equal(statsAfter.activeCalls, 0);
  assert.equal(statsAfter.waiting, 1);
  assert.equal(tracker.hasChanged(statsAfter), true);
});

test('InMemoryPresenceAdapter publishes aggregate stats and Redis key helper uses instance namespace', async () => {
  const adapter = new InMemoryPresenceAdapter();
  const received: GlobalPresenceStats[] = [];
  const unsub = adapter.subscribeStats((s) => received.push(s));

  const payload: GlobalPresenceStats = {
    online: 5,
    waiting: 2,
    activeConversations: 1,
    activeCalls: 0,
    updatedAt: Date.now(),
  };
  await adapter.publishStats(payload);
  unsub();
  await adapter.publishStats({ ...payload, online: 6 });

  assert.equal(received.length, 1);
  assert.equal(received[0].online, 5);
  assert.equal(buildRedisInstanceKey('node-a'), 'strangerlink:presence:instance:node-a');
});
