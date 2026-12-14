[CmdletBinding()]
param(
    [string]$DbPath = "",
    [string]$BackupDir = "",
    [int]$RetentionDays = 14,
    [string]$ContainerName = ""
)

$ErrorActionPreference = "Stop"

$AppRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if ([string]::IsNullOrWhiteSpace($BackupDir)) {
    $BackupDir = Join-Path $AppRoot "backups"
}
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$TargetFile = Join-Path $BackupDir "app-$Timestamp.db"

if (-not [string]::IsNullOrWhiteSpace($ContainerName)) {
    Write-Host "[backup-sqlite] Menjalankan backup aman dari kontainer '$ContainerName'..."
    $ContainerTmp = "/tmp/app-backup-$Timestamp.db"
    $NodeContainerJs = "const { DatabaseSync } = require('node:sqlite'); const q = String.fromCharCode(39); const db = new DatabaseSync(process.env.SQLITE_PATH || '/data/app.db', { readOnly: true }); db.exec('VACUUM INTO ' + q + process.argv[1].split(q).join(q + q) + q); db.close();"
    podman exec $ContainerName node -e $NodeContainerJs $ContainerTmp
    if ($LASTEXITCODE -ne 0) {
        throw "Gagal membuat snapshot SQLite di kontainer $ContainerName."
    }
    podman cp "${ContainerName}:${ContainerTmp}" $TargetFile
    $CopyExit = $LASTEXITCODE
    podman exec $ContainerName rm -f $ContainerTmp | Out-Null
    if ($CopyExit -ne 0) {
        throw "Gagal menyalin hasil backup dari kontainer $ContainerName."
    }
}
else {
    if ([string]::IsNullOrWhiteSpace($DbPath)) {
        $DbPath = Join-Path $AppRoot "data\app.db"
    }
    if (-not (Test-Path -LiteralPath $DbPath)) {
        throw "File database SQLite tidak ditemukan: $DbPath"
    }

    $SqliteCmd = Get-Command sqlite3 -ErrorAction SilentlyContinue
    $SqliteTarget = ($TargetFile -replace '\\', '/')
    if ($SqliteCmd) {
        & $SqliteCmd.Source $DbPath ".backup '$SqliteTarget'"
        if ($LASTEXITCODE -ne 0) {
            throw "Perintah sqlite3 .backup gagal dengan exit code $LASTEXITCODE."
        }
    }
    else {
        $NodeCmd = Get-Command node -ErrorAction Stop
        $NodeHostJs = "const { DatabaseSync } = require('node:sqlite'); const q = String.fromCharCode(39); const db = new DatabaseSync(process.argv[1], { readOnly: true }); db.exec('VACUUM INTO ' + q + process.argv[2].split(q).join(q + q) + q); db.close();"
        & $NodeCmd.Source -e $NodeHostJs $DbPath $SqliteTarget
        if ($LASTEXITCODE -ne 0) {
            throw "Fallback backup Node node:sqlite gagal dengan exit code $LASTEXITCODE."
        }
    }
}

if (-not (Test-Path -LiteralPath $TargetFile)) {
    throw "File backup tidak terbentuk di: $TargetFile"
}
$BackupInfo = Get-Item -LiteralPath $TargetFile
if ($BackupInfo.Length -le 0) {
    throw "File backup kosong (0 byte): $TargetFile"
}

if ($RetentionDays -gt 0) {
    $Cutoff = (Get-Date).AddDays(-$RetentionDays)
    Get-ChildItem -LiteralPath $BackupDir -Filter "app-*.db" -File |
        Where-Object { $_.LastWriteTime -lt $Cutoff -and $_.FullName -ne $BackupInfo.FullName } |
        ForEach-Object {
            Remove-Item -LiteralPath $_.FullName -Force
            Write-Host "[backup-sqlite] Menghapus backup lama: $($_.Name)"
        }
}

Write-Host "[backup-sqlite] OK: $($BackupInfo.FullName) ($($BackupInfo.Length) bytes)"
