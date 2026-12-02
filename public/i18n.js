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
  doneText: 'Mañana hay cinco posiciones nuevas. Mientras, sigue en modo práctica.',
  doneTextAnon: 'Mañana hay cinco posiciones nuevas. Entra con Lichess para seguir jugando y entrar en el ranking.',
  keepPlaying: 'Seguir jugando',
  practiceTag: 'Práctica',
  nextPractice: 'Siguiente posición',
  logout: 'Cerrar sesión',
  deleteAccount: 'Borrar mi cuenta de Tempo',
  deleteConfirm: '¿Borrar tu cuenta de Tempo? Se eliminan tu ELO, tu historial y tu sitio en el ranking. No se puede deshacer. Tu cuenta de Lichess no se toca.',
  loggedOut: 'Sesión cerrada',
  deleted: 'Cuenta borrada',
  changeMode: 'Cambiar tiempo y riesgo',
  delta: (d) => `${signed(d)} Tempo ELO`,
  trainingNote: 'Sin tiempo: no cambia tu ELO',
  setupKicker: 'Partida · 5 posiciones',
  setupTitle: 'Tú decides el riesgo.',
  timeLabel: 'Tiempo por posición',
  timeFast: 'Rápido',
  timeFastHint: '10 s · ×1,25',
  timeNormal: 'Normal',
  timeNormalHint: '20 s',
  timeNone: 'Sin tiempo',
  timeNoneHint: 'No puntúa',
  timeNoneNote: 'Entrenamiento: sin reloj. NO cambia tu ELO ni cuenta en el ranking.',
  riskLabel: 'Riesgo por posición',
  riskLow: 'Bajo',
  riskLowHint: '×0,5',
  riskNormal: 'Normal',
  riskNormalHint: '×1',
  riskHigh: 'Alto',
  riskHighHint: '×2',
  riskNote: (loss, win) => `Un fallo te cuesta −${loss} ELO. Un acierto te da hasta +${win} ELO.`,
  stakeLabel: 'En juego por posición',
  start: 'Empezar',
  score: (hits, total) => `${hits} de ${total} aciertos`,
  ratingLabel: 'Tempo ELO',
  streakLabel: 'Racha',
  streak: (n) => (n === 1 ? '1 día' : `${n} días`),
  rankingTitle: 'Ranking',
  rankingEmpty: 'Todavía no hay nadie en el ranking.',
  rankingHint: 'Tempo ELO: sube quien acierta lo difícil. Aparece quien tiene cuenta de Lichess y 10 rondas.',
  rankingHintWeek: 'Tempo ELO ganado en los últimos 7 días. Mínimo 10 rondas esta semana.',
  rankGlobal: 'Global',
  rankWeek: 'Semana',
  you: 'Tú',
  meNeed: (n) => (n === 1 ? 'Te falta 1 ronda para entrar' : `Te faltan ${n} rondas para entrar`),
  meRounds: (n) => (n === 1 ? '1 ronda' : `${n} rondas`),
  profileTitle: 'Perfil',
  anonymous: 'Juegas sin cuenta',
  anonymousText: 'Tu progreso de hoy se guarda en este navegador. Entra con Lichess para no perderlo.',
  todayLabel: 'Hoy',
  homeKicker: 'Tempo ELO',
  weekGain: (n) => `${signed(n)} esta semana`,
  sinceStart: (n) => `${signed(n)} desde el inicio`,
  weekRow: (n) => `ESTA SEMANA ${signed(n)}`,
  streakRow: (n) => `RACHA ${t.streak(n).toUpperCase()}`,
  weekDays: ['L', 'M', 'X', 'J', 'V', 'S', 'D'],
  playSecs: (s) => `Jugar · ${s} s`,
  playNoTime: 'Jugar · sin tiempo',
  dailyChallenge: 'Reto diario',
  modeTime: { fast: 'RÁPIDO', normal: 'NORMAL' },
  modeRisk: (risk) => `RIESGO ${{ low: '×0,5', normal: '×1', high: '×2' }[risk]}`,
  modeNone: 'SIN TIEMPO · NO PUNTÚA',
  modeChange: 'Cambiar modo',
  weekTop: 'Ranking de la semana',
  goHome: 'Ir a Inicio',
  tabHome: 'Inicio',
  tabPlay: 'Jugar',
  tabRanking: 'Ranking',
  tabProfile: 'Perfil',
  loading: 'Cargando…',
  retry: 'Reintentar',
  errorNetwork: 'No se pudo conectar. Revisa la conexión.',
  errorGone: 'Esta posición ya no está disponible.',
  errorLimit: 'Has llegado al límite de rondas de práctica de hoy.',
  errorLogin: 'No se pudo entrar con Lichess. Inténtalo de nuevo.',
  loginCancelled: 'Has cancelado el acceso con Lichess.',
  loggedIn: (name) => `Has entrado como ${name}`,
};

export const signed = (n) => (n === 0 ? '±0' : `${n < 0 ? '−' : '+'}${Math.abs(n)}`);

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
