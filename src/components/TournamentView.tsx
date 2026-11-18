import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Chess } from 'chess.js';
import {
  Trophy,
  Play,
  Square,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  SkipBack,
  SkipForward,
  Award,
  TrendingUp,
  Cpu,
  Grid,
} from 'lucide-react';
import { ChessBoardGrid } from './ChessBoardGrid';
import {
  State5x5,
  INPUT_DIM,
  createInitial5x5State,
  formatMove5x5,
} from '../neuralLab/fiveByFiveEngine';
import { MlpValueNetwork } from '../neuralLab/mlpNetwork';
import { SeededRandom } from '../neuralLab/prng';
import { VarietyTracker, formatVarietyLines, type VarietySummary } from '../neuralLab/gameVariety';
import { selectMoveForLabBot5x5WithDepth } from '../neuralLab/depthSearch5x5';
import {
  LabTournamentBot,
  DEFAULT_TOURNAMENT_BOT_IDS,
  DEFAULT_16_TOURNAMENT_BOT_IDS,
  MAX_TOURNAMENT_BOTS,
  saveSelectedTournamentBotIds,
  saveTournamentBotsToIDB,
  computeBotFormatKFactor,
  getBotSearchDepth,
  RatingBoardFormat,
  getBotFormatRating,
  getBotFormatGames,
  withBotFormatRating,
  formatBotDisplayTag,
  isSixBySixBrainBot,
  isEightByEightBrainBot,
  getBotBrainFormat,
  createNetForBotOnBoard,
  canBotPlayOnBoard,
} from '../neuralLab/labTournamentBots';
import { getTournamentStartRating } from '../neuralLab/provisionalRating';
import {
  TournamentBoardFormat,
  TOURNAMENT_BOARD_FORMATS,
  State6x6,
  createInitial6x6State,
  extractInt8Board8x8FromChess,
} from '../neuralLab/multiBoardTransferEngine';
import {
  TournamentMove5x5,
  formatTerminationReason,
  playOneGame,
  defaultMaxPliesFor,
} from '../neuralLab/matchRunner';
import { liveStep6x6, liveStep8x8, LiveStepResult } from '../neuralLab/liveGameStep';
import { positionKey8x8 } from '../neuralLab/eightByEightBrain';
export type { TournamentMove5x5 } from '../neuralLab/matchRunner';
import { BotProfile } from '../types/bot';
import { AVA_BOT_RATING, createZeroWeightsLike } from '../services/avaBots';
import { BotAvatar } from './BotAvatar';
import { TournamentBotTable } from './TournamentBotTable';
import { soundEffects } from '../audio/soundFx';
import { db } from '../firebase';
import { doc, setDoc } from 'firebase/firestore';
import { RatingRunPanel, RatingRunInfo } from './RatingRunPanel';
import { MonradPanel } from './MonradPanel';
import { displayBotName, displayBotTag } from '../neuralLab/botDisplayName';


/**
 * Startrating for en deltaker i en brettstørrelse (brukes i standings, Elo og forhåndsvisninger).
 * Brukerbotter er fast på AVA_BOT_RATING. GenM-botter uten ratingpartier i størrelsen får en
 * foreløpig startrating (se provisionalRating.ts). Den lagres aldri som rating.
 */
function formatStartRating(
  bot: LabTournamentBot & { isUserBot?: boolean },
  fmt: RatingBoardFormat,
  allBots: LabTournamentBot[]
): number {
  if (bot.isUserBot) return AVA_BOT_RATING;
  return getTournamentStartRating(bot, allBots, fmt).rating;
}

/** Tekst for rating i UI: «Ikke målt» dersom botten ikke har rating i valgt størrelse. */
function formatRatingDisplay(
  bot: LabTournamentBot & { isUserBot?: boolean },
  fmt: RatingBoardFormat
): string {
  if (bot.isUserBot) return String(AVA_BOT_RATING);
  const r = getBotFormatRating(bot, fmt);
  return r === null ? 'Ikke målt' : String(r);
}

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

const USER_BOT_COLOR_HEX: Record<string, string> = {
  sky: '#38bdf8',
  amber: '#fbbf24',
  emerald: '#34d399',
  purple: '#c084fc',
  rose: '#fb7185',
  indigo: '#818cf8',
};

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

// Brettvalg i turneringsvelgeren. 7×7 vises som låst valg mellom 6×6 og 8×8 (ingen motor ennå,
// derfor finnes den ikke i TournamentBoardFormat).
type BoardSelectorSlot = { id: string; meta: (typeof TOURNAMENT_BOARD_FORMATS)[number] | null };
const BOARD_SELECTOR_SLOTS: BoardSelectorSlot[] = [];
for (const meta of TOURNAMENT_BOARD_FORMATS) {
  if (meta.id === '8x8') BOARD_SELECTOR_SLOTS.push({ id: '7x7', meta: null });
  BOARD_SELECTOR_SLOTS.push({ id: meta.id, meta });
}

