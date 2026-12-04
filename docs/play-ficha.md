# Tempo · ficha de Google Play (2026-12-04)

Textos listos para copiar en Play Console. Comprueba que el nombre «Tempo» no choca con otra app antes
de publicar.

## Datos de la app

| Campo | Valor |
|---|---|
| Id del paquete | `com.chedex.tempo` |
| Nombre de la app (≤30) | `Chedex Tempo` (12) — el elegido en Play Console |
| Alternativas | `Tempo: ¿quién está mejor?` (25) · `Tempo · Chedex` (14) |
| Idioma predeterminado | Español (España) – es-ES |
| App o juego | Juego |
| Gratis o de pago | **De pago: 5 € (pago único).** No se puede volver a «gratis» una vez publicada de pago; requiere perfil de pagos en Play Console. |
| Categoría | Juegos › Tablero |
| Etiquetas sugeridas | Ajedrez, Puzles, Entrenamiento mental |
| Correo de contacto | (el de soporte de Chedex) |
| Sitio web | https://chedex.app/tempo |
| Política de privacidad | https://chedex.app/tempo/app/privacidad |

## Descripción corta (≤80)

```
¿Quién está mejor? Evalúa posiciones reales de ajedrez en 20 segundos.
```
(70 caracteres)

## Descripción larga

```
Tempo es un juego de entrenamiento de ajedrez: te enseña una posición de una partida real y tienes 20 segundos para decidir quién está mejor. ¿Blancas, negras o igualada?

Después ves la evaluación del motor y las jugadas que se jugaron de verdad. Así entrenas el ojo para valorar posiciones, que es lo que más cuesta en una partida rápida.

CÓMO SE JUEGA
• Una posición, una pregunta y tres botones: Blancas, Igualada o Negras.
• Acierto, casi o fallo: la pantalla te lo dice al momento.
• Reto del día: 5 posiciones, las mismas para todos y ajustadas a tu nivel. Mantén la racha.
• Práctica ilimitada cuando terminas el reto.
• Elige el tiempo (rápido 10 s, normal 20 s o sin tiempo) y el riesgo de cada tanda.

POSICIONES REALES
Las posiciones salen de la base de datos abierta de Lichess (licencia CC0), de partidas con evaluación, justo antes de un momento decisivo. Se agrupan por franja de rating para que el reto se ajuste a ti.

TEMPO ELO Y RANKING
Cada respuesta suma o resta Tempo ELO, una puntuación ficticia del juego que empieza en 1000. Sube más quien acierta las posiciones difíciles. Hay ranking global y semanal.
El Tempo ELO no es tu rating de Lichess ni lo modifica.

SIN CUENTA O CON LICHESS
Puedes probar sin registrarte. Para guardar tu racha y salir en el ranking, entra con tu cuenta de Lichess: Tempo solo recibe tu nombre de usuario público. Puedes cerrar sesión y borrar tu cuenta de Tempo desde Perfil.

LO QUE NO HAY
Sin anuncios. Sin compras. Sin dinero real ni apuestas: el «riesgo» solo multiplica puntos ficticios.

Tempo es un proyecto de Chedex y no está afiliado a Lichess.
```

## Recursos gráficos

| Recurso | Requisito de Play | Archivo |
|---|---|---|
| Icono | PNG 512×512, 32 bits | `docs/play/icon-512.png` |
| Gráfico destacado | PNG/JPG 1024×500 (obligatorio) | `docs/play/feature-1024x500.png` (marca + «Tempo» + lema; fuente `docs/play/feature.html`) |
| Capturas de teléfono | 2–8, relación 9:16, lado entre 320 y 3840 px | `docs/play/captura-1-inicio.png`, `captura-2-partida.png`, `captura-3-posicion.png`, `captura-4-revelado.png` (1080×1920) |
| Capturas de tablet | Opcionales | — |

Las capturas son de la app real en el emulador (API 37) contra la API de producción el
2026-12-04 (paleta cálida e icono nuevo). La de Inicio muestra el top 3 semanal real (un nombre de usuario de Lichess público).
Regenerar el icono: `node scripts/android-assets.js`. El gráfico: Chrome headless sobre `docs/play/feature.html`
(`chrome --headless=new --allow-file-access-from-files --window-size=1024,500 --screenshot=… feature.html`).
Capturas: emulador con `adb shell wm size 1080x1920` (Play no admite más de 2:1) y `adb exec-out screencap -p`.

## Clasificación de contenido (cuestionario IARC)

- Categoría: Juego (no casino ni apuestas).
- Violencia, miedo, sexualidad, lenguaje soez, drogas, alcohol, tabaco: **No**.
- Apuestas con dinero real o apuestas simuladas: **No** (no hay dinero, fichas ni premios; el «riesgo»
  multiplica una puntuación ficticia).
- Interacción entre usuarios (chat, mensajes, contenido generado por usuarios): **No**. El ranking
  muestra nombres de usuario públicos de Lichess, sin comunicación entre jugadores.
- Comparte la ubicación del usuario: **No**. Compras digitales: **No**.
- Resultado esperado: PEGI 3 / ESRB Everyone (lo asigna IARC).

## Público objetivo y contenido

- Grupo de edad objetivo: **18 años o más** (la app está pensada para jugadores adultos de Lichess;
  no es para niños y así queda fuera de la política de Familias).
- ¿Atrae a niños sin querer?: No.
- Anuncios: **No contiene anuncios**.
- Compras en la app: No.
- Acceso a la app para la revisión: «Toda la funcionalidad principal se puede usar sin iniciar
  sesión (3 posiciones de prueba y el reto diario). El inicio de sesión es opcional y usa una cuenta
  gratuita de Lichess (OAuth).»
- Declaraciones de app gubernamental, financiera, de salud o de noticias: No.

## Seguridad de los datos

**¿Recoge o comparte alguno de los tipos de datos obligatorios?** Sí (recoge; no comparte).

| Tipo de dato (Play) | Qué es en Tempo | ¿Obligatorio? | Finalidad |
|---|---|---|---|
| Información personal › ID de usuario | `id` y nombre de usuario públicos de Lichess | Opcional (solo si inicias sesión) | Funcionalidad de la app, Gestión de la cuenta |
| Actividad en la app › Interacciones con la app | Rondas: posición, respuesta, resultado, hora, modo y cambio de Tempo ELO | Obligatorio | Funcionalidad de la app |
| ID de dispositivo u otros IDs | Identificador de sesión aleatorio guardado en la app | Obligatorio | Funcionalidad de la app |

- ¿Se comparte algún dato con terceros?: **No**. (Turso y Cloudflare actúan como proveedores de
  servicio de Tempo; Play no lo considera «compartir».)
- ¿Los datos se cifran en tránsito?: **Sí** (HTTPS).
- ¿Pueden los usuarios pedir que se eliminen sus datos?: **Sí**: desde Perfil › Borrar cuenta (se
  borran usuario, Tempo ELO, rondas y sesiones al instante).
- URL para solicitar la eliminación de la cuenta: https://chedex.app/tempo/app/privacidad (sección
  «Cerrar sesión y borrar tu cuenta»; fuera de la app, por el formulario de contacto de Chedex).
- No se recogen: correo, nombre real, ubicación, contactos, fotos, información financiera ni de salud.
  El token de Lichess se usa una vez y se revoca.
- Anuncios / analítica / SDK de terceros: ninguno.
