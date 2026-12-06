# SF Kentro - the small helper of the launcher (B23, 6/12/2026). ASCII only (Windows reads it in its code page).
# The launcher (SF-Kentro.cmd) cannot hold a Windows handle for its whole life, so it asks this file for the three
# things it must be able to prove:
#   lock          one program per computer: a folder only one start can create; the owner is the launcher's pid AND the
#                 start time of that pid, so a lock left behind by a crash (or a reused pid) is given back safely
#   unlock        let the next start take it (marked first: a start that begins in the same moment is not refused)
#   tunnel-*      the Cloudflare tunnel WE started, known by pid + start time + its own path: another tunnel on this
#                 computer is never reused and never stopped
#   prune         the logs of old starts, keeping the newest ones (a file an old process still holds is left alone)
param(
  [Parameter(Mandatory = $true)][string]$Action,
  [string]$LockDir = '',
  [string]$Run = '',
  [string]$Exe = '',
  [string]$PidFile = '',
  [string]$Log = '',
  [string]$Out = '',
  [string]$Url = '',
  [string]$LogsDir = '',
  [int]$Keep = 10
)
$ErrorActionPreference = 'Stop'

# The launcher is the parent of this powershell: its pid is the owner of the lock.
function Get-OwnerPid {
  try {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$PID" -ErrorAction Stop
    if ($p -and $p.ParentProcessId) { return [int]$p.ParentProcessId }
  } catch { }
  return 0
}

# When did that process start? 0 = it is not running any more (a dead pid, a stale lock).
function Get-Ticks([int]$id) {
  if ($id -le 0) { return [long]0 }
  $x = $null
  try { $x = Get-Process -Id $id -ErrorAction Stop } catch { return [long]0 }   # (no such process = gone)
  try { if ($x.HasExited) { return [long]0 } } catch { return [long]0 }
  try { return [long]$x.StartTime.ToUniversalTime().Ticks } catch { return [long]-1 }   # (running, start time unreadable)
}

function Read-Owner([string]$dir) {
  $f = Join-Path $dir 'owner.txt'
  $r = @{ pid = 0; ticks = [long]0 }
  if (-not (Test-Path $f)) { return $r }
  try {
    $t = ((Get-Content $f -Raw) -replace '\s', '') -split '\|'
    if ($t.Count -ge 2) { $r.pid = [int]$t[0]; $r.ticks = [long]$t[1] }
  } catch { }
  return $r
}

function Remove-Lock([string]$dir) {
  try { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue } catch { }
}

function Take-Lock {
  $me = Get-OwnerPid
  $mt = Get-Ticks $me
  if ($me -le 0 -or $mt -le 0) { Write-Host 'xno-owner-pid'; exit 1 }
  for ($i = 0; $i -lt 6; $i++) {
    $made = $false
    try { New-Item -ItemType Directory -Path $LockDir -ErrorAction Stop | Out-Null; $made = $true } catch { $made = $false }
    if (-not $made) {
      # (the folder is there: a start that is alive, or one that is writing its owner line this very moment)
      if (Test-Path (Join-Path $LockDir 'release')) { Remove-Lock $LockDir; Start-Sleep -Milliseconds 150; continue }
      $o = Read-Owner $LockDir
      if ($o.pid -le 0) {
        # (the folder is there without an owner line: either it is being written right now, or a start died
        #  between the two steps. A few seconds are enough for the first; after that it is rubbish and goes.)
        $age = 0
        try { $age = ((Get-Date) - (Get-Item -LiteralPath $LockDir).LastWriteTime).TotalSeconds } catch { $age = 999 }
        if ($age -lt 6) { Start-Sleep -Milliseconds 250; continue }
        Remove-Lock $LockDir
        continue
      }
      if ($o.pid -eq $me -and $o.ticks -eq $mt) { exit 0 }        # (this same cmd: the window-less start calls itself)
      $ot = Get-Ticks $o.pid
      if ($ot -eq 0) { Remove-Lock $LockDir; continue }           # (that start is gone: a crash left its lock behind)
      if ($ot -gt 0 -and $o.ticks -gt 0 -and $ot -ne $o.ticks) { Remove-Lock $LockDir; continue }   # (another program has that pid now)
      exit 3                                                      # (a live owner: a real second start, never taken away)
    }
    # (written first to a file of our own, then MOVED in: another start reads either no owner or a complete one,
    #  never half a line - a half-read line looked like "no owner" and made two starts fight for the same lock)
    $tmpOwner = Join-Path $env:TEMP ("sfk-owner-" + $me + ".tmp")
    try {
      Set-Content -Path $tmpOwner -Value ("{0}|{1}|{2}" -f $me, $mt, $Run) -Encoding ASCII -ErrorAction Stop
      Move-Item -LiteralPath $tmpOwner -Destination (Join-Path $LockDir 'owner.txt') -Force -ErrorAction Stop
    } catch {
      Remove-Item -LiteralPath $tmpOwner -Force -ErrorAction SilentlyContinue
      Remove-Lock $LockDir
      Start-Sleep -Milliseconds 250
      continue
    }
    # (two starts can create the folder in the same instant; the line written LAST belongs to the owner, so we
    #  read it back: exactly one of the two can believe it holds the lock and start the program.)
    Start-Sleep -Milliseconds 60
    $chk = Read-Owner $LockDir
    if ($chk.pid -eq $me -and $chk.ticks -eq $mt) { exit 0 }
    exit 3
  }
  exit 3
}

