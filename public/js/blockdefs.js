// ---------------------------------------------------------------------------
// Block catalog. Single source of truth for every block type:
//   - category / colour (drives palette grouping + Material colours)
//   - whether it is a statement head
//   - which clauses may snap beneath a head
//   - canonical clause rank, so generated SQL always orders clauses validly
//     regardless of the order the user stacked them in
//   - make(): the default field shape for a fresh block
//
// Field shapes are documented here and are the contract shared by
// codegen.js (model -> SQL) and parser.js (SQL -> model).
// ---------------------------------------------------------------------------

export const CATEGORIES = {
  statement: { label: 'Statements', color: '#1a73e8' }, // Google blue
  source:    { label: 'Sources',    color: '#00897b' }, // teal
  filter:    { label: 'Filters',    color: '#f9ab00' }, // amber
  shape:     { label: 'Shaping',    color: '#1e8e3e' }, // green
};

let _seq = 0;
export function uid(prefix = 'b') {
  return `${prefix}_${(++_seq).toString(36)}_${Date.now().toString(36)}`;
}

// A fresh WHERE/HAVING condition row.
export function cond() {
  return { bool: 'AND', left: '', op: '=', right: '', rightKind: 'value' };
}

export const BLOCKS = {
  // ----- statement heads --------------------------------------------------
  select: {
    category: 'statement', label: 'SELECT', isHead: true,
    allowedClauses: ['from', 'join', 'where', 'groupBy', 'having', 'orderBy', 'limit'],
    // items: array of select-list entries. Each entry is one of:
    //   { kind:'star' }
    //   { kind:'column',    column, alias }
    //   { kind:'aggregate', fn, column, alias }
    //   { kind:'expr',      text, alias }
    make: () => ({ distinct: false, items: [{ kind: 'star' }] }),
  },
  insert: {
    category: 'statement', label: 'INSERT INTO', isHead: true, allowedClauses: [],
    // columns: string[], rows: string[][] (each inner array aligns with columns)
    make: () => ({ table: '', columns: [''], rows: [['']] }),
  },
  update: {
    category: 'statement', label: 'UPDATE', isHead: true, allowedClauses: ['where'],
    // assignments: { column, value }[]
    make: () => ({ table: '', assignments: [{ column: '', value: '' }] }),
  },
  delete: {
    category: 'statement', label: 'DELETE FROM', isHead: true, allowedClauses: ['where'],
    make: () => ({ table: '' }),
  },
  createTable: {
    category: 'statement', label: 'CREATE TABLE', isHead: true, allowedClauses: [],
    // columns: { name, type, constraint }[]
    make: () => ({ table: '', ifNotExists: false, columns: [{ name: 'id', type: 'SERIAL', constraint: 'PRIMARY KEY' }] }),
  },
  dropTable: {
    category: 'statement', label: 'DROP TABLE', isHead: true, allowedClauses: [],
    make: () => ({ table: '', ifExists: true }),
  },

  // ----- clauses ----------------------------------------------------------
  from:    { category: 'source', label: 'FROM',     rank: 10, make: () => ({ table: '', alias: '' }) },
  join:    { category: 'source', label: 'JOIN',     rank: 20, make: () => ({ joinType: 'INNER', table: '', alias: '', left: '', op: '=', right: '' }) },
  where:   { category: 'filter', label: 'WHERE',    rank: 30, make: () => ({ conditions: [cond()] }) },
  groupBy: { category: 'shape',  label: 'GROUP BY', rank: 40, make: () => ({ columns: [''] }) },
  having:  { category: 'filter', label: 'HAVING',   rank: 50, make: () => ({ conditions: [cond()] }) },
  orderBy: { category: 'shape',  label: 'ORDER BY', rank: 60, make: () => ({ items: [{ column: '', dir: 'ASC' }] }) },
  limit:   { category: 'shape',  label: 'LIMIT',    rank: 70, make: () => ({ count: '10', offset: '' }) },
};

// Palette display order, grouped by category in the UI.
export const PALETTE_ORDER = [
  'select', 'insert', 'update', 'delete', 'createTable', 'dropTable',
  'from', 'join',
  'where', 'having',
  'groupBy', 'orderBy', 'limit',
];

export const OPERATORS = ['=', '<>', '>', '<', '>=', '<=', 'LIKE', 'IN', 'IS NULL', 'IS NOT NULL'];
export const NO_RHS = new Set(['IS NULL', 'IS NOT NULL']);
export const JOIN_TYPES = ['INNER', 'LEFT', 'RIGHT', 'FULL'];
export const AGG_FUNCS = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'];
export const COLUMN_TYPES = ['SERIAL', 'INTEGER', 'BIGINT', 'TEXT', 'VARCHAR(255)', 'NUMERIC(10,2)', 'BOOLEAN', 'DATE', 'TIMESTAMP'];
export const COLUMN_CONSTRAINTS = ['', 'PRIMARY KEY', 'NOT NULL', 'UNIQUE', 'NOT NULL UNIQUE'];

export function isHead(type) {
  return !!BLOCKS[type]?.isHead;
}
export function colorOf(type) {
  return CATEGORIES[BLOCKS[type]?.category]?.color || '#5f6368';
}
