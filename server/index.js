import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, waitForDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SEED_PATH = path.join(__dirname, 'seed.sql');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(PUBLIC_DIR));

/**
 * Normalise node-postgres results into a flat, JSON-friendly shape.
 * A multi-statement query returns an array of result objects.
 */
function shapeResults(result) {
  const list = Array.isArray(result) ? result : [result];
  return list.map((r) => ({
    command: r.command || null,
    rowCount: r.rowCount,
    fields: (r.fields || []).map((f) => f.name),
    rows: r.rows || [],
  }));
}

// --- Execute arbitrary SQL against the live playground database ----------
// This is intentionally unrestricted: SQLS is a local learning sandbox bound
// to 127.0.0.1. Do NOT expose this server to an untrusted network.
app.post('/api/execute', async (req, res) => {
  const sql = String(req.body?.sql ?? '').trim();
  if (!sql) return res.status(400).json({ ok: false, error: 'Empty SQL statement.' });

  const started = Date.now();
  try {
    const result = await pool.query(sql);
    res.json({ ok: true, elapsedMs: Date.now() - started, results: shapeResults(result) });
  } catch (err) {
    res.json({
      ok: false,
      elapsedMs: Date.now() - started,
      error: err.message,
      // PostgreSQL reports a 1-based character offset for syntax errors.
      position: err.position != null ? Number(err.position) : null,
      hint: err.hint || null,
    });
  }
});

// --- Schema introspection: powers the block palette dropdowns -------------
app.get('/api/schema', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT table_name, column_name, data_type, ordinal_position
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position;
    `);
    const tables = {};
    for (const r of rows) {
      (tables[r.table_name] ??= []).push({ name: r.column_name, type: r.data_type });
    }
    res.json({ ok: true, tables });
  } catch (err) {
    res.json({ ok: false, error: err.message });
  }
});

// --- Reset the playground to its seeded state -----------------------------
app.post('/api/reset', async (_req, res) => {
  try {
    const seed = fs.readFileSync(SEED_PATH, 'utf8');
    await pool.query(seed);
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: false, error: err.message });
  }
});

// Auto-seed on first boot if the playground looks empty.
async function ensureSeeded() {
  const { rows } = await pool.query(`
    SELECT COUNT(*)::int AS n
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'customers';
  `);
  if (rows[0].n === 0) {
    console.log('[seed] empty playground detected — applying seed.sql');
    await pool.query(fs.readFileSync(SEED_PATH, 'utf8'));
  }
}

const PORT = Number(process.env.PORT || 4321);

async function main() {
  console.log('[boot] waiting for PostgreSQL…');
  await waitForDb();
  await ensureSeeded();
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`\n  SQLS ready → http://127.0.0.1:${PORT}\n`);
  });
}

main().catch((err) => {
  console.error('[fatal] could not start SQLS:', err.message);
  process.exit(1);
});
