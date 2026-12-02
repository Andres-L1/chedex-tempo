import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
import { START_RATING } from '../src/core/score.js';

// SQLite en memoria con la misma interfaz que el adaptador de Turso (prepare/bind/run/first/all/batch).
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

const BASE = 'https://chedex.app/tempo/api';
let env, cookie, t0;

function seed(db) {
  const ins = db.prepare('INSERT INTO positions (id, fen, cp, band, next_json) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 20; i++) ins.run(`p${i}`, `fen${i}`, 300, '1200-1600', JSON.stringify(['e4', 'e5', 'Nf3']));
  for (let i = 0; i < 20; i++) ins.run(`q${i}`, `qfen${i}`, -300, '1600-2000', '["d4"]');
}

async function call(path, { method = 'GET', body, headers = {}, jar = true } = {}) {
  const h = { ...headers };
  if (jar && cookie) h.cookie = cookie;
  if (body !== undefined) { h['content-type'] = 'application/json'; body = typeof body === 'string' ? body : JSON.stringify(body); }
  const res = await worker.fetch(new Request(BASE + path, { method, headers: h, body }), env);
  const set = res.headers.get('set-cookie');
  if (jar && set) cookie = set.split(';')[0];
  return res;
}
const json = async (p, o) => { const r = await call(p, o); return { status: r.status, body: await r.json() }; };

async function playAll(callValue = 'white') {
  const { body } = await json('/daily');
  for (const r of body.rounds) {
    await json('/round/start', { method: 'POST', body: { roundId: r.roundId } });
    await json('/round', { method: 'POST', body: { roundId: r.roundId, call: callValue } });
  }
  return body;
}

function mockLichess(account) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(account), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  env = { DB: fakeDb() };
  seed(env.DB.raw);
  cookie = null;
  t0 = Date.UTC(2026, 11, 2, 12);
  vi.useFakeTimers();
  vi.setSystemTime(t0);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('API de Tempo', () => {
  it('sin cuenta: crea sesión por cookie y /daily no revela cp ni next', async () => {
    const res = await call('/daily');
    expect(res.headers.get('set-cookie')).toMatch(/Path=\/tempo;.*HttpOnly.*Secure.*SameSite=Lax/);
    const body = await res.json();
    expect(body.date).toBe('2026-12-02');
    expect(body.band).toBe('1200-1600');
    expect(body.rounds).toHaveLength(5);
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/cp|next|fen/);
  });

  it('start no revela cp ni next; la respuesta sí', async () => {
    const { body } = await json('/daily');
    const id = body.rounds[0].roundId;
    const s = await json('/round/start', { method: 'POST', body: { roundId: id } });
    expect(s.body.fen).toMatch(/^fen/);
    expect(JSON.stringify(s.body)).not.toMatch(/cp|next/);
    const r = await json('/round', { method: 'POST', body: { roundId: id, call: 'white' } });
    expect(r.body).toEqual({ result: 'hit', cp: 300, next: ['e4', 'e5', 'Nf3'], rating: START_RATING + 10 });
  });

  it('el reto del día se fija al abrirlo (cambio de medianoche no lo altera)', async () => {
    const a = await json('/daily');
    const again = await json('/daily');
    expect(again.body.rounds.map(r => r.roundId)).toEqual(a.body.rounds.map(r => r.roundId));
    const id = a.body.rounds[4].roundId;
    vi.setSystemTime(Date.UTC(2026, 11, 3, 0, 0, 1));
    await json('/round/start', { method: 'POST', body: { roundId: id } });
    expect((await json('/round', { method: 'POST', body: { roundId: id, call: 'white' } })).body.result).toBe('hit');
    const b = await json('/daily');
    expect(b.body.date).toBe('2026-12-03');
  });

  it('?band= elige franja; franja inválida → 400', async () => {
    const { body } = await json('/daily?band=1600-2000');
    const s = await json('/round/start', { method: 'POST', body: { roundId: body.rounds[0].roundId } });
    expect(s.body.fen).toMatch(/^qfen/);
    cookie = null;
    expect((await call('/daily?band=foo')).status).toBe(400);
  });

  it('doble envío de la misma ronda → 409', async () => {
    const { body } = await json('/daily');
    const id = body.rounds[0].roundId;
    await json('/round/start', { method: 'POST', body: { roundId: id } });
    expect((await call('/round', { method: 'POST', body: { roundId: id, call: 'white' } })).status).toBe(200);
    expect((await call('/round', { method: 'POST', body: { roundId: id, call: 'white' } })).status).toBe(409);
  });

  it('respuesta a los 21 s → miss (el tiempo lo mide el servidor)', async () => {
    const { body } = await json('/daily');
    const id = body.rounds[0].roundId;
    await json('/round/start', { method: 'POST', body: { roundId: id } });
    vi.setSystemTime(t0 + 21_000);
    const r = await json('/round', { method: 'POST', body: { roundId: id, call: 'white' } });
    expect(r.body.result).toBe('miss');
    expect(r.body.rating).toBe(START_RATING - 5);
  });

  it('reiniciar la ronda no reinicia el reloj', async () => {
    const { body } = await json('/daily');
    const id = body.rounds[0].roundId;
    await json('/round/start', { method: 'POST', body: { roundId: id } });
    vi.setSystemTime(t0 + 21_000);
    await json('/round/start', { method: 'POST', body: { roundId: id } });
    const r = await json('/round', { method: 'POST', body: { roundId: id, call: 'white' } });
    expect(r.body.result).toBe('miss');
  });

  it('valida call, body y propiedad de la ronda', async () => {
    const { body } = await json('/daily');
    const id = body.rounds[0].roundId;
    await json('/round/start', { method: 'POST', body: { roundId: id } });
    expect((await call('/round', { method: 'POST', body: { roundId: id, call: 'draw' } })).status).toBe(400);
    expect((await call('/round', { method: 'POST', body: 'x'.repeat(5000) })).status).toBe(413);
    expect((await call('/round', { method: 'POST', body: '{nope' })).status).toBe(400);
    const mine = cookie;
    cookie = null;
    expect((await call('/round', { method: 'POST', body: { roundId: id, call: 'white' } })).status).toBe(404);
    cookie = mine;
    const other = body.rounds[1].roundId;
    expect((await call('/round', { method: 'POST', body: { roundId: other, call: 'white' } })).status).toBe(409);
  });

  it('login: guarda id en minúsculas, no el token, y asocia las pruebas anónimas una sola vez', async () => {
    await playAll('white'); // 5 aciertos
    const fetchMock = mockLichess({ id: 'Magnus', username: 'Magnus', perfs: { blitz: { rating: 1700 } } });
    const a = await json('/auth/lichess', { method: 'POST', body: { token: 'lip_secret' } });
    expect(a.body).toEqual({ username: 'Magnus', rating: START_RATING + 50 });
    expect(fetchMock.mock.calls[0][0]).toBe('https://lichess.org/api/account');
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe('Bearer lip_secret');
    await json('/auth/lichess', { method: 'POST', body: { token: 'lip_secret' } });
    const db = env.DB.raw;
    expect(db.prepare('SELECT id, rating, band FROM users').all()).toEqual([{ id: 'magnus', rating: START_RATING + 50, band: '1600-2000' }]);
    expect(db.prepare('SELECT COUNT(*) n FROM rounds').get().n).toBe(5);
    expect(JSON.stringify(db.prepare('SELECT * FROM users').all())).not.toMatch(/lip_secret/);
  });

  it('jugar otra vez sin cuenta y volver a entrar no suma el mismo día dos veces', async () => {
    await playAll('white');
    mockLichess({ id: 'ana', username: 'Ana' });
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    cookie = null; // nueva sesión anónima
    await playAll('white');
    const a = await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    expect(a.body.rating).toBe(START_RATING + 50);
    expect(env.DB.raw.prepare('SELECT COUNT(*) n FROM rounds').get().n).toBe(5);
  });

  it('usuario con cuenta: franja por defecto desde Lichess (1500 si falta) y reto compartido entre sesiones', async () => {
    mockLichess({ id: 'bob', username: 'Bob' });
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    const first = await json('/daily');
    expect(first.body.band).toBe('1200-1600');
    cookie = null;
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    const second = await json('/daily');
    expect(second.body.rounds.map(r => r.roundId)).toEqual(first.body.rounds.map(r => r.roundId));
  });

  it('token rechazado por Lichess → 401 y sin usuario', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    expect((await call('/auth/lichess', { method: 'POST', body: { token: 'bad' } })).status).toBe(401);
    expect(env.DB.raw.prepare('SELECT COUNT(*) n FROM users').get().n).toBe(0);
  });

  it('leaderboard: ordenado por rating, sin anónimos', async () => {
    const db = env.DB.raw;
    db.prepare("INSERT INTO users VALUES ('a','A',1200,'1200-1600',0),('b','B',1500,'1200-1600',0),('c','C',900,'1200-1600',0)").run();
    await playAll('white'); // sesión anónima con puntos, no debe aparecer
    const { body } = await json('/leaderboard?scope=global', { jar: false });
    expect(body.users).toEqual([{ username: 'B', rating: 1500 }, { username: 'A', rating: 1200 }, { username: 'C', rating: 900 }]);
  });

  it('web: con cookie no se devuelve sessionId en el cuerpo', async () => {
    const { body } = await json('/daily');
    expect(body.sessionId).toBeUndefined();
  });

  it('nativo: sessionId en el cuerpo solo si lo pide, y Bearer recupera la sesión', async () => {
    const native = { 'x-tempo-client': 'native' };
    const a = await json('/daily', { headers: native, jar: false });
    expect(a.body.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    const auth = { ...native, authorization: `Bearer ${a.body.sessionId}` };
    const b = await json('/daily', { headers: auth, jar: false });
    expect(b.body.sessionId).toBeUndefined(); // sesión existente: no se reemite
    expect(b.body.rounds.map(r => r.roundId)).toEqual(a.body.rounds.map(r => r.roundId));
    const id = a.body.rounds[0].roundId;
    await json('/round/start', { method: 'POST', body: { roundId: id }, headers: auth, jar: false });
    expect((await json('/round', { method: 'POST', body: { roundId: id, call: 'white' }, headers: auth, jar: false })).body.result).toBe('hit');
    // Bearer inválido → sesión nueva, sin acceso a las rondas
    const c = await json('/daily', { headers: { ...native, authorization: 'Bearer nope' }, jar: false });
    expect(c.body.sessionId).not.toBe(a.body.sessionId);
  });

  it('CORS: solo orígenes de Capacitor, sin credenciales', async () => {
    for (const origin of ['https://localhost', 'capacitor://localhost']) {
      const pre = await call('/daily', { method: 'OPTIONS', headers: { origin, 'access-control-request-headers': 'authorization' }, jar: false });
      expect(pre.status).toBe(204);
      expect(pre.headers.get('access-control-allow-origin')).toBe(origin);
      expect(pre.headers.get('access-control-allow-headers')).toMatch(/authorization/);
      expect(pre.headers.get('access-control-allow-credentials')).toBeNull();
      const res = await call('/daily', { headers: { origin }, jar: false });
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
    }
    for (const origin of ['https://evil.example', 'http://localhost', 'null']) {
      const pre = await call('/daily', { method: 'OPTIONS', headers: { origin }, jar: false });
      expect(pre.headers.get('access-control-allow-origin')).toBeNull();
      expect(pre.headers.get('access-control-allow-headers')).toBeNull();
      const res = await call('/daily', { headers: { origin }, jar: false });
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('ruta desconocida → 404', async () => {
    expect((await call('/nope')).status).toBe(404);
  });

  it('sin base inyectada usa Turso: sin secretos → error de configuración, sin red', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    env = {};
    await expect(call('/daily')).rejects.toThrow('DATABASE_UNCONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('PWA estática', () => {
  const assets = { fetch: async (req) => (new URL(req.url).pathname === '/tempo/app/' ? new Response('<html>app</html>') : new Response('no', { status: 404 })) };
  it('callback sin extensión devuelve index.html; archivo inexistente, 404; fuera de /tempo/app, 404', async () => {
    const get = (path) => worker.fetch(new Request(`https://chedex.app${path}`), { ASSETS: assets });
    expect(await (await get('/tempo/app/callback?code=x')).text()).toBe('<html>app</html>');
    expect((await get('/tempo/app/falta.js')).status).toBe(404);
    expect((await get('/otra')).status).toBe(404);
    expect((await get('/tempo/app')).status).toBe(301);
  });
});
