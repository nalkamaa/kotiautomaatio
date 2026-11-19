@echo off
title Aqara Koti Dashboard
cd /d "%~dp0"

netstat -ano | findstr ":8080 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
    echo Kaynnistetaan Aqara Koti Dashboard -taustapalvelin...
    start "Aqara Dashboard Server" /min cmd /c "node server.js"
    timeout /t 2 /nobreak >nul
) else (
    echo Aqara Dashboard -palvelin on jo kaynnissa portissa 8080.
)

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:8080
) else if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=http://localhost:8080
) else (
    start http://localhost:8080
)
