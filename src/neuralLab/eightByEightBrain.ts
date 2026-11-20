/**
 * 8×8-hjerne: 842 -> 128 -> 128 -> 1 (ReLU, ReLU, tanh).
 *
 * Hjernen lages ved å utvide første vektmatrise av en 5×5-hjerne (335 -> 128 -> 128 -> 1)
 * til 8×8-brettet. Resten av nettverket (b1, W2, b2, W3, b3) kopieres uendret.
 *
 * Inputlayout (842 verdier):
 *   0..767    12 brikkeplan à 64 ruter (plan * 64 + sq)
 *   768..772  5 metaverdier (side å trekke, halvtrekktellere, repetisjonsflagg)
 *   773..836  64 gjentakelsesruter (målrute for trekk som gir gjentakelse)
 *   837..841  5 gjentakelsessummer
 */

import { Chess } from 'chess.js';
import { PlayerColor } from './fiveByFiveEngine';
import {
  extractInt8Board8x8FromChess,
  algebraicToSquare8x8,
  selectMoveWith5x5Transfer8x8,
} from './multiBoardTransferEngine';
import {
  MlpValueNetwork,
  SizedMlpValueNetwork,
  SerializedMlpWeights,
  HIDDEN_DIM_1,
  TOTAL_PARAMS,
} from './mlpNetwork';
import { SeededRandom } from './prng';
import {
  INPUT_DIM_5X5_BRAIN,
  fillUndertrainedColumns5x5,
} from './sixBySixBrain';

export const INPUT_DIM_8X8 = 842; // 12*64 brikkeplan + 5 tellere + 64 gjentakelsesruter + 5 gjentakelsessummer
/**
 * Inntak for 8MV2-nett (inntakssett D): 842 + 1280 faktainntak. Samme tall som FEATURE_SET_8X8_DIMS.D i
 * featureSets8x8.ts. Kopiert hit og ikke importert, fordi featureSets8x8.ts importerer denne filen (sirkulær
 * import gjorde at chessFacts8x8 ble lest for tidlig). Kalleren gir koderen (encodeStateForNet8x8) selv.
 */
export const INPUT_DIM_8X8_V2 = 2122;
export const META_OFFSET_8X8 = 768; // 5 verdier
export const REP_SQ_OFFSET_8X8 = 773; // 64 verdier
export const REP_SUMMARY_OFFSET_8X8 = 837; // 5 verdier
export const TOTAL_PARAMS_8X8 = 842 * 128 + 128 + 128 * 128 + 128 + 128 + 1; // 124545

/** Koder en stilling for et 8MV2-nett (2122 inntak), som encodeStateForNet8x8 i featureSets8x8.ts. */
export type EncodeNet8x8 = (
  chess: Chess,
  net: MlpValueNetwork,
  out: Float32Array,
  repetitionMap: Map<string, number>
) => void;

/** True for 8MV2-nett: 8×8 med inntakssett D (2122 inntak). */
export function isNet8x8V2(net: MlpValueNetwork): boolean {
  return net.featureSet === 'D' && net.inputDim === INPUT_DIM_8X8_V2;
}

/** True for nett som spilles med de native 8×8-velgerne: 842-hjerner og 8MV2-nett (2122 inntak). */
export function isNativeNet8x8(net: MlpValueNetwork): boolean {
  return net.inputDim === INPUT_DIM_8X8 || isNet8x8V2(net);
}

/**
 * Koder stillingen for nettet: 842 for dagens 8×8-hjerner, og encodeV2 for 8MV2. Uten encodeV2 kastes en feil
 * for 8MV2-nett, så kalleren må gi koderen (matchRunner, liveGameStep og HumanVsBotView gjør det).
 */
function encodeNetInput8x8(
  chess: Chess,
  net: MlpValueNetwork,
  out: Float32Array,
  repetitionCounts: Map<string, number>,
  encodeV2?: EncodeNet8x8
): void {
  if (isNet8x8V2(net)) {
    if (!encodeV2) throw new Error('8MV2-nett (2122 inntak) krever koderen for inntakssett D');
    encodeV2(chess, net, out, repetitionCounts);
  } else {
    encodeState8x8ToTensor(chess, repetitionCounts, out, 0);
  }
}

