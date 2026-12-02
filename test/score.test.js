import { describe, it, expect } from 'vitest';
import { classify, grade, difficulty, eloStep, modeMultiplier, TIME_MODES, MIN_RATING } from '../src/core/score.js';

describe('score', () => {
  it('classify', () => {
    expect(classify(80)).toBe('white');
    expect(classify(-80)).toBe('black');
    expect(classify(75)).toBe('equal');
    expect(classify(10000)).toBe('white');
  });

  it('grade: acierto, casi y fallo', () => {
    expect(grade('white', 200)).toBe('hit');
    expect(grade('equal', 30)).toBe('hit');
    expect(grade('equal', 110)).toBe('near'); // casi igualada
    expect(grade('white', 40)).toBe('near'); // ventaja pequeña a favor de la llamada
    expect(grade('black', 40)).toBe('miss');
    expect(grade('black', 200)).toBe('miss');
    expect(grade('equal', 300)).toBe('miss');
  });

  it('mate (±10000 cp) no rompe el cálculo', () => {
    expect(grade('white', 10000)).toBe('hit');
    expect(grade('white', -10000)).toBe('miss');
    expect(grade('equal', 10000)).toBe('miss');
  });
});

describe('Tempo ELO', () => {
  it('dificultad: base de franja, ventaja clara más fácil, cerca del umbral más difícil', () => {
    expect(difficulty('<1200', 300)).toBe(1000);
    expect(difficulty('>2000', -250)).toBe(2200);
    expect(difficulty('1600-2000', 400)).toBe(1650);
    expect(difficulty('1600-2000', -10000)).toBe(1650);
    expect(difficulty('1200-1600', 175)).toBe(1500);
    expect(difficulty('1200-1600', 0)).toBe(1500);
    expect(difficulty('1200-1600', 176)).toBe(1400);
    expect(difficulty('desconocida', 300)).toBe(1400);
  });

  it('contra dificultad igual al rating: acierto +K/2, casi 0, fallo −K/2', () => {
    expect(eloStep(1400, 1400, 'hit', 0)).toEqual({ delta: 16, rating: 1416 });
    expect(eloStep(1400, 1400, 'near', 0)).toEqual({ delta: 0, rating: 1400 });
    expect(eloStep(1400, 1400, 'miss', 0)).toEqual({ delta: -16, rating: 1384 });
    expect(eloStep(1400, 1400, 'hit', 30).delta).toBe(8); // K=16 desde la ronda 31
  });

  it('acertar nunca resta, fallar nunca suma, casi queda entre ambos; sin overflow ni bajar de 100', () => {
    for (const rating of [MIN_RATING, 600, 1000, 1800, 3000]) {
      for (const cp of [0, 120, 300, 400, 10000, -10000]) {
        for (const band of ['<1200', '1200-1600', '1600-2000', '>2000']) {
          for (const played of [0, 29, 30, 500]) {
            const diff = difficulty(band, cp);
            const [h, n, m] = ['hit', 'near', 'miss'].map((r) => eloStep(rating, diff, r, played));
            expect(h.delta).toBeGreaterThanOrEqual(0);
            expect(m.delta).toBeLessThanOrEqual(0);
            expect(n.delta).toBeLessThanOrEqual(h.delta);
            expect(n.delta).toBeGreaterThanOrEqual(m.delta);
            for (const s of [h, n, m]) {
              expect(Number.isInteger(s.rating)).toBe(true);
              expect(s.rating).toBeGreaterThanOrEqual(MIN_RATING);
              expect(s.rating - rating).toBe(s.delta);
            }
          }
        }
      }
    }
  });

  it('multiplicadores de modo: rápido ×1,25, sin tiempo ×0; riesgo ×0,5 / ×1 / ×2 en ganancias y pérdidas', () => {
    expect(modeMultiplier('normal', 'normal')).toBe(1);
    expect(modeMultiplier('fast', 'high')).toBe(2.5);
    expect(modeMultiplier('normal', 'low')).toBe(0.5);
    expect(modeMultiplier('none', 'high')).toBe(0);
    expect(TIME_MODES.fast.seconds).toBe(10);
    expect(TIME_MODES.none.seconds).toBeNull();
    expect(eloStep(1400, 1400, 'hit', 0, 2).delta).toBe(32);
    expect(eloStep(1400, 1400, 'miss', 0, 2).delta).toBe(-32);
    expect(eloStep(1400, 1400, 'miss', 0, 0.5).delta).toBe(-8);
    expect(eloStep(1400, 1400, 'hit', 0, 1.25).delta).toBe(20);
    for (const r of ['hit', 'near', 'miss']) expect(eloStep(1400, 1000, r, 0, 0)).toEqual({ delta: 0, rating: 1400 });
  });

  it('acertar lo difícil sube más que acertar lo fácil; en el mínimo, fallar no resta', () => {
    expect(eloStep(1000, 2200, 'hit', 0).delta).toBeGreaterThan(eloStep(1000, 1000, 'hit', 0).delta);
    expect(eloStep(MIN_RATING, 2350, 'miss', 0)).toEqual({ delta: 0, rating: MIN_RATING });
  });
});
