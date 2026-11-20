import { Chess } from 'chess.js';
import {
  createInitial5x5State,
  formatMove5x5,
  type FiveByFiveState,
} from './fiveByFiveEngine';
import { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { selectMoveForLabBot5x5WithDepth } from './depthSearch5x5';
import { selectMoveWith5x5Transfer8x8WithDepth, Move8x8Selection } from './depthSearch8x8';
import {
  createInitial6x6State,
  selectMoveWith5x5Transfer6x6,
  type State6x6,
} from './multiBoardTransferEngine';
import { INPUT_DIM_6X6, selectMoveNative6x6 } from './sixBySixBrain';
import { FEATURE_SET_6X6_DIMS } from './featureSets6x6';
import {
  INPUT_DIM_8X8,
  INPUT_DIM_8X8_V2,
  isNativeNet8x8,
  isNet8x8V2,
  positionKey8x8,
  selectMoveNative8x8WithDepth,
} from './eightByEightBrain';
import { encodeStateForNet8x8 } from './featureSets8x8';

// Gjenbrukt buffer for 6×6-hjerner (478 inntak), så hver trekkvalg slipper ny allokering
const native6x6Input = new Float32Array(Math.max(INPUT_DIM_6X6, FEATURE_SET_6X6_DIMS.D));
// 6MV2-nett (sett D, 1198 inntak) velges også av selectMoveNative6x6
const isNet6x6V2 = (net: { inputDim: number; featureSet?: string }): boolean =>
  net.featureSet === 'D' && net.inputDim === FEATURE_SET_6X6_DIMS.D;
// Gjenbrukt buffer for 8×8-hjerner (842 inntak, 2122 for 8MV2)
const native8x8Input = new Float32Array(Math.max(INPUT_DIM_8X8, INPUT_DIM_8X8_V2));

export type GameBoardFormat = '5x5' | '6x6' | '8x8';

export interface TournamentMove5x5 {
  uci: string;
  from: number;
  to: number;
  moverTurn: 1 | -1;
  valueScore: number;
  boardSnapshot: number[]; // length 25 (5x5), 36 (6x6), or 64 (8x8)
  plyCount: number;
  halfmoveClock: number;
}

/** Maks antall halvtrekk (plies) per brett før partiet stoppes og regnes som remis. */
export const MAX_GAME_PLIES_BY_BOARD: Record<GameBoardFormat, number> = {
  '5x5': 200, // økt fra 100 (18.11.2026): 100 stoppet 35–46 % av partiene mot en svak bot og presset ratingforskjellen sammen
  '6x6': 150,
  '8x8': 200,
};

export function defaultMaxPliesFor(board: GameBoardFormat): number {
  return MAX_GAME_PLIES_BY_BOARD[board];
}

export type GameEndKind =
  | 'checkmate'
  | 'stalemate'
  | 'threefold'
  | 'halfmove100'
  | 'max_plies'
  | 'insufficient'
  | 'other_draw';

export interface PlayGameOptions {
  board: GameBoardFormat;
  whiteNet: MlpValueNetwork;
  blackNet: MlpValueNetwork;
  whiteDepth: number;
  blackDepth: number;
  rng: SeededRandom;
  tempInput: Float32Array;
  tieBreakNoise: number;
  maxPlies: number;
  recordMoves?: boolean;
  /** Bare 5×5: start fra denne stillingen i stedet for standardoppstillingen (Duell «Varierte åpninger»). */
  startState?: FiveByFiveState;
  /** Bare 6×6: start fra denne stillingen (openings6x6.ts). */
  startState6x6?: State6x6;
  /** Bare 8×8: UCI-trekk som spilles fra standardstillingen før partiet (openings8x8.ts). */
  startMoves8x8?: string[];
  /** Antall halvtrekk som allerede er spilt i startState (eller startMoves8x8). Teller med i maxPlies og i ply-nummereringen. */
  startPlies?: number;
}

export interface PlayGameResult {
  result: '1-0' | '0-1' | '1/2-1/2';
  reason: string;
  endKind: GameEndKind;
  plies: number;
  moves: TournamentMove5x5[];
  topCandidatesAtLastMove: { uci: string; score: number; isTerminal: boolean }[];
}

/** Oversetter engine-terminasjonsgrunn (5×5 og 6×6) til norsk tekst for UI. */
export function formatTerminationReason(reason: string): string {
  switch (reason) {
    case 'checkmate':
      return 'Sjakkmatt';
    case 'stalemate':
      return 'Patt (Remis)';
    case 'threefold_repetition':
      return '3× gjentakelse';
    case 'hundred_halfmove_rule':
    case 'fifty_move_rule':
      return '100 halvtrekk uten bondetrekk eller slag (Remis)';
    case 'max_ply_200':
    case 'max_length':
      return 'Maks lengde nådd (Remis)';
    case 'insufficient_material':
      return 'For lite materiell (Remis)';
    default:
      return reason || 'Remis';
  }
}

function endKindFromEngineReason(reason: string): GameEndKind {
  switch (reason) {
    case 'checkmate':
      return 'checkmate';
    case 'stalemate':
      return 'stalemate';
    case 'threefold_repetition':
      return 'threefold';
    case 'hundred_halfmove_rule':
    case 'fifty_move_rule':
      return 'halfmove100';
    case 'max_ply_200':
    case 'max_length':
      return 'max_plies';
    case 'insufficient_material':
      return 'insufficient';
    default:
      return 'other_draw';
  }
}

function endKindFromSelector8x8(reason: string | null): GameEndKind {
  switch (reason) {
    case 'Sjakkmatt':
      return 'checkmate';
    case 'Patt (Remis)':
      return 'stalemate';
    case '3× gjentakelse':
      return 'threefold';
    case '50-trekksregel / Remis':
      return 'halfmove100';
    case 'Utilstrekkelig materiell':
      return 'insufficient';
    default:
      return 'other_draw';
  }
}

/** Ett halvtrekk som er spilt, for visning underveis (Duell «Se partiene»). */
export interface PlyInfo {
  /** Antall halvtrekk spilt til og med dette trekket (1 for det første). */
  ply: number;
  moverTurn: 1 | -1;
  uci: string;
  from: number;
  to: number;
  /** Brettet etter trekket: 25, 36 eller 64 felt avhengig av brettet. */
  boardSnapshot: number[];
  dim: 5 | 6 | 8;
}

/**
 * Spiller ett parti trekk for trekk. Yielder et PlyInfo etter hvert halvtrekk og returnerer
 * PlayGameResult når partiet er slutt. Rekkefølgen på tilfeldighetskall og resultatet er
 * identisk med det playOneGame alltid har gjort (playOneGame kjører denne generatoren til ende).
 */
export function* playGameSteps(o: PlayGameOptions): Generator<PlyInfo, PlayGameResult> {
  if (o.board !== '6x6' && (isNet6x6V2(o.whiteNet) || isNet6x6V2(o.blackNet))) {
    throw new Error('En 6MV2-hjerne (1198 inntak) kan bare spille på 6×6');
  }
  if (
    o.board !== '6x6' &&
    (o.whiteNet.inputDim === INPUT_DIM_6X6 || o.blackNet.inputDim === INPUT_DIM_6X6)
  ) {
    throw new Error('En 6×6-hjerne kan bare spille på 6×6');
  }
  if (
    o.board !== '8x8' &&
    (o.whiteNet.inputDim === INPUT_DIM_8X8 || o.blackNet.inputDim === INPUT_DIM_8X8)
  ) {
    throw new Error('En 8×8-hjerne (842 inntak) kan bare spille på 8×8');
  }
  if (o.board !== '8x8' && (isNet8x8V2(o.whiteNet) || isNet8x8V2(o.blackNet))) {
    throw new Error('En 8MV2-hjerne (2122 inntak) kan bare spille på 8×8');
  }
  const recordMoves = o.recordMoves !== false;
  const moves: TournamentMove5x5[] = [];
  let plies =
    (o.board === '5x5' && o.startState) || (o.board === '6x6' && o.startState6x6) ? (o.startPlies ?? 0) : 0;
  if (o.board === '8x8' && o.startMoves8x8) plies = o.startPlies ?? o.startMoves8x8.length;
  let lastCandidates: { uci: string; score: number; isTerminal: boolean }[] = [];

  let terminal = false;
  let winner: 1 | -1 | 0 | null = null;
  let endKind: GameEndKind = 'other_draw';
  let reason = 'Remis';

  if (o.board === '6x6') {
    let state6 = o.startState6x6 ?? createInitial6x6State();
    while (!state6.isTerminal && plies < o.maxPlies) {
      const moverTurn = state6.turn;
      const activeNet = moverTurn === 1 ? o.whiteNet : o.blackNet;
      const sel = activeNet.inputDim === INPUT_DIM_6X6 || isNet6x6V2(activeNet)
        ? selectMoveNative6x6(state6, activeNet, o.rng, native6x6Input, o.tieBreakNoise)
        : selectMoveWith5x5Transfer6x6(
            state6,
            activeNet,
            o.rng,
            o.tempInput,
            o.tieBreakNoise
          );
      state6 = sel.nextState;
      plies++;
      lastCandidates = sel.allEvaluations.slice(0, 5);
      const snapshot = Array.from(state6.board);
      if (recordMoves) {
        moves.push({
          uci: sel.move.uci,
          from: sel.move.from,
          to: sel.move.to,
          moverTurn,
          valueScore: sel.score,
          boardSnapshot: snapshot,
          plyCount: state6.plyCount,
          halfmoveClock: state6.halfmoveClock,
        });
      }
      yield {
        ply: plies,
        moverTurn,
        uci: sel.move.uci,
        from: sel.move.from,
        to: sel.move.to,
        boardSnapshot: snapshot,
        dim: 6,
      };
    }
    if (state6.isTerminal) {
      terminal = true;
      winner = state6.terminalWinner === 1 || state6.terminalWinner === -1
        ? state6.terminalWinner
        : 0;
      endKind = endKindFromEngineReason(state6.terminationReason);
      reason = formatTerminationReason(state6.terminationReason);
    }
  } else if (o.board === '8x8') {
    const chess = new Chess();
    // Repetisjonsmappen for 8×8-hjerner (842 inntak). Startstillingen teller som én forekomst.
    const repetitionCounts = new Map<string, number>([[positionKey8x8(chess), 1]]);
    // Åpningstrekkene (startMoves8x8) spilles først, og hver stilling de gir teller i repetisjonsmappen.
    for (const uci of o.startMoves8x8 ?? []) {
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length > 4 ? uci[4] : undefined;
      chess.move(promotion ? { from, to, promotion } : { from, to });
      const key = positionKey8x8(chess);
      repetitionCounts.set(key, (repetitionCounts.get(key) || 0) + 1);
    }
    let isTerm = false;
    let termWinner: 1 | -1 | 0 | null = null;
    let termReason: string | null = null;
    while (!isTerm && plies < o.maxPlies) {
      const moverTurn: 1 | -1 = chess.turn() === 'w' ? 1 : -1;
      const activeNet = moverTurn === 1 ? o.whiteNet : o.blackNet;
      const activeDepth = moverTurn === 1 ? o.whiteDepth : o.blackDepth;
      let sel: Move8x8Selection;
      if (isNativeNet8x8(activeNet)) {
        // 842-hjerner og 8MV2 (2122) spiller med botens dybde (D0 eller D1)
        sel = selectMoveNative8x8WithDepth(
          activeDepth,
          chess,
          activeNet,
          o.rng,
          native8x8Input,
          o.tieBreakNoise,
          repetitionCounts,
          encodeStateForNet8x8
        );
      } else {
        sel = selectMoveWith5x5Transfer8x8WithDepth(
          activeDepth,
          chess,
          activeNet,
          o.rng,
          o.tempInput,
          o.tieBreakNoise
        );
      }
      const newKey = positionKey8x8(chess);
      repetitionCounts.set(newKey, (repetitionCounts.get(newKey) || 0) + 1);
      plies++;
      lastCandidates = sel.allEvaluations.slice(0, 5);
      if (recordMoves) {
        moves.push({
          uci: sel.uci,
          from: sel.fromSq,
          to: sel.toSq,
          moverTurn,
          valueScore: sel.score,
          boardSnapshot: sel.boardSnapshot,
          plyCount: plies,
          halfmoveClock: 0,
        });
      }
      isTerm = sel.isTerminal;
      termWinner = sel.terminalWinner;
      termReason = sel.terminationReason;
      yield {
        ply: plies,
        moverTurn,
        uci: sel.uci,
        from: sel.fromSq,
        to: sel.toSq,
        boardSnapshot: sel.boardSnapshot,
        dim: 8,
      };
    }
    if (isTerm) {
      terminal = true;
      winner = termWinner;
      endKind = endKindFromSelector8x8(termReason);
      reason = termReason || 'Remis';
    }
  } else {
    let state = o.startState ?? createInitial5x5State();
    while (!state.isTerminal && plies < o.maxPlies) {
      const moverTurn = state.turn;
      const activeNet = moverTurn === 1 ? o.whiteNet : o.blackNet;
      const depth = moverTurn === 1 ? o.whiteDepth : o.blackDepth;
      const sel = selectMoveForLabBot5x5WithDepth(
        depth,
        state,
        activeNet,
        o.rng,
        o.tempInput,
        o.tieBreakNoise
      );
      state = sel.nextState;
      plies++;
      lastCandidates = sel.allEvaluations.slice(0, 5);
      const uci = formatMove5x5(sel.move);
      const snapshot = Array.from(state.board);
      if (recordMoves) {
        moves.push({
          uci,
          from: sel.move.from,
          to: sel.move.to,
          moverTurn,
          valueScore: sel.score,
          boardSnapshot: snapshot,
          plyCount: state.gamePly,
          halfmoveClock: state.halfmoveClock,
        });
      }
      yield {
        ply: plies,
        moverTurn,
        uci,
        from: sel.move.from,
        to: sel.move.to,
        boardSnapshot: snapshot,
        dim: 5,
      };
    }
    if (state.isTerminal) {
      terminal = true;
      winner = state.terminalWinner === 1 || state.terminalWinner === -1
        ? state.terminalWinner
        : 0;
      endKind = endKindFromEngineReason(state.terminationReason);
      reason = formatTerminationReason(state.terminationReason);
    }
  }

  if (!terminal) {
    // Kun dersom løkken stoppet på maxPlies
    return {
      result: '1/2-1/2',
      reason: `Maks lengde nådd (${o.maxPlies} halvtrekk) – remis`,
      endKind: 'max_plies',
      plies,
      moves,
      topCandidatesAtLastMove: lastCandidates,
    };
  }

  const result: '1-0' | '0-1' | '1/2-1/2' =
    winner === 1 ? '1-0' : winner === -1 ? '0-1' : '1/2-1/2';

  return {
    result,
    reason,
    endKind,
    plies,
    moves,
    topCandidatesAtLastMove: lastCandidates,
  };
}

/**
 * Spiller ett parti fra start til slutt med de frosne nettverkene. Samme logikk brukes av
 * turneringen og av Duell-fanen. Stopper når partiet er avsluttet eller maxPlies er nådd.
 */
export function playOneGame(o: PlayGameOptions): PlayGameResult {
  const gen = playGameSteps(o);
  for (;;) {
    const step = gen.next();
    if (step.done) return step.value;
  }
}