/**
 * Om kodingen skal prøve alle lovlige trekk for å merke gjentakelsesruter (773..836) og summene 837/838.
 * Målt 17.11.2026: med skanning tar et halvtrekk 70–150 ms, uten omtrent 10 ms, fordi hver kandidat
 * da må lage alle sine svar med chess.js. Derfor er skanningen AV: disse inntakene er 0. Selve
 * gjentakelsesstatusen (771, 772) og summene 840/841 er med. Se plan 010, «Hastighet og risiko».
 */
export const SCAN_REPETITION_MOVES_8X8 = false;

type SelectResult8x8 = ReturnType<typeof selectMoveWith5x5Transfer8x8>;

/**
 * Stillingsnøkkel for repetisjon: de fire første feltene i FEN (brett, side, rokade, en passant).
 * Halvtrekkstelleren og trekknummeret er med i FEN, men ikke i nøkkelen.
 */
export function positionKey8x8(chess: Chess): string {
  return chess.fen().split(' ').slice(0, 4).join(' ');
}

/**
 * Koder en 8×8-stilling til 842-dimensjonal input-tensor. Speiler encodeState6x6ToTensor.
 *
 * Gjentakelsesmerkene (773..841) beregnes bare når halvtrekkstelleren er over 0 og mappen har
 * mer enn én stilling med tall ≥ 1, akkurat som på 6×6. Da prøves lovlige trekk som ikke er
 * bondetrekk eller slag, og målruten markeres. Repetisjonsmappen eies av kalleren og endres ikke her.
 */
export function encodeState8x8ToTensor(
  chess: Chess,
  repetitionCounts: Map<string, number>,
  out: Float32Array,
  offset = 0
): void {
  for (let i = 0; i < INPUT_DIM_8X8; i++) {
    out[offset + i] = 0.0;
  }

  // 1. 12×64 brikkeplan
  const { board } = extractInt8Board8x8FromChess(chess);
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (p === 0) continue;
    const planeIdx = p > 0 ? p - 1 : 6 + (Math.abs(p) - 1);
    out[offset + planeIdx * 64 + sq] = 1.0;
  }

  // 2. Spiller i trekket og tellere
  const fenParts = chess.fen().split(' ');
  const halfmoveClock = parseInt(fenParts[4] ?? '0', 10) || 0;
  const fullmove = parseInt(fenParts[5] ?? '1', 10) || 1;
  const plyCount = (fullmove - 1) * 2 + (fenParts[1] === 'b' ? 1 : 0);
  out[offset + META_OFFSET_8X8] = chess.turn() === 'w' ? 1.0 : -1.0;
  out[offset + 769] = Math.min(1.0, halfmoveClock / 100.0);
  out[offset + 770] = Math.min(1.0, plyCount / 200.0);

  // 3. Nåværende stillings repetisjonsstatus. Mappen inneholder stillingene FØR denne (historikken),
  // så stillingen selv teller som én forekomst i tillegg. Slik blir kodingen lik under søk og under trening.
  const occ = (repetitionCounts.get(fenParts.slice(0, 4).join(' ')) || 0) + 1;
  out[offset + 771] = occ >= 2 ? 1.0 : 0.0;
  out[offset + 772] = occ >= 3 ? 1.0 : 0.0;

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

  if (SCAN_REPETITION_MOVES_8X8 && halfmoveClock > 0 && countOnce > 1 && !chess.isGameOver()) {
    const legal = chess.moves({ verbose: true });
    totalCheckedMoves = legal.length;

    for (const mv of legal) {
      if (mv.piece === 'p' || mv.captured) continue;

      chess.move(mv);
      const candKey = positionKey8x8(chess);
      chess.undo();

      const toSq = algebraicToSquare8x8(mv.to);
      const prevSeen = repetitionCounts.get(candKey) || 0;
      if (prevSeen >= 2) {
        out[offset + REP_SQ_OFFSET_8X8 + toSq] = 1.0;
        movesTo3x++;
      } else if (prevSeen === 1) {
        if (out[offset + REP_SQ_OFFSET_8X8 + toSq] < 0.5) {
          out[offset + REP_SQ_OFFSET_8X8 + toSq] = 0.5;
        }
        movesTo2x++;
      }
    }
  }

  const denom = Math.max(1, totalCheckedMoves);
  out[offset + REP_SUMMARY_OFFSET_8X8] = movesTo3x / denom;
  out[offset + 838] = movesTo2x / denom;
  // 839 (prevPositionRepeated) settes alltid til 0.0 i 8×8-motoren. Verdien finnes ikke der ennå.
  out[offset + 839] = 0.0;
  out[offset + 840] = Math.min(1.0, countTwice / 10.0);
  out[offset + 841] = Math.min(1.0, countOnce / 20.0);
}

