# STRANGER//LINK — Security & Privacy Specification

## Cryptographic Design

- **Key Agreement**: Ephemeral ECDH on NIST P-256 generated per matched `roomId`. Private keys are non-extractable (`CryptoKey`) and never leave the browser.
- **Key Derivation**: `HKDF-SHA256` with a canonical SHA-256 transcript salt (`roomId | sorted(pubA, pubB)`), producing strictly separated keys:
  - `strangerlink:text:v1:epoch:<N>` -> 256-bit `AES-GCM`
  - `strangerlink:media:v1:epoch:<N>` -> 256-bit `AES-GCM`
  - `strangerlink:game:v1:epoch:<N>` -> 256-bit `AES-GCM`
  - `strangerlink:sas:v1` -> 128-bit Safety Number & 64-bit Fingerprint
- **Authenticated Encryption**: `AES-256-GCM` with a fresh 96-bit CSPRNG IV (`crypto.getRandomValues`) per operation and AAD bound to `${roomId}:${channel}:${epoch}`.
- **Input & Envelope Validation**: Client `decryptBytes` validates envelope structure, integer `epoch >= 1`, exact 12-byte IV length, and minimum 16-byte GCM authentication tag ciphertext length before calling Web Crypto.
- **Key Rotation & Destruction**: Automatic key rotation every 25 messages or manually from the Safety Verification modal. On Panic Exit, Next Stranger, or disconnect, `sharedSecretBits` is zero-filled and key references are cleared.

## Signaling & HTTP Hardening

- **WebSocket Origin Check**: Upgrade requests verify `Origin` against `Host` and `ALLOWED_ORIGINS`.
- **Room Isolation**: Every signaling frame confirms the sender belongs to the target `roomId`.
- **Frame Validation**: Strict validation of `clientToken` and `blockedTokens` format, ECDH P-256 JWK keys (`kty === 'EC'`, `crv === 'P-256'`), relay envelope channel/IV/ciphertext bounds, and positive-integer replay sequence numbers.
- **Bounded Ephemeral State**: Periodic sweeps prune expired rate-limit entries and stale matchmaking block tokens (`maxBlockTokens = 5_000`) to prevent unbounded memory growth.
- **HTTP Security Headers**:
  - `Content-Security-Policy` allowing only required self/WebSocket/Google Fonts/WebRTC (`blob:`/`mediastream:`) origins; omits `'unsafe-eval'` in production.
  - `Strict-Transport-Security` enabled in production when served over HTTPS.
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
  - Intentionally compatible with iframe embedding only where required by the preview environment; deployers hosting standalone can optionally add `frame-ancestors 'none'` and `X-Frame-Options: DENY` at their reverse proxy.
- **Translate Allowlist**: `/api/translate` restricts `targetLang` to an explicit allowlist and requires explicit user opt-in consent.

## What Is End-to-End Encrypted vs Transport-Encrypted

- **Application E2EE (ECDH + AES-256-GCM + WebRTC DTLS)**: Text messages, typing indicators, receipts, reactions, photos, short videos, voice notes, call signaling, and all 7 mini-games.
- **Transport-Encrypted (WebRTC DTLS-SRTP)**: Real-time audio and video call media streams.

## Dependency Audit Notes (`v1.0.0`)

`bun audit` reported 4 moderate transitive advisories inside the build-time PWA toolchain (`vite-plugin-pwa > workbox-build > glob@11.1.0`, `minimatch@10.2.6`, `minimatch@5.1.9`). None of these packages run inside the browser or Node production server runtime.

## Honest Limitations

1. **No Screenshot Prevention**: Browsers cannot block OS screenshots, screen recording, or external cameras.
2. **JavaScript Memory Lifecycle**: While byte arrays (`Uint8Array`) are zeroed on cleanup, JS engine garbage collection does not guarantee immediate physical RAM erasure of immutable strings or decoded video frames.
3. **Network Metadata**: Signaling servers, ISPs, and TURN relays can observe connection timestamps and IP addresses even when message/media contents are encrypted.
4. **Abuse Reports**: Ordinary chats are never stored. Only explicitly submitted abuse reports are retained in an isolated, TTL-swept in-memory store (`REPORT_RETENTION_HOURS`, default 24h).
