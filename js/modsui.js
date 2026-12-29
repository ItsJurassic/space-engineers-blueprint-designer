// The Mods window: pick a folder, read it, switch mods on and off.
import { groupMods, readMod, vanillaParts, modName, modLink } from './mods.js';
import { PictureReader } from './pictures.js';
import { modPictures } from './picturesui.js';
const $ = id => document.getElementById(id);

// A small copy of the mod's own picture, for the list.
async function shrink(file) {
  try {
    const img = await createImageBitmap(file), c = document.createElement('canvas'), k = 144 / Math.min(img.width, img.height);
    c.width = c.height = 144; c.getContext('2d').drawImage(img, (144 - img.width * k) / 2, (144 - img.height * k) / 2, img.width * k, img.height * k); img.close();
    return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
  } catch { return null; }
}

export class ModsWindow {
  constructor(page) {
    this.page = page; this.urls = []; this.busy = false;
    $('pickmods').onclick = () => $('modfiles').click();
    $('modfiles').onchange = () => { const files = [...$('modfiles').files]; $('modfiles').value = ''; this.read(files); };
    $('modsdone').onclick = () => $('modswindow').close();
  }
  open() { if (!this.busy) $('modstatus').textContent = ''; this.draw(); $('modswindow').showModal(); }
  kept(ok) { if (!ok) $('modstatus').textContent = 'This browser cannot remember mods. You will need to choose the folder again next time.'; }

  async read(files) {
    if (this.busy) return;
    const { mods, problem } = groupMods(files.map(file => ({ path: file.webkitRelativePath || file.name, file, slice: async (s, e) => new Uint8Array(await file.slice(s, e).arrayBuffer()) })));
    const status = $('modstatus');
    if (problem) { status.textContent = problem; return; }
    this.busy = true; $('pickmods').disabled = true;
    const got = [], vanilla = vanillaParts(this.page.data); let n = 0, skipped = 0, none = 0, reader;
    try {
      reader = new PictureReader();
      for (const [id, map] of mods) {
        n++; const at = `Reading mod ${n} of ${mods.size}`; status.textContent = `${at}…`;
        await new Promise(ok => setTimeout(ok));
        let m; try { m = await readMod(id, map, vanilla, (i, of) => { if (i % 20 === 0) status.textContent = `${at}, block ${i} of ${of}…`; }); } catch { skipped++; continue; }
        skipped += m.skipped;
        if (!m.blocks.length) { none++; continue; }
        got.push({ id, label: '', on: false, blocks: m.blocks, components: m.components, pics: await modPictures(reader, m.blocks.flatMap(b => b.icons), map), thumb: m.thumb && await shrink(m.thumb.file) });
      }
      const old = this.page.get(), fresh = got.map(m => { const was = old.find(o => o.id === m.id); return was ? { ...m, label: was.label, on: was.on } : m; });
      const used = await this.page.use([...old.map(o => fresh.find(m => m.id === o.id) ?? o), ...fresh.filter(m => !old.some(o => o.id === m.id))]);
      const say = (k, one, many) => k ? ` ${k.toLocaleString()} ${k === 1 ? one : many}` : '';
      status.textContent = !used ? 'Nothing was changed.' : `${got.length ? `Found ${got.length} ${got.length === 1 ? 'mod' : 'mods'} with blocks. Turn on the ones you want.` : 'None of these mods add blocks.'}${got.length ? say(none, 'other has no blocks.', 'others have no blocks.') : ''}${say(skipped, 'file or block could not be read and was skipped.', 'files or blocks could not be read and were skipped.')}`;
    } catch (e) { console.error(e); status.textContent = 'Reading stopped because of a problem. Try choosing one mod’s folder.'; }
    finally { reader?.close(); this.busy = false; $('pickmods').disabled = false; this.draw(); }
  }

  draw() {
    const { el } = this.page, mods = this.page.get();
    this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = [];
    $('modrows').replaceChildren(...mods.map(m => {
      const link = modLink(m), names = [...new Set(m.blocks.map(b => b.name))];
      const label = el('input', { type: 'text', value: m.label, maxLength: 60, placeholder: `Mod ${m.id}` }); label.setAttribute('aria-label', `Your name for mod ${m.id}`);
      label.onchange = () => this.page.relabel(m.id, label.value.trim());
      const on = el('input', { type: 'checkbox', checked: m.on, disabled: this.busy }); on.setAttribute('role', 'switch'); on.setAttribute('aria-label', `Use blocks from ${modName(m)}`);
      on.onchange = async () => { await this.page.use(this.page.get().map(x => x.id === m.id ? { ...x, on: on.checked } : x)); this.draw(); };
      const drop = el('button', { type: 'button', textContent: 'Remove', disabled: this.busy }); drop.setAttribute('aria-label', `Remove ${modName(m)} from this list`);
      drop.onclick = async () => { await this.page.use(this.page.get().filter(x => x.id !== m.id)); this.draw(); };
      let pic = el('div', { className: 'noimage' });
      if (m.thumb) { const u = URL.createObjectURL(m.thumb); this.urls.push(u); pic = el('img', { src: u, alt: '' }); }
      return el('div', { className: 'mod' }, pic,
        el('div', {}, label, el('p', {}, link ? el('a', { href: link, target: '_blank', rel: 'noopener', textContent: 'Workshop page' }) : 'Mod on this computer', ` · ${m.id} · ${m.blocks.length.toLocaleString()} ${m.blocks.length === 1 ? 'block' : 'blocks'}`),
          el('p', { textContent: names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '') }), ...(m.pics ? [] : [el('p', { textContent: 'Choose its folder again to see its real block pictures.' })])),
        el('div', { className: 'side2' }, el('label', { className: 'switch' }, on, m.on ? 'On' : 'Off'), drop));
    }));
    const clashes = this.page.clashes(), c = $('modclash'); c.hidden = !clashes.length;
    if (clashes.length) c.textContent = `${clashes.length === 1 ? 'One block is' : `${clashes.length} blocks are`} in more than one of these mods, so the lower one in the list is used: ${clashes.slice(0, 5).map(x => `${this.page.blockName(x.key)} from ${modName(mods.find(m => m.id === x.mods.at(-1)))}`).join(', ')}${clashes.length > 5 ? ', and more' : ''}.`;
  }
}
