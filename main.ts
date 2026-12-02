// Rubik's Cube solver v3 (hybrid): Herbert Kociemba's two-phase algorithm,
// implemented from scratch in this file (cubie model, coordinates,
// move/pruning tables and the IDA* search). Two search cores share the
// tables:
//   solve()   — v2's core (practice 752,167), single-table ordering key,
//               ~4.3M nodes/s. Used for round A and all extra rounds.
//   solveFD() — full-distance ordering key with child-inherited distance:
//               finds shorter solutions per node (it found i007=16, which
//               the single-table core never reaches), but costs ~2x the CPU
//               per node, so it is only used for one 25M-node rescue search
//               on the worst cube left after the extra rounds.
// The extra rounds are v2's driver (maxLength 22); a maxLength=best-1 focus
// was tried and reverted — it lost i003=16. Total CPU here is ~48 s
// (170M single-table nodes + the 25M-node rescue), inside the 60 s wall.
// Deterministic: every cut-off is a node count, so two runs give
// byte-identical outputs. Plain JavaScript in a .ts file (Node strips
// nothing here); only node:fs / node:path are used. No network, no clock,
// no randomness.
//
// Input:  /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR), 10 instances i001..i010
// Output: /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR), moves separated
//         by spaces, half-turn metric.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ the cube

const FACES = 'URFDLB';
// The six face turns as cubie permutations / orientation changes.
// Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB; edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
// Facelet indices of each corner / edge (Kociemba facelet order U,R,F,D,L,B).
const F = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function newCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
// this = this * m (apply move m after this), corners / edges separately.
function cornerMultiply(c, m) {
  const cp = new Array(8); const co = new Array(8);
  for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = c.cp[from]; co[to] = (c.co[from] + m.co[to]) % 3; }
  c.cp = cp; c.co = co;
}
function edgeMultiply(c, m) {
  const ep = new Array(12); const eo = new Array(12);
  for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = c.ep[from]; eo[to] = (c.eo[from] + m.eo[to]) % 2; }
  c.ep = ep; c.eo = eo;
}
function turnFace(c, face) { const m = BASIC[face]; cornerMultiply(c, m); edgeMultiply(c, m); }
// Move number m = face*3 + power (power 0 quarter, 1 half, 2 counter-quarter).
function turnMove(c, m) { const face = (m / 3) | 0; for (let k = 0; k <= m % 3; k++) turnFace(c, face); }
function applyMoves(c, moves) { for (const m of moves) turnMove(c, m); return c; }
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function inverseCube(c) {
  const inv = newCube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}
function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = newCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invertMove = (m) => ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 2 ? 0 : 1);

/** The facelet string of a cube (Kociemba order, as cube.txt). */
function cubeToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// ------------------------------------------------------------------ rotations
// A relabelling of the faces: perm[old face] = new face, a proper rotation of
// the cube. The facelet string is relabelled block by block (each block's grid
// rotated by the 3D rotation) and letter by letter (a sticker's letter names
// the centre it belongs to, so letters follow the same permutation). A move on
// new face g is a move on old face inv[g], same power. Verified in development
// by round-trips and by checking that mapped move sequences agree.
const FACE_NORM = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };
const FACE_UP = { U: [0, 0, -1], D: [0, 0, 1], F: [0, 1, 0], B: [0, 1, 0], R: [0, 1, 0], L: [0, 1, 0] };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function rotateFacelets(s, perm) {
  const R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let f = 0; f < 6; f++) {
    const n = FACE_NORM[FACES[f]]; const nn = FACE_NORM[FACES[perm[f]]];
    for (let c = 0; c < 3; c++) if (n[c] !== 0) { const sgn = n[c]; for (let r = 0; r < 3; r++) R[r][c] = nn[r] * sgn; }
  }
  const applyRi = (v) => [0, 1, 2].map((c) => R[0][c] * v[0] + R[1][c] * v[1] + R[2][c] * v[2]);
  const out = new Array(54);
  for (let g = 0; g < 6; g++) {
    const f = perm.indexOf(g);
    const nG = FACE_NORM[FACES[g]]; const upG = FACE_UP[FACES[g]]; const rightG = cross3(upG, nG);
    const upF = FACE_UP[FACES[f]]; const rightF = cross3(upF, FACE_NORM[FACES[f]]);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const off = [0, 1, 2].map((k) => (1 - r) * upG[k] + (c - 1) * rightG[k]);
      const offOld = applyRi(off);
      const rp = 1 - dot3(offOld, upF); const cp = 1 + dot3(offOld, rightF);
      const oldLetter = s[9 * f + 3 * rp + cp];
      out[9 * g + 3 * r + c] = FACES[perm[FACES.indexOf(oldLetter)]];
    }
  }
  return out.join('');
}
// The two non-identity axis orientations: R becomes the U/D axis, F becomes it.
const AXIS_PERMS = [[4, 0, 2, 1, 3, 5], [5, 1, 0, 2, 4, 3]];

