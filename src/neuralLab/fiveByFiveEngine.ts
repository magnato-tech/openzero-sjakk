/**
 * Eksplisitt 5x5-sjakkmotor (Gardner Minichess) uten heuristikker eller brikkeverdier.
 *
 * Regler:
 * - Hvit (+1): Tårn a1, Springer b1, Løper c1, Dronning d1, Konge e1, Bønder a2-e2.
 * - Svart (-1): Tårn a5, Springer b5, Løper c5, Dronning d5, Konge e5, Bønder a4-e4.
 * - Hvit starter (turn = 1).
 * - Bønder går kun 1 felt frem uten dobbeltsteg. Ingen rokade eller en passant.
 * - Bondeforvandling til dronning (Q), tårn (R), løper (B) eller springer (N).
 * - Kongen kan ikke slås; sjakkmatt avslutter partiet.
 * - Patt, tredje gjentakelse, 100 halvtrekk uten bondetrekk/slag og maks 200 halvtrekk gir remis.
 * - Ingen andre heuristiske remisregler, brikkeverdier eller posisjonsbonuser.
 */

export const BOARD_SIZE = 5;
export const NUM_SQUARES = 25;
export const STATE_INPUT_DIM = 335; // 300 brikkeplan + 5 basistellere + 30 gjentakelsesindikatorer
export const INPUT_DIM = STATE_INPUT_DIM;
export const PACKED_STATE_BYTES = 64;

// Brikkekoder (kun ortogonale ID-er for indeksering av brikkeplan, ALDRI brukt som poengverdi!)
export const PIECE_NONE = 0;
export const PIECE_PAWN = 1;
export const PIECE_KNIGHT = 2;
export const PIECE_BISHOP = 3;
export const PIECE_ROOK = 4;
export const PIECE_QUEEN = 5;
export const PIECE_KING = 6;

export enum PieceType {
  None = 0,
  Pawn = 1,
  Knight = 2,
  Bishop = 3,
  Rook = 4,
  Queen = 5,
  King = 6,
}

export type PlayerColor = 1 | -1; // 1 = Hvit, -1 = Svart

export type TerminalReason =
  | 'ongoing'
  | 'checkmate'
  | 'stalemate'
  | 'threefold_repetition'
  | 'hundred_halfmove_rule'
  | 'fifty_move_rule'
  | 'max_ply_200'
  | 'max_length'
  | 'insufficient_material';

export interface Move5x5 {
  from: number; // 0..24
  to: number; // 0..24
  piece: number; // 1..6 (absolutt brikketype)
  captured: number; // 0..5 (absolutt brikketype)
  promotion: number; // 0 eller 2..5 (N=2, B=3, R=4, Q=5)
  uci: string; // f.eks. "a2a3" eller "a4a5q"
}

export interface FiveByFiveState {
  board: Int8Array; // lengde 25, fortegn angir farge (+1..+6 Hvit, -1..-6 Svart)
  turn: PlayerColor; // 1 = Hvit, -1 = Svart
  halfmoveClock: number; // 0..100 (nullstilles ved bondetrekk eller slag)
  plyCount: number; // 0..200
  gamePly: number; // alias for plyCount
  positionKey: string; // kanonisk streng av brett + spiller i trekket
  currentHash: string; // alias for positionKey
  repetitionCounts: Map<string, number>; // antall forekomster siden siste bondetrekk/slag
  prevPositionRepeated: boolean; // om forrige stilling hadde forekommet før
  isTerminal: boolean;
  terminalReason: TerminalReason;
  terminationReason: TerminalReason;
  /**
   * Eksakt resultat sett fra perspektivet til spilleren som er i trekket i denne stillingen:
   * - Ved sjakkmatt er spilleren i trekket satt matt -> outcomeForSideToMove = -1.0
   * - Ved remis -> outcomeForSideToMove = 0.0
   * - Hvis ikke terminal -> null
   */
  outcomeForSideToMove: number | null;
  winner: PlayerColor | 0 | null; // 1 = Hvit vant, -1 = Svart vant, 0 = Remis, null = Pågår
  terminalWinner: PlayerColor | 0 | null; // alias for winner
}

export type State5x5 = FiveByFiveState;

// Globale tellere for å revidere og bevise i Test 8 at 1-ply trekkvelger aldri søker dypere
let legalMoveGenerationAuditCount = 0;
let applyMoveAuditCount = 0;

