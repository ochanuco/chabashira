#!/usr/bin/env bash
# 使い方: workers/intervals/scripts/deploy.sh production
# CLOUDFLARE_API_TOKEN、LIFELOG_DOMAIN、Worker の secret は呼び出し側（deploy workflow の op run）が環境変数で渡す。
# LIFELOG_DOMAIN は Access で守ったカスタムドメインで、wrangler deploy --domain に渡す。空のまま出すとドメインが外れるので、空なら止める。
# secret は毎回すべて反映する。argv に載せないよう --secrets-file で渡す。
# デプロイ後の確認は、取得は Gatus の external endpoint chabashira_intervals、ページは $LIFELOG_DOMAIN の /view/morning と /view/air で見る
set -euo pipefail

if [ "${1:-}" != "production" ]; then
  echo "usage: workers/intervals/scripts/deploy.sh production" >&2
  exit 2
fi

cd "$(dirname "$0")/.."

secrets=(
  INTERVALS_API_KEY
  GCP_SERVICE_ACCOUNT_KEY
  GATUS_TOKEN
  CF_ACCESS_CLIENT_ID
  CF_ACCESS_CLIENT_SECRET
  DISCORD_WEBHOOK_URL
  GATUS_URL
  MORNING_URL
  WATCH_ACCESS_CLIENT_ID
)

missing=()
for name in CLOUDFLARE_API_TOKEN LIFELOG_DOMAIN "${secrets[@]}"; do
  if [ -z "${!name:-}" ]; then
    missing+=("$name")
  fi
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "error: 未設定: ${missing[*]}（.github/deploy/worker.env.op の参照先を確かめる）" >&2
  exit 1
fi

secrets_dir=$(mktemp -d)
trap 'rm -rf "$secrets_dir"' EXIT
secrets_file="$secrets_dir/secrets.json"
(umask 077 && : > "$secrets_file")
# 鍵の JSON は改行を含むので、dotenv ではなく JSON で渡す
jq -n '$ENV | with_entries(select(.key | IN($ARGS.positional[])))' --args "${secrets[@]}" > "$secrets_file"

pnpm exec wrangler d1 migrations apply chabashira-lifelog --remote
pnpm exec wrangler deploy --domain "$LIFELOG_DOMAIN" --secrets-file "$secrets_file"