const SERIES_TOTALS_KEY = "openzero_tournament_series_totals_v1";
type SeriesTotalsState = {
  tournamentsDone: number;
  totalTournaments: number;
  rows: {
    botId: string;
    label: string;
    isAnchor: boolean;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    points: number;
    elo: number;
  }[];
};
function loadSeriesTotals(): SeriesTotalsState | null {
  try {
    const raw = window.localStorage.getItem(SERIES_TOTALS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.rows) ? (parsed as SeriesTotalsState) : null;
  } catch {
    return null;
  }
}
function saveSeriesTotals(value: SeriesTotalsState | null): void {
  try {
    if (value) window.localStorage.setItem(SERIES_TOTALS_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(SERIES_TOTALS_KEY);
  } catch {
    /* lagring er en bekvemmelighet, ikke et krav */
  }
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
  // Modus på siden: vanlig turnering, eller karusell (ratingløp). Huskes ikke mellom økter.
  const [tournamentMode, setTournamentMode] = useState<'normal' | 'karusell' | 'monrad'>('normal');

  // Partiet stoppes etter maks halvtrekk (5×5: 100, 6×6/8×8: 200) og regnes som remis.
  const maxPlies = defaultMaxPliesFor(boardFormat);

  // Convert userBots («Mine botter») into ExtendedTournamentParticipant objects so they can participate alongside GenM bots
  const fallbackM0Bot = useMemo(
    () =>
      [...labBots].sort((a, b) => a.generationIndex - b.generationIndex)[0] || labBots[0],
    [labBots]
  );

  const userBotParticipants = useMemo<ExtendedTournamentParticipant[]>(() => {
    if (!fallbackM0Bot) return [];
    // User bots have no brain: all-zero weights make the tournament selectors play
    // "mate in one if possible, otherwise uniformly random". attachedBrain is ignored.
    const zeroWeights = createZeroWeightsLike(fallbackM0Bot.weights);
    return userBots.map((ub) => {
      return {
        id: ub.id,
        mTag: ub.name,
        generationIndex: 0,
        name: ub.name,
        modelVersionId: 'avabot_random_mate1',
        source: 'lab_trained_milestone',
        trainingGames: ub.selfPlayedGames ?? 0,
        decidedGames: 0,
        optimizerSteps: 0,
        trainingMs: 0,
        qualifyingWinRate: null,
        defeatedRefId: null,
        holdOutProbeScore: fallbackM0Bot.holdOutProbeScore,
        weightNormL2: fallbackM0Bot.weightNormL2,
        weightsChecksum: fallbackM0Bot.weightsChecksum,
        initialLabElo: AVA_BOT_RATING,
        tournamentGamesPlayed: ub.tournamentGamesPlayed ?? 0,
        colorHex: USER_BOT_COLOR_HEX[ub.avatarColor] || '#fbbf24',
        createdAtIso: ub.createdAt || fallbackM0Bot.createdAtIso,
        weights: zeroWeights,
        isUserBot: true,
        userBotProfile: ub,
        attachedBrainMTag: null,
      };
    });
  }, [userBots, fallbackM0Bot]);

  const allAvailableBots = useMemo<ExtendedTournamentParticipant[]>(() => {
    return [...labBots, ...userBotParticipants];
  }, [labBots, userBotParticipants]);

  // Support 2 to 32 participant bots (GenM bots + selected Mine botter bots)
  // Regler per brett og hjerne i canBotPlayOnBoard (labTournamentBots.ts): 5×5-botter som før,
  // 6M spiller 6×6 (bare D0) og 8×8 (D0 og D1). 8M spiller bare 8×8 (D0 og D1).
  const isPlayableInFormat = useCallback(
    (b: ExtendedTournamentParticipant) => canBotPlayOnBoard(b, boardFormat),
    [boardFormat]
  );

  const participantBots = useMemo<ExtendedTournamentParticipant[]>(() => {
    const valid: ExtendedTournamentParticipant[] = [];
    const used = new Set<string>();

    for (const id of selectedBotIds) {
      const found = allAvailableBots.find((b) => b.id === id);
      if (found && !used.has(found.id) && isPlayableInFormat(found)) {
        valid.push(found);
        used.add(found.id);
      }
    }
    if (valid.length < 2) {
      for (const b of labBots) {
        if (valid.length >= MAX_TOURNAMENT_BOTS) break;
        if (!used.has(b.id) && isPlayableInFormat(b)) {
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
  }, [allAvailableBots, labBots, selectedBotIds, isPlayableInFormat]);

  // Default to 'double' (everyone meets everyone twice: once as Black and once as White)
  const [format, setFormat] = useState<TournamentFormat>('double');
  const [tieBreakNoise] = useState<number>(0.015);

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

  // Melding etter oppdatering av rating fra turneringen
  const [calibrationSavedMsg, setCalibrationSavedMsg] = useState<string | null>(null);

  // Standings table sort mode (supports sorting by Turn-Elo, Points, Profile rating, or Generation)
  const [standingsSortMode, setStandingsSortMode] = useState<
    'points_desc' | 'total_desc' | 'turn_elo_desc' | 'turn_elo_asc' | 'initial_elo_desc' | 'gen_desc' | 'gen_asc'
  >('turn_elo_desc');

  // Konfigurasjon: antall turneringer (1 som standard) og visning («result» = bare resultat, «watch» = se partiene)
  const [seriesCountToRun, setSeriesCountToRun] = useState<number>(1);
  const [viewMode, setViewMode] = useState<'result' | 'watch'>('result');
  const [seriesProgress, setSeriesProgress] = useState<{
    current: number;
    total: number;
    gamesDone: number;
    gamesTotal: number;
  } | null>(null);
  // Oppsummering av siste fullførte serie (vises over tabellen til neste serie startes)
  const [seriesResult, setSeriesResult] = useState<{
    tournaments: number;
    games: number;
    savedBots: number;
    format: string;
    finishedAtIso: string;
    variety?: VarietySummary;
  } | null>(null);
  // Akkumulert stilling gjennom hele serien (oppdateres etter hver turnering, beholdes til neste serie, og huskes ved omlasting)
  const [seriesTotals, setSeriesTotals] = useState<{
    tournamentsDone: number;
    totalTournaments: number;
    rows: {
      botId: string;
      label: string;
      isAnchor: boolean;
      games: number;
      wins: number;
      draws: number;
      losses: number;
      points: number;
      elo: number;
    }[];
  } | null>(() => loadSeriesTotals());
  // Startrating og antall kamper per bot for turneringen som spilles nå i serien (null når ingen serie kjører).
  // Brukes av stillingstabellen slik at turnering 2+ starter på ratingen fra forrige turnering, som i Elo-beregningen i serien.
  const [seriesStartRatings, setSeriesStartRatings] = useState<Map<
    string,
    { elo: number; games: number }
  > | null>(null);

  // Advar mot å laste siden på nytt eller lukke den mens en serie kjører
  useEffect(() => {
    if (!seriesProgress) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [seriesProgress]);

  // Live playback state (default 'fast' for multi-board round execution)
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>('fast');
  const [viewingMoveIndex, setViewingMoveIndex] = useState<number | null>(null);

  // Live-visning («Se partiene», steg for steg): ett pågående parti om gangen, én ref per brett.
  // liveMatchIdRef er «brett:matchId», så et parti fra et annet brett aldri gjenbrukes.
  const liveStateRef = useRef<State5x5 | null>(null);
  const liveState6x6Ref = useRef<State6x6 | null>(null);
  const liveChess8x8Ref = useRef<Chess | null>(null);
  const liveRepetitions8x8Ref = useRef<Map<string, number> | null>(null);
  const liveMatchIdRef = useRef<string | null>(null);
  // Nullstiller alle live-refs (alle brett), så et bytte av brett eller parti aldri bruker feil motor
  const clearLiveGames = () => {
    liveStateRef.current = null;
    liveState6x6Ref.current = null;
    liveChess8x8Ref.current = null;
    liveRepetitions8x8Ref.current = null;
    liveMatchIdRef.current = null;
  };
  const rngRef = useRef<SeededRandom>(new SeededRandom(1337));
  const tempInputRef = useRef<Float32Array>(new Float32Array(INPUT_DIM));
  const seriesSeedOffsetRef = useRef<number>(0);
  // Settes true ved Stopp: serien avbrytes før neste parti og ingenting lagres
  const seriesCancelRef = useRef<boolean>(false);
  // Settes true ved Start i «Se partiene»: ratingen lagres automatisk når turneringen er ferdig
  const autoSaveWhenFinishedRef = useRef<boolean>(false);

  // Nett per bot for valgt brett. 6M på 8×8 får det utvidede 842-nettet (mellomlagret i labTournamentBots.ts)
  const netById = useMemo(() => {
    const map = new Map<string, MlpValueNetwork>();
    for (const bot of allAvailableBots) {
      if (!canBotPlayOnBoard(bot, boardFormat)) continue;
      map.set(bot.id, createNetForBotOnBoard(bot, boardFormat, labBots));
    }
    return map;
  }, [allAvailableBots, boardFormat, labBots]);

  const botById = useMemo(() => {
    const map = new Map<string, ExtendedTournamentParticipant>();
    for (const b of allAvailableBots) map.set(b.id, b);
    return map;
  }, [allAvailableBots]);

  // Søkedybde (D) per bot. Kids-bots (isUserBot) har ingen searchDepth og er alltid D0.
  const depthById = useMemo(() => {
    const map = new Map<string, number>();
    for (const bot of allAvailableBots) {
      map.set(bot.id, bot.isUserBot ? 0 : getBotSearchDepth(bot));
    }
    return map;
  }, [allAvailableBots]);

  // Re-generate schedule if participantBots IDs or boardFormat change
  const participantSignature = `${boardFormat}::` + participantBots
    .map((b) => `${b.id}:${b.weightsChecksum}`)
    .join('|');
  const prevSigRef = useRef<string>(participantSignature);

  useEffect(() => {
    if (prevSigRef.current !== participantSignature && participantBots.length >= 2) {
      prevSigRef.current = participantSignature;
      setIsAutoPlaying(false);
      clearLiveGames();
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

  const handleResetTournament = useCallback(
    (newIds?: string[], newFormat?: TournamentFormat) => {
      setIsAutoPlaying(false);
      clearLiveGames();
      setViewingMoveIndex(null);

      const idsToUse = newIds || participantBots.map((b) => b.id);
      const fmtToUse = newFormat || format;
      const fresh = generateBergerSchedule5x5(idsToUse, fmtToUse);
      setMatches(fresh);
      setActiveMatchId(fresh[0]?.id || 'R1-B1');
      setSelectedRoundTab(1);
    },
    [participantBots, format]
  );

  // Simulerer ett komplett parti mellom to deltakere på valgt brett. Selve partilogikken ligger i
  // playOneGame (src/neuralLab/matchRunner.ts), som også brukes av Duell-fanen.
  // Partiet stoppes etter maxPlies halvtrekk (5×5: 100, 6×6: 150, 8×8: 200) og regnes som remis.
  const simulateCompleteMatchSync = useCallback(
    (match: TournamentMatch5x5, matchIndexSeed: number): TournamentMatch5x5 => {
      // Turneringen måler bare: alle botter bruker de fryste vektene fra turneringsstart.
      const whiteNet = netById.get(match.whiteBotId);
      const blackNet = netById.get(match.blackBotId);
      if (!whiteNet || !blackNet) return match;

      const gameRng = new SeededRandom(
        10000 + seriesSeedOffsetRef.current + matchIndexSeed * 97 + match.round * 13
      );
      const game = playOneGame({
        board: boardFormat,
        whiteNet,
        blackNet,
        whiteDepth: depthById.get(match.whiteBotId) ?? 0,
        blackDepth: depthById.get(match.blackBotId) ?? 0,
        rng: gameRng,
        tempInput: tempInputRef.current,
        tieBreakNoise,
        maxPlies,
        recordMoves: true,
      });

      return {
        ...match,
        status: 'completed',
        result: game.result,
        reason: game.reason,
        moves: game.moves,
        topCandidatesAtLastMove: game.topCandidatesAtLastMove,
      };
    },
    [boardFormat, maxPlies, netById, depthById, tieBreakNoise]
  );

  // Compute standings, Sonneborn-Berger, Tournament ELO, and Strength Verification metrics
  const { standings, completedCount, totalCount } = useMemo(() => {
    const rowsMap = new Map<string, LabBotStandingRow>();

    for (const bot of participantBots) {
      // Under en serie: turnering 2+ starter på ratingen og antall kamper fra forrige turnering (samme som serien regner med)
      const seriesSeed = seriesStartRatings?.get(bot.id);
      const profileRating = seriesSeed
        ? Math.max(10, Math.round(seriesSeed.elo || 100))
        : Math.max(10, Math.round(formatStartRating(bot, boardFormat, labBots) || 100));
      const priorFormatGames = seriesSeed
        ? Math.max(0, seriesSeed.games)
        : Math.max(0, getBotFormatGames(bot, boardFormat));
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

    let doneCount = 0;

    const m0Bot = participantBots[0]; // Lowest generationIndex (M0)

    for (const m of matches) {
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

        // Barnebottene er faste referanser: de står på 100 gjennom hele beregningen og flyttes aldri.
        // Alle andre ratinger forankres dermed i dem.
        if (!wRow.bot.isUserBot) {
          wRow.tournamentElo = Math.max(
            10,
            Math.min(3000, wRow.tournamentElo + kWhite * (actualWhite - expectedWhite))
          );
        }
        if (!bRow.bot.isUserBot) {
          bRow.tournamentElo = Math.max(
            10,
            Math.min(3000, bRow.tournamentElo + kBlack * (actualBlack - expectedBlack))
          );
        }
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
      completedCount: doneCount,
      totalCount: matches.length,
    };
  }, [matches, participantBots, boardFormat, seriesStartRatings, labBots]);

  // Akkumulert poeng per bot gjennom serien (tom når ingen serie er kjørt)
  const seriesTotalsByBot = useMemo(() => {
    const map = new Map<string, { points: number; games: number }>();
    for (const r of seriesTotals?.rows ?? []) map.set(r.botId, { points: r.points, games: r.games });
    return map;
  }, [seriesTotals]);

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
      if (standingsSortMode === 'total_desc') {
        const ta = seriesTotalsByBot.get(a.bot.id)?.points ?? 0;
        const tb = seriesTotalsByBot.get(b.bot.id)?.points ?? 0;
        if (tb !== ta) return tb - ta;
        if (b.points !== a.points) return b.points - a.points;
        return b.bot.generationIndex - a.bot.generationIndex;
      }
      // 'points_desc'
      if (b.points !== a.points) return b.points - a.points;
      if (b.sonnebornBerger !== a.sonnebornBerger) return b.sonnebornBerger - a.sonnebornBerger;
      if (b.tournamentElo !== a.tournamentElo) return b.tournamentElo - a.tournamentElo;
      return b.bot.generationIndex - a.bot.generationIndex;
    });
    return copy;
  }, [standings, standingsSortMode, seriesTotalsByBot]);

  // Identify the bot with the highest tournament rating (Turn-Elo) in the current tournament
  const highestRatedStandingRow = useMemo(() => {
    if (standings.length === 0) return null;
    return [...standings].sort((a, b) => {
      if (b.tournamentElo !== a.tournamentElo) return b.tournamentElo - a.tournamentElo;
      if (b.points !== a.points) return b.points - a.points;
      return b.bot.generationIndex - a.bot.generationIndex;
    })[0];
  }, [standings]);

  // Lagrer målt Turn-Elo for alle treningsbotter som har spilt. Ratingene lagres slik de er målt;
  // flere botter kan ha samme rating, og oddetall er tillatt.
  const handleUpdateRatingsFromTournamentResult = useCallback(async () => {
    const standingByBotId = new Map<string, LabBotStandingRow>();
    for (const row of standings) {
      standingByBotId.set(row.bot.id, row);
    }

    const nowIso = new Date().toISOString();
    const approvedTags: string[] = [];

    const approvedUpdatesByBotId = new Map<
      string,
      { newRating: number; previousElo: number; totalGames: number }
    >();

    for (const row of standings) {
      if (row.played === 0) continue;
      // Barnebottene står fast på 100 og lagres ikke med ny rating
      if (row.bot.isUserBot) continue;
      const b = row.bot;
      const candidateRating = Math.round(row.tournamentElo);

      approvedTags.push(`${formatBotDisplayTag(b)} (${row.initialElo} → ${candidateRating})`);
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
      // Skriver kun valgt brettstørrelse; andre størrelser røres ikke
      const next = withBotFormatRating(b, boardFormat, approved.newRating, approved.totalGames);
      return {
        ...next,
        previousLabElo: boardFormat === '5x5' ? approved.previousElo : b.previousLabElo,
        ratingCalibratedFromTournament: true,
        // Ny måling etter de nye reglene: ikke merk som gammel kalibrering
        calibrationFormulaUsed: undefined,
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
          eloRating: AVA_BOT_RATING, // fast rating; measured value is stored separately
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
        'Ingen treningsbotter å lagre: ingen av dem har spilt partier i denne turneringen.'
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
        if (
          !row ||
          row.played === 0 ||
          getBotFormatRating(b, boardFormat) !== Math.round(row.tournamentElo)
        ) {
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
            ratingByFormat: b.ratingByFormat ?? null,
            previousLabElo: b.previousLabElo ?? null,
            tournamentGamesPlayed: b.tournamentGamesPlayed ?? 0,
            ratingCalibratedFromTournament: true,
            lastCalibratedAtIso: nowIso,
            optimizerSteps: b.optimizerSteps,
            trainingGames: b.trainingGames,
            holdOutProbeScore: b.holdOutProbeScore,
            searchDepth: getBotSearchDepth(b),
          },
          { merge: true }
        ).catch(() => {});
      }
    } catch {
      // ignore Firestore sync error
    }

    soundEffects.playCapture();
    setCalibrationSavedMsg(
      `Lagret ny ${boardFormat}-rating for ${approvedTags.length} treningsbot(er): ${approvedTags.join(', ')}.`
    );
  }, [labBots, userBots, standings, onUpdateLabBots, onUpdateUserBots, boardFormat]);

  // Run multiple tournaments back-to-back (e.g. 3, 5, 10) for statistical precision
  const handleRunTournamentSeries = useCallback(
    async (countToRun: number) => {
      if (seriesProgress) return;
      seriesCancelRef.current = false;
      setIsAutoPlaying(false);
      clearLiveGames();
      setViewingMoveIndex(null);

      const pIds = participantBots.map((b) => b.id);
      const workingBotsMap = new Map<string, LabTournamentBot>();
      for (const b of labBots) {
        workingBotsMap.set(b.id, { ...b });
      }

      let lastTournamentMatches: TournamentMatch5x5[] = [];
      let totalSeriesGames = 0;
      const varietyTracker = new VarietyTracker();
      setSeriesResult(null);
      setSeriesTotals(null);
      saveSeriesTotals(null);
      let tournamentsCompleted = 0;
      setStandingsSortMode('total_desc');
      const totalsById = new Map<
        string,
        { games: number; wins: number; draws: number; losses: number; points: number; elo: number }
      >();
      for (const id of pIds) {
        totalsById.set(id, { games: 0, wins: 0, draws: 0, losses: 0, points: 0, elo: 0 });
      }
      const gamesPerTournament = generateBergerSchedule5x5(pIds, format).length;
      const gamesTotal = gamesPerTournament * countToRun;

      const userBotIdsForSave = new Set(participantBots.filter((b) => b.isUserBot).map((b) => b.id));
      // Bygger botlisten med målt rating fra de ferdige turneringene og lagrer den. applyToApp: oppdater også appens liste.
      const persistRatings = async (applyToApp: boolean): Promise<string[]> => {
        const tags: string[] = [];
        const nowIsoSave = new Date().toISOString();
        const bots = labBots
          .map((originalBot) => {
            if (!pIds.includes(originalBot.id)) return originalBot;
            if (userBotIdsForSave.has(originalBot.id)) return originalBot;
            const simulatedBot = workingBotsMap.get(originalBot.id);
            if (!simulatedBot) return originalBot;
            const candidateRating = Math.round(formatStartRating(simulatedBot, boardFormat, labBots));
            tags.push(
              `${formatBotDisplayTag(originalBot)} (${formatStartRating(originalBot, boardFormat, labBots)} → ${candidateRating})`
            );
            return {
              ...withBotFormatRating(
                originalBot,
                boardFormat,
                candidateRating,
                getBotFormatGames(simulatedBot, boardFormat)
              ),
              previousLabElo:
                boardFormat === '5x5' ? originalBot.initialLabElo : originalBot.previousLabElo,
              ratingCalibratedFromTournament: true,
              lastCalibratedAtIso: nowIsoSave,
            };
          })
          .sort((a, b) => a.generationIndex - b.generationIndex);
        if (tags.length > 0) {
          await saveTournamentBotsToIDB(bots);
          if (applyToApp && onUpdateLabBots) onUpdateLabBots(bots);
        }
        return tags;
      };

      for (let s = 1; s <= countToRun; s++) {
        setSeriesProgress({ current: s, total: countToRun, gamesDone: totalSeriesGames, gamesTotal });
        seriesSeedOffsetRef.current = s * 10007;
        await new Promise((r) => setTimeout(r, 15));
        if (seriesCancelRef.current) break;

        const schedule = generateBergerSchedule5x5(pIds, format);

        // Startrating for denne turneringen: lik det serien bruker i sin egen Elo-beregning (barnebotter er ikke med)
        const tournamentSeed = new Map<string, { elo: number; games: number }>();
        for (const id of pIds) {
          const botObj = workingBotsMap.get(id);
          const isKid = participantBots.find((p) => p.id === id)?.isUserBot;
          if (!botObj || isKid) continue;
          tournamentSeed.set(id, {
            elo: Math.max(10, Math.round(formatStartRating(botObj, boardFormat, labBots) || 100)),
            games: Math.max(0, getBotFormatGames(botObj, boardFormat)),
          });
        }
        setSeriesStartRatings(tournamentSeed);

        // Vis den nye turneringen i tabellen (alle partier venter) og marker første parti
        setMatches(schedule);
        setActiveMatchId(schedule[0]?.id || 'R1-B1');

        // Spill i små porsjoner slik at siden svarer og fremdriften vises underveis
        const completedSchedule: TournamentMatch5x5[] = [];
        let sliceStart = performance.now();
        for (let idx = 0; idx < schedule.length; idx++) {
          if (seriesCancelRef.current) break;
          completedSchedule.push(simulateCompleteMatchSync(schedule[idx], idx));
          if (performance.now() - sliceStart > 60) {
            setSeriesProgress({
              current: s,
              total: countToRun,
              gamesDone: totalSeriesGames + completedSchedule.length,
              gamesTotal,
            });
            // Ferdige partier vises i tabellen, de som venter står fortsatt som venter
            setMatches([...completedSchedule, ...schedule.slice(completedSchedule.length)]);
            await new Promise((r) => setTimeout(r, 0));
            sliceStart = performance.now();
          }
        }
        // Stoppet: vis partiene som rakk å bli spilt (ingenting lagres)
        if (seriesCancelRef.current) {
          setMatches([...completedSchedule, ...schedule.slice(completedSchedule.length)]);
          break;
        }
        setMatches(completedSchedule);
        lastTournamentMatches = completedSchedule;
        totalSeriesGames += completedSchedule.length;
        for (const m of completedSchedule) varietyTracker.add(m);

        // Beregn Elo-oppdateringer for denne turneringen i serien
        const eloMap = new Map<string, { elo: number; games: number }>();
        // Barnebottene er faste referanser på 100 og flyttes aldri i beregningen
        const anchorIds = new Set(participantBots.filter((b) => b.isUserBot).map((b) => b.id));
        for (const id of anchorIds) {
          eloMap.set(id, { elo: AVA_BOT_RATING, games: 0 });
        }
        for (const id of pIds) {
          if (anchorIds.has(id)) continue;
          const botObj = workingBotsMap.get(id);
          if (botObj) {
            eloMap.set(id, {
              elo: Math.max(10, Math.round(formatStartRating(botObj, boardFormat, labBots) || 100)),
              games: Math.max(0, getBotFormatGames(botObj, boardFormat)),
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

          if (!anchorIds.has(m.whiteBotId)) {
            wState.elo = Math.max(10, Math.min(3000, wState.elo + kW * (actW - expW)));
          }
          if (!anchorIds.has(m.blackBotId)) {
            bState.elo = Math.max(10, Math.min(3000, bState.elo + kB * (actB - expB)));
          }
          wState.games += 1;
          bState.games += 1;
        }

        for (const [id, st] of eloMap.entries()) {
          const botObj = workingBotsMap.get(id);
          if (botObj) {
            workingBotsMap.set(
              id,
              withBotFormatRating(botObj, boardFormat, Math.max(10, Math.round(st.elo)), st.games)
            );
          }
          const tot = totalsById.get(id);
          if (tot) tot.elo = st.elo;
        }

        // Akkumuler poeng for hele serien og vis stillingen med en gang
        for (const m of completedSchedule) {
          if (!m.result) continue;
          const w = totalsById.get(m.whiteBotId);
          const b = totalsById.get(m.blackBotId);
          if (!w || !b) continue;
          w.games += 1;
          b.games += 1;
          if (m.result === '1-0') {
            w.wins += 1;
            w.points += 1;
            b.losses += 1;
          } else if (m.result === '0-1') {
            b.wins += 1;
            b.points += 1;
            w.losses += 1;
          } else {
            w.draws += 1;
            b.draws += 1;
            w.points += 0.5;
            b.points += 0.5;
          }
        }
        tournamentsCompleted = s;
        const totalsSnapshot: SeriesTotalsState = {
          tournamentsDone: s,
          totalTournaments: countToRun,
          rows: pIds.map((id) => {
            const tot = totalsById.get(id)!;
            const bot = participantBots.find((p) => p.id === id);
            return {
              botId: id,
              label: bot
                ? bot.isUserBot
                  ? displayBotName(bot.name)
                  : displayBotTag(bot.mTag)
                : id,
              isAnchor: !!bot?.isUserBot,
              ...tot,
            };
          }),
        };
        setSeriesTotals(totalsSnapshot);
        saveSeriesTotals(totalsSnapshot);
        // Lagre ratingene underveis (hver 10. turnering), slik at ingenting går tapt ved avbrudd
        if (s % 10 === 0 && s < countToRun) {
          await persistRatings(false);
        }
      }

      seriesSeedOffsetRef.current = 0;
      setSeriesProgress(null);
      setSeriesStartRatings(null);

      // Stoppet underveis: ratingen fra de ferdige turneringene lagres, og totalsummen blir stående
      if (seriesCancelRef.current) {
        if (tournamentsCompleted > 0) {
          const tags = await persistRatings(true);
          setCalibrationSavedMsg(
            `Serien ble stoppet etter ${tournamentsCompleted} av ${countToRun} turneringer. Rating lagret for ${tags.length} treningsbot(er). Totalsummen står igjen i tabellen.`
          );
        }
        return;
      }

      // Når serien er ferdig lagres målt rating for alle treningsbotter som har spilt.
      // Brukerbotter lagres aldri med ny rating her (samme regel som enkeltturnering).
      const approvedSeriesTags = await persistRatings(true);
      if (lastTournamentMatches.length > 0) {
        setMatches(lastTournamentMatches);
      }

      soundEffects.playGameOver(true);
      setSeriesResult({
        tournaments: countToRun,
        games: totalSeriesGames,
        savedBots: approvedSeriesTags.length,
        format: boardFormat,
        finishedAtIso: new Date().toISOString(),
        variety: varietyTracker.summary(),
      });
      setCalibrationSavedMsg(
        `Fullførte serie på ${countToRun} turneringer (${totalSeriesGames} partier totalt · botter fryst)! Lagret ny ${boardFormat}-rating for ${approvedSeriesTags.length} treningsbot(er)${
          approvedSeriesTags.length > 0 ? `: ${approvedSeriesTags.join(', ')}` : ''
        }.`
      );
    },
    [
      seriesProgress,
      participantBots,
      labBots,
      format,
      simulateCompleteMatchSync,
      onUpdateLabBots,
      boardFormat,
    ]
  );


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
          clearLiveGames();
          return prev;
        }

        const targetMatch = prev[targetIdx];
        setActiveMatchId(targetMatch.id);
        setSelectedRoundTab(targetMatch.round);
        setViewingMoveIndex(null);

        const whiteNet = netById.get(targetMatch.whiteBotId);
        const blackNet = netById.get(targetMatch.blackBotId);
        if (!whiteNet || !blackNet) {
          setIsAutoPlaying(false);
          return prev;
        }

        // Refene gjelder bare for partiet på valgt brett (matchId alene kan finnes på alle brett)
        const liveKey = `${boardFormat}:${targetMatch.id}`;
        const sameGame = liveMatchIdRef.current === liveKey;
        const stepOpts = {
          whiteNet,
          blackNet,
          whiteDepth: depthById.get(targetMatch.whiteBotId) ?? 0,
          blackDepth: depthById.get(targetMatch.blackBotId) ?? 0,
          rng: rngRef.current,
          tempInput: tempInputRef.current,
          tieBreakNoise,
        };

        // Ett halvtrekk, med motoren for valgt brett (samme valg som playOneGame i matchRunner.ts)
        let step: LiveStepResult;
        if (boardFormat === '6x6') {
          let state6 = liveState6x6Ref.current;
          if (!sameGame || !state6) {
            clearLiveGames();
            state6 = createInitial6x6State();
            liveMatchIdRef.current = liveKey;
          }
          const stepped = liveStep6x6(state6, stepOpts);
          liveState6x6Ref.current = stepped.nextState;
          step = stepped.step;
        } else if (boardFormat === '8x8') {
          let chess8 = liveChess8x8Ref.current;
          let reps8 = liveRepetitions8x8Ref.current;
          if (!sameGame || !chess8 || !reps8) {
            clearLiveGames();
            chess8 = new Chess();
            // Startstillingen teller som én forekomst (som i playOneGame)
            reps8 = new Map<string, number>([[positionKey8x8(chess8), 1]]);
            liveChess8x8Ref.current = chess8;
            liveRepetitions8x8Ref.current = reps8;
            liveMatchIdRef.current = liveKey;
          }
          step = liveStep8x8(chess8, reps8, targetMatch.moves.length, stepOpts);
        } else {
          let state5 = liveStateRef.current;
          if (!sameGame || !state5) {
            state5 = createInitial5x5State();
            liveMatchIdRef.current = liveKey;
          }
          const moverTurn = state5.turn;
          const activeNet = moverTurn === 1 ? whiteNet : blackNet;
          const moverBotId = moverTurn === 1 ? targetMatch.whiteBotId : targetMatch.blackBotId;
          const sel = selectMoveForLabBot5x5WithDepth(
            depthById.get(moverBotId) ?? 0,
            state5,
            activeNet,
            rngRef.current,
            tempInputRef.current,
            tieBreakNoise
          );

          const nextState = sel.nextState;
          liveStateRef.current = nextState;
          step = {
            move: {
              uci: formatMove5x5(sel.move),
              from: sel.move.from,
              to: sel.move.to,
              moverTurn,
              valueScore: sel.score,
              boardSnapshot: Array.from(nextState.board),
              plyCount: nextState.gamePly,
              halfmoveClock: nextState.halfmoveClock,
            },
            isTerminal: nextState.isTerminal,
            terminalWinner:
              nextState.terminalWinner === 1 ? 1 : nextState.terminalWinner === -1 ? -1 : 0,
            terminationReason: nextState.terminationReason,
            topCandidates: sel.allEvaluations.slice(0, 5),
          };
        }

        const nextMoves = [...targetMatch.moves, step.move];
        const copy = [...prev];

        const reachedMaxPlies = !step.isTerminal && nextMoves.length >= maxPlies;

        if (step.isTerminal || reachedMaxPlies) {
          const result: '1-0' | '0-1' | '1/2-1/2' = reachedMaxPlies
            ? '1/2-1/2'
            : step.terminalWinner === 1
            ? '1-0'
            : step.terminalWinner === -1
            ? '0-1'
            : '1/2-1/2';
          copy[targetIdx] = {
            ...targetMatch,
            status: 'completed',
            result,
            reason: reachedMaxPlies
              ? `Maks lengde nådd (${maxPlies} halvtrekk) – remis`
              : formatTerminationReason(step.terminationReason ?? ''),
            moves: nextMoves,
            topCandidatesAtLastMove: step.topCandidates,
          };
          clearLiveGames();
        } else {
          copy[targetIdx] = {
            ...targetMatch,
            status: 'playing',
            moves: nextMoves,
            topCandidatesAtLastMove: step.topCandidates,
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
    boardFormat,
    netById,
    depthById,
    simulateCompleteMatchSync,
    tieBreakNoise,
    maxPlies,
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
  const isTournamentFinished = completedCount === totalCount && totalCount > 0;
  // Turneringen kjører: enten en serie (uten brett) eller live-avspilling av én turnering med brett
  const isRunning = Boolean(seriesProgress) || isAutoPlaying;
  const gamesPerTournamentCfg = format === 'single' ? singleTotalGames : doubleTotalGames;

  // Start: «Bare resultat» kjører serien uten brett. «Se partiene» (bare 1 turnering) spilles live,
  // og ratingen lagres av effekten under når siste parti er spilt.
  const handleStart = () => {
    if (participantBots.length < 2 || isRunning) return;
    setCalibrationSavedMsg(null);
    if (viewMode === 'watch' && seriesCountToRun === 1) {
      handleResetTournament();
      setShowVisualBoard(true);
      autoSaveWhenFinishedRef.current = true;
      setIsAutoPlaying(true);
    } else {
      setShowVisualBoard(false);
      void handleRunTournamentSeries(seriesCountToRun);
    }
  };

  // Stopp: ingenting lagres. Serien avbrytes før neste parti.
  const handleStop = () => {
    seriesCancelRef.current = true;
    autoSaveWhenFinishedRef.current = false;
    setIsAutoPlaying(false);
    setSeriesProgress(null);
    setCalibrationSavedMsg('Turneringen ble stoppet. Ingen rating er lagret.');
  };

  // «Se partiene»: lagre ratingen automatisk når den ene turneringen er ferdig spilt
  useEffect(() => {
    if (!isTournamentFinished || !autoSaveWhenFinishedRef.current) return;
    autoSaveWhenFinishedRef.current = false;
    setIsAutoPlaying(false);
    void handleUpdateRatingsFromTournamentResult();
  }, [isTournamentFinished, handleUpdateRatingsFromTournamentResult]);
  const currentBoardFormatInfo =
    TOURNAMENT_BOARD_FORMATS.find((f) => f.id === boardFormat) || TOURNAMENT_BOARD_FORMATS[0];

  // Valg av deltakere: skriver via selectedBotIds-propen (samme lagring som før)
  const applyParticipantIds = (next: string[]) => {
    saveSelectedTournamentBotIds(next);
    onChangeSelectedBotIds(next);
  };

  // «Topp N»: de N botene med høyest rating i valgt brettstørrelse. Umålte botter havner sist.
  const selectTopRatedLabBotIds = (count: number): string[] =>
    [...labBots]
      .filter((b) => isPlayableInFormat(b))
      .sort((a, b) => {
        const ra = getBotFormatRating(a, boardFormat);
        const rb = getBotFormatRating(b, boardFormat);
        if (ra === null && rb === null) return b.generationIndex - a.generationIndex;
        if (ra === null) return 1;
        if (rb === null) return -1;
        if (rb !== ra) return rb - ra;
        return b.generationIndex - a.generationIndex;
      })
      .slice(0, count)
      .map((b) => b.id);

  // Velger mellom vanlig turnering og karusell (ratingløp). Karusell kan ikke velges mens en turnering pågår.
  const modeToggle = (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => setTournamentMode('normal')}
        className={`px-3.5 py-2 rounded-lg border text-xs font-bold transition-colors ${
          tournamentMode === 'normal'
            ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
        }`}
      >
        Vanlig turnering
      </button>
      <button
        type="button"
        onClick={() => setTournamentMode('karusell')}
        disabled={isRunning}
        title={isRunning ? 'Stopp turneringen først' : undefined}
        className={`px-3.5 py-2 rounded-lg border text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
          tournamentMode === 'karusell'
            ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
        }`}
      >
        Karusell (ratingløp)
      </button>
      <button
        type="button"
        onClick={() => setTournamentMode('monrad')}
        disabled={isRunning}
        title={isRunning ? 'Stopp turneringen først' : undefined}
        className={`px-3.5 py-2 rounded-lg border text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
          tournamentMode === 'monrad'
            ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
        }`}
      >
        Monrad (sveitsisk)
      </button>
      <RatingRunInfo />
    </div>
  );

  if (tournamentMode === 'monrad') {
    return (
      <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
        {modeToggle}
        <MonradPanel labBots={labBots} />
      </div>
    );
  }

  if (tournamentMode === 'karusell' || !activeWhiteBot || !activeBlackBot) {
    return (
      <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
        {modeToggle}
        {tournamentMode === 'karusell' && (
          <RatingRunPanel
            labBots={labBots}
            userBots={userBots.map((b) => ({ id: b.id, name: b.name }))}
            onUpdateLabBots={onUpdateLabBots}
          />
        )}
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
      {modeToggle}
      {/* Top Tournament Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                {currentBoardFormatInfo.label}: {numBots} Deltakere · Alle mot alle
              </h1>
              <span className="text-xs font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 rounded-md">
                {boardFormat} · Maks {maxPlies} halvtrekk = remis
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {currentBoardFormatInfo.transferDescription} · Kjører {boardsPerRound} partier samtidig per runde for både GenM-botter og botter fra «Mine botter».
            </p>
          </div>
        </div>
      </div>

      {/* KONFIGURER TURNERINGEN: alt oppsett samlet her, med én startknapp */}
      <div className="bg-slate-900/90 border border-amber-400/35 rounded-2xl p-4 sm:p-5 flex flex-col gap-5">
        <h2 className="text-sm font-bold text-white">Konfigurer turneringen</h2>

        <fieldset
          disabled={isRunning}
          className={`min-w-0 m-0 p-0 border-0 flex flex-col gap-5 transition-opacity ${isRunning ? 'opacity-60' : ''}`}
        >
          {/* 1. Brett */}
          <section className="space-y-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-white">1. Brett</div>
              <p className="text-[11px] text-slate-400">
                GenM-hjernene (trent på 5×5 ruter) bruker 5×5 sub-vindu-projeksjon på 6×6 og 8×8 for å ta med seg sine lærte mønstre videre til større brett.
              </p>
            </div>
        <div className="flex flex-wrap items-center gap-2">
          {BOARD_SELECTOR_SLOTS.map((slot) => {
            if (!slot.meta) {
              return (
                <button
                  key="7x7"
                  type="button"
                  disabled
                  className="px-3.5 py-2 rounded-xl border border-slate-800 bg-slate-950/40 text-xs font-bold text-slate-600 cursor-not-allowed opacity-60 flex items-center gap-2"
                >
                  <span className="font-mono text-sm">7x7</span>
                  <div className="text-left">
                    <div className="leading-tight">7×7 Brett</div>
                    <div className="text-[10px] font-normal text-slate-600">Kommer senere</div>
                  </div>
                </button>
              );
            }
            const fmt = slot.meta;
            const isSelected = boardFormat === fmt.id;
            return (
              <button
                key={fmt.id}
                type="button"
                onClick={() => {
                  if (boardFormat !== fmt.id) {
                    setBoardFormat(fmt.id);
                    setIsAutoPlaying(false);
                    clearLiveGames();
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
          </section>

          {/* 2. Deltakere */}
          <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              2. Deltakere ({numBots} / {MAX_TOURNAMENT_BOTS})
            </h2>
            <p className="text-[11px] text-slate-400">
              Klikk på en bot for å legge til eller fjerne. Ratingene vises for valgt brettstørrelse ({boardFormat}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Hurtigvalg:</span>
            <button
              type="button"
              onClick={() => applyParticipantIds([...DEFAULT_16_TOURNAMENT_BOT_IDS])}
              className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-mono font-bold cursor-pointer shadow"
            >
              16 botter (5M0–5M22 bredde)
            </button>
            <button
              type="button"
              onClick={() => applyParticipantIds(selectTopRatedLabBotIds(16))}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-mono cursor-pointer"
            >
              Topp 16
            </button>
            <button
              type="button"
              onClick={() => applyParticipantIds([...DEFAULT_TOURNAMENT_BOT_IDS])}
              className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-mono cursor-pointer"
            >
              8 botter
            </button>
            <button
              type="button"
              onClick={() => applyParticipantIds(selectTopRatedLabBotIds(8))}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-mono cursor-pointer"
            >
              Topp 8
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

        {/* Alle botter (M0 .. M22 + Mine botter): tabell med filter, sortering og utvalg */}
        <TournamentBotTable
          allAvailableBots={allAvailableBots}
          participantBots={participantBots}
          boardFormat={boardFormat}
          isPlayableInFormat={isPlayableInFormat}
          onChangeSelection={applyParticipantIds}
        />
        {boardFormat === '6x6' && allAvailableBots.some((b) => getBotSearchDepth(b) > 0) && (
          <p className="text-[11px] text-slate-500">D1 spiller foreløpig ikke på 6×6.</p>
        )}
        {boardFormat === '5x5' && allAvailableBots.some((b) => isSixBySixBrainBot(b)) && (
          <p className="text-[11px] text-slate-500">Spiller bare på 6×6</p>
        )}
        {boardFormat !== '8x8' && allAvailableBots.some((b) => isEightByEightBrainBot(b)) && (
          <p className="text-[11px] text-slate-500">Spiller bare på 8×8</p>
        )}
          </section>

          {/* 3. Møter */}
          <section className="space-y-2">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-white">3. Møter</div>
              <p className="text-[11px] text-slate-400">
                Hvor mange partier hver deltaker spiller mot de andre i én turnering.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'single', label: 'Én gang', games: singleTotalGames },
                  { id: 'double', label: 'Hvit og svart (standard)', games: doubleTotalGames },
                ] as { id: TournamentFormat; label: string; games: number }[]
              ).map((opt) => {
                const isSelected = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (format !== opt.id) {
                        setFormat(opt.id);
                        handleResetTournament(
                          participantBots.map((b) => b.id),
                          opt.id
                        );
                      }
                    }}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex flex-col items-start gap-0.5 ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20'
                        : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-300'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className={`text-[10px] font-mono font-normal ${isSelected ? 'text-slate-800' : 'text-slate-500'}`}>
                      {opt.games.toLocaleString('nb-NO')} partier per turnering
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 4. Antall turneringer */}
          <section className="space-y-2">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-white">4. Antall turneringer</div>
              <p className="text-[11px] text-slate-400">
                Turneringene spilles etter hverandre. Botene er fryste i alle.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[1, 3, 5, 10, 100, 1000].map((cnt) => {
                const isSelected = seriesCountToRun === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => {
                      setSeriesCountToRun(cnt);
                      if (cnt > 1) {
                        setViewMode('result');
                        setShowVisualBoard(false);
                      }
                    }}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20'
                        : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-300'
                    }`}
                  >
                    {cnt === 1 ? '1 turnering' : `${cnt} turneringer`}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5. Visning */}
          <section className="space-y-2">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-white">5. Visning</div>
              <p className="text-[11px] text-slate-400">
                «Se partiene» viser brettet og kan bare brukes når det er én turnering.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'result', label: 'Bare resultat (raskt)', disabled: false },
                  {
                    id: 'watch',
                    label: 'Se partiene',
                    disabled: seriesCountToRun !== 1,
                  },
                ] as { id: 'result' | 'watch'; label: string; disabled: boolean }[]
              ).map((opt) => {
                const isSelected = viewMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.disabled}
                    title={opt.disabled ? 'Velg 1 turnering for å se partiene' : undefined}
                    onClick={() => {
                      setViewMode(opt.id);
                      setShowVisualBoard(opt.id === 'watch');
                    }}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20'
                        : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {viewMode === 'watch' && seriesCountToRun === 1 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-slate-400">Fart:</span>
                <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                  {(
                    [
                      { id: 'slow', label: 'Rolig' },
                      { id: 'normal', label: 'Normal' },
                      { id: 'fast', label: 'Lynrask' },
                      { id: 'instant', label: 'Maks fart' },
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
            )}
          </section>
        </fieldset>

        {/* 6. Oppsummering */}
        <p className="text-xs text-slate-300 font-mono border-t border-slate-800 pt-3">
          {numBots} botter · {format === 'single' ? 'én gang' : 'hvit og svart'} · {seriesCountToRun}{' '}
          {seriesCountToRun === 1 ? 'turnering' : 'turneringer'} = {(gamesPerTournamentCfg * seriesCountToRun).toLocaleString('nb-NO')} partier · {boardFormat.replace('x', '×')} · maks {maxPlies} halvtrekk. Ratingen lagres automatisk når alt er ferdig.
        </p>
        {boardFormat === '8x8' && participantBots.some((b) => getBotSearchDepth(b) > 0) && (
          <p className="text-xs text-amber-300">
            D1 på 8×8 regner mye mer: partier med D1-botter tar lengre tid.
          </p>
        )}

        {/* 7. Start / Stopp */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          {isRunning ? (
            <button
              type="button"
              onClick={handleStop}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-sm font-bold shadow-lg shadow-rose-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
              <span>Stopp</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStart}
              disabled={numBots < 2}
              className={`w-full sm:w-auto px-6 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                numBots < 2
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg shadow-amber-400/20 cursor-pointer'
              }`}
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start</span>
            </button>
          )}
          {!isRunning && numBots < 2 && (
            <p className="text-xs text-amber-300">Velg minst 2 deltakere for å starte.</p>
          )}
        </div>
      </div>

      {/* Fremdrift for gjeldende turnering */}
      <div className="flex flex-wrap items-center gap-3 px-1">
        <span className="text-xs font-semibold text-slate-300 whitespace-nowrap">
          Fremdrift ({boardFormat}): <span className="font-mono text-white tabular-nums">{completedCount} / {totalCount}</span> partier i gjeldende turnering
        </span>
        <div className="flex-1 max-w-xs h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
          <div
            className="h-full bg-amber-400 transition-all duration-300"
            style={{
              width: `${totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}%`,
            }}
          />
        </div>
      </div>

      {/* Fremdrift og resultat for flere turneringer etter hverandre */}
      {seriesProgress && (
        <div className="bg-slate-900 border border-sky-500/40 rounded-2xl p-4 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-bold text-sky-200">
              Serie: turnering {seriesProgress.current} av {seriesProgress.total}
            </span>
            <span className="font-mono text-slate-300">
              {seriesProgress.gamesDone.toLocaleString('nb-NO')} av{' '}
              {seriesProgress.gamesTotal.toLocaleString('nb-NO')} partier
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-sky-400 transition-all"
              style={{
                width: `${
                  seriesProgress.gamesTotal > 0
                    ? Math.round((seriesProgress.gamesDone / seriesProgress.gamesTotal) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
          <p className="text-xs text-amber-300">
            Ikke bytt fane eller last siden på nytt før serien er ferdig. Ratingene lagres først når alle
            turneringene er spilt.
          </p>
        </div>
      )}
      {!seriesProgress && seriesResult && (
        <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4 text-sm text-emerald-200">
          Serien er ferdig ({seriesResult.format}): {seriesResult.tournaments} {seriesResult.tournaments === 1 ? 'turnering' : 'turneringer'} ·{' '}
          {seriesResult.games.toLocaleString('nb-NO')} partier · ny rating lagret for{' '}
          {seriesResult.savedBots} treningsbot(er) kl.{' '}
          {new Date(seriesResult.finishedAtIso).toLocaleTimeString('nb-NO', {
            hour: '2-digit',
            minute: '2-digit',
          })}
          . Tabellen under viser bare den siste turneringen i serien.
          {seriesResult.variety && (
            <div className="mt-2 space-y-0.5 text-xs text-emerald-100/90">
              {formatVarietyLines(seriesResult.variety).map((line) => (
                <div key={line}>{line}</div>
              ))}
              <button
                type="button"
                className="mt-1 px-2.5 py-1 rounded-lg border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/10 cursor-pointer"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(seriesResult.variety, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `turnering-variasjon-${seriesResult.finishedAtIso.slice(0, 19).replace(/[:T]/g, '-')}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                Last ned variasjon (.json)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Podium & Strength Verification Summary when Completed */}
      {isTournamentFinished && standings.length >= 3 && (
        <div className="bg-slate-900 border border-amber-400/40 rounded-2xl p-5 shadow-xl animate-in fade-in duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <Award className="w-5 h-5 text-amber-400" />
              <h2 className="text-base sm:text-lg font-bold text-white">
                Turneringen ({boardFormat}) fullført ({totalCount} partier) —{' '}
                {standings[0].bot.isUserBot ? displayBotName(standings[0].bot.name) : displayBotTag(standings[0].bot.mTag)} vant med{' '}
                {standings[0].points.toFixed(1)} poeng!
              </h2>
            </div>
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
                      {formatBotDisplayTag(row.bot)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-amber-400">{rankLabels[idx]}</div>
                    <div className="text-sm font-bold text-white truncate">
                      {row.bot.isUserBot
                        ? `${displayBotName(row.bot.name)} [Hjerne: ${displayBotTag(row.bot.attachedBrainMTag || 'M0')}]`
                        : `${formatBotDisplayTag(row.bot)} · ${row.bot.optimizerSteps} steg`}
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
                    ? `Spiller (${activeMatch.moves.length} / ${maxPlies} halvtrekk)`
                    : 'Ikke startet'}
                </span>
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
                    {displayBotTag(activeBlackBot.mTag)}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    Svart:{' '}
                    {activeBlackBot.isUserBot
                      ? `${displayBotName(activeBlackBot.name)} [Hjerne: ${displayBotTag(activeBlackBot.attachedBrainMTag || 'M0')}]`
                      : `${displayBotTag(activeBlackBot.mTag)} (${activeBlackBot.optimizerSteps} Adam-steg)`}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Tildelt Rating {formatRatingDisplay(activeBlackBot, boardFormat)}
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
            <ChessBoardGrid
              dim={boardFormat === '8x8' ? 8 : boardFormat === '6x6' ? 6 : 5}
              board={displayed5x5.board}
              lastMove={displayed5x5.lastMove}
            />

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
                    {displayBotTag(activeWhiteBot.mTag)}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    Hvit:{' '}
                    {activeWhiteBot.isUserBot
                      ? `${displayBotName(activeWhiteBot.name)} [Hjerne: ${displayBotTag(activeWhiteBot.attachedBrainMTag || 'M0')}]`
                      : `${displayBotTag(activeWhiteBot.mTag)} (${activeWhiteBot.optimizerSteps} Adam-steg)`}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Tildelt Rating {formatRatingDisplay(activeWhiteBot, boardFormat)}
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
                  Halvtrekk {displayed5x5.plyCount} / {activeMatch?.moves.length || 0} (maks {maxPlies}) · V(s) ={' '}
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

        {/* RIGHT COLUMN: Standings, rating update and active round matches */}
        <div className={`${showVisualBoard ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col gap-4`}>
          <div className="flex flex-col gap-4">
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-400" />
                    <span>
                      Nåværende stilling ({boardFormat}) — Tildelt Rating vs. Faktisk Spillestyrke (Turn-Elo)
                    </span>
                    {seriesProgress && (
                      <span className="text-[11px] font-semibold text-sky-300 bg-sky-500/10 border border-sky-500/40 rounded-full px-2 py-0.5 whitespace-nowrap">
                        Viser turnering {seriesProgress.current} av {seriesProgress.total}
                      </span>
                    )}
                    {!seriesProgress && seriesResult && seriesResult.tournaments > 1 && (
                      <span className="text-[11px] font-semibold text-sky-300 bg-sky-500/10 border border-sky-500/40 rounded-full px-2 py-0.5 whitespace-nowrap">
                        Viser siste turnering ({seriesResult.tournaments} av {seriesResult.tournaments})
                      </span>
                    )}
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Seier = 1,0 poeng · Remis (inkl. {maxPlies} halvtrekk nådd) = 0,5 poeng · Tap = 0,0 poeng ({gamesPerBot} kamper per deltaker)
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
                      title="Åpner Treningslab for botens brett (5×5, 6×6 eller 8×8) og setter botten med høyest turneringsrating som både lærende kandidat og frossen motstander"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      <span>
                        Tren høyest rangerte ({displayBotTag(highestRatedStandingRow.bot.mTag)} ·{' '}
                        {highestRatedStandingRow.tournamentElo} Elo) i Lab →
                      </span>
                    </button>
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
                      <th className="py-2.5 px-2 text-center font-mono">Hjernekilde</th>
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
                      <th
                        onClick={() => setStandingsSortMode('points_desc')}
                        className="py-2.5 px-3.5 text-right font-mono text-amber-400 cursor-pointer hover:text-amber-300 select-none"
                        title="Klikk for å sortere på poengsum"
                      >
                        Poeng i turneringen {standingsSortMode === 'points_desc' ? '↓' : ''}
                      </th>
                      <th
                        onClick={() => setStandingsSortMode('total_desc')}
                        className="py-2.5 px-3.5 text-right font-mono text-sky-300 cursor-pointer hover:text-sky-200 select-none"
                        title="Akkumulert poengsum for alle turneringene i serien (kjøres flere turneringer etter hverandre)"
                      >
                        Totalt (serien) {standingsSortMode === 'total_desc' ? '↓' : ''}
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
                                  {formatBotDisplayTag(row.bot)}
                                </span>
                              )}
                              <div className="min-w-0">
                                <div className="font-bold text-white truncate flex items-center gap-1.5">
                                  <span>
                                    {row.bot.isUserBot
                                      ? displayBotName(row.bot.name)
                                      : `Generasjon ${formatBotDisplayTag(row.bot)}`}
                                  </span>
                                  {row.bot.isUserBot && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-500/25 text-purple-200 border border-purple-400/40">
                                      Mine botter · Hjerne: {displayBotTag(row.bot.attachedBrainMTag || 'M0')}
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
                                Kopi av {displayBotTag(row.bot.attachedBrainMTag || 'M0')}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500">–</span>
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
                            {(() => {
                              const prov =
                                row.bot.isUserBot || seriesStartRatings?.has(row.bot.id)
                                  ? null
                                  : getTournamentStartRating(row.bot, labBots, boardFormat).provisional;
                              if (!prov) return row.initialElo;
                              return (
                                <span title={prov.explanation}>
                                  ≈ {row.initialElo}{' '}
                                  <span className="text-[10px] font-sans font-normal text-amber-400">
                                    foreløpig
                                  </span>
                                </span>
                              );
                            })()}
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
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums">
                            <span className="inline-block px-2 py-0.5 rounded-lg bg-amber-400/15 border border-amber-400/30 font-bold text-sm text-amber-300">
                              {row.points.toFixed(1)} p
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums">
                            {seriesTotalsByBot.has(row.bot.id) ? (
                              <span
                                className="inline-block px-2 py-0.5 rounded-lg bg-sky-500/15 border border-sky-400/30 font-bold text-sm text-sky-300"
                                title={`${seriesTotalsByBot.get(row.bot.id)!.games} partier i serien`}
                              >
                                {seriesTotalsByBot.get(row.bot.id)!.points.toLocaleString('nb-NO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p
                              </span>
                            ) : (
                              <span className="text-slate-600">–</span>
                            )}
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
                                  title={`Velg ${displayBotTag(row.bot.mTag)} (${row.tournamentElo} Elo) som kandidat og frossen motstander i 5×5 Treningslab`}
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
                      <td className="py-2 px-2 text-center text-slate-500">–</td>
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
                        {standings.length > 0
                          ? `Spenn: ${Math.min(...standings.map((r) => r.tournamentElo))}–${Math.max(...standings.map((r) => r.tournamentElo))}`
                          : '—'}
                      </td>
                      <td className="py-2 px-3.5 text-right text-amber-400 font-bold">
                        {standings.reduce((acc, r) => acc + r.points, 0).toFixed(1)} p
                      </td>
                      {onTrainBotInLab && (
                        <td className="py-2 px-2.5 text-right text-emerald-300">
                          {highestRatedStandingRow
                            ? `Høyest: ${displayBotTag(highestRatedStandingRow.bot.mTag)}`
                            : '—'}
                        </td>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="px-4 pt-3 text-[11px] text-slate-400">
                Turneringen måler bare. Alle botter er fryst og lærer ikke underveis.
              </p>

              {/* Lagring: ratingen lagres automatisk når alle partiene er spilt. Ingen egen knapp. */}
              <div className="p-4 bg-slate-950/90 border-t border-slate-800 flex flex-col gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <span>Lagre turneringsresultat</span>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Ratingen lagres automatisk når alle partiene er spilt. Flere botter kan ha samme rating.
                  </p>
                </div>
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
              </div>
            </div>

            {/* Active Round Matches Strip (Up to 8 simultaneous boards per round) */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-white">
                    Kamper i Runde {selectedRoundTab} ({boardsPerRound} partier samtidig)
                  </h3>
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
                              ? `${match.moves.length}/${maxPlies} halvtrekk`
                              : `Maks ${maxPlies} halvtrekk`}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-col gap-1 min-w-0 flex-1 font-mono text-xs">
                            <div className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-white inline-block shrink-0" />
                              <span className="font-bold text-white">{displayBotTag(wBot?.mTag ?? '')}</span>
                              <span className="text-slate-400 text-[10px]">
                                ({wBot ? formatRatingDisplay(wBot, boardFormat) : '–'})
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-slate-700 border border-slate-500 inline-block shrink-0" />
                              <span className="font-bold text-slate-200">{displayBotTag(bBot?.mTag ?? '')}</span>
                              <span className="text-slate-400 text-[10px]">
                                ({bBot ? formatRatingDisplay(bBot, boardFormat) : '–'})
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
                              <span className="text-[10px] text-slate-500">
                                {match.status === 'playing' ? 'Spiller' : 'Venter'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