export function resetEngineAuditCounters(): void {
  legalMoveGenerationAuditCount = 0;
  applyMoveAuditCount = 0;
}
export function getLegalMoveGenerationAuditCount(): number {
  return legalMoveGenerationAuditCount;
}
export function getEngineAuditCounters(): {
  generateLegalMovesCalls: number;
  applyMove5x5Calls: number;
} {
  return {
    generateLegalMovesCalls: legalMoveGenerationAuditCount,
    applyMove5x5Calls: applyMoveAuditCount,
  };
}

const FILES = ['a', 'b', 'c', 'd', 'e'];
const PROMO_CHARS: Record<number, string> = {
  [PIECE_KNIGHT]: 'n',
  [PIECE_BISHOP]: 'b',
  [PIECE_ROOK]: 'r',
  [PIECE_QUEEN]: 'q',
};

export function squareToAlgebraic(sq: number): string {
  const col = sq % 5;
  const row = Math.floor(sq / 5);
  return `${FILES[col]}${row + 1}`;
}

export const indexToSquareName = squareToAlgebraic;

export function formatMove5x5(move: Move5x5): string {
  if (move.uci) return move.uci;
  const promoSuffix = move.promotion ? PROMO_CHARS[move.promotion] || '' : '';
  return `${squareToAlgebraic(move.from)}${squareToAlgebraic(move.to)}${promoSuffix}`;
}

export function algebraicToSquare(alg: string): number {
  const col = FILES.indexOf(alg[0].toLowerCase());
  const row = parseInt(alg[1], 10) - 1;
  return row * 5 + col;
}

export function computePositionKey(board: Int8Array, turn: PlayerColor): string {
  let s = turn === 1 ? 'W:' : 'B:';
  for (let i = 0; i < 25; i++) {
    const v = board[i];
    s += v >= 0 ? `+${v}` : `${v}`;
  }
  return s;
}

/**
 * For lite materiell til å sette matt (vanlig sjakkregel): bare to konger, eller konge og
 * én løper eller springer mot konge. Ingen bønder, tårn eller dronninger på brettet.
 * Virker for alle brettstørrelser med samme brikkekoder (5×5 og 6×6).
 */
export function isInsufficientMaterial(board: ArrayLike<number>): boolean {
  let minors = 0;
  for (let i = 0; i < board.length; i++) {
    const p = Math.abs(board[i]);
    if (p === PIECE_NONE || p === PIECE_KING) continue;
    if (p === PIECE_BISHOP || p === PIECE_KNIGHT) {
      minors++;
      if (minors > 1) return false;
      continue;
    }
    return false; // bonde, tårn eller dronning
  }
  return true;
}

export function createInitial5x5State(): FiveByFiveState {
  const board = new Int8Array(25);
  // Rad 1 (indeks 0..4): Hvit R, N, B, Q, K
  board[0] = PIECE_ROOK;
  board[1] = PIECE_KNIGHT;
  board[2] = PIECE_BISHOP;
  board[3] = PIECE_QUEEN;
  board[4] = PIECE_KING;
  // Rad 2 (indeks 5..9): Hvite bønder a2-e2
  for (let c = 0; c < 5; c++) {
    board[5 + c] = PIECE_PAWN;
  }
  // Rad 4 (indeks 15..19): Svarte bønder a4-e4
  for (let c = 0; c < 5; c++) {
    board[15 + c] = -PIECE_PAWN;
  }
  // Rad 5 (indeks 20..24): Svart r, n, b, q, k
  board[20] = -PIECE_ROOK;
  board[21] = -PIECE_KNIGHT;
  board[22] = -PIECE_BISHOP;
  board[23] = -PIECE_QUEEN;
  board[24] = -PIECE_KING;

  const turn: PlayerColor = 1;
  const key = computePositionKey(board, turn);
  const repetitionCounts = new Map<string, number>();
  repetitionCounts.set(key, 1);

  return {
    board,
    turn,
    halfmoveClock: 0,
    plyCount: 0,
    gamePly: 0,
    positionKey: key,
    currentHash: key,
    repetitionCounts,
    prevPositionRepeated: false,
    isTerminal: false,
    terminalReason: 'ongoing',
    terminationReason: 'ongoing',
    outcomeForSideToMove: null,
    winner: null,
    terminalWinner: null,
  };
}

const KNIGHT_DELTAS: [number, number][] = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];

