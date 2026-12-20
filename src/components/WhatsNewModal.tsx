import React from 'react';
import { Sparkles, X } from 'lucide-react';
import type { UiLocale } from '../core/i18n';

interface WhatsNewModalProps {
  locale: UiLocale;
  onClose: () => void;
}

interface UpdateItem {
  titleBn: string;
  titleEn: string;
  descBn: string;
  descEn: string;
}

const UPDATES: UpdateItem[] = [
  {
    titleBn: 'মিডনাইট ইন্ডিগো গ্লাস ডিজাইন',
    titleEn: 'Midnight Indigo Glass Theme',
    descBn: 'চোখের আরামের জন্য হালকা অরোরা গ্লো ও ট্রান্সলুসেন্ট গ্লাস কার্ড — সাথে স্মুথ ৬০fps অ্যানিমেশন।',
    descEn: 'Translucent glass surfaces over deep indigo with subtle aurora depth and GPU-smooth animations.',
  },
  {
    titleBn: 'পছন্দ অনুযায়ী ম্যাচিং (৩–৬টি)',
    titleEn: 'Interest Matching (3–6 Topics)',
    descBn: 'একই পছন্দের মানুষ আগে খোঁজা হয়, ৮ সেকেন্ডে না মিললে র্যান্ডম ম্যাচ। মিল থাকা টপিক ও আইসব্রেকার শুরুতেই দেখাবে।',
    descEn: 'Matches shared interests first, falling back to random after 8 seconds with shared topic starters.',
  },
  {
    titleBn: 'আবার কথা বলো (৬০ সেকেন্ড)',
    titleEn: 'Talk Again (60s Mutual Window)',
    descBn: 'আড্ডা শেষ হলে দুজনই ৬০ সেকেন্ডের মধ্যে চাপ দিলে আবার কানেক্ট হবে। একজন চাপলে অন্যজন কিছু জানবে না।',
    descEn: 'Re-connect within 60s only if both tap. Single tap stays completely silent to the other person.',
  },
  {
    titleBn: 'ব্যানের আগে সতর্কবার্তা + PII সুরক্ষা',
    titleEn: 'Warning Before Ban & Smarter PII Blocking',
    descBn: 'প্রথম ছোট ভুলে সতর্কবার্তা। ফোন, FB/IG/WhatsApp বা লিংক (যেকোনোভাবে লেখা হোক) স্বয়ংক্রিয়ভাবে আটকায়। ৩০ দিন ভালো থাকলে সব রিসেট।',
    descEn: 'First minor slip gives a clear warning. Obfuscated phone/social ID requests are blocked; normal numbers pass. Resets after 30 clean days.',
  },
  {
    titleBn: 'খালি কিউতে ছায়া প্রিভিউ ও ২ মিনিট ব্যাকআপ',
    titleEn: 'Rich Empty Queue & 2-Min Refresh Backup',
    descBn: 'অপেক্ষার সময় আজকের প্রশ্ন, আড্ডার কাউন্টডাউন ও ছায়া পোস্ট দেখা যাবে। ভুলবশত রিফ্রেশ হলেও শেষ ২ মিনিটের চ্যাট থাকবে।',
    descEn: 'Empty queue shows today’s question, Adda countdown, and ছায়া previews. Accidental refreshes keep text for 2 minutes.',
  },
];

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({ locale, onClose }) => {
  const isEn = locale === 'en';
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'What is new' : 'নতুন কী এসেছে'}
      data-testid="whats-new-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm anim-fade-slide"
      onClick={onClose}
    >
      <div
        className="glass-panel w-full max-w-lg rounded-2xl p-5 sm:p-6 space-y-4 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="font-display text-lg font-semibold text-[var(--text-primary)] inline-flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent-connection)]" aria-hidden="true" />
              <span>{isEn ? "What's New" : 'নতুন কী এসেছে'}</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {isEn ? 'নতুন কী এসেছে · STRANGER//LINK' : "What's New · STRANGER//LINK"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করো"
            className="flex h-12 w-12 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--text-primary)]/10 hover:text-[var(--text-primary)] cursor-pointer anim-press"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <ul className="space-y-2.5">
          {UPDATES.map((item) => (
            <li
              key={item.titleEn}
              className="glass-card rounded-xl p-3.5 space-y-1"
            >
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? item.titleEn : item.titleBn}
              </p>
              <p className="text-[11px] text-[var(--accent-connection)]/90">
                {isEn ? item.titleBn : item.titleEn}
              </p>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-0.5">
                {isEn ? item.descEn : item.descBn}
              </p>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-xl bg-[var(--accent-connection)] px-4 py-3 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] min-h-[48px] cursor-pointer anim-press"
        >
          {isEn ? 'Got it' : 'বুঝেছি'}
        </button>
      </div>
    </div>
  );
};
