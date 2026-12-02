import { grade, applyRound, START_RATING } from '../src/core/score.js';
import { dailyPositions } from '../src/core/daily.js';
import { bandOf } from '../src/core/pick.js';
import { tursoDb } from './turso.js';

const ROUND_SECONDS = 20;
const MAX_BODY = 1024;
const CALLS = new Set(['white', 'black', 'equal']);
const BANDS = new Set(['<1200', '1200-1600', '1600-2000', '>2000']);
const ANON_BAND = '1200-1600';
const COOKIE = 'tempo_sid';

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

async function getSession(request, db) {
  const sid = /(?:^|;\s*)tempo_sid=([0-9a-f-]{36})/.exec(request.headers.get('cookie') ?? '')?.[1]
    ?? /^Bearer ([0-9a-f-]{36})$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const row = sid && await db.prepare('SELECT id, user_id FROM sessions WHERE id = ?').bind(sid).first();
  if (row) return { session: row };
  return newSession(db, null);
}

async function newSession(db, userId) {
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO sessions (id, user_id, created_at) VALUES (?, ?, ?)').bind(id, userId, Date.now()).run();
  return {
    session: { id, user_id: userId },
    cookie: `${COOKIE}=${id}; Path=/tempo; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`,
  };
}

// Rondas del dÃ­a de esta sesiÃ³n o, con cuenta, de cualquier sesiÃ³n del usuario.
const ownRounds = (db, s, date) => db.prepare(
  `SELECT r.round_id, r.issued_at, r.answered_at, r.result FROM rounds r JOIN sessions s ON s.id = r.session_id
   WHERE r.date = ? AND (r.session_id = ? OR s.user_id = ?) ORDER BY r.session_id = ? DESC, r.idx`,
).bind(date, s.id, s.user_id, s.id).all();

async function daily(url, db, s) {
  let band = url.searchParams.get('band');
  if (band !== null && !BANDS.has(band)) throw new HttpError(400, 'invalid band');
  if (!band) band = s.user_id
    ? (await db.prepare('SELECT band FROM users WHERE id = ?').bind(s.user_id).first())?.band ?? ANON_BAND
    : ANON_BAND;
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
  return {
    date, band,
    rounds: results.slice(0, 5).map((r) => ({
      roundId: r.round_id,
      status: r.answered_at ? 'answered' : r.issued_at ? 'started' : 'pending',
      ...(r.result && { result: r.result }),
    })),
  };
}

async function findRound(db, s, roundId) {
  if (typeof roundId !== 'string' || roundId.length > 64) throw new HttpError(400, 'invalid roundId');
  const r = await db.prepare(
    `SELECT r.*, p.fen, p.cp, p.next_json FROM rounds r JOIN sessions s ON s.id = r.session_id
     LEFT JOIN positions p ON p.id = r.position_id WHERE r.round_id = ? AND (r.session_id = ? OR s.user_id = ?)`,
  ).bind(roundId, s.id, s.user_id).first();
  if (!r) throw new HttpError(404, 'round not found');
  if (r.fen == null) throw new HttpError(410, 'position no longer available');
  return r;
}

async function startRound(db, s, body) {
  const r = await findRound(db, s, body.roundId);
  if (r.answered_at) throw new HttpError(409, 'round already answered');
  // El reloj arranca la primera vez; volver a pedirla no lo reinicia.
  await db.prepare('UPDATE rounds SET issued_at = ? WHERE round_id = ? AND issued_at IS NULL').bind(Date.now(), r.round_id).run();
  return { roundId: r.round_id, fen: r.fen, seconds: ROUND_SECONDS };
}

async function sessionRating(db, sessionId) {
  const { results } = await db.prepare(
    'SELECT result FROM rounds WHERE session_id = ? AND result IS NOT NULL ORDER BY answered_at',
  ).bind(sessionId).all();
  return results.reduce((rt, r) => applyRound(rt, r.result), START_RATING);
}

