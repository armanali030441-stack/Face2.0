$ErrorActionPreference = "Stop"

$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$environmentNames = @(
  "APP_URL",
  "AUTH_SECRET",
  "AUTH_TRUST_HOST",
  "DATABASE_URL",
  "FACEWEB_RUN_INTEGRATION",
  "FACEWEB_TEST_ADMIN_EMAIL",
  "FACEWEB_TEST_ADMIN_PASSWORD",
  "FACEWEB_TEST_FREE_FEATURE",
  "FACEWEB_TEST_PAID_FEATURE",
  "FACEWEB_TEST_REDIS_LOCK_KEY",
  "FACEWEB_TEST_REDIS_LOCK_TOKEN",
  "FACEWEB_TEST_REDIS_DB",
  "FACEWEB_TEST_USER_EMAIL",
  "FACEWEB_TEST_USER_PASSWORD",
  "NEXT_TELEMETRY_DISABLED",
  "NODE_ENV",
  "PAYMENT_ENCRYPTION_KEY",
  "PGPASSWORD",
  "REDISCLI_AUTH",
  "REDIS_URL",
  "SUPER_ADMIN_EMAIL",
  "SUPER_ADMIN_PASSWORD",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD"
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, "Process")
}

$serverProcess = $null
$startedServices = $false
$locationPushed = $false
$integrationDatabase = $null
$redisDatabase = $null
$redisLockKey = "faceweb:integration:lock"
$redisLockToken = [Guid]::NewGuid().ToString("N")
$redisLockAcquired = $false
$redisLockReleased = $false

function Read-ProjectEnvironment {
  param([string]$Path)

  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    throw "Required local .env file is missing."
  }
  $values = @{}
  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
      $key = $Matches[1]
      $value = $Matches[2].Trim()
      if (
        $value.Length -ge 2 -and
        (($value.StartsWith('"') -and $value.EndsWith('"')) -or
          ($value.StartsWith("'") -and $value.EndsWith("'")))
      ) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      $values[$key] = $value
    }
  }
  return $values
}

function Set-UrlPath {
  param(
    [string]$Url,
    [string]$Path
  )

  $match = [regex]::Match(
    $Url,
    '^(?<origin>[^:]+://[^/?#]+)(?<oldPath>/[^?#]*)?(?<query>\?.*)?(?<fragment>#.*)?$'
  )
  if (-not $match.Success) {
    throw "A configured local URL could not be safely rewritten."
  }
  return (
    $match.Groups["origin"].Value +
    $Path +
    $match.Groups["query"].Value +
    $match.Groups["fragment"].Value
  )
}

function Get-PortListener {
  param([int]$Port)

  $connection = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if (-not $connection) {
    return $null
  }
  return Get-CimInstance Win32_Process -Filter "ProcessId = $($connection.OwningProcess)" `
    -ErrorAction SilentlyContinue
}

function Invoke-RedisCli {
  param(
    [string]$CliPath,
    [string]$HostName,
    [int]$Port,
    [string[]]$Arguments
  )

  $output = & $CliPath -h $HostName -p $Port @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "A read-only Redis integration safety check failed."
  }
  return $output
}

function Assert-NoDestructiveMigrations {
  $migrationFiles = Get-ChildItem `
    -LiteralPath (Join-Path $repositoryRoot "prisma\migrations") `
    -Filter "migration.sql" `
    -Recurse
  foreach ($file in $migrationFiles) {
    $sql = Get-Content -LiteralPath $file.FullName -Raw
    if ($sql -match '(?im)^\s*(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE\b|DELETE\s+FROM\b)') {
      throw "Refusing to apply a migration containing destructive SQL."
    }
  }
}

Push-Location -LiteralPath $repositoryRoot
$locationPushed = $true

