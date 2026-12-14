# From a source to a lesson

A source goes through a pipeline: a row of stages, each reading what the one before it wrote. Every
stage is a script in `services/ingest/pipeline/` that can also be run by hand, and every stage's
output is a file you can open. The pipeline differs by kind of source at the start and is the same
from Partition on.

## Getting the text

**A book (a PDF).** A PDF is pictures of pages. *Bound* finds where each chapter starts
from the PDF's outline or its printed table of contents (seconds, free: run it first, it is the
stage that fails). *Split* cuts the PDF into batches of pages. *Convert* turns the pages into text on
Kaggle's free GPU with MinerU (hours for a book; it cannot be stopped once started). *Assemble*
stitches the batches into one `book.md` with a page index, so every line knows its page. The reader
shows the scan beside the text, page for page.

**A hybrid.** Anything in any order: Markdown files, PDFs, and folders of both. Add them one after
another (typed paths, chosen files, a chosen folder, or files dropped); a folder stands for its own
Markdown and PDFs, by name, numbers read as numbers. Every file is a chapter, and the list is the
order: drag an entry or move it with its arrows, and rename it. Markdown is read at once, every
picture it shows copied beside its chapter (one that is not on this machine becomes a note saying
so). PDFs are converted on Kaggle in one job, as a book's pages are. Then everything is stitched,
in your order, into one `book.md`. A hybrid of Markdown alone needs no Kaggle and is ready as soon
as it is made. It replaced the paper, the course of several PDFs and the document.

**A playlist.** Each video's audio is transcribed on Kaggle (with the slides, when there are any),
and the transcripts are stitched into one text, a lecture a chapter.

**A code repository.** It is never converted. *Graph* reads which file and function uses which
(Python through its parser, JavaScript and TypeScript through patterns), and *Plan* has a model
choose where to start and the units in order, every file placed or skipped with a reason. The plan
writes a `book.md` and a partition so every later stage works unchanged.

**A document** (made before hybrid). Markdown or plain text, given as it is: notes, or this
manual. Nothing to convert; its headings are its chapters, and its room opens at Partition. In the
machine's How it works, **Put it on the shelf** gives the system this manual as a document, so the
system can teach itself; offered again after the manual changes, it refreshes the document.

## Clean

What a PDF repeats on its pages, running heads, footers, page numbers, is hidden before Partition,
never deleted: `book.md` stays as it was, and a clean view beside it hides the furniture. Partition
cuts the clean view, and every stage that slices a unit reads that same text, so they agree on what
line 120 is.

## Partition

The text is cut into **units**, each about a sitting's worth. A heading is a cut point, not a unit:
a short chapter stays one unit whatever its headings, and a long one is cut where its headings fall
past the size limit. Front and back matter are marked and not taught. When a book's top level is its
parts, a model can be asked which headings begin a chapter of their own; code still makes every cut
and refuses headings like "Exercises" as chapters.

## Ideas: segments and the plan of ideas

A unit is cut into **segments**: contiguous slices at the points where its explanation stops. A
model is asked only where an explanation ends, by sentence number, and the segments rejoin to the
unit's exact text, so nothing is dropped, moved or rewritten. Figures, captions and exercises stay
where the book placed them.

A unit can also be **planned into its ideas**: a model lists the ideas the unit teaches, each the
sentences that teach it and the ideas it needs; code checks the plan, repairs it twice at most,
settles every sentence into an idea or as furniture, and groups the ideas into sittings. You can read
the plan before you sit. A sitting read straight through is taught by this plan.

## Story

Before the tutor, a unit can be told as a story: beats animated in Manim, narrated by a local voice
(Kokoro), each frame checked for layout. It gives the whole picture first, so the tutor can go into
the parts. A story runs on Sonnet, about five minutes and two dollars a unit.

## The tutor

A **sitting** teaches a unit. The tutor opens crux first: it finds the one idea the unit turns on and
starts there, then builds each later turn on it. You answer, ask, or press Next. The tutor's
settings, the knobs (pace, tone, how it questions you, whether it asks at all), live in Control
Panel and in `packages/tutor/config/`; a sitting read straight through asks nothing and teaches the
unit's plan of ideas, idea by idea.

Each turn carries what could be checked about it mechanically, the sitting's own audit, and what
could not. A turn on the local model streams as it is written. The next turn is made ahead while you
read, so Next does not wait.

**Ending a unit.** When the tutor says the unit is done, the desk offers **✓ End the unit** (and
**End the unit here** is always under the reply box). Ended, the sitting takes no more replies: the
box is replaced by a green tick and the date, the unit is ticked in the unit list, and **Keep what
was taught** stays below. **Reopen** takes the mark away; the transcript is never touched. Whether a
unit is finished is the tutor's judgement and yours to accept, so ending is always your press.

Beside a lesson, **Talk to Morphe** is the lesson assistant: it answers from what it looks up, in
Wikipedia for ideas or the official Python documentation for how Python behaves, quotes what it
found, and answers nothing from its own memory. Its chats are kept per source, and the tutor never
sees them.

## Keeping what was taught

At the end of a sitting, **Keep what was taught** reads the tutor's turns and the unit and keeps each
piece of mathematics taught as a node: the tutor's own words beside the book's sentence they explain,
both located in the text. Each node is then:

1. stated **as mathematics**, in notation and plain English, each symbol said;
2. given its **form in homotopy type theory, in the shape it was taught**: a context, types each with
   a level (proposition, set, higher), the maps taught, laws written as types each pointing at its
   sentence, and the shape as structure (composites, squares, recursions), checked by code;
3. **checked**: in Lean with Mathlib when every type is a set or a proposition, otherwise in Cubical
   Agda; each law marked proved, true by definition, admitted, or missing.

What mathematics cannot state is listed apart, with why. A kept node is also a card, and a piece of
the knowledge graph.
