import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
  BellOff,
  BookOpen,
  Camera,
  Clock,
  CloudSun,
  CornerUpLeft,
  Eye,
  Film,
  Flag,
  Gamepad2,
  Lock,
  LogOut,
  Minimize2,
  Maximize2,
  Mic,
  Phone,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Smile,
  Video,
  X,
} from 'lucide-react';
import { UI_STRINGS, type UiLocale } from '../core/i18n';
import { dismissFirstMatchSafety, isFirstMatchSafetyDismissed } from '../core/adda';
import { SAME_SKY_CITIES, formatSameSkyLine } from '../core/sameSky';
import type { SessionSnapshot } from '../core/session';
import type { EphemeralMessage, ExpirationPreset, GameId, SafetySettings } from '../core/types';
import type { ValidatedMediaKind } from '../core/media';
import {
  SESSION_REMINDER_OPTIONS,
  detectPersonalInfoBeforeSend,
  formatElapsedTime,
  playSubtleNotificationChime,
} from '../core/conversationControls';
import { CallOverlay } from './CallOverlay';
import { NetworkHealthIndicator } from './NetworkHealthIndicator';
import { StoryBuilderModal } from './StoryBuilderModal';

const GamesPanel = lazy(() =>
  import('./GamesPanel').then((m) => ({ default: m.GamesPanel })),
);
const MediaComposerModal = lazy(() =>
  import('./MediaComposerModal').then((m) => ({ default: m.MediaComposerModal })),
);

