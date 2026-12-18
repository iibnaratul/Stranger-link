# Changelog

All notable changes to STRANGER//LINK are documented in this file. This project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-18

### Added
- **Live Network Health Indicator**: Real WebSocket ping/pong round-trip latency measurement via server acknowledgements, rolling median smoothing, 6 distinct UI states (`CONNECTED`, `CONNECTING`, `RECONNECTING`, `UNSTABLE`, `DISCONNECTED`, `UNKNOWN`), configurable latency quality thresholds (`Excellent <80 ms`, `Good 80–150 ms`, `Fair 151–300 ms`, `Poor >300 ms`, `N/A`), offline detection, single-loop jittered exponential backoff reconnect, and expandable diagnostics drawer.
- **Global Live Statistics Refinement**: Real-time server-side aggregate counts clearly separating online users (deduplicated per browser session via volatile `BroadcastChannel` presence key), users waiting for a match, active conversations, and live voice/video calls, with an honest temporary-presence disclosure.
- **Conversation Controls & Safety UX**: Adjustable session timer reminders, optional Web Audio mute/unmute notification chime, compact/full chat layout toggle, accidental-click confirmations for Next Stranger and End Conversation (Panic Exit remains instant), call network degradation warning banner, pre-send personal info warning (email, phone, URL), and concise Privacy Dashboard summary inside Safety & Privacy Settings.
- **Expanded Icebreakers**: Additional Bangla icebreakers and random conversation topics inside the synchronized Games & Prompts panel.
- **PWA Offline Readiness**: Added `public/offline.html` fallback, explicit Workbox `cleanupOutdatedCaches`, and `NetworkOnly` runtime caching rules for `/api/*` endpoints so private signaling/API traffic is never cached.
- **Production Operations**: Added `build:server` esbuild bundle (`dist-server/server.mjs`), `start:prod` script, upgraded privacy-preserving `/api/health` endpoint, startup environment validation warnings, and graceful `SIGTERM`/`SIGINT` shutdown.
- **Repository & CI Templates**: Added `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, extended documentation in `docs/`, and GitHub Actions workflows (`.github/workflows/{ci,security,release,deploy}.yml`).

### Security
- Hardened Express HTTP security headers including environment-aware `Content-Security-Policy` (no `'unsafe-eval'` in production), conditional HSTS over HTTPS in production, and `Permissions-Policy`.
- Hardened WebSocket signaling validation for `clientToken`, `blockedTokens`, ECDH P-256 JWK shape, relay envelope channel/IV/ciphertext bounds, and positive-integer replay sequence numbers.
- Added bounded pruning for server rate-limit entries and stale matchmaking block tokens to prevent unbounded memory growth.
- Added explicit allowlist validation for `targetLang` on `/api/translate`.
- Added strict envelope shape, epoch, IV length (12 bytes), and GCM tag length (>=16 bytes) checks in client-side `decryptBytes`.
