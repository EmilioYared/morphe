# Discovering correspondences: the plan

## The objective

> Can a system take a mathematical structure, explore alternative representations and
> mathematical domains, and autonomously discover a meaningful structure-preserving relationship
> that wasn't specified in its input?

Results already known to mathematics count, as well as new ones. What does not count is
verifying a bridge someone named: given predictors and prefix codes and told to relate them, the
system built the round trip and proved Kraft's converse (runs `opkq`, `opcl`, `krcv`, 2026-11-18),
but the relationship was specified. Given only the compression side and no question, it found
consequences of `-log₂ p` and never reached prediction.

## Where it stands (2026-11-18)

| Stage | What exists |
|---|---|
| Retrieval | Words, meaning (LeanSearch) and shape; 10 of 10 known partners on `pairs.json`. |
| Hypotheses | A model proposes up to five, each classified. |
| Obligations | A kind is granted only when `corr`'s type shows it; restatements and statements Mathlib already has (`exact?`) are marked; `claim_` theorems are checked beside it. |
| Discovery | Not yet: the bridge has to be named. |

## Steps

```mermaid
flowchart LR
  B[1 Blind benchmark] --> P[2 Property profiles]
  P --> A[3 Analogy mapping<br/>and candidate inferences]
  A --> T[4 Transport along<br/>proved equivalences]
  T --> L[5 A scored loop]
  L -->|measured on| B
```

1. **A blind benchmark.** Structures under invented names and axioms that are secretly a known
   structure (a group, a lattice, a Galois connection, an order dual), given with no question.
   A model cannot have memorised them, so naming and proving the hidden structure is discovery,
   not recall. Scored by code: a hit is a proved claim, its kind granted, whose type names the
   hidden partner. `blind.json`, `discover_bench.py`.
2. **Property profiles** (Gauthier and Kaliszyk, aligning concepts across proof libraries). Each
   Mathlib constant is described by the shapes of the theorems it appears in, itself blanked out:
   "sends products to sums", "antitone", "has an inverse", "satisfies a triangle law". The input's
   own concepts get profiles from properties the system first derives and Lean checks. Concepts
   whose profiles match are candidate partners, found by how they behave and not by name or topic.
3. **Analogy mapping and candidate inferences** (structure-mapping: Gentner; HDTP). A matched pair
   is extended to its neighbours so their laws line up, and the partner's theorems are carried
   across as conjectures about the input, each proved or refuted by Lean. A full set of transfers
   is a correspondence, which is then asked for as `corr` under the obligations.
4. **Transport.** A proved equivalence carries the partner's theory across (in the spirit of
   Mathlib's `to_dual` and `to_additive`, and Trocq in Rocq): one discovery becomes many theorems.
