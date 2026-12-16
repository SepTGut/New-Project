@echo off
setlocal
set "APP_DIR=%~dp0"
set "NO_PAUSE=0"
set "CLEANUP_ARG="

:parse_args
if "%~1"=="" goto run
if /I "%~1"=="--cleanup" (
  set "CLEANUP_ARG=-CleanupOnly"
  shift
  goto parse_args
)
if /I "%~1"=="/cleanup" (
  set "CLEANUP_ARG=-CleanupOnly"
  shift
  goto parse_args
)
if /I "%~1"=="--nopause" (
  set "NO_PAUSE=1"
  shift
  goto parse_args
)
shift
goto parse_args

:run
pushd "%APP_DIR%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%APP_DIR%infra\scripts\run-demo.ps1" %CLEANUP_ARG%
set "EXIT_CODE=%ERRORLEVEL%"
popd

if "%NO_PAUSE%"=="0" (
  echo.
  pause
)
exit /b %EXIT_CODE%
