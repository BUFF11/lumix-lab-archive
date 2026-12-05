@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo 没有找到 python，请先安装 Python 3，或直接双击 index.html 在本机看。
  pause
  exit /b 1
)

set "IP="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "$c = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1; if ($c) { $c.IPv4Address.IPAddress }"`) do set "IP=%%i"
if not defined IP set "IP=127.0.0.1"

echo.
echo 手机和电脑连同一个 Wi-Fi。
echo 在手机浏览器打开： http://%IP%:8080/
echo.
echo 电脑本机打开： http://127.0.0.1:8080/
echo 关闭此窗口即停止服务。
echo.
python scripts\serve.py 8080
pause