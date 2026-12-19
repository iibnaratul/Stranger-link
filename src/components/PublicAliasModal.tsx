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
      <div className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl border border-[#F5F1EB]/12 bg-[#1B1815] p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[11px] text-[#ABA397]">আজকের পরিচয়</p>
            <h2 className="font-display text-xl font-semibold text-[#F5B544]">{card.alias}</h2>
            {card.mood && <p className="text-xs text-[#F5F1EB]/90 italic">“{card.mood}”</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করো"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#ABA397] hover:bg-[#24201C] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-xl border border-[#F5F1EB]/10 bg-[#24201C] px-4 py-3 flex items-center justify-between text-xs">
          <span className="text-[#ABA397]">আজকের পোস্ট</span>
          <span className="font-mono-tabular font-semibold text-[#F5F1EB]">
            {toBanglaDigits(card.postsToday)} টি
          </span>
        </div>

        <p className="text-[11px] text-[#787066]">
          কোনো ফলোয়ার বা পুরোনো ইতিহাস রাখা হয় না। ২৪ ঘণ্টা পর সব মুছে যায়।
        </p>

        {canChat ? (
          <button
            type="button"
            data-testid="public-card-chat-handoff-btn"
            onClick={() => onRequestChat(card.authorRef)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5B544] px-4 py-3 text-sm font-semibold text-[#12100E] hover:bg-[#F8C464] min-h-[48px] cursor-pointer"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span>আড্ডা দাও</span>
          </button>
        ) : (
          <p className="text-center text-xs text-[#ABA397] rounded-xl border border-[#F5F1EB]/8 bg-[#171412] py-2.5 px-3">
            {isMine
              ? 'এটি তোমার নিজের আজকের কার্ড।'
              : 'এই মুহূর্তে সরাসরি আড্ডার জন্য অনলাইনে নেই।'}
          </p>
        )}
      </div>
    </div>
  );
};
