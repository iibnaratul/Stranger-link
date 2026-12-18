#!/usr/bin/env bash
# Interactive helper to store STRANGER//LINK deployment credentials in GitHub
# Actions Secrets and Variables via the official GitHub CLI (`gh`).
#
# Security guarantees:
# - Never writes credentials to disk or git history.
# - Reads secrets silently (`read -r -s`) and never prints values.
# - Blank inputs are skipped so existing values are left untouched.
#
# Usage:
#   bash scripts/setup-github-secrets.sh
#   bash scripts/setup-github-secrets.sh --env production
#   bash scripts/setup-github-secrets.sh --env staging

set -euo pipefail

ENV_FLAG=()
TARGET_LABEL="repository level"

if [[ "${1:-}" == "--env" ]]; then
  if [[ -z "${2:-}" ]]; then
    echo "Error: --env requires an environment name (e.g., production or staging)."
    exit 1
  fi
  ENV_FLAG=(--env "$2")
  TARGET_LABEL="environment '$2'"
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is not installed. Install it from https://cli.github.com/"
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "Error: Not logged in to GitHub CLI. Run: gh auth login"
  exit 1
fi

echo "Configuring STRANGER//LINK GitHub Actions credentials (${TARGET_LABEL})."
echo "Press Enter on any prompt to skip that entry."
echo ""

set_var() {
  local name="$1"
  local prompt="$2"
  local val=""
  read -r -p "${prompt} [${name}]: " val
  if [[ -n "$val" ]]; then
    gh variable set "$name" "${ENV_FLAG[@]}" --body "$val"
    echo "  -> Saved variable: ${name}"
  fi
}

set_secret() {
  local name="$1"
  local prompt="$2"
  local val=""
  read -r -s -p "${prompt} [${name}] (hidden): " val
  echo ""
  if [[ -n "$val" ]]; then
    printf '%s' "$val" | gh secret set "$name" "${ENV_FLAG[@]}"
    echo "  -> Saved secret: ${name}"
  fi
}

echo "--- Non-secret Variables (Render & Cloudflare Origins) ---"
set_var "APP_URL" "Primary public HTTPS URL (e.g. https://chat.yourdomain.com or https://svc.onrender.com)"
set_var "ALLOWED_ORIGINS" "Comma-separated allowed origins (no trailing slash)"
set_var "STUN_URLS" "STUN URLs (default: stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302)"
set_var "TRUST_PROXY_HOPS" "Proxy hop count (1 = Render only, 2 = Cloudflare -> Render)"
set_var "CF_PROXY_ENABLED" "Proxied via Cloudflare? (true/false)"
set_var "REPORT_RETENTION_HOURS" "Abuse report retention hours (1-168, default 24)"

echo ""
echo "--- Render Deployment Secrets ---"
set_secret "RENDER_DEPLOY_HOOK_URL" "Render Deploy Hook URL (recommended)"
set_secret "RENDER_API_KEY" "Render API Key (only needed if syncing env vars from GitHub)"
set_secret "RENDER_SERVICE_ID" "Render Web Service ID (srv-...)"

echo ""
echo "--- Cloudflare Free Cache Purge Secrets (Optional) ---"
set_secret "CLOUDFLARE_API_TOKEN" "Cloudflare scoped token (Zone -> Cache Purge only)"
set_secret "CLOUDFLARE_ZONE_ID" "Cloudflare Zone ID"

echo ""
echo "--- Optional Runtime Feature Secrets (Leave blank for zero-budget STUN-only) ---"
set_secret "TURN_URL" "TURN server URL (turns:host:port)"
set_secret "TURN_USERNAME" "TURN username"
set_secret "TURN_CREDENTIAL" "TURN credential"
set_secret "GEMINI_API_KEY" "Gemini API key (for opt-in cloud translation only)"

echo ""
echo "Done. No credentials were printed or written locally."
