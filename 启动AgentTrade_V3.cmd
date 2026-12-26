@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 24 or open AgentTrade_V3.html in offline mode.
  pause
  exit /b 1
)
node.exe "v3\server.cjs"
if errorlevel 1 pause
