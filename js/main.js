// Wires the page together: tools, lists, shortcuts, saving and files.
import { Design, turnItems } from './design.js';
import { DIRS, opposite, rotateAround, rotatedSize } from './orient.js';
import { toBlueprintXml, readBlueprint, cleanName, copyName } from './blueprint.js';
import { zip } from './zip.js';
import { grabPoint, dragLine, dragArea, offsets, restAgainst, nextFree, enters, stepsWorthTrying, tiltDrag } from './repeat.js';
import { shapeOf } from './shapes.js';
import { CATEGORIES, buildCatalog, modsNeeded, needsHead, planSwitch } from './catalog.js';
import { modName, modLink, requiredText } from './mods.js';
import { armorSet, ramp, rampRoom } from './forms.js';
import { ShapesWindow } from './formsui.js';
import { PicturesWindow } from './picturesui.js';
import { loadMods, saveMods, loadPictures, savePictures } from './modstore.js';
import { ModsWindow } from './modsui.js';
import { View, hsvToRgb } from './view.js';
import { KEY, loadDraft, saveDraft } from './store.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const SWATCHES = [[0, 0, 0.5], [0, 0, 0.95], [0, 0, 0.12], [0, 0.85, 0.75], [0.07, 0.9, 0.9], [0.14, 0.9, 0.95], [0.33, 0.7, 0.55], [0.58, 0.8, 0.75], [0.55, 0.35, 0.9], [0.78, 0.6, 0.6]];
const HINT = {
  place: 'Click to place, or drag to build a line. Drag armor out, then up or down, for a slope. Hold Shift while dragging to fill an area. R, T and G rotate. Right-click deletes a block, right-drag looks around.',
  select: 'Click a block or drag a box around several, then press Copy, or a direction to add a copy right there. Hold Shift to select more.', paint: 'Click a block to paint it.', delete: 'Click a block to delete it.',
  pick: 'Click a block to use the same kind, direction and colour.', paste: 'Click to put a copy down, or drag to repeat it. Copies line up with the original when you point along it; hold Ctrl to place freely. Hold Shift while dragging to fill an area. R, T and G rotate. Escape stops.',
  move: 'Click where it should go. R, T and G rotate. Escape cancels.',
};

let data, vanilla, catalog, design, view, mods = [], modsWindow, pictures = new Map(), picturesWindow, shapesWindow;
const removed = new Map(); // Mods taken off the list, kept until the page closes so undo can bring their blocks back.
let tool = 'place', current = null, turn = { f: 'Forward', u: 'Up' }, color = [0, 0, 0.5], planes = {}, selection = new Set(), clipboard = [], carried = null, pointer = null, ready = [], unsaved = false, build = null, savedAt = -1, aimed = null, free = false;
const MOST = 5000; // Blocks added by one drag.

const hex = c => '#' + hsvToRgb(c).map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
function hexToHsv(h) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue / 6, max ? d / max : 0, max];
}
function say(text, bad = false) { $('hint').textContent = text; $('hint').classList.toggle('bad', bad); clearTimeout(say.t); if (bad) say.t = setTimeout(() => say(HINT[carried?.from ? 'move' : tool]), 4000); }

// ---- Dialogs ---------------------------------------------------------------
function ask(title, body, buttons) {
  const d = $('dialog');
  d.querySelector('h2').textContent = title;
  d.querySelector('.body').replaceChildren(...body);
  d.querySelector('.end').replaceChildren(...buttons.map(([label, value, main]) => el('button', { textContent: label, value, className: main ? 'main' : '' })));
  d.returnValue = ''; d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue), { once: true }));
}
const p = (...t) => el('p', {}, ...t);

