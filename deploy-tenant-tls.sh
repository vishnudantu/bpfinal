#!/usr/bin/env bash
# Deploy the image carrying the corrected tenant TLS ask endpoint, then enable on-demand TLS.
#
# Run on the production VPS as root:
#   sudo ./deploy-tenant-tls.sh
#
# Nothing here touches the database: the change is an API route and Caddy configuration only.
# If the new container does not come up healthy, or the ask endpoint does not answer, the
# previous image is put back before the script stops.

set -euo pipefail

IMAGE_TAG="7995e5f"
NEW_IMAGE="behindplay-app:${IMAGE_TAG}"
TARBALL="/tmp/behindplay-app-${IMAGE_TAG}.tar.gz"

COMPOSE_PROJECT="behindplay-production"
CONFIG_DIR="/srv/behindtheplay/production/config/private-v1"
COMPOSE_FILE="${CONFIG_DIR}/compose.yml"
ENV_FILE="${CONFIG_DIR}/settings.env"
APP_CONTAINER="${COMPOSE_PROJECT}-app-1"

ASK_PATH="/api/platform/tls-ask"
PROBE_DOMAIN="zzz-not-a-tenant.behindplay.com"
HEALTH_TIMEOUT_SECONDS=180

log() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root: sudo $0"
[ -f "${TARBALL}" ] || die "missing ${TARBALL}"
[ -f "${COMPOSE_FILE}" ] || die "missing ${COMPOSE_FILE}"

compose() {
  ( cd "${CONFIG_DIR}" && docker compose --env-file "${ENV_FILE}" -p "${COMPOSE_PROJECT}" \
      -f compose.yml "$@" )
}

# --- 0. Record what is running now, so it can be put back -------------------
OLD_IMAGE="$(docker inspect "${APP_CONTAINER}" --format '{{.Config.Image}}' 2>/dev/null || echo '')"
[ -n "${OLD_IMAGE}" ] || die "cannot inspect ${APP_CONTAINER}; is production running?"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_FILE="${CONFIG_DIR}/compose.yml.bak.${STAMP}"
cp -a "${COMPOSE_FILE}" "${BACKUP_FILE}"
log "Current app image: ${OLD_IMAGE}"
log "Compose backup:    ${BACKUP_FILE}"

restore_previous() {
  log ""
  log "Restoring ${OLD_IMAGE}"
  sed -i "s|image: ${NEW_IMAGE}|image: ${OLD_IMAGE}|" "${COMPOSE_FILE}" || true
  compose up -d app || true
  sleep 10
  docker ps --filter "name=${APP_CONTAINER}" --format '{{.Names}} {{.Image}} {{.Status}}' || true
}

# --- 1. Load the image ------------------------------------------------------
log ""
log "1. Loading ${NEW_IMAGE}"
gunzip -c "${TARBALL}" | docker load || die "failed to load ${TARBALL}"
docker image inspect "${NEW_IMAGE}" >/dev/null || die "${NEW_IMAGE} is not present after load"

# --- 2. Point compose at it and recreate the app container ------------------
log ""
log "2. Recreating ${APP_CONTAINER}"
sed -i "s|image: behindplay-app:[^[:space:]]*|image: ${NEW_IMAGE}|" "${COMPOSE_FILE}"
grep -n 'image: behindplay-app:' "${COMPOSE_FILE}" || die "compose still references no app image"
compose up -d app || { restore_previous; die "compose up failed"; }

# --- 3. Wait for the container to report healthy ----------------------------
log ""
log "3. Waiting for health (up to ${HEALTH_TIMEOUT_SECONDS}s)"
deadline=$(( $(date +%s) + HEALTH_TIMEOUT_SECONDS ))
status=""
while [ "$(date +%s)" -lt "${deadline}" ]; do
  status="$(docker inspect "${APP_CONTAINER}" --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' 2>/dev/null || echo unknown)"
  case "${status}" in
    healthy|running) log "   ${status}"; break ;;
    exited|dead)     restore_previous; die "container ${status}" ;;
  esac
  sleep 5
done

if [ "${status}" != "healthy" ] && [ "${status}" != "running" ]; then
  docker logs --tail 40 "${APP_CONTAINER}" || true
  restore_previous
  die "container never became healthy (last status: ${status})"
fi

# --- 4. Prove the ask endpoint answers before Caddy is asked to use it ------
log ""
log "4. Probing ${ASK_PATH}"
APP_PORT=""
CANDIDATES="$(grep -hoE 'reverse_proxy[[:space:]]+127\.0\.0\.1:[0-9]+' \
  /etc/caddy/Caddyfile /etc/caddy/sites-enabled/*.caddy 2>/dev/null \
  | grep -oE '[0-9]+$' | sort -u || true)"

for candidate in ${CANDIDATES}; do
  body="$(curl -s -m 5 "http://127.0.0.1:${candidate}${ASK_PATH}?domain=${PROBE_DOMAIN}" || true)"
  case "${body}" in
    # The endpoint answered, but its lookup threw. It is reachable and useless: it refuses
    # every tenant, so no certificate would ever issue. This is the failure that reached
    # production, and it carries a "reason" key too — it must not pass on the shape alone.
    *'"reason":"lookup_failed"'*)
      docker logs --tail 40 "${APP_CONTAINER}" 2>&1 | grep -m 3 -A 4 "TLS ask lookup failed" || true
      restore_previous
      die "the endpoint is reachable but its lookup faults: ${body}"
      ;;
    *'"reason"'*)
      APP_PORT="${candidate}"; log "   127.0.0.1:${candidate} -> ${body}"; break ;;
  esac
done

if [ -z "${APP_PORT}" ]; then
  docker logs --tail 40 "${APP_CONTAINER}" || true
  restore_previous
  die "the ask endpoint did not answer on any of: ${CANDIDATES:-no ports found}"
fi

log ""
log "Deploy verified. Main domains are unaffected throughout."
log ""

# --- 5. Enable the Caddy side -----------------------------------------------
ENABLE_SCRIPT="/tmp/enable-tenant-tls.sh"
if [ ! -f "${ENABLE_SCRIPT}" ]; then
  die "missing ${ENABLE_SCRIPT}. Copy it to the VPS and re-run step 5 manually."
fi
chmod +x "${ENABLE_SCRIPT}"
log "5. Enabling on-demand TLS"
"${ENABLE_SCRIPT}"

log ""
log "Done. Test a tenant subdomain:"
log "  curl -sI https://<slug>.behindplay.com"
log "  journalctl -u caddy -f"