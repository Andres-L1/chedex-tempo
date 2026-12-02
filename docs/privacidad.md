# Privacidad de Tempo

## Qué se guarda

- **Sin cuenta:** un identificador de sesión aleatorio (cookie `tempo_sid`, `HttpOnly`, solo en `chedex.app/tempo`; en la app móvil, el mismo identificador se guarda en el almacenamiento local de la app) y las rondas jugadas: posición, respuesta, resultado, hora, modo elegido (tiempo y riesgo), cambio de Tempo ELO y Tempo ELO tras la ronda.
- **Con cuenta de Lichess:** el `id` (en minúsculas) y el `username` público de Lichess, el Tempo ELO (puntuación ficticia del juego) y la franja de posiciones (`<1200`, `1200-1600`, `1600-2000`, `>2000`), calculada a partir del rating blitz público. No se guarda el rating de Lichess.

## Dónde se guarda

Los datos anteriores se guardan en una base de datos de [Turso](https://turso.tech) (libSQL), propia de Tempo y separada de la de Chedex. La API (un Worker de Cloudflare) accede a ella por HTTPS con una credencial guardada como secreto del Worker.

## Qué no se guarda

- El token de Lichess: se usa una vez para consultar `https://lichess.org/api/account` y se descarta.
- Correo, nombre real, IP ni ningún otro dato del perfil de Lichess.

## Qué es público

El ranking (Global y Semana) muestra el `username` de Lichess, el Tempo ELO o lo ganado en los últimos 7 días y el número de rondas de quienes iniciaron sesión y tienen al menos 10 rondas. Quien juega sin cuenta no aparece.

## Cerrar sesión y borrar la cuenta

En Perfil: «Cerrar sesión» (`POST /auth/logout`, la cuenta se conserva) y «Borrar mi cuenta de Tempo» (`POST /auth/delete`, exige `confirm: true`): elimina usuario, rondas y sesiones al instante. Irreversible; la cuenta de Lichess no se toca.
