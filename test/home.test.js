import { describe, it, expect } from 'vitest';
import { savedMode, modeLabel, playLabel, streakOf, weekStrip } from '../public/home.js';

// Miércoles 2 de diciembre de 2026 (UTC).
const NOW = new Date('2026-12-02T12:00:00Z');

describe('modo guardado', () => {
  it('valida lo guardado y usa Normal / Normal por defecto', () => {
    expect(savedMode(null)).toEqual({ time: 'normal', risk: 'normal' });
    expect(savedMode({ time: 'fast', risk: 'x' })).toEqual({ time: 'fast', risk: 'normal' });
  });
  it('etiqueta del chip y del botón Jugar', () => {
    expect(modeLabel(null)).toBe('NORMAL · 20 s · RIESGO ×1');
    expect(modeLabel({ time: 'fast', risk: 'high' })).toBe('RÁPIDO · 10 s · RIESGO ×2');
    expect(modeLabel({ time: 'none', risk: 'low' })).toBe('SIN TIEMPO · NO PUNTÚA');
    expect(playLabel({ time: 'fast', risk: 'low' })).toBe('Jugar · 10 s');
    expect(playLabel({ time: 'none', risk: 'low' })).toBe('Jugar · sin tiempo');
  });
});

describe('racha', () => {
  it('cuenta hasta hoy o hasta ayer si hoy aún no se ha jugado', () => {
    expect(streakOf(['2026-11-30', '2026-12-01', '2026-12-02'], NOW)).toBe(3);
    expect(streakOf(['2026-11-30', '2026-12-01'], NOW)).toBe(2);
    expect(streakOf(['2026-11-29'], NOW)).toBe(0);
    expect(streakOf(null, NOW)).toBe(0);
  });
});

describe('tira de la semana', () => {
  it('va de lunes a domingo y marca los días jugados y hoy', () => {
    const w = weekStrip(['2026-11-29', '2026-11-30', '2026-12-02'], NOW);
    expect(w.map((d) => d.label).join('')).toBe('LMXJVSD');
    expect(w.map((d) => d.played)).toEqual([true, false, true, false, false, false, false]);
    expect(w.findIndex((d) => d.today)).toBe(2);
  });
  it('el domingo pertenece a la semana que empezó el lunes anterior', () => {
    const w = weekStrip(['2026-11-30'], new Date('2026-12-06T23:00:00Z'));
    expect(w[0].played).toBe(true);
    expect(w[6].today).toBe(true);
  });
});
