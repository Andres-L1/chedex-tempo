// Servidor de desarrollo sin Cloudflare: sirve public/ en /tempo/app/ y ejecuta el Worker real (worker/index.js)
// con la base simulada en SQLite en memoria (mismo contrato que producción). Uso: npm run dev  ->  http://localhost:8788/tempo/app/
// La base se reinicia al parar el servidor. Token de Lichess "dev-token" => cuenta simulada DevTester (el resto va a lichess.org).
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 8788;
const PER_BAND = 300;
const BAND_FILES = { '<1200': 'lt1200', '1200-1600': '1200-1600', '1600-2000': '1600-2000', '>2000': 'gt2000' };
// Si no hay data/positions-*.json (está en .gitignore), estas 6 posiciones reales sirven para todas las franjas.
const FALLBACK = [
  ['r1bq1rk1/1pp2p2/1b1p1nn1/pP2p1pp/P1B1P3/3P1NB1/2PN1PPP/R2Q1RK1 w - - 0 14', -150, ['Nxg5', 'h4', 'Bxh4']],
  ['r4r2/1ppq1pk1/1b1p1nn1/pP2p3/P1B1P2P/3P1NP1/2P2P2/R3QRK1 w - - 1 21', -556, ['Kg2', 'Nf4+', 'gxf4']],
  ['r4r2/1pp2pk1/1b1p1n2/pP2p3/P1B1PPqP/3P1N2/2P2PK1/R3QR2 w - - 1 23', -648, ['Kh1', 'Qxf3+', 'Kh2']],
  ['rn1qkbnr/ppp2ppp/3P4/8/5pb1/2N2N2/PPPPQ1PP/R1B1KB1R b KQkq - 0 7', 220, ['Kd7', 'Ne5+', 'Kxd6']],
  ['rn1q1bnr/pppk1ppp/3P4/4N3/5pb1/2N5/PPPPQ1PP/R1B1KB1R b KQ - 2 8', 538, ['Kxd6', 'Nb5+', 'Kd5']],
  ['rn1q1bnr/ppp2ppp/3k4/4N3/5pb1/2N5/PPPPQ1PP/R1B1KB1R w KQ - 0 9', 750, ['Nb5+', 'Kd5', 'Qd3+']],
];

// Base simulada, igual que fakeDb() en test/api.test.js (interfaz del adaptador worker/turso.js).
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(join(ROOT, 'worker/schema.sql'), 'utf8'));
const stmt = (sql, args = []) => ({
  sql, args,
  bind: (...a) => stmt(sql, a),
  run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
});
const batch = async (list) => {
  sqlite.exec('BEGIN');
  try {
    const out = list.map((s) => ({ meta: { changes: Number(sqlite.prepare(s.sql).run(...s.args).changes) }, results: [] }));
    sqlite.exec('COMMIT');
    return out;
  } catch (e) { sqlite.exec('ROLLBACK'); throw e; }
};
const env = { DB: { prepare: (sql) => stmt(sql), batch } };

const ins = sqlite.prepare('INSERT OR IGNORE INTO positions (id, fen, cp, band, next_json) VALUES (?, ?, ?, ?, ?)');
for (const [band, file] of Object.entries(BAND_FILES)) {
  const path = join(ROOT, 'data', `positions-${file}.json`);
  const list = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8')).slice(0, PER_BAND)
    : FALLBACK.map(([fen, cp, next], i) => ({ id: `dev-${file}-${i}`, fen, cp, next }));
  for (const p of list) ins.run(p.id, p.fen, p.cp, band, JSON.stringify(p.next));
  console.log(`${band}: ${list.length} posiciones${existsSync(path) ? '' : ' (fallback)'}`);
}

// Jugadores simulados para ver el ranking (Global y Semana). El último tiene pocas rondas y no entra.
const today = new Date().toISOString().slice(0, 10);
const NAMES = ['Zugzwang', 'LaTorre', 'Gambito', 'Caissa', 'Alfil64', 'Enroque', 'Finales', 'Blitzer', 'ReyNegro', 'Novato'];
const insRound = sqlite.prepare(
  "INSERT INTO rounds (round_id, session_id, date, idx, position_id, issued_at, answered_at, result, delta, rating_after, time_mode, risk_mode) VALUES (?, ?, ?, ?, 'dev', 1, 1, ?, ?, 0, 'normal', 'normal')",
);
NAMES.forEach((name, i) => {
  const id = name.toLowerCase();
  const sid = `dev-session-${id}`;
  sqlite.prepare('INSERT INTO users (id, username, rating, band, created_at) VALUES (?, ?, ?, ?, 0)').run(id, name, 1520 - i * 41, '1200-1600');
  sqlite.prepare('INSERT INTO sessions (id, user_id, created_at) VALUES (?, ?, 0)').run(sid, id);
  const rounds = i === NAMES.length - 1 ? 6 : 30 - i * 2;
  for (let k = 0; k < rounds; k++) {
    const delta = ((k * 7 + i * 3) % 11) - 4 + (i % 3 === 1 ? 2 : 0); // ganancias variadas para la semana
    insRound.run(crypto.randomUUID(), sid, today, 100 + k, delta >= 0 ? 'hit' : 'miss', delta);
  }
});
console.log(`ranking: ${NAMES.length} jugadores simulados`);

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = String(input?.url ?? input);
  if (url === 'https://lichess.org/api/account' && new Headers(init?.headers).get('authorization') === 'Bearer dev-token') {
    return Promise.resolve(Response.json({ id: 'DevTester', username: 'DevTester', perfs: { blitz: { rating: 1700 } } }));
  }
  return realFetch(input, init);
};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};

async function api(req, res, url) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = {};
  for (const h of ['cookie', 'content-type', 'content-length']) if (req.headers[h]) headers[h] = req.headers[h];
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
  const r = await worker.fetch(new Request(url, { method: req.method, headers, body }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}

async function file(res, url) {
  let rel = decodeURIComponent(url.pathname.slice('/tempo/app/'.length));
  if (rel === '' || rel === 'callback') rel = 'index.html';
  const path = normalize(join(PUBLIC, rel));
  const data = path.startsWith(PUBLIC + sep) ? await readFile(path).catch(() => null) : null;
  if (!data) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(data);
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (url.pathname.startsWith('/tempo/api/')) return await api(req, res, url);
    if (url.pathname === '/' || url.pathname === '/tempo/app') { res.writeHead(302, { location: '/tempo/app/' }); return res.end(); }
    if (url.pathname.startsWith('/tempo/app/')) return await file(res, url);
    res.writeHead(404);
    res.end('not found');
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end('error');
  }
}).listen(PORT, () => console.log(`Tempo dev: http://localhost:${PORT}/tempo/app/`));
