# Storing Deployment Credentials in GitHub (Render + Cloudflare)

Never commit `.env`, API keys, Deploy Hook URLs, or TURN credentials into Git. All deployment and runtime credentials belong in **GitHub Actions Secrets** (encrypted at rest, masked in logs) and non-secret values in **GitHub Actions Variables**.

---

## 1. Where to Store Credentials in GitHub

Open your GitHub repository:
1. Go to **Settings → Environments** and create **`production`** (and optionally **`staging`**).
   - Enable **Required reviewers** on `production` if you want approval before deploys run.
2. Add **Secrets** and **Variables** inside that environment (or globally under **Settings → Secrets and variables → Actions**).

---

## 2. Complete Secrets & Variables Reference

### A. Encrypted **Secrets** (never visible after saving)

| Secret Name | Service | Where to Find It | Required? |
|---|---|---|---|
| `RENDER_DEPLOY_HOOK_URL` | Render | Render Dashboard → Web Service → **Settings → Deploy Hook** | Recommended (simplest deploy trigger) |
| `RENDER_API_KEY` | Render | Render Dashboard → **Account Settings → API Keys** | Optional (needed only for `sync_render_env` or API deploy) |
| `RENDER_SERVICE_ID` | Render | Render Dashboard → Web Service URL/Settings (`srv-xxxxxxxx`) | Optional (paired with `RENDER_API_KEY`) |
| `CLOUDFLARE_API_TOKEN` | Cloudflare | Cloudflare → **My Profile → API Tokens → Create Token** → grant **only** `Zone → Cache Purge → Purge` for your zone | Optional (never use Global API Key) |
| `CLOUDFLARE_ZONE_ID` | Cloudflare | Cloudflare → Domain Overview → right sidebar **Zone ID** | Optional (paired with `CLOUDFLARE_API_TOKEN`) |
| `TURN_URL` | TURN relay | Your TURN provider (`turns:host:port`) | Optional (blank for STUN-only) |
| `TURN_USERNAME` | TURN relay | Your TURN provider | Optional (paired with `TURN_URL`) |
| `TURN_CREDENTIAL` | TURN relay | Your TURN provider | Optional (paired with `TURN_URL`) |
| `GEMINI_API_KEY` | Gemini API | Google AI Studio (only for explicit opt-in cloud translation) | Optional |

### B. Non-Secret **Variables** (plaintext config)

| Variable Name | Path A (Render only) | Path B (Custom domain via Cloudflare Free) |
|---|---|---|
| `APP_URL` | `https://<service>.onrender.com` | `https://chat.yourdomain.com` |
| `ALLOWED_ORIGINS` | `https://<service>.onrender.com` | `https://chat.yourdomain.com,https://<service>.onrender.com` |
| `STUN_URLS` | `stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302` | `stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302` |
| `TRUST_PROXY_HOPS` | `1` | `2` |
| `CF_PROXY_ENABLED` | `false` | `true` |
| `REPORT_RETENTION_HOURS` | `24` | `24` |

---

## 3. Fast Setup via Script (Recommended)

With the official [GitHub CLI (`gh`)](https://cli.github.com/) installed and authenticated (`gh auth login`):

```bash
bash scripts/setup-github-secrets.sh --env production
```

The script:
- Prompts for each variable/secret (secrets use silent hidden input).
- Calls `gh secret set` / `gh variable set` directly.
- Never echoes secret values or saves anything to disk.
- Skips any entry left blank so existing values stay intact.

---

## 4. Running a Deployment from GitHub Actions

1. Open **Actions → Deploy to Render + Cloudflare (Manual Approval) → Run workflow**.
2. Choose `environment` (`production` or `staging`).
3. Leave `sync_render_env` **unchecked** unless you want GitHub's configured vars/secrets merged into your Render service env vars before deploy (unrelated Render env vars are preserved).
4. Leave `purge_cloudflare_cache` **checked** to purge non-hashed `/`, `/index.html`, `/sw.js`, `/registerSW.js`, and `/manifest.webmanifest` from Cloudflare's edge after `/api/health` turns healthy.
5. Note: If neither `RENDER_DEPLOY_HOOK_URL` nor `RENDER_API_KEY`+`RENDER_SERVICE_ID` is set yet, the workflow finishes build verification cleanly and prints a notice without faking a deployment.

---

## 5. Security Best Practices

- Rotate `RENDER_API_KEY`, `RENDER_DEPLOY_HOOK_URL`, and `CLOUDFLARE_API_TOKEN` periodically or if exposed.
- Keep `CLOUDFLARE_API_TOKEN` narrowly scoped to **Cache Purge** on a single zone — never grant account-wide Admin permissions.
- Never prefix server secrets with `VITE_`; Vite only bundles `VITE_*` variables into client JavaScript.
- See [DEPLOYMENT.md](DEPLOYMENT.md) for Render Free + Cloudflare Free DNS, SSL/TLS (`Full (Strict)`), Cache Rules, and WAF setup.
