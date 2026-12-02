-- Tempo ELO, práctica ilimitada y modos de la pantalla «Partida», para la base ya desplegada (las instalaciones nuevas usan worker/schema.sql).
-- Los usuarios existentes mantienen su rating; no se recalcula. Aplicar una sola vez, antes de desplegar el Worker:
--   node --env-file=.dev.vars scripts/apply-migration.js worker/migrations/2026-12-02-elo.sql
ALTER TABLE rounds ADD COLUMN delta INTEGER;
ALTER TABLE rounds ADD COLUMN rating_after INTEGER;
ALTER TABLE rounds ADD COLUMN time_mode TEXT;
ALTER TABLE rounds ADD COLUMN risk_mode TEXT;
CREATE INDEX IF NOT EXISTS rounds_date ON rounds (date);
