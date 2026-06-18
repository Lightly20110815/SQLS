// Thin wrapper around the backend API. Same-origin, so no CORS concerns.

async function post(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return res.json();
}

export const api = {
  execute: (sql) => post('/api/execute', { sql }),
  reset: () => post('/api/reset'),
  schema: async () => (await fetch('/api/schema')).json(),
};
