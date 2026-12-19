import React, { useState } from 'react';
import {
  Bell,
  BookOpen,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  User,
} from 'lucide-react';
import type { PersonalLocalStats } from '../core/adda';
import type { UiLocale } from '../core/i18n';
import type { PublicFeedPost } from '../core/feed';
import {
  DEFAULT_MOOD_SUGGESTIONS,
  MAX_ALIAS_REROLLS_PER_DAY,
  MOOD_LINE_MAX_LEN,
  toBanglaDigits,
  type DailyIdentity,
  type FeedPersonalStats,
  type LocalAppSettings,
  type ThemeIntensity,
} from '../core/identity';

interface ProfileWorkspaceProps {
  locale: UiLocale;
  onLocaleChange: (next: UiLocale) => void;
  identity: DailyIdentity;
  onUpdateMood: (mood: string) => void;
  onToggleAllowDirectChat: (allowed: boolean) => void;
  onRerollAlias: () => { ok: boolean; remaining: number };
  personalStats: PersonalLocalStats;
  feedStats: FeedPersonalStats;
  myPostsToday: PublicFeedPost[];
  myShunlamTotal: number;
  settings: LocalAppSettings;
  onSettingsChange: (next: LocalAppSettings) => void;
  onRequestBrowserNotification: () => Promise<boolean>;
  onClearLocalData: () => void;
  onOpenRules: () => void;
  onOpenArchitecture: () => void;
  onOpenAdmin: () => void;
}

