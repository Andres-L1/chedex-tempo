# Chedex Tempo

Juego de rondas de 20 s: ¿quién está mejor en la posición? Reto diario de 5, práctica ilimitada y Tempo ELO. Diseño en `docs/diseno.md`.

Desarrollo: `npm run dev` (Worker real + SQLite en memoria con `worker/schema.sql`, jugadores simulados en el ranking; token de Lichess `dev-token` = cuenta DevTester). Tests: `npx vitest run`.

## Pipeline de posiciones

Las posiciones salen de la base abierta de Lichess (CC0): https://database.lichess.org/
(sección "Standard chess"). Cada mes es un archivo `lichess_db_standard_rated_AAAA-MM.pgn.zst`
de decenas de GB descomprimido; solo una parte de las partidas trae `[%eval]`.

### Descomprimir `.pgn.zst` en Windows

1. Descarga `zstd` (zip `win64`) desde https://github.com/facebook/zstd/releases y añade la carpeta al PATH.
2. Mejor no descomprimir a disco: pasa el flujo directamente al script (ver abajo).
   Si prefieres el archivo: `zstd -d lichess_db_standard_rated_AAAA-MM.pgn.zst`.

### Ejecutar

```sh
# desde el .zst, sin ocupar disco (lee de stdin con "-")
zstd -dc lichess_db_standard_rated_AAAA-MM.pgn.zst | node scripts/build-positions.js - --max 50000

# o desde un .pgn ya descomprimido
node scripts/build-positions.js partidas.pgn --max 50000
```

`--max` limita las partidas leídas. Salida en `data/positions-<franja>.json`, con la franja por
rating medio (`lt1200`, `1200-1600`, `1600-2000`, `gt2000`; `<` y `>` no valen en nombres de
archivo de Windows). Cada posición: `{id, fen, cp, band, next}`; se elige la posición justo antes
de un salto de evaluación ≥ 150 cp, desde el ply 10, y `next` son las 3 jugadas reales siguientes.

### Volumen por franja (`--max 50000`, un mes real)

Medido el 2026-12-02 con las primeras 300.000 partidas de lichess_db_standard_rated_2026-10 (descarga en streaming, sin guardar el archivo): <1200: 60.432, 1200-1600: 88.347, 1600-2000: 77.816, >2000: 39.994 posiciones. Sobra para 5 diarias por franja; la muestra son solo las primeras partidas del mes (sesgo hacia el primer día).

## Carga de posiciones en Turso

`scripts/refresh-positions.js` lee el PGN en streaming, se queda con hasta 5.000 posiciones por
franja y, solo si cada franja llega a 2.000, las inserta (`INSERT OR IGNORE`) y borra las antiguas
que no use ninguna ronda de los últimos 3 días. Si alguna franja no llega, no toca la base y falla.

### Primera carga a mano

```sh
# variables solo en la sesión de la terminal; no las guardes en archivos del repositorio
export TURSO_DATABASE_URL=libsql://<tu-base>.turso.io
export TURSO_AUTH_TOKEN=<token>
curl -L https://database.lichess.org/standard/lichess_db_standard_rated_AAAA-MM.pgn.zst \
  | zstd -dc | node scripts/refresh-positions.js - --max 300000
```

En PowerShell: `$env:TURSO_DATABASE_URL = '...'` y `$env:TURSO_AUTH_TOKEN = '...'`. El esquema
(`worker/schema.sql`) debe estar aplicado antes. Es normal que `curl`/`zstd` acaben con error de
tubería rota: el script deja de leer al llegar a `--max`; lo que cuenta es su salida.

### Migraciones del esquema

Las instalaciones nuevas aplican `worker/schema.sql`. Una base ya desplegada se actualiza con las
migraciones de `worker/migrations/`, una vez y **antes** de desplegar el Worker que las necesita:

```sh
node --env-file=.dev.vars scripts/apply-migration.js worker/migrations/2026-12-02-elo.sql
```

El script ejecuta sentencia a sentencia y solo imprime cada sentencia aplicada o el mensaje de error
(nunca la URL ni el token). Repetirla falla en el primer `ALTER TABLE` (columna ya existente).

### Cada mes

`.github/workflows/refresh-positions.yml` corre el día 5 a las 06:00 UTC (o a mano con
"Run workflow") con el último mes publicado. Necesita los secretos del repositorio
`TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`.
