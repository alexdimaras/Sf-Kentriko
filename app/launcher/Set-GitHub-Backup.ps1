param([Parameter(Mandatory = $true)][string]$ConfigDir)
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Security
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
$repo = Read-Host 'Private GitHub backup repository (owner/name)'
if ($repo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { throw 'Repository must be written as owner/name.' }
$secure = Read-Host 'Fine-grained GitHub token with Contents: Read and write (input hidden)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if ([string]::IsNullOrWhiteSpace($plain)) { throw 'Token is required to keep the GitHub backup enabled.' }
  $cipher = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($plain), $null, 'CurrentUser')
  [IO.File]::WriteAllText((Join-Path $ConfigDir 'github-repo.txt'), $repo, [Text.Encoding]::ASCII)
  [IO.File]::WriteAllText((Join-Path $ConfigDir 'github-token.dpapi'), ('dpapi:' + [Convert]::ToBase64String($cipher)), [Text.Encoding]::ASCII)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  $plain = $null
}
Write-Host 'GitHub backup credentials saved encrypted for this Windows account.'
