import React, { useState } from 'react';
import { Download, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => void install()}
        className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-connection)]/35 bg-[var(--accent-connection)]/10 px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-connection)]/20 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
      >
        <Download className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          data-testid="pwa-install-btn"
          onClick={() => setShowGuide(true)}
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-connection)]/35 bg-[var(--accent-connection)]/10 px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-connection)]/20 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
        >
          <Download className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
          Install iOS
        </button>
        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-[var(--text-primary)]/12 bg-[var(--surface)] p-6">
              <h3 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                Install on iPhone or iPad
              </h3>
              <p className="mt-2 text-sm text-[var(--text-muted)] leading-relaxed">
                1. Tap the <strong className="text-[var(--text-primary)]">Share</strong> icon in Safari.
                <br />
                2. Select <strong className="text-[var(--text-primary)]">Add to Home Screen</strong> for quick
                private access.
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-xl bg-[var(--accent-connection)] py-2.5 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] transition-colors min-h-[44px] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-[var(--accent-connection)]/40 bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
      <span>Offline — Reconnecting when network returns</span>
    </div>
  );
};
