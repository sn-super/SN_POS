@echo off
setlocal
title SN Super Mart POS - Windows setup
cd /d "%~dp0"
echo SN Super Mart POS for 64-bit Windows
echo This installs the app for your Windows user and creates a desktop shortcut.
echo First-time setup requires internet. Close SN POS before installing an update.
echo The local register data stays in your Windows roaming application data.
pause
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $root=(Get-Location).Path; $dest=Join-Path $env:LOCALAPPDATA 'Programs\SN-Super-Mart-POS'; $runtime=Join-Path $root 'runtime'; if (!(Test-Path 'app\main.mjs')) {throw 'Extract the entire ZIP before running setup.'}; if (Get-Process -Name 'SN-POS' -ErrorAction SilentlyContinue) {throw 'Close SN POS and try again.'}; if (!(Test-Path 'runtime\electron.exe')) { [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Write-Host 'Downloading the official Electron runtime from GitHub...'; $r=Invoke-RestMethod 'https://api.github.com/repos/electron/electron/releases/latest'; $asset=$r.assets | Where-Object {$_.name -eq ('electron-'+$r.tag_name+'-win32-x64.zip')} | Select-Object -First 1; if(!$asset -or $asset.digest -notmatch '^sha256:[0-9a-f]{64}$'){throw 'Official runtime checksum unavailable.'}; $tmp=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()+'.zip'); $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri $asset.browser_download_url -OutFile $tmp; if(('sha256:'+(Get-FileHash -Algorithm SHA256 $tmp).Hash) -ne $asset.digest){throw 'Download did not pass verification.'}; Expand-Archive -LiteralPath $tmp -DestinationPath $runtime -Force; Remove-Item -LiteralPath $tmp }; New-Item -Path $dest -ItemType Directory -Force | Out-Null; Copy-Item 'runtime\*' -Destination $dest -Recurse -Force; $exe=Join-Path $dest 'SN-POS.exe'; Move-Item -LiteralPath (Join-Path $dest 'electron.exe') -Destination $exe -Force; Copy-Item 'app' -Destination (Join-Path $dest 'resources') -Recurse -Force; $lnk=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'SN Super Mart POS.lnk')); $lnk.TargetPath=$exe; $lnk.WorkingDirectory=$dest; $lnk.Save(); Write-Host 'Setup complete. Open SN Super Mart POS from your desktop.'"
if errorlevel 1 echo Setup failed. Check the message above.
pause
