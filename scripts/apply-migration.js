// Aplica una migración SQL en Turso, sentencia a sentencia (se detiene en el primer error).
// Uso: node --env-file=.dev.vars scripts/apply-migration.js worker/migrations/<archivo>.sql
import { readFileSync } from 'node:fs';
import { tursoDb } from '../worker/turso.js';

const file = process.argv[2];
if (!file) {
  console.error('Uso: node --env-file=.dev.vars scripts/apply-migration.js <archivo.sql>');
  process.exit(1);
}
const sql = readFileSync(file, 'utf8')
  .replace(/--.*$/gm, '')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

try {
  const db = tursoDb(process.env);
  for (const s of sql) {
    await db.prepare(s).run();
    console.log('OK:', s.replace(/\s+/g, ' '));
  }
  console.log(`Migración aplicada (${sql.length} sentencias).`);
} catch (e) {
  console.error('Error:', e.message); // el mensaje nunca lleva URL ni token
  process.exit(1);
}
