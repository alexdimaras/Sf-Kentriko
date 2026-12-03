@echo off
rem SF Kentro - TO ENA arxeio gia na mpaineis (28/11). Enimeronetai mono tou: den xanakatevazeis tipota.
rem  - Ti proti fora: bainei sto %LOCALAPPDATA%\SF-Kentro-Topiko kai vazei eikonidio «SF Kentro» stin epifaneia ergasias.
rem  - Kathe fora: koitaei an yparxei nea ekdosi (katevazei MONO an yparxei), ksekinaei to programma, to kinito, ton worker.
rem  - «Enimerosi tora» mesa sto programma (Systima): kleinei, enimeronetai kai ksanaanoigei mono tou.
rem  - SF-Kentro.cmd epistrofi : o worker gyrizei sto cloud (Render). Den grafei pote sta sites.
rem  - SF-Kentro.cmd kryfa : xoris parathyro (to kanei to eikonidio, SF-Kentro.vbs) - logs\server.log, logs\launcher.log
rem (a copy saved with bare LF line ends — e.g. «Download raw» of GitHub — makes Windows jump to wrong labels: it is
rem  written again with Windows line ends and started again, in one block that is read whole before it runs)
set "SFK_SELF=%~f0"
(
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=$env:SFK_SELF; $t=[IO.File]::ReadAllText($f); if ($t -match '(?<!\r)\n') { [IO.File]::WriteAllText($f, ($t -replace '\r?\n', [Environment]::NewLine)); exit 9 }; exit 0"
  if errorlevel 9 (
    start "" "%~f0" %*
    exit /b 0
  )
)
rem (a newer copy of this file, left by the program: it is put in place first and started again — the block is read whole)
if exist "%~dp0SF-Kentro.new.cmd" (
  copy /y "%~dp0SF-Kentro.new.cmd" "%~f0" >nul
  del /q "%~dp0SF-Kentro.new.cmd"
  if exist "%~dp0SF-Kentro.vbs" (start "" wscript.exe "%~dp0SF-Kentro.vbs") else (start "" "%~f0" %*)
  exit /b 0
)
setlocal
title SF Kentro
set "DEST=%LOCALAPPDATA%\SF-Kentro-Topiko"
set "CFG=%DEST%\config"
set "SFK_REPO=alexdimaras/Sf-Kentriko"
set "SFK_BRANCH=claude/friendly-sagan-bfjrkj"
set "WCONF=%APPDATA%\SF-Kentro-Worker\worker.json"
set "PORT=17321"
set "LOGS=%DEST%\logs"
if not exist "%CFG%" mkdir "%CFG%"
if not exist "%LOGS%" mkdir "%LOGS%"
if /i "%~1"=="epistrofi" goto back
rem ---- «kryfa»: started by the icon (SF-Kentro.vbs) with no window: everything goes to logs\launcher.log ----
if /i "%~1"=="kryfa" (
  set "HIDDEN=1"
  call :alreadyOn && exit /b 0
  call "%~f0" kryfa2 >> "%LOGS%\launcher.log" 2>&1
  exit /b
)
if /i "%~1"=="kryfa2" set "HIDDEN=1"

rem ---- the first time: this file goes to its permanent place, with an icon on the desktop ----
if /i "%~dp0"=="%DEST%\" goto installed
copy /y "%~f0" "%DEST%\SF-Kentro.cmd" >nul
del /q "%CFG%\eikonidio-kryfo.txt" >nul 2>&1
call :icon
echo.
echo  Egine: stin epifaneia ergasias yparxei to eikonidio «SF Kentro».
echo  Apo edo kai pera anoigeis MONO ayto (xoris mavro parathyro). Ta arxeia SF-Kentro*.cmd pou katevases mporeis na ta sviseis.
echo.
if exist "%DEST%\SF-Kentro.vbs" if exist "%CFG%\db.txt" (
  start "" wscript.exe "%DEST%\SF-Kentro.vbs"
  exit /b 0
)
start "" "%DEST%\SF-Kentro.cmd" %*
exit /b 0
:installed

