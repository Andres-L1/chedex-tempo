import { grade, difficulty, eloStep, modeMultiplier, TIME_MODES, RISK_MODES, START_RATING } from '../src/core/score.js';
import { dailyPositions, DAILY_COUNT } from '../src/core/daily.js';
import { bandOf } from '../src/core/pick.js';
import { tursoDb } from './turso.js';

const MAX_BODY = 1024;
const CALLS = new Set(['white', 'black', 'equal']);
const BANDS = new Set(['<1200', '1200-1600', '1600-2000', '>2000']);
const ANON_BAND = '1200-1600';
const COOKIE = 'tempo_sid';
const PRACTICE_MAX = 300;   // rondas de práctica por día (sesión o cuenta)
const PRACTICE_RECENT = 50; // no repetir posiciones de las últimas N rondas
const MIN_ROUNDS = 10;      // rondas para aparecer en el ranking
const TOP = 100;

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

const reply = (status, data, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

async function readJson(request) {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) throw new HttpError(413, 'body too large');
  const text = await request.text(); // shortcut: lee entero antes de medir; Cloudflare ya corta bodies enormes
  if (text.length > MAX_BODY) throw new HttpError(413, 'body too large');
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object') return data;
  } catch {}
  throw new HttpError(400, 'invalid json');
}

const today = () => new Date().toISOString().slice(0, 10);

// App nativa (Capacitor): su origen no es chedex.app, así que la cookie no viaja; usa el id como Bearer.
const NATIVE_ORIGINS = new Set(['https://localhost', 'capacitor://localhost']);

function cors(request) {
  const origin = request.headers.get('origin');
  if (!NATIVE_ORIGINS.has(origin)) return { vary: 'Origin' };
  return {
    vary: 'Origin',
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST',
    'access-control-allow-headers': 'content-type, authorization, x-tempo-client',
    'access-control-max-age': '86400',
  };
}

// Sesión existente o null; no crea ninguna (el ranking no debe abrir sesiones).
async function findSession(request, db) {
  const sid = /(?:^|;\s*)tempo_sid=([0-9a-f-]{36})/.exec(request.headers.get('cookie') ?? '')?.[1]
    ?? /^Bearer ([0-9a-f-]{36})$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  return (sid && await db.prepare('SELECT id, user_id FROM sessions WHERE id = ?').bind(sid).first()) || null;
}

async function getSession(request, db) {
  const row = await findSession(request, db);
  return row ? { session: row } : newSession(db, null);
}

async function newSession(db, userId) {
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO sessions (id, user_id, created_at) VALUES (?, ?, ?)').bind(id, userId, Date.now()).run();
  return {
    session: { id, user_id: userId },
    cookie: `${COOKIE}=${id}; Path=/tempo; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`,
  };
}

// Rondas del reto del día (idx 0-4) de esta sesión o, con cuenta, de cualquier sesión del usuario.
const ownRounds = (db, s, date) => db.prepare(
  `SELECT r.round_id, r.issued_at, r.answered_at, r.result, r.time_mode, r.risk_mode FROM rounds r JOIN sessions s ON s.id = r.session_id
   WHERE r.date = ? AND r.idx < ${DAILY_COUNT} AND (r.session_id = ? OR s.user_id = ?) ORDER BY r.session_id = ? DESC, r.idx`,
).bind(date, s.id, s.user_id, s.id).all();

const roundView = (r) => ({
  roundId: r.round_id,
  status: r.answered_at ? 'answered' : r.issued_at ? 'started' : 'pending',
  ...(r.result && { result: r.result }),
});

const userBand = async (db, s) => (s.user_id
  && (await db.prepare('SELECT band FROM users WHERE id = ?').bind(s.user_id).first())?.band) || ANON_BAND;

// Rondas de esta sesión o, con cuenta, de cualquier sesión del usuario.
const SCOPE = 'FROM rounds r JOIN sessions s ON s.id = r.session_id WHERE (r.session_id = ? OR s.user_id = ?)';
// Rondas que cuentan para ELO y ranking: respondidas y no jugadas «sin tiempo» (NULL = anteriores a los modos = normal).
const COUNTED = "r.result IS NOT NULL AND COALESCE(r.time_mode, 'normal') != 'none'";

