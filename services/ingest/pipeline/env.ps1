# Project environment: keeps the venv, package caches and model weights on D:.
# Dot-source it before running the pipeline:  . .\pipeline\env.ps1
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

# Marker/Surya weights are several GB and would otherwise land in C:\Users\...\.cache
$env:HF_HOME          = Join-Path $Root ".cache\huggingface"
$env:HF_HUB_CACHE     = Join-Path $env:HF_HOME "hub"
$env:TORCH_HOME       = Join-Path $Root ".cache\torch"
$env:UV_CACHE_DIR     = Join-Path $Root ".cache\uv"
$env:PIP_CACHE_DIR    = Join-Path $Root ".cache\pip"
$env:XDG_CACHE_HOME   = Join-Path $Root ".cache"
# Marker's own datalab/model cache
$env:MODEL_CACHE_DIR  = Join-Path $Root ".cache\models"

foreach ($p in @($env:HF_HOME, $env:TORCH_HOME, $env:UV_CACHE_DIR, $env:PIP_CACHE_DIR, $env:MODEL_CACHE_DIR)) {
    if (-not (Test-Path $p)) { New-Item -ItemType Directory -Force -Path $p | Out-Null }
}

& (Join-Path $Root ".venv\Scripts\Activate.ps1")
Write-Output "venv: $Root\.venv"
Write-Output "caches: $Root\.cache  (HF_HOME, TORCH_HOME, UV, PIP)"
