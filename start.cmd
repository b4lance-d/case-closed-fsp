@echo off
chcp 65001 >nul
rem Double-click to run Case Closed on http://localhost:3000
cd /d "%~dp0"

rem Port 3000 busy = the server is already running in another window.
netstat -ano | findstr /R /C:"127.0.0.1:3000 .*LISTENING" /C:"0.0.0.0:3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo.
  echo ПОМИЛКА: порт 3000 уже зайнятий - сервер Case Closed, найімовірніше, вже запущений.
  echo Сайт працює: http://localhost:3000
  echo Щоб перезапустити, закрийте інше вікно сервера і запустіть start.cmd знову.
  echo Якщо вікна не видно:  netstat -ano ^| findstr :3000   потім   taskkill /PID ^<номер^> /F
  echo.
  pause
  exit /b 1
)

rem Use the portable Node.js in C:\Users\<you>\tools if node is not on PATH.
where node >nul 2>nul || set "PATH=%USERPROFILE%\tools\node-v26.15.0-win-x64;%PATH%"
where node >nul 2>nul || (echo Node.js not found. Install Node.js LTS from https://nodejs.org & pause & exit /b 1)

if not exist node_modules call npm install || (pause & exit /b 1)
call npm run build || (pause & exit /b 1)
call npm start
pause
