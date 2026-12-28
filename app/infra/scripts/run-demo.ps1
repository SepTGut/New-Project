[CmdletBinding()]
param(
    [switch]$CleanupOnly,
    [string]$OpnameUrl = "",
    [string]$WplUrl = "",
    [ValidateSet("", "whatsapp", "telegram", "both")]
    [string]$Channels = "",
    [string]$TelegramToken = "",
    [ValidateSet("auto", "docker", "podman")]
    [string]$Engine = "auto"
)

$ErrorActionPreference = "Stop"

$AppRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$ComposeMain = Join-Path $AppRoot "infra\compose.yaml"
$ComposeLocal = Join-Path $AppRoot "infra\compose.local.yaml"
$DemoEnvPath = Join-Path $AppRoot "infra\.env.demo"
$ExampleEnvPath = Join-Path $AppRoot "infra\.env.example"
$InitEnvScript = Join-Path $AppRoot "infra\scripts\init-env.ps1"
$DemoProject = "opname-demo"

function Invoke-QuietNative {
    param(
        [string]$Exe,
        [string[]]$ArgList
    )

    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $Exe @ArgList *> $null
        return $LASTEXITCODE
    }
    catch {
        return 1
    }
    finally {
        $ErrorActionPreference = $prevPref
    }
}

function Resolve-ContainerCli {
    param(
        [string]$Preferred,
        [switch]$AllowStoppedDaemon
    )

    $candidates = if ($Preferred -ne "auto") { @($Preferred) } else { @("docker", "podman") }
    foreach ($name in $candidates) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if (-not $cmd) { continue }

        $composeExit = Invoke-QuietNative -Exe $cmd.Source -ArgList @("compose", "version")
        $infoExit = Invoke-QuietNative -Exe $cmd.Source -ArgList @("info")
        if ($composeExit -eq 0 -and $infoExit -eq 0) {
            return $cmd.Source
        }
        if ($AllowStoppedDaemon -and ($composeExit -eq 0 -or $infoExit -ne 0)) {
            return $cmd.Source
        }
    }

    if ($AllowStoppedDaemon) {
        return $null
    }
    throw "Docker Desktop or Podman Machine is not running. Start Docker Desktop (or run 'podman machine start') and try again."
}

function Test-PortInUse {
    param([int]$Port)

    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $connected = $iar.AsyncWaitHandle.WaitOne(400, $false)
        if ($connected -and $client.Connected) {
            $client.EndConnect($iar)
            return $true
        }
        return $false
    }
    catch {
        return $false
    }
    finally {
        $client.Dispose()
    }
}

function Get-DemoEnvValue {
    param(
        [string]$Path,
        [string]$Key,
        [string]$DefaultValue = ""
    )
    if (-not (Test-Path -LiteralPath $Path)) {
        return $DefaultValue
    }
    foreach ($line in (Get-Content -LiteralPath $Path)) {
        if ($line -match "^\s*$Key=(.*)$") {
            return $Matches[1].Trim()
        }
    }
    return $DefaultValue
}

function Invoke-DemoCleanup {
    param([string]$CliPath)

    Write-Host ""
    Write-Host "[demo] Stopping containers and wiping ALL temporary demo data, volumes, and secrets..."

    $cleanupEnv = if (Test-Path -LiteralPath $DemoEnvPath) { $DemoEnvPath } else { $ExampleEnvPath }
    $env:APP_ENV_FILE = if (Test-Path -LiteralPath $DemoEnvPath) { ".env.demo" } else { ".env.example" }
    $waWasEnabled = (Get-DemoEnvValue -Path $cleanupEnv -Key "WA_ENABLED" -DefaultValue "true").ToLowerInvariant() -eq "true"

    if (-not [string]::IsNullOrWhiteSpace($CliPath)) {
        if ((Invoke-QuietNative -Exe $CliPath -ArgList @("info")) -eq 0) {
            if ($waWasEnabled) {
                try {
                    # Best-effort WhatsApp unlink so the demo device disconnects cleanly before wiping volumes.
                    [void](Invoke-QuietNative -Exe $CliPath -ArgList @(
                        "compose", "-p", $DemoProject, "--env-file", $cleanupEnv,
                        "--profile", "waha",
                        "-f", $ComposeMain, "-f", $ComposeLocal,
                        "exec", "-T", "api", "node", "-e",
                        "fetch('http://waha:3000/api/sessions/' + (process.env.WAHA_SESSION || 'default') + '/logout', { method: 'POST', headers: { 'X-Api-Key': process.env.WAHA_API_KEY || '' }, signal: AbortSignal.timeout(3000) }).catch(() => {})"
                    ))
                }
                catch {
                    # Ignore logout errors when api/waha is already stopped.
                }
            }

            try {
                $prevPref = $ErrorActionPreference
                $ErrorActionPreference = "Continue"
                try {
                    & $CliPath compose -p $DemoProject --env-file $cleanupEnv --profile waha -f $ComposeMain -f $ComposeLocal down -v --remove-orphans
                }
                finally {
                    $ErrorActionPreference = $prevPref
                }
            }
            catch {
                Write-Warning "[demo] Compose teardown warning: $($_.Exception.Message)"
            }
        }
        else {
            Write-Warning "[demo] Container runtime daemon is stopped; skipping container/volume teardown."
        }
    }

    if (Test-Path -LiteralPath $DemoEnvPath) {
        Remove-Item -LiteralPath $DemoEnvPath -Force -ErrorAction SilentlyContinue
        Write-Host "[demo] Deleted temporary env: $DemoEnvPath"
    }

    Remove-Item Env:APP_ENV_FILE -ErrorAction SilentlyContinue
    Remove-Item Env:COMPOSE_PROFILES -ErrorAction SilentlyContinue
    Write-Host "[demo] Cleanup complete: temporary .env, SQLite DB volume, and bot sessions wiped."
}

