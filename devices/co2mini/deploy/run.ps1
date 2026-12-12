# タスク co2mini が起動する。版の co2mini.exe を前面で動かし、その終了コードで終わる。ログは co2mini.exe が data\logs に書く。
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")

# タスクは current\deploy\run.ps1 を指すので、current の向き先の版のフォルダで動かす。check.ps1 と stop.ps1 がコマンドラインで版を見分ける
$version = Get-ReleaseVersion $ReleaseDir
$dir = $ReleaseDir
if ($version -and (Test-Path -LiteralPath (Join-Path $AppRoot "releases\$version"))) {
    $dir = Join-Path $AppRoot "releases\$version"
}
$env:CO2MINI_CONFIG_DIR = $ConfigDir
$env:CO2MINI_DATA_DIR = $DataDir
Set-Location -LiteralPath $dir
& (Join-Path $dir "co2mini.exe")
exit $LASTEXITCODE
