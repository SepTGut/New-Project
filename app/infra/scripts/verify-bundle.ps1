[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$AppRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path

Write-Host "[verify-bundle] Memeriksa kebersihan bundel di: $AppRoot"

$RequiredFiles = @(
    ".gitignore",
    ".containerignore",
    "infra\.env.example",
    "infra\compose.yaml",
    "infra\nginx.conf",
    "apps\api\Containerfile",
    "apps\bot\Containerfile",
    "apps\web\Containerfile",
    "scripts\security-audit.mjs"
)

foreach ($rel in $RequiredFiles) {
    $full = Join-Path $AppRoot $rel
    if (-not (Test-Path -LiteralPath $full)) {
        throw "File wajib tidak ditemukan: $rel"
    }
}

$GitIgnore = Get-Content -LiteralPath (Join-Path $AppRoot ".gitignore") -Raw
$ContainerIgnore = Get-Content -LiteralPath (Join-Path $AppRoot ".containerignore") -Raw
foreach ($pattern in @(".env", "*.db", "waha_sessions")) {
    if ($GitIgnore -notmatch [regex]::Escape($pattern)) {
        throw ".gitignore belum mengecualikan pola '$pattern'"
    }
    if ($ContainerIgnore -notmatch [regex]::Escape($pattern)) {
        throw ".containerignore belum mengecualikan pola '$pattern'"
    }
}

node (Join-Path $AppRoot "scripts\security-audit.mjs")
if ($LASTEXITCODE -ne 0) {
    throw "Audit keamanan (security-audit.mjs) gagal dengan exit code $LASTEXITCODE"
}

Write-Host "[verify-bundle] LULUS: Bundel bersih, rootless-ready, dan bebas rahasia."
