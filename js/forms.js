// Builds things out of armor blocks: ramps for angled drags, and round shapes made to a size.
import { DIRS, ORIENTATIONS, rotate, cross } from './orient.js';

const PIECES = ['Box', 'Slope', 'Slope2Base', 'Slope2Tip', 'InvCorner', 'Corner', 'CornerSquare'];
// The plain armor blocks of the same grid size and weight as `def`, by shape. Null when `def` is not armor.
export function armorSet(blocks, def) {
  if (!def || !/armor$/.test(def.category)) return null;
  const set = Object.fromEntries(PIECES.map(t => [t, blocks.find(b => b.topology === t && b.grid === def.grid && b.category === def.category)]));
  return PIECES.every(t => set[t]) ? set : null;
}

// Which block, turned which way, fills exactly these corners of a cell. Corners run from -1 to 1.
const known = new WeakMap(), solid = p => p.every(v => Math.abs(v) === 1), sign = pts => [...new Set(pts.map(p => p.map(v => v + 0).join()))].sort().join(' ');
function pieceFor(set, pts) {
  if (!known.has(set)) {
    const m = new Map();
    // The game lists extra points along the edges of some corner blocks; only their real corners count.
    for (const t of PIECES) for (const o of ORIENTATIONS) { const c = set[t].corners, k = sign((t.startsWith('Slope2') ? c : c.filter(solid)).map(p => rotate(o, p))); if (!m.has(k)) m.set(k, { key: set[t].key, f: o.f, u: o.u }); }
    known.set(set, m);
  }
  return known.get(set).get(sign(pts));
}
// Flat outlines in a cell, (along, up), that a slanted strip is made of: the pieces on its top side, then those under it.
const STRIP = {
  '1:1': { top: [[0, 0, [[-1, -1], [1, -1], [1, 1]]]], under: [[1, 0, [[-1, -1], [-1, 1], [1, 1]]]] },
  '2:1': { top: [[0, 0, [[-1, -1], [1, -1], [1, 0]]], [1, 0, [[-1, -1], [1, -1], [1, 1], [-1, 0]]]], under: [[2, 0, [[-1, -1], [1, 0], [1, 1], [-1, 1]]], [3, 0, [[-1, 0], [1, 1], [-1, 1]]]] },
  '1:2': { top: [[0, 0, [[-1, -1], [1, -1], [1, 1], [0, 1]]], [0, 1, [[0, -1], [1, -1], [1, 1]]]], under: [[1, 0, [[-1, -1], [0, 1], [-1, 1]]], [1, 1, [[-1, -1], [0, -1], [1, 1], [-1, 1]]]] },
};
// A flat outline stretched across the cell: `along` and `up` are grid directions, `flip` turns it around.
function across(outline, along, up) {
  const wide = cross(along, up);
  return outline.flatMap(([a, b]) => [1, -1].map(w => along.map((v, i) => v * a + up[i] * b + wide[i] * w)));
}
// A ramp of `steps` rises that starts in the cell `from`. `support` is the side of that cell that has something to hold on to:
// the ramp starts with a block from its top side or its under side, whichever has a whole face there.
export function ramp(set, from, { axis, side, run, rise, steps, support = 'Down' }) {
  const down = rise < 0, high = Math.abs(rise), { top, under } = STRIP[`${run}:${high}`], ahead = [0, 0, 0]; ahead[axis] = side;
  const along = down ? ahead.map(v => -v) : ahead, out = [];
  const hung = support === 'Up' || (!down && DIRS[support][axis] === -side), far = hung ? run : 0;
  // Laid out from the low end; a ramp going down starts at its high end.
  const put = (i, [a, b, outline]) => { const x = i * run + a, y = i * high + b, u = down ? steps * run + far - 1 - x : x - far, v = down ? y - (steps * high - 1) : y; out.push({ ...pieceFor(set, across(outline, along, DIRS.Up)), min: from.map((c, k) => c + ahead[k] * u + DIRS.Up[k] * v) }); };
  for (let i = 0; i < steps; i++) { if (i || !hung) top.forEach(q => put(i, q)); if (i < steps - 1 || hung) under.forEach(q => put(i, q)); }
  return out;
}

