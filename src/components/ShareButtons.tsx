import React, { useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';
import { buildShareUrls, formatShareText } from '../core/conversationControls';
import { UI_STRINGS, type UiLocale } from '../core/i18n';

interface ShareButtonsProps {
  locale: UiLocale;
  onlineCount: number | null;
  compact?: boolean;
  customText?: string;
  refTag?: 'group' | 'fb' | 'wa';
}

export const ShareButtons: React.FC<ShareButtonsProps> = ({
  locale,
  onlineCount,
  compact = false,
  customText,
  refTag,
}) => {
  const [copied, setCopied] = useState(false);
  const strings = UI_STRINGS[locale];
  const baseUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://stranger-link.onrender.com';
  const appUrl = refTag ? `${baseUrl}/?ref=${refTag}` : baseUrl;
  const shareText = customText ?? formatShareText(locale, onlineCount);
  const urls = buildShareUrls(shareText, appUrl);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${shareText}\n${appUrl}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <div
      data-testid="share-buttons"
      className={`flex flex-col sm:flex-row items-center justify-center gap-2 ${compact ? '' : 'pt-1'}`}
    >
      {!compact && (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] sm:mr-1">
          <Share2 className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
          {strings.shareHeading}
        </span>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <a
          href={urls.whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="হোয়াটসঅ্যাপে শেয়ার করো"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors min-h-[48px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
        >
          <span>{strings.shareWhatsapp}</span>
        </a>
        <a
          href={urls.facebook}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="ফেসবুকে শেয়ার করো"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors min-h-[48px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
        >
          <span>{strings.shareFacebook}</span>
        </a>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="শেয়ার লিংক কপি করো"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors min-h-[48px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{copied ? strings.shareCopied : strings.shareCopy}</span>
        </button>
      </div>
    </div>
  );
};