// Una tanda son 5 rondas seguidas (idx 0-4 el reto, 5-9, 10-14… la práctica) y comparte el modo elegido al empezarla.
const batchMode = async (db, sessionId, date, idx) => {
  const m = await db.prepare(
    `SELECT time_mode AS time, risk_mode AS risk FROM rounds WHERE session_id = ? AND date = ? AND idx / ${DAILY_COUNT} = ? AND time_mode IS NOT NULL LIMIT 1`,
  ).bind(sessionId, date, Math.floor(idx / DAILY_COUNT)).first();
  return m ? { time: m.time, risk: m.risk } : null;
};

function parseMode(mode) {
  if (mode === undefined) return { time: 'normal', risk: 'normal' };
  if (!mode || typeof mode !== 'object' || !Object.hasOwn(TIME_MODES, mode.time) || !Object.hasOwn(RISK_MODES, mode.risk)) {
    throw new HttpError(400, 'invalid mode');
  }
  return { time: mode.time, risk: mode.risk };
}

async function daily(url, db, s) {
  let band = url.searchParams.get('band');
  if (band !== null && !BANDS.has(band)) throw new HttpError(400, 'invalid band');
  if (!band) band = await userBand(db, s);
  const date = today();
  let { results } = await ownRounds(db, s, date);
  if (!results.length) {
    const pool = (await db.prepare('SELECT id FROM positions WHERE band = ?').bind(band).all()).results;
    const ins = db.prepare('INSERT OR IGNORE INTO rounds (round_id, session_id, date, idx, position_id) VALUES (?, ?, ?, ?, ?)');
    const picks = dailyPositions(date, band, pool);
    await db.batch(picks.map((p, i) => ins.bind(crypto.randomUUID(), s.id, date, i, p.id)));
    ({ results } = await ownRounds(db, s, date));
  } else {
    band = (await db.prepare(
      `SELECT p.band FROM rounds r JOIN positions p ON p.id = r.position_id WHERE r.round_id = ?`,
    ).bind(results[0].round_id).first())?.band ?? band;
  }
  const rounds = results.slice(0, DAILY_COUNT);
  const m = rounds.find((r) => r.time_mode);
  return { date, band, mode: m ? { time: m.time_mode, risk: m.risk_mode } : null, elo: await currentRating(db, s), rounds: rounds.map(roundView) };
}

// Práctica ilimitada (solo con cuenta): ronda con posición aleatoria de su franja, idx >= 5 de hoy.
// Misma forma que /daily con una ronda; si queda una sin responder la devuelve (recargar no salta posiciones).
// mode = el de su tanda si ya empezó; null = primera ronda de una tanda nueva (el cliente muestra «Partida»).
async function practiceNext(db, s) {
  if (!s.user_id) throw new HttpError(401, 'login required');
  const date = today();
  const band = await userBand(db, s);
  const out = async (sessionId, idx, round) =>
    ({ date, band, mode: await batchMode(db, sessionId, date, idx), elo: await currentRating(db, s), rounds: [round] });
  const open = await db.prepare(
    `SELECT r.round_id, r.session_id, r.idx, r.issued_at, r.answered_at, r.result ${SCOPE} AND r.date = ? AND r.idx >= ${DAILY_COUNT}
     AND r.answered_at IS NULL ORDER BY r.idx DESC LIMIT 1`,
  ).bind(s.id, s.user_id, date).first();
  if (open) return out(open.session_id, open.idx, roundView(open));
  const { n } = await db.prepare(`SELECT COUNT(*) AS n ${SCOPE} AND r.date = ? AND r.idx >= ${DAILY_COUNT}`)
    .bind(s.id, s.user_id, date).first();
  if (n >= PRACTICE_MAX) throw new HttpError(429, 'daily practice limit');
  // Primero posiciones no vistas en las últimas 50 rondas; si la franja tiene pocas (dev), se repite.
  const pos = await db.prepare(
    `SELECT id FROM positions WHERE band = ? ORDER BY id IN (
       SELECT r.position_id ${SCOPE} ORDER BY r.date DESC, r.idx DESC LIMIT ${PRACTICE_RECENT}), RANDOM() LIMIT 1`,
  ).bind(band, s.id, s.user_id).first();
  if (!pos) throw new HttpError(503, 'no positions');
  const { idx } = await db.prepare('SELECT MAX(COALESCE(MAX(idx) + 1, 0), ?) AS idx FROM rounds WHERE session_id = ? AND date = ?')
    .bind(DAILY_COUNT, s.id, date).first();
  const roundId = crypto.randomUUID();
  // Dos peticiones a la vez pueden calcular el mismo idx: UNIQUE lo impide y la segunda recibe 409.
  const { meta } = await db.prepare('INSERT OR IGNORE INTO rounds (round_id, session_id, date, idx, position_id) VALUES (?, ?, ?, ?, ?)')
    .bind(roundId, s.id, date, idx, pos.id).run();
  if (!meta.changes) throw new HttpError(409, 'try again');
  return out(s.id, idx, { roundId, status: 'pending' });
}

