#!/bin/bash

# Behind The Play Health Check Script
# Run on VPS to verify staging deployment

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

log "Running health checks for Behind The Play staging..."

# Check Docker Compose services
if ! docker compose -f /srv/behindtheplay/compose.staging.yml --project-name btp-staging ps | grep -q 'Up'; then
  error "Docker Compose services are not running"
fi

# Check application health endpoint
if ! curl -s --head --fail http://localhost:3102/api/health; then
  error "Application health check failed (http://localhost:3102/api/health)"
fi

# Check Caddy reverse proxy
if ! curl -s --head --fail https://staging.behindtheplay.com/api/health; then
  error "Caddy reverse proxy health check failed (https://staging.behindtheplay.com/api/health)"
fi

# Check PostgreSQL container
if ! docker compose -f /srv/behindtheplay/compose.staging.yml --project-name btp-staging exec postgres psql -U btp_staging -c '\q' &> /dev/null; then
  error "PostgreSQL database is not accessible"
fi

# Check Redis container
if ! docker compose -f /srv/behindtheplay/compose.staging.yml --project-name btp-staging exec redis redis-cli -a change-me-to-a-strong-password ping | grep -q 'PONG'; then
  error "Redis is not accessible"
fi

log "✅ All health checks passed!"
log "Staging is ready at: https://staging.behindtheplay.com"