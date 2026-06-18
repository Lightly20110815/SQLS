// model -> SQL. Pure, DOM-free. Clauses are emitted in canonical SQL order
// (via BLOCKS[type].rank) so the output is always valid regardless of the
// order the user stacked clause blocks.

import { BLOCKS, NO_RHS } from './blockdefs.js';

// Render a literal value. `kind` is 'value' (a literal) or 'column' (an
// identifier / column reference emitted verbatim).
export function lit(raw, kind = 'value') {
  const v = (raw ?? '').toString().trim();
  if (kind === 'column') return v;
  if (v === '') return "''";
  if (/^-?\d+(\.\d+)?$/.test(v)) return v;                 // number
  if (/^(TRUE|FALSE|NULL)$/i.test(v)) return v.toUpperCase(); // keyword
  if (/^'.*'$/.test(v)) return v;                          // already quoted
  return `'${v.replace(/'/g, "''")}'`;                     // quote + escape
}

function condSql(c) {
  const left = (c.left || '').trim();
  if (NO_RHS.has(c.op)) return `${left} ${c.op}`;
  if (c.op === 'IN') {
    const items = String(c.right || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => lit(s, c.rightKind))
      .join(', ');
    return `${left} IN (${items})`;
  }
  return `${left} ${c.op} ${lit(c.right, c.rightKind)}`;
}

function conditionsSql(conds) {
  return (conds || [])
    .filter((c) => (c.left || '').trim())
    .map((c, i) => (i ? ` ${c.bool} ` : '') + condSql(c))
    .join('');
}

function selectItemSql(it) {
  const alias = it.alias ? ` AS ${it.alias}` : '';
  switch (it.kind) {
    case 'star': return '*';
    case 'aggregate': return `${it.fn}(${it.column || '*'})${alias}`;
    case 'expr': return `${(it.text || '').trim()}${alias}`;
    case 'column':
    default: return `${(it.column || '').trim()}${alias}`;
  }
}

// Group attached clause blocks by type (singular clauses keep the first;
// joins are collected in order).
function collectClauses(blocks) {
  const map = {};
  const joins = [];
  for (const b of blocks.slice(1)) {
    if (b.type === 'join') { joins.push(b); continue; }
    if (!map[b.type]) map[b.type] = b;
  }
  return { map, joins };
}

function genSelect(head, blocks) {
  const f = head.fields;
  const items = (f.items || []).map(selectItemSql).filter(Boolean);
  const lines = [`SELECT ${f.distinct ? 'DISTINCT ' : ''}${items.join(', ') || '*'}`];
  const { map, joins } = collectClauses(blocks);

  if (map.from) {
    const ff = map.from.fields;
    if (ff.table) lines.push(`FROM ${ff.table}${ff.alias ? ` ${ff.alias}` : ''}`);
  }
  for (const j of joins) {
    const jf = j.fields;
    if (!jf.table) continue;
    const on = jf.left && jf.right ? ` ON ${jf.left} ${jf.op || '='} ${jf.right}` : '';
    lines.push(`${jf.joinType || 'INNER'} JOIN ${jf.table}${jf.alias ? ` ${jf.alias}` : ''}${on}`);
  }
  if (map.where) {
    const w = conditionsSql(map.where.fields.conditions);
    if (w) lines.push(`WHERE ${w}`);
  }
  if (map.groupBy) {
    const cols = (map.groupBy.fields.columns || []).map((c) => c.trim()).filter(Boolean);
    if (cols.length) lines.push(`GROUP BY ${cols.join(', ')}`);
  }
  if (map.having) {
    const h = conditionsSql(map.having.fields.conditions);
    if (h) lines.push(`HAVING ${h}`);
  }
  if (map.orderBy) {
    const items2 = (map.orderBy.fields.items || [])
      .filter((i) => (i.column || '').trim())
      .map((i) => `${i.column.trim()} ${i.dir || 'ASC'}`);
    if (items2.length) lines.push(`ORDER BY ${items2.join(', ')}`);
  }
  if (map.limit) {
    const { count, offset } = map.limit.fields;
    if (count !== '' && count != null) {
      lines.push(`LIMIT ${count}${offset ? ` OFFSET ${offset}` : ''}`);
    }
  }
  return lines.join('\n');
}

function genInsert(head) {
  const f = head.fields;
  const cols = (f.columns || []).map((c) => c.trim()).filter(Boolean);
  const colPart = cols.length ? ` (${cols.join(', ')})` : '';
  const rows = (f.rows || [])
    .map((r) => `(${r.map((v) => lit(v, 'value')).join(', ')})`)
    .join(', ');
  return `INSERT INTO ${f.table || 'table'}${colPart}\nVALUES ${rows}`;
}

function genUpdate(head, blocks) {
  const f = head.fields;
  const sets = (f.assignments || [])
    .filter((a) => (a.column || '').trim())
    .map((a) => `${a.column} = ${lit(a.value, 'value')}`);
  const lines = [`UPDATE ${f.table || 'table'}`, `SET ${sets.join(', ')}`];
  const { map } = collectClauses(blocks);
  if (map.where) {
    const w = conditionsSql(map.where.fields.conditions);
    if (w) lines.push(`WHERE ${w}`);
  }
  return lines.join('\n');
}

function genDelete(head, blocks) {
  const f = head.fields;
  const lines = [`DELETE FROM ${f.table || 'table'}`];
  const { map } = collectClauses(blocks);
  if (map.where) {
    const w = conditionsSql(map.where.fields.conditions);
    if (w) lines.push(`WHERE ${w}`);
  }
  return lines.join('\n');
}

function genCreate(head) {
  const f = head.fields;
  const cols = (f.columns || [])
    .filter((c) => (c.name || '').trim())
    .map((c) => `  ${c.name} ${c.type}${c.constraint ? ` ${c.constraint}` : ''}`);
  const ine = f.ifNotExists ? 'IF NOT EXISTS ' : '';
  return `CREATE TABLE ${ine}${f.table || 'table'} (\n${cols.join(',\n')}\n)`;
}

function genDrop(head) {
  const f = head.fields;
  return `DROP TABLE ${f.ifExists ? 'IF EXISTS ' : ''}${f.table || 'table'}`;
}

const GENERATORS = {
  select: genSelect,
  insert: genInsert,
  update: genUpdate,
  delete: genDelete,
  createTable: genCreate,
  dropTable: genDrop,
};

// One script -> one SQL statement (no trailing semicolon).
export function generateScript(script) {
  if (!script.blocks.length) return '';
  const head = script.blocks[0];
  const gen = GENERATORS[head.type];
  if (!gen) return ''; // a clause-only / orphan stack produces nothing
  return gen(head, script.blocks);
}

// Whole workspace -> SQL text. Scripts ordered top-to-bottom, left-to-right.
export function generate(ws) {
  return ws.scripts
    .filter((s) => BLOCKS[s.blocks[0]?.type]?.isHead)
    .slice()
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((s) => generateScript(s) + ';')
    .filter((s) => s.length > 1)
    .join('\n\n');
}