// ------------------------------------------------------------------ coordinates

const Cnk = (n, k) => {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
};
const factorial = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };

// Permutation coordinate of the cubies lo..hi inside perm (length N, values -1
// where a cubie is not one of them). Index = combination * (n!) + Lehmer code,
// combination in combinadic form. With fromEnd, the combination counts
// positions from the end of the array: then index 0 means the cubies sit in
// the last n positions (this is how the FRtoBR coordinate is defined, so its
// combination part, the "slice", is 0 exactly when the slice edges are in the
// slice). get/set are exact inverses of each other (verified in development by
// round-tripping every index of the small coordinates).
function permCoordGet(perm, lo, hi, fromEnd = false) {
  const N = perm.length; const n = hi - lo + 1;
  let a = 0; let rank = 0; const seq = [];
  if (fromEnd) {
    for (let j = N - 1; j >= 0; j--) {
      const v = perm[j];
      if (v >= lo && v <= hi) { a += Cnk(N - 1 - j, rank + 1); seq.unshift(v - lo); rank++; }
    }
  } else {
    for (let j = 0; j < N; j++) {
      const v = perm[j];
      if (v >= lo && v <= hi) { a += Cnk(j, rank + 1); seq.push(v - lo); rank++; }
    }
  }
  let b = 0;
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let v = 0; v < seq[i]; v++) if (!used[v]) smaller++;
    b = b * (n - i) + smaller;
    used[seq[i]] = true;
  }
  return a * factorial(n) + b;
}
function permCoordSet(perm, lo, hi, index, fromEnd = false) {
  const N = perm.length; const n = hi - lo + 1;
  const maxB = factorial(n);
  let b = index % maxB; let a = (index / maxB) | 0;
  // Unrank the permutation: factorial number system digits of b, matching
  // the Lehmer code in get (digit for position i is in 0..n-1-i).
  const ranks = new Array(n);
  for (let i = n - 1; i >= 0; i--) { ranks[i] = b % (n - i); b = (b / (n - i)) | 0; }
  const pool = []; for (let v = 0; v < n; v++) pool.push(v);
  // `our[i]` is the value at the i-th chosen position, in ascending order.
  const our = new Array(n);
  for (let i = 0; i < n; i++) our[i] = lo + pool.splice(ranks[i], 1)[0];
  for (let i = 0; i < N; i++) perm[i] = -1;
  if (fromEnd) {
    // Unrank the combination from the end: scan positions ascending, take
    // position j when C(N-1-j, remaining) fits in what is left of a.
    let x = n - 1; let k = 0;
    for (let j = 0; j < N; j++) {
      const c = Cnk(N - 1 - j, x + 1);
      if (a - c >= 0) { perm[j] = our[k++]; a -= c; x--; }
    }
  } else {
    // Unrank the combination: positions p_1 < ... < p_n with sum C(p_i, i) = a.
    const pos = new Array(n);
    for (let i = n; i >= 1; i--) {
      let p = N - 1;
      while (Cnk(p, i) > a) p--;
      pos[i - 1] = p; a -= Cnk(p, i);
    }
    for (let i = 0; i < n; i++) perm[pos[i]] = our[i];
  }
}
const twistGet = (c) => { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i]; return v; };
function twistSet(c, twist) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) { const o = twist % 3; twist = (twist / 3) | 0; c.co[i] = o; parity += o; }
  c.co[7] = (3 - (parity % 3)) % 3;
}
const flipGet = (c) => { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i]; return v; };
function flipSet(c, flip) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) { const o = flip % 2; flip = (flip / 2) | 0; c.eo[i] = o; parity += o; }
  c.eo[11] = (2 - (parity % 2)) % 2;
}
const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// ------------------------------------------------------------------ tables

const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE1 = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
// Phase 2 moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

