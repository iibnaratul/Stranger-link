import React, { useEffect, useRef, useState } from 'react';
import { Gamepad2, Languages, Sparkles, Trash2, X } from 'lucide-react';
import {
  BANGLA_ICEBREAKERS,
  DEEP_PROMPTS,
  FUNNY_QUESTIONS,
  ICEBREAKERS,
  QUIET_SUGGESTIONS,
  RANDOM_TOPICS,
  TRUTH_OR_DARE_SAFE,
  WOULD_YOU_RATHER_PROMPTS,
  getDailyTheme,
  translateOfflinePhrase,
  type MiniGameState,
} from '../core/games';
import type { GameId } from '../core/types';

interface GamesPanelProps {
  gameState: MiniGameState;
  allowCloudTranslation: boolean;
  onSelectGame: (id: GameId | null) => void;
  onGameAction: (gameId: GameId, action: string, data: Record<string, unknown>) => void;
  onInsertPrompt: (text: string) => void;
  onClose: () => void;
}

const GAME_LIST: Array<{ id: GameId; title: string }> = [
  { id: 'would_you_rather', title: 'Would You Rather' },
  { id: 'truth_or_dare', title: 'Truth or Dare' },
  { id: 'twenty_questions', title: '20 Questions' },
  { id: 'word_association', title: 'Word Association' },
  { id: 'guess_drawing', title: 'Guess the Drawing' },
  { id: 'two_truths_lie', title: 'Two Truths & a Lie' },
  { id: 'collaborative_story', title: 'Story Builder' },
];

