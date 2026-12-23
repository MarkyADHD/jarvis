@echo off
rem Jarvis v3 (Electron). The Python Jarvis ("Launch Jarvis.bat") is untouched.
cd /d "%~dp0"
rem Launch log: shows whether the Startup shortcut fired and why Jarvis didn't come up.
if not exist "%APPDATA%\jarvis\data" mkdir "%APPDATA%\jarvis\data"
echo %date% %time% launch>> "%APPDATA%\jarvis\data\launch.log"
if not exist node_modules\electron\dist\electron.exe call npm install>> "%APPDATA%\jarvis\data\launch.log" 2>&1
rem No log redirect on this line: a program Jarvis leaves running (Ollama) can keep the log locked, and then he would not open at all (22 Dec 2026).
start "" node_modules\electron\dist\electron.exe .
