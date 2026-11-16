import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { Chess, Move, Square } from 'chess.js';
import {
  BoardSquare,
  ChessMoveRecord,
  GameStatus,
  PendingPromotion,
  PieceColor,
  PieceType,
  GameTerminationReason,
  TimeControlId,
  TIME_CONTROL_PRESETS,
  TimeControlPreset,
} from '../types/chess';
import { RandomOpponent } from '../services/opponent';
import { soundEffects } from '../audio/soundFx';
import { BotProfile } from '../types/bot';
import { MlpValueNetwork } from '../neuralLab/mlpNetwork';
import { SeededRandom } from '../neuralLab/prng';
import { STATE_INPUT_DIM } from '../neuralLab/fiveByFiveEngine';
import { selectMoveWith5x5Transfer8x8 } from '../neuralLab/multiBoardTransferEngine';

// Piece value mapping for material calculation
const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const SAVED_CHESS_GAME_STORAGE_KEY = 'openzero_saved_chess_game_v1';

interface SavedChessGameState {
  pgn: string;
  fen: string;
  lastMove: { from: string; to: string } | null;
  clockEnabled?: boolean;
  timeControlId?: TimeControlId;
  whiteTimeMs?: number;
  blackTimeMs?: number;
  timeoutWinner?: PieceColor | null;
  updatedAt: number;
}

function getPresetById(id: TimeControlId): TimeControlPreset {
  return TIME_CONTROL_PRESETS.find((p) => p.id === id) || TIME_CONTROL_PRESETS[1]; // default 5+5
}

