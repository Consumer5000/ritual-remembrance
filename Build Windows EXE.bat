@echo off
title Ritual Remembrance - Build Portable Windows EXE
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js is required. Install Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  call npm install
  if %errorlevel% neq 0 (
    pause
    exit /b 1
  )
)

call npm run pack:win
if %errorlevel% neq 0 (
  echo Build failed.
  pause
  exit /b 1
)

echo.
echo Done! Opening release\win-unpacked...
explorer "%~dp0release\win-unpacked"