export const GamesPanel: React.FC<GamesPanelProps> = ({
  gameState,
  allowCloudTranslation,
  onSelectGame,
  onGameAction,
  onInsertPrompt,
  onClose,
}) => {
  const [tab, setTab] = useState<'games' | 'assistant' | 'language'>('games');
  const [wordInput, setWordInput] = useState('');
  const [secretInput, setSecretInput] = useState('');
  const [questionInput, setQuestionInput] = useState('');
  const [guessInput, setGuessInput] = useState('');
  const [storyInput, setStoryInput] = useState('');
  const [drawPromptInput, setDrawPromptInput] = useState('Lantern');
  const [drawGuessInput, setDrawGuessInput] = useState('');
  const [ttlStatements, setTtlStatements] = useState(['', '', '']);
  const [ttlLieIdx, setTtlLieIdx] = useState(0);

  // Language tool state
  const [transInput, setTransInput] = useState('');
  const [transTarget, setTransTarget] = useState<'English' | 'বাংলা'>('English');
  const [transResult, setTransResult] = useState('');
  const [cloudConsentChecked, setCloudConsentChecked] = useState(false);

  // Drawing canvas
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg-deep').trim() || '#080a14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    for (const s of gameState.guessDrawing.strokes) {
      ctx.strokeStyle = s.color || getComputedStyle(document.documentElement).getPropertyValue('--accent-connection').trim() || '#7c8cff';
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
  }, [gameState.guessDrawing.strokes, gameState.activeGame]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (gameState.guessDrawing.drawer !== 'self') return;
    const pt = getCanvasPoint(e);
    drawingRef.current = { active: true, x: pt.x, y: pt.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current.active || gameState.guessDrawing.drawer !== 'self') return;
    const pt = getCanvasPoint(e);
    onGameAction('guess_drawing', 'stroke', {
      x1: drawingRef.current.x,
      y1: drawingRef.current.y,
      x2: pt.x,
      y2: pt.y,
      color: getComputedStyle(document.documentElement).getPropertyValue('--accent-connection').trim() || '#7c8cff',
    });
    drawingRef.current.x = pt.x;
    drawingRef.current.y = pt.y;
  };

  const handlePointerUp = () => {
    drawingRef.current.active = false;
  };

  const runTranslation = async () => {
    if (!transInput.trim()) return;
    const offline = translateOfflinePhrase(transInput);
    if (offline.matched) {
      setTransResult(`${offline.bn} · ${offline.banglish} · ${offline.en}`);
      return;
    }
    if (!allowCloudTranslation || !cloudConsentChecked) {
      setTransResult(
        `${offline.bn} — Enable cloud translation consent above to translate arbitrary phrases.`,
      );
      return;
    }
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-StrangerLink-Client': '1' },
        body: JSON.stringify({
          text: transInput,
          targetLang: transTarget,
          explicitConsent: true,
        }),
      });
      const data = await res.json();
      setTransResult(data.translated || data.error || 'Translation unavailable.');
    } catch {
      setTransResult('Translation request failed.');
    }
  };

  const currentWyr =
    WOULD_YOU_RATHER_PROMPTS[gameState.wouldYouRather.promptIndex % WOULD_YOU_RATHER_PROMPTS.length];

  return (
    <section
      aria-label="Conversation Games and Tools"
      className="rounded-2xl border border-white/10 bg-[var(--surface)] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('games')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium min-h-[40px] ${
              tab === 'games' ? 'bg-[var(--accent-connection)] text-[var(--text-on-accent)]' : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />
            Mini-Games
          </button>
          <button
            type="button"
            onClick={() => setTab('assistant')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium min-h-[40px] ${
              tab === 'assistant' ? 'bg-[var(--accent-connection)] text-[var(--text-on-accent)]' : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Prompts
          </button>
          <button
            type="button"
            onClick={() => setTab('language')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium min-h-[40px] ${
              tab === 'language' ? 'bg-[var(--accent-connection)] text-[var(--text-on-accent)]' : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <Languages className="h-3.5 w-3.5" aria-hidden="true" />
            BN/EN Tools
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close games and tools drawer"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {tab === 'games' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {GAME_LIST.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onSelectGame(g.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium min-h-[36px] ${
                  gameState.activeGame === g.id
                    ? 'border-blue-500 bg-blue-500/20 text-white'
                    : 'border-white/10 bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                {g.title}
              </button>
            ))}
          </div>

          {!gameState.activeGame && (
            <p className="text-xs text-[var(--text-muted)]">
              Pick any mini-game above—updates synchronize encrypted over your live peer connection.
            </p>
          )}

          {gameState.activeGame === 'would_you_rather' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Would You Rather</h3>
                <button
                  type="button"
                  onClick={() =>
                    onGameAction('would_you_rather', 'next_prompt', {
                      promptIndex: gameState.wouldYouRather.promptIndex + 1,
                    })
                  }
                  className="text-xs text-[var(--accent-connection)] hover:underline"
                >
                  Next Prompt
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(['a', 'b'] as const).map((choice) => {
                  const picked = gameState.wouldYouRather.myChoice === choice;
                  const peerPicked = gameState.wouldYouRather.peerChoice === choice;
                  return (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => onGameAction('would_you_rather', 'vote', { choice })}
                      className={`rounded-xl border p-3 text-left text-xs transition-colors min-h-[48px] ${
                        picked
                          ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/20 text-[var(--text-primary)]'
                          : 'border-white/10 bg-[var(--surface)] text-[var(--text-primary)] hover:border-white/25'
                      }`}
                    >
                      <span className="block font-medium">{currentWyr[choice]}</span>
                      {gameState.wouldYouRather.myChoice && peerPicked && (
                        <span className="mt-1 block text-[11px] text-blue-300">Stranger picked this</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {gameState.activeGame === 'truth_or_dare' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Safe Truth or Dare</h3>
                <span className="text-xs text-[var(--text-muted)]">
                  Turn: {gameState.truthOrDare.turn === 'self' ? 'Your turn' : 'Stranger turn'}
                </span>
              </div>
              {gameState.truthOrDare.prompt && (
                <p className="rounded-lg bg-[var(--surface)] p-3 text-xs text-[var(--text-primary)]">
                  <strong>{gameState.truthOrDare.currentType?.toUpperCase()}:</strong>{' '}
                  {gameState.truthOrDare.prompt}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const p =
                      TRUTH_OR_DARE_SAFE.truths[
                        Math.floor(Math.random() * TRUTH_OR_DARE_SAFE.truths.length)
                      ];
                    onGameAction('truth_or_dare', 'pick', { kind: 'truth', prompt: p });
                  }}
                  className="rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)] min-h-[40px]"
                >
                  Draw Truth
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p =
                      TRUTH_OR_DARE_SAFE.dares[
                        Math.floor(Math.random() * TRUTH_OR_DARE_SAFE.dares.length)
                      ];
                    onGameAction('truth_or_dare', 'pick', { kind: 'dare', prompt: p });
                  }}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white min-h-[40px]"
                >
                  Draw Safe Dare
                </button>
              </div>
            </div>
          )}

          {gameState.activeGame === 'twenty_questions' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">20 Questions</h3>
                <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  {gameState.twentyQuestions.questionsUsed}/20 used
                </span>
              </div>
              {!gameState.twentyQuestions.role && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={secretInput}
                    onChange={(e) => setSecretInput(e.target.value)}
                    placeholder="Set secret noun (e.g., Monsoon)..."
                    className="flex-1 rounded-xl border border-white/15 bg-[var(--surface)] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!secretInput.trim()) return;
                      onGameAction('twenty_questions', 'start_secret', { secretWord: secretInput.trim() });
                      setSecretInput('');
                    }}
                    className="rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)]"
                  >
                    Start Round
                  </button>
                </div>
              )}

              {gameState.twentyQuestions.role === 'setter' && (
                <p className="text-xs text-[var(--accent-connection-hover)]">
                  Your secret word: <strong>{gameState.twentyQuestions.secretWord}</strong>
                </p>
              )}

              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {gameState.twentyQuestions.history.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface)] px-3 py-2 text-xs"
                  >
                    <span className="text-[var(--text-primary)]">{item.q}</span>
                    {item.answer ? (
                      <span className="font-semibold uppercase text-blue-300">{item.answer}</span>
                    ) : gameState.twentyQuestions.role === 'setter' ? (
                      <div className="flex gap-1">
                        {(['yes', 'no', 'maybe'] as const).map((ans) => (
                          <button
                            key={ans}
                            type="button"
                            onClick={() =>
                              onGameAction('twenty_questions', 'answer', { index: idx, answer: ans })
                            }
                            className="rounded bg-white/10 px-2 py-0.5 text-[11px] text-white hover:bg-[var(--accent-connection)]"
                          >
                            {ans}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[var(--text-muted)]">pending</span>
                    )}
                  </div>
                ))}
              </div>

              {gameState.twentyQuestions.solved && (
                <p className="text-xs font-semibold text-emerald-400">Solved! Round complete.</p>
              )}

              {gameState.twentyQuestions.role === 'guesser' && !gameState.twentyQuestions.solved && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={questionInput}
                      onChange={(e) => setQuestionInput(e.target.value)}
                      placeholder="Ask yes/no question..."
                      className="flex-1 rounded-xl border border-white/15 bg-[var(--surface)] px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!questionInput.trim()) return;
                        onGameAction('twenty_questions', 'ask', { question: questionInput.trim() });
                        setQuestionInput('');
                      }}
                      className="rounded-xl bg-[var(--accent-connection)] px-3 py-2 text-xs font-semibold text-[var(--text-on-accent)]"
                    >
                      Ask
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={guessInput}
                      onChange={(e) => setGuessInput(e.target.value)}
                      placeholder="Guess secret word..."
                      className="flex-1 rounded-xl border border-white/15 bg-[var(--surface)] px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!guessInput.trim()) return;
                        onGameAction('twenty_questions', 'guess', { guess: guessInput.trim() });
                        setGuessInput('');
                      }}
                      className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white"
                    >
                      Guess
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {gameState.activeGame === 'word_association' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Word Association</h3>
                <span className="text-xs text-[var(--text-muted)]">
                  Next: {gameState.wordAssociation.nextTurn === 'self' ? 'You' : 'Stranger'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {gameState.wordAssociation.words.map((entry, idx) => (
                  <span
                    key={idx}
                    className={`rounded-lg px-2.5 py-1 text-xs ${
                      entry.by === 'self'
                        ? 'bg-[var(--accent-connection)]/20 text-[var(--text-primary)]'
                        : 'bg-blue-500/20 text-blue-200'
                    }`}
                  >
                    {entry.word}
                  </span>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!wordInput.trim()) return;
                  onGameAction('word_association', 'submit_word', { word: wordInput.trim() });
                  setWordInput('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={wordInput}
                  onChange={(e) => setWordInput(e.target.value)}
                  placeholder="Next associated word..."
                  className="flex-1 rounded-xl border border-white/15 bg-[var(--surface)] px-3 py-2 text-xs text-white min-h-[40px]"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)] min-h-[40px]"
                >
                  Send Word
                </button>
              </form>
            </div>
          )}

          {gameState.activeGame === 'guess_drawing' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Guess the Drawing</h3>
                <div className="flex items-center gap-2">
                  {gameState.guessDrawing.drawer === 'self' ? (
                    <>
                      <span className="text-xs text-[var(--accent-connection-hover)]">
                        Draw: <strong>{gameState.guessDrawing.promptWord}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => onGameAction('guess_drawing', 'clear_canvas', {})}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs text-[var(--text-primary)]"
                      >
                        <Trash2 className="h-3 w-3" /> Clear
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">Stranger is drawing...</span>
                  )}
                </div>
              </div>

              <canvas
                ref={canvasRef}
                width={420}
                height={200}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="w-full rounded-xl border border-white/10 touch-none cursor-crosshair bg-[var(--bg-deep)]"
              />

              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={drawPromptInput}
                  onChange={(e) => setDrawPromptInput(e.target.value)}
                  placeholder="Word to draw..."
                  className="w-32 rounded-xl border border-white/15 bg-[var(--surface)] px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    onGameAction('guess_drawing', 'new_round', {
                      promptWord: drawPromptInput.trim() || 'Lantern',
                    })
                  }
                  className="rounded-xl border border-white/15 px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5"
                >
                  Take Drawing Turn
                </button>
                <input
                  type="text"
                  value={drawGuessInput}
                  onChange={(e) => setDrawGuessInput(e.target.value)}
                  placeholder="Type your guess..."
                  className="flex-1 rounded-xl border border-white/15 bg-[var(--surface)] px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!drawGuessInput.trim()) return;
                    onGameAction('guess_drawing', 'guess_word', {
                      text: drawGuessInput.trim(),
                      correct: false,
                    });
                    setDrawGuessInput('');
                  }}
                  className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Guess
                </button>
              </div>
              {gameState.guessDrawing.guesses.length > 0 && (
                <div className="text-xs text-[var(--text-secondary)] space-y-1">
                  {gameState.guessDrawing.guesses.slice(-4).map((g, idx) => (
                    <p key={idx}>
                      {g.by === 'self' ? 'You' : 'Stranger'} guessed: <strong>{g.text}</strong>
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {gameState.activeGame === 'two_truths_lie' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
              <h3 className="text-sm font-semibold text-white">Two Truths and a Lie</h3>
              <div className="space-y-2">
                {ttlStatements.map((val, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="lieIdx"
                      checked={ttlLieIdx === idx}
                      onChange={() => setTtlLieIdx(idx)}
                      aria-label={`Mark statement ${idx + 1} as the lie`}
                    />
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => {
                        const copy = [...ttlStatements];
                        copy[idx] = e.target.value;
                        setTtlStatements(copy);
                      }}
                      placeholder={`Statement ${idx + 1}${ttlLieIdx === idx ? ' (Your Lie)' : ' (Truth)'}`}
                      className="flex-1 rounded-xl border border-white/15 bg-[var(--surface)] px-3 py-1.5 text-xs text-white"
                    />
                  </div>
                ))}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (ttlStatements.some((s) => !s.trim())) return;
                      onGameAction('two_truths_lie', 'publish_statements', {
                        statements: ttlStatements,
                      });
                    }}
                    className="rounded-xl bg-[var(--accent-connection)] px-3.5 py-2 text-xs font-semibold text-[var(--text-on-accent)]"
                  >
                    Send 3 Statements
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onGameAction('two_truths_lie', 'reveal_lie', { lieIndex: ttlLieIdx })
                    }
                    className="rounded-xl border border-white/15 px-3.5 py-2 text-xs text-[var(--text-primary)]"
                  >
                    Reveal My Lie
                  </button>
                </div>
              </div>
              {gameState.twoTruthsLie.peerStatements.length > 0 && (
                <div className="space-y-1.5 border-t border-white/10 pt-3">
                  <p className="text-xs text-[var(--text-muted)]">Tap which of the stranger’s statements is the lie:</p>
                  {gameState.twoTruthsLie.peerStatements.map((st, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onGameAction('two_truths_lie', 'guess_lie', { index: idx })}
                      className={`block w-full rounded-lg border px-3 py-2 text-left text-xs ${
                        gameState.twoTruthsLie.actualPeerLieIndex === idx
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                          : gameState.twoTruthsLie.peerLieGuess === idx
                            ? 'border-blue-500 bg-blue-500/15 text-white'
                            : 'border-white/10 bg-[var(--surface)] text-[var(--text-primary)]'
                      }`}
                    >
                      {idx + 1}. {st}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {gameState.activeGame === 'collaborative_story' && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Collaborative Storytelling</h3>
                <span className="text-xs text-[var(--text-muted)]">
                  Lines: {gameState.story.lines.length}
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1.5 text-xs text-[var(--text-primary)]">
                {gameState.story.lines.map((l, idx) => (
                  <p key={idx} className="leading-relaxed">
                    <span className="text-[var(--text-muted)]">{l.by === 'self' ? 'You: ' : 'Stranger: '}</span>
                    {l.text}
                  </p>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!storyInput.trim()) return;
                  onGameAction('collaborative_story', 'add_line', { text: storyInput.trim() });
                  setStoryInput('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={storyInput}
                  onChange={(e) => setStoryInput(e.target.value)}
                  placeholder="Add the next sentence..."
                  className="flex-1 rounded-xl border border-white/15 bg-[var(--surface)] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)]"
                >
                  Append
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {tab === 'assistant' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3">
            <p className="text-[11px] font-medium text-[var(--accent-connection-hover)]">Daily Conversation Theme</p>
            <p className="text-xs text-white mt-0.5">{getDailyTheme()}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {[
              { label: 'Interesting Icebreakers', list: ICEBREAKERS },
              { label: 'Deep Prompts', list: DEEP_PROMPTS },
              { label: 'Funny Questions', list: FUNNY_QUESTIONS },
              { label: 'Quiet Suggestions', list: QUIET_SUGGESTIONS },
              { label: 'বাংলা ও Banglish', list: BANGLA_ICEBREAKERS },
              { label: 'Random Topics', list: RANDOM_TOPICS },
            ].map((group) => (
              <div key={group.label} className="rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3 space-y-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">{group.label}</p>
                {group.list.slice(0, 2).map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onInsertPrompt(q)}
                    className="block w-full rounded-lg border border-white/10 bg-[var(--surface)] p-2 text-left text-xs text-[var(--text-secondary)] hover:border-[var(--accent-connection)]/50 hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'language' && (
        <div className="space-y-3">
          <p className="text-xs text-[var(--text-muted)]">
            Offline Bangla / Banglish / English phrase helper runs locally. Chat messages are never sent
            to external AI translation services without your explicit opt-in consent.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={transInput}
              onChange={(e) => setTransInput(e.target.value)}
              placeholder="Enter English, বাংলা, or Banglish phrase (e.g. Kemon achen)..."
              className="flex-1 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3 py-2 text-xs text-white min-h-[40px]"
            />
            <select
              aria-label="Target translation language"
              value={transTarget}
              onChange={(e) => setTransTarget(e.target.value as 'English' | 'বাংলা')}
              className="rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3 py-2 text-xs text-white min-h-[40px]"
            >
              <option value="English">To English</option>
              <option value="বাংলা">To বাংলা</option>
            </select>
            <button
              type="button"
              onClick={() => void runTranslation()}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white min-h-[40px]"
            >
              Translate
            </button>
          </div>
          {allowCloudTranslation && (
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={cloudConsentChecked}
                onChange={(e) => setCloudConsentChecked(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 bg-[var(--surface-elevated)]"
              />
              <span>Explicitly consent to send this single phrase for cloud translation</span>
            </label>
          )}
          {transResult && (
            <div className="rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3 text-xs text-[var(--text-primary)]">
              {transResult}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
