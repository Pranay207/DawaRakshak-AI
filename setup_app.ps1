$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
Push-Location -LiteralPath $projectRoot
try {
    $appPython = Join-Path $projectRoot '.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $appPython)) {
        if (Get-Command py -ErrorAction SilentlyContinue) { & py -3 -m venv .venv }
        elseif (Get-Command python -ErrorAction SilentlyContinue) { & python -m venv .venv }
        else { throw 'Install Python 3.10 or later and run this installer again.' }
        if ($LASTEXITCODE -ne 0) { throw 'The Python environment could not be created.' }
    }
    & $appPython -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Python dependencies could not be installed.' }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 22.12 or later, then run this installer again.' }
    if (Get-Command pnpm -ErrorAction SilentlyContinue) {
        & pnpm --dir web install --frozen-lockfile
        if ($LASTEXITCODE -ne 0) { throw 'Frontend dependencies could not be installed.' }
        & pnpm --dir web build
    } else {
        & npx --yes pnpm@11 --dir web install --frozen-lockfile
        if ($LASTEXITCODE -ne 0) { throw 'Frontend dependencies could not be installed.' }
        & npx --yes pnpm@11 --dir web build
    }
    if ($LASTEXITCODE -ne 0) { throw 'The interface could not be built.' }
    Write-Host 'DawaRakshak is ready. Run Launch DawaRakshak.cmd to open the app.'
} finally { Pop-Location }
