# Rubik's Cube solver — make.fun bounty entry

A two-phase (Kociemba) Rubik's Cube solver, written from scratch in this
repository as a single `main.ts` (plain JavaScript, Node 22, no dependencies,
no network, no clock, no randomness). It solves a set of 10 scrambled cubes
in one run.

## Usage

```
MAKEFUN_INPUT_DIR=<input> MAKEFUN_OUTPUT_DIR=<output> node main.ts
```

Without the environment variables it reads `/input/<id>/cube.txt` and writes
`/output/<id>/solution.txt` (UTF-8, moves separated by spaces, half-turn
metric), creating the output directories itself. The grader runs it as
`node /bot/main.ts` on Node 22, one wall budget of 60 s for the whole set.

## How it works

- Cubie model (corner/edge permutation + orientation) with coordinates:
  corner twist (2,187), edge flip (2,048), FR-to-BR slice (11,880), corner
  URF-to-DLF (20,160), edge UR-to-DF (20,160) and the two half-coordinates
  merged into it. Move tables and pruning tables are built at run time from
  the cubie definitions (about 1.5 s), so nothing large is shipped.
- Phase 1: iterative-deepening search to the subgroup
  `<U, D, R2, F2, L2, B2>` (edges and corners oriented, slice edges in the
  slice), guided by the slice/flip and slice/twist pruning tables.
- Phase 2: iterative-deepening search inside the subgroup, guided by the two
  parity pruning tables.
- The search keeps looking for shorter solutions inside a deterministic
  **node budget** (never the wall clock, so two runs give byte-identical
  outputs), then tries independent searches for the cubes that are still
  long: the inverse cube, the other two axis orientations (a different U/D
  axis changes the two-phase subgroup), and permuted move orders. At every
  search node the candidate moves are tried in buckets by their resulting
  pruning distance (lowering first), which finds short solutions with far
  fewer nodes than a fixed move order. The two worst cubes first get a
  deep 20M-node search in the alternate axis, where a short solution often
  hides. Every candidate is verified by applying it to the cube before it
  is kept, and a shortening pass deletes any window of moves that still
  solves the cube.

## Practice result (kit practice set, scored with the kit's own checker)

- **Score 752,167** (mean 752.2 points per cube). House baseline is
  ~564,967, so this beats it by ~33%.
- Lengths: i001 16, i002 18, i003 16, i004 15, i005 17, i006 19, i007 20,
  i008 19, i009 20, i010 19 (average 17.9; par values 14–16).
- Wall time ~34 s on the development machine for the whole set (limit 60 s).
- Two runs produce byte-identical outputs.

## Files

- `main.ts` — the whole solver (30,199 bytes).
- `LICENSE` — MIT, copied byte-for-byte from the kit's starter (counts 0
  bytes toward the 1 MiB entry limit, as a starter file does).
- `README.md`, `BUILD_NOTES.md` — this file and the build notes.

Total entry size is well under the 1 MiB limit.
