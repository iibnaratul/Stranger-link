# Contributing to STRANGER//LINK

Thank you for helping improve STRANGER//LINK. Contributions should preserve our core privacy guarantees: no accounts, no tracking cookies, no permanent message databases, and honest security claims.

## Local Setup

1. Install dependencies:
   ```bash
   bun install
   ```
   (or `npm install` if using npm locally)
2. Copy `.env.example` to `.env` and fill in only the values you need for local development. Never commit real secrets.
3. Start the development server:
   ```bash
   npm run dev
   ```
   The app and WebSocket signaling server run together on port `3000`.

## Before Opening a Pull Request

Run the verification suite locally:

```bash
npm run lint
npm test
npm run build
npm run build:server
```

## Contribution Guidelines

- **Privacy first**: Do not add analytics scripts, persistent user identifiers, cookies, or server-side chat/media logging.
- **No fake telemetry**: Online counters, network latency, and health status must always come from real server/network measurements.
- **Security changes**: Validate untrusted inputs at boundaries, preserve room isolation, and include unit or integration tests in `src/core/*.test.ts` or `server/*.test.ts`.
- **Accessibility & responsiveness**: Keep interactive controls keyboard-accessible with visible focus rings and verify mobile (`390px`) layouts do not overflow horizontally.
- **Honest claims**: Never advertise unachievable guarantees (such as blocking OS screenshots or guaranteeing instant physical RAM erasure in JavaScript).

## Reporting Security Issues

Please do not open public issues for security vulnerabilities. See [SECURITY.md](SECURITY.md) for responsible disclosure guidance.
