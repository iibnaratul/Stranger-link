import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchmakingEngine } from './matchmaking';
import { createDefaultPreferences } from '../src/core/preferences';

test('MatchmakingEngine pairs compatible peers, enforces blocklists, and isolates concurrent queue', () => {
  const engine = new MatchmakingEngine();
  const basePrefs = { ...createDefaultPreferences(), ageConfirmed18Plus: true };

  engine.enqueue({
    connectionId: 'c1',
    clientToken: 'tok-111111111111',
    preferences: { ...basePrefs, mood: 'Curious', language: 'English', interests: ['music'] },
    blockedTokens: new Set(),
    joinedAt: 1000,
  });

  engine.enqueue({
    connectionId: 'c2',
    clientToken: 'tok-222222222222',
    preferences: { ...basePrefs, mood: 'Curious', language: 'English', interests: ['music'] },
    blockedTokens: new Set(),
    joinedAt: 1100,
  });

  engine.enqueue({
    connectionId: 'c3',
    clientToken: 'tok-333333333333',
    preferences: { ...basePrefs, mood: 'Relaxed', language: 'বাংলা' },
    blockedTokens: new Set(),
    joinedAt: 1200,
  });

  const matches = engine.findMatches(1500);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].initiator.connectionId, 'c1');
  assert.equal(matches[0].responder.connectionId, 'c2');
  assert.equal(engine.getQueueSize(), 1);

  // Dequeue remaining c3 and record block between tok-1 and tok-2 to verify they never rematch
  engine.dequeue('c3');
  engine.recordBlock('tok-111111111111', 'tok-222222222222');
  engine.enqueue({
    connectionId: 'c1',
    clientToken: 'tok-111111111111',
    preferences: basePrefs,
    blockedTokens: new Set(),
    joinedAt: 2000,
  });
  engine.enqueue({
    connectionId: 'c2',
    clientToken: 'tok-222222222222',
    preferences: basePrefs,
    blockedTokens: new Set(),
    joinedAt: 2100,
  });

  const blockedMatches = engine.findMatches(35_000);
  assert.equal(blockedMatches.length, 0);
});

test('Gradual preference relaxation matches distant preferences after wait threshold', () => {
  const engine = new MatchmakingEngine();
  const basePrefs = { ...createDefaultPreferences(), ageConfirmed18Plus: true };

  engine.enqueue({
    connectionId: 'a1',
    clientToken: 'tok-aaaaaaaaaaaa',
    preferences: { ...basePrefs, ageBracket: '18-24', language: 'English' },
    blockedTokens: new Set(),
    joinedAt: 0,
  });
  engine.enqueue({
    connectionId: 'b1',
    clientToken: 'tok-bbbbbbbbbbbb',
    preferences: { ...basePrefs, ageBracket: '45+', language: 'Arabic' },
    blockedTokens: new Set(),
    joinedAt: 1000,
  });

  // Immediately incompatible
  assert.equal(engine.findMatches(2000).length, 0);
  // After 26 seconds, stage 3 relaxation allows match
  assert.equal(engine.findMatches(26_000).length, 1);
});