async function findRound(db, s, roundId) {
  if (typeof roundId !== 'string' || roundId.length > 64) throw new HttpError(400, 'invalid roundId');
  const r = await db.prepare(
    `SELECT r.*, p.fen, p.cp, p.band, p.next_json FROM rounds r JOIN sessions s ON s.id = r.session_id
     LEFT JOIN positions p ON p.id = r.position_id WHERE r.round_id = ? AND (r.session_id = ? OR s.user_id = ?)`,
  ).bind(roundId, s.id, s.user_id).first();
  if (!r) throw new HttpError(404, 'round not found');
  if (r.fen == null) throw new HttpError(410, 'position no longer available');
  return r;
}

const modeOf = (r) => ({ time: r.time_mode ?? 'normal', risk: r.risk_mode ?? 'normal' });

async function startRound(db, s, body) {
  const asked = parseMode(body.mode);
  const r = await findRound(db, s, body.roundId);
  if (r.answered_at) throw new HttpError(409, 'round already answered');
  // El reloj y el modo se fijan la primera vez; volver a pedirla no los cambia. El modo se elige por ronda, antes de ver la posición.
  if (!r.issued_at) {
    const mode = asked;
    await db.prepare('UPDATE rounds SET issued_at = ?, time_mode = ?, risk_mode = ? WHERE round_id = ? AND issued_at IS NULL')
      .bind(Date.now(), mode.time, mode.risk, r.round_id).run();
  }
  const row = await db.prepare('SELECT time_mode, risk_mode, issued_at FROM rounds WHERE round_id = ?').bind(r.round_id).first();
  const mode = modeOf(row);
  const seconds = TIME_MODES[mode.time].seconds;
  // remaining: ms que le quedan según el reloj del servidor (al reanudar una ronda a medias no empieza de cero); null = sin tiempo.
  const remaining = seconds ? Math.max(0, seconds * 1000 - (Date.now() - row.issued_at)) : null;
  return { roundId: r.round_id, fen: r.fen, seconds, remaining, mode };
}

// Tempo ELO actual (cuenta: users.rating; sin cuenta: el de su última ronda) y rondas ya respondidas (para K).
async function currentRating(db, s) {
  const { n } = await db.prepare(`SELECT COUNT(*) AS n ${SCOPE} AND ${COUNTED}`).bind(s.id, s.user_id).first();
  const row = s.user_id
    ? await db.prepare('SELECT rating FROM users WHERE id = ?').bind(s.user_id).first()
    : await db.prepare(
      'SELECT rating_after AS rating FROM rounds WHERE session_id = ? AND rating_after IS NOT NULL ORDER BY answered_at DESC LIMIT 1',
    ).bind(s.id).first();
  return { rating: row?.rating ?? START_RATING, played: n };
}

async function answerRound(db, s, body) {
  if (!CALLS.has(body.call)) throw new HttpError(400, 'invalid call');
  const r = await findRound(db, s, body.roundId);
  if (r.answered_at) throw new HttpError(409, 'round already answered');
  if (!r.issued_at) throw new HttpError(409, 'round not started');
  const now = Date.now();
  const mode = modeOf(r);
  const secs = TIME_MODES[mode.time].seconds; // null = sin tiempo: sin límite en servidor
  const result = secs && now - r.issued_at > secs * 1000 ? 'miss' : grade(body.call, r.cp);
  const cur = await currentRating(db, s);
  const { delta, rating } = eloStep(cur.rating, difficulty(r.band, r.cp), result, cur.played, modeMultiplier(mode.time, mode.risk));
  const { meta } = await db.prepare(
    'UPDATE rounds SET answered_at = ?, call = ?, result = ?, delta = ?, rating_after = ? WHERE round_id = ? AND answered_at IS NULL',
  ).bind(now, body.call, result, delta, rating, r.round_id).run();
  if (!meta.changes) throw new HttpError(409, 'round already answered'); // envío concurrente: gana el primero
  // shortcut: dos rondas distintas respondidas a la vez leen el mismo rating y gana la última escritura; aceptable (raro).
  if (s.user_id) await db.prepare('UPDATE users SET rating = ? WHERE id = ?').bind(rating, s.user_id).run();
  return { result, cp: r.cp, next: JSON.parse(r.next_json), rating, delta };
}