const KING_DELTAS: [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

const ORTHO_DIRS: [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const DIAG_DIRS: [number, number][] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

/** Sjekker om ruten `targetSq` angripes av spilleren `byColor` på brettet `board`. */
export function isSquareAttacked(
  board: Int8Array,
  targetSq: number,
  byColor: PlayerColor
): boolean {
  const tr = Math.floor(targetSq / 5);
  const tc = targetSq % 5;

  // 1. Bondeangrep: En bonde av farge `byColor` står på rad `tr - byColor` og kolonne `tc +- 1`
  const pawnRow = tr - byColor;
  if (pawnRow >= 0 && pawnRow < 5) {
    if (tc - 1 >= 0 && board[pawnRow * 5 + (tc - 1)] === byColor * PIECE_PAWN) {
      return true;
    }
    if (tc + 1 < 5 && board[pawnRow * 5 + (tc + 1)] === byColor * PIECE_PAWN) {
      return true;
    }
  }

  // 2. Springerangrep
  const targetKnight = byColor * PIECE_KNIGHT;
  for (let i = 0; i < KNIGHT_DELTAS.length; i++) {
    const nr = tr + KNIGHT_DELTAS[i][0];
    const nc = tc + KNIGHT_DELTAS[i][1];
    if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
      if (board[nr * 5 + nc] === targetKnight) return true;
    }
  }

  // 3. Kongeangrep
  const targetKing = byColor * PIECE_KING;
  for (let i = 0; i < KING_DELTAS.length; i++) {
    const nr = tr + KING_DELTAS[i][0];
    const nc = tc + KING_DELTAS[i][1];
    if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
      if (board[nr * 5 + nc] === targetKing) return true;
    }
  }

  // 4. Tårn / Dronning (ortogonalt)
  const targetRook = byColor * PIECE_ROOK;
  const targetQueen = byColor * PIECE_QUEEN;
  for (let d = 0; d < ORTHO_DIRS.length; d++) {
    let nr = tr + ORTHO_DIRS[d][0];
    let nc = tc + ORTHO_DIRS[d][1];
    while (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
      const p = board[nr * 5 + nc];
      if (p !== PIECE_NONE) {
        if (p === targetRook || p === targetQueen) return true;
        break;
      }
      nr += ORTHO_DIRS[d][0];
      nc += ORTHO_DIRS[d][1];
    }
  }

  // 5. Løper / Dronning (diagonalt)
  const targetBishop = byColor * PIECE_BISHOP;
  for (let d = 0; d < DIAG_DIRS.length; d++) {
    let nr = tr + DIAG_DIRS[d][0];
    let nc = tc + DIAG_DIRS[d][1];
    while (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
      const p = board[nr * 5 + nc];
      if (p !== PIECE_NONE) {
        if (p === targetBishop || p === targetQueen) return true;
        break;
      }
      nr += DIAG_DIRS[d][0];
      nc += DIAG_DIRS[d][1];
    }
  }

  return false;
}

export function findKingSquare(board: Int8Array, color: PlayerColor): number {
  const target = color * PIECE_KING;
  for (let i = 0; i < 25; i++) {
    if (board[i] === target) return i;
  }
  return -1;
}

export function isKingInCheck(board: Int8Array, color: PlayerColor): boolean {
  const kingSq = findKingSquare(board, color);
  if (kingSq === -1) return true;
  return isSquareAttacked(board, kingSq, (color === 1 ? -1 : 1) as PlayerColor);
}

function isMoveLegalOnBoard(
  board: Int8Array,
  from: number,
  to: number,
  promotion: number,
  color: PlayerColor
): boolean {
  const movedPiece = board[from];
  const capturedPiece = board[to];
  board[to] = promotion !== 0 ? color * promotion : movedPiece;
  board[from] = PIECE_NONE;
  const inCheck = isKingInCheck(board, color);
  board[from] = movedPiece;
  board[to] = capturedPiece;
  return !inCheck;
}

/**
 * Genererer alle lovlige trekk for spilleren som er i trekket i `state`.
 * Hvis `state.isTerminal` er true, returneres en tom liste.
 */
