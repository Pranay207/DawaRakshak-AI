param([ValidateRange(1024,65535)][int]$Port = 8765, [switch]$OpenBrowser)

$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$appPython = Join-Path $projectRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $appPython -PathType Leaf)) {
    throw 'Create the project virtual environment and install requirements.txt first. See README.md.'
}
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'web\dist\index.html') -PathType Leaf)) {
    throw 'Build the interface from the web folder with pnpm install and pnpm build first.'
}

Push-Location -LiteralPath $projectRoot
$browserJob = $null
try {
    if ($OpenBrowser) {
        $browserJob = Start-Job -ArgumentList $Port -ScriptBlock {
            param($appPort)
            $appUrl = 'http://127.0.0.1:' + $appPort + '/'
            for ($attempt = 0; $attempt -lt 40; $attempt++) {
                try {
                    $health = Invoke-WebRequest -UseBasicParsing -Uri ($appUrl + 'api/health') -TimeoutSec 1
                    if ($health.StatusCode -eq 200) { Start-Process $appUrl; return }
                } catch {}
                Start-Sleep -Milliseconds 250
            }
        }
    }
    & $appPython -m uvicorn backend.main:app --host 127.0.0.1 --port $Port --no-access-log
    $appResult = $LASTEXITCODE
}
finally {
    if ($null -ne $browserJob) { Remove-Job -Job $browserJob -Force -ErrorAction SilentlyContinue }
    Pop-Location
}
exit $appResult
