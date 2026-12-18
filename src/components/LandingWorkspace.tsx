import React, { useState } from 'react';
import { ArrowRight, Lock, Plus, Shield, SlidersHorizontal, X } from 'lucide-react';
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
  validatePreferencesForQueue,
} from '../core/preferences';
import type { GlobalPresenceStats, UserPreferences } from '../core/types';
import type { NetworkHealthSnapshot } from '../core/networkHealth';
import { LiveOnlineCounter, type PresenceStatus } from './LiveOnlineCounter';
import { NetworkHealthIndicator } from './NetworkHealthIndicator';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingWorkspaceProps {
  preferences: UserPreferences;
  onChange: (next: UserPreferences) => void;
  onFindStranger: () => void;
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
  onChange,
  onFindStranger,
  onOpenSettings,
  onOpenArchitecture,
  lowBandwidthMode,
  endedReason,
  globalStats,
  presenceStatus,
  networkHealth,
}) => {
  const [customInterest, setCustomInterest] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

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

  const handleSubmit = () => {
    const check = validatePreferencesForQueue(preferences);
    if (!check.valid) {
      setValidationError(check.error || 'Please complete required selections.');
      return;
    }
    setValidationError(null);
    onFindStranger();
  };

  return (
    <main id="top" className="mx-auto max-w-7xl px-4 sm:px-6 pb-16 pt-5 sm:pt-8">
      {endedReason && (
        <div
          role="status"
          className="mb-8 flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#101115] px-4 py-3 text-sm text-zinc-200"
        >
          <span>{endedReason}</span>
        </div>
      )}

      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-4">
            <p className="text-xs font-medium text-violet-400">
              Ephemeral Peer-to-Peer Communication
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08] text-balance">
              Someone out there wants to talk.
            </h1>
            <p className="text-base sm:text-lg text-zinc-400 leading-relaxed max-w-lg">
              No profiles. No followers. Just real conversations.
            </p>
          </div>

          <div className="space-y-3">
            <LiveOnlineCounter stats={globalStats} status={presenceStatus} />
            <NetworkHealthIndicator health={networkHealth} />
          </div>

          {/* Unboxed clean metadata summary */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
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

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#101115] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-[#17181f] transition-colors min-h-[40px]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
              Privacy & Relay Controls
            </button>
            <button
              type="button"
              onClick={onOpenArchitecture}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#101115] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-[#17181f] transition-colors min-h-[40px]"
            >
              <Shield className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
              Security & Limits
            </button>
            <PWAInstallButton />
          </div>

          {/* Minimalist Architecture Card */}
          <div className="rounded-2xl border border-white/10 bg-[#101115] p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-white">
              01. Honest Privacy Boundaries
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Messages, voice notes, photos, and videos stay in volatile memory and transfer peer-to-peer.
              No browser localStorage or server chat logs are written. However, JavaScript cannot block
              OS-level screenshots, guarantee physical RAM erasure, or hide network metadata from TURN
              relays when relay-only mode is enabled.
            </p>
          </div>
        </div>

        {/* Preference Engine Form (Screen 2) */}
        <section
          id="preferences"
          aria-label="Temporary Matching Preferences"
          className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#101115] p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Session Preferences
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Temporary selections only — cleared automatically when your session ends.
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-zinc-500">18+ Only</span>
          </div>

          {/* 1. Age Bracket */}
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-zinc-300">
              1. Age bracket
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {AGE_BRACKETS.map((age) => {
                const active = preferences.ageBracket === age;
                return (
                  <button
                    key={age}
                    type="button"
                    onClick={() => onChange({ ...preferences, ageBracket: age })}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors min-h-[44px] ${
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
            <label className="flex items-start gap-3 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={preferences.ageConfirmed18Plus}
                onChange={(e) => {
                  setValidationError(null);
                  onChange({ ...preferences, ageConfirmed18Plus: e.target.checked });
                }}
                className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#17181f] text-violet-600 focus:ring-violet-500"
              />
              <span className="text-xs text-zinc-300">
                I confirm I am 18 years or older and agree to respectful, lawful ephemeral conversation.
              </span>
            </label>
          </div>

          {/* 2. Current Mood & 3. Current Feeling */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-300">2. Current mood</label>
              <div className="flex flex-wrap gap-1.5">
                {MOOD_OPTIONS.map((mood) => {
                  const active = preferences.mood === mood;
                  return (
                    <button
                      key={mood}
                      type="button"
                      onClick={() => onChange({ ...preferences, mood })}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors min-h-[40px] ${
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
              <label className="block text-xs font-medium text-zinc-300">3. Current feeling</label>
              <div className="flex flex-wrap gap-1.5">
                {FEELING_OPTIONS.map((feeling) => {
                  const active = preferences.feeling === feeling;
                  return (
                    <button
                      key={feeling}
                      type="button"
                      onClick={() => onChange({ ...preferences, feeling })}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors min-h-[40px] ${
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

          {/* 4. Conversation Intention */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">4. Conversation intention</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {INTENTION_OPTIONS.map((intention) => {
                const active = preferences.intention === intention;
                return (
                  <button
                    key={intention}
                    type="button"
                    onClick={() => onChange({ ...preferences, intention })}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-medium text-left transition-colors min-h-[44px] ${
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

          {/* 5. Location & 6. Language */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="location-select" className="block text-xs font-medium text-zinc-300">
                5. Location preference (optional, no GPS)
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
                className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2.5 text-sm text-white min-h-[44px]"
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
                  className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[44px]"
                >
                  <option value="">Choose country...</option>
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
                  className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[44px]"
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
                6. Preferred language (optional)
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
                className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2.5 text-sm text-white min-h-[44px]"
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
                className="w-full rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white min-h-[44px]"
              >
                {MATCHING_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 7. Optional Interests */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-300">
                7. Optional interests (up to 5)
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
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[36px] ${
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
                className="flex-1 rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-sm text-white placeholder:text-zinc-500 min-h-[44px]"
              />
              <button
                type="submit"
                aria-label="Add interest"
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-[#17181f] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 min-h-[44px]"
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-2.5 py-1 text-xs text-violet-200"
                  >
                    <span>{tag}</span>
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {validationError && (
            <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {validationError}
            </p>
          )}

          {/* 8. Primary CTA */}
          <div className="pt-2">
            <button
              type="button"
              onClick={handleSubmit}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-6 py-3.5 text-sm font-semibold text-white hover:from-violet-500 hover:to-blue-500 transition-all min-h-[48px] shadow-lg shadow-violet-950/40 cursor-pointer"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              FIND A STRANGER
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      </section>

      {/* Zero-Persistence Guarantees Section */}
      <section id="guarantees" className="mt-16 border-t border-white/10 pt-10 grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="space-y-2">
          <h3 className="font-display text-sm font-semibold text-white">02. Zero-Persistence Architecture</h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            No user accounts, no friend lists, no message database, and no browser storage of chat text.
            Server memory holds only active queue and signaling mappings until disconnect.
          </p>
        </div>
        <div className="space-y-2">
          <h3 className="font-display text-sm font-semibold text-white">03. Verified Cryptography</h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Every match generates fresh ECDH P-256 keys, derives separate AES-256-GCM keys via HKDF-SHA256
            for text, media, and games, and exposes a 6-part Safety Number to detect signaling tampering.
          </p>
        </div>
        <div className="space-y-2">
          <h3 className="font-display text-sm font-semibold text-white">04. Built for Real Networks</h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Chunked encrypted media transfers with backpressure, adaptive image compression, low-bandwidth
            mode for 2G/3G mobile data, and relay-only ICE option to avoid exposing direct peer IP addresses.
          </p>
        </div>
      </section>
    </main>
  );
};
