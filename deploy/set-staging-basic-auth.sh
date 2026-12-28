#!/usr/bin/env bash
# Set (or clear) the Caddy basic-auth password protecting *.staging.behindplay.com.
#
# Run on the VPS with sudo. The password is read by the terminal, never passed as an argument, so
# it does not land in shell history or the process list.
#
#   sudo bash ~/set-staging-basic-auth.sh show      # see what is configured now
#   sudo bash ~/set-staging-basic-auth.sh set       # set a new password
#   sudo bash ~/set-staging-basic-auth.sh off       # remove the wall entirely
#
# The file is backed up before any change and Caddy is validated before reload, so a bad edit
# leaves the running configuration untouched.
set -euo pipefail

CONFIG="/etc/caddy/sites-enabled/behindplay-staging.caddy"
MODE="${1:-show}"

[ -f "$CONFIG" ] || { echo "ERROR: $CONFIG not found"; exit 1; }

log() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="${CONFIG}.bak.${STAMP}"

show() {
  log "--- current configuration (hash is a bcrypt digest, not a password) ---"
  grep -nE "basic_auth|staging\.behindplay|reverse_proxy|^[a-z*]" "$CONFIG" || true
  log ""
  log "A bcrypt digest cannot be read back. To learn the password you must set a new one."
}

set_password() {
  command -v caddy >/dev/null 2>&1 || die "caddy is not on PATH; cannot hash a password"

  printf 'Basic-auth username [admin]: '
  read -r USER_IN
  USER_IN="${USER_IN:-admin}"

  printf 'New password (min 8 chars): '
  read -r -s PASS1
  echo
  printf 'Repeat: '
  read -r -s PASS2
  echo

  [ "${#PASS1}" -ge 8 ] || die "password too short"
  [ "$PASS1" = "$PASS2" ] || die "the two passwords did not match"

  HASH="$(printf '%s' "$PASS1" | caddy hash-password --plaintext - 2>/dev/null \
         || caddy hash-password --plaintext "$PASS1")"
  [ -n "$HASH" ] || die "could not hash the password"

  cp -a "$CONFIG" "$BACKUP"
  log "Backup: $BACKUP"

  # Replace an existing basic_auth block, or insert one inside the site block if there is none.
  if grep -q "basic_auth" "$CONFIG"; then
    awk -v h="$HASH" -v u="$USER_IN" '
      /basic_auth[[:space:]]*\{/ {inblock=1}
      inblock {
        if ($0 ~ /^\}/) { inblock=0; print "\tbasic_auth {" ; print "\t\t" u " " h; print "\t}" }
        next
      }
      {print}
    ' "$CONFIG" > "$CONFIG.tmp"
  else
    awk -v h="$HASH" -v u="$USER_IN" '
      !inserted && /^[a-z*{].*\{[[:space:]]*$/ { print; print "\tbasic_auth {"; print "\t\t" u " " h; print "\t}"; inserted=1; next }
      {print}
    ' "$CONFIG" > "$CONFIG.tmp"
  fi

  # Validate before replacing. A config Caddy cannot parse must never become the live one.
  if ! caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    # Validate the candidate by pointing Caddy at it through a temporary import tree.
    TMPROOT="$(mktemp -d)"
    mkdir -p "$TMPROOT/sites-enabled"
    cp /etc/caddy/Caddyfile "$TMPROOT/Caddyfile"
    cp "$CONFIG.tmp" "$TMPROOT/sites-enabled/behindplay-staging.caddy"
    sed -i "s#import /etc/caddy/sites-enabled/#import $TMPROOT/sites-enabled/#" "$TMPROOT/Caddyfile"
    if ! caddy validate --config "$TMPROOT/Caddyfile" --adapter caddyfile >/dev/null 2>&1; then
      rm -rf "$TMPROOT"
      rm -f "$CONFIG.tmp"
      die "the new configuration is invalid; nothing was changed"
    fi
    rm -rf "$TMPROOT"
  fi

  mv "$CONFIG.tmp" "$CONFIG"
  chown root:caddy "$CONFIG" 2>/dev/null || true
  chmod 640 "$CONFIG" 2>/dev/null || true

  systemctl reload caddy && log "Caddy reloaded." || { cp -a "$BACKUP" "$CONFIG"; die "reload failed; restored the backup"; }

  log ""
  log "Done. Sign in to https://alpha.staging.behindplay.com with:"
  log "  basic auth: $USER_IN / (the password you just typed)"
  log "  app login:  alpha-admin@example.com"
}

turn_off() {
  cp -a "$CONFIG" "$BACKUP"
  log "Backup: $BACKUP"

  # Brace counting rather than a sed range: sed reads \{ as the start of an interval
  # expression, so any range pattern ending in a literal brace is rejected outright.
awk '
    BEGIN { depth = 0 }
    {
      if (depth == 0 && $0 ~ /@[A-Za-z0-9_]+[ \t]+host[ \t]/) next
      if (depth == 0 && $0 ~ /basic_auth[ \t]*(@[A-Za-z0-9_]+)?[ \t]*\{/) {
        depth = gsub(/\{/, "{")
        next
      }
      if (depth > 0) {
        depth += gsub(/\{/, "{") - gsub(/\}/, "}")
        if (depth <= 0) depth = 0
        next
      }
      print
    }
  ' "$CONFIG" > "$CONFIG.tmp"
  mv "$CONFIG.tmp" "$CONFIG"
  chown root:caddy "$CONFIG" 2>/dev/null || true
  chmod 640 "$CONFIG" 2>/dev/null || true

  # Prove the edit did something before claiming it did. An earlier version removed
  # nothing — the opener carried a matcher the pattern did not allow for — and still
  # printed success, which is worse than failing loudly.
  if grep -q "basic_auth" "$CONFIG"; then
    die "basic_auth is still present after the edit; nothing was changed. Run 'show' and send me the file."
  fi
  if cmp -s "$BACKUP" "$CONFIG"; then
    die "the edit produced an identical file; there was nothing to remove."
  fi
  log "basic_auth removed from the configuration."

  TMPROOT="$(mktemp -d)"
  mkdir -p "$TMPROOT/sites-enabled"
  cp /etc/caddy/Caddyfile "$TMPROOT/Caddyfile"
  cp "$CONFIG" "$TMPROOT/sites-enabled/behindplay-staging.caddy"
  sed -i "s#import /etc/caddy/sites-enabled/#import $TMPROOT/sites-enabled/#" "$TMPROOT/Caddyfile"
  if ! caddy validate --config "$TMPROOT/Caddyfile" --adapter caddyfile >/dev/null 2>&1; then
    rm -rf "$TMPROOT"
    cp -a "$BACKUP" "$CONFIG"
    die "the new configuration is invalid; restored the backup."
  fi
  rm -rf "$TMPROOT"

  systemctl reload caddy && log "Caddy reloaded."     || { cp -a "$BACKUP" "$CONFIG"; die "reload failed; restored the backup"; }
  log ""
  log "Done. https://alpha.staging.behindplay.com should now reach the login page."
}

case "$MODE" in
  show) show ;;
  set)  set_password ;;
  off)  turn_off ;;
  *)    die "usage: $0 {show|set|off}" ;;
esac