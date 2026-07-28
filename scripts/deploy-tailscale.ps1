[CmdletBinding()]
param(
  [ValidateRange(1, 65535)]
  [int]$HttpsPort = 8449,

  [ValidateRange(1, 65535)]
  [int]$AppPort = 3210
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "docker command was not found."
}

if (-not (Get-Command tailscale -ErrorAction SilentlyContinue)) {
  throw "tailscale command was not found."
}

$tailscaleStatus = tailscale status --json | ConvertFrom-Json
if ($tailscaleStatus.BackendState -ne "Running") {
  throw "Tailscale is not connected. Connect this machine to your tailnet first."
}

Write-Host "Building and starting RE:VOICE..."
$env:REVOICE_HOST_PORT = $AppPort.ToString()
docker compose up -d --build --wait
if ($LASTEXITCODE -ne 0) {
  throw "docker compose deployment failed."
}

$health = Invoke-RestMethod "http://127.0.0.1:$AppPort/api/health"
if (-not $health.ok -or -not $health.keyConfigured) {
  throw "The app is unhealthy or OPENAI_API_KEY is not configured."
}

Write-Host "Publishing the local container through Tailscale Serve..."
tailscale serve --bg --https=$HttpsPort "http://127.0.0.1:$AppPort"
if ($LASTEXITCODE -ne 0) {
  throw "tailscale serve configuration failed."
}

$dnsName = $tailscaleStatus.Self.DNSName.TrimEnd(".")
$url = "https://${dnsName}:$HttpsPort/"

Write-Host ""
Write-Host "RE:VOICE is available inside your tailnet:"
Write-Host $url
Write-Host ""
Write-Host "Container status:"
docker compose ps
Write-Host ""
Write-Host "Tailscale Serve status:"
tailscale serve status
