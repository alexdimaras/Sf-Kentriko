param([Parameter(Mandatory = $true)][string]$ConfigDir)
# The OPTIONAL daily backup of the data to a private GitHub repository of the owner (lib/cloudsave.js).
# Asked once from a visible start. Enter = skip (exit 1): the program runs without it, Supabase keeps the data.
# (7/12) The question was in English with no example: the owner typed the program's login name ("admin") and got an
#  error. Now: what it is, an example, Enter to skip, asked again when the form is wrong. ASCII only (PowerShell 5.1
#  reads a .ps1 without BOM in the code page of Windows).
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Security
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
Write-Host ''
Write-Host ' Proairetiko: imerisio antigrafo ton dedomenon se IDIOTIKO apothetirio tou GitHub.'
Write-Host ' DEN einai to onoma syndesis sto programma (p.x. admin). Einai: onoma-sto-GitHub/onoma-apothetiriou'
Write-Host ' Paradeigma: alexdimaras/sf-kentro-data   -   An den to exeis etoimo, patise apla Enter (to programma doulevei kanonika).'
$repo = ''
for ($i = 0; $i -lt 3; $i++) {
  $repo = ([string](Read-Host ' Apothetirio GitHub (i Enter)')).Trim() -replace '^https?://github\.com/', '' -replace '\.git$', '' -replace '/+$', ''
  if (-not $repo) { Write-Host ' Paraleipetai: xoris antigrafo GitHub (mporeis na to valeis argotera).'; exit 1 }
  if ($repo -match '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { break }
  Write-Host ' Prepei na exei ti morfi onoma/apothetirio, me mia katheto / (p.x. alexdimaras/sf-kentro-data).'
  $repo = ''
}
if (-not $repo) { Write-Host ' Paraleipetai: xoris antigrafo GitHub.'; exit 1 }
$secure = Read-Host ' Token tou GitHub (fine-grained, Contents: Read and write - den fainetai otan to grafeis)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if ([string]::IsNullOrWhiteSpace($plain)) { Write-Host ' Xoris token: paraleipetai (to programma doulevei kanonika).'; exit 1 }
  $cipher = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($plain), $null, 'CurrentUser')
  [IO.File]::WriteAllText((Join-Path $ConfigDir 'github-repo.txt'), $repo, [Text.Encoding]::ASCII)
  [IO.File]::WriteAllText((Join-Path $ConfigDir 'github-token.dpapi'), ('dpapi:' + [Convert]::ToBase64String($cipher)), [Text.Encoding]::ASCII)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  $plain = $null
}
Write-Host ' Egine: to antigrafo GitHub apothikeftike kryptografimeno MONO se ayto ton logariasmo ton Windows.'
