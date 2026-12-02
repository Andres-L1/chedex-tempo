// Usage: TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node scripts/refresh-positions.js <file.pgn | -> [--max N]
// Carga mensual: extrae posiciones del PGN en streaming y renueva la tabla positions de Turso
// sin dejar nunca el reto diario sin posiciones ni romper rondas en curso.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { bandOf, extractPositions } from '../src/core/pick.js';
import { tursoDb } from '../worker/turso.js';

const BANDS = [0, 1200, 1600, 2000].map(bandOf);
const CHUNK = 500;
const KEEP_DAYS = 3;

const chunks = (list) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

// shortcut: all positions stay in memory until the end; fine with --max 300000 (~270k positions), stream to disk for full months
async function readPositions(input, max) {
  const byBand = Object.fromEntries(BANDS.map((b) => [b, []]));
  const rl = createInterface({ input, crlfDelay: Infinity });
  let games = 0;
  let buf = [];
  const flush = () => {
    if (!buf.length) return;
    games++;
    for (const p of extractPositions(buf.join('\n'))) byBand[p.band].push(p);
    buf = [];
  };
  for await (const line of rl) {
    if (line.startsWith('[Event ') && buf.length) {
      flush();
      if (games >= max) break;
    }
    buf.push(line);
  }
  if (games < max) flush();
  rl.close();
  input.destroy?.(); // corta la lectura al llegar a --max (curl/zstd reciben SIGPIPE)
  return byBand;
}

export async function refresh(input, { db, max = Infinity, perBand = 5000, minPerBand = 2000 }) {
  const byBand = await readPositions(input, max);
  const counts = {};
  for (const b of BANDS) {
    // muestreo determinista: los ids de Lichess son aleatorios, ordenar por id equivale a muestrear
    byBand[b] = byBand[b].sort((x, y) => (x.id < y.id ? -1 : 1)).slice(0, perBand);
    counts[b] = byBand[b].length;
  }
  const short = BANDS.filter((b) => counts[b] < minPerBand);
  if (short.length) {
    throw new Error(`Franjas bajo el mínimo de ${minPerBand}: ${short.map((b) => `${b}=${counts[b]}`).join(', ')}. No se ha modificado la base.`);
  }

  const fresh = BANDS.flatMap((b) => byBand[b]);
  const ins = db.prepare('INSERT OR IGNORE INTO positions (id, fen, cp, band, next_json) VALUES (?, ?, ?, ?, ?)');
  for (const part of chunks(fresh)) {
    await db.batch(part.map((p) => ins.bind(p.id, p.fen, p.cp, p.band, JSON.stringify(p.next))));
  }

  // Borra lo que no está en la carga nueva, salvo lo que usan rondas recientes (evita 410 en rondas en curso).
  const keep = new Set(fresh.map((p) => p.id));
  const stale = (await db.prepare('SELECT id FROM positions').all()).results.map((r) => r.id).filter((id) => !keep.has(id));
  const since = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  for (const part of chunks(stale)) {
    await db.prepare(`DELETE FROM positions WHERE id IN (${part.map(() => '?').join(',')})
      AND id NOT IN (SELECT position_id FROM rounds WHERE date >= ?)`).bind(...part, since).run();
  }
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const maxIdx = args.indexOf('--max');
  const max = maxIdx >= 0 ? Number(args.splice(maxIdx, 2)[1]) : Infinity;
  const file = args[0];
  if (!file || !(max > 0)) {
    console.error('Uso: node scripts/refresh-positions.js <archivo.pgn | -> [--max N]');
    process.exit(1);
  }
  try {
    const counts = await refresh(file === '-' ? process.stdin : createReadStream(file), { db: tursoDb(process.env), max });
    for (const [band, n] of Object.entries(counts)) console.log(`${band}: ${n} posiciones`);
    process.exit(0);
  } catch (e) {
    console.error(e.message); // solo el mensaje: los errores del adaptador no llevan URL ni token
    process.exit(1);
  }
}
