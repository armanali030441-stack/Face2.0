param(
  [ValidateSet("start", "stop", "status")]
  [string]$Action = "status"
)

$ErrorActionPreference = "Stop"

$baseDirectory = Join-Path $env:LOCALAPPDATA "FaceWebDev"
$postgresBin = Join-Path $baseDirectory "postgresql\pgsql\bin"
$postgresData = Join-Path $baseDirectory "postgres-data"
$postgresLog = Join-Path $baseDirectory "logs\postgresql.log"
$redisConfig = Join-Path $baseDirectory "redis\redis.conf"
$redisPackageRoot = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
$redisPackage = Get-ChildItem -LiteralPath $redisPackageRoot -Directory |
  Where-Object { $_.Name -like "taizod1024.redis-windows-fork_*" } |
  Select-Object -First 1

if (-not $redisPackage) {
  throw "The Redis-compatible Windows package is not installed."
}

$postgresControl = Join-Path $postgresBin "pg_ctl.exe"
$redisServer = Join-Path $redisPackage.FullName "redis-server.exe"
$redisCli = Join-Path $redisPackage.FullName "redis-cli.exe"

foreach ($requiredFile in @($postgresControl, $redisServer, $redisCli)) {
  if (-not (Test-Path -LiteralPath $requiredFile -PathType Leaf)) {
    throw "Required local development binary was not found: $requiredFile"
  }
}

if (-not (Test-Path -LiteralPath $postgresData -PathType Container)) {
  throw "PostgreSQL data directory is not initialized: $postgresData"
}

if (-not (Test-Path -LiteralPath $redisConfig -PathType Leaf)) {
  throw "FaceWeb Redis configuration was not found: $redisConfig"
}

function Test-LocalPort {
  param([int]$Port)

  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $connection = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
    if (-not $connection.AsyncWaitHandle.WaitOne(500)) {
      return $false
    }
    $client.EndConnect($connection)
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

function Get-RedisPassword {
  $environmentFile = Join-Path (Split-Path -Parent $PSScriptRoot) ".env"
  if (-not (Test-Path -LiteralPath $environmentFile -PathType Leaf)) {
    throw "Create the local .env file before starting development infrastructure."
  }

  $line = Get-Content -LiteralPath $environmentFile |
    Where-Object { $_ -match '^REDIS_URL=' } |
    Select-Object -First 1
  if (-not $line) {
    throw "REDIS_URL is missing from .env."
  }

  $value = $line.Substring("REDIS_URL=".Length).Trim().Trim('"')
  $uri = [Uri]$value
  $userInfo = $uri.UserInfo.Split(":", 2)
  if ($userInfo.Length -ne 2 -or -not $userInfo[1]) {
    throw "REDIS_URL must contain the local Redis password."
  }
  return [Uri]::UnescapeDataString($userInfo[1])
}

function Invoke-RedisCli {
  param([string[]]$Arguments)

  $env:REDISCLI_AUTH = Get-RedisPassword
  try {
    Push-Location -LiteralPath $redisPackage.FullName
    try {
      $output = & $redisCli @Arguments
      if ($LASTEXITCODE -ne 0) {
        throw "Redis CLI command failed with exit code $LASTEXITCODE."
      }
      return $output
    } finally {
      Pop-Location
    }
  } finally {
    Remove-Item Env:\REDISCLI_AUTH -ErrorAction SilentlyContinue
  }
}

if ($Action -eq "start") {
  New-Item -ItemType Directory -Path (Split-Path -Parent $postgresLog) -Force | Out-Null
  & $postgresControl -D $postgresData status *> $null
  if ($LASTEXITCODE -ne 0) {
    & $postgresControl -D $postgresData -l $postgresLog -o "-h 127.0.0.1 -p 5432" start
    if ($LASTEXITCODE -ne 0) {
      throw "PostgreSQL failed to start. Check $postgresLog."
    }
  }

  if (-not (Test-LocalPort -Port 6379)) {
    Start-Process `
      -FilePath $redisServer `
      -ArgumentList "redis.conf" `
      -WorkingDirectory (Split-Path -Parent $redisConfig) `
      -WindowStyle Hidden | Out-Null

    $deadline = (Get-Date).AddSeconds(20)
    while (-not (Test-LocalPort -Port 6379) -and (Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 250
    }
    if (-not (Test-LocalPort -Port 6379)) {
      throw "Redis did not start listening on 127.0.0.1:6379."
    }
  }
}

if ($Action -eq "stop") {
  if (Test-LocalPort -Port 6379) {
    Invoke-RedisCli -Arguments @("-h", "127.0.0.1", "-p", "6379", "shutdown")
  }

  & $postgresControl -D $postgresData status *> $null
  if ($LASTEXITCODE -eq 0) {
    & $postgresControl -D $postgresData stop -m fast
    if ($LASTEXITCODE -ne 0) {
      throw "PostgreSQL failed to stop cleanly. Check $postgresLog."
    }
  }
}

& $postgresControl -D $postgresData status *> $null
$postgresRunning = $LASTEXITCODE -eq 0
$redisRunning = $false
if (Test-LocalPort -Port 6379) {
  $redisRunning = (Invoke-RedisCli -Arguments @("-h", "127.0.0.1", "-p", "6379", "ping") | Select-Object -Last 1) -eq "PONG"
}

Write-Output "PostgreSQL: $(if ($postgresRunning) { 'running' } else { 'stopped' })"
Write-Output "Redis: $(if ($redisRunning) { 'running' } else { 'stopped' })"