if ($CleanupOnly) {
    $cleanupCli = Resolve-ContainerCli -Preferred $Engine -AllowStoppedDaemon
    Invoke-DemoCleanup -CliPath $cleanupCli
    exit 0
}

Write-Host "====================================================================="
Write-Host "  OPNAME + WPL EPHEMERAL LIVE DEMO (NO DATA SAVED AFTER STOP)"
Write-Host "====================================================================="
Write-Host ""

$Cli = Resolve-ContainerCli -Preferred $Engine
Write-Host "[demo] Using container runtime: $(Split-Path -Leaf $Cli)"

if (Test-Path -LiteralPath $DemoEnvPath) {
    Write-Host "[demo] Cleaning up leftover files from a previous demo session..."
    Invoke-DemoCleanup -CliPath $Cli
}

if (Test-PortInUse -Port 8080) {
    throw "Port 127.0.0.1:8080 is already in use. Stop your other stack before starting a demo."
}

$originalTreatCtrlC = [Console]::TreatControlCAsInput

try {
    # 1. Generate isolated temporary infra/.env.demo (never overwrites infra/.env).
    $initArgs = @(
        "-NoProfile", "-ExecutionPolicy", "Bypass",
        "-File", $InitEnvScript,
        "-OutputPath", $DemoEnvPath,
        "-OpnameUrl", $OpnameUrl,
        "-WplUrl", $WplUrl,
        "-Force"
    )
    if (-not [string]::IsNullOrWhiteSpace($Channels)) {
        $initArgs += @("-Channels", $Channels)
    }
    if (-not [string]::IsNullOrWhiteSpace($TelegramToken)) {
        $initArgs += @("-TelegramToken", $TelegramToken)
    }
    & powershell @initArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to initialize temporary demo environment."
    }

    $demoWaEnabled = (Get-DemoEnvValue -Path $DemoEnvPath -Key "WA_ENABLED" -DefaultValue "true").ToLowerInvariant() -eq "true"
    $demoTgEnabled = (Get-DemoEnvValue -Path $DemoEnvPath -Key "TELEGRAM_ENABLED" -DefaultValue "false").ToLowerInvariant() -eq "true"
    $env:COMPOSE_PROFILES = if ($demoWaEnabled) { "waha" } else { "" }

    Write-Host ""
    Write-Host "---------------------------------------------------------------------"
    Write-Host "STEP 2: Paste the two secrets printed above into Google Apps Script"
    Write-Host "        (Extensions -> Apps Script -> Project Settings -> Script Properties)"
    Write-Host "        Property name: WEBHOOK_HMAC_SECRET"
    Write-Host "---------------------------------------------------------------------"
    [void](Read-Host "Press ENTER after saving WEBHOOK_HMAC_SECRET in BOTH Google Sheets")

    # 2. Verify GAS webhooks using host node or ephemeral node:26-slim container.
    while ($true) {
        Write-Host ""
        Write-Host "[demo] Verifying OpName and WPL GAS Web App endpoints..."
        $hostNode = Get-Command node -ErrorAction SilentlyContinue
        if ($hostNode) {
            & $hostNode.Source (Join-Path $AppRoot "scripts\verify-gas-webhooks.mjs") --env $DemoEnvPath
        }
        else {
            & $Cli run --rm -v "${AppRoot}:/work" -w /work node:26-slim node scripts/verify-gas-webhooks.mjs --env infra/.env.demo
        }

        if ($LASTEXITCODE -eq 0) {
            break
        }

        Write-Host ""
        $choice = (Read-Host "GAS verification failed. [R]etry, [S]kip anyway, or [Q]uit & wipe demo? (R/S/Q)").Trim().ToUpperInvariant()
        if ($choice -eq "S") {
            Write-Warning "[demo] Continuing without passing GAS webhook verification."
            break
        }
        if ($choice -eq "Q") {
            throw "Demo aborted by user during GAS webhook verification."
        }
    }

    # 3. Boot ephemeral Compose project opname-demo with isolated volumes.
    $env:APP_ENV_FILE = ".env.demo"
    $composeProfileArgs = if ($demoWaEnabled) { @("--profile", "waha") } else { @() }
    Write-Host ""
    Write-Host "[demo] Building and starting ephemeral containers (project: $DemoProject, WA=$demoWaEnabled, Telegram=$demoTgEnabled)..."
    & $Cli compose -p $DemoProject --env-file $DemoEnvPath @composeProfileArgs -f $ComposeMain -f $ComposeLocal up -d --build
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to start demo containers."
    }

    Write-Host "[demo] Waiting for API gateway health check..."
    $apiReady = $false
    for ($i = 0; $i -lt 30; $i++) {
        $probeExit = Invoke-QuietNative -Exe $Cli -ArgList @(
            "compose", "-p", $DemoProject, "--env-file", $DemoEnvPath,
            "-f", $ComposeMain, "-f", $ComposeLocal,
            "exec", "-T", "api", "node", "-e",
            "fetch('http://127.0.0.1:4000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
        )
        if ($probeExit -eq 0) {
            $apiReady = $true
            break
        }
        Start-Sleep -Seconds 2
    }
    if (-not $apiReady) {
        throw "API container did not become ready in time."
    }

    # 4. Seed temporary admin account interactively (password stays only inside ephemeral volume).
    Write-Host ""
    Write-Host "---------------------------------------------------------------------"
    Write-Host "STEP 4: Create a temporary Admin login for this demonstration"
    Write-Host "---------------------------------------------------------------------"
    & $Cli compose -p $DemoProject --env-file $DemoEnvPath -f $ComposeMain -f $ComposeLocal exec -it api node apps/api/dist/cli/seedAdmin.js
    if ($LASTEXITCODE -ne 0) {
        throw "Admin seeding failed."
    }

    # 5. Optional sample faq.xlsx load for instant !faq & /faq demo.
    $sampleFaqXlsx = Join-Path (Split-Path -Parent $AppRoot) "OLD\ppo\faq.xlsx"
    if (Test-Path -LiteralPath $sampleFaqXlsx) {
        Write-Host ""
        $loadFaq = (Read-Host "Load procurement demo data from OLD\ppo\faq.xlsx for !faq and /faq? [Y/n]").Trim().ToLowerInvariant()
        if ($loadFaq -eq "" -or $loadFaq -eq "y" -or $loadFaq -eq "yes") {
            & $Cli compose -p $DemoProject --env-file $DemoEnvPath -f $ComposeMain -f $ComposeLocal cp $sampleFaqXlsx api:/tmp/faq.xlsx
            if ($LASTEXITCODE -eq 0) {
                & $Cli compose -p $DemoProject --env-file $DemoEnvPath -f $ComposeMain -f $ComposeLocal exec -T api node apps/api/dist/cli/importFaqXlsx.js /tmp/faq.xlsx
                & $Cli compose -p $DemoProject --env-file $DemoEnvPath -f $ComposeMain -f $ComposeLocal exec -T api rm -f /tmp/faq.xlsx *> $null
            }
        }
    }

    Write-Host ""
    Write-Host "====================================================================="
    Write-Host "  DEMO IS RUNNING AT: http://localhost:8080/admin"
    Write-Host "  PWA Home:           http://localhost:8080"
    Write-Host "  A4 Print Cards:     http://localhost:8080/opname/print"
    Write-Host "  FAQ & Procurement:  http://localhost:8080/faq"
    Write-Host "====================================================================="
    Write-Host ""
    Write-Host "IMPORTANT: To exit cleanly and wipe all data/sessions, press ENTER or Ctrl+C here."
    Write-Host "           (Avoid closing the window with [X]. If you do, run: run-demo.bat --cleanup)"
    Write-Host ""

    try {
        Start-Process "http://localhost:8080/admin"
    }
    catch {
        # Ignore headless/non-desktop browser open errors.
    }

    [Console]::TreatControlCAsInput = $true
    Write-Host "Demo active. Press ENTER, Q, or Ctrl+C when finished to stop & wipe everything..."
    while ($true) {
        $key = [Console]::ReadKey($true)
        $isCtrlC = (($key.Modifiers -band [ConsoleModifiers]::Control) -ne 0) -and ($key.Key -eq [ConsoleKey]::C)
        if ($isCtrlC -or $key.Key -eq [ConsoleKey]::Enter -or $key.Key -eq [ConsoleKey]::Q) {
            break
        }
    }
}
finally {
    [Console]::TreatControlCAsInput = $originalTreatCtrlC
    Invoke-DemoCleanup -CliPath $Cli
}
