#!/usr/bin/env bash
# Enable on-demand TLS for tenant subdomains ({tenant}.behindplay.com).
#
# Run on the production VPS as root:  sudo ./enable-tenant-tls.sh
#
# The script refuses to change Caddy until the application's ask endpoint has been proven to
# answer it. That ordering matters: a malformed ask URL fails the whole Caddyfile, which takes
# every site on the host down — including the apex and app hosts that are working today.

set -euo pipefail

PLATFORM_DOMAIN="${PLATFORM_DOMAIN:-behindplay.com}"
CADDYFILE="/etc/caddy/Caddyfile"
SITE_FILE="/etc/caddy/sites-enabled/tenant-on-demand.caddy"
PROBE_DOMAIN="zzz-not-a-tenant.${PLATFORM_DOMAIN}"
ASK_PATH="/api/platform/tls-ask"

log() { printf '%s\n' "$*"; }
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

if [ "$(id -u)" -ne 0 ]; then
  fail "run as root: sudo $0"
fi

# ---------------------------------------------------------------------------
# 1. Find the running application container.
# ---------------------------------------------------------------------------
log "Step 1: finding the running application"
# Both environments run on this host, so prefer the production app when naming it.
APP_ROW="$(docker ps --format '{{.Names}}\t{{.Image}}' \
  | grep -i production | grep -iE 'app|web' | head -1 || true)"
if [ -z "${APP_ROW}" ]; then
  APP_ROW="$(docker ps --format '{{.Names}}\t{{.Image}}' | grep -iE 'app|web' | head -1 || true)"
fi
[ -n "${APP_ROW}" ] || fail "no running application container found"
APP_CONTAINER="${APP_ROW%%$'\t'*}"
APP_IMAGE="${APP_ROW##*$'\t'}"
log "  ${APP_CONTAINER} (${APP_IMAGE})"

# ---------------------------------------------------------------------------
# 2. Find the loopback port Caddy should ask, and prove the endpoint answers.
#
#    The published port is not known in advance (it has differed between
#    deployments), so every candidate the live Caddy config mentions is probed.
#    This probe, not a filesystem check, is what proves the endpoint is there:
#    an older image can carry a tls-ask directory whose handler reads a path
#    param and answers a query request with Next.js's own 404. A reachable
#    handler replies with JSON carrying a "reason" key; a wrong port refuses the
#    connection outright.
# ---------------------------------------------------------------------------
log ""
log "Step 2: locating the ask endpoint"

CANDIDATES="$(grep -hoE 'reverse_proxy[[:space:]]+127\.0\.0\.1:[0-9]+' \
  "${CADDYFILE}" /etc/caddy/sites-enabled/*.caddy 2>/dev/null \
  | grep -oE '[0-9]+$' | sort -u || true)"

APP_PORT=""
for candidate in ${CANDIDATES}; do
  body="$(curl -s -m 5 "http://127.0.0.1:${candidate}${ASK_PATH}?domain=${PROBE_DOMAIN}" || true)"
  case "${body}" in
    *'"reason"'*)
      APP_PORT="${candidate}"
      log "  found on 127.0.0.1:${candidate} -> ${body}"
      break
      ;;
  esac
done

if [ -z "${APP_PORT}" ]; then
  fail "no local port served ${ASK_PATH}?domain=… (checked: ${CANDIDATES:-none}).
       ${APP_CONTAINER} is running ${APP_IMAGE:-an unknown image}. Deploy the image
       that contains the query-string ask endpoint, then re-run this script."
fi

ASK_URL="http://127.0.0.1:${APP_PORT}${ASK_PATH}"

# ---------------------------------------------------------------------------
# 3. Back up what is there now.
# ---------------------------------------------------------------------------
log ""
log "Step 3: backing up"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_FILE="/etc/caddy/Caddyfile.bak.${STAMP}"
cp -a "${CADDYFILE}" "${BACKUP_FILE}"
[ -d /etc/caddy/sites-enabled ] || mkdir -p /etc/caddy/sites-enabled
log "  ${BACKUP_FILE}"

