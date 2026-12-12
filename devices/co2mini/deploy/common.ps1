# prepare.ps1・run.ps1・check.ps1・stop.ps1 が読む。置き場所と、この app のプロセスの見つけ方を決める。
$App = "co2mini"
$AppRoot = "C:\apps\$App"
$DataDir = Join-Path $AppRoot "data"
$LogDir = Join-Path $DataDir "logs"
$StatusFile = Join-Path $DataDir "status.json"
$ConfigDir = Join-Path $env:ProgramData $App
$ReleaseDir = Split-Path -Parent $PSScriptRoot

function Get-ReleaseVersion([string]$Dir) {
    $file = Join-Path $Dir "release.json"
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    (Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json).version
}

# どの版の co2mini.exe と run.ps1 かは、コマンドラインの releases\<版> で見分ける
function Get-AppProcess {
    $root = [regex]::Escape($AppRoot)
    @(Get-CimInstance Win32_Process -Filter "Name = 'co2mini.exe' OR Name = 'powershell.exe' OR Name = 'pwsh.exe'" |
        Where-Object { $_.CommandLine -match "$root\\[^`"]*\\co2mini\.exe" -or $_.CommandLine -match "$root\\[^`"]*\\deploy\\run\.ps1" } |
        Where-Object { $_.ProcessId -ne $PID })
}

function Show-LogTail {
    $log = Get-ChildItem -LiteralPath $LogDir -Filter "*.log" -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($log) {
        Write-Host "--- $($log.FullName) の末尾"
        Get-Content -LiteralPath $log.FullName -Tail 20 -Encoding UTF8 | Out-Host
    }
}
