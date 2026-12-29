// Reads blocks out of Workshop mods in a folder the player picks. Everything stays in the browser.
import { parseXml, childrenOf, childText } from './xml.js';
import { definitionsIn, componentsIn } from './sbc.js';
import { modelFacts } from './model.js';
import { toBlock, usable, resolveName, modelPath } from './catalog.js';

const WHERE = 'steamapps\\workshop\\content\\244850';
// Sorts picked files by mod. A mod is a folder with a Data folder in it. Each file has a path and slice(start, end).
export function groupMods(files) {
  const mods = new Map(); let bare = false, game = false;
  for (const f of files) {
    let parts = f.path.split('/').filter(Boolean);
    const shop = parts.indexOf('244850'); if (shop >= 0) parts = parts.slice(shop + 1);
    const at = parts.findIndex((p, i) => i < parts.length - 1 && p.toLowerCase() === 'data');
    if (at === 0) bare = true;
    // Models and pictures sit beside Data, so the mod's folder is only known once Data turns up.
    if (at > 0) { const id = parts[at - 1], root = f.path.split('/').filter(Boolean).slice(0, (shop >= 0 ? shop + 1 : 0) + at).join('/'); if (!mods.has(root)) mods.set(root, id); }
  }
  const out = new Map();
  for (const [root, id] of mods) out.set(out.has(id) ? root : id, new Map());
  const roots = [...mods].map(([root, id], i) => [root, [...out.keys()][i]]);
  const find = new Map(roots);
  for (const f of files) {
    const parts = f.path.split('/').filter(Boolean);
    for (let n = 1; n < parts.length; n++) { const id = find.get(parts.slice(0, n).join('/')); if (id !== undefined) { out.get(id).set(parts.slice(n).join('/').toLowerCase(), f); break; } }
  }
  for (const [id, m] of out) if (id.toLowerCase() === 'content' && m.has('data/cubeblocks/cubeblocks_armor.sbc')) { game = true; out.delete(id); }
  if (out.size) return { mods: out };
  return { mods: out, problem: !files.length ? 'That folder is empty.' : game ? `That is the game's own folder. Its blocks are already here. Pick a mod's folder, or the whole ${WHERE} folder.`
    : bare ? 'That is the Data folder inside a mod. Pick the folder above it, the one named after the mod’s number.' : `There are no mods in that folder. Pick a mod's folder, or the whole ${WHERE} folder.` };
}

export function decode(bytes) {
  const kind = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(kind).decode(bytes);
}
// What a mod's blocks may borrow from vanilla ones.
export function vanillaParts(data) {
  return { models: new Map(data.blocks.filter(b => b.model).map(b => [b.model, b])), corners: new Map(data.blocks.filter(b => b.corners).map(b => [b.topology, b.corners])), texts: data.texts, components: data.components };
}

export async function readMod(id, files, vanilla, onStep) {
  const defs = new Map(), texts = {}, raw = []; let skipped = 0;
  for (const [path, f] of files) {
    if (/^data\/.*\bmytexts(\.override)?\.resx$/.test(path)) {
      try { for (const e of childrenOf(parseXml(decode(await f.slice(0))), 'data')) { const v = childText(e, 'value'); if (v) texts[e.attrs.name] = v; } } catch { skipped++; }
    }
    if (!/^data\/.*\.sbc$/.test(path)) continue;
    try {
      const text = decode(await f.slice(0));
      // Ships and scenery are large and hold no definitions of blocks.
      if (!/<Definition[\s>]/.test(text) && !/<Component[\s>]/.test(text) || !/<(CubeBlocks|Components)[\s>]/.test(text)) continue;
      const root = parseXml(text);
      raw.push(...componentsIn(root));
      for (const d of definitionsIn(root)) defs.set(d.key, d);
    } catch { skipped++; }
  }
  const lookup = [texts, vanilla.texts], components = {};
  for (const c of raw) components[c.id] = { label: resolveName(c.nameKey, c.id, ...lookup), mass: c.mass };
  const all = { ...vanilla.components, ...components }, blocks = [];
  const list = [...defs.values()].filter(d => d.public && !d.dlc);
  for (const [i, d] of list.entries()) {
    if (!usable(d)) { skipped++; continue; }
    const path = modelPath(d.model), own = path && files.get(path), same = vanilla.models.get(path);
    let facts = { ports: [] };
    if (own) facts = await modelFacts((s, e) => own.slice(s, e), d, async p => { const g = files.get(modelPath(p)); return g ? (s, e) => g.slice(s, e) : null; });
    else if (same && String(same.size) === String(d.size) && same.grid === d.grid) facts = { ports: same.ports, ...(same.form && { form: same.form }) };
    const corners = d.topology ? vanilla.corners.get(d.topology) ?? vanilla.corners.get('Box') : undefined;
    blocks.push({ ...toBlock(d, { texts: lookup, components: all, corners, facts }), mod: id });
    onStep?.(i + 1, list.length);
  }
  const used = new Set(blocks.flatMap(b => b.components.map(([c]) => c)));
  const thumb = ['thumb.png', 'thumb.jpg', 'thumb.jpeg'].map(n => files.get(n)).find(Boolean) ?? null;
  return { id, blocks, components: Object.fromEntries(Object.entries(components).filter(([c]) => used.has(c))), thumb, skipped };
}

export const modName = m => m.label?.trim() || `Mod ${m.id}`;
// Only Workshop mods have a page; a mod made on this computer has a name instead of a number.
export const modLink = m => /^\d+$/.test(m.id) ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${m.id}` : null;
export const requiredText = (name, mods) => [`${name} uses blocks from ${mods.length === 1 ? 'this mod' : 'these mods'}. Add ${mods.length === 1 ? 'it' : 'them'} to the world before you paste the blueprint, or those blocks will be missing.`, '', ...mods.map(m => `${modName(m)}\r\n  ${modLink(m) ?? `Local mod folder: ${m.id}`}`), ''].join('\r\n');
