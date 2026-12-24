@echo off
rem SF Kentro (24/12): apopse o ypologistis DEN kleinei (to programmatismeno shutdown, p.x. stis 5).
rem Diplo klik, "Nai", kai afise to parathyro anoixto. Apo tin epomeni nyxta kleinei pali kanonika mono tou.
setlocal
chcp 65001 >nul
title Apopse oxi shutdown
set "SFK_SELF=%~f0"
set "SFK_ARG=%~1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:SFK_SELF,[Text.Encoding]::UTF8); & ([ScriptBlock]::Create($t.Substring($t.LastIndexOf('#PS'+'-BEGIN'))))"
set "RC=%errorlevel%"
if not "%SFK_ARG%"=="" exit /b %RC%
if not "%RC%"=="7" pause
exit /b %RC%
#PS-BEGIN
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$arg = [string]$env:SFK_ARG            # '' = a person, 'test' / 'test-restore' = the automatic check (no window that stays)
$test = $arg -like 'test*'
function Say($t, $c = 'Gray') { Write-Host ('  ' + $t) -ForegroundColor $c }

# Tasks of another account, or with «highest privileges», are seen and changed only by an administrator
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin -and -not $test) {
  try { Start-Process -FilePath $env:SFK_SELF -Verb RunAs; exit 7 }
  catch { Write-Host ''; Say 'Δεν πατήθηκε «Ναι» στο παράθυρο των Windows. Συνεχίζω με ό,τι μπορώ.' 'Yellow' }
}

$now = Get-Date
$until = $now.Date.AddHours(12); if ($now -ge $until) { $until = $until.AddDays(1) }   # «tonight» ends at the next noon
$state = Join-Path $env:ProgramData 'SF-Kentro-shutdown-off.txt'
$rx = '(?i)shutdown|Stop-Computer|Win32Shutdown|SetSuspendState|power-?off|exitwin'
$rxName = '(?i)shut\s*-?down|turn\s*-?off|power\s*-?off|κλεισιμο|κλείσιμο'

function TextShutsDown($line, $dir) {
  if ($line -match $rx) { return $true }
  foreach ($m in [regex]::Matches($line, '(?i)"([^"]+\.(?:bat|cmd|ps1|vbs|js|ahk))"|([^\s"]+\.(?:bat|cmd|ps1|vbs|js|ahk))')) {
    $f = if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
    $f = [Environment]::ExpandEnvironmentVariables($f)
    try {
      if (-not [IO.Path]::IsPathRooted($f) -and $dir) { $f = Join-Path ([Environment]::ExpandEnvironmentVariables($dir)) $f }
      if ($f -ne $env:SFK_SELF -and (Test-Path -LiteralPath $f) -and (Get-Item -LiteralPath $f).Length -lt 300KB) {
        if ([IO.File]::ReadAllText($f) -match $rx) { return $true }
      }
    } catch { }
  }
  return $false
}
function ShutsDown($task) {
  if ($task.TaskName -match $rxName) { return $true }
  foreach ($a in $task.Actions) { if ($a.Execute -and (TextShutsDown ([string]$a.Execute + ' ' + [string]$a.Arguments) $a.WorkingDirectory)) { return $true } }
  return $false
}
# The first run after tonight, same hour. $null = a kind of trigger that cannot simply start later
function LaterStart($tr) {
  if (-not $tr.StartBoundary -or ($tr.Repetition -and $tr.Repetition.Interval)) { return $null }
  $kind = $tr.CimClass.CimClassName; $step = 0
  if ($kind -eq 'MSFT_TaskDailyTrigger') { $step = [Math]::Max(1, [int]$tr.DaysInterval) }
  elseif ($kind -eq 'MSFT_TaskWeeklyTrigger' -and [int]$tr.WeeksInterval -le 1) { $step = 1 }
  if (-not $step) { return $null }
  $raw = [string]$tr.StartBoundary; $zone = $raw -match '(Z|[+-]\d\d:\d\d)$'; $inv = [Globalization.CultureInfo]::InvariantCulture
  $d = if ($zone) { [DateTimeOffset]::Parse($raw, $inv).LocalDateTime } else { [DateTime]::Parse($raw, $inv) }
  while ($d -le $until) { $d = $d.AddDays($step) }
  if ($zone) { return $d.ToString('yyyy-MM-ddTHH:mm:sszzz', $inv) }
  return $d.ToString('yyyy-MM-ddTHH:mm:ss', $inv)
}
function NextRun($t) { try { return (Get-ScheduledTaskInfo -TaskName $t.TaskName -TaskPath $t.TaskPath).NextRunTime } catch { return $null } }
function CancelCountdown { cmd /c 'shutdown /a >nul 2>nul'; return ($LASTEXITCODE -eq 0) }

