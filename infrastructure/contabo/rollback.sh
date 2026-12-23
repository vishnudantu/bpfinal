#!/bin/bash

# Behind The Play Rollback Script
# Rolls back to previous Docker image and release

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
if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <staging|production>"
  echo "Example: $0 staging"
  exit 1
fi

ENVIRONMENT="$1"

if [[ "$ENVIRONMENT" != "staging" && "$ENVIRONMENT" != "production" ]]; then
  error "Environment must be 'staging' or 'production'"
fi

# Determine compose file and project name
if [ "$ENVIRONMENT" = "staging" ]; then
  COMPOSE_FILE="/srv/behindtheplay/compose.staging.yml"
  PROJECT_NAME="btp-staging"
  PORT="3102"
else
  COMPOSE_FILE="/srv/behindtheplay/compose.production.yml"
  PROJECT_NAME="btp-production"
  PORT="3101"
fi

log "Starting rollback for $ENVIRONMENT environment..."

# Get current image ID
CURRENT_IMAGE=$(docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" images | grep 'app' | awk '{print $5}')
if [ -z "$CURRENT_IMAGE" ]; then
  error "No current app image found"
fi

# List previous images (excluding current)
PREVIOUS_IMAGES=$(docker images --format "{{.ID}} {{.Tag}}" | grep 'behind-the-play' | grep -v "$CURRENT_IMAGE" | head -n 1 | awk '{print $1}')
if [ -z "$PREVIOUS_IMAGES" ]; then
  error "No previous images found for rollback"
fi

# Stop current services
log "Stopping current services..."
docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" down

# Pull previous image
log "Pulling previous image..."
docker pull "$PREVIOUS_IMAGES"

# Update docker-compose.yml to use previous image
log "Updating compose file to use previous image..."
sed -i "s/image:.*/image: $PREVIOUS_IMAGES/g" "$COMPOSE_FILE"

# Start services with previous image
log "Starting services with previous image..."
docker compose -f "$COMPOSE_FILE" --project-name "$PROJECT_NAME" up -d --remove-orphans

# Wait for health check
log "Waiting for application to become healthy..."
for i in {1..60}; do
  if curl -s --head --fail http://localhost:$PORT/api/health &> /dev/null; then
    log "✅ Rollback successful!"
    log "Current image: $PREVIOUS_IMAGES"
    exit 0
  fi
  sleep 2
  if [ $i -eq 60 ]; then
    error "❌ Application did not become healthy after 2 minutes"
  fi
done