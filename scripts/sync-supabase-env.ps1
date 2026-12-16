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
}

$lines = [System.Collections.Generic.List[string]](Get-Content $appEnv)
$written = @()

foreach ($src in $mapping.Keys) {
  if (-not $backend.ContainsKey($src) -or [string]::IsNullOrWhiteSpace($backend[$src])) {
    Write-Warning "gym_backend/.env has no usable value for $src - skipped"
    continue
  }
  foreach ($dest in $mapping[$src]) {
    $found = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -match "^\s*$([regex]::Escape($dest))=") {
        $lines[$i] = "$dest=$($backend[$src])"
        $found = $true
        break
      }
    }
    if (-not $found) { $lines.Add("$dest=$($backend[$src])") }
    $written += $dest
  }
}

Set-Content -Path $appEnv -Value $lines -Encoding utf8
Write-Output "Synced into .env: $($written -join ', ')"
Write-Output "Values read from gym_backend/.env (not printed)."