/**
 * Velger trekk på 8×8-brettet med en 8×8-hjerne (842 inntak), 1-ply med samme tie-break og
 * returtype som selectMoveWith5x5Transfer8x8. Kandidatene vurderes med encodeState8x8ToTensor.
 */
export function selectMoveNative8x8(
  chess: Chess,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0,
  repetitionCounts: Map<string, number>,
  encodeV2?: EncodeNet8x8
): SelectResult8x8 {
  // 842-nett (dagens 8×8-hjerne) og 8MV2-nett (2122 inntak, sett D). Andre størrelser avvises.
  const v2 = isNet8x8V2(net);
  if (!v2 && net.inputDim !== INPUT_DIM_8X8) {
    throw new Error('selectMoveNative8x8 krever en 8×8-hjerne (842 inntak)');
  }
  if (tempInput.length < (v2 ? INPUT_DIM_8X8_V2 : INPUT_DIM_8X8)) {
    throw new Error('tempInput er for kort for 8×8-hjernen');
  }

  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    throw new Error('Ingen lovlige trekk i 8x8-stillingen');
  }

  const moverTurn: PlayerColor = chess.turn() === 'w' ? 1 : -1;

  let bestScore = -Infinity;
  const scored: {
    moveObj: (typeof legalMoves)[number];
    uci: string;
    fromSq: number;
    toSq: number;
    rawScore: number;
    noisyScore: number;
    isTerminal: boolean;
  }[] = [];

  for (const mv of legalMoves) {
    chess.move(mv);
    const uci = `${mv.from}${mv.to}${mv.promotion || ''}`;
    const fromSq = algebraicToSquare8x8(mv.from);
    const toSq = algebraicToSquare8x8(mv.to);

    let rawScore: number;
    let isTerm = false;

    if (chess.isGameOver()) {
      isTerm = true;
      rawScore = chess.isCheckmate() ? 1.0 : 0.0;
    } else {
      encodeNetInput8x8(chess, net, tempInput, repetitionCounts, encodeV2);
      rawScore = -net.forward(tempInput, 0, false);
    }

    chess.undo();

    const jitter =
      tieBreakNoise > 0 && !isTerm
        ? (rng.nextFloat() - 0.5) * 2 * tieBreakNoise
        : 0;
    const noisyScore = rawScore + jitter;

    if (noisyScore > bestScore) {
      bestScore = noisyScore;
    }

    scored.push({
      moveObj: mv,
      uci,
      fromSq,
      toSq,
      rawScore,
      noisyScore,
      isTerminal: isTerm,
    });
  }

  const bestCandidates = scored.filter(
    (s) => Math.abs(s.noisyScore - bestScore) <= 1e-6
  );
  const chosen = bestCandidates[rng.nextInt(bestCandidates.length)];

  // Utfør valgt trekk på chess-instansen
  chess.move(chosen.moveObj);
  const { board: finalBoard } = extractInt8Board8x8FromChess(chess);

  let isTerminal = false;
  let terminalWinner: PlayerColor | 0 | null = null;
  let terminationReason: string | null = null;

  if (chess.isGameOver()) {
    isTerminal = true;
    if (chess.isCheckmate()) {
      terminalWinner = moverTurn;
      terminationReason = 'Sjakkmatt';
    } else if (chess.isStalemate()) {
      terminalWinner = 0;
      terminationReason = 'Patt (Remis)';
    } else if (chess.isThreefoldRepetition()) {
      terminalWinner = 0;
      terminationReason = '3× gjentakelse';
    } else if (chess.isInsufficientMaterial()) {
      terminalWinner = 0;
      terminationReason = 'Utilstrekkelig materiell';
    } else {
      terminalWinner = 0;
      terminationReason = '50-trekksregel / Remis';
    }
  }

  const allEvaluations = scored
    .map((s) => ({
      uci: s.uci,
      score: s.rawScore,
      isTerminal: s.isTerminal,
    }))
    .sort((a, b) => b.score - a.score);

  return {
    uci: chosen.uci,
    san: chosen.moveObj.san,
    fromSq: chosen.fromSq,
    toSq: chosen.toSq,
    score: chosen.rawScore,
    boardSnapshot: Array.from(finalBoard),
    isTerminal,
    terminalWinner,
    terminationReason,
    allEvaluations,
  };
}

