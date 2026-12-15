[CmdletBinding()]
param(
    [string]$OutputPath = "",
    [string]$OpnameUrl = "",
    [string]$WplUrl = "",
    [string]$CorsOrigin = "http://localhost:8080,http://127.0.0.1:8080",
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$AppRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $OutputPath = Join-Path $AppRoot "infra\.env"
}

if ((Test-Path -LiteralPath $OutputPath) -and (-not $Force)) {
    throw "File '$OutputPath' sudah ada. Gunakan parameter -Force jika benar-benar ingin menimpanya (peringatan: secret akan berubah)."
}

function New-HexSecret64 {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    }
    finally {
        $rng.Dispose()
    }
    return -join ($bytes | ForEach-Object { $_.ToString("x2") })
}

function Read-GasExecUrl {
    param(
        [string]$Label,
        [string]$InitialValue
    )
    $val = $InitialValue.Trim()
    while ($true) {
        if (-not [string]::IsNullOrWhiteSpace($val)) {
            if ($val -match '^https://script\.google\.com/.+/exec(\?.*)?$') {
                return $val
            }
            if ($val -match '^https://.+/exec(\?.*)?$') {
                return $val
            }
            Write-Warning "URL untuk $Label harus diawali https:// dan diakhiri /exec (contoh: https://script.google.com/macros/s/.../exec)."
        }
        $val = (Read-Host "Paste Web App /exec URL untuk $Label (harus https://.../exec)").Trim()
    }
}

$ResolvedOpnameUrl = Read-GasExecUrl -Label "OpName" -InitialValue $OpnameUrl
$ResolvedWplUrl = Read-GasExecUrl -Label "WPL (WaBot)" -InitialValue $WplUrl

$JwtAccess = New-HexSecret64
$JwtRefresh = New-HexSecret64
$InternalBot = New-HexSecret64
$WahaApiKey = New-HexSecret64
$WahaHookHmac = New-HexSecret64
$OpnameSecret = New-HexSecret64
$WplSecret = New-HexSecret64

$EnvBody = @"
# === Runtime Umum ===
NODE_ENV=production
TZ=Asia/Jakarta
LOG_LEVEL=info

# === Gateway API (apps/api) ===
API_HOST=0.0.0.0
API_PORT=4000
SQLITE_PATH=/data/app.db
CORS_ORIGIN=$CorsOrigin

# Rahasia JWT & Sesi (dibangkitkan otomatis 64 karakter hex)
JWT_ACCESS_SECRET=$JwtAccess
JWT_REFRESH_SECRET=$JwtRefresh
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d

# Jembatan Internal apps/api <-> apps/bot <-> waha
INTERNAL_BOT_SECRET=$InternalBot
API_INTERNAL_URL=http://api:4000
BOT_INTERNAL_URL=http://bot:4100

# === Gateway WAHA (devlikeapro/waha) ===
WAHA_BASE_URL=http://waha:3000
WAHA_API_KEY=$WahaApiKey
WAHA_SESSION=default
WHATSAPP_DEFAULT_ENGINE=GOWS
WHATSAPP_HOOK_URL=http://bot:4100/webhook/waha
WHATSAPP_HOOK_EVENTS=message,session.status
WHATSAPP_HOOK_HMAC_KEY=$WahaHookHmac
WAHA_DASHBOARD_ENABLED=false
WAHA_SWAGGER_ENABLED=false

# === Integrasi Google Apps Script Web Apps ===
OPNAME_GAS_EXEC_URL=$ResolvedOpnameUrl
OPNAME_WEBHOOK_SECRET=$OpnameSecret

WPL_GAS_EXEC_URL=$ResolvedWplUrl
WPL_WEBHOOK_SECRET=$WplSecret

# === Kebijakan Bot Worker (apps/bot) ===
BOT_HOST=0.0.0.0
BOT_PORT=4100
WA_ALLOW_GROUPS=false

# === Cloudflare Tunnel Ber-Domain (opsional; biarkan kosong untuk mode lokal / quicktunnel) ===
CLOUDFLARED_TOKEN=
"@

$ParentDir = Split-Path -Parent $OutputPath
if (-not [string]::IsNullOrWhiteSpace($ParentDir)) {
    New-Item -ItemType Directory -Force -Path $ParentDir | Out-Null
}

# Tulis UTF-8 TANPA BOM agar aman dibaca Node/Podman compose env_file
[System.IO.File]::WriteAllText(
    $OutputPath,
    ($EnvBody -replace "`r`n", "`n") + "`n",
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host ""
Write-Host "[init-env] BERHASIL membuat konfigurasi di: $OutputPath"
Write-Host ""
Write-Host "LANGKAH WAJIB BERIKUTNYA - Salin 2 Secret di bawah ke Google Apps Script:"
Write-Host "  1. Buka Google Sheet OpName -> Extensions -> Apps Script -> Project Settings -> Script Properties:"
Write-Host "     Nama Property : WEBHOOK_HMAC_SECRET"
Write-Host "     Nilai         : $OpnameSecret"
Write-Host ""
Write-Host "  2. Buka Google Sheet WPL (WaBot) -> Extensions -> Apps Script -> Project Settings -> Script Properties:"
Write-Host "     Nama Property : WEBHOOK_HMAC_SECRET"
Write-Host "     Nilai         : $WplSecret"
Write-Host ""
Write-Host "Catatan: Secret internal (JWT/WAHA/Bot) sudah terisi acak secara aman di $OutputPath dan tidak perlu dicetak."