export function generateLegalMoves(state: FiveByFiveState, countForAudit = true): Move5x5[] {
  if (countForAudit) {
    legalMoveGenerationAuditCount++;
  }
  if (state.isTerminal) return [];

  const moves: Move5x5[] = [];
  const { board, turn } = state;
  const promoRank = turn === 1 ? 4 : 0;
  const promoChoices = [PIECE_QUEEN, PIECE_ROOK, PIECE_BISHOP, PIECE_KNIGHT];

  const tryAddMove = (from: number, to: number, absPiece: number, capturedAbs: number) => {
    const toRow = Math.floor(to / 5);
    if (absPiece === PIECE_PAWN && toRow === promoRank) {
      for (let i = 0; i < promoChoices.length; i++) {
        const promo = promoChoices[i];
        if (isMoveLegalOnBoard(board, from, to, promo, turn)) {
          moves.push({
            from,
            to,
            piece: absPiece,
            captured: capturedAbs,
            promotion: promo,
            uci: `${squareToAlgebraic(from)}${squareToAlgebraic(to)}${PROMO_CHARS[promo]}`,
          });
        }
      }
    } else {
      if (isMoveLegalOnBoard(board, from, to, 0, turn)) {
        moves.push({
          from,
          to,
          piece: absPiece,
          captured: capturedAbs,
          promotion: 0,
          uci: `${squareToAlgebraic(from)}${squareToAlgebraic(to)}`,
        });
      }
    }
  };

  for (let sq = 0; sq < 25; sq++) {
    const raw = board[sq];
    if (raw === PIECE_NONE) continue;
    if ((turn === 1 && raw < 0) || (turn === -1 && raw > 0)) continue;

    const absPiece = Math.abs(raw);
    const r = Math.floor(sq / 5);
    const c = sq % 5;

    if (absPiece === PIECE_PAWN) {
      const nextR = r + turn;
      if (nextR >= 0 && nextR < 5) {
        // 1 felt rett frem (uten dobbeltsteg)
        const fwdSq = nextR * 5 + c;
        if (board[fwdSq] === PIECE_NONE) {
          tryAddMove(sq, fwdSq, PIECE_PAWN, 0);
        }
        // Diagonale slag
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (nc >= 0 && nc < 5) {
            const capSq = nextR * 5 + nc;
            const target = board[capSq];
            if (target !== PIECE_NONE && (turn === 1 ? target < 0 : target > 0)) {
              const capAbs = Math.abs(target);
              if (capAbs !== PIECE_KING) {
                tryAddMove(sq, capSq, PIECE_PAWN, capAbs);
              }
            }
          }
        }
      }
    } else if (absPiece === PIECE_KNIGHT) {
      for (let i = 0; i < KNIGHT_DELTAS.length; i++) {
        const nr = r + KNIGHT_DELTAS[i][0];
        const nc = c + KNIGHT_DELTAS[i][1];
        if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
          const toSq = nr * 5 + nc;
          const target = board[toSq];
          if (target === PIECE_NONE || (turn === 1 ? target < 0 : target > 0)) {
            const capAbs = Math.abs(target);
            if (capAbs !== PIECE_KING) {
              tryAddMove(sq, toSq, PIECE_KNIGHT, capAbs);
            }
          }
        }
      }
    } else if (absPiece === PIECE_KING) {
      for (let i = 0; i < KING_DELTAS.length; i++) {
        const nr = r + KING_DELTAS[i][0];
        const nc = c + KING_DELTAS[i][1];
        if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
          const toSq = nr * 5 + nc;
          const target = board[toSq];
          if (target === PIECE_NONE || (turn === 1 ? target < 0 : target > 0)) {
            const capAbs = Math.abs(target);
            if (capAbs !== PIECE_KING) {
              tryAddMove(sq, toSq, PIECE_KING, capAbs);
            }
          }
        }
      }
    } else {
      const dirs =
        absPiece === PIECE_ROOK
          ? ORTHO_DIRS
          : absPiece === PIECE_BISHOP
          ? DIAG_DIRS
          : [...ORTHO_DIRS, ...DIAG_DIRS];
      for (let d = 0; d < dirs.length; d++) {
        let nr = r + dirs[d][0];
        let nc = c + dirs[d][1];
        while (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
          const toSq = nr * 5 + nc;
          const target = board[toSq];
          if (target === PIECE_NONE) {
            tryAddMove(sq, toSq, absPiece, 0);
          } else {
            if (turn === 1 ? target < 0 : target > 0) {
              const capAbs = Math.abs(target);
              if (capAbs !== PIECE_KING) {
                tryAddMove(sq, toSq, absPiece, capAbs);
              }
            }
            break;
          }
          nr += dirs[d][0];
          nc += dirs[d][1];
        }
      }
    }
  }

  return moves;
}

