#!/usr/bin/env bash
# =============================================================================
# BEHINDPLAY PRODUCTION CUTOVER — release 52ca4d5
#
# Upgrades production from c801b47 (21 migrations) to 52ca4d5 (23 migrations).
# Adds: eFile module (D10-D12) and Venue Facilities (J1).
#
# REQUIRES ROOT: the production compose file at
# /srv/behindtheplay/production/config/private-v1/compose.yml is root-owned.
#
# Images must already be loaded on this host:
#   behindplay-app:52ca4d5f9c1f9810df4a820e077c846138a6ddf5
#   behindplay-migrate:52ca4d5
#
# ROLLBACK: the script writes a timestamped DB dump and keeps a copy of every
# config file it touches. The rollback command is printed at the end.
# =============================================================================

set -euo pipefail

COMPOSE_PROJECT="behindplay-production"
CONFIG_DIR="/srv/behindtheplay/production/config/private-v1"
COMPOSE_FILE="$CONFIG_DIR/compose.yml"
NEW_APP_IMAGE="behindplay-app:52ca4d5f9c1f9810df4a820e077c846138a6ddf5"
NEW_MIGRATE_IMAGE="behindplay-migrate:52ca4d5"
DB_CONTAINER="$COMPOSE_PROJECT-postgres-1"
DB_USER="btp_owner"
DB_NAME="behindplay"
APP_PORT="3002"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="/srv/behindtheplay/production/backups/cutover-$STAMP"

log() { printf '\n=== %s ===\n' "$1"; }
die() { printf '\nFATAL: %s\n' "$1" >&2; exit 1; }

# --- 0. Preconditions --------------------------------------------------------
log "0. Preconditions"
[ "$(id -u)" -eq 0 ] || die "must run as root"
[ -f "$COMPOSE_FILE" ] || die "compose file not found: $COMPOSE_FILE"
docker image inspect "$NEW_APP_IMAGE" >/dev/null 2>&1 || die "app image not loaded: $NEW_APP_IMAGE"
docker image inspect "$NEW_MIGRATE_IMAGE" >/dev/null 2>&1 || die "migrate image not loaded: $NEW_MIGRATE_IMAGE"
docker ps --format '{{.Names}}' | grep -qx "$DB_CONTAINER" || die "database container not running: $DB_CONTAINER"

OLD_APP_IMAGE="$(docker inspect "$COMPOSE_PROJECT-app-1" --format '{{.Config.Image}}' 2>/dev/null || echo unknown)"
OLD_MIGRATIONS="$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;' | tr -d ' ')"
printf 'current app image:    %s\n' "$OLD_APP_IMAGE"
printf 'current migrations:   %s (expect 21)\n' "$OLD_MIGRATIONS"
[ "$OLD_MIGRATIONS" = "21" ] || printf 'WARNING: unexpected migration count — verify before continuing\n'

mkdir -p "$BACKUP_DIR"

# --- 1. Back up database -----------------------------------------------------
log "1. Back up production database"
docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc \
  > "$BACKUP_DIR/production-$STAMP.dump"
docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" \
  | gzip > "$BACKUP_DIR/production-$STAMP.sql.gz"
ls -lh "$BACKUP_DIR"
printf 'database backup: %s\n' "$BACKUP_DIR/production-$STAMP.dump"

# --- 2. Back up configuration ------------------------------------------------
log "2. Back up configuration"
cp -a "$CONFIG_DIR/compose.yml" "$BACKUP_DIR/compose.yml.bak"
[ -f "$CONFIG_DIR/settings.env" ] && cp -a "$CONFIG_DIR/settings.env" "$BACKUP_DIR/settings.env.bak"
cp -a /etc/caddy/Caddyfile "$BACKUP_DIR/Caddyfile.bak" 2>/dev/null || true
cp -a /etc/caddy/sites-enabled "$BACKUP_DIR/sites-enabled.bak" 2>/dev/null || true
printf 'configuration backed up to %s\n' "$BACKUP_DIR"

