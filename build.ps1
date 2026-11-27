param([string]$Python = "python", [string]$Destination = (Join-Path $PSScriptRoot "dist"), [string]$BuildRoot = (Join-Path ([System.IO.Path]::GetTempPath()) "SU66-Max-build"))
$ErrorActionPreference = "Stop"
$assets = @()
foreach ($asset in (Get-ChildItem -LiteralPath $PSScriptRoot -File)) {
    if ($asset.Extension -in ".html", ".css", ".js", ".json", ".txt", ".webp" -and $asset.Name -ne "requirements.txt") {
        $assets += "--add-data", "$($asset.FullName);."
    }
}
$icon = Join-Path $PSScriptRoot "SU66 Max Utility.ico"
& $Python -m PyInstaller --noconfirm --onefile --windowed --name "SU66 Max Utility" --icon $icon --workpath (Join-Path $buildRoot "build") --specpath $buildRoot --distpath $Destination @assets (Join-Path $PSScriptRoot "launcher.py")
exit $LASTEXITCODE