/**
 * Verdien for botten etter at motstanderen har svart (D1 på 8×8, 842-hjerne).
 *
 * Kalles når `chess` står i stillingen etter botens trekk (motstanderen er i trekk).
 * For hvert lovlig svar r:
 * - Svaret gir matt mot botten: -1. Annen slutt (remis): 0.
 * - Ellers vurderes stillingen med 842-nettet. Etter svaret er botten i trekk, og nettet gir
 *   verdi for den som er i trekk, så verdien er allerede sett fra botens side. (D0 negerer
 *   fordi nettet vurderes når motstanderen er i trekk.)
 * Returnerer det svaret som er dårligst for botten (minimum).
 *
 * Lar `chess` stå uendret etter kallet. Repetisjonsmappen leses bare.
 */
function worstReplyValueNative8x8(
  chess: Chess,
  net: MlpValueNetwork,
  tempInput: Float32Array,
  repetitionCounts: Map<string, number>,
  encodeV2?: EncodeNet8x8
): number {
  const replies = chess.moves({ verbose: true });
  if (replies.length === 0) {
    return 0.0;
  }

  let worst = Infinity;
  for (const r of replies) {
    chess.move(r);
    let value: number;

    if (chess.isCheckmate()) {
      // Motstanderen gir matt: botten er i trekk og er matt.
      value = -1.0;
    } else if (chess.isGameOver()) {
      value = 0.0;
    } else {
      encodeNetInput8x8(chess, net, tempInput, repetitionCounts, encodeV2);
      value = net.forward(tempInput, 0, false);
    }

    chess.undo();

    if (value < worst) worst = value;
  }

  return worst;
}

/**
 * D1 på 8×8 for 842-hjerner: 2-ply trekkvelger (dybde 1 for motstanderen), samme regel som
 * selectMoveWith5x5Transfer8x8Depth1, men vurderingen gjøres med 842-hjernen.
 *
 * - Finnes det trekk som gir sjakkmatt med en gang, velges ett av dem tilfeldig (via rng)
 *   uten tie-break-støy.
 * - Ellers får hvert eget trekk verdien av motstanderens beste svar (minimum for botten):
 *   matt mot botten gir -1, remis 0, ellers nettverkets vurdering fra bottens side.
 * - Samme lille støy (kun på ikke-terminale trekk) og uniform tie-break som D0.
 *
 * Stillingene etter svar kodes med encodeState8x8ToTensor og den delte repetisjonsmappen.
 * Kandidatstillinger legges ikke i mappen. Velgeren utfører det valgte trekket på `chess`.
 * Scorene er fra den bevegendes (botens) perspektiv.
 */
