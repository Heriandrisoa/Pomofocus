<#
  Redémarre le serveur Pomofocus lancé par la tâche planifiée « Pomofocus Server ».

  La tâche passe par wscript (run-hidden.vbs), qui rend la main tout de suite :
  Stop-ScheduledTask ne tue donc pas Node, et le nouveau Node ne trouve pas le port libre.
  On arrête d'abord le processus qui écoute sur le port, puis on relance la tâche.

  Usage : powershell -ExecutionPolicy Bypass -File scripts\restart-server.ps1
#>
param([int]$Port = 47615)

$c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($c) { Stop-Process -Id $c.OwningProcess -Force -Confirm:$false; Start-Sleep -Milliseconds 800 }
Start-ScheduledTask -TaskName 'Pomofocus Server'
for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 500
  try { Invoke-RestMethod "http://127.0.0.1:$Port/api/health" | Out-Null; Write-Host "Serveur prêt sur le port $Port"; exit 0 } catch { }
}
Write-Error "Le serveur ne répond pas sur le port $Port"
exit 1
