# Security Policy

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in STRANGER//LINK, please report it privately to the repository maintainers using GitHub Security Advisories (Private Vulnerability Reporting) once the repository is hosted on GitHub. Do not post exploit details in public issues or pull requests.

When reporting, please include:
- A clear description of the issue and its potential impact.
- Minimal reproduction steps or a proof of concept.
- Affected files, endpoints, or browser/OS versions.

## Security Architecture Summary

- **Application Encryption**: Messages, ephemeral photos/videos/voice notes, and mini-game events are encrypted in the browser using ephemeral ECDH (P-256), HKDF-SHA256 with per-channel key separation (`text`, `media`, `game`), and AES-256-GCM with fresh 96-bit random IVs and room/epoch associated data.
- **Live Voice/Video**: Protected by WebRTC DTLS-SRTP transport encryption.
- **Signaling Hardening**: WebSocket upgrades enforce `Origin` validation against `Host` / `ALLOWED_ORIGINS`. Every signaling frame validates room membership, JWK shape (ECDH P-256), envelope sizes, and replay sequence monotonicity.
- **HTTP Headers**: Production responses include `Content-Security-Policy` (without `'unsafe-eval'`), `Strict-Transport-Security` (when served over HTTPS), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy`.
- **Zero-Persistence Chat**: Ordinary chats, media, and online-user presence entries are kept strictly in ephemeral memory. Only explicitly submitted abuse reports enter a TTL-swept moderation queue (`REPORT_RETENTION_HOURS`, default 24h).

## Dependency Audit Notes (`v1.0.0`)

Running `bun audit` at release preparation reported 4 moderate transitive advisories strictly inside the build-time PWA bundling chain (`vite-plugin-pwa > workbox-build > glob@11.1.0`, `minimatch@10.2.6`, `minimatch@5.1.9`). These packages are executed only during local/CI Vite builds and are **not** bundled into the browser client or Node production server runtime. Avoid forcing incompatible major upgrades; track upstream `vite-plugin-pwa` / `workbox-build` releases.

## Explicit Limitations

STRANGER//LINK cannot prevent OS screenshots, screen recordings, or external cameras; cannot guarantee instant physical RAM erasure inside browser JavaScript engines; and cannot hide IP/timing metadata from ISPs, CDNs, or TURN relays. See [docs/SECURITY.md](docs/SECURITY.md) for full details.
