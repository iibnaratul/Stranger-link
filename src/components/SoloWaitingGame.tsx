import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, MessageSquare, RotateCcw, Sparkles } from 'lucide-react';
import type { UiLocale } from '../core/i18n';
import { ICEBREAKER_POOL } from '../core/icebreakers';

interface SoloWaitingGameProps {
  locale: UiLocale;
}

type ReactionPhase = 'idle' | 'waiting' | 'ready' | 'early' | 'done';
type WaitingTab = 'reaction' | 'riddle' | 'icebreaker';

const RIDDLES = [
  { q: 'কোন জিনিস নিজের না হলেও অন্যরা বেশি ব্যবহার করে?', a: 'তোমার নাম!' },
  { q: 'What has keys that open no locks?', a: 'A piano (or keyboard)!' },
  { q: 'Raat er akashe kon jinish shobcheye beshi thake?', a: 'Tara (stars)!' },
  { q: 'The more you take, the more you leave behind. What is it?', a: 'Footsteps.' },
];

export const SoloWaitingGame: React.FC<SoloWaitingGameProps> = ({ locale }) => {
  const [tab, setTab] = useState<WaitingTab>('reaction');
  const [phase, setPhase] = useState<ReactionPhase>('idle');
  const [resultMs, setResultMs] = useState<number | null>(null);
  const [bestMs, setBestMs] = useState<number | null>(null);
  const [riddleIdx, setRiddleIdx] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [iceIdx, setIceIdx] = useState(0);
  const startTimeRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // Rotate icebreaker preview every 6s while user is on that tab (respects reduced motion)
  useEffect(() => {
    if (tab !== 'icebreaker') return;
    const id = setInterval(() => {
      setIceIdx((prev) => (prev + 1) % ICEBREAKER_POOL.length);
    }, 6000);
    return () => clearInterval(id);
  }, [tab]);

  const startRound = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setPhase('waiting');
    setResultMs(null);
    const delay = 1400 + Math.floor(Math.random() * 2400);
    timerRef.current = setTimeout(() => {
      startTimeRef.current = performance.now();
      setPhase('ready');
    }, delay);
  };

  const handlePadTap = () => {
    if (phase === 'waiting') {
      if (timerRef.current) clearTimeout(timerRef.current);
      setPhase('early');
      return;
    }
    if (phase === 'ready') {
      const elapsed = Math.round(performance.now() - startTimeRef.current);
      setResultMs(elapsed);
      setBestMs((prev) => (prev === null ? elapsed : Math.min(prev, elapsed)));
      setPhase('done');
      return;
    }
    startRound();
  };

  const padLabel =
    phase === 'idle'
      ? locale === 'en'
        ? 'Tap to test reaction speed'
        : 'শুরু করতে ট্যাপ করো'
      : phase === 'waiting'
        ? locale === 'en'
          ? 'Wait for amber glow…'
          : 'আলো জ্বললে ট্যাপ করো…'
        : phase === 'ready'
          ? locale === 'en'
            ? 'TAP NOW!'
            : 'এখন ট্যাপ করো!'
          : phase === 'early'
            ? locale === 'en'
              ? 'Too soon! Tap to retry.'
              : 'একটু আগেই চাপলে! আবার চেষ্টা করো।'
            : `${resultMs}ms! ${bestMs !== null ? `(Best ${bestMs}ms)` : ''}`;

  const riddle = RIDDLES[riddleIdx % RIDDLES.length];
  const previewIcebreaker = ICEBREAKER_POOL[iceIdx % ICEBREAKER_POOL.length];

  return (
    <div
      data-testid="solo-waiting-game"
      className="rounded-2xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] p-4 space-y-3 text-left"
    >
      {/* Rotating activity switcher */}
      <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label="অপেক্ষার সময় মজার কিছু">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'reaction'}
          onClick={() => setTab('reaction')}
          aria-label="রিঅ্যাকশন গেম"
          className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-medium min-h-[48px] cursor-pointer transition-colors ${
            tab === 'reaction'
              ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--accent-connection)]'
              : 'border-[var(--text-primary)]/10 bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{locale === 'en' ? 'Reaction' : 'গেম'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'riddle'}
          onClick={() => setTab('riddle')}
          aria-label="ধাঁধা দেখো"
          className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-medium min-h-[48px] cursor-pointer transition-colors ${
            tab === 'riddle'
              ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--accent-connection)]'
              : 'border-[var(--text-primary)]/10 bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{locale === 'en' ? 'Riddles' : 'ধাঁধা'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'icebreaker'}
          onClick={() => setTab('icebreaker')}
          aria-label="কথা শুরুর আইডিয়া"
          className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-medium min-h-[48px] cursor-pointer transition-colors ${
            tab === 'icebreaker'
              ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)]/15 text-[var(--accent-connection)]'
              : 'border-[var(--text-primary)]/10 bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{locale === 'en' ? 'Starters' : 'আইডিয়া'}</span>
        </button>
      </div>

      {tab === 'reaction' && (
        <div className="space-y-2">
          {bestMs !== null && (
            <div className="flex justify-end text-[11px] font-mono-tabular text-[var(--text-muted)]">
              Best: <strong className="ml-1 text-[var(--accent-connection)]">{bestMs}ms</strong>
            </div>
          )}
          <button
            type="button"
            onClick={handlePadTap}
            aria-label="রিঅ্যাকশন টেস্ট প্যাড"
            className={`w-full rounded-xl border px-4 py-4 text-sm font-semibold transition-colors min-h-[64px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)] ${
              phase === 'ready'
                ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)] text-[var(--text-on-accent)]'
                : phase === 'waiting'
                  ? 'border-[var(--accent-connection)]/30 bg-[var(--surface)] text-[var(--text-muted)]'
                  : phase === 'early'
                    ? 'border-[var(--danger)]/50 bg-[var(--danger)]/15 text-[var(--text-primary)]'
                    : 'border-[var(--text-primary)]/12 bg-[var(--surface)] text-[var(--text-primary)] hover:border-[var(--accent-connection)]/40'
            }`}
          >
            {padLabel}
          </button>
        </div>
      )}

      {tab === 'riddle' && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface)] p-3.5">
          <div className="space-y-2 text-xs min-w-0">
            <p className="text-sm text-[var(--text-primary)]/95 leading-relaxed">{riddle.q}</p>
            {showAnswer ? (
              <p className="text-sm font-medium text-[var(--accent-connection)]">{riddle.a}</p>
            ) : (
              <button
                type="button"
                onClick={() => setShowAnswer(true)}
                aria-label="ধাঁধার উত্তর দেখাও"
                className="rounded-lg border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[40px] cursor-pointer"
              >
                {locale === 'en' ? 'Show answer' : 'উত্তর দেখো'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setShowAnswer(false);
              setRiddleIdx((i) => i + 1);
            }}
            aria-label="পরের ধাঁধা"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {tab === 'icebreaker' && (
        <div
          data-testid="waiting-icebreaker-preview"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface)] p-3.5"
        >
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] text-[var(--text-muted)]">
              {locale === 'en' ? 'Line you can open with:' : 'ম্যাচ হলে এই প্রশ্নটা দিয়ে শুরু করতে পারো:'}
            </p>
            <p className="text-sm font-medium text-[var(--text-primary)] leading-relaxed">
              “{previewIcebreaker}”
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIceIdx((i) => (i + 1) % ICEBREAKER_POOL.length)}
            aria-label="আরেকটি কথা শুরুর প্রশ্ন দেখাও"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};
