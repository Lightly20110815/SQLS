import pg from 'pg';

const { Pool } = pg;

// Connection defaults match docker-compose.yml. Override via env if you point
// SQLS at your own PostgreSQL instance.
export const pool = new Pool({
  host: process.env.PGHOST || '127.0.0.1',
  port: Number(process.env.PGPORT || 5433),
  user: process.env.PGUSER || 'sqls',
  password: process.env.PGPASSWORD || 'sqls',
  database: process.env.PGDATABASE || 'sqls_playground',
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', (err) => {
  console.error('[pg pool] unexpected idle client error:', err.message);
});

// Wait until the database accepts connections (used on server boot while the
// Docker container is still warming up).
export async function waitForDb({ retries = 30, delayMs = 1000 } = {}) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const client = await pool.connect();
      client.release();
      return true;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return false;
}
