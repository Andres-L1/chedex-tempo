// Usage: node scripts/build-positions.js <file.pgn | -> [--max N]
// Reads the PGN line by line (the Lichess DB is tens of GB) and writes data/positions-<band>.json.
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { extractPositions } from '../src/core/pick.js';

const args = process.argv.slice(2);
const maxIdx = args.indexOf('--max');
const max = maxIdx >= 0 ? Number(args.splice(maxIdx, 2)[1]) : Infinity;
const file = args[0];
if (!file || !(max > 0)) {
  console.error('Uso: node scripts/build-positions.js <archivo.pgn | -> [--max N]');
  process.exit(1);
}

const input = file === '-' ? process.stdin : createReadStream(file);
const rl = createInterface({ input, crlfDelay: Infinity });
// shortcut: all positions stay in memory until the end; fine with --max, stream to disk if full months are processed
const byBand = {};
let games = 0;
let buf = [];

function flush() {
  if (!buf.length) return;
  games++;
  for (const p of extractPositions(buf.join('\n'))) (byBand[p.band] ??= []).push(p);
  buf = [];
}

for await (const line of rl) {
  if (line.startsWith('[Event ') && buf.length) {
    flush();
    if (games >= max) break;
  }
  buf.push(line);
}
if (games < max) flush();
rl.close();
input.destroy?.();

mkdirSync('data', { recursive: true });
for (const [band, list] of Object.entries(byBand)) {
  writeFileSync(`data/positions-${band.replace('<', 'lt').replace('>', 'gt')}.json`, JSON.stringify(list));
  console.log(`${band}: ${list.length} posiciones`);
}
console.log(`${games} partidas leídas`);
