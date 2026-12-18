# STRANGER//LINK — Zero-Budget Deployment Guide (Render Free + Cloudflare Free)

This guide covers a **single-instance, zero-database, zero-budget** production deployment using:
- **Backend & Frontend Origin**: Render Free Web Service (`1` instance, serves both the built React/PWA `dist/` bundle and the `/ws` WebSocket signaling server from the same origin).
- **Edge Proxy / DNS / DDoS**: Cloudflare Free plan (optional when using a custom domain; **cannot** proxy a bare `*.onrender.com` subdomain directly unless you own a custom domain on Cloudflare).
- **Redis**: Disabled (single-instance volatile memory).
- **Permanent User Storage**: None.
- **GitHub Credentials Storage**: Store Render, Cloudflare, and optional runtime credentials in GitHub Actions Secrets & Variables — see [GITHUB_SECRETS.md](GITHUB_SECRETS.md).

---

## 1. Environment Variable Classification

All variables are server-side only (no `VITE_*` prefix), so secrets are never embedded in the frontend bundle.

| Variable | Classification | Required? | Render / Cloudflare Value |
|---|---|---|---|
| `NODE_ENV` | Runtime | Yes (prod) | `production` |
| `PORT` | Runtime | Auto-set by Render | Leave unset on Render (local default `3000`); server binds `0.0.0.0` |
| `APP_URL` | Runtime | Recommended | Render URL (`https://<svc>.onrender.com`) or custom domain (`https://chat.yourdomain.com`) |
| `ALLOWED_ORIGINS` | Runtime | Recommended | Comma-separated exact origins (e.g. `https://chat.yourdomain.com,https://<svc>.onrender.com`) |
| `TRUST_PROXY_HOPS` | Runtime | Optional (default `1`) | `1` for Render only; `2` behind Cloudflare Free → Render |
| `CF_PROXY_ENABLED` | Runtime | Optional (default `false`) | `false` for Render only; `true` only when proxied through Cloudflare |
| `STUN_URLS` | Runtime | Optional | `stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302` |
| `TURN_URL` | Runtime | Optional | Leave empty for STUN-only (zero-budget). Format if added: `turns:host:port` |
| `TURN_USERNAME` | Runtime **Secret** | Only if `TURN_URL` set | Set in Render Dashboard only |
| `TURN_CREDENTIAL` | Runtime **Secret** | Only if `TURN_URL` set | Set in Render Dashboard only |
| `GEMINI_API_KEY` | Runtime **Secret** | Optional | Leave empty to keep translation strictly on-device |
| `REPORT_RETENTION_HOURS` | Runtime | Optional (default `24`) | Integer/number `1–168` |
| `REDIS_URL` | Runtime (unused) | Optional | Leave empty (single-instance volatile memory) |
| `BUILD_TIMESTAMP` | Build/Runtime | Optional | Optional ISO-8601 string exposed by `/api/health` |
| `DISABLE_HMR` | Dev/Build-time | Dev only | Do not set on Render production |

Startup validation (`server/env.ts`) aborts startup with exit code `1` on invalid `PORT`, `APP_URL`, `ALLOWED_ORIGINS`, `STUN_URLS`, `TURN_URL`, `REPORT_RETENTION_HOURS`, or `TRUST_PROXY_HOPS`, and never prints secret values.

---

## 2. Production Build & Start Commands (Render Free)

Repository scripts (`package.json`):
- **Build Command**:
  - With Bun (matches `bun.lock`): `bun install --frozen-lockfile && npm run build && npm run build:server`
  - With npm: `npm install && npm run build && npm run build:server`
- **Start Command**: `npm run start:prod` (runs `NODE_ENV=production node dist-server/server.mjs`)
- **Health Check Path**: `/api/health`
- **Plan / Instances**: `Free`, `1` instance (never scale horizontally without implementing a shared Redis/pubsub adapter)

Verify locally before deploying:
```bash
npm run lint
npm test
npm run build
npm run build:server
NODE_ENV=production PORT=3000 node dist-server/server.mjs
```
Then open `http://127.0.0.1:3000/api/health` and confirm `"ok": true`, `"mode": "single-instance-ephemeral"`, `"turn": "unconfigured"` (if empty), and `"redis": "disabled_single_instance"`.

---

