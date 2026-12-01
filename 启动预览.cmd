@echo off
chcp 65001 >nul
python "%~dp0server.py" --open
pause
