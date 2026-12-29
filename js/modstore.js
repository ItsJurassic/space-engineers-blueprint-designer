// Remembers mods and block pictures in this browser, so each folder is only picked once. Never throws: storage can be missing or full.
const run = (mode, act) => new Promise((ok, no) => {
  const open = indexedDB.open('se-blueprint-designer', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('mods');
  open.onerror = open.onblocked = () => no(open.error);
  open.onsuccess = () => {
    const db = open.result, t = db.transaction('mods', mode), r = act(t.objectStore('mods'));
    t.oncomplete = () => { db.close(); ok(r.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); };
  };
});
const good = m => m && typeof m.id === 'string' && Array.isArray(m.blocks) && m.blocks.length > 0 && m.components && typeof m.components === 'object';
export async function loadMods() { try { const d = await run('readonly', s => s.get('list')); return Array.isArray(d) ? d.filter(good) : []; } catch { return []; } }
export async function loadPictures() { try { const m = await run('readonly', s => s.get('pictures')); return m instanceof Map ? m : new Map(); } catch { return new Map(); } }
export async function savePictures(map) { try { await run('readwrite', s => s.put(map, 'pictures')); return true; } catch { return false; } }
export async function saveMods(list) { try { await run('readwrite', s => s.put(list, 'list')); return true; } catch { return false; } }
