// SQL -> model. A focused recursive-descent / segment parser for the subset of
// SQL that the block catalog supports: SELECT, INSERT, UPDATE, DELETE,
// CREATE TABLE, DROP TABLE. Best-effort: statements it cannot understand are
// returned in `unparsed` so the caller can warn instead of losing them.
//
// Returns { scripts, unparsed }. Scripts use the same shape as model.js.

import { BLOCKS, uid, cond } from './blockdefs.js';

// --- low level: track string + paren context so we never match keywords
// inside string literals or sub-queries ------------------------------------
function context(sql) {
  const inStr = new Array(sql.length).fill(false);
  const depth = new Array(sql.length).fill(0);
  let s = false, q = '', d = 0;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (s) { inStr[i] = true; depth[i] = d; if (ch === q) s = false; continue; }
    if (ch === "'" || ch === '"') { s = true; q = ch; inStr[i] = true; depth[i] = d; continue; }
    if (ch === '(') { depth[i] = d; d++; continue; }
    if (ch === ')') { d = Math.max(0, d - 1); depth[i] = d; continue; }
    depth[i] = d;
  }
  return { inStr, depth };
}

// Split into statements on top-level semicolons.
function splitStatements(sql) {
  const { inStr, depth } = context(sql);
  const out = [];
  let start = 0;
  for (let i = 0; i < sql.length; i++) {
    if (sql[i] === ';' && !inStr[i] && depth[i] === 0) {
      out.push(sql.slice(start, i));
      start = i + 1;
    }
  }
  out.push(sql.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

// Split `s` on a top-level delimiter regex, returning the pieces between
// matches (delimiter excluded).
function splitTop(s, delimChar) {
  const { inStr, depth } = context(s);
  const out = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === delimChar && !inStr[i] && depth[i] === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((p) => p.trim()).filter((p) => p.length);
}

// Find top-level keyword boundaries; returns [{ kw, start, end (of match) }].
function keywordHits(s, regex) {
  const { inStr, depth } = context(s);
  const hits = [];
  let m;
  regex.lastIndex = 0;
  while ((m = regex.exec(s))) {
    const i = m.index;
    if (!inStr[i] && depth[i] === 0) {
      hits.push({ kw: m[0].replace(/\s+/g, ' ').toUpperCase(), start: i, end: i + m[0].length });
    }
    if (m.index === regex.lastIndex) regex.lastIndex++;
  }
  return hits;
}

const CLAUSE_RE = /\b(LEFT\s+JOIN|RIGHT\s+JOIN|FULL\s+JOIN|INNER\s+JOIN|JOIN|FROM|WHERE|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT)\b/ig;
const BOOL_RE = /\b(AND|OR)\b/ig;

function mk(type, fields) { return { id: uid(), type, fields }; }
function script(blocks, y) { return { id: uid('s'), x: 48, y, blocks }; }

// --- value helpers ----------------------------------------------------------
// Store a literal for round-tripping: strip surrounding quotes (codegen
// re-quotes). Detect whether the rhs is a column reference vs a literal.
function unquote(v) {
  const t = v.trim();
  if (/^'.*'$/.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  return t;
}
function rhsKind(v) {
  const t = v.trim();
  if (/^'.*'$/.test(t)) return 'value';
  if (/^-?\d+(\.\d+)?$/.test(t)) return 'value';
  if (/^(TRUE|FALSE|NULL)$/i.test(t)) return 'value';
  if (/^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)?$/.test(t)) return 'column';
  return 'value';
}

// --- condition expression -> condition rows ---------------------------------
function parseConditions(expr) {
  const hits = keywordHits(expr, BOOL_RE);
  const parts = [];
  let start = 0;
  let prevBool = 'AND';
  for (const h of hits) {
    parts.push({ bool: prevBool, text: expr.slice(start, h.start).trim() });
    prevBool = h.kw;
    start = h.end;
  }
  parts.push({ bool: prevBool, text: expr.slice(start).trim() });

  const conds = [];
  for (const p of parts) {
    if (!p.text) continue;
    const c = cond();
    c.bool = p.bool;
    let m;
    if ((m = /^(.+?)\s+IS\s+NOT\s+NULL$/i.exec(p.text))) {
      c.left = m[1].trim(); c.op = 'IS NOT NULL'; c.right = '';
    } else if ((m = /^(.+?)\s+IS\s+NULL$/i.exec(p.text))) {
      c.left = m[1].trim(); c.op = 'IS NULL'; c.right = '';
    } else if ((m = /^(.+?)\s+IN\s*\((.*)\)$/i.exec(p.text))) {
      c.left = m[1].trim(); c.op = 'IN';
      const items = splitTop(m[2], ',').map(unquote);
      c.right = items.join(', ');
      c.rightKind = 'value';
    } else if ((m = /^(.+?)\s*(<>|>=|<=|=|>|<|LIKE)\s*(.+)$/i.exec(p.text))) {
      c.left = m[1].trim();
      c.op = m[2].toUpperCase();
      c.rightKind = rhsKind(m[3]);
      c.right = c.rightKind === 'value' ? unquote(m[3]) : m[3].trim();
    } else {
      c.left = p.text; c.op = '='; c.right = '';
    }
    conds.push(c);
  }
  return conds.length ? conds : [cond()];
}

// --- select list -> items ----------------------------------------------------
function parseSelectItems(listText) {
  const raw = splitTop(listText, ',');
  if (!raw.length) return [{ kind: 'star' }];
  return raw.map((piece) => {
    let text = piece.trim();
    let alias = '';
    // Treat a trailing "AS name" as the column alias.
    if (/\s+AS\s+/i.test(text)) {
      const parts = text.split(/\s+AS\s+/i);
      text = parts[0].trim();
      alias = parts[1].trim();
    }
    if (text === '*') return { kind: 'star' };
    let m;
    if ((m = /^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(.*?)\s*\)$/i.exec(text))) {
      return { kind: 'aggregate', fn: m[1].toUpperCase(), column: m[2].trim() || '*', alias };
    }
    if (/^[A-Za-z_]\w*(\.[A-Za-z_*]\w*)?$/.test(text) || /^[A-Za-z_]\w*\.\*$/.test(text)) {
      return { kind: 'column', column: text, alias };
    }
    return { kind: 'expr', text, alias };
  });
}

// --- statement parsers -------------------------------------------------------
function parseSelect(stmt, y) {
  const body = stmt.replace(/^\s*SELECT\s+/i, '');
  let rest = body;
  let distinct = false;
  if (/^DISTINCT\s+/i.test(rest)) { distinct = true; rest = rest.replace(/^DISTINCT\s+/i, ''); }

  const hits = keywordHits(rest, CLAUSE_RE);
  const listText = hits.length ? rest.slice(0, hits[0].start) : rest;
  const head = mk('select', { distinct, items: parseSelectItems(listText) });
  const blocks = [head];

  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const segEnd = i + 1 < hits.length ? hits[i + 1].start : rest.length;
    const seg = rest.slice(h.end, segEnd).trim();
    if (h.kw === 'FROM') {
      const [table, alias] = splitName(seg);
      blocks.push(mk('from', { table, alias }));
    } else if (h.kw.endsWith('JOIN')) {
      const joinType = h.kw === 'JOIN' ? 'INNER' : h.kw.split(' ')[0];
      const onIdx = seg.search(/\bON\b/i);
      const tablePart = onIdx >= 0 ? seg.slice(0, onIdx) : seg;
      const onPart = onIdx >= 0 ? seg.slice(onIdx + 2) : '';
      const [table, alias] = splitName(tablePart);
      const om = /^\s*(.+?)\s*(<>|>=|<=|=|>|<)\s*(.+?)\s*$/.exec(onPart);
      blocks.push(mk('join', {
        joinType, table, alias,
        left: om ? om[1].trim() : '', op: om ? om[2] : '=', right: om ? om[3].trim() : '',
      }));
    } else if (h.kw === 'WHERE') {
      blocks.push(mk('where', { conditions: parseConditions(seg) }));
    } else if (h.kw === 'GROUP BY') {
      blocks.push(mk('groupBy', { columns: splitTop(seg, ',') }));
    } else if (h.kw === 'HAVING') {
      blocks.push(mk('having', { conditions: parseConditions(seg) }));
    } else if (h.kw === 'ORDER BY') {
      const items = splitTop(seg, ',').map((it) => {
        const mm = /^(.*?)\s+(ASC|DESC)$/i.exec(it);
        return mm ? { column: mm[1].trim(), dir: mm[2].toUpperCase() } : { column: it.trim(), dir: 'ASC' };
      });
      blocks.push(mk('orderBy', { items: items.length ? items : [{ column: '', dir: 'ASC' }] }));
    } else if (h.kw === 'LIMIT') {
      const mm = /^(\d+)(?:\s+OFFSET\s+(\d+))?/i.exec(seg.trim());
      blocks.push(mk('limit', { count: mm ? mm[1] : seg.trim(), offset: mm && mm[2] ? mm[2] : '' }));
    }
  }
  return script(blocks, y);
}

