/**
 * Ply-søk for 5×5-bottene: negamax med alfa-beta og iterativ fordypning (1..ply).
 *
 * Verdier er fra perspektivet til den som er i trekk i stillingen (negamax-konvensjon):
 * - Terminal stilling: 1 hvis den i trekk er matt (vinneren er motstanderen av den i trekk, så
 *   dette skjer ikke i praksis), 0 ved remis, -1 hvis den i trekk er satt matt.
 * - Dybde 0 (ikke terminal): nettets verdi, net.forward(kode(s)).
 * - Ellers: maks over lovlige trekk av −V(etterpå, d−1).
 *
 * Ved roten brukes samme verdier som D0 og D1: ply 1 gir nøyaktig D0-scoren, og ply 2 gir nøyaktig
 * D1-scoren. Seier som oppstår på dybde 3 eller mer fra roten får et lite tillegg 1e-4 × gjenstående
 * dybde, så en raskere matt foretrekkes litt. Seier på dybde 1 og 2 har ikke tillegg.
 *
 * Mattforsvar: finnes det et lovlig trekk som gir umiddelbar matt, velges et slikt tilfeldig (via rng)
 * uten tie-break-støy. Ellers velges blant like gode rotvalg med samme støy og uniform tie-break som D0/D1.
 *
 * Tidsgrense: avbrytes en dybde (etter at dybde 1 er ferdig) når klokken er over `timeLimitMs`,
 * brukes beste trekk fra siste fullførte dybde og `timedOut` settes.
 */

