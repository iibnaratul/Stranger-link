import React from 'react';
import { ShieldAlert } from 'lucide-react';
import type { SessionLifecycleState } from '../core/types';

interface TopBarProps {
  lifecycle: SessionLifecycleState;
  onOpenSettings: () => void;
  onOpenArchitecture: () => void;
  onPanicExit: () => void;
  onPrimaryStart: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  lifecycle,
  onOpenSettings,
  onOpenArchitecture,
  onPanicExit,
  onPrimaryStart,
}) => {
  const inSession = lifecycle !== 'IDLE' && lifecycle !== 'TERMINATED' && lifecycle !== 'ERROR';

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050507]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          className="font-display text-base sm:text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          STRANGER//LINK
        </a>

        {/* Zone 2: 4 clean single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400">
          <a
            href="#preferences"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Matchmaking
          </a>
          <a
            href="#guarantees"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Zero Persistence
          </a>
          <button
            type="button"
            onClick={onOpenArchitecture}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Security Model
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Privacy Settings
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {inSession ? (
            <button
              type="button"
              onClick={onPanicExit}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Panic Exit
            </button>
          ) : (
            <button
              type="button"
              onClick={onPrimaryStart}
              className="inline-flex items-center rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            >
              Start Chatting
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
