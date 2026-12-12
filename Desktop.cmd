@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Please install Node.js 22.16 or newer with npm. & pause & exit /b 1)
if not exist node_modules\@qwen-code\qwen-code\cli-entry.js (
 call npm ci --ignore-scripts --no-audit --no-fund
 if errorlevel 1 goto fail
)
if not exist desktop\node_modules\electron\cli.js (
 call npm ci --prefix desktop --ignore-scripts --no-audit --no-fund
 if errorlevel 1 goto fail
)
call npm run desktop -- %*
if not errorlevel 1 exit /b 0
:fail
pause
exit /b 1
