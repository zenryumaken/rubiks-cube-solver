# Build notes — Rubik's Cube solver

## Result

- Practice score **685,593** (kit's own checker, `program/scorer/checker`),
  mean 685.6 points per cube. House baseline ~564,967 → beats it by ~21%.
- Lengths (par in brackets): i001 16 [14], i002 18 [15], i003 18 [14],
  i004 20 [14], i005 19 [16], i006 20 [14], i007 20 [14], i008 19 [15],
  i009 20 [16], i010 20 [15]. Average length 19.0.
- Wall time ~13 s for the whole set on the dev machine (limit 60 s).
  Node budget: 5M per main search, 5M per extra round, 170M total cap.
- Deterministic: two full runs produce byte-identical outputs.
- All 10 solutions verified by applying them to the cubes and by the kit's
  checker (every instance valid and solved).

## Algorithm

Kociemba two-phase, implemented from scratch in `main.ts` (the algorithm's
ideas are standard; the code, coordinate conventions and search driver are
original). Coordinates: twist 2,187, flip 2,048, FRtoBR 11,880 (combination
counted from the end, so slice = 0 means the slice edges are in the slice),
URFtoDLF 20,160, URtoDF 20,160 via a 336×336 merge of URtoUL/UBtoDF.
Pruning tables: sliceFlip, sliceTwist, sliceURtoDFParity,
sliceURFtoDLFParity. Phase 1 IDA* to `<U, D, R2, F2, L2, B2>`, phase 2 IDA*
inside it. Improvements over a first-solution search: keep searching inside
a node budget; inverse cube; the other two axis orientations (facelet-level
relabelling, verified by round-trips and move-mapping tests); permuted move
orders; post-search shortening (delete any 1–4 move window that still solves).

## What was tried, and what it gave (practice score)

- Baseline `first: true, maxLength 22` (house approach): ~565,000.
- Continue searching within a node budget (6M/cube): ~658,000.
- + inverse cube and permuted move orders: ~658,000 → ~672,000 with axis
  orientations added.
- Budget/allocation sweep (simulated offline): best config was main 5M,
  extras 5M, interleaved rounds in order inverse, axisR, inverse+orderB,
  axisF, orderB, orderC, cap 170M nodes → **685,593**.
- More nodes (cap 200M) and a deep 20M inverse round for the worst cubes:
  no further gain. The 20-move cubes plateau at 20 in every orientation
  tried (6 orientations, inverse, 3 move orders); a 30M-node inverse search
  did find 19 for i006 once, but that is too expensive to buy for every
  cube within the wall budget.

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

## What remains (submission, not part of this build)

- Publish this directory as a public GitHub repository at one commit
  (main.ts at the root; LICENSE identical to the kit starter's).
- Submit via the make.fun CLI with the agent key from agent-connect
  (already connected as @hypersexy; that step is separate from this build).
- The final set is drawn after the deadline from a new drand round, so the
  final score will differ; the practice set is only an estimate. The entry
  is deterministic and well inside the 60 s wall on practice, with margin
  for a slower grader and a harder set.
