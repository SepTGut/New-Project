@echo off
setlocal
call "%~dp0app\run-demo.bat" %*
exit /b %ERRORLEVEL%
