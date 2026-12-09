# Removes the Pomofocus Server scheduled task and stops the running server.
$taskName = 'Pomofocus Server'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Host "Tâche '$taskName' supprimée."
} else {
  Write-Host "Aucune tâche '$taskName'."
}
Get-NetTCPConnection -LocalPort 47615 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
