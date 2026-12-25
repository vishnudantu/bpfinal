#!/usr/bin/env bash
# Export Behindplay release images to archive with checksum
# Usage: ./export-release.sh <commit-sha>

set -euo pipefail

COMMIT="${1:-52ca4d5}"
SHORT_SHA="${COMMIT:0:7}"
RELEASE_DIR="/tmp/behindplay-release-$SHORT_SHA"
ARCHIVE="$RELEASE_DIR/behindplay-$SHORT_SHA.tar.gz"

echo "=== Exporting Behindplay Release $SHORT_SHA ==="

mkdir -p "$RELEASE_DIR"

echo "Exporting images..."
docker save "behindplay-app:$COMMIT" "behindplay-migrate:$SHORT_SHA" | gzip > "$ARCHIVE"

echo "Calculating SHA256..."
cd "$RELEASE_DIR"
sha256sum "behindplay-$SHORT_SHA.tar.gz" > checksum.txt

echo ""
echo "=== Export Complete ==="
echo "Archive: $ARCHIVE"
echo "Size: $(du -h "$ARCHIVE" | cut -f1)"
echo "Checksum: $(cat checksum.txt)"
echo ""
echo "Transfer to VPS:"
echo "  scp $ARCHIVE $RELEASE_DIR/checksum.txt vishnu@157.173.99.159:/tmp/"
