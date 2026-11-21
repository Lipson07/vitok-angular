param([switch]$Restart,[ValidateRange(1024,65535)][int]$Port=3000)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$node = (Get-Command node.exe -ErrorAction Stop).Source
if ([int](((& $node --version) -replace '^v', '') -split '\.')[0] -lt 24) { throw 'Node.js 24 or newer is required.' }
$state = Join-Path $root 'data'
New-Item -ItemType Directory -Force -Path $state | Out-Null
$pidFile = Join-Path $state ("vitok-" + $Port + ".pid")
$entry = Join-Path $root 'server.mjs'
$address = "http://127.0.0.1:$Port"
function Get-VitokProcess {
    if (!(Test-Path $pidFile)) { return }
    $saved = (Get-Content -LiteralPath $pidFile -Raw).Trim()
    if ($saved -notmatch '^\d+$') { return }
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$saved" -ErrorAction Stop
    if ($proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -like "*`"$entry`"*") { $proc }
}
function Test-Vitok {
    try { [bool](Invoke-RestMethod -TimeoutSec 1 -Uri "$address/api/health").ok } catch { $false }
}
$owned = Get-VitokProcess
if ($owned -and !$Restart -and (Test-Vitok)) {
    Start-Process $address
    return
}
if ($owned -and !$Restart) { throw "Vitok worker is not ready. Run start-vitok.cmd -Restart." }
if ($owned -and $Restart) {
    Stop-Process -Id $owned.ProcessId
    for ($i=0;$i -lt 20 -and (Get-Process -Id $owned.ProcessId -ErrorAction SilentlyContinue);$i++) { Start-Sleep -Milliseconds 150 }
}
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) {
    throw "Port $Port is already used by another process. No other process was stopped. Try start-vitok.cmd -Port 3002."
}
$env:HOST = '127.0.0.1'
$env:PORT = [string]$Port
$runner = Start-Process -FilePath $node -ArgumentList ('"' + $entry + '"') -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $state 'vitok.out.log') -RedirectStandardError (Join-Path $state 'vitok.err.log')
Set-Content -LiteralPath $pidFile -Value $runner.Id -Encoding ascii
for ($i=0;$i -lt 30;$i++) {
    if (Test-Vitok) { Write-Host "Vitok is ready: $address"; Start-Process $address; return }
    if ($runner.HasExited) { break }
    Start-Sleep -Milliseconds 250
}
throw "Vitok failed to become ready. Check data\vitok.err.log."