// How many steps of a ramp fit before its top side runs into something. `free` says whether a cell is.
export function rampRoom(from, { axis, side, run, rise, steps, support = 'Down' }, free) {
  const down = rise < 0, high = Math.abs(rise), hung = support === 'Up' || (!down && DIRS[support][axis] === -side), far = hung ? run : 0;
  for (let i = hung ? 1 : 0; i < steps; i++) for (const [a, b] of STRIP[`${run}:${high}`].top) {
    const u = down ? i * run + run - 1 - a + far : i * run + a - far, v = down ? -(i * high + high - 1 - b) : i * high + b, c = [...from]; c[axis] += side * u; c[1] += v;
    if (!free(c)) return i;
  }
  return steps;
}

export const SHAPE_MOST = 25000, SIDE_MOST = 400;
// Blocks of a round shape in a box of the given size, or { problem } in words. Kinds: round (a disc or tube), ball, dome.
export function makeShape(set, { kind, width, length, height, hollow, wall, smooth }) {
  if (!set) return { problem: 'A mod that is on changes the size of the armor blocks, so shapes cannot be made.' };
  const dims = [width, height, length];
  if (dims.some(n => !(n >= 1)) || (hollow && !(wall >= 1))) return { problem: 'Sizes start at 1 block.' };
  if ([...dims, ...(hollow ? [wall] : [])].some(n => !Number.isInteger(n))) return { problem: 'Use whole numbers of blocks.' };
  if (dims.some(n => n > SIDE_MOST)) return { problem: `The most is ${SIDE_MOST} blocks each way.` };
  const [w, h, l] = dims, flat = kind === 'round', at = (x, y, z) => (y * l + z) * w + x, box = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < w && y < h && z < l;
  // Says no to hopeless sizes at once, going by the blocks it must have at the very least, instead of working through millions of cells.
  const seen = (a, b, across) => a * b * Math.PI / 4 * (across < 8 ? 1 : 2), least = flat ? 0 : !hollow ? w * h * l * Math.PI / 6 : Math.max(kind === 'dome' ? seen(w, l, 1) : seen(w, l, h), kind === 'dome' ? 0 : Math.max(seen(w, h, l), seen(l, h, w)));
  if (least * 0.85 > SHAPE_MOST) return tooMany();
  // How far out a cell's middle is, 1 being the edge of a shape that is `in` smaller all round.
  const out = (x, y, z, by) => {
    const part = (v, n, half) => { const r = (half ? n : n / 2) - by, d = Math.abs(v + 0.5 - (half ? 0 : n / 2)); return r > 0 ? (d / r) ** 2 : d ? Infinity : 0; };
    return part(x, w) + part(z, l) + (flat ? 0 : part(y, h, kind === 'dome'));
  };
  const deep = flat ? 1 : h, full = new Uint8Array(w * deep * l), low = kind === 'dome' ? 0 : (deep - 1) >> 1;
  // Slopes fill the steps, so the round part starts a little smaller, unless that would cost it its full size.
  // The outermost cell on each side always counts, however coarse the shape is.
  const reach = by => Math.max(out(0, low, (l - 1) >> 1, by), out((w - 1) >> 1, low, 0, by), out((w - 1) >> 1, deep - 1, (l - 1) >> 1, by)), trim = smooth && reach(0.25) <= 1 ? 0.25 : 0, edge = Math.max(1, reach(trim)) + 1e-9;
  for (let y = 0; y < deep; y++) for (let z = 0; z < l; z++) for (let x = 0; x < w; x++) if (out(x, y, z, trim) <= edge) full[at(x, y, z)] = 1;
  const has = (x, y, z) => flat ? box(x, 0, z) && !!full[at(x, 0, z)] : kind === 'dome' && y < 0 ? has(x, 0, z) : box(x, y, z) && !!full[at(x, y, z)];
  const cells = [], near = flat ? [0] : [-1, 0, 1];
  const inner = (x, y, z) => { if (out(x, y, z, wall) > 1) return false; for (const a of [-1, 0, 1]) for (const b of near) for (const c of [-1, 0, 1]) if (!has(x + a, y + b, z + c)) return false; return true; };
  for (let y = 0; y < deep; y++) for (let z = 0; z < l; z++) for (let x = 0; x < w; x++) if (full[at(x, y, z)] && !(hollow && inner(x, y, z))) { cells.push([x, y, z, null]); if (cells.length * (flat ? h : 1) > SHAPE_MOST * 1.5) return tooMany(); }
  if (smooth) for (const c of flat ? smoothRing(set, w, l, has) : smoothBall(set, w, h, l, box, has)) cells.push(c);
  const cube = { key: set.Box.key, f: 'Forward', u: 'Up' }, items = [];
  if (cells.length * (flat ? h : 1) > SHAPE_MOST) return tooMany();
  for (let i = 0; i < (flat ? h : 1); i++) for (const [x, y, z, piece] of cells) items.push({ ...(piece ?? cube), min: [x, y + i, z] });
  return items;
}
const tooMany = () => ({ problem: `Too many blocks: the most is ${SHAPE_MOST.toLocaleString()} at once. Make it smaller or hollow.` });