:update
echo.
echo  SF Kentro
echo  =========
echo  1/4 Elegxos gia nea ekdosi...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $v=Join-Path $env:DEST 'ekdosi.txt'; $have=''; if (Test-Path $v) { $have=(Get-Content $v -Raw).Trim() }; $ok=Test-Path (Join-Path $env:DEST 'app\server.js'); $sha=''; try { $sha=[string](Invoke-RestMethod -UseBasicParsing -TimeoutSec 20 -UserAgent 'sf-kentro' -Uri ('https://api.github.com/repos/' + $env:SFK_REPO + '/commits/' + $env:SFK_BRANCH)).sha } catch { Write-Host ('     (GitHub: ' + $_.Exception.Message + ')') }; if ($sha -notmatch '^[0-9a-f]{40}$') { $sha='' }; if ($ok -and $sha -and $sha -eq $have) { Write-Host ('     idia ekdosi (' + $sha.Substring(0,7) + '): tipota na katevei'); exit 0 }; if ($ok -and -not $sha) { $age=999; if (Test-Path $v) { $age=((Get-Date) - (Get-Item $v).LastWriteTime).TotalHours }; if ($have -match '^[0-9a-f]{40}$' -and $age -lt 6) { Write-Host '     to GitHub den apantise: ksekinaei i ekdosi pou yparxei'; exit 0 }; Write-Host '     to GitHub den eipe tin ekdosi: katevainei i trexousa gia sigouria' }; Write-Host '     katevasma tis neas ekdosis...'; $z=Join-Path $env:TEMP 'sf-kentro.zip'; $t=Join-Path $env:TEMP 'sf-kentro-nea'; Invoke-WebRequest -UseBasicParsing -Uri ('https://github.com/' + $env:SFK_REPO + '/archive/refs/heads/' + $env:SFK_BRANCH + '.zip') -OutFile $z; if (Test-Path $t) { Remove-Item -Recurse -Force $t }; Expand-Archive -Path $z -DestinationPath $t -Force; $src=(Get-ChildItem $t | Select-Object -First 1).FullName; foreach ($d in 'app','runtime') { $p=Join-Path $env:DEST $d; if (Test-Path $p) { Remove-Item -Recurse -Force $p }; Copy-Item -Recurse (Join-Path $src $d) $p }; Remove-Item -Force $z; Remove-Item -Recurse -Force $t; Set-Content -Path $v -Value $sha -NoNewline; $n=Join-Path $env:DEST 'app\launcher\SF-Kentro.cmd'; $me=Join-Path $env:DEST 'SF-Kentro.cmd'; if ((Test-Path $n) -and ((Get-FileHash $n).Hash -ne (Get-FileHash $me).Hash)) { Copy-Item $n (Join-Path $env:DEST 'SF-Kentro.new.cmd') -Force; exit 3 }; Write-Host ('     nea ekdosi ' + $(if ($sha) { $sha.Substring(0,7) } else { '' }) + ' egkatastathike'); exit 0"
if errorlevel 3 if not errorlevel 4 (
  rem (the new version brings a new copy of this file too: started again with it — hidden if it was hidden)
  if defined HIDDEN (start "" wscript.exe "%DEST%\SF-Kentro.vbs") else (start "" "%DEST%\SF-Kentro.cmd")
  exit /b 0
)
if errorlevel 1 if not exist "%DEST%\app\server.js" goto nodl
if exist "%DEST%\ekdosi.txt" for /f "usebackq delims=" %%a in ("%DEST%\ekdosi.txt") do set "SFK_LOCAL_SHA=%%a"
rem (the icon: the newest window-less start, and the icon pointing at it)
if exist "%DEST%\app\launcher\SF-Kentro.vbs" copy /y "%DEST%\app\launcher\SF-Kentro.vbs" "%DEST%\SF-Kentro.vbs" >nul
if not exist "%CFG%\eikonidio-kryfo.txt" call :icon

