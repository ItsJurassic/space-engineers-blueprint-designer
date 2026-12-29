// Keeps the current design in the browser as a convenience. Never throws: storage can be missing, full or damaged.
import { isOrientation } from './orient.js';
export const KEY = 'se-blueprint-designer-draft-1';
const three = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const good = i => i && typeof i.key === 'string' && three(i.min) && i.min.every(Number.isInteger) && three(i.color) && isOrientation(i.f, i.u);

// Blocks that cannot be read are left out and counted in `lost`. Null when nothing can be read.
export function loadDraft(storage) {
  try {
    const d = JSON.parse(storage.getItem(KEY));
    if (!d || (d.grid !== 'Large' && d.grid !== 'Small') || !Array.isArray(d.items)) return null;
    const items = d.items.filter(good), lost = d.items.length - items.length;
    if (lost && !items.length) return null;
    return { name: String(d.name ?? 'My blueprint'), grid: d.grid, station: d.station === true, items, lost, mods: Array.isArray(d.mods) ? d.mods.filter(m => typeof m === 'string') : [] };
  } catch { return null; }
}
export function saveDraft(storage, draft) {
  try { storage.setItem(KEY, JSON.stringify(draft)); return true; } catch { return false; }
}
