/**
 * 6×6-hjerne: 478 -> 128 -> 128 -> 1 (ReLU, ReLU, tanh).
 *
 * Hjernen lages ved å utvide første vektmatrise av en 5×5-hjerne (335 -> 128 -> 128 -> 1)
 * til 6×6-brettet. Resten av nettverket (b1, W2, b2, W3, b3) kopieres uendret.
 *
 * Inputlayout (478 verdier):
 *   0..431    12 brikkeplan à 36 ruter (plan * 36 + sq)
 *   432..436  5 metaverdier (side å trekke, halvtrekktellere, repetisjonsflagg)
 *   437..472  36 gjentakelsesruter (målrute for trekk som gir gjentakelse)
 *   473..477  5 gjentakelsessummer
 */

import {
  PIECE_NONE,
  PIECE_PAWN,
  PlayerColor,
} from './fiveByFiveEngine';
import {
  State6x6,
  Move6x6,
  generateLegalMoves6x6,
  applyMove6x6,
  computePositionKey6x6,
} from './multiBoardTransferEngine';
import {
  MlpValueNetwork,
  SizedMlpValueNetwork,
  SerializedMlpWeights,
  HIDDEN_DIM_1,
  TOTAL_PARAMS,
} from './mlpNetwork';
import { SeededRandom } from './prng';
import { encodeStateForNet6x6, FEATURE_SET_6X6_DIMS } from './featureSets6x6';

export const INPUT_DIM_5X5_BRAIN = 335;
export const INPUT_DIM_6X6 = 478; // 12*36 brikkeplan + 5 tellere + 36 gjentakelsesruter + 5 gjentakelsessummer
export const META_OFFSET_6X6 = 432; // 5 verdier
export const REP_SQ_OFFSET_6X6 = 437; // 36 verdier
export const REP_SUMMARY_OFFSET_6X6 = 473; // 5 verdier
export const TOTAL_PARAMS_6X6 = 478 * 128 + 128 + 128 * 128 + 128 + 128 + 1; // 77953

/**
 * Koder en 6×6-stilling til 478-dimensjonal input-tensor. Speiler encodeStateToTensor i 5×5-motoren.
 */
export function encodeState6x6ToTensor(state: State6x6, out: Float32Array, offset = 0): void {
  for (let i = 0; i < INPUT_DIM_6X6; i++) {
    out[offset + i] = 0.0;
  }

  const { board, turn, halfmoveClock, positionKey, repetitionCounts } = state;
  const plyCount = state.plyCount;

  // 1. 12x36 brikkeplan
  for (let sq = 0; sq < 36; sq++) {
    const p = board[sq];
    if (p === PIECE_NONE) continue;
    const planeIdx = p > 0 ? p - 1 : 6 + (Math.abs(p) - 1);
    out[offset + planeIdx * 36 + sq] = 1.0;
  }

  // 2. Spiller i trekket og tellere
  out[offset + META_OFFSET_6X6] = turn === 1 ? 1.0 : -1.0;
  out[offset + 433] = Math.min(1.0, halfmoveClock / 100.0);
  out[offset + 434] = Math.min(1.0, plyCount / 200.0);

  // 3. Nåværende stillings repetisjonsstatus
  const occ = repetitionCounts.get(positionKey) || 1;
  out[offset + 435] = occ >= 2 ? 1.0 : 0.0;
  out[offset + 436] = occ >= 3 ? 1.0 : 0.0;

  // 4. Gjentakelsesindikatorer for nåværende reversible sekvens (når halfmoveClock > 0)
  let countOnce = 0;
  let countTwice = 0;
  repetitionCounts.forEach((cnt) => {
    if (cnt >= 1) countOnce++;
    if (cnt >= 2) countTwice++;
  });

  let movesTo3x = 0;
  let movesTo2x = 0;
  let totalCheckedMoves = 0;

  if (halfmoveClock > 0 && countOnce > 1 && !state.isTerminal) {
    const nextTurn: PlayerColor = turn === 1 ? -1 : 1;
    const legal = generateLegalMoves6x6(state);
    totalCheckedMoves = legal.length;

    for (let i = 0; i < legal.length; i++) {
      const mv = legal[i];
      if (mv.piece === PIECE_PAWN || mv.captured !== 0) continue;

      const movedVal = board[mv.from];
      board[mv.to] = movedVal;
      board[mv.from] = PIECE_NONE;
      const candKey = computePositionKey6x6(board, nextTurn);
      board[mv.from] = movedVal;
      board[mv.to] = PIECE_NONE;

      const prevSeen = repetitionCounts.get(candKey) || 0;
      if (prevSeen >= 2) {
        out[offset + REP_SQ_OFFSET_6X6 + mv.to] = 1.0;
        movesTo3x++;
      } else if (prevSeen === 1) {
        if (out[offset + REP_SQ_OFFSET_6X6 + mv.to] < 0.5) {
          out[offset + REP_SQ_OFFSET_6X6 + mv.to] = 0.5;
        }
        movesTo2x++;
      }
    }
  }

  const denom = Math.max(1, totalCheckedMoves);
  out[offset + 473] = movesTo3x / denom;
  out[offset + 474] = movesTo2x / denom;
  out[offset + 475] = state.prevPositionRepeated ? 1.0 : 0.0;
  out[offset + 476] = Math.min(1.0, countTwice / 10.0);
  out[offset + 477] = Math.min(1.0, countOnce / 20.0);
}

