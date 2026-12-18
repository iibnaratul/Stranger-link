# STRANGER//LINK — Troubleshooting

## WebSocket Fails to Connect (`DISCONNECTED` or `RECONNECTING`)

- Verify the server is running on port `3000` (or your configured `PORT`).
- Check browser DevTools Network tab for `/ws` HTTP `403` errors — if hosting behind a reverse proxy or custom domain, add that exact origin to `ALLOWED_ORIGINS` (e.g., `ALLOWED_ORIGINS="https://chat.example.org"`).
- Ensure your reverse proxy forwards `Upgrade: websocket` and `Connection: upgrade` headers.

## Network Health Shows `N/A` or `UNKNOWN`

- `UNKNOWN` / `N/A` means the WebSocket is open, but no server `pong` acknowledgement has been measured yet (or measurements were reset after reconnect). This is intentional so fake latency is never displayed.
- If it stays `UNKNOWN`, confirm `/ws` allows JSON `ping`/`pong` messages without proxy truncation.

## Voice/Video Calls Fail to Connect on Mobile Networks

- Symmetric NATs and carrier-grade NATs block direct P2P ICE connections. Configure `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` in your server environment and restart.
- Verify `/api/health` reports `services.turn: "configured"`.

## Cloud Translation Returns Disabled or Unavailable

- Cloud translation is off by default for privacy. Users must enable it in Safety & Privacy Settings AND confirm consent per message.
- On the server, `GEMINI_API_KEY` must be configured in the environment (never expose it to client `VITE_*` variables).

## Service Worker Serves Stale Assets After Deploy

- Workbox is configured with `cleanupOutdatedCaches: true`, `skipWaiting: true`, and `clientsClaim: true`. Hard-refresh once if a previous tab held an old worker active.
- API endpoints (`/api/*`) use `NetworkOnly` and are never cached by the service worker.

## `bun audit` Reports Moderate Findings

- See [SECURITY.md](../SECURITY.md): 4 moderate transitive advisories sit inside build-time `vite-plugin-pwa > workbox-build` dependencies (`glob`, `minimatch`). They are not included in runtime bundles.
