import { describe, it, expect } from 'vitest';
import { classify, roundDelta, applyRound, calibration } from '../src/core/score.js';

describe('score', () => {
  it('classify', () => {
    expect(classify(80)).toBe('white');
    expect(classify(-80)).toBe('black');
    expect(classify(75)).toBe('equal');
    expect(classify(10000)).toBe('white');
  });

  it('roundDelta: fallar con confianza alta duele más', () => {
    expect(roundDelta('white', 3, 200)).toBeGreaterThan(0);
    expect(roundDelta('black', 3, 200)).toBeLessThan(roundDelta('black', 1, 200));
    expect(roundDelta('black', 1, 200)).toBeLessThan(0);
  });

  it('mate (±10000 cp) no rompe el cálculo', () => {
    expect(roundDelta('white', 2, 10000)).toBe(2);
    expect(roundDelta('white', 2, -10000)).toBe(-4);
    expect(applyRound(1500, roundDelta('black', 3, -10000))).toBe(1503);
  });

  it('calibration', () => {
    expect(calibration([])).toBe(0.5);
    // aciertos: 3+1 = 4 de un peso total 3+1+2 = 6
    expect(calibration([
      { confidence: 3, correct: true },
      { confidence: 1, correct: true },
      { confidence: 2, correct: false },
    ])).toBeCloseTo(4 / 6);
  });
});
