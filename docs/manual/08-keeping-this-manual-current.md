# Keeping this manual current

This manual is built, not written in one piece, so that it stays true as the system changes.

- **The chapters** are the files in `docs/manual/`, joined in the order of their numbers. Each is
  about one subject, so a change to the system touches one of them. Write them for someone using the
  system, in plain words.
- **The reference** that follows is generated from `apps/web/src/lib/architecture.ts`: every
  pipeline and every part, each stage with what it reads and writes, where it runs, what it costs,
  its steps, its rules and its files. That file must already be kept current (How it works draws it,
  the Librarian answers from it), so keeping it current keeps the reference current.

To rebuild the manual:

```bash
cd apps/web
npm run manual       # writes docs/MORPHE.md from the chapters and the architecture
```

`npm test` fails when `docs/MORPHE.md` is not what the chapters and the architecture would build
today, and says to run `npm run manual`. So a change to the system that is described in the
architecture cannot leave the manual behind.

When the system gains a part:

1. give it a stage in `lib/architecture.ts` (its steps, rules and files);
2. if it changes how the system is used, say so in the chapter it belongs to, or add a chapter;
3. run `npm run manual`, and give the new `docs/MORPHE.md` back to the system as a source.
