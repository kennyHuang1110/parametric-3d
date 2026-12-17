@echo off
rem One-click deploy: git pull -> npm install -> build -> restart http://localhost:3000
rem   deploy.bat            pull + install + build + restart
rem   deploy.bat nopull     skip git pull (use the code as it is)
rem   deploy.bat restart    only restart the server (no build)
rem (ASCII only: cmd reads this file in the system code page.)
setlocal
cd /d "%~dp0"
set PORT=3000
set MODE=%~1

where node >nul 2>nul
if errorlevel 1 (
  echo [deploy] node not found: install Node.js 20 or newer first
  exit /b 1
)

if /i "%MODE%"=="restart" goto restart

if /i "%MODE%"=="nopull" goto install
if not exist ".git" goto install
echo [deploy] git pull...
git pull --ff-only
if errorlevel 1 (
  echo [deploy] git pull failed: commit or stash local changes first, or run "deploy.bat nopull"
  exit /b 1
)

:install
echo [deploy] npm install...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo [deploy] npm install failed
  exit /b 1
)

echo [deploy] npm run build...
call npm run build
if errorlevel 1 (
  echo [deploy] build failed: the old server was left running
  exit /b 1
)

:restart
echo [deploy] stopping anything on port %PORT%...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"

echo [deploy] starting npm start in a new window...
start "parametric-3d :%PORT%" cmd /k "cd /d "%~dp0" && npm start"

echo [deploy] waiting for the server...
set /a tries=0
:wait
set /a tries+=1
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing http://localhost:%PORT%/ -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 goto up
if %tries% geq 30 (
  echo [deploy] no answer after 60 s: check the server window
  exit /b 1
)
rem (not "timeout": it refuses to run when stdin is redirected)
powershell -NoProfile -Command "Start-Sleep -Seconds 2"
goto wait

:up
echo [deploy] ready: http://localhost:%PORT%
start "" http://localhost:%PORT%
endlocal
