# Organic computational minimalism

The plan for reworking this frontend. Written before the work so the
decisions are arguable while they are still cheap.

## The idea the whole thing hangs on

Three visual languages were asked for — cellular automata, wave
interference with pixel displacement, and Swiss/brutalist minimalism.
Bolted together they are three decorations competing for one page. They
are worth doing because **each one is already true about a different part
of this system**, and the page can say so.

| Language | What it actually describes here | Where it lives |
|---|---|---|
| Wave interference | Sources arrive and accumulate; the pattern is in the sum, in none of them alone | Intake, top of the page |
| Pixel displacement, dithering | A pipeline *quantizes*: continuous text becomes units, becomes concepts. Same material, moved and binned | The stages, middle |
| Game of Life | Local rules, emergent structure, nobody placing it | The vault, bottom |

### So: the scroll is the pipeline

The page is one continuous phase transition, top to bottom.

```
   intake      ~~~~~~~~~~~~~~~~~~~~~~~~~   smooth wave, analog, accumulating
                 ░▒▓█▓▒░ ▒▓█▓▒ ░▒▓█
   stages      ▒░█▒▓░█▒▓█░▒▓█░▒  ▓█▒░     dithering: the signal being binned
                ▓█ ░▒  █▓ ▒░ █▓▒
   vault        ▪  ▪▪   ▪    ▪▪▪  ▪       discrete cells, alive, connected
```

Scroll down and watch raw signal become structure. That is not a metaphor
laid over the product — it is the product's own diagram, and it means the
aesthetic cannot be removed without removing an explanation.

## Four mechanisms

**1. One field, many windows.** A single simulation in one shared buffer,
owned by a provider at the root. Nothing else animates. Components
*sample* a region of it: the hero takes a wide strip, a lane header takes
a thin one, the gauge takes a 1-D slice, a graph node takes a disc around
itself. One compute, many appearances — and because it is literally one
field, everything moves coherently instead of looking like six widgets
on a timer.

Budget: one grid of about 160×90 cells, one step at 12–15 fps, one
`putImageData` per visible sampler. Paused when the tab is hidden, one
static frame under `prefers-reduced-motion`.

**2. Dither density replaces hue as the ordinal scale.** This is the
palette decision and the most consequential one. Today, order is carried
by a five-step blue ramp — a pipeline's stage, a note's layer. A
monochrome brief takes that away, so order moves into **texture**: five
levels of ordered (Bayer) dithering, from sparse to solid.

It is monochrome, it is brutalist, it is the pixel aesthetic doing
structural work rather than sitting on top as decoration — and it frees
colour to mean exactly one thing.

**3. Colour means alive, and nothing else.** One accent. Not for
emphasis, not for links, not for headings. A cell is orange when it is
*live*: a stage currently running, a note just written, the row under
your cursor. Everything else is ink on ground. An interface where the
only colour is the thing that is happening needs no other signposting.

**4. Interaction perturbs the simulation.** Hover does not trigger a CSS
transition; it drops a stone in the field. A circular wave propagates
from the cursor, the local dither displaces, and it settles. Click on a
graph node and the perturbation travels along its edges, which is both a
nice moment and a genuine answer to "what is this connected to".

## The ground

**Near-black ground, off-white type, one source of colour.** Colour comes from
the distortion spectrum, six hard-edged steps, and it never blends: gradients are
drawn as chunks of pixels, and a fading ring dissolves through the dither.

**A colour is a place in a sequence.** A chapter in a book, a segment in a unit, a
unit in a plan, a stage in a pipeline, a column of the dependency graph and a step
of a source each take their colour from where they sit (`lib/spectrum.ts`). So a
page's colour shows the shape of what it describes, and is never decoration. Colour
also means alive or here: a live cell, a pixel a ripple is passing through, the
selected tab. Running text, links and buttons stay ink.

```
--ink-0        #0a0a09   ground
--text         #eceae4   type
--text-2       #aeaca5   secondary type
--line         #30302c   hairlines
--line-strong  #4e4e48   controls and section rules
--d-orange     #ff6a1a   the spectrum, in cycle order
--d-rose       #ff3d7f
--d-violet     #b45cff
--d-blue       #4d8dff
--d-cyan       #2fdce0   also --signal, where one solid colour is needed
--d-green      #4dea8a
--warn         #e9b949   needs your attention, and not part of the spectrum
```

