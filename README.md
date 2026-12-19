# STRANGER//LINK

Privacy-first, ephemeral, browser-based anonymous stranger communication platform. No registration, no accounts, no friend lists, and no permanent message database.

## Key Features

- **Anonymous Matchmaking**: 18+ confirmation, mood, feeling, conversation intention, optional region, language (English, Bangla, Banglish), and interests with weighted compatibility scoring and gradual wait relaxation.
- **Live Global Statistics**: Real-time server-side aggregate counts for online browsers (tab-deduplicated per session), users waiting for a match, active conversations, and live voice/video calls. Never fabricated.
- **Live Network Health Diagnostics**: Real WebSocket ping/pong round-trip latency with rolling median smoothing, 6 connection states (`CONNECTED`, `CONNECTING`, `RECONNECTING`, `UNSTABLE`, `DISCONNECTED`, `UNKNOWN`), offline detection, and jittered exponential backoff reconnection.
- **Encrypted Ephemeral Messaging**: Browser-side ECDH (P-256) + HKDF-SHA256 + AES-256-GCM encryption across separated channels (`text`, `media`, `game`) with 24-digit Safety Number / QR verification and automatic/manual key rotation.
- **Ephemeral Media & Calls**: Photos, short videos, voice notes, view-once/expiring messages, WebRTC voice and video calls (DTLS-SRTP), optional relay-only ICE mode when TURN is configured, and call network degradation warnings.
- **Conversation Controls**: Session elapsed timer with adjustable reminders, optional mute/unmute chime, compact/full chat toggle, Next Stranger / End Conversation confirmations, instant **Panic Exit** teardown, and pre-send personal information warnings.
- **Interactive Mini-Games & Icebreakers**: Synchronized conversation mini-games plus Bangla, English, and random icebreaker prompts.
- **Moderation & Safety**: Client-side Bangla, Banglish, and English abuse/link/phone detection, explicit-consent reporting with automatic TTL expiration (`REPORT_RETENTION_HOURS`), and ephemeral blocking.
- **PWA Support**: Installable Progressive Web App with `public/offline.html` fallback and strict `NetworkOnly` handling for `/api/*`.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Framer Motion, Lucide Icons, `vite-plugin-pwa`
- **Backend**: Node.js, Express 4, native WebSocket (`ws`), `esbuild` production server bundle
- **Cryptography & Real-Time**: Web Crypto API (ECDH P-256, HKDF-SHA256, AES-256-GCM), WebRTC (`RTCPeerConnection` + `RTCDataChannel`)
- **Optional Translation**: `@google/genai` (disabled unless user explicitly opts in per translation and `GEMINI_API_KEY` is configured server-side)

## Quick Start (Bun Only)

> **Important:** This repository uses **Bun** exclusively (`npm install` fails on peer dependencies).

1. Install dependencies:
   ```bash
   bun install --frozen-lockfile
   ```
2. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Minimal local runs require no secrets. Configure TURN (`TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`) for strict NATs and relay-only IP privacy mode.
3. Run in development (serves app + `/ws` signaling on port `3000`):
   ```bash
   bun run dev
   ```
4. Open `http://localhost:3000` in two separate browser profiles or incognito windows to test matching and communication.

## Scripts (Bun)

| Command | Purpose |
|---|---|
| `bun run dev` | Start Express + Vite dev server + WebSocket signaling on port `3000` |
| `bun run lint` | Type-check with `tsc --noEmit` |
| `bun run test` | Run unit and integration tests (`src/core/*.test.ts`, `server/*.test.ts`) |
| `bun run build` | Build frontend production bundle + PWA service worker into `dist/` |
| `bun run build:server` | Bundle backend server into `dist-server/server.mjs` |
| `bun run start:prod` | Start bundled production server via `node dist-server/server.mjs` |
| `bun run clean` | Remove `dist/` and `dist-server/` |

## Operations Runbook (Render Free + Cloudflare Free)