// ---- Block list ------------------------------------------------------------
function icon(def) {
  const c = el('canvas', { width: 88, height: 88 }), g = c.getContext('2d'), s = shapeOf(def), scale = 92 / Math.hypot(...def.size), light = [0.35, 0.85, 0.4];
  // Seen from above the front left corner, so the front mark shows.
  const put = (x, y, z) => { const a = -0.62, X = -x * Math.cos(a) + -z * Math.sin(a), Z = x * Math.sin(a) - z * Math.cos(a), t = 0.5; return [44 + X * scale, 44 - (y * Math.cos(t) - Z * Math.sin(t)) * scale, Z * Math.cos(t) + y * Math.sin(t)]; };
  const base = hsvToRgb(def.corners ? (def.category === 'Heavy armor' ? [0.58, 0.12, 0.5] : [0.58, 0.05, 0.8]) : [0, 0, 0.6]), faces = [];
  const add = (pos, nor, col, lift) => { for (let i = 0; i < pos.length; i += 9) { const q = [0, 3, 6].map(k => put(pos[i + k], pos[i + k + 1], pos[i + k + 2])); const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]); if (area >= 0) continue; const l = 0.55 + 0.45 * Math.max(0, nor[i] * -light[0] + nor[i + 1] * light[1] - nor[i + 2] * light[2]); faces.push({ q, z: (q[0][2] + q[1][2] + q[2][2]) / 3 + lift, c: (col ? [col[i], col[i + 1], col[i + 2]] : base).map(v => Math.round(v * l * 255)) }); } };
  add(s.positions, s.normals, null, 0); add(s.marks.positions, s.marks.normals, s.marks.colors, 0.02);
  for (const f of faces.sort((a, b) => a.z - b.z)) { g.fillStyle = g.strokeStyle = `rgb(${f.c})`; g.beginPath(); f.q.forEach((v, i) => i ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1])); g.closePath(); g.fill(); g.stroke(); }
  return c;
}
icon.cache = new WeakMap();
// The game's or the mod's own picture of a block, in layers, if it has been read. Otherwise the page draws its shape.
const urls = new WeakMap(), urlOf = blob => { if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob)); return urls.get(blob); };
function picture(def) {
  const own = def.mod && mods.find(m => m.id === def.mod)?.pics, layers = (def.icons ?? []).map(p => own?.[p] ?? pictures.get(p));
  return layers[0] ? el('span', { className: 'pic' }, ...layers.filter(Boolean).map(b => el('img', { src: urlOf(b), alt: '' }))) : icon(def);
}
function showPictures() { icon.cache = new WeakMap(); $('pics').hidden = data.blocks.filter(b => pictures.has(b.icons[0])).length > data.blocks.length * 0.9; drawList(); }
// Pictures are drawn when their row scrolls into view; there can be over a thousand rows.
const seen = new IntersectionObserver(list => { for (const { isIntersecting, target } of list) if (isIntersecting) { seen.unobserve(target); const b = catalog.get(target.dataset.key); if (b) { if (!icon.cache.has(b)) icon.cache.set(b, picture(b)); target.firstChild.replaceWith(icon.cache.get(b)); } } }, { root: $('list'), rootMargin: '400px' });
const prototech = b => b.components.some(([c]) => c === 'PrototechFrame');
const FROM_MODS = '*mods';
function drawCategories() {
  const was = $('category').value;
  $('category').replaceChildren(el('option', { value: '', textContent: 'All categories' }), ...(mods.some(m => m.on) ? [el('option', { value: FROM_MODS, textContent: 'From mods' })] : []), ...Object.keys(CATEGORIES).map(c => el('option', { value: c, textContent: c })));
  $('category').value = was; if ($('category').selectedIndex < 0) $('category').value = '';
}
function drawList() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean), cat = $('category').value;
  const found = [...catalog.values()].filter(b => b.grid === design.grid && (!cat || (cat === FROM_MODS ? b.mod : b.category === cat)) && words.every(w => `${b.name} ${b.category} ${b.mod ? modName(mods.find(m => m.id === b.mod)) : ''}`.toLowerCase().includes(w)));
  const out = []; seen.disconnect();
  for (const c of Object.keys(CATEGORIES)) {
    const list = found.filter(b => b.category === c); if (!list.length) continue;
    out.push(el('h3', { textContent: c }));
    for (const b of list) {
      const btn = el('button', { type: 'button' }, icon.cache.get(b) ?? el('canvas', { width: 88, height: 88 }), el('span', {}, b.name, el('small', { textContent: b.size.join(' × ') + (prototech(b) ? ' · Prototech' : '') })));
      if (b.mod) btn.lastChild.append(el('small', { className: 'badge', textContent: modName(mods.find(m => m.id === b.mod)) }));
      if (!icon.cache.has(b)) seen.observe(btn);
      btn.dataset.key = b.key; btn.setAttribute('role', 'option'); btn.setAttribute('aria-selected', b.key === current);
      if (prototech(b)) btn.title = 'Its key part cannot be crafted from raw materials in survival.';
      out.push(btn);
    }
  }
  $('list').replaceChildren(...(out.length ? out : [el('p', { className: 'note', textContent: 'No blocks match. Try another word or category.' })]));
}
function choose(key) {
  current = key;
  for (const b of $('list').querySelectorAll('button')) b.setAttribute('aria-selected', b.dataset.key === key);
  setTool('place');
  if (needsHead(catalog.get(key))) say('Only the base is placed. In the game, use its menu to add the moving part.');
  if (prototech(catalog.get(key))) say('Prototech: its key part cannot be crafted from raw materials in survival.');
}

// ---- Tools -----------------------------------------------------------------
function setTool(t) {
  tool = t; build = null; if (t !== 'paste') carried = null;
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.tool === t);
  $('view').style.cursor = t === 'select' ? 'default' : 'crosshair';
  say(HINT[t]); hover();
}
function setColor(c) { color = c; $('color').value = hex(c); tint(); hover(); }
// A new shape takes the paint colour until it is put down.
function tint() { if (carried?.shape) carried.items = carried.items.map(t => ({ ...t, color: [...color] })); }
function select(ids) { selection = new Set([...ids].filter(i => design.blocks.has(i))); $('selection').hidden = !selection.size; $('selcount').textContent = `${selection.size.toLocaleString()} selected`; view.setSelection(selection); }
const item = b => ({ key: b.def.key, min: [...b.min], f: b.f, u: b.u, color: [...b.color] });
const lowest = list => [0, 1, 2].map(i => list.reduce((m, t) => Math.min(m, t.min[i]), Infinity));
const toOrigin = list => { const lo = lowest(list); return list.map(t => ({ ...t, min: t.min.map((v, i) => v - lo[i]) })); };
const held = () => tool === 'paste' ? carried?.items : tool === 'place' && current ? [{ key: current, min: [0, 0, 0], ...turn, color }] : null;