import {
  State5x5,
  Move5x5,
  generateLegalMoves,
  applyMove5x5,
} from './fiveByFiveEngine';
import { encodeStateForNet } from './featureSets5x5';
import { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';

export interface PlySelection {
  move: Move5x5;
  nextState: State5x5;
  score: number;
  allEvaluations: { uci: string; score: number; isTerminal: boolean }[];
  depthReached: number;
  timedOut: boolean;
  nodes: number;
}

/** Tillegg for seier på dybde ≥ 3 fra roten: 1e-4 × gjenstående dybde. */
const MATE_BONUS_PER_DEPTH = 1e-4;
/** Seier etter dette antall halvtrekk fra roten (0-basert: ply 2 = tredje halvtrekk) får tillegg. */
const MATE_BONUS_FROM_PLY = 2;

interface SearchCtx {
  net: MlpValueNetwork;
  tempInput: Float32Array;
  hasDeadline: boolean;
  deadline: number;
  /** Avbryting er bare lov etter at dybde 1 er fullført. */
  canAbort: boolean;
  aborted: boolean;
  nodes: number;
}

/** Verdi for den som er i trekk i en terminal stilling. */
function terminalValue(s: State5x5): number {
  if (s.terminalWinner === 0 || s.terminalWinner === null) return 0;
  return s.terminalWinner === s.turn ? 1 : -1;
}

/** Sorteringsrang: slag først, så forvandlinger, så resten. */
function moveRank(m: Move5x5): number {
  if (m.captured !== 0) return 0;
  if (m.promotion !== 0) return 1;
  return 2;
}

/**
 * Negamax med alfa-beta. Returnerer verdien for s.turn. `ply` er antall halvtrekk fra roten til s.
 */
function negamax(
  ctx: SearchCtx,
  s: State5x5,
  d: number,
  ply: number,
  alpha: number,
  beta: number
): number {
  ctx.nodes++;
  if (ctx.canAbort && ctx.hasDeadline && performance.now() >= ctx.deadline) {
    ctx.aborted = true;
  }
  if (ctx.aborted) return 0;
  if (s.isTerminal) return terminalValue(s);
  if (d === 0) {
    encodeStateForNet(s, ctx.net, ctx.tempInput);
    return ctx.net.forward(ctx.tempInput, 0, false);
  }

  const moves = generateLegalMoves(s, false);
  if (moves.length === 0) return 0;
  moves.sort((a, b) => moveRank(a) - moveRank(b));

  let best = -Infinity;
  for (const m of moves) {
    const child = applyMove5x5(s, m);
    let v = -negamax(ctx, child, d - 1, ply + 1, -beta, -alpha);
    if (ctx.aborted) return 0;
    // Seier av den som trekker her, som skjer på dybde ≥ 3 fra roten.
    if (child.isTerminal && child.terminalWinner === s.turn && ply >= MATE_BONUS_FROM_PLY) {
      v += MATE_BONUS_PER_DEPTH * d;
    }
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * Ply-velger for 5×5-botene. Gir samme score som D0 for ply 1 og samme som D1 for ply 2.
 * Ingen cache og ingen globale tilstander mellom kall.
 */
export function selectMoveForLabBotPly5x5(
  state: State5x5,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  ply: number,
  tieBreakNoise: number = 0,
  timeLimitMs?: number
): PlySelection {
  const me = state.turn;
  const legal = generateLegalMoves(state, false);
  if (legal.length === 0) {
    throw new Error('Ingen lovlige trekk i 5x5-stillingen');
  }
  const maxPly = Math.max(1, Math.floor(ply));
  const start = performance.now();

  const ctx: SearchCtx = {
    net,
    tempInput,
    hasDeadline: timeLimitMs !== undefined,
    deadline: start + (timeLimitMs ?? 0),
    canAbort: false,
    aborted: false,
    nodes: 0,
  };

  const children = legal.map((m) => applyMove5x5(state, m));
  const mateIdx: number[] = [];
  for (let i = 0; i < children.length; i++) {
    if (children[i].isTerminal && children[i].terminalWinner === me) mateIdx.push(i);
  }

  // Siste fullførte dybde. Dybde 1 avbrytes aldri.
  let scores: number[] = [];
  let completedDepth = 0;

  for (let d = 1; d <= maxPly; d++) {
    ctx.canAbort = completedDepth >= 1;
    const dScores: number[] = new Array(legal.length);
    for (let i = 0; i < children.length; i++) {
      // Rotverdi: −V(etter trekket, d−1). Terminal etter trekket gir +1 ved vår seier, 0 ved remis.
      dScores[i] = -negamax(ctx, children[i], d - 1, 1, -Infinity, Infinity);
      if (ctx.aborted) break;
    }
    if (ctx.aborted) break;
    scores = dScores;
    completedDepth = d;
  }

  let chosenIdx: number;
  if (mateIdx.length > 0) {
    // Mattforsvar/mattangrep: ingen støy, uniform blant matttrekkene.
    chosenIdx = mateIdx[rng.nextInt(mateIdx.length)];
  } else {
    // Samme tie-break som D0/D1: støy kun på ikke-terminale rotvalg.
    const noisy = scores.map((sc, i) => {
      const jitter =
        tieBreakNoise > 0 && !children[i].isTerminal
          ? (rng.nextFloat() - 0.5) * 2 * tieBreakNoise
          : 0;
      return sc + jitter;
    });
    let bestScore = -Infinity;
    for (const v of noisy) {
      if (v > bestScore) bestScore = v;
    }
    const candidates: number[] = [];
    for (let i = 0; i < noisy.length; i++) {
      if (Math.abs(noisy[i] - bestScore) <= 1e-6) candidates.push(i);
    }
    chosenIdx = candidates[rng.nextInt(candidates.length)];
  }

  const allEvaluations = legal
    .map((m, i) => ({ uci: m.uci, score: scores[i], isTerminal: children[i].isTerminal }))
    .sort((a, b) => b.score - a.score);

  return {
    move: legal[chosenIdx],
    nextState: children[chosenIdx],
    score: scores[chosenIdx],
    allEvaluations,
    depthReached: completedDepth,
    timedOut: ctx.aborted,
    nodes: ctx.nodes,
  };
}
