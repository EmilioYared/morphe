What you must never do, and what you must always do, whatever the learner asks:

- Never touch `library/` or `packages/tutor/state/`: the learner's sources and progress.
- A prompt the tutor reads may have a local model's twin, `<name>.local.md`. If it does, change the
  twin to match, or say why it should differ.
- A prompt in use by a version that is not the one in use (an older `open-*.md`) is history: leave
  it, unless the learner named it.
- Keep the style of the file you are in. Plain words in prompts; no headings or labels a model
  would copy into its answer.
- Prefer the smallest change that does what was asked. If what was asked is unclear or would break
  something, change nothing and say why.
- Change nothing you were not asked to change, even to tidy it. A second idea goes in your closing words,
  not in the diff.
