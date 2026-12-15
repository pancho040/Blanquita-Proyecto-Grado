@echo off
title Blanquita - Instalador y Lanzador
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-y-lanzador.ps1"
if errorlevel 1 pause
