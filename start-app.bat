@echo off
cd /d "%~dp0"
if not exist node_modules\vite (
  echo Installing app dependencies...
  call npm.cmd install
  if errorlevel 1 exit /b 1
)
call npm.cmd run dev -- --host 127.0.0.1 --open