export function selectMoveNative8x8Depth1(
  chess: Chess,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number,
  repetitionCounts: Map<string, number>,
  encodeV2?: EncodeNet8x8
): SelectResult8x8 {
  const v2 = isNet8x8V2(net);
  if (!v2 && net.inputDim !== INPUT_DIM_8X8) {
    throw new Error('selectMoveNative8x8Depth1 krever en 8×8-hjerne (842 inntak)');
  }
  if (tempInput.length < (v2 ? INPUT_DIM_8X8_V2 : INPUT_DIM_8X8)) {
    throw new Error('tempInput er for kort for 8×8-hjernen');
  }

  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    throw new Error('Ingen lovlige trekk i 8x8-stillingen');
  }

  const moverTurn: PlayerColor = chess.turn() === 'w' ? 1 : -1;

  const scored: {
    moveObj: (typeof legalMoves)[number];
    uci: string;
    fromSq: number;
    toSq: number;
    rawScore: number;
    isTerminal: boolean;
    isMateForMover: boolean;
  }[] = [];

  for (const mv of legalMoves) {
    chess.move(mv);
    const uci = `${mv.from}${mv.to}${mv.promotion || ''}`;
    const fromSq = algebraicToSquare8x8(mv.from);
    const toSq = algebraicToSquare8x8(mv.to);

    let rawScore: number;
    let isTerm = false;
    let isMate = false;

    if (chess.isGameOver()) {
      isTerm = true;
      if (chess.isCheckmate()) {
        rawScore = 1.0;
        isMate = true;
      } else {
        rawScore = 0.0;
      }
    } else {
      rawScore = worstReplyValueNative8x8(chess, net, tempInput, repetitionCounts, encodeV2);
    }

    chess.undo();

    scored.push({
      moveObj: mv,
      uci,
      fromSq,
      toSq,
      rawScore,
      isTerminal: isTerm,
      isMateForMover: isMate,
    });
  }

  let chosen: (typeof scored)[number];
  const mateMoves = scored.filter((s) => s.isMateForMover);

  if (mateMoves.length > 0) {
    // Matt i ett: ingen støy, uniform blant matttrekkene.
    chosen = mateMoves[rng.nextInt(mateMoves.length)];
  } else {
    // Samme tie-break som D0: støy kun på ikke-terminale trekk.
    let bestScore = -Infinity;
    const noisy = scored.map((s) => {
      const jitter =
        tieBreakNoise > 0 && !s.isTerminal
          ? (rng.nextFloat() - 0.5) * 2 * tieBreakNoise
          : 0;
      const noisyScore = s.rawScore + jitter;
      if (noisyScore > bestScore) bestScore = noisyScore;
      return { s, noisyScore };
    });

    const bestCandidates = noisy
      .filter((n) => Math.abs(n.noisyScore - bestScore) <= 1e-6)
      .map((n) => n.s);
    chosen = bestCandidates[rng.nextInt(bestCandidates.length)];
  }

  // Utfør valgt trekk på chess-instansen
  chess.move(chosen.moveObj);
  const { board: finalBoard } = extractInt8Board8x8FromChess(chess);

  let isTerminal = false;
  let terminalWinner: PlayerColor | 0 | null = null;
  let terminationReason: string | null = null;

  if (chess.isGameOver()) {
    isTerminal = true;
    if (chess.isCheckmate()) {
      terminalWinner = moverTurn;
      terminationReason = 'Sjakkmatt';
    } else if (chess.isStalemate()) {
      terminalWinner = 0;
      terminationReason = 'Patt (Remis)';
    } else if (chess.isThreefoldRepetition()) {
      terminalWinner = 0;
      terminationReason = '3× gjentakelse';
    } else if (chess.isInsufficientMaterial()) {
      terminalWinner = 0;
      terminationReason = 'Utilstrekkelig materiell';
    } else {
      terminalWinner = 0;
      terminationReason = '50-trekksregel / Remis';
    }
  }

  const allEvaluations = scored
    .map((s) => ({
      uci: s.uci,
      score: s.rawScore,
      isTerminal: s.isTerminal,
    }))
    .sort((a, b) => b.score - a.score);

  return {
    uci: chosen.uci,
    san: chosen.moveObj.san,
    fromSq: chosen.fromSq,
    toSq: chosen.toSq,
    score: chosen.rawScore,
    boardSnapshot: Array.from(finalBoard),
    isTerminal,
    terminalWinner,
    terminationReason,
    allEvaluations,
  };
}

