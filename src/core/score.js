export const EQUAL_CP = 75;
export const NEAR_CP = 50; // margen alrededor del umbral para contar como "casi"
export const START_RATING = 1000;
export const MIN_RATING = 100;
const SCORE = { hit: 1, near: 0.5, miss: 0 };
const BAND_BASE = { '<1200': 1000, '1200-1600': 1400, '1600-2000': 1800, '>2000': 2200 };

export function classify(cp) {
  if (Math.abs(cp) <= EQUAL_CP) return 'equal';
  return cp > 0 ? 'white' : 'black';
}

// 'hit' | 'near' | 'miss'
export function grade(call, cp) {
  const truth = classify(cp);
  if (call === truth) return 'hit';
  const side = cp > 0 ? 'white' : 'black';
  const near = truth === 'equal'
    ? call === side && Math.abs(cp) >= EQUAL_CP - NEAR_CP
    : call === 'equal' && Math.abs(cp) <= EQUAL_CP + NEAR_CP;
  return near ? 'near' : 'miss';
}

// Dificultad Elo de una posición: base de su franja; ventaja clara = más fácil, cerca del umbral de Igualada = más difícil.
export function difficulty(band, cp) {
  const a = Math.abs(cp);
  const adj = a >= 400 ? -150 : Math.abs(a - EQUAL_CP) <= 100 ? 100 : 0;
  return (BAND_BASE[band] ?? BAND_BASE['1200-1600']) + adj;
}

// Modo de la tanda, elegido en la pantalla «Partida». Sin tiempo = entrenamiento: sin reloj y el ELO no cambia.
export const TIME_MODES = { fast: { seconds: 10, mult: 1.25 }, normal: { seconds: 20, mult: 1 }, none: { seconds: null, mult: 0 } };
export const RISK_MODES = { low: 0.5, normal: 1, high: 2 };
export const modeMultiplier = (time, risk) => TIME_MODES[time].mult * RISK_MODES[risk];

export const kFactor = (played) => (played < 30 ? 32 : 16);

// Una ronda de Tempo ELO. played = rondas respondidas antes de esta (K=32 las 30 primeras, luego 16);
// mult = multiplicador del modo (se aplica a ganancias y pérdidas).
export function eloStep(rating, diff, result, played, mult = 1) {
  const expected = 1 / (1 + 10 ** ((diff - rating) / 400));
  const next = Math.max(MIN_RATING, rating + Math.round(kFactor(played) * (SCORE[result] - expected) * mult));
  return { delta: next - rating + 0, rating: next }; // + 0 evita -0
}