/**
 * Velger trekk på 6×6-brettet med en 6×6-hjerne (478 inntak), 1-ply med samme tie-break som
 * selectMoveWith5x5Transfer6x6.
 */
export function selectMoveNative6x6(
  state: State6x6,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0
): {
  move: Move6x6;
  nextState: State6x6;
  score: number;
  allEvaluations: { uci: string; score: number; isTerminal: boolean }[];
} {
  // 6MV2-nett (sett D, 1198 inntak) og vanlige 6M-nett (478 inntak). Andre størrelser avvises.
  const isV2 = net.featureSet === 'D' && net.inputDim === FEATURE_SET_6X6_DIMS.D;
  if (!isV2 && net.inputDim !== INPUT_DIM_6X6) {
    throw new Error('selectMoveNative6x6 krever en 6×6-hjerne (478 inntak)');
  }
  const inDim = isV2 ? FEATURE_SET_6X6_DIMS.D : INPUT_DIM_6X6;
  if (tempInput.length < inDim) {
    throw new Error('tempInput er for kort for 6×6-hjernen');
  }

  const legalMoves = generateLegalMoves6x6(state);
  if (legalMoves.length === 0) {
    throw new Error('Ingen lovlige trekk i 6x6-stillingen');
  }

  let bestScore = -Infinity;
  const scored: {
    move: Move6x6;
    nextState: State6x6;
    rawScore: number;
    noisyScore: number;
    isTerminal: boolean;
  }[] = [];

  for (const m of legalMoves) {
    const next = applyMove6x6(state, m);
    let rawScore: number;
    if (next.isTerminal) {
      rawScore = next.terminalWinner === state.turn ? 1.0 : 0.0;
    } else {
      encodeStateForNet6x6(next, net, tempInput);
      rawScore = -net.forward(tempInput, 0, false);
    }

    const jitter =
      tieBreakNoise > 0 && !next.isTerminal
        ? (rng.nextFloat() - 0.5) * 2 * tieBreakNoise
        : 0;
    const noisyScore = rawScore + jitter;

    if (noisyScore > bestScore) {
      bestScore = noisyScore;
    }

    scored.push({
      move: m,
      nextState: next,
      rawScore,
      noisyScore,
      isTerminal: next.isTerminal,
    });
  }

  const bestCandidates = scored.filter(
    (s) => Math.abs(s.noisyScore - bestScore) <= 1e-6
  );
  const chosen = bestCandidates[rng.nextInt(bestCandidates.length)];

  const allEvaluations = scored
    .map((s) => ({
      uci: s.move.uci,
      score: s.rawScore,
      isTerminal: s.isTerminal,
    }))
    .sort((a, b) => b.score - a.score);

  return {
    move: chosen.move,
    nextState: chosen.nextState,
    score: chosen.rawScore,
    allEvaluations,
  };
}

export interface FillResult {
  weights: SerializedMlpWeights;
  filled: { plane: number; sq: number }[];
}

/** Returnerer de 128 vektverdiene for input `inputIdx` (en «kolonne» i W1). */
function columnOf(params: ArrayLike<number>, inputIdx: number): number[] {
  const col: number[] = new Array(HIDDEN_DIM_1);
  for (let j = 0; j < HIDDEN_DIM_1; j++) {
    col[j] = params[j * INPUT_DIM_5X5_BRAIN + inputIdx];
  }
  return col;
}

/** Gjennomsnittet av kolonnene for alle `inputIdxs` (leses fra original params). */
function meanOfColumns(params: ArrayLike<number>, inputIdxs: number[]): number[] {
  const acc: number[] = new Array(HIDDEN_DIM_1).fill(0.0);
  for (const idx of inputIdxs) {
    for (let j = 0; j < HIDDEN_DIM_1; j++) {
      acc[j] += params[j * INPUT_DIM_5X5_BRAIN + idx];
    }
  }
  for (let j = 0; j < HIDDEN_DIM_1; j++) {
    acc[j] /= inputIdxs.length;
  }
  return acc;
}