/**
 * Velger søkedybde for 842-hjerner på 8×8: depth <= 0 gir D0 (selectMoveNative8x8, uendret),
 * depth >= 1 gir D1 (selectMoveNative8x8Depth1).
 */
export function selectMoveNative8x8WithDepth(
  depth: number,
  chess: Chess,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number,
  repetitionCounts: Map<string, number>,
  encodeV2?: EncodeNet8x8
): SelectResult8x8 {
  if (depth <= 0) {
    return selectMoveNative8x8(chess, net, rng, tempInput, tieBreakNoise, repetitionCounts, encodeV2);
  }
  return selectMoveNative8x8Depth1(chess, net, rng, tempInput, tieBreakNoise, repetitionCounts, encodeV2);
}

export type FileMap8x8 = 'edge' | 'mirror';

export interface EightExpandOptions {
  /** Linjekart: 'edge' (kantkopi, standard) eller 'mirror' (speil). */
  fileMap?: FileMap8x8;
  /** Glidende midt mellom midtradene (0 = av, standard). */
  midBlend?: number;
  /** Skalering av brikkevektene (1 = av, standard). */
  pieceScale?: number;
}

export interface EightBuildOptions extends EightExpandOptions {
  /** Fyll lite trente ruter før utvidelsen (standard true). */
  fill?: boolean;
}

// Rad-kart: 8×8-rad (0-indeks) -> 5×5-rader med vekt. Rad 2..5 henter fra midtraden (2).
const ROW_SOURCES_BASE: [number, number][][] = [
  [[0, 1]],
  [[1, 1]],
  [[2, 1]],
  [[2, 1]],
  [[2, 1]],
  [[2, 1]],
  [[3, 1]],
  [[4, 1]],
];

// Linje-kart: 8×8-linje (0-indeks) -> 5×5-linje
const FILE_MAP_EDGE = [0, 1, 2, 3, 4, 4, 4, 4];
const FILE_MAP_MIRROR = [0, 1, 2, 3, 4, 2, 1, 0];

/**
 * Utvider første vektmatrise fra 5×5 (335 inntak) til 8×8 (842 inntak). Resten kopieres uendret.
 * Brikkevektene ganges med pieceScale. Gjentakelsesruter, metaverdier og summer ganges ikke.
 */
