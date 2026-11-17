import { Chess } from 'chess.js';
import {
  State5x5,
  PIECE_NONE,
  PIECE_PAWN,
  PIECE_KNIGHT,
  PIECE_BISHOP,
  PIECE_ROOK,
  PIECE_QUEEN,
  PIECE_KING,
  PlayerColor,
  STATE_INPUT_DIM,
  createInitial5x5State,
  generateLegalMoves,
  applyMove5x5,
  encodeStateToTensor,
  formatMove5x5,
  isInsufficientMaterial,
} from './fiveByFiveEngine';
import { MlpValueNetwork, TOTAL_PARAMS } from './mlpNetwork';
import { SeededRandom } from './prng';
import { LabTournamentBot, selectMoveForLabBot5x5, getBotBrainFormat } from './labTournamentBots';
import { BotBrainConfig, BotProfile } from '../types/bot';

export type TournamentBoardFormat = '5x5' | '6x6' | '8x8';

export interface BoardFormatMetadata {
  id: TournamentBoardFormat;
  label: string;
  shortLabel: string;
  boardSize: 5 | 6 | 8;
  numSquares: 25 | 36 | 64;
  subtitle: string;
  transferDescription: string;
}

export const TOURNAMENT_BOARD_FORMATS: BoardFormatMetadata[] = [
  {
    id: '5x5',
    label: '5×5 Minisjakk (Direkte GenM)',
    shortLabel: '5×5 Brett',
    boardSize: 5,
    numSquares: 25,
    subtitle: 'Gardner 5×5 (25 ruter) — 1-til-1 med nettverkets 335 innganger',
    transferDescription:
      'GenM-hjernen evaluerer hele 5×5-brettet direkte i ett 5×5-nettverkskall (335 input-neuroner).',
  },
  {
    id: '6x6',
    label: '6×6 Overføringsbrett (Ny!)',
    shortLabel: '6×6 Brett',
    boardSize: 6,
    numSquares: 36,
    subtitle: '36 ruter (a1–f6) — Første steg for å teste kunnskapsoverføring fra 5×5',
    transferDescription:
      'GenM-hjernen tar med seg sin 5×5-kunnskap ved å skanne de 4 overlappende 5×5-kvadrantene + kongevinduet på 6×6-brettet.',
  },
  {
    id: '8x8',
    label: '8×8 Ordinær Sjakk (Ny!)',
    shortLabel: '8×8 Sjakk',
    boardSize: 8,
    numSquares: 64,
    subtitle: 'Fullt 8×8 sjakkbrett (64 ruter) — Rullende 5×5-oppmerksomhetsvinduer',
    transferDescription:
      'GenM-hjernen projiserer 5×5-fokusvinduer rundt trekkets målrute, sentrum og kongene for å overføre 5×5-mønstre til 8×8.',
  },
];

/**
 * Kopierer og pakker «hjernen» fra en valgt GenM-bot (LabTournamentBot) over til en BotBrainConfig
 * som kan lagres på en bot i «Mine botter».
 */
export function buildBrainConfigFromGenMBot(sourceBot: LabTournamentBot): BotBrainConfig {
  return {
    sourceBotId: sourceBot.id,
    sourceMTag: sourceBot.mTag,
    modelVersionId: sourceBot.modelVersionId,
    sourceGenerationIndex: sourceBot.generationIndex,
    sourceCalibratedElo: Math.round(sourceBot.initialLabElo),
    weights: {
      params: [...sourceBot.weights.params],
    },
    weightsChecksum: sourceBot.weightsChecksum,
    weightNormL2: sourceBot.weightNormL2,
    optimizerSteps: sourceBot.optimizerSteps,
    trainingGames: sourceBot.trainingGames,
    holdOutProbeScore: sourceBot.holdOutProbeScore,
    assignedAtIso: new Date().toISOString(),
  };
}

/**
 * Finner den GenM-botten som gir en ønsket ratingoppgradering (f.eks. +2 ratingpoeng)
 * over nåværende rating.
 */
export function findNextUpgradeGenMBot(
  currentElo: number,
  labBots: LabTournamentBot[],
  targetDelta: number = 2
): LabTournamentBot | null {
  if (labBots.length === 0) return null;
  const targetElo = Math.round(currentElo + targetDelta);
  const higherBots = [...labBots]
    .filter((b) => Math.round(b.initialLabElo) > Math.round(currentElo))
    .sort((a, b) => {
      const distA = Math.abs(Math.round(a.initialLabElo) - targetElo);
      const distB = Math.abs(Math.round(b.initialLabElo) - targetElo);
      if (distA !== distB) return distA - distB;
      return a.initialLabElo - b.initialLabElo;
    });

  if (higherBots.length > 0) {
    return higherBots[0];
  }
  // Hvis botten allerede er på høyeste nivå, returner høyest rangerte GenM-bot
  return [...labBots].sort((a, b) => b.initialLabElo - a.initialLabElo)[0] || null;
}

