# Chedex Tempo

Juego de rondas de 10 s: ¿quién está mejor en la posición? Diseño en `docs/diseno.md`.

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
