@echo off
title Universal AI Meeting Assistant - Local Backend
cd /d "%~dp0"
echo Starting Universal AI Meeting Assistant backend on http://localhost:8080 ...
echo Keep this window open while using the Chrome extension.
echo.
node scripts\local-backend.mjs
pause
