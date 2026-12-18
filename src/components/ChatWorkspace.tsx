import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Camera,
  Clock,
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

const GamesPanel = lazy(() =>
  import('./GamesPanel').then((m) => ({ default: m.GamesPanel })),
);
const MediaComposerModal = lazy(() =>
  import('./MediaComposerModal').then((m) => ({ default: m.MediaComposerModal })),
);

interface ChatWorkspaceProps {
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
  onNextStranger: () => void;
  onLeaveSession: () => void;
  onPanicExit: () => void;
  onOpenVerify: () => void;
  onOpenReport: () => void;
  onOpenSettings: () => void;
}

const REACTION_CHOICES = ['👍', '❤️', '😂', '😮', '🙏'];

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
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
  onNextStranger,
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
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);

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

  const handleDraftChange = (val: string) => {
    setDraft(val);
    onTyping(val.trim().length > 0);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      onTyping(false);
    }, 1500);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendText(draft, expiration, replyTo);
    setDraft('');
    setReplyTo(undefined);
    onTyping(false);
  };

  const viewerMsg = snapshot.messages.find((m) => m.id === viewerMsgId) || null;

  const transportLabel =
    snapshot.privacy.transportKind === 'webrtc_p2p'
      ? 'Direct P2P'
      : snapshot.privacy.transportKind === 'webrtc_relay'
        ? 'TURN Relay'
        : snapshot.privacy.transportKind === 'ws_e2ee_fallback'
          ? 'E2EE Relay Fallback'
          : 'Negotiating';

  const startCallWithFeedback = async (mode: 'voice' | 'video') => {
    setCallError(null);
    const res = await onStartCall(mode);
    if (!res.ok && res.error) {
      setCallError(res.error);
    }
  };

  return (
    <main className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-6xl flex-col px-3 sm:px-6 py-3 gap-3">
      {/* Privacy Indicators & Session Controls Header */}
      <section
        aria-label="Active Session Status and Safety Controls"
        className="rounded-2xl border border-white/10 bg-[#101115] px-4 py-3 flex flex-col gap-2.5 shrink-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                snapshot.privacy.e2eeVerified ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {snapshot.privacy.e2eeVerified ? (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {snapshot.privacy.e2eeVerified ? 'End-to-End Encrypted' : 'Securing Key Exchange'}
            </span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span className="text-zinc-300">{transportLabel}</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span className="text-zinc-400">Expiring Memory Only</span>
            {snapshot.privacy.cameraActive && (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="text-rose-300 font-medium">Camera Active</span>
              </>
            )}
            {snapshot.privacy.microphoneActive && (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="text-rose-300 font-medium">Mic Active</span>
              </>
            )}
          </div>

          {snapshot.peerSummary && (
            <p className="text-xs text-zinc-400 truncate">
              Stranger: {snapshot.peerSummary.ageBracket} · {snapshot.peerSummary.mood} ·{' '}
              {snapshot.peerSummary.feeling} · {snapshot.peerSummary.intention} ·{' '}
              {snapshot.peerSummary.language}
              {snapshot.peerSummary.interests.length > 0
                ? ` · ${snapshot.peerSummary.interests.join(', ')}`
                : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-white/5 pt-2">
          <NetworkHealthIndicator health={snapshot.networkHealth} compact />

          <button
            type="button"
            onClick={onOpenVerify}
            aria-label="Verify Safety Number"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
              snapshot.sasConfirmed
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-white/15 bg-[#17181f] text-zinc-200 hover:bg-white/10'
            }`}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{snapshot.sasConfirmed ? 'SAS Verified' : 'Verify Keys'}</span>
          </button>

          <button
            type="button"
            onClick={() => void startCallWithFeedback('voice')}
            aria-label="Start Voice Call"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <Phone className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
            <span className="hidden sm:inline">Voice</span>
          </button>

          <button
            type="button"
            onClick={() => void startCallWithFeedback('video')}
            aria-label="Start Video Call"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#17181f] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <Video className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
            <span className="hidden sm:inline">Video</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGames((s) => !s)}
            aria-expanded={showGames}
            aria-label="Toggle Games and Conversation Tools"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
              showGames
                ? 'border-violet-500 bg-violet-600 text-white'
                : 'border-white/15 bg-[#17181f] text-zinc-200 hover:bg-white/10'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Games & Tools</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Privacy Settings"
            className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-[#17181f] px-2.5 py-2 text-zinc-300 hover:bg-white/10 min-h-[40px] min-w-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenReport}
            aria-label="Report Stranger"
            className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-[#17181f] px-2.5 py-2 text-rose-300 hover:bg-rose-500/15 min-h-[40px] min-w-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('end')}
            aria-label="End conversation"
            className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-[#17181f] px-2.5 py-2 text-zinc-300 hover:bg-white/10 min-h-[40px] min-w-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('next')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            Next Stranger
          </button>
        </div>
      </section>

      {/* Subtle Conversation Utilities Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-zinc-400 shrink-0">
        <div className="flex flex-wrap items-center gap-2.5 font-mono-tabular">
          <span className="inline-flex items-center gap-1 text-zinc-300">
            <Clock className="h-3 w-3 text-violet-400" aria-hidden="true" />
            {formatElapsedTime(sessionElapsedSec)}
          </span>
          <select
            aria-label="Conversation duration reminder"
            value={reminderMinutes}
            onChange={(e) => {
              setReminderMinutes(Number(e.target.value));
              setReminderDismissed(false);
            }}
            className="rounded-lg border border-white/10 bg-[#101115] px-2 py-1 text-[11px] text-zinc-300 min-h-[28px]"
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
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#101115] px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/5 min-h-[28px]"
          >
            {notificationsMuted ? (
              <BellOff className="h-3 w-3 text-zinc-500" aria-hidden="true" />
            ) : (
              <Bell className="h-3 w-3 text-violet-400" aria-hidden="true" />
            )}
            <span>{notificationsMuted ? 'Muted' : 'Chime On'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCompactLayout((c) => !c)}
            aria-label={compactLayout ? 'Switch to full chat layout' : 'Switch to compact chat layout'}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#101115] px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/5 min-h-[28px]"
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
          className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/35 bg-violet-500/10 px-4 py-2 text-xs text-violet-200 shrink-0"
        >
          <span>Reminder: You have been chatting for {reminderMinutes} minutes.</span>
          <button
            type="button"
            onClick={() => setReminderDismissed(true)}
            className="text-xs font-medium text-white hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Reconnecting / Status / Call Error Banners */}
      {(snapshot.lifecycle === 'RECONNECTING' || snapshot.statusBanner || callError) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 shrink-0"
        >
          <span className="flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            {callError || snapshot.statusBanner || 'Reconnecting peer session...'}
          </span>
          <button
            type="button"
            onClick={onPanicExit}
            className="text-rose-300 hover:underline font-medium"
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
            <div className="rounded-2xl border border-white/10 bg-[#101115] p-4 text-xs text-zinc-400">
              Loading games & conversation tools...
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
        className={`flex-1 overflow-y-auto rounded-2xl border border-white/10 bg-[#0b0c10] ${
          compactLayout ? 'p-2.5 space-y-1.5' : 'p-4 space-y-3'
        }`}
      >
        {snapshot.messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center px-4 py-12 space-y-2">
            <p className="font-display text-base font-semibold text-white">
              Encrypted session is live
            </p>
            <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
              Say hello, share an expiring photo or voice note, or open Games & Tools for icebreakers
              and mini-games. Everything disappears when either person leaves.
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
              className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
            >
              <div
                onCopy={(e) => e.preventDefault()}
                onContextMenu={(e) => e.preventDefault()}
                className={`no-copy-surface max-w-[85%] sm:max-w-[70%] rounded-2xl border ${
                  compactLayout ? 'px-3 py-1.5 space-y-1' : 'px-4 py-2.5 space-y-1.5'
                } ${
                  isSelf
                    ? 'border-violet-500/30 bg-violet-600/20 text-white'
                    : 'border-white/10 bg-[#17181f] text-zinc-100'
                }`}
              >
                {msg.replyPreview && (
                  <div className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] text-zinc-400">
                    Replying to: {msg.replyPreview}
                  </div>
                )}

                {msg.kind === 'text' && msg.text && (
                  <p className="text-sm leading-relaxed break-words">{msg.text}</p>
                )}

                {msg.media && (
                  <div className="space-y-2">
                    {msg.media.expired ? (
                      <p className="text-xs italic text-zinc-400">
                        Ephemeral {msg.media.mediaType} expired and removed from session memory.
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
                        <p className="text-[11px] text-zinc-400">
                          Voice note · {msg.media.expiration === 'view_once' ? 'Play once' : msg.media.expiration}
                        </p>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onMarkMediaOpened(msg.id);
                          setViewerMsgId(msg.id);
                        }}
                        className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white hover:bg-black/60 min-h-[44px]"
                      >
                        <Eye className="h-4 w-4 text-violet-400" aria-hidden="true" />
                        <span>
                          Open {msg.media.mediaType === 'photo' ? 'Photo' : 'Video'}{' '}
                          {msg.media.blurBeforeOpen ? '(Blurred)' : ''} ·{' '}
                          {msg.media.expiration === 'view_once' ? 'View once' : msg.media.expiration}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {msg.moderationFlag?.flagged && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Safety advisory ({msg.moderationFlag.categories.join(', ')}):{' '}
                      {msg.moderationFlag.recommendation}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400 font-mono-tabular pt-0.5">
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
                      className="rounded p-1 hover:bg-white/10"
                    >
                      <CornerUpLeft className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReactionTargetId((prev) => (prev === msg.id ? null : msg.id))
                      }
                      aria-label="Add reaction"
                      className="rounded p-1 hover:bg-white/10"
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
                        className="rounded-lg bg-black/40 px-2 py-1 text-xs hover:bg-white/15"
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
          <p className="text-xs text-zinc-400 italic px-2">Stranger is typing...</p>
        )}
        <div ref={listEndRef} />
      </section>

      {/* Media Transfer Progress */}
      {snapshot.activeTransferProgress !== null && (
        <div className="rounded-xl border border-white/10 bg-[#101115] px-4 py-2 text-xs text-zinc-300 flex items-center justify-between gap-3 shrink-0">
          <span>
            Encrypted media transfer: {Math.round(snapshot.activeTransferProgress * 100)}%
          </span>
          <div className="h-1.5 flex-1 max-w-xs rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-violet-500 transition-all"
              style={{ width: `${Math.round(snapshot.activeTransferProgress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Message Composer */}
      <form
        onSubmit={handleSend}
        className="rounded-2xl border border-white/10 bg-[#101115] p-3 space-y-2 shrink-0"
      >
        {piiWarning.detected && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Safety reminder: possible personal info detected (
              <strong>{piiWarning.reasons.join(', ')}</strong>). Avoid sharing personal details with
              anonymous strangers.
            </span>
          </div>
        )}

        {replyTo && (
          <div className="flex items-center justify-between rounded-xl bg-[#17181f] px-3 py-1.5 text-xs text-zinc-300">
            <span className="truncate">Replying to: {replyTo.text || `[${replyTo.kind}]`}</span>
            <button
              type="button"
              onClick={() => setReplyTo(undefined)}
              aria-label="Cancel reply"
              className="text-zinc-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setComposerTab('photo')}
              aria-label="Send ephemeral photo"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#17181f] text-zinc-300 hover:text-white"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setComposerTab('video')}
              aria-label="Send ephemeral short video"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#17181f] text-zinc-300 hover:text-white"
            >
              <Film className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setComposerTab('voice')}
              aria-label="Send ephemeral voice note"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#17181f] text-zinc-300 hover:text-white"
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <input
            type="text"
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            placeholder="Write an ephemeral message..."
            aria-label="Message input"
            maxLength={1500}
            className="flex-1 min-w-[160px] rounded-xl border border-white/15 bg-[#17181f] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 min-h-[44px]"
          />

          <select
            aria-label="Message expiration timer"
            value={expiration}
            onChange={(e) => setExpiration(e.target.value as ExpirationPreset)}
            className="rounded-xl border border-white/15 bg-[#17181f] px-2.5 py-2 text-xs text-zinc-200 min-h-[44px]"
          >
            <option value="10s">10s</option>
            <option value="30s">30s</option>
            <option value="1m">1m</option>
            <option value="5m">5m</option>
            <option value="view_once">View once</option>
          </select>

          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send encrypted message"
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40 min-h-[44px]"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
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

      {/* Confirmation Guard for Next Stranger / End Conversation */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={confirmAction === 'next' ? 'Confirm Next Stranger' : 'Confirm End Conversation'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#101115] p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">
              {confirmAction === 'next' ? 'Switch to Next Stranger?' : 'End this conversation?'}
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              This will immediately clear all ephemeral messages, revoke temporary media, destroy
              session keys, and release active camera or microphone tracks.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/5 min-h-[40px]"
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
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 min-h-[40px]"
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
          <div className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#101115] p-4 space-y-4">
            <div className="flex items-center justify-between text-xs text-zinc-300">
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
                className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 min-h-[36px]"
              >
                Close & Clear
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
  <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-lg flex-col items-center justify-center px-4">
    <div className="w-full rounded-2xl border border-rose-500/30 bg-[#101115] p-6 text-center space-y-4">
      <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" aria-hidden="true" />
      <h2 className="font-display text-xl font-semibold text-white">Connection Error</h2>
      <p className="text-sm text-zinc-300">{message}</p>
      <div className="flex justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={onBackHome}
          className="rounded-xl border border-white/15 px-4 py-2 text-xs font-medium text-zinc-200 min-h-[44px]"
        >
          Back to Home
        </button>
        <button
          type="button"
          onClick={onRetry}
          className="rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white min-h-[44px]"
        >
          Retry Connection
        </button>
      </div>
    </div>
  </main>
);
