@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
py -3 -c "import sys, venv; sys.exit(sys.version_info[:2] < (3, 11))" >nul 2>nul
if errorlevel 1 goto python
py -3 -X utf8 start.py %*
goto done
:python
python -c "import sys, venv; sys.exit(sys.version_info[:2] < (3, 11))" >nul 2>nul
if errorlevel 1 (
  echo 请先从 https://www.python.org/downloads/ 安装 Python 3.12，并将 Python 添加到 PATH。
  pause
  exit /b 1
)
python -X utf8 start.py %*
:done
if errorlevel 1 (
  pause
  exit /b 1
)
