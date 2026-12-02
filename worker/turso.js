// Turso (libSQL) por HTTPS sin dependencias, con la interfaz prepare/bind/run/first/all/batch que usa la API.
const arg = (v) => v === null || v === undefined ? { type: 'null' }
  : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v })
  : { type: 'text', value: String(v) };

const cell = (c) => c.type === 'null' ? null : c.type === 'integer' || c.type === 'float' ? Number(c.value) : c.value;

const rowsOf = ({ cols = [], rows = [] }) => rows.map((r) => Object.fromEntries(cols.map((c, i) => [c.name, cell(r[i])])));

export function tursoDb(env, fetcher = fetch) {
  if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new Error('DATABASE_UNCONFIGURED');
  const base = new URL(env.TURSO_DATABASE_URL.replace(/^libsql:/, 'https:'));
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('DATABASE_URL');
  const endpoint = new URL('/v2/pipeline', base);

  async function send(request) {
    const res = await fetcher(endpoint, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${env.TURSO_AUTH_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [request, { type: 'close' }] }),
    });
    if (!res.ok) throw new Error('DATABASE_UNAVAILABLE');
    const entry = (await res.json()).results?.[0];
    if (entry?.type !== 'ok' || !entry.response?.result) throw new Error('DATABASE_QUERY');
    return entry.response.result;
  }

  const stmtOf = (sql, args) => ({ sql, args: args.map(arg), want_rows: true });
  const out = (r) => ({ meta: { changes: r.affected_row_count ?? 0 }, results: rowsOf(r) });
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: out(await send({ type: 'execute', stmt: stmtOf(sql, args) })).meta }),
    first: async () => rowsOf(await send({ type: 'execute', stmt: stmtOf(sql, args) }))[0] ?? null,
    all: async () => ({ results: rowsOf(await send({ type: 'execute', stmt: stmtOf(sql, args) })) }),
  });

  return {
    prepare: (sql) => stmt(sql),
    // Una petición: BEGIN, cada sentencia solo si la anterior fue bien, COMMIT o ROLLBACK.
    async batch(list) {
      const n = list.length;
      const steps = [{ stmt: stmtOf('BEGIN', []) },
        ...list.map((s, i) => ({ stmt: stmtOf(s.sql, s.args), condition: { type: 'ok', step: i } })),
        { stmt: stmtOf('COMMIT', []), condition: { type: 'ok', step: n } },
        { stmt: stmtOf('ROLLBACK', []), condition: { type: 'not', cond: { type: 'ok', step: n + 1 } } }];
      const r = await send({ type: 'batch', batch: { steps } });
      if (r.step_errors?.some(Boolean) || !r.step_results?.[n + 1]) throw new Error('DATABASE_QUERY');
      return r.step_results.slice(1, n + 1).map(out);
    },
  };
}