5. **A scored loop** (FunSearch and AlphaEvolve's selection, HR's interestingness): candidates
   scored on proved, novel (not already Mathlib's), non-trivial (not a restatement) and how much
   they explain; the best kept and grown from.

Each step is kept only if it raises the benchmark's hit rate.

## Measured

| Set, model | Without profiles | With profiles (as leads in the prompt) |
|---|---|---|
| `blind.json`, Sonnet | 7 of 8 | not run |
| `blind2.json`, Sonnet | 6 hit, 2 named | 4 hit, 2 named, 2 miss (5 hit with the scorer reading `ℤ√`) |

- `blind.json` is too easy: renamed axioms are recognised at sight. `blind2.json` hides each partner
  in another field.
- One run of eight cannot tell two versions apart; each needs at least three.
- Profiles find the right partners (`Real.log`, `Additive.ofMul` for code length; `∣` for
  `measures`; `dist` for a triangle law), but as a list in the prompt they anchor the model on the
  nearest one: given `∣`, it stopped at divisibility, where without leads it reached prime
  factorisations. Next: use leads as step 3 says, carrying each partner's laws across as
  conjectures, one domain per hypothesis.

## All five steps, first measurement (2026-11-18)

`blind2.json`, Sonnet, one run each, rescored by the same rules:

| Item | Baseline | Profiles as a list | All steps |
|---|---|---|---|
| ways (binomials) | named | hit | hit |
| measures (factorisation) | hit | miss | hit |
| grow (`exp` as a homomorphism) | named | named | hit |
| blend, shear, quarter, bothLit | hit | hit | hit |
| surprise (prediction) | weak hit | miss | not finished |

- The new hits came from the loop's second round (step 5): `grow` reached
  `Multiplicative ℝ ≃* range` (exp as a homomorphism), `measures` the prime-exponent order.
- Transport (step 4) carried theorems across in `grow` and `measures`.
- Analogies (step 3) tested nothing: the reply reader took only one block fenced `lean`, and the
  model fenced `lean4` or split blocks. Fixed in `673bbf9`; not yet measured.
- Two items at once ran the machine out of memory (0.3 GB free), so a run took three hours and
  `surprise` crashed on a Lean timeout (now recorded, not fatal). Run one item at a time.

## Resumed (2026-11-18, evening), one item at a time

With replies read whatever their fence, analogies test laws for real. `surprise`, all steps:
`codeLength` like `Real.log` held 4 laws (`codeLength 1 = 0`, `codeLength x⁻¹ = −codeLength x`,
order-reversing), `seqCodeLength` like `Measure.sum` held 4. Unprompted, round 1 proved
`Real.binEntropy p = Real.log 2 * c ↔ p * codeLength p + (1 − p) * codeLength (1 − p) = c`:
binary entropy is ln 2 times a coin's expected code length, compression tied to prediction, the
first run to say so outright. `grow` this time stopped at an order isomorphism (one derived
property, its one lead `Real.cos` transferring nothing), where the run before reached
`Multiplicative ℝ ≃* range`: one run a version is not enough.

The scorer's pattern for `surprise` read `entropy` but Mathlib writes `binEntropy`; it now reads
either case. It is still loose (older, weaker `surprise` runs also match it), so read the claims
themselves before trusting a `surprise` hit.

## To resume

1. Done (above).
2. Three runs a version on `blind2.json`, one item at a time, to tell versions apart.
3. Done: leads under half their part's best match are dropped, a lead's own theorems come first
   (`eeaf0d3`). Not yet measured.
4. Done in code (`e10e271`); J needs a rebuild to show it.
5. `grow` gets few properties (its sum is hard to prove things about): derive properties in more
   than one representation, such as values and derivative, not only laws.
6. Tighten `surprise`'s pattern so only an entropy or distribution link counts.

## Prior work it rests on

- Gauthier, Kaliszyk: aligning concepts across proof-assistant libraries by shared properties
  (arXiv 1405.3906; JSC 2018), and statistical conjecturing by analogy with Urban (CICM 2016).
- Gentner's structure-mapping theory; heuristic-driven theory projection (Gust, Kühnberger, Schmid).
- Automated theory formation: AM and Eurisko (Lenat), HR (Colton).
- Conjecture and prove in Lean: STP (arXiv 2502.00212), LeanConjecturer (2506.22005), Minimo
  (2407.00695).
- Verifier-guided search: FunSearch, AlphaEvolve (2511.02864).
- Transport: Mathlib's `to_dual` and `to_additive`; Trocq (2310.14022).

Set aside for now: CatLab and Agda (`IDEAS.md`).

## Known correspondences, and the hard one (2026-11-19)

`blind3.json`, Sonnet, all steps, one run each, scored after the scorer counted every fact Lean
proved (not only those under a granted kind) and reported the strongest: 8 of 8. Compression and
prediction with every hinting word removed (binary entropy = ln 2 × expected cost), the Chinese
remainder ring isomorphism, the totient as `card (ZMod n)ˣ`, Catalan numbers as binary trees and
Dyck words, sets embedding in mod-2 arithmetic (the full Boolean-ring isomorphism only stated), the
dihedral group of the square, Möbius inversion, Binet's formula. Mathlib holds most of these; the
engine found which one a disguised definition is, and proved the tie.

`hard.json`, `kraft`: only lengths fitting Kraft's inequality and an average length, no logarithm,
entropy or probability in the input. Unprompted it proved that prefix-free codes fit (Mathlib's
`InformationTheory.IsPrefixFree`), that `l ↦ 2^(-l)` is injective, and **Gibbs' bound: for weights
w summing to one and lengths that fit, −Σ w log w ≤ avgLen w l · log 2**, so no fitting lengths
average below the entropy of the weights: the source coding bound. Not reached: equality exactly
when w = 2^(-l), and the converse (Shannon lengths ⌈−log₂ w⌉ fit), the half that says the best
lengths are a prediction of w.

The sandbox measures it as task `discover` (set `discover-core`: blind3 and kraft), on Claude only.
