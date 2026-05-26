@echo off
title Klux Chat Y2K
cd /d "%~dp0"
echo Starting Klux Chat Y2K...
echo (Keep this window open while you use the app.)
echo.
python app.py
if errorlevel 1 (
  echo.
  echo *** Python could not run app.py. ***
  echo Make sure Python 3 is installed and on your PATH.
  pause
)
