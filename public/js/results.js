// Render the result panel from a /api/execute response.

function esc(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function cellText(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function renderTable(r) {
  const fields = r.fields && r.fields.length ? r.fields : Object.keys(r.rows[0] || {});
  const thead = `<thead><tr>${fields.map((f) => `<th>${esc(f)}</th>`).join('')}</tr></thead>`;
  const body = r.rows
    .map((row) => {
      const tds = fields
        .map((f) => {
          const t = cellText(row[f]);
          return t === null ? '<td class="null">NULL</td>' : `<td>${esc(t)}</td>`;
        })
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');
  const table = document.createElement('table');
  table.className = 'result-table';
  table.innerHTML = thead + `<tbody>${body}</tbody>`;
  return table;
}

export function renderResults(bodyEl, metaEl, resp) {
  bodyEl.innerHTML = '';

  if (!resp || !resp.ok) {
    metaEl.textContent = `✗ 执行失败 · ${resp?.elapsedMs ?? 0} ms`;
    const div = document.createElement('div');
    div.className = 'msg err';
    div.textContent = '✗ ' + (resp?.error || '未知错误');
    if (resp?.hint) {
      const h = document.createElement('div');
      h.className = 'hint';
      h.textContent = '提示：' + resp.hint;
      div.appendChild(h);
    }
    bodyEl.appendChild(div);
    return;
  }

  const results = resp.results || [];
  const totalRows = results.reduce((n, r) => n + (r.rows?.length || 0), 0);
  metaEl.textContent = `✓ ${results.length} 条语句 · ${totalRows} 行 · ${resp.elapsedMs} ms`;

  if (!results.length) {
    bodyEl.innerHTML = '<div class="placeholder">无输出</div>';
    return;
  }

  for (const r of results) {
    if (r.rows && r.rows.length) {
      bodyEl.appendChild(renderTable(r));
    } else {
      const div = document.createElement('div');
      div.className = 'msg ok';
      const verb = r.command || 'OK';
      div.textContent = `✓ ${verb}${r.rowCount != null ? ` · 影响 ${r.rowCount} 行` : ''}`;
      bodyEl.appendChild(div);
    }
  }
}
