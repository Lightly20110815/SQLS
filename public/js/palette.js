// Render the left-hand block palette, grouped by category.
import { BLOCKS, CATEGORIES, PALETTE_ORDER, colorOf } from './blockdefs.js';

const CAT_LABELS = {
  statement: '语句',
  source: '数据源',
  filter: '筛选',
  shape: '排序 / 整形',
};

export function renderPalette(paletteEl, canvas) {
  paletteEl.innerHTML = '';
  const byCat = {};
  for (const type of PALETTE_ORDER) {
    const cat = BLOCKS[type].category;
    (byCat[cat] ??= []).push(type);
  }
  for (const cat of Object.keys(CATEGORIES)) {
    const types = byCat[cat];
    if (!types) continue;
    const h3 = document.createElement('h3');
    h3.textContent = CAT_LABELS[cat] || CATEGORIES[cat].label;
    paletteEl.appendChild(h3);
    for (const type of types) {
      const el = document.createElement('div');
      el.className = 'palette-block';
      el.style.background = colorOf(type);
      el.title = '拖到画布，或点击添加';
      const kw = document.createElement('span');
      kw.className = 'kw';
      kw.textContent = BLOCKS[type].label;
      el.appendChild(kw);
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        canvas.beginNewBlockDrag(type, e);
      });
      paletteEl.appendChild(el);
    }
  }
}