const T = {};
function buildMoveTable(corners, setFn, getFn, size) {
  const table = new Int32Array(size * 18);
  const cube = newCube();
  const apply = corners ? cornerMultiply : edgeMultiply;
  for (let i = 0; i < size; i++) {
    setFn(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) { apply(cube, BASIC[j]); table[i * 18 + j * 3 + k] = getFn(cube); }
      apply(cube, BASIC[j]);
    }
  }
  return table;
}
function buildPruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  const queue = new Int32Array(size);
  queue[0] = 0;
  let head = 0;
  for (let depth = 0; done < size; depth++) {
    const end = done;
    while (head < end) {
      const i = queue[head++];
      for (let k = 0; k < moves.length; k++) {
        const j = next(i, moves[k]);
        if (table[j] === 255) { table[j] = depth + 1; queue[done++] = j; }
      }
    }
  }
  return table;
}
function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(true, twistSet, twistGet, N_TWIST);
  T.flip = buildMoveTable(false, flipSet, flipGet, N_FLIP);
  T.FRtoBR = buildMoveTable(false, (c, i) => permCoordSet(c.ep, 8, 11, i, true), (c) => permCoordGet(c.ep, 8, 11, true), N_FRtoBR);
  T.URFtoDLF = buildMoveTable(true, (c, i) => permCoordSet(c.cp, 0, 5, i), (c) => permCoordGet(c.cp, 0, 5), N_URFtoDLF);
  T.URtoDF = buildMoveTable(false, (c, i) => permCoordSet(c.ep, 0, 5, i), (c) => permCoordGet(c.ep, 0, 5), N_URtoDF);
  T.URtoUL = buildMoveTable(false, (c, i) => permCoordSet(c.ep, 0, 2, i), (c) => permCoordGet(c.ep, 0, 2), N_URtoUL);
  T.UBtoDF = buildMoveTable(false, (c, i) => permCoordSet(c.ep, 3, 5, i), (c) => permCoordGet(c.ep, 3, 5), N_UBtoDF);
  // Merge URtoUL + UBtoDF into URtoDF (positions 0..5 of the edges).
  T.merge = new Int32Array(336 * 336);
  const a = newCube(); const b = newCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      permCoordSet(a.ep, 0, 2, x);
      permCoordSet(b.ep, 3, 5, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : permCoordGet(b.ep, 0, 5);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = buildPruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1; const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = buildPruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1; const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = buildPruningTable(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2; const slice = ((i / 2) | 0) % N_SLICE2; const c = (i / 2 / N_SLICE2) | 0;
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = buildPruningTable(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2; const slice = ((i / 2) | 0) % N_SLICE2; const c = (i / 2 / N_SLICE2) | 0;
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ------------------------------------------------------------------ search

// Move order: faces in the given order, powers 0,1,2. NEXT1[last] lists the
// moves allowed after a move of face `last` (6 = none yet): no face twice
// running, opposite faces only in the order U D, R L, F B.
function makeNext(faceOrder) {
  const next1 = [];
  const next2 = [];
  for (let last = 0; last <= 6; last++) {
    const out1 = [];
    for (const face of faceOrder) {
      if (last !== 6 && (face === last || (last >= 3 && face === last - 3))) continue;
      for (let p = 0; p < 3; p++) out1.push(face * 3 + p);
    }
    next1.push(Int8Array.from(out1));
    const out2 = [];
    for (const m of MOVES2) {
      const face = (m / 3) | 0;
      if (last !== 6 && (face === last || (last >= 3 && face === last - 3))) continue;
      out2.push(m);
    }
    next2.push(Int8Array.from(out2));
  }
  return { next1, next2 };
}

/**
 * The shortest solution of `cube` found within `nodeBudget` search nodes and
 * `maxLength` moves: phase 1 by iterative deepening to the subgroup
 * <U, D, R2, F2, L2, B2>, then phase 2 inside the moves left. Deterministic:
 * the budget is counted in nodes, never in time. Returns {moves, nodes}.
 *
 * Unlike v2, a node never recomputes its own pruning distance: the parent
 * computes each candidate's FULL distance (the max of the two pruning
 * tables) once, stores it, and the child inherits it as `cur`. The full
 * distance also filters candidates (a candidate whose full distance already
 * exceeds the remaining depth is never visited) and orders them, in three
 * buckets: moves that lower the distance, then moves that keep it, then
 * moves that raise it.
 */
function solve(cube, { maxLength = 22, nodes: nodeBudget = 6000000, faceOrder = [0, 1, 2, 3, 4, 5] } = {}) {
  initTables();
  const { next1, next2 } = makeNext(faceOrder);
  const flip0 = flipGet(cube); const twist0 = twistGet(cube);
  const frtobr0 = permCoordGet(cube.ep, 8, 11, true); const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = permCoordGet(cube.cp, 0, 5);
  const urtoul0 = permCoordGet(cube.ep, 0, 2);
  const ubtodf0 = permCoordGet(cube.ep, 3, 5);
  const path = new Int8Array(64);
  let best = null; let bestLen = maxLength + 1;
  let spent = 0; let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  // Flat per-depth scratch for bucket-ordering candidates (one flat
  // typed array per field, depth*18 + k; flat arrays stay optimised, an
  // array of small arrays does not). orderMoves computes each candidate's
  // resulting pruning distance and coordinates, stores them in face order
  // and skips pruned moves. The caller tries them in three buckets: moves
  // that lower the distance, then moves that keep it, then moves that
  // raise it — the greedy-descent order that finds short solutions fast.
  const SM = new Int8Array(64 * 18), SD = new Int8Array(64 * 18);
  const SA = new Int32Array(64 * 18), SB = new Int32Array(64 * 18), SC = new Int32Array(64 * 18);
  const SE = new Int8Array(64 * 18);
  function orderMoves(next, depth, kind, a, b, c, d, togo) {
    const base = depth * 18;
    let n = 0;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      let dist; let a2; let b2; let c2; let e2 = 0;
      if (kind === 1) {
        a2 = T.flip[a * 18 + m]; b2 = T.twist[b * 18 + m];
        c2 = (T.FRtoBR[c * 24 * 18 + m] / 24) | 0;
        // Ordering key: sliceTwist alone (one pruning lookup). It is an
        // admissible lower bound on the phase-1 distance, so using it for
        // the skip check stays correct; the child's full dist1 check prunes
        // anything it lets through that the full bound would have caught.
        dist = T.sliceTwist[495 * b2 + c2];
      } else {
        a2 = T.URtoDF[a * 18 + m]; b2 = T.URFtoDLF[b * 18 + m]; c2 = T.FRtoBR[c * 18 + m]; e2 = PARITY_MOVE[d][m];
        dist = T.sliceURtoDFParity[(24 * a2 + c2) * 2 + e2];
      }
      if (dist > togo - 1) continue;
      SM[base + n] = m; SD[base + n] = dist; SA[base + n] = a2; SB[base + n] = b2; SC[base + n] = c2; SE[base + n] = e2; n++;
    }
    return n;
  }

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    const cur = dist2(urtodf, urftodlf, frtobr, parity);
    if (togo === 0) return cur === 0;
    if (cur > togo) return false;
    const next = next2[last];
    const n = orderMoves(next, depth, 2, urtodf, urftodlf, frtobr, parity, togo);
    const base = depth * 18;
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 0; k < n; k++) {
        const d = SD[base + k];
        if (pass === 0 && d >= cur) continue;
        if (pass === 1 && d !== cur) continue;
        if (pass === 2 && d <= cur) continue;
        const m = SM[base + k];
        path[depth] = m;
        if (phase2(depth + 1, togo - 1, SA[base + k], SB[base + k], SC[base + k], SE[base + k], (m / 3) | 0)) return true;
        if (stop) return false;
      }
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0; let frtobr = frtobr0; let parity = parity0;
    let urtoul = urtoul0; let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    if (urtodf < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    const cur = dist1(flip, twist, slice);
    if (togo === 0) {
      if (cur === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (cur > togo) return;
    const next = next1[last];
    const n = orderMoves(next, depth, 1, flip, twist, slice, 0, togo);
    const base = depth * 18;
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 0; k < n; k++) {
        const d = SD[base + k];
        if (pass === 0 && d >= cur) continue;
        if (pass === 1 && d !== cur) continue;
        if (pass === 2 && d <= cur) continue;
        const m = SM[base + k];
        path[depth] = m;
        phase1(depth + 1, togo - 1, SA[base + k], SB[base + k], SC[base + k], (m / 3) | 0);
        if (stop) return;
      }
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}
function solveFD(cube, { maxLength = 22, nodes: nodeBudget = 6000000, faceOrder = [0, 1, 2, 3, 4, 5] } = {}) {
  initTables();
  const { next1, next2 } = makeNext(faceOrder);
  const tFlip = T.flip, tTwist = T.twist, tFR = T.FRtoBR;
  const pST = T.sliceTwist, pSF = T.sliceFlip;
  const tUDF = T.URtoDF, tUDL = T.URFtoDLF;
  const pS2 = T.sliceURtoDFParity, pS3 = T.sliceURFtoDLFParity;
  const flip0 = flipGet(cube); const twist0 = twistGet(cube);
  const frtobr0 = permCoordGet(cube.ep, 8, 11, true); const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = permCoordGet(cube.cp, 0, 5);
  const urtoul0 = permCoordGet(cube.ep, 0, 2);
  const ubtodf0 = permCoordGet(cube.ep, 3, 5);
  const path = new Int8Array(64);
  let best = null; let bestLen = maxLength + 1;
  let spent = 0; let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  // Flat per-depth scratch for bucket-ordering candidates (one flat
  // typed array per field, depth*18 + k; flat arrays stay optimised, an
  // array of small arrays does not). orderMoves computes each candidate's
  // resulting pruning distance and coordinates, stores them in face order
  // and skips pruned moves. The caller tries them in three buckets: moves
  // that lower the distance, then moves that keep it, then moves that
  // raise it — the greedy-descent order that finds short solutions fast.
  const SM = new Int8Array(64 * 18), SD = new Int8Array(64 * 18);
  const SA = new Int32Array(64 * 18), SB = new Int32Array(64 * 18), SC = new Int32Array(64 * 18);
  const SE = new Int8Array(64 * 18);
  function orderMoves(next, depth, kind, a, b, c, d, togo) {
    const base = depth * 18;
    let n = 0;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      let dist; let a2; let b2; let c2; let e2 = 0;
      if (kind === 1) {
        b2 = tTwist[b * 18 + m];
        c2 = (tFR[c * 24 * 18 + m] / 24) | 0;
        a2 = tFlip[a * 18 + m];
        // Full phase-1 distance (max of both pruning tables) as the
        // ordering key; the child inherits it as `cur`, so it is computed
        // once per candidate instead of once per node entry. Finds shorter
        // solutions per node than the single-table key, but costs ~2x the
        // CPU per node, so it is only used for the rescue search below.
        const dT = pST[495 * b2 + c2];
        const dF = pSF[495 * a2 + c2];
        dist = dT > dF ? dT : dF;
      } else {
        a2 = tUDF[a * 18 + m]; b2 = tUDL[b * 18 + m]; c2 = tFR[c * 18 + m]; e2 = PARITY_MOVE[d][m];
        const d2a = pS2[(24 * a2 + c2) * 2 + e2];
        const d2b = pS3[(24 * b2 + c2) * 2 + e2];
        dist = d2a > d2b ? d2a : d2b;
      }
      if (dist > togo - 1) continue;
      SM[base + n] = m; SD[base + n] = dist; SA[base + n] = a2; SB[base + n] = b2; SC[base + n] = c2; SE[base + n] = e2; n++;
    }
    return n;
  }

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last, cur) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return cur === 0;
    if (cur > togo) return false;
    const next = next2[last];
    const n = orderMoves(next, depth, 2, urtodf, urftodlf, frtobr, parity, togo);
    const base = depth * 18;
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 0; k < n; k++) {
        const dd = SD[base + k];
        if (pass === 0 && dd >= cur) continue;
        if (pass === 1 && dd !== cur) continue;
        if (pass === 2 && dd <= cur) continue;
        const m = SM[base + k];
        path[depth] = m;
        if (phase2(depth + 1, togo - 1, SA[base + k], SB[base + k], SC[base + k], SE[base + k], (m / 3) | 0, SD[base + k])) return true;
        if (stop) return false;
      }
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0; let frtobr = frtobr0; let parity = parity0;
    let urtoul = urtoul0; let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    if (urtodf < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last, d2min)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last, cur) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (cur === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (cur > togo) return;
    const next = next1[last];
    const n = orderMoves(next, depth, 1, flip, twist, slice, 0, togo);
    const base = depth * 18;
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 0; k < n; k++) {
        const dd = SD[base + k];
        if (pass === 0 && dd >= cur) continue;
        if (pass === 1 && dd !== cur) continue;
        if (pass === 2 && dd <= cur) continue;
        const m = SM[base + k];
        path[depth] = m;
        phase1(depth + 1, togo - 1, SA[base + k], SB[base + k], SC[base + k], (m / 3) | 0, dd);
        if (stop) return;
      }
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6, dist1(flip0, twist0, slice0));
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

