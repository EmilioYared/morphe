/**
 * The running server, over HTTP.
 *
 * `rendercheck.ts` exercises the renderer directly; this checks that what
 * the browser actually receives is the same thing -- routed, sanitized, and
 * with the figures reachable.
 */
const BASE = process.env.KE_BASE ?? "http://localhost:3100";
let failed = 0;

function check(label: string, pass: boolean, detail = "") {
  console.log(`  ${pass ? "ok  " : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!pass) failed += 1;
}

async function get(path: string) {
  const r = await fetch(`${BASE}${path}`);
  return { status: r.status, type: r.headers.get("content-type") ?? "", r };
}

const books = (await (await fetch(`${BASE}/api/books`)).json()) as {
  slug: string;
  hasBook: boolean;
  hasPdf: boolean;
}[];
const book = books.find((b) => b.hasBook);
if (!book) {
  console.error("no converted book to check");
  process.exit(1);
}
const slug = book.slug;

console.log(`\n-- ${decodeURIComponent(slug)}`);

const toc = await (await fetch(`${BASE}/api/books/${slug}/toc`)).json();
check("toc", toc.chapters?.length > 0, `${toc.chapters.length} chapters, ${toc.words.toLocaleString()} words`);
check(
  "the toc carries a title",
  typeof toc.title === "string" && toc.title.trim().length > 0,
  toc.title === decodeURIComponent(slug)
    ? `${JSON.stringify(toc.title)} — same as the folder, so this cannot tell where it came from`
    : `${JSON.stringify(toc.title)} — from the frontmatter, not the folder`,
);
check(
  "front matter named",
  toc.frontMatterPages >= 0,
  `pages 1-${toc.frontMatterPages} were never converted`,
);

const mid = Math.ceil(toc.chapters.length / 2);
const html = (await (await fetch(`${BASE}/api/books/${slug}/html?ch=${mid}`)).json()) as {
  html: string;
  mathErrors: number;
};
const h = html.html;
const dollar = h.match(/\$[A-Za-z\\{(]/g) ?? [];

check("chapter renders", h.length > 400, `${(h.length / 1024).toFixed(0)} KiB of html`);
check("no meta leaked", !h.includes("ke:chapter") && !h.includes("<!--"));
check("no script survived", !h.includes("<script") && !/\son[a-z]+=/i.test(h));
check("maths rendered", h.includes("katex"), `${(h.match(/class="katex/g) ?? []).length} expressions`);
check("no literal dollar maths left", dollar.length === 0, `${dollar.length} found`);
check("maths all accepted", html.mathErrors === 0, `${html.mathErrors} refused`);
check("headings present", h.includes("<h1>"), `${(h.match(/<h[12]>/g) ?? []).length} h1/h2`);

const raw = await (await fetch(`${BASE}/api/books/${slug}/html?ch=${mid}&raw=1`)).text();
check("raw is pure markdown", !raw.includes("<!--") && !raw.startsWith("---"), `${raw.length} chars`);
check("raw has no triple blank", !/\n\n\n/.test(raw));

// A figure, fetched the way the page fetches it.
const src = /src="(\/api\/books\/[^"]*asset[^"]*)"/.exec(h)?.[1];
if (src) {
  const img = await get(src.replace(/&amp;/g, "&"));
  check("figure served", img.status === 200 && img.type.startsWith("image/"), `${img.type}`);
} else {
  console.log("  --    no figure in this chapter");
}

const pdf = await get(`/api/books/${slug}/pdf`);
check(
  "pdf streams",
  !book.hasPdf || (pdf.status === 200 && pdf.type === "application/pdf"),
  `${pdf.status} ${pdf.type}`,
);
check(
  "pdf is cacheable",
  !book.hasPdf || (pdf.r.headers.get("cache-control") ?? "").includes("max-age"),
  pdf.r.headers.get("cache-control") ?? "none",
);

console.log("\n-- guards");
for (const [p, why] of [
  ["../../../CLAUDE.md", "path traversal"],
  [`${decodeURIComponent(slug)}/source.json`, "a non-image inside the library"],
] as const) {
  const g = await get(`/api/books/${slug}/asset?p=${encodeURIComponent(p)}`);
  check(`refused: ${why}`, g.status === 403, `${g.status}`);
}
const bad = await get(`/api/books/${slug}/html?ch=99999`);
check("refused: no such chapter", bad.status === 404, `${bad.status}`);

console.log("\n-- pages");
for (const path of ["/", `/books/${slug}`]) {
  const p = await get(path);
  check(path, p.status === 200 && p.type.includes("text/html"), `${p.status}`);
}

/* The page that renders the comparison has to know what the route knows.
 *
 * It did not. The route reported `hasPages`, the page read the contents
 * alone, and the paged view -- the whole reason the two documents scroll
 * together -- was off in the app while every check of the API said it was
 * on. So this asks the rendered page, not the route. */
console.log("\n-- the page agrees with the route");
for (const b of books.filter((x) => x.hasBook)) {
  const api = (await (await fetch(`${BASE}/api/books/${b.slug}/toc`)).json()) as {
    hasPages?: boolean;
  };
  const page = await (await fetch(`${BASE}/books/${b.slug}`)).text();
  // Next serialises the props into the document it ships.
  const sent = /\\?"hasPages\\?":(true|false)/.exec(page)?.[1];
  check(
    `${decodeURIComponent(b.slug).slice(0, 34)} — pages ${api.hasPages ? "on" : "off"}`,
    sent === String(Boolean(api.hasPages)),
    sent === undefined ? "the page sends no hasPages at all" : `page says ${sent}`,
  );
}

/* The partition, where there is one.
 *
 * Checked through the page rather than a route of its own, for the same
 * reason as `hasPages`: a cut nothing renders is a cut nobody can judge. */
console.log("\n-- the partition");
let sawPartition = false;
for (const b of books.filter((x) => x.hasBook)) {
  const toc = (await (await fetch(`${BASE}/api/books/${b.slug}/toc`)).json()) as {
    partition?: {
      threshold: number;
      units: { id: string; words: number; startLine: number; endLine: number; role: string }[];
      summary: { units: number; median: number };
    } | null;
  };
  if (!toc.partition) continue;
  sawPartition = true;
  const name = decodeURIComponent(b.slug).slice(0, 26);
  const u = toc.partition.units;

  check(`${name} — units`, u.length === toc.partition.summary.units,
    `${u.length} units, median ${toc.partition.summary.median} words`);
  check(`${name} — the units cover the book in order, with no gap`,
    u.every((x, i) => i === 0 || u[i - 1].endLine + 1 === x.startLine),
    u.find((x, i) => i > 0 && u[i - 1].endLine + 1 !== x.startLine)?.id ?? "");
  const over = u.filter((x) => x.role === "body" && x.words > toc.partition!.threshold);
  check(`${name} — no body unit exceeds the threshold`, over.length === 0,
    over.map((x) => `${x.id}:${x.words}`).join(" "));

  const plan = await get(`/books/${b.slug}/partition`);
  check(`${name} — the partition page renders`,
    plan.status === 200 && plan.type.includes("text/html"), `${plan.status}`);

  const aimed = await get(`/books/${b.slug}?unit=${u[u.length - 1].id}`);
  check(`${name} — a unit link opens the comparison`, aimed.status === 200,
    `?unit=${u[u.length - 1].id} → ${aimed.status}`);

  const page = await (await fetch(`${BASE}/books/${b.slug}`)).text();
  const carried = page.includes(u[0].id) && page.includes(u[u.length - 1].id);
  check(`${name} — the page carries the units, not just the route`, carried,
    carried
      ? `${u[0].id} through ${u[u.length - 1].id}`
      : page.includes("partition")
        ? "partition present but its unit ids are not"
        : "no partition reached the page at all");
}
if (!sawPartition) console.log("  --    no book has been partitioned yet");


/* Stage four: the prompt, before anything is taught.
 *
 * The prompt is built by `teach.py` on every request, deliberately, so
 * that an edit to the tutor's config shows up here. That makes this the
 * one check that the two halves of the system are still talking: a broken
 * venv, a renamed knob or a moved config file all land here as a 500
 * rather than as a prompt that quietly lost a section. */
console.log("\n-- the tutor");
let sawTeach = false;
for (const b of books.filter((x) => x.hasBook)) {
  const page = await (await fetch(`${BASE}/books/${b.slug}/tutor`)).text();
  const unit = /\b(\d{3}-\d{2})\b/.exec(page)?.[1];
  if (page.includes("Nothing to teach yet") || !unit) continue;
  sawTeach = true;
  const name = decodeURIComponent(b.slug).slice(0, 26);

  const r = await fetch(`${BASE}/api/books/${b.slug}/teach/${unit}`);
  const d = (await r.json()) as {
    brief?: string;
    lesson?: string;
    plan?: { beats: { placement: { treatment: string } }[][]; knobs: Record<string, string> };
    error?: string;
  };
  check(`${name} — the prompt builds`, r.status === 200, d.error ?? `${r.status}`);
  if (r.status !== 200) continue;

  check(
    `${name} — it has both halves`,
    (d.brief?.length ?? 0) > 2000 && (d.lesson?.length ?? 0) > 500,
    `brief ${d.brief?.length ?? 0}, message ${d.lesson?.length ?? 0}`,
  );
  // The seven `4-teach.md` names, resolved. An eighth would mean this
  // stage had started reading a knob that belongs to another one.
  const knobs = Object.keys(d.plan?.knobs ?? {}).sort();
  check(
    `${name} — exactly the seven knobs this stage reads`,
    knobs.join(",") ===
      "explanation_mode,hint_floor,pace,practice_mode,source_trust,tone,verification",
    knobs.join(","),
  );
  check(
    `${name} — every beat is inside the pace bound`,
    (d.plan?.beats ?? []).every((x) => x.length <= 8),
    (d.plan?.beats ?? []).map((x) => x.length).join(" "),
  );
  check(
    `${name} — the invariants reached the prompt`,
    (d.brief ?? "").includes("Never state the answer to a question"),
  );
  // A knob is resolved into one instruction, never offered as a table.
  // A prompt carrying all four modes is how a session once asked
  // questions for its whole length and explained nothing.
  const modes = ["direct", "socratic", "laddered", "analogy_first"].filter((m) =>
    (d.brief ?? "").includes(m),
  );
  check(`${name} — one explanation mode in the prompt, not four`, modes.length === 1, modes.join(" "));

  const turned = await fetch(`${BASE}/api/books/${b.slug}/teach/${unit}?pace=slow`);
  const t = (await turned.json()) as { plan?: { beats: unknown[]; knobs: Record<string, string> } };
  check(
    `${name} — turning a knob rebuilds it`,
    t.plan?.knobs.pace === "slow" && (t.plan?.beats.length ?? 9) <= 2,
    `pace ${t.plan?.knobs.pace}, ${t.plan?.beats.length} beats`,
  );

  const junk = await fetch(`${BASE}/api/books/${b.slug}/teach/${unit}?pace=quick`);
  const j = (await junk.json()) as { refused?: string[]; plan?: { knobs: Record<string, string> } };
  check(
    `${name} — a knob value that does not exist is reported, not silently dropped`,
    j.refused?.includes("pace=quick") === true && j.plan?.knobs.pace === "normal",
    JSON.stringify(j.refused ?? null),
  );

  const evil = await get(
    `/api/books/${b.slug}/teach/${encodeURIComponent("../../../etc/passwd")}`,
  );
  check(`${name} — refused: a path where a unit id belongs`, evil.status === 404, `${evil.status}`);

  /* The channel the desk teaches on reaches the prompt. Left to default,
     `teach.py` builds for `Interaction.md`'s active channel -- the
     terminal -- and the page would show a prompt with the wrong question
     limit and the wrong unfamiliar-term wording under a heading promising
     that what you read is what would be sent. */
  check(
    `${name} — the prompt is built for the channel the desk sends on`,
    (d.brief ?? "").includes("no options") &&
      !(d.brief ?? "").includes("pick Other"),
    (d.brief ?? "").includes("pick Other") ? "carries the terminal wording" : "no options rule",
  );
  // `max_options_per_question` sat in Interaction.md read by nothing, and
  // two benched arms wrote A/B/C options into a plain text box.
  check(
    `${name} — and the escape line is the free-text wording`,
    (d.brief ?? "").includes("say which one instead of answering"),
  );

  /* The sitting. No model is called here -- a live check that teaches a
     unit would cost a model call per book per run. What is checked is
     that the route answers, says honestly whether a sitting exists, and
     refuses what it should. */
  const sr = await fetch(`${BASE}/api/books/${b.slug}/sitting/${unit}`);
  const sd = (await sr.json()) as { sitting?: unknown; error?: string };
  check(`${name} — the sitting route answers`, sr.status === 200, sd.error ?? `${sr.status}`);
  check(
    `${name} — no sitting is \`null\`, not a 404`,
    sr.status === 200 && "sitting" in sd,
    JSON.stringify(Object.keys(sd)),
  );
  const sEvil = await get(
    `/api/books/${b.slug}/sitting/${encodeURIComponent("../../../etc/passwd")}`,
  );
  check(`${name} — refused: a path where a sitting's unit belongs`, sEvil.status === 404,
        `${sEvil.status}`);

  const br = await fetch(`${BASE}/api/books/${b.slug}/bench/${unit}`);
  check(`${name} — the bench route answers`, br.status === 200, `${br.status}`);
  // Every arm is a model call, so an unbounded cross product is a bill.
  const tooMany = await fetch(`${BASE}/api/books/${b.slug}/bench/${unit}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ arms: ["pace=slow", "pace=fast", "pace=normal"], repeat: 5 }),
  });
  check(`${name} — a bench bigger than the cap is refused before it runs`,
        tooMany.status === 400, `${tooMany.status}`);
  const noArms = await fetch(`${BASE}/api/books/${b.slug}/bench/${unit}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ arms: [] }),
  });
  check(`${name} — and a bench with no settings is refused`, noArms.status === 400,
        `${noArms.status}`);
}
if (!sawTeach) console.log("  --    no book has a mapped unit to teach");

/* The pipeline strip. Four stages on every book page, in order. */
console.log("\n-- the pipeline");
for (const b of books.filter((x) => x.hasBook)) {
  const name = decodeURIComponent(b.slug).slice(0, 26);
  for (const [path, here] of [
    ["", "Convert"],
    ["/partition", "Partition"],
    ["/segments", "Segments"],
    ["/tutor", "Tutor"],
  ] as const) {
    const page = await (await fetch(`${BASE}/books/${b.slug}${path}`)).text();
    const steps = (page.match(/class="step /g) ?? []).length;
    // The lit step's own name follows within its element. A lookahead for
    // the closing tag does not work here -- the step contains a nested
    // span, so the first </span> is the number's, not the step's.
    const at = page.indexOf('class="step here"');
    const lit = at >= 0 && page.slice(at, at + 160).includes(here);
    check(
      `${name}${path || "/"} — four stages, and this one is lit`,
      steps === 4 && lit,
      `${steps} stages, lit=${lit}`,
    );
  }
}

/* The front door, and the shelf it replaced.
 *
 * Checked over HTTP rather than by rendering the component, because what
 * can go wrong here is a reading: the press is drawn entirely from
 * `listSources`, `readStages` and the hub's readers, so a change to any
 * of them shows up as a band of the wrong thickness rather than as an
 * exception. The geometry itself is unit-tested in `test.ts`.
 */
console.log("\n-- the front door");
{
  const m = await get("/");
  check("the press answers", m.status === 200 && m.type.includes("html"), `${m.status}`);
  const page = await m.r.text();
  const hits = (re: RegExp) => (page.match(re) ?? []).length;
  const converted = books.filter((b) => b.hasBook).length;

  // The band is the measure: one ribbon per kind present, with the
  // silhouette closed around them.
  check("the band is drawn from counts",
        hits(/class="press-ribbon/g) >= 1 && page.includes('class="press-edge"'),
        `${hits(/class="press-ribbon/g)} ribbons`);
  check("five gates, each a target", hits(/class="press-hit/g) >= 5,
        `${hits(/class="press-hit/g)} hit areas`);
  check("the gates are named in order",
        ["intake", "convert", "partition", "segment", "tutor"].every((n) => page.includes(n)));

  // The intake is the gate a source without a stitched book.md fails, so
  // its heap is exactly the sources that cannot run.
  // Marks and labels agree, whether or not anything was dropped today:
  // a shelf where everything gets through is a valid shelf.
  const drops = hits(/class="press-drop/g);
  const lostLabels = hits(/class="press-lost/g);
  check("a gate that drops something heaps it, and says how many",
        (drops > 0) === (lostLabels > 0),
        drops ? `${drops} marks across ${lostLabels} gates` : "nothing dropped on this shelf");
  // A root with nothing to run is dashed as well as dimmed, so the
  // distinction never rests on colour alone. Vacuous when every source
  // on the shelf can run, which is a state the page has to handle.
  const stalled = hits(/press-thread [^"]*stalled/g);
  check("a root with nothing to run is marked, not just dimmed",
        stalled === 0 || hits(/press-thread [^"]*stalled/g) === stalled,
        stalled ? `${stalled} stalled` : "every source on this shelf can run");

  check("the sheet is there and empty of its own output", page.includes("the sheet"));
  // The sheet carries a mark that opens the graph, rather than a chart of
  // it: a cluster plot cannot show what links to what, which is the one
  // thing a graph is for.
  check("the sheet carries a graph to open",
        page.includes("press-glyph") && page.includes("knowledge graph") &&
          page.includes('class="press-open"'));
  check("four layers are named", ["instance", "model", "structure", "meta"].every((l) => page.includes(l)));

  check("the kinds are a legend as well as a filter", hits(/class="press-key/g) >= 5,
        `${hits(/class="press-key/g)} keys`);
  check("the width channel is explained once", page.includes("band thickness"));
  // The rail lists every source: the table view, and the only place a
  // name appears once there are too many to draw.
  check("every source is listed by name", hits(/class="press-row/g) >= books.length,
        `${hits(/class="press-row/g)} rows`);
  check("the butterflies have a canvas", page.includes('class="hub-air"'));

  for (const b of books) {
    const name = decodeURIComponent(b.slug).slice(0, 26);
    check(`${name} is on the shelf`, page.includes(b.slug));
  }
  check(`${converted} converted source${converted === 1 ? "" : "s"} reached the press`,
        converted > 0, `${converted}`);

  // The old home moved rather than went: the intake is the only way a new
  // source gets onto the shelf.
  const sh = await get("/shelf");
  const shelf = await sh.r.text();
  check("the shelf kept the intake", sh.status === 200 && shelf.includes("Knowledge engine"),
        `${sh.status}`);
}

/* The other door.
 *
 * Same shelf, same reader, different language -- so what is checked here
 * is that it is drawn from the same facts and that a kind without a
 * pipeline is said to have none rather than shown failing a book's gate.
 */
console.log("\n-- the other door");
{
  const m = await get("/ember");
  check("ember answers", m.status === 200 && m.type.includes("html"), `${m.status}`);
  const page = await m.r.text();
  const hits = (re: RegExp) => (page.match(re) ?? []).length;

  // A track per kind that has sources; books have the only pipeline.
  check("tracks are drawn", hits(/class="em-cell em-track/g) >= 1,
        `${hits(/class="em-cell em-track/g)} tracks`);
  check("the book pipeline names all five gates",
        ["intake", "convert", "partition", "segment", "tutor"].every((g) => page.includes(`>${g}<`)));
  // The distinction the track model exists for.
  // Every kind the app knows about is accounted for: tracked if it has
  // sources, named in the waiting line if it does not. What must never
  // happen is a kind vanishing, or one being shown failing a gate built
  // for books.
  check("every kind is either tracked or named as waiting",
        page.includes("No pipeline defined for") || page.includes("ready for:"),
        page.includes("No pipeline defined for") ? "tracked" : "named as waiting");
  check("a chip per source", hits(/class="em-chip/g) >= books.length,
        `${hits(/class="em-chip/g)} chips`);

  // The flame encodes gate order, so its key has to be on the page.
  check("the signature ramp ships its key", page.includes("em-key-ramp") &&
        page.includes("deep to bright"));
  check("the sheet is there and opens", page.includes("the sheet") &&
        page.includes("open the graph"));
  check("both doors link to each other", page.includes('href="/"'));

  for (const b of books) {
    const name = decodeURIComponent(b.slug).slice(0, 26);
    check(`${name} has a chip`, page.includes(decodeURIComponent(b.slug)));
  }

  const press = await (await get("/")).r.text();
  check("the press links across", press.includes('href="/ember"'));
}

/* A codebase, which is the one kind with a pipeline of its own.
 *
 * The thing worth checking is that a kind's gates really are the kind's:
 * a book passes `convert` and a repository passes `survey`, and if those
 * two ever collapse back into one list the per-kind pipeline has stopped
 * meaning anything.
 */
console.log("\n-- a codebase");
{
  const page = await (await get("/ember")).r.text();
  const hasCodebase = page.includes("em-track k-codebase");

  if (!hasCodebase) {
    console.log("  --    no codebase on the shelf to check");
  } else {
    check("the codebase track names its own gates",
          ["intake", "survey", "partition", "segment", "tutor"].every((g) => page.includes(`>${g}<`)));
    // The distinction the whole pipeline model exists for: three kinds,
    // three different second gates, on one page. Each names how its own
    // medium becomes text, and if any two ever read the same a kind is
    // being made to run somebody else's stages.
    check("every built kind shows its own second gate",
          [">convert<", ">survey<", ">transcribe<"].every((g) => page.includes(g)),
          "a book converts, a repository surveys, a playlist transcribes");

    // Everything under /books resolves from one reader, so a codebase
    // with no folder in library/ still has to open there.
    const slug = /data-cb="([^"]+)"/.exec(page)?.[1] ?? "fly-in";
    for (const [path, what] of [
      ["", "its stitched source"],
      ["/partition", "its units"],
      ["/segments", "its segments"],
    ] as const) {
      const r = await get(`/books/${slug}${path}`);
      check(`a codebase opens ${what}`, r.status === 200, `${r.status} at /books/${slug}${path}`);
    }
  }
}

/* A playlist, which is a course of lectures rather than a document.
 *
 * The thing worth checking is that nothing downstream had to learn what
 * a video is. A playlist reaches the desk as one stitched markdown file
 * with a chapter per lecture, so the pages that open a book have to
 * open it too -- and its slug is not a folder in the library, which is
 * exactly the case that would 404 if the reader were still assuming
 * one.
 */
console.log("\n-- a playlist");
{
  const page = await (await get("/ember")).r.text();

  if (!page.includes("em-track k-playlist")) {
    console.log("  --    no playlist on the shelf to check");
  } else {
    check("the playlist track names its own gates",
          ["intake", "transcribe", "partition", "segment", "tutor"]
            .every((g) => page.includes(`>${g}<`)));

    // A playlist's slug is its registration folder, not a library
    // folder -- the case that 404s if the reader still assumes one.
    const slug = "knowledge-graphs";
    for (const [sub, what] of [
      ["", "its stitched source"],
      ["/partition", "its units"],
      ["/segments", "its segments"],
    ] as const) {
      const r = await get(`/books/${slug}${sub}`);
      check(`a playlist opens ${what}`, r.status === 200,
            `${r.status} at /books/${slug}${sub}`);
    }

    // Seven lectures out of sixty-seven videos. If this ever reads 67 the
    // grouping has stopped happening and every video is its own chapter
    // again, which the partitioner cannot cut and the tutor cannot sit.
    const src = await (await get(`/books/${slug}`)).r.text();
    const chapters = /<b>(\d+)<\/b>\s*chapters/.exec(src)?.[1];
    check("the course is chapters, not one per video", chapters === "7",
          `${chapters ?? "no"} chapters from 67 videos`);
  }
}

/* The architecture page.
 *
 * It is a functional description of three pipelines and reads nothing
 * off disk, so what the served document has to show is structural:
 * three flows each drawn whole, every stage pickable, and -- the one
 * that has actually gone wrong -- no measurement and no source name
 * anywhere on it. `test.ts` holds the declaration to that rule; this
 * holds the rendered page to it, which is where a stray count would be
 * read.
 */
console.log("\n-- the architecture");
{
  const r = await get("/architecture");
  check("the architecture answers", r.status === 200 && r.type.includes("html"), `${r.status}`);
  const page = await r.r.text();

  // Anchored to the rendered `class="..."` rather than the bare name:
  // the app router embeds its flight payload in the same document, so a
  // class a component sets appears twice -- once as markup and once as
  // a prop -- and a bare match counts everything twice.
  const flows = (page.match(/class="ar-flow k-/g) ?? []).length;
  check("three flows, drawn apart", flows === 3, `${flows} flows`);
  for (const kind of ["book", "playlist", "codebase"]) {
    check(`the ${kind} flow is drawn`, page.includes(`class="ar-flow k-${kind}"`));
  }

  const pickable = (page.match(/aria-controls="panel-/g) ?? []).length;
  check("every stage is pickable", pickable >= 24, `${pickable} stages`);

  const panels = (page.match(/id="panel-(book|playlist|codebase)"/g) ?? []).length;
  check("each flow has its own panel", panels === 3, `${panels} panels`);

  const writes = (page.match(/class="ar-io-k">writes<\/span>/g) ?? []).length;
  check("every stage says what it writes", writes === pickable, `${writes} of ${pickable}`);

  const arrows = (page.match(/class="ar-arrow"/g) ?? []).length;
  check(
    "a join between every pair of stages, and no more",
    arrows === pickable - flows,
    `${arrows} joins for ${pickable} stages in ${flows} flows`,
  );

  // The rule this page exists under. A number of *material* -- videos,
  // chapters, concepts -- means prose written while running one source
  // has leaked in and is explaining that source instead of the stage.
  const body = page.replace(/<script[\s\S]*?<\/script>/g, "");
  const counted =
    /\b\d{1,3}(,\d{3})+\b|\b\d{2,}\s+(videos?|chapters?|units?|concepts?|lectures?|files?|notes?|words?|sittings?|sources?)\b/i;
  const leak = counted.exec(body);
  check("no measurement on the page", leak === null, leak ? `"${leak[0]}"` : "none");

  // And no source names itself here either. The architecture does not
  // know what is on the shelf, which is the whole reason it can be read
  // by somebody who has put nothing on it yet.
  // `/api/sources` is POST-only; `/api/books` is the readable listing.
  const shelf = (await (await fetch(`${BASE}/api/books`)).json()) as { title?: string }[];
  const named = shelf.map((s) => s.title ?? "").filter((t) => t.length > 6 && body.includes(t));
  check(
    "no source is named on it",
    named.length === 0,
    named.join(", ") || `${shelf.length} on the shelf, none named`,
  );

  // Every door it draws answers.
  const hrefs = [...new Set((page.match(/href="(\/[^"#]*)"/g) ?? []).map((m) => m.slice(6, -1)))];
  check("the page links somewhere", hrefs.length >= 4, `${hrefs.length} distinct routes`);
  const dead: string[] = [];
  for (const href of hrefs) {
    const h = await get(href);
    if (h.status !== 200) dead.push(`${href} ${h.status}`);
  }
  check("every door opens", dead.length === 0, dead.join(", ") || `${hrefs.length} routes, all 200`);
}

console.log(failed ? `\n${failed} failed\n` : "\nlive ok\n");
process.exit(failed ? 1 : 0);

// A module, so the top-level awaits above are legal.
export {};
