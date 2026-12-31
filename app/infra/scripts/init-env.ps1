[CmdletBinding()]
param(
    [string]$OutputPath = "",
    [string]$OpnameUrl = "",
    [string]$WplUrl = "",
    [string]$CorsOrigin = "http://localhost:8080,http://127.0.0.1:8080",
    [ValidateSet("", "whatsapp", "telegram", "both")]
    [string]$Channels = "",
    [string]$TelegramToken = "",
    [ValidateSet("polling", "webhook")]
    [string]$TelegramMode = "polling",
    [string]$TelegramWebhookUrl = "",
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

function Resolve-ChannelChoice {
    param([string]$InitialValue)

    $val = $InitialValue.Trim().ToLowerInvariant()
    while ($true) {
        if ($val -eq "1" -or $val -eq "whatsapp") { return "whatsapp" }
        if ($val -eq "2" -or $val -eq "telegram") { return "telegram" }
        if ($val -eq "3" -or $val -eq "both") { return "both" }

        Write-Host ""
        Write-Host "Pilih channel bot yang ingin diaktifkan:"
        Write-Host "  [1] WhatsApp saja (WAHA)"
        Write-Host "  [2] Telegram saja (@BotFather - tanpa container WAHA)"
        Write-Host "  [3] WhatsApp + Telegram sekaligus (Simultan)"
        $val = (Read-Host "Masukkan pilihan (1/2/3)").Trim().ToLowerInvariant()
    }
}

function Read-TelegramBotToken {
    param([string]$InitialValue)

    $val = $InitialValue.Trim()
    while ($true) {
        if (-not [string]::IsNullOrWhiteSpace($val)) {
            if ($val -match '^\d{5,20}:[A-Za-z0-9_-]{20,}$') {
                return $val
            }
            Write-Warning "Format token Telegram tidak valid (contoh: 123456789:AAH... dari @BotFather)."
        }
        $val = (Read-Host "Paste TELEGRAM_BOT_TOKEN dari @BotFather").Trim()
    }
}

$ResolvedOpnameUrl = Read-GasExecUrl -Label "OpName" -InitialValue $OpnameUrl
$ResolvedWplUrl = Read-GasExecUrl -Label "WPL (WaBot)" -InitialValue $WplUrl
$ResolvedChannels = Resolve-ChannelChoice -InitialValue $Channels

$WaEnabled = ($ResolvedChannels -eq "whatsapp" -or $ResolvedChannels -eq "both")
$TelegramEnabled = ($ResolvedChannels -eq "telegram" -or $ResolvedChannels -eq "both")

$ResolvedTelegramToken = ""
if ($TelegramEnabled) {
    $ResolvedTelegramToken = Read-TelegramBotToken -InitialValue $TelegramToken
}

$ResolvedTelegramWebhookUrl = $TelegramWebhookUrl.Trim()
if ($TelegramEnabled -and $TelegramMode -eq "webhook" -and [string]::IsNullOrWhiteSpace($ResolvedTelegramWebhookUrl)) {
    while ($true) {
        $candidate = (Read-Host "Paste HTTPS TELEGRAM_WEBHOOK_URL (contoh: https://bot.domain-anda.com/webhook/telegram)").Trim()
        if ($candidate -match '^https://.+') {
            $ResolvedTelegramWebhookUrl = $candidate
            break
        }
        Write-Warning "TELEGRAM_WEBHOOK_URL wajib diawali https:// untuk mode webhook."
    }
}

$WaEnabledStr = if ($WaEnabled) { "true" } else { "false" }
$TelegramEnabledStr = if ($TelegramEnabled) { "true" } else { "false" }
$ComposeProfiles = if ($WaEnabled) { "waha" } else { "" }

$JwtAccess = New-HexSecret64
$JwtRefresh = New-HexSecret64
$InternalBot = New-HexSecret64
$WahaApiKey = New-HexSecret64
$WahaHookHmac = New-HexSecret64
$TelegramHookSecret = New-HexSecret64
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

# Jembatan Internal apps/api <-> apps/bot
INTERNAL_BOT_SECRET=$InternalBot
API_INTERNAL_URL=http://api:4000
BOT_INTERNAL_URL=http://bot:4100

# === Channel Bot Aktif ===
COMPOSE_PROFILES=$ComposeProfiles
WA_ENABLED=$WaEnabledStr
TELEGRAM_ENABLED=$TelegramEnabledStr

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

# === Channel Telegram Bot (@BotFather) ===
TELEGRAM_BOT_TOKEN=$ResolvedTelegramToken
TELEGRAM_MODE=$TelegramMode
TELEGRAM_WEBHOOK_URL=$ResolvedTelegramWebhookUrl
TELEGRAM_WEBHOOK_SECRET=$TelegramHookSecret

# === Integrasi Google Apps Script Web Apps ===
OPNAME_GAS_EXEC_URL=$ResolvedOpnameUrl
OPNAME_WEBHOOK_SECRET=$OpnameSecret

WPL_GAS_EXEC_URL=$ResolvedWplUrl
WPL_WEBHOOK_SECRET=$WplSecret

# === Kebijakan Bot Worker (apps/bot) ===
BOT_HOST=0.0.0.0
BOT_PORT=4100
WA_ALLOW_GROUPS=false
TELEGRAM_ALLOW_GROUPS=false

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
Write-Host "  Channel aktif : WA_ENABLED=$WaEnabledStr | TELEGRAM_ENABLED=$TelegramEnabledStr (mode: $TelegramMode)"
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
Write-Host "Catatan: Secret internal (JWT/WAHA/Telegram/Bot) sudah terisi acak secara aman di $OutputPath dan tidak perlu dicetak."
