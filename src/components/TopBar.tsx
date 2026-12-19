import React from 'react';
import { ShieldAlert } from 'lucide-react';
import type { UiLocale } from '../core/i18n';
import { UI_STRINGS } from '../core/i18n';
import { getTabLabel, type AppTab } from '../core/identity';
import type { SessionLifecycleState } from '../core/types';

interface TopBarProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
  lifecycle: SessionLifecycleState;
  locale: UiLocale;
  onLocaleChange: (next: UiLocale) => void;
  onOpenSettings: () => void;
  onOpenArchitecture: () => void;
  onPanicExit: () => void;
  onPrimaryStart: () => void;
}

const LOCALES: Array<{ code: UiLocale; short: string; label: string }> = [
  { code: 'bn', short: 'বাং', label: 'বাংলা' },
  { code: 'banglish', short: 'BL', label: 'Banglish' },
  { code: 'en', short: 'EN', label: 'English' },
];

const DESKTOP_TABS: AppTab[] = ['chat', 'feed', 'profile'];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onChangeTab,
  lifecycle,
  locale,
  onLocaleChange,
  onOpenArchitecture,
  onPanicExit,
  onPrimaryStart,
}) => {
  const inSession = lifecycle !== 'IDLE' && lifecycle !== 'TERMINATED' && lifecycle !== 'ERROR';
  const strings = UI_STRINGS[locale];

  return (
    <header className="sticky top-0 z-30 border-b border-[#F5F1EB]/10 bg-[#12100E]/92 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 sm:gap-6 px-3 sm:px-6">
        <button
          type="button"
          onClick={() => onChangeTab('chat')}
          className="font-display text-sm sm:text-base font-semibold tracking-tight text-[#F5F1EB] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544] rounded cursor-pointer"
        >
          STRANGER<span className="text-[#F5B544]">//</span>LINK
        </button>

        <nav aria-label="ডেস্কটপ নেভিগেশন" className="hidden md:flex items-center gap-1.5 text-xs font-medium">
          {DESKTOP_TABS.map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => onChangeTab(tab)}
                data-testid={`desktop-nav-tab-${tab}`}
                aria-current={active ? 'page' : undefined}
                className={`rounded-lg px-3 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[34px] ${
                  active
                    ? 'bg-[#24201C] text-[#F5B544]'
                    : 'text-[#ABA397] hover:text-[#F5F1EB] hover:bg-[#1B1815]'
                }`}
              >
                {getTabLabel(tab, locale)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onOpenArchitecture}
            className="ml-2 text-[#ABA397] hover:text-[#F5F1EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer px-2 py-1.5"
          >
            Security
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {/* Bangla / Banglish / English toggle */}
          <div
            role="group"
            aria-label="Language"
            data-testid="locale-toggle"
            className="inline-flex items-center rounded-lg border border-[#F5F1EB]/12 bg-[#1B1815] p-0.5"
          >
            {LOCALES.map((opt) => {
              const active = locale === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => onLocaleChange(opt.code)}
                  aria-pressed={active}
                  aria-label={`Switch UI language to ${opt.label}`}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors min-h-[28px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544] ${
                    active
                      ? 'bg-[#24201C] text-[#F5B544]'
                      : 'text-[#ABA397] hover:text-[#F5F1EB]'
                  }`}
                >
                  {opt.short}
                </button>
              );
            })}
          </div>

          {inSession ? (
            <button
              type="button"
              onClick={onPanicExit}
              aria-label="Panic Exit — immediately clear session"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#d63e43] transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5484D]"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Panic Exit</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onChangeTab('chat');
                onPrimaryStart();
              }}
              className="hidden sm:inline-flex items-center rounded-lg bg-[#F5B544] px-3.5 py-2 text-xs font-semibold text-[#12100E] hover:bg-[#F8C464] transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
            >
              {strings.startCta}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
