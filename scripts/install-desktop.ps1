<#
  Publie l'application de bureau Pomofocus (WPF, .NET 10) dans
  %LOCALAPPDATA%\Programs\Pomofocus et crée un raccourci dans le menu Démarrer.

  Usage : powershell -ExecutionPolicy Bypass -File scripts\install-desktop.ps1
  Le lancement avec Windows se règle ensuite dans l'app (Réglages > Bureau).
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root 'desktop\Pomofocus.Desktop\Pomofocus.Desktop.csproj'
$dest = Join-Path $env:LOCALAPPDATA 'Programs\Pomofocus'

# Une instance en cours verrouille l'exécutable.
Get-Process Pomofocus -ErrorAction SilentlyContinue | Stop-Process -Force -Confirm:$false

Write-Host "Publication vers $dest ..."
# Dépendant du framework (runtime .NET 10 Desktop requis) et sans RID : aucun pack
# de runtime à télécharger, l'application pèse moins d'1 Mo.
dotnet publish $project -c Release -p:DebugType=none -o $dest -nologo -v q
if ($LASTEXITCODE -ne 0) { throw "dotnet publish a échoué ($LASTEXITCODE)" }

$exe = Join-Path $dest 'Pomofocus.exe'
$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Pomofocus.lnk'
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $exe
$s.WorkingDirectory = $dest
$s.IconLocation = "$exe,0"
$s.Description = 'Pomofocus — minuteur pomodoro et widgets'
$s.Save()

Write-Host "Installé : $exe"
Write-Host "Raccourci : $lnk"
