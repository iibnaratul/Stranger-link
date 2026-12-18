import React, { useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';
import { buildShareUrls, formatShareText } from '../core/conversationControls';
import { UI_STRINGS, type UiLocale } from '../core/i18n';

interface ShareButtonsProps {
  locale: UiLocale;
  onlineCount: number | null;
  compact?: boolean;
}

export const ShareButtons: React.FC<ShareButtonsProps> = ({
  locale,
  onlineCount,
  compact = false,
}) => {
  const [copied, setCopied] = useState(false);
  const strings = UI_STRINGS[locale];
  const appUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://stranger-link.onrender.com';
  const shareText = formatShareText(locale, onlineCount);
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
        <span className="inline-flex items-center gap-1.5 text-xs text-[#ABA397] sm:mr-1">
          <Share2 className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
          {strings.shareHeading}
        </span>
      )}
      <div className="flex items-center justify-center gap-2">
      <a
        href={urls.whatsapp}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on WhatsApp"
        className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#1B1815] px-3 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#24201C] transition-colors min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
      >
        <span>{strings.shareWhatsapp}</span>
      </a>
      <a
        href={urls.facebook}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on Facebook"
        className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#1B1815] px-3 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#24201C] transition-colors min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
      >
        <span>{strings.shareFacebook}</span>
      </a>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="Copy share link"
        className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#1B1815] px-3 py-2 text-xs font-medium text-[#ABA397] hover:text-[#F5F1EB] hover:bg-[#24201C] transition-colors min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{copied ? strings.shareCopied : strings.shareCopy}</span>
      </button>
      </div>
    </div>
  );
};
