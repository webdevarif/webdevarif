#!/usr/bin/env bash
# Build the webdevarif image on this Mac, push it to GHCR and tell Dokploy to
# run it. Dokploy only pulls the finished image, so the shared server never
# runs pnpm install or a Next build.
#
# Image: ghcr.io/<gh user>/webdevarif:<sha7>   (rollback = deploy an older tag)
#
# Needs: Docker running, `gh` logged in with write:packages, and a release env
# file (default ~/.config/gofitment/.env.release, override with RELEASE_ENV)
# holding DOKPLOY_URL and DOKPLOY_API_KEY. Nothing is exported or printed.
#
# Database changes are NOT applied here. Release order, always:
#   1. back up live (scripts/staging-refresh.sh dumps it to ~/Backups)
#   2. prove the migration on a fresh restore of that dump
#   3. apply it to live (additive, old code keeps working)
#   4. bash scripts/release.sh
#
# Usage: bash scripts/release.sh [--no-deploy]

set -euo pipefail
cd "$(dirname "$0")/.."

APP_ID="NaQ-7nr5UUc6BJQAlqlpJ"            # Dokploy app "webdevarif" (project Web Dev Arif)
RELEASE_ENV="${RELEASE_ENV:-$HOME/.config/gofitment/.env.release}"
[ -f "$RELEASE_ENV" ] || { echo "missing $RELEASE_ENV"; exit 1; }
. <(tr -d '\r' < "$RELEASE_ENV")
: "${DOKPLOY_URL:?DOKPLOY_URL missing in $RELEASE_ENV}"
: "${DOKPLOY_API_KEY:?DOKPLOY_API_KEY missing in $RELEASE_ENV}"

[ -z "$(git status --porcelain)" ] || { echo "Working tree is not clean, commit first"; exit 1; }
sha=$(git rev-parse --short=7 HEAD)
owner=$(gh api user --jq .login)
image="ghcr.io/${owner,,}/webdevarif"

gh auth token | docker login ghcr.io -u "$owner" --password-stdin >/dev/null
docker buildx build --platform linux/amd64 \
  --label "org.opencontainers.image.source=https://github.com/${owner}/webdevarif" \
  --label "org.opencontainers.image.revision=$(git rev-parse HEAD)" \
  -t "$image:$sha" --push .
echo "Pushed $image:$sha"

[ "${1:-}" = "--no-deploy" ] && { echo "Skipped deploy (--no-deploy)"; exit 0; }

api() { curl -s --max-time 120 -H "x-api-key: $DOKPLOY_API_KEY" -H "Content-Type: application/json" -X POST -d "$2" "${DOKPLOY_URL%/}/api/$1"; }

api application.saveDockerProvider "$(jq -n --arg id "$APP_ID" --arg img "$image:$sha" --arg u "$owner" --arg p "$(gh auth token)" \
  '{applicationId:$id,dockerImage:$img,username:$u,password:$p,registryUrl:"ghcr.io"}')" >/dev/null
api application.deploy "$(jq -n --arg id "$APP_ID" '{applicationId:$id}')" >/dev/null
echo "Dokploy deploying $image:$sha"
