@echo off
cd /d "%~dp0"
echo Abra http://127.0.0.1:8000 no Chrome ou Edge.
echo Pressione Ctrl+C para encerrar.
where py >nul 2>nul
if not errorlevel 1 (
    py -m http.server 8000 --bind 127.0.0.1
) else (
    python -m http.server 8000 --bind 127.0.0.1
)
pause