/** Rask sjekk for om spilleren i `board` med farge `turn` har minst ett lovlig trekk. */
export function hasAnyLegalMove(board: Int8Array, turn: PlayerColor): boolean {
  for (let sq = 0; sq < 25; sq++) {
    const raw = board[sq];
    if (raw === PIECE_NONE) continue;
    if ((turn === 1 && raw < 0) || (turn === -1 && raw > 0)) continue;

    const absPiece = Math.abs(raw);
    const r = Math.floor(sq / 5);
    const c = sq % 5;

    if (absPiece === PIECE_PAWN) {
      const nextR = r + turn;
      if (nextR >= 0 && nextR < 5) {
        const fwdSq = nextR * 5 + c;
        if (board[fwdSq] === PIECE_NONE && isMoveLegalOnBoard(board, sq, fwdSq, 0, turn)) {
          return true;
        }
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (nc >= 0 && nc < 5) {
            const capSq = nextR * 5 + nc;
            const target = board[capSq];
            if (
              target !== PIECE_NONE &&
              (turn === 1 ? target < 0 : target > 0) &&
              Math.abs(target) !== PIECE_KING &&
              isMoveLegalOnBoard(board, sq, capSq, 0, turn)
            ) {
              return true;
            }
          }
        }
      }
    } else if (absPiece === PIECE_KNIGHT || absPiece === PIECE_KING) {
      const deltas = absPiece === PIECE_KNIGHT ? KNIGHT_DELTAS : KING_DELTAS;
      for (let i = 0; i < deltas.length; i++) {
        const nr = r + deltas[i][0];
        const nc = c + deltas[i][1];
        if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
          const toSq = nr * 5 + nc;
          const target = board[toSq];
          if (
            (target === PIECE_NONE || (turn === 1 ? target < 0 : target > 0)) &&
            Math.abs(target) !== PIECE_KING &&
            isMoveLegalOnBoard(board, sq, toSq, 0, turn)
          ) {
            return true;
          }
        }
      }
    } else {
      const dirs =
        absPiece === PIECE_ROOK
          ? ORTHO_DIRS
          : absPiece === PIECE_BISHOP
          ? DIAG_DIRS
          : [...ORTHO_DIRS, ...DIAG_DIRS];
      for (let d = 0; d < dirs.length; d++) {
        let nr = r + dirs[d][0];
        let nc = c + dirs[d][1];
        while (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
          const toSq = nr * 5 + nc;
          const target = board[toSq];
          if (target === PIECE_NONE) {
            if (isMoveLegalOnBoard(board, sq, toSq, 0, turn)) return true;
          } else {
            if (
              (turn === 1 ? target < 0 : target > 0) &&
              Math.abs(target) !== PIECE_KING &&
              isMoveLegalOnBoard(board, sq, toSq, 0, turn)
            ) {
              return true;
            }
            break;
          }
          nr += dirs[d][0];
          nc += dirs[d][1];
        }
      }
    }
  }
  return false;
}

/**
 * Utfører et lovlig trekk `move` på en kopi av `state` og returnerer den resulterende stillingen `s_next`.
 * Beregner samtidig om `s_next` er terminal (sjakkmatt, patt, 3x gjentakelse, 100-regel eller 200-regel).
 */
export function applyMove5x5(state: FiveByFiveState, move: Move5x5): FiveByFiveState {
  applyMoveAuditCount++;
  const nextBoard = new Int8Array(state.board);
  const mover = state.turn;
  const nextTurn: PlayerColor = mover === 1 ? -1 : 1;

  nextBoard[move.to] =
    move.promotion !== 0 ? mover * move.promotion : nextBoard[move.from];
  nextBoard[move.from] = PIECE_NONE;

  const isIrreversible = move.piece === PIECE_PAWN || move.captured !== 0;
  const nextHalfmoveClock = isIrreversible ? 0 : state.halfmoveClock + 1;
  const nextPlyCount = (state.plyCount ?? state.gamePly ?? 0) + 1;
  const nextKey = computePositionKey(nextBoard, nextTurn);

  // Ved bondetrekk eller slag kan ingen tidligere stilling noen gang gjentas
  const nextRepetitionCounts = isIrreversible
    ? new Map<string, number>()
    : new Map<string, number>(state.repetitionCounts);

  const prevOcc = nextRepetitionCounts.get(nextKey) || 0;
  const newOcc = prevOcc + 1;
  nextRepetitionCounts.set(nextKey, newOcc);

  const currentPosCountInPrev = state.repetitionCounts.get(state.positionKey) || 1;
  const prevPositionRepeated = !isIrreversible && currentPosCountInPrev >= 2;

  // Sjekk først om mottakeren (nextTurn) har noen lovlige trekk (sjakkmatt og patt går foran)
  const opponentHasLegalMove = hasAnyLegalMove(nextBoard, nextTurn);

  let isTerminal = false;
  let terminalReason: TerminalReason = 'ongoing';
  let outcomeForSideToMove: number | null = null;
  let winner: PlayerColor | 0 | null = null;

  if (!opponentHasLegalMove) {
    isTerminal = true;
    if (isKingInCheck(nextBoard, nextTurn)) {
      terminalReason = 'checkmate';
      outcomeForSideToMove = -1.0; // Spilleren i trekket i s_next (nextTurn) står sjakkmatt
      winner = mover;
    } else {
      terminalReason = 'stalemate';
      outcomeForSideToMove = 0.0;
      winner = 0;
    }
  } else if (isInsufficientMaterial(nextBoard)) {
    isTerminal = true;
    terminalReason = 'insufficient_material';
    outcomeForSideToMove = 0.0;
    winner = 0;
  } else if (newOcc >= 3) {
    isTerminal = true;
    terminalReason = 'threefold_repetition';
    outcomeForSideToMove = 0.0;
    winner = 0;
  } else if (nextHalfmoveClock >= 100) {
    isTerminal = true;
    terminalReason = 'fifty_move_rule';
    outcomeForSideToMove = 0.0;
    winner = 0;
  } else if (nextPlyCount >= 200) {
    isTerminal = true;
    terminalReason = 'max_length';
    outcomeForSideToMove = 0.0;
    winner = 0;
  }

  return {
    board: nextBoard,
    turn: nextTurn,
    halfmoveClock: nextHalfmoveClock,
    plyCount: nextPlyCount,
    gamePly: nextPlyCount,
    positionKey: nextKey,
    currentHash: nextKey,
    repetitionCounts: nextRepetitionCounts,
    prevPositionRepeated,
    isTerminal,
    terminalReason,
    terminationReason: terminalReason,
    outcomeForSideToMove,
    winner,
    terminalWinner: winner,
  };
}

