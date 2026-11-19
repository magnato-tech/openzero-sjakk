// Åpningsliste for 5×5 (plan 036): alle ULIKE stillinger etter n halvtrekk fra standardoppstillingen, i fast rekkefølge.
// Brukes av Duell (valget «Varierte åpninger») slik at alle åpninger får samme vekt, uten trekning.
// Etter 4 halvtrekk er det 3 232 ulike stillinger (4 775 trekkfølger; transposisjoner slås sammen).
import {
  State5x5,
  createInitial5x5State,
  generateLegalMoves,
  applyMove5x5,
  formatMove5x5,
} from './fiveByFiveEngine';

export const OPENING_PLIES = 4;

export interface Opening5x5 {
  /** Stillingen etter åpningen (hvit trekker), med historikk slik at gjentakelsesreglene virker. */
  state: State5x5;
  /** Trekkene i åpningen (UCI), første trekk først. */
  uci: string[];
  /** Hvem som trakk hvert halvtrekk: 1 = hvit, −1 = svart. */
  movers: (1 | -1)[];
  /** Siste halvtrekk i åpningen, for visning. */
  lastFrom: number;
  lastTo: number;
  /** Brettet etter åpningen (25 felt). */
  board: number[];
  /** Brettet etter hvert halvtrekk i åpningen (til variasjonsmåling og visning). */
  plyBoards: number[][];
}

function positionKey(s: State5x5): string {
  return Array.from(s.board).join(',') + '|' + s.turn;
}

let cache: Map<number, Opening5x5[]> | null = null;

/** Fast blanding (19.11.2026): bredde-først-rekkefølgen grupperer åpningene etter første trekk (de første 400 partiene startet alle med 1. Na3),
 *  så delmengder av listen ga skjeve anslag. En fast permutasjon gjør at hver forstavelse av listen er et representativt utvalg,
 *  mens en full runde fortsatt gir alle åpninger samme vekt. */
export const OPENING_SHUFFLE_SEED = 20261119;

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

function shuffleInPlace<T>(arr: T[], seed: number): T[] {
  const rnd = mulberry32(seed + arr.length);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Alle ulike stillinger etter `plies` halvtrekk. Rekkefølgen er fast og blandet med et fast frø (først bredde først,
 * første sekvens som når en stilling beholdes, så en deterministisk permutasjon). Stillinger som allerede er avgjort tas ikke med.
 */
export function getOpenings5x5(plies: number = OPENING_PLIES): Opening5x5[] {
  if (!cache) cache = new Map();
  const hit = cache.get(plies);
  if (hit) return hit;

  let level: Opening5x5[] = [
    { state: createInitial5x5State(), uci: [], movers: [], lastFrom: -1, lastTo: -1, board: [], plyBoards: [] },
  ];
  for (let ply = 1; ply <= plies; ply++) {
    const next: Opening5x5[] = [];
    const seen = new Set<string>();
    for (const parent of level) {
      const mover = parent.state.turn as 1 | -1;
      for (const move of generateLegalMoves(parent.state, false)) {
        const child = applyMove5x5(parent.state, move);
        const key = positionKey(child);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({
          state: child,
          uci: [...parent.uci, formatMove5x5(move)],
          movers: [...parent.movers, mover],
          lastFrom: move.from,
          lastTo: move.to,
          board: Array.from(child.board),
          plyBoards: [...parent.plyBoards, Array.from(child.board)],
        });
      }
    }
    level = next;
  }
  const result = shuffleInPlace(level.filter((o) => !o.state.isTerminal), OPENING_SHUFFLE_SEED);
  cache.set(plies, result);
  return result;
}

/** Åpning nummer k (går rundt når listen er brukt opp). Hvert par av partier (k, k+1) bruker samme åpning. */
export function openingForGame(gameIndex: number, plies: number = OPENING_PLIES): Opening5x5 {
  const list = getOpenings5x5(plies);
  return list[Math.floor(gameIndex / 2) % list.length];
}
