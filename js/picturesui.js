// The window that reads the game's own block pictures from the player's folder.
import { PictureReader, groupPictures } from './pictures.js';
const $ = id => document.getElementById(id);

// Pictures for some of a mod's own files, by path.
export async function modPictures(reader, paths, files) {
  const out = {};
  for (const p of new Set(paths)) { const f = files.get(p), pic = f && await reader.read(f.file); if (pic) out[p] = pic; }
  return out;
}
export class PicturesWindow {
  constructor(page) {
    this.page = page; $('pickpics').onclick = () => $('picfiles').click(); $('picsdone').onclick = () => $('picswindow').close();
    $('picfiles').onchange = () => { const files = [...$('picfiles').files]; $('picfiles').value = ''; this.read(files); };
  }
  open() { if (!this.busy) $('picstatus').textContent = ''; $('picswindow').showModal(); }
  async read(files) {
    if (this.busy) return;
    const status = $('picstatus'), found = groupPictures(files.map(file => ({ path: file.webkitRelativePath || file.name, file })));
    if (!found.size) { status.textContent = files.length ? 'There are no block pictures in that folder. Pick the Cubes folder shown above.' : 'That folder is empty.'; return; }
    this.busy = true; $('pickpics').disabled = true; let reader, n = 0; const got = new Map();
    try {
      reader = new PictureReader();
      if (!reader.ready) { status.textContent = 'This browser cannot read the game’s picture format. Chrome, Edge or Firefox on a computer that runs the game should work.'; return; }
      for (const [path, f] of found) { if (n++ % 25 === 0) { status.textContent = `Reading picture ${n.toLocaleString()} of ${found.size.toLocaleString()}…`; await new Promise(ok => setTimeout(ok)); } const pic = await reader.read(f.file); if (pic) got.set(path, pic); }
      if (!got.size) { status.textContent = 'None of those pictures could be read.'; return; }
      const kept = await this.page.use(got), missed = found.size - got.size;
      status.textContent = `Done. ${got.size.toLocaleString()} pictures added.${missed ? ` ${missed.toLocaleString()} could not be read.` : ''}${kept ? '' : ' This browser cannot remember them, so you will need to choose the folder again next time.'}`;
    } catch (e) { console.error(e); status.textContent = 'Reading stopped because of a problem. Try again.'; }
    finally { reader?.close(); this.busy = false; $('pickpics').disabled = false; }
  }
}
