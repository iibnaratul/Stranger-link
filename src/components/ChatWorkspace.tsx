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
import { moderateText } from '../core/moderation';
import { INTEREST_LABELS_BN } from '../core/preferences';
import {
  formatBanCountdownBn,
  getActiveBanRemainingSec,
  recordSafetySlip,
} from '../core/safetyPolicy';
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
  const [safetyNotice, setSafetyNotice] = useState<{ action: 'warning' | 'ban'; message: string } | null>(null);
  const [banRemainingSec, setBanRemainingSec] = useState<number>(() => getActiveBanRemainingSec());
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);
  const strings = UI_STRINGS[locale];

  const piiWarning = useMemo(() => detectPersonalInfoBeforeSend(draft), [draft]);

  useEffect(() => {
    if (banRemainingSec <= 0) return;
    const id = setInterval(() => {
      setBanRemainingSec(getActiveBanRemainingSec());
    }, 1000);
    return () => clearInterval(id);
  }, [banRemainingSec]);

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
    const trimmed = draft.trim();
    if (!trimmed || snapshot.spamCooldownSec > 0) return;

    const activeBan = getActiveBanRemainingSec();
    if (activeBan > 0) {
      setBanRemainingSec(activeBan);
      setSafetyNotice({
        action: 'ban',
        message:
          locale === 'en'
            ? `Sending paused for ${formatBanCountdownBn(activeBan)} due to repeated safety slips.`
            : `সাময়িক বিরতি চলছে (${formatBanCountdownBn(activeBan)})। বিরতি শেষ হলে আবার মেসেজ পাঠাতে পারবে।`,
      });
      return;
    }

    const modResult = moderateText(trimmed, 'strict');
    if (modResult.severity === 'critical') {
      const slip = recordSafetySlip('serious', trimmed, modResult.categories.join(', '));
      setSafetyNotice({ action: slip.action, message: locale === 'en' ? slip.messageEn : slip.messageBn });
      setBanRemainingSec(slip.cooldownSec);
      return;
    }

    const pii = detectPersonalInfoBeforeSend(trimmed);
    if (pii.detected) {
      const slip = recordSafetySlip('minor', trimmed, pii.reasons.join(', '));
      setSafetyNotice({ action: slip.action, message: locale === 'en' ? slip.messageEn : slip.messageBn });
      setBanRemainingSec(slip.cooldownSec);
      return;
    }

    setSafetyNotice(null);
    onSendText(draft, expiration, replyTo);
    setDraft('');
    setReplyTo(undefined);
    onTyping(false);
  };

  const handleIcebreakerTap = (starter: string) => {
    if (snapshot.spamCooldownSec > 0 || banRemainingSec > 0) return;
    setSafetyNotice(null);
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
        className="glass-panel rounded-2xl px-3.5 py-2.5 flex flex-col gap-2 shrink-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                snapshot.privacy.e2eeVerified ? 'text-[var(--accent-connection)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {snapshot.privacy.e2eeVerified ? (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {snapshot.privacy.e2eeVerified ? 'End-to-End Encrypted' : 'Securing Keys'}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-primary)]/85">{transportLabel}</span>
            {snapshot.privacy.cameraActive && (
              <>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span className="text-[var(--danger)] font-medium">Camera Active</span>
              </>
            )}
            {snapshot.privacy.microphoneActive && (
              <>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span className="text-[var(--danger)] font-medium">Mic Active</span>
              </>
            )}
          </div>

          {(snapshot.peerAlias || snapshot.peerSummary) && (
            <p className="text-[11px] text-[var(--text-muted)] truncate" data-testid="chat-peer-alias">
              {snapshot.peerAlias ? (
                <span className="font-semibold text-[var(--accent-connection)] mr-1.5">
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

        {snapshot.sharedInterests && snapshot.sharedInterests.length > 0 && (
          <div
            data-testid="shared-interests-bar"
            className="flex flex-wrap items-center gap-1.5 text-[11px]"
          >
            <span className="text-[var(--text-muted)]">
              {locale === 'en' ? 'Shared interests:' : 'মিল থাকা পছন্দ:'}
            </span>
            {snapshot.sharedInterests.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-[var(--accent-connection)]/35 bg-[var(--accent-connection)]/12 px-2 py-0.5 font-medium text-[var(--accent-connection)]"
              >
                {locale === 'en' ? tag : INTEREST_LABELS_BN[tag] || tag}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--text-primary)]/8 pt-2">
          <NetworkHealthIndicator health={snapshot.networkHealth} compact />

          <button
            type="button"
            onClick={onOpenVerify}
            aria-label="Verify Safety Number"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)] ${
              snapshot.sasConfirmed
                ? 'border-[var(--accent-connection)]/50 bg-[var(--accent-connection)]/15 text-[var(--accent-connection)]'
                : 'border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--border-subtle)]'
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
          >
            <Phone className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
            <span className="hidden sm:inline">Voice</span>
          </button>

          <button
            type="button"
            onClick={() => void startCallWithFeedback('video')}
            aria-label="Start Video Call"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
          >
            <Video className="h-3.5 w-3.5 text-[var(--accent-connection)]" aria-hidden="true" />
            <span className="hidden sm:inline">Video</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGames((s) => !s)}
            aria-expanded={showGames}
            aria-label="গেম ও টুলস খোলো"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)] ${
              showGames
                ? 'border-[var(--accent-connection)] bg-[var(--accent-connection)] text-[var(--text-on-accent)]'
                : 'border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--border-subtle)]'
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-connection)]/35 bg-[var(--surface-elevated)] px-2.5 py-2 text-xs font-medium text-[var(--accent-connection)] hover:bg-[var(--accent-connection)]/15 min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">গল্প</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Privacy Settings"
            className="inline-flex items-center justify-center rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-2.5 py-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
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
            className="inline-flex items-center justify-center rounded-xl border border-[var(--danger)]/30 bg-[var(--surface-elevated)] px-2.5 py-2 text-[var(--danger)] hover:bg-[var(--danger)]/15 min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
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
            className="inline-flex items-center justify-center rounded-xl border border-[var(--danger)]/30 bg-[var(--surface-elevated)] px-2.5 py-2 text-[var(--danger)] hover:bg-[var(--danger)]/15 min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
          >
            <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('end')}
            aria-label="End conversation"
            className="inline-flex items-center justify-center rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-2.5 py-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[38px] min-w-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('next')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--surface-elevated)] border border-[var(--accent-connection)]/40 px-3 py-2 text-xs font-semibold text-[var(--accent-connection)] hover:bg-[var(--accent-connection)]/15 min-h-[38px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Next Stranger</span>
          </button>
        </div>
      </section>

      {/* Subtle Conversation Utilities Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[var(--text-muted)] shrink-0">
        <div className="flex flex-wrap items-center gap-2.5 font-mono-tabular">
          <span className="inline-flex items-center gap-1 text-[var(--text-primary)]/85">
            <Clock className="h-3 w-3 text-[var(--accent-connection)]" aria-hidden="true" />
            {formatElapsedTime(sessionElapsedSec)}
          </span>
          <select
            aria-label="Conversation duration reminder"
            value={reminderMinutes}
            onChange={(e) => {
              setReminderMinutes(Number(e.target.value));
              setReminderDismissed(false);
            }}
            className="rounded-lg border border-[var(--text-primary)]/10 bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]/85 min-h-[28px]"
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
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--text-primary)]/10 bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[28px] cursor-pointer"
          >
            {notificationsMuted ? (
              <BellOff className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Bell className="h-3 w-3 text-[var(--accent-connection)]" aria-hidden="true" />
            )}
            <span>{notificationsMuted ? 'Muted' : 'Chime On'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCompactLayout((c) => !c)}
            aria-label={compactLayout ? 'Switch to full chat layout' : 'Switch to compact chat layout'}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--text-primary)]/10 bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[28px] cursor-pointer"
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
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--accent-connection)]/35 bg-[var(--accent-connection)]/10 px-4 py-2 text-xs text-[var(--text-primary)] shrink-0"
        >
          <span>Reminder: You have been chatting for {reminderMinutes} minutes.</span>
          <button
            type="button"
            onClick={() => setReminderDismissed(true)}
            className="text-xs font-medium text-[var(--accent-connection)] hover:underline cursor-pointer"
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
          className="rounded-xl border border-[var(--accent-connection)]/30 bg-[var(--surface)] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--text-primary)] shrink-0"
        >
          <span className="leading-snug">
            <strong className="text-[var(--accent-connection)]">সাবধান থেকো:</strong> নিজের নাম, ফোন, বিকাশ নম্বর বা সোশ্যাল লিংক অপরিচিত কাউকে দিও না। খারাপ লাগলে ২ ট্যাপে রিপোর্ট করো।
          </span>
          <button
            type="button"
            data-testid="dismiss-safety-card-btn"
            onClick={() => {
              dismissFirstMatchSafety();
              setSafetyTipDismissed(true);
            }}
            aria-label="নিরাপত্তা বার্তা বন্ধ করো"
            className="shrink-0 rounded-lg border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[38px] cursor-pointer"
          >
            বুঝেছি
          </button>
        </div>
      )}

      {/* "একই আকাশ" (Same Sky) — city-level, opt-in side-by-side sky comparison */}
      <div
        data-testid="same-sky-bar"
        className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface)] px-3.5 py-2 text-xs shrink-0"
      >
        {snapshot.selfSky || snapshot.peerSky ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              data-testid="same-sky-result"
              className="inline-flex items-center gap-1.5 text-[var(--text-primary)] font-medium"
            >
              <CloudSun className="h-3.5 w-3.5 text-[var(--accent-connection)] shrink-0" aria-hidden="true" />
              <span>{formatSameSkyLine(snapshot.selfSky, snapshot.peerSky, locale)}</span>
            </span>
            {!snapshot.selfSky && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="same-sky-open-picker"
                  onClick={() => setShowSameSkyPicker((v) => !v)}
                  className="rounded-lg border border-[var(--accent-connection)]/35 bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-connection)] hover:bg-[var(--accent-connection)]/15 min-h-[34px] cursor-pointer"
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
                  className="rounded-lg border border-[var(--text-primary)]/10 px-2.5 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[34px] cursor-pointer"
                >
                  {locale === 'en' ? 'Skip' : 'বাদ দাও'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
              <CloudSun className="h-3.5 w-3.5 text-[var(--accent-connection)] shrink-0" aria-hidden="true" />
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
                className="rounded-lg border border-[var(--accent-connection)]/35 bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-connection)] hover:bg-[var(--accent-connection)]/15 min-h-[34px] cursor-pointer"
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
                className="rounded-lg border border-[var(--text-primary)]/10 px-2.5 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[34px] cursor-pointer"
              >
                {locale === 'en' ? 'Skip' : 'বাদ দাও'}
              </button>
            </div>
          </div>
        )}

        {showSameSkyPicker && (
          <div className="mt-2 pt-2 border-t border-[var(--text-primary)]/8 flex flex-wrap gap-1.5">
            {SAME_SKY_CITIES.map((city) => (
              <button
                key={city.id}
                type="button"
                data-testid={`sky-city-${city.id}`}
                onClick={() => {
                  setShowSameSkyPicker(false);
                  onShareSameSky(city.id);
                }}
                className="rounded-lg border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--accent-connection)] hover:text-[var(--accent-connection)] min-h-[36px] cursor-pointer"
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
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/10 px-4 py-2.5 text-xs text-[var(--text-primary)] shrink-0"
        >
          <span className="flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 text-[var(--accent-connection)] animate-spin" aria-hidden="true" />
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
            className="text-[var(--danger)] hover:underline font-medium cursor-pointer"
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
        turnConfigured={snapshot.turnConfigured}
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
            <div className="rounded-2xl border border-[var(--text-primary)]/10 bg-[var(--surface)] p-4 text-xs text-[var(--text-muted)]">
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
        className={`flex-1 min-h-[84px] overflow-y-auto rounded-2xl border border-[var(--text-primary)]/10 bg-[var(--surface-overlay)] ${
          compactLayout ? 'p-2.5 space-y-1.5' : 'p-3.5 space-y-3'
        }`}
      >
        {snapshot.messages.length === 0 && (
          <div className="flex min-h-full flex-col items-center justify-center text-center px-3 py-3 space-y-1">
            <p className="font-display text-sm sm:text-base font-semibold text-[var(--text-primary)]">
              Connected — say hello!
            </p>
            <p className="text-[11px] sm:text-xs text-[var(--text-muted)] max-w-md leading-relaxed">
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
                className={`no-copy-surface anim-bubble-in max-w-[85%] sm:max-w-[70%] rounded-2xl ${
                  compactLayout ? 'px-3 py-1.5 space-y-1' : 'px-4 py-2.5 space-y-1.5'
                } ${
                  isSelf
                    ? 'glass-bubble-own text-[var(--text-primary)]'
                    : 'glass-bubble-stranger text-[var(--text-primary)]'
                }`}
              >
                {msg.replyPreview && (
                  <div className="rounded-lg border border-[var(--text-primary)]/10 bg-black/25 px-2.5 py-1 text-[11px] text-[var(--text-muted)]">
                    Replying to: {msg.replyPreview}
                  </div>
                )}

                {msg.kind === 'text' && msg.text && (
                  <p className="text-sm leading-relaxed break-words">{msg.text}</p>
                )}

                {msg.media && (
                  <div className="space-y-2">
                    {msg.media.expired ? (
                      <p className="text-xs italic text-[var(--text-muted)]">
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
                        <p className="text-[11px] text-[var(--text-muted)]">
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
                        className="flex items-center gap-2 rounded-xl border border-[var(--text-primary)]/12 bg-black/35 px-3 py-2 text-xs text-[var(--text-primary)] hover:bg-black/50 min-h-[44px] cursor-pointer"
                      >
                        <Eye className="h-4 w-4 text-[var(--accent-connection)]" aria-hidden="true" />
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
                  <div className="flex items-start gap-1.5 rounded-lg border border-[var(--danger)]/40 bg-[var(--danger)]/12 px-2.5 py-1.5 text-[11px] text-[var(--text-primary)]">
                    <AlertTriangle className="h-3.5 w-3.5 text-[var(--danger)] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Safety advisory ({msg.moderationFlag.categories.join(', ')}):{' '}
                      {msg.moderationFlag.recommendation}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)] font-mono-tabular pt-0.5">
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
                      className="rounded p-1 hover:bg-[var(--text-primary)]/10 cursor-pointer"
                    >
                      <CornerUpLeft className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReactionTargetId((prev) => (prev === msg.id ? null : msg.id))
                      }
                      aria-label="Add reaction"
                      className="rounded p-1 hover:bg-[var(--text-primary)]/10 cursor-pointer"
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
                        className="rounded-lg bg-black/35 px-2 py-1 text-xs hover:bg-[var(--text-primary)]/15 cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                {msg.reactions.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {msg.reactions.map((r, i) => (
                      <span key={`${msg.id}-r-${i}-${r.emoji}`} className="text-xs anim-reaction-pop inline-block">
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
          <div
            data-testid="typing-indicator"
            className="inline-flex items-center gap-2 rounded-2xl glass-bubble-stranger px-3.5 py-2 text-xs text-[var(--accent-connection)]"
          >
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-connection)] anim-typing-dot" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-connection)] anim-typing-dot" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-connection)] anim-typing-dot" />
            </span>
            <span>{locale === 'en' ? 'Stranger is typing…' : 'লিখছে…'}</span>
          </div>
        )}
        <div ref={listEndRef} />
      </section>

      {/* Icebreaker chips — shown at match start, vanish automatically after first exchange */}
      {showIcebreakers && (
        <div
          data-testid="icebreaker-chips"
          className="rounded-2xl border border-[var(--accent-connection)]/25 bg-[var(--surface)] px-3.5 py-2.5 space-y-1.5 shrink-0"
        >
          <p className="text-[11px] font-medium text-[var(--text-muted)]">{strings.icebreakerHint}</p>
          <div className="flex flex-wrap gap-2">
            {snapshot.icebreakers.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => handleIcebreakerTap(chip)}
                className="rounded-full border border-[var(--accent-connection)]/35 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-connection)] hover:text-[var(--text-on-accent)] transition-colors min-h-[36px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Media Transfer Progress */}
      {snapshot.activeTransferProgress !== null && (
        <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface)] px-4 py-2 text-xs text-[var(--text-muted)] flex items-center justify-between gap-3 shrink-0">
          <span>
            Encrypted media transfer: {Math.round(snapshot.activeTransferProgress * 100)}%
          </span>
          <progress
            className="h-1.5 flex-1 max-w-xs accent-[var(--accent-connection)]"
            value={Math.round(snapshot.activeTransferProgress * 100)}
            max={100}
            aria-label="Encrypted media transfer progress"
          />
        </div>
      )}

      {/* Message Composer */}
      <form
        onSubmit={handleSend}
        className="glass-panel rounded-2xl p-3 space-y-2 shrink-0"
      >
        {snapshot.spamCooldownSec > 0 && (
          <div
            role="alert"
            data-testid="spam-cooldown-banner"
            className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/12 px-3 py-2 text-[11px] text-[var(--text-primary)]"
          >
            {strings.spamCooldownNotice(snapshot.spamCooldownSec)}
          </div>
        )}

        {safetyNotice && (
          <div
            role="alert"
            data-testid="safety-policy-notice"
            className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] text-[var(--text-primary)] anim-fade-slide ${
              safetyNotice.action === 'ban'
                ? 'border-[var(--danger)]/45 bg-[var(--danger)]/12'
                : 'border-[var(--status-wait)]/45 bg-[var(--status-wait)]/12'
            }`}
          >
            <span className="flex items-start gap-2">
              <ShieldAlert
                className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                  safetyNotice.action === 'ban' ? 'text-[var(--danger)]' : 'text-[var(--status-wait)]'
                }`}
                aria-hidden="true"
              />
              <span>
                {safetyNotice.message}
                {banRemainingSec > 0 ? ` (${formatBanCountdownBn(banRemainingSec)})` : ''}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSafetyNotice(null)}
              aria-label="বার্তা বন্ধ করো"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {piiWarning.detected && !safetyNotice && (
          <div
            role="alert"
            data-testid="pii-warning-banner"
            className="flex items-start gap-2 rounded-xl border border-[var(--status-wait)]/45 bg-[var(--status-wait)]/12 px-3 py-2 text-[11px] text-[var(--text-primary)]"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-[var(--status-wait)] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {locale === 'en' ? (
                <>
                  Heads up: personal info / contact request detected (
                  <strong>{piiWarning.reasons.join(', ')}</strong>). Sharing or asking for phone numbers,
                  FB/IG/WhatsApp, emails, or links is blocked here.
                </>
              ) : (
                <>
                  সাবধান: ব্যক্তিগত তথ্য বা আইডি চাওয়া/দেওয়া ধরা পড়েছে (
                  <strong>{piiWarning.reasons.join(', ')}</strong>)। ফোন নম্বর, FB/IG/WhatsApp, ইমেইল বা লিংক পাঠানো বন্ধ আছে।
                </>
              )}
            </span>
          </div>
        )}

        {replyTo && (
          <div className="flex items-center justify-between rounded-xl bg-[var(--surface-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)]/85">
            <span className="truncate">Replying to: {replyTo.text || `[${replyTo.kind}]`}</span>
            <button
              type="button"
              onClick={() => setReplyTo(undefined)}
              aria-label="Cancel reply"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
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
                className="flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setComposerTab('video')}
                aria-label="Send ephemeral short video"
                className="flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Film className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setComposerTab('voice')}
                aria-label="Send ephemeral voice note"
                className="flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <select
              aria-label="Message expiration timer"
              value={expiration}
              onChange={(e) => setExpiration(e.target.value as ExpirationPreset)}
              className="sm:hidden rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] min-h-[36px]"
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
              className="flex-1 min-w-0 rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] min-h-[44px] focus:outline-none focus:ring-2 focus:ring-[var(--accent-connection)]/50"
            />

            <select
              aria-label="Message expiration timer desktop"
              value={expiration}
              onChange={(e) => setExpiration(e.target.value as ExpirationPreset)}
              className="hidden sm:block rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--text-primary)] min-h-[44px]"
            >
              <option value="10s">10s</option>
              <option value="30s">30s</option>
              <option value="1m">1m</option>
              <option value="5m">5m</option>
              <option value="view_once">View once</option>
            </select>

            <button
              type="submit"
              disabled={!draft.trim() || snapshot.spamCooldownSec > 0 || banRemainingSec > 0}
              aria-label="Send encrypted message"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-connection)] px-4 py-2.5 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] disabled:opacity-40 min-h-[44px] shrink-0 cursor-pointer anim-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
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
          <div className="glass-panel w-full max-w-sm rounded-2xl p-5 space-y-4 anim-fade-slide">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {confirmAction === 'next' ? 'Switch to Next Stranger?' : 'End this conversation?'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              This will clear all ephemeral messages, revoke temporary media, destroy session keys,
              and release active camera or microphone tracks.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-[var(--text-primary)]/12 px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] min-h-[40px] cursor-pointer"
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
                className="rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] min-h-[40px] cursor-pointer"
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
          <div className="glass-panel w-full max-w-xl rounded-2xl p-4 space-y-4 anim-fade-slide">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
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
                className="rounded-lg bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--border-subtle)] min-h-[36px] cursor-pointer"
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
    <div className="w-full rounded-2xl border border-[var(--danger)]/35 bg-[var(--surface)] p-6 text-center space-y-4">
      <ShieldAlert className="mx-auto h-10 w-10 text-[var(--danger)]" aria-hidden="true" />
      <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">Connection Error</h2>
      <p className="text-sm text-[var(--text-muted)]">{message}</p>
      <div className="flex justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={onBackHome}
          className="rounded-xl border border-[var(--text-primary)]/12 px-4 py-2 text-xs font-medium text-[var(--text-primary)] min-h-[44px] cursor-pointer"
        >
          Back to Home
        </button>
        <button
          type="button"
          onClick={onRetry}
          className="rounded-xl bg-[var(--accent-connection)] px-5 py-2 text-xs font-semibold text-[var(--text-on-accent)] min-h-[44px] cursor-pointer"
        >
          Retry Connection
        </button>
      </div>
    </div>
  </main>
);