// ------------------------------------------------------------------ shortening

// Delete any window of 1..4 consecutive moves when the rest still solves the
// cube, and combine adjacent same-face moves. Repeats until no change.
function shorten(cube, moves) {
  let cur = moves.slice();
  const solves = (ms) => { const c = cloneCube(cube); applyMoves(c, ms); return isSolved(c); };
  let changed = true;
  while (changed) {
    changed = false;
    // Combine adjacent same-face moves.
    for (let i = 0; i + 1 < cur.length; i++) {
      const f1 = (cur[i] / 3) | 0; const f2 = (cur[i + 1] / 3) | 0;
      if (f1 !== f2) continue;
      const sum = ((cur[i] % 3) + 1 + (cur[i + 1] % 3) + 1) % 4;
      if (sum === 0) cur.splice(i, 2);
      else cur.splice(i, 2, f1 * 3 + (sum === 1 ? 0 : sum === 2 ? 1 : 2));
      changed = true; break;
    }
    if (changed) continue;
    for (let len = 1; len <= 4 && !changed; len++) {
      for (let i = 0; i + len <= cur.length; i++) {
        const cand = cur.slice(0, i).concat(cur.slice(i + len));
        if (solves(cand)) { cur = cand; changed = true; break; }
      }
    }
  }
  return cur;
}

