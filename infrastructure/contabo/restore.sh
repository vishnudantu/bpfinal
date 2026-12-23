#!/bin/bash

# Behind The Play Restore Script
# Restores PostgreSQL database from backup to staging or production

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

# Usage
if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <staging|production> <backup-file-path>"
  echo "Example: $0 staging /srv/behindtheplay/backups/staging/btp_staging-20261222-123456.sql.gz"
  exit 1
fi

ENVIRONMENT="$1"
BACKUP_PATH="$2"

if [[ "$ENVIRONMENT" != "staging" && "$ENVIRONMENT" != "production" ]]; then
  error "Environment must be 'staging' or 'production'"
fi

if [ ! -f "$BACKUP_PATH" ]; then
  error "Backup file not found: $BACKUP_PATH"
fi

# Determine database name and compose file
if [ "$ENVIRONMENT" = "staging" ]; then
  DB_NAME="btp_staging"
  COMPOSE_FILE="/srv/behindtheplay/compose.staging.yml"
  PROJECT_NAME="btp-staging"
else
  DB_NAME="btp_production"
  COMPOSE_FILE="/srv/behindtheplay/compose.production.yml"
  PROJECT_NAME="btp-production"
fi

log "Starting restore for $ENVIRONMENT environment..."
log "Using backup: $BACKUP_PATH"

# Check if container is running
if ! docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" ps | grep -q 'Up'; then
  warn "$ENVIRONMENT containers are not running. Starting now..."
  docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" up -d postgres
fi

# Wait for PostgreSQL to be ready
log "Waiting for PostgreSQL to become healthy..."
for i in {1..30}; do
  if docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" exec postgres pg_isready -U btp_staging -d "$DB_NAME" &> /dev/null; then
    break
  fi
  sleep 2
  if [ $i -eq 30 ]; then
    error "PostgreSQL never became ready"
  fi
done

# Decrypt backup if encrypted
if [[ "$BACKUP_PATH" == *.gpg ]]; then
  log "Decrypting GPG-encrypted backup..."
  DECRYPTED_PATH="$(mktemp)"
  gpg --batch --yes --decrypt --output "$DECRYPTED_PATH" "$BACKUP_PATH"
  BACKUP_PATH="$DECRYPTED_PATH"
fi

# Decompress if gzipped
if [[ "$BACKUP_PATH" == *.gz ]]; then
  log "Decompressing backup..."
  DECOMPRESSED_PATH="$(mktemp)"
  gunzip -c "$BACKUP_PATH" > "$DECOMPRESSED_PATH"
  BACKUP_PATH="$DECOMPRESSED_PATH"
fi

# Stop application to prevent writes during restore
log "Stopping application services..."
docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" stop app

# Drop and recreate database
log "Dropping and recreating $DB_NAME database..."
docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" exec postgres dropdb -U btp_staging "$DB_NAME" || true
docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" exec postgres createdb -U btp_staging "$DB_NAME"

# Restore backup
log "Restoring backup into $DB_NAME..."
docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" exec postgres psql -U btp_staging "$DB_NAME" < "$BACKUP_PATH"

# Start application
log "Restarting application services..."
docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" up -d app

# Verify health
log "Verifying application health..."
if curl -s --head --fail http://localhost:3102/api/health &> /dev/null; then
  log "✅ Restore successful! Application is healthy."
else
  error "❌ Health check failed after restore"
fi

# Cleanup temp files
if [ -n "${DECRYPTED_PATH:-}" ] && [ -f "$DECRYPTED_PATH" ]; then
  rm "$DECRYPTED_PATH"
fi
if [ -n "${DECOMPRESSED_PATH:-}" ] && [ -f "$DECOMPRESSED_PATH" ]; then
  rm "$DECOMPRESSED_PATH"
fi