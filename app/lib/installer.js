'use strict';
// SF Κέντρο — the one file that connects another computer: a small .cmd with the addresses of the program inside and NO
// code or key (31/12: it never expires, the same file for every computer). Double click → it downloads the program (GitHub
// zip, with its own Node) and asks to come in; the main computer shows the same number and a person presses «Ναι»; from that
// moment it works, starts with Windows and updates itself (lib/selfupdate.js).
// No administrator rights: everything under %LOCALAPPDATA%\SF-Kentro and the user's Startup folder.

const SAFE = /^[\w:/.%-]+$/;

/** → the text of the .cmd (Windows line ends). Throws when a value could break out of the script. */
const LAN = /^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)[\d.]+(:\d+)?$/; // (the shop's own network, Tailscale)
function cmdText({ servers, zip }) {
  const list = (servers || []).map((s) => String(s || '').replace(/\/+$/, '')).filter(Boolean);
  if (!list.length) throw new Error('Δεν υπάρχει ακόμη διεύθυνση που να τη φτάνει άλλος υπολογιστής. Περίμενε λίγο να ανοίξει ο σύνδεσμος (Ρυθμίσεις → Κινητό) και ξαναπάτα.');
  for (const v of list.concat(zip)) if (!v || !SAFE.test(String(v))) throw new Error('Άκυρη διεύθυνση για το αρχείο εγκατάστασης.');
  for (const v of list) if (!/^https:\/\//.test(v) && !LAN.test(v)) throw new Error('Η διεύθυνση του προγράμματος πρέπει να είναι https ή του τοπικού δικτύου.');
  if (!/^https:\/\/github\.com\//.test(zip)) throw new Error('Το πρόγραμμα κατεβαίνει μόνο από το GitHub.');
  const L = [
    '@echo off',
    'rem SF Kentro - aytomati egkatastasi kai syndesi aytou tou ypologisti me to programma.',
    'rem Den periexei kodiko. To idio arxeio kanei gia kathe ypologisti kai den ligei.',
    'rem Den xreiazetai diaxeiristis ton Windows. Den grafei pote sta sites.',
    'title SF Kentro - Egkatastasi',
    'chcp 65001 >nul',
    `set "SERVERS=${list.join(' ')}"`,
    `set "ZIPURL=${zip}"`,
    'set "DEST=%LOCALAPPDATA%\\SF-Kentro"',
    'set "TMPZ=%TEMP%\\sf-kentro-setup.zip"',
    'set "TMPD=%TEMP%\\sf-kentro-setup"',
    'set "STARTUP=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\SF-Kentro-Worker.vbs"',
    'echo.',
    'echo  SF Kentro - egkatastasi ston ypologisti (aytomata, 2-5 lepta)',
    'echo  ============================================================',
    'call :stop',
    // ALWAYS the current program, also over an older installation (seen 24/11: an installed computer kept its worker
    // 2026-11-23b because this step was skipped when the folder existed — «run the installer once» changed nothing)
    'timeout /t 2 /nobreak >nul',
    'echo  1/3 Katevasma tis trexousas ekdosis tou programmatos...',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference=\'Stop\'; $ProgressPreference=\'SilentlyContinue\'; [Net.ServicePointManager]::SecurityProtocol=\'Tls12\'; Invoke-WebRequest -UseBasicParsing -Uri $env:ZIPURL -OutFile $env:TMPZ; if (Test-Path $env:TMPD) { Remove-Item -Recurse -Force $env:TMPD }; Expand-Archive -Force -LiteralPath $env:TMPZ -DestinationPath $env:TMPD; $src = Get-ChildItem $env:TMPD | Select-Object -First 1; New-Item -ItemType Directory -Force -Path $env:DEST | Out-Null; Copy-Item -Recurse -Force (Join-Path $src.FullName \'*\') $env:DEST"',
    'if errorlevel 1 goto nodl',
    'del /q "%TMPZ%" >nul 2>&1',
    'rmdir /s /q "%TMPD%" >nul 2>&1',
    ':connect',
    'echo  2/3 Syndesi: koita ton kyrio ypologisti kai patise NAI...',
    '"%DEST%\\runtime\\node.exe" "%DEST%\\app\\worker.js" join %SERVERS%',
    'if errorlevel 1 goto fail',
    'echo  3/3 Ekkinisi me ta Windows, sto paraskinio...',
    '> "%STARTUP%" echo Set sh = CreateObject("WScript.Shell")',
    '>> "%STARTUP%" echo Do',
    '>> "%STARTUP%" echo   rc = sh.Run("""%DEST%\\runtime\\node.exe"" ""%DEST%\\app\\worker.js""", 0, True)',
    '>> "%STARTUP%" echo   If rc = 2 Or rc = 3 Then Exit Do',
    '>> "%STARTUP%" echo   If rc = 4 Then WScript.Sleep 3000 Else WScript.Sleep 60000',
    '>> "%STARTUP%" echo Loop',
    'start "" wscript.exe "%STARTUP%"',
    'echo.',
    'echo  ETOIMO. O ypologistis syndethike me to programma.',
    'echo  Doulevei idi, sto paraskinio. Den xreiazetai na kaneis tipota allo.',
    'echo  Oi nees ekdoseis erxontai mones tous.',
    'echo.',
    'pause',
    'exit /b 0',
    ':nodl',
    // the download failed: an installed program still runs (said plainly: it is NOT the new version)
    'if not exist "%DEST%\\app\\worker.js" goto fail',
    'echo  PROSOXI: i nea ekdosi den katevike (internet;). Synexizei me tin palia - ksanatrexe to arxeio argotera.',
    'goto connect',
    ':fail',
    'echo.',
    'echo  Den oloklirothike. Elegxe oti to programma einai anoixto ston kyrio ypologisti kai ksanatrexe to arxeio.',
    'echo  An allakse i dieythynsi: katevase neo arxeio apo to programma (Rythmiseis - Systima - Allos ypologistis).',
    'echo.',
    'pause',
    'exit /b 1',
    ':stop',
    'powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq \'wscript.exe\' -and $_.CommandLine -like \'*SF-Kentro-Worker.vbs*\') -or ($_.Name -eq \'node.exe\' -and $_.CommandLine -like \'*worker.js*\') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1',
    'exit /b 0',
  ];
  return L.join('\r\n') + '\r\n';
}

module.exports = { cmdText };
