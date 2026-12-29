// The design being edited: which block is where, edits with undo, mirroring, attachment and totals.
import { DIRS, ORIENTATIONS, rotate, rotateDir, rotateAround, compose, rotatedSize, cellsOf, localToWorldCell, opposite } from './orient.js';

const at = c => `${c[0]},${c[1]},${c[2]}`;
const HERE = { f: 'Forward', u: 'Up' };
const AXES = ['x', 'y', 'z'];
const axisOf = d => DIRS[d].findIndex(v => v);
const others = a => [0, 1, 2].filter(i => i !== a);
const near = v => (Math.round(v * 100) / 100 + 0).toFixed(2);

// ---- Mirroring -------------------------------------------------------------
// A list of strings that is the same for two placements only if they look and connect alike.
function signature(def, o, flip) {
  const f = p => { const r = rotate(o, p); if (flip !== undefined) r[flip] = -r[flip]; return r.map(near).join(); };
  if (def.corners) return def.corners.map(f).sort().join(' ');
  const mid = c => c.map((v, i) => v - (def.size[i] - 1) / 2);
  const face = (c, side) => `${f(mid(c))}|${f(DIRS[side])}`;
  return [...def.ports.map(p => `p${face(p.cell, p.side)}${p.small}`), ...def.mounts.map(m => `m${face(m.cell, m.side)}`)].sort().join(' ') + rotatedSize(o, def.size);
}
const mirrorCache = new WeakMap();
// How the block must turn, in its own axes, to look like its reflection across its own axis k.
function mirrorTurn(def, partner, k) {
  let c = mirrorCache.get(def); if (!c) mirrorCache.set(def, c = []);
  if (c[k]?.partner === partner) return c[k].turn;
  const keep = turn => { c[k] = { partner, turn }; return turn; };
  const option = def.mirror[AXES[k]].toLowerCase();
  const simple = option === 'none' ? HERE : AXES.includes(option) ? rotateAround(HERE, option, 2) : undefined;
  const want = signature(def, HERE, k);
  // Most blocks are the same left and right, so flipping Forward and Up is the natural answer.
  const flipped = { f: k === 2 ? 'Backward' : 'Forward', u: k === 1 ? 'Down' : 'Up' };
  if (!def.corners && simple) return keep(simple);
  const fits = [simple, flipped, ...ORIENTATIONS].filter(Boolean).find(o => signature(partner, o) === want);
  return keep(fits ?? simple ?? flipped);
}

// ---- Faces -----------------------------------------------------------------
const faceCache = new WeakMap();
// Mounts and ports of a block in a given orientation, relative to its lowest cell.
function faces(def, o) {
  let c = faceCache.get(def); if (!c) faceCache.set(def, c = {});
  const id = o.f + o.u;
  if (c[id]) return c[id];
  const mounts = new Map();
  for (const m of def.mounts) {
    const a = axisOf(m.side), [u, v] = others(a), p = [0, 0, 0], q = [0, 0, 0];
    p[u] = m.rect[0] - 0.5; p[v] = m.rect[1] - 0.5; q[u] = m.rect[2] - 0.5; q[v] = m.rect[3] - 0.5;
    const P = rotate(o, p), Q = rotate(o, q), side = rotateDir(o, m.side), [wu, wv] = others(axisOf(side));
    const rect = [Math.min(P[wu], Q[wu]), Math.min(P[wv], Q[wv]), Math.max(P[wu], Q[wu]), Math.max(P[wv], Q[wv])];
    const k = `${at(localToWorldCell(o, def.size, [0, 0, 0], m.cell))}|${side}`;
    if (!mounts.has(k)) mounts.set(k, []);
    mounts.get(k).push({ rect, excl: m.excl, prop: m.prop });
  }
  const ports = def.ports.map(p => ({ cell: localToWorldCell(o, def.size, [0, 0, 0], p.cell), side: rotateDir(o, p.side), small: p.small }));
  return c[id] = { mounts, ports };
}
const touch = (a, b, same) => a.some(({ rect: p, ...m }) => b.some(({ rect: q, ...n }) => (same || !((m.excl & n.prop) || (n.excl & m.prop))) && Math.min(p[2], q[2]) - Math.max(p[0], q[0]) > 1e-3 && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > 1e-3));