// Cerrar sesión: esta sesión queda como estaba (volver a entrar recupera el historial) y el cliente recibe una anónima nueva.
async function logout(db, ctx) {
  Object.assign(ctx, await newSession(db, null));
  return { ok: true };
}

// Borrar la cuenta: elimina usuario, sus sesiones y todas sus rondas; el cliente recibe una sesión anónima nueva.
async function deleteAccount(db, ctx, body) {
  const uid = ctx.session.user_id;
  if (!uid) throw new HttpError(401, 'login required');
  if (body.confirm !== true) throw new HttpError(400, 'confirm required');
  await db.batch([
    db.prepare('DELETE FROM rounds WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)').bind(uid),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM users WHERE id = ?').bind(uid),
  ]);
  Object.assign(ctx, await newSession(db, null));
  return { ok: true };
}

async function lichessLogin(db, ctx, body) {
  const token = body.token;
  if (typeof token !== 'string' || !token || token.length > 256) throw new HttpError(400, 'invalid token');
  const res = await fetch('https://lichess.org/api/account', { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  if (!res.ok) throw new HttpError(401, 'lichess rejected token');
  const acc = await res.json();
  if (typeof acc.id !== 'string' || typeof acc.username !== 'string') throw new HttpError(502, 'bad lichess response');
  const id = acc.id.toLowerCase();
  const band = bandOf(acc.perfs?.blitz?.rating ?? 1500);
  await db.prepare(
    `INSERT INTO users (id, username, rating, band, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET username = excluded.username, band = excluded.band`,
  ).bind(id, acc.username, START_RATING, band, Date.now()).run();

  if (ctx.session.user_id && ctx.session.user_id !== id) Object.assign(ctx, await newSession(db, id));
  const sid = ctx.session.id;
  const { meta } = await db.prepare('UPDATE sessions SET user_id = ? WHERE id = ? AND user_id IS NULL').bind(id, sid).run();
  if (meta.changes) {
    // Asociación única: se suman las rondas anónimas salvo días que la cuenta ya jugó en otra sesión.
    const played = new Set((await db.prepare(
      'SELECT DISTINCT r.date FROM rounds r JOIN sessions s ON s.id = r.session_id WHERE s.user_id = ? AND s.id != ?',
    ).bind(id, sid).all()).results.map((r) => r.date));
    const del = db.prepare('DELETE FROM rounds WHERE session_id = ? AND date = ?');
    if (played.size) await db.batch([...played].map((date) => del.bind(sid, date)));
    // Se recalculan sobre el ELO de la cuenta (si la posición ya no existe, dificultad por defecto).
    const { results } = await db.prepare(
      `SELECT r.round_id, r.result, r.time_mode, r.risk_mode, p.band, p.cp FROM rounds r LEFT JOIN positions p ON p.id = r.position_id
       WHERE r.session_id = ? AND ${COUNTED} ORDER BY r.answered_at`,
    ).bind(sid).all();
    if (results.length) {
      const u = await db.prepare('SELECT rating FROM users WHERE id = ?').bind(id).first();
      let { n: played } = await db.prepare(
        `SELECT COUNT(*) AS n FROM rounds r JOIN sessions s ON s.id = r.session_id WHERE s.user_id = ? AND s.id != ? AND ${COUNTED}`,
      ).bind(id, sid).first();
      let rating = u.rating;
      const upd = db.prepare('UPDATE rounds SET delta = ?, rating_after = ? WHERE round_id = ?');
      const steps = results.map((r) => {
        const { time, risk } = modeOf(r);
        const step = eloStep(rating, difficulty(r.band, r.cp ?? 0), r.result, played++, modeMultiplier(time, risk));
        rating = step.rating;
        return upd.bind(step.delta, step.rating, r.round_id);
      });
      await db.batch([...steps, db.prepare('UPDATE users SET rating = ? WHERE id = ?').bind(rating, id)]);
    }
  }
  ctx.session.user_id = id;
  const u = await db.prepare('SELECT username, rating FROM users WHERE id = ?').bind(id).first();
  return { username: u.username, rating: u.rating };
}

// global: Tempo ELO actual (≥10 rondas en total). week: ELO ganado en los 7 últimos días UTC (≥10 rondas con ELO esa semana).
// shortcut: agrega a todos los usuarios en cada petición; con miles de jugadores, cachear o llevar contadores en users.
async function leaderboard(url, request, db) {
  const scope = url.searchParams.get('scope') ?? 'global';
  if (scope !== 'global' && scope !== 'week') throw new HttpError(400, 'invalid scope');
  const key = scope === 'global' ? 'rating' : 'gain';
  const since = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  const { results } = scope === 'global'
    ? await db.prepare(
      `SELECT u.id, u.username, u.rating, COUNT(r.round_id) AS rounds FROM users u
       LEFT JOIN sessions s ON s.user_id = u.id LEFT JOIN rounds r ON r.session_id = s.id AND ${COUNTED}
       GROUP BY u.id ORDER BY u.rating DESC, u.id`,
    ).all()
    : await db.prepare(
      `SELECT u.id, u.username, SUM(r.delta) AS gain, COUNT(*) AS rounds FROM rounds r
       JOIN sessions s ON s.id = r.session_id JOIN users u ON u.id = s.user_id
       WHERE r.date >= ? AND r.delta IS NOT NULL AND ${COUNTED} GROUP BY u.id ORDER BY gain DESC, u.id`,
    ).bind(since).all();
  const ranked = results.filter((u) => u.rounds >= MIN_ROUNDS);
  const data = { scope, users: ranked.slice(0, TOP).map((u) => ({ username: u.username, [key]: u[key], rounds: u.rounds })) };
  const userId = (await findSession(request, db))?.user_id;
  if (userId) {
    const mine = results.find((u) => u.id === userId);
    const pos = ranked.findIndex((u) => u.id === userId);
    data.me = { position: pos === -1 ? null : pos + 1, [key]: mine?.[key] ?? 0, rounds: mine?.rounds ?? 0 };
  }
  return data;
}

// La PWA vive en dist/tempo/app (scripts/build-web.js). Rutas sin extensión (p. ej. /callback de OAuth) devuelven index.html.
async function serveApp(request, env, url) {
  if (!env.ASSETS || !url.pathname.startsWith('/tempo/app')) return reply(404, { error: 'not found' }, {});
  // La web de la app está cerrada (Tempo sale primero en Android). Solo queda pública la política de privacidad (la pide Google Play);
  // el resto va a la landing. Para reabrir la web: devolver env.ASSETS.fetch(request) con el fallback a /tempo/app/.
  if (/^\/tempo\/app\/privacidad(\.html)?$/.test(url.pathname)) return env.ASSETS.fetch(request);
  return Response.redirect(`${url.origin}/tempo`, 302);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/tempo/api/')) return serveApp(request, env, url);
    const route = `${request.method} ${url.pathname.replace(/^\/tempo\/api/, '')}`;
    const corsHeaders = cors(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    const db = env.DB ?? tursoDb(env); // env.DB solo lo inyectan los tests (SQLite en memoria)
    const native = request.headers.get('x-tempo-client') === 'native';
    let ctx = {};
    const headers = () => ({ ...corsHeaders, ...(ctx.cookie && { 'set-cookie': ctx.cookie }) });
    try {
      let data;
      if (route === 'GET /leaderboard') data = await leaderboard(url, request, db);
      else {
        const handlers = {
          'GET /daily': () => daily(url, db, ctx.session),
          'POST /practice/next': () => practiceNext(db, ctx.session),
          'POST /round/start': async () => startRound(db, ctx.session, await readJson(request)),
          'POST /round': async () => answerRound(db, ctx.session, await readJson(request)),
          'POST /auth/lichess': async () => lichessLogin(db, ctx, await readJson(request)),
          'POST /auth/logout': () => logout(db, ctx),
          'POST /auth/delete': async () => deleteAccount(db, ctx, await readJson(request)),
        };
        if (!handlers[route]) throw new HttpError(404, 'not found');
        ctx = await getSession(request, db);
        data = await handlers[route]();
      }
      // Sesión nueva: el cliente nativo recibe el id en el cuerpo (solo si lo pide); la web, solo la cookie.
      if (native && ctx.cookie) data = { ...data, sessionId: ctx.session.id };
      return reply(200, data, headers());
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      return reply(e.status, { error: e.message }, headers());
    }
  },
};
