Skill: changing a prompt the tutor reads (a file in `packages/tutor/config/harness/tutor/`).

1. Read `harness.json` beside it: what each prompt is for, which version uses it. Change the one
   the version in use reads (today tutor v6: `opening.md`, `open-gloss.md`, `say-back.md` or
   `no-say-back.md`, `pictures.md`, `later.md`, `later-read.md`, `repair.md`, `crux.md`).
2. A prompt is read exactly as written: every word is an instruction. Say the new rule once, in
   the prompt's own voice, beside the rule it refines. Do not add examples a model would copy.
3. If a `.local.md` twin exists, change it to match, in simpler words if the original is long.
4. Leave `{opening}` and `{pictures}` and any other braces exactly as they are: code fills them.
5. A change to a prompt can be measured: say in your closing words which turns should read
   differently, so the learner can measure it in the Sandbox.
