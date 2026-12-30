@echo off
echo Liberando porta 8080 no Firewall do Windows para TV Box e Celular...
netsh advfirewall firewall delete rule name="VoxControl TV/Celular" >nul 2>&1
netsh advfirewall firewall add rule name="VoxControl TV/Celular" dir=in action=allow protocol=TCP localport=8080 profile=private,public
echo.
echo Pronto! Agora abra na sua TV Box ou Celular o endereco LAN exibido no servidor.
pause
