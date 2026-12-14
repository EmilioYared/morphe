# Book pipeline

Turns a book PDF into markdown, and a lecture playlist into text. Both run on
Kaggle's free GPUs and land their output on D:. For the second one, see
[Transcription](#transcription).

One call:

```python
import sys; sys.path.insert(0, r"D:\book pipeline")
from pipeline import convert_book

r = convert_book(r"D:\books\some book.pdf")
print(r["book_md"])         # D:\book pipeline\work\some-book\book.md
print(r["result"])          # {'pages': 797, 's_per_page': 2.2, ...}
```

or from a shell:

```bash
python pipeline/run.py "book/Some Book.pdf"
python pipeline/run.py "book/Some Book.pdf" --outline     # stage 1 only, no GPU spent
python pipeline/run.py "book/Some Book.pdf" --only 6,8
```

The call blocks until the conversion is finished and the markdown is on disk. It
raises `KaggleError` — carrying the kernel's own log tail — if anything fails.

The web app shells out to the CLI below; the HTTP service that once wrapped this is in git history.

## What happens

Conversion runs on Kaggle's free GPUs; nothing but the orchestration happens
locally.

```
local                          Kaggle (2x T4)
-----                          --------------
preflight: stage 1, to check
  the outline is findable
upload PDF + stage modules  ->  stage 1  outline    chapter titles -> exact page ranges
   as a private Dataset         stage 2  split      one PDF per chapter
                                stage 3  convert    MinerU 2.5-Pro on vLLM, sharded
                                                    across both GPUs
                                stage 4  assemble   stitch into book.md
download + unzip            <-  result zip + result.json
stage 5  refine
  frontmatter, notation,
  quality signals
```

Splitting the PDF **before** conversion is the point of the pipeline. Converting
the whole book and then looking for chapter boundaries in the text is fragile:
titles come back reformatted, hyphenated, or OCR'd slightly wrong, so the
boundary search is a fuzzy string match over hundreds of pages. Page numbers are
exact, so the split happens in PDF space and the converter only ever sees one
chapter at a time.

Splitting happens *on Kaggle* rather than locally so the upload is one 14 MB PDF
instead of ~40 MB of chapter PDFs, which matters on a flaky link.

## Output

```
work/<slug>/
  book.md                  the whole book, chapters as H1
  markdown/                one .md per chapter + extracted images
  outline.json             stage 1 result: titles -> page ranges
  chapter_manifest.json    stage 2 result
  figure_descriptions.json stage 5: the converter's generated figure readings
  quality_report.json      stage 5: per-chapter signals and flags
  math_report.json         per-chapter formula counts and issue types
  formulas.json            every formula, with its location and any issues
  markdown/
    <n>_<title>.md         one chapter, with YAML frontmatter
    <n>_<title>_images/    that chapter's extracted figures
    formula_boxes.json     where the converter found each formula
    convert_manifest.json  per-chapter status
  logs/                    per-shard MinerU logs from the run
  kernel.log               the kernel's own stdout
  kaggle/                  the raw download
```

## Stage 5: making the markdown safe to read from

Runs locally after every conversion (`--no-refine` to skip), or on its own:

```bash
python pipeline/refine.py work/<slug>/ --assemble
```

**It quarantines generated content.** MinerU writes model-authored readings of
every figure into `<details>` blocks: prose descriptions, mermaid flowcharts,
even numeric tables read off plots. In GEB there were 173 of them, and the one
checked against its figure was wrong -- it asserted a data path the figure did
not contain and its own caption contradicted. Nothing in the markdown marks them
as inference. They move to `figure_descriptions.json`, so nothing is lost and
nothing masquerades as the book.

**It unifies notation encoding.** The same operator arrives as `\land`,
`\wedge` and `∧` within one chapter. LaTeX form wins inside `$...$`, Unicode
outside -- a bare `\forall` in prose renders as literal text in most viewers.
Only encodings of one symbol are touched. ASCII lookalikes (`^` for and, `v`
for or) are counted and reported, never rewritten: in most books `^` really is
exponentiation, and rewriting it would be guesswork.

**It records what is doubtful.** Each chapter gets YAML frontmatter with its
identity, prev/next wikilinks and a `quality` block: text volume against the
book's own median, paragraphs ending without punctuation, OCR digit-in-word
substitutions, unbalanced math delimiters. These are signals, not proof. Their
purpose is to let whatever reads the markdown say "the source is unreliable
here" instead of silently inventing a repair -- which is what a language model
does with a truncated sentence.

```yaml
---
book: "godel-escher-bach-an-eternal-golden-brai"
chapter: 18
title: "Chapter VII: The Propositional Calculus"
source_pages: "189-206"
prev: "[[017_chromatic-fantasy-and-feud]]"
next: "[[019_crab-canon]]"
quality:
  flags: ["ascii-operator-substitutes"]
  chars_per_page: 2350
  book_median_chars_per_page: 2375
  ...
---
```

## Maths: validation and a benchmark

Two tools, both local, both book-agnostic.

**`pipeline/mathcheck.py`** validates every formula *structurally* — balanced
braces, parens and brackets, `\left`/`\right` pairing, `\begin`/`\end` matching,
formulas that stop on a binary operator, characters outside the mathematical
repertoire. It asks whether a formula is well formed, never whether it is true,
which is what makes it work on any subject. Nothing is rewritten; failures are
recorded with their location.

It runs as part of stage 5. On GEB: **498 formulas, 7 flagged (1.4%)** — a `(`
closed with a `}`, a `{` closed with a `)`, a display formula truncated
mid-expression, and `¥` where `∀` belonged.

Precision matters more than recall here. The first version flagged 39 formulas,
34 of them because `>` closes GEB's angle-bracket notation and the rule read it
as a dangling comparison. A check that is 87% false positives gets ignored, so
`<` and `>` came out of the rule.

**`evaluation/benchmark.py`** builds a ground-truth set, because without one every
quality change is unfalsifiable — raise the render DPI or switch engines and
*some* formulas change, but you cannot tell improvement from reshuffling.

```bash
python evaluation/benchmark.py sample work/<book>/ --n 80
#  ... fill in the "truth" fields in benchmark/<book>/truth.json ...
python evaluation/benchmark.py score work/<book>/
```

`sample` picks formulas — every structurally flagged one up to a cap, plus a
random draw from the rest — finds the printed page each came from by fuzzy-
matching the prose *before* it against the PDF text layer, and crops that band
out of the page for review. Prose is the anchor because prose survives
conversion better than notation does.

Reading order is enforced: a formula cannot sit on an earlier page than the one
before it. That constraint plus scoring summed match runs rather than the
longest single run took median location confidence from 0.53 to 0.84 and
out-of-order placements from 6% to zero on GEB.

`score` reports exact match, content match (ignoring `\mathrm`, `\left`,
spacing), and — the useful one — accuracy split by whether the formula was
structurally flagged. If flagged formulas are no less accurate than unflagged
ones, the flags are noise and belong in the bin.

## What was tried and rejected

Three ways of getting a second opinion on formulas were built, measured against
the 54 hand-transcribed formulas of MacKay ch.27, and dropped. The code is in
`experiments/`; the numbers are why it is not in `pipeline/`.

| approach | content match | s/page | why it was dropped |
|---|---|---|---|
| **MinerU 2.5-Pro `vlm-engine`** (kept) | **90.2%** | **1.92** | -- |
| Baidu Unlimited-OCR, page by page | 92.7% | 40.2 | 20x slower for one formula in forty-one |
| Baidu Unlimited-OCR, single-shot multi-page | 85.4% | 37.2 | its headline feature scored *worse* than page-by-page |
| MinerU `pipeline` backend (UniMERNet) | 82.9% | 8.33 | worse and 4x slower; lost on *layout*, merging two equations into one region |
| pix2text-mfr as a cross-check | -- | ~2 s/formula | dropped characters, degenerated into repeated tokens |

Two things were learned that outlast the verdict.

**Speed could not be recovered.** Unlimited-OCR needs bfloat16, and its own
`trust_remote_code` mixes a float32 tensor into the stream, so float16 fails
with `masked_scatter_: expected self and source to have same dtypes`. The T4 has
fp16 tensor cores and no bf16 hardware, so it emulates -- the fast path is
unreachable. Turning `crop_mode` off saves 8% and costs half the accuracy
(92.7% -> 48.8%), so the tiling is load-bearing.

**Agreement was never the right measure.** Two models agreed on ~51% of GEB's
formulas and ~70% of MacKay's, but refining the *comparison* moved that number
by tens of points with neither model changing -- f vs \mathbf, \dots vs
"...", an equation number, `x'` vs `x^{\prime}`. Consensus told us which
formulas differed, never which was right. Only the hand-transcribed truth set
answered that.

### Reading a lecture's slides

Built, measured, and shelved on cost rather than on quality. It worked:

```
video -> 1 fps thumbnails -> difference hash -> change points
      -> full-res frames only there -> a PDF, one slide per page
      -> MinerU (a slide is a document) -> markdown per timestamp
```

On CS329A part 1: 4182 thumbnails -> 264 change points -> **52 distinct
slides**, one per 80 s. The not-a-slide filter was clean: 177 frames of the
camera on the room produced a median of **0 characters**. The two channels
genuinely corrected each other -- the slides give "Prof. Aakanksha Chowdhery"
and "Prof. Azalia Mirhoseini" where the audio model heard "Akansha" and "Azalia
Mirhosani", and *"there are three graphs here"* stops being a dangling pronoun
once its slide sits above it.

It was dropped on the bill: **79.5 min of GPU for one 70-minute lecture**, of
which 57 min was `pip install mineru==3.4.5` alone. Nine videos in one kernel
would be ~3.7 h, or ~2.1 h if identical frames were deduplicated *before*
conversion rather than after. Against 35 min for the transcripts of the whole
playlist, the slides do not earn it: the lecturer says what is on the slide.

`experiments/slides_notebook.py`, `run_slides.py` and `keyframes.py` still run
(`python experiments/run_slides.py --video X --transcripts Y`), and
`transcribe/merge.py` folds a `slides.json` back in if one ever exists.
Whiteboard capture was never tested -- the lecture was slide-based, so nothing
here says how handwriting would fare, and MinerU is trained on print.

## Why MinerU

Measured on Kaggle T4 x2, chapter VII of GEB (18 pages, heavy notation), same
input for every engine:

| engine | s/page | 800-pp extrapolation | formation rules | notation consistency |
|---|---|---|---|---|
| **MinerU 2.5-Pro + vLLM** | **15.37** | **1.7 h** | all four | 44-79% |
| Marker 2.0 (llama.cpp) | 14.68 | 1.6 h + 15 min build | all four | 84-100% |
| MinerU (transformers) | 41.73 | 4.6 h | all four | 48-79% |
| PaddleOCR-VL | crashed | — | — | — |

The extrapolation column is kept only to rank the engines against each other —
it is four times too slow as a book estimate, for the reason below.

Marker matches MinerU on accuracy and beats it on notation consistency, but it
needs a self-compiled `llama-server`: no prebuilt Linux CUDA build exists
upstream, so every session spends ~15 minutes building llama.cpp against a
driver stub that has to be linked by hand. Amortised over 30 books that is more
quota than MinerU uses, and it is a standing maintenance risk. MinerU installs
with one `pip` command.

Those per-page figures come from chapter VII — 18 pages of dense logic notation,
one GPU — which is the hardest page in the book and nothing like the average.
**Measured on the whole of GEB** (797 pages, 2026-09-05): 4.5 s/page per shard,
so **~35 minutes for an 800-page book** across two T4s, of which ~5.5 min is
fixed setup. Ordinary prose runs far faster than notation-heavy pages.

At ~0.6 h per book, 30 books is ~18 h/month against Kaggle's ~130 h/month. An
hour of T4 x2 costs one hour of quota, so the second GPU is free — which is why
stage 3 shards chapters across both, balanced by page count.

**Known gap:** no engine on any public benchmark exceeds ~67% formula accuracy.
MinerU's weakest measured axis was notation *consistency* — the same operator
arriving as `\land`, `\wedge`, `∧` and `^` in one chapter. Stage 5 now closes
the encoding half of that (GEB: zero split encodings remain within any one
context). The ASCII half is not closable mechanically — `^` for `∧` needs
subject knowledge to distinguish from exponentiation, so it is flagged instead.
Genuine transcription errors remain: on a spot check of GEB's hardest pages,
`∀` came through as `¥` in one axiom of five and one formula lost a paren pair.

The bake-off that produced this table is in git history (`services/ingest/archive/`, removed 2026-12-03).

## Stage 1: how chapter ranges are found

Two paths, in order of preference:

1. **Embedded outline / bookmarks.** Destinations are exact PDF page indices.
2. **Printed table of contents** (scans, DjVu conversions, most Z-Library
   files), parsed and then mapped through a folio map that reconciles printed
   page numbers with PDF page indices, since front matter almost never lines up.

Each chapter start is verified against the headings actually on that page, and a
confidence score is recorded. `--outline` prints the result without spending any
GPU quota, which is worth doing once for a book whose contents page looks
unusual.

## Transcription

A second pipeline on the same Kaggle plumbing: a playlist or video URL in, one
`.txt` per video out.

```bash
python transcribe/run.py "https://www.youtube.com/playlist?list=..." --out "D:\lectures"
python transcribe/run.py "https://www.youtube.com/watch?v=..."       --out "D:\lectures"
python transcribe/run.py <url> --limit 1        # one video, to size a long run
python transcribe/run.py <url> --fetch-only     # download the audio, spend no GPU
```

**Audio is fetched here, not on the kernel.** Fetching it there would have saved
the upload entirely, so it was tried first and measured: YouTube served two
requests from a Kaggle node and then refused three in a row with *"Sign in to
confirm you're not a bot"* — the datacenter-IP block. The probe reports it as a
count rather than a yes/no, because the first two successes are exactly what
made it look usable. Audio therefore downloads locally (~62 kbps, about 33 MB
per hour of lecture) and ships as a private Dataset; the kernel resamples it to
16 kHz mono and transcribes. Downloads resume and skip what is already present,
so a dropped connection costs one file, not the playlist.

**Long audio is cut into windows, and the cuts land in silence.** This is the
one non-obvious part. Canary-Qwen is trained on utterances of a few tens of
seconds, and it does not fail loudly past that — handed 120 s of speech it
transcribed about 44 s and stopped, emitting fluent, correct English that simply
omitted two thirds of the audio. `segment.py` therefore cuts at ~28 s, and cuts
where ffmpeg's `silencedetect` finds a pause: a blind cut eventually falls
mid-word, and both halves come back as plausible wrong words. Where speech runs
unbroken past the ceiling, the window is cut hard and the count is reported.

**What the kernel needs, and why each line is there.** NeMo is *not* in the
Kaggle image — it installs in ~12 s because the image already carries nearly all
its dependencies, which is what once made it look preinstalled and cost a run to
disprove. `torchao` must be forced to ≥0.16 or peft refuses to build Canary's
LoRA adapter, and with `--no-deps`, since a plain `-U` pulls a new torch over
the image's CUDA build mid-kernel. On a T4 (cc 7.5) the model runs in **fp16**:
`torch.cuda.is_bf16_supported()` returns `True` there on silicon that has none
and emulates it in software.

Measured on a T4: loads in **1.2 min**, **5.8 GB** peak of 16 GB, word-perfect
on a known public-domain sample.

On a real 70-minute lecture (Stanford CS329A part 1), at 28 s windows and 8
windows per call: **RTFx 24.8** — 2.8 min of GPU per hour of audio, so a 10.7 h
playlist costs well under an hour of the weekly quota. 147 windows, 100% of the
audio inside a window, no window empty, and **11,144 words at 160 wpm**, which
is ordinary lecture pace and therefore evidence that nothing was silently
dropped. 24 of the 147 windows had to be cut in speech rather than silence; the
first of them split *"...the trends for | language models"* and both halves came
back correct. No window restated the one before it.

The word rate is the check worth keeping. A transcript that is quietly missing a
third of its audio still reads perfectly, so length against speaking rate is the
cheapest thing that catches it.

## Layout

Four packages, and the split is the architecture: `pipeline` converts a book,
`transcribe` converts a lecture, `evaluation` measures a conversion,
`experiments` holds what was tried and rejected. The dependency only ever runs
evaluation -> pipeline, never back, so nothing in the converter can break
because a measurement changed. `transcribe` depends on `pipeline` for its Kaggle
plumbing and for nothing else.

```
pipeline/               the converter
  run.py                CLI
  kaggle_api.py         upload, push, poll, download, close-check
  kaggle_notebook.py    builds the kernel notebook
  kaggle_convert.ipynb  generated; readable and runnable on its own
  outline.py            stage 1  chapter titles -> exact page ranges
  pagesplit.py          stage 2  cut the PDF into batches, on Kaggle
  mineru_import.py      stage 3  folds MinerU's output into the flat layout
  assemble.py           stage 4  stitch into book.md
  refine.py             stage 5  frontmatter, notation, quality signals
  mathcheck.py          structural validation of every formula
  env.ps1 / env.sh      keep venv and caches on D:

transcribe/             audio -> text, on the same Kaggle plumbing
  fetch.py              local yt-dlp: resolve a URL, download audio, resume
  run.py                CLI: a playlist or video URL -> one .txt per video
  notebook.py           builds the kernel notebook
  segment.py            silence-aware windowing of long audio
  merge.py              transcript (+ slides, if any) -> one .md per lecture
  probe_notebook.py     the capability probe this design was settled by
  run_probe.py          pushes the probe

evaluation/             measuring a conversion; changes no book
  benchmark.py          build a ground-truth set: sample, then score
  score_truth.py        score any converter against that set

experiments/            tried, measured, rejected -- see "What was tried"
  specialist.py         formula consensus between two models
  formula_read.py       runs a formula recogniser over crops
  unlimited_ocr_notebook.py / run_unlimited_ocr.py   the Baidu comparison
  slides_notebook.py / run_slides.py / keyframes.py  lecture slides -> text

tests/                  334 checks, no network, no GPU
  fixtures/mineru-vlm-chapter/   a real MinerU layout tree, for the schema tests
benchmark/<book>/       truth.json and the crops it was transcribed from
work/<slug>/            converted books
```

The four stage modules -- `outline`, `split`, `mineru_import`, `assemble` --
depend on nothing but the standard library and PyMuPDF. That is what lets them
be copied flat into the Kaggle Dataset and imported there as bare modules, and
it is why the same code runs locally and in the kernel rather than existing
twice.

## Operational rules baked in

- **Output always lands on D:**, under `work/<slug>/` — never only on Kaggle.
- **The session is never left running.** This Kaggle client (2.2.4) has no
  cancel command, so every push carries `--timeout`, sized from the page count;
  that server-side cap is the only programmatic guard against a hung run eating
  the weekly quota. `convert_book` waits for a terminal status before returning.
- **MinerU is pinned to 3.4.5, and the pin is load-bearing.** Version 4.0.0
  (2026-09-16) rewrote `mineru` into a client for a hosted service -- `mineru
  parse [OPTIONS] PATH`, a `--tier` whose default is "server decides", and `-f`
  meaning output *format* rather than *formula*. The local converter this repo
  is built on is not behind that command, and every number here was measured on
  3.x. An unpinned `-U` swapped the tool between one run and the next. Both
  notebooks now assert the CLI has no subcommand and stop if the pin slips,
  rather than producing output from an unmeasured tool.
- **Nothing large is written to `/kaggle/working`.** That directory *is* the
  kernel's output: an earlier run built a multi-GB model cache there and Kaggle
  saved nothing at all. Caches and intermediates go to `/tmp`; only the result
  zip and `result.json` are written to the output directory.

## Setup

```powershell
. .\pipeline\env.ps1          # venv + caches on D:
kaggle auth login             # OAuth; no token needs pasting anywhere

```
