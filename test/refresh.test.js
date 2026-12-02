import { describe, it, expect, beforeEach } from 'vitest';
import { createReadStream, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { refresh } from '../scripts/refresh-positions.js';

// SQLite en memoria con la interfaz del adaptador de Turso (como test/api.test.js).
function fakeDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  const batch = async (list) => {
    db.exec('BEGIN');
    try {
      const out = list.map((s) => ({ meta: { changes: Number(db.prepare(s.sql).run(...s.args).changes) }, results: [] }));
      db.exec('COMMIT');
      return out;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  return { prepare: (sql) => stmt(sql), batch, raw: db };
}

// 4 partidas, una por franja, 3 posiciones cada una.
const pgn = () => createReadStream(new URL('./fixtures/refresh.pgn', import.meta.url));
const ids = (db) => db.raw.prepare('SELECT id FROM positions ORDER BY id').all().map((r) => r.id);
const day = (offset) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);

let db;
beforeEach(() => {
  db = fakeDb();
  const ins = db.raw.prepare('INSERT INTO positions (id, fen, cp, band, next_json) VALUES (?, ?, ?, ?, ?)');
  for (const id of ['old-recent', 'old-stale', 'old-free']) ins.run(id, 'fen', 0, '<1200', '[]');
  db.raw.exec("INSERT INTO sessions (id, created_at) VALUES ('s1', 0)");
  const round = db.raw.prepare('INSERT INTO rounds (round_id, session_id, date, idx, position_id) VALUES (?, ?, ?, ?, ?)');
  round.run('r1', 's1', day(1), 0, 'old-recent');
  round.run('r2', 's1', day(10), 0, 'old-stale');
});

describe('refresh', () => {
  it('bajo el mínimo no toca nada y falla', async () => {
    await expect(refresh(pgn(), { db, minPerBand: 4 })).rejects.toThrow(/mínimo/);
    expect(ids(db)).toEqual(['old-free', 'old-recent', 'old-stale']);
  });

  it('inserta la carga nueva y borra solo lo no referenciado por rondas recientes', async () => {
    const counts = await refresh(pgn(), { db, minPerBand: 2, perBand: 2 });
    expect(counts).toEqual({ '<1200': 2, '1200-1600': 2, '1600-2000': 2, '>2000': 2 });
    const now = ids(db);
    expect(now).toContain('old-recent');
    expect(now).not.toContain('old-stale');
    expect(now).not.toContain('old-free');
    expect(now.filter((id) => id.startsWith('band'))).toHaveLength(8);
    const p = db.raw.prepare("SELECT * FROM positions WHERE id = 'banda-11'").get();
    expect(p.band).toBe('<1200');
    expect(JSON.parse(p.next_json)).toHaveLength(3);
  });

  it('repetir la carga no duplica', async () => {
    await refresh(pgn(), { db, minPerBand: 3 });
    const first = ids(db);
    await refresh(pgn(), { db, minPerBand: 3 });
    expect(ids(db)).toEqual(first);
    expect(first.filter((id) => id.startsWith('band'))).toHaveLength(12);
  });

  it('max limita las partidas leídas', async () => {
    await expect(refresh(pgn(), { db, max: 2, minPerBand: 1 })).rejects.toThrow(/1600-2000/);
  });
});
