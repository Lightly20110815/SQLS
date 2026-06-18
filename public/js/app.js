// Application bootstrap: wires the palette, canvas, code editor, mode toggle,
// run/reset actions and the results panel together.

import { api } from './api.js';
import { loadSchema } from './schema.js';
import { createCanvas } from './canvas.js';
import { renderPalette } from './palette.js';
import { renderResults } from './results.js';
import { parseSql } from './parser.js';

const $ = (id) => document.getElementById(id);

const canvasEl = $('canvas');
const hintEl = $('canvas-hint');
const liveSqlEl = $('live-sql');
const liveSqlTextEl = $('live-sql-text');
const editorEl = $('editor');
const sqlInput = $('sql-input');
const paletteEl = $('palette');
const resultsBody = $('results-body');
const resultsMeta = $('results-meta');
const btnRun = $('btn-run');
const btnReset = $('btn-reset');

let mode = 'blocks';

const canvas = createCanvas({ canvasEl, hintEl, liveSqlTextEl, paletteEl });
renderPalette(paletteEl, canvas);

// ---- snackbar ---------------------------------------------------------------
let snackTimer;
function snackbar(msg, isErr = false) {
  const el = $('snackbar');
  el.textContent = msg;
  el.className = 'snackbar show' + (isErr ? ' err' : '');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => { el.className = 'snackbar' + (isErr ? ' err' : ''); }, 3400);
}

// ---- mode switching ---------------------------------------------------------
function showMode(next) {
  mode = next;
  const blocks = next === 'blocks';
  canvasEl.classList.toggle('hidden', !blocks);
  liveSqlEl.classList.toggle('hidden', !blocks);
  editorEl.classList.toggle('hidden', blocks);
  document.querySelectorAll('#mode-toggle button').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === next);
  });
}

function switchTo(next) {
  if (next === mode) return;
  if (next === 'code') {
    sqlInput.value = canvas.sql();
    showMode('code');
  } else {
    const { scripts, unparsed } = parseSql(sqlInput.value);
    if (scripts.length === 0 && sqlInput.value.trim()) {
      snackbar('无法将当前 SQL 还原为积木，已留在代码模式', true);
      return; // keep the user's code; do not switch
    }
    canvas.setWorkspace({ scripts });
    showMode('blocks');
    if (unparsed.length) snackbar(`有 ${unparsed.length} 条语句无法转为积木，已跳过`, true);
  }
}

document.querySelectorAll('#mode-toggle button').forEach((b) => {
  b.addEventListener('click', () => switchTo(b.dataset.mode));
});

// ---- run / reset ------------------------------------------------------------
async function run() {
  const sql = (mode === 'code' ? sqlInput.value : canvas.sql()).trim();
  if (!sql) { snackbar('还没有可运行的 SQL', true); return; }
  btnRun.disabled = true;
  btnRun.textContent = '运行中…';
  try {
    const resp = await api.execute(sql);
    renderResults(resultsBody, resultsMeta, resp);
    if (resp.ok) loadSchema(); // tables / columns may have changed
  } catch (err) {
    renderResults(resultsBody, resultsMeta, { ok: false, error: '无法连接服务器：' + err.message });
  } finally {
    btnRun.disabled = false;
    btnRun.textContent = '▶ 运行';
  }
}

btnRun.addEventListener('click', run);
sqlInput.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
});

btnReset.addEventListener('click', async () => {
  if (!confirm('确定把演示数据库恢复到初始状态吗？这会丢弃所有数据改动。')) return;
  const r = await api.reset();
  if (r.ok) { snackbar('演示数据库已重置'); loadSchema(); }
  else snackbar('重置失败：' + r.error, true);
});

// ---- boot -------------------------------------------------------------------
async function boot() {
  await loadSchema();
  // Seed the canvas with a friendly starter query so it isn't blank.
  const starter = `SELECT name, city, age
FROM customers
WHERE age > 30
ORDER BY age DESC
LIMIT 5`;
  const { scripts } = parseSql(starter);
  canvas.setWorkspace({ scripts });
}

boot();
