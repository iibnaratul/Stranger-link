import React from 'react';
import { Flame, MessageCircle, User } from 'lucide-react';
import type { UiLocale } from '../core/i18n';
import { getTabLabel, type AppTab } from '../core/identity';

interface BottomNavProps {
  activeTab: AppTab;
  locale: UiLocale;
  onChangeTab: (tab: AppTab) => void;
  hasIncomingHandoff?: boolean;
}

const ITEMS: Array<{ id: AppTab; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'chat', icon: MessageCircle },
  { id: 'feed', icon: Flame },
  { id: 'profile', icon: User },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  locale,
  onChangeTab,
  hasIncomingHandoff,
}) => {
  return (
    <nav
      aria-label="প্রধান নেভিগেশন"
      data-testid="mobile-bottom-nav"
      className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[#F5F1EB]/12 bg-[#12100E]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid grid-cols-3 max-w-md">
        {ITEMS.map(({ id, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              data-testid={`nav-tab-${id}`}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2 min-h-[56px] text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544] ${
                active ? 'text-[#F5B544]' : 'text-[#ABA397] hover:text-[#F5F1EB]'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className="h-5 w-5" aria-hidden="true" />
                {id === 'chat' && hasIncomingHandoff && (
                  <span
                    className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[#E5484D] animate-pulse"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span>{getTabLabel(id, locale)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