async function answerRound(db, s, body) {
  if (!CALLS.has(body.call)) throw new HttpError(400, 'invalid call');
  const r = await findRound(db, s, body.roundId);
  if (r.answered_at) throw new HttpError(409, 'round already answered');
  if (!r.issued_at) throw new HttpError(409, 'round not started');
  const now = Date.now();
  const result = now - r.issued_at > ROUND_SECONDS * 1000 ? 'miss' : grade(body.call, r.cp);
  const { meta } = await db.prepare(
    'UPDATE rounds SET answered_at = ?, call = ?, result = ? WHERE round_id = ? AND answered_at IS NULL',
  ).bind(now, body.call, result, r.round_id).run();
  if (!meta.changes) throw new HttpError(409, 'round already answered'); // envÃ­o concurrente: gana el primero
  let rating;
  if (s.user_id) {
    const u = await db.prepare('SELECT rating FROM users WHERE id = ?').bind(s.user_id).first();
    rating = applyRound(u.rating, result);
    await db.prepare('UPDATE users SET rating = ? WHERE id = ?').bind(rating, s.user_id).run();
  } else {
    rating = await sessionRating(db, s.id);
  }
  return { result, cp: r.cp, next: JSON.parse(r.next_json), rating };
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
    // AsociaciÃ³n Ãºnica: se suman las rondas anÃ³nimas salvo dÃ­as que la cuenta ya jugÃ³ en otra sesiÃ³n.
    const played = new Set((await db.prepare(
      'SELECT DISTINCT r.date FROM rounds r JOIN sessions s ON s.id = r.session_id WHERE s.user_id = ? AND s.id != ?',
    ).bind(id, sid).all()).results.map((r) => r.date));
    const del = db.prepare('DELETE FROM rounds WHERE session_id = ? AND date = ?');
    if (played.size) await db.batch([...played].map((date) => del.bind(sid, date)));
    const { results } = await db.prepare(
      'SELECT result FROM rounds WHERE session_id = ? AND result IS NOT NULL ORDER BY answered_at',
    ).bind(sid).all();
    if (results.length) {
      const u = await db.prepare('SELECT rating FROM users WHERE id = ?').bind(id).first();
      const rating = results.reduce((rt, r) => applyRound(rt, r.result), u.rating);
      await db.prepare('UPDATE users SET rating = ? WHERE id = ?').bind(rating, id).run();
    }
  }
  ctx.session.user_id = id;
  const u = await db.prepare('SELECT username, rating FROM users WHERE id = ?').bind(id).first();
  return { username: u.username, rating: u.rating };
}

async function leaderboard(url, db) {
  if ((url.searchParams.get('scope') ?? 'global') !== 'global') throw new HttpError(400, 'invalid scope');
  const { results } = await db.prepare('SELECT username, rating FROM users ORDER BY rating DESC, id LIMIT 100').all();
  return { users: results };
}

// La PWA vive en dist/tempo/app (scripts/build-web.js). Rutas sin extensión (p. ej. /callback de OAuth) devuelven index.html.
async function serveApp(request, env, url) {
  if (!env.ASSETS || !url.pathname.startsWith('/tempo/app')) return reply(404, { error: 'not found' }, {});
  if (url.pathname === '/tempo/app') return Response.redirect(`${url.origin}/tempo/app/`, 301);
  const res = await env.ASSETS.fetch(request);
  if (res.status !== 404 || /\.[a-z0-9]+$/i.test(url.pathname)) return res;
  return env.ASSETS.fetch(new Request(new URL('/tempo/app/', url), request));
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
      if (route === 'GET /leaderboard') data = await leaderboard(url, db);
      else {
        const handlers = {
          'GET /daily': () => daily(url, db, ctx.session),
          'POST /round/start': async () => startRound(db, ctx.session, await readJson(request)),
          'POST /round': async () => answerRound(db, ctx.session, await readJson(request)),
          'POST /auth/lichess': async () => lichessLogin(db, ctx, await readJson(request)),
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
