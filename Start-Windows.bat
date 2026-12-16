@echo off
title Conductor
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
