# 配備した版の switchbot-meter.exe が起動し、Home Assistant に一度送り終えたかを確かめる。
# switchbot-meter は受ける口を持たないので、switchbot-meter.exe が data\status.json に書く版と最後に送り終えた時刻を見る。
# 配備ワークフローが、タスクを起こした後に実行する。
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")

$expected = Get-ReleaseVersion $ReleaseDir
if (-not $expected) { throw "$ReleaseDir\release.json がない" }

$deadline = (Get-Date).AddSeconds(200)
$last = $null
while ((Get-Date) -lt $deadline) {
    if (Test-Path -LiteralPath $StatusFile) {
        try { $last = Get-Content -LiteralPath $StatusFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $last = $null }
        if ($last -and $last.version -eq $expected -and $last.lastPostAt -and
            ([datetime]$last.lastPostAt) -ge ([datetime]$last.startedAt)) {
            $alive = Get-Process -Id $last.pid -ErrorAction SilentlyContinue
            if ($alive) {
                Write-Host "check ok: version=$expected pid=$($last.pid) lastPostAt=$($last.lastPostAt)"
                exit 0
            }
        }
    }
    Start-Sleep -Seconds 3
}
Write-Host "$expected が 200 秒以内に Home Assistant へ送り終えなかった"
if ($last) { Write-Host "status: $($last | ConvertTo-Json -Compress)" }
Show-LogTail
exit 1
