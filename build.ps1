param([string]$Python, [string]$Destination, [string]$BuildRoot)
& (Join-Path $PSScriptRoot "desktop/build.ps1") @PSBoundParameters
exit $LASTEXITCODE
