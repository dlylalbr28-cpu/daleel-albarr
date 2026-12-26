@echo off
cd /d "%~dp0"
echo Starting Daleel Al Barr...
where py >nul 2>&1
if %errorlevel%==0 (
  start "Daleel Al Barr Server" /D "%~dp0" cmd /k "py -m http.server 8080"
) else (
  where python >nul 2>&1
  if errorlevel 1 (
    echo Python is not installed. Install Python and enable Add python.exe to PATH.
    pause
    exit /b
  )
  start "Daleel Al Barr Server" /D "%~dp0" cmd /k "python -m http.server 8080"
)
timeout /t 3 /nobreak >nul
start "" "http://localhost:8080"
