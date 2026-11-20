/**
 * Ply-søk for 8×8-botene: negamax med alfa-beta og iterativ fordypning (1..ply) på chess.js-brettet.
 *
 * Verdier er fra perspektivet til den som er i trekk i stillingen (negamax-konvensjon):
 * - Terminal stilling: -1 hvis den i trekk er satt matt, 0 ved patt og ved remis (50-trekk,
 *   tre like stillinger, for lite materiell).
 * - Dybde 0 (ikke terminal): nettets vurdering, net.forward(kode(s)), for den som er i trekk.
 * - Ellers: maks over lovlige trekk av −V(etter trekket, d−1).
 *
 * Ved roten brukes samme verdier som D0 og D1 (selectMoveNative8x8 og selectMoveNative8x8Depth1):
 * ply 1 gir nøyaktig D0-scoren, og ply 2 gir nøyaktig D1-scoren. Seier som oppstår fra og med
 * halvtrekk 3 fra roten får et lite tillegg 1e-4 × gjenstående dybde, så en raskere matt foretrekkes.
 *
 * Mattforsvar: finnes det et lovlig trekk som gir umiddelbar matt, velges et slikt tilfeldig (via rng)
 * uten tie-break-støy (for ply 2 og mer, som D1). Ellers velges blant like gode rotvalg med samme
 * støy og uniform tie-break som D0/D1.
 *
 * Tilnærming: repetisjonsmappen som kalleren gir, brukes uendret i alle løvene. Den oppdateres ikke
 * for stillinger dypere enn roten. Inntaket for hvert løv kodes med `encode` (encodeStateForNet8x8).
 *
 * Tidsgrense: avbrytes en dybde (bare etter at dybde 1 er ferdig) når klokken er over `timeLimitMs`.
 * Da brukes beste trekk fra siste fullførte dybde og `timedOut` settes.
 *
 * Brettet: søket bruker chess.move(san)/chess.undo() og setter stillingen tilbake. Det valgte trekket
 * spilles til slutt på `chess`, slik D0 og D1 gjør.
 */

import { Chess } from 'chess.js';
import type { Square } from 'chess.js';
import type { PlayerColor } from './fiveByFiveEngine';
import { algebraicToSquare8x8, extractInt8Board8x8FromChess } from './multiBoardTransferEngine';
import type { MlpValueNetwork } from './mlpNetwork';
import type { SeededRandom } from './prng';
import {
  INPUT_DIM_8X8,
  INPUT_DIM_8X8_V2,
  encodeState8x8ToTensor,
  isNet8x8V2,
  selectMoveNative8x8,
} from './eightByEightBrain';
import type { EncodeNet8x8 } from './eightByEightBrain';
import { orderMovesForcedFirst } from './moveOrdering8x8';
import type { TrusselModus8x8 } from './moveOrdering8x8';

/** Resultat i samme form som D0/D1 (selectMoveNative8x8). */
export type Select8x8 = ReturnType<typeof selectMoveNative8x8>;

export interface PlySelection8x8 extends Select8x8 {
  depthReached: number;
  timedOut: boolean;
  nodes: number;
}

/** Seier etter dette antall halvtrekk fra roten (0-basert: ply 2 = tredje halvtrekk) får tillegg. */
const MATE_BONUS_FROM_PLY = 2;
const MATE_BONUS_PER_DEPTH = 1e-4;
/** Trekkrekkefølge: forvandlinger kommer etter slag, men før resten. */
const PROMO_ORDER_BONUS = 50;

const VICTIM_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ATTACKER_VALUE: Record<string, number> = { N: 3, B: 3, R: 5, Q: 9, K: 10 };

