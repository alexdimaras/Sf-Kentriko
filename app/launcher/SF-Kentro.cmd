@echo off
rem SF Kentro - PC-first program with Supabase, daily GitHub backup, Cloudflare Tunnel and remote workers.
rem  - Ti proti fora: bainei sto %LOCALAPPDATA%\SF-Kentro-Topiko kai vazei eikonidio «SF Kentro» stin epifaneia ergasias.
rem  - Kathe fora: koitaei an yparxei nea ekdosi (katevazei MONO an yparxei), ksekinaei to programma, to kinito, ton worker.
rem  - «Enimerosi tora» mesa sto programma (Systima): kleinei, enimeronetai kai ksanaanoigei mono tou.
rem  - The shop PC is the main program; other workers connect to it through LAN or Cloudflare Tunnel.
rem  - SF-Kentro.cmd kryfa : xoris parathyro (to kanei to eikonidio, SF-Kentro.vbs) - logs\server.log, logs\launcher.log
rem (a copy saved with bare LF line ends — e.g. «Download raw» of GitHub — makes Windows jump to wrong labels: it is
rem  written again with Windows line ends and started again, in one block that is read whole before it runs)
rem (6/12) A copy started from a window-less one (start / SF-Kentro.vbs) INHERITS the flag HIDDEN. It is cleared
rem  here, so only the argument below can make this start window-less. Before, the inherited flag made every copy
rem  start another copy: a new visible window each time, without end ("when I start SF-Kentro many CMD open").
set "HIDDEN="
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
set "SFK_BRANCH=local-first-no-render"
set "WCONF=%APPDATA%\SF-Kentro-Worker\worker.json"
set "PORT=17321"
set "LOGS=%DEST%\logs"
if not exist "%CFG%" mkdir "%CFG%"
if not exist "%LOGS%" mkdir "%LOGS%"
rem ---- «kryfa»: started by the icon (SF-Kentro.vbs) with no window: everything goes to logs\launcher.log ----
if /i "%~1"=="kryfa" (
  set "HIDDEN=1"
  call :alreadyOn && exit /b 0
  call :startHidden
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
  call :handOver
  exit /b 0
)
echo.
echo  2/5 Xreiazetai MIA fora i dieuthynsi tis vasis (SFK_DATABASE_URL).
echo      Pou ti vriskeis: Supabase - Project - Connect - Session pooler.
echo      Kanti epikollisi EDO (deksi klik) kai Enter. Menei MONO se ayton ton ypologisti. POTE se chat.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u = Read-Host ' SFK_DATABASE_URL'; $u = $u.Trim(); if ($u -notmatch '^postgres(ql)?://') { Write-Host ' Den moiazei me dieuthynsi vasis (prepei na ksekinaei me postgres://).'; exit 1 }; Set-Content -Path (Join-Path $env:CFG 'db.txt') -Value $u -NoNewline -Encoding ASCII"
if errorlevel 1 goto nodb
echo.
echo      Proairetiko: to SFK_SECRET_KEY gia tous kodikous B2B ton antiprosopon. An den to exeis, patise apla Enter.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u = Read-Host ' SFK_SECRET_KEY (i Enter)'; $u = $u.Trim(); if ($u) { Set-Content -Path (Join-Path $env:CFG 'secret.txt') -Value $u -NoNewline -Encoding ASCII }"
:haveDb
if exist "%CFG%\github-repo.txt" if exist "%CFG%\github-token.dpapi" goto haveGitHub
rem (6/12) The GitHub backup is OPTIONAL: nothing can be typed in a window-less start, and the icon must never open
rem  a window to ask for it. It is asked once from a visible start; the program runs without it and says so in Systima.
if defined HIDDEN goto haveGitHub
powershell -NoProfile -ExecutionPolicy Bypass -File "%DEST%\app\launcher\Set-GitHub-Backup.ps1" -ConfigDir "%CFG%"
if errorlevel 1 goto haveGitHub
if not exist "%CFG%\github-token.dpapi" goto haveGitHub
:haveGitHub
rem (what only a window can ask was asked: from here on without a window)
if not defined HIDDEN if exist "%DEST%\SF-Kentro.vbs" (
  echo.
  echo  To programma synexizei XORIS parathyro: anoigei mono tou ston browser. Apo edo kai pera: eikonidio «SF Kentro».
  timeout /t 4 /nobreak >nul
  start "" wscript.exe "%DEST%\SF-Kentro.vbs"
  exit /b 0
)

rem ---- the worker of this computer always talks to this PC's program ----
echo  4/5 O worker aytou tou ypologisti syndeetai edo...
if exist "%WCONF%" powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=$env:WCONF; $c=Get-Content $f -Raw | ConvertFrom-Json; if ($c.server -like 'http://127.0.0.1*') { exit 0 }; $c.server='http://127.0.0.1:' + $env:PORT; [IO.File]::WriteAllText($f, ($c | ConvertTo-Json -Depth 10)); Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*worker.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
del /q "%WCONF%.cloud" >nul 2>&1

rem ---- the phone: a free Cloudflare link (no account) — started once, kept while the program restarts ----
echo  5/5 Syndesi gia to kinito (Cloudflare, dorean)...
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
set "SFK_DB_CA_FILE=%CFG%\db-ca.txt"
if exist "%CFG%\github-repo.txt" for /f "usebackq delims=" %%a in ("%CFG%\github-repo.txt") do set "SFK_GITHUB_DATA=%%a"
set "SFK_GITHUB_TOKEN_FILE=%CFG%\github-token.dpapi"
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

rem ---- the window-less start, with a log of THIS start that nothing can block ----
rem (B20, 6/12) Windows passes the log's open handle to every child (cloudflared, the program, SearXNG). The tunnel
rem  outlives a crash, and while it lives launcher.log cannot be written; a redirect to a file that cannot be opened
rem  makes cmd skip its command IN SILENCE, so the icon did nothing at all. Now the log of the previous start is moved
rem  aside; if it cannot be moved, this start writes launcher.busy.log (then %TEMP%): the program always starts.
:startHidden
set "LLOG=%LOGS%\launcher.log"
if exist "%LLOG%" move /y "%LLOG%" "%LOGS%\launcher.prev.log" >nul 2>&1
if exist "%LLOG%" set "LLOG=%LOGS%\launcher.busy.log"
if exist "%LLOG%" move /y "%LLOG%" "%LOGS%\launcher.busy.prev.log" >nul 2>&1
if exist "%LLOG%" set "LLOG=%TEMP%\sfk-launcher.log"
call "%~f0" kryfa2 >> "%LLOG%" 2>&1
exit /b

rem ---- a copy of itself IN A WINDOW: only for what a person must type (the database, the first time) ----
rem (never from that copy: it was started by the window-less one and would start another window in turn, without end)
:handOver
if defined SFK_ONE_WINDOW exit /b 1
set "SFK_ONE_WINDOW=1"
set "HIDDEN="
start "" "%DEST%\SF-Kentro.cmd"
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
rem (no "nogithub": the backup is optional - a start is never stopped for it)