The field's own colours are in `INK` in `lib/field.ts` and must match.

**Motion.** The first version split colour across the whole field on nearly every
generation, which turned the hero into rainbow noise. The rule now: motion answers
something you did, or is slow enough to ignore. The field drifts, a pointer drops a
coloured ring in it, and the title splits apart a little while the pointer is there. Marks hold still while you read, and the glider in
the bar walks only under the pointer.

**Type.** Schibsted Grotesk for everything the interface says, IBM Plex Mono for
what the machine says, Source Serif for book text. Display is tight, large and
left-anchored. No all-caps labels, no eyebrow rows.

**Grid.** A visible 8-column grid on a 4px unit, asymmetric: content in
columns 1–6, technical annotation in 7–8, the field bleeding past both
edges. Rules are 1px `--ink-3` and are meant to be seen.

## The constraint that outranks the aesthetic

**Nothing currently displayed may be lost.** The architecture page is
dense on purpose: five flows, and for every stage its line, what it
reads, what it writes, where it runs, what it costs, its steps, its
rules, its reasoning, its doors and its files. Plus the shelf search,
the intakes, the tally and the vault.

Minimalism here means **minimal chrome, not minimal content**. The
whitespace comes from the grid and the type scale, never from deleting a
rule or collapsing a stage into a summary. If a phase makes the page
shorter, the phase is wrong.

A written audit is part of Phase 7: every field in `architecture.ts`
checked present on the rendered page.

## Phases

Each one ships something coherent and leaves the app working.

### Phase 0 — The field engine
One simulation, one provider, a `useField(region)` sampler hook, and the
perf budget enforced. No visual change: the existing hero switches to
sampling the shared field and must look identical. Shipping nothing
visible is the point — it proves the engine before anything depends on it.

### Phase 1 — Ground and type
The palette swap, the dither ramp, the type scale, the grid. Touches
every page including the per-source ones. Biggest visible jump, and the
riskiest, so it goes early while the surface is small. Contrast is
measured, not eyeballed.

### Phase 2 — The hero and the phase transition
Wave at the top dissolving into dither down the page. The headline
assembles out of the field once on load, then is still — one orchestrated
moment, not an effect on every section.

### Phase 3 — Lanes and the gauge
Stages encoded by dither density instead of colour. The sliding bar
becomes a 1-D slice of the field: a scroll gauge that is also a sample of
the organism, with density marking which stage of the pipeline you are
level with.

### Phase 4 — Search and drops
The search field and the per-pipeline intakes rebuilt in the new
language. The drop zone is a region of the field that goes still when you
drag a file over it — the simulation reacting is the affordance.

### Phase 5 — The vault
Life proper, on the real note graph: notes are live cells, edges are
links, and the automaton runs on the actual structure. Hover perturbs
locally; selecting a note propagates along its edges.

### Phase 6 — The per-source pages
Partition, map, tutor, decisions, pages. They cannot be left in the old
look — a redesign that stops at the front door is a reskin. Mostly
inheriting Phase 1, plus the gauge from Phase 3.

### Phase 7 — The floor
`prefers-reduced-motion`, contrast measured against both grounds,
keyboard focus visible against dither, the perf budget verified under
throttling, and the information audit: every declared field present.

## What I would cut if it has to be cut

In order: the click-propagation on graph edges, the light mode, the
headline assembly. Each is a good idea that the page survives without.

The phase transition down the scroll and the dither-as-ordinal-scale are
not cuttable — they are the two ideas that make this a design rather than
a theme.

## Open questions

- **The accent on a dark ground.** `#fa520f` on `#0a0a0a` is about 4.9:1,
  which passes for large text and fails for small. Either the accent is
  never small type, or it lightens toward `--ember` when it carries text.
- **Does the glacier ramp survive anywhere?** It is validated and ordinal
  and the per-source pages lean on it. Replacing it with dither density
  is the plan; if that reads badly at small sizes, the fallback is to
  keep it for data-dense views only and say so.
- **Light or dark as the default.** The references are mostly black on
  white. The app is currently dark. This should be decided in Phase 1 and
  not drifted.
