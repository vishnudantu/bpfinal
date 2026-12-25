#!/usr/bin/env bash
# Behindplay Deployment Script - Release 52ca4d5
# Usage: ./deploy-release.sh [staging|production]

set -euo pipefail

RELEASE="52ca4d5"
COMMIT="52ca4d5f9c1f9810df4a820e077c846138a6ddf5"
TARGET="${1:-staging}"

echo "=== Behindplay Deployment ==="
echo "Release: $RELEASE"
echo "Commit: $COMMIT"
echo "Target: $TARGET"
echo ""

if [ "$TARGET" = "staging" ]; then
    COMPOSE_PROJECT="behindplay-maidan-347316c"
    PORT="3003"
    CONFIG_DIR="/home/vishnu/deployments/behindplay/staging/maidan-347316c"
elif [ "$TARGET" = "production" ]; then
    COMPOSE_PROJECT="behindplay-production"
    PORT="3002"
    CONFIG_DIR="/srv/behindtheplay/production/config/private-v1"
else
    echo "Error: Invalid target. Use 'staging' or 'production'."
    exit 1
fi

echo "Step 1: Loading Docker images..."
docker load -i /tmp/behindplay-$RELEASE.tar.gz

echo "Step 2: Backing up database..."
BACKUP_FILE="$CONFIG_DIR/backup-$(date +%Y%m%d-%H%M%S).sql.gz"
docker exec $COMPOSE_PROJECT-postgres-1 pg_dump -U btp_owner -d behindplay | gzip > "$BACKUP_FILE"
echo "Backup created: $BACKUP_FILE"

echo "Step 3: Running migrations..."
cd "$CONFIG_DIR"
docker compose -p $COMPOSE_PROJECT -f compose.maidan.yml --profile migration run --rm migrate

echo "Step 4: Updating compose file with new image..."
sed -i "s|behindplay-app:.*|behindplay-app:$COMMIT|g" compose.maidan.yml

echo "Step 5: Restarting services..."
docker compose -p $COMPOSE_PROJECT -f compose.maidan.yml up -d app

echo "Step 6: Verifying health..."
sleep 10
curl -f http://127.0.0.1:$PORT/api/health || {
    echo "Health check failed!"
    echo "Rolling back..."
    docker compose -p $COMPOSE_PROJECT -f compose.maidan.yml down
    docker exec $COMPOSE_PROJECT-postgres-1 psql -U btp_owner -d behindplay < "$BACKUP_FILE"
    exit 1
}

echo ""
echo "=== Deployment Complete ==="
echo "Release $RELEASE deployed to $TARGET"
echo "Health check: http://127.0.0.1:$PORT/api/health"
echo ""
echo "Backup location: $BACKUP_FILE"
echo "To rollback: docker compose -p $COMPOSE_PROJECT -f compose.maidan.yml down && docker exec $COMPOSE_PROJECT-postgres-1 psql -U btp_owner -d behindplay < $BACKUP_FILE"
