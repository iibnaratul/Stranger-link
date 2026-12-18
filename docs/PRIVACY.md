# STRANGER//LINK — Privacy Policy & Data Handling

STRANGER//LINK is engineered around data minimization. This document states accurately what is processed temporarily, what is never stored, and what technical limits remain.

## What We Never Collect or Store

- No user accounts, emails, passwords, phone numbers, or profiles.
- No permanent friend lists or cross-session user identifiers.
- No advertising trackers, analytics SDKs, or tracking cookies.
- No permanent chat message database or centralized media library.
- No logging of message contents, media files, or live call streams.

## Temporary In-Memory Processing

| Data | Purpose | Lifetime |
|---|---|---|
| Matchmaking preferences (18+, mood, language, optional region/interests) | Pair compatible strangers | Deleted on match, cancel, or disconnect |
| Volatile `presenceKey` (random per browser session via `BroadcastChannel`) | Deduplicate multiple tabs in the live online counter | Cleared when WebSocket disconnects |
| WebSocket ping/pong timestamps | Compute live round-trip latency (median of recent samples) | Memory only; cleared on disconnect/reset |
| Encrypted WebRTC signaling frames | Negotiate peer connection & ECDH key exchange | Relayed immediately, never logged |
| Rate-limit counters (in-memory) | Prevent abuse/flooding of signaling & HTTP endpoints | Swept periodically and dropped on expiry |
| Abuse reports (only if explicitly submitted) | Moderation safety review | Isolated in-memory queue, auto-deleted after `REPORT_RETENTION_HOURS` (default 24h) |

## Peer-to-Peer vs TURN Relay Metadata

- By default, WebRTC attempts direct peer-to-peer connectivity after exchanging ICE candidates. A direct connection allows both peers' browsers to see each other's network IP address.
- When a TURN server is configured and **Relay-Only ICE** is enabled in Safety & Privacy Settings, peer traffic is routed through the TURN relay so the other peer does not see your direct IP address. The TURN server itself still observes transport IP addresses and connection timestamps.

## Optional Cloud Translation

Cloud translation is disabled by default. Even if enabled in Safety & Privacy Settings, no message leaves the browser unless you explicitly confirm consent for that specific translation request.

## Remaining Limits

- Recipients can take OS screenshots, screen recordings, or photos of their screen.
- Browser JavaScript engines manage garbage collection, so immediate physical RAM zeroing cannot be guaranteed.
- Hosting providers, ISPs, CDNs, signaling servers, and TURN relays can observe network metadata (connection timing, bandwidth, IPs).
