#!/bin/bash

# Behind The Play Backup Script
# Backs up PostgreSQL databases for staging and production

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

# Configuration
BACKUP_DIR="/srv/behindtheplay/backups"
STAGING_DB="btp_staging"
PRODUCTION_DB="btp_production"
RETENTION_DAYS=30
ENCRYPTION_KEY_FILE="/srv/behindtheplay/shared/backup-key.gpg"

# Create backup directory
mkdir -p "$BACKUP_DIR/staging" "$BACKUP_DIR/production"

# Generate timestamp
TIMESTAMP=$(date +%Y%m%d-%H%M%S)

log "Starting PostgreSQL backups for staging and production..."

# Backup staging database
log "Backing up staging database ($STAGING_DB)..."
docker compose -f /srv/behindtheplay/compose.staging.yml --project-name btp-staging exec postgres pg_dump -U btp_staging "$STAGING_DB" > "$BACKUP_DIR/staging/$STAGING_DB-$TIMESTAMP.sql"
gzip "$BACKUP_DIR/staging/$STAGING_DB-$TIMESTAMP.sql"

# Backup production database (if running)
if docker compose -f /srv/behindtheplay/compose.production.yml --project-name btp-production ps | grep -q 'Up'; then
  log "Backing up production database ($PRODUCTION_DB)..."
  docker compose -f /srv/behindtheplay/compose.production.yml --project-name btp-production exec postgres pg_dump -U btp_production "$PRODUCTION_DB" > "$BACKUP_DIR/production/$PRODUCTION_DB-$TIMESTAMP.sql"
  gzip "$BACKUP_DIR/production/$PRODUCTION_DB-$TIMESTAMP.sql"
else
  warn "Production not running — skipping production backup"
fi

# Encrypt backups if key exists
if [ -f "$ENCRYPTION_KEY_FILE" ]; then
  log "Encrypting backups with GPG..."
  for backup in "$BACKUP_DIR"/*/"*.sql.gz"; do
    if [ -f "$backup" ]; then
      gpg --batch --yes --encrypt --recipient-file "$ENCRYPTION_KEY_FILE" "$backup"
      rm "$backup"
    fi
  done
fi

# Apply retention policy
log "Applying $RETENTION_DAYS-day retention policy..."
find "$BACKUP_DIR/staging" -name "*.sql.gz*" -type f -mtime +$RETENTION_DAYS -delete
find "$BACKUP_DIR/production" -name "*.sql.gz*" -type f -mtime +$RETENTION_DAYS -delete

log "✅ Backups completed successfully!"
log "Staging backup: $BACKUP_DIR/staging/$STAGING_DB-$TIMESTAMP.sql.gz"
log "Production backup: $BACKUP_DIR/production/$PRODUCTION_DB-$TIMESTAMP.sql.gz"