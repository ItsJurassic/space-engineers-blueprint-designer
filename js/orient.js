// Directions and the 24 block orientations, following the game: Forward is -Z, Up is +Y, Right is +X.
export const DIRS = {
  Forward: [0, 0, -1], Backward: [0, 0, 1], Left: [-1, 0, 0], Right: [1, 0, 0], Up: [0, 1, 0], Down: [0, -1, 0],
};
const OPPOSITE = { Forward: 'Backward', Backward: 'Forward', Left: 'Right', Right: 'Left', Up: 'Down', Down: 'Up' };
const AXIS = { x: 0, y: 1, z: 2 };

export const opposite = d => OPPOSITE[d];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function dirOf(v) {
  for (const d in DIRS) if (DIRS[d][0] === v[0] && DIRS[d][1] === v[1] && DIRS[d][2] === v[2]) return d;
  throw new Error(`not a unit direction: ${v}`);
}

export const ORIENTATIONS = [];
for (const f in DIRS) for (const u in DIRS) if (u !== f && u !== OPPOSITE[f]) ORIENTATIONS.push({ f, u });

export const isOrientation = (f, u) => ORIENTATIONS.some(o => o.f === f && o.u === u);

// Turns a vector in the block's own axes into grid axes.
export function rotate({ f, u }, v) {
  const F = DIRS[f], U = DIRS[u], R = cross(F, U);
  return [0, 1, 2].map(i => R[i] * v[0] + U[i] * v[1] - F[i] * v[2]);
}
export const rotateDir = (o, d) => dirOf(rotate(o, DIRS[d]).map(x => x + 0));

export const compose = (outer, inner) => ({ f: rotateDir(outer, inner.f), u: rotateDir(outer, inner.u) });

export function rotateAround(o, axis, quarterTurns) {
  const a = AXIS[axis], b = (a + 1) % 3, c = (a + 2) % 3;
  const turn = v => { const r = [...v]; r[b] = -v[c]; r[c] = v[b]; return r.map(x => x + 0); };
  let f = DIRS[o.f], u = DIRS[o.u];
  for (let i = ((quarterTurns % 4) + 4) % 4; i > 0; i--) { f = turn(f); u = turn(u); }
  return { f: dirOf(f), u: dirOf(u) };
}

export const rotatedSize = (o, size) => rotate(o, size).map(Math.abs);

export function cellsOf(min, size, o) {
  const s = rotatedSize(o, size), out = [];
  for (let x = 0; x < s[0]; x++) for (let y = 0; y < s[1]; y++) for (let z = 0; z < s[2]; z++) out.push([min[0] + x, min[1] + y, min[2] + z]);
  return out;
}

export function localToWorldCell(o, size, min, c) {
  const s = rotatedSize(o, size);
  const r = rotate(o, c.map((x, i) => x - (size[i] - 1) / 2));
  return r.map((x, i) => Math.round(x + (s[i] - 1) / 2) + min[i]);
}
