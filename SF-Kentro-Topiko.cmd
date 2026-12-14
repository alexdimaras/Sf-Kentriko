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
rem (B23-5) The new file takes the place of this one ONLY when the copy is proved byte for byte. If anything fails,
rem  the old (working) file goes on and the new one stays beside it for the next start - never a lost update.
if exist "%~dp0SF-Kentro.new.cmd" (
  call :replaceLauncher
  if errorlevel 1 exit /b 0
)
setlocal
title SF Kentro
set "DEST=%LOCALAPPDATA%\SF-Kentro-Topiko"
set "CFG=%DEST%\config"
set "SFK_REPO=alexdimaras/Sf-Kentriko"
set "SFK_BRANCH=local-first-no-render"
set "WCONF=%APPDATA%\SF-Kentro-Worker\worker.json"
if not defined SFK_PORT set "SFK_PORT=17321"
set "PORT=%SFK_PORT%"
set "LOGS=%DEST%\logs"
rem (B23-4) Every file of this start carries a real run id (a GUID). Two starts in the same second used to draw the
rem  same %RANDOM%%RANDOM% name, so the second one wrote into the log the first one was holding.
if not defined SFK_RUN for /f "usebackq delims=" %%r in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "[guid]::NewGuid().ToString('N').Substring(0,12)"`) do set "SFK_RUN=%%r"
if not defined SFK_RUN set "SFK_RUN=%RANDOM%%RANDOM%"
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
rem (B23-2) ONE program per computer. The lock is taken HERE - before the version check, the download, the tunnel and
rem  the program itself - and it lives as long as this launcher does. A crash leaves it behind; the next start proves
rem  that the process it names is really gone (pid + the start time of that pid) and takes it back.
set "LPS=%DEST%\SFK-Launcher.ps1"
if exist "%DEST%\app\launcher\SFK-Launcher.ps1" copy /y "%DEST%\app\launcher\SFK-Launcher.ps1" "%LPS%" >nul 2>&1
if not exist "%LPS%" if exist "%~dp0SFK-Launcher.ps1" set "LPS=%~dp0SFK-Launcher.ps1"
call :takeLock
if errorlevel 3 goto secondStart
if errorlevel 2 exit /b 0
rem (B23-6) the logs of old starts are cleared here: the newest 10 of each kind stay, a file an old process still
rem  holds is left alone (Windows refuses to delete it)
if exist "%LPS%" powershell -NoProfile -ExecutionPolicy Bypass -File "%LPS%" -Action prune -LogsDir "%LOGS%" -Keep 10
rem (the address of the version check may be given from outside - a test, or a mirror; the real ones by default)
if not defined SFK_GITHUB_API set "SFK_GITHUB_API=https://api.github.com"
if not defined SFK_GITHUB_ARCHIVE set "SFK_GITHUB_ARCHIVE=https://github.com"

:update
echo.
echo  SF Kentro
echo  =========
echo  1/4 Elegxos gia nea ekdosi...
rem (B24, 7/12) The update never leaves a half installation. Before, app and runtime were DELETED and copied again:
rem  runtime\node.exe is held by the worker of this computer (its login line runs that very node.exe, B22), so the
rem  delete stopped halfway - the program was new, its version file old, and every start failed the same way.
rem  Now: app is built beside (app.nea) and swapped in by a rename (in place only when the rename is refused);
rem  runtime is copied file by file and ONLY a file that really changed (the same node.exe is left alone, the lock in
rem  runtime\launcher.lock stays); the version file is written last. Any failure: written in SF-Kentro.update-failed.txt,
rem  the version that is there goes on, the next start tries again.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $D=$env:DEST; $v=Join-Path $D 'ekdosi.txt'; $fail=Join-Path $D 'SF-Kentro.update-failed.txt'; $have=''; if (Test-Path $v) { $have=(Get-Content $v -Raw).Trim() }; $ok=Test-Path (Join-Path $D 'app\server.js'); $sha=''; try { $sha=[string](Invoke-RestMethod -UseBasicParsing -TimeoutSec 20 -UserAgent 'sf-kentro' -Uri (($env:SFK_GITHUB_API + '/repos/') + $env:SFK_REPO + '/commits/' + $env:SFK_BRANCH)).sha } catch { Write-Host ('     (GitHub: ' + $_.Exception.Message + ')') }; if ($sha -notmatch '^[0-9a-f]{40}$') { $sha='' }; if ($ok -and $sha -and $sha -eq $have) { Write-Host ('     idia ekdosi (' + $sha.Substring(0,7) + '): tipota na katevei'); exit 0 }; if ($ok -and -not $sha) { $age=999; if (Test-Path $v) { $age=((Get-Date) - (Get-Item $v).LastWriteTime).TotalHours }; if ($have -match '^[0-9a-f]{40}$' -and $age -lt 6) { Write-Host '     to GitHub den apantise: ksekinaei i ekdosi pou yparxei'; exit 0 }; Write-Host '     to GitHub den eipe tin ekdosi: katevainei i trexousa gia sigouria' }; $z=Join-Path $env:TEMP ('sf-kentro-' + $env:SFK_RUN + '.zip'); $t=Join-Path $env:TEMP ('sf-kentro-nea-' + $env:SFK_RUN); $step='katevasma'; try { Write-Host '     katevasma tis neas ekdosis...'; Invoke-WebRequest -UseBasicParsing -Uri (($env:SFK_GITHUB_ARCHIVE + '/') + $env:SFK_REPO + '/archive/refs/heads/' + $env:SFK_BRANCH + '.zip') -OutFile $z; $step='aposympiesi'; if (Test-Path $t) { Remove-Item -Recurse -Force $t }; Expand-Archive -Path $z -DestinationPath $t -Force; $src=(Get-ChildItem $t | Select-Object -First 1).FullName; if (-not (Test-Path (Join-Path $src 'app\server.js'))) { throw 'to paketo den exei app\server.js' }; $step='app'; $a=Join-Path $D 'app'; $an=Join-Path $D 'app.nea'; $ao=Join-Path $D 'app.palia'; if (Test-Path $an) { Remove-Item -Recurse -Force $an }; if (Test-Path $ao) { Remove-Item -Recurse -Force $ao -ErrorAction SilentlyContinue }; Copy-Item -Recurse (Join-Path $src 'app') $an; $swap=$false; if (-not (Test-Path $ao)) { try { if (Test-Path $a) { Rename-Item $a 'app.palia' }; $swap=$true } catch { } }; if ($swap) { try { Rename-Item $an 'app' } catch { if ((Test-Path $ao) -and -not (Test-Path $a)) { Rename-Item $ao 'app' }; throw }; Remove-Item -Recurse -Force $ao -ErrorAction SilentlyContinue } else { Copy-Item -Recurse -Force (Join-Path $an '*') $a; Remove-Item -Recurse -Force $an -ErrorAction SilentlyContinue }; $step='runtime'; $rs=Join-Path $src 'runtime'; $rd=Join-Path $D 'runtime'; if (Test-Path $rs) { foreach ($f in @(Get-ChildItem $rs -Recurse -File)) { $d=Join-Path $rd $f.FullName.Substring($rs.Length).TrimStart('\'); if ((Test-Path $d) -and ((Get-FileHash $d).Hash -eq (Get-FileHash $f.FullName).Hash)) { continue }; New-Item -ItemType Directory -Force -Path (Split-Path $d) | Out-Null; try { Copy-Item $f.FullName $d -Force } catch { Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $d } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 2; Copy-Item $f.FullName $d -Force } } }; $step='telos'; Set-Content -Path $v -Value $sha -NoNewline; Remove-Item -Force $fail -ErrorAction SilentlyContinue } catch { $m='[' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '] i enimerosi den oloklirothike (vima: ' + $step + '): ' + $_.Exception.Message + ' - synexizei i ekdosi pou yparxei, ksanadokimazei stin epomeni ekkinisi'; Write-Host ('     ' + $m); try { Add-Content -Path $fail -Value $m } catch { }; Remove-Item -Force $z -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force $t -ErrorAction SilentlyContinue; if (Test-Path (Join-Path $D 'app\server.js')) { exit 2 }; exit 1 }; Remove-Item -Force $z -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force $t -ErrorAction SilentlyContinue; $n=Join-Path $D 'app\launcher\SF-Kentro.cmd'; $me=Join-Path $D 'SF-Kentro.cmd'; if ((Test-Path $n) -and ((Get-FileHash $n).Hash -ne (Get-FileHash $me).Hash)) { Copy-Item $n (Join-Path $D 'SF-Kentro.new.cmd') -Force; exit 3 }; Write-Host ('     nea ekdosi ' + $(if ($sha) { $sha.Substring(0,7) } else { '' }) + ' egkatastathike'); exit 0"
if errorlevel 3 if not errorlevel 4 (
  rem (the new version brings a new copy of this file too: started again with it — hidden if it was hidden)
  call :releaseLock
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
  call :releaseLock
  start "" wscript.exe "%DEST%\SF-Kentro.vbs"
  exit /b 0
)

rem ---- the worker of this computer always talks to this PC's program ----
echo  4/5 O worker aytou tou ypologisti syndeetai edo...
if exist "%WCONF%" powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=$env:WCONF; $c=Get-Content $f -Raw | ConvertFrom-Json; if ($c.server -like 'http://127.0.0.1*') { exit 0 }; $c.server='http://127.0.0.1:' + $env:PORT; [IO.File]::WriteAllText($f, ($c | ConvertTo-Json -Depth 10)); Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*worker.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
del /q "%WCONF%.cloud" >nul 2>&1
rem (14/12, D-14e) the worker of this computer closes with the program (Termatismos / last tab): started again with it
set "WSTART=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SF-Kentro-Worker.vbs"
if exist "%WSTART%" powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*worker.js*' }) { exit 0 } else { exit 1 }" || start "" wscript.exe "%WSTART%"

rem ---- the phone: a free Cloudflare link (no account) — started once, kept while the program restarts ----
echo  5/5 Syndesi gia to kinito (Cloudflare, dorean)...
rem (B23-3) Only a tunnel this program can PROVE it started is reused or stopped: its pid, the start time of that pid
rem  and its own path are kept in tunnel.pid. Another Cloudflare tunnel on this computer is never touched, and the
rem  B23-3: stopping a tunnel by the NAME of its program is gone for good (it killed other tunnels too).
call :tunnelOurs && goto tunnelOn
if not exist "%DEST%\cloudflared.exe" powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile (Join-Path $env:DEST 'cloudflared.exe')"
if not exist "%DEST%\cloudflared.exe" goto run
del /q "%DEST%\tunnel.log" >nul 2>&1
del /q "%DEST%\kinito.txt" >nul 2>&1
rem (B23-3) started in this same window, then CLAIMED: pid, start time and path are kept, so only this process is
rem (in the background of this same window: no second window; the link is also shown inside the program, Systima)
">"%DEST%\tunnel.cmd" echo @"%%~dp0cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:%PORT% 2^> "%%~dp0tunnel.log"
start "" /b cmd /c "%DEST%\tunnel.cmd"
call :claimTunnel
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -Command "for ($i=0; $i -lt 60; $i++) { Start-Sleep 2; $m = Select-String -Path (Join-Path $env:DEST 'tunnel.log') -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1; if ($m) { $u = $m.Matches[0].Value; Set-Content -Path (Join-Path $env:DEST 'kinito.txt') -Value $u; Write-Host ''; Write-Host ' ===> Apo to kinito anoikse:' $u; Write-Host '      (allazei otan kleiseis kai ksanaanoikseis to SF Kentro)'; Write-Host ''; break } }"
goto run
:tunnelOn
if exist "%DEST%\kinito.txt" for /f "usebackq delims=" %%a in ("%DEST%\kinito.txt") do echo  ===^> Apo to kinito: %%a

:run
echo.
echo  To programma ksekinaei. Ston ypologisti: http://127.0.0.1:%PORT%  (anoigei mono tou)
echo  MIN kleiseis ayto to parathyro (kleinei to programma).
echo.
if not defined SFK_OPENED if not defined SFK_NO_OPEN start "" "http://127.0.0.1:%PORT%"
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
rem (never a %SLOG% inside ( ) - cmd would put it in before the log was chosen, and the start would fail in silence)
if not defined HIDDEN goto runNodePlain
call :pickServerLog
if not defined SLOG goto runNodeNoLog
"%DEST%\runtime\node.exe" "%DEST%\app\server.js" >> "%SLOG%" 2>&1
goto runNodeDone
:runNodeNoLog
rem (not one file of the logs folder can be written: the program still starts, and that was said)
"%DEST%\runtime\node.exe" "%DEST%\app\server.js" >nul 2>&1
goto runNodeDone
:runNodePlain
"%DEST%\runtime\node.exe" "%DEST%\app\server.js"
:runNodeDone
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
rem (B23-3) the tunnel is stopped only when it is the one WE started and that pid is still that same process
call :stopTunnel
call :releaseLock
if defined HIDDEN exit /b 0
echo.
echo  To programma stamatise. Patise ena koumpi gia na kleisei.
pause >nul
exit /b 0

rem ---- the window-less start, with a log of THIS start that nothing can block ----
rem (B20, 6/12) Windows passes the log's open handle to every child (cloudflared, the program, SearXNG): the tunnel
rem  outlives a crash, and while it lives launcher.log cannot be written — and a redirect to a file that cannot be
rem  opened makes cmd skip its command IN SILENCE, so the icon did nothing at all. Now the log of the previous start
rem  is moved aside; if a process of a crashed run still holds it, this start writes its OWN file: the program always
rem  starts. (A fixed fallback name would be inherited by this run's children and block the start after that one.)
:startHidden
rem (B23-4) a log of THIS start, proved writable. The name is the run id (a GUID), never %RANDOM%: two starts in the
rem  same second used to draw the same name and the second one wrote into a file the first one was holding. A redirect
rem  to a file that cannot be opened makes cmd skip its command IN SILENCE, so every candidate is written and checked.
set "SLOG="
set "LLOG=%LOGS%\launcher.log"
if exist "%LLOG%" move /y "%LLOG%" "%LOGS%\launcher.prev.log" >nul 2>&1
if exist "%LLOG%" set "LLOG="
if defined LLOG call :probeLog "%LLOG%"
if not defined SLOG call :probeLog "%LOGS%\launcher-%SFK_RUN%.log"
if not defined SLOG call :probeLog "%LOGS%\launcher-%SFK_RUN%-b.log"
if not defined SLOG goto noLauncherLog
set "LLOG=%SLOG%"
cmd /c ""%~f0" kryfa2" >> "%LLOG%" 2>&1
exit /b
:noLauncherLog
rem (not one file of the logs folder can be written: the program still starts, and it is said - never in silence)
powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('SF Kentro: ta arxeia tou fakelou logs den grafonte. To programma ksekinaei xoris log.', 'SF Kentro') | Out-Null"
cmd /c ""%~f0" kryfa2"
exit /b

rem ---- a copy of itself IN A WINDOW: only for what a person must type (the database, the first time) ----
rem (never from that copy: it was started by the window-less one and would start another window in turn, without end)
:handOver
if defined SFK_ONE_WINDOW exit /b 1
set "SFK_ONE_WINDOW=1"
set "HIDDEN="
rem (the window that will ask is a new start: this one lets the lock go first, or it would look like a second one)
call :releaseLock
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
call :openApp
exit /b 0

rem ---- a second click while the first start is still busy (a download, an update): the program is NOT started twice;
rem  the browser is opened on the program that is starting, after a short wait for it to answer ----
:secondStart
for /l %%i in (1,1,10) do (
  call :alreadyOn
  if not errorlevel 1 exit /b 0
  ping -n 2 127.0.0.1 >nul
)
call :openApp
exit /b 0

:openApp
if defined SFK_NO_OPEN exit /b 0
start "" "http://127.0.0.1:%PORT%"
exit /b 0

:nodl
call :releaseLock
echo.
echo  Den katevike to programma (internet?). Dokimase ksana.
pause
exit /b 1
:nodb
call :releaseLock
echo.
echo  Den apothikeytike i dieuthynsi tis vasis. Trekse ksana to SF Kentro.
pause
exit /b 1
rem (no "nogithub": the backup is optional - a start is never stopped for it)

rem ---- B23 (6/12/2026): the small pieces the launcher calls ----
rem (they come after the last exit /b, so they run only when called; cmd reads a called block whole before it runs)

rem (B23-5) the newer copy of this file: it must be proved (the very same bytes) before it takes the place of the one
rem  that is running. If anything fails, the working file goes on and the new one stays for the next start.
rem  -> 1 = it was replaced (this start ends in the new one) · 0 = it was not (this start goes on as it is)
:replaceLauncher
setlocal
set "NEW=%~dp0SF-Kentro.new.cmd"
set "TRY=%~dp0SF-Kentro.try.cmd"
set "UPDERR=%~dp0SF-Kentro.update-failed.txt"
del /q "%TRY%" >nul 2>&1
copy /y "%NEW%" "%TRY%" >nul 2>&1
if errorlevel 1 goto replaceFailed
fc /b "%NEW%" "%TRY%" >nul 2>&1
if errorlevel 1 goto replaceFailed
copy /y "%TRY%" "%~f0" >nul 2>&1
if errorlevel 1 goto replaceFailed
fc /b "%TRY%" "%~f0" >nul 2>&1
if errorlevel 1 goto replaceFailed
del /q "%TRY%" >nul 2>&1
del /q "%NEW%" >nul 2>&1
if exist "%~dp0SF-Kentro.vbs" (start "" wscript.exe "%~dp0SF-Kentro.vbs") else (start "" "%~f0" %*)
endlocal
exit /b 1
:replaceFailed
del /q "%TRY%" >nul 2>&1
>>"%UPDERR%" echo [%date% %time%] i antikatastasi toy SF-Kentro.new.cmd den egine: to palio synexizei, to neo menei gia tin epomeni fora.
endlocal
exit /b 0

rem (B23-2) the lock: taken once, before anything is downloaded or started, and kept for the whole life of this start
:takeLock
if not exist "%LPS%" (
  rem (the helper is missing: the old check is all we have - a running program is still never started twice)
  call :alreadyOn && exit /b 2
  exit /b 0
)
set "LK=%DEST%\runtime\launcher.lock"
if not exist "%DEST%\runtime" mkdir "%DEST%\runtime" >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%LPS%" -Action lock -LockDir "%LK%" -Run "%SFK_RUN%"
rem (0 = mine now · 3 = another start holds it · 1 = it could not be written at all)
if errorlevel 3 exit /b 3
if errorlevel 1 (
  rem (the helper could not write the lock at all: this is SAID OUT LOUD and the start goes on - a broken
  rem  helper must not leave the owner with an icon that does nothing. A running program is still not started twice.)
  echo      (to lock den mporouse na graftei - synexizo meta ton elegcho /ping)
  call :alreadyOn && exit /b 2
)
exit /b 0

:releaseLock
if not exist "%LPS%" exit /b 0
if not exist "%DEST%\runtime\launcher.lock" exit /b 0
powershell -NoProfile -ExecutionPolicy Bypass -File "%LPS%" -Action unlock -LockDir "%DEST%\runtime\launcher.lock" >nul 2>&1
exit /b 0

rem (B23-1) is that log really writable? it is written once and then looked at -> SLOG
:probeLog
set "SLOG="
set "SZ="
>>"%~1" echo [%date% %time%] SF Kentro: ekkinisi %SFK_RUN%
if not exist "%~1" exit /b 0
for %%a in ("%~1") do set "SZ=%%~za"
if not defined SZ exit /b 0
if "%SZ%"=="0" exit /b 0
set "SLOG=%~1"
exit /b 0

:pickServerLog
set "SLOG="
for %%f in ("%LOGS%\server.log") do if exist "%%~ff" if %%~zf GTR 5000000 move /y "%LOGS%\server.log" "%LOGS%\server.old.log" >nul 2>&1
if exist "%LOGS%\server.log" goto pickServerRun
call :probeLog "%LOGS%\server.log"
if defined SLOG exit /b 0
:pickServerRun
call :probeLog "%LOGS%\server-%SFK_RUN%.log"
if defined SLOG exit /b 0
call :probeLog "%LOGS%\server-%SFK_RUN%-b.log"
if defined SLOG exit /b 0
call :probeLog "%LOGS%\server-%SFK_RUN%-c.log"
if defined SLOG exit /b 0
powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('SF Kentro: ta arxeia tou fakelou logs den grafonte (kratimeno arxeio?). To programma ksekinaei xoris log.', 'SF Kentro') | Out-Null"
exit /b 0

rem (B23-3) the Cloudflare tunnel: only the process this program started is reused or stopped (pid + start time + path)
:tunnelOurs
if not exist "%LPS%" exit /b 1
if not exist "%DEST%\tunnel.pid" exit /b 1
powershell -NoProfile -ExecutionPolicy Bypass -File "%LPS%" -Action tunnel-state -Exe "%DEST%\cloudflared.exe" -PidFile "%DEST%\tunnel.pid" >nul 2>&1
exit /b %errorlevel%

:claimTunnel
if not exist "%LPS%" exit /b 0
powershell -NoProfile -ExecutionPolicy Bypass -File "%LPS%" -Action tunnel-find -Exe "%DEST%\cloudflared.exe" -PidFile "%DEST%\tunnel.pid" >nul 2>&1
exit /b 0

:stopTunnel
if not exist "%LPS%" exit /b 0
if not exist "%DEST%\tunnel.pid" exit /b 0
powershell -NoProfile -ExecutionPolicy Bypass -File "%LPS%" -Action tunnel-stop -Exe "%DEST%\cloudflared.exe" -PidFile "%DEST%\tunnel.pid" >nul 2>&1
exit /b 0
