// Copia public/ a dist/tempo/app/ (la ruta pública de la PWA). Uso: node scripts/build-web.js
import { cpSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist/tempo/app', { recursive: true });
console.log('dist/tempo/app listo');
