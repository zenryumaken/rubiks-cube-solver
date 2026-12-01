# Build notes — Rubik's Cube solver

## Result

- Practice score **752,167** (kit's own checker, `program/scorer/checker`),
  mean 752.2 points per cube. House baseline ~564,967 → beats it by ~33%.
  (First submitted version scored 685,593; the rank-1 work below raised it
  by 66.6 mean points.)
- Lengths (par in brackets): i001 16 [14], i002 18 [15], i003 16 [14],
  i004 15 [14], i005 17 [16], i006 19 [14], i007 20 [14], i008 19 [15],
  i009 20 [16], i010 19 [15]. Average length 17.9.
- Wall time ~34 s for the whole set on the dev machine (limit 60 s).
  Node budget: 5M per main search, 5M per extra round, 20M per deep round,
  200M total cap. The wall time is set by the node cap, so it is about the
  same on any set of similar cubes; a grader about 1.75x slower than the
  dev machine would still finish inside 60 s.
- Deterministic: two full runs produce byte-identical outputs.
- All 10 solutions verified by applying them to the cubes and by the kit's
  checker (every instance valid and solved).

## Rank-1 improvement (2026-12-01, after the first submission)

Scoring is `200 + 800 * min(1, par/moves)^2` per cube, so each move saved
on a hard cube is worth ~40–70 points. The work, in order of value:

- **Heuristic move ordering (biggest win).** At every search node the
  candidates are tried in buckets by resulting pruning distance
  (lowering → keeping → raising). With the full two-table distance as the
  key this raised the score 685,593 → 720,752 at equal nodes, but cost
  ~7x per node (90 s wall). Using a single pruning table as the ordering
  key (sliceTwist in phase 1, sliceURtoDFParity in phase 2 — an admissible
  bound, the full distance is still used for pruning at node entry) gives
  the same 720,752 in ~28 s: 3.3x faster for the same solutions.
- **Round starvation fixed.** The old round order (inverse, axis0, …) with
  the 170M cap never reached the axis1 round, so its wins were lost. The
  rounds now run axis1, inverse, axis0, axis1-inverse, axis0-inverse,
  orderB, orderC, worst cubes first.
- **Deep axis round.** The two worst cubes (20+ moves after round A) get a
  20M-node search in the alternate (F) axis before the regular rounds: a
  short solution in another axis frame often needs a deeper search than
  the 5M rounds allow. This found i004 in 15 moves (was 20, +305 points
  for that cube alone).
- What did **not** help: a combined flip+twist phase-1 pruning table
  (+3 mean at equal cap, ~1 s build cost — not kept); larger caps alone
  (200M with the old round order gave no gain); a no-GitHub source-bundle
  route was not needed.
- What remains hard: i007 (20) and i009 (20). Probes show i007's 16 needs
  a 50M-node full-distance search in axis1 and i009's 19 needs a 50M
  plain search — both too expensive to buy for every cube within the
  wall budget, so they were left at 20. The top practice scores (~835)
  need near-optimal (~15–16 move) solutions on every cube, which a
  two-phase solver does not reach; this version is the best the
  two-phase approach gave within the 60 s wall.

## Algorithm

Kociemba two-phase, implemented from scratch in `main.ts` (the algorithm's
ideas are standard; the code, coordinate conventions and search driver are
original). Coordinates: twist 2,187, flip 2,048, FRtoBR 11,880 (combination
counted from the end, so slice = 0 means the slice edges are in the slice),
URFtoDLF 20,160, URtoDF 20,160 via a 336×336 merge of URtoUL/UBtoDF.
Pruning tables: sliceFlip, sliceTwist, sliceURtoDFParity,
sliceURFtoDLFParity. Phase 1 IDA* to `<U, D, R2, F2, L2, B2>`, phase 2 IDA*
inside it. Improvements over a first-solution search: keep searching inside
a node budget; heuristic move ordering (single-table key, bucket order);
inverse cube; the other two axis orientations (facelet-level
relabelling, verified by round-trips and move-mapping tests); permuted move
orders; a deep axis search for the worst cubes; post-search shortening
(delete any 1–4 move window that still solves).

## What was tried, and what it gave (practice score)

- Baseline `first: true, maxLength 22` (house approach): ~565,000.
- Continue searching within a node budget (6M/cube): ~658,000.
- + inverse cube and permuted move orders: ~658,000 → ~672,000 with axis
  orientations added.
- Budget/allocation sweep (simulated offline): best config was main 5M,
  extras 5M, interleaved rounds in order inverse, axisR, inverse+orderB,
  axisF, orderB, orderC, cap 170M nodes → **685,593** (first submission).
- Rank-1 work: full-distance move ordering → 720,752 at equal nodes but
  90 s wall; single-table ordering key → same 720,752 in ~28 s; fixing
  round starvation (axis1 first) → 721,679; deep 20M axis1 round for the
  two worst cubes → **752,167** in ~34 s (cap 200M). A smaller cap (175M)
  drops back to 734,451, so the full cap is worth its wall time.

## Bugs found while building

- Permutation-coordinate unranking used the wrong factorial digit
  (`b % (i+1)` instead of `b % (n-i)`); caught by round-trip tests.
- FRtoBR must count its combination from the end (`fromEnd`), otherwise
  slice = 0 does not mean the slice edges are in the slice and phase 1
  never reaches the subgroup. Caught by a phase-1-only diagnostic (phase 1
  found the subgroup, phase 2 returned no solution because the merge index
  was out of range).

## Tests run

- Coordinate round-trips for every index of twist (2,187), flip (2,048),
  URtoUL/UBtoDF (1,320), FRtoBR (11,880) and URFtoDLF/URtoDF (20,160).
- Move-table consistency vs direct cubie application on 200 random cubes.
- Rotation helpers: round-trips and move-mapping checks for all orientations.
- Full runs on the practice set, scored with the kit's own checker; two
  runs byte-identical.

## What remains (resubmission, not part of this build)

- This improved version is NOT yet submitted: the live entry is the
  first version (submission 01a23101-21d7-72de-bc67-700cb831a726, commit
  550c9a2b, score 685,593 on practice). Publish the new `main.ts` to the
  public GitHub repo https://github.com/zenryumaken/rubiks-cube-solver
  (new commit on top of 550c9a2b; `.makefun/owner.json` and the repo About
  are already set and do not need redoing) and resubmit via the make.fun
  CLI before the deadline **2 Dec 19:00 WIB**.
- The final set is drawn after the deadline from a new drand round, so the
  final score will differ; the practice set is only an estimate. The entry
  is deterministic and inside the 60 s wall on practice (~34 s), with
  margin for a somewhat slower grader and a harder set.
