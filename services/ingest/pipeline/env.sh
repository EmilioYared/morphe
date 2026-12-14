# Project environment: keeps the venv, package caches and model weights on D:.
# Source it before running the pipeline:  source pipeline/env.sh
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Marker/Surya weights are several GB and would otherwise land in C:\Users\...\.cache
export HF_HOME="$ROOT/.cache/huggingface"
export HF_HUB_CACHE="$HF_HOME/hub"
export TORCH_HOME="$ROOT/.cache/torch"
export UV_CACHE_DIR="$ROOT/.cache/uv"
export PIP_CACHE_DIR="$ROOT/.cache/pip"
export XDG_CACHE_HOME="$ROOT/.cache"
export MODEL_CACHE_DIR="$ROOT/.cache/models"

mkdir -p "$HF_HOME" "$TORCH_HOME" "$UV_CACHE_DIR" "$PIP_CACHE_DIR" "$MODEL_CACHE_DIR"

export VIRTUAL_ENV="$ROOT/.venv"
export PATH="$VIRTUAL_ENV/Scripts:$VIRTUAL_ENV/bin:$PATH"
echo "venv: $VIRTUAL_ENV"
echo "caches: $ROOT/.cache (HF_HOME, TORCH_HOME, UV, PIP)"
