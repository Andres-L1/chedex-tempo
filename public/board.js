// Tablero 2D «Noche». Piezas: set «contorno» de Chedex (assets/pieces/contorno, GPL-3.0-or-later, ver assets/LICENSE-chedex.txt).
const PIECES = 'kqrbnp';
const FILES = 'abcdefgh';

function coord(doc, kind, text) {
  const c = doc.createElement('span');
  c.className = `coord ${kind}`;
  c.setAttribute('aria-hidden', 'true');
  c.textContent = text;
  return c;
}

function square(doc, row, file) {
  const sq = doc.createElement('div');
  sq.className = `sq ${(row + file) % 2 ? 'dark' : 'light'}`;
  sq.dataset.sq = FILES[file] + (8 - row);
  // Coordenadas dentro de las casillas del borde (columna a y fila 1), como en Chedex
  if (file === 0) sq.append(coord(doc, 'rank', 8 - row));
  if (row === 7) sq.append(coord(doc, 'file', FILES[file]));
  return sq;
}

function piece(doc, ch) {
  const code = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase();
  const img = doc.createElement('img');
  img.className = 'piece';
  img.src = `assets/pieces/contorno/${code}.svg`;
  img.alt = '';
  img.draggable = false;
  img.dataset.piece = code;
  return img;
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
      } else if (PIECES.includes(ch.toLowerCase()) && f < 8) {
        const sq = square(doc, r, f++);
        sq.append(piece(doc, ch));
        board.append(sq);
      } else throw new Error('FEN inválido');
    }
    if (f !== 8) throw new Error('FEN inválido');
  });
  return board;
}
