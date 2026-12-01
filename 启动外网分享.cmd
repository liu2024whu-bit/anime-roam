@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set "ROAM_PYTHON=python"
if exist "%~dp0.work\share-runtime\Scripts\python.exe" set "ROAM_PYTHON=%~dp0.work\share-runtime\Scripts\python.exe"
set "ROAM_SHARE_SHELL=powershell.exe"
where pwsh.exe >nul 2>nul && set "ROAM_SHARE_SHELL=pwsh.exe"
if "%~1"=="" if exist "%~dp0.work\share-devtunnel.json" (
  "%ROAM_SHARE_SHELL%" -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0tools\start_fixed_share.ps1" -PythonExecutable "%ROAM_PYTHON%"
  if errorlevel 1 (
    pause
    exit /b 1
  )
  exit /b 0
)
"%ROAM_PYTHON%" -X utf8 server.py --share %*
if errorlevel 1 pause
