# STRANGER//LINK — Testing Guide

## Automated Unit & Integration Tests

Run the full Node test suite (`node:test` via `tsx`):

```bash
npm test
```

Covered suites:
- `src/core/networkHealth.test.ts`: Initial `CONNECTING`/`N/A` state (never fake `0 ms`), configurable latency thresholds, rolling median smoothing, real ping/pong RTT recording, unsolicited/duplicate pong rejection, missed-ping & poor-latency `UNSTABLE` transitions, `RECONNECTING` attempts, offline `DISCONNECTED` reset, pre-send PII detection, elapsed timer formatting.
- `src/core/crypto.test.ts`: ECDH P-256 + HKDF-SHA256 + AES-256-GCM encryption/decryption, channel separation, AAD enforcement, key rotation, SAS generation.
- `src/core/matchmaking.test.ts` & `server/matchmaking.test.ts`: Weighted compatibility scoring, wait-stage relaxation, blocklists, dequeue safety.
- `server/presence.test.ts`: Unique browser deduplication, stale connection cleanup, aggregate-only stats.
- `server/security.test.ts`: Cross-origin WebSocket blocking, room isolation, strict ECDH JWK validation, relay envelope length & positive-integer `seq` enforcement, replay detection, operational health privacy check, abuse report TTL creation.

## Type-Check & Production Builds

```bash
npm run lint
npm run build
npm run build:server
```

## Manual Two-Peer Verification Checklist

1. Open two independent browser profiles (or one regular window and one incognito window) at `http://localhost:3000`.
2. Confirm the **Live Online Counter** increments to `2` (and opening a second tab in the same browser keeps it at `2`).
3. Confirm **Network Health Indicator** shows `CONNECTED` with real `ms` latency (not `0 ms` or static placeholders).
4. Start matching on both peers with compatible mood/language; verify `waiting` does not inflate `online`, and after matching `active chats` increments to `1`.
5. Send an encrypted message and verify arrival on the opposite peer.
6. Test sending a message containing an email or phone number to verify the pre-send personal info warning appears.
7. Verify conversation controls: elapsed timer ticks, reminder selector opens, mute/unmute chime toggles, compact/full chat toggle adjusts layout, and Next Stranger / End Conversation prompt for confirmation while **Panic Exit** wipes immediately.
8. Verify mobile viewport (`390×844`) shows zero horizontal overflow and zero console errors.
9. Verify `GET /api/health` and `GET /api/stats` return aggregate JSON with `Cache-Control: no-store` and no IPs/tokens.
