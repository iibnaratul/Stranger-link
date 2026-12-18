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

## Quick Start

1. Install dependencies:
   ```bash
   bun install
   ```
   *(If you prefer npm, run `npm install`.)*
2. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Minimal local runs require no secrets. Configure TURN (`TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`) for strict NATs and relay-only IP privacy mode.
3. Run in development (serves app + `/ws` signaling on port `3000`):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in two separate browser profiles or incognito windows to test matching and communication.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start Express + Vite dev server + WebSocket signaling on port `3000` |
| `npm run lint` | Type-check with `tsc --noEmit` |
| `npm test` | Run unit and integration tests (`src/core/*.test.ts`, `server/*.test.ts`) |
| `npm run build` | Build frontend production bundle + PWA service worker into `dist/` |
| `npm run build:server` | Bundle backend server into `dist-server/server.mjs` |
| `npm run start` | Start production server via `tsx server.ts` |
| `npm run start:prod` | Start bundled production server via `node dist-server/server.mjs` |
| `npm run clean` | Remove `dist/` and `dist-server/` |

## Environment Variables

See [.env.example](.env.example) for full descriptions:
- `PORT` (default `3000`)
- `APP_URL` (hosted origin URL)
- `ALLOWED_ORIGINS` (comma-separated WebSocket/HTTP allowlist)
- `STUN_URLS`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`
- `GEMINI_API_KEY` (optional, server-side only for opt-in translation)
- `REPORT_RETENTION_HOURS` (default `24`)
- `REDIS_URL` (optional, reserved for future multi-instance scaling)
- `BUILD_TIMESTAMP` (optional ISO-8601 build metadata for `/api/health`)

## Screenshots

No static screenshots are committed to this repository yet. Run the app locally and capture fresh desktop (`1440×900`) and mobile (`390×844`) views for your release page if desired.

## Privacy & Honest Limitations

- Ordinary chats, media, and matchmaking preferences are never written to a database.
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
