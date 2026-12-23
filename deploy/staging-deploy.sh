#!/bin/bash

# Behind the Play - Staging Deployment Script
# Deploy to VPS at 157.173.99.159

set -e

# Configuration
VPS_IP="157.173.99.159"
VPS_USER="deploy"
APP_NAME="behind-the-play"
APP_PORT="3000"
APP_DIR="/opt/$APP_NAME"
BACKUP_DIR="/opt/backups/$APP_NAME"

# Colors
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

log "Starting staging deployment to $VPS_IP..."

# Step 1: Create backup of current deployment
log "Creating backup of current deployment..."
ssh $VPS_USER@$VPS_IP "mkdir -p $BACKUP_DIR && tar -czf $BACKUP_DIR/$(date +%Y%m%d-%H%M%S).tar.gz -C $APP_DIR ." || warn "Backup failed - continuing anyway"

# Step 2: Transfer new build
log "Transferring new build to VPS..."
rsync -avz --delete ./dist/ $VPS_USER@$VPS_IP:$APP_DIR/

# Step 3: Install dependencies on VPS
log "Installing dependencies on VPS..."
ssh $VPS_USER@$VPS_IP "cd $APP_DIR && npm ci --production"

# Step 4: Configure environment
log "Configuring environment variables..."
ssh $VPS_USER@$VPS_IP "cat > $APP_DIR/.env << 'EOF'
NODE_ENV=production
PORT=$APP_PORT
DATABASE_URL=postgresql://user:password@localhost:5432/behind_the_play
REDIS_URL=redis://localhost:6379
JWT_SECRET=change-me-to-a-32-character-secret-key-here
SENDGRID_API_KEY=your-sendgrid-api-key-here
SENDGRID_FROM_EMAIL=no-reply@behindtheplay.com
ADMIN_INITIAL_PASSWORD=change-me-123!
EOF"

# Step 5: Restart service
log "Restarting application service..."
ssh $VPS_USER@$VPS_IP "sudo systemctl restart $APP_NAME"

# Step 6: Verify health check
log "Verifying health check endpoint..."
HEALTH_CHECK=$(curl -s -o /dev/null -w "%{http_code}" http://$VPS_IP:3000/api/health)
if [ "$HEALTH_CHECK" = "200" ]; then
  log "✅ Deployment successful! Application is healthy."
  log "Access staging at: https://staging.behindtheplay.com"
else
  error "❌ Health check failed. Status code: $HEALTH_CHECK"
fi

log "Deployment complete!"
