// Aplica worker/schema.sql en Turso. Uso: node --env-file=.dev.vars scripts/apply-schema.js
import { readFileSync } from 'node:fs';
import { tursoDb } from '../worker/turso.js';

const sql = readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8')
  .replace(/--.*$/gm, '')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

const db = tursoDb(process.env);
try {
  await db.batch(sql.map((s) => db.prepare(s)));
  const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
  console.log('Tablas:', tables.results.map((t) => t.name).join(', '));
} catch (e) {
  console.error('Error:', e.message); // el mensaje nunca lleva URL ni token
  process.exit(1);
}
