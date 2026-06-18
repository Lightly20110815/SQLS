// The block workspace: renders scripts, edits block fields inline, and handles
// drag-and-drop with vertical snapping (Scratch-style). Owns the block-mode
// workspace state.

import {
  BLOCKS, OPERATORS, NO_RHS, JOIN_TYPES, AGG_FUNCS,
  COLUMN_TYPES, COLUMN_CONSTRAINTS, isHead, colorOf, uid, cond,
} from './blockdefs.js';
import {
  createWorkspace, createBlock, findScript, detachFrom, insertAfter, blockIndex,
} from './model.js';
import { generate } from './codegen.js';

// --- tiny DOM helper ---------------------------------------------------------
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') e.className = v;
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return e;
}

export function createCanvas({ canvasEl, hintEl, liveSqlTextEl, paletteEl, onChange }) {
  let ws = createWorkspace();
  let drag = null;     // active drag operation
  let pending = null;  // pointer-down awaiting threshold

  // ---- public surface ------------------------------------------------------
  const ctl = {
    getWorkspace: () => ws,
    setWorkspace(next) { ws = next || createWorkspace(); render(); },
    render,
    sql: () => generate(ws),
    addBlock(type) {                       // click-to-add from palette
      const stack = [createBlock(type)];
      const pos = cascadePos();
      ws.scripts.push({ id: uid('s'), x: pos.x, y: pos.y, blocks: stack });
      render();
    },
    beginNewBlockDrag(type, ev) { startPointer(ev, { kind: 'new', type }); },
  };

  let cascade = 0;
  function cascadePos() {
    const p = { x: 40 + (cascade % 5) * 26, y: 36 + (cascade % 5) * 26 };
    cascade++;
    return p;
  }

  function touch() {
    updateLiveSql();
    onChange?.();
  }
  function updateLiveSql() {
    const sql = generate(ws);
    if (liveSqlTextEl) liveSqlTextEl.textContent = sql || '—';
  }

  // ---- field-editor primitives --------------------------------------------
  const text = (val, attrs, oninput) =>
    h('input', { class: 'field', value: val ?? '', ...attrs, oninput });
  const tableField = (val, oninput) =>
    h('input', { class: 'field', list: 'dl-tables', placeholder: '表名', value: val ?? '', oninput });
  const colField = (val, oninput, ph = '列') =>
    h('input', { class: 'field grow', list: 'dl-columns', placeholder: ph, value: val ?? '', oninput });
  const sel = (options, val, onchange, cls = 'field') => {
    const s = h('select', { class: cls, onchange });
    for (const o of options) {
      const opt = h('option', { value: o }, o === '' ? '—' : o);
      if (o === val) opt.selected = true;
      s.appendChild(opt);
    }
    return s;
  };
  const lbl = (t) => h('span', { class: 'lbl' }, t);
  const addBtn = (t, onclick) => h('button', { class: 'row-add', onclick }, t);
  const delRow = (onclick) => h('button', { class: 'row-del', title: '删除', onclick }, '×');

  // ---- per-type block bodies ----------------------------------------------
  function bodySelect(b) {
    const f = b.fields;
    const rows = [];
    rows.push(h('label', { class: 'toggle' },
      h('input', { type: 'checkbox', checked: f.distinct, onchange: (e) => { f.distinct = e.target.checked; touch(); } }),
      'DISTINCT 去重'));

    f.items.forEach((it, i) => {
      const kindSel = sel(['star', 'column', 'aggregate', 'expr'].map(String), it.kind,
        (e) => { it.kind = e.target.value; if (it.kind === 'aggregate' && !it.fn) it.fn = 'COUNT'; render(); }, 'field short');
      // relabel options
      [...kindSel.options].forEach((o) => {
        o.textContent = { star: '*', column: '列', aggregate: '聚合', expr: '表达式' }[o.value];
      });
      const parts = [kindSel];
      if (it.kind === 'star') {
        parts.push(h('span', { class: 'lbl' }, '所有列'));
      } else if (it.kind === 'aggregate') {
        parts.push(sel(AGG_FUNCS, it.fn || 'COUNT', (e) => { it.fn = e.target.value; touch(); }, 'field short'));
        parts.push(colField(it.column, (e) => { it.column = e.target.value; touch(); }, '列 / *'));
        parts.push(lbl('AS'), text(it.alias, { class: 'field short', placeholder: '别名' }, (e) => { it.alias = e.target.value; touch(); }));
      } else if (it.kind === 'column') {
        parts.push(colField(it.column, (e) => { it.column = e.target.value; touch(); }));
        parts.push(lbl('AS'), text(it.alias, { class: 'field short', placeholder: '别名' }, (e) => { it.alias = e.target.value; touch(); }));
      } else {
        parts.push(text(it.text, { class: 'field grow', placeholder: '表达式' }, (e) => { it.text = e.target.value; touch(); }));
        parts.push(lbl('AS'), text(it.alias, { class: 'field short', placeholder: '别名' }, (e) => { it.alias = e.target.value; touch(); }));
      }
      parts.push(delRow(() => { f.items.splice(i, 1); if (!f.items.length) f.items.push({ kind: 'star' }); render(); }));
      rows.push(h('div', { class: 'row' }, ...parts));
    });
    rows.push(h('div', { class: 'row' },
      addBtn('+ 列', () => { f.items.push({ kind: 'column', column: '', alias: '' }); render(); }),
      addBtn('+ 聚合', () => { f.items.push({ kind: 'aggregate', fn: 'COUNT', column: '*', alias: '' }); render(); })));
    return rows;
  }

  function bodyInsert(b) {
    const f = b.fields;
    const rows = [h('div', { class: 'row' }, lbl('表'), tableField(f.table, (e) => { f.table = e.target.value; touch(); }))];

    // columns
    const colRow = h('div', { class: 'row' }, lbl('列'));
    f.columns.forEach((c, i) => {
      colRow.appendChild(text(c, { class: 'field short', placeholder: '列' }, (e) => { f.columns[i] = e.target.value; touch(); }));
    });
    colRow.appendChild(addBtn('+', () => { f.columns.push(''); f.rows.forEach((r) => r.push('')); render(); }));
    colRow.appendChild(delRow(() => { if (f.columns.length > 1) { f.columns.pop(); f.rows.forEach((r) => r.pop()); render(); } }));
    rows.push(colRow);

    // value rows
    f.rows.forEach((r, ri) => {
      const vr = h('div', { class: 'row' }, lbl(ri === 0 ? 'VALUES' : ''));
      r.forEach((v, ci) => vr.appendChild(text(v, { class: 'field short', placeholder: '值' }, (e) => { r[ci] = e.target.value; touch(); })));
      vr.appendChild(delRow(() => { if (f.rows.length > 1) { f.rows.splice(ri, 1); render(); } }));
      rows.push(vr);
    });
    rows.push(h('div', { class: 'row' }, addBtn('+ 行', () => { f.rows.push(f.columns.map(() => '')); render(); })));
    return rows;
  }

  function bodyUpdate(b) {
    const f = b.fields;
    const rows = [h('div', { class: 'row' }, lbl('表'), tableField(f.table, (e) => { f.table = e.target.value; touch(); }))];
    f.assignments.forEach((a, i) => {
      rows.push(h('div', { class: 'row' },
        lbl('SET'),
        colField(a.column, (e) => { a.column = e.target.value; touch(); }),
        lbl('='),
        text(a.value, { class: 'field grow', placeholder: '值' }, (e) => { a.value = e.target.value; touch(); }),
        delRow(() => { if (f.assignments.length > 1) { f.assignments.splice(i, 1); render(); } })));
    });
    rows.push(h('div', { class: 'row' }, addBtn('+ 赋值', () => { f.assignments.push({ column: '', value: '' }); render(); })));
    return rows;
  }

  function bodyDelete(b) {
    const f = b.fields;
    return [h('div', { class: 'row' }, lbl('表'), tableField(f.table, (e) => { f.table = e.target.value; touch(); }))];
  }

  function bodyCreate(b) {
    const f = b.fields;
    const rows = [h('div', { class: 'row' },
      lbl('表'), tableField(f.table, (e) => { f.table = e.target.value; touch(); }),
      h('label', { class: 'toggle' },
        h('input', { type: 'checkbox', checked: f.ifNotExists, onchange: (e) => { f.ifNotExists = e.target.checked; touch(); } }),
        'IF NOT EXISTS'))];
    f.columns.forEach((c, i) => {
      rows.push(h('div', { class: 'row' },
        text(c.name, { class: 'field short', placeholder: '列名' }, (e) => { c.name = e.target.value; touch(); }),
        sel(COLUMN_TYPES, c.type, (e) => { c.type = e.target.value; touch(); }, 'field'),
        sel(COLUMN_CONSTRAINTS, c.constraint, (e) => { c.constraint = e.target.value; touch(); }, 'field'),
        delRow(() => { if (f.columns.length > 1) { f.columns.splice(i, 1); render(); } })));
    });
    rows.push(h('div', { class: 'row' }, addBtn('+ 列', () => { f.columns.push({ name: '', type: 'TEXT', constraint: '' }); render(); })));
    return rows;
  }

  function bodyDrop(b) {
    const f = b.fields;
    return [h('div', { class: 'row' },
      lbl('表'), tableField(f.table, (e) => { f.table = e.target.value; touch(); }),
      h('label', { class: 'toggle' },
        h('input', { type: 'checkbox', checked: f.ifExists, onchange: (e) => { f.ifExists = e.target.checked; touch(); } }),
        'IF EXISTS'))];
  }

  function bodyFrom(b) {
    const f = b.fields;
    return [h('div', { class: 'row' },
      tableField(f.table, (e) => { f.table = e.target.value; touch(); }),
      lbl('别名'), text(f.alias, { class: 'field short', placeholder: '别名' }, (e) => { f.alias = e.target.value; touch(); }))];
  }

  function bodyJoin(b) {
    const f = b.fields;
    return [
      h('div', { class: 'row' },
        sel(JOIN_TYPES, f.joinType, (e) => { f.joinType = e.target.value; touch(); }, 'field short'),
        tableField(f.table, (e) => { f.table = e.target.value; touch(); }),
        lbl('别名'), text(f.alias, { class: 'field short', placeholder: '别名' }, (e) => { f.alias = e.target.value; touch(); })),
      h('div', { class: 'row' },
        lbl('ON'),
        colField(f.left, (e) => { f.left = e.target.value; touch(); }, '左列'),
        sel(['=', '<>', '>', '<', '>=', '<='], f.op, (e) => { f.op = e.target.value; touch(); }, 'field tiny'),
        colField(f.right, (e) => { f.right = e.target.value; touch(); }, '右列')),
    ];
  }

  function conditionRows(conds) {
    const rows = [];
    conds.forEach((c, i) => {
      const parts = [];
      if (i > 0) parts.push(sel(['AND', 'OR'], c.bool, (e) => { c.bool = e.target.value; touch(); }, 'field tiny'));
      else parts.push(h('span', { class: 'bool-tag' }, 'WHERE'));
      parts.push(colField(c.left, (e) => { c.left = e.target.value; touch(); }, '列'));
      parts.push(sel(OPERATORS, c.op, (e) => { c.op = e.target.value; render(); }, 'field'));
      if (!NO_RHS.has(c.op)) {
        const ph = c.op === 'IN' ? '值1, 值2, …' : '值';
        parts.push(text(c.right, { class: 'field grow', placeholder: ph }, (e) => { c.right = e.target.value; touch(); }));
        // value-vs-column toggle
        parts.push(h('button', {
          class: 'chip-add', title: '在「字面量」与「列引用」之间切换',
          onclick: () => { c.rightKind = c.rightKind === 'column' ? 'value' : 'column'; render(); },
        }, c.rightKind === 'column' ? '列' : 'abc'));
      }
      parts.push(delRow(() => { conds.splice(i, 1); if (!conds.length) conds.push(cond()); render(); }));
      rows.push(h('div', { class: 'row' }, ...parts));
    });
    return rows;
  }

  function bodyWhere(b) {
    const f = b.fields;
    return [...conditionRows(f.conditions),
      h('div', { class: 'row' }, addBtn('+ 条件', () => { f.conditions.push(cond()); render(); }))];
  }

  function bodyGroupBy(b) {
    const f = b.fields;
    const rows = [];
    const row = h('div', { class: 'row' });
    f.columns.forEach((c, i) => {
      row.appendChild(colField(c, (e) => { f.columns[i] = e.target.value; touch(); }));
      row.appendChild(delRow(() => { if (f.columns.length > 1) { f.columns.splice(i, 1); render(); } }));
    });
    rows.push(row);
    rows.push(h('div', { class: 'row' }, addBtn('+ 列', () => { f.columns.push(''); render(); })));
    return rows;
  }

  function bodyOrderBy(b) {
    const f = b.fields;
    const rows = [];
    f.items.forEach((it, i) => {
      rows.push(h('div', { class: 'row' },
        colField(it.column, (e) => { it.column = e.target.value; touch(); }),
        sel(['ASC', 'DESC'], it.dir, (e) => { it.dir = e.target.value; touch(); }, 'field short'),
        delRow(() => { if (f.items.length > 1) { f.items.splice(i, 1); render(); } })));
    });
    rows.push(h('div', { class: 'row' }, addBtn('+ 列', () => { f.items.push({ column: '', dir: 'ASC' }); render(); })));
    return rows;
  }

  function bodyLimit(b) {
    const f = b.fields;
    return [h('div', { class: 'row' },
      lbl('行数'), text(f.count, { class: 'field short', placeholder: 'n' }, (e) => { f.count = e.target.value; touch(); }),
      lbl('OFFSET'), text(f.offset, { class: 'field short', placeholder: '0' }, (e) => { f.offset = e.target.value; touch(); }))];
  }

  const BODIES = {
    select: bodySelect, insert: bodyInsert, update: bodyUpdate, delete: bodyDelete,
    createTable: bodyCreate, dropTable: bodyDrop,
    from: bodyFrom, join: bodyJoin, where: bodyWhere, having: bodyWhere,
    groupBy: bodyGroupBy, orderBy: bodyOrderBy, limit: bodyLimit,
  };

  // ---- block + script rendering -------------------------------------------
  function renderBlock(block, scriptId) {
    const color = colorOf(block.type);
    const el = h('div', { class: 'block' + (isHead(block.type) ? ' head' : '') });
    el.dataset.block = block.id;
    el.dataset.script = scriptId;
    el.style.setProperty('--block-color', color);

    const grip = h('div', { class: 'grip' },
      h('span', { class: 'kw' }, BLOCKS[block.type].label),
      h('span', { class: 'spacer' }),
      h('button', {
        class: 'del', title: '删除积木',
        onpointerdown: (e) => e.stopPropagation(),
        onclick: (e) => { e.stopPropagation(); deleteBlock(scriptId, block.id); },
      }, '×'));
    grip.style.background = color;
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      startPointer(e, { kind: 'move', scriptId, blockId: block.id });
    });
    el.appendChild(grip);

    const body = h('div', { class: 'body' }, ...(BODIES[block.type]?.(block) || []));
    el.appendChild(body);
    return el;
  }

  function renderScript(script) {
    const s = h('div', { class: 'script' });
    s.dataset.script = script.id;
    s.style.left = script.x + 'px';
    s.style.top = script.y + 'px';
    for (const b of script.blocks) s.appendChild(renderBlock(b, script.id));
    return s;
  }

  function render() {
    // preserve focus target if a field is being edited
    canvasEl.querySelectorAll('.script').forEach((n) => n.remove());
    for (const script of ws.scripts) canvasEl.appendChild(renderScript(script));
    if (hintEl) hintEl.style.display = ws.scripts.length ? 'none' : '';
    updateLiveSql();
  }

  function deleteBlock(scriptId, blockId) {
    const script = findScript(ws, scriptId);
    if (!script) return;
    const i = blockIndex(script, blockId);
    if (i < 0) return;
    script.blocks.splice(i, 1);
    if (!script.blocks.length) ws.scripts = ws.scripts.filter((s) => s.id !== scriptId);
    render();
    touch();
  }

  // ---- drag & drop ---------------------------------------------------------
  function startPointer(e, info) {
    pending = { x0: e.clientX, y0: e.clientY, info, started: false };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  }

  function onMove(e) {
    if (!pending) return;
    if (!pending.started) {
      if (Math.hypot(e.clientX - pending.x0, e.clientY - pending.y0) < 4) return;
      pending.started = true;
      beginDrag(pending, e);
    }
    moveGhost(e);
    updateSnap(e);
  }

  function beginDrag(p, e) {
    let stack;
    if (p.info.kind === 'move') {
      stack = detachFrom(ws, p.info.scriptId, p.info.blockId);
      render();
    } else {
      stack = [createBlock(p.info.type)];
    }
    const ghost = h('div', { class: 'script dragging' });
    ghost.style.position = 'fixed';
    ghost.style.pointerEvents = 'none';
    ghost.style.zIndex = '60';
    for (const b of stack) ghost.appendChild(renderBlock(b, '__ghost__'));
    document.body.appendChild(ghost);
    drag = { ...p.info, stack, ghost, offsetX: 22, offsetY: 16, snap: null };
    moveGhost(e);
  }

  function moveGhost(e) {
    if (!drag) return;
    drag.ghost.style.left = (e.clientX - drag.offsetX) + 'px';
    drag.ghost.style.top = (e.clientY - drag.offsetY) + 'px';
  }

  function clearIndicator() {
    canvasEl.querySelectorAll('.snap-indicator').forEach((n) => n.remove());
  }

  function updateSnap(e) {
    if (!drag) return;
    clearIndicator();
    drag.snap = null;
    const dragType = drag.stack[0].type;
    if (isHead(dragType)) return; // statement heads do not snap under things

    const gx = e.clientX - drag.offsetX;
    const gy = e.clientY - drag.offsetY;
    let best = null;
    canvasEl.querySelectorAll('.block').forEach((blockEl) => {
      const scriptId = blockEl.dataset.script;
      const script = findScript(ws, scriptId);
      if (!script) return;
      const headType = script.blocks[0]?.type;
      const allowed = BLOCKS[headType]?.allowedClauses || [];
      if (!allowed.includes(dragType)) return;
      const r = blockEl.getBoundingClientRect();
      const dx = gx - r.left;
      const dy = gy - r.bottom;
      if (dx > -60 && dx < 160 && dy > -26 && dy < 40) {
        const dist = Math.abs(dy) + Math.abs(dx) * 0.2;
        if (!best || dist < best.dist) best = { dist, r, scriptId, blockId: blockEl.dataset.block };
      }
    });
    if (best) {
      drag.snap = { scriptId: best.scriptId, blockId: best.blockId };
      const cr = canvasEl.getBoundingClientRect();
      const ind = h('div', { class: 'snap-indicator' });
      ind.style.left = (best.r.left - cr.left + canvasEl.scrollLeft) + 'px';
      ind.style.top = (best.r.bottom - cr.top + canvasEl.scrollTop - 1) + 'px';
      ind.style.width = best.r.width + 'px';
      canvasEl.appendChild(ind);
    }
  }

  function onUp(e) {
    window.removeEventListener('pointermove', onMove);
    if (!pending) return;
    const wasStarted = pending.started;
    const info = pending.info;
    pending = null;

    if (!wasStarted) {
      // a click, not a drag
      if (info.kind === 'new') ctl.addBlock(info.type);
      return;
    }
    finishDrag(e);
  }

  function finishDrag(e) {
    if (!drag) return;
    drag.ghost.remove();
    clearIndicator();

    // dropped over the palette = trash
    const overPalette = paletteEl && paletteEl.contains(document.elementFromPoint(e.clientX, e.clientY));
    if (overPalette) {
      // move-stack was already detached; new-stack was never added → nothing to do
    } else if (drag.snap) {
      insertAfter(ws, drag.snap.scriptId, drag.snap.blockId, drag.stack);
    } else {
      const cr = canvasEl.getBoundingClientRect();
      const x = Math.max(8, e.clientX - cr.left + canvasEl.scrollLeft - drag.offsetX);
      const y = Math.max(8, e.clientY - cr.top + canvasEl.scrollTop - drag.offsetY);
      ws.scripts.push({ id: uid('s'), x, y, blocks: drag.stack });
    }
    drag = null;
    render();
    touch();
  }

  render();
  return ctl;
}
