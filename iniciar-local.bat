@echo off
cd /d "%~dp0"
echo Iniciando o sistema TRT Questoes em http://localhost:8000 ...
start "" cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:8000"
python -m http.server 8000
pause
