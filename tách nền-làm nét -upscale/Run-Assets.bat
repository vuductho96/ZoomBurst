@echo off
setlocal
if "%~1"=="" (
    start "" powershell.exe -NoLogo -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0Asset-UI.ps1"
    exit /b
)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Process-Assets.ps1" %*
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%