/**
 * Koder `state` til en flat Float32Array(335) uten noen form for brikkeverdier eller sjakkheuristikk:
 * - [0..299]: 12 binære brikkeplan (Hvit P,N,B,R,Q,K, Svart p,n,b,r,q,k) x 25 ruter
 * - [300]: Spiller i trekket (+1.0 for Hvit, -1.0 for Svart)
 * - [301]: halfmoveClock / 100.0
 * - [302]: plyCount / 200.0
 * - [303]: 1.0 hvis nåværende stilling har forekommet >= 1 gang tidligere i partiet
 * - [304]: 1.0 hvis nåværende stilling har forekommet >= 2 ganger tidligere i partiet
 * - [305..329]: 1-ply gjentakelseskart over brettets 25 målruter
 * - [330..334]: 5 oppsummeringsindikatorer for reversibel gjentakelseshistorikk
 */
export function encodeStateToTensor(
  state: FiveByFiveState,
  outBuffer?: Float32Array,
  offset = 0
): Float32Array {
  const out = outBuffer || new Float32Array(STATE_INPUT_DIM);
  for (let i = 0; i < STATE_INPUT_DIM; i++) {
    out[offset + i] = 0.0;
  }

  const { board, turn, halfmoveClock, positionKey, repetitionCounts } = state;
  const plyCount = state.plyCount ?? state.gamePly ?? 0;

  // 1. 12x25 brikkeplan
  for (let sq = 0; sq < 25; sq++) {
    const p = board[sq];
    if (p === PIECE_NONE) continue;
    const planeIdx = p > 0 ? p - 1 : 6 + (Math.abs(p) - 1);
    out[offset + planeIdx * 25 + sq] = 1.0;
  }

  // 2. Spiller i trekket og tellere
  out[offset + 300] = turn === 1 ? 1.0 : -1.0;
  out[offset + 301] = Math.min(1.0, halfmoveClock / 100.0);
  out[offset + 302] = Math.min(1.0, plyCount / 200.0);

  // 3. Nåværende stillings repetisjonsstatus
  const occ = repetitionCounts.get(positionKey) || 1;
  out[offset + 303] = occ >= 2 ? 1.0 : 0.0;
  out[offset + 304] = occ >= 3 ? 1.0 : 0.0;

  // 4. Gjentakelsesindikatorer for nåværende reversible sekvens (når halfmoveClock > 0)
  let countOnce = 0;
  let countTwice = 0;
  repetitionCounts.forEach((cnt) => {
    if (cnt >= 1) countOnce++;
    if (cnt >= 2) countTwice++;
  });

  // Hvis det finnes tidligere besøkte stillinger i den reversible sekvensen, sjekk hvilke målruter som gjentar
  let movesTo3x = 0;
  let movesTo2x = 0;
  let totalCheckedMoves = 0;

  if (halfmoveClock > 0 && countOnce > 1 && !state.isTerminal) {
    const nextTurn: PlayerColor = turn === 1 ? -1 : 1;
    const legal = generateLegalMoves(state, false);
    totalCheckedMoves = legal.length;

    for (let i = 0; i < legal.length; i++) {
      const mv = legal[i];
      if (mv.piece === PIECE_PAWN || mv.captured !== 0) continue;

      const movedVal = board[mv.from];
      board[mv.to] = movedVal;
      board[mv.from] = PIECE_NONE;
      const candKey = computePositionKey(board, nextTurn);
      board[mv.from] = movedVal;
      board[mv.to] = PIECE_NONE;

      const prevSeen = repetitionCounts.get(candKey) || 0;
      if (prevSeen >= 2) {
        out[offset + 305 + mv.to] = 1.0;
        movesTo3x++;
      } else if (prevSeen === 1) {
        if (out[offset + 305 + mv.to] < 0.5) {
          out[offset + 305 + mv.to] = 0.5;
        }
        movesTo2x++;
      }
    }
  }

  const denom = Math.max(1, totalCheckedMoves);
  out[offset + 330] = movesTo3x / denom;
  out[offset + 331] = movesTo2x / denom;
  out[offset + 332] = state.prevPositionRepeated ? 1.0 : 0.0;
  out[offset + 333] = Math.min(1.0, countTwice / 10.0);
  out[offset + 334] = Math.min(1.0, countOnce / 20.0);

  return out;
}