function medianOf(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/** Ortogonale og diagonale naboer (inne på 5×5-brettet) for en rute. */
function neighboursOf(sq: number, diagonal: boolean): number[] {
  const row = Math.floor(sq / 5);
  const col = sq % 5;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      if (!diagonal && dr !== 0 && dc !== 0) continue;
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= 5 || c < 0 || c >= 5) continue;
      out.push(r * 5 + c);
    }
  }
  return out;
}

/**
 * Fyller «undertrente» kolonner i W1 på en 5×5-hjerne med gjennomsnittet av naboer.
 *
 * - Uten referanse: bare løperregelen (planene 2 og 8) — ruter med (rad + kol) % 2 === 1
 *   erstattes med gjennomsnittet av ortogonale naboer i samme plan.
 * - Med referanse: for hvert plan avgjøres undertrente ruter ut fra avstanden til referansekolonnen.
 */
export function fillUndertrainedColumns5x5(
  src: SerializedMlpWeights,
  reference: SerializedMlpWeights | null
): FillResult {
  if (src.params.length !== TOTAL_PARAMS) {
    throw new Error(`Kildevekter må ha ${TOTAL_PARAMS} verdier, fikk ${src.params.length}`);
  }
  if (reference && reference.params.length !== src.params.length) {
    throw new Error('Referansevekter har ulik lengde enn kildevekter');
  }

  const srcParams = src.params;
  const out = [...srcParams];
  const filled: { plane: number; sq: number }[] = [];

  const writeColumn = (inputIdx: number, values: number[]): void => {
    for (let j = 0; j < HIDDEN_DIM_1; j++) {
      out[j * INPUT_DIM_5X5_BRAIN + inputIdx] = values[j];
    }
  };

  if (reference === null) {
    for (const plane of [2, 8]) {
      for (let sq = 0; sq < 25; sq++) {
        const row = Math.floor(sq / 5);
        const col = sq % 5;
        if ((row + col) % 2 !== 1) continue;
        const nbrs = neighboursOf(sq, false);
        if (nbrs.length === 0) continue;
        const mean = meanOfColumns(srcParams, nbrs.map((n) => plane * 25 + n));
        writeColumn(plane * 25 + sq, mean);
        filled.push({ plane, sq });
      }
    }
    return { weights: { params: out }, filled };
  }

  const refParams = reference.params;
  for (let plane = 0; plane < 12; plane++) {
    const isPawnPlane = plane === 0 || plane === 6;
    const possible: boolean[] = [];
    for (let sq = 0; sq < 25; sq++) {
      const row = Math.floor(sq / 5);
      possible[sq] = !(isPawnPlane && (row === 0 || row === 4));
    }

    // Avstand mellom src- og referansekolonne for hver mulig rute
    const d: number[] = new Array(25).fill(0.0);
    const possibleDists: number[] = [];
    for (let sq = 0; sq < 25; sq++) {
      if (!possible[sq]) continue;
      const idx = plane * 25 + sq;
      const a = columnOf(srcParams, idx);
      const b = columnOf(refParams, idx);
      let sumSq = 0.0;
      for (let j = 0; j < HIDDEN_DIM_1; j++) {
        const diff = a[j] - b[j];
        sumSq += diff * diff;
      }
      d[sq] = Math.sqrt(sumSq);
      possibleDists.push(d[sq]);
    }

    const med = medianOf(possibleDists);
    if (med < 1e-9) continue;

    const undertrained: boolean[] = [];
    for (let sq = 0; sq < 25; sq++) {
      undertrained[sq] = possible[sq] && d[sq] < 0.5 * med;
    }

    for (let sq = 0; sq < 25; sq++) {
      if (!undertrained[sq]) continue;
      const nbrs = neighboursOf(sq, true).filter(
        (n) => possible[n] && !undertrained[n]
      );
      if (nbrs.length === 0) continue;
      const mean = meanOfColumns(srcParams, nbrs.map((n) => plane * 25 + n));
      writeColumn(plane * 25 + sq, mean);
      filled.push({ plane, sq });
    }
  }

  return { weights: { params: out }, filled };
}

export interface ExpandOptions {
  midRowBlend?: number;
  eFileBlend?: number;
  pieceScale?: number;
}

/**
 * Utvider første vektmatrise fra 5×5 (335 inntak) til 6×6 (478 inntak). Resten kopieres uendret.
 */
