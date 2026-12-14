# Getting started

## Running it

MORPHE is a Next.js web app with a Python pipeline behind it. Everything runs on this machine on a
local model; only converting PDFs and recordings reaches out, to Kaggle's free GPUs.

Install Node 20+, Python 3.11+ and [Ollama](https://ollama.com/download), then run `./setup.ps1`
(Windows) or `./setup.sh` (macOS, Linux) once, from the repository's folder. Start the app from
`apps/web`, never from anywhere else: it finds its data two folders up.

```bash
cd apps/web
npm run app     # the production build on http://localhost:3140
npm run dev     # the development server on http://localhost:3141, compiled as you go
```

The first time, it opens on **Setup**: choose a size of Qwen 3.5 to download, and sign in to Kaggle
in the browser. Claude Code is optional; without it, the stages written for Claude run on Qwen.
Setup stays reachable from Settings.

`KE_ROOT` points the app at another checkout's data, `KE_LIBRARY` and `KE_TODAY` at other folders.

## The screen

The room is the app you study in. Along the left are its areas, like a binder's tabs:

- **Sources**: everything you are learning from, with today's list and the cards due beside them.
- **Today**: the day's list of things to get done.
- **Cards**: what you were taught, brought back before you forget it.
- **Diagrams**: what you kept, as mathematics, as a graph, and in 3D; and a box to ask what you
  were taught.
- **Roadmap**: where all of this is going.
- **Discover**: what else a structure is, decided by Lean.

At the foot of the left rail: **ctrl k find**, **Settings**, **Hide** (folds the areas away for
more room), **Machine** (opens the machine around the room), **Light** or **Night** (the paper or
the dark sheet), and **Inspect** (point at anything to see what made it).

**Talk to Morphe** is always at the corner: on a lesson it is the lesson assistant, answering
questions about that lesson; everywhere else it is the Librarian, answering about your shelf and
how the system works.

## Your first source

1. Open **Sources** and press **Add a source**. A source can be a book or paper (a PDF), several
   PDFs in order (a course), a YouTube playlist, a code repository, or a document (a Markdown or
   text file, taken as it is).
2. The source opens as a room of its own, its stages along the top as channels. Run them in order;
   each says what it costs before you press it. For a book: Convert (the PDF becomes text, on
   Kaggle), Clean (furniture the pages repeat is hidden), Partition (units of a sitting's length),
   Ideas (each unit cut into segments, or planned into its ideas), Story (the unit told first, as
   a narrated animation), Tutor (the sittings), Diagram (what you kept), Correspondences.
3. Open the **Tutor** channel on a unit and start a sitting.
4. At the end of a sitting, press **Keep what was taught**: each piece of mathematics the tutor
   taught becomes a node, stated, given its form and checked. It appears in Diagrams and as a card.

## Keys

Everything a click does has a key.

| Key | Does |
|---|---|
| `Ctrl+K` or `/` | the finder: a place, this source's channels, or an action, found by a few letters |
| `f` | straight into the find box for sources |
| `g` then a letter | go to a place |
| `?` | every key |
| `1` to `9` | the numbered channels along the top; on a source, its own stages (Shift with a digit for the top channels) |
| `Esc` | closes the topmost thing, one press at a time |
| `[` | hide or show the areas |
| `` ` `` | open or close the machine |
| `Alt+I` | Inspect |
| `Alt+1` to `Alt+5` | the machine's groups: the room, Changes, Measure, System, Files |
