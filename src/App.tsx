import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  RotateCcw,
  RefreshCw,
  Volume2,
  VolumeX,
  Compass,
  ShieldCheck,
  Cpu,
  User,
  Info,
  CheckCircle,
  Users,
  Grid,
  Box,
  Smile,
  Sparkles,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Puzzle,
  Shield,
  Trophy,
  Swords,
  Layers,
  SlidersHorizontal,
  Lightbulb,
  Download,
} from 'lucide-react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from './firebase';
import { useChessGame } from './hooks/useChessGame';
import { Chessboard } from './components/Chessboard';
import { LivingBotFigure } from './components/LivingBotFigure';
import { BotMoodIcon } from './components/BotMoodIcon';
import { BotAvatar } from './components/BotAvatar';
import { MoveHistory } from './components/MoveHistory';
import { PromotionModal } from './components/PromotionModal';
import { GameStatusModal } from './components/GameStatusModal';
import { RoadmapModal } from './components/RoadmapModal';
import { OpponentCard } from './components/OpponentCard';
import { Scoreboard, MatchStats } from './components/Scoreboard';
import { MyBotsView } from './components/MyBotsView';
import { BotProfileView } from './components/BotProfileView';
import { PuzzlesView } from './components/PuzzlesView';
import { AdminPuzzlesView } from './components/AdminPuzzlesView';
import { GameSidePanel } from './components/GameSidePanel';
import { FullscreenBoardView } from './components/FullscreenBoardView';
import { CharacterBuilderModal } from './components/CharacterBuilderModal';
import { CharacterStyleShowcaseModal } from './components/character/CharacterStyleShowcaseModal';
import { ChessClockBar, SingleClockPill } from './components/ChessClockBar';
import { TrainingLabView } from './components/TrainingLabView';
import { TournamentView } from './components/TournamentView';
import { LabBotsManagerView } from './components/LabBotsManagerView';
import { AvaKonfigView } from './components/AvaKonfigView';
import { ExportView } from './components/ExportView';
import { DuelView } from './components/DuelView';
import { DepthComparisonView } from './components/DepthComparisonView';
import {
  LabTournamentBot,
  loadOrInitializeEightLabTournamentBots,
  loadTournamentBotsFromIDB,
  saveTournamentBotsToIDB,
  normalizeBotFormatRatings,
  DEFAULT_TOURNAMENT_BOT_IDS,
  DEFAULT_16_TOURNAMENT_BOT_IDS,
  loadSavedSelectedTournamentBotIds,
  saveSelectedTournamentBotIds,
  getBotBrainFormat,
} from './neuralLab/labTournamentBots';
import { applyQuickRating } from './neuralLab/quickRating';
import {
  BotProfile,
  DEFAULT_BOT,
  DEFAULT_BOTS,
  EloCalculationResult,
  PlayerFormatRatings,
  calculateEloChange,
  createDefaultPlayerFormatRatings,
  getBotDifficultyInfo,
  getFormatForTimeControl,
} from './types/bot';
import {
  BUNDLED_TRINN1_CSV_PATH,
  INSTANT_SEED_PUZZLES_LEVELS_1_TO_9,
  PuzzleDocument,
  buildBundledPuzzlesForLevels1To9,
  selectBalancedPuzzlesForFirestore,
} from './types/puzzle';
import { subscribeToPublicPuzzles, uploadPuzzlesToFirestore } from './services/puzzleService';
import { useBotEmotion } from './hooks/useBotEmotion';
import { soundEffects } from './audio/soundFx';
import { AVA_BOT_RATING } from './services/avaBots';
import { displayBotName } from './neuralLab/botDisplayName';

// User bots have no brain: force the fixed rating and drop any old attached brain.
function normalizeAvaBot(bot: BotProfile): BotProfile {
  return { ...bot, eloRating: AVA_BOT_RATING, attachedBrain: undefined };
}

type ActiveView =
  | 'game'
  | 'bots'
  | 'bot-profile'
  | 'puzzles'
  | 'admin'
  | 'neural-lab'
  | 'lab-bots'
  | 'tournament'
  | 'ava-config'
  | 'duel'
  | 'depth'
  | 'export'
  | 'sixbysix-lab';

