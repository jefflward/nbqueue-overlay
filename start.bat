@echo off
setlocal enabledelayedexpansion
rem Double-click to start the overlay on Windows. Installs what it needs on first run.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo Node.js is not installed.
    echo Download the LTS version from https://nodejs.org, install it, then double-click this file again.
    goto :fail
)

node -e "process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)"
if errorlevel 1 (
    echo Your Node.js is too old. You need version 22 or newer.
    echo Download the LTS version from https://nodejs.org, install it, then double-click this file again.
    goto :fail
)

if not exist node_modules (
    echo First run: installing dependencies. This can take a minute...
    call npm install
    if errorlevel 1 goto :fail
)

if not exist .env.local (
    echo.
    echo Paste your queue URL. Type ^^!q list in your chat to get it.
    echo It looks like https://nbq.gerhard.dev/your-id
    :ask
    set "QUEUE_URL="
    set /p "QUEUE_URL=Queue URL: "
    if not defined QUEUE_URL goto :ask
    set "QUEUE_URL=!QUEUE_URL: =!"
    if /i not "!QUEUE_URL:~0,8!"=="https://" (
        echo That needs to start with https:// - try again.
        goto :ask
    )
    >.env.local echo QUEUE_URL=!QUEUE_URL!
    echo Saved. Delete the file .env.local if you ever need to change it.
)

echo.
echo Starting. Leave this window open while you stream. Close it to stop.
echo OBS Browser source URL: http://localhost:3000/
echo.
call npx tsx src/index.ts

:fail
echo.
pause
exit /b 1
