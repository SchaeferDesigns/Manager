@echo off
rem Startet die Manager-Bruecke: verbindet die Manager-App mit Claude Code (dein Claude-Abo, kein API-Schluessel).
title Manager-Bruecke
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt. Bitte von nodejs.org installieren. & pause & exit /b 1)
echo Manager-Bruecke startet. Dieses Fenster offen lassen.
echo App: https://schaeferdesigns.github.io/Manager/
echo.
node bruecke\server.js
pause
