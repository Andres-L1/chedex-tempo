// Tablero 2D. Piezas: sprite assets/pieces.svg (formas de la web de Chedex, MIT, ver assets/LICENSE-chedex.txt).
const KINDS = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const SVG_NS = 'http://www.w3.org/2000/svg';
const FILES = 'abcdefgh';

function square(doc, row, file) {
  const sq = doc.createElement('div');
  sq.className = `sq ${(row + file) % 2 ? 'dark' : 'light'}`;
  sq.dataset.sq = FILES[file] + (8 - row);
  return sq;
}

function piece(doc, ch) {
  const white = ch === ch.toUpperCase();
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `piece ${white ? 'w' : 'b'}`);
  svg.setAttribute('viewBox', '0 0 64 70');
  svg.setAttribute('aria-hidden', 'true');
  svg.dataset.piece = (white ? 'w' : 'b') + ch.toUpperCase();
  const use = doc.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `assets/pieces.svg#${KINDS[ch.toLowerCase()]}`);
  svg.append(use);
  return svg;
}

// Devuelve un div.board con 64 casillas (a8 primero, blancas abajo). Lanza si el FEN no es válido.
export function renderFen(fen, doc = document) {
  const rows = String(fen).split(' ')[0].split('/');
  if (rows.length !== 8) throw new Error('FEN inválido');
  const board = doc.createElement('div');
  board.className = 'board';
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) {
        for (let i = 0; i < Number(ch); i++) board.append(square(doc, r, f++));
      } else if (KINDS[ch.toLowerCase()] && f < 8) {
        const sq = square(doc, r, f++);
        sq.append(piece(doc, ch));
        board.append(sq);
      } else throw new Error('FEN inválido');
    }
    if (f !== 8) throw new Error('FEN inválido');
  });
  return board;
}
