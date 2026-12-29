// Writes and reads the game's bp.sbc blueprint files.
import { parseXml, child, childText, childrenOf, escapeXml } from './xml.js';
import { isOrientation } from './orient.js';

// The game stores colours as offsets from its own base saturation and value.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const hsvToMask = ([h, s, v]) => [h, s - 0.8, v - 0.55 + 0.1];
export const maskToHsv = ([h, s, v]) => [clamp(h, 0, 1), clamp(s + 0.8, 0, 1), clamp(v + 0.55 - 0.1, 0, 1)];

export function cleanName(name) {
  let n = String(name ?? '').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').slice(0, 60).replace(/^[. ]+|[. ]+$/g, '');
  // Quotes and other removed characters can leave a space before punctuation; that is harmless.
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n += ' ship';
  return n || 'My blueprint';
}

// Imported designs get their own name: the page drops settings and scripts, so its copy must not take the original's folder.
export const copyName = name => / edited$/.test(name) ? cleanName(name) : `${cleanName(cleanName(name).slice(0, 53))} edited`;

const num = v => String(Math.round(v * 1e6) / 1e6 + 0);
const xyz = v => `x="${num(v[0])}" y="${num(v[1])}" z="${num(v[2])}"`;

export function toBlueprintXml(design) {
  const used = new Set();
  // Positive 63-bit numbers, the way the game numbers things. It gives them new ones when you paste.
  const entityId = () => { for (;;) { const [a, b] = crypto.getRandomValues(new Uint32Array(2)); const id = String((BigInt(a & 0x01ffffff) << 32n) | BigInt(b)); if (id !== '0' && !used.has(id)) { used.add(id); return id; } } };
  const name = escapeXml(cleanName(design.name));
  const blocks = [...design.blocks.values()].sort((a, b) => a.id - b.id).map(b => `            <MyObjectBuilder_CubeBlock xsi:type="MyObjectBuilder_${b.def.type}">
              <SubtypeName>${escapeXml(b.def.subtype)}</SubtypeName>${b.def.type === 'CubeBlock' ? '' : `
              <EntityId>${entityId()}</EntityId>`}
              <Min ${xyz(b.min)} />
              <BlockOrientation Forward="${b.f}" Up="${b.u}" />
              <ColorMaskHSV ${xyz(hsvToMask(b.color))} />
            </MyObjectBuilder_CubeBlock>`).join('\n');
  return `<?xml version="1.0"?>
<Definitions xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <ShipBlueprints>
    <ShipBlueprint xsi:type="MyObjectBuilder_ShipBlueprintDefinition">
      <Id Type="MyObjectBuilder_ShipBlueprintDefinition" Subtype="${name}" />
      <DisplayName>${name}</DisplayName>
      <CubeGrids>
        <CubeGrid>
          <SubtypeName />
          <EntityId>${entityId()}</EntityId>
          <PersistentFlags>CastShadows InScene</PersistentFlags>
          <PositionAndOrientation>
            <Position x="0" y="0" z="0" />
            <Forward x="0" y="0" z="-1" />
            <Up x="0" y="1" z="0" />
          </PositionAndOrientation>
          <GridSizeEnum>${design.grid}</GridSizeEnum>
          <CubeBlocks>
${blocks}
          </CubeBlocks>
          <IsStatic>${design.station}</IsStatic>
          <DisplayName>${name}</DisplayName>
          <DestructibleBlocks>true</DestructibleBlocks>
        </CubeGrid>
      </CubeGrids>
      <WorkshopId>0</WorkshopId>
      <OwnerSteamId>0</OwnerSteamId>
      <Points>0</Points>
    </ShipBlueprint>
  </ShipBlueprints>
</Definitions>
`;
}

const vec = (n, d) => n ? ['x', 'y', 'z'].map((k, i) => { const v = Number(n.attrs[k] ?? childText(n, k.toUpperCase())); return Number.isFinite(v) ? v : d[i]; }) : d;

export function readBlueprint(text, catalog) {
  let root;
  try { root = parseXml(text); } catch { throw new Error('This file is not a Space Engineers blueprint. Pick the bp.sbc file inside the blueprint folder.'); }
  const bp = child(child(root, 'ShipBlueprints'), 'ShipBlueprint');
  if (!bp) throw new Error('There is no blueprint in this file. Pick the bp.sbc file inside the blueprint folder.');
  const grids = [...childrenOf(child(bp, 'CubeGrids'), 'CubeGrid'), ...childrenOf(bp, 'CubeGrid')];
  const count = g => child(g, 'CubeBlocks')?.children.length ?? 0;
  const g = grids.reduce((a, b) => count(b) > count(a) ? b : a, grids[0]);
  if (!g || !count(g)) throw new Error('This blueprint has no blocks in it.');
  const items = [], unknown = new Map();
  for (const b of child(g, 'CubeBlocks').children) {
    const typeAttr = Object.keys(b.attrs).find(k => k === 'type' || k.endsWith(':type'));
    const key = `${(typeAttr ? b.attrs[typeAttr] : 'CubeBlock').replace('MyObjectBuilder_', '')}/${childText(b, 'SubtypeName') ?? ''}`;
    if (!catalog.has(key)) { unknown.set(key, (unknown.get(key) ?? 0) + 1); continue; }
    const { Forward: f = 'Forward', Up: u = 'Up' } = child(b, 'BlockOrientation')?.attrs ?? {}, ok = isOrientation(f, u);
    items.push({
      key, min: vec(child(b, 'Min'), [0, 0, 0]).map(Math.round),
      f: ok ? f : 'Forward', u: ok ? u : 'Up',
      color: maskToHsv(vec(child(b, 'ColorMaskHSV'), [0, -1, 0])),
    });
  }
  const id = child(bp, 'Id');
  return {
    name: cleanName(id?.attrs.Subtype ?? childText(id, 'SubtypeId') ?? childText(bp, 'DisplayName')),
    grid: childText(g, 'GridSizeEnum') === 'Small' ? 'Small' : 'Large',
    station: childText(g, 'IsStatic') === 'true', items, unknown, skippedGrids: grids.length - 1,
  };
}