/** Valg for trekkrekkefølgen (plan 040, steg 1). Gir bare fart, aldri en annen score. */
export interface PlyOptions8x8 {
  /** Tvungne trekk først i alle noder (moveOrdering8x8). Av gir dagens rekkefølge. */
  forcedFirst?: boolean;
  /** Mattrusseldeteksjon: av, bare ved roten, eller i alle noder. */
  mateThreat?: TrusselModus8x8;
  /** Deteksjon av våre trusler: av, bare ved roten, eller i alle noder. */
  ourThreats?: TrusselModus8x8;
}

/** Standardverdier. Settes etter målingen i src/neuralLab/tests/benchPly8x8.mts. */
export const DEFAULT_PLY_OPTIONS_8X8: Required<PlyOptions8x8> = {
  forcedFirst: true, // på etter bestilling 20.11.2026; målt: ca. 11 % færre noder, men tregere i tid (klassifiseringen bruker chess.js), se plan 040 steg 2
  mateThreat: 'root',
  ourThreats: 'root',
};

interface SearchCtx {
  chess: Chess;
  net: MlpValueNetwork;
  temp: Float32Array;
  encode: EncodeNet8x8;
  repMap: Map<string, number>;
  hasDeadline: boolean;
  deadline: number;
  /** Avbryting er bare lov etter at dybde 1 er fullført. */
  canAbort: boolean;
  aborted: boolean;
  nodes: number;
  forcedFirst: boolean;
  mateThreat: TrusselModus8x8;
  ourThreats: TrusselModus8x8;
}

/** Koder for 842-nett: samme som selectMoveNative8x8 bruker når encodeV2 ikke er gitt. */
const encode842: EncodeNet8x8 = (chess, _net, out, repMap) => {
  encodeState8x8ToTensor(chess, repMap, out, 0);
};

/** Remis som ikke er patt: 50-trekksregelen, utilstrekkelig materiell og tre like stillinger. */
function isDrawNode(chess: Chess): boolean {
  return chess.isDrawByFiftyMoves() || chess.isInsufficientMaterial() || chess.isThreefoldRepetition();
}

/**
 * Sorteringsnøkkel for trekkrekkefølgen. Slag først (MVV-LVA: verdi på det slåtte brikken minus
 * verdi på slagbrikken), så forvandlinger, så resten. Leser SAN-strengen og brettet, uten verbose-trekk.
 */
function orderKey(chess: Chess, san: string): number {
  let key = san.includes('=') ? PROMO_ORDER_BONUS : 0;
  if (san.includes('x')) {
    const squares = san.match(/[a-h][1-8]/g);
    const target = squares ? squares[squares.length - 1] : '';
    const victimPiece = chess.get(target as Square);
    // En passant: målruten er tom, og det slåtte brikken er en bonde
    const victim = victimPiece ? VICTIM_VALUE[victimPiece.type] : 1;
    const attacker = ATTACKER_VALUE[san[0]] ?? 1;
    key += 100 + victim * 10 - attacker;
  }
  return key;
}

/** Lovlige trekk som SAN-strenger, sortert etter orderKey (slag og forvandlinger først). */
function orderedMoves(chess: Chess): string[] {
  const keyed = chess.moves().map((san) => ({ san, key: orderKey(chess, san) }));
  keyed.sort((a, b) => b.key - a.key);
  return keyed.map((k) => k.san);
}

/** Nettets verdi for stillingen i ctx.chess, for den som er i trekk. */
function leafValue(ctx: SearchCtx): number {
  ctx.encode(ctx.chess, ctx.net, ctx.temp, ctx.repMap);
  return ctx.net.forward(ctx.temp, 0, false);
}

/**
 * Negamax med alfa-beta. Returnerer verdien for den som er i trekk i ctx.chess. `ply` er antall
 * halvtrekk fra roten til stillingen. Stillingen settes tilbake før funksjonen returnerer.
 */
