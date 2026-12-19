export type AgeBracket = '18-24' | '25-34' | '35-44' | '45+';

export type MoodOption =
  | 'Happy'
  | 'Sad'
  | 'Bored'
  | 'Curious'
  | 'Relaxed'
  | 'Excited'
  | 'Thoughtful'
  | 'Lonely';

export type FeelingOption =
  | 'Calm'
  | 'Restless'
  | 'Hopeful'
  | 'Overwhelmed'
  | 'Reflective'
  | 'Playful'
  | 'Grateful'
  | 'Stressed';

export type IntentionOption =
  | 'Casual conversation'
  | 'Deep conversation'
  | 'Make someone smile'
  | 'Practice a language'
  | 'Discuss ideas'
  | 'Share experiences'
  | 'Play games'
  | 'Just listen';

export type LocationMode =
  | 'anywhere'
  | 'same_country'
  | 'same_region'
  | 'manual_country';

export type LanguageOption =
  | 'English'
  | 'বাংলা'
  | 'Banglish'
  | 'Hindi'
  | 'Arabic'
  | 'Any language';

export type MatchingMode =
  | 'mood_compatible'
  | 'same_interest'
  | 'random_global'
  | 'language_practice'
  | 'deep_talk'
  | 'casual'
  | 'game_mode';

export interface UserPreferences {
  ageBracket: AgeBracket;
  ageConfirmed18Plus: boolean;
  mood: MoodOption;
  feeling: FeelingOption;
  intention: IntentionOption;
  locationMode: LocationMode;
  countryCode: string;
  region: string;
  language: LanguageOption;
  interests: string[];
  matchingMode: MatchingMode;
}

export type SessionLifecycleState =
  | 'IDLE'
  | 'WAITING'
  | 'MATCH_FOUND'
  | 'NEGOTIATING'
  | 'ENCRYPTION_READY'
  | 'ACTIVE'
  | 'RECONNECTING'
  | 'TERMINATED'
  | 'ERROR';

export type ExpirationPreset = 'view_once' | '10s' | '30s' | '1m' | '5m';