const spanOf = list => list.reduce((s, t) => { const r = rotatedSize(t, catalog.get(t.key).size); return s.map((v, i) => Math.max(v, t.min[i] + r[i])); }, [0, 0, 0]);
// Puts a group against the clicked side.
function aim(list, hit) {
  return shift(list, restAgainst(spanOf(list), hit, DIRS[hit.side], hit.id === undefined || free ? [] : liveSpots()));
}
const shift = (list, by) => list.map(t => ({ ...t, min: t.min.map((v, i) => v + by[i]) }));
// Adds the mirrored copies. Moving never adds any.
function reflect(list) {
  const seen = new Set();
  return list.flatMap(t => design.mirrored(t, carried?.from ? {} : planes)).filter(t => { const k = `${t.key}|${t.min}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// Earlier places of the held group that are still built. Undoing or deleting one stops copies lining up with it.
const liveSpots = () => (carried?.spots ?? []).filter(s => { const t = carried.items[0]; return design.at(t.min.map((v, i) => v + s[i]))?.def.key === t.key; });
function freeAlong(list, span, dir, from) {
  const axis = dir.findIndex(v => v), lo = lowest(list)[axis], box = design.bounds(), plane = carried?.from ? undefined : planes['xyz'[axis]];
  const most = stepsWorthTrying({ lo, span: span[axis], forward: dir[axis] > 0, bounds: box ? [box.lo[axis], box.hi[axis]] : [0, 0], plane, selfClash: overlaps(reflect(shift(list, dir.map((d, i) => d * span[i])))) });
  return nextFree(dir, span, by => { const at = shift(list, by); return fits(at, from) && fits(reflect(at), from); }, most);
}
// The free places straight on from the original and from the last copy, in all six directions.
function inLine(list, span) {
  const key = `${design.version}|${carried.spots}|${JSON.stringify(planes)}`;
  if (carried.near?.key === key && carried.near.list === list) return carried.near.found;
  const found = liveSpots().flatMap(s => Object.values(DIRS).map(dir => {
    const by = freeAlong(shift(list, s), span, dir, carried.from);
    return by && { at: s.map((v, i) => v + by[i]), axis: dir.findIndex(v => v) };
  })).filter(Boolean);
  carried.near = { key, list, found }; return found;
}
// Where the held group would go for a pointer position: against the block or floor under it, or, when that is blocked
// or there is nothing there, the free place in line with the original that the pointer passes through.
function target(x, y) {
  const list = held(), hit = list && view.pick(x, y); if (!list) return null;
  const plain = hit && { base: aim(list, hit), axis: DIRS[hit.side].findIndex(v => v), floor: hit.id === undefined, side: hit.side };
  // The floor is as good a guide as the original when the original stands on it.
  const spots = free ? [] : liveSpots(), low = spots.length && Math.min(...spots.map(s => s[1])) <= view.floor;
  if (!spots.length || (hit && (hit.id !== undefined || low) && fits(reflect(plain.base), carried.from))) return plain;
  const ray = view.ray(x, y), span = spanOf(list); let best = null;
  for (const c of inLine(list, span)) { const t = enters(ray, c.at, span); if (t !== null && (!best || t < best.t)) best = { ...c, t }; }
  return best ? { base: shift(list, best.at), axis: best.axis } : plain;
}

// ---- Dragging out a line or an area ----------------------------------------
function startBuild(x, y) {
  const spot = !carried?.from && target(x, y);
  if (!spot) return null;
  const { base, axis, floor, side } = spot, span = spanOf(held()), lo = [0, 1, 2].map(i => base.reduce((m, t) => Math.min(m, t.min[i]), Infinity));
  return { base, span, start: grabPoint(view.ray(x, y), lo.map((v, i) => v + (span[i] - 1) / 2)), axis, floor, from: [x, y], support: side && opposite(side), set: tool === 'place' && slopes(catalog.get(current)) };
}
// The blocks to build slopes from, when what is held is a plain armor block or slope.
const slopes = def => ['Box', 'Slope', 'Slope2Base', 'Slope2Tip'].includes(def.topology) && vanilla.has(def.key) && armor(vanilla.get(def.key));
// The plain armor blocks that go with one. None if a mod that is on makes any of them another size.
function armor(def) { const set = armorSet(data.blocks, def); return set && Object.values(set).every(b => String(catalog.get(b.key).size) === '1,1,1') ? set : null; }
const ANGLE = { '2:1': 27, '1:1': 45, '1:2': 63 };
// Dragging out two blocks sets which way a slope runs; from there, up and down tilt it. On screen, a slope can lie right over a
// level line the other way. Until three blocks have clearly been dragged out, that level line wins. Back at the start all is free again.
function tilt(ray, moved) {
  if (!build.run) { const s = dragLine(build.start, ray, build.span), a = s.findIndex(v => v); if (a !== 0 && a !== 2 || Math.abs(s[a]) < 2) return null; build.run = { axis: a, side: Math.sign(s[a]) }; }
  let t = tiltDrag(build.start, ray, build.run); if (!t) return null;
  if (!t.rise && !t.steps) { build.run = null; return null; }
  if (!t.rise && t.axis === build.run.axis && t.off < 0.8 && t.far >= 3 && moved >= 40) build.run.fixed = true;
  const [x, y, z] = build.base[0].min;
  if (t.rise < 0 && !t.run && (build.floor || design.at([x, y - 1, z]))) return { ...t, run: 1, rise: 0, steps: Math.round(t.far) };
  if (!t.run || !t.rise) return t;
  // R turns the slope itself, whatever the pointer is over.
  for (let i = build.run.turns ?? 0; i > 0; i--) t = { ...t, axis: 2 - t.axis, side: t.axis ? t.side : -t.side };
  t.support = build.support; const room = build.floor && t.rise < 0 ? 0 : rampRoom(build.base[0].min, t, c => !design.at(c));
  // Down into the floor or deck it stands on is no slope at all; the drag is just a little off level.
  return t.rise < 0 && room < 2 && t.steps > 1 ? { ...t, run: 1, rise: 0, steps: Math.round(t.far) } : { ...t, steps: Math.max(1, Math.min(t.steps, room)) };
}
function stretch(x, y, area) {
  build.last = [x, y, area];
  const { base, span, start, axis } = build, ray = view.ray(x, y), lean = !area && build.set && tilt(ray, Math.hypot(x - build.from[0], y - build.from[1])); build.slope = !!(lean?.run && lean.rise);
  if (lean?.run && lean.rise) {
    const copies = 2 ** Object.values(planes).filter(v => v !== undefined).length, most = Math.floor(MOST / copies / 4), n = Math.min(lean.steps, most);
    build.spots = []; ready = design.fitting(ramp(build.set, base[0].min, { ...lean, steps: n }).map(t => reflect([{ ...t, color }])));
    view.setPreview(ready, true); $('tip').hidden = true;
    return say(`Slope going ${lean.rise > 0 ? 'up' : 'down'} at ${ANGLE[`${lean.run}:${Math.abs(lean.rise)}`]}°, ${ready.length.toLocaleString()} blocks. R turns it, going back to the start frees it. Let go to build, Escape to cancel.${n < lean.steps ? ' That is the most for one drag.' : ''}`);
  }
  const steps = area ? dragArea(start, ray, span, axis) : lean ? [0, 1, 2].map(i => i === 1 ? (lean.run ? 0 : lean.rise * lean.steps) : i === lean.axis && lean.run ? lean.side * lean.steps : 0) : dragLine(start, ray, span);
  if (!steps) return;
  const copies = 2 ** Object.values(planes).filter(v => v !== undefined).length, spots = offsets(steps, span, Math.floor(MOST / (base.length * copies)));
  build.spots = spots; ready = design.fitting(spots.map(o => reflect(shift(base, o))));
  view.setPreview(ready, true); $('tip').hidden = true;
  const size = [0, 1, 2].map(i => new Set(spots.map(o => o[i])).size).filter(n => n > 1);
  say(`${size.length ? size.join(' × ') : 1} ${tool === 'paste' ? (spots.length === 1 ? 'copy' : 'copies') : size.length > 1 ? 'area' : 'long'}, ${ready.length.toLocaleString()} blocks. Let go to build, Escape to cancel.${spots.length < steps.reduce((t, s) => t * (Math.abs(s) + 1), 1) ? ' That is the most for one drag.' : ''}`);
}
// Remembers where the last copy went, so the next one can line up with it.
function settled(list) { if (list && carried && !carried.from) carried.spots = [lowest(list), ...carried.spots.slice(-1)]; }
function finishBuild() {
  const list = ready, { base, spots = [] } = build; build = null; say(HINT[tool]);
  if (!list.length || !design.place(list).length) { hover(); return say('There is no free room along there.', true); }
  settled(spots.map(o => shift(base, o)).findLast(g => g.every(t => design.at(t.min)?.def.key === t.key)));
  changed();
}
// Exhaust leaves a thruster's own Forward end, so the ship is pushed the other way.
const pushes = (def, o) => def.type === 'Thrust' ? `Pushes the ship ${opposite(o.f).toLowerCase()}` : '';
function hover() {
  if (build) return;
  const list = held(), hit = pointer && view?.pick(...pointer), over = hit && design.blocks.get(hit.id);
  const about = list?.length === 1 ? pushes(catalog.get(list[0].key), list[0]) : over ? [over.def.name, pushes(over.def, over)].filter(Boolean).join(' · ') : '';
  const spot = list && pointer && target(...pointer);
  $('tip').hidden = !about || !hit;
  if (about && hit) { const r = $('stage').getBoundingClientRect(), x = pointer[0] - r.left, right = x > r.width * 0.6; $('tip').textContent = about; Object.assign($('tip').style, { left: right ? '' : `${x + 16}px`, right: right ? `${r.width - x + 12}px` : '', top: `${pointer[1] - r.top + 18}px` }); }
  if (!spot) { ready = []; view?.setPreview([], true); return; }
  aimed = spot.base; ready = reflect(spot.base);
  view.setPreview(ready, fits(ready, carried?.from));
}
function fits(items, from = []) {
  const skip = new Set(from), taken = new Set();
  return items.every(t => design.canPlace(t.key, t.min, t, skip) && cells(t).every(c => !taken.has(c) && taken.add(c)));
}
const overlaps = items => { const taken = new Set(); return items.some(t => cells(t).some(c => taken.has(c) || !taken.add(c))); };
const cells = t => { const s = rotatedSize(t, catalog.get(t.key).size), out = []; for (let x = 0; x < s[0]; x++) for (let y = 0; y < s[1]; y++) for (let z = 0; z < s[2]; z++) out.push(`${t.min[0] + x},${t.min[1] + y},${t.min[2] + z}`); return out; };

function click(x, y, add) {
  pointer = [x, y];
  if (tool === 'place' || tool === 'paste') {
    hover();
    if (!ready.length) return tool === 'place' && !current && say('Pick a block from the list first.', true);
    const ids = design.place(ready, carried?.from);
    if (!ids.length) return say('Another block is in the way.', true);
    if (carried?.from) { changed(); select(ids); return setTool('select'); }
    settled(aimed); return changed();
  }
  const hit = view.pick(x, y), b = hit && design.blocks.get(hit.id);
  if (tool === 'select') {
    if (!b) return add || select([]);
    const next = new Set(add ? selection : []); add && selection.has(b.id) ? next.delete(b.id) : next.add(b.id); return select(next);
  }
  if (!b) return;
  if (tool === 'paint') { design.paint([b.id], color); changed(); }
  if (tool === 'delete') { design.remove([b.id]); changed(); }
  if (tool === 'pick') { turn = { f: b.f, u: b.u }; setColor([...b.color]); $('search').value = ''; $('category').value = ''; drawList(); choose(b.def.key); $('list').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }
}
function spin(axis) {
  if (build) { if (axis === 'y' && build.run && build.last) { build.run = { ...build.run, fixed: true, turns: ((build.run.turns ?? 0) + (build.slope ? 1 : 0)) % 4 }; stretch(...build.last); } return; }
  if (tool === 'paste') { carried.items = turnItems(catalog, carried.items, axis); carried.spots = []; }
  else turn = rotateAround(turn, axis, 1);
  hover();
}
function carry(move) {
  if (!selection.size) return;
  const list = [...selection].map(i => design.blocks.get(i));
  keepCopy(list);
  if (!move) return paste();
  const from = [...selection]; setTool('paste'); carried = { items: clipboard, from, spots: [clipboard.home] }; say(HINT.move); hover();
}
function keepCopy(list) { clipboard = toOrigin(list.map(item)); clipboard.home = lowest(list); $('paste').disabled = false; }
function paste() {
  const list = clipboard.filter(t => catalog.get(t.key)?.grid === design.grid);
  if (!list.length) return say(clipboard.length ? 'Those blocks are for the other grid size.' : 'Copy something first.', true);
  setTool('paste'); carried = { items: list, spots: list.length === clipboard.length ? [clipboard.home] : [] }; hover();
}
// Puts a copy of the selection at the next free place in one direction, exactly in line, and selects it.
function extend(side) {
  if (!selection.size) return;
  const list = [...selection].map(i => item(design.blocks.get(i))), span = spanOf(toOrigin(list));
  if (carried) setTool('select');
  const by = freeAlong(list, span, DIRS[side]);
  if (!by || !design.place(reflect(shift(list, by))).length) return say(Object.values(planes).some(v => v !== undefined) ? 'The mirrored copy would overlap this one. Turn off Mirror to add it.' : 'There is no free room that way.', true);
  setTool('select'); changed(); select(shift(list, by).map(t => design.at(t.min)?.id));
}

// ---- Mods ------------------------------------------------------------------
const partName = c => (mods.find(m => m.on && m.components[c]) ?? data).components[c]?.label ?? c;
const onlyOn = list => buildCatalog(data.blocks, list.filter(m => m.on));
// Takes a new list of mods, asking first if blocks in the design would go. Returns false if the player backs out.
async function useMods(next) {
  const { catalog: set } = onlyOn(next), { gone, squeezed, final } = planSwitch(design, set, next);
  if (gone.length) {
    const names = [...new Set(gone.map(b => modName(mods.find(m => m.id === b.def.mod) ?? { id: b.def.mod })))].join(', ');
    if (await ask('Take these blocks out?', [p(`This design has ${gone.length.toLocaleString()} ${gone.length === 1 ? 'block' : 'blocks'} from ${names} that will be removed. ${final ? 'Undo cannot bring them back, because this also changes or drops blocks it would need. Download a copy first if you want to keep them.' : 'Undo brings them back.'}`)], [['Keep them', ''], ['Remove blocks', 'yes', true]]) !== 'yes') return false;
  }
  if (squeezed && await ask('Some blocks will not fit', [p(`This changes the size of blocks you have already placed, so ${squeezed.toLocaleString()} will be taken out to make room. Undo cannot bring those back.`)], [['Cancel', ''], ['Continue', 'yes', true]]) !== 'yes') return false;
  if (gone.length) { design.remove(gone.map(b => b.id)); unsaved = true; }
  if (carried?.from) setTool('select'); // A half-finished move would point at blocks that are about to be replaced.
  const forgot = final && (design.canUndo || design.canRedo); if (final) design.forget();
  for (const m of mods) if (!next.some(n => n.id === m.id)) removed.set(m.id, m);
  applyMods(next); if (forgot) say('Undo starts over from here, because a block changed.', true); return true;
}
function applyMods(next) {
  mods = next; catalog = onlyOn(mods).catalog; const squeezed = design.useCatalog(catalog); view.catalog = catalog;
  if (!catalog.has(current)) current = firstBlock();
  if (carried?.items.some(t => !catalog.has(t.key))) setTool('select');
  drawCategories(); drawList(); changed(unsaved || !!squeezed); saveMods(mods).then(ok => modsWindow.kept(ok));
}
// Undo can bring back blocks of a mod that is off; the mod comes back with them.
function wakeMods() {
  const ids = design.strays(); if (!ids.length) return;
  for (const id of ids) if (!mods.some(m => m.id === id) && removed.has(id)) mods = [...mods, removed.get(id)];
  applyMods(mods.map(m => ids.includes(m.id) ? { ...m, on: true } : m));
}
// Mods that are added but off and hold any of these blocks.
function sleeping(keys) {
  const need = keys.filter(k => !catalog.has(k)), from = buildCatalog([], mods.filter(m => !m.on)).catalog;
  return [...new Set(need.map(k => from.get(k)?.mod).filter(Boolean))];
}
const firstBlock = () => data.blocks.find(b => b.grid === design.grid && b.topology === 'Box' && b.category === 'Light armor')?.key ?? null;
const needed = () => modsNeeded(design, vanilla).map(id => mods.find(m => m.id === id) ?? { id });
const modList = list => el('ul', { className: 'modlist' }, ...list.map(m => el('li', {}, modLink(m) ? el('a', { href: modLink(m), target: '_blank', rel: 'noopener', textContent: modName(m) }) : modName(m), ...(m.label?.trim() ? [` (${m.id})`] : []))));

// ---- After every edit ------------------------------------------------------
function changed(edited = true) {
  view.sync(design); select(selection); view.setMirrorPlanes(planes);
  if ($('name').value !== design.name && document.activeElement !== $('name')) $('name').value = design.name;
  const wasGrid = $('list').dataset.grid;
  for (const r of document.querySelectorAll('[name=grid]')) r.checked = r.value === design.grid;
  for (const r of document.querySelectorAll('[name=kind]')) r.checked = (r.value === 'station') === design.station;
  $('grid').disabled = design.blocks.size > 0; $('grid').title = design.blocks.size ? 'Grid size is fixed once there are blocks. Start a new design to change it.' : '';
  if (wasGrid !== design.grid) { $('list').dataset.grid = design.grid; if (catalog.get(current)?.grid !== design.grid) { const c = catalog.get(current); current = [...catalog.values()].find(b => b.grid === design.grid && b.pair === c?.pair)?.key ?? null; } drawList(); }
  $('undo').disabled = !design.canUndo; $('redo').disabled = !design.canRedo; $('download').disabled = !design.blocks.size;
  const t = design.totals();
  $('totals').replaceChildren(...[['Blocks', t.blocks], ['PCU', t.pcu], ['Mass', `${t.mass.toLocaleString()} kg`]].flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v.toLocaleString() })]));
  $('parts').replaceChildren(...t.components.map(([c, n]) => el('tr', {}, el('td', { textContent: partName(c) }), el('td', { textContent: n.toLocaleString() }))));
  $('partsbox').hidden = !t.blocks;
  const loose = design.pieces().slice(1);
  $('warning').hidden = !loose.length;
  if (loose.length) $('warning').firstElementChild.textContent = `${loose.length === 1 ? 'One part is' : `${loose.length} parts are`} not attached to the rest. The game will split ${loose.length === 1 ? 'it' : 'them'} off.`;
  hover();
  // Pressing a key that changed nothing is not an edit, and must not replace a saved design that opened with gaps.
  if (edited && (unsaved || design.version !== savedAt)) later();
  savedAt = design.version;
}
// Only edits are saved, so a tab that was just left open cannot overwrite newer work from another one.
function later() { unsaved = true; clearTimeout(later.t); later.t = setTimeout(keep, 400); }
function keep() {
  if (!unsaved) return;
  unsaved = false;
  const ok = saveDraft(storage, { ...design.snapshot(), mods: modsNeeded(design, vanilla) });
  $('saved').textContent = ok ? 'Your design is kept in this browser, which can be cleared. Download a copy of anything you want to keep.' : 'This browser is not keeping your design. Download a copy before you leave.';
}

// ---- Files -----------------------------------------------------------------
async function open(file) {
  let r;
  const all = buildCatalog(data.blocks, [...mods.filter(m => !m.on), ...mods.filter(m => m.on)]).catalog;
  try { r = readBlueprint(await file.text(), all); } catch (e) { await ask('That file could not be opened', [p(e.message)], [['Close', '', true]]); return; }
  const dropped = [...r.unknown].sort((a, b) => b[1] - a[1]), total = dropped.reduce((t, [, n]) => t + n, 0);
  if (!r.items.length) { await ask('Nothing to import', [p('None of the blocks in this blueprint are available here. They are DLC, or from mods you have not added. Use Mods to add your own.')], [['Close', '', true]]); return; }
  const from = r.name; r.name = copyName(from);
  const body = [p(`“${from}” has ${r.items.length.toLocaleString()} ${r.items.length === 1 ? "block" : "blocks"} that can be opened.`)];
  if (total) body.push(p(`${total.toLocaleString()} will be left out. They are DLC, or from mods you have not added:`), el('ul', {}, ...dropped.slice(0, 12).map(([k, n]) => el('li', { textContent: `${n} × ${k.split('/')[1] || k.split('/')[0]}` })), ...(dropped.length > 12 ? [el('li', { textContent: `and ${dropped.length - 12} more kinds` })] : [])));
  const wake = sleeping([...new Set(r.items.map(t => t.key))]);
  if (wake.length) body.push(p('It uses mods you have turned off. Importing turns them on:'), modList(mods.filter(m => wake.includes(m.id))));
  if (r.skippedGrids) body.push(p(`Only the largest grid is opened. ${r.skippedGrids === 1 ? 'One smaller grid is' : `${r.skippedGrids} smaller grids are`} skipped.`));
  body.push(p(`Block settings, inventories, skins and scripts are not kept, so keep your original. ${r.name === from ? '' : `This copy will be called “${r.name}”.`}`));
  if (design.blocks.size) body.push(p('This replaces the current design. Undo brings it back.'));
  if (await ask('Import blueprint', body, [['Cancel', ''], ['Import', 'yes', true]]) !== 'yes') return;
  if (wake.length && !await useMods(mods.map(m => wake.includes(m.id) ? { ...m, on: true } : m))) return;
  const lost = design.replaceAll(r);
  selection.clear(); setTool('select'); changed(); view.setFloor(design.bounds().lo[1]); $('floor').textContent = view.floor; view.frame(); centreMirror();
  if (lost) say(`${lost} overlapping blocks were left out.`, true);
}
// Puts the mirror planes through the middle of the design.
function centreMirror() {
  const box = design.bounds();
  ['x', 'y', 'z'].forEach((k, i) => { $(`plane-${k}`).value = box ? (box.lo[i] + box.hi[i]) / 2 : 0; $(`plane-${k}`).oninput(); });
}
const saver = window.claude?.use ? window.claude.use('downloads').catch(() => null) : null;
async function download() {
  if (!design.blocks.size || download.busy) return;
  const list = needed();
  if (list.length && await ask(list.length === 1 ? 'This design needs a mod' : `This design needs ${list.length} mods`, [p('Add them to the world before you paste the blueprint, or their blocks will be missing. The same list is in the download.'), modList(list)], [['Cancel', ''], ['Download', 'yes', true]]) !== 'yes') return;
  const b = $('download'), label = b.textContent; download.busy = true; b.textContent = 'Preparing…'; b.setAttribute('aria-busy', 'true');
  let name; try { name = await save(); } finally { download.busy = false; b.textContent = label; b.removeAttribute('aria-busy'); }
  if (name) await steps(name);
}
// Hands over the zip. Returns the folder name, or nothing if it was not saved.
async function save() {
  const name = cleanName(design.name);
  const files = [{ path: `${name}/bp.sbc`, data: new TextEncoder().encode(toBlueprintXml(design)) }];
  try { files.push({ path: `${name}/thumb.png`, data: new Uint8Array(await (await view.thumbnail()).arrayBuffer()) }); } catch { /* The picture is optional. */ }
  // Beside the blueprint's own folder, so the game never sees it.
  const list = needed(); if (list.length) files.push({ path: `${name} - required mods.txt`, data: new TextEncoder().encode(requiredText(name, list)) });
  const blob = new Blob([zip(files)], { type: 'application/zip' }), filename = `${name}.zip`;
  if (saver) {
    const d = await saver;
    const cannot = () => ask('Saving is not available here', [p('This view cannot save files. Open the page in a computer browser, signed in to the account that owns it.')], [['Close', '', true]]).then(() => {});
    if (!d) return cannot();
    try { await d.save({ filename, data: blob }); } catch (e) {
      if (e?.code === 'declined') return;
      if (e?.code === 'rate_limited') return say('A save is already waiting for your answer, or there were too many. Wait a moment, then try again.', true);
      return cannot();
    }
  } else { const a = el('a', { href: URL.createObjectURL(blob), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  return name;
}
async function steps(name) {
  const loose = design.pieces().length - 1, filename = `${name}.zip`;
  const path = '%AppData%\\SpaceEngineers\\Blueprints\\local', copy = el('button', { type: 'button', textContent: 'Copy folder path' });
  copy.onclick = () => navigator.clipboard.writeText(path).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Select the path above to copy it'; });
  await ask('Put it in the game', [
    el('ol', {},
      el('li', {}, 'Open this folder in File Explorer: ', el('code', { textContent: path })),
      el('li', { textContent: `If it has a folder called “${name}” from an earlier download, delete that folder first, or the game may load the old version. If that folder is something you built in the game, keep it: rename this design and download again.` }),
      el('li', { textContent: `Extract ${filename} there, so that “${name}” is a folder with bp.sbc inside it.` }),
      el('li', { textContent: 'In the game press F10, pick the blueprint, and paste it in creative or load it in a projector.' })),
    copy, ...(loose > 0 ? [p('Some parts are not attached, so the game will split them off.')] : []),
  ], [['Done', '', true]]);
}

// ---- Start -----------------------------------------------------------------
function wire() {
  const c = $('view'); let drag = null;
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('pointerdown', e => { free = e.ctrlKey || e.metaKey; $('tip').hidden = true; c.focus({ preventScroll: true }); c.setPointerCapture(e.pointerId); if (e.button === 1) e.preventDefault(); drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, b: e.button, shift: e.shiftKey, far: false };
    // A finger still turns the view, since touch has no right button.
    if (e.button === 0 && e.pointerType !== 'touch') drag.built = !!(build = startBuild(e.clientX, e.clientY)); });
  c.addEventListener('pointermove', e => {
    pointer = [e.clientX, e.clientY]; free = e.ctrlKey || e.metaKey;
    if (!drag) { if (!wire.due) { wire.due = true; requestAnimationFrame(() => { wire.due = false; hover(); }); } return; }
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.far = true;
    if (!drag.far) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.built) { if (build) stretch(e.clientX, e.clientY, e.shiftKey); }
    else if (drag.b === 1 || (drag.b === 2 && e.shiftKey)) view.pan(dx, dy);
    else if (drag.b === 2 || tool !== 'select') view.orbit(dx, dy);
    else { const r = $('stage').getBoundingClientRect(); Object.assign($('marquee').style, { left: `${Math.min(drag.sx, e.clientX) - r.left}px`, top: `${Math.min(drag.sy, e.clientY) - r.top}px`, width: `${Math.abs(e.clientX - drag.sx)}px`, height: `${Math.abs(e.clientY - drag.sy)}px` }); $('marquee').hidden = false; }
  });
  c.addEventListener('pointerup', e => {
    const d = drag; drag = null; $('marquee').hidden = true; if (!d) return;
    if (d.built && d.far) { if (build) finishBuild(); return; }
    build = null;
    if (!d.far) {
      if (d.b === 0) click(e.clientX, e.clientY, e.shiftKey);
      // Right-click deletes the block under the pointer, whichever tool is in use.
      if (d.b === 2 && !d.shift) { const id = view.pick(e.clientX, e.clientY)?.id; if (design.blocks.has(id)) { settle(); design.remove([id]); changed(); } }
      return;
    }
    if (d.b === 0 && tool === 'select') { const got = view.inRect(d.sx, d.sy, e.clientX, e.clientY); select(d.shift ? [...selection, ...got] : got); } else hover();
  });
  c.addEventListener('pointercancel', () => { drag = null; build = null; $('marquee').hidden = true; });
  c.addEventListener('pointerleave', () => { if (!drag) { pointer = null; hover(); } });
  c.addEventListener('wheel', e => { e.preventDefault(); view.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100) * 0.0015)); }, { passive: false });

  $('tools').onclick = e => e.target.dataset.tool && setTool(e.target.dataset.tool);
  $('turns').onclick = e => e.target.dataset.turn && spin(e.target.dataset.turn);
  $('fit').onclick = () => view.frame();
  $('list').onclick = e => { const b = e.target.closest('button'); if (b) choose(b.dataset.key); };
  $('search').oninput = $('category').onchange = drawList;
  $('name').oninput = () => { design.name = $('name').value; later(); };
  $('grid').onchange = e => { design.replaceAll({ name: design.name, grid: e.target.value, station: design.station, items: [] }); changed(); };
  $('kind').onchange = e => { design.station = e.target.value === 'station'; later(); changed(); };
  // Undo, redo and delete put a half-finished move back first, so its blocks cannot come back later.
  const settle = () => { build = null; if (carried?.from) setTool('select'); };
  $('undo').onclick = () => { settle(); if (design.undo()) unsaved = true; wakeMods(); changed(); }; $('redo').onclick = () => { settle(); if (design.redo()) unsaved = true; wakeMods(); changed(); };
  $('new').onclick = async () => {
    if (design.blocks.size && await ask('Start a new design?', [p('This clears the current design. Undo brings it back while this page stays open.')], [['Cancel', ''], ['Start new', 'yes', true]]) !== 'yes') return;
    design.replaceAll({ name: 'My blueprint', grid: design.grid, station: false, items: [] }); $('name').value = design.name; settle(); selection.clear(); changed(); view.setFloor(0); $('floor').textContent = 0; view.frame(); centreMirror();
  };
  $('import').onclick = () => $('file').click();
  $('file').onchange = async () => { const f = $('file').files[0]; $('file').value = ''; if (f) await open(f); };
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !document.querySelector('dialog[open]')) open(f); });
  $('download').onclick = download;
  $('move').onclick = () => carry(true); $('copy').onclick = () => carry(false); $('paste').onclick = paste;
  $('extend').onclick = e => e.target.dataset.side && extend(e.target.dataset.side);
  $('shape').onclick = () => shapesWindow.open(); $('pics').onclick = () => picturesWindow.open();
  $('mods').onclick = () => modsWindow.open();
  $('fill').onclick = () => { design.paint(selection, color); changed(); };
  $('remove').onclick = () => { settle(); design.remove(selection); changed(); };
  $('warning').lastElementChild.onclick = () => { setTool('select'); select(design.pieces().slice(1).flat()); };
  $('color').oninput = () => { color = hexToHsv($('color').value); tint(); hover(); };
  $('swatches').replaceChildren(...SWATCHES.map(s => { const b = el('button', { type: 'button', title: hex(s) }); b.setAttribute('aria-label', `Colour ${hex(s)}`); b.style.background = hex(s); b.onclick = () => setColor(s); return b; }));
  const floor = d => { view.setFloor(view.floor + d); $('floor').textContent = view.floor; hover(); };
  $('up').onclick = () => floor(1); $('down').onclick = () => floor(-1);
  $('mirror').replaceChildren(...[['x', 'Left and right'], ['y', 'Up and down'], ['z', 'Front and back']].map(([k, label]) => {
    const on = el('input', { type: 'checkbox', id: `mirror-${k}` }), at = el('input', { type: 'number', step: 0.5, value: 0, id: `plane-${k}`, title: 'Position in blocks. Use a half to mirror between two blocks.' });
    at.setAttribute('aria-label', `${label} mirror position`);
    on.onchange = at.oninput = () => { planes[k] = on.checked ? Math.round((Number(at.value) || 0) * 2) : undefined; view.setMirrorPlanes(planes); hover(); };
    return el('div', {}, el('label', {}, on, label), at);
  }));
  const keys = { b: () => setTool('place'), v: () => setTool('select'), p: () => setTool('paint'), x: () => setTool('delete'), i: () => setTool('pick'), r: () => spin('y'), t: () => spin('x'), g: () => spin('z'), f: () => view.frame(), m: () => carry(true), delete: () => $('remove').click(), backspace: () => $('remove').click(), pageup: () => floor(1), pagedown: () => floor(-1), escape: () => { if (build) { build = null; ready = []; view.setPreview([], true); say(HINT[tool]); } else if (tool === 'paste') setTool('select'); else select([]); } };
  const ctrl = { z: () => $('undo').click(), y: () => $('redo').click(), a: () => { setTool('select'); select(design.blocks.keys()); }, c: () => { if (selection.size) { keepCopy([...selection].map(i => design.blocks.get(i))); say(`Copied ${selection.size.toLocaleString()}. Press Paste or Ctrl+V to put copies down.`); } }, v: paste };
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || e.altKey || e.target.matches('input:not([type=checkbox],[type=radio],[type=color]),select,textarea')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    const act = mod ? (k === 'z' && e.shiftKey ? ctrl.y : ctrl[k]) : keys[k];
    if (act && !(mod && k === 'c' && !selection.size && String(getSelection()))) { e.preventDefault(); act(); }
  });
  addEventListener('pagehide', keep);
  addEventListener('storage', e => { if (e.key === KEY) $('saved').textContent = 'This design was changed in another tab. Reload to see that version. Editing here replaces it.'; });
}

try {
  const res = await fetch('data/blocks.json'); if (!res.ok) throw new Error('blocks');
  data = await res.json(); vanilla = new Map(data.blocks.map(b => [b.key, b])); [mods, pictures] = await Promise.all([loadMods(), loadPictures()]); catalog = onlyOn(mods).catalog;
  try { view = new View($('view'), catalog); } catch { throw new Error('webgl'); }
  const draft = loadDraft(storage), wake = draft ? sleeping([...new Set(draft.items.map(t => t.key))]) : [];
  if (wake.length) { mods = mods.map(m => wake.includes(m.id) ? { ...m, on: true } : m); catalog = onlyOn(mods).catalog; view.catalog = catalog; }
  modsWindow = new ModsWindow({ el, data, ask, get: () => mods, use: useMods, clashes: () => onlyOn(mods).clashes, blockName: k => catalog.get(k)?.name ?? k, relabel: (id, label) => { mods = mods.map(m => m.id === id ? { ...m, label } : m); saveMods(mods); drawList(); } });
  design = draft ? Design.restore(catalog, draft) : new Design(catalog, { grid: 'Large', name: 'My blueprint' });
  picturesWindow = new PicturesWindow({ use: async got => { pictures = new Map([...pictures, ...got]); showPictures(); return savePictures(pictures); } });
  shapesWindow = new ShapesWindow({ blocks: data.blocks, armor, grid: () => design.grid, block: () => catalog.get(current), carry: items => { setTool('paste'); carried = { items: items.map(t => ({ ...t, color: [...color] })), spots: [], shape: true }; view.makeRoom(Math.max(...spanOf(items))); hover(); say('Point where it should go and click. R, T and G turn it, so a circle can stand up. Escape stops.'); } });
  drawCategories(); current = firstBlock(); showPictures();
  $('name').value = design.name; wire(); setColor(color); changed(false); setTool('place'); view.frame();
  const lost = draft ? draft.lost + draft.items.length - design.blocks.size : 0;
  const absent = draft?.mods.filter(id => !mods.some(m => m.id === id)) ?? [];
  if (lost && absent.length) ask('Some of your design is missing', [p(`${lost === 1 ? 'One block comes' : `${lost.toLocaleString()} blocks come`} from mods this browser no longer has:`), modList(absent.map(id => ({ id }))), p('To get them back, add those mods with the Mods button, then reload the page. Do that before you change anything: the next edit saves the design without them.')], [['Close', '', true]]);
  else if (lost) say(`${lost.toLocaleString()} blocks in your saved design could not be read and were left out.`, true);
} catch (e) {
  console.error(e);
  say(e.message === 'webgl' ? 'This browser cannot show 3D. Turn on hardware acceleration or try another browser.' : 'The block list did not load. Reload the page to try again.', false); $('hint').classList.add('bad');
}