// ============================================================================
// 6×6 SJAKKMOTOR (36 ruter, a1–f6) FOR KUNNSKAPSOVERFØRING FRA 5×5
// ============================================================================

export interface Move6x6 {
  from: number; // 0..35
  to: number; // 0..35
  piece: number; // 1..6
  captured: number; // 0..5
  promotion: number; // 0 eller 2..5
  uci: string;
}

export interface State6x6 {
  board: Int8Array; // lengde 36
  turn: PlayerColor; // 1 = Hvit, -1 = Svart
  halfmoveClock: number;
  plyCount: number;
  positionKey: string;
  repetitionCounts: Map<string, number>;
  isTerminal: boolean;
  terminationReason:
    | 'ongoing'
    | 'checkmate'
    | 'stalemate'
    | 'threefold_repetition'
    | 'fifty_move_rule'
    | 'max_length'
    | 'insufficient_material';
  terminalWinner: PlayerColor | 0 | null;
  prevPositionRepeated?: boolean; // om stillingen før trekket hadde forekommet før (speiler 5×5-motoren)
}

const FILES_6 = ['a', 'b', 'c', 'd', 'e', 'f'];
const PROMO_CHARS: Record<number, string> = {
  [PIECE_KNIGHT]: 'n',
  [PIECE_BISHOP]: 'b',
  [PIECE_ROOK]: 'r',
  [PIECE_QUEEN]: 'q',
};

export function squareToAlgebraic6x6(sq: number): string {
  const col = sq % 6;
  const row = Math.floor(sq / 6);
  return `${FILES_6[col]}${row + 1}`;
}

export function computePositionKey6x6(board: Int8Array, turn: PlayerColor): string {
  let s = turn === 1 ? 'W6:' : 'B6:';
  for (let i = 0; i < 36; i++) {
    const v = board[i];
    s += v >= 0 ? `+${v}` : `${v}`;
  }
  return s;
}

export function createInitial6x6State(): State6x6 {
  const board = new Int8Array(36);
  // Hvit rad 1 (0..5): R, N, B, Q, K, B (slik at alle 6 brikketyper fra 5x5-nettverket er i spill!)
  board[0] = PIECE_ROOK;
  board[1] = PIECE_KNIGHT;
  board[2] = PIECE_BISHOP;
  board[3] = PIECE_QUEEN;
  board[4] = PIECE_KING;
  board[5] = PIECE_BISHOP;
  // Hvite bønder a2–f2 (6..11)
  for (let c = 0; c < 6; c++) {
    board[6 + c] = PIECE_PAWN;
  }
  // Svarte bønder a5–f5 (24..29)
  for (let c = 0; c < 6; c++) {
    board[24 + c] = -PIECE_PAWN;
  }
  // Svart rad 6 (30..35): r, n, b, q, k, b
  board[30] = -PIECE_ROOK;
  board[31] = -PIECE_KNIGHT;
  board[32] = -PIECE_BISHOP;
  board[33] = -PIECE_QUEEN;
  board[34] = -PIECE_KING;
  board[35] = -PIECE_BISHOP;

  const turn: PlayerColor = 1;
  const key = computePositionKey6x6(board, turn);
  const reps = new Map<string, number>();
  reps.set(key, 1);

  return {
    board,
    turn,
    halfmoveClock: 0,
    plyCount: 0,
    positionKey: key,
    repetitionCounts: reps,
    prevPositionRepeated: false,
    isTerminal: false,
    terminationReason: 'ongoing',
    terminalWinner: null,
  };
}

const KNIGHT_DELTAS = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];

const KING_DELTAS = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

const BISHOP_DIRS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const ROOK_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

