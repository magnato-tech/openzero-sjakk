import { Chess } from 'chess.js';
import { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { INPUT_DIM_6X6, selectMoveNative6x6 } from './sixBySixBrain';
import {
  INPUT_DIM_8X8,
  INPUT_DIM_8X8_V2,
  isNativeNet8x8,
  positionKey8x8,
  selectMoveNative8x8WithDepth,
} from './eightByEightBrain';
import { encodeStateForNet8x8 } from './featureSets8x8';
import { FEATURE_SET_6X6_DIMS } from './featureSets6x6';
import { selectMoveWith5x5Transfer8x8WithDepth, Move8x8Selection } from './depthSearch8x8';
import { State6x6, selectMoveWith5x5Transfer6x6 } from './multiBoardTransferEngine';
import type { TournamentMove5x5 } from './matchRunner';

// Gjenbrukt buffer for 6×6- og 8×8-hjerner, samme som i matchRunner.ts (6MV2 1198, 8MV2 2122)
const native6x6Input = new Float32Array(Math.max(INPUT_DIM_6X6, FEATURE_SET_6X6_DIMS.D));
const native8x8Input = new Float32Array(Math.max(INPUT_DIM_8X8, INPUT_DIM_8X8_V2));

/** Ett halvtrekk i «Se partiene». Speiler grenene for 6×6 og 8×8 i playOneGame (matchRunner.ts). */
export interface LiveStepOptions {
  whiteNet: MlpValueNetwork;
  blackNet: MlpValueNetwork;
  whiteDepth: number;
  blackDepth: number;
  rng: SeededRandom;
  tempInput: Float32Array;
  tieBreakNoise: number;
}

export interface LiveStepResult {
  move: TournamentMove5x5;
  /** Motoren har avsluttet partiet (matt, patt, remis osv.) */
  isTerminal: boolean;
  terminalWinner: 1 | -1 | 0 | null;
  /** Råtekst fra motoren. Gå gjennom formatTerminationReason før visning. */
  terminationReason: string | null;
  topCandidates: { uci: string; score: number; isTerminal: boolean }[];
}

/**
 * Ett 6×6-halvtrekk. 478-nett bruker den native velgeren, andre nett bruker 5×5-overføringen.
 * Ingen søkedybde på 6×6 (samme som playOneGame).
 */
export function liveStep6x6(
  state: State6x6,
  o: LiveStepOptions
): { nextState: State6x6; step: LiveStepResult } {
  const moverTurn = state.turn;
  const activeNet = moverTurn === 1 ? o.whiteNet : o.blackNet;
  const sel =
    activeNet.inputDim === INPUT_DIM_6X6 || (activeNet.featureSet === 'D' && activeNet.inputDim === FEATURE_SET_6X6_DIMS.D)
      ? selectMoveNative6x6(state, activeNet, o.rng, native6x6Input, o.tieBreakNoise)
      : selectMoveWith5x5Transfer6x6(state, activeNet, o.rng, o.tempInput, o.tieBreakNoise);
  const nextState = sel.nextState;
  return {
    nextState,
    step: {
      move: {
        uci: sel.move.uci,
        from: sel.move.from,
        to: sel.move.to,
        moverTurn,
        valueScore: sel.score,
        boardSnapshot: Array.from(nextState.board),
        plyCount: nextState.plyCount,
        halfmoveClock: nextState.halfmoveClock,
      },
      isTerminal: nextState.isTerminal,
      terminalWinner:
        nextState.terminalWinner === 1 || nextState.terminalWinner === -1 ? nextState.terminalWinner : 0,
      terminationReason: nextState.isTerminal ? nextState.terminationReason : null,
      topCandidates: sel.allEvaluations.slice(0, 5),
    },
  };
}

/**
 * Ett 8×8-halvtrekk. Endrer `chess` og repetisjonsmappen på stedet, som playOneGame gjør.
 * 842-nett spiller med botens dybde (D0 eller D1). Andre nett bruker 5×5-overføringen med søkedybde.
 * `pliesBefore` er antall halvtrekk som allerede er spilt i partiet.
 */
export function liveStep8x8(
  chess: Chess,
  repetitionCounts: Map<string, number>,
  pliesBefore: number,
  o: LiveStepOptions
): LiveStepResult {
  const moverTurn: 1 | -1 = chess.turn() === 'w' ? 1 : -1;
  const activeNet = moverTurn === 1 ? o.whiteNet : o.blackNet;
  const activeDepth = moverTurn === 1 ? o.whiteDepth : o.blackDepth;
  let sel: Move8x8Selection;
  if (isNativeNet8x8(activeNet)) {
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
  return {
    move: {
      uci: sel.uci,
      from: sel.fromSq,
      to: sel.toSq,
      moverTurn,
      valueScore: sel.score,
      boardSnapshot: sel.boardSnapshot,
      plyCount: pliesBefore + 1,
      halfmoveClock: 0,
    },
    isTerminal: sel.isTerminal,
    terminalWinner: sel.terminalWinner === 1 || sel.terminalWinner === -1 ? sel.terminalWinner : 0,
    terminationReason: sel.isTerminal ? sel.terminationReason : null,
    topCandidates: sel.allEvaluations.slice(0, 5),
  };
}
