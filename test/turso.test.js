import { describe, it, expect, vi } from 'vitest';
import { tursoDb } from '../worker/turso.js';

const ENV = { TURSO_DATABASE_URL: 'libsql://tempo-x.turso.io', TURSO_AUTH_TOKEN: 'tok_secret' };
const ok = (results) => vi.fn(async () => new Response(JSON.stringify({ results }), { status: 200 }));
const body = (f, i = 0) => JSON.parse(f.mock.calls[i][1].body);

describe('adaptador Turso', () => {
  it('execute: forma de la petición pipeline y lectura de filas', async () => {
    const f = ok([{ type: 'ok', response: { type: 'execute', result: {
      cols: [{ name: 'id' }, { name: 'rating' }, { name: 'x' }],
      rows: [[{ type: 'text', value: 'ana' }, { type: 'integer', value: '1500' }, { type: 'null' }]],
      affected_row_count: 0,
    } } }, { type: 'ok', response: { type: 'close' } }]);
    const db = tursoDb(ENV, f);
    const row = await db.prepare('SELECT * FROM users WHERE id = ? AND r > ? AND u IS ?').bind('ana', 1.5, null).first();
    expect(row).toEqual({ id: 'ana', rating: 1500, x: null });
    expect(String(f.mock.calls[0][0])).toBe('https://tempo-x.turso.io/v2/pipeline');
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer tok_secret');
    expect(body(f)).toEqual({ requests: [
      { type: 'execute', stmt: { sql: 'SELECT * FROM users WHERE id = ? AND r > ? AND u IS ?', want_rows: true,
        args: [{ type: 'text', value: 'ana' }, { type: 'float', value: 1.5 }, { type: 'null' }] } },
      { type: 'close' },
    ] });
  });

  it('run devuelve meta.changes; all devuelve results', async () => {
    const f = ok([{ type: 'ok', response: { type: 'execute', result: { cols: [], rows: [], affected_row_count: 2 } } }]);
    const db = tursoDb(ENV, f);
    expect(await db.prepare('DELETE FROM x').run()).toEqual({ meta: { changes: 2 } });
    expect(await db.prepare('SELECT 1').all()).toEqual({ results: [] });
    expect(await db.prepare('SELECT 1').first()).toBeNull();
    expect(body(f).requests[0].stmt.args).toEqual([]);
  });

  it('batch: una sola petición transaccional con BEGIN/COMMIT/ROLLBACK condicionados', async () => {
    const step = { cols: [], rows: [], affected_row_count: 1 };
    const f = ok([{ type: 'ok', response: { type: 'batch', result: {
      step_results: [step, step, step, step, null], step_errors: [null, null, null, null, null],
    } } }]);
    const db = tursoDb(ENV, f);
    const ins = db.prepare('INSERT INTO t VALUES (?)');
    const out = await db.batch([ins.bind(7), ins.bind('b')]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(out).toEqual([{ meta: { changes: 1 }, results: [] }, { meta: { changes: 1 }, results: [] }]);
    const { requests } = body(f);
    expect(requests[1]).toEqual({ type: 'close' });
    expect(requests[0].type).toBe('batch');
    const steps = requests[0].batch.steps;
    expect(steps.map((s) => s.stmt.sql)).toEqual(['BEGIN', 'INSERT INTO t VALUES (?)', 'INSERT INTO t VALUES (?)', 'COMMIT', 'ROLLBACK']);
    expect(steps[1]).toEqual({ stmt: { sql: 'INSERT INTO t VALUES (?)', args: [{ type: 'integer', value: '7' }], want_rows: true }, condition: { type: 'ok', step: 0 } });
    expect(steps[3].condition).toEqual({ type: 'ok', step: 2 });
    expect(steps[4].condition).toEqual({ type: 'not', cond: { type: 'ok', step: 3 } });
  });

  it('batch con un paso fallido lanza error', async () => {
    const f = ok([{ type: 'ok', response: { type: 'batch', result: {
      step_results: [{}, null, null, null, {}], step_errors: [null, { message: 'UNIQUE' }, null, null, null],
    } } }]);
    await expect(tursoDb(ENV, f).batch([tursoDb(ENV, f).prepare('X')])).rejects.toThrow('DATABASE_QUERY');
  });

  it('error HTTP o de consulta → error sin filtrar el token', async () => {
    const http = vi.fn(async () => new Response('tok_secret denied', { status: 401 }));
    const e = await tursoDb(ENV, http).prepare('SELECT 1').all().catch((x) => x);
    expect(e.message).toBe('DATABASE_UNAVAILABLE');
    expect(String(e.stack)).not.toMatch(/tok_secret/);
    const bad = ok([{ type: 'error', error: { message: 'no such table' } }]);
    await expect(tursoDb(ENV, bad).prepare('SELECT 1').all()).rejects.toThrow('DATABASE_QUERY');
  });

  it('token o URL ausentes → error de configuración sin filtrar valores', () => {
    const f = vi.fn();
    for (const env of [{ TURSO_DATABASE_URL: ENV.TURSO_DATABASE_URL }, { TURSO_AUTH_TOKEN: 'tok_secret' }]) {
      const e = (() => { try { tursoDb(env, f); } catch (x) { return x; } })();
      expect(e.message).toBe('DATABASE_UNCONFIGURED');
      expect(String(e.stack)).not.toMatch(/tok_secret|turso\.io/);
    }
    expect(() => tursoDb({ ...ENV, TURSO_DATABASE_URL: 'http://x.io' }, f)).toThrow('DATABASE_URL');
    expect(f).not.toHaveBeenCalled();
  });
});
