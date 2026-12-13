# 版を配備するとき、配備ワークフローが stop.ps1 より先に実行する(作業フォルダは新しい版、引数なし)。
# 動いている版を止める前に、C:\ProgramData\switchbot-meter の config.json と tokens.json を新しい版が読めるかを確かめる。終了コード 0 で成功。
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")

$exe = Join-Path $ReleaseDir "switchbot-meter.exe"
$env:SWITCHBOT_METER_CONFIG_DIR = $ConfigDir
$previous = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& $exe -validate 2>&1 | Out-Host
$code = $LASTEXITCODE
$ErrorActionPreference = $previous
if ($code -ne 0) { throw "$ConfigDir の設定を読めない（終了コード $code）" }
Write-Host "prepare ok: $(Get-ReleaseVersion $ReleaseDir)"
exit 0
