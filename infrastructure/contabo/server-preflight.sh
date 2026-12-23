#!/bin/bash

# Behind The Play Server Preflight Check
# Run on VPS before deployment

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log() {
  echo -e "${GREEN}[INFO]${NC} $1"
}

error() {
  echo -e "${RED}[ERROR]${NC} $1"
  exit 1
}

warn() {
  echo -e "${YELLOW}[WARN]${NC} $1"
}

log "Running preflight checks for Behind The Play..."

# Check Docker and Compose
if ! command -v docker &> /dev/null; then
  error "Docker is not installed"
fi

if ! command -v docker-compose &> /dev/null; then
  error "Docker Compose is not installed"
fi

# Check Caddy
if ! command -v caddy &> /dev/null; then
  error "Caddy is not installed"
fi

# Check Caddy configuration directory
if [ ! -d "/etc/caddy/sites-enabled" ]; then
  error "/etc/caddy/sites-enabled does not exist"
fi

# Check firewall
if ! command -v ufw &> /dev/null; then
  warn "UFW firewall not installed (but not required)"
else
  if ! sudo ufw status | grep -q 'Status: active'; then
    warn "UFW firewall is inactive"
  fi
fi

# Check DNS resolution
if ! dig +short staging.behindtheplay.com | grep -q '157.173.99.159'; then
  warn "DNS for staging.behindtheplay.com not yet pointing to 157.173.99.159"
fi

if ! dig +short app.behindtheplay.com | grep -q '157.173.99.159'; then
  warn "DNS for app.behindtheplay.com not yet pointing to 157.173.99.159"
fi

log "✅ All preflight checks passed!"
log "You may now deploy staging with:"
log "  cd /srv/behindtheplay && docker compose -f compose.staging.yml --project-name btp-staging up -d --remove-orphans"