export function expandWeights5x5To6x6(
  src: SerializedMlpWeights,
  opts: ExpandOptions = {}
): SerializedMlpWeights {
  if (src.params.length !== TOTAL_PARAMS) {
    throw new Error(`Kildevekter må ha ${TOTAL_PARAMS} verdier, fikk ${src.params.length}`);
  }

  const a = opts.midRowBlend ?? 0;
  const b = opts.eFileBlend ?? 0;
  const pieceScale = opts.pieceScale ?? 1;
  const H = HIDDEN_DIM_1;
  const IN5 = INPUT_DIM_5X5_BRAIN;
  const IN6 = INPUT_DIM_6X6;

  // [kilde-rad/kol, vekt]-lister for hver 6×6-rad og -kolonne
  const rowSources: [number, number][][] = [
    [[0, 1]],
    [[1, 1]],
    [[2, 1 - a], [1, a]],
    [[2, 1 - a], [3, a]],
    [[3, 1]],
    [[4, 1]],
  ];
  const colSources: [number, number][][] = [
    [[0, 1]],
    [[1, 1]],
    [[2, 1]],
    [[3, 1]],
    [[4, 1 - b], [3, b]],
    [[4, 1]],
  ];

  const out: number[] = new Array(TOTAL_PARAMS_6X6).fill(0.0);
  const src5 = src.params;

  // Summerer vektede kildeverdier for én 6×6-rute i ett plan (offset i 5×5-input).
  const sumFor = (
    j: number,
    r6: number,
    c6: number,
    base5: number
  ): number => {
    let sum = 0.0;
    for (const [r5, wr] of rowSources[r6]) {
      for (const [c5, wc] of colSources[c6]) {
        const w = wr * wc;
        if (w === 0) continue;
        sum += w * src5[j * IN5 + base5 + r5 * 5 + c5];
      }
    }
    return sum;
  };

  for (let j = 0; j < H; j++) {
    // Brikkeplan (12 plan à 36 ruter)
    for (let plane = 0; plane < 12; plane++) {
      for (let r6 = 0; r6 < 6; r6++) {
        for (let c6 = 0; c6 < 6; c6++) {
          out[j * IN6 + plane * 36 + r6 * 6 + c6] =
            pieceScale * sumFor(j, r6, c6, plane * 25);
        }
      }
    }

    // Metaverdier (5 verdier, kopieres direkte)
    for (let k = 0; k < 5; k++) {
      out[j * IN6 + META_OFFSET_6X6 + k] = src5[j * IN5 + 300 + k];
    }

    // Gjentakelsesruter (36 ruter, uten pieceScale)
    for (let r6 = 0; r6 < 6; r6++) {
      for (let c6 = 0; c6 < 6; c6++) {
        out[j * IN6 + REP_SQ_OFFSET_6X6 + r6 * 6 + c6] = sumFor(j, r6, c6, 305);
      }
    }

    // Gjentakelsessummer (5 verdier, kopieres direkte)
    for (let k = 0; k < 5; k++) {
      out[j * IN6 + REP_SUMMARY_OFFSET_6X6 + k] = src5[j * IN5 + 330 + k];
    }
  }

  // b1, W2, b2, W3, b3 kopieres uendret
  for (let i = IN5 * H; i < TOTAL_PARAMS; i++) {
    out[IN6 * H + (i - IN5 * H)] = src5[i];
  }

  return { params: out };
}

/** Lager et 6×6-nettverk (478 inntak) fra serialiserte vekter. */
export function createSixBySixNet(weights: SerializedMlpWeights): SizedMlpValueNetwork {
  if (weights.params.length !== TOTAL_PARAMS_6X6) {
    throw new Error(`6×6-vekter må ha ${TOTAL_PARAMS_6X6} verdier, fikk ${weights.params.length}`);
  }
  const net = new SizedMlpValueNetwork(INPUT_DIM_6X6);
  net.restoreWeights(weights);
  return net;
}

/**
 * Innstillinger for utvidelsen fra 5×5 til 6×6. Valgt etter prøven 17.11.2026 (400 partier per variant
 * mot 5×5-originalen på 6×6): «bare fylling av lite trente ruter» ga 77 % mot 41 % for ren kopi.
 * Myk overgang og demping ga ingen gevinst sammen med fyllingen. Se plan 008.
 */
export const SIX_EXPANSION_OPTIONS: ExpandOptions = {};

/**
 * Lager vektene til en ny 6×6-hjerne fra en 5×5-bot: først fylles lite trente ruter (mot M0 som
 * referanse hvis den finnes, ellers bare løperregelen), så utvides brettet med en rad og en linje.
 */
export function buildSixBySixStartWeights(
  sourceWeights: SerializedMlpWeights,
  referenceWeights: SerializedMlpWeights | null
): { weights: SerializedMlpWeights; filledCount: number } {
  const filled = fillUndertrainedColumns5x5(sourceWeights, referenceWeights);
  return {
    weights: expandWeights5x5To6x6(filled.weights, SIX_EXPANSION_OPTIONS),
    filledCount: filled.filled.length,
  };
}
