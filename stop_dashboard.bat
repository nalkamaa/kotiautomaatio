@echo off
title Sammuta Aqara Koti Dashboard
echo Sammutetaan Aqara Koti Dashboard -palvelin (portti 8080)...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8080 " ^| findstr "LISTENING"') do (
    taskkill /F /PID %%a >nul 2>&1
)
echo Palvelin sammutettu.
timeout /t 2 /nobreak >nul