rem ---- the address of the database: asked ONCE, kept only in this computer ----
if exist "%CFG%\db.txt" goto haveDb
if defined HIDDEN (
  start "" "%DEST%\SF-Kentro.cmd"
  exit /b 0
)
echo.
echo  2/4 Xreiazetai MIA fora i dieuthynsi tis vasis (SFK_DATABASE_URL).
echo      Pou ti vriskeis: supabase.com - to project sou - Connect - Session pooler (i Render - Environment).
echo      Kanti epikollisi EDO (deksi klik) kai Enter. Menei MONO se ayton ton ypologisti. POTE se chat.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u = Read-Host ' SFK_DATABASE_URL'; $u = $u.Trim(); if ($u -notmatch '^postgres(ql)?://') { Write-Host ' Den moiazei me dieuthynsi vasis (prepei na ksekinaei me postgres://).'; exit 1 }; Set-Content -Path (Join-Path $env:CFG 'db.txt') -Value $u -NoNewline -Encoding ASCII"
if errorlevel 1 goto nodb
echo.
echo      Proairetiko: to SFK_SECRET_KEY gia tous kodikous B2B ton antiprosopon. An den to exeis, patise apla Enter.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u = Read-Host ' SFK_SECRET_KEY (i Enter)'; $u = $u.Trim(); if ($u) { Set-Content -Path (Join-Path $env:CFG 'secret.txt') -Value $u -NoNewline -Encoding ASCII }"
:haveDb
rem (what only a window can ask was asked: from here on without a window)
if not defined HIDDEN if exist "%DEST%\SF-Kentro.vbs" (
  echo.
  echo  To programma synexizei XORIS parathyro: anoigei mono tou ston browser. Apo edo kai pera: eikonidio «SF Kentro».
  timeout /t 4 /nobreak >nul
  start "" wscript.exe "%DEST%\SF-Kentro.vbs"
  exit /b 0
)

rem ---- the worker of this computer: it talks to the program HERE (its old address is kept for «epistrofi») ----
echo  3/4 O worker aytou tou ypologisti syndeetai edo...
if exist "%WCONF%" powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=$env:WCONF; $c=Get-Content $f -Raw | ConvertFrom-Json; if ($c.server -like 'http://127.0.0.1*') { exit 0 }; Set-Content -Path ($f + '.cloud') -Value $c.server -NoNewline; $c.server='http://127.0.0.1:' + $env:PORT; [IO.File]::WriteAllText($f, ($c | ConvertTo-Json -Depth 10)); Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*worker.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"

rem ---- the phone: a free Cloudflare link (no account) — started once, kept while the program restarts ----
echo  4/4 Syndesi gia to kinito (Cloudflare, dorean)...
tasklist /fi "imagename eq cloudflared.exe" 2>nul | find /i "cloudflared.exe" >nul && goto tunnelOn
if not exist "%DEST%\cloudflared.exe" powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile (Join-Path $env:DEST 'cloudflared.exe')"
if not exist "%DEST%\cloudflared.exe" goto run
del /q "%DEST%\tunnel.log" >nul 2>&1
del /q "%DEST%\kinito.txt" >nul 2>&1
> "%DEST%\tunnel.cmd" echo @"%%~dp0cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:%PORT% 2^> "%%~dp0tunnel.log"
rem (in the background of this same window: no second window; the link is also shown inside the program, Systima)
start "" /b cmd /c "%DEST%\tunnel.cmd"
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -Command "for ($i=0; $i -lt 60; $i++) { Start-Sleep 2; $m = Select-String -Path (Join-Path $env:DEST 'tunnel.log') -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1; if ($m) { $u = $m.Matches[0].Value; Set-Content -Path (Join-Path $env:DEST 'kinito.txt') -Value $u; Write-Host ''; Write-Host ' ===> Apo to kinito anoikse:' $u; Write-Host '      (allazei otan kleiseis kai ksanaanoikseis to SF Kentro)'; Write-Host ''; break } }"
goto run
:tunnelOn
if exist "%DEST%\kinito.txt" for /f "usebackq delims=" %%a in ("%DEST%\kinito.txt") do echo  ===^> Apo to kinito: %%a

