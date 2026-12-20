import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import type { CallState } from '../core/session';
import type { NetworkHealthSnapshot } from '../core/networkHealth';
import type { QualityTier } from '../core/webrtc';

interface CallOverlayProps {
  call: CallState;
  quality: { tier: QualityTier; rttMs: number | null };
  networkHealth?: NetworkHealthSnapshot;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  onAccept: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  turnConfigured?: boolean;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  call,
  quality,
  networkHealth,
  localStream,
  remoteStream,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  turnConfigured = false,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [speakerLoud, setSpeakerLoud] = useState(true);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, call.status]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, call.status]);

  useEffect(() => {
    if (call.status !== 'active') {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - call.startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [call]);

  if (call.status === 'idle') return null;

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const togglePiP = async () => {
    const video = remoteVideoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // PiP not supported or blocked
    }
  };

  return (
    <div
      role="region"
      aria-label="Live Call Controls"
      className="glass-panel rounded-2xl p-4 space-y-3 anim-fade-slide"
    >
      {!turnConfigured && (
        <div
          role="note"
          data-testid="turn-unconfigured-warning"
          className="rounded-xl border border-[var(--status-wait)]/35 bg-[var(--status-wait)]/10 px-3 py-2 text-[11px] text-[var(--text-primary)]"
        >
          সতর্কতা: TURN রিলে চালু নেই — সরাসরি P2P (STUN) মোডে কল চলছে। কঠোর নেটওয়ার্কে কল কানেক্ট নাও হতে পারে। (TURN unconfigured: IP may be visible to peer.)
        </div>
      )}
      <audio ref={remoteAudioRef} autoPlay playsInline muted={!speakerLoud} className="hidden" />

      {call.status === 'incoming' && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-white">
              Incoming {call.mode === 'video' ? 'Video' : 'Voice'} Call
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Protected by WebRTC DTLS-SRTP transport encryption
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDecline}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600/20 border border-rose-500/40 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-600/30 min-h-[44px]"
            >
              <PhoneOff className="h-4 w-4" aria-hidden="true" />
              Decline
            </button>
            <button
              type="button"
              onClick={onAccept}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 min-h-[44px]"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
              Accept
            </button>
          </div>
        </div>
      )}

      {call.status === 'outgoing' && (
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-white">
              Calling stranger ({call.mode})...
            </p>
            <p className="text-xs text-[var(--text-muted)]">Waiting for peer to accept media call</p>
          </div>
          <button
            type="button"
            onClick={onEnd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 min-h-[44px]"
          >
            <PhoneOff className="h-4 w-4" aria-hidden="true" />
            Cancel
          </button>
        </div>
      )}

      {call.status === 'active' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <span className="font-semibold">
                {call.mode === 'video' ? 'Live Video Call' : 'Live Voice Call'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[var(--accent-connection-hover)]">{formatDuration(elapsedSec)}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--text-muted)]">
                Quality: {quality.tier}
                {quality.rttMs !== null ? ` (${quality.rttMs}ms)` : ''}
              </span>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">DTLS-SRTP Encrypted</span>
          </div>

          {(quality.tier === 'poor' ||
            networkHealth?.status === 'UNSTABLE' ||
            networkHealth?.status === 'RECONNECTING' ||
            networkHealth?.status === 'DISCONNECTED') && (
            <div
              role="status"
              className="rounded-lg border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3 py-1.5 text-[11px] text-[var(--text-primary)]"
            >
              Weak or unstable network detected. Audio/video quality may degrade — switching to
              audio-only or enabling Low-Bandwidth Mode can help stabilize the call.
            </div>
          )}

          {call.mode === 'video' && (
            <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-[11px] text-[var(--text-primary)]">
                  Stranger
                </span>
              </div>
              <div className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-[11px] text-[var(--text-primary)]">
                  You {call.cameraOff ? '(Camera Off)' : ''}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={onToggleMute}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium min-h-[44px] ${
                call.muted
                  ? 'border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/15 text-[var(--text-primary)]'
                  : 'border-white/15 bg-[var(--surface-elevated)] text-white'
              }`}
            >
              {call.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              {call.muted ? 'Unmute' : 'Mute'}
            </button>

            <button
              type="button"
              onClick={() => setSpeakerLoud((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-white min-h-[44px]"
            >
              <Volume2 className="h-4 w-4" />
              {speakerLoud ? 'Speaker On' : 'Speaker Muted'}
            </button>

            {call.mode === 'video' && (
              <>
                <button
                  type="button"
                  onClick={onToggleCamera}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-white min-h-[44px]"
                >
                  {call.cameraOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                  {call.cameraOff ? 'Camera On' : 'Camera Off'}
                </button>
                <button
                  type="button"
                  onClick={onSwitchCamera}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-white min-h-[44px]"
                >
                  <RefreshCw className="h-4 w-4" />
                  Flip Cam
                </button>
                {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
                  <button
                    type="button"
                    onClick={() => void togglePiP()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-white min-h-[44px]"
                  >
                    <PictureInPicture2 className="h-4 w-4" />
                    PiP
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onEnd}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 min-h-[44px]"
            >
              <PhoneOff className="h-4 w-4" />
              End Call
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