# --- 3. Record the running state for rollback --------------------------------
log "3. Record current state"
{
  echo "release=52ca4d5"
  echo "previous_app_image=$OLD_APP_IMAGE"
  echo "previous_migrations=$OLD_MIGRATIONS"
  echo "timestamp=$STAMP"
  echo "backup_dir=$BACKUP_DIR"
  docker ps --filter name="$COMPOSE_PROJECT" --format '{{.Names}} {{.Image}} {{.ID}}'
} > "$BACKUP_DIR/pre-cutover-state.txt"
cat "$BACKUP_DIR/pre-cutover-state.txt"

# --- 3b. Point compose at the new images (before migrations) -----------------
log "3b. Update compose images"
cd "$CONFIG_DIR"
sed -i "s|image: behindplay-app:[^[:space:]]*|image: $NEW_APP_IMAGE|" compose.yml
sed -i "s|image: behindplay-migrate:[^[:space:]]*|image: $NEW_MIGRATE_IMAGE|" compose.yml
grep -n 'image:' compose.yml

# --- 4. Apply migrations -----------------------------------------------------
log "4. Apply migrations (21 -> 23)"
docker compose --env-file "$CONFIG_DIR/settings.env" -p "$COMPOSE_PROJECT" -f compose.yml --profile migration run --rm migrate \
  || die "migration failed — database is untouched by the app; see rollback below"

NEW_MIGRATION_COUNT="$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;' | tr -d ' ')"
printf 'migrations now: %s (expect 23)\n' "$NEW_MIGRATION_COUNT"
[ "$NEW_MIGRATION_COUNT" = "23" ] || die "migration count is $NEW_MIGRATION_COUNT, expected 23"

# --- 5. Restart the application ---------------------------------------------
log "5. Restart application"
docker compose --env-file "$CONFIG_DIR/settings.env" -p "$COMPOSE_PROJECT" -f compose.yml up -d app

log "7. Health check"
for i in 1 2 3 4 5 6; do
  sleep 10
  STATUS="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$APP_PORT/api/health" || echo 000)"
  printf 'attempt %d: %s\n' "$i" "$STATUS"
  [ "$STATUS" = "200" ] && break
  if [ "$i" = "6" ]; then
    printf '\nHealth check failed. Rolling back application image to %s\n' "$OLD_APP_IMAGE"
    sed -i "s|image: $NEW_APP_IMAGE|image: $OLD_APP_IMAGE|" compose.yml
    docker compose -p "$COMPOSE_PROJECT" -f compose.yml up -d app
    die "cutover aborted — application restored to previous image. Migrations are additive and safe to leave applied."
  fi
done

# --- 8. Verify ---------------------------------------------------------------
log "8. Verify"
docker ps --filter name="$COMPOSE_PROJECT" --format '{{.Names}} | {{.Image}} | {{.Status}}'
printf 'migrations: %s\n' "$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;' | tr -d ' ')"
printf 'RLS tables: %s (expect 90)\n' "$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relrowsecurity=true AND c.relkind='r';" | tr -d ' ')"
printf 'tenant count (expect 2): %s\n' "$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc 'SELECT count(*) FROM "Tenant";' | tr -d ' ')"
printf 'user count: %s\n' "$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc 'SELECT count(*) FROM "User";' | tr -d ' ')"

log "CUTOVER COMPLETE"
cat <<EOF
Release 52ca4d5 is live on production.

Backups:      $BACKUP_DIR
Previous image: $OLD_APP_IMAGE

To roll back the application (migrations are additive, do not revert them):
  cd $CONFIG_DIR
  sed -i 's|image: $NEW_APP_IMAGE|image: $OLD_APP_IMAGE|' compose.yml
  docker compose -p $COMPOSE_PROJECT -f compose.yml up -d app

To restore the database from this cutover (LAST RESORT — destroys post-cutover writes):
  docker exec -i $DB_CONTAINER pg_restore -U $DB_USER -d $DB_NAME --clean --if-exists < $BACKUP_DIR/production-$STAMP.dump
EOF