// "table alias" / "table AS alias" / "table" -> [table, alias]
function splitName(text) {
  const t = text.trim().replace(/\s+AS\s+/i, ' ');
  const parts = t.split(/\s+/).filter(Boolean);
  return [parts[0] || '', parts[1] || ''];
}

function parseInsert(stmt, y) {
  const m = /^\s*INSERT\s+INTO\s+([A-Za-z_]\w*)\s*(\(([^)]*)\))?\s*VALUES\s*(.+)$/is.exec(stmt);
  if (!m) return null;
  const table = m[1];
  const columns = m[3] ? splitTop(m[3], ',') : [''];
  // Extract each top-level (...) value group, then split each row's values.
  const rowsText = m[4].trim().replace(/;?\s*$/, '');
  const rows = extractParenGroups(rowsText).map((g) => splitTop(g, ',').map(unquote));
  return script([mk('insert', { table, columns, rows: rows.length ? rows : [['']] })], y);
}

// Pull out the contents of each top-level (...) group from a string.
function extractParenGroups(s) {
  const { inStr } = context(s);
  const groups = [];
  let depth = 0, start = -1;
  for (let i = 0; i < s.length; i++) {
    if (inStr[i]) continue;
    if (s[i] === '(') { if (depth === 0) start = i + 1; depth++; }
    else if (s[i] === ')') { depth--; if (depth === 0 && start >= 0) { groups.push(s.slice(start, i)); start = -1; } }
  }
  return groups;
}

