@echo off
title Ritual Remembrance — Smart Launcher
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

echo.
echo  Starting Ritual Remembrance...
echo.
node "%~dp0scripts\smart-launch.mjs"
if %errorlevel% neq 0 (
  echo.
  echo  Ritual Remembrance exited with an error.
  pause
)
