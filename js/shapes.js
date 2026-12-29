// Builds the drawn shape of a block, in cells, around the middle of its box. No game models are used.
import { DIRS, cross } from './orient.js';
import { CATEGORIES as CATEGORY_COLOR } from './catalog.js';

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const same = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-3;

// Flat faces of a convex solid, each a loop of points running anticlockwise seen from outside. Points in one plane give one face.
export function hullFaces(points) {
  const faces = [];
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) for (let k = j + 1; k < points.length; k++) {
    const c = cross(sub(points[j], points[i]), sub(points[k], points[i]));
    if (Math.hypot(...c) < 1e-6) continue;
    let n = unit(c), d = dot(n, points[i]);
    const s = points.map(p => dot(n, p) - d);
    if (s.some(v => v > 1e-3)) { if (s.some(v => v < -1e-3)) continue; n = n.map(v => -v); d = -d; }
    if (faces.length && s.every(v => Math.abs(v) < 1e-3)) continue; // All points in one plane: one face is enough.
    if (faces.some(f => same(f.n, n) && Math.abs(f.d - d) < 1e-3)) continue;
    const on = points.filter((_, x) => Math.abs(s[x]) < 1e-3), mid = [0, 1, 2].map(a => on.reduce((t, p) => t + p[a], 0) / on.length);
    const u = unit(sub(on.find(p => !same(p, mid)), mid)), v = cross(n, u);
    let loop = on.filter(p => !same(p, mid)).map(p => ({ p, a: Math.atan2(dot(sub(p, mid), v), dot(sub(p, mid), u)) })).sort((a, b) => a.a - b.a).map(x => x.p);
    // Drop points inside the face or in the middle of an edge.
    for (let x = 0; x < loop.length;) {
      const p = loop[x], turn = dot(n, cross(sub(p, loop.at(x - 1)), sub(loop[(x + 1) % loop.length], p)));
      if (turn > 1e-6) x++; else { loop.splice(x, 1); x = 0; }
    }
    faces.push({ n, d, loop });
  }
  return faces.map(f => f.loop);
}

// Shapes with an inward crease: the crease runs a-b, and c and d are the outer corners on either side of it.
const CREASE = {
  CornerSquareInverted: [[-1, 1, -1], [1, -1, 1], [-1, 1, 1], [1, 1, -1]],
  SquareSlopedCornerTipInv: [[-1, 0, -1], [1, -1, 1], [-1, 0, 1], [1, 0, -1]],
  RaisedSlopedCorner: [[1, 0, -1], [-1, 0, 1], [-1, 1, -1], [1, 0, 1]],
};
function armorFaces(def) {
  const crease = CREASE[def.topology], faces = hullFaces(def.corners);
  if (!crease) return faces;
  const [a, b, c, d] = crease, rest = def.corners.filter(p => !crease.some(q => same(p, q)));
  // Turn the triangle so the solid's other corners are behind it.
  const tri = (p, q, r) => { const n = cross(sub(q, p), sub(r, p)); return rest.reduce((t, x) => t + dot(n, sub(x, p)), 0) > 0 ? [p, r, q] : [p, q, r]; };
  return [...faces.filter(f => !f.every(p => crease.some(q => same(p, q)))), tri(a, b, c), tri(a, b, d)];
}

function build(loops) {
  const positions = [], normals = [], edges = [], seen = new Set(), key = p => p.map(v => v.toFixed(3)).join();
  for (const l of loops) {
    const n = unit(cross(sub(l[1], l[0]), sub(l[2], l[0])));
    for (let i = 1; i < l.length - 1; i++) for (const p of [l[0], l[i], l[i + 1]]) { positions.push(...p); normals.push(...n); }
    l.forEach((p, i) => { const q = l[(i + 1) % l.length], k = [key(p), key(q)].sort().join('|'); if (!seen.has(k)) { seen.add(k); edges.push(...p, ...q); } });
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), edges: Float32Array.from(edges) };
}
// A flat plate around one loop, kept inside the block's cells.
function plate(loop, size) {
  const n = unit(cross(sub(loop[1], loop[0]), sub(loop[2], loop[0]))), t = 0.03;
  // On the block's outer side the plate goes inward; elsewhere it straddles the plane.
  const edge = [0, 1, 2].findIndex(i => Math.abs(n[i]) > 0.999 && Math.abs(Math.abs(loop[0][i]) - size[i] / 2) < 1e-3), shift = edge < 0 ? 0 : -Math.sign(loop[0][edge] * n[edge]) * t;
  const at = s => loop.map(p => p.map((v, i) => Math.max(-size[i] / 2, Math.min(size[i] / 2, v + n[i] * (shift + s * t))))), top = at(1), low = at(-1);
  return [top, [...low].reverse(), ...loop.map((_, i) => { const j = (i + 1) % loop.length; return [low[i], low[j], top[j], top[i]]; })];
}
const boxLoops = h => hullFaces([-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x * h[0], y * h[1], z * h[2]]))));

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const FLAME = [[0.8, 0.96, 1], [0.25, 0.68, 1]], RIM = [0.09, 0.1, 0.12], FRONT = [1, 1, 1], PORT = [1, 0.8, 0.1];

