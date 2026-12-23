# Behind The Play Staging Deployment Script
# Windows PowerShell 5.1 compatible
# Run from C:\cr directory

# Stop on any error
$ErrorActionPreference = "Stop"

Write-Host "🚀 Starting staging deployment to vmi3864415..." -ForegroundColor Green

# Verify prerequisites
if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
  Write-Error "❌ SSH is not available. Install OpenSSH or use PuTTY."
  exit 1
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Error "❌ Docker CLI is not available. Install Docker Desktop."
  exit 1
}

# Build the Docker image locally
Write-Host "📦 Building Docker image for staging..." -ForegroundColor Yellow
try {
  docker build --target runner -t behind-the-play-staging .
} catch {
  Write-Error "❌ Failed to build Docker image: $($_.Exception.Message)"
  exit 1
}

# Transfer files to VPS
Write-Host "📤 Transferring infrastructure files to VPS..." -ForegroundColor Yellow
$scpCommand = 'scp -r .\infrastructure\contabo\* vishnu@157.173.99.159:/srv/behindtheplay/staging/'
try {
  Invoke-Expression $scpCommand
} catch {
  Write-Error "❌ Failed to transfer files: $($_.Exception.Message)"
  exit 1
}

# Deploy via SSH
Write-Host "🛠️  Executing remote deployment..." -ForegroundColor Yellow
$sshCommands = @'
sudo mkdir -p /srv/behindtheplay/staging /srv/behindtheplay/releases /srv/behindtheplay/shared /srv/behindtheplay/backups /srv/behindtheplay/scripts
sudo chown -R vishnu:vishnu /srv/behindtheplay

# Copy infrastructure files
cp -r /srv/behindtheplay/staging/* /srv/behindtheplay/

# Create environment file
cat > /srv/behindtheplay/staging.env << ''EOF'
DATABASE_URL="postgresql://btp_staging:change-me-to-a-strong-password@postgres:5432/btp_staging"
REDIS_URL="redis://redis:6379"
JWT_SECRET="generate-with-openssl-rand-base64-64"
SMTP_HOST="smtp.sendgrid.net"
SMTP_PORT="587"
SMTP_USER="apikey"
SMTP_PASSWORD="your-sendgrid-api-key-here"
SMTP_FROM="no-reply@behindtheplay.com"
ADMIN_INITIAL_PASSWORD="change-me-123!"
POSTGRES_DB=btp_staging
POSTGRES_USER=btp_staging
POSTGRES_PASSWORD=change-me-to-a-strong-password
REDIS_PASSWORD=change-me-to-a-strong-password
NODE_ENV=production
PORT=3000
EOF

# Create Caddy configuration
sudo cp /srv/behindtheplay/staging.caddy /etc/caddy/sites-enabled/staging.behindtheplay.com.caddy
sudo caddy validate --config /etc/caddy/Caddyfile
sudo caddy reload

# Deploy with Docker Compose
cd /srv/behindtheplay && docker compose -f compose.staging.yml --project-name btp-staging up -d --remove-orphans

# Wait for health check
sleep 10
if curl -s --head --fail http://localhost:3102/api/health; then
  echo "✅ Staging deployment successful!"
  echo "Access staging at: https://staging.behindtheplay.com"
else
  echo "❌ Health check failed. Check logs with: docker compose -f compose.staging.yml --project-name btp-staging logs -f"
fi
'@

try {
  ssh vishnu@157.173.99.159 $sshCommands
} catch {
  Write-Error "❌ Remote deployment failed: $($_.Exception.Message)"
  exit 1
}

Write-Host "🎉 Staging deployment complete!" -ForegroundColor Green
Write-Host "Verify at: https://staging.behindtheplay.com" -ForegroundColor Cyan