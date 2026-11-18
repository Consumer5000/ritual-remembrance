@echo off
title Ritual Remembrance — Launcher
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo  Node.js was not found on this PC.
  echo  Please install Node.js LTS from https://nodejs.org/ and double-click this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo.
  echo  First-time setup: installing dependencies...
  echo.
  call npm install
  if %errorlevel% neq 0 (
    echo.
    echo  npm install failed. Please check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo.
echo  Starting Ritual Remembrance...
echo.
call npm start
if %errorlevel% neq 0 (
  echo.
  echo  Ritual Remembrance exited with an error.
  pause
)
