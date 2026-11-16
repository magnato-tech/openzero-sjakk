import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Chess } from 'chess.js';
import {
  Trophy,
  Play,
  Pause,
  FastForward,
  RotateCcw,
  Swords,
  Table2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  SkipBack,
  SkipForward,
  Eye,
  EyeOff,
  Zap,
  Award,
  Layers,
  TrendingUp,
  Sliders,
  Cpu,
  Users,
  Grid,
  ShieldCheck,
} from 'lucide-react';
import {
  State5x5,
  PieceType,
  INPUT_DIM,
  createInitial5x5State,
  formatMove5x5,
  encodeStateToTensor,
} from '../neuralLab/fiveByFiveEngine';
import { MlpValueNetwork, AdamOptimizer } from '../neuralLab/mlpNetwork';
import { SeededRandom } from '../neuralLab/prng';
import {
  LabTournamentBot,
  selectMoveForLabBot5x5,
  DEFAULT_TOURNAMENT_BOT_IDS,
  DEFAULT_16_TOURNAMENT_BOT_IDS,
  MAX_TOURNAMENT_BOTS,
  saveSelectedTournamentBotIds,
  saveTournamentBotsToIDB,
  computeRatingCalibration100To300,
  computeBotFormatKFactor,
  getNextVariantInfo,
  evaluateVariantRatingSlot,
  trainNetworkOnTournamentTrajectory,
  buildTournamentTrainedVariantBot,
  RatingCalibrationFormulaMode,
} from '../neuralLab/labTournamentBots';
import {
  TournamentBoardFormat,
  TOURNAMENT_BOARD_FORMATS,
  State6x6,
  createInitial6x6State,
  selectMoveWith5x5Transfer6x6,
  extractInt8Board8x8FromChess,
  selectMoveWith5x5Transfer8x8,
  buildBrainConfigFromGenMBot,
  findNextUpgradeGenMBot,
  verifyBrainCloneIdentity,
  BrainCloneVerificationReport,
} from '../neuralLab/multiBoardTransferEngine';
import { BotProfile, getBotDifficultyInfo } from '../types/bot';
import { BotAvatar } from './BotAvatar';
import { soundEffects } from '../audio/soundFx';
import { db } from '../firebase';
import { doc, setDoc } from 'firebase/firestore';

export const MAX_TOURNAMENT_MOVES = 50; // Stopper partiet etter 50 trekk og erklærer remis

export interface ExtendedTournamentParticipant extends LabTournamentBot {
  isUserBot?: boolean;
  userBotProfile?: BotProfile;
  attachedBrainMTag?: string | null;
}

interface TournamentViewProps {
  labBots: LabTournamentBot[];
  userBots?: BotProfile[];
  onUpdateUserBots?: (nextUserBots: BotProfile[]) => void;
  selectedBotIds: string[];
  onChangeSelectedBotIds: (nextIds: string[]) => void;
  onUpdateLabBots?: (nextBots: LabTournamentBot[]) => void;
  onOpenLabBotsManager: () => void;
  onTrainBotInLab?: (candidateBotId: string, frozenOpponentBotId?: string) => void;
}

export type TournamentFormat = 'single' | 'double' | 'quad';
export type PlaybackSpeed = 'slow' | 'normal' | 'fast' | 'instant';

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

export interface TournamentMatch5x5 {
  id: string;
  round: number; // 1-indexed
  boardNumber: number; // 1..8 (for 16 bots)
  whiteBotId: string;
  blackBotId: string;
  status: 'pending' | 'playing' | 'completed';
  result: '1-0' | '0-1' | '1/2-1/2' | null;
  reason: string | null;
  moves: TournamentMove5x5[];
  topCandidatesAtLastMove: { uci: string; score: number; isTerminal: boolean }[];
}

export interface LabBotStandingRow {
  bot: ExtendedTournamentParticipant;
  initialElo: number;
  tournamentElo: number;
  eloDelta: number;
  priorFormatGames: number;
  totalFormatGames: number;
  currentKFactor: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  sonnebornBerger: number;
  // Strength verification metrics against older generations (generationIndex < bot.generationIndex)
  vsOlderWins: number;
  vsOlderDraws: number;
  vsOlderLosses: number;
  vsOlderDecidedWinRate: number | null; // wins / (wins + losses) against older M-versions
  vsOlderClassicalScore: number | null; // (wins + 0.5*draws) / total against older M-versions
  // Direct comparison vs M0
  vsM0Points: number;
  vsM0Games: number;
}

const PIECE_UNICODE: Record<number, string> = {
  [PieceType.King]: '♔',
  [PieceType.Queen]: '♕',
  [PieceType.Rook]: '♖',
  [PieceType.Bishop]: '♗',
  [PieceType.Knight]: '♘',
  [PieceType.Pawn]: '♙',
  [-PieceType.King]: '♚',
  [-PieceType.Queen]: '♛',
  [-PieceType.Rook]: '♜',
  [-PieceType.Bishop]: '♝',
  [-PieceType.Knight]: '♞',
  [-PieceType.Pawn]: '♟',
};

const USER_BOT_COLOR_HEX: Record<string, string> = {
  sky: '#38bdf8',
  amber: '#fbbf24',
  emerald: '#34d399',
  purple: '#c084fc',
  rose: '#fb7185',
  indigo: '#818cf8',
};

function formatTerminationReason(reason: string): string {
  switch (reason) {
    case 'checkmate':
      return 'Sjakkmatt';
    case 'stalemate':
      return 'Patt (Remis)';
    case 'threefold_repetition':
      return '3× gjentakelse';
    case 'hundred_halfmove_rule':
    case 'fifty_move_rule':
      return '50-trekksregel';
    case 'max_ply_200':
    case 'max_length':
      return 'Stoppet etter 50 trekk (Remis)';
    default:
      return reason || 'Remis';
  }
}

/**
 * Generates an official Berger round-robin schedule for 2..32 bots.
 */
function generateBergerSchedule5x5(
  participantIds: string[],
  format: TournamentFormat
): TournamentMatch5x5[] {
  const ids = participantIds.slice(0, MAX_TOURNAMENT_BOTS);
  if (ids.length < 2) return [];

  const matches: TournamentMatch5x5[] = [];
  const paddedIds = [...ids];
  if (paddedIds.length % 2 === 1) {
    paddedIds.push('__BYE__');
  }

  const m = paddedIds.length;
  const numBaseRounds = m - 1;
  const half = m / 2;

  const rotating = Array.from({ length: m - 1 }, (_, i) => i);
  const fixed = m - 1;

  const baseRounds: { whiteId: string; blackId: string }[][] = [];

  for (let roundIdx = 0; roundIdx < numBaseRounds; roundIdx++) {
    const roundPairs: { whiteId: string; blackId: string }[] = [];

    const firstA = paddedIds[rotating[0]];
    const firstB = paddedIds[fixed];
    if (firstA !== '__BYE__' && firstB !== '__BYE__') {
      if (roundIdx % 2 === 0) {
        roundPairs.push({ whiteId: firstA, blackId: firstB });
      } else {
        roundPairs.push({ whiteId: firstB, blackId: firstA });
      }
    }

    for (let i = 1; i < half; i++) {
      const a = paddedIds[rotating[i]];
      const b = paddedIds[rotating[m - 1 - i]];
      if (a === '__BYE__' || b === '__BYE__') continue;
      if ((roundIdx + i) % 2 === 0) {
        roundPairs.push({ whiteId: a, blackId: b });
      } else {
        roundPairs.push({ whiteId: b, blackId: a });
      }
    }

    baseRounds.push(roundPairs);
    const last = rotating.pop()!;
    rotating.unshift(last);
  }

  const cycles = format === 'single' ? 1 : format === 'double' ? 2 : 4;

  for (let cycle = 0; cycle < cycles; cycle++) {
    const flipColors = cycle % 2 === 1;
    baseRounds.forEach((pairs, rIdx) => {
      const roundNumber = cycle * numBaseRounds + rIdx + 1;
      pairs.forEach((pair, bIdx) => {
        const wId = flipColors ? pair.blackId : pair.whiteId;
        const bId = flipColors ? pair.whiteId : pair.blackId;
        matches.push({
          id: `R${roundNumber}-B${bIdx + 1}`,
          round: roundNumber,
          boardNumber: bIdx + 1,
          whiteBotId: wId,
          blackBotId: bId,
          status: 'pending',
          result: null,
          reason: null,
          moves: [],
          topCandidatesAtLastMove: [],
        });
      });
    });
  }

  return matches;
}

