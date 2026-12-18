import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, RotateCcw } from 'lucide-react';
import type { UiLocale } from '../core/i18n';

interface SoloWaitingGameProps {
  locale: UiLocale;
}

type ReactionPhase = 'idle' | 'waiting' | 'ready' | 'early' | 'done';

const RIDDLES = [
  { q: 'কোন জিনিস নিজের না হলেও অন্যরা বেশি ব্যবহার করে?', a: 'তোমার নাম!' },
  { q: 'What has keys that open no locks?', a: 'A piano (or keyboard)!' },
  { q: 'Raat er akashe kon jinish shobcheye beshi thake?', a: 'Tara (stars)!' },
  { q: 'The more you take, the more you leave behind. What is it?', a: 'Footsteps.' },
];

export const SoloWaitingGame: React.FC<SoloWaitingGameProps> = ({ locale }) => {
  const [phase, setPhase] = useState<ReactionPhase>('idle');
  const [resultMs, setResultMs] = useState<number | null>(null);
  const [bestMs, setBestMs] = useState<number | null>(null);
  const [riddleIdx, setRiddleIdx] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const startTimeRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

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

  const title =
    locale === 'bn'
      ? 'অপেক্ষার সময় ছোট্ট গেম'
      : locale === 'banglish'
        ? 'Wait korar shomoy mini-game'
        : 'Solo game while you wait';

  const padLabel =
    phase === 'idle'
      ? locale === 'bn'
        ? 'শুরু করতে ট্যাপ করো'
        : 'Tap to test reaction speed'
      : phase === 'waiting'
        ? locale === 'bn'
          ? 'আলো জ্বললে ট্যাপ করো…'
          : 'Wait for amber glow…'
        : phase === 'ready'
          ? locale === 'bn'
            ? 'এখন ট্যাপ করো!'
            : 'TAP NOW!'
          : phase === 'early'
            ? locale === 'bn'
              ? 'একটু আগেই চাপলে! আবার চেষ্টা করো।'
              : 'Too soon! Tap to retry.'
            : `${resultMs}ms! ${bestMs !== null ? `(Best ${bestMs}ms)` : ''}`;

  const riddle = RIDDLES[riddleIdx % RIDDLES.length];

  return (
    <div
      data-testid="solo-waiting-game"
      className="rounded-2xl border border-[#F5F1EB]/10 bg-[#24201C] p-4 space-y-3 text-left"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F5F1EB]">
          <Sparkles className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
          {title}
        </span>
        {bestMs !== null && (
          <span className="text-[11px] font-mono-tabular text-[#ABA397]">
            Best: <strong className="text-[#F5B544]">{bestMs}ms</strong>
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={handlePadTap}
        className={`w-full rounded-xl border px-4 py-4 text-sm font-semibold transition-all min-h-[60px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544] ${
          phase === 'ready'
            ? 'border-[#F5B544] bg-[#F5B544] text-[#12100E]'
            : phase === 'waiting'
              ? 'border-[#F5B544]/30 bg-[#1B1815] text-[#ABA397]'
              : phase === 'early'
                ? 'border-[#E5484D]/50 bg-[#E5484D]/15 text-[#F5F1EB]'
                : 'border-[#F5F1EB]/12 bg-[#1B1815] text-[#F5F1EB] hover:border-[#F5B544]/40'
        }`}
      >
        {padLabel}
      </button>

      <div className="flex items-start justify-between gap-3 border-t border-[#F5F1EB]/8 pt-3">
        <div className="space-y-1 text-xs min-w-0">
          <p className="text-[#F5F1EB]/90">{riddle.q}</p>
          {showAnswer ? (
            <p className="text-[#F5B544]">{riddle.a}</p>
          ) : (
            <button
              type="button"
              onClick={() => setShowAnswer(true)}
              className="text-[#ABA397] underline hover:text-[#F5F1EB] cursor-pointer"
            >
              {locale === 'bn' ? 'উত্তর দেখো' : 'Show answer'}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setShowAnswer(false);
            setRiddleIdx((i) => i + 1);
          }}
          aria-label="Next riddle"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#F5F1EB]/10 bg-[#1B1815] text-[#ABA397] hover:text-[#F5F1EB] cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
