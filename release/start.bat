@echo off
setlocal
cd /d "%~dp0"
set "PORT=3100"
set "HOSTNAME=127.0.0.1"
if not exist data mkdir data
echo TaskMap starting at http://127.0.0.1:%PORT%  (Ctrl+C to stop)
"runtime\node.exe" server.js
pause