interface ChatWorkspaceProps {
  locale: UiLocale;
  snapshot: SessionSnapshot;
  safetySettings: SafetySettings;
  onSendText: (text: string, expiration: ExpirationPreset, replyTo?: EphemeralMessage) => void;
  onTyping: (isTyping: boolean) => void;
  onReact: (msgId: string, emoji: string) => void;
  onMarkRead: () => void;
  onMarkMediaOpened: (msgId: string) => void;
  onConsumeViewOnce: (msgId: string) => void;
  onSendMedia: (params: {
    bytes: Uint8Array;
    mimeType: string;
    mediaType: ValidatedMediaKind;
    expiration: 'view_once' | '10s' | '30s';
    blurBeforeOpen: boolean;
    durationSec?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  onStartCall: (mode: 'voice' | 'video') => Promise<{ ok: boolean; error?: string }>;
  onAcceptCall: () => void;
  onDeclineCall: () => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onSelectGame: (id: GameId | null) => void;
  onGameAction: (gameId: GameId, action: string, data: Record<string, unknown>) => void;
  onShareSameSky: (cityId: string | null) => void;
  onNextStranger: () => void;
  onBlockAndLeave: () => void;
  onLeaveSession: () => void;
  onPanicExit: () => void;
  onOpenVerify: () => void;
  onOpenReport: () => void;
  onOpenSettings: () => void;
}

const REACTION_CHOICES = ['👍', '❤️', '😂', '😮', '🙏'];

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  locale,
  snapshot,
  safetySettings,
  onSendText,
  onTyping,
  onReact,
  onMarkRead,
  onMarkMediaOpened,
  onConsumeViewOnce,
  onSendMedia,
  onStartCall,
  onAcceptCall,
  onDeclineCall,
  onEndCall,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onSelectGame,
  onGameAction,
  onShareSameSky,
  onNextStranger,
  onBlockAndLeave,
  onLeaveSession,
  onPanicExit,
  onOpenVerify,
  onOpenReport,
  onOpenSettings,
}) => {
  const [draft, setDraft] = useState('');
  const [expiration, setExpiration] = useState<ExpirationPreset>(safetySettings.defaultExpiration);
  const [replyTo, setReplyTo] = useState<EphemeralMessage | undefined>(undefined);
  const [showGames, setShowGames] = useState(false);
  const [showStoryBuilder, setShowStoryBuilder] = useState(false);
  const [showSameSkyPicker, setShowSameSkyPicker] = useState(false);
  const [safetyTipDismissed, setSafetyTipDismissed] = useState(() => isFirstMatchSafetyDismissed());
  const [composerTab, setComposerTab] = useState<'photo' | 'video' | 'voice' | null>(null);
  const [viewerMsgId, setViewerMsgId] = useState<string | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [reactionTargetId, setReactionTargetId] = useState<string | null>(null);
  const [compactLayout, setCompactLayout] = useState(false);
  const [notificationsMuted, setNotificationsMuted] = useState(false);
  const [reminderMinutes, setReminderMinutes] = useState(0);
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [sessionElapsedSec, setSessionElapsedSec] = useState(0);
  const [confirmAction, setConfirmAction] = useState<'next' | 'end' | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);
  const strings = UI_STRINGS[locale];

  const piiWarning = useMemo(() => detectPersonalInfoBeforeSend(draft), [draft]);

  useEffect(() => {
    const started = Date.now();
    setSessionElapsedSec(0);
    setReminderDismissed(false);
    const id = setInterval(() => {
      setSessionElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [snapshot.roomId]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const behavior = safetySettings.lowBandwidthMode ? 'auto' : 'smooth';
    listEndRef.current?.scrollIntoView({ behavior });
    if (snapshot.unreadCount > 0) {
      onMarkRead();
    }
    if (
      !notificationsMuted &&
      snapshot.messages.length > prevMsgCountRef.current &&
      snapshot.messages[snapshot.messages.length - 1]?.sender === 'peer'
    ) {
      if (typeof document !== 'undefined' && (document.hidden || !document.hasFocus())) {
        playSubtleNotificationChime();
      }
    }
    prevMsgCountRef.current = snapshot.messages.length;
  }, [snapshot.messages.length, notificationsMuted, safetySettings.lowBandwidthMode]);

  const reminderDue =
    reminderMinutes > 0 && !reminderDismissed && sessionElapsedSec >= reminderMinutes * 60;

  // Debounced typing notification for high-latency resilience (260–960ms RTT)
  const handleDraftChange = (val: string) => {
    setDraft(val);
    const now = Date.now();
    if (val.trim().length > 0 && now - lastTypingSentRef.current > 1200) {
      lastTypingSentRef.current = now;
      onTyping(true);
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      onTyping(false);
    }, 1500);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || snapshot.spamCooldownSec > 0) return;
    onSendText(draft, expiration, replyTo);
    setDraft('');
    setReplyTo(undefined);
    onTyping(false);
  };

  const handleIcebreakerTap = (starter: string) => {
    if (snapshot.spamCooldownSec > 0) return;
    onSendText(starter, expiration);
  };

  const viewerMsg = snapshot.messages.find((m) => m.id === viewerMsgId) || null;

  const transportLabel =
    snapshot.privacy.transportKind === 'webrtc_p2p'
      ? 'Direct P2P'
      : snapshot.privacy.transportKind === 'webrtc_relay'
        ? 'TURN Relay'
        : snapshot.privacy.transportKind === 'ws_e2ee_fallback'
          ? 'E2EE Relay'
          : 'Negotiating';

  const startCallWithFeedback = async (mode: 'voice' | 'video') => {
    setCallError(null);
    const res = await onStartCall(mode);
    if (!res.ok && res.error) {
      setCallError(res.error);
    }
  };

  const showIcebreakers = snapshot.icebreakers.length > 0;

  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] sm:h-[calc(100vh-3.5rem)] max-w-6xl flex-col px-2.5 sm:px-6 py-2.5 sm:py-3 gap-2">
      {/* Privacy Indicators & Session Controls Header */}
      <section
        aria-label="Active Session Status and Safety Controls"
        className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] px-3.5 py-2.5 flex flex-col gap-2 shrink-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                snapshot.privacy.e2eeVerified ? 'text-[#F5B544]' : 'text-[#ABA397]'
              }`}
            >
              {snapshot.privacy.e2eeVerified ? (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {snapshot.privacy.e2eeVerified ? 'End-to-End Encrypted' : 'Securing Keys'}
            </span>
            <span aria-hidden="true" className="text-[#5C554C]">·</span>
            <span className="text-[#F5F1EB]/85">{transportLabel}</span>
            {snapshot.privacy.cameraActive && (
              <>
                <span aria-hidden="true" className="text-[#5C554C]">·</span>
                <span className="text-[#E5484D] font-medium">Camera Active</span>
              </>
            )}
            {snapshot.privacy.microphoneActive && (
              <>
                <span aria-hidden="true" className="text-[#5C554C]">·</span>
                <span className="text-[#E5484D] font-medium">Mic Active</span>
              </>
            )}
          </div>

          {(snapshot.peerAlias || snapshot.peerSummary) && (
            <p className="text-[11px] text-[#ABA397] truncate" data-testid="chat-peer-alias">
              {snapshot.peerAlias ? (
                <span className="font-semibold text-[#F5B544] mr-1.5">
                  {snapshot.peerAlias}
                </span>
              ) : null}
              {snapshot.peerMood ? <span className="italic mr-1.5">“{snapshot.peerMood}”</span> : null}
              {snapshot.peerSummary ? (
                <span>
                  {snapshot.peerSummary.ageBracket} · {snapshot.peerSummary.mood} ·{' '}
                  {snapshot.peerSummary.language}
                </span>
              ) : null}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F5F1EB]/8 pt-2">
          <NetworkHealthIndicator health={snapshot.networkHealth} compact />

          <button
            type="button"
            onClick={onOpenVerify}
            aria-label="Verify Safety Number"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544] ${
              snapshot.sasConfirmed
                ? 'border-[#F5B544]/50 bg-[#F5B544]/15 text-[#F5B544]'
                : 'border-[#F5F1EB]/12 bg-[#24201C] text-[#F5F1EB] hover:bg-[#2F2A25]'
            }`}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {snapshot.sasConfirmed ? 'Verified' : 'Verify Keys'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void startCallWithFeedback('voice')}
            aria-label="Start Voice Call"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-2.5 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#2F2A25] min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
          >
            <Phone className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
            <span className="hidden sm:inline">Voice</span>
          </button>

          <button
            type="button"
            onClick={() => void startCallWithFeedback('video')}
            aria-label="Start Video Call"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-2.5 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#2F2A25] min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
          >
            <Video className="h-3.5 w-3.5 text-[#F5B544]" aria-hidden="true" />
            <span className="hidden sm:inline">Video</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGames((s) => !s)}
            aria-expanded={showGames}
            aria-label="গেম ও টুলস খোলো"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544] ${
              showGames
                ? 'border-[#F5B544] bg-[#F5B544] text-[#12100E]'
                : 'border-[#F5F1EB]/12 bg-[#24201C] text-[#F5F1EB] hover:bg-[#2F2A25]'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Games</span>
          </button>

          <button
            type="button"
            data-testid="open-story-builder-btn"
            onClick={() => setShowStoryBuilder(true)}
            aria-label="গল্প বানানো শুরু করো"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5B544]/35 bg-[#24201C] px-2.5 py-2 text-xs font-medium text-[#F5B544] hover:bg-[#F5B544]/15 min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">গল্প</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Privacy Settings"
            className="inline-flex items-center justify-center rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-2.5 py-2 text-[#ABA397] hover:text-[#F5F1EB] min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {/* One-tap Block (never rematches this session) */}
          <button
            type="button"
            data-testid="one-tap-block-btn"
            onClick={onBlockAndLeave}
            aria-label="Block stranger for this session"
            title="Block stranger"
            className="inline-flex items-center justify-center rounded-xl border border-[#E5484D]/30 bg-[#24201C] px-2.5 py-2 text-[#E5484D] hover:bg-[#E5484D]/15 min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5484D]"
          >
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {/* One-tap Report (opens report + block modal) */}
          <button
            type="button"
            data-testid="one-tap-report-btn"
            onClick={onOpenReport}
            aria-label="Report stranger"
            title="Report stranger"
            className="inline-flex items-center justify-center rounded-xl border border-[#E5484D]/30 bg-[#24201C] px-2.5 py-2 text-[#E5484D] hover:bg-[#E5484D]/15 min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5484D]"
          >
            <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('end')}
            aria-label="End conversation"
            className="inline-flex items-center justify-center rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-2.5 py-2 text-[#ABA397] hover:text-[#F5F1EB] min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('next')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#24201C] border border-[#F5B544]/40 px-3 py-2 text-xs font-semibold text-[#F5B544] hover:bg-[#F5B544]/15 min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Next Stranger</span>
          </button>
        </div>
      </section>

      {/* Subtle Conversation Utilities Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#ABA397] shrink-0">
        <div className="flex flex-wrap items-center gap-2.5 font-mono-tabular">
          <span className="inline-flex items-center gap-1 text-[#F5F1EB]/85">
            <Clock className="h-3 w-3 text-[#F5B544]" aria-hidden="true" />
            {formatElapsedTime(sessionElapsedSec)}
          </span>
          <select
            aria-label="Conversation duration reminder"
            value={reminderMinutes}
            onChange={(e) => {
              setReminderMinutes(Number(e.target.value));
              setReminderDismissed(false);
            }}
            className="rounded-lg border border-[#F5F1EB]/10 bg-[#1B1815] px-2 py-1 text-[11px] text-[#F5F1EB]/85 min-h-[28px]"
          >
            {SESSION_REMINDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setNotificationsMuted((m) => !m)}
            aria-label={notificationsMuted ? 'Unmute notification chime' : 'Mute notification chime'}
            className="inline-flex items-center gap-1 rounded-lg border border-[#F5F1EB]/10 bg-[#1B1815] px-2 py-1 text-[11px] text-[#ABA397] hover:text-[#F5F1EB] min-h-[28px] cursor-pointer"
          >
            {notificationsMuted ? (
              <BellOff className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Bell className="h-3 w-3 text-[#F5B544]" aria-hidden="true" />
            )}
            <span>{notificationsMuted ? 'Muted' : 'Chime On'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCompactLayout((c) => !c)}
            aria-label={compactLayout ? 'Switch to full chat layout' : 'Switch to compact chat layout'}
            className="inline-flex items-center gap-1 rounded-lg border border-[#F5F1EB]/10 bg-[#1B1815] px-2 py-1 text-[11px] text-[#ABA397] hover:text-[#F5F1EB] min-h-[28px] cursor-pointer"
          >
            {compactLayout ? (
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Minimize2 className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{compactLayout ? 'Full' : 'Compact'}</span>
          </button>
        </div>
      </div>

      {reminderDue && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-[#F5B544]/35 bg-[#F5B544]/10 px-4 py-2 text-xs text-[#F5F1EB] shrink-0"
        >
          <span>Reminder: You have been chatting for {reminderMinutes} minutes.</span>
          <button
            type="button"
            onClick={() => setReminderDismissed(true)}
            className="text-xs font-medium text-[#F5B544] hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* First-match safety card (dismissible, remembered in localStorage, Bangla first) */}
      {!safetyTipDismissed && (
        <div
          role="region"
          aria-label="নিরাপত্তা পরামর্শ"
          data-testid="first-match-safety-card"
          className="rounded-xl border border-[#F5B544]/30 bg-[#1B1815] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-[#F5F1EB] shrink-0"
        >
          <span className="leading-snug">
            <strong className="text-[#F5B544]">সাবধান থেকো:</strong> নিজের নাম, ফোন, বিকাশ নম্বর বা সোশ্যাল লিংক অপরিচিত কাউকে দিও না। খারাপ লাগলে ২ ট্যাপে রিপোর্ট করো।
          </span>
          <button
            type="button"
            data-testid="dismiss-safety-card-btn"
            onClick={() => {
              dismissFirstMatchSafety();
              setSafetyTipDismissed(true);
            }}
            aria-label="নিরাপত্তা বার্তা বন্ধ করো"
            className="shrink-0 rounded-lg border border-[#F5F1EB]/12 bg-[#24201C] px-3 py-1.5 text-[11px] font-medium text-[#F5F1EB] hover:bg-[#2F2A25] min-h-[38px] cursor-pointer"
          >
            বুঝেছি
          </button>
        </div>
      )}

      {/* "একই আকাশ" (Same Sky) — city-level, opt-in side-by-side sky comparison */}
      <div
        data-testid="same-sky-bar"
        className="rounded-xl border border-[#F5F1EB]/10 bg-[#1B1815] px-3.5 py-2 text-xs shrink-0"
      >
        {snapshot.selfSky || snapshot.peerSky ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              data-testid="same-sky-result"
              className="inline-flex items-center gap-1.5 text-[#F5F1EB] font-medium"
            >
              <CloudSun className="h-3.5 w-3.5 text-[#F5B544] shrink-0" aria-hidden="true" />
              <span>{formatSameSkyLine(snapshot.selfSky, snapshot.peerSky, locale)}</span>
            </span>
            {!snapshot.selfSky && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="same-sky-open-picker"
                  onClick={() => setShowSameSkyPicker((v) => !v)}
                  className="rounded-lg border border-[#F5B544]/35 bg-[#24201C] px-2.5 py-1 text-[11px] font-medium text-[#F5B544] hover:bg-[#F5B544]/15 min-h-[34px] cursor-pointer"
                >
                  {snapshot.sameSkyLoading
                    ? 'লোড হচ্ছে…'
                    : locale === 'en'
                      ? 'Add my city'
                      : 'আমার শহর দাও'}
                </button>
                <button
                  type="button"
                  data-testid="same-sky-decline-btn"
                  onClick={() => {
                    setShowSameSkyPicker(false);
                    onShareSameSky(null);
                  }}
                  className="rounded-lg border border-[#F5F1EB]/10 px-2.5 py-1 text-[11px] text-[#ABA397] hover:text-[#F5F1EB] min-h-[34px] cursor-pointer"
                >
                  {locale === 'en' ? 'Skip' : 'বাদ দাও'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[#ABA397]">
              <CloudSun className="h-3.5 w-3.5 text-[#F5B544] shrink-0" aria-hidden="true" />
              <span>
                {locale === 'en'
                  ? 'Same Sky — share your city sky (optional, no GPS)'
                  : 'একই আকাশ — তোমার শহরের আকাশ জানাও (ঐচ্ছিক, GPS নেই)'}
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="same-sky-open-picker"
                onClick={() => setShowSameSkyPicker((v) => !v)}
                className="rounded-lg border border-[#F5B544]/35 bg-[#24201C] px-2.5 py-1 text-[11px] font-medium text-[#F5B544] hover:bg-[#F5B544]/15 min-h-[34px] cursor-pointer"
              >
                {snapshot.sameSkyLoading
                  ? 'লোড হচ্ছে…'
                  : locale === 'en'
                    ? 'Share city'
                    : 'শহর বাছো'}
              </button>
              <button
                type="button"
                data-testid="same-sky-decline-btn"
                onClick={() => {
                  setShowSameSkyPicker(false);
                  onShareSameSky(null);
                }}
                className="rounded-lg border border-[#F5F1EB]/10 px-2.5 py-1 text-[11px] text-[#ABA397] hover:text-[#F5F1EB] min-h-[34px] cursor-pointer"
              >
                {locale === 'en' ? 'Skip' : 'বাদ দাও'}
              </button>
            </div>
          </div>
        )}

        {showSameSkyPicker && (
          <div className="mt-2 pt-2 border-t border-[#F5F1EB]/8 flex flex-wrap gap-1.5">
            {SAME_SKY_CITIES.map((city) => (
              <button
                key={city.id}
                type="button"
                data-testid={`sky-city-${city.id}`}
                onClick={() => {
                  setShowSameSkyPicker(false);
                  onShareSameSky(city.id);
                }}
                className="rounded-lg border border-[#F5F1EB]/12 bg-[#24201C] px-2.5 py-1.5 text-[11px] text-[#F5F1EB] hover:border-[#F5B544] hover:text-[#F5B544] min-h-[36px] cursor-pointer"
              >
                {locale === 'en' ? city.cityEn : city.cityBn}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Reconnecting / Restarting / Status / Call Error Banners */}
      {(snapshot.lifecycle === 'RECONNECTING' ||
        snapshot.serverRestartBanner ||
        snapshot.statusBanner ||
        callError) && (
        <div
          role="status"
          data-testid="reconnect-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5B544]/40 bg-[#F5B544]/10 px-4 py-2.5 text-xs text-[#F5F1EB] shrink-0"
        >
          <span className="flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 text-[#F5B544] animate-spin" aria-hidden="true" />
            {callError ||
              (snapshot.serverRestartBanner
                ? locale === 'en'
                  ? snapshot.serverRestartBanner.messageEn
                  : snapshot.serverRestartBanner.messageBn
                : snapshot.statusBanner) ||
              'Reconnecting peer session…'}
          </span>
          <button
            type="button"
            onClick={onPanicExit}
            className="text-[#E5484D] hover:underline font-medium cursor-pointer"
          >
            Panic Exit
          </button>
        </div>
      )}

      {/* Active Call Panel */}
      <CallOverlay
        call={snapshot.call}
        quality={snapshot.callQuality}
        networkHealth={snapshot.networkHealth}
        localStream={snapshot.localStream}
        remoteStream={snapshot.remoteStream}
        onAccept={onAcceptCall}
        onDecline={onDeclineCall}
        onEnd={onEndCall}
        onToggleMute={onToggleMute}
        onToggleCamera={onToggleCamera}
        onSwitchCamera={onSwitchCamera}
      />

      {/* Interactive Games & Assistant Drawer */}
      {showGames && (
        <Suspense
          fallback={
            <div className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-4 text-xs text-[#ABA397]">
              Loading games &amp; conversation tools…
            </div>
          }
        >
          <GamesPanel
            gameState={snapshot.gameState}
            allowCloudTranslation={safetySettings.allowCloudTranslation}
            onSelectGame={onSelectGame}
            onGameAction={onGameAction}
            onInsertPrompt={(text) => setDraft(text)}
            onClose={() => setShowGames(false)}
          />
        </Suspense>
      )}

      {/* Ephemeral Message Stream */}
      <section
        aria-label="Encrypted Messages"
        className={`flex-1 min-h-[84px] overflow-y-auto rounded-2xl border border-[#F5F1EB]/10 bg-[#171412] ${
          compactLayout ? 'p-2.5 space-y-1.5' : 'p-3.5 space-y-3'
        }`}
      >
        {snapshot.messages.length === 0 && (
          <div className="flex min-h-full flex-col items-center justify-center text-center px-3 py-3 space-y-1">
            <p className="font-display text-sm sm:text-base font-semibold text-[#F5F1EB]">
              Connected — say hello!
            </p>
            <p className="text-[11px] sm:text-xs text-[#ABA397] max-w-md leading-relaxed">
              Everything is end-to-end encrypted and vanishes when either person leaves.
            </p>
          </div>
        )}

        {snapshot.messages.map((msg) => {
          const isSelf = msg.sender === 'self';
          const remainingSec = msg.expiresAt
            ? Math.max(0, Math.ceil((msg.expiresAt - Date.now()) / 1000))
            : null;

          return (
            <div
              key={msg.id}
              data-testid={`msg-${msg.sender}`}
              className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
            >
              <div
                onCopy={(e) => e.preventDefault()}
                onContextMenu={(e) => e.preventDefault()}
                className={`no-copy-surface max-w-[85%] sm:max-w-[70%] rounded-2xl border ${
                  compactLayout ? 'px-3 py-1.5 space-y-1' : 'px-4 py-2.5 space-y-1.5'
                } ${
                  isSelf
                    ? 'border-[#F5B544]/35 bg-[#352712] text-[#F5F1EB]'
                    : 'border-[#F5F1EB]/10 bg-[#24201C] text-[#F5F1EB]'
                }`}
              >
                {msg.replyPreview && (
                  <div className="rounded-lg border border-[#F5F1EB]/10 bg-black/25 px-2.5 py-1 text-[11px] text-[#ABA397]">
                    Replying to: {msg.replyPreview}
                  </div>
                )}

                {msg.kind === 'text' && msg.text && (
                  <p className="text-sm leading-relaxed break-words">{msg.text}</p>
                )}

                {msg.media && (
                  <div className="space-y-2">
                    {msg.media.expired ? (
                      <p className="text-xs italic text-[#ABA397]">
                        Ephemeral {msg.media.mediaType} expired and cleared.
                      </p>
                    ) : msg.media.mediaType === 'voice' ? (
                      <div className="space-y-1">
                        <audio
                          src={msg.media.objectUrl}
                          controls
                          onEnded={() => {
                            if (msg.media?.expiration === 'view_once' && !isSelf) {
                              onConsumeViewOnce(msg.id);
                            }
                          }}
                          className="max-w-full"
                        />
                        <p className="text-[11px] text-[#ABA397]">
                          Voice note ·{' '}
                          {msg.media.expiration === 'view_once'
                            ? 'Play once'
                            : msg.media.expiration}
                        </p>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onMarkMediaOpened(msg.id);
                          setViewerMsgId(msg.id);
                        }}
                        className="flex items-center gap-2 rounded-xl border border-[#F5F1EB]/12 bg-black/35 px-3 py-2 text-xs text-[#F5F1EB] hover:bg-black/50 min-h-[44px] cursor-pointer"
                      >
                        <Eye className="h-4 w-4 text-[#F5B544]" aria-hidden="true" />
                        <span>
                          Open {msg.media.mediaType === 'photo' ? 'Photo' : 'Video'}{' '}
                          {msg.media.blurBeforeOpen ? '(Blurred)' : ''} ·{' '}
                          {msg.media.expiration === 'view_once'
                            ? 'View once'
                            : msg.media.expiration}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {msg.moderationFlag?.flagged && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-[#E5484D]/40 bg-[#E5484D]/12 px-2.5 py-1.5 text-[11px] text-[#F5F1EB]">
                    <AlertTriangle className="h-3.5 w-3.5 text-[#E5484D] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Safety advisory ({msg.moderationFlag.categories.join(', ')}):{' '}
                      {msg.moderationFlag.recommendation}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#ABA397] font-mono-tabular pt-0.5">
                  <span>
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {remainingSec !== null ? ` · ${remainingSec}s` : ''}
                    {isSelf ? ` · ${msg.deliveryState}` : ''}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setReplyTo(msg)}
                      aria-label="Reply to message"
                      className="rounded p-1 hover:bg-[#F5F1EB]/10 cursor-pointer"
                    >
                      <CornerUpLeft className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReactionTargetId((prev) => (prev === msg.id ? null : msg.id))
                      }
                      aria-label="Add reaction"
                      className="rounded p-1 hover:bg-[#F5F1EB]/10 cursor-pointer"
                    >
                      <Smile className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {reactionTargetId === msg.id && (
                  <div className="flex gap-1 pt-1">
                    {REACTION_CHOICES.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          onReact(msg.id, em);
                          setReactionTargetId(null);
                        }}
                        className="rounded-lg bg-black/35 px-2 py-1 text-xs hover:bg-[#F5F1EB]/15 cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                {msg.reactions.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {msg.reactions.map((r, i) => (
                      <span key={i} className="text-xs">
                        {r.emoji}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {snapshot.peerTyping && (
          <p className="inline-flex items-center gap-1.5 text-xs text-[#F5B544] italic px-2">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F5B544] animate-pulse" aria-hidden="true" />
            Stranger is typing…
          </p>
        )}
        <div ref={listEndRef} />
      </section>

      {/* Icebreaker chips — shown at match start, vanish automatically after first exchange */}
      {showIcebreakers && (
        <div
          data-testid="icebreaker-chips"
          className="rounded-2xl border border-[#F5B544]/25 bg-[#1B1815] px-3.5 py-2.5 space-y-1.5 shrink-0"
        >
          <p className="text-[11px] font-medium text-[#ABA397]">{strings.icebreakerHint}</p>
          <div className="flex flex-wrap gap-2">
            {snapshot.icebreakers.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => handleIcebreakerTap(chip)}
                className="rounded-full border border-[#F5B544]/35 bg-[#24201C] px-3.5 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#F5B544] hover:text-[#12100E] transition-colors min-h-[36px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Media Transfer Progress */}
      {snapshot.activeTransferProgress !== null && (
        <div className="rounded-xl border border-[#F5F1EB]/10 bg-[#1B1815] px-4 py-2 text-xs text-[#ABA397] flex items-center justify-between gap-3 shrink-0">
          <span>
            Encrypted media transfer: {Math.round(snapshot.activeTransferProgress * 100)}%
          </span>
          <progress
            className="h-1.5 flex-1 max-w-xs accent-[#F5B544]"
            value={Math.round(snapshot.activeTransferProgress * 100)}
            max={100}
            aria-label="Encrypted media transfer progress"
          />
        </div>
      )}

      {/* Message Composer */}
      <form
        onSubmit={handleSend}
        className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-3 space-y-2 shrink-0"
      >
        {snapshot.spamCooldownSec > 0 && (
          <div
            role="alert"
            data-testid="spam-cooldown-banner"
            className="rounded-xl border border-[#E5484D]/40 bg-[#E5484D]/12 px-3 py-2 text-[11px] text-[#F5F1EB]"
          >
            {strings.spamCooldownNotice(snapshot.spamCooldownSec)}
          </div>
        )}

        {piiWarning.detected && (
          <div
            role="alert"
            data-testid="pii-warning-banner"
            className="flex items-start gap-2 rounded-xl border border-[#E5484D]/40 bg-[#E5484D]/12 px-3 py-2 text-[11px] text-[#F5F1EB]"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-[#E5484D] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Safety reminder: possible personal info detected (
              <strong>{piiWarning.reasons.join(', ')}</strong>). Avoid sharing personal details,
              bKash numbers, social profiles, or addresses with strangers.
            </span>
          </div>
        )}

        {replyTo && (
          <div className="flex items-center justify-between rounded-xl bg-[#24201C] px-3 py-1.5 text-xs text-[#F5F1EB]/85">
            <span className="truncate">Replying to: {replyTo.text || `[${replyTo.kind}]`}</span>
            <button
              type="button"
              onClick={() => setReplyTo(undefined)}
              aria-label="Cancel reply"
              className="text-[#ABA397] hover:text-[#F5F1EB] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex items-center justify-between sm:justify-start gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setComposerTab('photo')}
                aria-label="Send ephemeral photo"
                className="flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397] hover:text-[#F5F1EB] cursor-pointer"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setComposerTab('video')}
                aria-label="Send ephemeral short video"
                className="flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397] hover:text-[#F5F1EB] cursor-pointer"
              >
                <Film className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setComposerTab('voice')}
                aria-label="Send ephemeral voice note"
                className="flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397] hover:text-[#F5F1EB] cursor-pointer"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <select
              aria-label="Message expiration timer"
              value={expiration}
              onChange={(e) => setExpiration(e.target.value as ExpirationPreset)}
              className="sm:hidden rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-2.5 py-1.5 text-xs text-[#F5F1EB] min-h-[36px]"
            >
              <option value="10s">10s</option>
              <option value="30s">30s</option>
              <option value="1m">1m</option>
              <option value="5m">5m</option>
              <option value="view_once">View once</option>
            </select>
          </div>

          <div className="flex flex-1 items-center gap-2 min-w-0">
            <input
              type="text"
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              placeholder="Write a message..."
              aria-label="Message input"
              maxLength={1500}
              className="flex-1 min-w-0 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-3.5 py-2.5 text-sm text-[#F5F1EB] placeholder:text-[#787066] min-h-[44px] focus:outline-none focus:ring-2 focus:ring-[#F5B544]/50"
            />

            <select
              aria-label="Message expiration timer desktop"
              value={expiration}
              onChange={(e) => setExpiration(e.target.value as ExpirationPreset)}
              className="hidden sm:block rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-2.5 py-2 text-xs text-[#F5F1EB] min-h-[44px]"
            >
              <option value="10s">10s</option>
              <option value="30s">30s</option>
              <option value="1m">1m</option>
              <option value="5m">5m</option>
              <option value="view_once">View once</option>
            </select>

            <button
              type="submit"
              disabled={!draft.trim() || snapshot.spamCooldownSec > 0}
              aria-label="Send encrypted message"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B544] px-4 py-2.5 text-xs font-semibold text-[#12100E] hover:bg-[#F8C464] disabled:opacity-40 min-h-[44px] shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B544]"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </div>
      </form>

      {/* Media Composer Modal */}
      {composerTab && (
        <Suspense fallback={null}>
          <MediaComposerModal
            initialTab={composerTab}
            lowBandwidthMode={safetySettings.lowBandwidthMode}
            defaultBlur={safetySettings.blurIncomingMedia}
            onClose={() => setComposerTab(null)}
            onSendMedia={onSendMedia}
          />
        </Suspense>
      )}

      {/* Dedicated Story Builder Modal */}
      {showStoryBuilder && (
        <StoryBuilderModal
          locale={locale}
          lines={snapshot.gameState.story.lines}
          nextTurn={snapshot.gameState.story.nextTurn}
          onAddLine={(text) => onGameAction('collaborative_story', 'add_line', { text })}
          onResetStory={(seed) => onGameAction('collaborative_story', 'reset', { seed })}
          onClose={() => setShowStoryBuilder(false)}
        />
      )}

      {/* Confirmation Guard for Next Stranger / End Conversation */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={confirmAction === 'next' ? 'Confirm Next Stranger' : 'Confirm End Conversation'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#F5F1EB]/12 bg-[#1B1815] p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#F5F1EB]">
              {confirmAction === 'next' ? 'Switch to Next Stranger?' : 'End this conversation?'}
            </h2>
            <p className="text-xs text-[#ABA397] leading-relaxed">
              This will clear all ephemeral messages, revoke temporary media, destroy session keys,
              and release active camera or microphone tracks.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-[#F5F1EB]/12 px-4 py-2 text-xs font-medium text-[#F5F1EB] hover:bg-[#24201C] min-h-[40px] cursor-pointer"
              >
                Keep Chatting
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action === 'next') onNextStranger();
                  else onLeaveSession();
                }}
                className="rounded-xl bg-[#F5B544] px-4 py-2 text-xs font-semibold text-[#12100E] hover:bg-[#F8C464] min-h-[40px] cursor-pointer"
              >
                {confirmAction === 'next' ? 'Next Stranger' : 'End Session'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ephemeral Photo/Video Viewer Modal */}
      {viewerMsg && viewerMsg.media && !viewerMsg.media.expired && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ephemeral Media Viewer"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-xl rounded-2xl border border-[#F5F1EB]/15 bg-[#1B1815] p-4 space-y-4">
            <div className="flex items-center justify-between text-xs text-[#ABA397]">
              <span>
                Ephemeral {viewerMsg.media.mediaType} ·{' '}
                {viewerMsg.media.expiration === 'view_once'
                  ? 'Deletes immediately on close'
                  : `Expires in ${viewerMsg.media.expiration}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (viewerMsg.media?.expiration === 'view_once' && viewerMsg.sender === 'peer') {
                    onConsumeViewOnce(viewerMsg.id);
                  }
                  setViewerMsgId(null);
                }}
                className="rounded-lg bg-[#24201C] px-3 py-1.5 text-xs font-semibold text-[#F5F1EB] hover:bg-[#2F2A25] min-h-[36px] cursor-pointer"
              >
                Close &amp; Clear
              </button>
            </div>
            <div className="flex justify-center rounded-xl bg-black p-2">
              {viewerMsg.media.mediaType === 'photo' ? (
                <img
                  src={viewerMsg.media.objectUrl}
                  alt="Ephemeral peer media"
                  className="max-h-[65vh] rounded-lg object-contain no-copy-surface"
                  draggable={false}
                />
              ) : (
                <video
                  src={viewerMsg.media.objectUrl}
                  controls
                  autoPlay
                  muted
                  playsInline
                  className="max-h-[65vh] w-full rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

export const ConnectionErrorScreen: React.FC<{
  message: string;
  onRetry: () => void;
  onBackHome: () => void;
}> = ({ message, onRetry, onBackHome }) => (
  <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-lg flex-col items-center justify-center px-4">
    <div className="w-full rounded-2xl border border-[#E5484D]/35 bg-[#1B1815] p-6 text-center space-y-4">
      <ShieldAlert className="mx-auto h-10 w-10 text-[#E5484D]" aria-hidden="true" />
      <h2 className="font-display text-xl font-semibold text-[#F5F1EB]">Connection Error</h2>
      <p className="text-sm text-[#ABA397]">{message}</p>
      <div className="flex justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={onBackHome}
          className="rounded-xl border border-[#F5F1EB]/12 px-4 py-2 text-xs font-medium text-[#F5F1EB] min-h-[44px] cursor-pointer"
        >
          Back to Home
        </button>
        <button
          type="button"
          onClick={onRetry}
          className="rounded-xl bg-[#F5B544] px-5 py-2 text-xs font-semibold text-[#12100E] min-h-[44px] cursor-pointer"
        >
          Retry Connection
        </button>
      </div>
    </div>
  </main>
);
