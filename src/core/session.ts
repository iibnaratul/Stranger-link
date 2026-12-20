import {
  createEphemeralSessionCrypto,
  decryptBytes,
  decryptText,
  deriveSessionKeys,
  encryptBytes,
  encryptText,
  rotateSessionKeys,
  type EncryptedEnvelope,
  type SessionCryptoContext,
} from './crypto';
import {
  applyGameSyncEvent,
  createInitialGameState,
  type MiniGameState,
} from './games';
import {
  EphemeralObjectUrlRegistry,
  MediaChunkAssembler,
  splitIntoChunks,
  validateMediaBytes,
  type ValidatedMediaKind,
} from './media';
import { moderateText, SpamTracker } from './moderation';
import { generateEphemeralClientToken } from './preferences';
import { NetworkRecoveryManager } from './recovery';
import { SafetyManager } from './safety';
import { PrivacyCleanupManager, stopMediaStream } from './cleanup';
import { WebRTCTransport, hasConfiguredTurnServer, type QualityTier } from './webrtc';
import { VolatileTabPresenceCoordinator } from './tabPresence';
import {
  NetworkHealthTracker,
  type NetworkHealthSnapshot,
} from './networkHealth';
import { MessageSpamGuard } from './conversationControls';
import { SessionIcebreakerPicker, buildSharedInterestIcebreaker } from './icebreakers';
import { clearChatBackup, saveChatBackup } from './ephemeralBackup';
import { markReportSubmittedForNextVisit } from './safetyPolicy';
import {
  getDailyQuestion,
  parseRefParam,
  readPersonalStats,
  recordPersonalChat,
  recordPersonalVisit,
  type PersonalLocalStats,
} from './adda';
import {
  buildDeclinedSkyPayload,
  buildOfflineSkyPayload,
  findSkyCityById,
} from './sameSky';
import type {
  ClientSignalMessage,
  EphemeralMessage,
  ExpirationPreset,
  GameId,
  GameSyncPayload,
  GlobalPresenceStats,
  IceServerConfig,
  MatchingMode,
  PeerPublicSummary,
  PrivacyIndicatorsState,
  RefSource,
  SafetySettings,
  SameSkyPayload,
  ServerSignalMessage,
  SessionLifecycleState,
  TransportKind,
  UserPreferences,
} from './types';

export type CallState =
  | { status: 'idle' }
  | { status: 'outgoing'; mode: 'voice' | 'video' }
  | { status: 'incoming'; mode: 'voice' | 'video' }
  | { status: 'active'; mode: 'voice' | 'video'; startedAt: number; muted: boolean; cameraOff: boolean };

export interface SessionSnapshot {
  lifecycle: SessionLifecycleState;
  connectionId: string;
  roomId: string;
  role: 'initiator' | 'responder' | null;
  peerSummary: PeerPublicSummary | null;
  peerAlias: string;
  peerMood: string;
  peerAnonToken: string;
  incomingHandoff: {
    handoffId: string;
    fromAlias: string;
    fromMood: string;
    expiresAt: number;
  } | null;
  handoffNotice: string | null;
  compatibilityScore: number;
  compatibilityReasons: string[];
  queueStatus: {
    position: number;
    queueSize: number;
    waitMs: number;
    relaxationStage: 0 | 1 | 2 | 3;
    note: string;
  } | null;
  messages: EphemeralMessage[];
  peerTyping: boolean;
  unreadCount: number;
  safetyNumber: string;
  fingerprint: string;
  sasConfirmed: boolean;
  keyEpoch: number;
  privacy: PrivacyIndicatorsState;
  call: CallState;
  callQuality: { tier: QualityTier; rttMs: number | null };
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  gameState: MiniGameState;
  activeTransferProgress: number | null;
  statusBanner: string | null;
  errorMessage: string | null;
  endedReason: string | null;
  globalStats: GlobalPresenceStats | null;
  presenceStatus: 'connecting' | 'live' | 'unavailable';
  networkHealth: NetworkHealthSnapshot;
  icebreakers: string[];
  rematch: {
    rematchId: string;
    rematchToken: string;
    expiresAt: number;
    status: 'idle' | 'waiting' | 'peer_requested' | 'expired';
  } | null;
  completedChatsCount: number;
  serverWakingUp: boolean;
  serverRestartBanner: { messageBn: string; messageEn: string; graceSec: number } | null;
  spamCooldownSec: number;
  skipCooldownSec: number;
  personalStats: PersonalLocalStats;
  selfSky: SameSkyPayload | null;
  peerSky: SameSkyPayload | null;
  sameSkyLoading: boolean;
  turnConfigured: boolean;
  sharedInterests: string[];
}

const COMPLETED_CHAT_KEY = 'strangerlink_completed_chat_v1';
function readHasCompletedChat(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    return window.localStorage.getItem(COMPLETED_CHAT_KEY) === '1' ? 1 : 0;
  } catch {
    return 0;
  }
}
function saveHasCompletedChat(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(COMPLETED_CHAT_KEY, '1');
  } catch {
    // ignore storage restrictions
  }
}

type InnerWirePacket =
  | {
      kind: 'chat';
      id: string;
      text: string;
      replyToId?: string;
      replyPreview?: string;
      expiration: ExpirationPreset;
      createdAt: number;
    }
  | { kind: 'typing'; isTyping: boolean }
  | { kind: 'receipt'; msgId: string; state: 'delivered' | 'read' }
  | { kind: 'reaction'; msgId: string; emoji: string }
  | { kind: 'media_init'; transferId: string; mediaType: ValidatedMediaKind; mimeType: string; sizeBytes: number; totalChunks: number; expiration: 'view_once' | '10s' | '30s'; blurBeforeOpen: boolean; durationSec?: number }
  | { kind: 'media_chunk'; transferId: string; index: number; dataB64: string }
  | { kind: 'media_cancel'; transferId: string }
  | { kind: 'call_signal'; action: 'invite' | 'accept' | 'decline' | 'end'; mode: 'voice' | 'video' }
  | { kind: 'game_sync'; payload: GameSyncPayload }
  | { kind: 'same_sky'; payload: SameSkyPayload }
  | { kind: 'key_rotate'; nextEpoch: number };