try {
  $projectEnvironment = Read-ProjectEnvironment (Join-Path $repositoryRoot ".env")
  foreach ($requiredName in @("DATABASE_URL", "REDIS_URL")) {
    if (-not $projectEnvironment[$requiredName]) {
      throw "$requiredName is required in the local .env file."
    }
  }

  $sourceDatabase = [Uri]$projectEnvironment["DATABASE_URL"]
  $sourceRedis = [Uri]$projectEnvironment["REDIS_URL"]
  if (
    $sourceDatabase.Host -notin @("127.0.0.1", "localhost", "::1") -or
    $sourceDatabase.AbsolutePath.Trim("/") -ne "faceweb"
  ) {
    throw "The project DATABASE_URL must target the local FaceWeb development database."
  }
  if (
    $sourceRedis.Host -notin @("127.0.0.1", "localhost", "::1") -or
    [string]::IsNullOrWhiteSpace($sourceRedis.UserInfo)
  ) {
    throw "The project REDIS_URL must target authenticated loopback Redis."
  }
  $databaseUserInfo = $sourceDatabase.UserInfo.Split(":", 2)
  $redisUserInfo = $sourceRedis.UserInfo.Split(":", 2)
  if ($databaseUserInfo.Length -ne 2 -or -not $databaseUserInfo[1]) {
    throw "DATABASE_URL must contain local PostgreSQL authentication."
  }
  if ($redisUserInfo.Length -ne 2 -or -not $redisUserInfo[1]) {
    throw "REDIS_URL must contain local Redis authentication."
  }

  Assert-NoDestructiveMigrations

  $localApplicationData = Join-Path $env:LOCALAPPDATA "FaceWebDev"
  $postgresExecutable = Join-Path $localApplicationData "postgresql\pgsql\bin\postgres.exe"
  $postgresListener = Get-PortListener 5432
  $redisListener = Get-PortListener 6379
  if ([bool]$postgresListener -ne [bool]$redisListener) {
    throw "Only one required service is running; inspect it before integration testing."
  }
  if ($postgresListener -and $postgresListener.ExecutablePath -ne $postgresExecutable) {
    throw "Port 5432 is owned by a process outside the FaceWeb local PostgreSQL installation."
  }

  $redisPackageRoot = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
  $redisPackage = Get-ChildItem -LiteralPath $redisPackageRoot -Directory |
    Where-Object { $_.Name -like "taizod1024.redis-windows-fork_*" } |
    Select-Object -First 1
  if (-not $redisPackage) {
    throw "The expected local Redis-compatible package is unavailable."
  }
  if (
    $redisListener -and
    -not $redisListener.ExecutablePath.StartsWith(
      $redisPackage.FullName,
      [StringComparison]::OrdinalIgnoreCase
    )
  ) {
    throw "Port 6379 is owned by a process outside the FaceWeb local Redis installation."
  }

  if (-not $postgresListener) {
    $startedServices = $true
    & (Join-Path $repositoryRoot "scripts\dev-infrastructure.ps1") start
  }

  $postgresListener = Get-PortListener 5432
  $redisListener = Get-PortListener 6379
  if (
    -not $postgresListener -or
    $postgresListener.ExecutablePath -ne $postgresExecutable -or
    -not $redisListener -or
    -not $redisListener.ExecutablePath.StartsWith(
      $redisPackage.FullName,
      [StringComparison]::OrdinalIgnoreCase
    )
  ) {
    throw "Local service process ownership did not match the verified FaceWeb installations."
  }

  $databaseSuffix = [Guid]::NewGuid().ToString("N").Substring(0, 8)
  $integrationDatabase = "faceweb_integration_$(Get-Date -Format 'yyyyMMdd_HHmmss')_$databaseSuffix"
  if ($integrationDatabase -notmatch '^faceweb_integration_[0-9]{8}_[0-9]{6}_[a-f0-9]{8}$') {
    throw "Generated integration database name failed its safety check."
  }

  $postgresCli = Join-Path $localApplicationData "postgresql\pgsql\bin\psql.exe"
  $env:PGPASSWORD = [Uri]::UnescapeDataString($databaseUserInfo[1])
  try {
    & $postgresCli `
      -X `
      -v ON_ERROR_STOP=1 `
      -h $sourceDatabase.Host `
      -p $sourceDatabase.Port `
      -U ([Uri]::UnescapeDataString($databaseUserInfo[0])) `
      -d "postgres" `
      -c "CREATE DATABASE $integrationDatabase;"
    if ($LASTEXITCODE -ne 0) {
      throw "Could not create the new isolated integration database."
    }
  } finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  }

  $redisCli = Join-Path $redisPackage.FullName "redis-cli.exe"
  $env:REDISCLI_AUTH = [Uri]::UnescapeDataString($redisUserInfo[1])
  try {
    $databaseCountOutput = Invoke-RedisCli `
      -CliPath $redisCli `
      -HostName $sourceRedis.Host `
      -Port $sourceRedis.Port `
      -Arguments @("--raw", "CONFIG", "GET", "databases")
    $databaseCount = [int]::Parse(
      [string]($databaseCountOutput | Select-Object -Last 1)
    )
    for ($index = $databaseCount - 1; $index -ge 1; $index--) {
      $sizeOutput = Invoke-RedisCli `
        -CliPath $redisCli `
        -HostName $sourceRedis.Host `
        -Port $sourceRedis.Port `
        -Arguments @("-n", "$index", "--raw", "DBSIZE")
      if ([int]::Parse([string]$sizeOutput) -eq 0) {
        $claim = Invoke-RedisCli `
          -CliPath $redisCli `
          -HostName $sourceRedis.Host `
          -Port $sourceRedis.Port `
          -Arguments @(
            "-n", "$index", "--raw", "SET",
            $redisLockKey, $redisLockToken, "NX"
          )
        if ([string]$claim -eq "OK") {
          $redisDatabase = $index
          $redisLockAcquired = $true
          break
        }
      }
    }
    if ($null -eq $redisDatabase) {
      throw "No empty non-default Redis logical database is available; none were cleared."
    }
  } finally {
    Remove-Item Env:\REDISCLI_AUTH -ErrorAction SilentlyContinue
  }

  $databaseTarget = Set-UrlPath `
    -Url $projectEnvironment["DATABASE_URL"] `
    -Path "/$integrationDatabase"
  $redisTarget = Set-UrlPath `
    -Url $projectEnvironment["REDIS_URL"] `
    -Path "/$redisDatabase"
  if (
    ([Uri]$databaseTarget).Host -notin @("127.0.0.1", "localhost", "::1") -or
    ([Uri]$redisTarget).Host -notin @("127.0.0.1", "localhost", "::1")
  ) {
    throw "Final integration targets must remain loopback-only."
  }

  $testTag = [Guid]::NewGuid().ToString("N")
  $randomBytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($randomBytes)
  $testPassword = [Convert]::ToBase64String($randomBytes).TrimEnd("=") + "aA9!"
  $authSecretBytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($authSecretBytes)
  $paymentKeyBytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($paymentKeyBytes)

  $env:DATABASE_URL = $databaseTarget
  $env:REDIS_URL = $redisTarget
  $env:FACEWEB_TEST_REDIS_DB = "$redisDatabase"
  $env:FACEWEB_TEST_REDIS_LOCK_KEY = $redisLockKey
  $env:FACEWEB_TEST_REDIS_LOCK_TOKEN = $redisLockToken
  $env:FACEWEB_RUN_INTEGRATION = "0"
  $env:FACEWEB_TEST_ADMIN_EMAIL = "integration-admin-$testTag@example.invalid"
  $env:FACEWEB_TEST_ADMIN_PASSWORD = $testPassword
  $env:FACEWEB_TEST_USER_EMAIL = "integration-user-$testTag@example.invalid"
  $env:FACEWEB_TEST_USER_PASSWORD = $testPassword
  $env:FACEWEB_TEST_FREE_FEATURE = "integration_free_$testTag"
  $env:FACEWEB_TEST_PAID_FEATURE = "integration_paid_$testTag"
  $env:AUTH_SECRET = [Convert]::ToBase64String($authSecretBytes)
  $env:PAYMENT_ENCRYPTION_KEY = [Convert]::ToBase64String($paymentKeyBytes)
  $env:AUTH_TRUST_HOST = "true"
  $env:NEXT_TELEMETRY_DISABLED = "1"
  $env:SUPER_ADMIN_EMAIL = ""
  $env:SUPER_ADMIN_PASSWORD = ""
  $env:ADMIN_EMAIL = ""
  $env:ADMIN_PASSWORD = ""

  Write-Output "Isolated database: $integrationDatabase"
  Write-Output "Isolated Redis logical database: $redisDatabase"

  npm run db:deploy
  if ($LASTEXITCODE -ne 0) { throw "Prisma migration deployment failed." }

  npm run lint
  if ($LASTEXITCODE -ne 0) { throw "ESLint failed." }

  npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw "TypeScript validation failed." }

  npm test
  if ($LASTEXITCODE -ne 0) { throw "Unit tests failed." }

  $env:FACEWEB_RUN_INTEGRATION = "1"
  npm run test:integration
  if ($LASTEXITCODE -ne 0) { throw "Phase 1 integration tests failed." }

  npm run build
  if ($LASTEXITCODE -ne 0) { throw "Production build failed." }

  $listenerProbe = [System.Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $listenerProbe.Start()
  $applicationPort = $listenerProbe.LocalEndpoint.Port
  $listenerProbe.Stop()
  $env:APP_URL = "http://127.0.0.1:$applicationPort"
  $env:NODE_ENV = "production"

  $logsDirectory = Join-Path $localApplicationData "logs"
  New-Item -ItemType Directory -Path $logsDirectory -Force | Out-Null
  $logId = [Guid]::NewGuid().ToString("N")
  $stdoutPath = Join-Path $logsDirectory "integration-next-$logId.out.log"
  $stderrPath = Join-Path $logsDirectory "integration-next-$logId.err.log"
  $nodeExecutable = (Get-Command node.exe -ErrorAction Stop).Source
  $nextCli = Join-Path $repositoryRoot "node_modules\next\dist\bin\next"
  $serverProcess = Start-Process `
    -FilePath $nodeExecutable `
    -ArgumentList @($nextCli, "start", "--hostname", "127.0.0.1", "--port", "$applicationPort") `
    -WorkingDirectory $repositoryRoot `
    -RedirectStandardOutput $stdoutPath `
    -RedirectStandardError $stderrPath `
    -PassThru

  node (Join-Path $repositoryRoot "scripts\smoke-auth.mjs")
  if ($LASTEXITCODE -ne 0) { throw "Application/Auth.js/API integration smoke tests failed." }

  if ($serverProcess -and -not $serverProcess.HasExited) {
    Stop-Process -Id $serverProcess.Id -Force
    $serverProcess.WaitForExit()
  }
  $serverProcess = $null

  $env:REDISCLI_AUTH = [Uri]::UnescapeDataString($redisUserInfo[1])
  try {
    $remainingKeys = Invoke-RedisCli `
      -CliPath $redisCli `
      -HostName $sourceRedis.Host `
      -Port $sourceRedis.Port `
      -Arguments @("-n", "$redisDatabase", "--raw", "DBSIZE")
    if ([int]::Parse([string]$remainingKeys) -ne 1) {
      throw "Integration Redis database contains leftover keys besides its reservation; it was not flushed."
    }
    $currentLock = Invoke-RedisCli `
      -CliPath $redisCli `
      -HostName $sourceRedis.Host `
      -Port $sourceRedis.Port `
      -Arguments @("-n", "$redisDatabase", "--raw", "GET", $redisLockKey)
    if ([string]$currentLock -ne $redisLockToken) {
      throw "Integration Redis reservation ownership changed; it was not removed."
    }
    $released = Invoke-RedisCli `
      -CliPath $redisCli `
      -HostName $sourceRedis.Host `
      -Port $sourceRedis.Port `
      -Arguments @("-n", "$redisDatabase", "--raw", "DEL", $redisLockKey)
    if ([int]::Parse([string]$released) -ne 1) {
      throw "Could not release the integration Redis reservation."
    }
    $redisLockReleased = $true
  } finally {
    Remove-Item Env:\REDISCLI_AUTH -ErrorAction SilentlyContinue
  }

  Write-Output "Integration verification passed. The isolated test database was retained; no seed or drop was run."
} finally {
  if ($serverProcess -and -not $serverProcess.HasExited) {
    Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue
    $serverProcess.WaitForExit()
  }

  if ($redisLockAcquired -and -not $redisLockReleased) {
    try {
      $env:REDISCLI_AUTH = [Uri]::UnescapeDataString($redisUserInfo[1])
      $currentLock = Invoke-RedisCli `
        -CliPath $redisCli `
        -HostName $sourceRedis.Host `
        -Port $sourceRedis.Port `
        -Arguments @("-n", "$redisDatabase", "--raw", "GET", $redisLockKey)
      if ([string]$currentLock -eq $redisLockToken) {
        [void](Invoke-RedisCli `
          -CliPath $redisCli `
          -HostName $sourceRedis.Host `
          -Port $sourceRedis.Port `
          -Arguments @("-n", "$redisDatabase", "--raw", "DEL", $redisLockKey))
      }
    } finally {
      Remove-Item Env:\REDISCLI_AUTH -ErrorAction SilentlyContinue
    }
  }

  foreach ($name in $environmentNames) {
    $previous = $previousEnvironment[$name]
    if ($null -eq $previous) {
      Remove-Item "Env:\$name" -ErrorAction SilentlyContinue
    } else {
      [Environment]::SetEnvironmentVariable($name, $previous, "Process")
    }
  }

  if ($startedServices) {
    & (Join-Path $repositoryRoot "scripts\dev-infrastructure.ps1") stop
  }
  if ($locationPushed) {
    Pop-Location
  }
}
