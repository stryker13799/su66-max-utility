param(
    [string]$Python = "python",
    [string]$Destination = (Join-Path $PSScriptRoot "../dist"),
    [string]$BuildRoot = (Join-Path ([System.IO.Path]::GetTempPath()) "SU66-Max-build")
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$ui = Join-Path $root "ui"
$protocol = Join-Path $root "protocol"
$icon = Join-Path $PSScriptRoot "SU66 Max Utility.ico"
$entry = Join-Path $PSScriptRoot "launcher.py"
$assets = @("--add-data", "$ui;ui")
foreach ($script in (Get-ChildItem -LiteralPath $PSScriptRoot -Filter "*.js" -File)) {
    $assets += "--add-data", "$($script.FullName);desktop"
}
& $Python -m PyInstaller --noconfirm --onefile --windowed --name "SU66 Max Utility" --icon $icon --paths $protocol --workpath (Join-Path $BuildRoot "build") --specpath $BuildRoot --distpath $Destination @assets $entry
exit $LASTEXITCODE
