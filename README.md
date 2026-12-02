# Rubik's Cube solver v3

A Kociemba two-phase solver (from scratch, no dependencies) for the make.fun
bounty "Build the best Rubik's Cube solver".

- `main.ts` — the whole solver. Run with Node 22: `node /bot/main.ts`.
  Reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt` for all
  10 instances in one run, ~46 s CPU, deterministic (byte-identical runs).
- `LICENSE` — MIT.

Practice score **756,501** (kit checker), vs v2's 752,167. See
`BUILD_NOTES.md` for the design, the measurements, and the honest
assessment (small real improvement; wins 2 of 3 test sets).