const EXPIRATION_MS: Record<ExpirationPreset, number | null> = {
  view_once: null,
  '10s': 10_000,
  '30s': 30_000,
  '1m': 60_000,
  '5m': 300_000,
};

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class SessionManager {
  private ws: WebSocket | null = null;
  private iceServers: IceServerConfig[] = [];
  private clientToken = generateEphemeralClientToken();
  private cryptoCtx: SessionCryptoContext | null = null;
  private webrtc: WebRTCTransport;
  private urlRegistry = new EphemeralObjectUrlRegistry();
  private chunkAssembler = new MediaChunkAssembler();
  private spamTracker = new SpamTracker();
  private safetyManager = new SafetyManager();
  private recoveryManager = new NetworkRecoveryManager();
  private cleanupManager = new PrivacyCleanupManager();
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private relaySeq = 0;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private expiryTimer: ReturnType<typeof setInterval> | null = null;
  private qualityTimer: ReturnType<typeof setInterval> | null = null;
  private transportKind: TransportKind = 'none';
  private pendingMeta = new Map<
    string,
    {
      mediaType: ValidatedMediaKind;
      mimeType: string;
      sizeBytes: number;
      expiration: 'view_once' | '10s' | '30s';
      blurBeforeOpen: boolean;
      durationSec?: number;
    }
  >();
  private canceledTransfers = new Set<string>();
  private lastPreferences: UserPreferences | null = null;
  private safetySettings: SafetySettings;
  private listeners = new Set<(snap: SessionSnapshot) => void>();
  private tabPresence: VolatileTabPresenceCoordinator;
  private connectPromise: Promise<void> | null = null;
  private presenceReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private presenceReconnectAttempts = 0;
  private disposed = false;
  private activeCallReportedRoomId: string | null = null;
  private healthTracker = new NetworkHealthTracker();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingSeq = 1;
  private activeReconnectInFlight = false;
  private onlineHandler: (() => void) | null = null;
  private offlineHandler: (() => void) | null = null;
  private icebreakerPicker = new SessionIcebreakerPicker();
  private spamGuard = new MessageSpamGuard();
  private activeResumeToken = '';
  private wakingTimer: ReturnType<typeof setTimeout> | null = null;
  private spamCooldownTimer: ReturnType<typeof setInterval> | null = null;
  private hasEverConnected = false;
  private initialRef: RefSource | null = null;
  private refSentOnce = false;
  private personalStats: PersonalLocalStats = { visits: 0, chats: 0 };
  private dailyIdentity: { authorKey: string; alias: string; mood: string; allowDirectChat: boolean } | null = null;

  private state: SessionSnapshot;

  constructor(initialSafety: SafetySettings) {
    this.safetySettings = initialSafety;
    if (typeof window !== 'undefined') {
      this.initialRef = parseRefParam(window.location.search);
      this.personalStats = recordPersonalVisit();
    } else {
      this.personalStats = readPersonalStats();
    }
    this.tabPresence = new VolatileTabPresenceCoordinator((convergedToken) => {
      this.sendPresenceRegister(convergedToken);
    });
    this.state = this.createEmptySnapshot();
    this.bindBrowserNetworkListeners();
    this.webrtc = new WebRTCTransport({
      onIceCandidate: (candidate) => {
        if (this.state.roomId) {
          this.sendSignal({ type: 'signal:ice', roomId: this.state.roomId, candidate });
        }
      },
      onOffer: (sdp) => {
        if (this.state.roomId) {
          this.sendSignal({ type: 'signal:offer', roomId: this.state.roomId, sdp });
        }
      },
      onAnswer: (sdp) => {
        if (this.state.roomId) {
          this.sendSignal({ type: 'signal:answer', roomId: this.state.roomId, sdp });
        }
      },
      onDataChannelOpen: () => {
        if (this.fallbackTimer) {
          clearTimeout(this.fallbackTimer);
          this.fallbackTimer = null;
        }
        if (this.transportKind === 'none' || this.transportKind === 'ws_e2ee_fallback') {
          this.transportKind =
            this.safetySettings.relayOnlyIce && hasConfiguredTurnServer(this.iceServers)
              ? 'webrtc_relay'
              : 'webrtc_p2p';
        }
        this.promoteToActiveIfEncrypted();
      },
      onDataChannelClose: () => {
        if (this.state.lifecycle === 'ACTIVE' && this.cryptoCtx && !this.cryptoCtx.destroyed) {
          this.transportKind = 'ws_e2ee_fallback';
          this.refreshPrivacy();
        }
      },
      onDataChannelMessage: (raw) => {
        void this.handleEncryptedWireMessage(raw);
      },
      onRemoteTrack: (stream) => {
        this.remoteStream = stream;
        this.state = { ...this.state, remoteStream: stream };
        this.emit();
      },
      onConnectionStateChange: (pcState) => {
        if (pcState === 'disconnected' && this.state.lifecycle === 'ACTIVE') {
          this.state = {
            ...this.state,
            lifecycle: 'RECONNECTING',
            statusBanner: 'Connection interrupted. Attempting WebRTC ICE recovery...',
          };
          this.emit();
          void this.webrtc.triggerIceRestart();
        } else if (pcState === 'connected' && this.state.lifecycle === 'RECONNECTING') {
          this.state = { ...this.state, lifecycle: 'ACTIVE', statusBanner: null };
          this.emit();
        }
      },
      onTransportKindDetected: (kind) => {
        this.transportKind = kind;
        this.refreshPrivacy();
      },
    });
  }

  private createEmptySnapshot(): SessionSnapshot {
    return {
      lifecycle: 'IDLE',
      connectionId: '',
      roomId: '',
      role: null,
      peerSummary: null,
      peerAlias: '',
      peerMood: '',
      peerAnonToken: '',
      incomingHandoff: null,
      handoffNotice: null,
      compatibilityScore: 0,
      compatibilityReasons: [],
      queueStatus: null,
      messages: [],
      peerTyping: false,
      unreadCount: 0,
      safetyNumber: '',
      fingerprint: '',
      sasConfirmed: false,
      keyEpoch: 1,
      privacy: this.safetyManager.evaluatePrivacyIndicators({
        e2eeReady: false,
        sasConfirmed: false,
        transportKind: 'none',
        relayOnlyEnabled: this.safetySettings?.relayOnlyIce ?? false,
        expiringModeActive: true,
        cameraActive: false,
        microphoneActive: false,
      }),
      call: { status: 'idle' },
      callQuality: { tier: 'unknown', rttMs: null },
      localStream: null,
      remoteStream: null,
      gameState: createInitialGameState(true),
      activeTransferProgress: null,
      statusBanner: null,
      errorMessage: null,
      endedReason: null,
      globalStats: this.state?.globalStats ?? null,
      presenceStatus: this.state?.presenceStatus ?? 'connecting',
      networkHealth: this.healthTracker.getSnapshot(),
      icebreakers: [],
      rematch: null,
      completedChatsCount: this.state?.completedChatsCount ?? readHasCompletedChat(),
      serverWakingUp: this.state?.serverWakingUp ?? false,
      serverRestartBanner: this.state?.serverRestartBanner ?? null,
      spamCooldownSec: 0,
      skipCooldownSec: 0,
      personalStats: this.personalStats,
      selfSky: null,
      peerSky: null,
      sameSkyLoading: false,
      turnConfigured: this.state?.turnConfigured ?? hasConfiguredTurnServer(this.iceServers),
      sharedInterests: [],
    };
  }

  private sendPresenceRegister(presenceKey: string): void {
    const ref = !this.refSentOnce ? this.initialRef : undefined;
    if (!this.refSentOnce) {
      this.refSentOnce = true;
    }
    this.sendSignal({
      type: 'presence:register',
      presenceKey,
      ...(ref ? { ref } : {}),
      ...(this.dailyIdentity
        ? {
            authorKey: this.dailyIdentity.authorKey,
            alias: this.dailyIdentity.alias,
            mood: this.dailyIdentity.mood,
            allowDirectChat: this.dailyIdentity.allowDirectChat,
          }
        : {}),
    });
  }

  syncIdentity(identity: {
    authorKey: string;
    alias: string;
    mood: string;
    allowDirectChat: boolean;
  }): void {
    this.dailyIdentity = identity;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendSignal({
        type: 'identity:update',
        authorKey: identity.authorKey,
        alias: identity.alias,
        mood: identity.mood,
        allowDirectChat: identity.allowDirectChat,
      });
    }
  }

  requestChatHandoff(targetAuthorRef: string, preferences: UserPreferences): void {
    this.lastPreferences = preferences;
    this.sendSignal({
      type: 'chat_handoff:request',
      targetAuthorRef,
      preferences,
      clientToken: this.clientToken,
    });
    this.state = {
      ...this.state,
      handoffNotice: 'আড্ডার অনুরোধ পাঠানো হয়েছে — অপরজনের সম্মতির অপেক্ষায়…',
    };
    this.emit();
  }

  respondToChatHandoff(handoffId: string, accept: boolean, preferences?: UserPreferences): void {
    this.sendSignal({
      type: 'chat_handoff:respond',
      handoffId,
      accept,
      ...(accept && preferences ? { preferences, clientToken: this.clientToken } : {}),
    });
    this.state = { ...this.state, incomingHandoff: null };
    this.emit();
  }

  clearHandoffNotice(): void {
    if (this.state.handoffNotice) {
      this.state = { ...this.state, handoffNotice: null };
      this.emit();
    }
  }

  subscribe(fn: (snap: SessionSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  getSnapshot(): SessionSnapshot {
    return this.state;
  }

  updateSafetySettings(next: SafetySettings): void {
    const bwChanged = next.lowBandwidthMode !== this.safetySettings.lowBandwidthMode;
    this.safetySettings = next;
    if (bwChanged && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.startPingLoop();
    }
    this.refreshPrivacy();
  }

  private bindBrowserNetworkListeners(): void {
    if (typeof window === 'undefined') return;
    this.healthTracker.setOffline(!navigator.onLine);

    this.onlineHandler = () => {
      if (this.disposed) return;
      this.healthTracker.setOffline(false);
      this.emitHealth();
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
        if (this.state.lifecycle === 'IDLE' || this.state.lifecycle === 'TERMINATED') {
          this.clearPresenceReconnectTimer();
          void this.connectPresence();
        } else if (this.state.lifecycle === 'RECONNECTING') {
          this.recoveryManager.cancel();
          void this.reconnectSignaling();
        }
      }
    };

    this.offlineHandler = () => {
      if (this.disposed) return;
      this.healthTracker.setOffline(true);
      this.stopPingLoop();
      this.state = {
        ...this.state,
        globalStats: null,
        presenceStatus: 'unavailable',
        networkHealth: this.healthTracker.getSnapshot(),
      };
      this.emit();
    };

    window.addEventListener('online', this.onlineHandler);
    window.addEventListener('offline', this.offlineHandler);
  }

  private emitHealth(): void {
    this.state = {
      ...this.state,
      networkHealth: this.healthTracker.getSnapshot(),
    };
    this.emit();
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.disposed) return;

    const sendPing = () => {
      if (this.disposed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const expired = this.healthTracker.expireStalePings();
      if (expired) this.emitHealth();
      const pingTs = this.pingSeq++;
      this.healthTracker.recordPingSent(pingTs);
      this.sendSignal({ type: 'ping', ts: pingTs });
    };

    // Immediate initial RTT measurement after connection opens
    sendPing();
    const intervalMs = this.safetySettings.lowBandwidthMode ? 25_000 : 10_000;
    this.pingTimer = setInterval(sendPing, intervalMs);
  }

  private stopPingLoop(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.state);
  }

  private refreshPrivacy(): void {
    const e2eeReady = Boolean(this.cryptoCtx && !this.cryptoCtx.destroyed && this.cryptoCtx.textKey);
    const camActive = Boolean(this.localStream?.getVideoTracks().some((t) => t.enabled && t.readyState === 'live'));
    const micActive = Boolean(this.localStream?.getAudioTracks().some((t) => t.enabled && t.readyState === 'live'));

    this.state = {
      ...this.state,
      privacy: this.safetyManager.evaluatePrivacyIndicators({
        e2eeReady,
        sasConfirmed: this.state.sasConfirmed,
        transportKind: this.transportKind,
        relayOnlyEnabled:
          this.safetySettings.relayOnlyIce && hasConfiguredTurnServer(this.iceServers),
        expiringModeActive: this.safetySettings.defaultExpiration !== undefined,
        cameraActive: camActive,
        microphoneActive: micActive,
      }),
    };
    this.emit();
  }

  async connectPresence(): Promise<void> {
    if (this.disposed) return;
    await this.tabPresence.resolveToken();
    if (this.disposed) return;
    try {
      await this.connectWebSocket();
      this.sendPresenceRegister(this.tabPresence.getToken());
    } catch {
      if (this.disposed) return;
      this.state = {
        ...this.state,
        globalStats: null,
        presenceStatus: 'unavailable',
      };
      this.emit();
      this.schedulePresenceReconnect();
    }
  }

  private schedulePresenceReconnect(): void {
    if (this.disposed || this.presenceReconnectTimer || this.activeReconnectInFlight) return;
    this.presenceReconnectAttempts += 1;
    this.healthTracker.setReconnectAttempt(this.presenceReconnectAttempts);
    this.healthTracker.setWsState('closed');
    this.emitHealth();
    const base = Math.min(15_000, 1_500 * Math.pow(1.6, this.presenceReconnectAttempts - 1));
    const jitter = Math.round(Math.random() * 450);
    this.presenceReconnectTimer = setTimeout(() => {
      this.presenceReconnectTimer = null;
      if (
        !this.disposed &&
        (this.state.lifecycle === 'IDLE' || this.state.lifecycle === 'TERMINATED')
      ) {
        void this.connectPresence();
      }
    }, base + jitter);
  }

  private clearPresenceReconnectTimer(): void {
    if (this.presenceReconnectTimer) {
      clearTimeout(this.presenceReconnectTimer);
      this.presenceReconnectTimer = null;
    }
  }

  private reportCallState(active: boolean): void {
    const roomId = this.state.roomId || this.activeCallReportedRoomId;
    if (!roomId) return;
    if (active) {
      if (this.activeCallReportedRoomId === roomId) return;
      this.activeCallReportedRoomId = roomId;
      this.sendSignal({ type: 'session:call_state', roomId, active: true });
    } else if (this.activeCallReportedRoomId) {
      const clearRoomId = this.activeCallReportedRoomId;
      this.activeCallReportedRoomId = null;
      this.sendSignal({ type: 'session:call_state', roomId: clearRoomId, active: false });
    }
  }

  private connectWebSocket(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise && this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return this.connectPromise;
    }

    const promise = new Promise<void>((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;
      this.healthTracker.setWsState('connecting');
      this.emitHealth();
      let settled = false;
      if (!this.hasEverConnected && !this.wakingTimer) {
        this.wakingTimer = setTimeout(() => {
          this.wakingTimer = null;
          if (!this.hasEverConnected && !this.disposed) {
            this.state = { ...this.state, serverWakingUp: true };
            this.emit();
          }
        }, 2_200);
      }

      const timeout = setTimeout(() => {
        if (!settled && ws.readyState !== WebSocket.OPEN) {
          settled = true;
          this.connectPromise = null;
          ws.close();
          reject(new Error('Signaling connection timed out.'));
        }
      }, 12_000);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (this.wakingTimer) {
          clearTimeout(this.wakingTimer);
          this.wakingTimer = null;
        }
        this.hasEverConnected = true;
        this.connectPromise = null;
        this.recoveryManager.reset();
        this.presenceReconnectAttempts = 0;
        this.clearPresenceReconnectTimer();
        this.healthTracker.setOffline(false);
        this.healthTracker.setWsState('open');
        this.state = { ...this.state, serverWakingUp: false, networkHealth: this.healthTracker.getSnapshot() };
        this.emit();
        this.startPingLoop();
        this.sendPresenceRegister(this.tabPresence.getToken());
        resolve();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerSignalMessage;
          void this.handleServerMessage(msg);
        } catch {
          // ignore malformed server frame
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          this.connectPromise = null;
          reject(new Error('Unable to connect to signaling server.'));
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.stopPingLoop();
        }
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          this.connectPromise = null;
          reject(new Error('Signaling connection closed.'));
        }
        if (this.disposed) return;

        this.healthTracker.setWsState('closed');
        if (
          this.state.presenceStatus !== 'unavailable' ||
          this.state.globalStats !== null
        ) {
          this.state = {
            ...this.state,
            globalStats: null,
            presenceStatus: 'unavailable',
            networkHealth: this.healthTracker.getSnapshot(),
          };
          this.emit();
        } else {
          this.emitHealth();
        }

        if (this.state.lifecycle === 'WAITING' || this.state.lifecycle === 'ACTIVE') {
          this.healthTracker.setReconnectAttempt(this.recoveryManager.getAttempt() + 1);
          this.state = {
            ...this.state,
            lifecycle: 'RECONNECTING',
            statusBanner: 'Signaling link lost. Reconnecting...',
            networkHealth: this.healthTracker.getSnapshot(),
          };
          this.emit();
          this.recoveryManager.schedule(() => {
            void this.reconnectSignaling();
          });
        } else if (this.state.lifecycle === 'IDLE' || this.state.lifecycle === 'TERMINATED') {
          this.schedulePresenceReconnect();
        }
      };
    });

    this.connectPromise = promise;
    return promise;
  }

  private async reconnectSignaling(): Promise<void> {
    if (this.activeReconnectInFlight || this.disposed) return;
    this.activeReconnectInFlight = true;
    try {
      await this.connectWebSocket();
      if (this.state.lifecycle === 'RECONNECTING' && this.state.roomId && this.activeResumeToken) {
        this.sendSignal({
          type: 'session:resume',
          roomId: this.state.roomId,
          resumeToken: this.activeResumeToken,
        });
        this.state = { ...this.state, statusBanner: 'Restoring match...' };
        this.emit();
      } else if (this.state.lifecycle === 'RECONNECTING' && this.lastPreferences && !this.state.roomId) {
        this.sendSignal({
          type: 'queue:join',
          clientToken: this.clientToken,
          preferences: this.lastPreferences,
          blockedTokens: this.safetyManager.getBlockedTokens(),
        });
        this.state = { ...this.state, lifecycle: 'WAITING', statusBanner: null };
        this.emit();
      } else {
        this.state = { ...this.state, statusBanner: null };
        this.emit();
      }
    } catch {
      this.state = {
        ...this.state,
        lifecycle: 'ERROR',
        errorMessage: 'Connection lost. Check your internet connection and retry.',
      };
      this.emit();
    } finally {
      this.activeReconnectInFlight = false;
    }
  }

  private sendSignal(msg: ClientSignalMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  async startMatchmaking(preferences: UserPreferences): Promise<void> {
    this.lastPreferences = preferences;
    this.cleanupSessionResourcesOnly();
    this.state = {
      ...this.createEmptySnapshot(),
      lifecycle: 'WAITING',
      endedReason: null,
      errorMessage: null,
      queueStatus: {
        position: 1,
        queueSize: 1,
        waitMs: 0,
        relaxationStage: 0,
        note: 'Connecting to matchmaking queue...',
      },
    };
    this.emit();

    try {
      await this.connectWebSocket();
      this.sendSignal({
        type: 'queue:join',
        clientToken: this.clientToken,
        preferences,
        blockedTokens: this.safetyManager.getBlockedTokens(),
      });
    } catch (err) {
      this.state = {
        ...this.state,
        lifecycle: 'ERROR',
        errorMessage: err instanceof Error ? err.message : 'Could not join matchmaking.',
      };
      this.emit();
    }
  }

  cancelMatchmaking(): void {
    this.sendSignal({ type: 'queue:cancel' });
    this.cleanupSessionResourcesOnly();
    this.state = this.createEmptySnapshot();
    this.emit();
  }

  switchQueueMode(mode: MatchingMode): void {
    if (this.lastPreferences) {
      this.lastPreferences = { ...this.lastPreferences, matchingMode: mode };
    }
    this.sendSignal({ type: 'queue:mode', matchingMode: mode });
  }

  private async handleServerMessage(msg: ServerSignalMessage): Promise<void> {
    switch (msg.type) {
      case 'hello': {
        this.iceServers = msg.iceServers;
        this.state = {
          ...this.state,
          connectionId: msg.connectionId,
          globalStats: msg.stats ?? this.state.globalStats,
          presenceStatus: msg.stats ? 'live' : 'unavailable',
          turnConfigured: hasConfiguredTurnServer(msg.iceServers),
        };
        this.emit();
        this.sendPresenceRegister(this.tabPresence.getToken());
        break;
      }

      case 'presence:stats': {
        // Lightweight aggregate counter update; intentionally isolated from chat, media, keys, and call state.
        this.state = {
          ...this.state,
          globalStats: msg.stats,
          presenceStatus: 'live',
        };
        this.emit();
        break;
      }

      case 'pong': {
        // Real server acknowledgement used for local rolling-median RTT; never interrupts active chats/calls.
        if (this.healthTracker.recordPongReceived(msg.ts)) {
          this.emitHealth();
        }
        break;
      }

      case 'queue:status': {
        if (this.state.lifecycle === 'WAITING') {
          this.state = {
            ...this.state,
            queueStatus: {
              position: msg.position,
              queueSize: msg.queueSize,
              waitMs: msg.waitMs,
              relaxationStage: msg.relaxationStage,
              note: msg.note,
            },
          };
          this.emit();
        }
        break;
      }

      case 'match:found': {
        this.relaySeq = 0;
        this.transportKind = 'none';
        this.activeResumeToken = msg.resumeToken || '';
        this.spamGuard.reset();
        const myInterests = (this.lastPreferences?.interests || []).map((i) => i.toLowerCase());
        const peerInterests = (msg.peerSummary?.interests || []).map((i) => i.toLowerCase());
        const sharedInterests = myInterests.filter((i) => peerInterests.includes(i));
        const daily = getDailyQuestion();
        const interestStarter = buildSharedInterestIcebreaker(sharedInterests);
        const starters = this.icebreakerPicker.pickThree(
          Math.random,
          interestStarter || daily.question,
        );
        this.state = {
          ...this.createEmptySnapshot(),
          connectionId: this.state.connectionId,
          lifecycle: 'MATCH_FOUND',
          roomId: msg.roomId,
          role: msg.role,
          peerSummary: msg.peerSummary,
          peerAlias: msg.peerAlias || 'অজানা সঙ্গী',
          peerMood: msg.peerMood || '',
          peerAnonToken: msg.peerAnonToken,
          incomingHandoff: null,
          handoffNotice: null,
          compatibilityScore: msg.compatibilityScore,
          compatibilityReasons: msg.compatibilityReasons,
          gameState: createInitialGameState(msg.role === 'initiator'),
          icebreakers: starters,
          rematch: null,
          sharedInterests,
        };
        this.emit();

        this.cryptoCtx = await createEphemeralSessionCrypto(msg.roomId);
        this.state = { ...this.state, lifecycle: 'NEGOTIATING' };
        this.emit();

        this.sendSignal({
          type: 'signal:ecdh',
          roomId: msg.roomId,
          publicKeyJwk: this.cryptoCtx.localPublicJwk,
        });

        this.webrtc.init(
          this.iceServers,
          msg.role === 'initiator',
          this.safetySettings.relayOnlyIce,
        );
        this.startTimers();
        break;
      }

      case 'signal:ecdh': {
        if (!this.cryptoCtx || msg.roomId !== this.state.roomId) return;
        await deriveSessionKeys(this.cryptoCtx, msg.publicKeyJwk, 1);
        this.state = {
          ...this.state,
          lifecycle: 'ENCRYPTION_READY',
          safetyNumber: this.cryptoCtx.safetyNumber,
          fingerprint: this.cryptoCtx.fingerprint,
          keyEpoch: this.cryptoCtx.epoch,
        };
        this.refreshPrivacy();

        if (this.webrtc.isDataChannelOpen()) {
          this.promoteToActiveIfEncrypted();
        } else {
          // If WebRTC DataChannel cannot open within 2.5s (e.g. symmetric NAT without TURN), enable E2EE relay fallback
          if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
          this.fallbackTimer = setTimeout(() => {
            if (
              this.state.roomId === msg.roomId &&
              !this.webrtc.isDataChannelOpen() &&
              this.cryptoCtx &&
              !this.cryptoCtx.destroyed
            ) {
              this.transportKind = 'ws_e2ee_fallback';
              this.promoteToActiveIfEncrypted();
            }
          }, 2500);
        }
        break;
      }

      case 'signal:offer': {
        if (msg.roomId !== this.state.roomId) return;
        await this.webrtc.handleRemoteOffer(msg.sdp);
        break;
      }

      case 'signal:answer': {
        if (msg.roomId !== this.state.roomId) return;
        await this.webrtc.handleRemoteAnswer(msg.sdp);
        break;
      }

      case 'signal:ice': {
        if (msg.roomId !== this.state.roomId) return;
        await this.webrtc.handleRemoteIce(msg.candidate);
        break;
      }

      case 'signal:relay_envelope': {
        if (msg.roomId !== this.state.roomId || !this.cryptoCtx || this.cryptoCtx.destroyed) return;
        await this.decryptAndHandleEnvelope(
          msg.channel,
          { iv: msg.iv, ciphertext: msg.ciphertext, epoch: this.cryptoCtx.epoch },
        );
        break;
      }

      case 'session:peer_reconnecting': {
        if (msg.roomId !== this.state.roomId) return;
        this.state = {
          ...this.state,
          statusBanner: `Peer network dropped — holding the room for ${msg.graceSec}s…`,
        };
        this.emit();
        break;
      }

      case 'session:peer_resumed': {
        if (msg.roomId !== this.state.roomId) return;
        this.state = {
          ...this.state,
          lifecycle: 'ACTIVE',
          statusBanner: null,
        };
        this.emit();
        break;
      }

      case 'session:resumed': {
        if (msg.roomId !== this.state.roomId) return;
        this.state = {
          ...this.state,
          lifecycle: 'ACTIVE',
          statusBanner: null,
        };
        this.emit();
        break;
      }

      case 'session:rematch_status': {
        if (!this.state.rematch || this.state.rematch.rematchId !== msg.rematchId) return;
        this.state = {
          ...this.state,
          rematch: {
            ...this.state.rematch,
            status: msg.status,
          },
        };
        this.emit();
        break;
      }

      case 'chat_handoff:incoming': {
        this.state = {
          ...this.state,
          incomingHandoff: {
            handoffId: msg.handoffId,
            fromAlias: msg.fromAlias,
            fromMood: msg.fromMood,
            expiresAt: msg.expiresAt,
          },
        };
        this.emit();
        break;
      }

      case 'chat_handoff:status': {
        const notice =
          msg.status === 'sent'
            ? 'আড্ডার অনুরোধ পাঠানো হয়েছে — অপরজন রাজি হলেই চ্যাট শুরু হবে।'
            : msg.status === 'declined'
              ? 'অপরজন এই মুহূর্তে আড্ডায় রাজি হননি।'
              : msg.status === 'offline'
                ? 'ব্যবহারকারী এখন অনলাইনে নেই বা সরাসরি আড্ডা বন্ধ রেখেছেন।'
                : 'আড্ডার অনুরোধের সময় শেষ হয়েছে।';
        this.state = { ...this.state, handoffNotice: notice };
        this.emit();
        break;
      }

      case 'session:server_restarting': {
        this.state = {
          ...this.state,
          serverRestartBanner: {
            messageBn: msg.messageBn,
            messageEn: msg.messageEn,
            graceSec: msg.graceSec,
          },
        };
        this.emit();
        break;
      }

      case 'session:ended': {
        if (msg.roomId && this.state.roomId && msg.roomId !== this.state.roomId) return;
        const hadMessages = this.state.messages.length > 0;
        if (hadMessages || msg.reason === 'peer_left') {
          saveHasCompletedChat();
          this.personalStats = recordPersonalChat();
        }
        const nextCompleted =
          Math.max(this.state.completedChatsCount, readHasCompletedChat()) + 1;
        const reasonLabel =
          msg.reason === 'panic'
            ? 'Peer triggered Panic Exit. Session and keys destroyed.'
            : msg.reason === 'blocked'
              ? 'Session terminated.'
              : 'Stranger left. Ephemeral session cleared.';
        this.activeResumeToken = '';
        this.cleanupSessionResourcesOnly();
        this.state = {
          ...this.createEmptySnapshot(),
          connectionId: this.state.connectionId,
          lifecycle: 'TERMINATED',
          endedReason: reasonLabel,
          completedChatsCount: nextCompleted,
          rematch:
            msg.rematchId && msg.rematchToken && msg.rematchExpiresAt
              ? {
                  rematchId: msg.rematchId,
                  rematchToken: msg.rematchToken,
                  expiresAt: msg.rematchExpiresAt,
                  status: 'idle',
                }
              : null,
        };
        this.emit();
        break;
      }

      case 'error': {
        if (msg.code === 'SKIP_RATE_LIMITED') {
          this.state = {
            ...this.state,
            lifecycle: 'IDLE',
            skipCooldownSec: msg.cooldownSec || 5,
            statusBanner: msg.message,
          };
          this.emit();
          break;
        }
        if (msg.code === 'RESUME_EXPIRED' || msg.code === 'RESUME_PEER_GONE') {
          this.activeResumeToken = '';
          this.cleanupSessionResourcesOnly();
          this.state = {
            ...this.createEmptySnapshot(),
            connectionId: this.state.connectionId,
            lifecycle: 'TERMINATED',
            endedReason: msg.message,
          };
          this.emit();
          break;
        }
        this.state = {
          ...this.state,
          statusBanner: msg.message,
        };
        this.emit();
        break;
      }
    }
  }

  private promoteToActiveIfEncrypted(): void {
    if (!this.cryptoCtx || !this.cryptoCtx.textKey) return;
    if (this.state.lifecycle === 'ENCRYPTION_READY' || this.state.lifecycle === 'NEGOTIATING' || this.state.lifecycle === 'MATCH_FOUND') {
      this.state = {
        ...this.state,
        lifecycle: 'ACTIVE',
        statusBanner: null,
      };
      this.refreshPrivacy();
    }
  }

  private async sendEncryptedPacket(channel: 'text' | 'media' | 'game', packet: InnerWirePacket): Promise<boolean> {
    if (!this.cryptoCtx || this.cryptoCtx.destroyed || !this.state.roomId) return false;
    const json = JSON.stringify(packet);
    const encChannel = channel === 'media' ? 'media' : channel === 'game' ? 'game' : 'text';
    const envelope =
      encChannel === 'media'
        ? await encryptBytes(this.cryptoCtx, 'media', new TextEncoder().encode(json))
        : await encryptText(this.cryptoCtx, encChannel, json);

    const wireString = JSON.stringify({ channel: encChannel, envelope });
    if (this.webrtc.isDataChannelOpen()) {
      const sent = await this.webrtc.sendData(wireString);
      if (sent) {
        if (packet.kind === 'chat') {
          // Lightweight privacy-safe aggregate counter ping (zero content)
          this.sendSignal({ type: 'session:counter_msg', roomId: this.state.roomId });
        }
        return true;
      }
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN && wireString.length < 30_000) {
      this.relaySeq += 1;
      this.sendSignal({
        type: 'signal:relay_envelope',
        roomId: this.state.roomId,
        iv: envelope.iv,
        ciphertext: envelope.ciphertext,
        channel: encChannel,
        seq: this.relaySeq,
      });
      return true;
    }

    return false;
  }

  private async handleEncryptedWireMessage(raw: string): Promise<void> {
    try {
      const parsed = JSON.parse(raw) as {
        channel: 'text' | 'media' | 'game';
        envelope: EncryptedEnvelope;
      };
      await this.decryptAndHandleEnvelope(parsed.channel, parsed.envelope);
    } catch {
      // ignore corrupted frame
    }
  }

  private async decryptAndHandleEnvelope(
    channel: 'text' | 'media' | 'game',
    envelope: EncryptedEnvelope,
  ): Promise<void> {
    if (!this.cryptoCtx || this.cryptoCtx.destroyed) return;
    try {
      const jsonStr =
        channel === 'media'
          ? new TextDecoder().decode(await decryptBytes(this.cryptoCtx, 'media', envelope))
          : await decryptText(this.cryptoCtx, channel, envelope);
      const packet = JSON.parse(jsonStr) as InnerWirePacket;
      await this.applyIncomingPacket(packet);
    } catch {
      // Decryption failure (wrong key / tampered ciphertext) - silently drop & warn
    }
  }

  private async applyIncomingPacket(packet: InnerWirePacket): Promise<void> {
    const now = Date.now();
    switch (packet.kind) {
      case 'chat': {
        const mod = moderateText(packet.text, this.safetySettings.moderationLevel, this.spamTracker);
        const expMs = EXPIRATION_MS[packet.expiration];
        const msg: EphemeralMessage = {
          id: packet.id,
          sender: 'peer',
          kind: 'text',
          text: packet.text,
          replyToId: packet.replyToId,
          replyPreview: packet.replyPreview,
          createdAt: packet.createdAt || now,
          expiration: packet.expiration,
          expiresAt: expMs ? now + expMs : undefined,
          deliveryState: 'delivered',
          reactions: [],
          moderationFlag: mod.flagged ? mod : undefined,
        };
        const nextMessages = [...this.state.messages, msg];
        const hasBothExchanged =
          nextMessages.some((m) => m.sender === 'self') &&
          nextMessages.some((m) => m.sender === 'peer');
        this.state = {
          ...this.state,
          peerTyping: false,
          unreadCount: this.state.unreadCount + 1,
          messages: nextMessages,
          icebreakers: hasBothExchanged ? [] : this.state.icebreakers,
        };
        this.emit();
        void this.sendEncryptedPacket('text', { kind: 'receipt', msgId: packet.id, state: 'read' });
        break;
      }

      case 'typing': {
        this.state = { ...this.state, peerTyping: packet.isTyping };
        this.emit();
        break;
      }

      case 'receipt': {
        this.state = {
          ...this.state,
          messages: this.state.messages.map((m) =>
            m.id === packet.msgId ? { ...m, deliveryState: packet.state } : m,
          ),
        };
        this.emit();
        break;
      }

      case 'reaction': {
        this.state = {
          ...this.state,
          messages: this.state.messages.map((m) =>
            m.id === packet.msgId
              ? { ...m, reactions: [...m.reactions, { emoji: packet.emoji, from: 'peer' }] }
              : m,
          ),
        };
        this.emit();
        break;
      }

      case 'media_init': {
        this.chunkAssembler.init(packet.transferId, packet.totalChunks);
        this.pendingMeta.set(packet.transferId, {
          mediaType: packet.mediaType,
          mimeType: packet.mimeType,
          sizeBytes: packet.sizeBytes,
          expiration: packet.expiration,
          blurBeforeOpen: packet.blurBeforeOpen,
          durationSec: packet.durationSec,
        });
        this.state = { ...this.state, activeTransferProgress: 0 };
        this.emit();
        break;
      }

      case 'media_chunk': {
        const chunkBytes = base64ToBytes(packet.dataB64);
        const res = this.chunkAssembler.push(packet.transferId, packet.index, chunkBytes);
        this.state = { ...this.state, activeTransferProgress: res.complete ? null : res.progress };
        if (res.complete && res.bytes) {
          const meta = this.pendingMeta.get(packet.transferId);
          this.pendingMeta.delete(packet.transferId);
          if (meta) {
            const validation = validateMediaBytes(
              `peer_${packet.transferId}`,
              meta.mimeType,
              res.bytes,
              meta.mediaType,
            );
            if (!validation.valid) {
              res.bytes.fill(0);
              this.state = {
                ...this.state,
                statusBanner: `Blocked incoming unsafe media: ${validation.error}`,
              };
              this.emit();
              return;
            }
            const url = this.urlRegistry.createUrl(res.bytes, validation.detectedMime || meta.mimeType);
            res.bytes.fill(0);

            const expMs = EXPIRATION_MS[meta.expiration];
            const msg: EphemeralMessage = {
              id: packet.transferId,
              sender: 'peer',
              kind: meta.mediaType,
              createdAt: now,
              expiration: meta.expiration,
              expiresAt: expMs ? now + expMs : undefined,
              deliveryState: 'delivered',
              reactions: [],
              media: {
                id: packet.transferId,
                mediaType: meta.mediaType,
                mimeType: validation.detectedMime || meta.mimeType,
                sizeBytes: meta.sizeBytes,
                objectUrl: url,
                durationSec: meta.durationSec,
                blurBeforeOpen: this.safetySettings.blurIncomingMedia ? meta.blurBeforeOpen : false,
                opened: false,
                expired: false,
                expiration: meta.expiration,
                transferProgress: 1,
              },
            };
            this.state = {
              ...this.state,
              unreadCount: this.state.unreadCount + 1,
              messages: [...this.state.messages, msg],
            };
          }
        }
        this.emit();
        break;
      }

      case 'media_cancel': {
        this.chunkAssembler.cancel(packet.transferId);
        this.pendingMeta.delete(packet.transferId);
        this.state = { ...this.state, activeTransferProgress: null };
        this.emit();
        break;
      }

      case 'call_signal': {
        if (packet.action === 'invite') {
          this.state = { ...this.state, call: { status: 'incoming', mode: packet.mode } };
        } else if (packet.action === 'accept' && this.state.call.status === 'outgoing') {
          this.state = {
            ...this.state,
            call: {
              status: 'active',
              mode: packet.mode,
              startedAt: Date.now(),
              muted: false,
              cameraOff: packet.mode === 'voice',
            },
          };
          this.reportCallState(true);
        } else if (packet.action === 'decline' || packet.action === 'end') {
          this.reportCallState(false);
          this.stopLocalCallTracks();
          this.state = { ...this.state, call: { status: 'idle' } };
        }
        this.refreshPrivacy();
        break;
      }

      case 'game_sync': {
        this.state = {
          ...this.state,
          gameState: applyGameSyncEvent(this.state.gameState, packet.payload, false),
        };
        this.emit();
        break;
      }

      case 'same_sky': {
        this.state = {
          ...this.state,
          peerSky: packet.payload,
        };
        this.emit();
        break;
      }

      case 'key_rotate': {
        if (this.cryptoCtx && !this.cryptoCtx.destroyed) {
          await rotateSessionKeys(this.cryptoCtx);
          this.state = { ...this.state, keyEpoch: this.cryptoCtx.epoch };
          this.emit();
        }
        break;
      }
    }
  }

  async sendChatMessage(
    text: string,
    expiration: ExpirationPreset,
    replyTo?: EphemeralMessage,
  ): Promise<{ ok: boolean; cooldownSec?: number; reason?: string }> {
    const clean = text.trim();
    if (!clean || !this.cryptoCtx || this.state.lifecycle !== 'ACTIVE') {
      return { ok: false };
    }

    const spamRes = this.spamGuard.check(clean);
    if (!spamRes.allowed) {
      this.startSpamCooldownCountdown(spamRes.cooldownSec);
      return { ok: false, cooldownSec: spamRes.cooldownSec, reason: spamRes.reason };
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    const expMs = EXPIRATION_MS[expiration];
    const mod = moderateText(clean, this.safetySettings.moderationLevel, this.spamTracker);

    const localMsg: EphemeralMessage = {
      id,
      sender: 'self',
      kind: 'text',
      text: clean,
      replyToId: replyTo?.id,
      replyPreview: replyTo?.text?.slice(0, 80),
      createdAt: now,
      expiration,
      expiresAt: expMs ? now + expMs : undefined,
      deliveryState: 'sending',
      reactions: [],
      moderationFlag: mod.flagged ? mod : undefined,
    };

    const nextMessages = [...this.state.messages, localMsg];
    const hasBothExchanged =
      nextMessages.some((m) => m.sender === 'self') &&
      nextMessages.some((m) => m.sender === 'peer');

    this.state = {
      ...this.state,
      unreadCount: 0,
      messages: nextMessages,
      icebreakers: hasBothExchanged ? [] : this.state.icebreakers,
    };
    this.emit();

    const ok = await this.sendEncryptedPacket('text', {
      kind: 'chat',
      id,
      text: clean,
      replyToId: replyTo?.id,
      replyPreview: replyTo?.text?.slice(0, 80),
      expiration,
      createdAt: now,
    });

    this.state = {
      ...this.state,
      messages: this.state.messages.map((m) =>
        m.id === id ? { ...m, deliveryState: ok ? 'sent' : 'sending' } : m,
      ),
    };
    this.emit();

    // Periodic key rotation every 25 messages for forward secrecy hygiene
    if (this.state.messages.length > 0 && this.state.messages.length % 25 === 0) {
      await this.rotateKeysNow();
    }
    return { ok };
  }

  private startSpamCooldownCountdown(seconds: number): void {
    if (this.spamCooldownTimer) clearInterval(this.spamCooldownTimer);
    this.state = { ...this.state, spamCooldownSec: seconds };
    this.emit();
    this.spamCooldownTimer = setInterval(() => {
      const next = Math.max(0, this.state.spamCooldownSec - 1);
      this.state = { ...this.state, spamCooldownSec: next };
      this.emit();
      if (next <= 0 && this.spamCooldownTimer) {
        clearInterval(this.spamCooldownTimer);
        this.spamCooldownTimer = null;
      }
    }, 1000);
  }

  requestRematch(): void {
    if (!this.state.rematch) return;
    if (Date.now() >= this.state.rematch.expiresAt) {
      this.state = {
        ...this.state,
        rematch: { ...this.state.rematch, status: 'expired' },
      };
      this.emit();
      return;
    }
    this.sendSignal({
      type: 'session:rematch_request',
      rematchId: this.state.rematch.rematchId,
      rematchToken: this.state.rematch.rematchToken,
    });
    this.state = {
      ...this.state,
      rematch: { ...this.state.rematch, status: 'waiting' },
    };
    this.emit();
  }

  async sendTyping(isTyping: boolean): Promise<void> {
    if (this.state.lifecycle !== 'ACTIVE') return;
    await this.sendEncryptedPacket('text', { kind: 'typing', isTyping });
  }

  async sendReaction(msgId: string, emoji: string): Promise<void> {
    this.state = {
      ...this.state,
      messages: this.state.messages.map((m) =>
        m.id === msgId ? { ...m, reactions: [...m.reactions, { emoji, from: 'self' }] } : m,
      ),
    };
    this.emit();
    await this.sendEncryptedPacket('text', { kind: 'reaction', msgId, emoji });
  }

  markMessagesRead(): void {
    if (this.state.unreadCount > 0) {
      this.state = { ...this.state, unreadCount: 0 };
      this.emit();
    }
  }

  markMediaOpened(msgId: string): void {
    const now = Date.now();
    this.state = {
      ...this.state,
      messages: this.state.messages.map((m) => {
        if (m.id !== msgId || !m.media) return m;
        const expMs =
          m.media.expiration === '10s'
            ? 10_000
            : m.media.expiration === '30s'
              ? 30_000
              : null;
        return {
          ...m,
          viewedAt: now,
          expiresAt: expMs ? now + expMs : m.expiresAt,
          media: { ...m.media, opened: true, blurBeforeOpen: false },
        };
      }),
    };
    this.emit();
  }

  consumeViewOnceMedia(msgId: string): void {
    this.state = {
      ...this.state,
      messages: this.state.messages.map((m) => {
        if (m.id !== msgId || !m.media) return m;
        this.urlRegistry.revoke(m.media.objectUrl);
        return {
          ...m,
          media: { ...m.media, objectUrl: undefined, expired: true, opened: true },
        };
      }),
    };
    this.emit();
  }

  async sendEphemeralMedia(params: {
    bytes: Uint8Array;
    mimeType: string;
    mediaType: ValidatedMediaKind;
    expiration: 'view_once' | '10s' | '30s';
    blurBeforeOpen: boolean;
    durationSec?: number;
  }): Promise<{ ok: boolean; error?: string }> {
    const validation = validateMediaBytes(
      `upload_${Date.now()}`,
      params.mimeType,
      params.bytes,
      params.mediaType,
    );
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    const transferId = crypto.randomUUID();
    const chunks = splitIntoChunks(params.bytes);
    const localUrl = this.urlRegistry.createUrl(params.bytes, validation.detectedMime || params.mimeType);

    const now = Date.now();
    const expMs = EXPIRATION_MS[params.expiration];
    const msg: EphemeralMessage = {
      id: transferId,
      sender: 'self',
      kind: params.mediaType,
      createdAt: now,
      expiration: params.expiration,
      expiresAt: expMs ? now + expMs : undefined,
      deliveryState: 'sending',
      reactions: [],
      media: {
        id: transferId,
        mediaType: params.mediaType,
        mimeType: validation.detectedMime || params.mimeType,
        sizeBytes: params.bytes.byteLength,
        objectUrl: localUrl,
        durationSec: params.durationSec,
        blurBeforeOpen: false,
        opened: true,
        expired: false,
        expiration: params.expiration,
        transferProgress: 0,
      },
    };
    this.state = { ...this.state, messages: [...this.state.messages, msg], activeTransferProgress: 0 };
    this.emit();

    const initOk = await this.sendEncryptedPacket('media', {
      kind: 'media_init',
      transferId,
      mediaType: params.mediaType,
      mimeType: validation.detectedMime || params.mimeType,
      sizeBytes: params.bytes.byteLength,
      totalChunks: chunks.length,
      expiration: params.expiration,
      blurBeforeOpen: params.blurBeforeOpen,
      durationSec: params.durationSec,
    });

    if (!initOk) {
      return { ok: false, error: 'Encrypted channel unavailable for media transfer.' };
    }

    for (let i = 0; i < chunks.length; i++) {
      if (this.canceledTransfers.has(transferId)) {
        this.canceledTransfers.delete(transferId);
        await this.sendEncryptedPacket('media', { kind: 'media_cancel', transferId });
        return { ok: false, error: 'Transfer canceled.' };
      }
      await this.sendEncryptedPacket('media', {
        kind: 'media_chunk',
        transferId,
        index: i,
        dataB64: bytesToBase64(chunks[i]),
      });
      chunks[i].fill(0);
      const prog = (i + 1) / chunks.length;
      this.state = {
        ...this.state,
        activeTransferProgress: prog < 1 ? prog : null,
        messages: this.state.messages.map((m) =>
          m.id === transferId && m.media
            ? {
                ...m,
                deliveryState: prog >= 1 ? 'sent' : 'sending',
                media: { ...m.media, transferProgress: prog },
              }
            : m,
        ),
      };
      this.emit();
    }

    params.bytes.fill(0);
    return { ok: true };
  }

  cancelActiveTransfer(transferId: string): void {
    this.canceledTransfers.add(transferId);
    this.state = { ...this.state, activeTransferProgress: null };
    this.emit();
  }

  async startCall(mode: 'voice' | 'video'): Promise<{ ok: boolean; error?: string }> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: mode === 'video' ? { facingMode: 'user', width: { ideal: this.safetySettings.lowBandwidthMode ? 480 : 960 } } : false,
      });
      this.localStream = stream;
      this.state = { ...this.state, localStream: stream, call: { status: 'outgoing', mode } };
      this.refreshPrivacy();

      await this.webrtc.attachLocalMediaStream(stream, this.safetySettings.lowBandwidthMode);
      await this.sendEncryptedPacket('text', { kind: 'call_signal', action: 'invite', mode });
      return { ok: true };
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone/Camera permission was denied. Enable device access in browser settings.'
          : 'Could not access microphone or camera on this device.';
      return { ok: false, error: message };
    }
  }

  async acceptIncomingCall(): Promise<{ ok: boolean; error?: string }> {
    if (this.state.call.status !== 'incoming') return { ok: false };
    const mode = this.state.call.mode;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: mode === 'video' ? { facingMode: 'user', width: { ideal: this.safetySettings.lowBandwidthMode ? 480 : 960 } } : false,
      });
      this.localStream = stream;
      this.state = {
        ...this.state,
        localStream: stream,
        call: {
          status: 'active',
          mode,
          startedAt: Date.now(),
          muted: false,
          cameraOff: mode === 'voice',
        },
      };
      this.refreshPrivacy();
      this.reportCallState(true);
      await this.webrtc.attachLocalMediaStream(stream, this.safetySettings.lowBandwidthMode);
      await this.sendEncryptedPacket('text', { kind: 'call_signal', action: 'accept', mode });
      return { ok: true };
    } catch {
      await this.declineIncomingCall();
      return { ok: false, error: 'Permission denied or device unavailable.' };
    }
  }

  async declineIncomingCall(): Promise<void> {
    if (this.state.call.status !== 'incoming') return;
    const mode = this.state.call.mode;
    await this.sendEncryptedPacket('text', { kind: 'call_signal', action: 'decline', mode });
    this.state = { ...this.state, call: { status: 'idle' } };
    this.emit();
  }

  async endCall(): Promise<void> {
    const mode = this.state.call.status !== 'idle' ? this.state.call.mode : 'voice';
    this.reportCallState(false);
    this.stopLocalCallTracks();
    await this.webrtc.detachLocalMediaTracks();
    await this.sendEncryptedPacket('text', { kind: 'call_signal', action: 'end', mode });
    this.state = { ...this.state, call: { status: 'idle' } };
    this.refreshPrivacy();
  }

  toggleMute(): void {
    if (this.state.call.status !== 'active' || !this.localStream) return;
    const nextMuted = !this.state.call.muted;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    this.state = { ...this.state, call: { ...this.state.call, muted: nextMuted } };
    this.refreshPrivacy();
  }

  toggleCamera(): void {
    if (this.state.call.status !== 'active' || !this.localStream) return;
    const nextOff = !this.state.call.cameraOff;
    for (const track of this.localStream.getVideoTracks()) {
      track.enabled = !nextOff;
    }
    this.state = { ...this.state, call: { ...this.state.call, cameraOff: nextOff } };
    this.refreshPrivacy();
  }

  async switchCameraFacing(): Promise<void> {
    if (!this.localStream || this.state.call.status !== 'active') return;
    const currentVideo = this.localStream.getVideoTracks()[0];
    if (!currentVideo) return;
    const currentFacing = currentVideo.getSettings().facingMode === 'environment' ? 'user' : 'environment';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: currentFacing } },
      });
      const newTrack = nextStream.getVideoTracks()[0];
      if (newTrack) {
        currentVideo.stop();
        this.localStream.removeTrack(currentVideo);
        this.localStream.addTrack(newTrack);
        await this.webrtc.attachLocalMediaStream(this.localStream, this.safetySettings.lowBandwidthMode);
        this.emit();
      }
    } catch {
      // single-camera desktop or unsupported facing switch
    }
  }

  async sendGameAction(gameId: GameId, action: string, data: Record<string, unknown>): Promise<void> {
    const payload: GameSyncPayload = {
      gameId,
      action,
      data,
      senderTurnId: this.state.connectionId,
      ts: Date.now(),
    };
    this.state = {
      ...this.state,
      gameState: applyGameSyncEvent(this.state.gameState, payload, true),
    };
    this.emit();
    await this.sendEncryptedPacket('game', { kind: 'game_sync', payload });
  }

  setActiveGame(gameId: GameId | null): void {
    this.state = {
      ...this.state,
      gameState: { ...this.state.gameState, activeGame: gameId },
    };
    this.emit();
  }

  async shareSameSky(cityId: string | null): Promise<void> {
    if (!this.state.roomId || !this.cryptoCtx || this.cryptoCtx.destroyed) return;
    if (!cityId) {
      const declined = buildDeclinedSkyPayload();
      this.state = { ...this.state, selfSky: declined, sameSkyLoading: false };
      this.emit();
      await this.sendEncryptedPacket('game', { kind: 'same_sky', payload: declined });
      return;
    }

    const city = findSkyCityById(cityId);
    if (!city) return;

    this.state = { ...this.state, sameSkyLoading: true };
    this.emit();

    let payload: SameSkyPayload;
    try {
      const res = await fetch(`/api/weather?city=${encodeURIComponent(city.id)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      payload = (await res.json()) as SameSkyPayload;
    } catch {
      payload = buildOfflineSkyPayload(city);
    }

    this.state = { ...this.state, selfSky: payload, sameSkyLoading: false };
    this.emit();
    await this.sendEncryptedPacket('game', { kind: 'same_sky', payload });
  }

  confirmSafetyNumber(): void {
    this.state = { ...this.state, sasConfirmed: true };
    this.refreshPrivacy();
  }

  async rotateKeysNow(): Promise<void> {
    if (!this.cryptoCtx || this.cryptoCtx.destroyed) return;
    await rotateSessionKeys(this.cryptoCtx);
    this.state = { ...this.state, keyEpoch: this.cryptoCtx.epoch };
    this.emit();
    await this.sendEncryptedPacket('text', { kind: 'key_rotate', nextEpoch: this.cryptoCtx.epoch });
  }

  saveBackupForRefresh(): void {
    if (
      (this.state.lifecycle === 'ACTIVE' || this.state.lifecycle === 'RECONNECTING') &&
      this.state.roomId &&
      this.state.messages.length > 0
    ) {
      saveChatBackup(this.state.roomId, this.state.peerAlias, this.state.messages);
    }
  }

  async nextStranger(): Promise<void> {
    clearChatBackup();
    if (this.state.roomId) {
      this.sendSignal({ type: 'session:leave', roomId: this.state.roomId, reason: 'next' });
    }
    if (this.lastPreferences) {
      await this.startMatchmaking(this.lastPreferences);
    } else {
      this.leaveSession();
    }
  }

  blockAndLeave(): void {
    clearChatBackup();
    if (this.state.peerAnonToken) {
      this.safetyManager.blockPeerToken(this.state.peerAnonToken);
    }
    if (this.state.roomId) {
      this.sendSignal({ type: 'session:block', roomId: this.state.roomId });
    }
    this.cleanupSessionResourcesOnly();
    this.state = {
      ...this.createEmptySnapshot(),
      connectionId: this.state.connectionId,
      lifecycle: 'TERMINATED',
      endedReason: 'অপরজনকে ব্লক করা হয়েছে — তোমাদের আর কখনো ম্যাচ হবে না।',
    };
    this.emit();
  }

  leaveSession(): void {
    clearChatBackup();
    saveHasCompletedChat();
    this.personalStats = recordPersonalChat();
    const nextCompleted = Math.max(this.state.completedChatsCount, readHasCompletedChat()) + 1;
    if (this.state.roomId) {
      this.sendSignal({ type: 'session:leave', roomId: this.state.roomId, reason: 'leave' });
    }
    this.activeResumeToken = '';
    this.cleanupSessionResourcesOnly();
    this.state = {
      ...this.createEmptySnapshot(),
      lifecycle: 'TERMINATED',
      endedReason: 'আড্ডা শেষ হয়েছে। সব কথা ও কী মুছে ফেলা হয়েছে।',
      completedChatsCount: nextCompleted,
    };
    this.emit();
  }

  panicExit(): void {
    clearChatBackup();
    this.reportCallState(false);
    if (this.state.roomId) {
      this.sendSignal({ type: 'session:leave', roomId: this.state.roomId, reason: 'panic' });
    } else {
      this.sendSignal({ type: 'queue:cancel' });
    }
    this.activeResumeToken = '';
    this.safetyManager.clearAllBlocks();
    this.icebreakerPicker.reset();
    this.spamGuard.reset();
    this.cleanupSessionResourcesOnly();
    this.clientToken = generateEphemeralClientToken();
    const nextPresenceToken = this.tabPresence.rotateToken();
    this.sendSignal({ type: 'presence:register', presenceKey: nextPresenceToken });
    this.state = this.createEmptySnapshot();
    this.emit();
  }

  dispose(): void {
    this.disposed = true;
    this.clearPresenceReconnectTimer();
    this.stopPingLoop();
    if (this.wakingTimer) {
      clearTimeout(this.wakingTimer);
      this.wakingTimer = null;
    }
    if (this.spamCooldownTimer) {
      clearInterval(this.spamCooldownTimer);
      this.spamCooldownTimer = null;
    }
    if (typeof window !== 'undefined') {
      if (this.onlineHandler) window.removeEventListener('online', this.onlineHandler);
      if (this.offlineHandler) window.removeEventListener('offline', this.offlineHandler);
      this.onlineHandler = null;
      this.offlineHandler = null;
    }
    this.cleanupSessionResourcesOnly();
    this.tabPresence.dispose();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close error during teardown
      }
      this.ws = null;
    }
    this.healthTracker.setWsState('closed');
    this.healthTracker.resetMeasurements();
  }

  async submitReport(reason: string, details: string, selectedMessageIds: string[]): Promise<{ ok: boolean; reportId?: string; expiresAt?: number; error?: string }> {
    const selected = this.state.messages.filter((m) => selectedMessageIds.includes(m.id));
    const payload = this.safetyManager.buildReportPayload({
      reason,
      details,
      roomId: this.state.roomId,
      selectedMessages: selected,
    });
    const res = await fetch('/api/report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-StrangerLink-Client': '1',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || 'রিপোর্ট পাঠানো যায়নি। আবার চেষ্টা করো।' };
    }
    markReportSubmittedForNextVisit();
    return { ok: true, reportId: data.reportId, expiresAt: data.expiresAt };
  }

  private stopLocalCallTracks(): void {
    stopMediaStream(this.localStream);
    this.localStream = null;
    this.remoteStream = null;
    this.state = { ...this.state, localStream: null, remoteStream: null };
  }

  private startTimers(): void {
    this.stopTimers();
    this.expiryTimer = setInterval(() => {
      const now = Date.now();
      let changed = false;
      const surviving: EphemeralMessage[] = [];
      for (const m of this.state.messages) {
        if (m.expiresAt && now >= m.expiresAt) {
          if (m.media?.objectUrl) {
            this.urlRegistry.revoke(m.media.objectUrl);
          }
          changed = true;
          continue;
        }
        surviving.push(m);
      }
      if (changed) {
        this.state = { ...this.state, messages: surviving };
        this.emit();
      }
    }, 1000);

    this.qualityTimer = setInterval(async () => {
      if (this.state.lifecycle === 'ACTIVE') {
        const metrics = await this.webrtc.getQualityMetrics();
        this.state = { ...this.state, callQuality: metrics };
        this.emit();
      }
    }, 5000);
  }

  private stopTimers(): void {
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.expiryTimer) {
      clearInterval(this.expiryTimer);
      this.expiryTimer = null;
    }
    if (this.qualityTimer) {
      clearInterval(this.qualityTimer);
      this.qualityTimer = null;
    }
  }

  private cleanupSessionResourcesOnly(): void {
    this.stopTimers();
    this.recoveryManager.cancel();
    this.activeCallReportedRoomId = null;
    this.pendingMeta.clear();
    this.canceledTransfers.clear();
    this.transportKind = 'none';

    this.cleanupManager.executeDeterministicCleanup({
      crypto: this.cryptoCtx,
      urlRegistry: this.urlRegistry,
      chunkAssembler: this.chunkAssembler,
      spamTracker: this.spamTracker,
      localStream: this.localStream,
      remoteStream: this.remoteStream,
      closePeerConnection: () => this.webrtc.close(),
      clearVolatileState: () => {
        this.cryptoCtx = null;
        this.localStream = null;
        this.remoteStream = null;
      },
    });
  }
}