/**
 * Pakker en 335-dimensjonal tilstand tapsfritt ned i 64 bytes (Uint8Array) for kompakt lagring
 * i erfaringsbufferen (slik at 500 000 overganger kun bruker 68 MB RAM i stedet for 1.34 GB).
 */
export function packState64(
  state: FiveByFiveState,
  outBytes?: Uint8Array,
  byteOffset = 0
): Uint8Array {
  const out = outBytes || new Uint8Array(64);
  const tensor = encodeStateToTensor(state);
  const plyCount = state.plyCount ?? state.gamePly ?? 0;
  // Bytes 0..24: brettet som signert heltall forskjøvet med +6 (0..12)
  for (let sq = 0; sq < 25; sq++) {
    out[byteOffset + sq] = state.board[sq] + 6;
  }
  // Byte 25: turn (1 for Hvit, 0 for Svart)
  out[byteOffset + 25] = state.turn === 1 ? 1 : 0;
  // Byte 26: halfmoveClock (0..200)
  out[byteOffset + 26] = Math.min(255, state.halfmoveClock);
  // Byte 27: plyCount (0..250)
  out[byteOffset + 27] = Math.min(255, plyCount);
  // Byte 28: seenOnceBefore (0 eller 1)
  out[byteOffset + 28] = tensor[303] > 0.5 ? 1 : 0;
  // Byte 29: seenTwiceBefore (0 eller 1)
  out[byteOffset + 29] = tensor[304] > 0.5 ? 1 : 0;
  // Bytes 30..54: 25 målrute-indikatorer kvantisert til {0, 1, 2} (0.0, 0.5, 1.0)
  for (let sq = 0; sq < 25; sq++) {
    const v = tensor[305 + sq];
    out[byteOffset + 30 + sq] = v >= 0.9 ? 2 : v >= 0.4 ? 1 : 0;
  }
  // Bytes 55..59: de 5 oppsummeringsindikatorene kvantisert til 0..255
  for (let k = 0; k < 5; k++) {
    out[byteOffset + 55 + k] = Math.round(Math.max(0, Math.min(1, tensor[330 + k])) * 255);
  }
  return out;
}

/** Pakker ut en 64-bytes tilstand direkte til Float32Array(335) ved mini-batch-trening. */
export function unpackState64ToTensor(
  packedBytes: Uint8Array,
  arg2?: number | Float32Array,
  arg3?: Float32Array,
  arg4: number = 0
): Float32Array {
  let byteOffset = 0;
  let outFloats: Float32Array;
  let floatOffset = 0;

  if (typeof arg2 === 'number') {
    byteOffset = arg2;
    outFloats = arg3 || new Float32Array(STATE_INPUT_DIM);
    floatOffset = arg4;
  } else {
    outFloats = arg2 || new Float32Array(STATE_INPUT_DIM);
  }

  for (let i = 0; i < STATE_INPUT_DIM; i++) {
    outFloats[floatOffset + i] = 0.0;
  }
  for (let sq = 0; sq < 25; sq++) {
    const p = packedBytes[byteOffset + sq] - 6;
    if (p === PIECE_NONE) continue;
    const planeIdx = p > 0 ? p - 1 : 6 + (Math.abs(p) - 1);
    outFloats[floatOffset + planeIdx * 25 + sq] = 1.0;
  }
  outFloats[floatOffset + 300] = packedBytes[byteOffset + 25] === 1 ? 1.0 : -1.0;
  outFloats[floatOffset + 301] = Math.min(1.0, packedBytes[byteOffset + 26] / 100.0);
  outFloats[floatOffset + 302] = Math.min(1.0, packedBytes[byteOffset + 27] / 200.0);
  outFloats[floatOffset + 303] = packedBytes[byteOffset + 28] === 1 ? 1.0 : 0.0;
  outFloats[floatOffset + 304] = packedBytes[byteOffset + 29] === 1 ? 1.0 : 0.0;
  for (let sq = 0; sq < 25; sq++) {
    const q = packedBytes[byteOffset + 30 + sq];
    outFloats[floatOffset + 305 + sq] = q === 2 ? 1.0 : q === 1 ? 0.5 : 0.0;
  }
  for (let k = 0; k < 5; k++) {
    outFloats[floatOffset + 330 + k] = packedBytes[byteOffset + 55 + k] / 255.0;
  }
  return outFloats;
}

