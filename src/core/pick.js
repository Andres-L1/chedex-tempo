import { Chess } from 'chess.js';

const MATE_CP = 10000;
const MIN_JUMP = 150;
const MIN_PLY = 10;

export function bandOf(rating) {
  if (rating < 1200) return '<1200';
  if (rating < 1600) return '1200-1600';
  if (rating < 2000) return '1600-2000';
  return '>2000';
}

// "%eval 0.35" -> 35 cp; "%eval #-3" -> -10000 (mate is clamped so it never breaks the maths)
function parseEval(comment) {
  const m = /\[%eval\s+(#?)(-?[\d.]+)\]/.exec(comment);
  if (!m) return null;
  if (m[1]) return Number(m[2]) < 0 ? -MATE_CP : MATE_CP;
  return Math.max(-MATE_CP, Math.min(MATE_CP, Math.round(Number(m[2]) * 100)));
}

// Returns [{san, cp}] per ply; cp = eval of the position after that ply (null if absent).
function parseMoves(movetext) {
  const plies = [];
  const re = /\{([^}]*)\}|(\d+\.+)|(\$\d+)|(1-0|0-1|1\/2-1\/2|\*)|([^\s{}()]+)/g;
  let m;
  while ((m = re.exec(movetext))) {
    if (m[1] !== undefined) {
      if (plies.length) plies[plies.length - 1].cp = parseEval(m[1]);
    } else if (m[5]) {
      plies.push({ san: m[5].replace(/[?!]+$/, ''), cp: null });
    }
  }
  return plies;
}

function extractGame(text, index) {
  if (!text.includes('%eval')) return [];
  const header = (k) => new RegExp(`^\\[${k} "([^"]*)"\\]`, 'm').exec(text)?.[1];
  const white = Number(header('WhiteElo'));
  const black = Number(header('BlackElo'));
  if (!white || !black) return []; // "?" or missing rating: no band
  const band = bandOf((white + black) / 2);
  const gameId = header('Site')?.split('/').pop() || `g${index}`;
  const movetext = text.replace(/^\[.*\]\s*$/gm, '');
  const plies = parseMoves(movetext);

  const chess = new Chess();
  const fens = [chess.fen()]; // fens[k] = position after ply k
  for (const p of plies) {
    try {
      chess.move(p.san);
    } catch {
      return []; // corrupt movetext: skip whole game
    }
    fens.push(chess.fen());
  }

  const out = [];
  // jump at ply i (1-based): plies[i-1].cp vs plies[i-2].cp; show position after ply i-1
  for (let i = MIN_PLY + 1; i + 2 <= plies.length; i++) {
    const before = plies[i - 2].cp;
    const after = plies[i - 1].cp;
    if (before === null || after === null || Math.abs(after - before) < MIN_JUMP) continue;
    out.push({
      id: `${gameId}-${i - 1}`,
      fen: fens[i - 1],
      cp: before,
      band,
      next: plies.slice(i - 1, i + 2).map((p) => p.san),
    });
  }
  return out;
}

export function extractPositions(pgn) {
  return pgn
    .split(/\r?\n(?=\[Event )/)
    .flatMap((game, i) => extractGame(game, i));
}
