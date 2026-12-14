# Sandbox sets

A set freezes pieces of your own converted sources, each with its own copy of the text and an answer
key, so a workflow can be measured against it. None are shipped here: the pieces are text from books,
which stays with whoever owns a copy.

Freeze one from a source you have converted and partitioned:

```bash
cd services/ingest
.venv/Scripts/python.exe pipeline/sandbox.py freeze my-set --task segment "<library>/<book folder>/<unit>"
.venv/Scripts/python.exe pipeline/sandbox.py run my-set --model local
```

`pipeline/sandbox.py list` shows the tasks (`segment`, `partition`, `tutor`, `form`, `unit`...).
A set is a JSON file in this folder; it is git-ignored, so it stays on your machine.
