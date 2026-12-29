// Reads block definitions out of the game's .sbc files (vanilla or mod).
import { parseXml, child, childText, childrenOf } from './xml.js';

const vec = (n, d) => n ? ['x', 'y', 'z'].map(k => Number(n.attrs[k] ?? n.attrs[k.toUpperCase()] ?? childText(n, k.toUpperCase()) ?? d)) : [d, d, d];
const SIDE = { Right: 'Right', Left: 'Left', Top: 'Up', Bottom: 'Down', Front: 'Forward', Back: 'Backward' };
// Where a wall's own x,y (0..size) land in block space, seen the way the game lays its walls out.
const WALL = {
  Right: (x, y, s) => [s[0], y, s[2] - x], Left: (x, y) => [0, y, x],
  Up: (x, y, s) => [x, s[1], s[2] - y], Down: (x, y) => [x, 0, y],
  Forward: (x, y, s) => [s[0] - x, y, 0], Backward: (x, y, s) => [x, y, s[2]],
};
const AXIS = { Right: 0, Left: 0, Up: 1, Down: 1, Forward: 2, Backward: 2 };
const POSITIVE = { Right: true, Up: true, Backward: true };
const round = v => Math.round(v * 1e4) / 1e4;

// Splits one wall rectangle into the cells it covers. rect is [u0,v0,u1,v1] within the cell, u and v being the other two axes in x,y,z order.
function mountCells(side, x0, y0, x1, y1, size) {
  const p = WALL[side](x0, y0, size), q = WALL[side](x1, y1, size), a = AXIS[side];
  const [u, v] = [0, 1, 2].filter(i => i !== a);
  const lo = i => Math.min(p[i], q[i]), hi = i => Math.max(p[i], q[i]);
  const out = [];
  for (let cu = 0; cu < size[u]; cu++) for (let cv = 0; cv < size[v]; cv++) {
    const r = [Math.max(lo(u), cu) - cu, Math.max(lo(v), cv) - cv, Math.min(hi(u), cu + 1) - cu, Math.min(hi(v), cv + 1) - cv].map(round);
    if (r[2] - r[0] < 1e-3 || r[3] - r[1] < 1e-3) continue;
    const cell = [0, 0, 0]; cell[a] = POSITIVE[side] ? size[a] - 1 : 0; cell[u] = cu; cell[v] = cv;
    out.push({ side, cell, rect: r });
  }
  return out;
}

function mounts(def, size) {
  const mp = child(def, 'MountPoints');
  if (!mp || !mp.children.length) return Object.values(SIDE).flatMap(s => {
    const a = AXIS[s];
    const [w, h] = a === 0 ? [size[2], size[1]] : a === 1 ? [size[0], size[2]] : [size[0], size[1]];
    return mountCells(s, 0, 0, w, h, size);
  });
  return childrenOf(mp, 'MountPoint').filter(m => m.attrs.Enabled?.toLowerCase() !== 'false').flatMap(m => {
    const n = k => Number(m.attrs[k]) || 0;
    // Two different blocks do not attach where one's exclusion mask meets the other's properties mask.
    const masks = { ...(n('ExclusionMask') && { excl: n('ExclusionMask') }), ...(n('PropertiesMask') && { prop: n('PropertiesMask') }) };
    return SIDE[m.attrs.Side] ? mountCells(SIDE[m.attrs.Side], n('StartX'), n('StartY'), n('EndX'), n('EndY'), size).map(c => ({ ...c, ...masks })) : [];
  });
}

export const parseDefinitions = text => definitionsIn(parseXml(text));
export function componentsIn(root) {
  return childrenOf(root, 'Components').flatMap(g => childrenOf(g, 'Component')).flatMap(c => {
    const id = child(c, 'Id'), name = childText(id, 'SubtypeId') ?? id?.attrs.Subtype;
    return name ? [{ id: name, nameKey: childText(c, 'DisplayName'), mass: Number(childText(c, 'Mass')) || 0 }] : [];
  });
}
export function definitionsIn(root) {
  if (root.name !== 'Definitions') return [];
  const out = [];
  for (const group of childrenOf(root, 'CubeBlocks')) for (const d of childrenOf(group, 'Definition')) {
    const id = child(d, 'Id'), grid = childText(d, 'CubeSize');
    const type = (childText(id, 'TypeId') ?? id?.attrs.Type ?? '').replace('MyObjectBuilder_', '');
    if (!/^\w+$/.test(type) || (grid !== 'Large' && grid !== 'Small')) continue;
    const subtype = childText(id, 'SubtypeId') ?? id.attrs.Subtype ?? '';
    const size = vec(child(d, 'Size'), 1);
    if (!size.every(n => n > 0 && n <= 200)) { out.push({ key: `${type}/${subtype}`, type, subtype, grid, size, public: true, dlc: false, components: [] }); continue; }
    const comps = new Map();
    for (const c of childrenOf(child(d, 'Components'), 'Component')) if (c.attrs.Subtype) comps.set(c.attrs.Subtype, (comps.get(c.attrs.Subtype) ?? 0) + (Number(c.attrs.Count) || 0));
    out.push({
      key: `${type}/${subtype}`, type, subtype, grid, size,
      nameKey: childText(d, 'DisplayName') ?? subtype,
      center: child(d, 'Center') ? vec(child(d, 'Center'), 0) : size.map(n => Math.floor((n - 1) / 2)),
      topology: childText(child(d, 'CubeDefinition'), 'CubeTopology'),
      model: childText(d, 'Model'),
      icons: childrenOf(d, 'Icon').map(i => i.text?.trim()).filter(Boolean),
      mounts: mounts(d, size),
      components: [...comps],
      pcu: Math.round(Number(childText(d, 'PCU') ?? 1)) || 0,
      mirror: { x: childText(d, 'MirroringX') ?? 'None', y: childText(d, 'MirroringY') ?? 'None', z: childText(d, 'MirroringZ') ?? 'None' },
      mirrorKey: childText(d, 'MirroringBlock') ? `${type}/${childText(d, 'MirroringBlock')}` : undefined,
      pair: childText(d, 'BlockPairName'),
      public: childText(d, 'Public')?.toLowerCase() !== 'false',
      dlc: childrenOf(d, 'DLC').length > 0,
    });
  }
  return out;
}
