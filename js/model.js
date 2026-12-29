// Reads a few facts from a block model: where its conveyor ports are, how much of its cells it fills, and which
// half-cell corners it reaches. The model's own surface is never kept.
import { DIRS, cross } from './orient.js';
import { hullFaces } from './shapes.js';

const utf8 = new TextDecoder();
class Reader {
  constructor(bytes) { this.b = bytes; this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); this.o = 0; }
  int() { const n = this.v.getInt32(this.o, true); this.o += 4; return n; }
  float() { const n = this.v.getFloat32(this.o, true); this.o += 4; return n; }
  half() { const h = this.v.getUint16(this.o, true), s = h >> 15 ? -1 : 1, e = h >> 10 & 31, m = h & 1023; this.o += 2; return e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * m / 1024; }
  text() { let n = 0, s = 0, c; do { c = this.v.getUint8(this.o++); n |= (c & 127) << s; s += 7; } while (c & 128); if (n < 0 || this.o + n > this.b.length) throw new Error('text'); const t = utf8.decode(this.b.subarray(this.o, this.o + n)); this.o += n; return t; }
}

// Name and start of every section, in file order.
async function sections(read) {
  const r = new Reader(await read(0, 65536)), out = [];
  r.text(); for (let n = r.int(); n > 0; n--) r.text();
  for (let n = r.int(); n > 0; n--) out.push({ tag: r.text(), at: r.int() });
  return out.sort((a, b) => a.at - b.at);
}
async function section(read, list, tag) {
  const i = list.findIndex(s => s.tag === tag); if (i < 0) return null;
  const r = new Reader(await read(list[i].at, list[i + 1]?.at)); r.text(); return r;
}
async function readDummies(read, list) {
  const r = await section(read, list, 'Dummies'), out = []; if (!r) return out;
  for (let n = r.int(); n > 0; n--) {
    const name = r.text(); r.o += 48; const position = [r.float(), r.float(), r.float()]; r.o += 4;
    for (let k = r.int(); k > 0; k--) { r.text(); r.text(); }
    out.push({ name, position });
  }
  return out;
}
async function readBounds(read, list) {
  const r = await section(read, list, 'BoundingBox'); if (!r) return null;
  const v = Array.from({ length: 6 }, () => r.float());
  return v.every(Number.isFinite) ? { lo: v.slice(0, 3), hi: v.slice(3) } : null;
}
async function readPoints(read, list, open, deep = 0) {
  const r = await section(read, list, 'Vertices');
  if (r) {
    const out = [];
    for (let n = r.int(); n > 0; n--) { const p = [r.half(), r.half(), r.half()], w = r.half(); out.push(p.map(v => v * w)); }
    if (out.length) return out;
  }
  // The game keeps the points of its own newer models in a file beside them.
  const g = open && deep < 2 && await section(read, list, 'GeometryDataAsset'); if (!g) return [];
  const next = await open(`${g.text()}.mwm`);
  return next ? readPoints(next, await sections(next), open, deep + 1) : [];
}

export function portsFrom(dummies, size, cubeSize) {
  const seen = new Set(), out = [];
  for (const { name, position } of dummies) {
    const n = name.toLowerCase();
    if (!n.startsWith('detector_conveyor') || n.includes('section')) continue;
    const p = position.map((v, i) => v / cubeSize + size[i] / 2); // 0..size
    let side, best = Infinity;
    for (const d in DIRS) {
      const a = DIRS[d].findIndex(x => x), gap = Math.abs(DIRS[d][a] > 0 ? size[a] - p[a] : p[a]);
      if (gap < best - 1e-3) { best = gap; side = d; }
    }
    if (!side) continue;
    const a = DIRS[side].findIndex(x => x);
    const cell = p.map((v, i) => Math.min(size[i] - 1, Math.max(0, i === a ? (DIRS[side][a] > 0 ? size[a] - 1 : 0) : Math.floor(v + 1e-3))));
    const id = `${cell}${side}`;
    if (!seen.has(id)) { seen.add(id); out.push({ cell, side, small: n.includes('small') }); }
  }
  return out;
}

