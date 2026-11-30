@echo off
title MejoraContactos - Servidor Local
cd /d "%~dp0"
echo Iniciando MejoraContactos en http://localhost:5175 ...
npm run dev -- --open
pause
