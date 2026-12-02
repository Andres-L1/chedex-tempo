-- Tempo · esquema D1. Solo id/username públicos de Lichess y puntuaciones (ver docs/privacidad.md).
CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  fen TEXT NOT NULL,
  cp INTEGER NOT NULL,
  band TEXT NOT NULL,
  next_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS positions_band ON positions (band);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,            -- id de Lichess en minúsculas
  username TEXT NOT NULL,         -- nombre público de Lichess
  rating INTEGER NOT NULL,
  band TEXT NOT NULL,             -- franja de posiciones (derivada de su rating blitz)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_rating ON users (rating DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users (id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS rounds (
  round_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions (id),
  date TEXT NOT NULL,
  idx INTEGER NOT NULL,
  position_id TEXT NOT NULL,
  issued_at INTEGER,              -- ms; lo fija el servidor al mostrar la posición
  answered_at INTEGER,
  call TEXT,
  result TEXT,
  UNIQUE (session_id, date, idx)
);