const round = v => Math.round(v * 100) / 100 + 0;
const boundsOf = pts => ({ lo: [0, 1, 2].map(i => pts.reduce((m, p) => Math.min(m, p[i]), Infinity)), hi: [0, 1, 2].map(i => pts.reduce((m, p) => Math.max(m, p[i]), -Infinity)) });
// Keeps a block's shape to its own cells and gives it some thickness.
function boxForm(lo, hi, size) {
  const box = [lo.map((v, i) => Math.max(v, -size[i] / 2)), hi.map((v, i) => Math.min(v, size[i] / 2))];
  for (let i = 0; i < 3; i++) if (box[1][i] - box[0][i] < 0.04) { const m = Math.max(-size[i] / 2 + 0.02, Math.min(size[i] / 2 - 0.02, (box[0][i] + box[1][i]) / 2)); box[0][i] = m - 0.02; box[1][i] = m + 0.02; }
  return size.every((s, i) => box[0][i] < -s / 2 + 0.06 && box[1][i] > s / 2 - 0.06) ? undefined : { box: box.map(p => p.map(round)) };
}
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// The half-cell corners the points reach, as a solid or a thin plate, when that says more than a box does.
export function formFrom(points, size) {
  const cells = points.map(p => p.map((v, i) => Math.max(-size[i] / 2, Math.min(size[i] / 2, v)))), { lo, hi } = boundsOf(cells), box = boxForm(lo, hi, size), near = new Map();
  for (const p of cells) { const h = p.map((v, i) => Math.round((v + size[i] / 2) * 2) / 2 - size[i] / 2); if (h.every((v, i) => Math.abs(v - p[i]) < 0.16)) near.set(h.join(), h); }
  let pts = [...near.values()];
  // Only the ends of each row can be outer corners.
  for (let a = 0; a < 3; a++) { const rows = new Map(); for (const p of pts) { const k = p.filter((_, i) => i !== a).join(), r = rows.get(k); if (!r) rows.set(k, [p, p]); else { if (p[a] < r[0][a]) r[0] = p; if (p[a] > r[1][a]) r[1] = p; } } pts = [...new Set([...rows.values()].flat())]; }
  if (pts.length < 3 || pts.length > 60) return box;
  const b = boundsOf(pts), faces = hullFaces(pts);
  if (!faces.length || lo.some((v, i) => Math.abs(v - b.lo[i]) > 0.2 || Math.abs(hi[i] - b.hi[i]) > 0.2)) return box;
  const span = hi.map((v, i) => v - lo[i]), out = [...new Map(faces.flat().map(p => [p.join(), p])).values()];
  if (faces.length === 1) {
    const l = faces[0], n = [0, 0, 0]; for (let i = 1; i < l.length - 1; i++) cross(sub(l[i], l[0]), sub(l[i + 1], l[0])).forEach((v, k) => { n[k] += v / 2; });
    const flat = n.findIndex((v, i) => Math.abs(v) > 0.999 * Math.hypot(...n)), area = Math.hypot(...n);
    return flat >= 0 && area > 0.9 * span.filter((_, i) => i !== flat).reduce((t, v) => t * v, 1) ? box : { pts: out, thin: true };
  }
  const volume = faces.reduce((t, l) => { for (let i = 1; i < l.length - 1; i++) t += dot(l[0], cross(l[i], l[i + 1])) / 6; return t; }, 0);
  return volume < 0.9 * span.reduce((t, v) => t * v, 1) ? { pts: out } : box;
}

// Never throws: a model that cannot be read gives no ports and a block that fills its cells.
export async function modelFacts(read, def, open) {
  try {
    const list = await sections(read), g = def.grid === 'Large' ? 2.5 : 0.5, ports = portsFrom(await readDummies(read, list), def.size, g);
    if (ports.length) return { ports };
    let form;
    try {
      const pts = def.type === 'CubeBlock' ? (await readPoints(read, list, open)).filter(p => p.every(Number.isFinite)).map(p => p.map(v => v / g)) : [];
      const b = !pts.length && await readBounds(read, list);
      form = pts.length ? formFrom(pts, def.size) : b ? boxForm(b.lo.map(v => v / g), b.hi.map(v => v / g), def.size) : undefined;
    } catch { /* The ports still count. */ }
    return form ? { ports, form } : { ports };
  } catch { return { ports: [] }; }
}
