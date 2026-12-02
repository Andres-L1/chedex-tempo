// Todos los textos de la app. Para añadir inglés: otro objeto con las mismas claves.
const num = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const EQUAL_CP = 75; // mismo umbral que classify() en src/core/score.js
const MATE_CP = 10000;

export const t = {
  brand: 'Tempo',
  question: '¿Quién está mejor?',
  white: 'Blancas',
  equal: 'Igualada',
  black: 'Negras',
  turnWhite: 'Juegan blancas',
  turnBlack: 'Juegan negras',
  boardLabel: 'Posición a evaluar',
  secondsLeft: 'Segundos restantes',
  hit: '¡Acierto!',
  near: 'Casi',
  miss: 'Fallo',
  timeout: 'Tiempo agotado',
  yourCall: (call) => `Dijiste: ${t[call]}`,
  noCall: 'No respondiste',
  realLine: 'Lo que se jugó',
  next: (n, total) => `Siguiente · ${n} de ${total}`,
  summary: 'Ver resumen',
  progress: (n, total) => `${n} de ${total}`,
  trialTag: 'Prueba',
  gateTitle: 'Buen comienzo',
  gateText: 'Entra con Lichess para guardar tu racha, entrar en el ranking y jugar el resto del reto de hoy.',
  login: 'Entrar con Lichess',
  skip: 'Seguir sin guardar',
  doneTitle: 'Reto de hoy completado',
  doneText: 'Mañana hay cinco posiciones nuevas.',
  score: (hits, total) => `${hits} de ${total} aciertos`,
  ratingLabel: 'Puntuación',
  streakLabel: 'Racha',
  streak: (n) => (n === 1 ? '1 día' : `${n} días`),
  rankingTitle: 'Ranking',
  rankingEmpty: 'Todavía no hay nadie en el ranking.',
  rankingHint: 'Solo aparecen jugadores con cuenta de Lichess.',
  profileTitle: 'Perfil',
  anonymous: 'Juegas sin cuenta',
  anonymousText: 'Tu progreso de hoy se guarda en este navegador. Entra con Lichess para no perderlo.',
  todayLabel: 'Hoy',
  tabPlay: 'Jugar',
  tabRanking: 'Ranking',
  tabProfile: 'Perfil',
  loading: 'Cargando…',
  retry: 'Reintentar',
  errorNetwork: 'No se pudo conectar. Revisa la conexión.',
  errorGone: 'Esta posición ya no está disponible.',
  errorLogin: 'No se pudo entrar con Lichess. Inténtalo de nuevo.',
  loginCancelled: 'Has cancelado el acceso con Lichess.',
  loggedIn: (name) => `Has entrado como ${name}`,
};

// cp desde el punto de vista de las blancas; mate = ±10000.
export function evalPhrase(cp) {
  const signed = `${cp >= 0 ? '+' : '−'}${num.format(Math.abs(cp) / 100)}`;
  if (Math.abs(cp) >= MATE_CP) return `Las ${cp > 0 ? 'blancas' : 'negras'} tenían mate`;
  if (Math.abs(cp) <= EQUAL_CP) return `Estaba igualada (${signed})`;
  return `Las ${cp > 0 ? 'blancas' : 'negras'} tenían ${signed}`;
}

// "14. Nxg5 h4 15. Bxh4" a partir del turno y número de jugada del FEN.
export function formatLine(fen, moves) {
  const [, turn = 'w', , , , full = '1'] = String(fen).split(' ');
  let n = Number(full) || 1;
  let white = turn === 'w';
  const out = [];
  moves.forEach((m, i) => {
    if (white) out.push(`${n}. ${m}`);
    else { out.push(i === 0 ? `${n}… ${m}` : m); n++; }
    white = !white;
  });
  return out.join(' ');
}