export const ProfileWorkspace: React.FC<ProfileWorkspaceProps> = ({
  locale,
  onLocaleChange,
  identity,
  onUpdateMood,
  onToggleAllowDirectChat,
  onRerollAlias,
  personalStats,
  feedStats,
  myPostsToday,
  myShunlamTotal,
  settings,
  onSettingsChange,
  onRequestBrowserNotification,
  onClearLocalData,
  onOpenRules,
  onOpenArchitecture,
  onOpenAdmin,
}) => {
  const [moodInput, setMoodInput] = useState(identity.mood);
  const [rerollMsg, setRerollMsg] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notifyNote, setNotifyNote] = useState<string | null>(null);

  const rerollsRemaining = Math.max(0, MAX_ALIAS_REROLLS_PER_DAY - identity.rerollsUsed);

  const handleReroll = () => {
    const res = onRerollAlias();
    if (!res.ok) {
      setRerollMsg('আজকের ৩ বার নাম বদলানোর সীমা শেষ হয়েছে।');
    } else {
      setRerollMsg(`নতুন নাম তৈরি হয়েছে! আজ আর ${toBanglaDigits(res.remaining)} বার বদলানো যাবে।`);
    }
  };

  const handleToggleNotify = async (key: 'notifyAdda' | 'notifyMatch' | 'notifyShunlam') => {
    const nextVal = !settings[key];
    if (nextVal) {
      const granted = await onRequestBrowserNotification();
      if (!granted) {
        setNotifyNote('ব্রাউজারে নোটিফিকেশন অনুমতি দেওয়া হয়নি।');
        return;
      }
      setNotifyNote('লোকাল নোটিফিকেশন চালু হয়েছে (কোনো পুশ সার্ভার নেই)।');
    }
    onSettingsChange({ ...settings, [key]: nextVal });
  };

  return (
    <main
      className="mx-auto max-w-2xl px-3.5 sm:px-6 pt-4 pb-24 md:pb-10 space-y-4 min-h-[calc(100vh-3.5rem)]"
      data-testid="profile-workspace"
    >
      <header className="space-y-1">
        <h1 className="font-display text-2xl font-semibold text-[#F5F1EB] flex items-center gap-2">
          <User className="h-5 w-5 text-[#F5B544]" aria-hidden="true" />
          <span>আমি (আজকের পরিচয়)</span>
        </h1>
        <p className="text-xs text-[#ABA397]">
          কোনো অ্যাকাউন্ট নেই — প্রতিদিন রাত ১২টায় এই নাম নিজে থেকেই বদলে যায়।
        </p>
      </header>

      {/* Daily Alias Card */}
      <section className="rounded-2xl border border-[#F5B544]/30 bg-[#1B1815] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] text-[#ABA397]">আজকের অস্থায়ী নাম</p>
            <p
              className="font-display text-2xl font-semibold text-[#F5B544] break-words"
              data-testid="profile-daily-alias"
            >
              {identity.alias}
            </p>
            {identity.mood && (
              <p className="text-xs text-[#F5F1EB]/85 italic">“{identity.mood}”</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleReroll}
            disabled={rerollsRemaining <= 0}
            data-testid="alias-reroll-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5B544]/40 bg-[#24201C] px-3 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#F5B544]/15 disabled:opacity-45 min-h-[44px] shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
            <span>নাম বদলাও ({toBanglaDigits(rerollsRemaining)})</span>
          </button>
        </div>

        {rerollMsg && (
          <p className="text-xs text-[#ABA397]" data-testid="alias-reroll-msg">
            {rerollMsg}
          </p>
        )}

        {/* Mood / status line */}
        <div className="space-y-2 border-t border-[#F5F1EB]/8 pt-3">
          <label htmlFor="daily-mood-input" className="block text-xs font-medium text-[#F5F1EB]">
            আজকের মুড / স্ট্যাটাস লাইন (ঐচ্ছিক)
          </label>
          <div className="flex gap-2">
            <input
              id="daily-mood-input"
              type="text"
              maxLength={MOOD_LINE_MAX_LEN}
              value={moodInput}
              onChange={(e) => setMoodInput(e.target.value)}
              placeholder="যেমন: আজ শুধু শুনতে এসেছি"
              className="flex-1 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-3 py-2 text-xs text-[#F5F1EB] min-h-[44px]"
            />
            <button
              type="button"
              data-testid="save-mood-btn"
              onClick={() => onUpdateMood(moodInput)}
              className="rounded-xl bg-[#F5B544] px-4 py-2 text-xs font-semibold text-[#12100E] hover:bg-[#F8C464] min-h-[44px] cursor-pointer"
            >
              সেভ
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_MOOD_SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setMoodInput(s);
                  onUpdateMood(s);
                }}
                className="rounded-lg border border-[#F5F1EB]/10 bg-[#24201C] px-2.5 py-1 text-[11px] text-[#ABA397] hover:text-[#F5F1EB] cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Opt-in direct chat handoff */}
        <label className="flex items-start justify-between gap-3 border-t border-[#F5F1EB]/8 pt-3 cursor-pointer">
          <div className="text-xs">
            <span className="block font-medium text-[#F5F1EB]">ছায়া থেকে সরাসরি “আড্ডা দাও” গ্রহণ করো</span>
            <span className="block text-[#ABA397] mt-0.5">
              অনলাইনে থাকলে অন্যরা তোমার পোস্টে ট্যাপ করে আড্ডার অনুরোধ পাঠাতে পারবে।
            </span>
          </div>
          <input
            type="checkbox"
            checked={identity.allowDirectChat}
            onChange={(e) => onToggleAllowDirectChat(e.target.checked)}
            className="mt-1 h-4 w-4 accent-[#F5B544]"
          />
        </label>
      </section>

      {/* Personal Stats (localStorage only) */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" aria-label="ব্যক্তিগত পরিসংখ্যান">
        {[
          { label: 'ভিজিট', value: personalStats.visits },
          { label: 'আড্ডা', value: personalStats.chats },
          { label: 'পোস্ট', value: feedStats.posts },
          { label: 'শুনলাম পেয়েছো', value: Math.max(feedStats.shunlamReceived, myShunlamTotal) },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-3.5 text-center"
          >
            <p className="font-mono-tabular text-xl font-semibold text-[#F5B544]">
              {toBanglaDigits(stat.value)}
            </p>
            <p className="text-[11px] text-[#ABA397] mt-0.5">{stat.label}</p>
          </div>
        ))}
      </section>

      {/* My Posts Today */}
      <section className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-4 space-y-3">
        <h2 className="text-sm font-semibold text-[#F5F1EB]">আজকের আমার পোস্ট ({toBanglaDigits(myPostsToday.length)})</h2>
        {myPostsToday.length === 0 ? (
          <p className="text-xs text-[#ABA397]">আজকে এখনো ছায়ায় কিছু পোস্ট করোনি।</p>
        ) : (
          <div className="space-y-2">
            {myPostsToday.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-[#F5F1EB]/8 bg-[#24201C] p-3 space-y-1"
              >
                <p className="text-xs text-[#F5F1EB] break-words">{p.text}</p>
                <p className="text-[11px] text-[#F5B544]">
                  গোপন শুনলাম সংখ্যা: {toBanglaDigits(p.shunlamCount ?? 0)} জন
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Unified Settings */}
      <section className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-4 space-y-4">
        <h2 className="text-sm font-semibold text-[#F5F1EB]">সেটিংস ও নিরাপত্তা</h2>

        {/* Language */}
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#ABA397]">ভাষা</p>
          <div className="grid grid-cols-3 gap-2">
            {([
              ['bn', 'বাংলা'],
              ['banglish', 'Banglish'],
              ['en', 'English'],
            ] as Array<[UiLocale, string]>).map(([code, label]) => (
              <button
                key={code}
                type="button"
                onClick={() => onLocaleChange(code)}
                data-testid={`settings-locale-${code}`}
                className={`rounded-xl border px-3 py-2 text-xs font-medium min-h-[42px] cursor-pointer ${
                  locale === code
                    ? 'border-[#F5B544] bg-[#F5B544]/15 text-[#F5B544]'
                    : 'border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Theme Intensity */}
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#ABA397]">থিমের উজ্জ্বলতা</p>
          <div className="grid grid-cols-3 gap-2">
            {([
              ['calm', 'শান্ত'],
              ['standard', 'মাঝারি'],
              ['vivid', 'উজ্জ্বল'],
            ] as Array<[ThemeIntensity, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSettingsChange({ ...settings, themeIntensity: id })}
                data-testid={`settings-theme-${id}`}
                className={`rounded-xl border px-3 py-2 text-xs font-medium min-h-[42px] cursor-pointer ${
                  settings.themeIntensity === id
                    ? 'border-[#F5B544] bg-[#F5B544]/15 text-[#F5B544]'
                    : 'border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Motion & Data Saver */}
        <div className="space-y-2.5 text-xs">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-[#F5F1EB]/8 bg-[#24201C] px-3 py-2.5 cursor-pointer">
            <span className="text-[#F5F1EB]">অ্যানিমেশন কমাও (Reduced Motion)</span>
            <input
              type="checkbox"
              data-testid="settings-reduced-motion"
              checked={settings.reducedMotion}
              onChange={(e) => onSettingsChange({ ...settings, reducedMotion: e.target.checked })}
              className="h-4 w-4 accent-[#F5B544]"
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-[#F5F1EB]/8 bg-[#24201C] px-3 py-2.5 cursor-pointer">
            <span className="text-[#F5F1EB]">ডেটা সেভার মোড (ছবি ছোট করে পাঠায়)</span>
            <input
              type="checkbox"
              data-testid="settings-data-saver"
              checked={settings.dataSaver}
              onChange={(e) => onSettingsChange({ ...settings, dataSaver: e.target.checked })}
              className="h-4 w-4 accent-[#F5B544]"
            />
          </label>
        </div>

        {/* Local-only Notifications */}
        <div className="space-y-2 border-t border-[#F5F1EB]/8 pt-3 text-xs">
          <p className="inline-flex items-center gap-1.5 font-medium text-[#ABA397]">
            <Bell className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
            <span>লোকাল নোটিফিকেশন (কোনো পুশ সার্ভার নেই)</span>
          </p>
          {([
            ['notifyAdda', 'রাত ১০টার আড্ডার রিমাইন্ডার'],
            ['notifyMatch', 'ম্যাচ হলে জানিও'],
            ['notifyShunlam', 'কেউ “শুনলাম” দিলে জানিও'],
          ] as Array<['notifyAdda' | 'notifyMatch' | 'notifyShunlam', string]>).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#F5F1EB]/8 bg-[#24201C] px-3 py-2.5 cursor-pointer"
            >
              <span className="text-[#F5F1EB]">{label}</span>
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={() => void handleToggleNotify(key)}
                className="h-4 w-4 accent-[#F5B544]"
              />
            </label>
          ))}
          {notifyNote && <p className="text-[11px] text-[#ABA397]">{notifyNote}</p>}
        </div>

        {/* Clear All Local Data */}
        <div className="border-t border-[#F5F1EB]/8 pt-3">
          {!confirmClear ? (
            <button
              type="button"
              data-testid="clear-local-data-btn"
              onClick={() => setConfirmClear(true)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#E5484D]/35 bg-[#E5484D]/10 px-4 py-2.5 text-xs font-medium text-[#E5484D] hover:bg-[#E5484D]/20 min-h-[46px] cursor-pointer"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>এই ফোনের সব ডেটা মুছে ফেলো</span>
            </button>
          ) : (
            <div className="rounded-xl border border-[#E5484D]/45 bg-[#E5484D]/12 p-3.5 space-y-2.5">
              <p className="text-xs text-[#F5F1EB]">
                আজকের নাম, খসড়া, সংরক্ষিত পোস্ট, পরিসংখ্যান ও সব সেটিংস মুছে যাবে। নিশ্চিত?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="confirm-clear-local-data-btn"
                  onClick={() => {
                    onClearLocalData();
                    setConfirmClear(false);
                    setMoodInput('');
                  }}
                  className="flex-1 rounded-xl bg-[#E5484D] px-3 py-2 text-xs font-semibold text-white min-h-[42px] cursor-pointer"
                >
                  হ্যাঁ, সব মুছো
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="flex-1 rounded-xl border border-[#F5F1EB]/15 px-3 py-2 text-xs text-[#F5F1EB] min-h-[42px] cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Honest storage note & Quick links */}
      <section className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-4 space-y-3 text-xs text-[#ABA397]">
        <p className="leading-relaxed">
          <strong className="text-[#F5F1EB]">সৎ স্টোরেজ নোট:</strong> এই অ্যাপে কোনো স্থায়ী ডেটাবেস নেই। সার্ভার রিস্টার্ট বা স্লিপ করলে সব পোস্ট ও কাউন্টার রিসেট হয়ে যায়। তোমার পরিসংখ্যান শুধু তোমার ফোনেই জমা থাকে।
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenRules}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-3 py-2 text-xs text-[#F5F1EB] min-h-[42px] cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
            নিয়মাবলি (বাংলা)
          </button>
          <button
            type="button"
            onClick={onOpenArchitecture}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-3 py-2 text-xs text-[#F5F1EB] min-h-[42px] cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
            নিরাপত্তা ও সীমাবদ্ধতা
          </button>
          <button
            type="button"
            onClick={onOpenAdmin}
            data-testid="open-admin-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/10 bg-[#24201C] px-3 py-2 text-xs text-[#ABA397] hover:text-[#F5F1EB] min-h-[42px] cursor-pointer"
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            অ্যাডমিন মডারেশন
          </button>
        </div>
      </section>
    </main>
  );
};
