# Chedex Tempo · diseño (2026-12-02)

## Qué es
Juego de rondas de 10 s para adultos de Lichess. Posición congelada justo antes de un momento decisivo: eliges Blancas mejor, Negras mejor o Igualada. Se revela la evaluación y las jugadas reales. Una pantalla, una pregunta, tres botones; el color de pantalla indica acierto, casi o fallo. Inspirado en playvela.app, llevado al ajedrez.
Web (PWA) en una pestaña nueva de la web de Chedex; después Android e iOS con Capacitor.

## Objetivos
- Jugar sin cuenta: las 3 primeras posiciones ("pruebas") se juegan sin login. Lichess (OAuth PKCE, sin secreto en cliente, solo identidad) se pide al terminar, para guardar racha y entrar en el ranking.
- 5 posiciones diarias, iguales para todos, ajustadas al rating.
- Resultado por ronda: acierto, casi (evaluación a ≤50 cp del umbral de Igualada) o fallo. Puntos +10 / +3 / -5, empezando en 1000 y sin bajar de 0. Racha diaria.
- Ranking global.
- Tablero, piezas y paleta de Chedex.

## Fuera del MVP
Selector de confianza 1-3 y curva de calibración (posible modo opcional más adelante), etiquetas de motivo tras el revelado, pagos, chat, partidas en vivo, modo "¿hay táctica?" (siguiente fase), contenido para niños.

## Decisiones
- Posiciones: base abierta de Lichess (CC0), partidas con %eval, para tener evaluación y continuación real. Se filtra por salto de evaluación (momento decisivo) y por franja de rating. Se preprocesa offline y se sirve desde un servidor pequeño; Stockfish solo en servidor.
- Frontend: PWA; Capacitor para tiendas. Repo público.

## Riesgos abiertos (sin verificar)
- Ranking global + juego de evaluar posiciones: cualquiera puede usar un motor. Hace falta diseño antiengaño (límite de tiempo por ronda, validación en servidor, ranking por calibración y no por aciertos brutos).
- Ranking global guarda el usuario de Lichess: política de privacidad mínima (solo nombre público y puntuaciones).
- Solo ~una parte de las partidas de la base tiene %eval: comprobar volumen por franja de rating.
- Nombre "Tempo": comprobar dominio, marca y tiendas.