export default function App() {
  const [currentView, setCurrentView] = useState<ActiveView>(() => {
    try {
      const saved = localStorage.getItem('openzero_active_view') as ActiveView | null;
      // Gammel 6×6-fane: gå til Treningslab på 6×6-brettet
      if (saved === 'sixbysix-lab') {
        try {
          localStorage.setItem('openzero_training_lab_board', '6x6');
        } catch {
          // ignore
        }
        return 'neural-lab';
      }
      if (
        saved &&
        (saved === 'game' ||
          saved === 'bots' ||
          saved === 'bot-profile' ||
          saved === 'puzzles' ||
          saved === 'admin' ||
          saved === 'neural-lab' ||
          saved === 'lab-bots' ||
          saved === 'tournament' ||
          saved === 'ava-config' ||
          saved === 'duel' ||
          saved === 'depth' ||
          saved === 'export' ||
          saved === 'sixbysix-lab')
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'tournament';
  });

  // Neural Lab Tournament Bots (M0 -> M22+) for 5x5 round-robin strength verification
  const [labTournamentBots, setLabTournamentBots] = useState<LabTournamentBot[]>([]);
  // False til oppstartslasteren er ferdig (også ved feil), slik at visningene kan skille «laster» fra «tom»
  const [labBotsLoaded, setLabBotsLoaded] = useState(false);
  const [selectedLabBotIds, setSelectedLabBotIds] = useState<string[]>(() =>
    loadSavedSelectedTournamentBotIds()
  );
  const [pendingLabTrainingSetup, setPendingLabTrainingSetup] = useState<{
    candidateBotId: string;
    frozenOpponentBotId: string;
    timestamp: number;
  } | null>(null);

  // Forespørsel om å åpne 6×6- eller 8×8-laben med en bestemt bot som utgangspunkt (konsumeres av laben én gang)
  const [labRequest, setLabRequest] = useState<{
    board: '6x6' | '8x8';
    startBotId: string;
    stamp: number;
  } | null>(null);

  // Velger laben etter botens hjerne: 5×5-botter går til 5×5-laben, 6×6- og 8×8-botter til sitt eget brett
  const handleSendBotToTrainingLab = (candidateBotId: string, frozenOpponentBotId?: string) => {
    const bot = labTournamentBots.find((b) => b.id === candidateBotId);
    const brain = bot ? getBotBrainFormat(bot) : '5x5';
    if (bot && (brain === '6x6' || brain === '8x8')) {
      setPendingLabTrainingSetup(null);
      setLabRequest({ board: brain, startBotId: bot.id, stamp: Date.now() });
      setCurrentView('neural-lab');
      return;
    }
    setLabRequest(null);
    setPendingLabTrainingSetup({
      candidateBotId,
      frozenOpponentBotId: frozenOpponentBotId || candidateBotId,
      timestamp: Date.now(),
    });
    setCurrentView('neural-lab');
  };

  // Bots state management: ensure all 6 base figure types are set up as standard under Mine botter
  const [bots, setBots] = useState<BotProfile[]>(() => {
    try {
      const saved = localStorage.getItem('openzero_user_bots');
      if (saved) {
        const parsed: BotProfile[] = JSON.parse(saved).map(normalizeAvaBot);
        // Merge all 6 standard bots with user's saved bots (preserving user edits)
        const merged: BotProfile[] = [...parsed];
        for (const stdBot of DEFAULT_BOTS) {
          const existingIdx = merged.findIndex(
            (b) => b.id === stdBot.id || b.name.toLowerCase() === stdBot.name.toLowerCase()
          );
          if (existingIdx === -1) {
            merged.push(stdBot);
          } else if (
            stdBot.id === 'base-rabbit-kanon' &&
            merged[existingIdx].customFigure?.baseType === 'pet'
          ) {
            merged[existingIdx] = {
              ...merged[existingIdx],
              customFigure: stdBot.customFigure,
              isCustomFigure: true,
            };
          }
        }
        localStorage.setItem('openzero_user_bots', JSON.stringify(merged));
        return merged;
      }
    } catch {
      // fallback
    }
    return DEFAULT_BOTS;
  });

  const [activeBotId, setActiveBotId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('openzero_active_bot_id');
      if (saved) return saved;
    } catch {
      // fallback
    }
    return DEFAULT_BOT.id;
  });

  const [profileBotId, setProfileBotId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('openzero_profile_bot_id');
      if (saved) return saved;
    } catch {
      // fallback
    }
    return DEFAULT_BOT.id;
  });

  useEffect(() => {
    try {
      localStorage.setItem('openzero_profile_bot_id', profileBotId);
    } catch {
      // ignore
    }
  }, [profileBotId]);

  // Active bot profile
  const activeBot = useMemo(() => {
    return bots.find((b) => b.id === activeBotId) || DEFAULT_BOT;
  }, [bots, activeBotId]);

  // Hurtigrating-anslag som rating for ÉN lab-bot på ETT brett. Samme vei som andre rating-oppdateringer:
  // skriv til IndexedDB først (feil kastes til panelet), deretter oppdater state.
  const handleSaveQuickRating = async (
    botId: string,
    board: '5x5' | '6x6' | '8x8',
    rating: number,
    games: number
  ) => {
    const next = applyQuickRating(labTournamentBots, botId, board, rating, games);
    if (next === labTournamentBots) throw new Error('Fant ikke boten i lab-listen');
    await saveTournamentBotsToIDB(next);
    setLabTournamentBots(next);
  };

  const handleUpdateUserBots = (nextUserBots: BotProfile[]) => {
    const normalized = nextUserBots.map(normalizeAvaBot);
    setBots(normalized);
    try {
      localStorage.setItem('openzero_user_bots', JSON.stringify(normalized));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let cancelled = false;
    loadOrInitializeEightLabTournamentBots().then((loaded) => {
      if (cancelled) return;
      setLabTournamentBots(loaded);
      setLabBotsLoaded(true);
      setSelectedLabBotIds((prev) => {
        const validPrev = prev.filter(
          (id) => loaded.some((b) => b.id === id) || bots.some((ub) => ub.id === id)
        );
        if (validPrev.length >= 2 && validPrev.length <= 32) return validPrev;
        const defaultIds = DEFAULT_16_TOURNAMENT_BOT_IDS.filter((id) =>
          loaded.some((b) => b.id === id)
        );
        if (defaultIds.length >= 2) {
          saveSelectedTournamentBotIds(defaultIds);
          return defaultIds;
        }
        return loaded.slice(0, 16).map((b) => b.id);
      });
    }).catch((err) => {
      console.warn('[App] Oppstartslasting av lab-botter feilet:', err);
      if (!cancelled) setLabBotsLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [currentView, bots]);

  const {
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
    canUndo,
    clockEnabled,
    timeControlId,
    activeTimeControl,
    whiteTimeMs,
    blackTimeMs,
    lastIncrementBonus,
    onToggleClock,
    onSelectTimeControl,
  } = useChessGame(currentView === 'game', activeBot);

  const [soundEnabled, setSoundEnabled] = useState(soundEffects.isEnabled());
  const [isRoadmapOpen, setIsRoadmapOpen] = useState(false);
  const [showRulesInfo, setShowRulesInfo] = useState(false);
  const [showEmotionTester, setShowEmotionTester] = useState<boolean>(false);
  const [showResultModal, setShowResultModal] = useState<boolean>(false);
  const [victoryReactionCountdown, setVictoryReactionCountdown] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isSidePanelCollapsed, setIsSidePanelCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('openzero_side_panel_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isCharacterBuilderOpen, setIsCharacterBuilderOpen] = useState<boolean>(false);
  const [editingBotForBuilder, setEditingBotForBuilder] = useState<BotProfile | null>(null);
  const [isStyleShowcaseOpen, setIsStyleShowcaseOpen] = useState<boolean>(false);

  // Puzzles & Firebase Auth state (Nivå 1–9 active immediately from frame 0)
  const [firestorePuzzles, setFirestorePuzzles] = useState<PuzzleDocument[]>([]);
  const [bundledTrinn1Puzzles, setBundledTrinn1Puzzles] = useState<PuzzleDocument[]>(
    () => INSTANT_SEED_PUZZLES_LEVELS_1_TO_9
  );
  const [isLoadingPuzzles, setIsLoadingPuzzles] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [adminInitialLevel, setAdminInitialLevel] = useState<number>(1);
  const hasSeededTrinn1Ref = useRef<boolean>(false);

  // Merge Firestore puzzles with the bundled Nivå 1–9 (0–899) dataset so all 9 levels are ready immediately
  const puzzles = useMemo(() => {
    if (bundledTrinn1Puzzles.length === 0) return firestorePuzzles;
    if (firestorePuzzles.length === 0) return bundledTrinn1Puzzles;
    const byId = new Map<string, PuzzleDocument>();
    for (const p of bundledTrinn1Puzzles) {
      byId.set(p.id, p);
    }
    for (const p of firestorePuzzles) {
      byId.set(p.id, p);
    }
    return Array.from(byId.values());
  }, [firestorePuzzles, bundledTrinn1Puzzles]);

  // Automatically persist currentView and side panel preference so user resumes where they left off
  useEffect(() => {
    try {
      localStorage.setItem('openzero_active_view', currentView);
    } catch {
      // ignore
    }
  }, [currentView]);

  useEffect(() => {
    try {
      localStorage.setItem('openzero_side_panel_collapsed', String(isSidePanelCollapsed));
    } catch {
      // ignore
    }
  }, [isSidePanelCollapsed]);

  useEffect(() => {
    let isCancelled = false;
    let parsedLevels1To9Puzzles: PuzzleDocument[] = INSTANT_SEED_PUZZLES_LEVELS_1_TO_9;

    // Load the bundled CSV dataset and distribute/activate across Nivå 1–9 (0–99 through 800–899)
    fetch(BUNDLED_TRINN1_CSV_PATH)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error('Could not fetch bundled CSV'))))
      .then((csvText) => {
        if (isCancelled) return;
        const docs = buildBundledPuzzlesForLevels1To9(csvText, 'openzero_admin');
        if (docs.length > 0) {
          parsedLevels1To9Puzzles = docs;
          setBundledTrinn1Puzzles(docs);
          setIsLoadingPuzzles(false);
        }
      })
      .catch(() => {
        setIsLoadingPuzzles(false);
      });

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    const unsubPuzzles = subscribeToPublicPuzzles(
      (loadedPuzzles) => {
        setFirestorePuzzles(loadedPuzzles);
        setIsLoadingPuzzles(false);

        // Seed balanced Nivå 1–9 puzzles to Firestore once if Nivå 1–9 are not already populated
        const alreadySeeded = localStorage.getItem('openzero_seeded_levels_1_to_9_v1') === 'true';
        const existingIds = new Set(loadedPuzzles.map((p) => p.id));
        const hasAll9LevelsInFirestore = [1, 2, 3, 4, 5, 6, 7, 8, 9].every(
          (lvl) => loadedPuzzles.filter((p) => p.level === lvl).length >= 25
        );

        if (hasAll9LevelsInFirestore) {
          try {
            localStorage.setItem('openzero_seeded_levels_1_to_9_v1', 'true');
          } catch {
            // ignore
          }
        } else if (
          !alreadySeeded &&
          !hasSeededTrinn1Ref.current &&
          parsedLevels1To9Puzzles.length > 0
        ) {
          hasSeededTrinn1Ref.current = true;
          const balanced = selectBalancedPuzzlesForFirestore(parsedLevels1To9Puzzles, 12).filter(
            (p) => !existingIds.has(`L${p.level}_${p.puzzleId}`)
          );
          if (balanced.length > 0) {
            uploadPuzzlesToFirestore(balanced, 'openzero_admin')
              .then(() => {
                try {
                  localStorage.setItem('openzero_seeded_levels_1_to_9_v1', 'true');
                } catch {
                  // ignore
                }
              })
              .catch(() => {
                hasSeededTrinn1Ref.current = false;
              });
          } else {
            try {
              localStorage.setItem('openzero_seeded_levels_1_to_9_v1', 'true');
            } catch {
              // ignore
            }
          }
        }
      },
      () => {
        setIsLoadingPuzzles(false);
      }
    );
    return () => {
      isCancelled = true;
      unsubAuth();
      unsubPuzzles();
    };
  }, []);

  // Keyboard shortcut listener: 'F' toggles fullscreen mode when in game view
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        if (currentView === 'game') {
          setIsFullscreen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentView]);

  // Hook for living bot emotional reactions & facial states
  const { emotion, emotionData, previewEmotion } = useBotEmotion({
    gameStatus,
    turn,
    isBotThinking,
    moveHistory,
    materialDifference,
    capturedWhite,
    capturedBlack,
    botName: activeBot.name,
  });

  // Profile bot being inspected
  const profileBot = useMemo(() => {
    return bots.find((b) => b.id === profileBotId) || activeBot;
  }, [bots, profileBotId, activeBot]);

  // Persistent match stats in localStorage
  const [stats, setStats] = useState<MatchStats>(() => {
    try {
      const saved = localStorage.getItem('openzero_match_stats');
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return { wins: 0, losses: 0, draws: 0, total: 0 };
  });

  // Active chess format metadata (Lynsjakk / Hurtigsjakk / Klassisk + tidskontroll)
  const activeFormat = useMemo(
    () => getFormatForTimeControl(clockEnabled, timeControlId),
    [clockEnabled, timeControlId]
  );

  // Persistent player ELO ratings across all formats & time controls in localStorage
  const [playerRatings, setPlayerRatings] = useState<PlayerFormatRatings>(() => {
    let legacySeed = 800;
    try {
      const savedLegacy = Number(localStorage.getItem('openzero_player_elo'));
      if (Number.isFinite(savedLegacy) && savedLegacy >= 100 && savedLegacy <= 3000) {
        legacySeed = Math.round(savedLegacy);
      }
      const savedFormats = localStorage.getItem('openzero_player_format_ratings');
      if (savedFormats) {
        const parsed = JSON.parse(savedFormats) as PlayerFormatRatings;
        const defaults = createDefaultPlayerFormatRatings(legacySeed);
        return {
          categories: {
            ...defaults.categories,
            ...(parsed.categories || {}),
          },
          byTimeControl: {
            ...defaults.byTimeControl,
            ...(parsed.byTimeControl || {}),
          },
        };
      }
    } catch {
      // fallback
    }
    return createDefaultPlayerFormatRatings(legacySeed);
  });

  const activeFormatElo =
    playerRatings.categories[activeFormat.category]?.elo ?? 800;

  const [lastEloChange, setLastEloChange] = useState<EloCalculationResult | null>(null);

  const hasRecordedResult = useRef<boolean>(false);

  // Record completed match result, compute FIDE ELO adjustment for the active format, & delay result modal on victory
  useEffect(() => {
    if (gameStatus.isOver && !hasRecordedResult.current) {
      hasRecordedResult.current = true;
      setStats((prev) => {
        const next: MatchStats = {
          wins: prev.wins + (gameStatus.winner === 'w' ? 1 : 0),
          losses: prev.losses + (gameStatus.winner === 'b' ? 1 : 0),
          draws: prev.draws + (gameStatus.winner === 'draw' ? 1 : 0),
          total: prev.total + 1,
        };
        localStorage.setItem('openzero_match_stats', JSON.stringify(next));
        return next;
      });

      const outcome: 'w' | 'b' | 'draw' =
        gameStatus.winner === 'w' ? 'w' : gameStatus.winner === 'b' ? 'b' : 'draw';

      setPlayerRatings((prevRatings) => {
        const catKey = activeFormat.category;
        const tcKey = activeFormat.formatKey;
        const prevCat = prevRatings.categories[catKey] || {
          elo: 800,
          gamesPlayed: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          lastDelta: 0,
        };
        const prevTc = prevRatings.byTimeControl[tcKey] || {
          elo: prevCat.elo,
          gamesPlayed: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          lastDelta: 0,
        };

        const calc = calculateEloChange(prevCat.elo, activeBot, outcome, undefined, {
          kFactor: activeFormat.defaultKFactor,
          formatCategory: activeFormat.category,
          formatCategoryLabel: activeFormat.categoryLabel,
          formatKey: activeFormat.formatKey,
          timeControlLabel: activeFormat.timeControlLabel,
        });

        const tcCalc = calculateEloChange(prevTc.elo, activeBot, outcome, undefined, {
          kFactor: activeFormat.defaultKFactor,
          formatCategory: activeFormat.category,
          formatCategoryLabel: activeFormat.categoryLabel,
          formatKey: activeFormat.formatKey,
          timeControlLabel: activeFormat.timeControlLabel,
        });

        setLastEloChange(calc);

        const nextRatings: PlayerFormatRatings = {
          categories: {
            ...prevRatings.categories,
            [catKey]: {
              elo: calc.newElo,
              gamesPlayed: prevCat.gamesPlayed + 1,
              wins: prevCat.wins + (outcome === 'w' ? 1 : 0),
              draws: prevCat.draws + (outcome === 'draw' ? 1 : 0),
              losses: prevCat.losses + (outcome === 'b' ? 1 : 0),
              lastDelta: calc.delta,
            },
          },
          byTimeControl: {
            ...prevRatings.byTimeControl,
            [tcKey]: {
              elo: tcCalc.newElo,
              gamesPlayed: prevTc.gamesPlayed + 1,
              wins: prevTc.wins + (outcome === 'w' ? 1 : 0),
              draws: prevTc.draws + (outcome === 'draw' ? 1 : 0),
              losses: prevTc.losses + (outcome === 'b' ? 1 : 0),
              lastDelta: tcCalc.delta,
            },
          },
        };

        try {
          localStorage.setItem('openzero_player_format_ratings', JSON.stringify(nextRatings));
          localStorage.setItem('openzero_player_elo', String(calc.newElo));
        } catch {
          // ignore
        }

        return nextRatings;
      });

      if (gameStatus.winner === 'w') {
        // Player victory! Delay modal for 6 seconds so user can see the dramatic robot reaction
        setShowResultModal(false);
        setVictoryReactionCountdown(6);
        const startTime = Date.now();
        const timer = window.setInterval(() => {
          const elapsed = Math.floor((Date.now() - startTime) / 1000);
          const remaining = Math.max(0, 6 - elapsed);
          setVictoryReactionCountdown(remaining);
          if (remaining <= 0) {
            clearInterval(timer);
            setShowResultModal(true);
          }
        }, 500);
        return () => clearInterval(timer);
      } else {
        // Bot win or draw: brief 1.5s delay
        const timer = window.setTimeout(() => {
          setShowResultModal(true);
        }, 1500);
        return () => clearTimeout(timer);
      }
    } else if (!gameStatus.isOver) {
      hasRecordedResult.current = false;
      setShowResultModal(false);
      setVictoryReactionCountdown(0);
    }
  }, [gameStatus.isOver, gameStatus.winner, activeBot, activeFormat]);

  const handleResetStats = () => {
    const empty: MatchStats = { wins: 0, losses: 0, draws: 0, total: 0 };
    setStats(empty);
    localStorage.setItem('openzero_match_stats', JSON.stringify(empty));
  };

  const handleResetFormatRatings = () => {
    const fresh = createDefaultPlayerFormatRatings(800);
    setPlayerRatings(fresh);
    try {
      localStorage.setItem('openzero_player_format_ratings', JSON.stringify(fresh));
      localStorage.setItem('openzero_player_elo', '800');
    } catch {
      // ignore
    }
  };

  const toggleSound = () => {
    const newState = soundEffects.toggleSound();
    setSoundEnabled(newState);
  };

  // Bot management callbacks
  const handleSelectBot = (botId: string) => {
    setActiveBotId(botId);
    try {
      localStorage.setItem('openzero_active_bot_id', botId);
    } catch {
      // ignore
    }
  };

  const handleAddNewBot = (newBot: BotProfile) => {
    setBots((prev) => {
      const next = [...prev, normalizeAvaBot(newBot)];
      try {
        localStorage.setItem('openzero_user_bots', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleDeleteBot = (botId: string) => {
    if (botId === DEFAULT_BOT.id) return;
    setBots((prev) => {
      const next = prev.filter((b) => b.id !== botId);
      try {
        localStorage.setItem('openzero_user_bots', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (activeBotId === botId) {
      setActiveBotId(DEFAULT_BOT.id);
    }
    if (profileBotId === botId) {
      setProfileBotId(DEFAULT_BOT.id);
      setCurrentView('bots');
    }
  };

  const handleOpenProfile = (botId: string) => {
    setProfileBotId(botId);
    setCurrentView('bot-profile');
  };

  const handleUpdateBotNotes = (botId: string, notes: string, tactics: string[]) => {
    setBots((prev) => {
      const next = prev.map((b) =>
        b.id === botId ? { ...b, strategyNotes: notes, selectedTactics: tactics } : b
      );
      try {
        localStorage.setItem('openzero_user_bots', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleUpdateTrainingProgress = (botId: string, selfPlayed: number, target: number) => {
    setBots((prev) => {
      const next = prev.map((b) =>
        b.id === botId ? { ...b, selfPlayedGames: selfPlayed, trainingTarget: target } : b
      );
      try {
        localStorage.setItem('openzero_user_bots', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleOpenCharacterBuilder = (botToEdit?: BotProfile) => {
    setEditingBotForBuilder(botToEdit || null);
    setIsCharacterBuilderOpen(true);
  };

  const handleSaveCustomBotFromBuilder = (rawSavedBot: BotProfile, selectImmediately = true) => {
    const savedBot = normalizeAvaBot(rawSavedBot);
    setBots((prev) => {
      const existingIndex = prev.findIndex((b) => b.id === savedBot.id);
      let next: BotProfile[];
      if (existingIndex >= 0) {
        next = [...prev];
        next[existingIndex] = savedBot;
      } else {
        next = [...prev, savedBot];
      }
      try {
        localStorage.setItem('openzero_user_bots', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    if (selectImmediately) {
      setActiveBotId(savedBot.id);
      try {
        localStorage.setItem('openzero_active_bot_id', savedBot.id);
      } catch {
        // ignore
      }
      setCurrentView('game');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Top Header */}
      <header className="border-b border-slate-800/80 bg-slate-900/70 backdrop-blur-md sticky top-0 z-40 px-4 sm:px-8 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          {/* Brand & Subtitle */}
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentView('game')}
                className="text-xl font-bold tracking-tight text-white flex items-center gap-1 hover:opacity-90 transition-opacity cursor-pointer"
              >
                <span className="text-amber-400 font-black">Open</span>Zero
              </button>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400/10 text-amber-400 border border-amber-400/30">
                MVP 0
              </span>
            </div>
            <span className="hidden md:inline text-xs text-slate-400">
              Et første steg mot en personlig, selvlærende sjakkcomputer
            </span>
          </div>

          {/* Navigation Tabs: Sjakkbrett, Mine botter & Oppgaver */}
          <nav className="flex items-center gap-1 bg-slate-950/80 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setCurrentView('game')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'game'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>Sjakkbrett</span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('bots')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'bots' || currentView === 'bot-profile'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Mine botter</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                  currentView === 'bots' || currentView === 'bot-profile'
                    ? 'bg-slate-950/30 text-slate-950 font-bold'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {bots.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('puzzles')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'puzzles' || currentView === 'admin'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Puzzle className="w-3.5 h-3.5" />
              <span>Oppgaver</span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('neural-lab')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'neural-lab'
                  ? 'bg-sky-400 text-slate-950 shadow-sm font-bold'
                  : 'text-sky-300 hover:text-white bg-sky-500/10 border border-sky-500/20'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Treningslab</span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('lab-bots')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'lab-bots'
                  ? 'bg-sky-400 text-slate-950 shadow-sm font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Treningsbotter</span>
              {labTournamentBots.length > 0 && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    currentView === 'lab-bots'
                      ? 'bg-slate-950/30 text-slate-950 font-bold'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {labTournamentBots.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('tournament')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'tournament'
                  ? 'bg-amber-400 text-slate-950 shadow-sm font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Turnering ({selectedLabBotIds.length} botter)</span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('duel')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'duel'
                  ? 'bg-amber-400 text-slate-950 shadow-sm font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Swords className="w-3.5 h-3.5" />
              <span>Duell</span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('depth')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'depth'
                  ? 'bg-amber-400 text-slate-950 shadow-sm font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>Dybde</span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('ava-config')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'ava-config'
                  ? 'bg-amber-400 text-slate-950 shadow-sm font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>AvaKonfig</span>
            </button>

            <button
              type="button"
              onClick={() => setCurrentView('export')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'export'
                  ? 'bg-amber-400 text-slate-950 shadow-sm font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Eksport</span>
            </button>
          </nav>

          {/* Quick Actions & Status */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setAdminInitialLevel(1);
                setCurrentView('admin');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                currentView === 'admin'
                  ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 hover:text-white'
              }`}
              title="Åpne Admin for å laste opp Lichess CSV-oppgaver og se oversiktstabell"
            >
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Admin</span>
            </button>

            <button
              type="button"
              onClick={() => setIsRoadmapOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white transition-colors cursor-pointer"
              title="Se OpenZero-veikartet fra MVP 0 til MVP 3"
            >
              <Compass className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Veikart</span>
            </button>

            <button
              type="button"
              onClick={toggleSound}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title={soundEnabled ? 'Lyd på (klikk for å dempe)' : 'Lyd av (klikk for å aktivere)'}
              aria-label="Lydbryter"
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-2 sm:py-3 flex flex-col ${
          currentView === 'game' || currentView === 'puzzles' ? 'justify-center' : 'justify-start'
        }`}
      >
        {/* VIEW 1: Mine botter */}
        {currentView === 'bots' && (
          <MyBotsView
            bots={bots}
            activeBotId={activeBotId}
            onSelectBot={handleSelectBot}
            onOpenProfile={handleOpenProfile}
            onAddNewBot={handleAddNewBot}
            onDeleteBot={handleDeleteBot}
            onGoToGame={() => setCurrentView('game')}
            onOpenCharacterBuilder={handleOpenCharacterBuilder}
          />
        )}

        {/* VIEW 2: Botprofil & Planen vår */}
        {currentView === 'bot-profile' && (
          <BotProfileView
            bot={profileBot}
            isActiveOpponent={profileBot.id === activeBotId}
            matchStats={stats}
            onSelectAsOpponent={handleSelectBot}
            onBackToBots={() => setCurrentView('bots')}
            onGoToGame={() => setCurrentView('game')}
            onUpdateBotNotes={handleUpdateBotNotes}
            onUpdateTrainingProgress={handleUpdateTrainingProgress}
            onOpenCharacterBuilder={handleOpenCharacterBuilder}
          />
        )}

        {/* VIEW 3: Oppgaver (Nivå 1–25, 0–2500 rating) */}
        {currentView === 'puzzles' && (
          <PuzzlesView
            puzzles={puzzles}
            isLoading={isLoadingPuzzles}
            onOpenAdmin={(level) => {
              if (level) setAdminInitialLevel(level);
              setCurrentView('admin');
            }}
          />
        )}

        {/* VIEW 4: Admin (Lichess CSV-opplasting & Oversiktstabell) */}
        {currentView === 'admin' && (
          <AdminPuzzlesView
            puzzles={puzzles}
            currentUser={currentUser}
            initialLevel={adminInitialLevel}
            onBackToPuzzles={() => setCurrentView('puzzles')}
          />
        )}

        {/* VIEW 4B: Treningslab med 5×5, 6×6 og 8×8 (8×8 er bare et design) */}
        {currentView === 'neural-lab' && (
          <TrainingLabView
            labTournamentBots={labTournamentBots}
            selectedTournamentBotIds={selectedLabBotIds}
            pendingTrainingSetup={pendingLabTrainingSetup}
            onConsumePendingTrainingSetup={() => setPendingLabTrainingSetup(null)}
            requestedBoard={labRequest?.board}
            requestedStartBotId={labRequest?.startBotId}
            requestedStamp={labRequest?.stamp}
            onConsumeLabRequest={() => setLabRequest(null)}
            onUpdateTournamentBots={(nextBots, nextSelected) => {
              setLabTournamentBots(nextBots);
              if (nextSelected) {
                saveSelectedTournamentBotIds(nextSelected);
                setSelectedLabBotIds(nextSelected);
              }
            }}
            onOpenTournament={() => setCurrentView('tournament')}
            onOpenDuel={() => setCurrentView('duel')}
            onGoToLabBots={() => setCurrentView('lab-bots')}
          />
        )}

        {/* VIEW 4C: Våre Treningsbotter (M0–M22) og 8-plassers turneringsuttak */}
        {currentView === 'lab-bots' && (
          <LabBotsManagerView
            labBots={labTournamentBots}
            userBots={bots}
            selectedTournamentBotIds={selectedLabBotIds}
            onUpdateLabBots={(nextBots, nextSelected) => {
              setLabTournamentBots(nextBots);
              if (nextSelected) {
                saveSelectedTournamentBotIds(nextSelected);
                setSelectedLabBotIds(nextSelected);
              }
            }}
            onGoToTournament={() => setCurrentView('tournament')}
            onGoToTrainingLab={() => setCurrentView('neural-lab')}
            onTrainBotInLab={handleSendBotToTrainingLab}
          />
        )}

        {/* VIEW 4D: Verifikasjonsturnering (5x5, 6x6 og 8x8) med Lab-botter og Mine botter */}
        {currentView === 'tournament' && !labBotsLoaded && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 text-sm text-slate-400">
            Laster botter …
          </div>
        )}
        {currentView === 'tournament' && labBotsLoaded && labTournamentBots.length < 2 && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 text-sm text-slate-400">
            For få botter. Turneringen trenger minst to lab-botter.
          </div>
        )}
        {currentView === 'tournament' && labTournamentBots.length >= 2 && (
          <TournamentView
            labBots={labTournamentBots}
            userBots={bots}
            onUpdateUserBots={handleUpdateUserBots}
            selectedBotIds={selectedLabBotIds}
            onChangeSelectedBotIds={(nextIds) => {
              saveSelectedTournamentBotIds(nextIds);
              setSelectedLabBotIds(nextIds);
            }}
            onUpdateLabBots={(nextBots) => {
              setLabTournamentBots(nextBots);
            }}
            onOpenLabBotsManager={() => setCurrentView('lab-bots')}
            onTrainBotInLab={handleSendBotToTrainingLab}
          />
        )}

        {/* VIEW 4F: Duell (to botter mot hverandre med fryste hjerner, endrer ingen rating) */}
        {currentView === 'duel' && (
          <DuelView
            labBots={labTournamentBots}
            labBotsLoaded={labBotsLoaded}
            userBots={bots}
            onSaveBotRating={handleSaveQuickRating}
          />
        )}

        {/* VIEW 4G: Dybde (hva én ekstra søkedybde er verdt, kun like trente D0/D>0-par) */}
        {currentView === 'depth' && (
          <DepthComparisonView
            labBots={labTournamentBots}
            onSync={async () => {
              const saved = await loadTournamentBotsFromIDB();
              if (saved && saved.length > 0) {
                const normalized = saved.map(normalizeBotFormatRatings);
                setLabTournamentBots(normalized);
                return normalized.length;
              }
              return labTournamentBots.length;
            }}
          />
        )}

        {/* VIEW 4E: AvaKonfig (barnebotter og eksport av hjernebiblioteket) */}
        {currentView === 'ava-config' && (
          <AvaKonfigView userBots={bots} onGoToExport={() => setCurrentView('export')} />
        )}

        {/* VIEW 4H: Eksport til AvaChess (brett, krav til rating, ratingstige og nedlasting) */}
        {currentView === 'export' && <ExportView labBots={labTournamentBots} />}

        {/* VIEW 5: Sjakkbrett & Hovedspill */}
        {currentView === 'game' && (
          <>
            {/* Mobile Subtitle & Notice Banner */}
            <div className="md:hidden mb-2 p-2.5 bg-slate-900/80 rounded-2xl border border-slate-800 text-xs text-slate-400 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <BotMoodIcon
                    emotion={emotion}
                    color={activeBot.avatarColor}
                    customFigure={activeBot.customFigure}
                    className="w-5 h-5"
                  />
                  <span className="font-bold text-slate-200">Motstander: {displayBotName(activeBot.name)}</span>
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.2 rounded-full border ${emotionData.badgeClass}`}>
                  {emotionData.label}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                «{emotionData.speechText}»
              </p>
            </div>

            {/* Dynamic Grid Layout: Centered vertically and horizontally */}
            <div
              className={
                isSidePanelCollapsed
                  ? 'w-full max-w-4xl mx-auto my-auto flex flex-col items-center justify-center'
                  : 'w-full my-auto grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center'
              }
            >
              {/* Left Column (or Full Width): Centered Bot + Chessboard + Player Bar + Controls */}
              <div
                className={
                  isSidePanelCollapsed
                    ? 'w-full flex flex-col items-center justify-center mx-auto'
                    : 'lg:col-span-7 xl:col-span-8 flex flex-col items-center justify-center mx-auto w-full'
                }
              >
                {/* Delayed victory celebration bar letting the player enjoy the robot's reaction */}
                {gameStatus.isOver && gameStatus.winner === 'w' && !showResultModal && (
                  <div
                    className={`w-full ${
                      isSidePanelCollapsed
                        ? 'max-w-[min(92vw,58vh,600px)] lg:max-w-[min(90vw,60vh,640px)]'
                        : 'max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)]'
                    } mb-2 p-2.5 bg-gradient-to-r from-amber-500/25 via-rose-500/20 to-amber-500/25 border-2 border-amber-400/60 rounded-2xl flex items-center justify-between gap-3 shadow-2xl backdrop-blur-md animate-in slide-in-from-top duration-300`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-2xl animate-bounce">🏆</span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs sm:text-sm font-black text-amber-300">
                            {gameStatus.reason === 'timeout'
                              ? 'Seier på tid til deg!'
                              : 'Sjakkmatt! Seier til deg!'}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse">
                            Botten er overopphetet! 💥
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-200 mt-0.5">
                          Følg med på robotens reaksjon! Resultat vises om {victoryReactionCountdown}s...
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowResultModal(true)}
                      className="px-3.5 py-2 bg-amber-400 hover:bg-amber-350 text-slate-950 font-bold text-xs rounded-xl shadow-lg shadow-amber-400/25 transition-all shrink-0 cursor-pointer"
                    >
                      Se resultat nå
                    </button>
                  </div>
                )}

                {/* White Player Status Strip + Fullskjerm / Panel Buttons */}
                <div
                  className={`w-full ${
                    isSidePanelCollapsed
                      ? 'max-w-[min(92vw,58vh,600px)] lg:max-w-[min(90vw,60vh,640px)]'
                      : 'max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)]'
                  } h-[42px] shrink-0 flex items-center justify-between mb-1.5 px-3 bg-slate-900/90 rounded-xl border border-slate-800 transition-all duration-300`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                      <User className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-bold text-slate-200">Hvit: Deg</span>
                      <span
                        className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-md bg-amber-400/15 text-amber-300 border border-amber-400/30 tabular-nums"
                        title={`Din ELO i ${activeFormat.categoryLabel} (${activeFormat.timeControlLabel}): ${activeFormatElo} ELO • Lyn: ${playerRatings.categories.blitz.elo} · Hurtig: ${playerRatings.categories.rapid.elo} · Klassisk: ${playerRatings.categories.classical.elo}`}
                      >
                        {activeFormat.shortLabel}: {activeFormatElo} ELO
                      </span>
                      {gameStatus.inCheck && !gameStatus.isOver ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-400 px-2 py-0.2 rounded-full bg-rose-500/15 border border-rose-500/40 animate-pulse">
                          Sjakk!
                        </span>
                      ) : turn === 'w' && !gameStatus.isOver ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400 px-1.5 py-0.2 rounded-full bg-emerald-500/10 border border-emerald-500/20">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          Din tur
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 font-medium">Venter</span>
                      )}
                    </div>
                  </div>

                  {/* Right side: Fullskjerm + Skjul/Vis panel */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsFullscreen(true)}
                      className="flex items-center gap-1 px-2.5 py-1 bg-slate-950/90 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-200 hover:text-white rounded-lg text-[11px] font-semibold transition-all cursor-pointer"
                      title="Åpne fullskjerm der bare botten og sjakkbrettet vises (hurtigtast: F)"
                    >
                      <Maximize2 className="w-3 h-3 text-amber-400" />
                      <span className="hidden sm:inline">Fullskjerm</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsSidePanelCollapsed((prev) => !prev)}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                        isSidePanelCollapsed
                          ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                          : 'bg-slate-950/90 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                      title={
                        isSidePanelCollapsed
                          ? 'Vis sidepanel med botter, tidskontroll og trekkhistorikk'
                          : 'Skjul sidepanel for å gi sjakkbrettet maksimal plass'
                      }
                    >
                      {isSidePanelCollapsed ? (
                        <PanelRightOpen className="w-3 h-3" />
                      ) : (
                        <PanelRightClose className="w-3 h-3" />
                      )}
                      <span className="hidden md:inline">
                        {isSidePanelCollapsed ? 'Vis panel' : 'Skjul panel'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Compact Clocks when side panel is collapsed and clockEnabled is active */}
                {isSidePanelCollapsed && clockEnabled && (
                  <div className="w-full max-w-[min(92vw,58vh,600px)] lg:max-w-[min(90vw,60vh,640px)] grid grid-cols-2 gap-2 mb-1.5">
                    <SingleClockPill
                      side="w"
                      playerName="Hvit (Deg)"
                      timeMs={whiteTimeMs}
                      isActive={!gameStatus.isOver && turn === 'w'}
                      incrementSeconds={activeTimeControl.incrementSeconds}
                      recentIncrementSeconds={
                        lastIncrementBonus?.color === 'w' ? lastIncrementBonus.seconds : null
                      }
                      compact
                    />
                    <SingleClockPill
                      side="b"
                      playerName={`Svart (${displayBotName(activeBot.name)})`}
                      timeMs={blackTimeMs}
                      isActive={!gameStatus.isOver && turn === 'b'}
                      incrementSeconds={activeTimeControl.incrementSeconds}
                      recentIncrementSeconds={
                        lastIncrementBonus?.color === 'b' ? lastIncrementBonus.seconds : null
                      }
                      compact
                    />
                  </div>
                )}

                {/* THE LIVING BOT FIGURE (Horizontal compact strip above the board) & CENTERED CHESSBOARD */}
                <div
                  className={`mb-1.5 w-full ${
                    isSidePanelCollapsed
                      ? 'max-w-[min(92vw,58vh,600px)] lg:max-w-[min(90vw,60vh,640px)]'
                      : 'max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)]'
                  } flex justify-center`}
                >
                  <LivingBotFigure
                    emotion={emotion}
                    emotionData={emotionData}
                    botName={displayBotName(activeBot.name)}
                    botColor={activeBot.avatarColor}
                    customFigure={activeBot.customFigure}
                    size="md"
                    layout="horizontal"
                    onPreviewEmotion={previewEmotion}
                    showTester={showEmotionTester}
                  />
                </div>
                <Chessboard
                  board={board}
                  turn={turn}
                  selectedSquare={selectedSquare}
                  legalMoves={legalMoves}
                  legalCaptures={legalCaptures}
                  lastMove={lastMove}
                  checkSquare={checkSquare}
                  isBotThinking={isBotThinking}
                  onSquareClick={handleSquareClick}
                  isExpanded={isSidePanelCollapsed}
                  isFullscreen={false}
                />

                {/* Primary Action Controls Bar */}
                <div
                  className={`w-full ${
                    isSidePanelCollapsed
                      ? 'max-w-[min(92vw,58vh,600px)] lg:max-w-[min(90vw,60vh,640px)]'
                      : 'max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)]'
                  } flex items-center justify-between gap-3 mt-2.5 transition-all duration-300`}
                >
                  <button
                    type="button"
                    onClick={resetGame}
                    className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-450 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-lg shadow-amber-500/15 flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Nytt parti</span>
                  </button>

                  <button
                    type="button"
                    onClick={undoMove}
                    disabled={!canUndo}
                    className={`flex-1 py-2.5 px-4 text-xs sm:text-sm font-semibold rounded-xl transition-all flex items-center justify-center gap-2 border ${
                      canUndo
                        ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100 hover:text-white cursor-pointer shadow-md'
                        : 'bg-slate-950 border-slate-900 text-slate-600 cursor-not-allowed opacity-50'
                    }`}
                    title="Angre forrige hele spillerunde (både ditt og motstanderens trekk)"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Angre</span>
                  </button>
                </div>

                {/* When Sidepanel is collapsed: Quick restore button below controls */}
                {isSidePanelCollapsed && (
                  <div className="mt-3 flex items-center justify-center animate-in fade-in duration-200">
                    <button
                      type="button"
                      onClick={() => setIsSidePanelCollapsed(false)}
                      className="flex items-center gap-2 px-4 py-2 bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-white rounded-xl border border-slate-800 shadow-lg text-xs font-semibold transition-all cursor-pointer group"
                    >
                      <PanelRightOpen className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform" />
                      <span>Vis infopanel (Botter, tidskontroll & trekk)</span>
                      {moveHistory.length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400 font-mono">
                          {moveHistory.length} runder
                        </span>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column: 1) Mine botter -> 2) Tidskontroll (under bottene) -> 3) GameSidePanel */}
              {!isSidePanelCollapsed && (
                <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-3.5 w-full max-w-[560px] lg:max-w-none mx-auto animate-in fade-in duration-200">
                  {/* 1. Ikonkart av Mine botter øverst i høyre panel */}
                  <div className="w-full bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
                    <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => setCurrentView('bots')}
                        className="flex items-center gap-2 text-xs font-bold text-slate-200 hover:text-amber-300 transition-colors cursor-pointer"
                        title="Åpne Mine botter-fanen"
                      >
                        <Users className="w-3.5 h-3.5 text-amber-400" />
                        <span>Mine botter</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400 font-mono">
                          {bots.length}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenCharacterBuilder()}
                        className="px-2.5 py-1 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-300 text-[11px] font-bold rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3 text-amber-400" />
                        <span>Lag min egen bot</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[210px] overflow-y-auto pr-0.5 scrollbar-thin scrollbar-thumb-slate-700">
                      {bots.map((bot) => {
                        const isActive = bot.id === activeBotId;
                        return (
                          <button
                            key={bot.id}
                            type="button"
                            onClick={() => handleSelectBot(bot.id)}
                            className={`group relative rounded-xl border p-2 flex items-center gap-2 text-left transition-all cursor-pointer ${
                              isActive
                                ? 'bg-slate-950 border-amber-400/80 ring-1 ring-amber-400/30 shadow-md'
                                : 'bg-slate-950/60 border-slate-800/90 hover:border-slate-700 hover:bg-slate-900'
                            }`}
                            title={`Velg ${displayBotName(bot.name)} som motstander`}
                          >
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center p-1 shrink-0 border overflow-hidden transition-transform group-hover:scale-105 ${
                                isActive
                                  ? 'bg-slate-900 border-amber-400/50'
                                  : 'bg-slate-900/80 border-slate-800'
                              }`}
                            >
                              <BotAvatar
                                color={bot.avatarColor}
                                customFigure={bot.customFigure}
                                className="w-full h-full"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-white truncate group-hover:text-amber-300 transition-colors">
                                {displayBotName(bot.name)}
                              </div>
                              <div className="text-[10px] truncate mt-0.5 flex items-center gap-1">
                                <span className="font-mono text-slate-400 tabular-nums">
                                  {getBotDifficultyInfo(bot).eloRating} ELO
                                </span>
                                <span className="text-slate-600">·</span>
                                {isActive ? (
                                  <span className="text-amber-400 font-semibold">Valgt</span>
                                ) : (
                                  <span className="text-slate-400 group-hover:text-slate-300">Velg</span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Tidskontroll & Klokke plassert rett under bottene på høyre side */}
                  <ChessClockBar
                    clockEnabled={clockEnabled}
                    timeControlId={timeControlId}
                    activeTimeControl={activeTimeControl}
                    whiteTimeMs={whiteTimeMs}
                    blackTimeMs={blackTimeMs}
                    turn={turn}
                    isGameOver={gameStatus.isOver}
                    botName={displayBotName(activeBot.name)}
                    lastIncrementBonus={lastIncrementBonus}
                    onToggleClock={onToggleClock}
                    onSelectTimeControl={onSelectTimeControl}
                    onResetClocks={resetGame}
                    isExpanded={false}
                    playerRatings={playerRatings}
                  />

                  {/* 3. Trekkhistorikk, fangster, ELO-kalkulator og statistikk */}
                  <GameSidePanel
                    moveHistory={moveHistory}
                    capturedWhite={capturedWhite}
                    capturedBlack={capturedBlack}
                    materialDifference={materialDifference}
                    stats={stats}
                    onResetStats={handleResetStats}
                    playerRatings={playerRatings}
                    activeFormat={activeFormat}
                    onResetFormatRatings={handleResetFormatRatings}
                    activeBot={activeBot}
                    isBotThinking={isBotThinking}
                    emotion={emotion}
                    emotionData={emotionData}
                    onOpenBots={() => setCurrentView('bots')}
                    onOpenProfile={(id) => handleOpenProfile(id)}
                    isCollapsed={false}
                    onToggleCollapse={() => setIsSidePanelCollapsed(true)}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* FULLSCREEN FOCUS VIEW OVERLAY */}
      {isFullscreen && (
        <FullscreenBoardView
          board={board}
          turn={turn}
          selectedSquare={selectedSquare}
          legalMoves={legalMoves}
          legalCaptures={legalCaptures}
          lastMove={lastMove}
          checkSquare={checkSquare}
          isBotThinking={isBotThinking}
          gameStatus={gameStatus}
          onSquareClick={handleSquareClick}
          onResetGame={resetGame}
          onUndoMove={undoMove}
          canUndo={canUndo}
          activeBot={activeBot}
          emotion={emotion}
          emotionData={emotionData}
          onPreviewEmotion={previewEmotion}
          moveHistory={moveHistory}
          capturedWhite={capturedWhite}
          capturedBlack={capturedBlack}
          materialDifference={materialDifference}
          soundEnabled={soundEnabled}
          onToggleSound={toggleSound}
          clockEnabled={clockEnabled}
          activeTimeControl={activeTimeControl}
          whiteTimeMs={whiteTimeMs}
          blackTimeMs={blackTimeMs}
          lastIncrementBonus={lastIncrementBonus}
          onClose={() => setIsFullscreen(false)}
        />
      )}

      {/* Modals */}
      <PromotionModal
        pendingPromotion={pendingPromotion}
        onSelectPiece={handlePromotionSelect}
        onCancel={handleCancelPromotion}
      />

      {showResultModal && (
        <GameStatusModal
          status={gameStatus}
          moveHistory={moveHistory}
          materialDifference={materialDifference}
          botName={displayBotName(activeBot.name)}
          activeBot={activeBot}
          eloResult={lastEloChange}
          playerRatings={playerRatings}
          onClose={() => setShowResultModal(false)}
          onReset={() => {
            resetGame();
            setShowResultModal(false);
            setVictoryReactionCountdown(0);
          }}
        />
      )}

      <RoadmapModal isOpen={isRoadmapOpen} onClose={() => setIsRoadmapOpen(false)} />

      {/* Character Builder Modal */}
      <CharacterBuilderModal
        isOpen={isCharacterBuilderOpen}
        onClose={() => setIsCharacterBuilderOpen(false)}
        onSaveCustomBot={handleSaveCustomBotFromBuilder}
        editingBot={editingBotForBuilder}
      />

      {/* Zero Character Style Showcase Modal */}
      <CharacterStyleShowcaseModal
        isOpen={isStyleShowcaseOpen}
        onClose={() => setIsStyleShowcaseOpen(false)}
        onSelectPoseForGame={(pose) => {
          previewEmotion(pose as any);
        }}
      />
    </div>
  );
}
