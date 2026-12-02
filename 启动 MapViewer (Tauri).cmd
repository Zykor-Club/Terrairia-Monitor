@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0tauri"
set EXE=%~dp0tauri\target\release\mapviewer.exe
if not exist "%EXE%" (
  echo 还没有编译。先执行：
  echo   cd MapViewer\tauri
  echo   cargo build --release
  pause
  exit /b 1
)
if "%~1"=="" (
  start "MapViewer" "%EXE%"
) else (
  start "MapViewer" "%EXE%" "%~1"
)
exit /b 0