export class Design {
  constructor(catalog, { grid = 'Large', station = false, name = 'My blueprint' } = {}) {
    Object.assign(this, { catalog, grid, station, name, blocks: new Map(), version: 0 });
    this._cells = new Map(); this._next = 1; this._undo = []; this._redo = [];
  }

  static restore(catalog, s) {
    const d = new Design(catalog, s);
    for (const b of s.items) if (d.canPlace(b.key, b.min, b)) d._add(d._block(b));
    return d;
  }
  snapshot() {
    return { name: this.name, grid: this.grid, station: this.station, items: [...this.blocks.values()].sort((a, b) => a.id - b.id).map(b => ({ key: b.def.key, min: [...b.min], f: b.f, u: b.u, color: [...b.color] })) };
  }

  _block({ key, min, f, u, color }) { return Object.freeze({ id: this._next++, def: this.catalog.get(key), min: min.map(v => v + 0), f, u, color: [...color] }); }
  _cellsOf(b) { return cellsOf(b.min, b.def.size, b); }
  _add(b) { this.blocks.set(b.id, b); for (const c of this._cellsOf(b)) this._cells.set(at(c), b.id); }
  _drop(b) { this.blocks.delete(b.id); for (const c of this._cellsOf(b)) this._cells.delete(at(c)); }
  _commit(removed, added, meta) {
    if (!removed.length && !added.length && !meta) return;
    const step = { removed, added, before: meta && { name: this.name, grid: this.grid, station: this.station }, after: meta };
    this._undo.push(step); this._redo = [];
    this._apply(step.removed, step.added, step.after);
  }
  _apply(removed, added, meta) { removed.forEach(b => this._drop(b)); added.forEach(b => this._add(b)); if (meta) Object.assign(this, meta); this.version++; }
  undo() { const s = this._undo.pop(); if (!s) return false; this._redo.push(s); this._apply(s.added, s.removed, s.before); return true; }
  redo() { const s = this._redo.pop(); if (!s) return false; this._undo.push(s); this._apply(s.removed, s.added, s.after); return true; }
  get canUndo() { return this._undo.length > 0; }
  get canRedo() { return this._redo.length > 0; }

  // Switches to another set of blocks, as when a mod goes on or off. Placed blocks and undo steps take the new
  // definitions; an undo step may still hold a block that is no longer in the set. If a block changed size, the design
  // is built again and undo starts over. Returns how many blocks had to go.
  useCatalog(catalog) {
    const steps = [...this._undo, ...this._redo], known = this.known();
    const resized = [...known].some(([k, d]) => { const n = catalog.get(k); return n && (String(n.size) !== String(d.size) || n.grid !== d.grid); });
    const snap = this.snapshot(), before = this.blocks.size, gone = [...this.blocks.values()].some(b => !catalog.has(b.def.key));
    this.catalog = catalog; this.version++;
    if (resized || gone) {
      this.blocks.clear(); this._cells.clear(); this._undo = []; this._redo = [];
      for (const b of snap.items) if (this.canPlace(b.key, b.min, b)) this._add(this._block(b));
      return before - this.blocks.size;
    }
    const seen = new Map(), swap = b => { if (!seen.has(b)) { const def = catalog.get(b.def.key) ?? b.def; seen.set(b, def === b.def ? b : Object.freeze({ ...b, def })); } return seen.get(b); };
    for (const [id, b] of this.blocks) this.blocks.set(id, swap(b));
    for (const s of steps) { s.removed = s.removed.map(swap); s.added = s.added.map(swap); }
    return 0;
  }
  // Every kind of block that is placed or that an undo step could bring back.
  known() { return new Map([...this.blocks.values(), ...[...this._undo, ...this._redo].flatMap(s => [...s.removed, ...s.added])].map(b => [b.def.key, b.def])); }
  forget() { this._undo = []; this._redo = []; }
  // Mods whose blocks an undo or redo brought back while the mod was off.
  strays() { return [...new Set([...this.blocks.values()].filter(b => b.def.mod && !this.catalog.has(b.def.key)).map(b => b.def.mod))]; }

