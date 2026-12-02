import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
import { START_RATING, eloStep, difficulty } from '../src/core/score.js';

const D = difficulty('1200-1600', 300); // dificultad de las posiciones p* del seed
// ELO tras una serie de resultados desde `from`, como lo calcula el servidor (mult = multiplicador del modo).
const eloAfter = (results, from = START_RATING, played = 0, mult = 1) =>
  results.reduce((rt, r, i) => eloStep(rt, D, r, played + i, mult).rating, from);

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

// n rondas respondidas de un usuario en una sesión propia (para el ranking).
function addRounds(db, userId, n, { date = '2026-12-02', delta = 5, time = null } = {}) {
  const sid = crypto.randomUUID();
  db.prepare('INSERT INTO sessions (id, user_id, created_at) VALUES (?, ?, 0)').run(sid, userId);
  const ins = db.prepare("INSERT INTO rounds (round_id, session_id, date, idx, position_id, answered_at, result, delta, time_mode) VALUES (?, ?, ?, ?, 'p0', 1, 'hit', ?, ?)");
  for (let i = 0; i < n; i++) ins.run(crypto.randomUUID(), sid, date, 5 + i, delta, time);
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
    const step = eloStep(START_RATING, D, 'hit', 0);
    expect(step.delta).toBeGreaterThan(0);
    expect(r.body).toEqual({ result: 'hit', cp: 300, next: ['e4', 'e5', 'Nf3'], rating: step.rating, delta: step.delta });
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
    expect(r.body.rating).toBe(eloAfter(['miss']));
    expect(r.body.delta).toBeLessThan(0);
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
    const five = eloAfter(Array(5).fill('hit'));
    expect(a.body).toEqual({ username: 'Magnus', rating: five });
    expect(fetchMock.mock.calls[0][0]).toBe('https://lichess.org/api/account');
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe('Bearer lip_secret');
    await json('/auth/lichess', { method: 'POST', body: { token: 'lip_secret' } });
    const db = env.DB.raw;
    expect(db.prepare('SELECT id, rating, band FROM users').all()).toEqual([{ id: 'magnus', rating: five, band: '1600-2000' }]);
    expect(db.prepare('SELECT rating_after FROM rounds ORDER BY idx DESC LIMIT 1').get().rating_after).toBe(five);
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
    expect(a.body.rating).toBe(eloAfter(Array(5).fill('hit')));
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

  it('cerrar sesión: sesión anónima nueva y la cuenta sigue; borrar cuenta: exige login y confirmación y elimina todo', async () => {
    expect((await call('/auth/delete', { method: 'POST', body: { confirm: true } })).status).toBe(401);
    mockLichess({ id: 'ana', username: 'Ana' });
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    await playAll('white');
    const db = env.DB.raw;
    const out = await json('/auth/logout', { method: 'POST', body: {} });
    expect(out.body).toEqual({ ok: true });
    expect(db.prepare("SELECT COUNT(*) n FROM users WHERE id = 'ana'").get().n).toBe(1);
    expect((await call('/practice/next', { method: 'POST', body: {} })).status).toBe(401); // ya anónimo
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    expect((await call('/auth/delete', { method: 'POST', body: {} })).status).toBe(400);
    expect((await json('/auth/delete', { method: 'POST', body: { confirm: true } })).body).toEqual({ ok: true });
    expect(db.prepare('SELECT COUNT(*) n FROM users').get().n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) n FROM rounds').get().n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) n FROM sessions WHERE user_id IS NOT NULL').get().n).toBe(0);
    expect((await call('/practice/next', { method: 'POST', body: {} })).status).toBe(401);
  });

  it('token rechazado por Lichess → 401 y sin usuario', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    expect((await call('/auth/lichess', { method: 'POST', body: { token: 'bad' } })).status).toBe(401);
    expect(env.DB.raw.prepare('SELECT COUNT(*) n FROM users').get().n).toBe(0);
  });

  it('leaderboard global: por ELO, sin anónimos, mínimo 10 rondas (sin contar las de «sin tiempo»)', async () => {
    const db = env.DB.raw;
    db.prepare("INSERT INTO users VALUES ('a','A',1200,'1200-1600',0),('b','B',1500,'1200-1600',0),('c','C',900,'1200-1600',0),('d','D',2000,'1200-1600',0)").run();
    addRounds(db, 'a', 10);
    addRounds(db, 'b', 12);
    addRounds(db, 'c', 10, { date: '2026-01-01' });
    addRounds(db, 'd', 9);
    addRounds(db, 'd', 5, { time: 'none' }); // no cuentan: D no llega a 10
    await playAll('white'); // sesión anónima con puntos, no debe aparecer
    const { body } = await json('/leaderboard?scope=global', { jar: false });
    expect(body.users).toEqual([
      { username: 'B', rating: 1500, rounds: 12 }, { username: 'A', rating: 1200, rounds: 10 }, { username: 'C', rating: 900, rounds: 10 },
    ]);
    expect(body.me).toBeUndefined();
    expect((await call('/leaderboard?scope=nope', { jar: false })).status).toBe(400);
  });

  it('leaderboard semana: suma de delta en 7 días, mínimo 10 rondas esa semana, y «me» aunque no entre', async () => {
    const db = env.DB.raw;
    db.prepare("INSERT INTO users VALUES ('a','A',1200,'1200-1600',0),('b','B',1500,'1200-1600',0)").run();
    addRounds(db, 'a', 10, { date: '2026-11-26', delta: 3 }); // hace 6 días: cuenta
    addRounds(db, 'a', 10, { date: '2026-11-25', delta: 50 }); // hace 7 días: fuera
    addRounds(db, 'b', 11, { date: '2026-12-02', delta: -1 });
    addRounds(db, 'b', 4, { date: '2026-12-02', delta: 0, time: 'none' }); // no cuentan
    mockLichess({ id: 'Zoe', username: 'Zoe' });
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    await playAll('white'); // Zoe: 5 rondas, no llega a 10
    const zoeGain = eloAfter(Array(5).fill('hit')) - START_RATING;
    const { body } = await json('/leaderboard?scope=week');
    expect(body.users).toEqual([{ username: 'A', gain: 30, rounds: 10 }, { username: 'B', gain: -11, rounds: 11 }]);
    expect(body.me).toEqual({ position: null, gain: zoeGain, rounds: 5 });
    const g = await json('/leaderboard?scope=global');
    expect(g.body.me).toEqual({ position: null, rating: START_RATING + zoeGain, rounds: 5 });
    addRounds(db, 'zoe', 5, { delta: 1 });
    expect((await json('/leaderboard?scope=week')).body.me).toEqual({ position: 1, gain: zoeGain + 5, rounds: 10 });
  });

  it('práctica: exige cuenta; ronda extra con idx >= 5 que no altera el reto; reutiliza la abierta; no repite recientes', async () => {
    expect((await call('/practice/next', { method: 'POST', body: {} })).status).toBe(401);
    mockLichess({ id: 'ana', username: 'Ana' });
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    const day = await playAll('white');
    const a = await json('/practice/next', { method: 'POST', body: {} });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ date: '2026-12-02', band: '1200-1600', mode: null, rounds: [{ status: 'pending' }] });
    expect(a.body.elo).toEqual({ rating: eloAfter(Array(5).fill('hit')), played: 5 });
    expect(JSON.stringify(a.body)).not.toMatch(/cp|next|fen/);
    const again = await json('/practice/next', { method: 'POST', body: {} });
    expect(again.body.rounds[0].roundId).toBe(a.body.rounds[0].roundId);
    const id = a.body.rounds[0].roundId;
    await json('/round/start', { method: 'POST', body: { roundId: id } });
    expect((await json('/round', { method: 'POST', body: { roundId: id, call: 'white' } })).body.result).toBe('hit');
    const d = await json('/daily');
    expect(d.body.rounds.map((r) => r.roundId)).toEqual(day.rounds.map((r) => r.roundId));
    const db = env.DB.raw;
    expect(db.prepare('SELECT idx FROM rounds WHERE round_id = ?').get(id).idx).toBe(5);
    // 14 rondas más: con 20 posiciones en la franja, ninguna se repite.
    for (let i = 0; i < 14; i++) {
      const { body } = await json('/practice/next', { method: 'POST', body: {} });
      await json('/round/start', { method: 'POST', body: { roundId: body.rounds[0].roundId } });
      await json('/round', { method: 'POST', body: { roundId: body.rounds[0].roundId, call: 'white' } });
    }
    const ids = db.prepare('SELECT position_id FROM rounds').all().map((r) => r.position_id);
    expect(new Set(ids).size).toBe(20);
  });

  it('reanudar una ronda a medias: remaining sigue el reloj del servidor (no empieza de cero) y 0 si ya venció', async () => {
    const { body } = await json('/daily');
    const id = body.rounds[0].roundId;
    const first = await json('/round/start', { method: 'POST', body: { roundId: id, mode: { time: 'normal', risk: 'normal' } } });
    expect(first.body).toMatchObject({ seconds: 20, remaining: 20_000 });
    vi.setSystemTime(t0 + 12_000);
    expect((await json('/round/start', { method: 'POST', body: { roundId: id } })).body.remaining).toBe(8_000);
    vi.setSystemTime(t0 + 25_000);
    expect((await json('/round/start', { method: 'POST', body: { roundId: id } })).body.remaining).toBe(0);
    const r1 = body.rounds[1].roundId;
    const none = await json('/round/start', { method: 'POST', body: { roundId: r1, mode: { time: 'none', risk: 'normal' } } });
    expect(none.body).toMatchObject({ seconds: null, remaining: null });
  });

  it('práctica: máximo 300 rondas al día → 429', async () => {
    mockLichess({ id: 'ana', username: 'Ana' });
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    const db = env.DB.raw;
    const sid = db.prepare("SELECT id FROM sessions WHERE user_id = 'ana'").get().id;
    const ins = db.prepare("INSERT INTO rounds (round_id, session_id, date, idx, position_id, issued_at, answered_at, result) VALUES (?, ?, '2026-12-02', ?, 'p0', 1, 2, 'hit')");
    for (let i = 0; i < 300; i++) ins.run(`r${i}`, sid, 5 + i);
    expect((await call('/practice/next', { method: 'POST', body: {} })).status).toBe(429);
  });

  it('modo: inválido → 400; sin tiempo → sin reloj, sin límite y delta 0; rápido → 10 s y ×1,25; riesgo alto ×2', async () => {
    const { body } = await json('/daily');
    const [r0, r1, r2] = body.rounds.map((r) => r.roundId);
    for (const mode of [null, 'fast', { time: 'fast' }, { time: 'slow', risk: 'normal' }, { time: 'none', risk: 'max' }]) {
      expect((await call('/round/start', { method: 'POST', body: { roundId: r0, mode } })).status).toBe(400);
    }
    const s = await json('/round/start', { method: 'POST', body: { roundId: r0, mode: { time: 'none', risk: 'high' } } });
    expect(s.body).toMatchObject({ seconds: null, mode: { time: 'none', risk: 'high' } });
    vi.setSystemTime(t0 + 600_000);
    const a = await json('/round', { method: 'POST', body: { roundId: r0, call: 'white' } });
    expect(a.body).toMatchObject({ result: 'hit', delta: 0, rating: START_RATING });
    // El modo se elige por ronda: la siguiente puede ser otra.
    const s1 = await json('/round/start', { method: 'POST', body: { roundId: r1, mode: { time: 'fast', risk: 'low' } } });
    expect(s1.body).toMatchObject({ seconds: 10, mode: { time: 'fast', risk: 'low' } });
    expect(r2).toBeTruthy();
  });

  it('modo: fijado en el start (pedir otro después no cambia nada) y multiplicadores en el servidor', async () => {
    mockLichess({ id: 'ana', username: 'Ana' });
    await json('/auth/lichess', { method: 'POST', body: { token: 't' } });
    await playAll('white'); // tanda del reto, modo normal
    const rating5 = eloAfter(Array(5).fill('hit'));
    const next = async () => (await json('/practice/next', { method: 'POST', body: {} })).body;
    const p = await next();
    expect(p.mode).toBeNull(); // tanda nueva: el cliente muestra «Partida»
    const id = p.rounds[0].roundId;
    const s = await json('/round/start', { method: 'POST', body: { roundId: id, mode: { time: 'fast', risk: 'high' } } });
    expect(s.body).toMatchObject({ seconds: 10, mode: { time: 'fast', risk: 'high' } });
    const s2 = await json('/round/start', { method: 'POST', body: { roundId: id, mode: { time: 'none', risk: 'low' } } });
    expect(s2.body).toMatchObject({ seconds: 10, mode: { time: 'fast', risk: 'high' } });
    const a = await json('/round', { method: 'POST', body: { roundId: id, call: 'white' } });
    expect(a.body.rating).toBe(eloAfter(['hit'], rating5, 5, 1.25 * 2));
    const q = (await next()).rounds[0].roundId;
    await json('/round/start', { method: 'POST', body: { roundId: q, mode: { time: 'fast', risk: 'normal' } } });
    vi.setSystemTime(t0 + 11_000); // rápido: 10 s
    expect((await json('/round', { method: 'POST', body: { roundId: q, call: 'white' } })).body.result).toBe('miss');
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

describe('migración 2026-12-02-elo', () => {
  it('sobre la base desplegada (sin columnas nuevas) deja rounds igual que schema.sql', () => {
    const cols = (db) => db.prepare('PRAGMA table_info(rounds)').all().map((c) => `${c.name}:${c.type}`).sort();
    const fresh = fakeDb().raw;
    const old = fakeDb().raw;
    old.exec('DROP INDEX rounds_date');
    for (const c of ['delta', 'rating_after', 'time_mode', 'risk_mode']) old.exec(`ALTER TABLE rounds DROP COLUMN ${c}`);
    old.exec(readFileSync(new URL('../worker/migrations/2026-12-02-elo.sql', import.meta.url), 'utf8'));
    expect(cols(old)).toEqual(cols(fresh));
    expect(old.prepare("SELECT name FROM sqlite_master WHERE name = 'rounds_date'").get()).toBeTruthy();
  });
});

describe('PWA estática', () => {
  const assets = { fetch: async (req) => new Response(`asset ${new URL(req.url).pathname}`) };
  it('web cerrada: solo la privacidad es pública; el resto de /tempo/app redirige a /tempo; fuera de /tempo/app, 404', async () => {
    const get = (path) => worker.fetch(new Request(`https://chedex.app${path}`, { redirect: 'manual' }), { ASSETS: assets });
    expect(await (await get('/tempo/app/privacidad')).text()).toBe('asset /tempo/app/privacidad');
    for (const p of ['/tempo/app', '/tempo/app/', '/tempo/app/callback?code=x', '/tempo/app/app.js']) {
      const r = await get(p);
      expect([r.status, r.headers.get('location')]).toEqual([302, 'https://chedex.app/tempo']);
    }
    expect((await get('/otra')).status).toBe(404);
  });
});