export function isSquareAttacked6x6(
  board: Int8Array,
  targetSq: number,
  byColor: PlayerColor
): boolean {
  const tr = Math.floor(targetSq / 6);
  const tc = targetSq % 6;

  // 1. Bondetrusler
  const pawnSourceRow = byColor === 1 ? tr - 1 : tr + 1;
  if (pawnSourceRow >= 0 && pawnSourceRow < 6) {
    for (const dc of [-1, 1]) {
      const pc = tc + dc;
      if (pc >= 0 && pc < 6) {
        if (board[pawnSourceRow * 6 + pc] === byColor * PIECE_PAWN) {
          return true;
        }
      }
    }
  }

  // 2. Springertrusler
  for (const [dr, dc] of KNIGHT_DELTAS) {
    const r = tr + dr;
    const c = tc + dc;
    if (r >= 0 && r < 6 && c >= 0 && c < 6) {
      if (board[r * 6 + c] === byColor * PIECE_KNIGHT) return true;
    }
  }

  // 3. Kongetrusler
  for (const [dr, dc] of KING_DELTAS) {
    const r = tr + dr;
    const c = tc + dc;
    if (r >= 0 && r < 6 && c >= 0 && c < 6) {
      if (board[r * 6 + c] === byColor * PIECE_KING) return true;
    }
  }

  // 4. Diagonaler (Løper / Dronning)
  for (const [dr, dc] of BISHOP_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (r >= 0 && r < 6 && c >= 0 && c < 6) {
      const p = board[r * 6 + c];
      if (p !== PIECE_NONE) {
        if (p === byColor * PIECE_BISHOP || p === byColor * PIECE_QUEEN) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // 5. Linjer/rader (Tårn / Dronning)
  for (const [dr, dc] of ROOK_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (r >= 0 && r < 6 && c >= 0 && c < 6) {
      const p = board[r * 6 + c];
      if (p !== PIECE_NONE) {
        if (p === byColor * PIECE_ROOK || p === byColor * PIECE_QUEEN) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  return false;
}

export function isKingInCheck6x6(board: Int8Array, color: PlayerColor): boolean {
  const kingVal = color * PIECE_KING;
  let kingSq = -1;
  for (let i = 0; i < 36; i++) {
    if (board[i] === kingVal) {
      kingSq = i;
      break;
    }
  }
  if (kingSq === -1) return true;
  const enemy: PlayerColor = color === 1 ? -1 : 1;
  return isSquareAttacked6x6(board, kingSq, enemy);
}

export function generateLegalMoves6x6(state: State6x6): Move6x6[] {
  const { board, turn } = state;
  const pseudo: Move6x6[] = [];

  for (let sq = 0; sq < 36; sq++) {
    const raw = board[sq];
    if (raw === PIECE_NONE || (turn === 1 ? raw < 0 : raw > 0)) continue;

    const piece = Math.abs(raw);
    const r = Math.floor(sq / 6);
    const c = sq % 6;

    if (piece === PIECE_PAWN) {
      const forwardRow = turn === 1 ? r + 1 : r - 1;
      const isPromo = turn === 1 ? forwardRow === 5 : forwardRow === 0;
      if (forwardRow >= 0 && forwardRow < 6) {
        const fwdSq = forwardRow * 6 + c;
        if (board[fwdSq] === PIECE_NONE) {
          if (isPromo) {
            for (const pr of [PIECE_QUEEN, PIECE_ROOK, PIECE_BISHOP, PIECE_KNIGHT]) {
              pseudo.push({
                from: sq,
                to: fwdSq,
                piece,
                captured: 0,
                promotion: pr,
                uci: `${squareToAlgebraic6x6(sq)}${squareToAlgebraic6x6(fwdSq)}${PROMO_CHARS[pr]}`,
              });
            }
          } else {
            pseudo.push({
              from: sq,
              to: fwdSq,
              piece,
              captured: 0,
              promotion: 0,
              uci: `${squareToAlgebraic6x6(sq)}${squareToAlgebraic6x6(fwdSq)}`,
            });
          }
        }

        for (const dc of [-1, 1]) {
          const tc = c + dc;
          if (tc >= 0 && tc < 6) {
            const capSq = forwardRow * 6 + tc;
            const targetVal = board[capSq];
            if (targetVal !== PIECE_NONE && (turn === 1 ? targetVal < 0 : targetVal > 0)) {
              const capPiece = Math.abs(targetVal);
              if (capPiece !== PIECE_KING) {
                if (isPromo) {
                  for (const pr of [PIECE_QUEEN, PIECE_ROOK, PIECE_BISHOP, PIECE_KNIGHT]) {
                    pseudo.push({
                      from: sq,
                      to: capSq,
                      piece,
                      captured: capPiece,
                      promotion: pr,
                      uci: `${squareToAlgebraic6x6(sq)}${squareToAlgebraic6x6(capSq)}${PROMO_CHARS[pr]}`,
                    });
                  }
                } else {
                  pseudo.push({
                    from: sq,
                    to: capSq,
                    piece,
                    captured: capPiece,
                    promotion: 0,
                    uci: `${squareToAlgebraic6x6(sq)}${squareToAlgebraic6x6(capSq)}`,
                  });
                }
              }
            }
          }
        }
      }
    } else if (piece === PIECE_KNIGHT || piece === PIECE_KING) {
      const deltas = piece === PIECE_KNIGHT ? KNIGHT_DELTAS : KING_DELTAS;
      for (const [dr, dc] of deltas) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < 6 && nc >= 0 && nc < 6) {
          const toSq = nr * 6 + nc;
          const targetVal = board[toSq];
          if (targetVal === PIECE_NONE || (turn === 1 ? targetVal < 0 : targetVal > 0)) {
            const capPiece = Math.abs(targetVal);
            if (capPiece !== PIECE_KING) {
              pseudo.push({
                from: sq,
                to: toSq,
                piece,
                captured: capPiece,
                promotion: 0,
                uci: `${squareToAlgebraic6x6(sq)}${squareToAlgebraic6x6(toSq)}`,
              });
            }
          }
        }
      }
    } else {
      const dirs =
        piece === PIECE_BISHOP
          ? BISHOP_DIRS
          : piece === PIECE_ROOK
          ? ROOK_DIRS
          : QUEEN_DIRS;
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < 6 && nc >= 0 && nc < 6) {
          const toSq = nr * 6 + nc;
          const targetVal = board[toSq];
          if (targetVal === PIECE_NONE) {
            pseudo.push({
              from: sq,
              to: toSq,
              piece,
              captured: 0,
              promotion: 0,
              uci: `${squareToAlgebraic6x6(sq)}${squareToAlgebraic6x6(toSq)}`,
            });
          } else {
            if (turn === 1 ? targetVal < 0 : targetVal > 0) {
              const capPiece = Math.abs(targetVal);
              if (capPiece !== PIECE_KING) {
                pseudo.push({
                  from: sq,
                  to: toSq,
                  piece,
                  captured: capPiece,
                  promotion: 0,
                  uci: `${squareToAlgebraic6x6(sq)}${squareToAlgebraic6x6(toSq)}`,
                });
              }
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    }
  }

  // Filtrer ut trekk som etterlater egen konge i sjakk
  const legal: Move6x6[] = [];
  const scratch = new Int8Array(board);
  for (const mv of pseudo) {
    const origFrom = scratch[mv.from];
    const origTo = scratch[mv.to];
    scratch[mv.to] = mv.promotion ? turn * mv.promotion : origFrom;
    scratch[mv.from] = PIECE_NONE;
    if (!isKingInCheck6x6(scratch, turn)) {
      legal.push(mv);
    }
    scratch[mv.from] = origFrom;
    scratch[mv.to] = origTo;
  }

  return legal;
}

export function applyMove6x6(state: State6x6, move: Move6x6): State6x6 {
  const nextBoard = new Int8Array(state.board);
  const mover = state.turn;
  const nextTurn: PlayerColor = mover === 1 ? -1 : 1;

  nextBoard[move.to] = move.promotion ? mover * move.promotion : nextBoard[move.from];
  nextBoard[move.from] = PIECE_NONE;

  const isIrreversible = move.piece === PIECE_PAWN || move.captured !== 0;
  const nextHalfmoveClock = isIrreversible ? 0 : state.halfmoveClock + 1;
  const nextPlyCount = state.plyCount + 1;
  const nextKey = computePositionKey6x6(nextBoard, nextTurn);

  const nextReps = isIrreversible
    ? new Map<string, number>()
    : new Map<string, number>(state.repetitionCounts);
  const newOcc = (nextReps.get(nextKey) || 0) + 1;
  nextReps.set(nextKey, newOcc);
  const prevPositionRepeated = !isIrreversible && (state.repetitionCounts.get(state.positionKey) || 0) >= 2;

  const tempNextState: State6x6 = {
    board: nextBoard,
    turn: nextTurn,
    halfmoveClock: nextHalfmoveClock,
    plyCount: nextPlyCount,
    positionKey: nextKey,
    repetitionCounts: nextReps,
    prevPositionRepeated,
    isTerminal: false,
    terminationReason: 'ongoing',
    terminalWinner: null,
  };

  const oppLegal = generateLegalMoves6x6(tempNextState);
  if (oppLegal.length === 0) {
    tempNextState.isTerminal = true;
    if (isKingInCheck6x6(nextBoard, nextTurn)) {
      tempNextState.terminationReason = 'checkmate';
      tempNextState.terminalWinner = mover;
    } else {
      tempNextState.terminationReason = 'stalemate';
      tempNextState.terminalWinner = 0;
    }
  } else if (isInsufficientMaterial(nextBoard)) {
    tempNextState.isTerminal = true;
    tempNextState.terminationReason = 'insufficient_material';
    tempNextState.terminalWinner = 0;
  } else if (newOcc >= 3) {
    tempNextState.isTerminal = true;
    tempNextState.terminationReason = 'threefold_repetition';
    tempNextState.terminalWinner = 0;
  } else if (nextHalfmoveClock >= 100) {
    tempNextState.isTerminal = true;
    tempNextState.terminationReason = 'fifty_move_rule';
    tempNextState.terminalWinner = 0;
  } else if (nextPlyCount >= 200) {
    tempNextState.isTerminal = true;
    tempNextState.terminationReason = 'max_length';
    tempNextState.terminalWinner = 0;
  }

  return tempNextState;
}

/**
 * Koder et 5×5-utsnitt fra et større brett (6×6 eller 8×8) direkte inn i
 * den 335-dimensjonale input-tensoren til GenM-hjernens MlpValueNetwork.
 * Brikker som står rett utenfor 5×5-vinduet projiseres svakt (0.35) inn på ytterkanten
 * av 5×5-vinduet slik at nettverket aldri blir «blindt» for brikker på nabofeltet!
 */
export function encodeSubwindowTo5x5Tensor(
  fullBoard: Int8Array,
  boardSize: number,
  rowOffset: number,
  colOffset: number,
  turn: PlayerColor,
  halfmoveClock: number,
  plyCount: number,
  repetitionCount: number,
  outBuffer: Float32Array
): void {
  for (let i = 0; i < STATE_INPUT_DIM; i++) {
    outBuffer[i] = 0.0;
  }

  // 1. Eksakte brikker inne i 5×5-vinduet [rowOffset..rowOffset+4, colOffset..colOffset+4]
  for (let r = 0; r < 5; r++) {
    const br = rowOffset + r;
    for (let c = 0; c < 5; c++) {
      const bc = colOffset + c;
      const p = fullBoard[br * boardSize + bc];
      if (p === PIECE_NONE) continue;
      const planeIdx = p > 0 ? p - 1 : 6 + (Math.abs(p) - 1);
      const sq5 = r * 5 + c;
      outBuffer[planeIdx * 25 + sq5] = 1.0;
    }
  }

  // 2. Rand-projeksjon (kantbevissthet): Brikker utenfor 5×5-utsnittet projiseres til nærmeste kantrute i 5×5-vinduet
  // med vekt 0.45 dersom kantruten i dette brikkeplanet ikke allerede er 1.0.
  // Dette gjør at 5×5-nettverket også merker om en brikke på rad 6 / linje f–h ble slått eller truer inn i vinduet!
  for (let br = 0; br < boardSize; br++) {
    for (let bc = 0; bc < boardSize; bc++) {
      if (
        br >= rowOffset &&
        br < rowOffset + 5 &&
        bc >= colOffset &&
        bc < colOffset + 5
      ) {
        continue;
      }
      const p = fullBoard[br * boardSize + bc];
      if (p === PIECE_NONE) continue;
      const clampedR = Math.max(0, Math.min(4, br - rowOffset));
      const clampedC = Math.max(0, Math.min(4, bc - colOffset));
      const sq5 = clampedR * 5 + clampedC;
      const planeIdx = p > 0 ? p - 1 : 6 + (Math.abs(p) - 1);
      const idx = planeIdx * 25 + sq5;
      outBuffer[idx] = Math.min(1.0, outBuffer[idx] + 0.45);
    }
  }

  // 3. Metadata-kanaler [300..304]
  outBuffer[300] = turn === 1 ? 1.0 : -1.0;
  outBuffer[301] = Math.min(1.0, halfmoveClock / 100.0);
  outBuffer[302] = Math.min(1.0, plyCount / 200.0);
  outBuffer[303] = repetitionCount >= 2 ? 1.0 : 0.0;
  outBuffer[304] = repetitionCount >= 3 ? 1.0 : 0.0;
}

/**
 * Evaluerer en 6×6-stilling etter et trekk ved å kjøre GenM-bottens 5×5 MlpValueNetwork
 * over de 4 overlappende 5×5-kvadrantene som dekker hele 6×6-brettet, med ekstra vekt på
 * kvadranten der trekket landet.
 */
export function evaluate6x6StateWith5x5Brain(
  stateAfterMove: State6x6,
  moveTargetSq: number,
  net: MlpValueNetwork,
  tempInput: Float32Array
): number {
  const targetRow = Math.floor(moveTargetSq / 6);
  const targetCol = moveTargetSq % 6;
  const repCount = stateAfterMove.repetitionCounts.get(stateAfterMove.positionKey) || 1;

  const quadrants: [number, number][] = [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ];

  let weightedSum = 0.0;
  let totalWeight = 0.0;

  for (const [rOff, cOff] of quadrants) {
    encodeSubwindowTo5x5Tensor(
      stateAfterMove.board,
      6,
      rOff,
      cOff,
      stateAfterMove.turn,
      stateAfterMove.halfmoveClock,
      stateAfterMove.plyCount,
      repCount,
      tempInput
    );
    // Sett fra spilleren som nettopp gjorde trekket er verdien -V(s_next)
    const valForMover = -net.forward(tempInput, 0, false);
    const containsTarget =
      targetRow >= rOff &&
      targetRow < rOff + 5 &&
      targetCol >= cOff &&
      targetCol < cOff + 5;
    const w = containsTarget ? 1.5 : 1.0;
    weightedSum += w * valForMover;
    totalWeight += w;
  }

  return weightedSum / totalWeight;
}

/**
 * 1-ply trekkvelger på 6×6-brettet som bruker GenM-hjernens 5×5-kunnskapsoverføring.
 */
export function selectMoveWith5x5Transfer6x6(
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
      rawScore = evaluate6x6StateWith5x5Brain(next, m.to, net, tempInput);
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

// ============================================================================
// 8×8 ORDINÆR SJAKK MED 5×5 KUNNSKAPSOVERFØRING (MULTI-WINDOW PROJECTION)
// ============================================================================

const PIECE_CHAR_TO_CODE: Record<string, number> = {
  p: PIECE_PAWN,
  n: PIECE_KNIGHT,
  b: PIECE_BISHOP,
  r: PIECE_ROOK,
  q: PIECE_QUEEN,
  k: PIECE_KING,
};

export function extractInt8Board8x8FromChess(chess: Chess): {
  board: Int8Array;
  whiteKingSq: number;
  blackKingSq: number;
} {
  const out = new Int8Array(64);
  const b = chess.board();
  let whiteKingSq = 4;
  let blackKingSq = 60;

  // I chess.js er b[0] rad 8 (topp) og b[7] rad 1 (bunn).
  // Vi lagrer sq = row * 8 + col der row 0 = rad 1 (a1..h1) og row 7 = rad 8 (a8..h8),
  // nøyaktig samme orientering som 5×5- og 6×6-motoren!
  for (let chessRow = 0; chessRow < 8; chessRow++) {
    const rankIdx = 7 - chessRow; // 0..7
    for (let col = 0; col < 8; col++) {
      const cell = b[chessRow][col];
      if (!cell) continue;
      const code = PIECE_CHAR_TO_CODE[cell.type] || 0;
      const signed = cell.color === 'w' ? code : -code;
      const sq = rankIdx * 8 + col;
      out[sq] = signed;
      if (signed === PIECE_KING) whiteKingSq = sq;
      if (signed === -PIECE_KING) blackKingSq = sq;
    }
  }

  return { board: out, whiteKingSq, blackKingSq };
}

export function algebraicToSquare8x8(alg: string): number {
  const col = alg.charCodeAt(0) - 97; // 'a' -> 0
  const row = parseInt(alg[1], 10) - 1; // '1' -> 0
  return Math.max(0, Math.min(63, row * 8 + col));
}

/**
 * Evaluerer en 8×8-stilling ved hjelp av GenM-bottens 5×5 MlpValueNetwork.
 * Projiserer 3 strategiske 5×5-utsnitt fra 8×8-brettet:
 * 1. Taktisk 5×5-vindu sentrert rundt trekkets målrute (`toSq`)
 * 2. Sentrums-5×5-vindu (`b2`–`f6`, dvs. rowOffset=1, colOffset=1)
 * 3. Motstanderens konge-5×5-vindu
 */
export function evaluate8x8PositionWith5x5Brain(
  board8x8: Int8Array,
  nextTurn: PlayerColor,
  moveTargetSq: number,
  oppKingSq: number,
  halfmoveClock: number,
  plyCount: number,
  net: MlpValueNetwork,
  tempInput: Float32Array
): number {
  const targetRow = Math.floor(moveTargetSq / 8);
  const targetCol = moveTargetSq % 8;
  const kingRow = Math.floor(oppKingSq / 8);
  const kingCol = oppKingSq % 8;

  const clampOff = (center: number) => Math.max(0, Math.min(3, center - 2));

  const windows: { rOff: number; cOff: number; weight: number }[] = [
    // 1. Vindu rundt trekkets målrute
    { rOff: clampOff(targetRow), cOff: clampOff(targetCol), weight: 1.6 },
    // 2. Sentrums-5×5-vindu (b2–f6)
    { rOff: 1, cOff: 1, weight: 1.2 },
    // 3. Vindu rundt motstanderens konge
    { rOff: clampOff(kingRow), cOff: clampOff(kingCol), weight: 1.2 },
  ];

  let weightedSum = 0.0;
  let totalWeight = 0.0;

  for (const w of windows) {
    encodeSubwindowTo5x5Tensor(
      board8x8,
      8,
      w.rOff,
      w.cOff,
      nextTurn,
      halfmoveClock,
      plyCount,
      1,
      tempInput
    );
    const valForMover = -net.forward(tempInput, 0, false);
    weightedSum += w.weight * valForMover;
    totalWeight += w.weight;
  }

  return weightedSum / totalWeight;
}

/**
 * 1-ply trekkvelger på 8×8-brettet (`chess.js`) styrt av en GenM 5×5-hjerne.
 */
export function selectMoveWith5x5Transfer8x8(
  chess: Chess,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0
): {
  uci: string;
  san: string;
  fromSq: number;
  toSq: number;
  score: number;
  boardSnapshot: number[];
  isTerminal: boolean;
  terminalWinner: PlayerColor | 0 | null;
  terminationReason: string | null;
  allEvaluations: { uci: string; score: number; isTerminal: boolean }[];
} {
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    throw new Error('Ingen lovlige trekk i 8x8-stillingen');
  }

  const moverTurn: PlayerColor = chess.turn() === 'w' ? 1 : -1;
  const nextTurn: PlayerColor = moverTurn === 1 ? -1 : 1;
  const plyCount = chess.history().length + 1;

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
      if (chess.isCheckmate()) {
        rawScore = 1.0;
      } else {
        rawScore = 0.0;
      }
    } else {
      const { board, whiteKingSq, blackKingSq } = extractInt8Board8x8FromChess(chess);
      const oppKingSq = nextTurn === 1 ? whiteKingSq : blackKingSq;
      rawScore = evaluate8x8PositionWith5x5Brain(
        board,
        nextTurn,
        toSq,
        oppKingSq,
        0,
        plyCount,
        net,
        tempInput
      );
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

// ============================================================================
// HJERNE-KLONETEST OG VERIFIKASJON («Er riktig GenM-hjerne lastet inn?»)
// ============================================================================

export interface BrainVerificationProbeResult {
  probeIndex: number;
  label: string;
  boardFormat: TournamentBoardFormat;
  userBotValueScore: number;
  sourceGenMValueScore: number;
  userBotSelectedMove: string;
  sourceGenMSelectedMove: string;
  isExactMatch: boolean;
}

export interface BrainCloneVerificationReport {
  userBotId: string;
  userBotName: string;
  sourceMTag: string;
  boardFormat: TournamentBoardFormat;
  userWeightsChecksum: number;
  sourceWeightsChecksum: number;
  userWeightNormL2: number;
  sourceWeightNormL2: number;
  checksumMatched: boolean;
  allProbesMatched: boolean;
  probes: BrainVerificationProbeResult[];
  verifiedAtIso: string;
}

/**
 * Kjører en deterministisk 5-stillings klonetest på valgt brettformat (5×5, 6×6 eller 8×8)
 * som sammenligner en bot i «Mine botter» med dens kilde-GenM-bot.
 * Beviser at eksakt samme nettverksvekter og trekkvelger brukes under kamp.
 */
export function verifyBrainCloneIdentity(
  userBot: BotProfile,
  sourceGenMBot: LabTournamentBot,
  boardFormat: TournamentBoardFormat
): BrainCloneVerificationReport {
  // Klonetesten bruker 5×5-nettverk (335 inntak) for begge botene. En 6×6- eller 8×8-hjerne har egne
  // vektlengder og sendes ikke hit: vi kaster en tydelig feil i stedet for å gi feil tall.
  if (getBotBrainFormat(sourceGenMBot) !== '5x5') {
    throw new Error(
      'Klonetesten støtter bare 5×5-hjerner som kilde (6×6- og 8×8-hjerner har egne vektlengder).'
    );
  }
  const brain = userBot.attachedBrain;
  if (brain && brain.weights?.params?.length > 0 && brain.weights.params.length !== TOTAL_PARAMS) {
    throw new Error(
      `Hjernen fra ${brain.sourceMTag} har ${brain.weights.params.length} vekter. Klonetesten støtter bare 5×5-hjerner (${TOTAL_PARAMS}).`
    );
  }
  const userNet = new MlpValueNetwork();
  if (brain && brain.weights?.params?.length > 0) {
    userNet.restoreWeights(brain.weights);
  }

  const sourceNet = new MlpValueNetwork();
  sourceNet.restoreWeights(sourceGenMBot.weights);

  const userChecksum = userNet.getWeightsChecksum();
  const sourceChecksum = sourceNet.getWeightsChecksum();
  const userNorm = userNet.getWeightNormL2();
  const sourceNorm = sourceNet.getWeightNormL2();

  const tempA = new Float32Array(STATE_INPUT_DIM);
  const tempB = new Float32Array(STATE_INPUT_DIM);
  const probes: BrainVerificationProbeResult[] = [];

  if (boardFormat === '5x5') {
    let st = createInitial5x5State();
    const stepRng = new SeededRandom(777);
    for (let i = 0; i < 5; i++) {
      const rngUser = new SeededRandom(9001 + i * 31);
      const rngSource = new SeededRandom(9001 + i * 31);
      const selUser = selectMoveForLabBot5x5(st, userNet, rngUser, tempA, 0.0);
      const selSource = selectMoveForLabBot5x5(st, sourceNet, rngSource, tempB, 0.0);

      const uMove = formatMove5x5(selUser.move);
      const sMove = formatMove5x5(selSource.move);
      const diff = Math.abs(selUser.score - selSource.score);

      probes.push({
        probeIndex: i + 1,
        label: `5×5 Stilling #${i + 1} (${st.turn === 1 ? 'Hvit' : 'Svart'} i trekket)`,
        boardFormat: '5x5',
        userBotValueScore: Number(selUser.score.toFixed(6)),
        sourceGenMValueScore: Number(selSource.score.toFixed(6)),
        userBotSelectedMove: uMove,
        sourceGenMSelectedMove: sMove,
        isExactMatch: diff < 1e-6 && uMove === sMove,
      });

      const legal = generateLegalMoves(st);
      if (legal.length === 0) break;
      st = applyMove5x5(st, legal[stepRng.nextInt(legal.length)]);
      if (st.isTerminal) st = createInitial5x5State();
    }
  } else if (boardFormat === '6x6') {
    let st6 = createInitial6x6State();
    const stepRng = new SeededRandom(777);
    for (let i = 0; i < 5; i++) {
      const rngUser = new SeededRandom(9001 + i * 31);
      const rngSource = new SeededRandom(9001 + i * 31);
      const selUser = selectMoveWith5x5Transfer6x6(st6, userNet, rngUser, tempA, 0.0);
      const selSource = selectMoveWith5x5Transfer6x6(st6, sourceNet, rngSource, tempB, 0.0);

      const diff = Math.abs(selUser.score - selSource.score);
      probes.push({
        probeIndex: i + 1,
        label: `6×6 Overføringsstilling #${i + 1} (${st6.turn === 1 ? 'Hvit' : 'Svart'})`,
        boardFormat: '6x6',
        userBotValueScore: Number(selUser.score.toFixed(6)),
        sourceGenMValueScore: Number(selSource.score.toFixed(6)),
        userBotSelectedMove: selUser.move.uci,
        sourceGenMSelectedMove: selSource.move.uci,
        isExactMatch: diff < 1e-6 && selUser.move.uci === selSource.move.uci,
      });

      const legal = generateLegalMoves6x6(st6);
      if (legal.length === 0) break;
      st6 = applyMove6x6(st6, legal[stepRng.nextInt(legal.length)]);
      if (st6.isTerminal) st6 = createInitial6x6State();
    }
  } else {
    const chess = new Chess();
    const stepRng = new SeededRandom(777);
    for (let i = 0; i < 5; i++) {
      const fen = chess.fen();
      const chessU = new Chess(fen);
      const chessS = new Chess(fen);
      const rngUser = new SeededRandom(9001 + i * 31);
      const rngSource = new SeededRandom(9001 + i * 31);

      const selUser = selectMoveWith5x5Transfer8x8(chessU, userNet, rngUser, tempA, 0.0);
      const selSource = selectMoveWith5x5Transfer8x8(chessS, sourceNet, rngSource, tempB, 0.0);

      const diff = Math.abs(selUser.score - selSource.score);
      probes.push({
        probeIndex: i + 1,
        label: `8×8 Sjakkstilling #${i + 1} (${chess.turn() === 'w' ? 'Hvit' : 'Svart'})`,
        boardFormat: '8x8',
        userBotValueScore: Number(selUser.score.toFixed(6)),
        sourceGenMValueScore: Number(selSource.score.toFixed(6)),
        userBotSelectedMove: selUser.uci,
        sourceGenMSelectedMove: selSource.uci,
        isExactMatch: diff < 1e-6 && selUser.uci === selSource.uci,
      });

      const moves = chess.moves();
      if (moves.length === 0) break;
      chess.move(moves[stepRng.nextInt(moves.length)]);
      if (chess.isGameOver()) chess.reset();
    }
  }

  const checksumMatched = Boolean(brain) && userChecksum === sourceChecksum;
  const allProbesMatched = probes.every((p) => p.isExactMatch);

  return {
    userBotId: userBot.id,
    userBotName: userBot.name,
    sourceMTag: sourceGenMBot.mTag,
    boardFormat,
    userWeightsChecksum: userChecksum,
    sourceWeightsChecksum: sourceChecksum,
    userWeightNormL2: Number(userNorm.toFixed(4)),
    sourceWeightNormL2: Number(sourceNorm.toFixed(4)),
    checksumMatched,
    allProbesMatched,
    probes,
    verifiedAtIso: new Date().toISOString(),
  };
}
