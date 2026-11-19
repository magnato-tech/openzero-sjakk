// Åpningsliste for 6×6 (plan 036/037): alle ULIKE stillinger etter n halvtrekk fra standardoppstillingen, i fast blandet rekkefølge.
// Samme oppbygging som openings5x5.ts. Brukes av målinger og treningsforsøk i skript.
import {
  State6x6,
  createInitial6x6State,
  generateLegalMoves6x6,
  applyMove6x6,
} from './multiBoardTransferEngine';

export const OPENING_PLIES_6X6 = 4;
export const OPENING_SHUFFLE_SEED_6X6 = 20261119;

export interface Opening6x6 {
  state: State6x6;
  uci: string[];
  movers: (1 | -1)[];
  board: number[];
  plyBoards: number[][];
}

function positionKey(s: State6x6): string {
  return Array.from(s.board).join(',') + '|' + s.turn;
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

let cache: Map<number, Opening6x6[]> | null = null;

export function getOpenings6x6(plies: number = OPENING_PLIES_6X6): Opening6x6[] {
  if (!cache) cache = new Map();
  const hit = cache.get(plies);
  if (hit) return hit;
  let level: Opening6x6[] = [{ state: createInitial6x6State(), uci: [], movers: [], board: [], plyBoards: [] }];
  for (let ply = 1; ply <= plies; ply++) {
    const next: Opening6x6[] = [];
    const seen = new Set<string>();
    for (const parent of level) {
      const mover = parent.state.turn as 1 | -1;
      for (const move of generateLegalMoves6x6(parent.state)) {
        const child = applyMove6x6(parent.state, move);
        const key = positionKey(child);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({
          state: child,
          uci: [...parent.uci, move.uci],
          movers: [...parent.movers, mover],
          board: Array.from(child.board),
          plyBoards: [...parent.plyBoards, Array.from(child.board)],
        });
      }
    }
    level = next;
  }
  const result = level.filter((o) => !o.state.isTerminal);
  const rnd = mulberry32(OPENING_SHUFFLE_SEED_6X6 + result.length);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  cache.set(plies, result);
  return result;
}

/** Åpning nummer k (går rundt). Hvert par av partier (k, k+1) bruker samme åpning. */
export function openingForGame6x6(gameIndex: number, plies: number = OPENING_PLIES_6X6): Opening6x6 {
  const list = getOpenings6x6(plies);
  return list[Math.floor(gameIndex / 2) % list.length];
}
