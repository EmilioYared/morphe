# Where things live

The system is files in folders, and every stage reads and writes files you can open.

| Path | What it holds |
|---|---|
| `apps/web/` | the app: everything the browser touches |
| `services/ingest/pipeline/` | the pipeline: a script a stage, the workflows, the Sandbox's tasks, blocks and flows |
| `services/ingest/transcribe/` | audio and video intake |
| `services/formal/` | the Lean library on Mathlib; each kept node's Lean under `Formal/Taught/` |
| `services/agda/` | Cubical Agda, for what needs homotopy type theory |
| `packages/tutor/config/` | the control panel: knobs, the ladder of hints, the teaching model, `Models.md`, the tutor's prompts |
| `packages/tutor/state/<source>/` | per source: segments, plans of ideas, stories, sittings, chats; and `cards.json` |
| `knowledge/taught/<source>/<unit>.json` | what each sitting taught, kept as nodes |
| `knowledge/graph/` | the knowledge graph (`graph.json`), its index (`graph.db`), your decisions |
| `discoveries/` | correspondence runs, each its input and its record |
| `library/` | source material: PDFs and the text made from them. Never written over by anything else |
| `today/` | the day's list, a file a day |
| `services/ingest/sandbox/` | the Sandbox's frozen sets and runs, and the flow benchmark's sets |

**Branches.** The app is the `frontend-notebook` branch (worktree KW-notebook). The pipeline and the
tutor's config are made on the `backend` branch first and copied into the app's checkout, never
merged. The main checkout holds the data.

**Source material is safe.** `library/` is the one thing that must survive everything else: a book
can be converted again and its folder written over without losing work, because what you learned
lives elsewhere.

## Checking that it works

```bash
cd apps/web && npm test && npx tsc --noEmit      # the app
python packages/tutor/config/validate.py           # the config: every key read by some stage
cd services/ingest && .venv/Scripts/python.exe tests/test_<part>.py   # each part of the pipeline
cd services/formal && lake build                   # the Lean
```

The repository's `CLAUDE.md` lists every test and the conventions the code follows.
