import { describe, it, expect } from 'vitest';
import { classify, grade, applyRound } from '../src/core/score.js';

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

  it('applyRound suma, y nunca baja de 0', () => {
    expect(applyRound(1000, 'hit')).toBe(1010);
    expect(applyRound(1000, 'near')).toBe(1003);
    expect(applyRound(1000, 'miss')).toBe(995);
    expect(applyRound(2, 'miss')).toBe(0);
  });
});
