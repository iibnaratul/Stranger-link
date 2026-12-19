import React, { useState } from 'react';
import { BookOpen, Download, RotateCcw, Send, X } from 'lucide-react';
import {
  STORY_LINE_MAX_LEN,
  STORY_STARTERS_BN,
  downloadStoryCardPng,
  renderStoryCardPngDataUrl,
  sanitizeStoryLine,
  type StoryLineEntry,
} from '../core/storyCard';
import type { UiLocale } from '../core/i18n';

interface StoryBuilderModalProps {
  locale: UiLocale;
  lines: StoryLineEntry[];
  nextTurn: 'self' | 'peer';
  onAddLine: (text: string) => void;
  onResetStory: (seed: string) => void;
  onClose: () => void;
}

export const StoryBuilderModal: React.FC<StoryBuilderModalProps> = ({
  locale,
  lines,
  nextTurn,
  onAddLine,
  onResetStory,
  onClose,
}) => {
  const [draft, setDraft] = useState('');
  const [exportNote, setExportNote] = useState<string | null>(null);

  const isMyTurn = nextTurn === 'self';
  const remaining = STORY_LINE_MAX_LEN - draft.length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeStoryLine(draft);
    if (!clean || !isMyTurn) return;
    onAddLine(clean);
    setDraft('');
    setExportNote(null);
  };

  const handleReset = () => {
    const nextSeed = STORY_STARTERS_BN[Math.floor(Math.random() * STORY_STARTERS_BN.length)];
    onResetStory(nextSeed);
    setDraft('');
    setExportNote(null);
  };

  const handleExport = () => {
    const dataUrl = renderStoryCardPngDataUrl(
      lines,
      locale === 'en' ? 'A story by two strangers' : 'দুজন অচেনা মানুষের গল্প',
    );
    if (!dataUrl) {
      setExportNote(locale === 'en' ? 'Could not export image.' : 'কার্ড তৈরি করা যায়নি।');
      return;
    }
    downloadStoryCardPng(dataUrl);
    setExportNote(
      locale === 'en'
        ? 'Anonymous PNG card downloaded (no usernames).'
        : 'কোনো নাম ছাড়াই স্টোরি কার্ড ডাউনলোড হয়েছে!',
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="গল্প বানানো — Story Builder"
      data-testid="story-builder-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-[var(--text-primary)]/12 bg-[var(--surface)] p-5 space-y-4 max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--text-primary)]/10 pb-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[var(--accent-connection)] shrink-0" aria-hidden="true" />
              <span>গল্প বানানো</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">· Story Builder</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {isMyTurn
                ? locale === 'en'
                  ? 'Your turn — add one line (max 140 chars)'
                  : 'তোমার পালা — এক লাইন লিখে এগিয়ে নাও'
                : locale === 'en'
                  ? 'Waiting for the other stranger’s line…'
                  : 'অপরজনের লাইনের অপেক্ষায়…'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="গল্প বানানো বন্ধ করো"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Turn status badge */}
        <div
          data-testid="story-turn-indicator"
          className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium shrink-0 ${
            isMyTurn
              ? 'border border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/12 text-[var(--accent-connection)]'
              : 'border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)]'
          }`}
        >
          <span>{isMyTurn ? '● তোমার পালা (Your turn)' : '○ অপরজনের পালা (Peer’s turn)'}</span>
          <span className="font-mono-tabular text-[11px]">{lines.length} lines</span>
        </div>

        {/* Story lines */}
        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 min-h-[160px]">
          {lines.map((entry, idx) => {
            const isSelf = entry.by === 'self';
            return (
              <div
                key={`${idx}-${entry.by}`}
                data-testid="story-line-item"
                className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-sm leading-relaxed ${
                    isSelf
                      ? 'border-[var(--bubble-own-border)] bg-[var(--bubble-own)] text-[var(--text-primary)]'
                      : 'border-[var(--text-primary)]/10 bg-[var(--bubble-stranger)] text-[var(--text-primary)]'
                  }`}
                >
                  {entry.text}
                </div>
              </div>
            );
          })}
        </div>

        {/* Composer */}
        <form onSubmit={handleSubmit} className="space-y-2 shrink-0 border-t border-[var(--text-primary)]/8 pt-3">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>{locale === 'en' ? 'One line per turn' : 'প্রতি পালায় এক লাইন'}</span>
            <span
              data-testid="story-char-counter"
              className={`font-mono-tabular ${remaining < 20 ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}`}
            >
              {draft.length}/{STORY_LINE_MAX_LEN}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              data-testid="story-line-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, STORY_LINE_MAX_LEN))}
              disabled={!isMyTurn}
              maxLength={STORY_LINE_MAX_LEN}
              placeholder={
                isMyTurn
                  ? locale === 'en'
                    ? 'Write the next line…'
                    : 'পরের লাইনটা লেখো…'
                  : locale === 'en'
                    ? 'Waiting for peer…'
                    : 'অপরজনের পালার অপেক্ষা…'
              }
              aria-label="গল্পের পরের লাইন লেখো"
              className="flex-1 min-w-0 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3.5 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] min-h-[48px] disabled:opacity-50"
            />
            <button
              type="submit"
              data-testid="story-submit-btn"
              disabled={!isMyTurn || !draft.trim()}
              aria-label="গল্পের লাইন পাঠাও"
              className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-connection)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] disabled:opacity-40 cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{locale === 'en' ? 'Add' : 'যোগ করো'}</span>
            </button>
          </div>
        </form>

        {exportNote && (
          <p role="status" data-testid="story-export-note" className="text-xs text-[var(--accent-connection)]">
            {exportNote}
          </p>
        )}

        {/* Action footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            aria-label="নতুন গল্প শুরু করো"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[48px] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale === 'en' ? 'New story' : 'নতুন গল্প'}</span>
          </button>
          <button
            type="button"
            data-testid="story-export-btn"
            onClick={handleExport}
            disabled={lines.length === 0}
            aria-label="গল্পটি ছবি হিসেবে ডাউনলোড করো"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/15 px-4 py-2.5 text-xs font-semibold text-[var(--accent-connection)] hover:bg-[var(--accent-connection)]/25 disabled:opacity-40 min-h-[48px] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale === 'en' ? 'Export Card (PNG)' : 'ছবি কার্ড ডাউনলোড'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
