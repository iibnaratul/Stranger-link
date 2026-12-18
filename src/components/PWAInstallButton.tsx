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
        className="inline-flex items-center gap-2 rounded-xl border border-[#F5B544]/35 bg-[#F5B544]/10 px-3.5 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#F5B544]/20 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
      >
        <Download className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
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
          className="inline-flex items-center gap-2 rounded-xl border border-[#F5B544]/35 bg-[#F5B544]/10 px-3.5 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#F5B544]/20 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
        >
          <Download className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
          Install iOS
        </button>
        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-[#F5F1EB]/12 bg-[#1B1815] p-6">
              <h3 className="font-display text-lg font-semibold text-[#F5F1EB]">
                Install on iPhone or iPad
              </h3>
              <p className="mt-2 text-sm text-[#ABA397] leading-relaxed">
                1. Tap the <strong className="text-[#F5F1EB]">Share</strong> icon in Safari.
                <br />
                2. Select <strong className="text-[#F5F1EB]">Add to Home Screen</strong> for quick
                private access.
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#F5B544] py-2.5 text-sm font-semibold text-[#12100E] hover:bg-[#F8C464] transition-colors min-h-[44px] cursor-pointer"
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
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-[#F5B544]/40 bg-[#1B1815] px-3.5 py-2 text-xs font-medium text-[#F5F1EB] shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
      <span>Offline — Reconnecting when network returns</span>
    </div>
  );
};