const cache = new WeakMap();
export function shapeOf(def) {
  if (cache.has(def)) return cache.get(def);
  const none = { positions: new Float32Array(0), normals: new Float32Array(0), colors: new Float32Array(0) };
  let shape;
  if (def.corners) shape = { ...build(armorFaces(def).map(l => l.map(p => p.map(v => v / 2)))), marks: none };
  else if (def.form?.pts) {
    const faces = hullFaces(def.form.pts), loops = def.form.thin ? plate(faces[0], def.size) : faces, body = build(loops), pos = [], nor = [], col = [];
    if (!/armor/.test(def.category)) for (const l of loops.slice(0, def.form.thin ? 2 : undefined)) {
      const n = unit(cross(sub(l[1], l[0]), sub(l[2], l[0]))), mid = [0, 1, 2].map(i => l.reduce((t, p) => t + p[i], 0) / l.length), inner = l.map(p => p.map((v, i) => mid[i] + (v - mid[i]) * 0.8 + n[i] * 0.012));
      for (let i = 1; i < inner.length - 1; i++) for (const p of [inner[0], inner[i], inner[i + 1]]) { pos.push(...p); nor.push(...n); col.push(...rgb(CATEGORY_COLOR[def.category] ?? '#c9cdd2')); }
    }
    shape = { ...body, marks: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), colors: Float32Array.from(col) } };
  } else {
    const box = def.form?.box ?? [def.size.map(n => 0.05 - n / 2), def.size.map(n => n / 2 - 0.05)], half = box[0].map((v, i) => (box[1][i] - v) / 2), centre = box[0].map((v, i) => (box[1][i] + v) / 2), pos = [], nor = [], col = [];
    const armor = /armor/.test(def.category);
    const poly = (loop, c, flat) => { const n = flat ?? unit(cross(sub(loop[1], loop[0]), sub(loop[2], loop[0]))); for (let i = 1; i < loop.length - 1; i++) for (const p of [loop[0], loop[i], loop[i + 1]]) { pos.push(...p); nor.push(...n); col.push(...c); } };
    // Points on a side: a right and an up axis, and a height above the body.
    const wall = side => { const n = DIRS[side], u = Math.abs(n[1]) ? [n[1], 0, 0] : [n[2], 0, -n[0]], v = cross(n, u); return { n, u, v, at: (x, y, lift, mid = [0, 0, 0]) => [0, 1, 2].map(i => mid[i] + centre[i] + u[i] * x + v[i] * y + (n[i] ? n[i] * (half[i] + lift) : 0)), w: Math.abs(dot(u, half)), h: Math.abs(dot(v, half)) }; };
    const color = rgb(CATEGORY_COLOR[def.category] ?? '#c9cdd2');
    if (!armor) for (const side in DIRS) {
      const s = wall(side), w = s.w * 0.72, h = s.h * 0.72;
      poly([[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => s.at(x, y, 0.012)), color, s.n);
    }
    const f = wall('Forward'), r = Math.min(f.w, f.h) * 0.6;
    if (def.type === 'Thrust') {
      const ring = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8) * r, Math.sin(i * Math.PI / 8) * r]);
      // A nozzle rim with a flame coming out of it, so the exhaust side shows from any angle.
      const long = Math.min(3, Math.max(1.1, r * 3.2)), hoop = (k, lift) => ring.map(([x, y]) => f.at(x * k, y * k, lift));
      poly(hoop(1.45, 0.024), RIM, f.n);
      // Arrows along the sides point the way the ship is pushed.
      for (const side of ['Up', 'Down', 'Left', 'Right']) {
        const n = DIRS[side], w = cross(n, [0, 0, 1]), long = half[2] * 0.62, wide = Math.min(Math.abs(dot(w, half)) * 0.55, long), top = Math.abs(dot(n, half)) + 0.024;
        const at = (a, b) => centre.map((v, i) => v + n[i] * top + w[i] * b * wide + (i === 2 ? a * long : 0));
        poly([at(1, 0), at(0.1, 1), at(0.1, -1)], FRONT, n);
        poly([at(0.1, -0.38), at(0.1, 0.38), at(-1, 0.38), at(-1, -0.38)], FRONT, n);
      }
      const hoops = [hoop(1.05, 0.03), hoop(0.95, long * 0.35), hoop(0.03, long)];
      hoops.slice(1).forEach((b, n) => { const a = hoops[n]; a.forEach((p, i) => { const j = (i + 1) % 16; poly([p, a[j], b[j], b[i]], FLAME[n]); }); });
    } else if (!armor) poly([[-r, -r * 0.6], [r, -r * 0.6], [0, r]].map(([x, y]) => f.at(x, y, 0.024)), FRONT, f.n);
    for (const p of def.ports) {
      const s = wall(p.side), mid = p.cell.map((v, i) => DIRS[p.side][i] ? 0 : v - (def.size[i] - 1) / 2), R = p.small ? 0.2 : 0.36, q = R * 0.6;
      const ring = k => Array.from({ length: 12 }, (_, i) => s.at(Math.cos(i * Math.PI / 6) * k, Math.sin(i * Math.PI / 6) * k, 0.04, mid));
      const a = ring(R), b = ring(q);
      a.forEach((x, i) => { const j = (i + 1) % 12; poly([x, a[j], b[j], b[i]], PORT, s.n); });
    }
    shape = { ...build(boxLoops(half).map(l => l.map(p => p.map((v, i) => v + centre[i])))), marks: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), colors: Float32Array.from(col) } };
  }
  cache.set(def, shape);
  return shape;
}
