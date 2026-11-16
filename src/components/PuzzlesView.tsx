import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Chess, Square } from 'chess.js';
import { motion, AnimatePresence } from 'motion/react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BADGE_MIN_SOLVED_REQUIRED,
  BadgeTier,
  PUZZLE_LEVELS,
  PuzzleDocument,
  UserPuzzleBadge,
  UserPuzzleStats,
  MIXED_FINAL_THEME_ID,
  buildBadgeKey,
  getBadgeTierForElo,
  getLevelForRating,
  getThemeLabel,
} from '../types/puzzle';
import {
  getActivePlayerStatsId,
  subscribeToUserPuzzleStats,
  saveUserPuzzleRoundStatsToFirestore,
  subscribeToUserPuzzleBadges,
  awardUserPuzzleBadgeToFirestore,
} from '../services/puzzleService';
import { auth } from '../firebase';
import { BoardSquare, PieceColor } from '../types/chess';
import { Chessboard } from './Chessboard';
import { soundEffects } from '../audio/soundFx';
import {
  Timer,
  CheckCircle2,
  XCircle,
  Lightbulb,
  SkipForward,
  Play,
  Pause,
  Trophy,
  ArrowRight,
  Sparkles,
  Award,
  Star,
  Flame,
  Database,
  ShieldCheck,
  Lock,
  RotateCcw,
} from 'lucide-react';

interface PuzzlesViewProps {
  puzzles: PuzzleDocument[];
  isLoading: boolean;
  onOpenAdmin: (preselectedLevel?: number) => void;
}

const ROUND_DURATION_SECONDS = 180; // 3 minutes per round
const TRANSITION_COUNTDOWN_SECONDS = 3; // 3-second countdown before next level/round starts automatically
const LEVEL_CELEBRATION_DURATION_MS = 1500; // 1.5-second confetti & glitter burst right before the info box appears
const PUZZLE_PROGRESS_STORAGE_KEY = 'openzero_puzzle_progress_v1';

interface SavedPuzzleProgressCheckpoint {
  selectedLevel: number;
  selectedTheme: string | null;
  completedThemesOnLevel: string[];
  solvedInRound: number;
  failedInRound: number;
  solvedEloSumInRound: number;
  timeLeft: number;
  isRoundTimerPaused: boolean;
  roundQueueIds: string[];
  currentPuzzleIdx: number;
  activePuzzleId: string | null;
  activeBoardFen: string | null;
  activeSolutionStep: number;
  activePlayerColor: PieceColor;
  activeLastMove: { from: string; to: string } | null;
  updatedAt: number;
}

function loadSavedPuzzleCheckpoint(): SavedPuzzleProgressCheckpoint | null {
  try {
    const raw = localStorage.getItem(PUZZLE_PROGRESS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const level = Math.max(1, Math.min(25, Number(parsed.selectedLevel || 1)));
    const timeLeft = Math.max(1, Math.min(ROUND_DURATION_SECONDS, Number(parsed.timeLeft || ROUND_DURATION_SECONDS)));

    return {
      selectedLevel: level,
      selectedTheme: typeof parsed.selectedTheme === 'string' ? parsed.selectedTheme : null,
      completedThemesOnLevel: Array.isArray(parsed.completedThemesOnLevel)
        ? parsed.completedThemesOnLevel.map(String)
        : [],
      solvedInRound: Math.max(0, Number(parsed.solvedInRound || 0)),
      failedInRound: Math.max(0, Number(parsed.failedInRound || 0)),
      solvedEloSumInRound: Math.max(0, Number(parsed.solvedEloSumInRound || 0)),
      timeLeft,
      isRoundTimerPaused: Boolean(parsed.isRoundTimerPaused),
      roundQueueIds: Array.isArray(parsed.roundQueueIds) ? parsed.roundQueueIds.map(String) : [],
      currentPuzzleIdx: Math.max(0, Number(parsed.currentPuzzleIdx || 0)),
      activePuzzleId: typeof parsed.activePuzzleId === 'string' ? parsed.activePuzzleId : null,
      activeBoardFen: typeof parsed.activeBoardFen === 'string' ? parsed.activeBoardFen : null,
      activeSolutionStep: Math.max(0, Number(parsed.activeSolutionStep || 0)),
      activePlayerColor: parsed.activePlayerColor === 'b' ? 'b' : 'w',
      activeLastMove:
        parsed.activeLastMove &&
        typeof parsed.activeLastMove.from === 'string' &&
        typeof parsed.activeLastMove.to === 'string'
          ? { from: parsed.activeLastMove.from, to: parsed.activeLastMove.to }
          : null,
      updatedAt: Number(parsed.updatedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

// Completely empty 8x8 board (no pieces) shown when no puzzles exist for the level in Firestore
const EMPTY_BOARD: (BoardSquare | null)[][] = Array.from({ length: 8 }, () =>
  Array(8).fill(null)
);

// Visual styling for each Elo-derived badge tier
const BADGE_TIER_STYLES: Record<
  BadgeTier,
  {
    name: string;
    bgClass: string;
    borderClass: string;
    textClass: string;
    iconBgClass: string;
    glowClass: string;
  }
> = {
  bronze: {
    name: 'Bronse',
    bgClass: 'bg-amber-950/45',
    borderClass: 'border-amber-600/60',
    textClass: 'text-amber-300',
    iconBgClass: 'bg-amber-500/20 border-amber-500/50 text-amber-300',
    glowClass: 'shadow-amber-500/15',
  },
  silver: {
    name: 'Sølv',
    bgClass: 'bg-slate-800/70',
    borderClass: 'border-slate-400/60',
    textClass: 'text-slate-200',
    iconBgClass: 'bg-slate-300/20 border-slate-300/50 text-slate-100',
    glowClass: 'shadow-slate-300/15',
  },
  gold: {
    name: 'Gull',
    bgClass: 'bg-yellow-950/45',
    borderClass: 'border-yellow-400/70',
    textClass: 'text-yellow-300',
    iconBgClass: 'bg-yellow-400/25 border-yellow-300/60 text-yellow-200',
    glowClass: 'shadow-yellow-400/20',
  },
  platinum: {
    name: 'Platina',
    bgClass: 'bg-cyan-950/45',
    borderClass: 'border-cyan-400/70',
    textClass: 'text-cyan-200',
    iconBgClass: 'bg-cyan-400/20 border-cyan-300/60 text-cyan-200',
    glowClass: 'shadow-cyan-400/20',
  },
  diamond: {
    name: 'Diamant',
    bgClass: 'bg-violet-950/50',
    borderClass: 'border-fuchsia-400/75',
    textClass: 'text-fuchsia-200',
    iconBgClass: 'bg-fuchsia-400/25 border-fuchsia-300/70 text-fuchsia-200',
    glowClass: 'shadow-fuchsia-400/25',
  },
};

// Decorative celebration particles for the level completion info box
const CELEBRATION_PARTICLES = [
  { id: 1, x: -130, y: -85, delay: 0.05, scale: 1.1, color: 'text-emerald-400' },
  { id: 2, x: 135, y: -75, delay: 0.12, scale: 0.9, color: 'text-amber-300' },
  { id: 3, x: -145, y: 25, delay: 0.18, scale: 0.85, color: 'text-amber-400' },
  { id: 4, x: 145, y: 35, delay: 0.08, scale: 1.05, color: 'text-emerald-300' },
  { id: 5, x: -75, y: -115, delay: 0.15, scale: 0.8, color: 'text-teal-300' },
  { id: 6, x: 85, y: -110, delay: 0.22, scale: 0.95, color: 'text-yellow-300' },
];

const CONFETTI_COLORS = [
  'bg-amber-400',
  'bg-emerald-400',
  'bg-yellow-300',
  'bg-cyan-400',
  'bg-rose-400',
  'bg-violet-400',
  'bg-teal-300',
];

// 36 deterministic confetti ribbons bursting outward and fluttering down across the chessboard
const CONFETTI_PIECES = Array.from({ length: 36 }, (_, i) => {
  const angle = (i / 36) * Math.PI * 2 + (i % 3) * 0.18;
  const ring = (i % 4) + 1;
  const distance = 65 + ring * 52;
  const targetX = Math.round(Math.cos(angle) * distance);
  const peakY = Math.round(Math.sin(angle) * distance - 55);
  const fallY = peakY + 135 + (i % 5) * 22;
  return {
    id: i,
    targetX,
    peakY,
    fallY,
    rotate: (i % 2 === 0 ? 1 : -1) * (220 + (i % 7) * 55),
    delay: (i % 6) * 0.035,
    colorClass: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    isCircle: i % 4 === 0,
    isWide: i % 3 === 0,
  };
});

// 12 glittering star bursts around the board during the pre-infobox celebration
const GLITTER_STARS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2;
  const radius = i % 2 === 0 ? 155 : 215;
  return {
    id: i,
    x: Math.round(Math.cos(angle) * radius),
    y: Math.round(Math.sin(angle) * radius * 0.85),
    delay: (i % 4) * 0.08,
    scale: i % 2 === 0 ? 1.25 : 0.95,
    color: i % 2 === 0 ? 'text-amber-300' : 'text-emerald-300',
  };
});

// Fisher-Yates shuffle so puzzles are presented in random order every time
function shufflePuzzles<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getBoardFromChess(chess: Chess): (BoardSquare | null)[][] {
  return chess.board().map((row) =>
    row.map((cell) =>
      cell
        ? {
            square: cell.square as Square,
            type: cell.type,
            color: cell.color as PieceColor,
          }
        : null
    )
  );
}

function findKingInCheckSquare(chess: Chess): Square | null {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  const b = chess.board();
  for (const row of b) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === turn) {
        return cell.square as Square;
      }
    }
  }
  return null;
}

export interface LevelRoundItem {
  theme: string;
  label: string;
  puzzles: PuzzleDocument[];
  count: number;
  avgElo: number;
  derivedLevel: number;
  isMixedFinal: boolean;
}