## 3. Path A — Free Render HTTPS Subdomain Only (No Custom Domain)

Use this path if you do **not** own a custom domain yet:
1. Create a Web Service on Render connected to your GitHub repo (or import `render.yaml`).
2. Select **Free** plan, **Node** runtime, `numInstances: 1`.
3. Set environment variables:
   - `NODE_ENV=production`
   - `APP_URL=https://<your-service>.onrender.com`
   - `ALLOWED_ORIGINS=https://<your-service>.onrender.com`
   - `TRUST_PROXY_HOPS=1`
   - `CF_PROXY_ENABLED=false`
   - `STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302`
4. Render automatically provisions HTTPS (`https://`) and WSS (`wss://`) certificates on `*.onrender.com`.
5. Note: Cloudflare Free DNS/CDN **cannot** front a bare `*.onrender.com` subdomain without a custom domain you control.

---

## 4. Path B — Custom Domain Proxied Through Cloudflare Free

Use this path once you add a domain you control to Cloudflare Free:

### 4.1 DNS Records (Cloudflare)
- For a subdomain (recommended, e.g., `chat.yourdomain.com`):
  - **Type**: `CNAME`
  - **Name**: `chat`
  - **Target**: `<your-service>.onrender.com`
  - **Proxy status**: **Proxied (orange cloud)**
- For an apex/root domain (`yourdomain.com`), Cloudflare supports CNAME flattening:
  - **Type**: `CNAME`
  - **Name**: `@`
  - **Target**: `<your-service>.onrender.com`
  - **Proxy status**: **Proxied (orange cloud)**
- Also add `chat.yourdomain.com` under **Render Dashboard → Settings → Custom Domains** so Render issues a valid origin TLS certificate for it.

### 4.2 SSL/TLS Mode
- Set Cloudflare **SSL/TLS → Overview** to **`Full (Strict)`**.
- Render issues trusted TLS certificates for both `*.onrender.com` and verified custom domains, so `Full (Strict)` validates end-to-end encryption properly.
- **Never use `Flexible`** (breaks HTTPS origin checks, causes redirect loops, and sends traffic unencrypted between Cloudflare and Render).
- Enable **Always Use HTTPS** in Edge Certificates.

### 4.3 Cache Rules (Cloudflare Free — up to 10 Cache Rules)
Create rules in order:
1. **Bypass dynamic API & WebSocket signaling** (highest priority):
   - Match: `(http.request.uri.path starts_with "/api/") or (http.request.uri.path eq "/ws")`
   - Action: **Bypass cache**
2. **Bypass HTML shell, Service Worker & Manifest**:
   - Match: `(http.request.uri.path eq "/") or (ends_with(http.request.uri.path, ".html")) or (http.request.uri.path eq "/sw.js") or (http.request.uri.path eq "/registerSW.js") or (http.request.uri.path eq "/manifest.webmanifest")`
   - Action: **Bypass cache** (matches origin `Cache-Control: no-store`)
3. **Cache immutable hashed frontend assets**:
   - Match: `(http.request.uri.path starts_with "/assets/")`
   - Action: **Eligible for cache** → Respect origin (`public, max-age=31536000, immutable`).
4. **Static PWA icons** (`/pwa-*.png`, `/icon.svg`, `/apple-touch-icon.png`): Respect origin (`public, max-age=86400`).

### 4.4 WebSockets
- In **Cloudflare → Network**, confirm **WebSockets** is **ON** (enabled by default on Free).
- Confirm `wss://chat.yourdomain.com/ws` connects cleanly (Network Health indicator should show `CONNECTED` with real `ms` latency, not `DISCONNECTED`).

### 4.5 WAF & Rate Limiting (Cloudflare Free Limits)
Cloudflare Free includes:
- **1 custom Rate Limiting rule** (IP-based, 10s sampling period, block/managed challenge action).
  - Recommended single rule: match `(http.request.uri.path eq "/ws") or (http.request.uri.path eq "/api/report") or (http.request.uri.path eq "/api/translate")`, limit to e.g. `20` requests per `10 seconds` per IP, action **Block** (or Managed Challenge).
