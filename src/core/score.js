export const EQUAL_CP = 75;
export const NEAR_CP = 50; // margen alrededor del umbral para contar como "casi"
export const START_RATING = 1000;
const DELTA = { hit: 10, near: 3, miss: -5 };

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

export function applyRound(rating, result) {
  return Math.max(0, rating + DELTA[result]);
}
