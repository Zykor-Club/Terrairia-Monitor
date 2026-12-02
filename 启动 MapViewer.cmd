@echo off
chcp 65001 >nul
setlocal
rem DSH 的工具进程里带着 ELECTRON_RUN_AS_NODE=1，会让 electron.exe 当 Node 用，必须清掉。
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0electron"
set EXE=%~dp0electron\node_modules\electron\dist\electron.exe
if not exist "%EXE%" (
  echo 找不到 Electron：%EXE%
  echo 先在 electron 目录执行 npm install。
  pause
  exit /b 1
)
echo 正在启动 MapViewer（Electron）...
echo 崩溃日志：%TEMP%\MapViewer-electron.log
echo.
rem 前台运行：崩了能看到输出；带 --disable-gpu 规避本机 GPU 驱动问题。
"%EXE%" . --no-sandbox --disable-gpu
echo.
echo 进程已退出，退出码 %ERRORLEVEL%
echo 如果闪退，请把上面的输出和日志文件发回来。
pause