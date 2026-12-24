@echo off
setlocal EnableExtensions
chcp 65001 >nul

set "PROJECT_DIR=%~dp0"
set "NW_UPGRADE_TRIED="
set "HOST=127.0.0.1"
set "PORT=5173"
set "PORT_SWITCHED="
set "BRIDGE_PORT=5174"
rem The bridge permits only the local app origins unless NW_ALLOWED_ORIGINS is explicitly set.
if not defined NW_ALLOWED_ORIGINS set "NW_ALLOWED_ORIGINS=https://wyf-cloud.github.io"
set "APP_URL=http://%HOST%:%PORT%/"
set "BRIDGE_URL=http://%HOST%:%BRIDGE_PORT%/health"

where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js is not installed or is not on PATH.
  echo Install the current Node.js LTS release, then run this launcher again.
  pause
  exit /b 1
)

node.exe -e "const [major, minor] = process.versions.node.split('.').map(Number); if (!(major > 22 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19))) process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo Unsupported Node.js version. Use 20.19+ in the 20.x line, or 22.12+.
  pause
  exit /b 1
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo npm is not available. Repair the Node.js installation, then try again.
  pause
  exit /b 1
)

if exist "%PROJECT_DIR%node_modules\vite\bin\vite.js" goto :dependencies_ready
echo Project dependencies are missing. Installing them now with npm ci ...
pushd "%PROJECT_DIR%"
call npm.cmd ci
set "INSTALL_RESULT=%ERRORLEVEL%"
popd
if not "%INSTALL_RESULT%"=="0" goto :dependency_install_failed
if not exist "%PROJECT_DIR%node_modules\vite\bin\vite.js" goto :dependency_install_failed
:dependencies_ready

rem Reuse the bridge only when its non-sensitive health endpoint reports the expected version.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%BRIDGE_URL%' -TimeoutSec 2 -ErrorAction Stop; $j = $r.Content | ConvertFrom-Json; if ($j.ok -eq $true -and $j.diagnosticVersion -eq 2 -and $j.helperReload -eq $true -and -not [string]::IsNullOrWhiteSpace([string]$j.helperVersion)) { exit 0 }; exit 3 } catch { if ($_.Exception.Response) { if ([int]$_.Exception.Response.StatusCode -eq 404) { exit 3 }; exit 2 }; exit 1 }" >nul 2>&1
set "BRIDGE_CHECK=%ERRORLEVEL%"
if "%BRIDGE_CHECK%"=="0" goto :check_vite
if "%BRIDGE_CHECK%"=="3" goto :old_bridge
if "%BRIDGE_CHECK%"=="2" goto :bridge_port_conflict

:start_bridge
echo Starting the local browser-control service on %BRIDGE_URL% ...
start "Nanwang Performance Assistant - Browser Bridge" /min /D "%PROJECT_DIR%" cmd.exe /k "set NW_ALLOWED_ORIGINS=%NW_ALLOWED_ORIGINS%&& node.exe tools\browser-bridge.mjs"

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$deadline = (Get-Date).AddSeconds(60); do { try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%BRIDGE_URL%' -TimeoutSec 2 -ErrorAction Stop; $j = $r.Content | ConvertFrom-Json; if ($j.ok -eq $true -and $j.diagnosticVersion -eq 2 -and $j.helperReload -eq $true -and -not [string]::IsNullOrWhiteSpace([string]$j.helperVersion)) { exit 0 }; exit 3 } catch { if ($_.Exception.Response) { if ([int]$_.Exception.Response.StatusCode -eq 404) { exit 3 }; exit 2 } }; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $deadline); exit 1" >nul 2>&1
set "BRIDGE_CHECK=%ERRORLEVEL%"
if "%BRIDGE_CHECK%"=="0" goto :check_vite
if "%BRIDGE_CHECK%"=="3" goto :old_bridge
if "%BRIDGE_CHECK%"=="2" goto :bridge_port_conflict

echo The browser-control service did not become ready within 60 seconds.
echo Check its minimized console window for errors, then try again.
pause
exit /b 1

:check_vite
rem Reuse this app only when the Vite page signature matches.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%APP_URL%' -TimeoutSec 2 -ErrorAction Stop; if ($r.Content -match 'src/main.ts') { exit 0 }; exit 2 } catch { if ($_.Exception.Response) { exit 2 }; exit 1 }" >nul 2>&1
set "CHECK_RESULT=%ERRORLEVEL%"
if "%CHECK_RESULT%"=="0" goto :open_app
if "%CHECK_RESULT%"=="2" goto :vite_port_conflict

echo Starting the local assistant website on %APP_URL% ...
start "Nanwang Performance Assistant - Vite" /D "%PROJECT_DIR%" cmd.exe /k "npm run dev -- --host %HOST% --port %PORT% --strictPort"

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$deadline = (Get-Date).AddSeconds(60); do { try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%APP_URL%' -TimeoutSec 2 -ErrorAction Stop; if ($r.Content -match 'src/main.ts') { exit 0 }; exit 2 } catch { if ($_.Exception.Response) { exit 2 } }; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $deadline); exit 1" >nul 2>&1
set "CHECK_RESULT=%ERRORLEVEL%"
if "%CHECK_RESULT%"=="0" goto :open_app
if "%CHECK_RESULT%"=="2" goto :vite_port_conflict

echo The local website did not become ready within 60 seconds.
echo Check the Vite service window for errors, then try again.
pause
exit /b 1

:dependency_install_failed
echo Dependencies could not be installed. Check the npm error above, then run this launcher again.
pause
exit /b 1
:old_bridge
if defined NW_UPGRADE_TRIED goto :manual_upgrade
set "NW_UPGRADE_TRIED=1"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%PROJECT_DIR%tools\upgrade-idle-bridge.ps1"
set "UPGRADE_RESULT=%ERRORLEVEL%"
if "%UPGRADE_RESULT%"=="0" goto :start_bridge
if not "%UPGRADE_RESULT%"=="3" goto :manual_upgrade
echo 旧服务仍连着南网专用浏览器。已保留页面，先打开助手供资料整理和预检。
echo 请核对未保存内容，关闭南网专用浏览器的所有窗口，再双击启动助手。
goto :check_vite
:manual_upgrade
echo 旧版服务未能自动更新。请核对未保存内容，关闭南网专用浏览器和 Browser Bridge 窗口后再启动。
goto :check_vite
:bridge_port_conflict
echo Port %BRIDGE_PORT% is responding, but it is not this project's browser service.
echo Stop the other service using that port, then run this launcher again.
pause
exit /b 1

:vite_port_conflict
if defined PORT_SWITCHED goto :vite_port_conflict_manual
set "PORT_SWITCHED=1"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "if (Get-NetTCPConnection -State Listen -LocalPort 4173 -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }" >nul 2>&1
if errorlevel 1 goto :vite_port_conflict_manual
set "PORT=4173"
set "APP_URL=http://%HOST%:%PORT%/"
echo Port 5173 is occupied by another service. Falling back to %APP_URL% ...
goto :check_vite
:vite_port_conflict_manual
echo Port %PORT% is responding, but it is not this project's website.
echo Stop the other service using that port, then run this launcher again.
pause
exit /b 1
:open_app
echo Opening the assistant website. Use its button to open the dedicated South Grid browser.
start "" "%APP_URL%"
echo The assistant website and browser-control service stay open in their own windows.
echo Close their service windows to stop the local services.
exit /b 0