// Fills the steps around a disc: long shallow slopes where a step is two or more blocks long, plain ones elsewhere.
function smoothRing(set, w, l, has) {
  const got = new Map(), full = (x, z) => has(x, 0, z), free = (x, z) => x >= 0 && z >= 0 && x < w && z < l && !full(x, z) && !got.has(`${x},${z}`);
  const [low, high] = STRIP['2:1'].top.map(p => p[2]), plain = STRIP['1:1'].top[0][2], notches = [];
  for (let x = 0; x < w; x++) for (let z = 0; z < l; z++) if (!full(x, z)) { const a = [1, -1].filter(d => full(x + d, z)), b = [1, -1].filter(d => full(x, z + d)); if (a.length === 1 && b.length === 1) notches.push([x, z, a[0], b[0]]); }
  const put = (x, z, outline, along, up) => got.set(`${x},${z}`, [x, 0, z, pieceFor(set, across(outline, along, up))]);
  for (const [x, z, a, b] of notches) {
    // A step can be stretched along x or along z if the next cell over is an empty one resting on the same edge.
    const alongX = free(x - a, z) && full(x - a, z + b), alongZ = free(x, z - b) && full(x + a, z - b);
    if (alongX && !alongZ) { put(x, z, high, [a, 0, 0], [0, 0, -b]); put(x - a, z, low, [a, 0, 0], [0, 0, -b]); }
    else if (alongZ && !alongX) { put(x, z, high, [0, 0, b], [-a, 0, 0]); put(x, z - b, low, [0, 0, b], [-a, 0, 0]); }
    else put(x, z, plain, [a, 0, 0], [0, 0, -b]);
  }
  return [...got.values()];
}
// Fills each empty cell on the surface with the block whose corners are the ones that touch the shape.
function smoothBall(set, w, h, l, box, has) {
  const out = [];
  for (let y = 0; y < h; y++) for (let z = 0; z < l; z++) for (let x = 0; x < w; x++) {
    if (has(x, y, z)) continue;
    const pts = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) if (has(x + a, y, z) || has(x, y + b, z) || has(x, y, z + c) || has(x + a, y + b, z) || has(x + a, y, z + c) || has(x, y + b, z + c) || has(x + a, y + b, z + c)) pts.push([a, b, c]);
    const piece = pts.length >= 4 && [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(d => has(x + d[0], y + d[1], z + d[2]) && (y + d[1] >= 0)) && pieceFor(set, pts);
    if (piece) out.push([x, y, z, piece]);
  }
  return out;
}
