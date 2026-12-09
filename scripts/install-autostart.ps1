<#
  Starts the Pomofocus server automatically at every logon of the current user,
  hidden, with automatic restart if it crashes. Windows' equivalent of a cron @reboot job.

  Usage:  powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
  Remove: powershell -ExecutionPolicy Bypass -File scripts\uninstall-autostart.ps1
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$taskName = 'Pomofocus Server'
$port = 47615

$node = (Get-Command node -ErrorAction Stop).Source
Write-Host "Node : $node"

# The server serves the built web client: build it if needed.
if (-not (Test-Path (Join-Path $root 'web\dist\index.html'))) {
  Write-Host 'Construction du client web...'
  Push-Location (Join-Path $root 'web')
  try { npm install --no-audit --no-fund; npm run build } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $root 'server\node_modules'))) {
  Push-Location (Join-Path $root 'server')
  try { npm install --no-audit --no-fund --omit=dev } finally { Pop-Location }
}

# wscript runs node hidden (no console window) and waits for it, so the task keeps
# running and Task Scheduler restarts the server if it exits with an error.
$action = New-ScheduledTaskAction `
  -Execute "$env:SystemRoot\System32\wscript.exe" `
  -Argument "//B //Nologo `"$root\scripts\run-hidden.vbs`" `"$node`"" `
  -WorkingDirectory "$root\server"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -StartWhenAvailable -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Description "Serveur Pomofocus (port $port)" -Force | Out-Null
Write-Host "Tâche planifiée '$taskName' enregistrée (au démarrage de session)."

# Start it now too, unless something already listens on the port.
if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
  Start-ScheduledTask -TaskName $taskName
  Start-Sleep -Seconds 3
}
try {
  $h = Invoke-RestMethod "http://localhost:$port/api/health" -TimeoutSec 5
  Write-Host "Serveur en ligne : http://localhost:$port (ok=$($h.ok))"
} catch {
  Write-Warning "Le serveur ne répond pas encore. Journal : $root\data\server.log"
}