Write-Host ''
# ---------- «bring it back» : only for tasks that had to be switched off whole (rare) ----------
$off = @(); if (Test-Path -LiteralPath $state) { $off = @([IO.File]::ReadAllLines($state) | Where-Object { $_ }) }
$back = $arg -eq 'test-restore'
if ($off.Count -and -not $test) {
  Say 'Την προηγούμενη φορά απενεργοποιήθηκε τελείως ένα κλείσιμο.' 'Yellow'
  Say '1 = Όχι shutdown και απόψε'; Say '2 = Επαναφορά, να κλείνει πάλι κανονικά'
  $back = (Read-Host '  Γράψε 1 ή 2 και Enter') -eq '2'
}
if ($back) {
  foreach ($full in $off) {
    $i = $full.LastIndexOf('\'); $p = $full.Substring(0, $i + 1); $n = $full.Substring($i + 1)
    try {
      $t = Get-ScheduledTask -TaskName $n -TaskPath $p
      if (ShutsDown $t) { Enable-ScheduledTask -TaskName $n -TaskPath $p | Out-Null; Say ('Επανήλθε: ' + $n) 'Green' }
    } catch { Say ('Δεν επανήλθε: ' + $n + '. ' + $_.Exception.Message) 'Red' }
  }
  Remove-Item -LiteralPath $state -Force -ErrorAction SilentlyContinue
  1..5 | ForEach-Object { Start-Sleep -Seconds 2; [void](CancelCountdown) }   # «run when missed» could start it right now
  exit 0
}

# ---------- 1. a countdown that already runs ----------
$found = 0; $bad = 0
if (CancelCountdown) { $found++; Say 'Ακυρώθηκε κλείσιμο που μετρούσε ήδη αντίστροφα.' 'Green' }

# ---------- 2. scheduled tasks that would shut it down before the next noon ----------
$tasks = @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.State -ne 'Disabled' -and $_.TaskPath -notlike '\Microsoft\*' })
foreach ($t in $tasks) {
  if (-not (ShutsDown $t)) { continue }
  $next = NextRun $t
  if (-not $next -or $next -gt $until) { continue }
  $found++; $done = $false
  $live = @($t.Triggers | Where-Object { $_.Enabled -ne $false })
  if ($live.Count -eq 1 -and $live[0].CimClass.CimClassName -eq 'MSFT_TaskTimeTrigger' -and -not ($live[0].Repetition -and $live[0].Repetition.Interval)) {
    # once, tonight: switched off and never brought back (a missed run could start the moment it is on again)
    try { Disable-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath | Out-Null; Say ('«' + $t.TaskName + '»: ήταν για μία φορά, στις ' + $next.ToString('HH:mm') + '. Ακυρώθηκε.') 'Green' }
    catch { $bad++; Say ('«' + $t.TaskName + '» (' + $next.ToString('HH:mm') + '): ΔΕΝ άλλαξε. ' + $_.Exception.Message) 'Red' }
    continue
  }
  try {
    $can = $true
    foreach ($tr in $t.Triggers) {
      if ($tr.Enabled -eq $false) { continue }
      $s = LaterStart $tr
      if ($s) { $tr.StartBoundary = $s } else { $can = $false }
    }
    if ($can) {
      Set-ScheduledTask -InputObject $t | Out-Null
      $n2 = NextRun $t
      $done = -not $n2 -or $n2 -gt $until
      if ($done) { Say ('«' + $t.TaskName + '»: δεν θα τρέξει στις ' + $next.ToString('HH:mm') + '.' + $(if ($n2) { ' Επόμενο κλείσιμο: ' + $n2.ToString('dd/MM HH:mm') + '.' })) 'Green' }
    }
  } catch { }
  if (-not $done) {
    try {
      Disable-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath | Out-Null; $done = $true
      $full = $t.TaskPath + $t.TaskName; if ($off -notcontains $full) { $off += $full }
      [IO.File]::WriteAllLines($state, [string[]]$off)
      Say ('«' + $t.TaskName + '»: απενεργοποιήθηκε τελείως. Για να επανέλθει, ξανάνοιξε αυτό το αρχείο και πάτα 2.') 'Yellow'
    } catch { $bad++; Say ('«' + $t.TaskName + '» (' + $next.ToString('HH:mm') + '): ΔΕΝ άλλαξε. ' + $_.Exception.Message) 'Red' }
  }
}

# ---------- 3. a window or a program that waits to shut it down: said, never closed ----------
$mine = @($PID); try { $mine += (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId } catch { }
$wait = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  $mine -notcontains $_.ProcessId -and ($_.Name -match $rxName -or ($_.Name -match '(?i)^(cmd|powershell|pwsh|wscript|cscript|autohotkey.*)\.exe$' -and $_.CommandLine -and $_.CommandLine -notlike '*Apopse-Oxi-Shutdown*' -and (TextShutsDown ([string]$_.CommandLine) $null)))
})
foreach ($w in $wait) { Say ('Προσοχή: τρέχει το «' + $w.Name + '» που μπορεί να κλείσει τον υπολογιστή. Κλείσ'' το εσύ.') 'Yellow' }

if (-not $found) {
  Say 'Δεν βρήκα προγραμματισμένο κλείσιμο στα Windows ως αύριο το μεσημέρι.' 'Yellow'
  Say 'Αν το κλείνει άλλο πρόγραμμα ή το BIOS, απενεργοποίησέ το από εκεί.' 'Yellow'
}
if ($test) { exit $(if ($bad) { 1 } else { 0 }) }

# ---------- 4. all night: no sleep, and any countdown is cancelled ----------
try { Add-Type -Namespace SFK -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);' } catch { }
Write-Host ''
Say ('ΑΦΗΣΕ ΑΥΤΟ ΤΟ ΠΑΡΑΘΥΡΟ ΑΝΟΙΧΤΟ ως τις ' + $until.ToString('HH:mm') + '.') 'White'
Say 'Όσο είναι ανοιχτό, ο υπολογιστής δεν πέφτει σε ύπνο και κάθε αντίστροφη μέτρηση ακυρώνεται.'
Say 'Την οθόνη μπορείς να την κλείσεις.'
Write-Host ''
while ((Get-Date) -lt $until) {
  try { [void][SFK.Power]::SetThreadExecutionState([uint32]2147483649) } catch { }
  if (CancelCountdown) { Say ((Get-Date).ToString('HH:mm') + '  ακύρωσα ένα κλείσιμο.') 'Green' }
  Start-Sleep -Seconds 10
}
Say 'Τέλος για απόψε. Το επόμενο κλείσιμο γίνεται κανονικά.' 'Green'
exit 0
