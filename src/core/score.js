export const EQUAL_CP = 75;

export function classify(cp) {
  if (Math.abs(cp) <= EQUAL_CP) return 'equal';
  return cp > 0 ? 'white' : 'black';
}

export function roundDelta(call, confidence, cp) {
  return call === classify(cp) ? confidence : -(confidence ** 2);
}

export function applyRound(rating, delta) {
  return rating + delta;
}

// Acierto medio ponderado por confianza; sin historial = 0.5 (neutral).
export function calibration(history) {
  const total = history.reduce((s, r) => s + r.confidence, 0);
  if (!total) return 0.5;
  return history.reduce((s, r) => s + (r.correct ? r.confidence : 0), 0) / total;
}
