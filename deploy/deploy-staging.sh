#!/usr/bin/env bash
# Deploy the `governance` release to the STAGING stack.
#
# Run on the VPS as the deploy user — no sudo needed; the staging tree is owned by this user and
# the docker socket is reachable without it.
#
#   bash /tmp/deploy-staging.sh
#
# Production is untouched by this script. It reads and writes only
# ~/deployments/behindplay/staging/maidan-347316c.

set -euo pipefail

IMAGE_TAG="governance"
APP_IMAGE="behindplay-app:${IMAGE_TAG}"
MIGRATE_IMAGE="behindplay-migrate:${IMAGE_TAG}"

CONFIG_DIR="${HOME}/deployments/behindplay/staging/maidan-347316c"
COMPOSE_FILE="${CONFIG_DIR}/compose.maidan.yml"
ENV_FILE="${CONFIG_DIR}/settings.env"
COMPOSE_PROJECT="behindplay-maidan-347316c"
APP_CONTAINER="${COMPOSE_PROJECT}-app-1"

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_FILE="${COMPOSE_FILE}.bak.${STAMP}"

log() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[ -f "${COMPOSE_FILE}" ] || die "missing ${COMPOSE_FILE}"
[ -f "${ENV_FILE}" ] || die "missing ${ENV_FILE}"

compose() {
  ( cd "${CONFIG_DIR}" && docker compose --env-file "${ENV_FILE}" -p "${COMPOSE_PROJECT}" -f compose.maidan.yml "$@" )
}

OLD_IMAGE="$(docker inspect "${APP_CONTAINER}" --format '{{.Config.Image}}' 2>/dev/null || echo '')"
[ -n "${OLD_IMAGE}" ] || die "cannot inspect ${APP_CONTAINER}; is staging running?"
cp -a "${COMPOSE_FILE}" "${BACKUP_FILE}"
log "Staging currently runs ${OLD_IMAGE}"
log "Backup: ${BACKUP_FILE}"

restore() {
  log ""
  log "Restoring ${OLD_IMAGE}"
  cp -a "${BACKUP_FILE}" "${COMPOSE_FILE}" || true
  compose up -d app || true
  sleep 10
  docker ps --filter "name=${APP_CONTAINER}" --format '{{.Names}} {{.Image}} {{.Status}}' || true
}

# --- 1. Images --------------------------------------------------------------
log ""
log "1. Loading images"
# Delimiter is a pipe, not a colon: the image names contain colons.
for pair in "behindplay-app-${IMAGE_TAG}.tar.gz|${APP_IMAGE}" "behindplay-migrate-${IMAGE_TAG}.tar.gz|${MIGRATE_IMAGE}"; do
  tarball="${HOME}/${pair%%|*}"
  image="${pair##*|}"
  [ -f "${tarball}" ] || die "missing ${tarball}"
  gunzip -c "${tarball}" | docker load || die "failed to load ${tarball}"
  docker image inspect "${image}" >/dev/null || die "${image} is not present after load"
  log "   ${image}"
done

# --- 2. Point compose at them ----------------------------------------------
log ""
log "2. Updating compose"
sed -i "s|image: behindplay-app:[^[:space:]]*|image: ${APP_IMAGE}|" "${COMPOSE_FILE}"
sed -i "s|image: behindplay-migrate:[^[:space:]]*|image: ${MIGRATE_IMAGE}|" "${COMPOSE_FILE}"
grep -n 'image: behindplay-' "${COMPOSE_FILE}" || die "compose lost its images"

# --- 3. Migrate before the app starts ---------------------------------------
#
# A container started against a schema missing PersonMembership serves 500s on /api/memberships
# and /people until the migration lands. Staging is the place to find that out first.
log ""
log "3. Running migrations"
compose --profile migration run --rm migrate || { restore; die "migration failed"; }

# --- 4. Recreate and wait ---------------------------------------------------
log ""
log "4. Recreating ${APP_CONTAINER}"
compose up -d app || { restore; die "compose up failed"; }

deadline=$(( $(date +%s) + 180 ))
status=""
while [ "$(date +%s)" -lt "${deadline}" ]; do
  status="$(docker inspect "${APP_CONTAINER}" --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' 2>/dev/null || echo unknown)"
  case "${status}" in
    healthy|running) break ;;
    exited|dead)     restore; die "container ${status}" ;;
  esac
  sleep 5
done
[ "${status}" = "healthy" ] || [ "${status}" = "running" ] || {
  docker logs --tail 40 "${APP_CONTAINER}" || true
  restore
  die "container never became healthy (last: ${status})"
}
log "   ${status}"

# --- 5. Verify --------------------------------------------------------------
log ""
log "5. Verifying"
STAGING_HOST="$(docker exec "${APP_CONTAINER}" printenv PLATFORM_ADMIN_HOST 2>/dev/null || echo staging.behindplay.com)"
code="$(curl -sk -o /dev/null -w '%{http_code}' --max-time 30 "https://${STAGING_HOST}/login" || echo 000)"
log "   ${STAGING_HOST}/login -> ${code}"

# Verification is deliberately conservative about what may cause a rollback.
#
# Only two things are fatal: the container not becoming healthy, and the migration not being
# recorded. An earlier version rolled back because a psql check reported the new table absent when
# it was in fact present and correctly migrated — a broken check must not undo a working deploy.
#
# The migration count is the reliable signal: Prisma applies a migration or fails the run, so a
# recorded migration means its DDL landed. It needs no quoted literal, which is what the previous
# check got wrong.
PG_CONTAINER="${COMPOSE_PROJECT}-postgres-1"

# One level of quoting only: single quotes outside, double quotes inside, so the container's shell
# expands $POSTGRES_USER and the SQL reaches psql as a single argument. This query needs no string
# literal, which is what let earlier versions get it wrong.
applied="$(docker exec "${PG_CONTAINER}" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL"' 2>/dev/null || true)"
# Migration directories only; migration_lock.toml is not one.
expected="$(docker run --rm --entrypoint sh "${MIGRATE_IMAGE}" -c 'ls -1 /app/prisma/migrations | grep -c "^[0-9]"' 2>/dev/null || true)"

log "   migrations applied: ${applied:-unknown} of ${expected:-unknown} in the image"

if [ -n "${expected}" ] && [ "${applied}" != "${expected}" ]; then
  restore
  die "only ${applied:-none} of ${expected} migrations are recorded"
fi

table="$(docker exec "${PG_CONTAINER}" sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -tAc \\\"SELECT count(*) FROM pg_tables WHERE tablename='PersonMembership'\\\"" 2>/dev/null || true)"
log "   PersonMembership table rows-visible: ${table:-unknown} (reported, not enforced)"

log ""
log "Staging is on ${APP_IMAGE}. Production was not touched."
log "Rollback: cp -a ${BACKUP_FILE} ${COMPOSE_FILE} && cd ${CONFIG_DIR} && docker compose --env-file settings.env -p ${COMPOSE_PROJECT} -f compose.maidan.yml up -d app"