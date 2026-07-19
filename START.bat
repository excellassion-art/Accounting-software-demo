@echo off
echo Starting AI Accounting System...
cd backend
if not exist "node_modules" (
  echo Installing dependencies (first time only)...
  call npm install
)
call npm start
pause