function Release-Lock {
  if (-not (Test-Path $LockDir)) { exit 0 }
  $o = Read-Owner $LockDir
  $me = Get-OwnerPid
  if ($o.pid -gt 0 -and $o.pid -ne $me) {
    if ((Get-Ticks $o.pid) -ne 0) { exit 1 }   # (not ours and still running: never taken away)
    Remove-Lock $LockDir
    exit 0
  }
  try { Set-Content -Path (Join-Path $LockDir 'release') -Value '1' -Encoding ASCII } catch { }
  Remove-Lock $LockDir
  exit 0
}

function Read-Tunnel {
  if (-not (Test-Path $PidFile)) { return $null }
  try {
    $t = ((Get-Content $PidFile -Raw) -replace '\s+$', '') -split '\|'
    if ($t.Count -lt 3) { return $null }
    return @{ pid = [int]$t[0]; ticks = [long]$t[1]; exe = $t[2] }
  } catch { return $null }
}

# The process of the tunnel file, only when it is still exactly the one we started (pid, start time, path).
function Get-OurTunnel {
  $r = Read-Tunnel
  if ($r -eq $null) { return $null }
  if ($r.pid -le 0) { return $null }
  if ((Get-Ticks $r.pid) -eq 0) { return $null }
  if ((Get-Ticks $r.pid) -ne $r.ticks) { return $null }        # (pid reused by something else)
  try {
    $p = Get-Process -Id $r.pid -ErrorAction Stop
    $pth = $p.Path
  } catch { return $null }
  if (-not $pth) { return $null }
  if (-not [string]::Equals([string]$pth, [string]$r.exe, 'OrdinalIgnoreCase')) { return $null }
  return @{ proc = $p; rec = $r }
}

# The tunnel was started by the launcher itself (in its own window); here we look up WHICH process it is: the newest
# cloudflared.exe of THIS install. That pid, its start time and its path are what make it provably ours for ever after.
function Find-Tunnel {
  if (-not (Test-Path $Exe)) { exit 1 }
  $limit = (Get-Date).AddSeconds(10)
  while ((Get-Date) -lt $limit) {
    try {
      $c = Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.ExecutablePath -and [string]::Equals([string]$_.ExecutablePath, [string]$Exe, 'OrdinalIgnoreCase') } |
        Sort-Object CreationDate -Descending | Select-Object -First 1
      if ($c) {
        $t = Get-Ticks ([int]$c.ProcessId)
        if ($t -gt 0) {
          Set-Content -Path $PidFile -Value ("{0}|{1}|{2}" -f [int]$c.ProcessId, $t, $Exe) -Encoding ASCII
          exit 0
        }
      }
    } catch { }
    Start-Sleep -Milliseconds 250
  }
  exit 1
}

function Prune-Logs {
  if (-not (Test-Path $LogsDir)) { exit 0 }
  $old = @(Get-ChildItem -LiteralPath $LogsDir -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^(launcher|server)-[A-Za-z0-9-]+\.log$' } |
    Sort-Object LastWriteTime -Descending | Select-Object -Skip $Keep)
  foreach ($f in $old) {
    # (a file a crashed run still holds cannot be deleted on Windows: it is kept, not forced)
    try { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction Stop } catch { }
  }
  exit 0
}

switch ($Action) {
  'lock' { Take-Lock }
  'unlock' { Release-Lock }
  'tunnel-find' { Find-Tunnel }
  'tunnel-state' { if ((Get-OurTunnel) -ne $null) { Write-Host 'ours'; exit 0 } else { Write-Host 'none'; exit 1 } }
  'tunnel-stop' {
    $o = Get-OurTunnel
    if ($o -eq $null) { exit 1 }
    try { Stop-Process -Id $o.rec.pid -Force -ErrorAction Stop } catch { exit 1 }
    try { Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue } catch { }
    exit 0
  }
  'prune' { Prune-Logs }
  default { exit 2 }
}
