// Live database schema, cached for the block palette's autocompletion.
import { api } from './api.js';

export const schemaState = { tables: {} };

export async function loadSchema() {
  try {
    const res = await api.schema();
    if (res.ok) {
      schemaState.tables = res.tables;
      populateDatalists();
    }
  } catch {
    /* offline / server starting — palette still works as free text */
  }
  return schemaState;
}

function populateDatalists() {
  const dlT = document.getElementById('dl-tables');
  const dlC = document.getElementById('dl-columns');
  if (!dlT || !dlC) return;
  const tables = Object.keys(schemaState.tables);
  const cols = new Set();
  for (const t of tables) {
    for (const c of schemaState.tables[t]) {
      cols.add(c.name);
      cols.add(`${t}.${c.name}`);
    }
  }
  dlT.innerHTML = tables.map((t) => `<option value="${t}">`).join('');
  dlC.innerHTML = [...cols].map((c) => `<option value="${c}">`).join('');
}