:run
echo.
echo  To programma ksekinaei. Ston ypologisti: http://127.0.0.1:%PORT%  (anoigei mono tou)
echo  MIN kleiseis ayto to parathyro (kleinei to programma).
echo.
if not defined SFK_OPENED start "" "http://127.0.0.1:%PORT%"
set "SFK_OPENED=1"
set "SFK_MODE=server"
set "SFK_LOCAL=1"
set "SFK_DATA=%DEST%\data"
set "APPDATA=%CFG%"
set "SFK_DATABASE_URL_FILE=%CFG%\db.txt"
set "SFK_SECRET_KEY_FILE=%CFG%\secret.txt"
set "SFK_BANDWIDTH_GB=100000"
set "SFK_KEEP_AWAKE=0"
:runNode
if defined HIDDEN (
  rem (the log of the program: kept at ~5 MB, the previous one beside it)
  for %%f in ("%LOGS%\server.log") do if %%~zf GTR 5000000 move /y "%LOGS%\server.log" "%LOGS%\server.old.log" >nul
  "%DEST%\runtime\node.exe" "%DEST%\app\server.js" >> "%LOGS%\server.log" 2>&1
) else (
  "%DEST%\runtime\node.exe" "%DEST%\app\server.js"
)
set "CODE=%errorlevel%"
rem (4 = «Ενημέρωση τώρα» / «Επανεκκίνηση» from the program: update and start again, the phone link stays the same)
if "%CODE%"=="4" goto update
if "%CODE%"=="0" goto stopped
rem (it stopped by itself: started again, up to 3 times; then said in a message — never silently)
set /a CRASHES+=1
echo  [%date% %time%] to programma stamatise me kodiko %CODE% (fora %CRASHES%)
if %CRASHES% LEQ 3 (
  timeout /t 10 /nobreak >nul
  goto runNode
)
if defined HIDDEN powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('SF Kentro: to programma stamatise 4 fores. Des to arxeio ' + $env:LOGS + '\server.log kai ksanaanoixe to apo to eikonidio.', 'SF Kentro') | Out-Null"
:stopped
taskkill /im cloudflared.exe /f >nul 2>&1
if defined HIDDEN exit /b 0
echo.
echo  To programma stamatise. Patise ena koumpi gia na kleisei.
pause >nul
exit /b 0

rem ---- the desktop icon «SF Kentro»: the window-less start when it exists (else this file) ----
:icon
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'SF Kentro.lnk')); $v=Join-Path $env:DEST 'SF-Kentro.vbs'; if (Test-Path $v) { $s.TargetPath=(Join-Path $env:SystemRoot 'System32\wscript.exe'); $s.Arguments=[char]34 + $v + [char]34 } else { $s.TargetPath=(Join-Path $env:DEST 'SF-Kentro.cmd'); $s.Arguments='' }; $s.WorkingDirectory=$env:DEST; $s.IconLocation=(Join-Path $env:SystemRoot 'System32\shell32.dll') + ',13'; $s.Description='SF Kentro'; $s.Save(); if (Test-Path $v) { Set-Content -Path (Join-Path $env:CFG 'eikonidio-kryfo.txt') -Value 'ok' }"
exit /b 0

rem ---- is the program already running? (a second click on the icon only opens the browser) ----
:alreadyOn
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri ('http://127.0.0.1:' + $env:PORT + '/ping'); if ($r.StatusCode -eq 200) { exit 0 } } catch { }; exit 1"
if errorlevel 1 exit /b 1
start "" "http://127.0.0.1:%PORT%"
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
echo  Den apothikeytike i dieuthynsi tis vasis. Trekse ksana to SF Kentro.
pause
exit /b 1
