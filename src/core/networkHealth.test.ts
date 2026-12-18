import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LATENCY_THRESHOLDS,
  NetworkHealthTracker,
  classifyLatency,
  computeRollingMedian,
  createInitialNetworkHealthSnapshot,
  formatLatencyLabel,
} from './networkHealth';
import {
  detectPersonalInfoBeforeSend,
  formatElapsedTime,
} from './conversationControls';

test('Initial network health snapshot starts CONNECTING with N/A latency (never 0 ms)', () => {
  const snap = createInitialNetworkHealthSnapshot();
  assert.equal(snap.status, 'CONNECTING');
  assert.equal(snap.latencyMs, null);
  assert.equal(snap.qualityLabel, 'N/A');
  assert.equal(formatLatencyLabel(snap.latencyMs), 'N/A');
});

test('Latency threshold classification matches configured ranges', () => {
  assert.equal(classifyLatency(null, DEFAULT_LATENCY_THRESHOLDS), 'N/A');
  assert.equal(classifyLatency(42, DEFAULT_LATENCY_THRESHOLDS), 'Excellent');
  assert.equal(classifyLatency(79, DEFAULT_LATENCY_THRESHOLDS), 'Excellent');
  assert.equal(classifyLatency(80, DEFAULT_LATENCY_THRESHOLDS), 'Good');
  assert.equal(classifyLatency(150, DEFAULT_LATENCY_THRESHOLDS), 'Good');
  assert.equal(classifyLatency(151, DEFAULT_LATENCY_THRESHOLDS), 'Fair');
  assert.equal(classifyLatency(300, DEFAULT_LATENCY_THRESHOLDS), 'Fair');
  assert.equal(classifyLatency(350, DEFAULT_LATENCY_THRESHOLDS), 'Poor');
});

test('Rolling median smooths isolated latency spikes', () => {
  assert.equal(computeRollingMedian([]), null);
  assert.equal(computeRollingMedian([40]), 40);
  assert.equal(computeRollingMedian([30, 50]), 40);
  assert.equal(computeRollingMedian([40, 42, 45, 900, 44]), 44);
});

test('NetworkHealthTracker measures real ping/pong RTT, ignores unsolicited pongs, and resets cleanly', () => {
  const tracker = new NetworkHealthTracker({
    maxSamples: 5,
    thresholds: DEFAULT_LATENCY_THRESHOLDS,
  });

  tracker.setWsState('connecting');
  assert.equal(tracker.getSnapshot().status, 'CONNECTING');

  tracker.setWsState('open');
  assert.equal(tracker.getSnapshot().status, 'CONNECTED');
  assert.equal(tracker.getSnapshot().latencyMs, null);
  assert.equal(tracker.getSnapshot().qualityLabel, 'N/A');

  // Unsolicited pong must not fabricate latency
  assert.equal(tracker.recordPongReceived(9999, 1200, 1200), false);
  assert.equal(tracker.getSnapshot().latencyMs, null);

  // Record 3 legitimate pings + pongs using monotonic clock
  const samples = [48, 52, 60];
  let mono = 1_000;
  for (let i = 0; i < samples.length; i++) {
    const pingTs = 2_000 + i;
    tracker.recordPingSent(pingTs, mono);
    assert.equal(tracker.recordPongReceived(pingTs, mono + samples[i], 10_000 + mono), true);
    // Duplicate pong for same ID must be ignored
    assert.equal(tracker.recordPongReceived(pingTs, mono + samples[i] + 5, 10_000 + mono), false);
    mono += 1_000;
  }

  const healthy = tracker.getSnapshot();
  assert.equal(healthy.status, 'CONNECTED');
  assert.equal(healthy.latencyMs, 52);
  assert.equal(healthy.qualityLabel, 'Excellent');
  assert.ok(healthy.lastAckAt !== null);

  // Stale ping expires and degrades state to UNSTABLE
  tracker.recordPingSent(3_001, mono);
  assert.equal(tracker.expireStalePings(mono + 9_000, 8_000), true);
  assert.equal(tracker.getSnapshot().status, 'UNSTABLE');
  assert.equal(tracker.getSnapshot().missedPings, 1);

  // Poor latency degrades state to UNSTABLE
  tracker.resetMeasurements();
  tracker.setWsState('open');
  tracker.recordPingSent(4_001, mono);
  tracker.recordPongReceived(4_001, mono + 420, 50_000);
  assert.equal(tracker.getSnapshot().status, 'UNSTABLE');
  assert.equal(tracker.getSnapshot().qualityLabel, 'Poor');

  // Reconnecting shows attempt count
  tracker.setWsState('connecting');
  tracker.setReconnectAttempt(2);
  const reconnecting = tracker.getSnapshot();
  assert.equal(reconnecting.status, 'RECONNECTING');
  assert.equal(reconnecting.reconnectAttempt, 2);

  // Offline marks DISCONNECTED
  tracker.setOffline(true);
  const offline = tracker.getSnapshot();
  assert.equal(offline.status, 'DISCONNECTED');
  assert.equal(offline.offline, true);
});

test('Pre-send personal info detector flags emails, phone numbers, and URLs without blocking casual text', () => {
  assert.equal(detectPersonalInfoBeforeSend('Hello from Dhaka! How is your evening?').detected, false);
  assert.equal(detectPersonalInfoBeforeSend('Reach me at user@example.com').detected, true);
  assert.equal(detectPersonalInfoBeforeSend('My number is +880 1712 345678').detected, true);
  assert.equal(detectPersonalInfoBeforeSend('Check https://example.org/profile').detected, true);
});

test('formatElapsedTime renders mm:ss and hh:mm:ss accurately', () => {
  assert.equal(formatElapsedTime(0), '00:00');
  assert.equal(formatElapsedTime(65), '01:05');
  assert.equal(formatElapsedTime(3661), '01:01:01');
});
