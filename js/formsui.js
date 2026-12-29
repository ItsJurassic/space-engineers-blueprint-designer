// The Shapes window: pick a round shape, enter its size, and carry it to where it should go.
import { makeShape, SIDE_MOST } from './forms.js';
const $ = id => document.getElementById(id), METRES = { Large: 2.5, Small: 0.5 };

export class ShapesWindow {
  constructor(page) {
    this.page = page; const w = $('shapewindow');
    w.oninput = e => { if (e.target.name === 'shapekind') this.start(e.target.value); this.draw(); }; $('shapecancel').onclick = () => w.close();
    w.querySelector('form').onsubmit = e => { e.preventDefault(); this.draw(); if (!Array.isArray(this.items)) return; w.close(); page.carry(this.items); };
  }
  open() { const def = this.page.block(); if (def && /armor$/.test(def.category)) $('shapewindow').querySelector(`[name=shapeblock][value="${def.category}"]`).checked = true; this.draw(); $('shapewindow').showModal(); $('shapewidth').select(); }
  // Sizes that suit the shape just picked, going by the width already typed.
  start(kind) {
    const w = Number($('shapewidth').value) || 15, round = kind === 'ball' || kind === 'dome';
    if (round || this.round) $('shapeheight').value = kind === 'ball' ? w : kind === 'dome' ? Math.ceil(w / 2) : 1;
    $('shapelength').value = kind === 'oval' ? Math.round(w * (w * 1.4 > SIDE_MOST ? 0.7 : 1.4)) : w; this.round = round;
  }
  draw() {
    const pick = n => $('shapewindow').querySelector(`[name=${n}]:checked`).value, num = id => $(id).value.trim() === '' ? NaN : Number($(id).value);
    const kind = pick('shapekind'), circle = kind === 'circle', hollow = $('shapehollow').checked;
    $('shapewidthname').textContent = circle ? 'Across' : 'Width'; $('shapelengthrow').hidden = circle; $('shapewallrow').hidden = !hollow;
    $('shapeheighthint').textContent = circle || kind === 'oval' ? 'Make it taller for a column or, if hollow, a tube.' : '';
    const grid = this.page.grid(), width = num('shapewidth'), length = circle ? width : num('shapelength'), height = num('shapeheight');
    const set = this.page.armor(this.page.blocks.find(b => b.grid === grid && b.topology === 'Box' && b.category === pick('shapeblock')));
    this.items = makeShape(set, { kind: circle || kind === 'oval' ? 'round' : kind, width, length, height, hollow, wall: num('shapewall'), smooth: $('shapesmooth').checked });
    const bad = this.items.problem, m = n => (n * METRES[grid]).toLocaleString(undefined, { maximumFractionDigits: 1 });
    $('shapecount').textContent = bad ?? `${this.items.length.toLocaleString()} ${this.items.length === 1 ? 'block' : 'blocks'}, ${m(width)} × ${m(length)} m and ${m(height)} m high`;
    $('shapecount').classList.toggle('bad', !!bad); $('shapeplace').disabled = !!bad;
  }
}
