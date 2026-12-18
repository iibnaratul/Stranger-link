# STRANGER//LINK — System Architecture & Privacy Engineering

## 1. Core Module Architecture

1. **UI Layer** (`src/components/*`): Accessible React presentation layer with lazy-loaded modals and panels (`TopBar`, `LandingWorkspace`, `MatchmakingScreen`, `ChatWorkspace`, `MediaComposerModal`, `CallOverlay`, `GamesPanel`, `SafetyModals`, `LiveOnlineCounter`, `NetworkHealthIndicator`, `PWAInstallButton`).
2. **Preference Engine** (`src/core/preferences.ts`): Temporary 18+ age verification, mood/feeling/intention/location/language/interest state with zero browser persistence.
3. **Matchmaking Engine** (`server/matchmaking.ts`): Weighted compatibility scoring (`age 25 + language 25 + mood 18 + intention 16 + location 8 + interests 8`), gradual 3-stage wait relaxation, atomic pairing, bounded stale block-token pruning, and session-context blocklists.
4. **Presence & Tab Deduplication** (`server/presence.ts`, `src/core/tabPresence.ts`): Volatile in-memory global presence counter with lexicographic `BroadcastChannel` key convergence so multiple tabs in one browser session count as a single online user. Queue entries never inflate online counts.
5. **Network Health Diagnostics** (`src/core/networkHealth.ts`, `src/components/NetworkHealthIndicator.tsx`): Real WebSocket ping/pong RTT tracker with bounded pending map, stale ping expiry, rolling median smoothing, configurable thresholds (`<80 Excellent`, `80–150 Good`, `151–300 Fair`, `>300 Poor`, `N/A`), and 6 UI states (`CONNECTED`, `CONNECTING`, `RECONNECTING`, `UNSTABLE`, `DISCONNECTED`, `UNKNOWN`).
6. **Session Manager** (`src/core/session.ts`): Deterministic state machine (`IDLE -> WAITING -> MATCH_FOUND -> NEGOTIATING -> ENCRYPTION_READY -> ACTIVE -> RECONNECTING -> TERMINATED`) with single-loop jittered exponential backoff recovery and `online`/`offline` listeners.
7. **Signaling Server** (`server/signaling.ts`, `server.ts`): Native WebSocket (`/ws`) relay for matchmaking, presence heartbeats, ping/pong RTT acknowledgements, ECDH public keys, SDP offers/answers, ICE candidates, and strict replay-checked relay envelopes. Zero chat/media persistence.
8. **Cryptographic Engine** (`src/core/crypto.ts`): Browser Web Crypto ECDH P-256 + HKDF-SHA256 + AES-256-GCM with per-channel key separation (`text`, `media`, `game`), key rotation, strict envelope/IV/epoch validation before decryption, and 24-digit SAS verification.
9. **WebRTC Transport Layer** (`src/core/webrtc.ts`): `RTCPeerConnection` + `RTCDataChannel` (`chat-e2ee`) with backpressure, relay-only ICE toggle, DTLS-SRTP media tracks, and `getStats()` link quality inspection.
10. **Ephemeral Media Engine** (`src/core/media.ts`): Magic-byte validation, canvas adaptive compression, MediaRecorder MIME detection, 16 KB chunked transfer, and object URL revocation registry.
11. **Conversation Controls** (`src/core/conversationControls.ts`): Pre-send personal info warnings (email, phone, URL), session elapsed timer formatting, reminder intervals, and Web Audio mute/unmute chime.
12. **Live Moderation & Safety** (`src/core/moderation.ts`, `src/core/safety.ts`): Client-side Bangla, Banglish, and English threat/abuse/link/phone/spam detection, ephemeral block tokens, and explicit-consent abuse report assembly.
13. **Network Recovery Manager** (`src/core/recovery.ts`): 2G/3G/4G profile detection (`navigator.connection`) and exponential backoff signaling recovery with jitter and attempt tracking.
14. **Privacy Cleanup Manager** (`src/core/cleanup.ts`): Deterministic teardown of `MediaStreamTrack`s, `RTCPeerConnection`, object URLs, byte buffers, timers, and cryptographic keys.

## 2. Data-Flow Diagram

```
[Browser A]                               [Signaling Server :3000]                               [Browser B]
     |                                                |                                               |
     |--- WS /ws presence:register (volatile key) --->|                                               |
     |--- WS /ws ping (id) -------------------------->|<-- pong (id, serverTime) ---------------------|
     |<-- stats:update (online, waiting, active, calls) --------------------------------------------->|
     |--- WS /ws queue:join (volatile prefs) -------->|                                               |
     |                                                |<-- WS /ws queue:join (volatile prefs) --------|
     |                                        [Weighted Matchmaker]                                   |
     |<-- match:found (roomId, role: initiator) ------|------ match:found (roomId, role: responder)-->|
     |=== signal:ecdh (Ephemeral ECDH P-256 PubKey) =================================================>|
     |<== signal:ecdh (Ephemeral ECDH P-256 PubKey) ==================================================|
     |   [HKDF-SHA256 -> textKey, mediaKey, gameKey, SAS]                                             |
     |=== signal:offer / answer / ice (SDP + ICE) ===================================================>|
     |<================== Direct WebRTC P2P / TURN Relay (DTLS-SRTP + RTCDataChannel) ===============>|
     |                    (AES-256-GCM Encrypted Text, Media Chunks, Game Events)                     |
```

## 3. Operational Endpoints

- `GET /api/health`: Privacy-preserving operational status (`status`, `version`, `buildTimestamp`, `uptimeSec`, `services: { websocket, matchmaking, turn, redis }`, and aggregate counts). Never exposes IPs, tokens, or message data.
- `GET /api/stats`: Real-time aggregate global counts (`online`, `waiting`, `activeConversations`, `activeCalls`, `updatedAt`). `Cache-Control: no-store`.
- `GET /api/ice-config`: Returns configured STUN/TURN ICE server entries (without logging client IPs).
- `POST /api/translate`: Optional opt-in cloud translation endpoint using `@google/genai` with explicit consent check and `targetLang` allowlist.
- `POST /api/reports`: Explicit-consent abuse report submission into isolated TTL-swept in-memory queue.

## 4. Browser Compatibility Matrix

| Browser / Platform | WebRTC DataChannel | Web Crypto ECDH/AES-GCM | MediaRecorder Voice/Video | Camera Flip (`facingMode`) | Picture-in-Picture |
|---|---|---|---|---|---|
| Desktop Chrome / Edge | Full | Full | `audio/webm`, `video/webm` | N/A (single webcam) | Full |
| Desktop Firefox | Full | Full | `audio/ogg`, `video/webm` | N/A | Partial |
| Desktop Safari | Full | Full | `audio/mp4`, `video/mp4` | N/A | Full |
| Android Chrome | Full | Full | `audio/webm`, `video/webm` | Full | Full |
| Android Firefox | Full | Full | `audio/ogg` / fallback | Full | Limited |
| iOS Safari (15+) | Full | Full | `audio/mp4` | Full | Full |
