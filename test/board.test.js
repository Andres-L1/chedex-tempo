// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderFen } from '../public/board.js';
import { evalPhrase, formatLine } from '../public/i18n.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('renderFen', () => {
  it('produce 64 casillas y las 32 piezas de la posición inicial', () => {
    const b = renderFen(START);
    expect(b.querySelectorAll('.sq')).toHaveLength(64);
    expect(b.querySelectorAll('[data-piece]')).toHaveLength(32);
    expect(b.querySelector('[data-sq="e1"] [data-piece]').dataset.piece).toBe('wK');
    expect(b.querySelector('[data-sq="d8"] [data-piece]').dataset.piece).toBe('bQ');
    expect(b.querySelector('[data-sq="a1"]').classList.contains('dark')).toBe(true);
    expect(b.querySelector('[data-sq="e4"] [data-piece]')).toBeNull();
    expect(b.querySelector('[data-sq="e1"] [data-piece]').getAttribute('src')).toBe('assets/pieces/contorno/wK.svg');
  });

  it('pone coordenadas solo en la columna a y la fila 1', () => {
    const b = renderFen(START);
    expect([...b.querySelectorAll('.coord.rank')].map((c) => c.closest('.sq').dataset.sq + c.textContent))
      .toEqual(['a88', 'a77', 'a66', 'a55', 'a44', 'a33', 'a22', 'a11']);
    expect([...b.querySelectorAll('.coord.file')].map((c) => c.textContent).join('')).toBe('abcdefgh');
  });

  it('coloca piezas sueltas y rechaza FEN mal formado', () => {
    const b = renderFen('8/8/8/4k3/8/8/8/4K2R b - - 0 40');
    expect([...b.querySelectorAll('[data-piece]')].map((p) => p.closest('.sq').dataset.sq + p.dataset.piece))
      .toEqual(['e5bK', 'e1wK', 'h1wR']);
    expect(() => renderFen('8/8/8')).toThrow();
    expect(() => renderFen('9/8/8/8/8/8/8/8 w - - 0 1')).toThrow();
  });
});

describe('textos de evaluación', () => {
  it('frase según cp, mate e igualada', () => {
    expect(evalPhrase(180)).toBe('Las blancas tenían +1,8');
    expect(evalPhrase(-230)).toBe('Las negras tenían −2,3');
    expect(evalPhrase(-10000)).toBe('Las negras tenían mate');
    expect(evalPhrase(40)).toBe('Estaba igualada (+0,4)');
  });
  it('numera las jugadas desde el FEN', () => {
    expect(formatLine('8/8/8/8/8/8/8/8 w - - 0 14', ['Nxg5', 'h4', 'Bxh4'])).toBe('14. Nxg5 h4 15. Bxh4');
    expect(formatLine('8/8/8/8/8/8/8/8 b - - 0 7', ['Kd7', 'Qe2', 'Nf6'])).toBe('7… Kd7 8. Qe2 Nf6');
  });
});
