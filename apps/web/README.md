# web: MORPHE, the app

The Next.js app: every source and its stages (Convert, Clean, Partition, Ideas, Story, Tutor,
Diagram, Correspondences), Today, Cards, Diagrams and the knowledge graph, the Roadmap, the
Sandbox, and the machine behind them. It reads and writes files under the repo root and shells
out to the Python pipeline in `services/ingest/pipeline` for everything that needs a model.

The repo's `CLAUDE.md` holds the conventions; this file is how to run it.

## Run it

Run it from this folder: the app finds the repo root as `../..` (`src/lib/library.ts`).

```bash
npm install
npm run dev          # next dev on http://localhost:3141, compiled on demand
npm run app          # the production build on http://localhost:3140, much faster
```

`KE_LIBRARY` and `KE_TODAY` point it at other folders; `KE_DIST_DIR` gives a build its own folder.

## Check it

```bash
npm test             # scripts/test.ts: the libs' contracts, no server, no network
npx tsc --noEmit
npm run test:change  # the machine's change loop, end to end
node scripts/latency.mjs --base <url> <route>...   # time to first byte, paint, settled
```

## Layout

```
src/app/              pages, API routes (each a route.ts) and the CSS, one sheet a stage
src/components/n/     the stationery: the shell, the heads, the graph view
src/components/b/     B's working pieces still mounted (the tutor's stories, ASCII art...)
src/components/c/     C's views still mounted (Diagrams' nodes, Help, Control Panel...)
src/components/machine/   the machine behind the room
src/lib/              plain TypeScript with no Next imports, so scripts/ runs it under Node
scripts/              tests, checks and measuring tools
```

## Two things to know before you convert

**A conversion cannot be stopped.** It runs on Kaggle, detached, so a server restart does not
kill an hours-long job; starting one commits the GPU time.

**Check the outline first.** It takes seconds, costs no quota, and is the stage that actually
fails: a book whose outline comes back empty would otherwise burn hours producing nothing usable.
