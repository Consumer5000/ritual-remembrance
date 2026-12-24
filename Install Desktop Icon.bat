@echo off
title Ritual Remembrance — Install Desktop Icon
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js is required. Install Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)

echo.
echo  Installing Desktop shortcut for Ritual Remembrance...
echo.
node "%~dp0scripts\install-shortcut.mjs"
if %errorlevel% neq 0 (
  echo Failed to create desktop shortcut.
  pause
  exit /b 1
)

echo.
echo  Done! Double-click "Ritual Remembrance" on your Desktop anytime.
echo.
timeout /t 4 >nul
