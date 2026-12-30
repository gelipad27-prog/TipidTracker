@echo off
setlocal enabledelayedexpansion

REM Always run from this script's directory (critical for Windows Task Scheduler)
cd /d "%~dp0"

REM Ensure Node.js and Git are available in PATH even under Task Scheduler
set "PATH=%PATH%;C:\Program Files\nodejs;C:\Program Files\Git\cmd"

if not exist "logs" mkdir "logs"

echo ============================================================ >> "logs\scheduler.log"
echo [%date% %time%] Starting PH Price Tracker run >> "logs\scheduler.log"

node tracker.js --scheduled >> "logs\scheduler.log" 2>&1
set "TRACK_EXIT=%ERRORLEVEL%"
echo [%date% %time%] tracker.js exited with code !TRACK_EXIT! >> "logs\scheduler.log"

node push.js >> "logs\scheduler.log" 2>&1
set "PUSH_EXIT=%ERRORLEVEL%"
echo [%date% %time%] push.js exited with code !PUSH_EXIT! >> "logs\scheduler.log"

echo [%date% %time%] Finished PH Price Tracker run >> "logs\scheduler.log"
endlocal
exit /b 0
