import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { Chess } from 'chess.js';
import { extractPositions, bandOf } from '../src/core/pick.js';

const pgn = readFileSync(new URL('./fixtures/sample.pgn', import.meta.url), 'utf8');
const positions = extractPositions(pgn);

const fenAfter = (sans) => {
  const c = new Chess();
  sans.forEach((s) => c.move(s));
  return c.fen();
};
const opening = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6', 'O-O', 'O-O'];

describe('extractPositions', () => {
  it('ignora la partida sin %eval y los saltos antes del ply 10', () => {
    expect(positions.map((p) => p.id)).toEqual(['tempo001-11', 'tempo001-12', 'tempo001-19']);
  });

  it('#3 cuenta como 10000 cp y la FEN es la posición antes del salto', () => {
    const p = positions.find((x) => x.id === 'tempo001-12');
    expect(p.cp).toBe(10000);
    expect(p.fen).toBe(fenAfter(opening));
    expect(p.next).toEqual(['Re1', 'a6', 'Bb3']);
  });

  it('cada posición trae 3 jugadas reales y franja por rating medio', () => {
    for (const p of positions) {
      expect(p.next).toHaveLength(3);
      expect(p.band).toBe('1600-2000');
    }
    expect(positions.find((x) => x.id === 'tempo001-19').cp).toBe(20);
  });
});

describe('bandOf', () => {
  it('límites de franja', () => {
    expect(bandOf(1199)).toBe('<1200');
    expect(bandOf(1200)).toBe('1200-1600');
    expect(bandOf(1999)).toBe('1600-2000');
    expect(bandOf(2000)).toBe('>2000');
  });
});