# ---------------------------------------------------------------------------
# 4. Put on_demand_tls in the GLOBAL options block.
#
#    `ask` is not a subdirective of `tls`; Caddy rejects it there. The block is
#    rewritten rather than appended so re-running this script cannot stack
#    duplicates, and any other global option is left untouched.
# ---------------------------------------------------------------------------
log ""
log "Step 4: writing the global options block"

TMP_FILE="$(mktemp)"
if awk -v askurl="${ASK_URL}" '
  BEGIN { in_block = 0; depth = 0; inserted = 0 }
  in_block {
    opens = gsub(/{/, "&"); closes = gsub(/}/, "&")
    depth += opens - closes
    if (depth <= 0) { in_block = 0 }
    next
  }
  $0 ~ /^[ \t]*on_demand_tls[ \t]*\{/ { in_block = 1; depth = 1; next }
  { print }
  !inserted && $0 ~ /^[ \t]*\{[ \t]*$/ {
    printf "\ton_demand_tls {\n\t\tpermission http %s\n\t}\n", askurl
    inserted = 1
  }
  END { if (!inserted) { exit 3 } }
' "${CADDYFILE}" > "${TMP_FILE}"; then
  :
else
  # No global options block at all: Caddy requires it first, so create one.
  { printf '{\n\ton_demand_tls {\n\t\tpermission http %s\n\t}\n}\n\n' "${ASK_URL}"
    cat "${CADDYFILE}"
  } > "${TMP_FILE}"
fi

grep -q "on_demand_tls" "${TMP_FILE}" || fail "refusing to install a Caddyfile without on_demand_tls"
cp "${TMP_FILE}" "${CADDYFILE}"
rm -f "${TMP_FILE}"
sed -n '1,12p' "${CADDYFILE}"

# ---------------------------------------------------------------------------
# 5. Install the wildcard tenant site.
# ---------------------------------------------------------------------------
log ""
log "Step 5: installing ${SITE_FILE}"

if [ -f "${SITE_FILE}" ]; then
  log "  already present, leaving it in place"
else
  # Re-enable the copy this feature previously installed under another name.
  DISABLED="$(ls /etc/caddy/sites-enabled/*tenant*.caddy.disabled 2>/dev/null | head -1 || true)"
  if [ -n "${DISABLED}" ]; then
    sed "s|127.0.0.1:[0-9]\+|127.0.0.1:${APP_PORT}|" "${DISABLED}" > "${SITE_FILE}"
    log "  re-enabled from ${DISABLED}"
  else
    cat > "${SITE_FILE}" <<EOF
*.${PLATFORM_DOMAIN} {
	tls {
		on_demand
	}

	reverse_proxy 127.0.0.1:${APP_PORT} {
		header_up -X-Forwarded-Host
		header_up X-Forwarded-Proto {scheme}
	}

	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Content-Type-Options "nosniff"
		X-Frame-Options "SAMEORIGIN"
		-Server
	}

	encode gzip
}
EOF
    log "  written"
  fi
fi

# ---------------------------------------------------------------------------
# 6. Validate before reloading. A config that does not parse is never loaded.
# ---------------------------------------------------------------------------
log ""
log "Step 6: validating"
if ! caddy validate --config "${CADDYFILE}" --adapter caddyfile; then
  cp -a "${BACKUP_FILE}" "${CADDYFILE}"
  fail "validation failed; ${CADDYFILE} restored from ${BACKUP_FILE}"
fi

log ""
log "Step 7: reloading Caddy"
systemctl reload caddy
sleep 3
systemctl is-active caddy >/dev/null || fail "caddy is not active after reload"
log "  caddy active"

log ""
log "Done. Tenant subdomains now provision on first request."
log ""
log "  check a tenant:   curl -sI https://<slug>.${PLATFORM_DOMAIN}"
log "  watch issuance:   journalctl -u caddy -f"
log "  ask endpoint:     curl -s '${ASK_URL}?domain=<slug>.${PLATFORM_DOMAIN}'"
log ""
log "To roll back:"
log "  cp -a ${BACKUP_FILE} ${CADDYFILE} && rm -f ${SITE_FILE} && systemctl reload caddy"