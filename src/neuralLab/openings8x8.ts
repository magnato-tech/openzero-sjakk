// Åpningsliste for 8×8: alle ULIKE stillinger etter n halvtrekk fra standardoppstillingen, i fast blandet rekkefølge.
// Samme oppbygging som openings6x6.ts, men bygget med chess.js. Brukes av Monrad-kjøreren på 8×8.
import { Chess } from 'chess.js';

export const OPENING_PLIES_8X8 = 4;
export const OPENING_SHUFFLE_SEED_8X8 = 20261119;

export interface Opening8x8 {
  /** Trekkene i åpningen (UCI), første trekk først. Spilles fra standardstillingen. */
  uci: string[];
}

interface Node8x8 {
  uci: string[];
  fen: string;
}

/** Posisjonens identitet: FEN uten halvtrekk- og trekktellere. */
function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cache: Map<number, Opening8x8[]> | null = null;

/**
 * Alle ulike stillinger etter `plies` halvtrekk (spilt ut alle lovlige trekk, deduplisert på posisjon).
 * Sekvenser som ender i matt eller patt tas ikke med. Listen blandes med fast frø.
 */
export function getOpenings8x8(plies: number = OPENING_PLIES_8X8): Opening8x8[] {
  if (!cache) cache = new Map();
  const hit = cache.get(plies);
  if (hit) return hit;

  let level: Node8x8[] = [{ uci: [], fen: new Chess().fen() }];
  for (let ply = 1; ply <= plies; ply++) {
    const isLast = ply === plies;
    const next: Node8x8[] = [];
    const seen = new Set<string>();
    for (const parent of level) {
      const c = new Chess(parent.fen);
      const moves = c.moves({ verbose: true });
      for (const mv of moves) {
        c.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
        const fen = c.fen();
        const key = positionKey(fen);
        const dup = seen.has(key);
        // Matt og patt kan først skje etter 4 halvtrekk (narrenes matt), så sjekken trengs bare i siste steg.
        const terminal = !dup && isLast && c.isGameOver();
        c.undo();
        if (dup || terminal) continue;
        seen.add(key);
        next.push({ uci: [...parent.uci, mv.from + mv.to + (mv.promotion ?? '')], fen });
      }
    }
    level = next;
  }

  const result: Opening8x8[] = level.map((n) => ({ uci: n.uci }));
  const rnd = mulberry32(OPENING_SHUFFLE_SEED_8X8 + result.length);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  cache.set(plies, result);
  return result;
}

/** Åpning nummer k (går rundt). Hvert par av partier (k, k+1) bruker samme åpning. */
export function openingForGame8x8(gameIndex: number, plies: number = OPENING_PLIES_8X8): Opening8x8 {
  const list = getOpenings8x8(plies);
  return list[Math.floor(gameIndex / 2) % list.length];
}

/**
 * Åpning nummer `index` uten å bygge hele listen (listen tar ca. 10 s og fryser nettleseren).
 * 4 tilfeldige lovlige halvtrekk fra standardstillingen, trukket med fast frø fra indeksen. Samme indeks gir alltid
 * samme åpning. Sekvenser som ender i matt eller patt trekkes på nytt.
 */
export function openingByIndex8x8(index: number, plies: number = OPENING_PLIES_8X8): Opening8x8 {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const rnd = mulberry32((OPENING_SHUFFLE_SEED_8X8 + Math.imul(index + 1, 0x9e3779b1) + attempt * 7919) >>> 0);
    const c = new Chess();
    const uci: string[] = [];
    for (let p = 0; p < plies; p++) {
      const moves = c.moves({ verbose: true });
      if (moves.length === 0) break;
      const mv = moves[Math.floor(rnd() * moves.length)];
      c.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
      uci.push(mv.from + mv.to + (mv.promotion ?? ''));
    }
    if (uci.length === plies && !c.isGameOver()) return { uci };
  }
  throw new Error('Fant ingen 8×8-åpning uten avslutning');
}
