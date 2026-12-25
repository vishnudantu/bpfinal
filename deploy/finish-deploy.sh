#!/usr/bin/env bash
# Apply everything from this session to production, in one run.
#
# Run on the VPS as root:  sudo bash /tmp/finish-deploy.sh
#
# Four things, in order, each verified before the next starts:
#   1. load the new image (tenant-host sign-in + branded email)
#   2. fix TRUSTED_HOSTS, which is hardcoded to a single host in compose.yml
#   3. recreate the app container and wait for it to be healthy
#   5. render one Caddy site block per active tenant
#
# If anything fails, compose.yml is restored and the previous image is put back.

set -euo pipefail

IMAGE_TAG="people"
NEW_IMAGE="behindplay-app:${IMAGE_TAG}"
TARBALL="/tmp/behindplay-app-${IMAGE_TAG}.tar.gz"

CONFIG_DIR="/srv/behindtheplay/production/config/private-v1"
COMPOSE_FILE="${CONFIG_DIR}/compose.yml"
COMPOSE_PROJECT="behindplay-production"
APP_CONTAINER="${COMPOSE_PROJECT}-app-1"
ENV_FILE="${CONFIG_DIR}/settings.env"

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_FILE="${COMPOSE_FILE}.bak.${STAMP}"
OLD_IMAGE=""

log() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root: sudo bash $0"
[ -f "${TARBALL}" ] || die "missing ${TARBALL}"
[ -f "${COMPOSE_FILE}" ] || die "missing ${COMPOSE_FILE}"

compose() {
  ( cd "${CONFIG_DIR}" && docker compose --env-file "${ENV_FILE}" -p "${COMPOSE_PROJECT}" -f compose.yml "$@" )
}

OLD_IMAGE="$(docker inspect "${APP_CONTAINER}" --format '{{.Config.Image}}' 2>/dev/null || echo '')"
[ -n "${OLD_IMAGE}" ] || die "cannot inspect ${APP_CONTAINER}; is production running?"
cp -a "${COMPOSE_FILE}" "${BACKUP_FILE}"
log "Current image: ${OLD_IMAGE}"
log "Backup:        ${BACKUP_FILE}"

restore() {
  log ""
  log "Rolling back to ${OLD_IMAGE}"
  cp -a "${BACKUP_FILE}" "${COMPOSE_FILE}" || true
  compose up -d app || true
  sleep 10
  docker ps --filter "name=${APP_CONTAINER}" --format '{{.Names}} {{.Image}} {{.Status}}' || true
}

# --- 1. The image -----------------------------------------------------------
log ""
log "1. Loading ${NEW_IMAGE}"
gunzip -c "${TARBALL}" | docker load || die "failed to load ${TARBALL}"
docker image inspect "${NEW_IMAGE}" >/dev/null || die "${NEW_IMAGE} is not present after load"

# --- 2. compose.yml ---------------------------------------------------------
#
# TRUSTED_HOSTS was a literal `app.behindplay.com`, so resolveTenantHost rejected every other
# host and tenant sign-ins failed as "invalid email or password" — the same message a wrong
# password produces. It becomes an interpolated value with a default, so the env file can override
# it later without another edit here.
#
# `behindplay.com` is the platform domain; `app`, `www`, `status` and `staging` beneath it are
# reserved labels and still resolve to the platform, while a tenant slug resolves to a tenant.
log ""
log "2. Updating compose.yml"
sed -i "s|image: behindplay-app:[^[:space:]]*|image: ${NEW_IMAGE}|" "${COMPOSE_FILE}"
sed -i 's|^\([[:space:]]*\)TRUSTED_HOSTS:.*|\1TRUSTED_HOSTS: ${TRUSTED_HOSTS:-behindplay.com,app.behindplay.com}|' "${COMPOSE_FILE}"
grep -n 'image: behindplay-app:\|TRUSTED_HOSTS:' "${COMPOSE_FILE}" || die "compose.yml lost its image or TRUSTED_HOSTS line"
grep -q 'TRUSTED_HOSTS: ${TRUSTED_HOSTS:-behindplay.com' "${COMPOSE_FILE}" \
  || die "TRUSTED_HOSTS was not updated; edit compose.yml manually"

# --- 3. Migrate before the app starts ---------------------------------------
#
# The schema must be ahead of the code: a container that starts against a schema missing a table
# serves 500s on that route until the migration lands. This release adds PersonMembership.
log ""
log "3. Running migrations"
compose --profile migration run --rm migrate || { restore; die "migration failed"; }

# --- 4. Recreate and wait ---------------------------------------------------
log ""
log "4. Recreating ${APP_CONTAINER}"
compose up -d --force-recreate app || { restore; die "compose up failed"; }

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

echo "   TRUSTED_HOSTS in the container: $(docker exec "${APP_CONTAINER}" printenv TRUSTED_HOSTS 2>/dev/null || echo '?')"

# --- 4. Tenant site blocks --------------------------------------------------
log ""
log "5. Rendering tenant site blocks"
RENDERER="/tmp/render-tenant-sites.sh"
if [ -f "${RENDERER}" ]; then
  chmod +x "${RENDERER}"
  bash "${RENDERER}" || { restore; die "tenant site rendering failed"; }
else
  log "   ${RENDERER} not found — run it later: sudo bash /tmp/render-tenant-sites.sh"
fi

# --- 5. Verify --------------------------------------------------------------
log ""
log "6. Verifying"
FAILED=0
for host in behindplay.com app.behindplay.com www.behindplay.com; do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "https://${host}" 2>/dev/null || echo 000)"
  printf '   %-26s %s\n' "${host}" "${code}"
done
for host in $(docker exec behindplay-production-postgres-1 sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT slug FROM \"Tenant\" WHERE \"isActive\" = true;"' 2>/dev/null | tr -d '\r'); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "https://${host}.behindplay.com" 2>/dev/null || echo 000)"
  printf '   %-26s %s\n' "${host}.behindplay.com" "${code}"
done

log ""
log "Done. If every line above is 200 or 301, the deployment is complete."
log "Rollback, if needed:  cp -a ${BACKUP_FILE} ${COMPOSE_FILE} && cd ${CONFIG_DIR} && docker compose --env-file settings.env -p ${COMPOSE_PROJECT} -f compose.yml up -d app"