export const PuzzlesView: React.FC<PuzzlesViewProps> = ({ puzzles }) => {
  // Load initial checkpoint synchronously so user resumes immediately where they left off
  const initialCheckpointRef = useRef<SavedPuzzleProgressCheckpoint | null>(
    loadSavedPuzzleCheckpoint()
  );
  const hasRestoredSessionOnBoardRef = useRef<boolean>(false);
  const hasSyncedInitialFirestoreProgressRef = useRef<boolean>(false);

  const [selectedLevel, setSelectedLevel] = useState<number>(
    () => initialCheckpointRef.current?.selectedLevel ?? 1
  );
  const [selectedTheme, setSelectedTheme] = useState<string | null>(
    () => initialCheckpointRef.current?.selectedTheme ?? null
  );

  // Track which rounds on the current level have been completed
  const [completedThemesOnLevel, setCompletedThemesOnLevel] = useState<string[]>(
    () => initialCheckpointRef.current?.completedThemesOnLevel ?? []
  );

  // Active 3-minute round state
  const [isRoundActive, setIsRoundActive] = useState<boolean>(false);
  const [isRoundTimerPaused, setIsRoundTimerPaused] = useState<boolean>(
    () => initialCheckpointRef.current?.isRoundTimerPaused ?? false
  );
  const [timeLeft, setTimeLeft] = useState<number>(
    () => initialCheckpointRef.current?.timeLeft ?? ROUND_DURATION_SECONDS
  );
  const [roundQueue, setRoundQueue] = useState<PuzzleDocument[]>([]);
  const [currentPuzzleIdx, setCurrentPuzzleIdx] = useState<number>(
    () => initialCheckpointRef.current?.currentPuzzleIdx ?? 0
  );

  // Round statistics (restored from checkpoint so solved count in round is never lost)
  const [solvedInRound, setSolvedInRound] = useState<number>(
    () => initialCheckpointRef.current?.solvedInRound ?? 0
  );
  const [failedInRound, setFailedInRound] = useState<number>(
    () => initialCheckpointRef.current?.failedInRound ?? 0
  );
  const [solvedEloSumInRound, setSolvedEloSumInRound] = useState<number>(
    () => initialCheckpointRef.current?.solvedEloSumInRound ?? 0
  );

  // User's persistent puzzle statistics & dynamic badges stored in Firestore
  const [playerStatsId, setPlayerStatsId] = useState<string>(() => getActivePlayerStatsId());
  const [userPuzzleStats, setUserPuzzleStats] = useState<UserPuzzleStats | null>(null);
  const [userBadges, setUserBadges] = useState<UserPuzzleBadge[]>([]);
  const [newlyAwardedBadge, setNewlyAwardedBadge] = useState<UserPuzzleBadge | null>(null);
  const [showBadgeToast, setShowBadgeToast] = useState<boolean>(false);
  const [isSavingStats, setIsSavingStats] = useState<boolean>(false);
  const badgeAwardedInCurrentRoundRef = useRef<boolean>(false);
  const badgeToastTimeoutRef = useRef<number | null>(null);

  // Stage 1: Celebration animation (confetti & glitter burst) right when a level is passed, before the info box appears
  const [isCelebratingLevelPass, setIsCelebratingLevelPass] = useState<boolean>(false);
  const celebrationTimeoutRef = useRef<number | null>(null);

  // Stage 2: Info box + automatic 3-0 countdown between rounds / when a level is passed
  const [isRoundFinished, setIsRoundFinished] = useState<boolean>(false);
  const [isLevelPassed, setIsLevelPassed] = useState<boolean>(false);
  const [nextRoundCountdown, setNextRoundCountdown] = useState<number | null>(null);
  const [isCountdownPaused, setIsCountdownPaused] = useState<boolean>(false);

  // Chess puzzle state for the active puzzle (defaults to EMPTY_BOARD if no puzzles)
  const chessRef = useRef<Chess | null>(null);
  const [board, setBoard] = useState<(BoardSquare | null)[][]>(EMPTY_BOARD);
  const [turn, setTurn] = useState<PieceColor>('w');
  const [playerColor, setPlayerColor] = useState<PieceColor>('w');
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<string[]>([]);
  const [legalCaptures, setLegalCaptures] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [checkSquare, setCheckSquare] = useState<Square | null>(null);

  // Solution move sequence tracking
  const [solutionMoves, setSolutionMoves] = useState<string[]>([]);
  const [solutionStep, setSolutionStep] = useState<number>(0);
  const [puzzleFeedback, setPuzzleFeedback] = useState<
    'solving' | 'correct_step' | 'solved' | 'wrong'
  >('solving');
  const [hintSquare, setHintSquare] = useState<Square | null>(null);

  // Sync playerStatsId when Firebase Auth state changes and subscribe to Firestore stats + badges
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, () => {
      setPlayerStatsId(getActivePlayerStatsId());
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const unsubStats = subscribeToUserPuzzleStats(playerStatsId, (stats) => {
      setUserPuzzleStats(stats);
    });
    const unsubBadges = subscribeToUserPuzzleBadges(playerStatsId, (badges) => {
      setUserBadges(badges);
    });
    return () => {
      unsubStats();
      unsubBadges();
    };
  }, [playerStatsId]);

  // Clean up timeouts on unmount
  useEffect(() => {
    return () => {
      if (celebrationTimeoutRef.current !== null) {
        clearTimeout(celebrationTimeoutRef.current);
      }
      if (badgeToastTimeoutRef.current !== null) {
        clearTimeout(badgeToastTimeoutRef.current);
      }
    };
  }, []);

  // Group puzzles strictly by their rating class / level (1..25), derived from Elo rating
  const puzzlesByLevel = useMemo(() => {
    const map = new Map<number, PuzzleDocument[]>();
    for (let lvl = 1; lvl <= 25; lvl++) {
      map.set(lvl, []);
    }
    for (const p of puzzles) {
      const targetLvl =
        p.level >= 1 && p.level <= 25 ? p.level : getLevelForRating(p.rating);
      const list = map.get(targetLvl);
      if (list) list.push(p);
    }
    return map;
  }, [puzzles]);

  // Build the ordered rounds for the selected level:
  // 1..K: Each individual Lichess theme on the level
  // Final round: MIXED_FINAL_THEME_ID ("Siste omgang: Alt blandet") mixing all puzzles on the level
  const roundsForSelectedLevel = useMemo<LevelRoundItem[]>(() => {
    const levelPuzzles = puzzlesByLevel.get(selectedLevel) || [];
    if (levelPuzzles.length === 0) return [];

    const themeMap = new Map<string, PuzzleDocument[]>();
    for (const p of levelPuzzles) {
      const themeKey = p.primaryTheme || p.themes[0] || 'middlegame';
      const existing = themeMap.get(themeKey) || [];
      existing.push(p);
      themeMap.set(themeKey, existing);
    }

    const themeRounds: LevelRoundItem[] = Array.from(themeMap.entries()).map(
      ([theme, list]) => {
        const avgElo = Math.round(
          list.reduce((sum, item) => sum + (item.rating || 0), 0) / Math.max(1, list.length)
        );
        return {
          theme,
          label: getThemeLabel(theme),
          puzzles: list,
          count: list.length,
          avgElo,
          derivedLevel: getLevelForRating(avgElo),
          isMixedFinal: false,
        };
      }
    );

    const mixedAvgElo = Math.round(
      levelPuzzles.reduce((sum, item) => sum + (item.rating || 0), 0) /
        Math.max(1, levelPuzzles.length)
    );

    // Always append the final mixed test ("Siste omgang: Alt blandet") at the end of the level
    themeRounds.push({
      theme: MIXED_FINAL_THEME_ID,
      label: getThemeLabel(MIXED_FINAL_THEME_ID),
      puzzles: levelPuzzles,
      count: levelPuzzles.length,
      avgElo: mixedAvgElo,
      derivedLevel: getLevelForRating(mixedAvgElo),
      isMixedFinal: true,
    });

    return themeRounds;
  }, [puzzlesByLevel, selectedLevel]);

  const currentLevelInfo = useMemo(
    () => PUZZLE_LEVELS.find((l) => l.level === selectedLevel) || PUZZLE_LEVELS[0],
    [selectedLevel]
  );

  const activePuzzle = roundQueue[currentPuzzleIdx] || null;

  // Map earned badges by badgeKey (L{level}_{theme}) for fast lookup
  const earnedBadgesByKey = useMemo(() => {
    const map = new Map<string, UserPuzzleBadge>();
    for (const b of userBadges) {
      map.set(b.badgeKey, b);
    }
    return map;
  }, [userBadges]);

  // Automatically sync completed themes on the active level from earned badges in Firestore
  useEffect(() => {
    if (userBadges.length === 0) return;
    const earnedThemesForLevel = userBadges
      .filter((b) => b.level === selectedLevel)
      .map((b) => b.theme);
    if (earnedThemesForLevel.length > 0) {
      setCompletedThemesOnLevel((prev) => {
        const merged = Array.from(new Set([...prev, ...earnedThemesForLevel]));
        return merged.length === prev.length ? prev : merged;
      });
    }
  }, [userBadges, selectedLevel]);

  // If no local checkpoint existed when opening the app, restore the user's progress from Firestore (userPuzzleStats)
  useEffect(() => {
    if (hasSyncedInitialFirestoreProgressRef.current) return;
    if (!userPuzzleStats) return;
    hasSyncedInitialFirestoreProgressRef.current = true;

    if (!initialCheckpointRef.current) {
      const savedLevel = Math.max(1, Math.min(25, userPuzzleStats.lastLevel || 1));
      const savedTheme = userPuzzleStats.lastTheme || null;
      const savedSolved = Math.max(0, userPuzzleStats.lastSolvedInRound || 0);
      const savedTimeLeft = Math.max(
        15,
        Math.min(
          ROUND_DURATION_SECONDS,
          ROUND_DURATION_SECONDS - (userPuzzleStats.lastTimeUsedSeconds || 0)
        )
      );

      setSelectedLevel(savedLevel);
      if (savedTheme) setSelectedTheme(savedTheme);
      setSolvedInRound(savedSolved);
      setTimeLeft(savedTimeLeft);
      hasRestoredSessionOnBoardRef.current = false;
    }
  }, [userPuzzleStats]);

  // Automatically save every progress change to localStorage so reopening the app continues right where the user left off
  useEffect(() => {
    try {
      const checkpoint: SavedPuzzleProgressCheckpoint = {
        selectedLevel,
        selectedTheme,
        completedThemesOnLevel,
        solvedInRound,
        failedInRound,
        solvedEloSumInRound,
        timeLeft: timeLeft > 0 ? timeLeft : ROUND_DURATION_SECONDS,
        isRoundTimerPaused,
        roundQueueIds: roundQueue.map((p) => p.id),
        currentPuzzleIdx,
        activePuzzleId: activePuzzle?.id ?? null,
        activeBoardFen: chessRef.current ? chessRef.current.fen() : null,
        activeSolutionStep: solutionStep,
        activePlayerColor: playerColor,
        activeLastMove: lastMove,
        updatedAt: Date.now(),
      };
      localStorage.setItem(PUZZLE_PROGRESS_STORAGE_KEY, JSON.stringify(checkpoint));
    } catch {
      // ignore storage quota errors
    }
  }, [
    selectedLevel,
    selectedTheme,
    completedThemesOnLevel,
    solvedInRound,
    failedInRound,
    solvedEloSumInRound,
    timeLeft,
    isRoundTimerPaused,
    roundQueue,
    currentPuzzleIdx,
    activePuzzle,
    solutionStep,
    playerColor,
    lastMove,
  ]);

  // Derived Elo rating for the active round/puzzle
  const activeRoundDerivedElo = useMemo(() => {
    if (solvedInRound > 0 && solvedEloSumInRound > 0) {
      return Math.round(solvedEloSumInRound / solvedInRound);
    }
    if (activePuzzle && Number.isFinite(activePuzzle.rating)) {
      return activePuzzle.rating;
    }
    const matchingRound = roundsForSelectedLevel.find((r) => r.theme === selectedTheme);
    if (matchingRound) {
      return matchingRound.avgElo;
    }
    return Math.round((currentLevelInfo.minRating + currentLevelInfo.maxRating) / 2);
  }, [
    solvedInRound,
    solvedEloSumInRound,
    activePuzzle,
    roundsForSelectedLevel,
    selectedTheme,
    currentLevelInfo,
  ]);

  const activeRoundTierInfo = useMemo(
    () => getBadgeTierForElo(activeRoundDerivedElo, selectedLevel),
    [activeRoundDerivedElo, selectedLevel]
  );

  const activeRoundBadgeKey = useMemo(
    () => buildBadgeKey(selectedLevel, selectedTheme || activePuzzle?.primaryTheme || 'middlegame'),
    [selectedLevel, selectedTheme, activePuzzle]
  );

  const existingBadgeForActiveRound = earnedBadgesByKey.get(activeRoundBadgeKey) || null;

  // Keep a ref to latest round state so callbacks and initialization effects never trigger re-render loops
  const roundQueueRef = useRef<PuzzleDocument[]>(roundQueue);
  roundQueueRef.current = roundQueue;

  const latestContextRef = useRef({
    playerStatsId,
    selectedLevel,
    selectedTheme,
    activePuzzle,
  });
  latestContextRef.current = {
    playerStatsId,
    selectedLevel,
    selectedTheme,
    activePuzzle,
  };

  const clearToEmptyBoard = useCallback(() => {
    chessRef.current = null;
    setBoard((prev) => (prev === EMPTY_BOARD ? prev : EMPTY_BOARD));
    setSelectedSquare(null);
    setLegalMoves((prev) => (prev.length === 0 ? prev : []));
    setLegalCaptures((prev) => (prev.length === 0 ? prev : []));
    setLastMove(null);
    setCheckSquare(null);
    setHintSquare(null);
    setSolutionMoves((prev) => (prev.length === 0 ? prev : []));
    setSolutionStep(0);
    setPlayerColor('w');
    setTurn('w');
  }, []);

  // Load a specific puzzle into the interactive board (with optional mid-puzzle state restoration)
  const loadPuzzleOnBoard = useCallback(
    (
      puzzle: PuzzleDocument,
      restoreState?: {
        fen: string | null;
        step: number;
        playerColor: PieceColor;
        lastMove: { from: string; to: string } | null;
      }
    ) => {
      try {
        const rawMoves = puzzle.moves
          .trim()
          .split(/\s+/)
          .filter((m) => m.length >= 2);

        setSelectedSquare(null);
        setLegalMoves((prev) => (prev.length === 0 ? prev : []));
        setLegalCaptures((prev) => (prev.length === 0 ? prev : []));
        setHintSquare(null);
        setPuzzleFeedback('solving');

        if (
          restoreState &&
          restoreState.fen &&
          restoreState.step >= 0 &&
          restoreState.step < rawMoves.length
        ) {
          try {
            const restoredChess = new Chess(restoreState.fen);
            const hasPieces = restoredChess
              .board()
              .some((row) => row.some((cell) => cell !== null));
            if (hasPieces && restoredChess.turn() === restoreState.playerColor) {
              chessRef.current = restoredChess;
              setPlayerColor(restoreState.playerColor);
              setSolutionMoves(rawMoves);
              setSolutionStep(restoreState.step);
              setLastMove(restoreState.lastMove);
              setBoard(getBoardFromChess(restoredChess));
              setTurn(restoredChess.turn() as PieceColor);
              setCheckSquare(findKingInCheckSquare(restoredChess));
              return;
            }
          } catch {
            // Fall through to fresh setup from puzzle.fen
          }
        }

        const chess = new Chess(puzzle.fen);
        chessRef.current = chess;

        if (rawMoves.length >= 2) {
          const setupMoveUci = rawMoves[0];
          const from = setupMoveUci.slice(0, 2) as Square;
          const to = setupMoveUci.slice(2, 4) as Square;
          const promotion = setupMoveUci.length > 4 ? setupMoveUci[4] : undefined;

          let moveObj = null;
          try {
            moveObj = chess.move({ from, to, promotion: promotion as any });
          } catch {
            try {
              moveObj = chess.move(setupMoveUci);
            } catch {
              moveObj = null;
            }
          }

          if (moveObj) {
            const solverColor = chess.turn() as PieceColor;
            setPlayerColor(solverColor);
            setTurn(solverColor);
            setSolutionMoves(rawMoves);
            setSolutionStep(1);
            setLastMove({ from: moveObj.from, to: moveObj.to });
            setBoard(getBoardFromChess(chess));
            setCheckSquare(findKingInCheckSquare(chess));
          } else {
            const solverColor = chess.turn() as PieceColor;
            setPlayerColor(solverColor);
            setTurn(solverColor);
            setSolutionMoves(rawMoves);
            setSolutionStep(0);
            setLastMove(null);
            setBoard(getBoardFromChess(chess));
            setCheckSquare(findKingInCheckSquare(chess));
          }
        } else {
          const solverColor = chess.turn() as PieceColor;
          setPlayerColor(solverColor);
          setTurn(solverColor);
          setSolutionMoves(rawMoves);
          setSolutionStep(0);
          setLastMove(null);
          setBoard(getBoardFromChess(chess));
          setCheckSquare(findKingInCheckSquare(chess));
        }
      } catch (err) {
        console.error('Could not load puzzle FEN:', err);
        clearToEmptyBoard();
      }
    },
    [clearToEmptyBoard]
  );

  // Guarantee that whenever an activePuzzle exists, its tactical position is set up on the chessboard
  useEffect(() => {
    if (!activePuzzle) return;
    const isBoardEmpty =
      board === EMPTY_BOARD ||
      !chessRef.current ||
      !board.some((row) => row.some((cell) => cell !== null));
    if (isBoardEmpty) {
      loadPuzzleOnBoard(activePuzzle);
    }
  }, [activePuzzle, board, loadPuzzleOnBoard]);

  // Helper to persist round solved count & current progress to Firestore (/puzzleStats/{statsId})
  const persistPuzzleStats = useCallback(
    async (
      solvedDelta: number,
      solvedCountInRound: number,
      isRoundCompleted: boolean,
      remainingSec: number,
      levelOverride?: number,
      themeOverride?: string | null
    ) => {
      const ctx = latestContextRef.current;
      setIsSavingStats(true);
      try {
        await saveUserPuzzleRoundStatsToFirestore({
          playerId: ctx.playerStatsId,
          solvedDelta,
          solvedInRound: solvedCountInRound,
          isRoundCompleted,
          level: levelOverride ?? ctx.selectedLevel,
          theme:
            themeOverride ||
            ctx.selectedTheme ||
            ctx.activePuzzle?.primaryTheme ||
            'middlegame',
          timeUsedSeconds: Math.max(0, ROUND_DURATION_SECONDS - remainingSec),
        });
      } catch (err) {
        console.error('Could not save puzzle stats to Firestore:', err);
      } finally {
        setIsSavingStats(false);
      }
    },
    []
  );

  // Start a 3-minute round for a given level and theme (or MIXED_FINAL_THEME_ID)
  const startRound = useCallback(
    (levelToStart: number, themeToStart: string | null, resetCompletedOnLevel = false) => {
      if (celebrationTimeoutRef.current !== null) {
        clearTimeout(celebrationTimeoutRef.current);
        celebrationTimeoutRef.current = null;
      }
      setIsCelebratingLevelPass(false);
      badgeAwardedInCurrentRoundRef.current = false;
      setNewlyAwardedBadge(null);

      let targetLevelToUse = levelToStart;
      let levelList = puzzlesByLevel.get(targetLevelToUse) || [];
      if (levelList.length === 0) {
        // Fallback to Level 1 if an unpopulated level (>9) was requested
        const fallbackLvl = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
          (l) => (puzzlesByLevel.get(l) || []).length > 0
        );
        if (fallbackLvl) {
          targetLevelToUse = fallbackLvl;
          levelList = puzzlesByLevel.get(fallbackLvl) || [];
        }
      }

      if (levelList.length === 0) {
        setSelectedLevel(targetLevelToUse);
        setSelectedTheme(null);
        if (resetCompletedOnLevel) {
          setCompletedThemesOnLevel((prev) => (prev.length === 0 ? prev : []));
        }
        setIsRoundActive(false);
        setIsRoundTimerPaused(false);
        setTimeLeft(ROUND_DURATION_SECONDS);
        setIsRoundFinished(false);
        setIsLevelPassed(false);
        setNextRoundCountdown(null);
        roundQueueRef.current = [];
        setRoundQueue((prev) => (prev.length === 0 ? prev : []));
        setCurrentPuzzleIdx(0);
        setSolvedInRound(0);
        setFailedInRound(0);
        setSolvedEloSumInRound(0);
        clearToEmptyBoard();
        return;
      }

      const targetTheme =
        themeToStart ||
        levelList[0].primaryTheme ||
        levelList[0].themes[0] ||
        'middlegame';

      const pool =
        targetTheme === MIXED_FINAL_THEME_ID
          ? levelList
          : levelList.filter(
              (p) => (p.primaryTheme || p.themes[0] || 'middlegame') === targetTheme
            );

      const finalPool = pool.length > 0 ? pool : levelList;

      // Shuffle randomly so user never meets chronological puzzles
      const shuffled = shufflePuzzles(finalPool);

      setSelectedLevel(targetLevelToUse);
      setSelectedTheme(targetTheme);
      if (resetCompletedOnLevel) {
        setCompletedThemesOnLevel((prev) => (prev.length === 0 ? prev : []));
      }
      roundQueueRef.current = shuffled;
      setRoundQueue(shuffled);
      setCurrentPuzzleIdx(0);
      setSolvedInRound(0);
      setFailedInRound(0);
      setSolvedEloSumInRound(0);
      setTimeLeft(ROUND_DURATION_SECONDS);
      setIsRoundFinished(false);
      setIsLevelPassed(false);
      setNextRoundCountdown(null);
      setIsCountdownPaused(false);
      setIsRoundTimerPaused(false);
      setIsRoundActive(true);

      loadPuzzleOnBoard(shuffled[0]);

      // Save the new active level/theme to Firestore so cross-session progress is updated immediately
      void persistPuzzleStats(0, 0, false, ROUND_DURATION_SECONDS, targetLevelToUse, targetTheme);
    },
    [puzzlesByLevel, loadPuzzleOnBoard, clearToEmptyBoard, persistPuzzleStats]
  );

  // Restore saved session or initialize round when puzzles arrive from bundled CSV / Firestore
  useEffect(() => {
    const levelList = puzzlesByLevel.get(selectedLevel) || [];
    if (levelList.length === 0) {
      // If selectedLevel has no puzzles (e.g. >9), automatically activate Nivå 1 if available
      const firstAvailableLevel = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
        (l) => (puzzlesByLevel.get(l) || []).length > 0
      );
      if (firstAvailableLevel && firstAvailableLevel !== selectedLevel) {
        setSelectedLevel(firstAvailableLevel);
        return;
      }
      setSelectedTheme(null);
      setIsRoundActive(false);
      if (!isCelebratingLevelPass && !isRoundFinished) {
        setIsLevelPassed(false);
        setNextRoundCountdown(null);
      }
      setRoundQueue((prev) => (prev.length === 0 ? prev : []));
      clearToEmptyBoard();
      return;
    }

    // If we have not yet restored the saved checkpoint onto the board since opening the app, restore it now!
    if (!hasRestoredSessionOnBoardRef.current) {
      hasRestoredSessionOnBoardRef.current = true;
      const saved = initialCheckpointRef.current;

      if (saved && saved.selectedLevel === selectedLevel) {
        const targetTheme =
          saved.selectedTheme &&
          (saved.selectedTheme === MIXED_FINAL_THEME_ID ||
            roundsForSelectedLevel.some((r) => r.theme === saved.selectedTheme))
            ? saved.selectedTheme
            : roundsForSelectedLevel[0]?.theme ||
              levelList[0].primaryTheme ||
              levelList[0].themes[0] ||
              'middlegame';

        const pool =
          targetTheme === MIXED_FINAL_THEME_ID
            ? levelList
            : levelList.filter(
                (p) => (p.primaryTheme || p.themes[0] || 'middlegame') === targetTheme
              );
        const finalPool = pool.length > 0 ? pool : levelList;

        // Reconstruct the saved queue order if IDs match
        const byId = new Map(finalPool.map((p) => [p.id, p]));
        const restoredQueue: PuzzleDocument[] = [];
        for (const id of saved.roundQueueIds) {
          const found = byId.get(id);
          if (found) {
            restoredQueue.push(found);
            byId.delete(id);
          }
        }
        // Append any remaining puzzles from the pool
        for (const remaining of shufflePuzzles(Array.from(byId.values()))) {
          restoredQueue.push(remaining);
        }

        const queueToUse =
          restoredQueue.length > 0 ? restoredQueue : shufflePuzzles(finalPool);
        const safeIdx = Math.max(0, Math.min(queueToUse.length - 1, saved.currentPuzzleIdx));
        const puzzleToRestore = queueToUse[safeIdx];

        setSelectedTheme(targetTheme);
        roundQueueRef.current = queueToUse;
        setRoundQueue(queueToUse);
        setCurrentPuzzleIdx(safeIdx);
        setIsRoundActive(true);

        if (puzzleToRestore) {
          const shouldRestoreMidPuzzle =
            saved.activePuzzleId === puzzleToRestore.id && Boolean(saved.activeBoardFen);
          loadPuzzleOnBoard(
            puzzleToRestore,
            shouldRestoreMidPuzzle
              ? {
                  fen: saved.activeBoardFen,
                  step: saved.activeSolutionStep,
                  playerColor: saved.activePlayerColor,
                  lastMove: saved.activeLastMove,
                }
              : undefined
          );
        }
        return;
      }
    }

    const currentQueue = roundQueueRef.current;
    const currentRoundMatchesLevel =
      currentQueue.length > 0 &&
      (currentQueue[0].level === selectedLevel ||
        getLevelForRating(currentQueue[0].rating) === selectedLevel);

    if (!currentRoundMatchesLevel && !isRoundFinished && !isCelebratingLevelPass) {
      const firstTheme =
        roundsForSelectedLevel[0]?.theme ||
        levelList[0].primaryTheme ||
        levelList[0].themes[0] ||
        'middlegame';
      startRound(selectedLevel, firstTheme, true);
    } else if (currentRoundMatchesLevel && !isRoundFinished && !isCelebratingLevelPass) {
      // Expand the active round queue seamlessly when the full 4,049 bundled dataset finishes loading
      const activeTheme =
        selectedTheme ||
        currentQueue[0].primaryTheme ||
        currentQueue[0].themes[0] ||
        'middlegame';
      const pool =
        activeTheme === MIXED_FINAL_THEME_ID
          ? levelList
          : levelList.filter(
              (p) => (p.primaryTheme || p.themes[0] || 'middlegame') === activeTheme
            );
      const finalPool = pool.length > 0 ? pool : levelList;
      if (finalPool.length > currentQueue.length) {
        const existingIds = new Set(currentQueue.map((p) => p.id));
        const additional = shufflePuzzles(
          finalPool.filter((p) => !existingIds.has(p.id))
        );
        if (additional.length > 0) {
          const expanded = [...currentQueue, ...additional];
          roundQueueRef.current = expanded;
          setRoundQueue(expanded);
        }
      }
    }
  }, [
    selectedLevel,
    selectedTheme,
    puzzlesByLevel,
    roundsForSelectedLevel,
    isRoundFinished,
    isCelebratingLevelPass,
    startRound,
    loadPuzzleOnBoard,
    clearToEmptyBoard,
  ]);

  // Helper to check and award a dynamic badge when the user reaches >= 25 solved puzzles before time runs out
  const checkAndAwardBadge = useCallback(
    async (solvedCount: number, remainingSec: number, eloOverride?: number) => {
      if (solvedCount < BADGE_MIN_SOLVED_REQUIRED || remainingSec <= 0) {
        return null;
      }

      const themeKey = selectedTheme || activePuzzle?.primaryTheme || 'middlegame';
      const computedElo =
        eloOverride !== undefined ? eloOverride : activeRoundDerivedElo;

      try {
        const result = await awardUserPuzzleBadgeToFirestore({
          playerId: playerStatsId,
          level: selectedLevel,
          eloRating: computedElo,
          theme: themeKey,
          solvedCount,
          timeRemainingSeconds: remainingSec,
        });

        if (result) {
          setNewlyAwardedBadge(result.badge);
          if (!badgeAwardedInCurrentRoundRef.current) {
            badgeAwardedInCurrentRoundRef.current = true;
            soundEffects.playBadgeUnlocked();
            setShowBadgeToast(true);
            if (badgeToastTimeoutRef.current !== null) {
              clearTimeout(badgeToastTimeoutRef.current);
            }
            badgeToastTimeoutRef.current = window.setTimeout(() => {
              setShowBadgeToast(false);
            }, 4500);
          }
          return result.badge;
        }
      } catch (err) {
        console.error('Could not award puzzle badge to Firestore:', err);
      }
      return null;
    },
    [
      selectedTheme,
      activePuzzle,
      activeRoundDerivedElo,
      playerStatsId,
      selectedLevel,
    ]
  );

  // Transition from the Stage 1 celebration burst to the Stage 2 info box + countdown
  const revealNextLevelInfoBox = useCallback(() => {
    if (celebrationTimeoutRef.current !== null) {
      clearTimeout(celebrationTimeoutRef.current);
      celebrationTimeoutRef.current = null;
    }
    setIsCelebratingLevelPass(false);
    setIsRoundFinished(true);
    setIsCountdownPaused(false);
    setNextRoundCountdown(TRANSITION_COUNTDOWN_SECONDS);
    soundEffects.playNextLevelInfoReveal();
  }, []);

  // Complete the current step/round (called when 25 puzzles in the step are solved, when 3-minute timer ends, or when user finishes level)
  const finishCurrentRound = useCallback(
    (forceLevelPassed = false, finalSolvedOverride?: number, finalTimeLeftOverride?: number) => {
      if (celebrationTimeoutRef.current !== null) {
        clearTimeout(celebrationTimeoutRef.current);
        celebrationTimeoutRef.current = null;
      }

      setIsRoundActive(false);
      setIsRoundTimerPaused(false);

      // Save the number of puzzles solved before time ran out to Firestore user statistics
      const finalSolvedCount =
        finalSolvedOverride !== undefined
          ? finalSolvedOverride
          : forceLevelPassed
          ? Math.max(solvedInRound, BADGE_MIN_SOLVED_REQUIRED)
          : solvedInRound;

      const finalRemainingSec =
        finalTimeLeftOverride !== undefined
          ? finalTimeLeftOverride
          : forceLevelPassed
          ? Math.max(timeLeft, 15)
          : timeLeft;

      // Did the user achieve at least 25 solved puzzles before time ran out?
      const achievedBadgeThreshold =
        finalSolvedCount >= BADGE_MIN_SOLVED_REQUIRED && finalRemainingSec > 0;

      if (selectedTheme && achievedBadgeThreshold) {
        setCompletedThemesOnLevel((prev) =>
          prev.includes(selectedTheme) ? prev : [...prev, selectedTheme]
        );
      }

      void persistPuzzleStats(0, finalSolvedCount, true, finalRemainingSec);

      // Award badge in Firestore if the user reached at least 25 before time ran out!
      if (achievedBadgeThreshold) {
        void checkAndAwardBadge(finalSolvedCount, finalRemainingSec);
      }

      // If the user just passed the final mixed test (MIXED_FINAL_THEME_ID) with >= 25 or triggered level completion, the entire level is passed!
      const passedEntireLevel =
        forceLevelPassed ||
        (selectedTheme === MIXED_FINAL_THEME_ID && achievedBadgeThreshold) ||
        roundsForSelectedLevel.length === 0;

      setIsLevelPassed(passedEntireLevel);
      // Always start the automatic countdown when a step/level is completed!
      setIsCountdownPaused(false);

      if (passedEntireLevel) {
        // Subtle celebratory confetti pop + harmonic chime + glitter sparkle sound
        soundEffects.playLevelPassedCelebration();

        // Stage 1: Show full-board visual celebration (confetti & glitter burst) FIRST, right before the info box + countdown appears!
        setIsRoundFinished(false);
        setNextRoundCountdown(null);
        setIsCelebratingLevelPass(true);

        celebrationTimeoutRef.current = window.setTimeout(() => {
          revealNextLevelInfoBox();
        }, LEVEL_CELEBRATION_DURATION_MS);
      } else {
        // Step/theme round finished -> play round completion chime and start countdown to next step immediately
        soundEffects.playRoundCompleted();
        setIsCelebratingLevelPass(false);
        setIsRoundFinished(true);
        setNextRoundCountdown(TRANSITION_COUNTDOWN_SECONDS);
      }
    },
    [
      selectedTheme,
      roundsForSelectedLevel.length,
      revealNextLevelInfoBox,
      solvedInRound,
      timeLeft,
      persistPuzzleStats,
      checkAndAwardBadge,
    ]
  );

  // Advance to the next random puzzle within the active 3-minute round.
  // As soon as the user reaches 25 solved puzzles (BADGE_MIN_SOLVED_REQUIRED) on the current step, finish the step and trigger countdown to the next!
  const advanceToNextPuzzleInRound = useCallback(
    (justSolvedCurrent = false, updatedSolvedCount?: number) => {
      if (roundQueue.length === 0) return;
      const currentSolved = updatedSolvedCount ?? solvedInRound;

      // When the player reaches 25 solved puzzles in the step, finish the step and start the countdown to the next step/level!
      if (justSolvedCurrent && currentSolved >= BADGE_MIN_SOLVED_REQUIRED) {
        finishCurrentRound(false, currentSolved, timeLeft);
        return;
      }

      const nextIdx = currentPuzzleIdx + 1;
      if (nextIdx < roundQueue.length) {
        setCurrentPuzzleIdx(nextIdx);
        loadPuzzleOnBoard(roundQueue[nextIdx]);
      } else {
        // Reshuffle the round pool so the user can continue solving until reaching 25 before time runs out!
        const reshuffled = shufflePuzzles(roundQueue);
        roundQueueRef.current = reshuffled;
        setRoundQueue(reshuffled);
        setCurrentPuzzleIdx(0);
        loadPuzzleOnBoard(reshuffled[0]);
      }
    },
    [
      roundQueue,
      currentPuzzleIdx,
      loadPuzzleOnBoard,
      finishCurrentRound,
      solvedInRound,
      timeLeft,
    ]
  );

  // 3-minute (180s) round timer
  useEffect(() => {
    if (
      !isRoundActive ||
      isRoundTimerPaused ||
      isRoundFinished ||
      isCelebratingLevelPass ||
      roundQueue.length === 0
    ) {
      return;
    }

    const interval = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          finishCurrentRound(false, solvedInRound, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [
    isRoundActive,
    isRoundTimerPaused,
    isRoundFinished,
    isCelebratingLevelPass,
    roundQueue.length,
    finishCurrentRound,
    solvedInRound,
  ]);

  // Determine the next round/step:
  // - If not yet at MIXED_FINAL_THEME_ID on the current level (and not forcing level pass), advance to the next theme on the level
  //   (ending with MIXED_FINAL_THEME_ID "Siste omgang: Alt blandet").
  // - If MIXED_FINAL_THEME_ID is completed or isLevelPassed is true, advance immediately to the next level (1 -> 2 -> ... -> 9)!
  const getNextRoundTarget = useCallback(
    (forceNextLevel = false): {
      level: number;
      theme: string | null;
      isAdvancingLevel: boolean;
    } => {
      const advancingToNextLevel =
        forceNextLevel || isLevelPassed || selectedTheme === MIXED_FINAL_THEME_ID;

      if (
        !advancingToNextLevel &&
        roundsForSelectedLevel.length > 0 &&
        selectedTheme !== MIXED_FINAL_THEME_ID
      ) {
        const currentIdx = roundsForSelectedLevel.findIndex(
          (r) => r.theme === selectedTheme
        );
        if (currentIdx >= 0 && currentIdx + 1 < roundsForSelectedLevel.length) {
          return {
            level: selectedLevel,
            theme: roundsForSelectedLevel[currentIdx + 1].theme,
            isAdvancingLevel: false,
          };
        }
      }

      // Current level is passed! Move to the sequential next active level (1 -> 2 -> 3 ... -> 9, or higher if populated)
      const nextSequentialLevel = selectedLevel < 9 ? selectedLevel + 1 : selectedLevel < 25 && (puzzlesByLevel.get(selectedLevel + 1) || []).length > 0 ? selectedLevel + 1 : 1;
      const nextSequentialList = puzzlesByLevel.get(nextSequentialLevel) || [];
      if (nextSequentialList.length > 0) {
        const firstTheme =
          nextSequentialList[0].primaryTheme ||
          nextSequentialList[0].themes[0] ||
          'middlegame';
        return {
          level: nextSequentialLevel,
          theme: firstTheme,
          isAdvancingLevel: true,
        };
      }

      for (let nextLvl = 1; nextLvl <= 25; nextLvl++) {
        const candidateLvl = ((selectedLevel + nextLvl - 1) % 25) + 1;
        const nextList = puzzlesByLevel.get(candidateLvl) || [];
        if (nextList.length > 0) {
          const firstTheme =
            nextList[0].primaryTheme || nextList[0].themes[0] || 'middlegame';
          return { level: candidateLvl, theme: firstTheme, isAdvancingLevel: true };
        }
      }

      return {
        level: nextSequentialLevel,
        theme: null,
        isAdvancingLevel: true,
      };
    },
    [roundsForSelectedLevel, selectedTheme, selectedLevel, puzzlesByLevel, isLevelPassed]
  );

  const nextTargetInfo = useMemo(() => {
    const target = getNextRoundTarget(isLevelPassed);
    const levelDef =
      PUZZLE_LEVELS.find((l) => l.level === target.level) || PUZZLE_LEVELS[0];
    return {
      ...target,
      levelDef,
      themeLabel: target.theme ? getThemeLabel(target.theme) : 'Første tema',
    };
  }, [getNextRoundTarget, isLevelPassed]);

  // Automatic 3 -> 2 -> 1 -> 0 countdown to start the next step or the next level
  useEffect(() => {
    if (!isRoundFinished || nextRoundCountdown === null || isCountdownPaused) return;

    if (nextRoundCountdown <= 0) {
      const target = getNextRoundTarget(isLevelPassed);
      startRound(target.level, target.theme, target.isAdvancingLevel);
      return;
    }

    const timer = window.setTimeout(() => {
      setNextRoundCountdown((prev) => {
        if (prev === null) return null;
        const nextVal = prev - 1;
        soundEffects.playCountdownTick(nextVal);
        return nextVal;
      });
    }, 1000);

    return () => clearTimeout(timer);
  }, [
    isRoundFinished,
    nextRoundCountdown,
    isCountdownPaused,
    getNextRoundTarget,
    isLevelPassed,
    startRound,
  ]);

  // Handle a completed puzzle solution in the active round
  const recordSolvedPuzzleInRound = useCallback(
    (solvedPuzzle: PuzzleDocument | null) => {
      const newSolvedCount = solvedInRound + 1;
      const puzzleElo =
        solvedPuzzle?.rating ??
        Math.round((currentLevelInfo.minRating + currentLevelInfo.maxRating) / 2);
      const newEloSum = solvedEloSumInRound + puzzleElo;
      const newAvgElo = Math.round(newEloSum / newSolvedCount);

      setPuzzleFeedback('solved');
      setSolvedInRound(newSolvedCount);
      setSolvedEloSumInRound(newEloSum);
      soundEffects.playCheck();

      // Persist the solved puzzle count before time runs out to Firestore
      void persistPuzzleStats(1, newSolvedCount, false, timeLeft);

      // As soon as the player reaches at least 25 solved puzzles before time runs out, award the badge!
      if (newSolvedCount >= BADGE_MIN_SOLVED_REQUIRED && timeLeft > 0) {
        void checkAndAwardBadge(newSolvedCount, timeLeft, newAvgElo);
      }

      return newSolvedCount;
    },
    [
      solvedInRound,
      currentLevelInfo,
      solvedEloSumInRound,
      persistPuzzleStats,
      timeLeft,
      checkAndAwardBadge,
    ]
  );

  // Handle square clicks on the puzzle chessboard
  const handlePuzzleSquareClick = (sq: Square) => {
    if (
      !isRoundActive ||
      isRoundTimerPaused ||
      isRoundFinished ||
      isCelebratingLevelPass ||
      !chessRef.current ||
      puzzleFeedback === 'solved'
    ) {
      return;
    }
    const chess = chessRef.current;
    if (chess.turn() !== playerColor) return;

    if (selectedSquare && legalMoves.includes(sq)) {
      const expectedUci = solutionMoves[solutionStep] || '';
      const expectedFrom = expectedUci.slice(0, 2);
      const expectedTo = expectedUci.slice(2, 4);
      const expectedPromo = expectedUci.length > 4 ? expectedUci[4] : undefined;

      const movingPiece = chess.get(selectedSquare);
      const isPawnPromotion =
        movingPiece?.type === 'p' &&
        ((movingPiece.color === 'w' && sq[1] === '8') ||
          (movingPiece.color === 'b' && sq[1] === '1'));

      const chosenPromo = isPawnPromotion ? expectedPromo || 'q' : undefined;

      const tempChess = new Chess(chess.fen());
      let testMove = null;
      try {
        testMove = tempChess.move({
          from: selectedSquare,
          to: sq,
          promotion: chosenPromo as any,
        });
      } catch {
        testMove = null;
      }

      if (!testMove) return;

      const isMatchingSolution =
        selectedSquare === expectedFrom && sq === expectedTo;
      const isAlternateCheckmate = tempChess.isCheckmate();

      if (isMatchingSolution || isAlternateCheckmate) {
        const moveResult = chess.move({
          from: selectedSquare,
          to: sq,
          promotion: chosenPromo as any,
        });

        if (moveResult) {
          soundEffects.playContextualMove({ isCapture: Boolean(moveResult.captured) });
          setLastMove({ from: selectedSquare, to: sq });
          setSelectedSquare(null);
          setLegalMoves([]);
          setLegalCaptures([]);
          setHintSquare(null);
          setBoard(getBoardFromChess(chess));
          setTurn(chess.turn() as PieceColor);
          setCheckSquare(findKingInCheckSquare(chess));

          const nextStep = solutionStep + 1;
          if (nextStep >= solutionMoves.length || chess.isCheckmate()) {
            const newSolvedCount = recordSolvedPuzzleInRound(activePuzzle);

            window.setTimeout(() => {
              advanceToNextPuzzleInRound(true, newSolvedCount);
            }, 600);
          } else {
            setPuzzleFeedback('correct_step');
            const replyUci = solutionMoves[nextStep];
            const replyFrom = replyUci.slice(0, 2) as Square;
            const replyTo = replyUci.slice(2, 4) as Square;
            const replyPromo = replyUci.length > 4 ? replyUci[4] : undefined;

            window.setTimeout(() => {
              try {
                const replyMove = chess.move({
                  from: replyFrom,
                  to: replyTo,
                  promotion: replyPromo as any,
                });
                if (replyMove) {
                  soundEffects.playContextualMove({ isCapture: Boolean(replyMove.captured) });
                  setLastMove({ from: replyFrom, to: replyTo });
                  setBoard(getBoardFromChess(chess));
                  setTurn(chess.turn() as PieceColor);
                  setCheckSquare(findKingInCheckSquare(chess));
                  setSolutionStep(nextStep + 1);
                  setPuzzleFeedback('solving');
                }
              } catch {
                const newSolvedCount = recordSolvedPuzzleInRound(activePuzzle);
                advanceToNextPuzzleInRound(true, newSolvedCount);
              }
            }, 300);
          }
        }
      } else {
        setPuzzleFeedback('wrong');
        setFailedInRound((prev) => prev + 1);
        setSelectedSquare(null);
        setLegalMoves([]);
        setLegalCaptures([]);
      }
      return;
    }

    const clickedPiece = chess.get(sq);
    if (clickedPiece && clickedPiece.color === playerColor) {
      setSelectedSquare(sq);
      const verboseMoves = chess.moves({ square: sq, verbose: true });
      setLegalMoves(verboseMoves.map((m) => m.to));
      setLegalCaptures(
        verboseMoves.filter((m) => m.captured || m.flags.includes('e')).map((m) => m.to)
      );
      if (puzzleFeedback === 'wrong') {
        setPuzzleFeedback('solving');
      }
    } else {
      setSelectedSquare(null);
      setLegalMoves([]);
      setLegalCaptures([]);
    }
  };

  const handleShowHint = () => {
    if (!chessRef.current) return;
    const expectedUci = solutionMoves[solutionStep];
    if (!expectedUci || expectedUci.length < 2) return;
    const fromSq = expectedUci.slice(0, 2) as Square;
    setHintSquare(fromSq);
    setSelectedSquare(fromSq);
    const verboseMoves = chessRef.current.moves({ square: fromSq, verbose: true });
    setLegalMoves(verboseMoves.map((m) => m.to));
    setLegalCaptures(
      verboseMoves.filter((m) => m.captured || m.flags.includes('e')).map((m) => m.to)
    );
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // SVG circle geometry for the 3-second countdown ring
  const countdownRadius = 38;
  const countdownCircumference = 2 * Math.PI * countdownRadius;
  const countdownProgress =
    nextRoundCountdown !== null
      ? Math.max(0, Math.min(1, nextRoundCountdown / TRANSITION_COUNTDOWN_SECONDS))
      : 0;
  const strokeDashoffset = countdownCircumference * (1 - countdownProgress);

  // Round timer percentage (180s -> 0s)
  const roundTimerPercent = Math.max(
    0,
    Math.min(100, Math.round((timeLeft / ROUND_DURATION_SECONDS) * 100))
  );

  // Badge progress toward the 25-puzzle requirement in the current round
  const badgeTargetProgressPercent = Math.min(
    100,
    Math.round((solvedInRound / BADGE_MIN_SOLVED_REQUIRED) * 100)
  );
  const remainingForBadgeInRound = Math.max(0, BADGE_MIN_SOLVED_REQUIRED - solvedInRound);
  const hasAchievedBadgeInCurrentRound =
    solvedInRound >= BADGE_MIN_SOLVED_REQUIRED || Boolean(newlyAwardedBadge);

  // Calculate overall puzzle progress for the current rating level (each round requires 25 for badge mastery)
  const levelProgressStats = useMemo(() => {
    const totalRounds = roundsForSelectedLevel.length;
    const totalTargetForLevelBadges = totalRounds * BADGE_MIN_SOLVED_REQUIRED;
    const totalUploadedPuzzlesInLevel = roundsForSelectedLevel.reduce(
      (sum, r) => sum + r.count,
      0
    );

    if (totalUploadedPuzzlesInLevel === 0) {
      return {
        totalPuzzles: 0,
        completedPuzzles: 0,
        remainingPuzzles: 0,
        percent: 0,
        currentRoundIndex: 0,
        totalRounds: 0,
        remainingInCurrentRound: BADGE_MIN_SOLVED_REQUIRED,
      };
    }

    if (isLevelPassed) {
      return {
        totalPuzzles: totalTargetForLevelBadges,
        completedPuzzles: totalTargetForLevelBadges,
        remainingPuzzles: 0,
        percent: 100,
        currentRoundIndex: totalRounds,
        totalRounds,
        remainingInCurrentRound: 0,
      };
    }

    let completed = 0;
    let currentIdx = 1;
    roundsForSelectedLevel.forEach((r, idx) => {
      const bKey = buildBadgeKey(selectedLevel, r.theme);
      const isEarned =
        completedThemesOnLevel.includes(r.theme) || earnedBadgesByKey.has(bKey);
      if (isEarned && r.theme !== selectedTheme) {
        completed += BADGE_MIN_SOLVED_REQUIRED;
      } else if (r.theme === selectedTheme) {
        completed += Math.min(BADGE_MIN_SOLVED_REQUIRED, solvedInRound);
        currentIdx = idx + 1;
      }
    });

    const clampedCompleted = Math.min(totalTargetForLevelBadges, completed);
    const remaining = Math.max(0, totalTargetForLevelBadges - clampedCompleted);
    const percent = Math.min(
      100,
      Math.round((clampedCompleted / Math.max(1, totalTargetForLevelBadges)) * 100)
    );

    return {
      totalPuzzles: totalTargetForLevelBadges,
      completedPuzzles: clampedCompleted,
      remainingPuzzles: remaining,
      percent,
      currentRoundIndex: currentIdx,
      totalRounds,
      remainingInCurrentRound: remainingForBadgeInRound,
    };
  }, [
    roundsForSelectedLevel,
    completedThemesOnLevel,
    earnedBadgesByKey,
    selectedLevel,
    selectedTheme,
    solvedInRound,
    remainingForBadgeInRound,
    isLevelPassed,
  ]);

  const activeTierStyle = BADGE_TIER_STYLES[activeRoundTierInfo.tier];

  return (
    <div className="w-full my-auto grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center animate-in fade-in duration-200">
      {/* LEFT / MAIN COLUMN: Centered Chessboard with compact status bar above and Hint/Skip controls below */}
      <div className="lg:col-span-7 xl:col-span-8 flex flex-col items-center justify-center mx-auto w-full">
        {/* Compact Status Strip directly above the centered chessboard */}
        <div className="w-full max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)] mb-2 px-3 py-2 bg-slate-900/95 border border-slate-800 rounded-xl shadow-md flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className="font-extrabold text-white truncate">{currentLevelInfo.fullName}</span>
            {activePuzzle ? (
              <>
                <span className="text-slate-600">·</span>
                <span className="text-amber-300 font-semibold truncate">
                  {getThemeLabel(selectedTheme || activePuzzle.primaryTheme)}
                </span>
                <span className="text-slate-600">·</span>
                <span
                  className={`font-semibold ${
                    puzzleFeedback === 'solved'
                      ? 'text-emerald-400'
                      : puzzleFeedback === 'wrong'
                      ? 'text-rose-400'
                      : 'text-slate-200'
                  }`}
                >
                  {puzzleFeedback === 'solved'
                    ? 'Riktig!'
                    : puzzleFeedback === 'wrong'
                    ? 'Feil trekk – prøv igjen'
                    : playerColor === 'w'
                    ? 'Hvit i trekket'
                    : 'Svart i trekket'}
                </span>
              </>
            ) : (
              <span className="text-slate-500">Ingen oppgaver på dette trinnet</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Compact live timer indicator right above the board */}
            <div
              className={`px-2 py-0.5 rounded-lg border font-mono text-xs font-extrabold flex items-center gap-1 tabular-nums ${
                timeLeft <= 20 && isRoundActive
                  ? 'bg-rose-500/20 border-rose-500/60 text-rose-200'
                  : 'bg-slate-950 border-amber-400/50 text-amber-300'
              }`}
              title="Tid som gjenstår i nåværende omgang"
            >
              <Timer className="w-3.5 h-3.5 text-amber-400" />
              <span>{formatTimer(timeLeft)}</span>
            </div>

            {failedInRound > 0 && (
              <div className="flex items-center gap-1 text-rose-400 font-bold tabular-nums text-[11px]">
                <XCircle className="w-3.5 h-3.5" />
                <span>{failedInRound}</span>
              </div>
            )}

            {!isRoundFinished && !isCelebratingLevelPass && (
              <button
                type="button"
                onClick={() => finishCurrentRound(true)}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Fullfør dette nivået (25+ bestått) med merke-tildeling, fanfare og 3-sekunders overgang til neste nivå"
              >
                <Trophy className="w-3 h-3 text-emerald-400" />
                <span className="hidden sm:inline">Fullfør nivå</span>
              </button>
            )}
          </div>
        </div>

        {/* Live Toast Banner when a new dynamic badge is unlocked during gameplay */}
        <AnimatePresence>
          {showBadgeToast && newlyAwardedBadge && (
            <motion.div
              key={newlyAwardedBadge.badgeKey}
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className={`w-full max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)] mb-2 rounded-2xl p-2.5 border-2 shadow-xl flex items-center justify-between gap-2.5 ${
                BADGE_TIER_STYLES[newlyAwardedBadge.tier].bgClass
              } ${BADGE_TIER_STYLES[newlyAwardedBadge.tier].borderClass}`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                    BADGE_TIER_STYLES[newlyAwardedBadge.tier].iconBgClass
                  }`}
                >
                  <Award className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                    Nytt merke opptjent før tiden gikk ut! ({newlyAwardedBadge.solvedCount}/
                    {BADGE_MIN_SOLVED_REQUIRED} løst)
                  </div>
                  <div className="text-xs font-black text-white truncate">
                    {newlyAwardedBadge.themeLabel} · Nivå {newlyAwardedBadge.level} (
                    {newlyAwardedBadge.levelName})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBadgeToast(false)}
                className="px-2 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-800 text-slate-300 text-[11px] font-semibold cursor-pointer shrink-0"
              >
                Lukk
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* THE CENTERED CHESSBOARD (Always 100% visible and centered in the middle of the screen) */}
        <div className="relative w-full flex flex-col items-center justify-center">
          <Chessboard
            board={board}
            turn={turn}
            selectedSquare={selectedSquare}
            legalMoves={legalMoves}
            legalCaptures={legalCaptures}
            lastMove={lastMove}
            checkSquare={checkSquare}
            isBotThinking={false}
            onSquareClick={handlePuzzleSquareClick}
            orientation={activePuzzle ? playerColor : 'w'}
          />

          {/* STAGE 1: Pre-Infobox Celebration Animation (Confetti & Glittering Burst right when a level is passed) */}
          <AnimatePresence>
            {isCelebratingLevelPass && (
              <motion.div
                key="level-celebration-burst"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={revealNextLevelInfoBox}
                className="absolute inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px] rounded-2xl max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)] mx-auto overflow-hidden cursor-pointer select-none"
                title="Klikk for å gå direkte til infoboksen"
              >
                {/* Expanding Golden & Emerald Shockwave Rings */}
                <motion.div
                  initial={{ scale: 0.2, opacity: 0.9 }}
                  animate={{ scale: 2.3, opacity: 0 }}
                  transition={{ duration: 1.25, ease: 'easeOut' }}
                  className="absolute w-56 h-56 rounded-full border-4 border-amber-300/80 shadow-[0_0_50px_rgba(251,191,36,0.6)] pointer-events-none"
                />
                <motion.div
                  initial={{ scale: 0.15, opacity: 0.85 }}
                  animate={{ scale: 1.9, opacity: 0 }}
                  transition={{ duration: 1.35, delay: 0.12, ease: 'easeOut' }}
                  className="absolute w-56 h-56 rounded-full border-2 border-emerald-400/80 shadow-[0_0_40px_rgba(52,211,153,0.5)] pointer-events-none"
                />

                {/* Radial Golden Shimmer Glow */}
                <motion.div
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: [0.7, 1.35, 1.1], opacity: [0, 0.75, 0] }}
                  transition={{ duration: 1.45, ease: 'easeOut' }}
                  className="absolute w-80 h-80 rounded-full bg-gradient-to-tr from-amber-400/35 via-emerald-400/30 to-yellow-200/30 blur-3xl pointer-events-none"
                />

                {/* 36 Confetti Pieces Bursting Outward and Fluttering Down */}
                {CONFETTI_PIECES.map((piece) => (
                  <motion.div
                    key={piece.id}
                    initial={{ x: 0, y: 0, scale: 0, rotate: 0, opacity: 1 }}
                    animate={{
                      x: [0, piece.targetX * 0.85, piece.targetX],
                      y: [0, piece.peakY, piece.fallY],
                      scale: [0, 1.2, 1, 0.85],
                      rotate: [0, piece.rotate * 0.6, piece.rotate],
                      opacity: [1, 1, 0.95, 0],
                    }}
                    transition={{
                      duration: 1.4,
                      delay: piece.delay,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className={`absolute pointer-events-none shadow-sm ${piece.colorClass} ${
                      piece.isCircle
                        ? 'w-3 h-3 rounded-full'
                        : piece.isWide
                        ? 'w-4 h-2 rounded-xs'
                        : 'w-2.5 h-3.5 rounded-xs'
                    }`}
                  />
                ))}

                {/* 12 Glittering Star Bursts */}
                {GLITTER_STARS.map((star) => (
                  <motion.div
                    key={star.id}
                    initial={{ x: 0, y: 0, scale: 0, opacity: 0, rotate: -30 }}
                    animate={{
                      x: star.x,
                      y: star.y,
                      scale: [0, star.scale * 1.25, star.scale * 0.8, 0],
                      opacity: [0, 1, 1, 0],
                      rotate: [0, 90, 180],
                    }}
                    transition={{
                      duration: 1.3,
                      delay: star.delay,
                      ease: 'easeOut',
                    }}
                    className={`absolute pointer-events-none drop-shadow-[0_0_10px_rgba(251,191,36,0.8)] ${star.color}`}
                  >
                    {star.id % 2 === 0 ? (
                      <Sparkles className="w-6 h-6" />
                    ) : (
                      <Star className="w-5 h-5 fill-current" />
                    )}
                  </motion.div>
                ))}

                {/* Central Celebratory Trophy & Glitter Banner */}
                <motion.div
                  initial={{ scale: 0.4, opacity: 0, y: 20 }}
                  animate={{
                    scale: [0.4, 1.08, 1],
                    opacity: [0, 1, 1],
                    y: [20, -6, 0],
                  }}
                  exit={{ scale: 0.85, opacity: 0, y: -15 }}
                  transition={{ duration: 0.45, ease: 'easeOut' }}
                  className="relative z-10 px-7 py-5 rounded-3xl bg-slate-900/95 border-2 border-amber-300 shadow-[0_0_50px_rgba(251,191,36,0.4)] text-center flex flex-col items-center"
                >
                  <motion.div
                    animate={{ rotate: [0, -10, 10, -6, 6, 0], scale: [1, 1.15, 1] }}
                    transition={{ duration: 0.8, ease: 'easeInOut' }}
                    className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-300/30 via-emerald-400/25 to-amber-500/30 border border-amber-300/70 flex items-center justify-center mb-2.5 shadow-lg shadow-amber-400/25"
                  >
                    <Trophy className="w-9 h-9 text-amber-300 drop-shadow-[0_0_12px_rgba(251,191,36,0.9)]" />
                  </motion.div>

                  <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-amber-300 mb-1">
                    <Sparkles className="w-4 h-4 text-amber-300 animate-spin" />
                    <span>Nivå & Merke Bestått!</span>
                    <Sparkles className="w-4 h-4 text-emerald-300 animate-spin" />
                  </div>

                  <div className="text-xl sm:text-2xl font-black text-white tracking-tight">
                    {currentLevelInfo.title}: {currentLevelInfo.levelName}
                  </div>

                  <div className="text-xs font-semibold text-emerald-300 mt-1">
                    Gjør klar neste nivå: {nextTargetInfo.levelDef.title} (
                    {nextTargetInfo.levelDef.levelName})
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* STAGE 2: Animated Visual Transition & Info Box when a level or theme round is completed */}
          <AnimatePresence>
            {isRoundFinished && !isCelebratingLevelPass && (
              <motion.div
                key="level-transition-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="absolute inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md rounded-2xl max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)] mx-auto overflow-hidden"
              >
                {/* Animated Ambient Background Glow */}
                <motion.div
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: [0.9, 1.15, 1], opacity: [0.25, 0.45, 0.35] }}
                  transition={{ duration: 2.2, repeat: Infinity, repeatType: 'reverse' }}
                  className={`absolute w-80 h-80 rounded-full blur-3xl pointer-events-none ${
                    isLevelPassed ? 'bg-emerald-500/25' : 'bg-amber-400/20'
                  }`}
                />

                {/* Celebratory Floating Sparkles when a level is passed */}
                {isLevelPassed &&
                  CELEBRATION_PARTICLES.map((particle) => (
                    <motion.div
                      key={particle.id}
                      initial={{ opacity: 0, x: 0, y: 0, scale: 0 }}
                      animate={{
                        opacity: [0, 1, 0.8, 0],
                        x: particle.x,
                        y: particle.y,
                        scale: [0, particle.scale, particle.scale * 0.9, 0],
                        rotate: [0, 45, 90],
                      }}
                      transition={{
                        duration: 2.4,
                        delay: particle.delay,
                        repeat: Infinity,
                        repeatDelay: 0.4,
                      }}
                      className={`absolute pointer-events-none ${particle.color}`}
                    >
                      <Sparkles className="w-5 h-5" />
                    </motion.div>
                  ))}

                {/* Main Info Box Card */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.84, y: 28 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: -20 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                  className={`relative z-10 bg-slate-900/95 border-2 rounded-3xl p-4 sm:p-5 text-center shadow-2xl max-w-md w-full ${
                    isLevelPassed
                      ? 'border-emerald-400/80 shadow-emerald-500/15'
                      : 'border-amber-400/70 shadow-amber-500/10'
                  }`}
                >
                  {isLevelPassed ? (
                    <>
                      {/* Animated Trophy Badge */}
                      <motion.div
                        initial={{ scale: 0, rotate: -20 }}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 16, delay: 0.08 }}
                        className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400/30 to-teal-500/20 border border-emerald-400/60 text-emerald-300 flex items-center justify-center mx-auto mb-1.5 shadow-lg shadow-emerald-500/20"
                      >
                        <Trophy className="w-6 h-6 text-amber-300 drop-shadow" />
                      </motion.div>

                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300 mb-0.5">
                        Oppgavenivå & Merke Fullført!
                      </div>

                      <h3 className="text-base sm:text-lg font-black text-white mb-1">
                        Du besto {currentLevelInfo.title}: {currentLevelInfo.levelName}!
                      </h3>

                      {newlyAwardedBadge && (
                        <div
                          className={`p-2 rounded-2xl border mb-2.5 text-left flex items-center gap-2.5 ${
                            BADGE_TIER_STYLES[newlyAwardedBadge.tier].bgClass
                          } ${BADGE_TIER_STYLES[newlyAwardedBadge.tier].borderClass}`}
                        >
                          <div
                            className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                              BADGE_TIER_STYLES[newlyAwardedBadge.tier].iconBgClass
                            }`}
                          >
                            <Award className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                              Tildelt {BADGE_TIER_STYLES[newlyAwardedBadge.tier].name}-merke (
                              {newlyAwardedBadge.solvedCount}/{BADGE_MIN_SOLVED_REQUIRED} løst)
                            </div>
                            <div className="text-xs font-extrabold text-white truncate">
                              {newlyAwardedBadge.themeLabel} · Elo {newlyAwardedBadge.eloRating}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Level Transition Visual Progression Box (Completed Level -> Next Level Name) */}
                      <div className="p-2.5 rounded-2xl bg-slate-950/90 border border-emerald-500/40 mb-2.5 text-left">
                        <div className="flex items-center justify-between gap-2">
                          {/* Completed Level */}
                          <div className="flex-1 min-w-0 p-2 rounded-xl bg-slate-900/90 border border-slate-800">
                            <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>Fullført</span>
                            </div>
                            <div className="text-xs font-extrabold text-slate-200 truncate mt-0.5">
                              {currentLevelInfo.title}: {currentLevelInfo.levelName}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                              {currentLevelInfo.ratingLabel} Elo
                            </div>
                          </div>

                          {/* Animated Arrow */}
                          <motion.div
                            animate={{ x: [0, 4, 0] }}
                            transition={{ duration: 1, repeat: Infinity }}
                            className="text-emerald-400 shrink-0 px-0.5"
                          >
                            <ArrowRight className="w-5 h-5" />
                          </motion.div>

                          {/* Next Level Name */}
                          <div className="flex-1 min-w-0 p-2 rounded-xl bg-emerald-500/15 border border-emerald-400/50 shadow-inner">
                            <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                              Neste nivå
                            </div>
                            <div className="text-xs font-black text-white truncate mt-0.5">
                              {nextTargetInfo.levelDef.title}: {nextTargetInfo.levelDef.levelName}
                            </div>
                            <div className="text-[10px] font-mono text-emerald-300 font-semibold tabular-nums">
                              Rating {nextTargetInfo.levelDef.ratingLabel}
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300 mb-1">
                        {solvedInRound >= BADGE_MIN_SOLVED_REQUIRED
                          ? 'Tematest bestått med merke!'
                          : 'Omgang avsluttet'}
                      </div>
                      <h3 className="text-lg font-black text-white mb-1">
                        {getThemeLabel(selectedTheme || '')}
                      </h3>

                      {solvedInRound >= BADGE_MIN_SOLVED_REQUIRED ? (
                        <div
                          className={`p-2.5 rounded-2xl border mb-2.5 text-left flex items-center gap-3 ${activeTierStyle.bgClass} ${activeTierStyle.borderClass}`}
                        >
                          <div
                            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${activeTierStyle.iconBgClass}`}
                          >
                            <Award className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                              Merke opptjent før tiden gikk ut ({solvedInRound}/
                              {BADGE_MIN_SOLVED_REQUIRED})
                            </div>
                            <div className="text-xs font-bold text-white truncate">
                              {getThemeLabel(selectedTheme || '')} · {currentLevelInfo.title} (Elo ~
                              {activeRoundDerivedElo})
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-2xl bg-slate-950/90 border border-rose-500/40 mb-2.5 text-left">
                          <div className="text-xs font-bold text-rose-300">
                            Ikke nok til merke ennå ({solvedInRound} av {BADGE_MIN_SOLVED_REQUIRED}{' '}
                            løst før tiden gikk ut)
                          </div>
                          <p className="text-[11px] text-slate-300 mt-1">
                            Du må nå minst <strong>{BADGE_MIN_SOLVED_REQUIRED}</strong> riktige på
                            testen for hvert tema og nivå før tiden renner ut for å bli tildelt merket.
                          </p>
                        </div>
                      )}
                    </>
                  )}

                  {/* Animated 3-Second Circular Countdown Box (shown when auto-advancing) */}
                  {!isCountdownPaused && (
                    <div className="p-2.5 rounded-2xl bg-slate-950/95 border border-amber-400/40 mb-2.5 flex flex-col items-center">
                      <div className="text-[11px] font-semibold text-slate-300 mb-1">
                        {isLevelPassed ? (
                          <>
                            Starter{' '}
                            <span className="text-amber-300 font-extrabold">
                              {nextTargetInfo.levelDef.fullName}
                            </span>{' '}
                            automatisk om:
                          </>
                        ) : (
                          <>
                            Neste test (
                            <span className="text-amber-300 font-bold">
                              {nextTargetInfo.themeLabel}
                            </span>
                            ) starter om:
                          </>
                        )}
                      </div>

                      <div className="relative w-16 h-16 flex items-center justify-center my-0.5">
                        <svg className="w-16 h-16 -rotate-90 transform" viewBox="0 0 96 96">
                          <circle
                            cx="48"
                            cy="48"
                            r={countdownRadius}
                            stroke="currentColor"
                            strokeWidth="6"
                            fill="transparent"
                            className="text-slate-800"
                          />
                          <motion.circle
                            cx="48"
                            cy="48"
                            r={countdownRadius}
                            stroke="currentColor"
                            strokeWidth="6"
                            strokeLinecap="round"
                            fill="transparent"
                            strokeDasharray={countdownCircumference}
                            animate={{ strokeDashoffset }}
                            transition={{ duration: 0.4, ease: 'easeOut' }}
                            className={isLevelPassed ? 'text-emerald-400' : 'text-amber-400'}
                          />
                        </svg>

                        <AnimatePresence mode="popLayout">
                          <motion.span
                            key={nextRoundCountdown ?? 0}
                            initial={{ scale: 0.4, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 1.35, opacity: 0 }}
                            transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                            className="absolute text-2xl font-black text-amber-400 font-mono tabular-nums"
                          >
                            {nextRoundCountdown ?? 0}
                          </motion.span>
                        </AnimatePresence>
                      </div>

                      <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                        sekunder
                      </div>
                    </div>
                  )}

                  {/* Controls to Retry Current Test (to reach 25), Pause, or Start Next Immediately */}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {!isLevelPassed && solvedInRound < BADGE_MIN_SOLVED_REQUIRED && (
                      <button
                        type="button"
                        onClick={() => startRound(selectedLevel, selectedTheme, false)}
                        className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors shadow-md whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Prøv testen på nytt (Mål: {BADGE_MIN_SOLVED_REQUIRED})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setIsCountdownPaused((prev) => !prev)}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>{isCountdownPaused ? 'Start nedtelling' : 'Pause'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const target = getNextRoundTarget(isLevelPassed);
                        startRound(target.level, target.theme, target.isAdvancingLevel);
                      }}
                      className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors shadow-md whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-slate-950" />
                      <span>
                        {isLevelPassed
                          ? `Start ${nextTargetInfo.levelDef.title} nå`
                          : 'Neste tema nå'}
                      </span>
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Minimal Hint / Skip buttons directly under the centered chessboard */}
        {activePuzzle && !isRoundFinished && !isCelebratingLevelPass && (
          <div className="w-full max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)] flex items-center justify-between gap-2 mt-2.5">
            <button
              type="button"
              onClick={handleShowHint}
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-amber-300 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>Hint {hintSquare ? `(${hintSquare.toUpperCase()})` : ''}</span>
            </button>

            <span className="text-[11px] font-mono text-slate-400 tabular-nums hidden sm:inline">
              Oppgave-Elo {activePuzzle.rating} · Klart {solvedInRound}/{BADGE_MIN_SOLVED_REQUIRED}
            </span>

            <button
              type="button"
              onClick={() => advanceToNextPuzzleInRound(false)}
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>Neste tilfeldige oppgave</span>
            </button>
          </div>
        )}
      </div>

      {/* RIGHT / SIDE COLUMN: 1) Fremdrift på Nivå -> 2) Omgangstimer & Statistikk -> 3) Dynamiske Merker */}
      <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-3 w-full max-w-[560px] lg:max-w-none mx-auto">
        {/* 1. Visual Progress Bar showing remaining puzzles on the current rating level */}
        <div className="w-full bg-slate-900/95 border border-slate-800 rounded-2xl px-3.5 py-3 shadow-lg">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-lg bg-amber-400/15 border border-amber-400/40 flex items-center justify-center shrink-0">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="truncate">
                <span className="text-xs font-extrabold text-white">
                  Fremdrift på {currentLevelInfo.title}: {currentLevelInfo.levelName}
                </span>
                <span className="text-[11px] font-mono text-slate-400 ml-1.5 tabular-nums">
                  ({currentLevelInfo.ratingLabel} Elo)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 text-xs font-semibold">
              {levelProgressStats.totalPuzzles > 0 ? (
                <span
                  className={
                    levelProgressStats.remainingPuzzles === 0
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                  }
                >
                  {levelProgressStats.remainingPuzzles === 0
                    ? 'Trinn fullført · 0 gjenstår'
                    : `${levelProgressStats.remainingPuzzles} ${
                        levelProgressStats.remainingPuzzles === 1 ? 'oppgave' : 'oppgaver'
                      } gjenstår`}
                </span>
              ) : (
                <span className="text-slate-400">0 oppgaver på trinnet</span>
              )}
            </div>
          </div>

          {/* Animated Progress Track */}
          <div className="relative w-full h-2.5 bg-slate-950 border border-slate-800 rounded-full overflow-hidden shadow-inner">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${levelProgressStats.percent}%` }}
              transition={{ type: 'spring', stiffness: 220, damping: 26 }}
              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-amber-300 to-emerald-400 relative"
            />
          </div>

          {/* Bottom Metadata Row */}
          <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-400">
            <div className="truncate">
              {levelProgressStats.totalPuzzles > 0 ? (
                <span>
                  Løst{' '}
                  <strong className="text-emerald-400 font-mono tabular-nums">
                    {levelProgressStats.completedPuzzles}
                  </strong>{' '}
                  av{' '}
                  <strong className="text-slate-200 font-mono tabular-nums">
                    {levelProgressStats.totalPuzzles}
                  </strong>{' '}
                  ({levelProgressStats.percent}%) · Lagres automatisk
                </span>
              ) : (
                <span>Last opp CSV i Admin for å aktivere oppgaver</span>
              )}
            </div>

            {levelProgressStats.totalPuzzles > 0 && (
              <div className="font-mono text-[10px] text-slate-300 shrink-0 tabular-nums">
                Test {levelProgressStats.currentRoundIndex}/{levelProgressStats.totalRounds} ·{' '}
                <span className="text-amber-300">
                  {remainingForBadgeInRound === 0
                    ? '25/25 nådd!'
                    : `${remainingForBadgeInRound} igjen (25)`}
                </span>
              </div>
            )}
          </div>

          {/* Active Levels 1–9 Selector Bar (All 9 levels activated with puzzles) */}
          <div className="mt-2.5 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5">
              <span className="font-bold uppercase tracking-wider text-slate-300">
                Aktiverte trinn (Nivå 1–9)
              </span>
              <span className="font-mono text-emerald-400">
                Alle 9 trinn klare ({puzzles.length} oppgaver)
              </span>
            </div>
            <div className="grid grid-cols-9 gap-1">
              {PUZZLE_LEVELS.slice(0, 9).map((lvlDef) => {
                const count = (puzzlesByLevel.get(lvlDef.level) || []).length;
                const isSelected = selectedLevel === lvlDef.level;
                const hasBadgeOnLevel = userBadges.some((b) => b.level === lvlDef.level);
                return (
                  <button
                    key={lvlDef.level}
                    type="button"
                    onClick={() => {
                      const list = puzzlesByLevel.get(lvlDef.level) || [];
                      const firstTheme =
                        list[0]?.primaryTheme || list[0]?.themes[0] || null;
                      startRound(lvlDef.level, firstTheme, false);
                    }}
                    className={`py-1 px-1 rounded-lg border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-300 font-black shadow-sm'
                        : hasBadgeOnLevel
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25 font-bold'
                        : 'bg-slate-950/90 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white font-semibold'
                    }`}
                    title={`${lvlDef.fullName} · ${count} oppgaver aktivert`}
                  >
                    <span className="text-[10px] leading-tight">N{lvlDef.level}</span>
                    <span
                      className={`text-[8px] font-mono leading-none mt-0.5 ${
                        isSelected ? 'text-slate-900 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 2. Prominent Always-Visible Round Timer, Firestore Statistics & Dynamic 25-Badge Requirement Tracker */}
        <div className="w-full bg-slate-900/95 border border-slate-800 rounded-2xl p-3 shadow-lg flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Left: Visible Round Timer (Tid som gjenstår pr omgang) */}
            <div className="flex items-center gap-2">
              <div
                className={`px-3 py-1.5 rounded-xl border-2 flex items-center gap-2 shadow-inner transition-colors ${
                  timeLeft <= 20 && isRoundActive
                    ? 'bg-rose-500/20 border-rose-500/70 text-rose-200'
                    : isRoundActive && !isRoundTimerPaused
                    ? 'bg-slate-950 border-amber-400/70 text-amber-300'
                    : 'bg-slate-950 border-slate-700 text-slate-200'
                }`}
              >
                <Timer
                  className={`w-4 h-4 ${
                    timeLeft <= 20 && isRoundActive ? 'text-rose-400' : 'text-amber-400'
                  }`}
                />
                <div className="flex flex-col">
                  <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400 leading-none">
                    Tid igjen pr omgang
                  </span>
                  <span className="text-lg font-black font-mono leading-tight tracking-tight mt-0.5 tabular-nums">
                    {formatTimer(timeLeft)}
                  </span>
                </div>
              </div>

              {activePuzzle && !isRoundFinished && !isCelebratingLevelPass && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const nextPaused = !isRoundTimerPaused;
                      setIsRoundTimerPaused(nextPaused);
                      void persistPuzzleStats(0, solvedInRound, false, timeLeft);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    title={isRoundTimerPaused ? 'Fortsett omgangstimer' : 'Sett omgangstimer på pause'}
                  >
                    {isRoundTimerPaused ? (
                      <>
                        <Play className="w-3.5 h-3.5 text-emerald-400 fill-emerald-400" />
                        <span>Start</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5 text-amber-300" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => startRound(selectedLevel, selectedTheme, false)}
                    className="px-2 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    title="Start denne 3-minutters omgangen på nytt fra 03:00"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Ny runde</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Live Round Score (with 25 Badge Target) & Firestore User Statistics */}
          <div className="grid grid-cols-3 gap-2">
            <div
              className={`px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 ${
                hasAchievedBadgeInCurrentRound
                  ? 'bg-emerald-500/20 border-emerald-400/60'
                  : 'bg-emerald-500/10 border-emerald-500/30'
              }`}
              title="Antall oppgaver du har klart i nåværende omgang før tiden går ut (Minst 25 kreves for merke)"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="text-[9px] uppercase tracking-wider font-bold text-emerald-300/90 leading-none truncate">
                  Klart (Krav: {BADGE_MIN_SOLVED_REQUIRED})
                </span>
                <span className="text-xs font-black font-mono text-white leading-tight mt-0.5 tabular-nums">
                  {solvedInRound} / {BADGE_MIN_SOLVED_REQUIRED}
                </span>
              </div>
            </div>

            <div
              className="px-2.5 py-1.5 rounded-xl bg-amber-400/10 border border-amber-400/30 flex items-center gap-1.5"
              title="Rekord for flest oppgaver klart på én omgang før tiden gikk ut (lagret i Firestore)"
            >
              <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="text-[9px] uppercase tracking-wider font-bold text-amber-300/90 leading-none truncate">
                  Beste omgang
                </span>
                <span className="text-xs font-black font-mono text-white leading-tight mt-0.5 tabular-nums">
                  {Math.max(userPuzzleStats?.bestSolvedInRound ?? 0, solvedInRound)}
                </span>
              </div>
            </div>

            <div
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-1.5"
              title="Totalt antall oppgaver løst før tiden gikk ut (lagret i Firestore)"
            >
              <Database className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="text-[9px] uppercase tracking-wider font-bold text-slate-400 leading-none truncate">
                  Totalt løst
                </span>
                <span className="text-xs font-black font-mono text-cyan-300 leading-tight mt-0.5 tabular-nums">
                  {userPuzzleStats?.totalSolved ?? solvedInRound}
                </span>
              </div>
            </div>
          </div>

          {/* Visual Countdown Bar for the 3-Minute Round Timer */}
          <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800/80">
            <motion.div
              animate={{ width: `${roundTimerPercent}%` }}
              transition={{ duration: 0.4, ease: 'linear' }}
              className={`h-full rounded-full ${
                timeLeft <= 20
                  ? 'bg-rose-500'
                  : timeLeft <= 60
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
            />
          </div>

          {/* Dynamic Badge Target Bar for Current Theme & Elo Level (0 -> 25 solved before time runs out) */}
          <div className="p-2.5 rounded-xl bg-slate-950/90 border border-slate-800/90 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <div
                  className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 ${activeTierStyle.iconBgClass}`}
                >
                  <Award className="w-3 h-3" />
                </div>
                <div className="truncate">
                  <span className="font-bold text-white">
                    {selectedTheme === MIXED_FINAL_THEME_ID
                      ? `Finaleprøve: Alt blandet`
                      : `Tematest: ${getThemeLabel(
                          selectedTheme || activePuzzle?.primaryTheme || 'middlegame'
                        )}`}
                  </span>
                  <span className="text-slate-400 ml-1 font-mono text-[10px] tabular-nums">
                    · {activeRoundTierInfo.tierLabel} (~{activeRoundDerivedElo} Elo)
                  </span>
                </div>
              </div>

              <div className="shrink-0 flex items-center gap-1">
                {hasAchievedBadgeInCurrentRound || existingBadgeForActiveRound ? (
                  <span className="text-emerald-300 font-bold flex items-center gap-1 text-[10px]">
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    <span>
                      {hasAchievedBadgeInCurrentRound
                        ? `Merke sikret (${solvedInRound}/${BADGE_MIN_SOLVED_REQUIRED})!`
                        : `Opptjent (${existingBadgeForActiveRound?.solvedCount}/${BADGE_MIN_SOLVED_REQUIRED})`}
                    </span>
                  </span>
                ) : (
                  <span className="text-amber-300 font-mono text-[10px] tabular-nums">
                    Mål: <strong>{solvedInRound}</strong>/{BADGE_MIN_SOLVED_REQUIRED}
                  </span>
                )}
              </div>
            </div>

            <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${badgeTargetProgressPercent}%` }}
                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                className={`h-full rounded-full ${
                  hasAchievedBadgeInCurrentRound
                    ? 'bg-gradient-to-r from-emerald-400 to-teal-300'
                    : 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300'
                }`}
              />
            </div>
          </div>
        </div>

        {/* 3. DYNAMIC BADGE SYSTEM PANEL (Compact & Scrollable in Right Column) */}
        <div className="w-full bg-slate-900/95 border border-slate-800 rounded-2xl p-3.5 shadow-lg flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
            <div>
              <h3 className="text-xs font-extrabold text-white flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Dynamiske Merker – Nivå, Tema & Elo</span>
              </h3>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Minst{' '}
                <strong className="text-amber-300">{BADGE_MIN_SOLVED_REQUIRED} løste oppgaver</strong>{' '}
                før tiden går ut gir merke for tema og nivå.
              </p>
            </div>

            <div className="text-[11px] font-mono text-slate-300 shrink-0 tabular-nums">
              Merker: <strong className="text-amber-300">{userBadges.length}</strong>
            </div>
          </div>

          <div className="max-h-[220px] overflow-y-auto pr-1 flex flex-col gap-2.5">
            {/* Badge Requirements / Progress for the Current Difficulty Level */}
            {roundsForSelectedLevel.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="text-[11px] font-bold text-slate-300 flex items-center justify-between">
                  <span>
                    Tematester på {currentLevelInfo.title} ({currentLevelInfo.ratingLabel} Elo)
                  </span>
                  <span className="text-[10px] font-normal text-slate-400">
                    Krav: ≥ {BADGE_MIN_SOLVED_REQUIRED}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {roundsForSelectedLevel.map((roundItem) => {
                    const bKey = buildBadgeKey(selectedLevel, roundItem.theme);
                    const earnedBadge = earnedBadgesByKey.get(bKey);
                    const tierInfo = getBadgeTierForElo(roundItem.avgElo, selectedLevel);
                    const tierStyle = BADGE_TIER_STYLES[earnedBadge?.tier || tierInfo.tier];
                    const isCurrentActiveRound = selectedTheme === roundItem.theme;

                    return (
                      <button
                        key={bKey}
                        type="button"
                        onClick={() => startRound(selectedLevel, roundItem.theme, false)}
                        className={`p-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          earnedBadge
                            ? `${tierStyle.bgClass} ${tierStyle.borderClass}`
                            : isCurrentActiveRound
                            ? 'bg-slate-950 border-amber-400/60'
                            : 'bg-slate-950/60 border-slate-800/90 hover:border-slate-700'
                        }`}
                        title={`Klikk for å starte 3-minutters test i ${roundItem.label} på ${currentLevelInfo.title} (Mål: ${BADGE_MIN_SOLVED_REQUIRED} løst før tiden går ut)`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                              earnedBadge
                                ? tierStyle.iconBgClass
                                : isCurrentActiveRound
                                ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                                : 'bg-slate-900 border-slate-800 text-slate-500'
                            }`}
                          >
                            {earnedBadge ? (
                              <Award className="w-3.5 h-3.5" />
                            ) : (
                              <Lock className="w-3.5 h-3.5" />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {roundItem.isMixedFinal
                                ? `Finaleprøve: Alt blandet`
                                : roundItem.label}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono truncate tabular-nums">
                              {tierStyle.name} · Elo ~{earnedBadge?.eloRating ?? roundItem.avgElo}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          {earnedBadge ? (
                            <div className="flex flex-col items-end">
                              <span className="text-[10px] font-extrabold text-emerald-300 flex items-center gap-1">
                                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                                <span>Opptjent</span>
                              </span>
                              <span className="text-[10px] font-mono text-slate-300 tabular-nums">
                                {earnedBadge.solvedCount}/{BADGE_MIN_SOLVED_REQUIRED} løst
                              </span>
                            </div>
                          ) : isCurrentActiveRound ? (
                            <div className="flex flex-col items-end">
                              <span className="text-[10px] font-bold text-amber-300">Pågår nå</span>
                              <span className="text-[10px] font-mono text-slate-300 tabular-nums">
                                {solvedInRound}/{BADGE_MIN_SOLVED_REQUIRED}
                              </span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-end">
                              <span className="text-[10px] text-slate-500">Ikke tatt</span>
                              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                Krav: {BADGE_MIN_SOLVED_REQUIRED}
                              </span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Earned Badges Trophy Case across All Levels & Themes */}
            <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-800/80">
              <div className="text-[11px] font-bold text-slate-300">
                Opptjente utmerkelser ({userBadges.length})
              </div>

              {userBadges.length === 0 ? (
                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80 text-[11px] text-slate-400">
                  Ingen merker opptjent ennå. Løs minst{' '}
                  <strong className="text-white">{BADGE_MIN_SOLVED_REQUIRED} oppgaver</strong> før
                  tiden går ut på en tematest (eller klikk «Fullfør nivå») for å låse opp ditt første
                  merke!
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5">
                  {userBadges.map((badge) => {
                    const style = BADGE_TIER_STYLES[badge.tier];
                    return (
                      <div
                        key={badge.id}
                        className={`p-2 rounded-xl border flex items-center justify-between gap-2 shadow-sm ${style.bgClass} ${style.borderClass} ${style.glowClass}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${style.iconBgClass}`}
                          >
                            {badge.badgeType === 'level_final' ? (
                              <Trophy className="w-3.5 h-3.5" />
                            ) : (
                              <Award className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-white truncate">
                              {badge.themeLabel} · Nivå {badge.level}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 tabular-nums truncate">
                              {style.name}-merke · Elo {badge.eloRating} · {badge.solvedCount}/
                              {BADGE_MIN_SOLVED_REQUIRED} løst
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
