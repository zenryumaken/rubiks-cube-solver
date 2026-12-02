# Rubik's Cube solver v3 — build notes

## What it is

A hybrid of two search cores sharing one set of Kociemba two-phase tables
(cubie model, coordinates, move/pruning tables, IDA* — all implemented from
scratch in `main.ts`, no dependencies):

- `solve()` — v2's core, single-table ordering key, ~4.3M nodes/s. Used for
  round A and all extra rounds.
- `solveFD()` — full-distance ordering key (max of both pruning tables) with
  child-inherited distance. Finds shorter solutions per node — it found
  i007=16, which the single-table core never reaches — but costs ~2x the CPU
  per node, so it is used for exactly one 25M-node rescue search on the worst
  cube left after the extra rounds.

## Driver

1. Round A: 5M nodes/cube, primary orientation, maxLength 22.
2. Deep: the two worst cubes (20+ moves) get a 20M-node search in the F axis.
3. Extra rounds: v2's seven frames (F axis, inverse, U axis, F-axis inverse,
   U-axis inverse, two permuted move orders), 5M nodes each, worst cubes
   first, maxLength 22, until the 170M-node cap.
4. Rescue: the single worst cube left gets a 25M-node full-dist search in
   the F axis, maxLength = best − 1.

Total CPU here is ~46 s (170M single-table nodes + the 25M-node rescue),
inside the 60 s wall. Every cut-off is a node count, so two runs are
byte-identical (verified: `diff -r` clean, and the kit grader's L1 regrade
reproduced byte for byte).

## What was tried and reverted (so nobody re-tries it blind)

- **Full-dist core as the main core** (first v3 attempt): round A scored
  670k vs v2's 658k at equal nodes, and the full run reached 757,857 — but
  it cost ~179 s CPU for 320M nodes (~1.7M nodes/s vs ~4.3M/s), far over the
  wall. The per-node cost of computing both pruning distances for every
  candidate outweighs the better ordering. Reverted to the single-table core
  for the bulk of the work; the full-dist core survives only as the rescue.
- **maxLength = best − 1 in the extra rounds**: lost i003=16 (it stayed 18)
  and scored 739,312 at a 200M cap. Reverted to maxLength 22 (v2's driver).
- **NODE_CAP 140M**: starved the extra rounds so badly that i004 never left
  21 and the rescue wasted its one shot on it (it did find i004=15, but
  i007 stayed 20). Restoring the deep phase + raising the cap to 170M fixed
  the targeting: the rescue now lands on the genuinely stuck cube.

## Results (kit checker, `dev/score.mjs`)

| set | v3 | v2 | diff |
|-----|--------|--------|------|
| practice | **756,501** | 752,167 | **+4,334** |
| fresh1 (seed f3080c99…) | **710,597** | 705,736 | **+4,861** |
| fresh2 (seed 4d52d9e2…) | 707,695 | **712,556** | −4,861 |
| mean of the three | 724,931 | 723,486 | **+1,445** |

Practice lengths v3: [16,18,18,15,17,19,16,19,20,20] (avg 17.8 moves).
Practice lengths v2: [16,18,16,15,17,19,20,19,20,19] (avg 17.9 moves).

Kit grader (`grade-local --driver process`): score 756,501, eligible
(ranked yes, prize yes), executions 45.1 s / 44.6 s of the 60 s wall,
L1 regrade reproduced byte for byte. Entry size 37,691 bytes (1 file),
well under 1 MiB.

## Honest assessment

This is a **small, real improvement, not a breakthrough**. The rescue is a
genuine mechanism (it reliably finds a much shorter solution for the worst
cube — i007 20→16 on practice, and it helped i004 on fresh1), but its CPU
cost means fewer extra-round nodes, which costs 1 move on 1–2 other cubes.
Net: v3 wins 2 of 3 sets by ~4–5k and loses the third by the same amount.
It strictly beats v2 on practice (the resubmission criterion) and on the
fresh-set mean, with the same timeout risk profile as v2 (~46 s CPU).
If the final draw happens to be a set where the rescue doesn't pay off
(like fresh2), v3 can score slightly below v2; on average it scores
slightly above.

## Reproduce

```
# practice
MAKEFUN_INPUT_DIR=kit/practice/input MAKEFUN_OUTPUT_DIR=/tmp/v3out node v3/main.ts
node dev/score.mjs /tmp/v3out
# fresh sets (seeds in dev/fresh1_seed.txt, dev/fresh2_seed.txt)
MAKEFUN_INPUT_DIR=dev/fresh1/input MAKEFUN_OUTPUT_DIR=/tmp/v3f1 node v3/main.ts
node dev/score.mjs /tmp/v3f1 dev/fresh1
# kit grader
node kit/cli/makefun.mjs grade-local --kit kit --bot v3 --driver process
```
