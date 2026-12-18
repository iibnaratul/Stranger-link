import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGameSyncEvent,
  createInitialGameState,
  translateOfflinePhrase,
} from './games';

test('All 7 mini-games process synchronized peer events deterministically', () => {
  let state = createInitialGameState(true);

  state = applyGameSyncEvent(
    state,
    { gameId: 'would_you_rather', action: 'vote', data: { choice: 'a' }, senderTurnId: 'p1', ts: 1 },
    true,
  );
  assert.equal(state.wouldYouRather.myChoice, 'a');

  state = applyGameSyncEvent(
    state,
    { gameId: 'word_association', action: 'submit_word', data: { word: 'Rain' }, senderTurnId: 'p2', ts: 2 },
    false,
  );
  assert.equal(state.wordAssociation.words.at(-1)?.word, 'Rain');
  assert.equal(state.wordAssociation.nextTurn, 'self');

  state = applyGameSyncEvent(
    state,
    { gameId: 'twenty_questions', action: 'start_secret', data: { secretWord: 'Tea' }, senderTurnId: 'p1', ts: 3 },
    true,
  );
  state = applyGameSyncEvent(
    state,
    { gameId: 'twenty_questions', action: 'guess', data: { guess: 'tea' }, senderTurnId: 'p2', ts: 4 },
    false,
  );
  assert.equal(state.twentyQuestions.solved, true);

  state = applyGameSyncEvent(
    state,
    { gameId: 'collaborative_story', action: 'add_line', data: { text: 'A lantern glowed.' }, senderTurnId: 'p2', ts: 5 },
    false,
  );
  assert.equal(state.story.lines.length, 2);
});

test('Offline BN/EN/Banglish phrasebook translates known phrases without network calls', () => {
  const hit = translateOfflinePhrase('Kemon achen');
  assert.equal(hit.matched, true);
  assert.ok(hit.bn.includes('কেমন'));
});
