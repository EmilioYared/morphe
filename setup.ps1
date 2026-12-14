# MORPHE, once on a new Windows machine: the pipeline's Python environment and the app's packages.
# The rest (a local model, Kaggle) is done in the app, on its Setup page.
#
#   ./setup.ps1          # from the repository's folder, in PowerShell
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

function Say($text) { Write-Host "`n== $text" -ForegroundColor Yellow }
function Fail($text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }

Say "Checking Node and Python"
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail "Node.js is missing. Install Node 20 or newer from https://nodejs.org, then run this again." }
$nodeMajor = [int]((node -v).TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 20) { Fail "Node $(node -v) is too old; MORPHE needs 20 or newer." }

# The py launcher first: on Windows `python` is often the Store's stub, which installs nothing.
$python = $null; $pyArgs = @(); $ver = $null
foreach ($try in @(@{ exe = "py"; args = @("-3.11") }, @{ exe = "py"; args = @("-3.12") }, @{ exe = "py"; args = @("-3") }, @{ exe = "python"; args = @() })) {
  if (-not (Get-Command $try.exe -ErrorAction SilentlyContinue)) { continue }
  $v = & $try.exe @($try.args) -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
  if ($LASTEXITCODE -eq 0 -and $v -and [version]$v -ge [version]"3.11") { $python = $try.exe; $pyArgs = $try.args; $ver = $v; break }
}
if (-not $python) { Fail "Python 3.11 or newer is missing. Install it from https://www.python.org/downloads/ (tick 'Add to PATH'), then run this again." }
Write-Host "Node $(node -v), Python $ver"

Say "The pipeline's Python environment (services/ingest/.venv)"
$ingest = Join-Path $root "services/ingest"
$venvPy = Join-Path $ingest ".venv/Scripts/python.exe"
if (-not (Test-Path $venvPy)) {
  & $python @pyArgs -m venv (Join-Path $ingest ".venv")
}
& $venvPy -m pip install --upgrade pip --quiet
& $venvPy -m pip install -r (Join-Path $ingest "requirements.txt")
if ($LASTEXITCODE -ne 0) { Fail "Installing the pipeline's packages failed; the lines above say which." }

Say "The app's packages (apps/web)"
Push-Location (Join-Path $root "apps/web")
try {
  npm install
  if ($LASTEXITCODE -ne 0) { Fail "npm install failed; the lines above say why." }
} finally { Pop-Location }

Say "Ollama"
if (Get-Command ollama -ErrorAction SilentlyContinue) {
  Write-Host "Ollama is installed. Choose and download a Qwen in the app's Setup page."
} else {
  Write-Host "Ollama is not installed yet. Get it from https://ollama.com/download before opening Setup."
}

Say "Done"
Write-Host "Start MORPHE:   cd apps/web; npm run app      (then open http://localhost:3140)"
Write-Host "It opens on Setup: choose a Qwen to download and sign in to Kaggle."