  at(cell) { return this.blocks.get(this._cells.get(at(cell))); }
  canPlace(key, min, o, ignore) {
    const def = this.catalog.get(key);
    if (!def || def.grid !== this.grid) return false;
    return cellsOf(min, def.size, o).every(c => { const id = this._cells.get(at(c)); return id === undefined || ignore?.has(id); });
  }
  // Removes `replacing` and adds every item, or does nothing at all.
  place(items, replacing = []) {
    const ignore = new Set(replacing), taken = new Set(), list = [], spots = new Set();
    for (const it of items) {
      const spot = `${it.key}|${at(it.min)}`;
      if (spots.has(spot)) continue;
      spots.add(spot);
      if (!this.canPlace(it.key, it.min, it, ignore)) return [];
      for (const c of cellsOf(it.min, this.catalog.get(it.key).size, it)) { if (taken.has(at(c))) return []; taken.add(at(c)); }
      list.push(it);
    }
    const added = list.map(it => this._block(it));
    this._commit(replacing.map(id => this.blocks.get(id)).filter(Boolean), added);
    return added.map(b => b.id);
  }
  // From groups of items, the ones that fit whole: free of other blocks and of the groups before them.
  fitting(groups) {
    const taken = new Set(), spots = new Set(), out = [];
    const spot = it => `${it.key}|${at(it.min)}|${it.f}|${it.u}`;
    for (const g of groups) {
      const fresh = [...new Map(g.map(it => [spot(it), it])).values()].filter(it => !spots.has(spot(it))), own = new Set();
      const ok = fresh.every(it => this.canPlace(it.key, it.min, it) && cellsOf(it.min, this.catalog.get(it.key).size, it).every(c => { const k = at(c); return !taken.has(k) && !own.has(k) && own.add(k); }));
      if (!ok) continue;
      for (const k of own) taken.add(k);
      for (const it of fresh) { spots.add(spot(it)); out.push(it); }
    }
    return out;
  }
  remove(ids) { this._commit([...new Set(ids)].map(id => this.blocks.get(id)).filter(Boolean), []); }
  paint(ids, color) {
    const old = [...new Set(ids)].map(id => this.blocks.get(id)).filter(b => b && String(b.color) !== String(color));
    this._commit(old, old.map(b => Object.freeze({ ...b, color: [...color] })));
  }
  replaceAll({ name, grid, station, items }) {
    const fresh = Design.restore(this.catalog, { name, grid, station, items });
    const added = [...fresh.blocks.values()].map(b => Object.freeze({ ...b, id: this._next++ }));
    this._commit([...this.blocks.values()], added, { name, grid, station });
    return items.length - added.length;
  }
  // The lowest and highest cell used on each axis, or null when empty.
  bounds() {
    if (!this.blocks.size) return null;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of this.blocks.values()) { const s = rotatedSize(b, b.def.size); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.min[i]); hi[i] = Math.max(hi[i], b.min[i] + s[i] - 1); } }
    return { lo, hi };
  }
  inBox(a, b) {
    const lo = a.map((v, i) => Math.min(v, b[i])), hi = a.map((v, i) => Math.max(v, b[i]));
    return [...this.blocks.values()].filter(x => { const s = rotatedSize(x, x.def.size); return x.min.every((m, i) => m <= hi[i] && m + s[i] - 1 >= lo[i]); });
  }

  // The item plus its copies across each plane. Planes are in half cells: 0 runs through cell 0, 1 between cells 0 and 1.
  mirrored(item, planes) {
    let out = [item];
    AXES.forEach((name, n) => {
      if (planes[name] === undefined || planes[name] === null) return;
      out = out.flatMap(it => [it, this._mirror(it, n, planes[name])]);
    });
    const seen = new Set();
    return out.filter(it => { const k = `${it.key}|${at(it.min)}`; if (seen.has(k)) return false; seen.add(k); return true; });
  }
  _mirror(it, n, plane) {
    const def = this.catalog.get(it.key), twin = this.catalog.get(def.mirrorKey), partner = twin && String(twin.size) === String(def.size) && twin.grid === def.grid ? twin : def;
    const k = [0, 1, 2].find(i => { const v = [0, 0, 0]; v[i] = 1; return Math.abs(rotate(it, v)[n]) === 1; });
    const o = compose(it, mirrorTurn(def, partner, k));
    const min = [...it.min]; min[n] = plane - (it.min[n] + rotatedSize(it, def.size)[n] - 1);
    return { ...it, key: partner.key, min: min.map(v => v + 0), f: o.f, u: o.u };
  }

  portsOf(it) {
    const def = it.def ?? this.catalog.get(it.key);
    return faces(def, it).ports.map(p => ({ cell: p.cell.map((v, i) => v + it.min[i]), side: p.side, dir: DIRS[p.side], small: p.small }));
  }

  // Groups of blocks that hold together. More than one group means something is floating.
  pieces() {
    if (this._piecesAt === this.version) return this._pieces;
    const seen = new Set(), out = [];
    for (const start of this.blocks.values()) {
      if (seen.has(start.id)) continue;
      const group = [], stack = [start]; seen.add(start.id);
      while (stack.length) {
        const b = stack.pop(); group.push(b.id);
        for (const [k, rects] of faces(b.def, b).mounts) {
          const [cell, side] = k.split('|'), c = cell.split(',').map((v, i) => +v + b.min[i]);
          const n = this.at(c.map((v, i) => v + DIRS[side][i]));
          if (!n || seen.has(n.id)) continue;
          const rel = c.map((v, i) => v + DIRS[side][i] - n.min[i]);
          const theirs = faces(n.def, n).mounts.get(`${at(rel)}|${opposite(side)}`);
          if (theirs && touch(rects, theirs, b.def === n.def)) { seen.add(n.id); stack.push(n); }
        }
      }
      out.push(group);
    }
    this._piecesAt = this.version;
    return this._pieces = out.sort((a, b) => b.length - a.length);
  }

  totals() {
    const comps = new Map(); let pcu = 0, mass = 0;
    for (const { def } of this.blocks.values()) { pcu += def.pcu; mass += def.mass; for (const [c, n] of def.components) comps.set(c, (comps.get(c) ?? 0) + n); }
    return { blocks: this.blocks.size, pcu, mass: Math.round(mass), components: [...comps].sort((a, b) => b[1] - a[1]) };
  }
}

// Turns a group of items a quarter turn as one piece, keeping its lowest corner at zero.
export function turnItems(catalog, items, axis) {
  const turned = items.map(it => {
    const size = rotatedSize(it, catalog.get(it.key).size), o = rotateAround(it, axis, 1), spin = rotateAround(HERE, axis, 1);
    const a = rotate(spin, it.min), b = rotate(spin, it.min.map((m, i) => m + size[i] - 1));
    return { ...it, min: a.map((v, i) => Math.min(v, b[i])), f: o.f, u: o.u };
  });
  const lo = [0, 1, 2].map(i => Math.min(...turned.map(t => t.min[i])));
  return turned.map(t => ({ ...t, min: t.min.map((v, i) => v - lo[i] + 0) }));
}
