import React from 'react';
import { MessageCircle, X } from 'lucide-react';
import type { PublicAliasCard } from '../core/feed';
import { toBanglaDigits } from '../core/identity';

interface PublicAliasModalProps {
  card: PublicAliasCard;
  isMine: boolean;
  onRequestChat: (authorRef: string) => void;
  onClose: () => void;
}

/**
 * Public Alias Card (what others see):
 * Strictly alias, mood, today's post count, and "আড্ডা দাও" if online + opted in.
 * Zero history beyond today, zero follower counts.
 */
export const PublicAliasModal: React.FC<PublicAliasModalProps> = ({
  card,
  isMine,
  onRequestChat,
  onClose,
}) => {
  const canChat = !isMine && card.online && card.allowDirectChat;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="আজকের পরিচয় কার্ড"
      data-testid="public-alias-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl border border-[var(--text-primary)]/12 bg-[var(--surface)] p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[11px] text-[var(--text-muted)]">আজকের পরিচয়</p>
            <h2 className="font-display text-xl font-semibold text-[var(--accent-connection)]">{card.alias}</h2>
            {card.mood && <p className="text-xs text-[var(--text-primary)]/90 italic">“{card.mood}”</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করো"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] px-4 py-3 flex items-center justify-between text-xs">
          <span className="text-[var(--text-muted)]">আজকের পোস্ট</span>
          <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
            {toBanglaDigits(card.postsToday)} টি
          </span>
        </div>

        <p className="text-[11px] text-[var(--text-muted)]">
          কোনো ফলোয়ার বা পুরোনো ইতিহাস রাখা হয় না। ২৪ ঘণ্টা পর সব মুছে যায়।
        </p>

        {canChat ? (
          <button
            type="button"
            data-testid="public-card-chat-handoff-btn"
            onClick={() => onRequestChat(card.authorRef)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-connection)] px-4 py-3 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] min-h-[48px] cursor-pointer"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span>আড্ডা দাও</span>
          </button>
        ) : (
          <p className="text-center text-xs text-[var(--text-muted)] rounded-xl border border-[var(--text-primary)]/8 bg-[var(--surface-overlay)] py-2.5 px-3">
            {isMine
              ? 'এটি তোমার নিজের আজকের কার্ড।'
              : 'এই মুহূর্তে সরাসরি আড্ডার জন্য অনলাইনে নেই।'}
          </p>
        )}
      </div>
    </div>
  );
};
