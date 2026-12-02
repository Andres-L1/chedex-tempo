export const DAILY_COUNT = 5;

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

// Misma fecha + franja => mismas posiciones; el pool se ordena por id para no depender del orden de entrada.
export function dailyPositions(dateISO, band, pool) {
  const rand = mulberry32(hash(`${dateISO}|${band}`));
  const items = [...pool].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, DAILY_COUNT);
}
