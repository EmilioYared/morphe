# MORPHE

A learning system that runs on your own machine. Give it a book, a playlist, a code repository, or
a hybrid: Markdown files, PDFs and folders of them, in whatever order you give. It converts the
source to text and cuts it into units. Then it teaches each unit as a classroom: narrated slides,
with quizzes between the ideas, checked to cover every sentence of the unit. What you learn is kept as notes, cards and, for mathematics,
statements checked in Lean or Agda.

Everything runs on a local model (Qwen 3.5 through Ollama). **No API key is needed anywhere.**
Kaggle's free GPUs convert PDFs and recordings. Claude Code is optional.

How the backend works (pre-processing, measurement, Lean, self-improvement): [docs/BACKEND.md](docs/BACKEND.md).
How to use the app: [docs/manual](docs/manual/01-what-morphe-is.md).

## Install

You need:

| | Why | Get it |
|---|---|---|
| **Node 20+** | the app | [nodejs.org](https://nodejs.org) |
| **Python 3.11+** | the pipeline | [python.org](https://www.python.org/downloads/) (on Windows, tick *Add to PATH*) |
| **Ollama** | runs Qwen on your machine | [ollama.com/download](https://ollama.com/download) |
| **A Kaggle account** | converts PDFs and recordings on a free GPU | [kaggle.com](https://www.kaggle.com), with your phone verified in Settings |

Then, from this folder:

```powershell
./setup.ps1          # Windows, in PowerShell
```
```bash
./setup.sh           # macOS or Linux
```

The script makes the pipeline's Python environment (`services/ingest/.venv`) and installs the
app's packages. Run it once; run it again after pulling changes that touch `requirements.txt` or
`package.json`.

## Start

```bash
cd apps/web
npm run app          # builds, then serves on http://localhost:3140
```

Always start the app from `apps/web`: it finds its data two folders up. `npm run dev` serves a
development build on 3141 instead.

## First run: Setup

A new machine opens on **Setup** (`/setup`, also linked from Settings). It has two steps, and both
take one press:

1. **Download a model.** Choose a size of Qwen 3.5 for your machine. Each row shows its download
   size and the hardware it suits:

   | Size | Download | Suits |
   |---|---|---|
   | 0.8B | 1.0 GB | any machine, CPU only |
   | 2B | 2.7 GB | 4 GB of RAM or a small GPU |
   | **4B** (recommended) | 3.3 GB | a 4 GB GPU; what MORPHE is tuned on |
   | 9B | 6.6 GB | an 8 GB GPU, or RAM, more slowly |
   | 27B | 17 GB | a 24 GB GPU |
   | 35B-A3B | 22 GB | 24 GB of GPU or 32 GB of RAM |

   Ollama downloads it while the page shows progress. The first model you download is the one
   used. You can switch later, or download another size.
2. **Connect Kaggle.** Press *Sign in to Kaggle* and approve access on the page that opens.
   Nothing is copied or pasted; the session is kept in `~/.kaggle`. Setup then shows your account
   and the GPU hours left this week (about 30).

A third ticket shows whether **Claude Code** is installed. Some stages were written for Claude
Sonnet: the classroom, animated stories and the Sandbox's judges. If Claude Code is installed and
signed in, those stages use your subscription. If not, they run on your Qwen instead, which is
slower and plainer but means nothing stops. You can turn that off.

Your choices are kept in `morphe.local.json`, which is git-ignored.

## Two frontends

The same app can be drawn in either of two ways. Switch in **Settings > Frontend**, and the choice
is remembered by your browser:

- **Stationery**, the default: a sheet on a desk, binder tabs down the left, black ink on paper,
  in light or dark.
- **Philos**: the whole window, dark, with thin white lines and yellow capitals. You move around
  from a console at the foot of the window (`Ctrl K`). In Philos a source opens on an overview of
  its four stages: Convert, Prepare, Tutor and Notes. Type `stationery` in the console to switch
  back.

Your sources, sittings and settings are the same in both.

## What you need for what

| To | You need |
|---|---|
| add a hybrid of Markdown only, a website or a code repository, and be taught it | Qwen |
| add a book, or a hybrid with PDFs in it | Qwen and Kaggle |
| add a YouTube playlist | Qwen (captions), or Kaggle (transcription when there are none) |
| check what was taught in Lean | Lean 4 via [elan](https://github.com/leanprover/elan), then `lake build` in `services/formal` (see its README); `KE_ELAN_HOME` if elan is not on PATH |
| check it in Cubical Agda | Agda 2.8 with the cubical library; `KE_AGDA`, `KE_AGDA_DIR` |
| animated stories (Manim) | Claude Code, Manim and LaTeX; `KE_TEX_BIN` for TinyTeX |
| change MORPHE from inside it (the machine's agent) | Claude Code |
| hear a classroom in a natural voice (the player's **Make the natural voice** button) | Kokoro's two files, [`kokoro-v1.0.fp16.onnx`](https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.fp16.onnx) (163 MB) and [`voices-v1.0.bin`](https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin) (28 MB), in `services/ingest/.cache/kokoro/` (or `KE_KOKORO_DIR`) |

## Where your things live

All of these are git-ignored and stay on your machine:

- `library/`: what you add (books, PDFs, converted text). `KE_LIBRARY` puts it elsewhere.
- `packages/tutor/state/`: each source's units, sittings and chats.
- `knowledge/`: notes and what was kept from sittings.
- `today/`: the daily list. `KE_TODAY` puts it elsewhere.

## Settings in the environment

None are required. When set, the environment wins over Setup's choices.

| Variable | Does |
|---|---|
| `OLLAMA_HOST` | where Ollama answers (default `http://127.0.0.1:11434`) |
| `KE_LOCAL_MODEL` | the Ollama tag `local` means |
| `KE_LOCAL_GPU_LAYERS` | layers put on the GPU (default all; lower it if the GPU is short) |
| `KE_LOCAL_CTX` | the most context the local model is given (default 32768) |
| `KE_ROOT` | run the app on another checkout's data |

## Tests

```bash
cd apps/web && npm test && npx tsc --noEmit
cd services/ingest && .venv/Scripts/python.exe tests/test_local_llm.py   # .venv/bin/python on macOS/Linux
```

Each file in `services/ingest/tests/` runs on its own. None of them calls a model.

## Layout

| Path | What |
|---|---|
| `apps/web/` | the Next.js app |
| `services/ingest/pipeline/` | the Python pipeline the app runs: conversion, cleaning, partition, the classroom, keeping |
| `services/ingest/sandbox/` | measures each model-driven step against sets you freeze from your own sources (none are shipped: they hold book text) |
| `services/formal/`, `services/agda/` | the Lean and Agda libraries of what was taught |
| `packages/tutor/config/` | the tutor's settings, its ladder and teaching model |
| `.agent/` | the harness of the agent that changes MORPHE from inside it |

The classroom's shape (slides narrated as their parts appear, quizzes between ideas) follows
THU-MAIC's [OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) (MIT). Its writing and its coverage
check are MORPHE's own.

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE.md). You may use MORPHE, change it and share it, with your
changes, for free, for any noncommercial purpose: personal study, research, teaching, hobby
projects, and use by charities, schools and public bodies. You may not sell it or use it to make
money. For a commercial licence, ask the author.
