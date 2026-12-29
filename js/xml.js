// A small XML reader for game files. Works the same in Node and in browsers.
const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = s => s.includes('&') ? s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : NAMED[e] ?? m) : s;

export const escapeXml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
export const child = (n, name) => n?.children.find(c => c.name === name);
export const childText = (n, name) => child(n, name)?.text;
export const childrenOf = (n, name) => n ? n.children.filter(c => c.name === name) : [];

export function parseXml(text) {
  const attr = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const root = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  let i = 0;
  const until = (mark, from) => { const e = text.indexOf(mark, from); if (e < 0) throw new Error('The file ends too early.'); return e; };
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    const top = stack[stack.length - 1];
    const raw = text.slice(i, lt < 0 ? text.length : lt);
    if (raw && stack.length > 1) top.text += decode(raw);
    else if (raw.replace(/^\uFEFF/, '').trim()) throw new Error('This is not an XML file.');
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) { i = until('-->', lt) + 3; continue; }
    if (text.startsWith('<![CDATA[', lt)) { const e = until(']]>', lt); top.text += text.slice(lt + 9, e); i = e + 3; continue; }
    if (text[lt + 1] === '?' || text[lt + 1] === '!') { i = until('>', lt) + 1; continue; }
    // A '>' inside a quoted attribute does not end the tag.
    let gt = lt + 1, quote = '';
    for (; gt < text.length; gt++) { const c = text[gt]; if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break; }
    if (gt >= text.length) throw new Error('The file ends too early.');
    i = gt + 1;
    if (text[lt + 1] === '/') {
      const name = text.slice(lt + 2, gt).trim();
      if (stack.length < 2 || top.name !== name) throw new Error(`Unexpected </${name}>.`);
      top.text = top.text.trim();
      stack.pop();
      continue;
    }
    const closed = text[gt - 1] === '/';
    const body = text.slice(lt + 1, closed ? gt - 1 : gt);
    const name = body.match(/^[^\s/>]+/)?.[0];
    if (!name) throw new Error('This is not an XML file.');
    const node = { name, attrs: {}, children: [], text: '' };
    if (body.length > name.length) for (const m of body.slice(name.length).matchAll(attr)) node.attrs[m[1]] = decode(m[2] ?? m[3]);
    top.children.push(node);
    if (!closed) stack.push(node);
  }
  if (stack.length > 1) throw new Error(`<${stack.at(-1).name}> is never closed.`);
  if (!root.children.length) throw new Error('This is not an XML file.');
  return root.children[0];
}
