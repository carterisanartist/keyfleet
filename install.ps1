$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
node (Join-Path $Root "scripts\install.mjs") @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
