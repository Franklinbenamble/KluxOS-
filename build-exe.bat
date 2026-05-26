@echo off
setlocal
cd /d "%~dp0"
title Klux Chat - EXE Builder

echo ================================================================
echo  Klux Messenger 2K - building Windows .exe with PyInstaller
echo ================================================================
echo.

REM ---- Make sure Python is on PATH ----
where python >nul 2>&1
if errorlevel 1 (
  echo [!] Python not found on PATH.
  echo     Install Python 3.10+ from https://www.python.org/downloads/
  echo     and tick "Add Python to PATH" during install.
  echo.
  pause
  exit /b 1
)

for /f "tokens=2" %%v in ('python --version') do echo  Using Python %%v
echo.

REM ---- Install / upgrade PyInstaller (only takes a few seconds if cached) ----
echo Installing / upgrading PyInstaller ...
python -m pip install --upgrade --quiet pyinstaller
if errorlevel 1 (
  echo [!] Could not install PyInstaller. Check your internet connection.
  pause
  exit /b 1
)

REM ---- Make sure cloudflared.exe is available (bundled for `host` command) ----
if not exist cloudflared.exe (
  echo Downloading cloudflared.exe (one-time, ~30 MB) ...
  powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'cloudflared.exe'"
  if errorlevel 1 (
    echo [!] Could not download cloudflared.exe. Check internet, or grab
    echo     it manually from https://github.com/cloudflare/cloudflared/releases
    echo     and drop it next to app.py, then re-run this script.
    pause
    exit /b 1
  )
)

REM ---- Clean any previous build artifacts ----
if exist build  rd /s /q build
if exist dist   rd /s /q dist
if exist KluxChat.spec del /q KluxChat.spec

echo.
echo Building KluxChat.exe ... (this can take 30-90 seconds)
echo.

python -m PyInstaller ^
  --noconfirm ^
  --onefile ^
  --noconsole ^
  --name KluxChat ^
  --add-data "public;public" ^
  --add-data "icons;icons" ^
  --add-data "defaults;defaults" ^
  --add-data "sounds;sounds" ^
  --add-binary "cloudflared.exe;." ^
  --hidden-import klux_tunnel ^
  app.py

if errorlevel 1 (
  echo.
  echo [!] Build failed. Scroll up to see the error.
  pause
  exit /b 1
)

echo.
echo ================================================================
echo  Done. Your .exe is at:
echo     %~dp0dist\KluxChat.exe
echo.
echo  How to distribute:
echo    1. Ship the single KluxChat.exe to your friends.
echo    2. They double-click it. The app launches in their browser as
echo       a full-screen window. They do NOT need Python installed.
echo    3. On first launch, the .exe creates these folders next to itself:
echo         accounts.json, data\, uploads\, icons\, defaults\, sounds\
echo       Tell users to keep the .exe in a folder where they have
echo       write permission (anywhere except Program Files).
echo.
echo  Bundle (optional): zip the dist\KluxChat.exe together with a
echo  short README.txt explaining "double-click to chat on the LAN".
echo ================================================================
echo.
pause