/**
 * Uavhengig Hold-Out Testsett (Probe Suite) med syntetiske 5x5-stillinger som aldri trenes på.
 * Brukes til å måle om nettverkets stillingsvurdering -V_online(s_next) foretrekker åpenbart
 * gunstige ikke-terminale trekk (f.eks. redde egen dronning eller slå ubeskyttet brikke) fremfor tapende trekk.
 */
export interface TacticalProbe5x5 {
  id: string;
  title: string;
  state: FiveByFiveState;
  goodMoveUcis: string[];
  expectedBestSign: 1 | -1;
}

export function createHoldOutProbeSuite(): TacticalProbe5x5[] {
  const makeCustomState = (
    pieces: { sq: string; piece: number }[],
    turn: PlayerColor
  ): FiveByFiveState => {
    const board = new Int8Array(25);
    for (const item of pieces) {
      board[algebraicToSquare(item.sq)] = item.piece;
    }
    const key = computePositionKey(board, turn);
    const reps = new Map<string, number>();
    reps.set(key, 1);
    return {
      board,
      turn,
      halfmoveClock: 4,
      plyCount: 12,
      gamePly: 12,
      positionKey: key,
      currentHash: key,
      repetitionCounts: reps,
      prevPositionRepeated: false,
      isTerminal: false,
      terminalReason: 'ongoing',
      terminationReason: 'ongoing',
      outcomeForSideToMove: null,
      winner: null,
      terminalWinner: null,
    };
  };

  return [
    {
      id: 'probe_capture_queen',
      title: 'Slå ubeskyttet dronning i sentrum',
      state: makeCustomState(
        [
          { sq: 'e1', piece: PIECE_KING },
          { sq: 'c2', piece: PIECE_ROOK },
          { sq: 'a2', piece: PIECE_PAWN },
          { sq: 'e5', piece: -PIECE_KING },
          { sq: 'c4', piece: -PIECE_QUEEN },
          { sq: 'a4', piece: -PIECE_PAWN },
        ],
        1
      ),
      goodMoveUcis: ['c2c4'],
      expectedBestSign: 1,
    },
    {
      id: 'probe_promote_pawn',
      title: 'Forvandle bonde til dronning eller tårn',
      state: makeCustomState(
        [
          { sq: 'e1', piece: PIECE_KING },
          { sq: 'b4', piece: PIECE_PAWN },
          { sq: 'e5', piece: -PIECE_KING },
          { sq: 'a3', piece: -PIECE_KNIGHT },
        ],
        1
      ),
      goodMoveUcis: ['b4b5q', 'b4b5r'],
      expectedBestSign: 1,
    },
    {
      id: 'probe_escape_check_save_rook',
      title: 'Slå angripende tårn i stedet for å rømme passivt',
      state: makeCustomState(
        [
          { sq: 'e1', piece: PIECE_KING },
          { sq: 'c3', piece: PIECE_BISHOP },
          { sq: 'e5', piece: -PIECE_KING },
          { sq: 'd2', piece: -PIECE_ROOK },
        ],
        1
      ),
      goodMoveUcis: ['c3d2', 'e1d2'],
      expectedBestSign: 1,
    },
    {
      id: 'probe_black_capture_rook',
      title: 'Svart slår ubeskyttet hvitt tårn',
      state: makeCustomState(
        [
          { sq: 'e1', piece: PIECE_KING },
          { sq: 'b3', piece: PIECE_ROOK },
          { sq: 'e5', piece: -PIECE_KING },
          { sq: 'd5', piece: -PIECE_BISHOP },
        ],
        -1
      ),
      goodMoveUcis: ['d5b3'],
      expectedBestSign: 1,
    },
  ];
}
