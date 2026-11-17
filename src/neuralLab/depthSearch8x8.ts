import { Chess } from 'chess.js';
import { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { PlayerColor } from './fiveByFiveEngine';
import {
  algebraicToSquare8x8,
  evaluate8x8PositionWith5x5Brain,
  extractInt8Board8x8FromChess,
  selectMoveWith5x5Transfer8x8,
} from './multiBoardTransferEngine';

/** Samme returtype som D0-velgeren selectMoveWith5x5Transfer8x8. */
export type Move8x8Selection = ReturnType<typeof selectMoveWith5x5Transfer8x8>;

/**
 * Minimaks-verdi for botten etter at motstanderen har svart.
 *
 * Kalles når `chess` står i stillingen etter botens trekk (motstanderen er i trekk).
 * For hvert lovlig svar r:
 * - Svaret gir matt mot botten: -1. Annen slutt (remis): 0.
 * - Ellers vurderes stillingen med 8×8-vurderingen. Den returnerer verdien for
 *   spilleren som nettopp trakk (motstanderen), så fortegnet snus til bottens perspektiv.
 * Returnerer det svaret som er dårligst for botten (minimum).
 *
 * Lar `chess` stå uendret etter kallet.
 */
function worstReplyValueForMover(
  chess: Chess,
  net: MlpValueNetwork,
  tempInput: Float32Array,
  moverTurn: PlayerColor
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
      // Motstanderen gir matt: botten er den som er i trekk og er matt.
      value = -1.0;
    } else if (chess.isGameOver()) {
      value = 0.0;
    } else {
      const { board, whiteKingSq, blackKingSq } = extractInt8Board8x8FromChess(chess);
      // Botten er i trekk nå. Kongen som skal sjekkes er botten sin.
      const ownKingSq = moverTurn === 1 ? whiteKingSq : blackKingSq;
      const toSq = algebraicToSquare8x8(r.to);
      // Funksjonen returnerer verdien for den som nettopp trakk (motstanderen), derfor negasjon.
      value = -evaluate8x8PositionWith5x5Brain(
        board,
        moverTurn,
        toSq,
        ownKingSq,
        0,
        chess.history().length,
        net,
        tempInput
      );
    }

    chess.undo();

    if (value < worst) worst = value;
  }

  return worst;
}

/**
 * D1 på 8×8: 2-ply trekkvelger (dybde 1 for motstanderen) styrt av en GenM 5×5-hjerne.
 *
 * - Finnes det trekk som gir sjakkmatt med en gang, velges ett av dem tilfeldig (via rng)
 *   uten tie-break-støy.
 * - Ellers får hvert eget trekk verdien av motstanderens beste svar (minimum for botten):
 *   matt mot botten gir -1, remis 0, ellers nettverkets vurdering fra bottens side.
 * - Samme lille støy (kun på ikke-terminale trekk) og uniform tie-break som D0.
 *
 * Velgeren bruker chess-instansen som D0 gjør: det valgte trekket utføres på `chess`.
 * Scorene er fra den bevegendes (botens) perspektiv.
 */
export function selectMoveWith5x5Transfer8x8Depth1(
  chess: Chess,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0
): Move8x8Selection {
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) {
    throw new Error('Ingen lovlige trekk i 8x8-stillingen');
  }

  const moverTurn: PlayerColor = chess.turn() === 'w' ? 1 : -1;
  const plyCount = chess.history().length + 1;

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
      rawScore = worstReplyValueForMover(chess, net, tempInput, moverTurn);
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
 * Velger søkedybde på 8×8: depth <= 0 gir eksisterende D0-velger, depth >= 1 gir D1.
 */
export function selectMoveWith5x5Transfer8x8WithDepth(
  depth: number,
  chess: Chess,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0
): Move8x8Selection {
  if (depth <= 0) {
    return selectMoveWith5x5Transfer8x8(chess, net, rng, tempInput, tieBreakNoise);
  }
  return selectMoveWith5x5Transfer8x8Depth1(chess, net, rng, tempInput, tieBreakNoise);
}
