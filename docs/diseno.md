# Chedex Tempo · diseño (2026-12-02)

## Qué es
Juego de rondas de 20 s para adultos de Lichess. Posición congelada justo antes de un momento decisivo: eliges Blancas mejor, Negras mejor o Igualada. Se revela la evaluación y las jugadas reales. Una pantalla, una pregunta, tres botones; el color de pantalla indica acierto, casi o fallo. Inspirado en playvela.app, llevado al ajedrez.
Web (PWA) en una pestaña nueva de la web de Chedex; después Android e iOS con Capacitor.

## Objetivos
- Jugar sin cuenta: las 3 primeras posiciones ("pruebas") se juegan sin login. Lichess (OAuth PKCE, sin secreto en cliente, solo identidad) se pide al terminar, para guardar racha y entrar en el ranking.
- Reto del día: 5 posiciones, iguales para todos, ajustadas al rating (racha diaria). Al terminarlo, «Seguir jugando» abre la práctica ilimitada (solo con cuenta): posiciones aleatorias de su franja, sin repetir las de sus últimas 50 rondas, máx. 300 al día (2026-12-02).
- Resultado por ronda: acierto, casi (evaluación a ≤50 cp del umbral de Igualada) o fallo.
- Tempo ELO (ficticio, empieza en 1000, mínimo 100), en `src/core/score.js`: puntuación 1 / 0,5 / 0 contra la dificultad de la posición = base de su franja (1000 / 1400 / 1800 / 2200) −150 si |cp| ≥ 400, +100 si |cp| está a ≤100 cp del umbral de Igualada. Esperado E = 1/(1+10^((dificultad−rating)/400)); delta = round(K·(score−E)·multiplicador), K = 32 las 30 primeras rondas y 16 después. Jugar mucho no infla: sube quien acierta lo difícil. Los ratings anteriores al ELO se conservaron sin recalcular.
- Pantalla «Partida» antes de cada tanda de 5 (reto o práctica): tiempo Rápido 10 s (×1,25) / Normal 20 s (×1) / Sin tiempo (entrenamiento: sin reloj, delta 0, no cuenta en el ranking); riesgo Bajo / Normal / Alto (×0,5 / ×1 / ×2 en ganancias y pérdidas). El servidor guarda el modo en `/round/start`, igual para toda la tanda (idx/5), y no cambia después. Lo «en juego» que muestra la pantalla es una estimación del cliente: fallo contra la dificultad media de la franja, acierto «hasta» contra la más difícil (+100), con su rating y K actuales.
- Ranking: Global (Tempo ELO, ≥10 rondas) y Semana (ELO ganado en 7 días UTC, ≥10 rondas esa semana); tu fila arriba aunque no estés en el top 100.
- Inicio (pantalla de entrada, estilo Vela; 2026-12-02): Tempo ELO, cambio de la semana y desde el inicio (con cuenta), racha y tira L–D con los días jugados en este dispositivo, «Jugar» y «Reto diario», chip del modo guardado y top 3 semanal. Menú: Inicio · Jugar · Ranking · Perfil; el logo vuelve a Inicio. «Jugar» siempre abre «Partida»; Empezar sigue el reto si queda y, con cuenta y reto terminado, la práctica.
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