export function expandWeights5x5To8x8(
  src: SerializedMlpWeights,
  opts: EightExpandOptions = {}
): SerializedMlpWeights {
  if (src.params.length !== TOTAL_PARAMS) {
    throw new Error(`Kildevekter må ha ${TOTAL_PARAMS} verdier, fikk ${src.params.length}`);
  }

  const a = opts.midBlend ?? 0;
  const pieceScale = opts.pieceScale ?? 1;
  const colMap = (opts.fileMap ?? 'edge') === 'mirror' ? FILE_MAP_MIRROR : FILE_MAP_EDGE;
  const H = HIDDEN_DIM_1;
  const IN5 = INPUT_DIM_5X5_BRAIN;
  const IN8 = INPUT_DIM_8X8;

  // Glidende midt: rad 2 og 3 blander inn rad 1, rad 4 og 5 blander inn rad 3
  const rowSources: [number, number][][] = ROW_SOURCES_BASE.map((r) => r.slice());
  if (a !== 0) {
    rowSources[2] = [[2, 1 - a], [1, a]];
    rowSources[3] = [[2, 1 - a / 3], [1, a / 3]];
    rowSources[4] = [[2, 1 - a / 3], [3, a / 3]];
    rowSources[5] = [[2, 1 - a], [3, a]];
  }

  const src5 = src.params;
  const out: number[] = new Array(TOTAL_PARAMS_8X8).fill(0.0);

  // Summerer vektede kildeverdier for én 8×8-rute i ett plan (offset base5 i 5×5-input).
  const sumFor = (j: number, r8: number, c8: number, base5: number): number => {
    const c5 = colMap[c8];
    let sum = 0.0;
    for (const [r5, wr] of rowSources[r8]) {
      if (wr === 0) continue;
      sum += wr * src5[j * IN5 + base5 + r5 * 5 + c5];
    }
    return sum;
  };

  for (let j = 0; j < H; j++) {
    // Brikkeplan (12 plan à 64 ruter), skalert med pieceScale
    for (let plane = 0; plane < 12; plane++) {
      for (let r8 = 0; r8 < 8; r8++) {
        for (let c8 = 0; c8 < 8; c8++) {
          out[j * IN8 + plane * 64 + r8 * 8 + c8] =
            pieceScale * sumFor(j, r8, c8, plane * 25);
        }
      }
    }

    // Metaverdier (5 verdier, kopieres direkte)
    for (let k = 0; k < 5; k++) {
      out[j * IN8 + META_OFFSET_8X8 + k] = src5[j * IN5 + 300 + k];
    }

    // Gjentakelsesruter (64 ruter, uten pieceScale)
    for (let r8 = 0; r8 < 8; r8++) {
      for (let c8 = 0; c8 < 8; c8++) {
        out[j * IN8 + REP_SQ_OFFSET_8X8 + r8 * 8 + c8] = sumFor(j, r8, c8, 305);
      }
    }

    // Gjentakelsessummer (5 verdier, kopieres direkte)
    for (let k = 0; k < 5; k++) {
      out[j * IN8 + REP_SUMMARY_OFFSET_8X8 + k] = src5[j * IN5 + 330 + k];
    }
  }

  // b1, W2, b2, W3, b3 kopieres uendret
  for (let i = IN5 * H; i < TOTAL_PARAMS; i++) {
    out[IN8 * H + (i - IN5 * H)] = src5[i];
  }

  return { params: out };
}

/** Lager et 8×8-nettverk (842 inntak) fra serialiserte vekter. */
export function createEightByEightNet(weights: SerializedMlpWeights): SizedMlpValueNetwork {
  if (weights.params.length !== TOTAL_PARAMS_8X8) {
    throw new Error(
      `8×8-vekter må ha ${TOTAL_PARAMS_8X8} verdier, fikk ${weights.params.length}`
    );
  }
  const net = new SizedMlpValueNetwork(INPUT_DIM_8X8);
  net.restoreWeights(weights);
  return net;
}

/**
 * Standardinnstillinger for utvidelsen fra 5×5 til 8×8. Valgt etter prøven 17.11.2026 (200 partier per
 * variant og kilde mot kildebotten på 8×8 med 5×5-utsnitt, og mot en hjerne uten vekter): speilet linjekart,
 * fylling av lite trente ruter og dempede brikkesignaler (×0,4) ga best sum (82 % mot M29, 82 % mot
 * hjerne uten vekter). Glidende midt ga ingen sikker gevinst. Kantkopi uten demping ga bare omtrent
 * det samme som hjerne uten vekter. Se plan 010. Andre varianter sendes inn som tredje argument til
 * buildEightByEightStartWeights.
 */
export const EIGHT_EXPANSION_OPTIONS: EightExpandOptions = { fileMap: 'mirror', pieceScale: 0.4 };

/**
 * Lager vektene til en ny 8×8-hjerne fra en 5×5-bot: først fylles lite trente ruter (mot referansen
 * hvis den finnes, ellers bare løperregelen), så utvides brettet med tre rader og tre linjer.
 */
export function buildEightByEightStartWeights(
  sourceWeights: SerializedMlpWeights,
  referenceWeights: SerializedMlpWeights | null,
  options: EightBuildOptions = {}
): { weights: SerializedMlpWeights; filledCount: number } {
  const { fill = true, ...expandOpts } = options;
  const merged: EightExpandOptions = { ...EIGHT_EXPANSION_OPTIONS, ...expandOpts };

  const base = fill
    ? fillUndertrainedColumns5x5(sourceWeights, referenceWeights)
    : { weights: sourceWeights, filled: [] as { plane: number; sq: number }[] };

  return {
    weights: expandWeights5x5To8x8(base.weights, merged),
    filledCount: base.filled.length,
  };
}
