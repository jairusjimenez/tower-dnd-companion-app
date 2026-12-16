param(
  [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# 1. Load optional .env file
$envFile = Join-Path $PSScriptRoot '.env'
if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith('#')) { return }
    $idx = $line.IndexOf('=')
    if ($idx -le 0) { return }
    $key = $line.Substring(0, $idx).Trim()
    $val = $line.Substring($idx + 1).Trim()
    if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    if ($key) {
      Set-Item -Path "Env:$key" -Value $val
    }
  }
}

$port = if ($env:PORT) { $env:PORT } else { '3456' }
$env:PORT = $port
$env:NODE_ENV = 'production'

if (-not $env:DM_PASSCODE) {
  $env:DM_PASSCODE = 'dm123'
  Write-Host '[Notice] DM_PASSCODE not set in .env -- using default "dm123". Copy .env.example to .env to customize it.' -ForegroundColor Yellow
}

# 2. Locate cloudflared (works even before refreshing PATH)
$cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
$cfPath = if ($cfCmd) {
  $cfCmd.Source
} elseif (Test-Path 'C:\Program Files (x86)\cloudflared\cloudflared.exe') {
  'C:\Program Files (x86)\cloudflared\cloudflared.exe'
} elseif (Test-Path 'C:\Program Files\cloudflared\cloudflared.exe') {
  'C:\Program Files\cloudflared\cloudflared.exe'
} else {
  $null
}

if (-not $cfPath) {
  Write-Host 'cloudflared not found. Install it first with: winget install --id Cloudflare.cloudflared' -ForegroundColor Red
  exit 1
}

# 3. Build production bundle if missing or -Rebuild requested
$serverEntry = Join-Path $PSScriptRoot 'dist\server\src\index.js'
$clientEntry = Join-Path $PSScriptRoot 'dist\client\index.html'
if ($Rebuild -or -not (Test-Path $serverEntry) -or -not (Test-Path $clientEntry)) {
  Write-Host 'Building Tower VTT production bundle...' -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Build failed.' -ForegroundColor Red
    exit $LASTEXITCODE
  }
}

# 4. Start local server (or reuse if already running on $port)
$serverProc = $null
$alreadyRunning = $false
try {
  $null = Invoke-WebRequest -Uri "http://127.0.0.1:$port/health" -UseBasicParsing -TimeoutSec 2
  $alreadyRunning = $true
  Write-Host "Using already-running Tower VTT server on http://localhost:$port" -ForegroundColor Green
} catch {
  $alreadyRunning = $false
}

try {
  if (-not $alreadyRunning) {
    Write-Host "Starting Tower VTT server on http://localhost:$port ..." -ForegroundColor Cyan
    $serverProc = Start-Process -FilePath 'node' -ArgumentList @($serverEntry) -WorkingDirectory $PSScriptRoot -PassThru -NoNewWindow
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Milliseconds 500
      try {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$port/health" -UseBasicParsing -TimeoutSec 2
        if ($resp.StatusCode -eq 200) {
          $ready = $true
          break
        }
      } catch {
        if ($serverProc.HasExited) {
          throw "Server exited unexpectedly with code $($serverProc.ExitCode)."
        }
      }
    }
    if (-not $ready) {
      throw "Server did not become healthy on http://localhost:$port within 15 seconds."
    }
    Write-Host "Tower VTT server is ready on http://localhost:$port" -ForegroundColor Green
  }

  Write-Host ''
  Write-Host '================================================================' -ForegroundColor Cyan
  Write-Host ' Opening Cloudflare Quick Tunnel...' -ForegroundColor Cyan
  Write-Host ' Share the https://*.trycloudflare.com URL below with players!' -ForegroundColor Yellow
  Write-Host ' Press Ctrl+C when your session ends.' -ForegroundColor Gray
  Write-Host '================================================================' -ForegroundColor Cyan
  Write-Host ''

  & $cfPath tunnel --url "http://localhost:$port"
} finally {
  if ($serverProc -and -not $serverProc.HasExited) {
    Write-Host 'Stopping local Tower VTT server...' -ForegroundColor Yellow
    Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  }
}
