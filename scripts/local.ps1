# local.cmd chaqiradi. Matnlar ASCII: Windows PowerShell 5.1 BOM'siz UTF-8 ni noto'g'ri o'qiydi.
param([string]$Arg1 = '', [string]$Arg2 = '', [int]$Port = 22)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root

if ($Arg1 -eq 'cert') {
    $domain = 'v.rahnamo.tj'
    $ssh = if ($Arg2) { $Arg2 } else { "root@$domain" }
    New-Item -ItemType Directory -Force certs | Out-Null
    Write-Host "Sertifikat olinmoqda: $ssh  (VPS paroli so'ralishi mumkin)"
    & scp -P $Port "${ssh}:/etc/letsencrypt/live/$domain/fullchain.pem" "${ssh}:/etc/letsencrypt/live/$domain/privkey.pem" certs/
    if ($LASTEXITCODE -ne 0) { Write-Host 'XATO: sertifikat olinmadi.' -ForegroundColor Red; exit 1 }
    Write-Host 'Tayyor: certs papkasida. Uni hech kimga bermang.' -ForegroundColor Green
    exit 0
}

if (-not (Test-Path node_modules)) { & npm install --no-audit --no-fund }

# Firewall: faqat lokal tarmoqdan, faqat kerakli portlar. Bir marta administrator ruxsati so'raladi.
$rules = @(@('Light show web', 'TCP', '80,443'), @('Light show DNS', 'UDP', '53'))
$missing = $rules | Where-Object { -not (Get-NetFirewallRule -DisplayName $_[0] -ErrorAction SilentlyContinue) }
if ($missing) {
    Write-Host 'Firewall sozlanmoqda: administrator oynasida "Ha" ni bosing...'
    $cmd = ($rules | ForEach-Object {
        "if (-not (Get-NetFirewallRule -DisplayName '$($_[0])' -ErrorAction SilentlyContinue)) { New-NetFirewallRule -DisplayName '$($_[0])' -Direction Inbound -Protocol $($_[1]) -LocalPort $($_[2]) -RemoteAddress LocalSubnet -Action Allow }"
    }) -join '; '
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
    try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile', '-EncodedCommand', $enc }
    catch { Write-Host "DIQQAT: firewall ochilmadi, telefonlar ulana olmasligi mumkin." -ForegroundColor Yellow }
}

# Dastur ishlab turganda kompyuter uxlab qolmasin (oyna yopilsa, o'zi bekor bo'ladi)
$sleep = Add-Type -Name Power -Namespace LightShow -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[void]$sleep::SetThreadExecutionState([uint32]2147483651)

$nodeArgs = @('scripts/local.js')
if ($Arg1) { $nodeArgs += '--ip', $Arg1 }
& node $nodeArgs
