# Sync Supabase values from gym_backend/.env into the app root .env.
# Prints only variable NAMES - never secret values.
$ErrorActionPreference = "Stop"

$backendEnv = Join-Path $PSScriptRoot "..\gym_backend\.env"
$appEnv = Join-Path $PSScriptRoot "..\.env"

if (-not (Test-Path $backendEnv)) { throw "gym_backend/.env not found: $backendEnv" }
if (-not (Test-Path $appEnv)) { throw "App .env not found: $appEnv (copy .env.example first)" }

function Read-EnvFile([string]$Path) {
  $map = @{}
  foreach ($line in Get-Content $Path) {
    if ($line -match '^\s*([^#=\s][^=]*)=(.*)$') {
      $key = $Matches[1].Trim()
      $value = $Matches[2].Trim().Trim('"')
      $map[$key] = $value
    }
  }
  return $map
}

$backend = Read-EnvFile $backendEnv

# backend var -> app var (most are 1:1; the public URL feeds both scopes)
$mapping = @{
  "SUPABASE_PUBLIC_URL"      = @("SUPABASE_URL", "VITE_SUPABASE_URL")
  "SUPABASE_PUBLISHABLE_KEY" = @("VITE_SUPABASE_PUBLISHABLE_KEY")
  "SUPABASE_SECRET_KEY"      = @("SUPABASE_SECRET_KEY")
  "SERVICE_ROLE_KEY"         = @("SUPABASE_SERVICE_ROLE_KEY")
  "EMAIL_FUNCTION_SECRET"    = @("EMAIL_FUNCTION_SECRET")
}

# Seed default email metadata only when unset or blank in app .env (preserves custom overrides)
$seedIfEmpty = @{
  "SMTP_SENDER_NAME" = "EMAIL_SENDER_NAME"
  "SMTP_ADMIN_EMAIL" = "EMAIL_SUPPORT_ADDRESS"
}

$lines = [System.Collections.Generic.List[string]](Get-Content $appEnv)
$written = @()

function Get-EnvVar([string]$Key) {
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^\s*$([regex]::Escape($Key))=(.*)$") {
      return $Matches[1].Trim().Trim('"')
    }
  }
  return $null
}

function Set-EnvVar([string]$Key, [string]$Value) {
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^\s*$([regex]::Escape($Key))=") {
      $lines[$i] = "$Key=$Value"
      return
    }
  }
  $lines.Add("$Key=$Value")
}

foreach ($src in $mapping.Keys) {
  if (-not $backend.ContainsKey($src) -or [string]::IsNullOrWhiteSpace($backend[$src])) {
    Write-Warning "gym_backend/.env has no usable value for $src - skipped"
    continue
  }
  foreach ($dest in $mapping[$src]) {
    Set-EnvVar $dest $backend[$src]
    $written += $dest
  }
}

foreach ($src in $seedIfEmpty.Keys) {
  $dest = $seedIfEmpty[$src]
  if (-not $backend.ContainsKey($src) -or [string]::IsNullOrWhiteSpace($backend[$src])) {
    continue
  }
  $current = Get-EnvVar $dest
  if ([string]::IsNullOrWhiteSpace($current)) {
    Set-EnvVar $dest $backend[$src]
    $written += $dest
  }
}

# Build DATABASE_URL via Supavisor session pooler (supports prepared statements & Prisma CLI)
if ($backend.ContainsKey("POSTGRES_PASSWORD") -and $backend.ContainsKey("POSTGRES_DB")) {
  $pgUser = if ($backend.ContainsKey("POSTGRES_USER") -and $backend["POSTGRES_USER"]) { $backend["POSTGRES_USER"] } else { "postgres" }
  $tenant = if ($backend.ContainsKey("POOLER_TENANT_ID") -and $backend["POOLER_TENANT_ID"]) { $backend["POOLER_TENANT_ID"] } else { "" }
  $poolPort = if ($backend.ContainsKey("POOLER_PROXY_PORT_SESSION") -and $backend["POOLER_PROXY_PORT_SESSION"]) { $backend["POOLER_PROXY_PORT_SESSION"] } else { "5455" }
  $dbUser = if ($tenant) { "$pgUser.$tenant" } else { $pgUser }
  $encodedPw = [uri]::EscapeDataString($backend["POSTGRES_PASSWORD"])
  $dbUrl = "postgresql://${dbUser}:${encodedPw}@127.0.0.1:${poolPort}/$($backend['POSTGRES_DB'])?schema=public"
  Set-EnvVar "DATABASE_URL" $dbUrl
  $written += "DATABASE_URL"
}

Set-Content -Path $appEnv -Value $lines -Encoding utf8
Write-Output "Synced into .env: $($written -join ', ')"
Write-Output "Values read from gym_backend/.env (not printed)."
