import { describe, it, expect } from 'vitest';
import { dailyPositions, DAILY_COUNT } from '../src/core/daily.js';

const pool = Array.from({ length: 50 }, (_, i) => ({ id: `g${i}-10`, fen: 'x', cp: 0, band: '1200-1600', next: [] }));

describe('dailyPositions', () => {
  it('mismo día y franja, mismo resultado (aunque el pool llegue desordenado)', () => {
    const a = dailyPositions('2026-12-02', '1200-1600', pool).map(p => p.id);
    const b = dailyPositions('2026-12-02', '1200-1600', [...pool].reverse()).map(p => p.id);
    expect(a).toEqual(b);
  });
  it('otro día, otras posiciones', () => {
    const a = dailyPositions('2026-12-02', '1200-1600', pool).map(p => p.id);
    expect(dailyPositions('2026-12-03', '1200-1600', pool).map(p => p.id)).not.toEqual(a);
  });
  it('5 posiciones sin repetir', () => {
    const ids = dailyPositions('2026-12-02', '1200-1600', pool).map(p => p.id);
    expect(ids).toHaveLength(DAILY_COUNT);
    expect(new Set(ids).size).toBe(DAILY_COUNT);
  });
  it('pool pequeño: devuelve las que hay, sin romper', () => {
    expect(dailyPositions('2026-12-02', '1200-1600', pool.slice(0, 2))).toHaveLength(2);
  });
});