// ------------------------------------------------------------------ driver

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Node budgets are the only cut-offs: the run is deterministic.
const BUDGET_MAIN = 5000000;
const BUDGET_DEEP = 20000000;
const BUDGET_EXTRA = 5000000;
const NODE_CAP = 170000000;
const ORDER_A = [0, 1, 2, 3, 4, 5];
const ORDER_B = [2, 0, 1, 5, 3, 4];
const ORDER_C = [1, 5, 0, 4, 2, 3];

let spentTotal = 0;
const ids = readdirSync(I).sort();
const cubes = [];
const bests = [];
const verify = (cube, ms) => { const c = cloneCube(cube); applyMoves(c, ms); return isSolved(c); };
for (const id of ids) {
  const cube = cubeFromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  cubes.push(cube);
  // Round A: primary orientation, keep searching for shorter within budget.
  let r = solve(cube, { maxLength: 22, nodes: BUDGET_MAIN, faceOrder: ORDER_A });
  spentTotal += r.nodes;
  if (r.moves === null) { r = solve(cube, { maxLength: 22, nodes: 30000000, faceOrder: ORDER_A }); spentTotal += r.nodes; }
  if (r.moves === null) { r = solve(cube, { maxLength: 24, nodes: 60000000, faceOrder: ORDER_A }); spentTotal += r.nodes; }
  if (r.moves === null) throw new Error(`no solution found for ${id}`);
  const best = shorten(cube, r.moves);
  if (!verify(cube, best)) throw new Error(`solution for ${id} does not solve the cube`);
  bests.push(best);
}
// Every candidate is verified against the original cube before it is kept,
// so a wrong frame mapping could only waste nodes, never a solution.
const invOf = (perm) => { const inv = [0, 0, 0, 0, 0, 0]; for (let f = 0; f < 6; f++) inv[perm[f]] = f; return inv; };
const solveAxis = (cube, perm, faceOrder, budget, maxLen) => {
  const inv = invOf(perm);
  const rcube = cubeFromFacelets(rotateFacelets(cubeToFacelets(cube), perm));
  const s = solve(rcube, { maxLength: maxLen, nodes: budget, faceOrder });
  spentTotal += s.nodes;
  return s.moves === null ? null : s.moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
};
const solveInverse = (cube, faceOrder, budget, maxLen) => {
  const s = solve(inverseCube(cube), { maxLength: maxLen, nodes: budget, faceOrder });
  spentTotal += s.nodes;
  return s.moves === null ? null : s.moves.reverse().map(invertMove);
};
const solvePlain = (cube, faceOrder, budget, maxLen) => {
  const s = solve(cube, { maxLength: maxLen, nodes: budget, faceOrder });
  spentTotal += s.nodes;
  return s.moves;
};
const solveAxisInverse = (cube, perm, faceOrder, budget, maxLen) => {
  const inv = invOf(perm);
  const rcube = cubeFromFacelets(rotateFacelets(cubeToFacelets(cube), perm));
  const s = solve(inverseCube(rcube), { maxLength: maxLen, nodes: budget, faceOrder });
  spentTotal += s.nodes;
  return s.moves === null ? null : s.moves.reverse().map(invertMove).map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
};
const solveAxisFD = (cube, perm, faceOrder, budget, maxLen) => {
  const inv = invOf(perm);
  const rcube = cubeFromFacelets(rotateFacelets(cubeToFacelets(cube), perm));
  const s = solveFD(rcube, { maxLength: maxLen, nodes: budget, faceOrder });
  return s.moves === null ? null : s.moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
};
const tryImprove = (idx, alt) => {
  if (alt !== null && alt.length < bests[idx].length) {
    const short = shorten(cubes[idx], alt);
    if (verify(cubes[idx], short)) bests[idx] = short;
  }
};
// Deep phase: the two worst cubes (20+ moves after round A) often hide a much
// shorter solution in another axis frame, but only a deep search finds it.
// Give them a 20M search in the F axis before the regular 5M rounds run
// (this is what fixes i002/i004 from 21 in v2's run; without it the rescue
// below wastes its one shot on them instead of the genuinely stuck i007).
{
  const deepOrder = ids.map((_, i) => i).sort((a, b) => bests[b].length - bests[a].length);
  let deepDone = 0;
  for (const idx of deepOrder) {
    if (deepDone >= 2) break;
    if (bests[idx].length < 20) break;
    if (spentTotal + BUDGET_DEEP > NODE_CAP) break;
    const alt = solveAxis(cubes[idx], AXIS_PERMS[1], ORDER_A, BUDGET_DEEP, bests[idx].length - 1);
    deepDone++;
    tryImprove(idx, alt);
  }
}
// Extra rounds: worst cubes first, interleaved across frames, maxLength 22
// (v2's driver — a maxLength=best-1 focus was tried and lost i003=16).
const roundFns = [
  (cube, maxLen) => solveAxis(cube, AXIS_PERMS[1], ORDER_A, BUDGET_EXTRA, maxLen),
  (cube, maxLen) => solveInverse(cube, ORDER_A, BUDGET_EXTRA, maxLen),
  (cube, maxLen) => solveAxis(cube, AXIS_PERMS[0], ORDER_A, BUDGET_EXTRA, maxLen),
  (cube, maxLen) => solveAxisInverse(cube, AXIS_PERMS[1], ORDER_A, BUDGET_EXTRA, maxLen),
  (cube, maxLen) => solveAxisInverse(cube, AXIS_PERMS[0], ORDER_A, BUDGET_EXTRA, maxLen),
  (cube, maxLen) => solvePlain(cube, ORDER_B, BUDGET_EXTRA, maxLen),
  (cube, maxLen) => solvePlain(cube, ORDER_C, BUDGET_EXTRA, maxLen),
];
for (const run of roundFns) {
  const order = ids.map((_, i) => i).sort((a, b) => bests[b].length - bests[a].length);
  let capped = false;
  for (const idx of order) {
    if (bests[idx].length <= 16) continue;
    if (spentTotal + BUDGET_EXTRA > NODE_CAP) { capped = true; break; }
    tryImprove(idx, run(cubes[idx], 22));
  }
  if (capped) break;
}
// Rescue: the worst cube left (usually i007/i009, stuck at 20) hides a much
// shorter solution that the single-table core never reaches. A 25M-node
// full-dist search in the F axis found i007=16 on the practice set (10M was
// not enough, and i009 finds nothing in this frame even at 25M, so only the
// single worst cube gets the rescue — ~14 s CPU for up to +22k score).
{
  const order = ids.map((_, i) => i).sort((a, b) => bests[b].length - bests[a].length);
  const idx = order[0];
  if (bests[idx].length > 16) {
    const alt = solveAxisFD(cubes[idx], AXIS_PERMS[1], ORDER_A, 25000000, bests[idx].length - 1);
    tryImprove(idx, alt);
  }
}
for (let i = 0; i < ids.length; i++) {
  mkdirSync(join(O, ids[i]), { recursive: true });
  writeFileSync(join(O, ids[i], 'solution.txt'), bests[i].map(moveName).join(' ') + '\n');
}