- **5 custom WAF rules**: use one rule to block non-browser empty-Origin abuse on `/api/report` or `/api/translate` POST requests, or restrict unexpected HTTP methods on `/ws`.
- Note: **Cloudflare Free does NOT offer per-session WebSocket frame rate limiting**; in-app frame rate limiting (`80 msgs / 10s` per socket, `120 upgrades / 60s` per hashed IP) remains handled by `server/signaling.ts`.

### 4.6 Security Headers Preservation
- Do **not** overwrite or duplicate `Content-Security-Policy`, `Strict-Transport-Security`, or `Permissions-Policy` using Cloudflare Transform Rules or HSTS settings that conflict with the origin.
- Disable **Rocket Loader** and **Email Obfuscation** in Cloudflare (Rocket Loader can interfere with ES modules and strict CSP).
- Set Render environment variables for Path B:
  - `APP_URL=https://chat.yourdomain.com`
  - `ALLOWED_ORIGINS=https://chat.yourdomain.com,https://<your-service>.onrender.com`
  - `TRUST_PROXY_HOPS=2`
  - `CF_PROXY_ENABLED=true`

### 4.7 Real Client IP & Privacy
- `server/env.ts` extracts client IPs **right-to-left** using `TRUST_PROXY_HOPS` (`1` on Render alone, `2` behind Cloudflare → Render) and only accepts `CF-Connecting-IP` when `CF_PROXY_ENABLED=true` and `net.isIP()` validates the address. Leftmost client-spoofable `X-Forwarded-For` values are never trusted.
- Raw IPs are immediately HMAC-SHA256 hashed with a volatile per-process random salt solely for ephemeral rate-limiting buckets and abuse-report rate limiting. Zero raw IPs are stored or logged.

---

## 5. STUN-Only Operation & Missing External Services

- **Missing external TURN server** (zero-budget): `TURN_URL` is intentionally blank.
  - WebRTC uses free public STUN (`stun.l.google.com:19302`) for direct P2P setup.
  - When a user enables **Relay-Only ICE** without a configured TURN server, the client **honestly keeps relay-only disabled** (`webrtc_p2p` or `ws_e2ee_fallback`) and never falsely claims TURN relay IP protection is active.
  - Restrictive symmetric/mobile carrier NATs may fail direct voice/video calls; text/media envelopes fall back cleanly to E2EE WebSocket relay.
- **Missing Redis**: Disabled (`disabled_single_instance`). All matchmaking, presence, rooms, and abuse reports stay strictly in volatile memory.
- **Missing `GEMINI_API_KEY`**: Optional opt-in cloud translation returns HTTP `503`; the built-in offline Bangla/Banglish/English phrasebook continues working without network calls.

---

## 6. What Cloudflare Free Does NOT Fix & Realistic Capacity

Cloudflare Free protects DNS, edge TLS, DDoS filtering, and static asset caching — it does **not** scale or keep alive the Node.js backend:
- **Render Free Sleep / Cold Start**: Free Web Services spin down after **15 minutes of inactivity** and take ~30–60 seconds to wake on the next request.
- **In-Memory State Loss**: Every cold start, restart, or deploy drops all active WebSocket connections, matchmaking queues, rooms, live online counts, rate-limit buckets, and unreviewed abuse reports.
- **No TURN Relay**: Cloudflare Free proxies HTTP/WebSocket only — it does **not** relay WebRTC UDP media streams.
- **Realistic Single Render Free Instance Capacity** (`512 MB RAM`, `0.1 shared CPU`):
  - Comfortable steady state: **~50–150 idle connected browsers** (landing page / presence counter) or **~15–40 concurrent active text/E2EE-fallback chats** (30–80 active users).
  - Direct P2P voice/video calls consume minimal server resources once negotiated, while heavy **E2EE WebSocket relay fallback** (large encrypted media chunks passing through Node RAM/CPU) will saturate `0.1 CPU` / `512 MB RAM` much sooner.
  - Render Free bandwidth/instance-hour quotas also cap sustained 24/7 high-volume usage.

---

## 7. Graceful Shutdown

On `SIGTERM` / `SIGINT`, `server.ts` invokes `signaling.stop()`, which clears all timers (`matchLoop`, `sweep`, `heartbeat`, `statsBroadcast`), sends WebSocket close code `1001` (`Server shutting down`), clears matchmaking queues, rooms, presence maps, rate limits, and reports, closes idle HTTP connections, and exits cleanly within 5 seconds.