export interface PeerPublicSummary {
  ageBracket: AgeBracket;
  mood: MoodOption;
  feeling: FeelingOption;
  intention: IntentionOption;
  language: LanguageOption;
  interests: string[];
  regionLabel: string;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type TransportKind = 'webrtc_p2p' | 'webrtc_relay' | 'ws_e2ee_fallback' | 'none';

export interface PrivacyIndicatorsState {
  e2eeVerified: boolean;
  sasConfirmed: boolean;
  transportKind: TransportKind;
  relayOnlyEnabled: boolean;
  ephemeralMemoryOnly: boolean;
  expiringModeActive: boolean;
  cameraActive: boolean;
  microphoneActive: boolean;
}

export interface ChatReaction {
  emoji: string;
  from: 'self' | 'peer';
}

export interface EphemeralMessage {
  id: string;
  sender: 'self' | 'peer' | 'system';
  kind: 'text' | 'photo' | 'video' | 'voice' | 'game_event';
  text?: string;
  replyToId?: string;
  replyPreview?: string;
  createdAt: number;
  expiration: ExpirationPreset;
  expiresAt?: number;
  viewedAt?: number;
  deliveryState: 'sending' | 'sent' | 'delivered' | 'read';
  reactions: ChatReaction[];
  moderationFlag?: ModerationResult;
  media?: EphemeralMediaPayload;
}

export interface EphemeralMediaPayload {
  id: string;
  mediaType: 'photo' | 'video' | 'voice';
  mimeType: string;
  sizeBytes: number;
  objectUrl?: string;
  durationSec?: number;
  blurBeforeOpen: boolean;
  opened: boolean;
  expired: boolean;
  expiration: 'view_once' | '10s' | '30s';
  expiresAt?: number;
  transferProgress: number; // 0..1
}

export interface ModerationResult {
  flagged: boolean;
  severity: 'none' | 'advisory' | 'warning' | 'critical';
  categories: string[];
  matches: string[];
  recommendation: string;
}

export type GameId =
  | 'would_you_rather'
  | 'truth_or_dare'
  | 'twenty_questions'
  | 'word_association'
  | 'guess_drawing'
  | 'two_truths_lie'
  | 'collaborative_story';

export interface GameSyncPayload {
  gameId: GameId;
  action: string;
  data: Record<string, unknown>;
  senderTurnId: string;
  ts: number;
}

export interface SafetySettings {
  relayOnlyIce: boolean;
  lowBandwidthMode: boolean;
  blurIncomingMedia: boolean;
  defaultExpiration: ExpirationPreset;
  privateModeNoCache: boolean;
  moderationLevel: 'standard' | 'strict';
  allowCloudTranslation: boolean;
}

export interface GlobalPresenceStats {
  online: number;
  waiting: number;
  activeConversations: number;
  activeCalls: number;
  updatedAt: number;
}

export type RefSource = 'group' | 'fb' | 'wa';

export interface SameSkyPayload {
  cityId: string;
  cityBn: string;
  cityInBn: string;
  cityEn: string;
  labelBn: string;
  labelEn: string;
  emoji: string;
  shared: boolean;
}

export interface WaitDurationBuckets {
  lt5s: number;
  '5to15s': number;
  '15to60s': number;
  gt60s: number;
}

export interface ChatDurationBuckets {
  lt1m: number;
  '1to5m': number;
  '5to15m': number;
  gt15m: number;
}

export interface RefCounters {
  group: number;
  fb: number;
  wa: number;
  other: number;
}

export interface AggregateCounters {
  totalVisits: number;
  totalMatches: number;
  totalMessages: number;
  peakOnline: number;
  uptimeSec: number;
}

export type ClientSignalMessage =
  | {
      type: 'presence:register';
      presenceKey: string;
      ref?: RefSource | null;
      authorKey?: string;
      alias?: string;
      mood?: string;
      allowDirectChat?: boolean;
    }
  | {
      type: 'identity:update';
      authorKey?: string;
      alias: string;
      mood: string;
      allowDirectChat: boolean;
    }
  | {
      type: 'chat_handoff:request';
      targetAuthorRef: string;
      preferences: UserPreferences;
      clientToken: string;
    }
  | {
      type: 'chat_handoff:respond';
      handoffId: string;
      accept: boolean;
      preferences?: UserPreferences;
      clientToken?: string;
    }
  | {
      type: 'session:call_state';
      roomId: string;
      active: boolean;
    }
  | {
      type: 'queue:join';
      clientToken: string;
      preferences: UserPreferences;
      blockedTokens: string[];
    }
  | { type: 'queue:cancel' }
  | { type: 'queue:mode'; matchingMode: MatchingMode }
  | { type: 'session:resume'; roomId: string; resumeToken: string }
  | { type: 'session:rematch_request'; rematchId: string; rematchToken: string }
  | { type: 'session:counter_msg'; roomId: string }
  | { type: 'signal:ecdh'; roomId: string; publicKeyJwk: JsonWebKey }
  | { type: 'signal:offer'; roomId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'signal:answer'; roomId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'signal:ice'; roomId: string; candidate: RTCIceCandidateInit }
  | {
      type: 'signal:relay_envelope';
      roomId: string;
      iv: string;
      ciphertext: string;
      channel: 'text' | 'media' | 'game';
      seq: number;
    }
  | { type: 'session:leave'; roomId: string; reason: 'next' | 'leave' | 'panic' | 'block' }
  | { type: 'session:block'; roomId: string }
  | { type: 'ping'; ts: number };

export type ServerSignalMessage =
  | {
      type: 'hello';
      connectionId: string;
      iceServers: IceServerConfig[];
      serverTime: number;
      stats: GlobalPresenceStats;
    }
  | {
      type: 'presence:stats';
      stats: GlobalPresenceStats;
    }
  | {
      type: 'queue:status';
      position: number;
      queueSize: number;
      waitMs: number;
      relaxationStage: 0 | 1 | 2 | 3;
      note: string;
    }
  | {
      type: 'match:found';
      roomId: string;
      role: 'initiator' | 'responder';
      peerSummary: PeerPublicSummary;
      peerAlias?: string;
      peerMood?: string;
      compatibilityScore: number;
      compatibilityReasons: string[];
      peerAnonToken: string;
      resumeToken?: string;
    }
  | {
      type: 'chat_handoff:incoming';
      handoffId: string;
      fromAlias: string;
      fromMood: string;
      expiresAt: number;
    }
  | {
      type: 'chat_handoff:status';
      handoffId: string;
      status: 'sent' | 'declined' | 'offline' | 'expired';
    }
  | { type: 'session:peer_reconnecting'; roomId: string; graceSec: number }
  | { type: 'session:peer_resumed'; roomId: string }
  | { type: 'session:resumed'; roomId: string }
  | { type: 'session:rematch_status'; rematchId: string; status: 'waiting' | 'peer_requested' | 'expired' }
  | { type: 'session:server_restarting'; graceSec: number; messageBn: string; messageEn: string }
  | { type: 'signal:ecdh'; roomId: string; publicKeyJwk: JsonWebKey }
  | { type: 'signal:offer'; roomId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'signal:answer'; roomId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'signal:ice'; roomId: string; candidate: RTCIceCandidateInit }
  | {
      type: 'signal:relay_envelope';
      roomId: string;
      iv: string;
      ciphertext: string;
      channel: 'text' | 'media' | 'game';
      seq: number;
    }
  | {
      type: 'session:ended';
      roomId: string;
      reason: 'peer_left' | 'peer_disconnected' | 'panic' | 'blocked' | 'timeout';
      rematchId?: string;
      rematchToken?: string;
      rematchExpiresAt?: number;
    }
  | { type: 'error'; code: string; message: string; cooldownSec?: number }
  | { type: 'pong'; ts: number };
