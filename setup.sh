#!/usr/bin/env bash
# MORPHE, once on a new macOS or Linux machine: the pipeline's Python environment and the app's
# packages. The rest (a local model, Kaggle) is done in the app, on its Setup page.
#
#   ./setup.sh          # from the repository's folder
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"

say() { printf '\n== %s\n' "$1"; }
fail() { printf '\n%s\n' "$1" >&2; exit 1; }

say "Checking Node and Python"
command -v node >/dev/null || fail "Node.js is missing. Install Node 20 or newer from https://nodejs.org, then run this again."
[ "$(node -v | sed 's/^v//; s/\..*//')" -ge 20 ] || fail "Node $(node -v) is too old; MORPHE needs 20 or newer."

python=""
for p in python3.12 python3.11 python3 python; do
  if command -v "$p" >/dev/null && "$p" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then python="$p"; break; fi
done
[ -n "$python" ] || fail "Python 3.11 or newer is missing. Install it (python.org, or your package manager), then run this again."
echo "Node $(node -v), $("$python" -V)"

say "The pipeline's Python environment (services/ingest/.venv)"
ingest="$root/services/ingest"
[ -x "$ingest/.venv/bin/python" ] || "$python" -m venv "$ingest/.venv"
"$ingest/.venv/bin/python" -m pip install --upgrade pip --quiet
"$ingest/.venv/bin/python" -m pip install -r "$ingest/requirements.txt"

say "The app's packages (apps/web)"
(cd "$root/apps/web" && npm install)

say "Ollama"
if command -v ollama >/dev/null; then
  echo "Ollama is installed. Choose and download a Qwen in the app's Setup page."
else
  echo "Ollama is not installed yet. Get it from https://ollama.com/download before opening Setup."
fi

say "Done"
echo "Start MORPHE:   cd apps/web && npm run app      (then open http://localhost:3140)"
echo "It opens on Setup: choose a Qwen to download and sign in to Kaggle."
