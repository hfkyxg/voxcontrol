@echo off
chcp 65001 >nul
setlocal EnableExtensions
title VoxControl - Servidor

set "ROOT_DIR=%~dp0"
set "NODE_DIR=%ROOT_DIR%receiver-node"
if not defined PORT set "PORT=8080"
if not defined WS_PORT set "WS_PORT=8765"

echo ============================================================
echo    VoxControl - Iniciando servidor para PC + Celular
echo ============================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale em https://nodejs.org e rode novamente.
  echo.
  pause
  exit /b 1
)

if not exist "%NODE_DIR%\server.js" (
  echo [ERRO] Arquivo nao encontrado: "%NODE_DIR%\server.js"
  echo.
  pause
  exit /b 1
)

set "FW_OK=0"
net session >nul 2>&1
if not errorlevel 1 (
  netsh advfirewall firewall delete rule name="VoxControl HTTP" >nul 2>&1
  netsh advfirewall firewall add rule name="VoxControl HTTP" dir=in action=allow protocol=TCP localport=%PORT% >nul 2>&1
  netsh advfirewall firewall delete rule name="VoxControl WS" >nul 2>&1
  netsh advfirewall firewall add rule name="VoxControl WS" dir=in action=allow protocol=TCP localport=%WS_PORT% >nul 2>&1
  set "FW_OK=1"
)

set "ALREADY=0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 set "ALREADY=1"

if "%ALREADY%"=="0" (
  echo Iniciando servidor Node.js...
  start "VoxControl - Servidor Node" /D "%NODE_DIR%" cmd /k "title VoxControl - Servidor Node && node server.js"
  call :wait_health
  if errorlevel 1 (
    echo.
    echo [ERRO] O servidor nao respondeu em http://localhost:%PORT%
    echo Verifique a janela "VoxControl - Servidor Node" para detalhes.
    echo.
    pause
    exit /b 1
  )
) else (
  echo Servidor ja estava em execucao na porta %PORT%.
)

call :get_ip
set "LASTIP=%LANIP%"
cls
call :show_panel

if "%FW_OK%"=="0" (
  echo [AVISO] Sem privilegios de administrador: se o celular nao conectar,
  echo         permita o Node.js no Firewall do Windows ou rode este .bat como administrador.
  echo.
)

echo Monitorando o IP da rede... (deixe esta janela aberta)
echo Feche a janela "VoxControl - Servidor Node" para encerrar o servidor.
echo Pressione Ctrl+C para parar o monitoramento.
echo.

set /a TICK=0
:monitor
ping -n 6 127.0.0.1 >nul
set /a TICK+=1
call :get_ip

if defined LANIP (
  if /i not "%LANIP%"=="%LASTIP%" (
    set "LASTIP=%LANIP%"
    cls
    echo ============================================================
    echo    [!] IP DA REDE ALTERADO - %time%
    echo ============================================================
    echo.
    echo    Novo endereco para digitar no navegador do celular:
    echo.
    echo        http://%LANIP%:%PORT%
    echo.
    echo    PC: http://localhost:%PORT%
    echo ============================================================
    echo.
    call :show_panel
  )
)

if not defined LANIP (
  if defined LASTIP (
    set "LASTIP="
    cls
    echo [AVISO] Conexao de rede perdida. Reconecte o PC ao Wi-Fi/Ethernet...
    echo Assim que um novo IP aparecer, ele sera exibido aqui.
    echo.
  )
)

set /a HEALTH=TICK %% 10
if %HEALTH%==0 (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
  if errorlevel 1 (
    cls
    echo [AVISO] O servidor parou de responder em http://localhost:%PORT%
    echo Reinicie este .bat para subir o servidor novamente.
    echo.
  )
)
goto :monitor

:show_panel
echo ============================================================
echo    VoxControl - Servidor em execucao
echo ============================================================
echo.
echo    No PC:      http://localhost:%PORT%
if defined LANIP (
  echo    No celular: http://%LANIP%:%PORT%
) else (
  echo    No celular: [sem IP de rede detectado - conecte o PC ao Wi-Fi/Ethernet]
)
echo.
echo    Digite o endereco "No celular" no navegador do celular
echo    (o celular precisa estar no MESMO Wi-Fi que o PC).
echo    Ou escaneie o QR Code na aba "Dispositivos" do painel no PC.
echo ============================================================
echo.
exit /b 0

:wait_health
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ok=$false; for ($i=0; $i -lt 20; $i++) { try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok=$true; break } } catch {}; Start-Sleep -Milliseconds 500 }; if ($ok) { exit 0 } else { exit 1 }" >nul 2>&1
exit /b %errorlevel%

:get_ip
set "LANIP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='SilentlyContinue'; $ex='vEthernet|VirtualBox|VMware|Loopback|Tailscale|ZeroTier|WSL|Bluetooth|OpenVPN|WireGuard|TAP|TUN|Hyper-V|Docker'; $c=$null; try { $c=Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' -and $_.InterfaceAlias -notmatch $ex } | ForEach-Object { [pscustomobject]@{ A=$_.InterfaceAlias; I=($_.IPv4Address.IPAddress | Where-Object { $_ -and $_ -notmatch '^(127\.|169\.254\.)' } | Select-Object -First 1) } } | Where-Object { $_.I } | Sort-Object { $p = if ($_.I -match '^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)') { 0 } else { 1 }; $t = if ($_.A -match 'Wi-Fi|Wireless|WLAN') { 0 } elseif ($_.A -match 'Ethernet|Local Area') { 1 } else { 2 }; $p * 10 + $t } | Select-Object -First 1 } catch {}; if (-not $c) { try { $c=Get-WmiObject Win32_NetworkAdapterConfiguration | Where-Object { $_.IPEnabled -and $_.DefaultIPGateway } | ForEach-Object { $_.IPAddress } | Where-Object { $_ -match '^\d{1,3}(\.\d{1,3}){3}$' -and $_ -notmatch '^(127\.|169\.254\.)' } | Select-Object -First 1 } catch {} }; if ($c.I) { $c.I } elseif ($c) { $c }"`) do set "LANIP=%%I"
exit /b 0