### Environment Variables
See [.env.example](.env.example):
- `PORT` (default `3000`, runtime)
- `APP_URL` (hosted HTTPS origin, runtime)
- `ALLOWED_ORIGINS` (comma-separated allowed origins including Render URL & Cloudflare custom domain, runtime)
- `TRUST_PROXY_HOPS` (`1` for Render alone, `2` behind Cloudflare, runtime)
- `CF_PROXY_ENABLED` (`true` when proxied through Cloudflare, runtime)
- `STUN_URLS`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` (optional TURN secrets, runtime)
- `GEMINI_API_KEY` (optional, server-side only for opt-in translation, runtime secret)
- `ADMIN_TOKEN` (**required in production**, minimum 32 high-entropy characters, server-side secret; gates `/api/admin/*` via 15-min IP-bound `HttpOnly; SameSite=Strict` cookie or constant-time Bearer token. Boot fails loudly if missing or weak in production)
- `REPORT_RETENTION_HOURS` (default `24`, runtime)
- `REDIS_URL` (optional, unused in single-instance mode)
- `BUILD_TIMESTAMP` (optional ISO-8601 build metadata for `/api/health`)

### Deploy (Bun)
1. Push to GitHub `main`.
2. Render Build Command: `bun install --frozen-lockfile && bun run build && bun run build:server`.
3. Render Start Command: `bun run start:prod`.
4. Health Check Path: `/api/health` (exposes aggregate-only `online`, `waiting`, `activeConversations`, `matchWaitBuckets`, `chatDurationBuckets`, `skipRate`, `refCounters`, `lastRestartAt`, `addaActive`, `postsToday`, `reportsToday`, `hidesToday`, `feedVisitorsToday`, `authFailures`, `honeypotHits`, `throttledSessions`, and `blockedPayloads` — zero user IDs, IPs, version banners, or content).
5. On `SIGTERM`/`SIGINT`, connected WebSocket clients receive a graceful `session:server_restarting` banner before shutdown.
6. **Storage Honesty (`FeedStore`)**: The `ছায়া` feed runs behind the `FeedStore` interface (`server/feedStore.ts`), backed by `InMemoryFeedStore` today (resets on Render restart/sleep, 24h auto-TTL). Swap in a Neon Postgres or Cloudflare D1 implementation later without changing routes or UI.

### Cloudflare Proxy Settings
- SSL/TLS mode: **Full (strict)**.
- WebSockets: **Enabled** (required for `/ws`).
- Caching rules: **Bypass cache** for `/api/*`, `/ws`, `/sw.js`, `/manifest.webmanifest`, and HTML shell (`index.html`). Immutable Vite assets (`/assets/*`) are cached automatically.

### DURGO Incident Runbook
- **Admin Token Rotation**: Generate a new high-entropy secret (`openssl rand -base64 36`), update `ADMIN_TOKEN` in Render → Environment, and redeploy. Rotating restarts the process, immediately invalidating all in-memory 15-minute admin session cookies and canary tokens.
- **If `ADMIN_TOKEN` Leaks**: Rotate `ADMIN_TOKEN` immediately in Render, trigger **Manual Deploy → Clear build cache & deploy** to terminate existing sessions and flush memory, then review `/api/health` aggregate counters (`authFailures`, `honeypotHits`, `canaryTriggers`). No user chat history or raw IPs exist on the server to exfiltrate.
- **Clearing Lockouts**: Failed admin auth triggers 5-strike → 15-min lockout (60 min for canary hits) strictly in ephemeral memory keyed by rotating salted IP hash. Lockouts auto-expire after the window, or clear immediately on a clean service restart.
- **Deploy Rollback**: In Render dashboard, open **Events** → select last known healthy deploy → **Rollback to this deploy**, then verify `GET /api/health` returns `{ "ok": true, "status": "healthy" }`.
- **Dependency Update Policy**: Lockfile (`bun.lock`) is pinned with `--frozen-lockfile` in CI and Render. Run `bun audit` weekly (automated in `.github/workflows/security.yml`), review runtime advisories immediately, and apply upgrades in isolated PRs after `bun run lint && bun run test && bun run build && bun run build:server`.
- **E2EE Forward Secrecy Verification**: Chat/media/game session keys are derived exclusively in the browser via ephemeral ECDH P-256 + HKDF-SHA256 + AES-256-GCM with fresh random 96-bit IVs and epoch rotation. Private keys never leave client RAM, and the signaling server sees only encrypted envelopes and public JWKs.
- Note: in-memory aggregate counters and `ছায়া` posts reset on every restart (`countersResetOnRestart: true`); device-local stats, drafts, and daily alias stay in users' `localStorage`.

### Future Sponsor Slot (Documentation Only)
No ad scripts, third-party pixels, or tracking code exist anywhere in this codebase. If a privacy-safe static sponsor card is ever introduced in the future, it should be rendered strictly below the fold on the landing screen or post-chat screen as a self-hosted static link (no third-party JS, no cookies, no user profiling, and never inside active chats or safety modals).

## Screenshots

No static screenshots are committed to this repository yet. Run the app locally and capture fresh desktop (`1440×900`) and mobile (`390×844`) views for your release page if desired.

## Privacy & Honest Limitations

- Ordinary chats, media, and matchmaking preferences are never written to a database.
- Same Sky (`একই আকাশ`) is strictly opt-in and city-level only; fixed city-center coordinates are queried server-side with a 10-minute cache so peer IPs are never sent to weather providers.
- Browser WebRTC P2P calls expose peer IP addresses unless Relay-Only ICE mode is enabled with a configured TURN server.
- No web app can prevent OS screenshots, screen recordings, or external cameras.
- JavaScript garbage collection cannot guarantee immediate physical RAM erasure of decoded strings or frames.
- ISPs, CDNs, signaling servers, and TURN relays can still observe connection timestamps and IP metadata.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security Specification](docs/SECURITY.md)
- [Privacy Policy & Data Flow](docs/PRIVACY.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Testing Guide](docs/TESTING.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)

## License

MIT — see [LICENSE](LICENSE).