export function useChessGame(isGameViewActive: boolean = true, activeBot?: BotProfile) {
  const gameRef = useRef<Chess>(new Chess());
  const botTimerRef = useRef<number | null>(null);
  const hasRestoredInitialGameRef = useRef<boolean>(false);
  const activeBotRef = useRef<BotProfile | undefined>(activeBot);
  activeBotRef.current = activeBot;
  const tempBrainInputRef = useRef<Float32Array>(new Float32Array(STATE_INPUT_DIM));
  const brainRngRef = useRef<SeededRandom>(new SeededRandom(2026));

  const [board, setBoard] = useState<(BoardSquare | null)[][]>([]);
  const [turn, setTurn] = useState<PieceColor>('w');
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<string[]>([]);
  const [legalCaptures, setLegalCaptures] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [isBotThinking, setIsBotThinking] = useState<boolean>(false);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [moveHistory, setMoveHistory] = useState<ChessMoveRecord[]>([]);
  const [capturedWhite, setCapturedWhite] = useState<PieceType[]>([]);
  const [capturedBlack, setCapturedBlack] = useState<PieceType[]>([]);
  const [materialDifference, setMaterialDifference] = useState<number>(0);
  const [checkSquare, setCheckSquare] = useState<Square | null>(null);
  const [gameStatus, setGameStatus] = useState<GameStatus>({
    isOver: false,
    winner: null,
    reason: null,
    inCheck: false,
    description: '',
  });

  // Optional Chess Clock & Time Control state
  const [clockEnabled, setClockEnabled] = useState<boolean>(false);
  const [timeControlId, setTimeControlId] = useState<TimeControlId>('5+5');
  const [whiteTimeMs, setWhiteTimeMs] = useState<number>(5 * 60 * 1000);
  const [blackTimeMs, setBlackTimeMs] = useState<number>(5 * 60 * 1000);
  const [lastIncrementBonus, setLastIncrementBonus] = useState<{
    color: PieceColor;
    seconds: number;
    timestamp: number;
  } | null>(null);

  const clockEnabledRef = useRef<boolean>(clockEnabled);
  clockEnabledRef.current = clockEnabled;

  const timeControlIdRef = useRef<TimeControlId>(timeControlId);
  timeControlIdRef.current = timeControlId;

  const whiteTimeMsRef = useRef<number>(whiteTimeMs);
  whiteTimeMsRef.current = whiteTimeMs;

  const blackTimeMsRef = useRef<number>(blackTimeMs);
  blackTimeMsRef.current = blackTimeMs;

  const timeoutWinnerRef = useRef<PieceColor | null>(null);
  const lastMoveRef = useRef<{ from: string; to: string } | null>(lastMove);
  lastMoveRef.current = lastMove;

  const activeTimeControl = useMemo(() => getPresetById(timeControlId), [timeControlId]);

  const persistGameToStorage = useCallback(
    (
      game: Chess,
      latestMove: { from: string; to: string } | null,
      overrides?: {
        clockEnabled?: boolean;
        timeControlId?: TimeControlId;
        whiteTimeMs?: number;
        blackTimeMs?: number;
        timeoutWinner?: PieceColor | null;
      }
    ) => {
      try {
        const payload: SavedChessGameState = {
          pgn: game.pgn(),
          fen: game.fen(),
          lastMove: latestMove,
          clockEnabled: overrides?.clockEnabled ?? clockEnabledRef.current,
          timeControlId: overrides?.timeControlId ?? timeControlIdRef.current,
          whiteTimeMs: overrides?.whiteTimeMs ?? whiteTimeMsRef.current,
          blackTimeMs: overrides?.blackTimeMs ?? blackTimeMsRef.current,
          timeoutWinner:
            overrides?.timeoutWinner !== undefined
              ? overrides.timeoutWinner
              : timeoutWinnerRef.current,
          updatedAt: Date.now(),
        };
        localStorage.setItem(SAVED_CHESS_GAME_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // ignore storage errors
      }
    },
    []
  );

  // Calculate captured pieces & material difference
  const updateCapturedPiecesAndMaterial = (history: Move[]) => {
    const whiteCaps: PieceType[] = [];
    const blackCaps: PieceType[] = [];

    for (const move of history) {
      if (move.captured) {
        if (move.color === 'w') {
          // White captured a black piece
          whiteCaps.push(move.captured as PieceType);
        } else {
          // Black captured a white piece
          blackCaps.push(move.captured as PieceType);
        }
      }
    }

    setCapturedWhite(whiteCaps);
    setCapturedBlack(blackCaps);

    const whiteValue = whiteCaps.reduce((acc, p) => acc + PIECE_VALUES[p], 0);
    const blackValue = blackCaps.reduce((acc, p) => acc + PIECE_VALUES[p], 0);
    setMaterialDifference(whiteValue - blackValue);
  };

  // Find the square where the current side's king is situated
  const findKingSquare = (game: Chess, color: PieceColor): Square | null => {
    const boardState = game.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = boardState[r][c];
        if (piece && piece.type === 'k' && piece.color === color) {
          return piece.square as Square;
        }
      }
    }
    return null;
  };

  // Group linear move history into paired rounds (1. e4 e5, 2. Nf3 ...) with running material difference
  const formatMoveRecords = (history: Move[]): ChessMoveRecord[] => {
    const records: ChessMoveRecord[] = [];
    let runningMaterialDiff = 0; // Positive = White advantage, Negative = Black advantage

    for (let i = 0; i < history.length; i += 2) {
      const moveNumber = Math.floor(i / 2) + 1;
      const whiteMove = history[i];
      const blackMove = history[i + 1];

      let whiteRecord: ChessMoveRecord['white'] = undefined;
      if (whiteMove) {
        if (whiteMove.captured) {
          runningMaterialDiff += PIECE_VALUES[whiteMove.captured as PieceType] || 0;
        }
        if (whiteMove.promotion) {
          runningMaterialDiff +=
            (PIECE_VALUES[whiteMove.promotion as PieceType] || 0) - PIECE_VALUES.p;
        }
        whiteRecord = {
          san: whiteMove.san,
          from: whiteMove.from,
          to: whiteMove.to,
          captured: whiteMove.captured as PieceType | undefined,
          piece: whiteMove.piece as PieceType,
          promotion: whiteMove.promotion as PieceType | undefined,
          materialDiffAfter: runningMaterialDiff,
        };
      }

      let blackRecord: ChessMoveRecord['black'] = undefined;
      if (blackMove) {
        if (blackMove.captured) {
          runningMaterialDiff -= PIECE_VALUES[blackMove.captured as PieceType] || 0;
        }
        if (blackMove.promotion) {
          runningMaterialDiff -=
            (PIECE_VALUES[blackMove.promotion as PieceType] || 0) - PIECE_VALUES.p;
        }
        blackRecord = {
          san: blackMove.san,
          from: blackMove.from,
          to: blackMove.to,
          captured: blackMove.captured as PieceType | undefined,
          piece: blackMove.piece as PieceType,
          promotion: blackMove.promotion as PieceType | undefined,
          materialDiffAfter: runningMaterialDiff,
        };
      }

      records.push({
        moveNumber,
        white: whiteRecord,
        black: blackRecord,
      });
    }
    return records;
  };

  // Sync state from the internal chess.js instance
  const syncGameState = useCallback(() => {
    const game = gameRef.current;
    setBoard(game.board() as (BoardSquare | null)[][]);
    const currentTurn = game.turn();
    setTurn(currentTurn);

    const historyVerbose = game.history({ verbose: true });
    updateCapturedPiecesAndMaterial(historyVerbose);
    setMoveHistory(formatMoveRecords(historyVerbose));

    const inCheck = game.inCheck();
    if (inCheck) {
      const kingSq = findKingSquare(game, currentTurn);
      setCheckSquare(kingSq);
    } else {
      setCheckSquare(null);
    }

    // Check if game ended on timeout
    if (timeoutWinnerRef.current) {
      const tw = timeoutWinnerRef.current;
      setGameStatus({
        isOver: true,
        winner: tw,
        reason: 'timeout',
        inCheck,
        description:
          tw === 'w'
            ? 'Motstanderen gikk tom for tid! Hvit vinner på tid.'
            : 'Tiden gikk ut! Svart vinner på tid.',
      });
      return;
    }

    // Determine standard chess game-over conditions
    if (game.isGameOver()) {
      let winner: PieceColor | 'draw' | null = null;
      let reason: GameTerminationReason = 'draw';
      let description = 'Partiet er avsluttet.';

      if (game.isCheckmate()) {
        winner = currentTurn === 'w' ? 'b' : 'w';
        reason = 'checkmate';
        description = winner === 'w' ? 'Sjakkmatt! Hvit vinner.' : 'Sjakkmatt! Svart vinner.';
      } else if (game.isStalemate()) {
        winner = 'draw';
        reason = 'stalemate';
        description = 'Remis ved patt. Ingen lovlige trekk.';
      } else if (game.isThreefoldRepetition()) {
        winner = 'draw';
        reason = 'threefold_repetition';
        description = 'Remis ved tre gangers stillingsgjentakelse.';
      } else if (game.isInsufficientMaterial()) {
        winner = 'draw';
        reason = 'insufficient_material';
        description = 'Remis på grunn av utilstrekkelig materiell.';
      } else if (game.isDraw()) {
        winner = 'draw';
        reason = 'draw';
        description = 'Remis etter sjakkreglene.';
      }

      setGameStatus({
        isOver: true,
        winner,
        reason,
        inCheck,
        description,
      });
    } else {
      setGameStatus({
        isOver: false,
        winner: null,
        reason: null,
        inCheck,
        description: inCheck ? 'Sjakk!' : '',
      });
    }
  }, []);

  // Apply move increment (+5s if enabled on current preset)
  const applyIncrementForSide = useCallback((side: PieceColor, gameIsOver: boolean) => {
    if (!clockEnabledRef.current || gameIsOver) return;
    const preset = getPresetById(timeControlIdRef.current);
    if (preset.incrementSeconds <= 0) return;

    const bonusMs = preset.incrementSeconds * 1000;
    if (side === 'w') {
      const next = whiteTimeMsRef.current + bonusMs;
      whiteTimeMsRef.current = next;
      setWhiteTimeMs(next);
    } else {
      const next = blackTimeMsRef.current + bonusMs;
      blackTimeMsRef.current = next;
      setBlackTimeMs(next);
    }
    setLastIncrementBonus({
      color: side,
      seconds: preset.incrementSeconds,
      timestamp: Date.now(),
    });
  }, []);

  // Bot move execution
  const executeBotMove = useCallback(() => {
    const game = gameRef.current;
    if (game.isGameOver() || timeoutWinnerRef.current || game.turn() !== 'b') {
      setIsBotThinking(false);
      return;
    }

    setIsBotThinking(true);

    botTimerRef.current = window.setTimeout(() => {
      if (timeoutWinnerRef.current || game.isGameOver()) {
        setIsBotThinking(false);
        return;
      }

      let selectedFrom: string | null = null;
      let selectedTo: string | null = null;
      let selectedPromotion: string = 'q';

      const attachedBrain = activeBotRef.current?.attachedBrain;
      if (attachedBrain && attachedBrain.weights?.params?.length > 0) {
        try {
          const brainNet = new MlpValueNetwork();
          brainNet.restoreWeights(attachedBrain.weights);
          const simChess = new Chess(game.fen());
          const sel = selectMoveWith5x5Transfer8x8(
            simChess,
            brainNet,
            brainRngRef.current,
            tempBrainInputRef.current,
            0.01
          );
          selectedFrom = sel.uci.slice(0, 2);
          selectedTo = sel.uci.slice(2, 4);
          if (sel.uci.length >= 5) {
            selectedPromotion = sel.uci[4];
          }
        } catch {
          selectedFrom = null;
        }
      }

      if (!selectedFrom || !selectedTo) {
        const botMove = RandomOpponent.selectMove(game);
        if (!botMove) {
          setIsBotThinking(false);
          return;
        }
        selectedFrom = botMove.from;
        selectedTo = botMove.to;
        selectedPromotion = botMove.promotion || 'q';
      }

      try {
        const result = game.move({
          from: selectedFrom,
          to: selectedTo,
          promotion: selectedPromotion,
        });

        if (result) {
          const mv = { from: result.from, to: result.to };
          setLastMove(mv);
          applyIncrementForSide('b', game.isGameOver());
          persistGameToStorage(game, mv);

          const isCheckmate = game.isCheckmate();
          const inCheck = game.inCheck();
          const isCastle =
            result.san.startsWith('O-O') ||
            result.flags.includes('k') ||
            result.flags.includes('q');
          const isPromotion = Boolean(result.promotion);
          const isCapture = Boolean(result.captured);

          soundEffects.playContextualMove({
            isCapture,
            isCastle,
            isPromotion,
            isCheck: inCheck && !isCheckmate,
            isCheckmate,
            winner: isCheckmate ? 'bot' : undefined,
            san: result.san,
            flags: result.flags,
          });
        }
      } catch (err) {
        console.error('Feil under utførelse av motstanderens trekk:', err);
      } finally {
        setIsBotThinking(false);
        syncGameState();
      }
    }, 450); // Clean ~450ms human-friendly reaction time
  }, [syncGameState, persistGameToStorage, applyIncrementForSide]);

  // Handle square selection / piece move by player (White)
  const handleSquareClick = useCallback(
    (square: Square) => {
      if (gameStatus.isOver || isBotThinking || turn !== 'w') {
        return;
      }

      const game = gameRef.current;
      const clickedPiece = game.get(square);

      // If a square is already selected
      if (selectedSquare) {
        // If clicking the same square, deselect
        if (selectedSquare === square) {
          setSelectedSquare(null);
          setLegalMoves([]);
          setLegalCaptures([]);
          return;
        }

        // If clicking another piece of our own color, select that piece instead
        if (clickedPiece && clickedPiece.color === 'w') {
          setSelectedSquare(square);
          const moves = game.moves({ square, verbose: true });
          setLegalMoves(moves.map((m) => m.to));
          setLegalCaptures(
            moves
              .filter((m) => m.captured || m.flags.includes('c') || m.flags.includes('e'))
              .map((m) => m.to)
          );
          return;
        }

        // Check if destination is a legal move
        const possibleMoves = game.moves({ square: selectedSquare, verbose: true });
        const targetMove = possibleMoves.find((m) => m.to === square);

        if (targetMove) {
          // Check for pawn promotion
          const selectedPiece = game.get(selectedSquare);
          const isPawnPromotion =
            selectedPiece &&
            selectedPiece.type === 'p' &&
            ((selectedPiece.color === 'w' && square.endsWith('8')) ||
              (selectedPiece.color === 'b' && square.endsWith('1')));

          if (isPawnPromotion) {
            setPendingPromotion({
              from: selectedSquare,
              to: square,
              color: 'w',
            });
            return;
          }

          // Regular move
          try {
            const result = game.move({
              from: selectedSquare,
              to: square,
            });

            if (result) {
              const mv = { from: result.from, to: result.to };
              setLastMove(mv);
              applyIncrementForSide('w', game.isGameOver());
              persistGameToStorage(game, mv);
              setSelectedSquare(null);
              setLegalMoves([]);
              setLegalCaptures([]);

              const isCheckmate = game.isCheckmate();
              const inCheck = game.inCheck();
              const isCastle =
                result.san.startsWith('O-O') ||
                result.flags.includes('k') ||
                result.flags.includes('q');
              const isPromotion = Boolean(result.promotion);
              const isCapture = Boolean(result.captured);

              soundEffects.playContextualMove({
                isCapture,
                isCastle,
                isPromotion,
                isCheck: inCheck && !isCheckmate,
                isCheckmate,
                winner: isCheckmate ? 'player' : undefined,
                san: result.san,
                flags: result.flags,
              });

              syncGameState();

              // Trigger bot move
              if (!game.isGameOver() && !timeoutWinnerRef.current) {
                executeBotMove();
              }
            }
          } catch (err) {
            console.error('Ulovlig trekk:', err);
          }
          return;
        }

        // Clicked an invalid destination, deselect
        setSelectedSquare(null);
        setLegalMoves([]);
        setLegalCaptures([]);
        return;
      }

      // No square currently selected: select if piece belongs to white
      if (clickedPiece && clickedPiece.color === 'w') {
        setSelectedSquare(square);
        const moves = game.moves({ square, verbose: true });
        setLegalMoves(moves.map((m) => m.to));
        setLegalCaptures(
          moves
            .filter((m) => m.captured || m.flags.includes('c') || m.flags.includes('e'))
            .map((m) => m.to)
        );
      }
    },
    [
      gameStatus.isOver,
      isBotThinking,
      turn,
      selectedSquare,
      syncGameState,
      executeBotMove,
      persistGameToStorage,
      applyIncrementForSide,
    ]
  );

  // Complete pawn promotion
  const handlePromotionSelect = useCallback(
    (pieceType: PieceType) => {
      if (!pendingPromotion) return;
      const game = gameRef.current;

      try {
        const result = game.move({
          from: pendingPromotion.from,
          to: pendingPromotion.to,
          promotion: pieceType,
        });

        if (result) {
          const mv = { from: result.from, to: result.to };
          setLastMove(mv);
          applyIncrementForSide('w', game.isGameOver());
          persistGameToStorage(game, mv);
          setSelectedSquare(null);
          setLegalMoves([]);
          setLegalCaptures([]);
          setPendingPromotion(null);

          const isCheckmate = game.isCheckmate();
          const inCheck = game.inCheck();
          const isCapture = Boolean(result.captured);

          soundEffects.playContextualMove({
            isCapture,
            isPromotion: true,
            isCheck: inCheck && !isCheckmate,
            isCheckmate,
            winner: isCheckmate ? 'player' : undefined,
            san: result.san,
            flags: result.flags,
          });

          syncGameState();

          if (!game.isGameOver() && !timeoutWinnerRef.current) {
            executeBotMove();
          }
        }
      } catch (err) {
        console.error('Feil under bondeforvandling:', err);
        setPendingPromotion(null);
      }
    },
    [pendingPromotion, syncGameState, executeBotMove, persistGameToStorage, applyIncrementForSide]
  );

  const handleCancelPromotion = useCallback(() => {
    setPendingPromotion(null);
    setSelectedSquare(null);
    setLegalMoves([]);
    setLegalCaptures([]);
  }, []);

  // Undo full round (reverts Black's move + White's move)
  const undoMove = useCallback(() => {
    if (botTimerRef.current !== null) {
      clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    setIsBotThinking(false);
    setSelectedSquare(null);
    setLegalMoves([]);
    setLegalCaptures([]);
    setPendingPromotion(null);
    timeoutWinnerRef.current = null;

    const game = gameRef.current;
    const history = game.history();
    if (history.length === 0) return;

    if (game.turn() === 'b') {
      game.undo();
    } else {
      game.undo(); // Black's move
      game.undo(); // White's move
    }

    const updatedHistory = game.history({ verbose: true });
    let prevMove: { from: string; to: string } | null = null;
    if (updatedHistory.length > 0) {
      const prev = updatedHistory[updatedHistory.length - 1];
      prevMove = { from: prev.from, to: prev.to };
      setLastMove(prevMove);
    } else {
      setLastMove(null);
    }

    // Ensure clocks have time if undoing after a timeout
    if (clockEnabledRef.current && whiteTimeMsRef.current <= 0) {
      whiteTimeMsRef.current = 15000;
      setWhiteTimeMs(15000);
    }
    if (clockEnabledRef.current && blackTimeMsRef.current <= 0) {
      blackTimeMsRef.current = 15000;
      setBlackTimeMs(15000);
    }

    persistGameToStorage(game, prevMove, { timeoutWinner: null });
    soundEffects.playUndo();
    syncGameState();
  }, [syncGameState, persistGameToStorage]);

  // Restart / New Game (resets board and resets clocks to the selected time control)
  const resetGame = useCallback(() => {
    if (botTimerRef.current !== null) {
      clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    setIsBotThinking(false);
    timeoutWinnerRef.current = null;

    const freshGame = new Chess();
    gameRef.current = freshGame;
    setSelectedSquare(null);
    setLegalMoves([]);
    setLegalCaptures([]);
    setLastMove(null);
    setPendingPromotion(null);
    setLastIncrementBonus(null);

    const preset = getPresetById(timeControlIdRef.current);
    const fullTimeMs = preset.minutes * 60 * 1000;
    whiteTimeMsRef.current = fullTimeMs;
    blackTimeMsRef.current = fullTimeMs;
    setWhiteTimeMs(fullTimeMs);
    setBlackTimeMs(fullTimeMs);

    persistGameToStorage(freshGame, null, {
      whiteTimeMs: fullTimeMs,
      blackTimeMs: fullTimeMs,
      timeoutWinner: null,
    });
    syncGameState();
    soundEffects.playMove();
  }, [syncGameState, persistGameToStorage]);

  // Toggle optional clock on/off ("klokke som tilvalg")
  const handleToggleClock = useCallback(
    (enabled?: boolean) => {
      const nextEnabled = enabled !== undefined ? enabled : !clockEnabledRef.current;
      clockEnabledRef.current = nextEnabled;
      setClockEnabled(nextEnabled);

      const preset = getPresetById(timeControlIdRef.current);
      const fullTimeMs = preset.minutes * 60 * 1000;

      // If turning clock off while game was over due to timeout, clear timeout status
      if (!nextEnabled && timeoutWinnerRef.current) {
        timeoutWinnerRef.current = null;
        syncGameState();
      }

      // If turning clock on and clocks were at 0 or fresh game, reset to full preset time
      let nextW = whiteTimeMsRef.current;
      let nextB = blackTimeMsRef.current;
      if (
        nextEnabled &&
        (nextW <= 0 || nextB <= 0 || gameRef.current.history().length === 0)
      ) {
        nextW = fullTimeMs;
        nextB = fullTimeMs;
        whiteTimeMsRef.current = nextW;
        blackTimeMsRef.current = nextB;
        setWhiteTimeMs(nextW);
        setBlackTimeMs(nextB);
        if (timeoutWinnerRef.current) {
          timeoutWinnerRef.current = null;
          syncGameState();
        }
      }

      persistGameToStorage(gameRef.current, lastMoveRef.current, {
        clockEnabled: nextEnabled,
        whiteTimeMs: nextW,
        blackTimeMs: nextB,
        timeoutWinner: timeoutWinnerRef.current,
      });
    },
    [syncGameState, persistGameToStorage]
  );

  // Select a specific time control preset (3+5s, 5+5s, 10+5s, 15+5s, 3+0, 5+0, 10+0, 15+0)
  const handleSelectTimeControl = useCallback(
    (presetId: TimeControlId) => {
      const preset = getPresetById(presetId);
      const fullTimeMs = preset.minutes * 60 * 1000;

      clockEnabledRef.current = true;
      timeControlIdRef.current = presetId;
      whiteTimeMsRef.current = fullTimeMs;
      blackTimeMsRef.current = fullTimeMs;

      setClockEnabled(true);
      setTimeControlId(presetId);
      setWhiteTimeMs(fullTimeMs);
      setBlackTimeMs(fullTimeMs);
      setLastIncrementBonus(null);

      if (timeoutWinnerRef.current) {
        timeoutWinnerRef.current = null;
        syncGameState();
      }

      persistGameToStorage(gameRef.current, lastMoveRef.current, {
        clockEnabled: true,
        timeControlId: presetId,
        whiteTimeMs: fullTimeMs,
        blackTimeMs: fullTimeMs,
        timeoutWinner: null,
      });
    },
    [syncGameState, persistGameToStorage]
  );

  // Active countdown interval when clockEnabled is true and game is in progress
  useEffect(() => {
    if (!clockEnabled || gameStatus.isOver || !isGameViewActive) {
      return;
    }

    let lastTick = Date.now();
    let saveTickCounter = 0;

    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const delta = Math.max(0, now - lastTick);
      lastTick = now;

      if (gameRef.current.isGameOver() || timeoutWinnerRef.current) {
        return;
      }

      const currentTurn = gameRef.current.turn();
      saveTickCounter += 1;

      if (currentTurn === 'w') {
        const nextWhite = Math.max(0, whiteTimeMsRef.current - delta);
        whiteTimeMsRef.current = nextWhite;
        setWhiteTimeMs(nextWhite);

        if (nextWhite <= 0) {
          timeoutWinnerRef.current = 'b';
          if (botTimerRef.current !== null) {
            clearTimeout(botTimerRef.current);
            botTimerRef.current = null;
          }
          setIsBotThinking(false);
          persistGameToStorage(gameRef.current, lastMoveRef.current, {
            whiteTimeMs: 0,
            timeoutWinner: 'b',
          });
          soundEffects.playCheckmate('bot');
          syncGameState();
          return;
        }
      } else {
        const nextBlack = Math.max(0, blackTimeMsRef.current - delta);
        blackTimeMsRef.current = nextBlack;
        setBlackTimeMs(nextBlack);

        if (nextBlack <= 0) {
          timeoutWinnerRef.current = 'w';
          if (botTimerRef.current !== null) {
            clearTimeout(botTimerRef.current);
            botTimerRef.current = null;
          }
          setIsBotThinking(false);
          persistGameToStorage(gameRef.current, lastMoveRef.current, {
            blackTimeMs: 0,
            timeoutWinner: 'w',
          });
          soundEffects.playCheckmate('player');
          syncGameState();
          return;
        }
      }

      // Periodically persist remaining clock time every ~2 seconds
      if (saveTickCounter % 20 === 0) {
        persistGameToStorage(gameRef.current, lastMoveRef.current);
      }
    }, 100);

    return () => {
      clearInterval(intervalId);
    };
  }, [clockEnabled, gameStatus.isOver, isGameViewActive, syncGameState, persistGameToStorage]);

  // Clear increment bonus badge after 1.4 seconds
  useEffect(() => {
    if (!lastIncrementBonus) return;
    const t = window.setTimeout(() => {
      setLastIncrementBonus(null);
    }, 1400);
    return () => clearTimeout(t);
  }, [lastIncrementBonus]);

  // Initialize and restore saved game on mount so the user can continue right where they left off
  useEffect(() => {
    if (!hasRestoredInitialGameRef.current) {
      hasRestoredInitialGameRef.current = true;
      try {
        const raw = localStorage.getItem(SAVED_CHESS_GAME_STORAGE_KEY);
        if (raw) {
          const parsed: SavedChessGameState = JSON.parse(raw);

          // Restore clock preferences and remaining times
          if (typeof parsed.clockEnabled === 'boolean') {
            clockEnabledRef.current = parsed.clockEnabled;
            setClockEnabled(parsed.clockEnabled);
          }
          if (parsed.timeControlId && TIME_CONTROL_PRESETS.some((p) => p.id === parsed.timeControlId)) {
            timeControlIdRef.current = parsed.timeControlId;
            setTimeControlId(parsed.timeControlId);
          }
          const preset = getPresetById(timeControlIdRef.current);
          const defaultMs = preset.minutes * 60 * 1000;

          if (typeof parsed.whiteTimeMs === 'number' && parsed.whiteTimeMs >= 0) {
            whiteTimeMsRef.current = parsed.whiteTimeMs;
            setWhiteTimeMs(parsed.whiteTimeMs);
          } else {
            whiteTimeMsRef.current = defaultMs;
            setWhiteTimeMs(defaultMs);
          }

          if (typeof parsed.blackTimeMs === 'number' && parsed.blackTimeMs >= 0) {
            blackTimeMsRef.current = parsed.blackTimeMs;
            setBlackTimeMs(parsed.blackTimeMs);
          } else {
            blackTimeMsRef.current = defaultMs;
            setBlackTimeMs(defaultMs);
          }

          if (parsed.timeoutWinner === 'w' || parsed.timeoutWinner === 'b') {
            timeoutWinnerRef.current = parsed.timeoutWinner;
          }

          const restoredGame = new Chess();
          let loaded = false;
          if (parsed.pgn && parsed.pgn.trim().length > 0) {
            try {
              restoredGame.loadPgn(parsed.pgn);
              loaded = true;
            } catch {
              loaded = false;
            }
          }
          if (!loaded && parsed.fen) {
            try {
              restoredGame.load(parsed.fen);
              loaded = true;
            } catch {
              loaded = false;
            }
          }
          if (loaded) {
            gameRef.current = restoredGame;
            if (parsed.lastMove) {
              setLastMove(parsed.lastMove);
            } else {
              const hist = restoredGame.history({ verbose: true });
              if (hist.length > 0) {
                const last = hist[hist.length - 1];
                setLastMove({ from: last.from, to: last.to });
              }
            }
          }
        }
      } catch {
        // ignore invalid saved state
      }
    }

    syncGameState();
    if (
      !gameRef.current.isGameOver() &&
      !timeoutWinnerRef.current &&
      gameRef.current.turn() === 'b'
    ) {
      executeBotMove();
    }
  }, [syncGameState, executeBotMove]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (botTimerRef.current !== null) {
        clearTimeout(botTimerRef.current);
      }
    };
  }, []);

  return {
    board,
    turn,
    selectedSquare,
    legalMoves,
    legalCaptures,
    lastMove,
    isBotThinking,
    pendingPromotion,
    moveHistory,
    capturedWhite,
    capturedBlack,
    materialDifference,
    checkSquare,
    gameStatus,
    handleSquareClick,
    handlePromotionSelect,
    handleCancelPromotion,
    undoMove,
    resetGame,
    canUndo: moveHistory.length > 0 && !isBotThinking,
    // Chess Clock & Time Control
    clockEnabled,
    timeControlId,
    activeTimeControl,
    whiteTimeMs,
    blackTimeMs,
    lastIncrementBonus,
    onToggleClock: handleToggleClock,
    onSelectTimeControl: handleSelectTimeControl,
  };
}

