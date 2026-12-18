#!/usr/bin/env bash
# Refresh the local STAGING database from LIVE (read-only on live).
# 1. pg_dump live -> ~/Backups/webdevarif-db/live-<ts>.dump (keeps last 5)
# 2. drop + restore into the staging Postgres (docker-compose.staging.yml)
# Live URL is read from .env.live-db (gitignored, chmod 600). Never writes to live.
set -euo pipefail
cd "$(dirname "$0")/.."

LIVE_URL=$(sed -n 's/^DATABASE_URL=//p' .env.live-db)
[ -n "$LIVE_URL" ] || { echo "no DATABASE_URL in .env.live-db"; exit 1; }

BK="$HOME/Backups/webdevarif-db"; mkdir -p "$BK"; chmod 700 "$BK"
F="$BK/live-$(date +%Y%m%d-%H%M%S).dump"
docker run --rm postgres:18-alpine pg_dump "$LIVE_URL" -Fc --no-owner --no-acl > "$F"
chmod 600 "$F"
ls -1t "$BK"/live-*.dump | tail -n +6 | xargs -r rm -f
echo "backup: $F"

docker compose -f docker-compose.staging.yml up -d --wait db
DB=$(docker compose -f docker-compose.staging.yml ps -q db)
docker exec "$DB" psql -U webdevarif -d webdevarif_staging -q -c \
  "drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;"
docker exec -i "$DB" pg_restore -U webdevarif -d webdevarif_staging --no-owner --no-acl < "$F"
docker exec "$DB" psql -U webdevarif -d webdevarif_staging -tAc \
  "select 'tables=' || count(*) from information_schema.tables where table_schema='public'"
echo "staging refreshed from live"