function negamax(ctx: SearchCtx, d: number, ply: number, alpha: number, beta: number): number {
  ctx.nodes++;
  if (ctx.canAbort && ctx.hasDeadline && performance.now() >= ctx.deadline) {
    ctx.aborted = true;
  }
  if (ctx.aborted) return 0;

  const chess = ctx.chess;
  if (chess.moves().length === 0) return chess.inCheck() ? -1 : 0;
  if (isDrawNode(chess)) return 0;
  if (d === 0) return leafValue(ctx);

  let best = -Infinity;
  const rekkefolge = ctx.forcedFirst
    ? orderMovesForcedFirst(chess, { prevBestSan: null, mateThreat: ctx.mateThreat, ourThreats: ctx.ourThreats, isRoot: false })
    : orderedMoves(chess);
  for (const san of rekkefolge) {
    chess.move(san);
    let v = -negamax(ctx, d - 1, ply + 1, -beta, -alpha);
    // Matt-trekk har «#» i SAN. Seieren gir tillegg fra halvtrekk 3 fra roten.
    const givesMate = san.endsWith('#');
    chess.undo();
    if (ctx.aborted) return 0;
    if (givesMate && ply >= MATE_BONUS_FROM_PLY) v += MATE_BONUS_PER_DEPTH * d;
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * Ply-velger for 8×8-botene. Gir samme score som D0 for ply 1 og samme som D1 for ply 2 ved roten.
 * Spiller det valgte trekket på `chess`, slik selectMoveNative8x8 og selectMoveNative8x8Depth1 gjør.
 *
 * `encode` er koderen for inntaket (encodeStateForNet8x8). Den kan utelates for 842-nett.
 * `timeLimitMs` er valgfri. Dybde 1 avbrytes aldri.
 * `options` styrer trekkrekkefølgen. Med forcedFirst av brukes dagens rekkefølge uendret.
 * Rekkefølgen endrer aldri scorene: ved roten brukes fullt vindu, og alle rottrekk får nøyaktig score.
 */
export function selectMoveForBotPly8x8(
  chess: Chess,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  ply: number,
  tieBreakNoise: number,
  repetitionCounts: Map<string, number>,
  encode?: EncodeNet8x8,
  timeLimitMs?: number,
  options?: PlyOptions8x8
): PlySelection8x8 {
  const forcedFirst = options?.forcedFirst ?? DEFAULT_PLY_OPTIONS_8X8.forcedFirst;
  const mateThreat = options?.mateThreat ?? DEFAULT_PLY_OPTIONS_8X8.mateThreat;
  const ourThreats = options?.ourThreats ?? DEFAULT_PLY_OPTIONS_8X8.ourThreats;
  const v2 = isNet8x8V2(net);
  if (!v2 && net.inputDim !== INPUT_DIM_8X8) {
    throw new Error('selectMoveForBotPly8x8 krever en 8×8-hjerne (842 eller 2122 inntak)');
  }
  if (v2 && !encode) {
    throw new Error('8MV2-nett (2122 inntak) krever koderen for inntakssett D');
  }
  if (tempInput.length < (v2 ? INPUT_DIM_8X8_V2 : INPUT_DIM_8X8)) {
    throw new Error('tempInput er for kort for 8×8-hjernen');
  }

  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) {
    throw new Error('Ingen lovlige trekk i 8x8-stillingen');
  }
  const moverTurn: PlayerColor = chess.turn() === 'w' ? 1 : -1;
  const maxPly = Math.max(1, Math.floor(ply));
  const start = performance.now();

  const ctx: SearchCtx = {
    chess,
    net,
    temp: tempInput,
    encode: encode ?? encode842,
    repMap: repetitionCounts,
    hasDeadline: timeLimitMs !== undefined,
    deadline: start + (timeLimitMs ?? 0),
    canAbort: false,
    aborted: false,
    nodes: 0,
    forcedFirst,
    mateThreat,
    ourThreats,
  };

  // Rotklassifisering, som D0/D1: terminal etter trekket (isGameOver) og matt (isCheckmate)
  const isTerm: boolean[] = new Array(legal.length);
  const isMate: boolean[] = new Array(legal.length);
  for (let i = 0; i < legal.length; i++) {
    chess.move(legal[i]);
    isTerm[i] = chess.isGameOver();
    isMate[i] = chess.isCheckmate();
    chess.undo();
  }
  const mateIdx: number[] = [];
  for (let i = 0; i < legal.length; i++) {
    if (isMate[i]) mateIdx.push(i);
  }

  // Rotverdier per dybde. Ved roten brukes fullt vindu, så alle rottrekk får nøyaktig score.
  let scores: number[] = [];
  let completedDepth = 0;
  for (let d = 1; d <= maxPly; d++) {
    ctx.canAbort = completedDepth >= 1;
    const dScores: number[] = new Array(legal.length);
    // Rotrekkenes rekkefølge. Påvirker bare hvilket trekk som undersøkes først, ikke scorene.
    let rootOrder: number[] = legal.map((_, i) => i);
    if (forcedFirst) {
      let prevBestSan: string | null = null;
      if (d > 1) {
        let bi = 0;
        for (let i = 1; i < scores.length; i++) if (scores[i] > scores[bi]) bi = i;
        prevBestSan = legal[bi].san;
      }
      const sanIdx = new Map<string, number>(legal.map((m, i) => [m.san, i] as const));
      rootOrder = orderMovesForcedFirst(chess, { prevBestSan, mateThreat, ourThreats, isRoot: true }).map(
        (san) => sanIdx.get(san) as number
      );
    }
    for (const i of rootOrder) {
      chess.move(legal[i]);
      // Rotverdi: −V(etter trekket, d−1). Terminal etter trekket gir +1 ved matt og 0 ved remis.
      dScores[i] = -negamax(ctx, d - 1, 1, -Infinity, Infinity);
      chess.undo();
      if (ctx.aborted) break;
    }
    if (ctx.aborted) break;
    scores = dScores;
    completedDepth = d;
  }

  let chosenIdx: number;
  if (mateIdx.length > 0 && maxPly >= 2) {
    // Mattforsvar/mattangrep: ingen støy, uniform blant matttrekkene (som D1).
    chosenIdx = mateIdx[rng.nextInt(mateIdx.length)];
  } else {
    // Samme tie-break som D0: støy kun på ikke-terminale rotvalg.
    let bestScore = -Infinity;
    const noisy = scores.map((sc, i) => {
      const jitter = tieBreakNoise > 0 && !isTerm[i] ? (rng.nextFloat() - 0.5) * 2 * tieBreakNoise : 0;
      const v = sc + jitter;
      if (v > bestScore) bestScore = v;
      return v;
    });
    const candidates: number[] = [];
    for (let i = 0; i < noisy.length; i++) {
      if (Math.abs(noisy[i] - bestScore) <= 1e-6) candidates.push(i);
    }
    chosenIdx = candidates[rng.nextInt(candidates.length)];
  }

  // Utfør valgt trekk på chess-instansen (som D0/D1)
  const chosen = legal[chosenIdx];
  chess.move(chosen);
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

  const allEvaluations = legal
    .map((m, i) => ({
      uci: `${m.from}${m.to}${m.promotion || ''}`,
      score: scores[i],
      isTerminal: isTerm[i],
    }))
    .sort((a, b) => b.score - a.score);

  return {
    uci: `${chosen.from}${chosen.to}${chosen.promotion || ''}`,
    san: chosen.san,
    fromSq: algebraicToSquare8x8(chosen.from),
    toSq: algebraicToSquare8x8(chosen.to),
    score: scores[chosenIdx],
    boardSnapshot: Array.from(finalBoard),
    isTerminal,
    terminalWinner,
    terminationReason,
    allEvaluations,
    depthReached: completedDepth,
    timedOut: ctx.aborted,
    nodes: ctx.nodes,
  };
}