export const TournamentView: React.FC<TournamentViewProps> = ({
  labBots,
  userBots = [],
  onUpdateUserBots,
  selectedBotIds,
  onChangeSelectedBotIds,
  onUpdateLabBots,
  onOpenLabBotsManager,
  onTrainBotInLab,
}) => {
  // Board format state: 5x5 (Gardner), 6x6 (Transfer test), or 8x8 (Standard Chess)
  const [boardFormat, setBoardFormat] = useState<TournamentBoardFormat>('5x5');

  // Toggle for showing/hiding the dedicated «Mine botter & GenM-hjerneoverføring» configuration panel in Tournament tab
  const [showUserBotsConfigPanel, setShowUserBotsConfigPanel] = useState<boolean>(true);
  const [selectedSourceGenMByUserBotId, setSelectedSourceGenMByUserBotId] = useState<
    Record<string, string>
  >({});
  const [brainVerificationReport, setBrainVerificationReport] =
    useState<BrainCloneVerificationReport | null>(null);
  const [brainTransferStatusMsg, setBrainTransferStatusMsg] = useState<string | null>(null);

  // Convert userBots («Mine botter») into ExtendedTournamentParticipant objects so they can participate alongside GenM bots
  const fallbackM0Bot = useMemo(
    () =>
      [...labBots].sort((a, b) => a.generationIndex - b.generationIndex)[0] || labBots[0],
    [labBots]
  );

  const userBotParticipants = useMemo<ExtendedTournamentParticipant[]>(() => {
    if (!fallbackM0Bot) return [];
    return userBots.map((ub) => {
      const brain = ub.attachedBrain;
      const diffInfo = getBotDifficultyInfo(ub);
      // Tildelt rating: når en GenM-hjerne er koblet til, oppdateres ub.eloRating automatisk til GenM-hjernens rating
      const assignedElo = brain
        ? Math.round(ub.eloRating ?? brain.sourceCalibratedElo)
        : Math.round(ub.eloRating ?? diffInfo.eloRating);

      return {
        id: ub.id,
        mTag: ub.name,
        generationIndex: brain ? brain.sourceGenerationIndex : 0,
        name: ub.name,
        modelVersionId: brain ? brain.modelVersionId : `userbot_${ub.version}`,
        source: 'lab_trained_milestone',
        trainingGames: brain ? brain.trainingGames : ub.selfPlayedGames ?? 0,
        decidedGames: brain ? brain.trainingGames : 0,
        optimizerSteps: brain ? brain.optimizerSteps : 0,
        trainingMs: 0,
        qualifyingWinRate: null,
        defeatedRefId: brain ? brain.sourceMTag : null,
        holdOutProbeScore: brain ? brain.holdOutProbeScore : fallbackM0Bot.holdOutProbeScore,
        weightNormL2: brain ? brain.weightNormL2 : fallbackM0Bot.weightNormL2,
        weightsChecksum: brain ? brain.weightsChecksum : fallbackM0Bot.weightsChecksum,
        initialLabElo: assignedElo,
        tournamentGamesPlayed: ub.tournamentGamesPlayed ?? 0,
        colorHex: USER_BOT_COLOR_HEX[ub.avatarColor] || '#fbbf24',
        createdAtIso: ub.createdAt || fallbackM0Bot.createdAtIso,
        weights:
          brain && brain.weights?.params?.length > 0
            ? brain.weights
            : fallbackM0Bot.weights,
        isUserBot: true,
        userBotProfile: ub,
        attachedBrainMTag: brain ? brain.sourceMTag : null,
      };
    });
  }, [userBots, fallbackM0Bot]);

  const allAvailableBots = useMemo<ExtendedTournamentParticipant[]>(() => {
    return [...labBots, ...userBotParticipants];
  }, [labBots, userBotParticipants]);

  // Support 2 to 32 participant bots (GenM bots + selected Mine botter bots)
  const participantBots = useMemo<ExtendedTournamentParticipant[]>(() => {
    const valid: ExtendedTournamentParticipant[] = [];
    const used = new Set<string>();

    for (const id of selectedBotIds) {
      const found = allAvailableBots.find((b) => b.id === id);
      if (found && !used.has(found.id)) {
        valid.push(found);
        used.add(found.id);
      }
    }
    if (valid.length < 2) {
      for (const b of labBots) {
        if (valid.length >= MAX_TOURNAMENT_BOTS) break;
        if (!used.has(b.id)) {
          valid.push(b);
          used.add(b.id);
        }
      }
    }
    return valid.slice(0, MAX_TOURNAMENT_BOTS).sort((a, b) => {
      // Sort user bots at top or by generationIndex
      if (Boolean(a.isUserBot) !== Boolean(b.isUserBot)) {
        return a.isUserBot ? -1 : 1;
      }
      return a.generationIndex - b.generationIndex;
    });
  }, [allAvailableBots, labBots, selectedBotIds]);

  // Default to 'double' (everyone meets everyone twice: once as Black and once as White)
  const [format, setFormat] = useState<TournamentFormat>('double');
  const [tieBreakNoise, setTieBreakNoise] = useState<number>(0.015);

  // Headless mode by default (no visual board rendered so 8 parallel games per round run fast)
  const [showVisualBoard, setShowVisualBoard] = useState<boolean>(false);

  const [matches, setMatches] = useState<TournamentMatch5x5[]>(() =>
    generateBergerSchedule5x5(
      participantBots.map((b) => b.id),
      'double'
    )
  );

  const [activeMatchId, setActiveMatchId] = useState<string>('R1-B1');
  const [selectedRoundTab, setSelectedRoundTab] = useState<number>(1);
  const [rightPanelTab, setRightPanelTab] = useState<
    'standings' | 'verification' | 'crosstable' | 'rounds' | 'roster'
  >('standings');
  const [editingSlotIndex, setEditingSlotIndex] = useState<number | null>(null);

  // Rating calibration state — default to 'direct_centered_200' (Direkte Turn-Elo fra utgangsrating på profilen)
  const [calibrationMode, setCalibrationMode] =
    useState<RatingCalibrationFormulaMode>('direct_centered_200');
  const [showFullCalibrationTable, setShowFullCalibrationTable] = useState<boolean>(false);
  const [calibrationSavedMsg, setCalibrationSavedMsg] = useState<string | null>(null);

  // Tournament Training & Variant Creation state (e.g. M21 -> M21.1, M21.2)
  const [trainingEnabledBotIds, setTrainingEnabledBotIds] = useState<string[]>([]);
  const [onlySaveEvenUniqueRatings, setOnlySaveEvenUniqueRatings] = useState<boolean>(true);
  const [trainingUpdateTick, setTrainingUpdateTick] = useState<number>(0);

  // Standings table sort mode (supports sorting by Turn-Elo, Points, Profile rating, or Generation)
  const [standingsSortMode, setStandingsSortMode] = useState<
    'points_desc' | 'turn_elo_desc' | 'turn_elo_asc' | 'initial_elo_desc' | 'gen_desc' | 'gen_asc'
  >('turn_elo_desc');

  // Multi-tournament series state (for statistical convergence with training disabled)
  const [seriesCountToRun, setSeriesCountToRun] = useState<number>(3);
  const [seriesProgress, setSeriesProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  // Live playback state (default 'fast' for multi-board round execution)
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>('fast');
  const [viewingMoveIndex, setViewingMoveIndex] = useState<number | null>(null);

  const liveStateRef = useRef<State5x5 | null>(null);
  const liveState6x6Ref = useRef<State6x6 | null>(null);
  const liveChess8x8Ref = useRef<Chess | null>(null);
  const liveMatchIdRef = useRef<string | null>(null);
  const rngRef = useRef<SeededRandom>(new SeededRandom(1337));
  const tempInputRef = useRef<Float32Array>(new Float32Array(INPUT_DIM));
  const seriesSeedOffsetRef = useRef<number>(0);

  // Live cloned networks & Adam optimizers for bots that have tournament training enabled
  const trainingSessionsRef = useRef<
    Map<
      string,
      {
        botId: string;
        net: MlpValueNetwork;
        optimizer: AdamOptimizer;
        addedSteps: number;
        trainedGames: number;
        trainedDecidedGames: number;
        winsInTrainedGames: number;
      }
    >
  >(new Map());

  // Cache instantiated MlpValueNetwork for every GenM bot AND every «Mine botter» participant
  const netById = useMemo(() => {
    const map = new Map<string, MlpValueNetwork>();
    for (const bot of allAvailableBots) {
      const net = new MlpValueNetwork();
      net.restoreWeights(bot.weights);
      map.set(bot.id, net);
    }
    return map;
  }, [allAvailableBots]);

  const botById = useMemo(() => {
    const map = new Map<string, ExtendedTournamentParticipant>();
    for (const b of allAvailableBots) map.set(b.id, b);
    return map;
  }, [allAvailableBots]);

  // Sorted GenM bots by rating descending for the brain transfer dropdowns
  const genMBotsSortedByRating = useMemo(
    () =>
      [...labBots].sort((a, b) => {
        if (b.initialLabElo !== a.initialLabElo) return b.initialLabElo - a.initialLabElo;
        return b.generationIndex - a.generationIndex;
      }),
    [labBots]
  );

  // Handler: Transfer brain (weights, chess profile, attributes) from a chosen GenM bot to a bot in «Mine botter»
  // Automatically updates the user bot's assigned rating (eloRating) to the GenM brain's rating!
  const handleTransferGenMBrainToUserBot = useCallback(
    (userBotId: string, sourceGenMBotId: string) => {
      const sourceBot = labBots.find((b) => b.id === sourceGenMBotId);
      const targetUserBot = userBots.find((ub) => ub.id === userBotId);
      if (!sourceBot || !targetUserBot || !onUpdateUserBots) return;

      const brainConfig = buildBrainConfigFromGenMBot(sourceBot);
      const newAssignedRating = Math.round(sourceBot.initialLabElo);

      const nextUserBots = userBots.map((ub) => {
        if (ub.id !== userBotId) return ub;
        return {
          ...ub,
          attachedBrain: brainConfig,
          eloRating: newAssignedRating, // Oppdater Tildelt rating automatisk til GenM-hjernens rating ved bytte
          status: `GenM-hjerne: ${sourceBot.mTag} (${sourceBot.optimizerSteps} Adam-steg)`,
          learningStatus: `Ferdigtrent hjerne lastet fra ${sourceBot.mTag} (Checksum #${sourceBot.weightsChecksum})`,
        };
      });

      onUpdateUserBots(nextUserBots);
      soundEffects.playCapture();
      setBrainTransferStatusMsg(
        `Overførte hjernen fra ${sourceBot.mTag} (${sourceBot.optimizerSteps} Adam-steg · Checksum #${sourceBot.weightsChecksum}) til «${targetUserBot.name}». Tildelt rating ble automatisk oppdatert til ${newAssignedRating}!`
      );
    },
    [labBots, userBots, onUpdateUserBots]
  );

  // Handler: Simulate a +2 rating upgrade (e.g. after completing a school lesson) by finding the GenM bot closest to +2 rating above current
  const handleUpgradeUserBotPlusTwoRating = useCallback(
    (userBot: BotProfile) => {
      const currentElo =
        userBot.attachedBrain?.sourceCalibratedElo ??
        userBot.eloRating ??
        labBots[0]?.initialLabElo ??
        100;
      const nextGenMBot = findNextUpgradeGenMBot(currentElo, labBots, 2);
      if (!nextGenMBot) return;

      setSelectedSourceGenMByUserBotId((prev) => ({
        ...prev,
        [userBot.id]: nextGenMBot.id,
      }));
      handleTransferGenMBrainToUserBot(userBot.id, nextGenMBot.id);
    },
    [labBots, handleTransferGenMBrainToUserBot]
  );

  // Handler: Run deterministic 5-position Brain Clone Verification Test on active boardFormat (5x5, 6x6, or 8x8)
  const handleRunBrainVerification = useCallback(
    (userBot: BotProfile) => {
      const sourceId =
        userBot.attachedBrain?.sourceBotId ||
        selectedSourceGenMByUserBotId[userBot.id] ||
        genMBotsSortedByRating[0]?.id;
      const sourceBot = labBots.find((b) => b.id === sourceId) || labBots[0];
      if (!sourceBot) return;

      const report = verifyBrainCloneIdentity(userBot, sourceBot, boardFormat);
      setBrainVerificationReport(report);
      soundEffects.playMove();
    },
    [labBots, selectedSourceGenMByUserBotId, genMBotsSortedByRating, boardFormat]
  );

  // Re-generate schedule if participantBots IDs or boardFormat change
  const participantSignature = `${boardFormat}::` + participantBots
    .map((b) => `${b.id}:${b.weightsChecksum}:${b.initialLabElo}`)
    .join('|');
  const prevSigRef = useRef<string>(participantSignature);

  useEffect(() => {
    if (prevSigRef.current !== participantSignature && participantBots.length >= 2) {
      prevSigRef.current = participantSignature;
      setIsAutoPlaying(false);
      liveStateRef.current = null;
      liveState6x6Ref.current = null;
      liveChess8x8Ref.current = null;
      liveMatchIdRef.current = null;
      setViewingMoveIndex(null);
      const fresh = generateBergerSchedule5x5(
        participantBots.map((b) => b.id),
        format
      );
      setMatches(fresh);
      setActiveMatchId(fresh[0]?.id || 'R1-B1');
      setSelectedRoundTab(1);
    }
  }, [participantSignature, participantBots, format]);

  const getOrCreateTrainingSession = useCallback(
    (botId: string) => {
      let sess = trainingSessionsRef.current.get(botId);
      if (!sess) {
        const baseNet = netById.get(botId);
        if (!baseNet) return null;
        sess = {
          botId,
          net: baseNet.clone(),
          optimizer: new AdamOptimizer(0.00025),
          addedSteps: 0,
          trainedGames: 0,
          trainedDecidedGames: 0,
          winsInTrainedGames: 0,
        };
        trainingSessionsRef.current.set(botId, sess);
      }
      return sess;
    },
    [netById]
  );

  const handleResetTournament = useCallback(
    (newIds?: string[], newFormat?: TournamentFormat) => {
      setIsAutoPlaying(false);
      liveStateRef.current = null;
      liveState6x6Ref.current = null;
      liveChess8x8Ref.current = null;
      liveMatchIdRef.current = null;
      setViewingMoveIndex(null);
      trainingSessionsRef.current.clear();
      setTrainingUpdateTick((t) => t + 1);

      const idsToUse = newIds || participantBots.map((b) => b.id);
      const fmtToUse = newFormat || format;
      const fresh = generateBergerSchedule5x5(idsToUse, fmtToUse);
      setMatches(fresh);
      setActiveMatchId(fresh[0]?.id || 'R1-B1');
      setSelectedRoundTab(1);
    },
    [participantBots, format]
  );

  // Toggle whether a single bot uses the tournament for training (to create e.g. M21.1)
  const handleToggleBotTraining = useCallback(
    (botId: string) => {
      setTrainingEnabledBotIds((prev) => {
        if (prev.includes(botId)) {
          return prev.filter((id) => id !== botId);
        }
        getOrCreateTrainingSession(botId);
        return [...prev, botId];
      });
    },
    [getOrCreateTrainingSession]
  );

  const handleSetAllBotsTraining = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        setTrainingEnabledBotIds([]);
      } else {
        const allIds = participantBots.filter((b) => !b.isUserBot).map((b) => b.id);
        for (const id of allIds) {
          getOrCreateTrainingSession(id);
        }
        setTrainingEnabledBotIds(allIds);
      }
    },
    [participantBots, getOrCreateTrainingSession]
  );

  // Simulate one full match between two participants on the active board format ('5x5', '6x6', or '8x8')
  // Stops after MAX_TOURNAMENT_MOVES (50 moves) and declares a draw ('1/2-1/2')
  const simulateCompleteMatchSync = useCallback(
    (
      match: TournamentMatch5x5,
      matchIndexSeed: number,
      allowTraining: boolean = true
    ): TournamentMatch5x5 => {
      const whiteTrains =
        allowTraining &&
        boardFormat === '5x5' &&
        trainingEnabledBotIds.includes(match.whiteBotId);
      const blackTrains =
        allowTraining &&
        boardFormat === '5x5' &&
        trainingEnabledBotIds.includes(match.blackBotId);

      const whiteSession = whiteTrains ? getOrCreateTrainingSession(match.whiteBotId) : null;
      const blackSession = blackTrains ? getOrCreateTrainingSession(match.blackBotId) : null;

      const whiteNet = whiteSession?.net || netById.get(match.whiteBotId);
      const blackNet = blackSession?.net || netById.get(match.blackBotId);
      if (!whiteNet || !blackNet) return match;

      const gameRng = new SeededRandom(
        10000 + seriesSeedOffsetRef.current + matchIndexSeed * 97 + match.round * 13
      );
      const recordedMoves: TournamentMove5x5[] = [];
      let lastCandidates: { uci: string; score: number; isTerminal: boolean }[] = [];

      // FORMAT B: 6×6 OVERFØRINGSBRETT
      if (boardFormat === '6x6') {
        let state6 = createInitial6x6State();
        while (!state6.isTerminal && recordedMoves.length < MAX_TOURNAMENT_MOVES) {
          const moverTurn = state6.turn;
          const activeNet = moverTurn === 1 ? whiteNet : blackNet;
          const sel = selectMoveWith5x5Transfer6x6(
            state6,
            activeNet,
            gameRng,
            tempInputRef.current,
            tieBreakNoise
          );
          state6 = sel.nextState;
          lastCandidates = sel.allEvaluations.slice(0, 5);
          recordedMoves.push({
            uci: sel.move.uci,
            from: sel.move.from,
            to: sel.move.to,
            moverTurn,
            valueScore: sel.score,
            boardSnapshot: Array.from(state6.board),
            plyCount: state6.plyCount,
            halfmoveClock: state6.halfmoveClock,
          });
        }

        const stoppedBy50 = !state6.isTerminal && recordedMoves.length >= MAX_TOURNAMENT_MOVES;
        const result: '1-0' | '0-1' | '1/2-1/2' = stoppedBy50
          ? '1/2-1/2'
          : state6.terminalWinner === 1
          ? '1-0'
          : state6.terminalWinner === -1
          ? '0-1'
          : '1/2-1/2';
        const reason = stoppedBy50
          ? '50 trekk nådd (Remis)'
          : formatTerminationReason(state6.terminationReason);

        return {
          ...match,
          status: 'completed',
          result,
          reason,
          moves: recordedMoves,
          topCandidatesAtLastMove: lastCandidates,
        };
      }

      // FORMAT C: 8×8 ORDINÆR SJAKK
      if (boardFormat === '8x8') {
        const chess = new Chess();
        let isTerm = false;
        let termWinner: 1 | -1 | 0 | null = null;
        let termReason: string | null = null;

        while (!isTerm && recordedMoves.length < MAX_TOURNAMENT_MOVES) {
          const moverTurn: 1 | -1 = chess.turn() === 'w' ? 1 : -1;
          const activeNet = moverTurn === 1 ? whiteNet : blackNet;
          const sel = selectMoveWith5x5Transfer8x8(
            chess,
            activeNet,
            gameRng,
            tempInputRef.current,
            tieBreakNoise
          );
          lastCandidates = sel.allEvaluations.slice(0, 5);
          recordedMoves.push({
            uci: sel.uci,
            from: sel.fromSq,
            to: sel.toSq,
            moverTurn,
            valueScore: sel.score,
            boardSnapshot: sel.boardSnapshot,
            plyCount: recordedMoves.length + 1,
            halfmoveClock: 0,
          });
          isTerm = sel.isTerminal;
          termWinner = sel.terminalWinner;
          termReason = sel.terminationReason;
        }

        const stoppedBy50 = !isTerm && recordedMoves.length >= MAX_TOURNAMENT_MOVES;
        const result: '1-0' | '0-1' | '1/2-1/2' = stoppedBy50
          ? '1/2-1/2'
          : termWinner === 1
          ? '1-0'
          : termWinner === -1
          ? '0-1'
          : '1/2-1/2';
        const reason = stoppedBy50
          ? '50 trekk nådd (Remis)'
          : termReason || 'Remis';

        return {
          ...match,
          status: 'completed',
          result,
          reason,
          moves: recordedMoves,
          topCandidatesAtLastMove: lastCandidates,
        };
      }

      // FORMAT A: 5×5 MINISJAKK (DIREKTE 335-INPUT NEVRALT NETTVERK)
      let state = createInitial5x5State();

      const recordTrajectory = Boolean(whiteSession || blackSession);
      const encodedTrajectory: Float32Array[] = [];
      const trajectoryTurns: (1 | -1)[] = [];

      while (!state.isTerminal && recordedMoves.length < MAX_TOURNAMENT_MOVES) {
        if (recordTrajectory) {
          const encoded = new Float32Array(INPUT_DIM);
          encodeStateToTensor(state, encoded);
          encodedTrajectory.push(encoded);
          trajectoryTurns.push(state.turn);
        }

        const moverTurn = state.turn;
        const activeNet = moverTurn === 1 ? whiteNet : blackNet;
        const sel = selectMoveForLabBot5x5(
          state,
          activeNet,
          gameRng,
          tempInputRef.current,
          tieBreakNoise
        );

        state = sel.nextState;
        lastCandidates = sel.allEvaluations.slice(0, 5);
        recordedMoves.push({
          uci: formatMove5x5(sel.move),
          from: sel.move.from,
          to: sel.move.to,
          moverTurn,
          valueScore: sel.score,
          boardSnapshot: Array.from(state.board),
          plyCount: state.gamePly,
          halfmoveClock: state.halfmoveClock,
        });
      }

      const stoppedBy50MoveCap =
        !state.isTerminal && recordedMoves.length >= MAX_TOURNAMENT_MOVES;

      const result: '1-0' | '0-1' | '1/2-1/2' = stoppedBy50MoveCap
        ? '1/2-1/2'
        : state.terminalWinner === 1
        ? '1-0'
        : state.terminalWinner === -1
        ? '0-1'
        : '1/2-1/2';

      const reason = stoppedBy50MoveCap
        ? `50 trekk nådd (Remis)`
        : formatTerminationReason(state.terminationReason);

      const isDecided = result === '1-0' || result === '0-1';

      if (whiteSession && encodedTrajectory.length > 0) {
        const steps = trainNetworkOnTournamentTrajectory(
          whiteSession.net,
          whiteSession.optimizer,
          encodedTrajectory,
          trajectoryTurns,
          result
        );
        whiteSession.addedSteps += steps;
        whiteSession.trainedGames += 1;
        if (isDecided) whiteSession.trainedDecidedGames += 1;
        if (result === '1-0') whiteSession.winsInTrainedGames += 1;
      }

      if (blackSession && encodedTrajectory.length > 0) {
        const steps = trainNetworkOnTournamentTrajectory(
          blackSession.net,
          blackSession.optimizer,
          encodedTrajectory,
          trajectoryTurns,
          result
        );
        blackSession.addedSteps += steps;
        blackSession.trainedGames += 1;
        if (isDecided) blackSession.trainedDecidedGames += 1;
        if (result === '0-1') blackSession.winsInTrainedGames += 1;
      }

      return {
        ...match,
        status: 'completed',
        result,
        reason,
        moves: recordedMoves,
        topCandidatesAtLastMove: lastCandidates,
      };
    },
    [
      boardFormat,
      netById,
      tieBreakNoise,
      trainingEnabledBotIds,
      getOrCreateTrainingSession,
    ]
  );

  // Compute standings, Sonneborn-Berger, Tournament ELO, and Strength Verification metrics
  const { standings, crossTableMap, completedCount, totalCount } = useMemo(() => {
    const rowsMap = new Map<string, LabBotStandingRow>();

    for (const bot of participantBots) {
      const profileRating = Math.max(10, Math.round(bot.initialLabElo || 100));
      const priorFormatGames = Math.max(0, bot.tournamentGamesPlayed ?? 0);
      rowsMap.set(bot.id, {
        bot,
        initialElo: profileRating,
        tournamentElo: profileRating, // Starter alltid på bottens utgangsrating fra profilen
        eloDelta: 0,
        priorFormatGames,
        totalFormatGames: priorFormatGames,
        currentKFactor: computeBotFormatKFactor(priorFormatGames),
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        sonnebornBerger: 0,
        vsOlderWins: 0,
        vsOlderDraws: 0,
        vsOlderLosses: 0,
        vsOlderDecidedWinRate: null,
        vsOlderClassicalScore: null,
        vsM0Points: 0,
        vsM0Games: 0,
      });
    }

    const h2hMap = new Map<string, TournamentMatch5x5[]>();
    let doneCount = 0;

    const m0Bot = participantBots[0]; // Lowest generationIndex (M0)

    for (const m of matches) {
      const pairKey = `${m.whiteBotId}__${m.blackBotId}`;
      const existing = h2hMap.get(pairKey) || [];
      existing.push(m);
      h2hMap.set(pairKey, existing);

      if (m.status === 'completed' && m.result) {
        doneCount++;
        const wRow = rowsMap.get(m.whiteBotId);
        const bRow = rowsMap.get(m.blackBotId);
        if (!wRow || !bRow) continue;

        wRow.played += 1;
        bRow.played += 1;

        if (m.result === '1-0') {
          wRow.wins += 1;
          wRow.points += 1;
          bRow.losses += 1;
        } else if (m.result === '0-1') {
          bRow.wins += 1;
          bRow.points += 1;
          wRow.losses += 1;
        } else {
          wRow.draws += 1;
          bRow.draws += 1;
          wRow.points += 0.5;
          bRow.points += 0.5;
        }

        // Track performance against older generations (generationIndex strictly lower)
        if (wRow.bot.generationIndex > bRow.bot.generationIndex) {
          if (m.result === '1-0') wRow.vsOlderWins++;
          else if (m.result === '0-1') wRow.vsOlderLosses++;
          else wRow.vsOlderDraws++;
        } else if (bRow.bot.generationIndex > wRow.bot.generationIndex) {
          if (m.result === '0-1') bRow.vsOlderWins++;
          else if (m.result === '1-0') bRow.vsOlderLosses++;
          else bRow.vsOlderDraws++;
        }

        // Track performance specifically against M0
        if (m0Bot) {
          if (bRow.bot.id === m0Bot.id && wRow.bot.id !== m0Bot.id) {
            wRow.vsM0Games++;
            wRow.vsM0Points += m.result === '1-0' ? 1 : m.result === '1/2-1/2' ? 0.5 : 0;
          } else if (wRow.bot.id === m0Bot.id && bRow.bot.id !== m0Bot.id) {
            bRow.vsM0Games++;
            bRow.vsM0Points += m.result === '0-1' ? 1 : m.result === '1/2-1/2' ? 0.5 : 0;
          }
        }

        // Elo-formel som bruker bottens utgangsrating og tar hensyn til antall kamper botten har spilt tidligere i dette formatet
        const kWhite = computeBotFormatKFactor(wRow.priorFormatGames + wRow.played - 1);
        const kBlack = computeBotFormatKFactor(bRow.priorFormatGames + bRow.played - 1);
        const expectedWhite =
          1 / (1 + Math.pow(10, (bRow.tournamentElo - wRow.tournamentElo) / 400));
        const expectedBlack = 1 - expectedWhite;
        const actualWhite = m.result === '1-0' ? 1 : m.result === '0-1' ? 0 : 0.5;
        const actualBlack = 1 - actualWhite;

        wRow.tournamentElo = Math.max(
          10,
          Math.min(3000, wRow.tournamentElo + kWhite * (actualWhite - expectedWhite))
        );
        bRow.tournamentElo = Math.max(
          10,
          Math.min(3000, bRow.tournamentElo + kBlack * (actualBlack - expectedBlack))
        );
      }
    }

    // Finalize rounded tournamentElo, eloDelta, totalFormatGames, and currentKFactor
    for (const row of rowsMap.values()) {
      row.tournamentElo = Math.max(10, Math.round(row.tournamentElo));
      row.eloDelta = row.tournamentElo - row.initialElo;
      row.totalFormatGames = row.priorFormatGames + row.played;
      row.currentKFactor = computeBotFormatKFactor(row.totalFormatGames);
    }

    // Sonneborn-Berger calculation
    for (const m of matches) {
      if (m.status !== 'completed' || !m.result) continue;
      const wRow = rowsMap.get(m.whiteBotId);
      const bRow = rowsMap.get(m.blackBotId);
      if (!wRow || !bRow) continue;

      if (m.result === '1-0') {
        wRow.sonnebornBerger += bRow.points;
      } else if (m.result === '0-1') {
        bRow.sonnebornBerger += wRow.points;
      } else {
        wRow.sonnebornBerger += 0.5 * bRow.points;
        bRow.sonnebornBerger += 0.5 * wRow.points;
      }
    }

    // Finalize vsOlder rates
    for (const row of rowsMap.values()) {
      const olderDecided = row.vsOlderWins + row.vsOlderLosses;
      const olderTotal = olderDecided + row.vsOlderDraws;
      row.vsOlderDecidedWinRate =
        olderDecided > 0 ? row.vsOlderWins / olderDecided : null;
      row.vsOlderClassicalScore =
        olderTotal > 0 ? (row.vsOlderWins + 0.5 * row.vsOlderDraws) / olderTotal : null;
    }

    const sortedStandings = Array.from(rowsMap.values()).sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.sonnebornBerger !== a.sonnebornBerger) return b.sonnebornBerger - a.sonnebornBerger;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.bot.generationIndex - a.bot.generationIndex;
    });

    return {
      standings: sortedStandings,
      crossTableMap: h2hMap,
      completedCount: doneCount,
      totalCount: matches.length,
    };
  }, [matches, participantBots]);

  // Sorted standings according to user's selected column sort (default: Turn-Elo descending)
  const displayedStandings = useMemo(() => {
    const copy = [...standings];
    copy.sort((a, b) => {
      if (standingsSortMode === 'turn_elo_desc') {
        if (b.tournamentElo !== a.tournamentElo) return b.tournamentElo - a.tournamentElo;
        if (b.points !== a.points) return b.points - a.points;
        return b.bot.generationIndex - a.bot.generationIndex;
      }
      if (standingsSortMode === 'turn_elo_asc') {
        if (a.tournamentElo !== b.tournamentElo) return a.tournamentElo - b.tournamentElo;
        if (a.points !== b.points) return a.points - b.points;
        return a.bot.generationIndex - b.bot.generationIndex;
      }
      if (standingsSortMode === 'initial_elo_desc') {
        if (b.initialElo !== a.initialElo) return b.initialElo - a.initialElo;
        if (b.tournamentElo !== a.tournamentElo) return b.tournamentElo - a.tournamentElo;
        return b.bot.generationIndex - a.bot.generationIndex;
      }
      if (standingsSortMode === 'gen_desc') {
        return b.bot.generationIndex - a.bot.generationIndex;
      }
      if (standingsSortMode === 'gen_asc') {
        return a.bot.generationIndex - b.bot.generationIndex;
      }
      // 'points_desc'
      if (b.points !== a.points) return b.points - a.points;
      if (b.sonnebornBerger !== a.sonnebornBerger) return b.sonnebornBerger - a.sonnebornBerger;
      if (b.tournamentElo !== a.tournamentElo) return b.tournamentElo - a.tournamentElo;
      return b.bot.generationIndex - a.bot.generationIndex;
    });
    return copy;
  }, [standings, standingsSortMode]);

  // Identify the bot with the highest tournament rating (Turn-Elo) in the current tournament
  const highestRatedStandingRow = useMemo(() => {
    if (standings.length === 0) return null;
    return [...standings].sort((a, b) => {
      if (b.tournamentElo !== a.tournamentElo) return b.tournamentElo - a.tournamentElo;
      if (b.points !== a.points) return b.points - a.points;
      return b.bot.generationIndex - a.bot.generationIndex;
    })[0];
  }, [standings]);

  // Compute live 100-300 rating calibration preview and updated M0..M22 bot objects
  const ratingCalibration = useMemo(() => {
    const perfInput = standings.map((s) => ({
      botId: s.bot.id,
      generationIndex: s.bot.generationIndex,
      mTag: s.bot.mTag,
      tournamentElo: s.tournamentElo,
      points: s.points,
      played: s.played,
    }));
    return computeRatingCalibration100To300(labBots, perfInput, calibrationMode);
  }, [labBots, standings, calibrationMode]);

  const calibrationPreviewByBotId = useMemo(() => {
    const map = new Map<string, (typeof ratingCalibration.previewRows)[number]>();
    for (const r of ratingCalibration.previewRows) {
      map.set(r.botId, r);
    }
    return map;
  }, [ratingCalibration]);

  // Live eligibility check for each participating bot's new tournamentElo:
  // Must be an even number (divisible by 2) AND not already exist in the stored bots list (labBots)
  const ratingSaveEligibilityByBotId = useMemo(() => {
    const map = new Map<
      string,
      {
        newRating: number;
        isEven: boolean;
        occupiedByBot: LabTournamentBot | null;
        eligible: boolean;
        reason: string;
      }
    >();

    // Track ratings occupied by non-participating bots + already-kept ratings
    // Note: Check against the full stored bot archive (excluding the bot itself if it hasn't changed, or including all stored bots so no two bots share a rating and no redundant save occurs)
    const reservedRatings = new Map<number, LabTournamentBot>();
    for (const b of labBots) {
      reservedRatings.set(Math.round(b.initialLabElo), b);
    }

    for (const row of standings) {
      const candidateRating = Math.round(row.tournamentElo);
      const isEven = candidateRating % 2 === 0;
      const existingHolder = reservedRatings.get(candidateRating) || null;

      if (row.played === 0) {
        map.set(row.bot.id, {
          newRating: candidateRating,
          isEven,
          occupiedByBot: existingHolder,
          eligible: false,
          reason: 'Ingen kamper spilt ennå',
        });
        continue;
      }

      if (onlySaveEvenUniqueRatings && !isEven) {
        map.set(row.bot.id, {
          newRating: candidateRating,
          isEven: false,
          occupiedByBot: existingHolder,
          eligible: false,
          reason: `Oddetall (${candidateRating}) — kun partall (delelig med 2) godkjennes`,
        });
        continue;
      }

      if (onlySaveEvenUniqueRatings && existingHolder) {
        map.set(row.bot.id, {
          newRating: candidateRating,
          isEven,
          occupiedByBot: existingHolder,
          eligible: false,
          reason:
            existingHolder.id === row.bot.id
              ? `Uendret rating (${candidateRating} finnes allerede på ${existingHolder.mTag})`
              : `Opptatt i arkivet av ${existingHolder.mTag} (${candidateRating})`,
        });
        continue;
      }

      // Reserve this new even rating so another bot in the same tournament batch cannot claim the exact same rating
      reservedRatings.set(candidateRating, {
        ...row.bot,
        initialLabElo: candidateRating,
      });

      map.set(row.bot.id, {
        newRating: candidateRating,
        isEven,
        occupiedByBot: null,
        eligible: true,
        reason: `Godkjent: Ledig partall (${candidateRating}) ✓`,
      });
    }

    return map;
  }, [standings, labBots, onlySaveEvenUniqueRatings]);

  // Primary post-tournament rating update:
  // Enforces the filter that ONLY approves saving bots whose new rating is an even number (divisible by 2)
  // AND does not already exist in the list of stored bots (labBots)
  const handleUpdateRatingsFromTournamentResult = useCallback(async () => {
    const standingByBotId = new Map<string, LabBotStandingRow>();
    for (const row of standings) {
      standingByBotId.set(row.bot.id, row);
    }

    const nowIso = new Date().toISOString();
    const approvedTags: string[] = [];
    const rejectedTags: string[] = [];

    // Build set of all ratings currently existing in the stored bot list
    const occupiedRatings = new Map<number, string>();
    for (const b of labBots) {
      occupiedRatings.set(Math.round(b.initialLabElo), b.mTag);
    }

    // Evaluate in standings rank order so #1 gets priority if two bots land on the same free even rating
    const approvedUpdatesByBotId = new Map<
      string,
      { newRating: number; previousElo: number; totalGames: number }
    >();

    for (const row of standings) {
      if (row.played === 0) continue;
      const b = row.bot;
      const candidateRating = Math.round(row.tournamentElo);
      const isEven = candidateRating % 2 === 0;
      const alreadyExistsHolder = occupiedRatings.get(candidateRating);

      if (onlySaveEvenUniqueRatings) {
        if (!isEven) {
          rejectedTags.push(`${b.mTag} (${candidateRating} er oddetall)`);
          continue;
        }
        if (alreadyExistsHolder !== undefined) {
          rejectedTags.push(
            `${b.mTag} (${candidateRating} finnes allerede på ${alreadyExistsHolder})`
          );
          continue;
        }
      }

      // Reserve this newly approved even rating in the archive map so no other bot in the batch duplicates it
      occupiedRatings.set(candidateRating, b.mTag);
      approvedTags.push(`${b.mTag} (${row.initialElo} → ${candidateRating})`);
      approvedUpdatesByBotId.set(b.id, {
        newRating: candidateRating,
        previousElo: row.initialElo,
        totalGames: row.priorFormatGames + row.played,
      });
    }

    const updatedBots = labBots.map((b) => {
      const approved = approvedUpdatesByBotId.get(b.id);
      if (!approved) {
        return b;
      }
      return {
        ...b,
        previousLabElo: approved.previousElo,
        initialLabElo: approved.newRating,
        tournamentGamesPlayed: approved.totalGames,
        ratingCalibratedFromTournament: true,
        calibrationFormulaUsed: 'direct_centered_200' as const,
        lastCalibratedAtIso: nowIso,
      };
    });

    if (onUpdateUserBots && userBots.length > 0) {
      let anyUserBotUpdated = false;
      const nextUserBots = userBots.map((ub) => {
        const row = standingByBotId.get(ub.id);
        if (!row || row.played === 0) return ub;
        anyUserBotUpdated = true;
        return {
          ...ub,
          lastMeasuredTournamentElo: Math.round(row.tournamentElo),
          tournamentGamesPlayed: (ub.tournamentGamesPlayed ?? 0) + row.played,
        };
      });
      if (anyUserBotUpdated) {
        onUpdateUserBots(nextUserBots);
      }
    }

    if (approvedTags.length === 0) {
      soundEffects.playMove();
      setCalibrationSavedMsg(
        `Ingen GenM-botter ble lagret: Kun botter med ny rating som er et partall (delelig med 2) og som ikke allerede eksisterer i bot-arkivet godkjennes. Hoppet over: ${
          rejectedTags.slice(0, 6).join(', ') || 'ingen kvalifiserte'
        }${rejectedTags.length > 6 ? ` m.fl. (${rejectedTags.length} totalt)` : ''}.`
      );
      return;
    }

    await saveTournamentBotsToIDB(updatedBots);
    if (onUpdateLabBots) {
      onUpdateLabBots(updatedBots);
    }

    try {
      for (const b of updatedBots) {
        const row = standingByBotId.get(b.id);
        if (!row || row.played === 0 || b.initialLabElo !== Math.round(row.tournamentElo)) {
          continue;
        }
        setDoc(
          doc(db, 'labBotGenerations', b.id),
          {
            id: b.id,
            mTag: b.mTag,
            generationIndex: b.generationIndex,
            name: b.name,
            initialLabElo: b.initialLabElo,
            previousLabElo: b.previousLabElo ?? null,
            tournamentGamesPlayed: b.tournamentGamesPlayed ?? 0,
            ratingCalibratedFromTournament: true,
            lastCalibratedAtIso: nowIso,
            optimizerSteps: b.optimizerSteps,
            trainingGames: b.trainingGames,
            holdOutProbeScore: b.holdOutProbeScore,
          },
          { merge: true }
        ).catch(() => {});
      }
    } catch {
      // ignore Firestore sync error
    }

    soundEffects.playCapture();
    const skippedNote =
      rejectedTags.length > 0
        ? ` · Avvist av partalls-/duplikatfilter (${rejectedTags.length} stk): ${rejectedTags
            .slice(0, 5)
            .join(', ')}${rejectedTags.length > 5 ? '…' : ''}`
        : '';
    setCalibrationSavedMsg(
      `Godkjent og lagret ${approvedTags.length} bot(er) på ledige partalls-ratinger: ${approvedTags.join(
        ', '
      )}${skippedNote}.`
    );
  }, [labBots, userBots, standings, onlySaveEvenUniqueRatings, onUpdateLabBots, onUpdateUserBots]);

  const handleApplyRatingCalibration = useCallback(async () => {
    const { updatedBots, observedSpan, avgStepPerGeneration } = ratingCalibration;
    const standingByBotId = new Map<string, LabBotStandingRow>();
    for (const row of standings) {
      standingByBotId.set(row.bot.id, row);
    }
    const cleanedBots = updatedBots.map((b) => {
      const row = standingByBotId.get(b.id);
      return {
        ...b,
        previousLabElo: undefined,
        tournamentGamesPlayed: row
          ? row.priorFormatGames + row.played
          : b.tournamentGamesPlayed ?? 0,
        ratingCalibratedFromTournament: true,
      };
    });
    await saveTournamentBotsToIDB(cleanedBots);
    if (onUpdateLabBots) {
      onUpdateLabBots(cleanedBots);
    }
    try {
      for (const b of cleanedBots) {
        setDoc(
          doc(db, 'labBotGenerations', b.id),
          {
            id: b.id,
            mTag: b.mTag,
            generationIndex: b.generationIndex,
            name: b.name,
            initialLabElo: b.initialLabElo,
            previousLabElo: null,
            tournamentGamesPlayed: b.tournamentGamesPlayed ?? 0,
            ratingCalibratedFromTournament: true,
            calibrationFormulaUsed: calibrationMode,
            lastCalibratedAtIso: b.lastCalibratedAtIso || new Date().toISOString(),
            optimizerSteps: b.optimizerSteps,
            trainingGames: b.trainingGames,
            holdOutProbeScore: b.holdOutProbeScore,
          },
          { merge: true }
        ).catch(() => {});
      }
    } catch {
      // ignore Firestore sync error
    }
    soundEffects.playCapture();
    setCalibrationSavedMsg(
      `Grunnkalibrering (100–300) utført og gammel rating slettet for alle ${cleanedBots.length} botter (Turneringsspenn: ${observedSpan} poeng · Snitt ratingsprang: +${avgStepPerGeneration} poeng/generasjon).`
    );
  }, [ratingCalibration, standings, onUpdateLabBots, calibrationMode]);

  const handleSetSingleBotProfileRating = useCallback(
    async (botId: string, rawRating: number) => {
      const clamped = Math.max(10, Math.min(3000, Math.round(rawRating || 100)));
      const updated = labBots.map((b) =>
        b.id === botId
          ? {
              ...b,
              initialLabElo: clamped,
              previousLabElo: undefined,
              ratingCalibratedFromTournament: true,
              lastCalibratedAtIso: new Date().toISOString(),
            }
          : b
      );
      await saveTournamentBotsToIDB(updated);
      if (onUpdateLabBots) {
        onUpdateLabBots(updated);
      }
      try {
        const target = updated.find((b) => b.id === botId);
        if (target) {
          setDoc(
            doc(db, 'labBotGenerations', target.id),
            {
              id: target.id,
              mTag: target.mTag,
              generationIndex: target.generationIndex,
              name: target.name,
              initialLabElo: target.initialLabElo,
              previousLabElo: null,
              ratingCalibratedFromTournament: true,
              lastCalibratedAtIso: target.lastCalibratedAtIso,
            },
            { merge: true }
          ).catch(() => {});
        }
      } catch {
        // ignore
      }
    },
    [labBots, onUpdateLabBots]
  );

  // Compute preview of trained variants (e.g. M21.1, M21.2) and their even/unique rating eligibility
  const trainedVariantCandidates = useMemo(() => {
    // Reference trainingUpdateTick and completedCount so this memo updates as matches finish
    void trainingUpdateTick;
    void completedCount;

    const reservedBatchMap = new Map<number, number>();
    const workingBotsForUniqueness = [...labBots];
    const items: {
      sourceBot: LabTournamentBot;
      proposedMTag: string;
      proposedId: string;
      addedSteps: number;
      trainedGames: number;
      finalRating: number;
      isEven: boolean;
      occupiedByBot: LabTournamentBot | null;
      eligible: boolean;
      reason: string;
    }[] = [];

    for (const row of standings) {
      if (!trainingEnabledBotIds.includes(row.bot.id)) continue;
      const sess = trainingSessionsRef.current.get(row.bot.id);
      const addedSteps = sess?.addedSteps ?? 0;
      const trainedGames = sess?.trainedGames ?? 0;
      const varInfo = getNextVariantInfo(labBots, row.bot, reservedBatchMap);
      const slotEval = evaluateVariantRatingSlot(
        row.tournamentElo,
        workingBotsForUniqueness,
        onlySaveEvenUniqueRatings,
        true
      );

      const eligible = addedSteps > 0 && slotEval.eligible;
      const reason =
        addedSteps === 0
          ? 'Spill minst 1 parti i turneringen for å trene varianten'
          : slotEval.reason;

      if (eligible) {
        workingBotsForUniqueness.push({
          ...row.bot,
          id: varInfo.id,
          mTag: varInfo.mTag,
          initialLabElo: slotEval.roundedRating,
        });
      }

      items.push({
        sourceBot: row.bot,
        proposedMTag: varInfo.mTag,
        proposedId: varInfo.id,
        addedSteps,
        trainedGames,
        finalRating: slotEval.roundedRating,
        isEven: slotEval.isEven,
        occupiedByBot: slotEval.occupiedByBot,
        eligible,
        reason,
      });
    }

    return items;
  }, [
    standings,
    trainingEnabledBotIds,
    labBots,
    onlySaveEvenUniqueRatings,
    trainingUpdateTick,
    completedCount,
  ]);

  // Save approved trained variants (e.g. M21.1, M21.2) that land on an unoccupied (even) rating slot
  const handleSaveTrainedVariants = useCallback(async () => {
    const reservedBatchMap = new Map<number, number>();
    const workingBots = [...labBots];
    const createdVariants: LabTournamentBot[] = [];
    const skippedTags: string[] = [];

    for (const row of standings) {
      if (!trainingEnabledBotIds.includes(row.bot.id)) continue;
      const sess = trainingSessionsRef.current.get(row.bot.id);
      if (!sess || sess.addedSteps === 0) {
        skippedTags.push(`${row.bot.mTag} (ingen trekk trent)`);
        continue;
      }

      const slotEval = evaluateVariantRatingSlot(
        row.tournamentElo,
        workingBots,
        onlySaveEvenUniqueRatings,
        true
      );

      if (!slotEval.eligible) {
        skippedTags.push(`${row.bot.mTag} → ${slotEval.roundedRating} (${slotEval.reason})`);
        continue;
      }

      const newVariant = buildTournamentTrainedVariantBot({
        sourceBot: row.bot,
        trainedNet: sess.net,
        addedOptimizerSteps: sess.addedSteps,
        addedGames: sess.trainedGames,
        addedDecidedGames: sess.trainedDecidedGames,
        winsInTournament: sess.winsInTrainedGames,
        newRating: slotEval.roundedRating,
        allBots: workingBots,
        reservedBatchMap,
      });

      workingBots.push(newVariant);
      createdVariants.push(newVariant);
    }

    if (createdVariants.length === 0) {
      setCalibrationSavedMsg(
        `Ingen nye varianter ble lagret (${
          skippedTags.length > 0
            ? skippedTags.join(' · ')
            : 'ingen trente varianter på ledig partalls-rating'
        }).`
      );
      return;
    }

    workingBots.sort((a, b) => a.generationIndex - b.generationIndex);
    await saveTournamentBotsToIDB(workingBots);
    if (onUpdateLabBots) {
      onUpdateLabBots(workingBots);
    }

    try {
      for (const v of createdVariants) {
        setDoc(
          doc(db, 'labBotGenerations', v.id),
          {
            id: v.id,
            mTag: v.mTag,
            generationIndex: v.generationIndex,
            parentGenerationIndex: v.parentGenerationIndex ?? null,
            variantNumber: v.variantNumber ?? null,
            isTournamentTrainedVariant: true,
            name: v.name,
            initialLabElo: v.initialLabElo,
            tournamentGamesPlayed: v.tournamentGamesPlayed ?? 0,
            ratingCalibratedFromTournament: true,
            lastCalibratedAtIso: v.lastCalibratedAtIso,
            optimizerSteps: v.optimizerSteps,
            trainingGames: v.trainingGames,
            holdOutProbeScore: v.holdOutProbeScore,
          },
          { merge: true }
        ).catch(() => {});
      }
    } catch {
      // ignore
    }

    soundEffects.playGameOver(true);
    const createdSummary = createdVariants
      .map((v) => `${v.mTag} (Rating ${v.initialLabElo})`)
      .join(', ');
    const skippedSummary =
      skippedTags.length > 0 ? ` · Hoppet over ${skippedTags.length} (oddetall/opptatt)` : '';
    setCalibrationSavedMsg(
      `Opprettet ${createdVariants.length} ny(e) treningsvariant(er) i Treningsbotter-listen: ${createdSummary}${skippedSummary}!`
    );
  }, [standings, trainingEnabledBotIds, labBots, onlySaveEvenUniqueRatings, onUpdateLabBots]);

  // Run multiple tournaments back-to-back (e.g. 3, 5, 10) for statistical precision (automatically disables training)
  const handleRunTournamentSeries = useCallback(
    async (countToRun: number) => {
      if (seriesProgress) return;
      setIsAutoPlaying(false);
      liveStateRef.current = null;
      liveMatchIdRef.current = null;
      setViewingMoveIndex(null);

      // Deaktiver trening automatisk under seriekjøring slik at vi ikke genererer mange varianter
      setTrainingEnabledBotIds([]);
      trainingSessionsRef.current.clear();

      const pIds = participantBots.map((b) => b.id);
      const workingBotsMap = new Map<string, LabTournamentBot>();
      for (const b of labBots) {
        workingBotsMap.set(b.id, { ...b });
      }

      let lastTournamentMatches: TournamentMatch5x5[] = [];
      let totalSeriesGames = 0;

      for (let s = 1; s <= countToRun; s++) {
        setSeriesProgress({ current: s, total: countToRun });
        seriesSeedOffsetRef.current = s * 10007;
        await new Promise((r) => setTimeout(r, 15));

        const schedule = generateBergerSchedule5x5(pIds, format);
        const completedSchedule = schedule.map((m, idx) =>
          simulateCompleteMatchSync(m, idx, false)
        );
        lastTournamentMatches = completedSchedule;
        totalSeriesGames += completedSchedule.length;

        // Beregn Elo-oppdateringer for denne turneringen i serien
        const eloMap = new Map<string, { elo: number; games: number }>();
        for (const id of pIds) {
          const botObj = workingBotsMap.get(id);
          if (botObj) {
            eloMap.set(id, {
              elo: Math.max(10, Math.round(botObj.initialLabElo || 100)),
              games: Math.max(0, botObj.tournamentGamesPlayed ?? 0),
            });
          }
        }

        for (const m of completedSchedule) {
          if (!m.result) continue;
          const wState = eloMap.get(m.whiteBotId);
          const bState = eloMap.get(m.blackBotId);
          if (!wState || !bState) continue;

          const kW = computeBotFormatKFactor(wState.games);
          const kB = computeBotFormatKFactor(bState.games);
          const expW = 1 / (1 + Math.pow(10, (bState.elo - wState.elo) / 400));
          const expB = 1 - expW;
          const actW = m.result === '1-0' ? 1 : m.result === '0-1' ? 0 : 0.5;
          const actB = 1 - actW;

          wState.elo = Math.max(10, Math.min(3000, wState.elo + kW * (actW - expW)));
          bState.elo = Math.max(10, Math.min(3000, bState.elo + kB * (actB - expB)));
          wState.games += 1;
          bState.games += 1;
        }

        for (const [id, st] of eloMap.entries()) {
          const botObj = workingBotsMap.get(id);
          if (botObj) {
            botObj.initialLabElo = Math.max(10, Math.round(st.elo));
            botObj.tournamentGamesPlayed = st.games;
          }
        }
      }

      seriesSeedOffsetRef.current = 0;
      setSeriesProgress(null);

      // Når serien er ferdig, filtrerer vi hvilke botter som godkjennes for lagring i arkivet:
      // Kun botter hvis nye rating er et partall (delelig med 2) og ikke allerede eksisterer i lagrede botter
      const occupiedArchiveRatings = new Map<number, string>();
      for (const b of labBots) {
        occupiedArchiveRatings.set(Math.round(b.initialLabElo), b.mTag);
      }

      const approvedSeriesTags: string[] = [];
      const rejectedSeriesTags: string[] = [];
      const nowIso = new Date().toISOString();

      const finalBots = labBots
        .map((originalBot) => {
          if (!pIds.includes(originalBot.id)) {
            return originalBot;
          }
          const simulatedBot = workingBotsMap.get(originalBot.id);
          if (!simulatedBot) return originalBot;

          const candidateRating = Math.round(simulatedBot.initialLabElo);
          const isEven = candidateRating % 2 === 0;
          const existingHolder = occupiedArchiveRatings.get(candidateRating);

          if (onlySaveEvenUniqueRatings) {
            if (!isEven) {
              rejectedSeriesTags.push(`${originalBot.mTag} (${candidateRating} oddetall)`);
              return originalBot;
            }
            if (existingHolder !== undefined) {
              rejectedSeriesTags.push(
                `${originalBot.mTag} (${candidateRating} finnes på ${existingHolder})`
              );
              return originalBot;
            }
          }

          occupiedArchiveRatings.set(candidateRating, originalBot.mTag);
          approvedSeriesTags.push(
            `${originalBot.mTag} (${originalBot.initialLabElo} → ${candidateRating})`
          );

          return {
            ...originalBot,
            previousLabElo: originalBot.initialLabElo,
            initialLabElo: candidateRating,
            tournamentGamesPlayed: simulatedBot.tournamentGamesPlayed,
            ratingCalibratedFromTournament: true,
            lastCalibratedAtIso: nowIso,
          };
        })
        .sort((a, b) => a.generationIndex - b.generationIndex);

      if (approvedSeriesTags.length > 0) {
        await saveTournamentBotsToIDB(finalBots);
        if (onUpdateLabBots) {
          onUpdateLabBots(finalBots);
        }
      }
      if (lastTournamentMatches.length > 0) {
        setMatches(lastTournamentMatches);
      }

      soundEffects.playGameOver(true);
      const rejectedInfo =
        rejectedSeriesTags.length > 0
          ? ` · Avvist av partalls-/duplikatfilter (${rejectedSeriesTags.length} stk): ${rejectedSeriesTags
              .slice(0, 5)
              .join(', ')}${rejectedSeriesTags.length > 5 ? '…' : ''}`
          : '';
      setCalibrationSavedMsg(
        `Fullførte serie på ${countToRun} turneringer (${totalSeriesGames} partier totalt · Trening deaktivert)! Godkjent og lagret ${approvedSeriesTags.length} bot(er) på ledige partalls-ratinger${
          approvedSeriesTags.length > 0 ? `: ${approvedSeriesTags.join(', ')}` : ''
        }${rejectedInfo}.`
      );
    },
    [
      seriesProgress,
      participantBots,
      labBots,
      format,
      onlySaveEvenUniqueRatings,
      simulateCompleteMatchSync,
      onUpdateLabBots,
    ]
  );

  // Simulate single match
  const handleSimulateSingleMatch = useCallback(
    (matchId: string) => {
      setIsAutoPlaying(false);
      liveStateRef.current = null;
      liveMatchIdRef.current = null;
      setViewingMoveIndex(null);

      setMatches((prev) =>
        prev.map((m, idx) => {
          if (m.id !== matchId || m.status === 'completed') return m;
          return simulateCompleteMatchSync(m, idx);
        })
      );
      setTrainingUpdateTick((t) => t + 1);
      setActiveMatchId(matchId);
      soundEffects.playMove();
    },
    [simulateCompleteMatchSync]
  );

  // Simulate all matches in a round
  const handleSimulateRound = useCallback(
    (roundNumber: number) => {
      setIsAutoPlaying(false);
      liveStateRef.current = null;
      liveMatchIdRef.current = null;
      setViewingMoveIndex(null);

      let lastId: string | null = null;
      setMatches((prev) =>
        prev.map((m, idx) => {
          if (m.round !== roundNumber || m.status === 'completed') return m;
          lastId = m.id;
          return simulateCompleteMatchSync(m, idx);
        })
      );
      setTrainingUpdateTick((t) => t + 1);
      if (lastId) setActiveMatchId(lastId);
      soundEffects.playCapture();
    },
    [simulateCompleteMatchSync]
  );

  // Simulate entire remaining tournament
  const handleSimulateAllRemaining = useCallback(() => {
    setIsAutoPlaying(false);
    liveStateRef.current = null;
    liveMatchIdRef.current = null;
    setViewingMoveIndex(null);

    setMatches((prev) =>
      prev.map((m, idx) =>
        m.status === 'completed' ? m : simulateCompleteMatchSync(m, idx)
      )
    );
    setTrainingUpdateTick((t) => t + 1);
    soundEffects.playGameOver(true);
  }, [simulateCompleteMatchSync]);

  // Auto-play tournament:
  // In headless mode (!showVisualBoard) or 'fast'/'instant' speed, executes all 8 games of the current round simultaneously in parallel!
  useEffect(() => {
    if (!isAutoPlaying) return;

    const runEntireRoundSimultaneously =
      !showVisualBoard || playbackSpeed === 'instant' || playbackSpeed === 'fast';

    if (runEntireRoundSimultaneously) {
      const roundDelayMs =
        playbackSpeed === 'instant'
          ? 35
          : playbackSpeed === 'fast'
          ? 95
          : playbackSpeed === 'normal'
          ? 220
          : 420;

      const timer = window.setTimeout(() => {
        setMatches((prev) => {
          const nextPending = prev.find((m) => m.status !== 'completed');
          if (!nextPending) {
            setIsAutoPlaying(false);
            return prev;
          }
          const targetRound = nextPending.round;
          setSelectedRoundTab(targetRound);

          let firstIdInRound: string | null = null;
          const nextMatches = prev.map((m, idx) => {
            if (m.round !== targetRound || m.status === 'completed') return m;
            if (!firstIdInRound) firstIdInRound = m.id;
            return simulateCompleteMatchSync(m, idx);
          });

          if (firstIdInRound) {
            setActiveMatchId(firstIdInRound);
          }
          setViewingMoveIndex(null);
          return nextMatches;
        });
      }, roundDelayMs);

      return () => clearTimeout(timer);
    }

    // Step-by-step visual board mode (only when showVisualBoard === true and speed is slow/normal)
    const delayMs = playbackSpeed === 'slow' ? 380 : 120;

    const timer = window.setTimeout(() => {
      setMatches((prev) => {
        let targetIdx = prev.findIndex((m) => m.status === 'playing');
        if (targetIdx === -1) {
          targetIdx = prev.findIndex((m) => m.status === 'pending');
        }
        if (targetIdx === -1) {
          setIsAutoPlaying(false);
          liveStateRef.current = null;
          liveMatchIdRef.current = null;
          return prev;
        }

        const targetMatch = prev[targetIdx];
        setActiveMatchId(targetMatch.id);
        setSelectedRoundTab(targetMatch.round);
        setViewingMoveIndex(null);

        if (liveMatchIdRef.current !== targetMatch.id || !liveStateRef.current) {
          liveStateRef.current = createInitial5x5State();
          liveMatchIdRef.current = targetMatch.id;
        }

        const state = liveStateRef.current;
        const whiteNet = netById.get(targetMatch.whiteBotId);
        const blackNet = netById.get(targetMatch.blackBotId);
        if (!whiteNet || !blackNet) {
          setIsAutoPlaying(false);
          return prev;
        }

        const moverTurn = state.turn;
        const activeNet = moverTurn === 1 ? whiteNet : blackNet;
        const sel = selectMoveForLabBot5x5(
          state,
          activeNet,
          rngRef.current,
          tempInputRef.current,
          tieBreakNoise
        );

        const nextState = sel.nextState;
        liveStateRef.current = nextState;

        const newMove: TournamentMove5x5 = {
          uci: formatMove5x5(sel.move),
          from: sel.move.from,
          to: sel.move.to,
          moverTurn,
          valueScore: sel.score,
          boardSnapshot: Array.from(nextState.board),
          plyCount: nextState.gamePly,
          halfmoveClock: nextState.halfmoveClock,
        };

        const nextMoves = [...targetMatch.moves, newMove];
        const copy = [...prev];

        const reached50Moves = !nextState.isTerminal && nextMoves.length >= MAX_TOURNAMENT_MOVES;

        if (nextState.isTerminal || reached50Moves) {
          const result: '1-0' | '0-1' | '1/2-1/2' = reached50Moves
            ? '1/2-1/2'
            : nextState.terminalWinner === 1
            ? '1-0'
            : nextState.terminalWinner === -1
            ? '0-1'
            : '1/2-1/2';
          copy[targetIdx] = {
            ...targetMatch,
            status: 'completed',
            result,
            reason: reached50Moves
              ? '50 trekk nådd (Remis)'
              : formatTerminationReason(nextState.terminationReason),
            moves: nextMoves,
            topCandidatesAtLastMove: sel.allEvaluations.slice(0, 5),
          };
          liveStateRef.current = null;
          liveMatchIdRef.current = null;
        } else {
          copy[targetIdx] = {
            ...targetMatch,
            status: 'playing',
            moves: nextMoves,
            topCandidatesAtLastMove: sel.allEvaluations.slice(0, 5),
          };
        }

        return copy;
      });
    }, delayMs);

    return () => clearTimeout(timer);
  }, [
    isAutoPlaying,
    playbackSpeed,
    showVisualBoard,
    matches,
    netById,
    simulateCompleteMatchSync,
    tieBreakNoise,
  ]);

  const activeMatch = useMemo(() => {
    return matches.find((m) => m.id === activeMatchId) || matches[0];
  }, [matches, activeMatchId]);

  const activeWhiteBot = useMemo(
    () =>
      (activeMatch ? botById.get(activeMatch.whiteBotId) : null) ||
      participantBots[0],
    [activeMatch, botById, participantBots]
  );

  const activeBlackBot = useMemo(
    () =>
      (activeMatch ? botById.get(activeMatch.blackBotId) : null) ||
      participantBots[1] ||
      participantBots[0],
    [activeMatch, botById, participantBots]
  );

  // Compute displayed board state (5x5, 6x6, or 8x8) for activeMatch & viewingMoveIndex
  const displayed5x5 = useMemo(() => {
    const getInitialBoardForFormat = (): number[] => {
      if (boardFormat === '6x6') {
        return Array.from(createInitial6x6State().board);
      }
      if (boardFormat === '8x8') {
        return Array.from(extractInt8Board8x8FromChess(new Chess()).board);
      }
      return Array.from(createInitial5x5State().board);
    };

    if (!activeMatch || activeMatch.moves.length === 0) {
      return {
        board: getInitialBoardForFormat(),
        lastMove: null as { from: number; to: number } | null,
        moveIdx: -1,
        plyCount: 0,
        halfmoveClock: 0,
        valueScore: 0,
      };
    }

    const maxIdx = activeMatch.moves.length - 1;
    const idx =
      viewingMoveIndex === null ? maxIdx : Math.max(-1, Math.min(maxIdx, viewingMoveIndex));

    if (idx === -1) {
      return {
        board: getInitialBoardForFormat(),
        lastMove: null,
        moveIdx: -1,
        plyCount: 0,
        halfmoveClock: 0,
        valueScore: 0,
      };
    }

    const mv = activeMatch.moves[idx];
    return {
      board: mv.boardSnapshot,
      lastMove: { from: mv.from, to: mv.to },
      moveIdx: idx,
      plyCount: mv.plyCount,
      halfmoveClock: mv.halfmoveClock,
      valueScore: mv.valueScore,
    };
  }, [activeMatch, viewingMoveIndex, boardFormat]);

  const numBots = participantBots.length;
  const boardsPerRound = Math.max(1, Math.floor(numBots / 2));
  const baseRoundsCount = numBots % 2 === 0 ? Math.max(1, numBots - 1) : numBots;
  const cyclesCount = format === 'single' ? 1 : format === 'double' ? 2 : 4;
  const totalRounds = baseRoundsCount * cyclesCount;
  const gamesPerBot = Math.max(1, numBots - 1) * cyclesCount;
  const singleTotalGames = (numBots * (numBots - 1)) / 2;
  const doubleTotalGames = numBots * (numBots - 1);
  const quadTotalGames = numBots * (numBots - 1) * 2;
  const isTournamentFinished = completedCount === totalCount && totalCount > 0;
  const currentBoardFormatInfo =
    TOURNAMENT_BOARD_FORMATS.find((f) => f.id === boardFormat) || TOURNAMENT_BOARD_FORMATS[0];

  // Export GenM Brain Library as JSON package for AvaChess Kids Admin Import
  const handleExportBrainLibraryForKidsGame = useCallback(() => {
    const sortedBrains = [...labBots].sort((a, b) => a.initialLabElo - b.initialLabElo);
    const payload = {
      schemaVersion: 'avachess.brain-library.v1',
      exportedAtIso: new Date().toISOString(),
      sourceApp: 'AvaChess Neural Training Lab',
      supportedBoards: ['5x5', '6x6', '8x8'],
      architecture: {
        inputDim: 335,
        hidden1: 128,
        hidden2: 64,
        outputDim: 1,
        totalParameters: 59649,
        transferMethod6x6And8x8: '5x5_multi_window_projection_v1',
      },
      upgradePolicy: {
        defaultSchoolStepRatingDelta: 2,
        evenRatingsPreferred: true,
      },
      brains: sortedBrains.map((b) => ({
        brainId: b.id,
        mTag: b.mTag,
        name: b.name,
        assignedRating: Math.round(b.initialLabElo),
        isEvenRating: Math.round(b.initialLabElo) % 2 === 0,
        generationIndex: b.generationIndex,
        parentGenerationIndex: b.parentGenerationIndex ?? null,
        variantNumber: b.variantNumber ?? null,
        optimizerSteps: b.optimizerSteps,
        trainingGames: b.trainingGames,
        tournamentGamesPlayed: b.tournamentGamesPlayed ?? 0,
        holdOutProbeScore: b.holdOutProbeScore,
        weightsChecksum: b.weightsChecksum,
        weightNormL2: b.weightNormL2,
        weights: b.weights,
      })),
      configuredUserBots: userBots.map((ub) => ({
        botId: ub.id,
        name: ub.name,
        personality: ub.personality,
        assignedRating: ub.eloRating ?? 100,
        lastMeasuredTournamentElo: ub.lastMeasuredTournamentElo ?? null,
        attachedBrainMTag: ub.attachedBrain?.sourceMTag ?? null,
        attachedBrainId: ub.attachedBrain?.sourceBotId ?? null,
        weightsChecksum: ub.attachedBrain?.weightsChecksum ?? null,
      })),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `avachess-brain-library-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    soundEffects.playCapture();
    setBrainTransferStatusMsg(
      `Eksporterte ${sortedBrains.length} ferdigtrente GenM-hjerner (inkl. 59 649 vekter, sjekksum og ratingtrinn) til JSON-pakke klar for import i AvaChess Barnespill-admin!`
    );
  }, [labBots, userBots]);

  if (!activeWhiteBot || !activeBlackBot) {
    return null;
  }

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
      {/* Top Tournament Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                {currentBoardFormatInfo.label}: {numBots} Deltakere ({boardsPerRound} partier samtidig · Alle mot alle)
              </h1>
              <span className="text-xs font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 rounded-md">
                {boardFormat} · Maks {MAX_TOURNAMENT_MOVES} trekk = Remis
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {currentBoardFormatInfo.transferDescription} · Kjører {boardsPerRound} partier samtidig per runde for både GenM-botter og botter fra «Mine botter».
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isTournamentFinished) {
                handleResetTournament();
                setIsAutoPlaying(true);
              } else {
                setIsAutoPlaying((prev) => !prev);
              }
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              isAutoPlaying
                ? 'bg-rose-500 hover:bg-rose-400 text-white shadow-lg shadow-rose-500/20'
                : 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg shadow-amber-400/20'
            }`}
          >
            {isAutoPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 fill-current" />
                <span>Pause turnering</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {completedCount === 0
                    ? `Start (${boardsPerRound} partier samtidig)`
                    : isTournamentFinished
                    ? `Start på nytt (${boardsPerRound} samtidig)`
                    : `Fortsett (${boardsPerRound} samtidig)`}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isTournamentFinished}
            onClick={() => handleSimulateRound(selectedRoundTab)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
              isTournamentFinished
                ? 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 hover:text-white cursor-pointer'
            }`}
          >
            <Swords className="w-3.5 h-3.5 text-amber-400" />
            <span>Simuler Runde {selectedRoundTab} ({boardsPerRound} kamper)</span>
          </button>

          <button
            type="button"
            disabled={isTournamentFinished}
            onClick={handleSimulateAllRemaining}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
              isTournamentFinished
                ? 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
                : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/30 text-emerald-300 cursor-pointer'
            }`}
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>Lyn-simuler alle ({totalCount - completedCount} kamper)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowVisualBoard((prev) => !prev)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showVisualBoard
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-300'
            }`}
            title={`Vis eller skjul visuelt ${boardFormat}-brett`}
          >
            {showVisualBoard ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-sky-400" />
                <span>Skjul visuelt brett (Hurtig)</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-slate-400" />
                <span>Vis {boardFormat}-brett</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleResetTournament()}
            className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Nullstill</span>
          </button>
        </div>
      </div>

      {/* BOARD FORMAT SELECTOR BAR: 5×5 Minisjakk · 6×6 Overføringsbrett · 8×8 Ordinær Sjakk */}
      <div className="bg-slate-900/90 border border-sky-500/30 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-sky-400" />
            <span>Velg Brettformat for Turneringen (5×5 → 6×6 Kunnskapsoverføring → 8×8 Ordinær Sjakk)</span>
          </div>
          <p className="text-[11px] text-slate-400">
            GenM-hjernene (trent på 5×5 ruter) bruker 5×5 sub-vindu-projeksjon på 6×6 og 8×8 for å ta med seg sine lærte mønstre videre til større brett.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {TOURNAMENT_BOARD_FORMATS.map((fmt) => {
            const isSelected = boardFormat === fmt.id;
            return (
              <button
                key={fmt.id}
                type="button"
                onClick={() => {
                  if (boardFormat !== fmt.id) {
                    setBoardFormat(fmt.id);
                    setIsAutoPlaying(false);
                    liveStateRef.current = null;
                    liveMatchIdRef.current = null;
                    setViewingMoveIndex(null);
                    const pIds = participantBots.map((b) => b.id);
                    const fresh = generateBergerSchedule5x5(pIds, format);
                    setMatches(fresh);
                    setActiveMatchId(fresh[0]?.id || 'R1-B1');
                  }
                }}
                className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  isSelected
                    ? 'bg-sky-400 text-slate-950 border-sky-300 shadow-lg shadow-sky-500/20'
                    : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-300'
                }`}
              >
                <span className="font-mono text-sm">{fmt.id}</span>
                <div className="text-left">
                  <div className="leading-tight">{fmt.label}</div>
                  <div
                    className={`text-[10px] font-normal ${
                      isSelected ? 'text-slate-900 font-semibold' : 'text-slate-500'
                    }`}
                  >
                    {fmt.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* DEDICATED CONFIGURATION PANEL IN TOURNAMENT TAB: «Mine botter & GenM-hjerneoverføring» */}
      <div className="bg-slate-900/95 border border-purple-500/40 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Cpu className="w-4 h-4 text-purple-400" />
              <h2 className="text-sm sm:text-base font-bold text-white">
                Konfigurasjon av «Mine botter» — Last inn GenM-hjerne & Eksport til Barnespill
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-400/30">
                Beholder egen identitet · Overfører 59 649 vekter · Oppdaterer tildelt rating automatisk
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Velg hvilken ferdigtrent GenM-hjerne en bot i «Mine botter» skal arve. Tildelt rating oppdateres automatisk til kildehjernens rating, slik at du kan sammenligne <strong>Tildelt rating</strong> mot <strong>Faktisk spillestyrke (Turn-Elo)</strong> og teste <strong>+2 Rating Oppgradering</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={handleExportBrainLibraryForKidsGame}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-bold text-emerald-200 cursor-pointer"
              title="Last ned komplett JSON-hjernebibliotek (avachess.brain-library.v1) for import i AvaChess Barnespill Admin"
            >
              Eksporter Hjernebibliotek (JSON) ↓
            </button>
            <button
              type="button"
              onClick={() => setShowUserBotsConfigPanel((prev: boolean) => !prev)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              {showUserBotsConfigPanel ? 'Skjul konfigurasjonspanel ▲' : 'Vis konfigurasjonspanel ▼'}
            </button>
          </div>
        </div>

        {brainTransferStatusMsg && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <span>{brainTransferStatusMsg}</span>
            <button
              type="button"
              onClick={() => setBrainTransferStatusMsg(null)}
              className="text-emerald-300 hover:text-white font-bold px-1.5 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {showUserBotsConfigPanel && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {userBots.map((ub) => {
                const isSelectedInTournament = participantBots.some((p) => p.id === ub.id);
                const defaultGenM =
                  labBots.find((b) => b.id === ub.attachedBrain?.sourceBotId) ||
                  labBots[labBots.length - 1] ||
                  labBots[0];
                const selectedGenMId =
                  selectedSourceGenMByUserBotId[ub.id] || defaultGenM?.id || '';
                const nextPlusTwoGenM = findNextUpgradeGenMBot(
                  ub.attachedBrain?.sourceCalibratedElo ?? ub.eloRating ?? 100,
                  labBots,
                  2
                );

                return (
                  <div
                    key={ub.id}
                    className={`rounded-xl border p-3.5 flex flex-col gap-3 transition-all ${
                      isSelectedInTournament
                        ? 'bg-purple-950/25 border-purple-400/50 shadow-md shadow-purple-500/10'
                        : 'bg-slate-950/90 border-slate-800'
                    }`}
                  >
                    {/* Bot Identity Row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <BotAvatar
                          color={ub.avatarColor}
                          customFigure={ub.customFigure}
                          className="w-9 h-9"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-white truncate">
                              {ub.name}
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-400/30">
                              Mine botter
                            </span>
                            {ub.attachedBrain ? (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 font-bold">
                                Hjerne: {ub.attachedBrain.sourceMTag} (#{ub.attachedBrain.weightsChecksum})
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                                Ingen GenM-hjerne valgt ennå
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {ub.personality}
                          </div>
                        </div>
                      </div>

                      {/* Toggle Participation in Tournament */}
                      <button
                        type="button"
                        onClick={() => {
                          const currentIds = participantBots.map((p) => p.id);
                          if (currentIds.includes(ub.id)) {
                            if (currentIds.length <= 2) return;
                            const next = currentIds.filter((id) => id !== ub.id);
                            saveSelectedTournamentBotIds(next);
                            onChangeSelectedBotIds(next);
                          } else {
                            if (!ub.attachedBrain && selectedGenMId) {
                              handleTransferGenMBrainToUserBot(ub.id, selectedGenMId);
                            }
                            const next =
                              currentIds.length >= MAX_TOURNAMENT_BOTS
                                ? [...currentIds.slice(1), ub.id]
                                : [...currentIds, ub.id];
                            saveSelectedTournamentBotIds(next);
                            onChangeSelectedBotIds(next);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer shrink-0 ${
                          isSelectedInTournament
                            ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                            : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700'
                        }`}
                      >
                        {isSelectedInTournament ? '✓ Deltar i turnering' : '+ Velg som deltaker'}
                      </button>
                    </div>

                    {/* Assigned Rating vs Actual Measured Strength Bar */}
                    <div className="grid grid-cols-3 gap-2 bg-slate-900/90 border border-slate-800/90 rounded-lg p-2 text-xs font-mono">
                      <div>
                        <div className="text-[10px] text-slate-400">Tildelt rating (Hjerne)</div>
                        <div className="text-sm font-bold text-amber-300 tabular-nums">
                          {ub.eloRating ?? 100} Elo
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Faktisk styrke (Turn-Elo)</div>
                        <div className="text-sm font-bold text-sky-300 tabular-nums">
                          {ub.lastMeasuredTournamentElo !== undefined
                            ? `${ub.lastMeasuredTournamentElo} Elo`
                            : 'Ikke målt ennå'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Kildehjerne detaljer</div>
                        <div className="text-[11px] font-semibold text-slate-300 truncate">
                          {ub.attachedBrain
                            ? `${ub.attachedBrain.sourceMTag} · ${ub.attachedBrain.optimizerSteps} steg`
                            : 'Standard M0'}
                        </div>
                      </div>
                    </div>

                    {/* Brain Selector & Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <select
                        value={selectedGenMId}
                        onChange={(e) => {
                          const newGenMId = e.target.value;
                          setSelectedSourceGenMByUserBotId((prev: Record<string, string>) => ({
                            ...prev,
                            [ub.id]: newGenMId,
                          }));
                          handleTransferGenMBrainToUserBot(ub.id, newGenMId);
                        }}
                        className="flex-1 min-w-[180px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-purple-400"
                      >
                        {[...labBots]
                          .sort((a, b) => a.initialLabElo - b.initialLabElo)
                          .map((gb) => (
                            <option key={gb.id} value={gb.id}>
                              Hjerne {gb.mTag} — Rating {gb.initialLabElo} ({gb.optimizerSteps} Adam-steg · #{gb.weightsChecksum})
                            </option>
                          ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleTransferGenMBrainToUserBot(ub.id, selectedGenMId)}
                        className="px-2.5 py-1.5 rounded-lg bg-purple-500/25 hover:bg-purple-500/35 border border-purple-400/40 text-purple-200 text-xs font-bold cursor-pointer whitespace-nowrap"
                        title="Kopier nevrale vekter fra valgt GenM-bot og oppdater tildelt rating automatisk"
                      >
                        Last inn hjerne
                      </button>

                      <button
                        type="button"
                        disabled={!nextPlusTwoGenM}
                        onClick={() => handleUpgradeUserBotPlusTwoRating(ub)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                          nextPlusTwoGenM
                            ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-200'
                            : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
                        }`}
                        title={
                          nextPlusTwoGenM
                            ? `Simuler skoleleksjon-oppgradering: Hopp opp til ${nextPlusTwoGenM.mTag} (Rating ${nextPlusTwoGenM.initialLabElo})`
                            : 'Allerede på høyeste tilgjengelige GenM-rating'
                        }
                      >
                        {nextPlusTwoGenM
                          ? `⚡ +2 Oppgradering (→ ${nextPlusTwoGenM.mTag} · ${nextPlusTwoGenM.initialLabElo})`
                          : 'Maks nivå nådd'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRunBrainVerification(ub)}
                        className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        title={`Kjør deterministisk klonetest på ${boardFormat} for å bevise at ${ub.name} velger nøyaktig samme trekk og V(s) som kildebotten`}
                      >
                        Verifiser Hjerne ({boardFormat})
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Deterministic Brain Clone Verification Report Modal / Card */}
            {brainVerificationReport && (
              <div className="bg-slate-950 border border-sky-400/50 rounded-xl p-4 space-y-3 animate-in fade-in duration-200">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                        brainVerificationReport.allProbesMatched &&
                        brainVerificationReport.checksumMatched
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                      }`}
                    >
                      {brainVerificationReport.allProbesMatched &&
                      brainVerificationReport.checksumMatched
                        ? '✓ 100 % IDENTISK HJERNE VERIFISERT'
                        : '✕ AVVIK FUNNET'}
                    </span>
                    <span className="text-xs font-bold text-white">
                      Klonetest for «{brainVerificationReport.userBotName}» mot kildebott{' '}
                      {brainVerificationReport.sourceMTag} på {brainVerificationReport.boardFormat}-brett
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBrainVerificationReport(null)}
                    className="text-xs text-slate-400 hover:text-white px-2 py-0.5 rounded bg-slate-900 cursor-pointer"
                  >
                    Lukk rapport ✕
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                  <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
                    <div className="text-slate-400 text-[10px]">Sjekksum (59 649 vekter)</div>
                    <div className="text-emerald-300 font-bold mt-0.5">
                      #{brainVerificationReport.userWeightsChecksum} === #
                      {brainVerificationReport.sourceWeightsChecksum}{' '}
                      {brainVerificationReport.checksumMatched ? '✓' : '✕'}
                    </div>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
                    <div className="text-slate-400 text-[10px]">Vektnorm L2</div>
                    <div className="text-sky-300 font-bold mt-0.5">
                      {brainVerificationReport.userWeightNormL2.toFixed(4)} ==={' '}
                      {brainVerificationReport.sourceWeightNormL2.toFixed(4)}{' '}
                      {Math.abs(
                        brainVerificationReport.userWeightNormL2 -
                          brainVerificationReport.sourceWeightNormL2
                      ) < 0.001
                        ? '✓'
                        : '✕'}
                    </div>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
                    <div className="text-slate-400 text-[10px]">Trekk- og V(s)-match (5 teststillinger)</div>
                    <div className="text-amber-300 font-bold mt-0.5">
                      {brainVerificationReport.probes.filter((p) => p.isExactMatch).length} /{' '}
                      {brainVerificationReport.probes.length} stillinger identiske ✓
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                        <th className="py-1.5 px-2">Teststilling ({brainVerificationReport.boardFormat})</th>
                        <th className="py-1.5 px-2">{brainVerificationReport.userBotName} (Valgt trekk & V)</th>
                        <th className="py-1.5 px-2">Kilde {brainVerificationReport.sourceMTag} (Valgt trekk & V)</th>
                        <th className="py-1.5 px-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {brainVerificationReport.probes.map((pr, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 px-2 text-slate-300">{pr.label}</td>
                          <td className="py-1.5 px-2 text-purple-300 font-bold">
                            {pr.userBotSelectedMove} (
                            {pr.userBotValueScore >= 0
                              ? `+${pr.userBotValueScore.toFixed(4)}`
                              : pr.userBotValueScore.toFixed(4)}
                            )
                          </td>
                          <td className="py-1.5 px-2 text-amber-300 font-bold">
                            {pr.sourceGenMSelectedMove} (
                            {pr.sourceGenMValueScore >= 0
                              ? `+${pr.sourceGenMValueScore.toFixed(4)}`
                              : pr.sourceGenMValueScore.toFixed(4)}
                            )
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            {pr.isExactMatch ? (
                              <span className="text-emerald-400 font-bold">✓ Identisk</span>
                            ) : (
                              <span className="text-rose-400 font-bold">✕ Avvik</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Interactive M0-M22 + Mine Botter Picker Bar for Selecting Up to 16 Bots for the Round-Robin Tournament */}
      <div className="bg-slate-900/90 border border-amber-400/35 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-white">
              Hurtigvalg av deltakere (GenM-botter & «Mine botter» — opptil {MAX_TOURNAMENT_BOTS} plasser):
            </span>
            <span className="text-xs font-mono text-amber-300 font-bold">
              Aktive {numBots} / {MAX_TOURNAMENT_BOTS} ({boardsPerRound} partier samtidig per runde)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = [...DEFAULT_16_TOURNAMENT_BOT_IDS];
                saveSelectedTournamentBotIds(next);
                onChangeSelectedBotIds(next);
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-mono font-bold cursor-pointer shadow"
            >
              16 GenM-botter (M0–M22 bredde)
            </button>
            <button
              type="button"
              onClick={() => {
                const next = [
                  'lab_M7',
                  'lab_M8',
                  'lab_M9',
                  'lab_M10',
                  'lab_M11',
                  'lab_M12',
                  'lab_M13',
                  'lab_M14',
                  'lab_M15',
                  'lab_M16',
                  'lab_M17',
                  'lab_M18',
                  'lab_M19',
                  'lab_M20',
                  'lab_M21',
                  'lab_M22',
                ];
                saveSelectedTournamentBotIds(next);
                onChangeSelectedBotIds(next);
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-mono cursor-pointer"
            >
              Topp 16 (M7–M22)
            </button>
            <button
              type="button"
              onClick={() => {
                const next = [...DEFAULT_TOURNAMENT_BOT_IDS];
                saveSelectedTournamentBotIds(next);
                onChangeSelectedBotIds(next);
              }}
              className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-mono cursor-pointer"
            >
              8 botter (M22, M20, M18, M16, M1, M3, M5, M7)
            </button>
            <button
              type="button"
              onClick={onOpenLabBotsManager}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Se full GenM-tabell ({labBots.length}) →
            </button>
          </div>
        </div>

        {/* All M0 .. M22 + Mine Botter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {allAvailableBots.map((bot) => {
            const isSelected = participantBots.some((p) => p.id === bot.id);
            return (
              <button
                key={bot.id}
                type="button"
                onClick={() => {
                  const currentIds = participantBots.map((p) => p.id);
                  if (currentIds.includes(bot.id)) {
                    if (currentIds.length <= 2) return;
                    const next = currentIds.filter((id) => id !== bot.id);
                    saveSelectedTournamentBotIds(next);
                    onChangeSelectedBotIds(next);
                  } else {
                    const next =
                      currentIds.length >= MAX_TOURNAMENT_BOTS
                        ? [...currentIds.slice(1), bot.id]
                        : [...currentIds, bot.id];
                    saveSelectedTournamentBotIds(next);
                    onChangeSelectedBotIds(next);
                  }
                }}
                className={`px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums flex items-center gap-1.5 transition cursor-pointer ${
                  isSelected
                    ? bot.isUserBot
                      ? 'bg-purple-400 text-slate-950 border-purple-300 font-bold shadow'
                      : 'bg-amber-400 text-slate-950 border-amber-300 font-bold shadow'
                    : bot.isUserBot
                    ? 'bg-purple-950/40 hover:bg-purple-900/50 border-purple-500/40 text-purple-200'
                    : 'bg-slate-950/90 hover:bg-slate-800 border-slate-800 text-slate-300'
                }`}
                title={`${bot.name} · ${bot.initialLabElo} Rating ${
                  bot.isUserBot ? `(Mine botter · Hjerne: ${bot.attachedBrainMTag || 'M0'})` : `(${bot.optimizerSteps} Adam-steg)`
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: isSelected ? '#0f172a' : bot.colorHex,
                  }}
                />
                <span>{bot.isUserBot ? `★ ${bot.name}` : bot.mTag}</span>
                {bot.isUserBot && bot.attachedBrainMTag && (
                  <span
                    className={`text-[10px] ${
                      isSelected ? 'text-slate-900' : 'text-purple-300'
                    }`}
                  >
                    [{bot.attachedBrainMTag}]
                  </span>
                )}
                <span
                  className={`text-[10px] ${
                    isSelected ? 'text-slate-900 font-bold' : 'text-slate-500'
                  }`}
                >
                  {bot.initialLabElo}
                </span>
                {isSelected && <span className="text-[10px]">✓</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Progress, Speed & Series Format Bar */}
      <div className="bg-slate-900/70 border border-slate-800/80 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-1 min-w-[240px]">
          <span className="text-xs font-semibold text-slate-300 whitespace-nowrap">
            Fremdrift ({boardFormat}): <span className="font-mono text-white tabular-nums">{completedCount} / {totalCount}</span> partier
          </span>
          <div className="flex-1 max-w-xs h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{
                width: `${totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}%`,
              }}
            />
          </div>
          <span className="text-[11px] font-mono text-emerald-300 hidden sm:inline-flex items-center gap-1">
            <Zap className="w-3 h-3 text-amber-400" />
            {boardsPerRound} partier/runde · 50-trekks remis
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {/* Speed */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">Hastighet:</span>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              {(
                [
                  { id: 'slow', label: 'Rolig' },
                  { id: 'normal', label: 'Normal' },
                  { id: 'fast', label: `Lynrask (${boardsPerRound}/runde)` },
                  { id: 'instant', label: `Maks fart (${boardsPerRound}/runde)` },
                ] as { id: PlaybackSpeed; label: string }[]
              ).map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setPlaybackSpeed(sp.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    playbackSpeed === sp.id
                      ? 'bg-amber-400 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </div>

          {/* Series Format */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">Format:</span>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              {(
                [
                  { id: 'single', label: `1× Enkel (${singleTotalGames})` },
                  { id: 'double', label: `2× Hvit & Sort (${doubleTotalGames} - Standard)` },
                  { id: 'quad', label: `4× Serie (${quadTotalGames})` },
                ] as { id: TournamentFormat; label: string }[]
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    if (format !== fmt.id) {
                      setFormat(fmt.id);
                      handleResetTournament(
                        participantBots.map((b) => b.id),
                        fmt.id
                      );
                    }
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    format === fmt.id
                      ? 'bg-slate-800 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Multi-Tournament Series Runner (Automatically disables training) */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">Flerserie (Trening AV):</span>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              {[3, 5, 10].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setSeriesCountToRun(cnt)}
                  className={`px-2 py-1 rounded text-xs font-mono cursor-pointer ${
                    seriesCountToRun === cnt
                      ? 'bg-sky-400 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {cnt}×
                </button>
              ))}
              <button
                type="button"
                disabled={Boolean(seriesProgress)}
                onClick={() => handleRunTournamentSeries(seriesCountToRun)}
                className="px-2.5 py-1 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                title="Kjører flere turneringer etter hverandre automatisk med trening deaktivert for bedre statistikk"
              >
                {seriesProgress
                  ? `Kjører ${seriesProgress.current}/${seriesProgress.total}…`
                  : `Kjør ${seriesCountToRun} turneringer`}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Podium & Strength Verification Summary when Completed */}
      {isTournamentFinished && standings.length >= 3 && (
        <div className="bg-slate-900 border border-amber-400/40 rounded-2xl p-5 shadow-xl animate-in fade-in duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <Award className="w-5 h-5 text-amber-400" />
              <h2 className="text-base sm:text-lg font-bold text-white">
                Turneringen ({boardFormat}) fullført ({totalCount} partier) —{' '}
                {standings[0].bot.isUserBot ? standings[0].bot.name : standings[0].bot.mTag} vant med{' '}
                {standings[0].points.toFixed(1)} poeng!
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setRightPanelTab('verification')}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Se full styrkeverifikasjon →
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
            {standings.slice(0, 3).map((row, idx) => {
              const rankLabels = ['1. Plass · Gull', '2. Plass · Sølv', '3. Plass · Bronse'];
              return (
                <div
                  key={row.bot.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 flex items-center gap-3.5"
                >
                  {row.bot.isUserBot && row.bot.userBotProfile ? (
                    <BotAvatar
                      color={row.bot.userBotProfile.avatarColor}
                      customFigure={row.bot.userBotProfile.customFigure}
                      className="w-12 h-12"
                    />
                  ) : (
                    <span
                      className="w-12 h-12 rounded-xl font-mono font-bold text-base flex items-center justify-center text-slate-950 shrink-0"
                      style={{ backgroundColor: row.bot.colorHex }}
                    >
                      {row.bot.mTag}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-amber-400">{rankLabels[idx]}</div>
                    <div className="text-sm font-bold text-white truncate">
                      {row.bot.isUserBot
                        ? `${row.bot.name} [Hjerne: ${row.bot.attachedBrainMTag || 'M0'}]`
                        : `${row.bot.mTag} · ${row.bot.optimizerSteps} steg`}
                    </div>
                    <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                      {row.points.toFixed(1)} p · Tildelt {row.initialElo} → Turn-Elo {row.tournamentElo}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main 12-Column Split: When showVisualBoard is false (default), Right panel spans all 12 cols */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Optional Visual Board (5x5, 6x6, or 8x8) */}
        {showVisualBoard && (
          <div className="lg:col-span-5 flex flex-col gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span className="font-bold text-white">
                  Runde {activeMatch?.round} · Bord {activeMatch?.boardNumber} ({boardFormat})
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-400">
                  {activeMatch?.status === 'completed'
                    ? `${activeMatch.result} (${activeMatch.reason})`
                    : activeMatch?.status === 'playing'
                    ? `Spiller (${activeMatch.moves.length} / ${MAX_TOURNAMENT_MOVES} trekk)`
                    : 'Ikke startet'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {activeMatch && activeMatch.status !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => handleSimulateSingleMatch(activeMatch.id)}
                    className="px-2.5 py-1 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-300 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Avgjør nå
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowVisualBoard(false)}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                >
                  Skjul brett
                </button>
              </div>
            </div>

            {/* Black Bot Bar */}
            <div className="flex items-center justify-between px-3 py-2 bg-slate-950 rounded-xl border border-slate-800/90">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeBlackBot.isUserBot && activeBlackBot.userBotProfile ? (
                  <BotAvatar
                    color={activeBlackBot.userBotProfile.avatarColor}
                    customFigure={activeBlackBot.userBotProfile.customFigure}
                    className="w-8 h-8"
                  />
                ) : (
                  <span
                    className="w-8 h-8 rounded-lg font-mono font-bold text-xs flex items-center justify-center text-slate-950 shrink-0"
                    style={{ backgroundColor: activeBlackBot.colorHex }}
                  >
                    {activeBlackBot.mTag}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    Svart:{' '}
                    {activeBlackBot.isUserBot
                      ? `${activeBlackBot.name} [Hjerne: ${activeBlackBot.attachedBrainMTag || 'M0'}]`
                      : `${activeBlackBot.mTag} (${activeBlackBot.optimizerSteps} Adam-steg)`}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Tildelt Rating {activeBlackBot.initialLabElo}
                  </div>
                </div>
              </div>
              {activeMatch?.result && (
                <span className="text-sm font-mono font-bold text-amber-400 tabular-nums">
                  {activeMatch.result === '0-1' ? '1' : activeMatch.result === '1/2-1/2' ? '½' : '0'}
                </span>
              )}
            </div>

            {/* Dynamic 5x5 / 6x6 / 8x8 Board Grid */}
            {(() => {
              const dim = boardFormat === '8x8' ? 8 : boardFormat === '6x6' ? 6 : 5;
              const ranks = Array.from({ length: dim }, (_, i) => dim - 1 - i);
              const files = Array.from({ length: dim }, (_, i) => i);
              const fileLabels = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, dim);
              const gridColsClass =
                dim === 8
                  ? 'grid-cols-8 grid-rows-8'
                  : dim === 6
                  ? 'grid-cols-6 grid-rows-6'
                  : 'grid-cols-5 grid-rows-5';
              const pieceFontSize =
                dim === 8
                  ? 'text-xl sm:text-2xl'
                  : dim === 6
                  ? 'text-2xl sm:text-3xl'
                  : 'text-3xl sm:text-4xl';

              return (
                <div className="relative aspect-square w-full max-w-[360px] mx-auto border-2 border-slate-700 rounded-xl overflow-hidden shadow-inner">
                  <div className={`grid ${gridColsClass} w-full h-full`}>
                    {ranks.map((rank) =>
                      files.map((file) => {
                        const sqIdx = rank * dim + file;
                        const isLight = (rank + file) % 2 === 1;
                        const piece = displayed5x5.board[sqIdx] || 0;
                        const isLastMoveSq =
                          displayed5x5.lastMove &&
                          (displayed5x5.lastMove.from === sqIdx ||
                            displayed5x5.lastMove.to === sqIdx);

                        return (
                          <div
                            key={sqIdx}
                            className={`relative flex items-center justify-center select-none transition-colors ${
                              isLastMoveSq
                                ? 'bg-amber-400/45'
                                : isLight
                                ? 'bg-[#cbd5e1] text-slate-900'
                                : 'bg-[#475569] text-slate-100'
                            }`}
                          >
                            {file === 0 && (
                              <span
                                className={`absolute top-0.5 left-1 text-[9px] font-mono font-bold ${
                                  isLight ? 'text-slate-700' : 'text-slate-200'
                                }`}
                              >
                                {rank + 1}
                              </span>
                            )}
                            {rank === 0 && (
                              <span
                                className={`absolute bottom-0.5 right-1 text-[9px] font-mono font-bold ${
                                  isLight ? 'text-slate-700' : 'text-slate-200'
                                }`}
                              >
                                {fileLabels[file]}
                              </span>
                            )}

                            {piece !== 0 && (
                              <span
                                className={`${pieceFontSize} leading-none ${
                                  piece > 0
                                    ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                                    : 'text-slate-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)]'
                                }`}
                              >
                                {PIECE_UNICODE[piece]}
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}

            {/* White Bot Bar */}
            <div className="flex items-center justify-between px-3 py-2 bg-slate-950 rounded-xl border border-slate-800/90">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeWhiteBot.isUserBot && activeWhiteBot.userBotProfile ? (
                  <BotAvatar
                    color={activeWhiteBot.userBotProfile.avatarColor}
                    customFigure={activeWhiteBot.userBotProfile.customFigure}
                    className="w-8 h-8"
                  />
                ) : (
                  <span
                    className="w-8 h-8 rounded-lg font-mono font-bold text-xs flex items-center justify-center text-slate-950 shrink-0"
                    style={{ backgroundColor: activeWhiteBot.colorHex }}
                  >
                    {activeWhiteBot.mTag}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    Hvit:{' '}
                    {activeWhiteBot.isUserBot
                      ? `${activeWhiteBot.name} [Hjerne: ${activeWhiteBot.attachedBrainMTag || 'M0'}]`
                      : `${activeWhiteBot.mTag} (${activeWhiteBot.optimizerSteps} Adam-steg)`}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Tildelt Rating {activeWhiteBot.initialLabElo}
                  </div>
                </div>
              </div>
              {activeMatch?.result && (
                <span className="text-sm font-mono font-bold text-amber-400 tabular-nums">
                  {activeMatch.result === '1-0' ? '1' : activeMatch.result === '1/2-1/2' ? '½' : '0'}
                </span>
              )}
            </div>

            {/* 1-Ply Neural Value Telemetry & Move Replay Scrubber */}
            <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!activeMatch || activeMatch.moves.length === 0}
                    onClick={() => setViewingMoveIndex(-1)}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!activeMatch || displayed5x5.moveIdx < 0}
                    onClick={() =>
                      setViewingMoveIndex(Math.max(-1, displayed5x5.moveIdx - 1))
                    }
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={
                      !activeMatch ||
                      displayed5x5.moveIdx >= activeMatch.moves.length - 1
                    }
                    onClick={() =>
                      setViewingMoveIndex(
                        Math.min(
                          (activeMatch?.moves.length || 1) - 1,
                          displayed5x5.moveIdx + 1
                        )
                      )
                    }
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!activeMatch || activeMatch.moves.length === 0}
                    onClick={() => setViewingMoveIndex(null)}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>

                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  Trekk {displayed5x5.plyCount} / {activeMatch?.moves.length || 0} (maks {MAX_TOURNAMENT_MOVES}) · V(s) ={' '}
                  <span className="text-sky-400 font-semibold">
                    {displayed5x5.valueScore >= 0
                      ? `+${displayed5x5.valueScore.toFixed(3)}`
                      : displayed5x5.valueScore.toFixed(3)}
                  </span>
                </span>
              </div>

              {activeMatch && activeMatch.moves.length > 0 ? (
                <div className="flex items-center gap-1.5 overflow-x-auto py-1 text-xs font-mono">
                  {activeMatch.moves.map((mv, idx) => {
                    const isCurrent = idx === displayed5x5.moveIdx;
                    const moveNo = Math.floor(idx / 2) + 1;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setViewingMoveIndex(idx)}
                        className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isCurrent
                            ? 'bg-amber-400 text-slate-950 font-bold'
                            : 'text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {idx % 2 === 0 ? `${moveNo}.${mv.uci}` : mv.uci}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-slate-500 py-1 text-center">
                  Ingen trekk spilt i dette {boardFormat}-partiet ennå.
                </div>
              )}
            </div>
          </div>
        )}

        {/* RIGHT COLUMN: Standings, Strength Verification, Cross-Table & Rounds */}
        <div className={`${showVisualBoard ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col gap-4`}>
          <div className="flex items-center gap-1 bg-slate-900/90 p-1.5 rounded-xl border border-slate-800 overflow-x-auto">
            <button
              type="button"
              onClick={() => setRightPanelTab('standings')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                rightPanelTab === 'standings'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Nåværende stilling ({numBots} deltakere · {boardFormat})</span>
            </button>

            <button
              type="button"
              onClick={() => setRightPanelTab('verification')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                rightPanelTab === 'verification'
                  ? 'bg-sky-400 text-slate-950 font-bold'
                  : 'text-sky-300 hover:text-white'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Styrkeverifikasjon</span>
            </button>

            <button
              type="button"
              onClick={() => setRightPanelTab('crosstable')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                rightPanelTab === 'crosstable'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Krysstabell ({numBots}×{numBots})</span>
            </button>

            <button
              type="button"
              onClick={() => setRightPanelTab('rounds')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                rightPanelTab === 'rounds'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Runder (1–{totalRounds} · {boardsPerRound} bord/runde)</span>
            </button>

            <button
              type="button"
              onClick={() => setRightPanelTab('roster')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                rightPanelTab === 'roster'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Valgte deltakere ({numBots})</span>
            </button>
          </div>

          {/* TAB 1: STANDINGS */}
          {rightPanelTab === 'standings' && (
            <div className="flex flex-col gap-4">
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-400" />
                      <span>
                        Nåværende stilling ({boardFormat}) — Tildelt Rating vs. Faktisk Spillestyrke (Turn-Elo)
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Seier = 1,0 poeng · Remis (inkl. {MAX_TOURNAMENT_MOVES} trekk nådd) = 0,5 poeng · Tap = 0,0 poeng ({gamesPerBot} kamper per deltaker)
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Sorting controls for Standings Table */}
                    <div className="flex flex-wrap items-center gap-1 bg-slate-950 border border-slate-800 p-1 rounded-lg">
                      <span className="text-[11px] text-slate-400 px-1.5">Sorter tabell:</span>
                      <button
                        type="button"
                        onClick={() =>
                          setStandingsSortMode((prev) =>
                            prev === 'turn_elo_desc' ? 'turn_elo_asc' : 'turn_elo_desc'
                          )
                        }
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                          standingsSortMode === 'turn_elo_desc' ||
                          standingsSortMode === 'turn_elo_asc'
                            ? 'bg-sky-400 text-slate-950 font-bold'
                            : 'text-slate-300 hover:text-white bg-slate-900'
                        }`}
                      >
                        Faktisk styrke (Turn-Elo) {standingsSortMode === 'turn_elo_asc' ? '↑' : '↓'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setStandingsSortMode('points_desc')}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                          standingsSortMode === 'points_desc'
                            ? 'bg-amber-400 text-slate-950 font-bold'
                            : 'text-slate-300 hover:text-white bg-slate-900'
                        }`}
                      >
                        Poengsum ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => setStandingsSortMode('initial_elo_desc')}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                          standingsSortMode === 'initial_elo_desc'
                            ? 'bg-emerald-400 text-slate-950 font-bold'
                            : 'text-slate-300 hover:text-white bg-slate-900'
                        }`}
                      >
                        Tildelt rating ↓
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setStandingsSortMode((prev) =>
                            prev === 'gen_desc' ? 'gen_asc' : 'gen_desc'
                          )
                        }
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                          standingsSortMode === 'gen_desc' || standingsSortMode === 'gen_asc'
                            ? 'bg-purple-400 text-slate-950 font-bold'
                            : 'text-slate-300 hover:text-white bg-slate-900'
                        }`}
                      >
                        Generasjon {standingsSortMode === 'gen_asc' ? '↑' : '↓'}
                      </button>
                    </div>

                    {onTrainBotInLab && highestRatedStandingRow && !highestRatedStandingRow.bot.isUserBot && (
                      <button
                        type="button"
                        onClick={() =>
                          onTrainBotInLab(
                            highestRatedStandingRow.bot.id,
                            highestRatedStandingRow.bot.id
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-500/20 cursor-pointer"
                        title="Åpner 5×5 Treningslab og setter botten med høyest turneringsrating som både lærende kandidat og frossen motstander"
                      >
                        <Cpu className="w-3.5 h-3.5" />
                        <span>
                          Tren høyest rangerte ({highestRatedStandingRow.bot.mTag} ·{' '}
                          {highestRatedStandingRow.tournamentElo} Elo) i Lab →
                        </span>
                      </button>
                    )}

                    {boardFormat === '5x5' && (
                      <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 p-1 rounded-lg">
                        <span className="text-[11px] text-slate-400 px-1.5">Turneringstrening:</span>
                        <button
                          type="button"
                          onClick={() => handleSetAllBotsTraining(true)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                            trainingEnabledBotIds.length === participantBots.length
                              ? 'bg-emerald-400 text-slate-950 font-bold'
                              : 'text-slate-300 hover:text-white bg-slate-900'
                          }`}
                        >
                          PÅ for alle
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetAllBotsTraining(false)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                            trainingEnabledBotIds.length === 0
                              ? 'bg-slate-700 text-white font-bold'
                              : 'text-slate-400 hover:text-white bg-slate-900'
                          }`}
                        >
                          AV for alle
                        </button>
                      </div>
                    )}
                    <span className="text-xs font-mono text-slate-300 bg-slate-950 border border-slate-800 px-2.5 py-1 rounded-lg">
                      Spilte partier: <strong className="text-amber-400">{completedCount}</strong> / {totalCount}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-[11px] font-semibold text-slate-300 bg-slate-950/70">
                        <th className="py-2.5 px-3 w-14">Stilling</th>
                        <th
                          onClick={() =>
                            setStandingsSortMode((prev) =>
                              prev === 'gen_desc' ? 'gen_asc' : 'gen_desc'
                            )
                          }
                          className="py-2.5 px-3 cursor-pointer hover:text-white select-none"
                          title="Klikk for å sortere på generasjon"
                        >
                          Valgt Deltaker & Aktiv Hjerne{' '}
                          {standingsSortMode === 'gen_desc'
                            ? '↓'
                            : standingsSortMode === 'gen_asc'
                            ? '↑'
                            : ''}
                        </th>
                        <th className="py-2.5 px-2 text-center font-mono">Trening / Hjernekilde</th>
                        <th className="py-2.5 px-2 text-center font-mono">Spilte kamper</th>
                        <th className="py-2.5 px-2 text-center font-mono text-emerald-400">Seire</th>
                        <th className="py-2.5 px-2 text-center font-mono text-amber-300">Remis</th>
                        <th className="py-2.5 px-2 text-center font-mono text-rose-400">Tap</th>
                        <th
                          onClick={() => setStandingsSortMode('initial_elo_desc')}
                          className="py-2.5 px-2 text-right font-mono text-amber-300 cursor-pointer hover:text-white select-none"
                          title="Tildelt rating fra GenM-hjernen / profilen"
                        >
                          Tildelt Rating (Hjerne) {standingsSortMode === 'initial_elo_desc' ? '↓' : ''}
                        </th>
                        <th className="py-2.5 px-2 text-center font-mono text-slate-400">
                          Erfaring (K)
                        </th>
                        <th
                          onClick={() =>
                            setStandingsSortMode((prev) =>
                              prev === 'turn_elo_desc' ? 'turn_elo_asc' : 'turn_elo_desc'
                            )
                          }
                          className="py-2.5 px-2.5 text-right font-mono text-sky-300 cursor-pointer hover:text-sky-200 select-none"
                          title="Faktisk målt spillestyrke i turneringen (Turn-Elo og skåringsprosent)"
                        >
                          Faktisk Spillestyrke (Turn-Elo){' '}
                          {standingsSortMode === 'turn_elo_desc'
                            ? '↓'
                            : standingsSortMode === 'turn_elo_asc'
                            ? '↑'
                            : ''}
                        </th>
                        <th className="py-2.5 px-2.5 text-center font-mono">
                          Lagringsfilter (Partall & Unik)
                        </th>
                        <th
                          onClick={() => setStandingsSortMode('points_desc')}
                          className="py-2.5 px-3.5 text-right font-mono text-amber-400 cursor-pointer hover:text-amber-300 select-none"
                          title="Klikk for å sortere på poengsum"
                        >
                          Poengsum {standingsSortMode === 'points_desc' ? '↓' : ''}
                        </th>
                        {onTrainBotInLab && (
                          <th className="py-2.5 px-2.5 text-right font-mono text-emerald-300">
                            Videre trening
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-xs">
                      {displayedStandings.map((row, idx) => {
                        const rankNum = idx + 1;
                        const rankBadgeStyle =
                          rankNum === 1
                            ? 'bg-amber-400/20 text-amber-300 border-amber-400/40'
                            : rankNum === 2
                            ? 'bg-slate-300/20 text-slate-200 border-slate-400/40'
                            : rankNum === 3
                            ? 'bg-amber-700/25 text-amber-400 border-amber-600/40'
                            : 'bg-slate-900 text-slate-400 border-slate-800';
                        const isPlayingNow =
                          isAutoPlaying &&
                          activeMatch &&
                          activeMatch.status !== 'completed' &&
                          (activeMatch.whiteBotId === row.bot.id ||
                            activeMatch.blackBotId === row.bot.id);

                        const isTraining = trainingEnabledBotIds.includes(row.bot.id);
                        const trainSess = trainingSessionsRef.current.get(row.bot.id);
                        const nextVarPreview = getNextVariantInfo(labBots, row.bot);
                        const saveEligibility = ratingSaveEligibilityByBotId.get(row.bot.id);
                        const scorePct =
                          row.played > 0 ? Math.round((row.points / row.played) * 100) : 0;

                        return (
                          <tr
                            key={row.bot.id}
                            className={`transition-colors ${
                              isPlayingNow
                                ? 'bg-amber-400/10 hover:bg-amber-400/15'
                                : row.bot.isUserBot
                                ? 'bg-purple-950/15 hover:bg-purple-900/25'
                                : 'hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-2.5 px-3 font-mono font-bold tabular-nums">
                              <span
                                className={`inline-flex items-center justify-center w-7 h-6 rounded-md border text-xs ${rankBadgeStyle}`}
                              >
                                #{rankNum}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2.5">
                                {row.bot.isUserBot && row.bot.userBotProfile ? (
                                  <BotAvatar
                                    color={row.bot.userBotProfile.avatarColor}
                                    customFigure={row.bot.userBotProfile.customFigure}
                                    className="w-7 h-7"
                                  />
                                ) : (
                                  <span
                                    className="w-7 h-7 rounded-lg font-mono font-bold text-xs flex items-center justify-center text-slate-950 shrink-0"
                                    style={{ backgroundColor: row.bot.colorHex }}
                                  >
                                    {row.bot.mTag}
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <div className="font-bold text-white truncate flex items-center gap-1.5">
                                    <span>
                                      {row.bot.isUserBot
                                        ? row.bot.name
                                        : `Generasjon ${row.bot.mTag}`}
                                    </span>
                                    {row.bot.isUserBot && (
                                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-500/25 text-purple-200 border border-purple-400/40">
                                        Mine botter · Hjerne: {row.bot.attachedBrainMTag || 'M0'}
                                      </span>
                                    )}
                                    {!row.bot.isUserBot && row.bot.isTournamentTrainedVariant && (
                                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-300 border border-purple-400/30">
                                        Variant
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-400 truncate">
                                    {row.bot.optimizerSteps} Adam-steg · #{row.bot.weightsChecksum} ·{' '}
                                    {row.priorFormatGames} tidligere kamper
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono">
                              {row.bot.isUserBot ? (
                                <span className="px-2 py-1 rounded-lg text-[11px] font-bold bg-purple-500/15 border border-purple-400/30 text-purple-200">
                                  Kopi av {row.bot.attachedBrainMTag || 'M0'}
                                </span>
                              ) : boardFormat !== '5x5' ? (
                                <span className="text-[11px] text-slate-500">
                                  Kun 5×5
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleToggleBotTraining(row.bot.id)}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                                    isTraining
                                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                      : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                                  }`}
                                  title={`Bruk turneringen som trening for ${row.bot.mTag} og opprett variant ${nextVarPreview.mTag}`}
                                >
                                  {isTraining ? (
                                    <span>
                                      Trener → {nextVarPreview.mTag}
                                      {trainSess && trainSess.addedSteps > 0
                                        ? ` (+${trainSess.addedSteps})`
                                        : ''}
                                    </span>
                                  ) : (
                                    <span>AV (→ {nextVarPreview.mTag})</span>
                                  )}
                                </button>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                              <span className="font-bold text-white">{row.played}</span>
                              <span className="text-slate-500"> / {gamesPerBot}</span>
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                              <span className="inline-block min-w-[2rem] py-0.5 px-1.5 rounded bg-emerald-500/10 text-emerald-400 font-bold">
                                {row.wins}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                              <span className="inline-block min-w-[2rem] py-0.5 px-1.5 rounded bg-amber-500/10 text-amber-300 font-semibold">
                                {row.draws}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                              <span className="inline-block min-w-[2rem] py-0.5 px-1.5 rounded bg-rose-500/10 text-rose-400 font-bold">
                                {row.losses}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-300 font-bold">
                              {row.initialElo}
                            </td>
                            <td
                              className="py-2.5 px-2 text-center font-mono tabular-nums text-[11px] text-slate-400"
                              title={`${row.priorFormatGames} tidligere + ${row.played} i denne turneringen = ${row.totalFormatGames} kamper i dette formatet (K-faktor = ${row.currentKFactor})`}
                            >
                              <span className="text-slate-300">{row.totalFormatGames}k</span>{' '}
                              <span className="text-slate-500">(K={row.currentKFactor})</span>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                              <span className="inline-block px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 font-bold text-sky-300">
                                {row.tournamentElo}
                              </span>{' '}
                              <span
                                className={
                                  row.eloDelta > 0
                                    ? 'text-emerald-400 font-semibold'
                                    : row.eloDelta < 0
                                    ? 'text-rose-400 font-semibold'
                                    : 'text-slate-500'
                                }
                              >
                                ({row.eloDelta >= 0 ? `+${row.eloDelta}` : row.eloDelta})
                              </span>
                              {row.played > 0 && (
                                <span className="ml-1.5 text-[10px] text-slate-400">
                                  · {scorePct}%
                                </span>
                              )}
                            </td>
                            <td
                              className="py-2.5 px-2.5 text-center font-mono text-[11px]"
                              title={saveEligibility?.reason}
                            >
                              {row.bot.isUserBot ? (
                                <span className="inline-block px-2 py-0.5 rounded bg-purple-500/15 border border-purple-400/30 text-purple-200">
                                  Lagrer målt Turn-Elo
                                </span>
                              ) : row.played === 0 ? (
                                <span className="text-slate-500">Venter</span>
                              ) : saveEligibility?.eligible ? (
                                <span className="inline-block px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-bold">
                                  ✓ Partall & Ledig ({row.tournamentElo})
                                </span>
                              ) : !saveEligibility?.isEven ? (
                                <span className="inline-block px-2 py-0.5 rounded bg-rose-500/15 border border-rose-400/30 text-rose-300">
                                  ✕ Oddetall ({row.tournamentElo})
                                </span>
                              ) : (
                                <span className="inline-block px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-300">
                                  ✕ Opptatt ({saveEligibility?.occupiedByBot?.mTag || row.tournamentElo})
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono tabular-nums">
                              <span className="inline-block px-2 py-0.5 rounded-lg bg-amber-400/15 border border-amber-400/30 font-bold text-sm text-amber-300">
                                {row.points.toFixed(1)} p
                              </span>
                            </td>
                            {onTrainBotInLab && (
                              <td className="py-2.5 px-2.5 text-right font-mono">
                                {row.bot.isUserBot ? (
                                  <span className="text-[11px] text-purple-300">
                                    Oppgrader i panel ↑
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onTrainBotInLab(row.bot.id, row.bot.id)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                                      highestRatedStandingRow?.bot.id === row.bot.id
                                        ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow'
                                        : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300'
                                    }`}
                                    title={`Velg ${row.bot.mTag} (${row.tournamentElo} Elo) som kandidat og frossen motstander i 5×5 Treningslab`}
                                  >
                                    {highestRatedStandingRow?.bot.id === row.bot.id
                                      ? '★ Tren #1 i Lab'
                                      : 'Tren i Lab →'}
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-800 bg-slate-950/80 text-[11px] font-mono text-slate-400">
                        <td className="py-2 px-3 font-bold text-slate-300" colSpan={2}>
                          Totalt ({numBots} valgte deltakere · {boardFormat})
                        </td>
                        <td className="py-2 px-2 text-center text-emerald-300">
                          {trainingEnabledBotIds.length} trener
                        </td>
                        <td className="py-2 px-2 text-center text-slate-300 font-semibold">
                          {completedCount} / {totalCount} partier
                        </td>
                        <td className="py-2 px-2 text-center text-emerald-400 font-semibold">
                          {standings.reduce((acc, r) => acc + r.wins, 0)}
                        </td>
                        <td className="py-2 px-2 text-center text-amber-300 font-semibold">
                          {standings.reduce((acc, r) => acc + r.draws, 0)}
                        </td>
                        <td className="py-2 px-2 text-center text-rose-400 font-semibold">
                          {standings.reduce((acc, r) => acc + r.losses, 0)}
                        </td>
                        <td className="py-2 px-2 text-right text-amber-300">
                          Tildelt rating
                        </td>
                        <td className="py-2 px-2 text-center text-slate-400">
                          K=20→14→10→8
                        </td>
                        <td className="py-2 px-2.5 text-right text-sky-300 font-bold">
                          Spenn: {ratingCalibration.observedMinTurnElo}–{ratingCalibration.observedMaxTurnElo}
                        </td>
                        <td className="py-2 px-2.5 text-center text-emerald-400 font-bold">
                          {
                            Array.from(ratingSaveEligibilityByBotId.values()).filter(
                              (e) => e.eligible
                            ).length
                          }{' '}
                          godkjent (partall & unik)
                        </td>
                        <td className="py-2 px-3.5 text-right text-amber-400 font-bold">
                          {standings.reduce((acc, r) => acc + r.points, 0).toFixed(1)} p
                        </td>
                        {onTrainBotInLab && (
                          <td className="py-2 px-2.5 text-right text-emerald-300">
                            {highestRatedStandingRow
                              ? `Høyest: ${highestRatedStandingRow.bot.mTag}`
                              : '—'}
                          </td>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* POST-TOURNAMENT ELO UPDATE & VARIANT CREATION PANEL WITH EVEN/UNIQUE FILTER */}
                <div className="p-4 bg-slate-950/90 border-t border-slate-800 flex flex-col gap-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                        <TrendingUp className="w-4 h-4 text-emerald-400" />
                        <span>
                          Lagre turneringsresultat (Filter: Kun partalls-rating & ikke allerede i bot-arkivet)
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 font-mono">
                        Kun botter som ender på et partall (delelig med 2) som ikke allerede er okkupert i listen over lagrede botter blir godkjent for lagring.
                      </p>
                      <label className="inline-flex items-center gap-2 text-xs text-emerald-300 font-medium cursor-pointer select-none pt-0.5">
                        <input
                          type="checkbox"
                          checked={onlySaveEvenUniqueRatings}
                          onChange={(e) => setOnlySaveEvenUniqueRatings(e.target.checked)}
                          className="rounded border-slate-700 bg-slate-900 text-emerald-400 focus:ring-emerald-400"
                        />
                        <span>
                          Krev at ny rating er et partall (delelig med 2) og ikke allerede eksisterer i bot-arkivet
                        </span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleUpdateRatingsFromTournamentResult}
                        disabled={completedCount === 0}
                        className={`px-4 py-2.5 rounded-xl text-xs font-bold shadow-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                          completedCount > 0
                            ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-emerald-500/20'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          Oppdater rating etter turnering (
                          {
                            Array.from(ratingSaveEligibilityByBotId.values()).filter(
                              (e) => e.eligible
                            ).length
                          }{' '}
                          godkjente)
                        </span>
                      </button>

                      {trainingEnabledBotIds.length > 0 && (
                        <button
                          type="button"
                          onClick={handleSaveTrainedVariants}
                          disabled={completedCount === 0}
                          className={`px-4 py-2.5 rounded-xl text-xs font-bold shadow-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                            completedCount > 0
                              ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-400/20'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <Zap className="w-4 h-4" />
                          <span>
                            Lagre treningsvarianter (
                            {trainedVariantCandidates.filter((c) => c.eligible).length} /{' '}
                            {trainedVariantCandidates.length} godkjente)
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowFullCalibrationTable((prev) => !prev)}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {showFullCalibrationTable
                          ? 'Skjul detaljer / 100–300 grunnkalibrering'
                          : 'Detaljer / 100–300 grunnkalibrering'}
                      </button>
                    </div>
                  </div>

                  {/* Preview of trained variants (e.g. M21.1, M21.2) when training is enabled */}
                  {trainedVariantCandidates.length > 0 && (
                    <div className="rounded-xl border border-amber-400/30 bg-slate-900/90 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-amber-300">
                          Kandidater til nye treningsvarianter ({trainedVariantCandidates.length} valgt for trening):
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          Kun varianter på ledig partalls-rating lagres i bot-arkivet
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        {trainedVariantCandidates.map((cand) => (
                          <div
                            key={cand.sourceBot.id}
                            className={`rounded-lg border p-2 text-xs font-mono flex flex-col gap-1 ${
                              cand.eligible
                                ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-200'
                                : 'bg-slate-950/80 border-slate-800 text-slate-400'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-white">
                                {cand.sourceBot.mTag} → {cand.proposedMTag}
                              </span>
                              <span className="text-sky-300 font-bold">
                                Rating {cand.finalRating}
                              </span>
                            </div>
                            <div className="text-[10px] flex items-center justify-between">
                              <span>+{cand.addedSteps} Adam-steg ({cand.trainedGames}k)</span>
                              <span
                                className={
                                  cand.eligible ? 'text-emerald-400 font-bold' : 'text-rose-400'
                                }
                              >
                                {cand.eligible ? '✓ Godkjent' : '✕ Avvist'}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate" title={cand.reason}>
                              {cand.reason}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {calibrationSavedMsg && (
                    <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>{calibrationSavedMsg}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={onOpenLabBotsManager}
                          className="px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Se oppdaterte Treningsbotter →
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalibrationSavedMsg(null)}
                          className="text-slate-400 hover:text-white text-xs cursor-pointer"
                        >
                          Lukk
                        </button>
                      </div>
                    </div>
                  )}

                  {showFullCalibrationTable && (
                    <div className="mt-1 rounded-xl border border-slate-800 bg-slate-900/90 overflow-hidden">
                      <div className="px-3.5 py-2 bg-slate-950 border-b border-slate-800 flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-200">
                          Utregning av oppdatert profilrating for alle {ratingCalibration.previewRows.length} botter (M0–M22)
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          Snitt steg: +{ratingCalibration.avgStepPerGeneration} ratingpoeng per generasjon
                        </span>
                      </div>
                      <div className="max-h-72 overflow-y-auto">
                        <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                          <thead className="bg-slate-950/80 text-slate-400 text-[11px] border-b border-slate-800 sticky top-0">
                            <tr>
                              <th className="py-2 px-3">Bot</th>
                              <th className="py-2 px-2">Rolle</th>
                              <th className="py-2 px-2 text-right">Start-rating (Profil)</th>
                              <th className="py-2 px-2 text-right">Målt Turn-Elo</th>
                              <th className="py-2 px-2 text-right text-amber-300">Direkte (Turn-Elo)</th>
                              <th className="py-2 px-2 text-right text-sky-300">Norm (100–300)</th>
                              <th className="py-2 px-2 text-right text-emerald-400">Sprang (ΔGen)</th>
                              <th className="py-2 px-3">Utregning / Formel</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {ratingCalibration.previewRows.map((pRow) => (
                              <tr
                                key={pRow.botId}
                                className={
                                  pRow.inTournament
                                    ? 'bg-sky-500/10 hover:bg-sky-500/15'
                                    : 'hover:bg-slate-800/40'
                                }
                              >
                                <td className="py-1.5 px-3 font-bold text-white">{pRow.mTag}</td>
                                <td className="py-1.5 px-2 font-sans text-[11px]">
                                  {pRow.inTournament ? (
                                    <span className="text-amber-300 font-semibold">I turnering ({numBots})</span>
                                  ) : (
                                    <span className="text-slate-400">Ikke i turnering</span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right text-slate-300 font-semibold">
                                  {pRow.oldRating}
                                </td>
                                <td className="py-1.5 px-2 text-right text-slate-200">
                                  {pRow.measuredTournamentElo !== null
                                    ? pRow.measuredTournamentElo
                                    : '—'}
                                </td>
                                <td
                                  className={`py-1.5 px-2 text-right font-bold ${
                                    calibrationMode === 'direct_centered_200'
                                      ? 'text-amber-300 underline'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {pRow.newRatingDirect}
                                </td>
                                <td
                                  className={`py-1.5 px-2 text-right font-bold ${
                                    calibrationMode === 'normalized_100_300'
                                      ? 'text-sky-300 underline'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {pRow.newRatingNormalized}
                                </td>
                                <td className="py-1.5 px-2 text-right text-emerald-400">
                                  {pRow.stepFromPrevGen >= 0
                                    ? `+${pRow.stepFromPrevGen}`
                                    : pRow.stepFromPrevGen}
                                </td>
                                <td className="py-1.5 px-3 text-[11px] text-slate-300">
                                  {pRow.formulaText}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Active Round Matches Strip (Up to 8 simultaneous boards per round) */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-white">
                      Kamper i Runde {selectedRoundTab} ({boardsPerRound} partier samtidig)
                    </h3>
                    <button
                      type="button"
                      onClick={() => handleSimulateRound(selectedRoundTab)}
                      className="px-2.5 py-1 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-300 text-xs font-semibold cursor-pointer"
                    >
                      Kjør alle {boardsPerRound} partier i Runde {selectedRoundTab} nå
                    </button>
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-1">
                    {Array.from({ length: totalRounds }, (_, i) => i + 1).map((rNum) => (
                      <button
                        key={rNum}
                        type="button"
                        onClick={() => setSelectedRoundTab(rNum)}
                        className={`px-2 py-1 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer shrink-0 ${
                          selectedRoundTab === rNum
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                        }`}
                      >
                        R{rNum}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {matches
                    .filter((m) => m.round === selectedRoundTab)
                    .map((match) => {
                      const wBot = botById.get(match.whiteBotId) || participantBots[0];
                      const bBot = botById.get(match.blackBotId) || participantBots[1];
                      const isSelected = match.id === activeMatchId;
                      return (
                        <div
                          key={match.id}
                          onClick={() => {
                            setActiveMatchId(match.id);
                            setViewingMoveIndex(null);
                          }}
                          className={`rounded-xl border p-3 flex flex-col justify-between gap-2 transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-slate-950 border-amber-400/70 ring-1 ring-amber-400/30'
                              : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 border-b border-slate-800/80 pb-1">
                            <span>Bord #{match.boardNumber}</span>
                            <span>
                              {match.moves.length > 0
                                ? `${match.moves.length}/${MAX_TOURNAMENT_MOVES} trekk`
                                : `Maks ${MAX_TOURNAMENT_MOVES} trekk`}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-col gap-1 min-w-0 flex-1 font-mono text-xs">
                              <div className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-xs bg-white inline-block shrink-0" />
                                <span className="font-bold text-white">{wBot?.mTag}</span>
                                <span className="text-slate-400 text-[10px]">
                                  ({wBot?.initialLabElo})
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-xs bg-slate-700 border border-slate-500 inline-block shrink-0" />
                                <span className="font-bold text-slate-200">{bBot?.mTag}</span>
                                <span className="text-slate-400 text-[10px]">
                                  ({bBot?.initialLabElo})
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              {match.status === 'completed' ? (
                                <>
                                  <span className="text-xs font-mono font-bold text-amber-400 tabular-nums">
                                    {match.result}
                                  </span>
                                  <span className="text-[10px] text-slate-400 text-right">
                                    {match.reason}
                                  </span>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSimulateSingleMatch(match.id);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
                                >
                                  Spill nå
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: STRENGTH VERIFICATION */}
          {rightPanelTab === 'verification' && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl flex flex-col gap-4">
              <div className="border-b border-slate-800 pb-3">
                <h2 className="text-sm font-bold text-white">
                  Dobbelsjekk av spillestyrke: Slår nyere generasjoner eldre generasjoner?
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tabellen er sortert i treningsrekkefølge og viser hvordan hver generasjon presterer mot alle eldre generasjoner (<span className="font-mono text-slate-200">M_0 … M_&#123;k-1&#125;</span>) samt direkte mot laveste generasjon i turneringen (<span className="font-mono text-slate-200">{participantBots[0]?.mTag}</span>).
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400 bg-slate-950/50 font-mono">
                      <th className="py-2.5 px-3">Generasjon</th>
                      <th className="py-2.5 px-2 text-right">Adam-steg</th>
                      <th className="py-2.5 px-2 text-right">Probe-test</th>
                      <th className="py-2.5 px-2.5 text-center">Mot eldre (S-R-T)</th>
                      <th className="py-2.5 px-2.5 text-right">Seier% mot eldre</th>
                      <th className="py-2.5 px-2.5 text-right">Mot {participantBots[0]?.mTag || 'M0'}</th>
                      <th className="py-2.5 px-3 text-right">Turn-Elo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {[...standings]
                      .sort((a, b) => a.bot.generationIndex - b.bot.generationIndex)
                      .map((row) => {
                        const winRateOlder = row.vsOlderDecidedWinRate;
                        const isLowestGen =
                          row.bot.generationIndex === participantBots[0]?.generationIndex;
                        return (
                          <tr key={row.bot.id} className="hover:bg-slate-800/30">
                            <td className="py-2.5 px-3 font-sans">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-6 h-6 rounded-md font-mono font-bold text-xs flex items-center justify-center text-slate-950"
                                  style={{ backgroundColor: row.bot.colorHex }}
                                >
                                  {row.bot.mTag}
                                </span>
                                <span className="font-bold text-white">{row.bot.mTag}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-slate-300">
                              {row.bot.optimizerSteps}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-emerald-400">
                              {Math.round(row.bot.holdOutProbeScore * 100)}%
                            </td>
                            <td className="py-2.5 px-2.5 text-center tabular-nums text-slate-300">
                              {isLowestGen
                                ? 'Startmodell'
                                : `${row.vsOlderWins}-${row.vsOlderDraws}-${row.vsOlderLosses}`}
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums">
                              {winRateOlder !== null ? (
                                <span
                                  className={
                                    winRateOlder >= 0.55
                                      ? 'text-emerald-400 font-bold'
                                      : winRateOlder >= 0.5
                                      ? 'text-amber-300'
                                      : 'text-rose-400'
                                  }
                                >
                                  {Math.round(winRateOlder * 100)}%
                                </span>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums text-amber-300">
                              {isLowestGen
                                ? '—'
                                : `${row.vsM0Points.toFixed(1)} / ${row.vsM0Games}`}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold tabular-nums text-white">
                              {row.tournamentElo}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: N×N CROSS-TABLE */}
          {rightPanelTab === 'crosstable' && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl flex flex-col gap-3">
              <div className="pb-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    {numBots}×{numBots} Krysstabell (Innbyrdes resultater — alle møter alle som Hvit & Sort)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Klikk på et resultat for å åpne og inspisere partiet på 5×5-brettet.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 px-2 text-left">Modell</th>
                      {participantBots.map((colBot) => (
                        <th key={colBot.id} className="py-2 px-1 text-center">
                          <span
                            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded text-slate-950 font-bold text-[10px]"
                            style={{ backgroundColor: colBot.colorHex }}
                          >
                            {colBot.mTag}
                          </span>
                        </th>
                      ))}
                      <th className="py-2 px-2 text-right">Poeng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {participantBots.map((rowBot, rIdx) => {
                      const rowStanding = standings.find((s) => s.bot.id === rowBot.id);
                      return (
                        <tr key={rowBot.id} className="hover:bg-slate-800/30">
                          <td className="py-2 px-2 font-bold text-white whitespace-nowrap">
                            {rowBot.mTag}{' '}
                            <span className="text-[10px] text-slate-400 font-normal">
                              ({rowBot.initialLabElo})
                            </span>
                          </td>
                          {participantBots.map((colBot, cIdx) => {
                            if (rIdx === cIdx) {
                              return (
                                <td
                                  key={colBot.id}
                                  className="py-2 px-1 bg-slate-950/90 text-center text-slate-700"
                                >
                                  —
                                </td>
                              );
                            }

                            const asWhite =
                              crossTableMap.get(`${rowBot.id}__${colBot.id}`) || [];
                            const asBlack =
                              crossTableMap.get(`${colBot.id}__${rowBot.id}`) || [];
                            const pairMatches = [...asWhite, ...asBlack].sort(
                              (a, b) => a.round - b.round
                            );

                            return (
                              <td key={colBot.id} className="py-1.5 px-1 text-center">
                                <div className="flex flex-wrap items-center justify-center gap-0.5">
                                  {pairMatches.map((m) => {
                                    const isRowWhite = m.whiteBotId === rowBot.id;
                                    let scoreText = '·';
                                    let colorClass = 'text-slate-500';
                                    if (m.status === 'completed' && m.result) {
                                      if (m.result === '1/2-1/2') {
                                        scoreText = '½';
                                        colorClass = 'text-amber-300 font-bold';
                                      } else if (
                                        (m.result === '1-0' && isRowWhite) ||
                                        (m.result === '0-1' && !isRowWhite)
                                      ) {
                                        scoreText = '1';
                                        colorClass = 'text-emerald-400 font-bold';
                                      } else {
                                        scoreText = '0';
                                        colorClass = 'text-rose-400 font-bold';
                                      }
                                    }
                                    return (
                                      <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => {
                                          setActiveMatchId(m.id);
                                          setViewingMoveIndex(null);
                                          setShowVisualBoard(true);
                                        }}
                                        className={`w-5 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[10px] tabular-nums cursor-pointer ${colorClass}`}
                                        title={`Runde ${m.round}: ${
                                          isRowWhite ? rowBot.mTag : colBot.mTag
                                        } (Hvit) vs ${
                                          isRowWhite ? colBot.mTag : rowBot.mTag
                                        } (Svart)${m.reason ? ` · ${m.reason}` : ''}`}
                                      >
                                        {scoreText}
                                      </button>
                                    );
                                  })}
                                </div>
                              </td>
                            );
                          })}
                          <td className="py-2 px-2 text-right font-bold text-amber-400 tabular-nums">
                            {rowStanding ? rowStanding.points.toFixed(1) : '0.0'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: ALL ROUNDS */}
          {rightPanelTab === 'rounds' && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl flex flex-col gap-4 max-h-[640px] overflow-y-auto">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <h2 className="text-sm font-bold text-white">
                  Alle {totalRounds} runder ({totalCount} partier · {boardsPerRound} partier samtidig per runde)
                </h2>
                <span className="text-xs text-slate-400">
                  Klikk på et parti for å åpne det på 5×5-brettet
                </span>
              </div>

              <div className="space-y-3">
                {Array.from({ length: totalRounds }, (_, i) => i + 1).map((rNum) => {
                  const roundMatches = matches.filter((m) => m.round === rNum);
                  const allDone = roundMatches.every((m) => m.status === 'completed');
                  return (
                    <div
                      key={rNum}
                      className="bg-slate-950/60 border border-slate-800/90 rounded-xl p-3"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-white">
                            Runde {rNum} ({roundMatches.length} bord samtidig)
                          </span>
                          {allDone && (
                            <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              Ferdig
                            </span>
                          )}
                        </div>
                        {!allDone && (
                          <button
                            type="button"
                            onClick={() => handleSimulateRound(rNum)}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-300 cursor-pointer"
                          >
                            Simuler Runde {rNum} ({roundMatches.length} bord)
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        {roundMatches.map((m) => {
                          const wBot = botById.get(m.whiteBotId) || participantBots[0];
                          const bBot = botById.get(m.blackBotId) || participantBots[1];
                          return (
                            <div
                              key={m.id}
                              onClick={() => {
                                setActiveMatchId(m.id);
                                setViewingMoveIndex(null);
                                setShowVisualBoard(true);
                              }}
                              className={`p-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer font-mono text-xs ${
                                m.id === activeMatchId
                                  ? 'bg-slate-900 border-amber-400/70'
                                  : 'bg-slate-900/50 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="text-slate-500 text-[10px]">B{m.boardNumber}</span>
                                <span className="text-white font-bold">{wBot?.mTag}</span>
                                <span className="text-slate-500">vs</span>
                                <span className="text-slate-300 font-bold">{bBot?.mTag}</span>
                              </div>
                              <div>
                                {m.status === 'completed' ? (
                                  <span className="text-amber-400 font-bold">{m.result}</span>
                                ) : (
                                  <span className="text-slate-400 flex items-center gap-1">
                                    <Eye className="w-3 h-3" />
                                    Se
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 5: LAB-BOTS ROSTER (UP TO 16) */}
          {rightPanelTab === 'roster' && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    De {numBots} Treningslab-bottene i turneringen (opptil {MAX_TOURNAMENT_BOTS} plasser)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Alle {numBots} er nevrale 5×5-modeller med egne MLP-vekter. Åpne «Treningsbotter (M0–M22)» for å administrere hele utvalget.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenLabBotsManager}
                  className="px-3.5 py-1.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Administrer Treningsbotter</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {participantBots.map((bot, slotIdx) => {
                  const isEditing = editingSlotIndex === slotIdx;
                  return (
                    <div
                      key={bot.id}
                      className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-9 h-9 rounded-xl font-mono font-bold text-xs flex items-center justify-center text-slate-950 shrink-0"
                            style={{ backgroundColor: bot.colorHex }}
                          >
                            {bot.mTag}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              #{slotIdx + 1} · Generasjon {bot.mTag}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                              {bot.optimizerSteps} steg · Start-rating {bot.initialLabElo}
                            </div>
                          </div>
                        </div>

                        {labBots.length > numBots && (
                          <button
                            type="button"
                            onClick={() => setEditingSlotIndex(isEditing ? null : slotIdx)}
                            className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 cursor-pointer"
                          >
                            {isEditing ? 'Lukk' : 'Bytt'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80 text-[11px] font-mono">
                        <span className="text-slate-400">Profilrating (start):</span>
                        <input
                          type="number"
                          min={10}
                          max={3000}
                          value={bot.initialLabElo}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!Number.isNaN(val)) {
                              handleSetSingleBotProfileRating(bot.id, val);
                            }
                          }}
                          className="w-20 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300 font-bold text-right focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      {isEditing && (
                        <div className="pt-2 border-t border-slate-800 grid grid-cols-1 gap-1 max-h-36 overflow-y-auto">
                          {labBots.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() => {
                                const next = participantBots.map((b) => b.id);
                                const existing = next.indexOf(cand.id);
                                if (existing !== -1) {
                                  next[existing] = next[slotIdx];
                                }
                                next[slotIdx] = cand.id;
                                onChangeSelectedBotIds(next);
                                setEditingSlotIndex(null);
                              }}
                              className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-left text-xs font-mono text-slate-200 flex justify-between cursor-pointer"
                            >
                              <span>{cand.mTag}</span>
                              <span className="text-slate-400">{cand.optimizerSteps} steg</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
