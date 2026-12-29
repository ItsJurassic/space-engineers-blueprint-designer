// Works out how far a drag repeats what is being placed. A ray is { o: eye, d: direction }; spans are the held group's size in cells.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The point under the pointer level with the held group, so a drag starts from exactly zero.
export function grabPoint({ o, d }, centre) {
  const t = dot(centre.map((v, i) => v - o[i]), d);
  return o.map((v, i) => v + d[i] * t);
}

// Steps along whichever direction passes closest under the pointer: [steps in x, y, z], one of them not zero.
export function dragLine(start, { o, d }, spans) {
  const w = start.map((v, i) => v - o[i]), wd = dot(w, d); let best = null;
  for (let a = 0; a < 3; a++) {
    const b = d[a], flat = 1 - b * b;
    if (flat < 0.01) continue; // Looking straight along it.
    const t = (b * wd - w[a]) / flat, away = wd + t * b;
    if (away <= 0) continue;
    const gap = Math.hypot(...[0, 1, 2].map(i => w[i] + (i === a ? t : 0) - away * d[i])) / away;
    if (!best || gap < best.gap - 1e-9) best = { a, t, gap };
  }
  const steps = [0, 0, 0];
  if (best) steps[best.a] = Math.round(best.t / spans[best.a]);
  return steps;
}

// Steps in both directions of the plane facing `axis`, or null when the pointer misses it.
export function dragArea(start, { o, d }, spans, axis) {
  const t = (start[axis] - o[axis]) / d[axis];
  if (!(t > 0) || !Number.isFinite(t)) return null;
  return [0, 1, 2].map(i => i === axis ? 0 : Math.round((o[i] + d[i] * t - start[i]) / spans[i]));
}

// Where each copy goes, nearest first along each direction. Shortens the longest side until there are at most `limit`, but keeps one.
export function offsets(steps, spans, limit) {
  const n = steps.map(s => Math.min(Math.abs(s), 1000) + 1);
  while (n[0] * n[1] * n[2] > Math.max(1, limit)) n[n.indexOf(Math.max(...n))]--;
  const out = [];
  for (let x = 0; x < n[0]; x++) for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++)
    out.push([x, y, z].map((v, i) => v * spans[i] * Math.sign(steps[i])));
  return out;
}

// Where a copy goes when a block is clicked: against the clicked side. If the click is in line with an earlier spot of
// the same group, the copy keeps to that line, so a ring lands exactly on the end of its tube. Otherwise it is centred.
export function restAgainst(span, hit, normal, spots = []) {
  const line = spots.find(s => s && normal.every((n, i) => n || (hit.cell[i] >= s[i] && hit.cell[i] < s[i] + span[i])));
  return hit.cell.map((v, i) => normal[i] > 0 ? v + 1 : normal[i] < 0 ? v - span[i] : line ? line[i] : v - Math.floor((span[i] - 1) / 2));
}
// The nearest free place for a copy, straight along one direction. Returns the step, or null if there is none.
export function nextFree(dir, span, fits, most = 1000) {
  for (let n = 1; n <= most; n++) { const by = dir.map((d, i) => d * (span[i] + n - 1)); if (fits(by)) return by; }
  return null;
}

// How far along the ray it enters a group's box, or null if it misses. Cells are centred on whole numbers.
export function enters({ o, d }, lo, span) {
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) {
    const a = (lo[i] - 0.5 - o[i]) / d[i], b = (lo[i] + span[i] - 0.5 - o[i]) / d[i];
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
  }
  return near <= far && Number.isFinite(near) ? near : null;
}

// How many steps along one axis can matter: to the far side of the design, and clear of the mirrored copy if the mirror
// lies across the way. None if the group and its mirrored copy overlap and moving along this axis cannot part them.
export function stepsWorthTrying({ lo, span, forward, bounds, plane, selfClash }) {
  if (selfClash && plane === undefined) return 0;
  const past = forward ? bounds[1] - lo + 1 : lo + span - bounds[0], across = plane === undefined ? 0 : Math.ceil(Math.abs(plane - 2 * lo)) + 2 * span + (bounds[1] - bounds[0]);
  return Math.min(1000, Math.max(0, past) + across + 2);
}

// How far along one axis through `start` the pointer is, and how far the pointer passes from that line. Null when looking along it.
function alongLine(start, { o, d }, a) {
  const w = start.map((v, i) => v - o[i]), wd = dot(w, d), flat = 1 - d[a] * d[a]; if (flat < 0.01) return null;
  const t = (d[a] * wd - w[a]) / flat, away = wd + t * d[a];
  return away > 0 ? { t, gap: Math.hypot(...[0, 1, 2].map(i => w[i] + (i === a ? t : 0) - away * d[i])) } : null;
}
// Where a drag points in the upright plane through its start: level, up or down at one of three slopes, or straight up.
// Gives { axis, side, run, rise, steps, far }: rise is negative going down, steps counts blocks (level, upright) or rises
// (sloped), far is the level distance. On screen a slope can look like a level line the other way; the level line wins
// when the pointer is about as close to it, unless `fixed`.
export function tiltDrag(start, ray, { axis, side, fixed }) {
  const { o, d } = ray, wide = 2 - axis;
  const level = (a, l) => ({ axis: a, side: l.t < 0 ? -1 : 1, run: 1, rise: 0, steps: Math.round(Math.abs(l.t)), far: Math.abs(l.t), off: l.gap });
  const own = alongLine(start, ray, axis), other = !fixed && alongLine(start, ray, wide);
  const best = r => other && Math.abs(other.t) >= 2 && other.gap < r.off + 0.35 && !(own && own.gap < 0.35) ? level(wide, other) : r;
  // From steep above, a pointer slightly to one side looks like a lot of height, so it has to be clearly off the line.
  if (own && own.gap < 0.8) return best(level(axis, own));
  const t = (start[wide] - o[wide]) / d[wide];
  // Seen edge-on, height and distance look the same.
  if (Math.abs(d[wide]) < 0.12 || !(t > 0)) return best({ off: Infinity }).axis === undefined ? null : level(wide, other);
  let far = (o[axis] + d[axis] * t - start[axis]) * side; const up = o[1] + d[1] * t - start[1];
  if (far < 0) { far = -far; side = -side; }
  const lean = Math.atan2(Math.abs(up), far) * 180 / Math.PI, way = Math.sign(up), high = Math.abs(up);
  if (lean < 16) return best({ axis, side, run: 1, rise: 0, steps: Math.round(far), far, off: high });
  if (lean > 77) return best({ axis, side, run: 0, rise: way, steps: Math.round(high), far, off: far });
  const [run, rise] = lean < 36 ? [2, 1] : lean < 54 ? [1, 1] : [1, 2], along = (far * run + high * rise) / (run * run + rise * rise);
  return best({ axis, side, run, rise: rise * way, steps: Math.max(1, Math.round(along + (run === rise ? 1 : 0.5))), far, off: Math.abs(far * rise - high * run) / Math.hypot(run, rise) });
}
