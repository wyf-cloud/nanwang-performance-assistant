# Migrate the known v1 launcher only. Never close a browser or stop a process by port alone.
$ErrorActionPreference = 'Stop'
$port = 5174
$expectedProfile = Join-Path $env:LOCALAPPDATA 'NanwangPerformanceAssistant\chrome-profile'
function Confirm-IdleBridge {
    $health = $null
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 3 -MaximumRedirection 0
    } catch {
        if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -ne 404) { exit 4 }
    }
    if ($health) {
        if ($health.ok -ne $true -or $health.opened -isnot [bool] -or $health.diagnosticVersion -ne 2) { exit 4 }
        if (($health.pageCount -isnot [int] -and $health.pageCount -isnot [long]) -or $health.pageCount -lt 0) { exit 4 }
        if ($health.opened -or $health.pageCount -ne 0) { exit 3 }
        return
    }
    # Older bridge releases have no health endpoint. Their status endpoint is unauthenticated.
    $status = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/browser/status" -TimeoutSec 3 -MaximumRedirection 0
    if ($status.profileDir -ne $expectedProfile) { exit 4 }
    if ($status.opened -isnot [bool] -or $status.pages -isnot [array]) { exit 4 }
    if ($status.diagnosticVersion -notin @(1, 2)) { exit 4 }
    if ($status.opened -or $status.pages.Count -ne 0 -or $status.currentPageId) { exit 3 }
}
function Get-ListenerId {
    $listeners = @(Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort $port -State Listen)
    if ($listeners.Count -ne 1) { exit 4 }
    return $listeners[0].OwningProcess
}
try {
    Confirm-IdleBridge
    $processId = Get-ListenerId
    $bridge = Get-Process -Id $processId
    # Keep the original process handle while checking ownership and the launch command.
    $null = $bridge.Handle
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$processId"
    $bridgeScript = [regex]::Escape((Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\browser-bridge.mjs'))
    if ($info.Name -ne 'node.exe' -or $info.CommandLine -notmatch $bridgeScript) { exit 4 }
    $owner = Invoke-CimMethod -InputObject $info -MethodName GetOwnerSid
    if ($owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { exit 4 }
    Start-Sleep -Milliseconds 600
    if ((Get-ListenerId) -ne $processId -or $bridge.HasExited) { exit 4 }
    Confirm-IdleBridge
    # esbuild keeps a compiler process open even after all browser windows close.
    # Only ignore this project's own compiler, never a browser or unknown child.
    $projectRoot = Split-Path -Parent $PSScriptRoot
    $compiler = Join-Path $projectRoot 'node_modules\@esbuild\win32-x64\esbuild.exe'
    foreach ($child in Get-CimInstance Win32_Process -Filter "ParentProcessId=$processId") {
        if ($child.ExecutablePath -ne $compiler -or $child.CommandLine -notmatch ' --service=\d+\.\d+\.\d+ --ping$') { exit 3 }
    }
    Confirm-IdleBridge
    $bridge.Kill()
    if (-not $bridge.WaitForExit(5000)) { exit 4 }
    exit 0
} catch { exit 4 }