function parseUpdate(stmt, y) {
  const m = /^\s*UPDATE\s+([A-Za-z_]\w*)\s+SET\s+(.+)$/is.exec(stmt);
  if (!m) return null;
  const table = m[1];
  let setPart = m[2];
  let wherePart = '';
  const whits = keywordHits(setPart, /\bWHERE\b/ig);
  if (whits.length) {
    wherePart = setPart.slice(whits[0].end).trim();
    setPart = setPart.slice(0, whits[0].start);
  }
  const assignments = splitTop(setPart, ',').map((a) => {
    const am = /^(.+?)\s*=\s*(.+)$/.exec(a);
    return am ? { column: am[1].trim(), value: unquote(am[2]) } : { column: a.trim(), value: '' };
  });
  const blocks = [mk('update', { table, assignments })];
  if (wherePart) blocks.push(mk('where', { conditions: parseConditions(wherePart) }));
  return script(blocks, y);
}

function parseDelete(stmt, y) {
  const m = /^\s*DELETE\s+FROM\s+([A-Za-z_]\w*)\s*(.*)$/is.exec(stmt);
  if (!m) return null;
  const blocks = [mk('delete', { table: m[1] })];
  const whits = keywordHits(m[2], /\bWHERE\b/ig);
  if (whits.length) {
    blocks.push(mk('where', { conditions: parseConditions(m[2].slice(whits[0].end).trim()) }));
  }
  return script(blocks, y);
}

function parseCreate(stmt, y) {
  const m = /^\s*CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?([A-Za-z_]\w*)\s*\((.*)\)\s*$/is.exec(stmt);
  if (!m) return null;
  const columns = splitTop(m[3], ',').map((def) => {
    const parts = def.trim().split(/\s+/);
    const name = parts.shift() || '';
    const type = parts.shift() || 'TEXT';
    return { name, type: type.toUpperCase(), constraint: parts.join(' ').toUpperCase() };
  });
  return script([mk('createTable', { table: m[2], ifNotExists: !!m[1], columns })], y);
}

function parseDrop(stmt, y) {
  const m = /^\s*DROP\s+TABLE\s+(IF\s+EXISTS\s+)?([A-Za-z_]\w*)/is.exec(stmt);
  if (!m) return null;
  return script([mk('dropTable', { table: m[2], ifExists: !!m[1] })], y);
}

// --- entry point -------------------------------------------------------------
export function parseSql(text) {
  const statements = splitStatements(text || '');
  const scripts = [];
  const unparsed = [];
  let y = 48;
  for (const stmt of statements) {
    let s = null;
    try {
      if (/^\s*SELECT\b/i.test(stmt)) s = parseSelect(stmt, y);
      else if (/^\s*INSERT\b/i.test(stmt)) s = parseInsert(stmt, y);
      else if (/^\s*UPDATE\b/i.test(stmt)) s = parseUpdate(stmt, y);
      else if (/^\s*DELETE\b/i.test(stmt)) s = parseDelete(stmt, y);
      else if (/^\s*CREATE\s+TABLE\b/i.test(stmt)) s = parseCreate(stmt, y);
      else if (/^\s*DROP\s+TABLE\b/i.test(stmt)) s = parseDrop(stmt, y);
    } catch {
      s = null;
    }
    if (s) { scripts.push(s); y += 260; } else { unparsed.push(stmt); }
  }
  return { scripts, unparsed };
}
