@echo off
setlocal
title SF Kentro - topika ston ypologisti
rem SF Kentro: olo to programma se AYTON ton ypologisti, me ta IDIA dedomena (i vasi Supabase).
rem Gia otan to cloud (Render) den einai diathesimo. Den grafei pote sta sites.
rem   SF-Kentro-Topiko.cmd            ksekinaei (kai syndeei ton worker aytou tou ypologisti edo)
rem   SF-Kentro-Topiko.cmd epistrofi  o worker gyrizei sto cloud (Render) - kleise prota ayto to parathyro
set "DEST=%LOCALAPPDATA%\SF-Kentro-Topiko"
set "CFG=%DEST%\config"
set "ZIPURL=https://github.com/alexdimaras/Sf-Kentriko/archive/refs/heads/claude/friendly-sagan-bfjrkj.zip"
set "WCONF=%APPDATA%\SF-Kentro-Worker\worker.json"
set "PORT=17321"
if /i "%~1"=="epistrofi" goto back
if not exist "%CFG%" mkdir "%CFG%"

echo.
echo  SF Kentro - topika ston ypologisti
echo  ==================================
echo  1/4 Katevasma tis trexousas ekdosis...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $z=Join-Path $env:TEMP 'sf-kentro-topiko.zip'; $t=Join-Path $env:TEMP 'sf-kentro-topiko'; Invoke-WebRequest -UseBasicParsing -Uri $env:ZIPURL -OutFile $z; if (Test-Path $t) { Remove-Item -Recurse -Force $t }; Expand-Archive -Path $z -DestinationPath $t -Force; $src=(Get-ChildItem $t | Select-Object -First 1).FullName; foreach ($d in 'app','runtime') { if (Test-Path (Join-Path $env:DEST $d)) { Remove-Item -Recurse -Force (Join-Path $env:DEST $d) }; Copy-Item -Recurse (Join-Path $src $d) (Join-Path $env:DEST $d) }; Remove-Item -Force $z; Remove-Item -Recurse -Force $t"
if errorlevel 1 goto nodl

rem ---- the address of the database: asked ONCE, kept only in this computer ----
if exist "%CFG%\db.txt" goto haveDb
echo.
echo  2/4 Xreiazetai MIA fora i dieuthynsi tis vasis (SFK_DATABASE_URL).
echo      Pou ti vriskeis: dashboard.render.com - sf-kentro - Environment - SFK_DATABASE_URL (to mati - antigrafi)
echo      i: supabase.com - to project sou - Connect - Session pooler.
echo      Kanti epikollisi EDO (deksi klik) kai Enter. Menei MONO se ayton ton ypologisti.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u = Read-Host ' SFK_DATABASE_URL'; $u = $u.Trim(); if ($u -notmatch '^postgres(ql)?://') { Write-Host ' Den moiazei me dieuthynsi vasis (prepei na ksekinaei me postgres://).'; exit 1 }; Set-Content -Path (Join-Path $env:CFG 'db.txt') -Value $u -NoNewline -Encoding ASCII"
if errorlevel 1 goto nodb
echo.
echo      Proairetiko: to SFK_SECRET_KEY (idio meros sto Render) gia tous kodikous B2B ton antiprosopon.
echo      An den to exeis, patise apla Enter.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u = Read-Host ' SFK_SECRET_KEY (i Enter)'; $u = $u.Trim(); if ($u) { Set-Content -Path (Join-Path $env:CFG 'secret.txt') -Value $u -NoNewline -Encoding ASCII }"
:haveDb

rem ---- the worker of this computer: it talks to the program HERE now (its old address is kept) ----
echo  3/4 O worker aytou tou ypologisti syndeetai edo...
if exist "%WCONF%" powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=$env:WCONF; $c=Get-Content $f -Raw | ConvertFrom-Json; if ($c.server -notlike 'http://127.0.0.1*') { Set-Content -Path ($f + '.cloud') -Value $c.server -NoNewline }; $c.server='http://127.0.0.1:' + $env:PORT; [IO.File]::WriteAllText($f, ($c | ConvertTo-Json -Depth 10)); Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*worker.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"

rem ---- the phone: a free Cloudflare link (no account; it changes at every start) ----
echo  4/4 Syndesi gia to kinito (Cloudflare, dorean)...
if not exist "%DEST%\cloudflared.exe" powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile (Join-Path $env:DEST 'cloudflared.exe')"
if not exist "%DEST%\cloudflared.exe" goto notunnel
del /q "%DEST%\tunnel.log" >nul 2>&1
> "%DEST%\tunnel.cmd" echo @"%%~dp0cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:%PORT% 2^> "%%~dp0tunnel.log"
start "SF Kentro - syndesi kinitou (min to kleiseis)" /min "%DEST%\tunnel.cmd"
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -Command "for ($i=0; $i -lt 60; $i++) { Start-Sleep 2; $m = Select-String -Path (Join-Path $env:DEST 'tunnel.log') -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1; if ($m) { $u = $m.Matches[0].Value; Set-Content -Path (Join-Path $env:DEST 'kinito.txt') -Value $u; Write-Host ''; Write-Host ' ===> Apo to kinito anoikse:' $u; Write-Host '      (allazei se kathe ekkinisi)'; Write-Host ''; break } }"
:notunnel

echo.
echo  To programma ksekinaei. Ston ypologisti anoikse: http://127.0.0.1:%PORT%
echo  Syndesi me ton idio kodiko opos panta. MIN kleiseis ayto to parathyro (kleinei to programma).
echo.
start "" "http://127.0.0.1:%PORT%"
set "SFK_MODE=server"
set "SFK_DATA=%DEST%\data"
set "APPDATA=%CFG%"
set "SFK_DATABASE_URL_FILE=%CFG%\db.txt"
set "SFK_SECRET_KEY_FILE=%CFG%\secret.txt"
set "SFK_BANDWIDTH_GB=100000"
set "SFK_KEEP_AWAKE=0"
"%DEST%\runtime\node.exe" "%DEST%\app\server.js"
echo.
echo  To programma stamatise. Patise ena koumpi gia na kleisei.
taskkill /im cloudflared.exe /f >nul 2>&1
pause >nul
exit /b 0

:back
if not exist "%WCONF%.cloud" (
  echo  Den vrethike i palia dieuthynsi tou worker: tipota na gyrisei.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=$env:WCONF; $c=Get-Content $f -Raw | ConvertFrom-Json; $c.server=(Get-Content ($f + '.cloud') -Raw).Trim(); [IO.File]::WriteAllText($f, ($c | ConvertTo-Json -Depth 10)); Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*worker.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
taskkill /im cloudflared.exe /f >nul 2>&1
echo  O worker gyrise sto cloud (ksekinaei mono tou se ena lepto).
pause
exit /b 0

:nodl
echo.
echo  Den katevike to programma (internet?). Dokimase ksana.
pause
exit /b 1
:nodb
echo.
echo  Den apothikeytike i dieuthynsi tis vasis. Trekse ksana to arxeio.
pause
exit /b 1
