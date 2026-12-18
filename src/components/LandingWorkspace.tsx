import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Lock,
  Plus,
  Shield,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  AGE_BRACKETS,
  COUNTRY_OPTIONS,
  FEELING_OPTIONS,
  INTENTION_OPTIONS,
  LANGUAGE_OPTIONS,
  LOCATION_MODES,
  MATCHING_MODES,
  MOOD_OPTIONS,
  REGION_OPTIONS,
  SUGGESTED_INTERESTS,
} from '../core/preferences';
import type { GlobalPresenceStats, UserPreferences } from '../core/types';
import type { NetworkHealthSnapshot } from '../core/networkHealth';
import { LiveOnlineCounter, type PresenceStatus } from './LiveOnlineCounter';
import { NetworkHealthIndicator } from './NetworkHealthIndicator';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingWorkspaceProps {
  preferences: UserPreferences;
  age18Accepted: boolean;
  onChange: (next: UserPreferences) => void;
  onStartChatting: () => void;
  onOpenSettings: () => void;
  onOpenArchitecture: () => void;
  lowBandwidthMode: boolean;
  endedReason: string | null;
  globalStats: GlobalPresenceStats | null;
  presenceStatus: PresenceStatus;
  networkHealth: NetworkHealthSnapshot;
}

export const LandingWorkspace: React.FC<LandingWorkspaceProps> = ({
  preferences,
  age18Accepted,
  onChange,
  onStartChatting,
  onOpenSettings,
  onOpenArchitecture,
  lowBandwidthMode,
  endedReason,
  globalStats,
  presenceStatus,
  networkHealth,
}) => {
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [customInterest, setCustomInterest] = useState('');

  const toggleInterest = (tag: string) => {
    const exists = preferences.interests.includes(tag);
    if (exists) {
      onChange({
        ...preferences,
        interests: preferences.interests.filter((t) => t !== tag),
      });
    } else if (preferences.interests.length < 5) {
      onChange({
        ...preferences,
        interests: [...preferences.interests, tag],
      });
    }
  };

  const addCustomInterest = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customInterest.trim().toLowerCase().slice(0, 24);
    if (!clean) return;
    if (!preferences.interests.includes(clean) && preferences.interests.length < 5) {
      onChange({
        ...preferences,
        interests: [...preferences.interests, clean],
      });
    }
    setCustomInterest('');
  };

  const prefSummary = `${preferences.mood} · ${preferences.intention} · ${preferences.language}`;

  return (
    <main id="top" className="mx-auto max-w-3xl px-4 sm:px-6 pb-16 pt-6 sm:pt-12">
      {endedReason && (
        <div
          role="status"
          className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#101115] px-4 py-3 text-sm text-zinc-200"
        >
          <span>{endedReason}</span>
        </div>
      )}

      {/* Above-the-fold One-Tap Hero (fits cleanly on 390px mobile without scrolling) */}
      <section className="flex flex-col items-center text-center space-y-5 sm:space-y-6">
        <div className="space-y-2.5 sm:space-y-3">
          <p className="text-xs font-medium text-violet-400">
            Encrypted · Ephemeral · No Accounts
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08] text-balance">
            Someone out there wants to talk.
          </h1>
          <p className="text-sm sm:text-lg text-zinc-400 leading-relaxed max-w-lg mx-auto">
            No profiles. No followers. Just real conversations.
          </p>
        </div>

        {/* Live Online Presence — prominent directly above CTA */}
        <div className="w-full flex justify-center">
          <LiveOnlineCounter stats={globalStats} status={presenceStatus} />
        </div>

        {/* Primary One-Tap CTA + Integrated 18+ Legal Notice */}
        <div className="w-full max-w-md space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onStartChatting}
            data-testid="start-chatting-cta"
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 px-6 py-4 text-base font-semibold text-white hover:from-violet-500 hover:to-blue-500 active:scale-[0.99] transition-all min-h-[56px] shadow-xl shadow-violet-950/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050507]"
          >
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Start Chatting</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>

          {!age18Accepted ? (
            <p
              data-testid="age-18-notice"
              className="text-xs text-zinc-400 leading-relaxed px-2"
            >
              By tapping <strong className="text-zinc-200">Start Chatting</strong>, you confirm you
              are <strong className="text-zinc-200">18+</strong> and agree to respectful, ephemeral
              conversation.
            </p>
          ) : (
            <p className="text-[11px] text-zinc-500">
              18+ confirmed · Instant anonymous match · Ends when you leave
            </p>
          )}
        </div>

        {/* Collapsed Optional Preferences Toggle */}
        <div id="preferences" className="w-full max-w-xl pt-1">
          <button
            type="button"
            aria-expanded={preferencesOpen}
            aria-controls="optional-preferences-panel"
            onClick={() => setPreferencesOpen((open) => !open)}
            data-testid="toggle-optional-preferences"
            className="w-full inline-flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#101115] px-4 py-3 text-left text-xs text-zinc-300 hover:border-white/20 hover:bg-[#151720] transition-colors min-h-[48px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <SlidersHorizontal className="h-3.5 w-3.5 text-violet-400 shrink-0" aria-hidden="true" />
              <span className="font-medium text-white shrink-0">Preferences (optional)</span>
              <span className="text-zinc-500 truncate hidden sm:inline">· {prefSummary}</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-zinc-400 shrink-0 transition-transform ${
                preferencesOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {preferencesOpen && (
            <section
              id="optional-preferences-panel"
              aria-label="Optional Matching Preferences"
              className="mt-3 rounded-2xl border border-white/10 bg-[#101115] p-5 text-left space-y-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 pb-3">
                <p className="text-xs text-zinc-400">
                  Optional — skip anytime to match instantly with defaults.
                </p>
                <span className="text-[11px] font-mono-tabular text-zinc-500">18+ Only</span>
              </div>

              {/* Age Bracket */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-300">Age bracket</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {AGE_BRACKETS.map((age) => {
                    const active = preferences.ageBracket === age;
                    return (
                      <button
                        key={age}
                        type="button"
                        onClick={() => onChange({ ...preferences, ageBracket: age })}
                        className={`rounded-xl border px-3 py-2 text-sm font-medium transition-colors min-h-[42px] cursor-pointer ${
                          active
                            ? 'border-violet-500 bg-violet-500/15 text-white'
                            : 'border-white/10 bg-[#17181f] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        {age}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Current Mood & Feeling */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-zinc-300">Current mood</label>
                  <div className="flex flex-wrap gap-1.5">
                    {MOOD_OPTIONS.map((mood) => {
                      const active = preferences.mood === mood;
                      return (
                        <button
                          key={mood}
                          type="button"
                          onClick={() => onChange({ ...preferences, mood })}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[38px] cursor-pointer ${
                            active
                              ? 'border-violet-500 bg-violet-500/20 text-white'
                              : 'border-white/10 bg-[#17181f] text-zinc-300 hover:border-white/20'
                          }`}
                        >
                          {mood}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-zinc-300">Current feeling</label>
                  <div className="flex flex-wrap gap-1.5">
                    {FEELING_OPTIONS.map((feeling) => {
                      const active = preferences.feeling === feeling;
                      return (
                        <button
                          key={feeling}
                          type="button"
                          onClick={() => onChange({ ...preferences, feeling })}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[38px] cursor-pointer ${
                            active
                              ? 'border-blue-500 bg-blue-500/20 text-white'
                              : 'border-white/10 bg-[#17181f] text-zinc-300 hover:border-white/20'
                          }`}
                        >
                          {feeling}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Conversation Intention */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Conversation intention
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {INTENTION_OPTIONS.map((intention) => {
                    const active = preferences.intention === intention;
                    return (
                      <button
                        key={intention}
                        type="button"
                        onClick={() => onChange({ ...preferences, intention })}
                        className={`rounded-xl border px-2.5 py-2 text-xs font-medium text-left transition-colors min-h-[42px] cursor-pointer ${
                          active
                            ? 'border-violet-500 bg-violet-500/15 text-white'
                            : 'border-white/10 bg-[#17181f] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        {intention}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Location & Language */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label htmlFor="location-select" className="block text-xs font-medium text-zinc-300">
                    Location preference (no GPS)
                  </label>
                  <select
                    id="location-select"
                    value={preferences.locationMode}
                    onChange={(e) =>
                      onChange({
                        ...preferences,
                        locationMode: e.target.value as UserPreferences['locationMode'],
                      })
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[42px]"
                  >
                    {LOCATION_MODES.map((loc) => (
                      <option key={loc.value} value={loc.value}>
                        {loc.label}
                      </option>
                    ))}
                  </select>

                  {(preferences.locationMode === 'manual_country' ||
                    preferences.locationMode === 'same_country') && (
                    <select
                      aria-label="Select country"
                      value={preferences.countryCode}
                      onChange={(e) => onChange({ ...preferences, countryCode: e.target.value })}
                      className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[42px]"
                    >
                      <option value="">Choose country (or leave blank for Anywhere)</option>
                      {COUNTRY_OPTIONS.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  )}

                  {preferences.locationMode === 'same_region' && (
                    <select
                      aria-label="Select region"
                      value={preferences.region}
                      onChange={(e) => onChange({ ...preferences, region: e.target.value })}
                      className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[42px]"
                    >
                      {REGION_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="space-y-2">
                  <label htmlFor="language-select" className="block text-xs font-medium text-zinc-300">
                    Preferred language
                  </label>
                  <select
                    id="language-select"
                    value={preferences.language}
                    onChange={(e) =>
                      onChange({
                        ...preferences,
                        language: e.target.value as UserPreferences['language'],
                      })
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[42px]"
                  >
                    {LANGUAGE_OPTIONS.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>

                  <label htmlFor="mode-select" className="block text-xs font-medium text-zinc-300 pt-1">
                    Matching mode
                  </label>
                  <select
                    id="mode-select"
                    value={preferences.matchingMode}
                    onChange={(e) =>
                      onChange({
                        ...preferences,
                        matchingMode: e.target.value as UserPreferences['matchingMode'],
                      })
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[42px]"
                  >
                    {MATCHING_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Optional Interests */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-300">
                    Optional interests (up to 5)
                  </label>
                  <span className="text-xs font-mono-tabular text-zinc-500">
                    {preferences.interests.length}/5
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTED_INTERESTS.map((tag) => {
                    const active = preferences.interests.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleInterest(tag)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[36px] cursor-pointer ${
                          active
                            ? 'border-blue-500 bg-blue-500/20 text-white'
                            : 'border-white/10 bg-[#17181f] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <form onSubmit={addCustomInterest} className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={customInterest}
                    onChange={(e) => setCustomInterest(e.target.value)}
                    placeholder="Add custom topic..."
                    aria-label="Add custom interest"
                    maxLength={24}
                    className="flex-1 rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white placeholder:text-zinc-500 min-h-[42px]"
                  />
                  <button
                    type="submit"
                    aria-label="Add interest"
                    className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-[#17181f] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 min-h-[42px] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add
                  </button>
                </form>
                {preferences.interests.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {preferences.interests.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleInterest(tag)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-2.5 py-1 text-xs text-violet-200 cursor-pointer"
                      >
                        <span>{tag}</span>
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onStartChatting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-3 text-sm font-semibold text-white hover:from-violet-500 hover:to-blue-500 min-h-[46px] cursor-pointer"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                Start Chatting
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </section>
          )}
        </div>

        {/* Compact Diagnostics & Quick Controls */}
        <div className="w-full max-w-xl space-y-3 pt-4">
          <NetworkHealthIndicator health={networkHealth} />

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-zinc-400">
            <span>ECDH P-256 + AES-256-GCM</span>
            <span aria-hidden="true">·</span>
            <span>WebRTC DTLS-SRTP</span>
            <span aria-hidden="true">·</span>
            <span>Zero Message Storage</span>
            {lowBandwidthMode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-blue-400">Low-Bandwidth Active</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#101115] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-[#17181f] transition-colors min-h-[40px] cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
              Privacy &amp; Relay Controls
            </button>
            <button
              type="button"
              onClick={onOpenArchitecture}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#101115] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-[#17181f] transition-colors min-h-[40px] cursor-pointer"
            >
              <Shield className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
              Security &amp; Limits
            </button>
            <PWAInstallButton />
          </div>
        </div>
      </section>

      {/* Honest Privacy & Architecture Summary (below the fold) */}
      <section
        id="guarantees"
        className="mt-14 border-t border-white/10 pt-8 grid grid-cols-1 md:grid-cols-2 gap-6"
      >
        <div className="space-y-1.5">
          <h2 className="font-display text-sm font-semibold text-white">
            01. Honest Privacy Boundaries
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            No accounts, friend lists, or server chat logs. Only a non-identifying 18+ confirmation
            flag may be saved in browser localStorage so returning visitors skip the prompt.
            JavaScript cannot block OS screenshots or hide network metadata from TURN relays.
          </p>
        </div>
        <div className="space-y-1.5">
          <h2 className="font-display text-sm font-semibold text-white">
            02. Verified Ephemeral Cryptography
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Every match generates fresh ECDH P-256 keys, derives separate AES-256-GCM keys via
            HKDF-SHA256 for text, media, and games, and provides a 6-part Safety Number to verify
            no signaling tampering occurred.
          </p>
        </div>
      </section>
    </main>
  );
};
