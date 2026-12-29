// The 3D view: draws the design, turns mouse positions into cells, shows previews.
import * as THREE from 'three';
import { DIRS, cross, rotate, rotatedSize } from './orient.js';
import { shapeOf } from './shapes.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const hsvToRgb = ([h, s, v]) => [5, 3, 1].map(n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); });
const centre = b => { const s = rotatedSize(b, b.def.size); return b.min.map((m, i) => m + (s[i] - 1) / 2); };

export class View {
  constructor(canvas, catalog) {
    this.canvas = canvas; this.catalog = catalog; this.design = null; this.floor = 0;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#1b2430');
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 4000);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#56616e', 2.1));
    this.sun = new THREE.DirectionalLight('#ffffff', 1.9); this.scene.add(this.sun);
    this.target = [0, 0, 0]; this.yaw = 0.7; this.pitch = 0.5; this.distance = 16;
    this.groups = new Map(); this.version = -1;
    this.helpers = new THREE.Group(); this.scene.add(this.helpers);
    this.grid = new THREE.GridHelper(80, 80, '#5f7690', '#33414f'); this.helpers.add(this.grid);
    // Points the way the ship flies: Forward.
    const tip = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -13, 0, 0, -15.5, 1, 0, -13], 3));
    this.arrow = new THREE.Mesh(tip, new THREE.MeshBasicMaterial({ color: '#7fd1ff', side: THREE.DoubleSide })); this.helpers.add(this.arrow);
    this.planes = new THREE.Group(); this.helpers.add(this.planes);
    this.preview = new THREE.Group(); this.helpers.add(this.preview);
    this.outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffd34d', depthTest: false })); this.outline.renderOrder = 5; this.helpers.add(this.outline);
    this.solid = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    this.marked = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.ghost = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false });
    this.ghostMarks = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 });
    this.pointer = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.ghostLine = new THREE.LineBasicMaterial();
    this.line = new THREE.LineBasicMaterial({ color: '#0e141b', transparent: true, opacity: 0.6 });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize(); this.setFloor(0);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.draw();
  }
  // Draws once on the next frame, however many times it is asked.
  draw() { if (!this._due) { this._due = true; requestAnimationFrame(() => { this._due = false; this._render(); }); } }
  _aim() {
    // From far off, a line around every block would paint the whole thing black.
    this.line.opacity = 0.6 * Math.max(0, Math.min(1, (300 - this.distance) / 220)); this.line.visible = this.line.opacity > 0;
    const c = Math.cos(this.pitch), p = [Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c].map((v, i) => v * this.distance + this.target[i]);
    this.camera.position.set(...p); this.camera.lookAt(...this.target); this.camera.updateMatrixWorld();
    this.sun.position.set(p[0] + this.distance * 0.4, p[1] + this.distance, p[2]); this.sun.target.position.set(...this.target); this.sun.target.updateMatrixWorld();
  }
  _render() { this._aim(); this.renderer.render(this.scene, this.camera); }
  orbit(dx, dy) { this.yaw -= dx * 0.006; this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch + dy * 0.006)); this.draw(); }
  pan(dx, dy) {
    const k = this.distance * 0.0011, e = this.camera.matrixWorld.elements;
    this.target = this.target.map((t, i) => t - e[i] * dx * k + e[4 + i] * dy * k); this.draw();
  }
  // Backs away until something this many blocks across fits in sight. Never moves closer.
  makeRoom(size) { if (this.distance < size * 1.3) { this.distance = Math.min(1500, size * 1.3); this.draw(); } }
  zoom(f) { this.distance = Math.max(2, Math.min(1500, this.distance * f)); this.draw(); }
  frame() {
    const box = this.design?.bounds();
    if (!box) { this.target = [0, this.floor, 0]; this.distance = 16; return this.draw(); }
    const { lo, hi } = box;
    this.target = lo.map((v, i) => (v + hi[i]) / 2); this.distance = Math.max(8, Math.hypot(...lo.map((v, i) => hi[i] - v + 1)) * 1.5); this.draw();
  }
  setFloor(y) { this.floor = y; this.grid.position.set(0.5, y - 0.5, 0.5); this.arrow.position.set(0, y - 0.49, 0); this.draw(); }

  _matrix(b) {
    const x = rotate(b, [1, 0, 0]), y = rotate(b, [0, 1, 0]), z = rotate(b, [0, 0, 1]), c = centre(b);
    return new THREE.Matrix4().set(x[0], y[0], z[0], c[0], x[1], y[1], z[1], c[1], x[2], y[2], z[2], c[2], 0, 0, 0, 1);
  }
  _geometry(def) {
    this._geo ??= new Map();
    if (!this._geo.has(def)) {
      const s = shapeOf(def), make = (p, n, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); if (c) g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
      this._geo.set(def, { body: make(s.positions, s.normals), marks: s.marks.positions.length ? make(s.marks.positions, s.marks.normals, s.marks.colors.map(v => v ** 2.2)) : null, edges: s.edges });
    }
    return this._geo.get(def);
  }
  _edges(list) {
    let n = 0; for (const b of list) n += shapeOf(b.def).edges.length;
    const out = new Float32Array(n); let o = 0;
    for (const b of list) {
      const e = shapeOf(b.def).edges, c = centre(b);
      for (let i = 0; i < e.length; i += 3) { const p = rotate(b, [e[i], e[i + 1], e[i + 2]]); out[o++] = p[0] + c[0]; out[o++] = p[1] + c[1]; out[o++] = p[2] + c[2]; }
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3));
  }
  _clear(g) { for (const o of g.children) { o.dispose?.(); if (o.isLineSegments) o.geometry.dispose(); } this.scene.remove(g); }

  sync(design) {
    this.design = design;
    const by = new Map();
    for (const b of design.blocks.values()) { if (!by.has(b.def.key)) by.set(b.def.key, []); by.get(b.def.key).push(b); }
    for (const [k, g] of this.groups) if (!by.has(k)) { this._clear(g.group); this.groups.delete(k); }
    const color = new THREE.Color();
    for (const [k, list] of by) {
      const old = this.groups.get(k);
      if (old && old.list.length === list.length && old.list.every((b, i) => b === list[i])) continue;
      if (old) this._clear(old.group);
      const group = new THREE.Group(), { body, marks } = this._geometry(list[0].def);
      const mesh = new THREE.InstancedMesh(body, this.solid, list.length), extra = marks && new THREE.InstancedMesh(marks, this.marked, list.length);
      list.forEach((b, i) => { const m = this._matrix(b); mesh.setMatrixAt(i, m); mesh.setColorAt(i, color.setRGB(...hsvToRgb(b.color), THREE.SRGBColorSpace)); extra?.setMatrixAt(i, m); });
      const lines = new THREE.LineSegments(this._edges(list), this.line);
      for (const o of [mesh, extra, lines]) if (o) { o.frustumCulled = false; group.add(o); }
      this.scene.add(group); this.groups.set(k, { list, group });
    }
    this.draw();
  }

  setPreview(items, ok) {
    for (const o of [...this.preview.children]) { this.preview.remove(o); if (o.isLineSegments) o.geometry.dispose(); }
    const list = items.map(it => ({ ...it, def: this.catalog.get(it.key) })), color = ok ? '#5ee08a' : '#ff5b4d';
    this.ghost.color.set(color); this.ghostLine.color.set(color);
    for (const b of list.slice(0, 400)) {
      const m = new THREE.Mesh(this._geometry(b.def).body, this.ghost);
      m.matrixAutoUpdate = false; m.matrix.copy(this._matrix(b)); this.preview.add(m);
      const marks = this._geometry(b.def).marks;
      if (marks) { const k = new THREE.Mesh(marks, this.ghostMarks); k.matrixAutoUpdate = false; k.matrix.copy(this._matrix(b)); this.preview.add(k); }
    }
    // While one block is held, an arrow stands out from its front.
    const one = list.length && list.length <= 8 && list.every(b => b.def === list[0].def) && !/armor|Windows|Structure|Thrusters/.test(list[0].def.category) ? list : [];
    for (const b of one) {
      const n = DIRS[b.f], s = rotatedSize(b, b.def.size), far = s.reduce((t, v, i) => t + Math.abs(n[i]) * v / 2, 0), k = Math.min(1.6, Math.max(0.6, Math.min(...s) * 0.5));
      const a = new THREE.Mesh(this._cone ??= new THREE.ConeGeometry(0.28, 0.8, 16), this.pointer); a.scale.setScalar(k);
      a.position.set(...centre(b).map((v, i) => v + n[i] * (far + 0.5 * k))); a.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...n)); this.preview.add(a);
    }
    if (list.length) { const l = new THREE.LineSegments(this._edges(list), this.ghostLine); l.frustumCulled = false; this.preview.add(l); }
    this.draw();
  }
  setSelection(ids) {
    this.outline.geometry.dispose();
    this.outline.geometry = this._edges([...ids].map(id => this.design.blocks.get(id)).filter(Boolean)); this.outline.frustumCulled = false; this.draw();
  }
  // Drawn around the design, large enough to stick out past it.
  setMirrorPlanes(planes) {
    const { lo, hi } = this.design?.bounds() ?? { lo: [0, 0, 0], hi: [0, 0, 0] }, size = Math.max(40, ...lo.map((v, i) => hi[i] - v + 12));
    for (const o of [...this.planes.children]) { this.planes.remove(o); o.geometry.dispose(); o.material.dispose(); }
    [['x', '#ff6b6b'], ['y', '#6be38c'], ['z', '#6ba8ff']].forEach(([k, color], i) => {
      if (planes[k] === undefined || planes[k] === null) return;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false }));
      if (i === 0) m.rotation.y = Math.PI / 2; if (i === 1) m.rotation.x = Math.PI / 2;
      m.position.set(...lo.map((v, j) => j === i ? planes[k] / 2 : (v + hi[j]) / 2)); this.planes.add(m);
    });
    this.draw();
  }

  ray(x, y) {
    const r = this.canvas.getBoundingClientRect(); this._aim();
    const v = new THREE.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, 0.5).unproject(this.camera);
    const o = this.camera.position.toArray(), d = sub(v.toArray(), o), l = Math.hypot(...d);
    return { o, d: d.map(k => k / l) };
  }
  // Where the ray meets the block's drawn shape, and which side it met.
  _hit(b, { o, d }) {
    const c = centre(b), p = shapeOf(b.def).positions; let best = null;
    for (let i = 0; i < p.length; i += 9) {
      const [a, q, r] = [0, 3, 6].map(k => { const w = rotate(b, [p[i + k], p[i + k + 1], p[i + k + 2]]); return [w[0] + c[0], w[1] + c[1], w[2] + c[2]]; });
      const e1 = sub(q, a), e2 = sub(r, a), h = cross(d, e2), det = dot(e1, h);
      if (Math.abs(det) < 1e-9) continue;
      const s = sub(o, a), u = dot(s, h) / det; if (u < -1e-6 || u > 1 + 1e-6) continue;
      const z = cross(s, e1), v = dot(d, z) / det; if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const t = dot(e2, z) / det;
      if (t > 1e-4 && (!best || t < best.t)) { let n = cross(e1, e2); if (dot(n, d) > 0) n = n.map(x => -x); best = { t, n }; }
    }
    return best;
  }
  pick(x, y) {
    const ray = this.ray(x, y), { o, d } = ray;
    // Step through cells along the ray, testing each block the first time it is met.
    const cell = o.map(Math.round), step = d.map(Math.sign), far = d.map(v => v ? Math.abs(1 / v) : Infinity);
    const next = d.map((v, i) => v ? ((cell[i] + step[i] * 0.5) - o[i]) / v : Infinity), tried = new Set();
    let found = null, t = 0; const limit = this.distance * 2 + 200;
    for (let i = 0; i < 6000 && t < limit; i++) {
      if (found && t > found.t) break;
      const b = this.design?.at(cell);
      if (b && !tried.has(b.id)) { tried.add(b.id); const h = this._hit(b, ray); if (h && (!found || h.t < found.t)) found = { ...h, b }; }
      const a = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : (next[1] < next[2] ? 1 : 2);
      t = next[a]; next[a] += far[a]; cell[a] += step[a];
    }
    if (found) {
      const s = rotatedSize(found.b, found.b.def.size), p = o.map((v, i) => v + d[i] * found.t);
      const big = found.n.map(Math.abs), top = Math.max(...big);
      // On a slope several sides fit equally; take the one facing the viewer most.
      const a = [0, 1, 2].filter(i => big[i] > top - 0.02 * top).sort((i, j) => Math.abs(d[j]) - Math.abs(d[i]))[0];
      const side = Object.keys(DIRS).find(k => DIRS[k][a] === Math.sign(found.n[a]));
      const hit = p.map((v, i) => Math.max(found.b.min[i], Math.min(found.b.min[i] + s[i] - 1, Math.round(v - (i === a ? DIRS[side][i] * 0.01 : 0)))));
      // Some blocks are smaller than the cells they take up; a new block goes outside all of them.
      hit[a] = DIRS[side][a] > 0 ? found.b.min[a] + s[a] - 1 : found.b.min[a];
      return { id: found.b.id, cell: hit, side };
    }
    const f = (this.floor - 0.5 - o[1]) / d[1];
    if (!(f > 0) || f > limit) return null;
    const at = [Math.round(o[0] + d[0] * f), 0, Math.round(o[2] + d[2] * f)];
    if (Math.hypot(at[0] - this.target[0], at[2] - this.target[2]) > 150) return null;
    // Report the cell under the floor so the clicked side is its top (or its underside, seen from below).
    return d[1] < 0 ? { cell: [at[0], this.floor - 1, at[2]], side: 'Up' } : { cell: [at[0], this.floor, at[2]], side: 'Down' };
  }
  // Blocks whose middle falls inside a rectangle on screen.
  inRect(x0, y0, x1, y1) {
    this._aim(); const r = this.canvas.getBoundingClientRect(), v = new THREE.Vector3(), out = [];
    for (const b of this.design.blocks.values()) {
      v.set(...centre(b)).project(this.camera);
      const x = (v.x + 1) / 2 * r.width + r.left, y = (1 - v.y) / 2 * r.height + r.top;
      if (v.z < 1 && x >= Math.min(x0, x1) && x <= Math.max(x0, x1) && y >= Math.min(y0, y1) && y <= Math.max(y0, y1)) out.push(b.id);
    }
    return out;
  }
  async thumbnail(w = 640, h = 360) {
    const keep = { aspect: this.camera.aspect, ratio: this.renderer.getPixelRatio(), target: this.target, distance: this.distance, yaw: this.yaw, pitch: this.pitch };
    const size = this.renderer.getSize(new THREE.Vector2());
    this.helpers.visible = false; this.yaw = 0.7; this.pitch = 0.4; this.frame();
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this._render();
    const copy = document.createElement('canvas'); copy.width = w; copy.height = h; copy.getContext('2d').drawImage(this.canvas, 0, 0);
    this.helpers.visible = true; Object.assign(this, { target: keep.target, distance: keep.distance, yaw: keep.yaw, pitch: keep.pitch });
    this.renderer.setPixelRatio(keep.ratio); this.renderer.setSize(size.x, size.y, false); this.camera.aspect = keep.aspect; this.camera.updateProjectionMatrix(); this._render();
    return new Promise((ok, no) => copy.toBlob(b => b ? ok(b) : no(new Error('no picture')), 'image/png'));
  }
}
