import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Swords } from 'lucide-react';
import { DuelConvergence } from './DuelConvergence';
import { openingForGame, getOpenings5x5, OPENING_PLIES } from '../neuralLab/openings5x5';
import { VarietyTracker, formatVarietyLines, type VarietySummary } from '../neuralLab/gameVariety';
import { MlpValueNetwork } from '../neuralLab/mlpNetwork';
import type { SerializedMlpWeights } from '../neuralLab/mlpNetwork';
import { SeededRandom } from '../neuralLab/prng';
import { FEATURE_SET_DIMS, type FeatureSetId } from '../neuralLab/featureSets5x5';
import { FEATURE_SET_6X6_DIMS } from '../neuralLab/featureSets6x6';
import { FEATURE_SET_8X8_DIMS } from '../neuralLab/featureSets8x8';
import {
  LabTournamentBot,
  getBotSearchDepth,
  getBotBrainFormat,
  formatBotDisplayTag,
  createNetForBot,
  createNetForBotOnBoard,
  canBotPlayOnBoard,
  getBotFormatRating,
  getBotFormatGames,
} from '../neuralLab/labTournamentBots';
import { playOneGame, playGameSteps, defaultMaxPliesFor } from '../neuralLab/matchRunner';
import type { GameBoardFormat, GameEndKind, PlayGameOptions, PlyInfo } from '../neuralLab/matchRunner';
import { DuelLiveBoard, DUEL_SPEEDS } from './DuelLiveBoard';
import type { DuelBotLabel, DuelLivePhase, DuelMoveEntry, DuelSpeed } from './DuelLiveBoard';
import { BotProfile } from '../types/bot';
import { createZeroWeightsLike } from '../services/avaBots';
import { HumanVsBotView } from './HumanVsBotView';
import { BotListFilterBar } from './BotListFilterBar';
import {
  canPlayD1,
  countByBrain,
  countByDepth,
  effectiveDepth,
  visibleBots,
} from '../neuralLab/botListFilter';
import { displayBotName, displayBotTag } from '../neuralLab/botDisplayName';
import { ESTABLISHED_RATING_MIN_GAMES } from '../neuralLab/brainInspection';
import { QuickRatingPanel } from './QuickRatingPanel';
import type { QuickRef, QuickRatingSaveTarget } from './QuickRatingPanel';

interface DuelViewProps {
  labBots: LabTournamentBot[];
  labBotsLoaded: boolean;
  userBots: BotProfile[];
  /** Lagrer Hurtigrating-anslag som rating for én lab-bot på ett brett (koblet i App). */
  onSaveBotRating?: (
    botId: string,
    board: GameBoardFormat,
    rating: number,
    games: number
  ) => void | Promise<void>;
}

type DuelMode = 'bot-mot-bot' | 'meg-mot-bot';

export interface Participant {
  key: string;
  label: string;
  tag: string; // kort navn i resultatet, f.eks. M7 eller Zero v0.1
  isKids: boolean;
  weights: SerializedMlpWeights;
  searchDepth: number; // native søkedybde (kun lab-botter); barnebotter er alltid D0
  brainFormat: '5x5' | '6x6' | '8x8'; // hvilket brett hjernen er laget for; barnebotter er '5x5'
  featureSet?: FeatureSetId; // satt for 5MV2-, 6MV2- og 8MV2-botter (inntakssett A–D; 6MV2 og 8MV2 bare D); mangler for vanlige botter og barnebotter
}

interface GameRec {
  aWhite: boolean;
  result: '1-0' | '0-1' | '1/2-1/2';
  endKind: GameEndKind;
  plies: number;
  aScore: 0 | 0.5 | 1;
}

/** Målt rating for en deltaker: barnebotter er fast 100, ellers botens rating på brettet (minst 10 partier). */
interface RefRating {
  rating: number;
  games: number | null; // null = fast referanse (barnebot)
}

interface RunConfig {
  aLabel: string;
  bLabel: string;
  aDepth: number;
  bDepth: number;
  board: GameBoardFormat;
  maxPlies: number;
  total: number;
  aInfo: DuelBotLabel;
  bInfo: DuelBotLabel;
  /** Målt rating for A og B på dette brettet (null hvis boten ikke har målt rating for valgt dybde). */
  aRef: RefRating | null;
  bRef: RefRating | null;
  /** 'varied' = åpninger fra listen over alle ulike stillinger etter 4 halvtrekk (bare 5×5) */
  openings: 'same' | 'varied';
}

/** Partiet som vises trekk for trekk akkurat nå (kun «Se partiene») */
interface LiveState {
  gameNo: number;
  aWhite: boolean;
  current: PlyInfo | null;
  moves: DuelMoveEntry[];
  endNote: string | null;
}

/** «Bare resultat (raskt)» eller «Se partiene» */
type ShowMode = 'raskt' | 'se';

const DEFAULT_VISUAL_COUNT = 3;
const BRAIN_LABEL: Record<Participant['brainFormat'], string> = { '5x5': '5M', '6x6': '6M', '8x8': '8M' };
/** Hjernetagg i resultatlinjen: barnebot «Barn», 5MV2/6MV2/8MV2 for botter med inntakssett, ellers brettet. */
const brainLabelOf = (p: Participant): string =>
  p.isKids
    ? 'Barn'
    : p.featureSet !== undefined
      ? (p.brainFormat === '6x6' ? '6MV2' : p.brainFormat === '8x8' ? '8MV2' : '5MV2')
      : BRAIN_LABEL[p.brainFormat];

function botInfo(p: Participant | undefined, depth: number): DuelBotLabel {
  return {
    fullName: `${p?.tag ?? '?'}-D${depth}`,
    brain: !p ? '' : brainLabelOf(p),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** Etablert rating på valgt brett (Duell-filteret og referansene i Hurtigrating): barnebot fast 100, lab-bot med minst ESTABLISHED_RATING_MIN_GAMES partier. */
function establishedRatingOn(
  p: Participant,
  board: GameBoardFormat,
  botByKey: Map<string, LabTournamentBot>
): RefRating | null {
  if (p.isKids) return { rating: 100, games: null };
  const bot = botByKey.get(p.key);
  if (!bot) return null;
  const rating = getBotFormatRating(bot, board);
  if (rating === null) return null;
  const games = getBotFormatGames(bot, board);
  return games >= ESTABLISHED_RATING_MIN_GAMES ? { rating, games } : null;
}

const COUNT_PRESETS = [20, 50, 100, 200, 500];
const MIN_GAMES = 2;
const MAX_GAMES = 2000;
const BATCH_MS = 40;
const SEED_BASE = 70000;
/** Egen seed-serie per referanse i Hurtigrating (større enn duellens, så de ikke overlapper). */
const QUICK_SEED_STEP = 1000000;
const TIE_BREAK_NOISE = 0.015;

const END_LABELS: Record<GameEndKind, string> = {
  checkmate: 'Sjakk matt',
  stalemate: 'Patt',
  threefold: 'Tre gjentakelser',
  halfmove100: '100 halvtrekk uten bondetrekk eller slag',
  max_plies: 'Maks lengde nådd',
  insufficient: 'For lite materiell',
  other_draw: 'Annen remis',
};
const END_KINDS: GameEndKind[] = [
  'checkmate',
  'stalemate',
  'threefold',
  'halfmove100',
  'max_plies',
  'insufficient',
  'other_draw',
];

function scoreFor(aWhite: boolean, result: GameRec['result']): 0 | 0.5 | 1 {
  if (result === '1/2-1/2') return 0.5;
  const whiteWon = result === '1-0';
  return whiteWon === aWhite ? 1 : 0;
}

function clampP(p: number, n: number): number {
  const lo = 0.5 / n;
  const hi = 1 - 0.5 / n;
  return Math.min(hi, Math.max(lo, p));
}

function diffFromScore(p: number): number {
  return -400 * Math.log10(1 / p - 1);
}

function tally(list: GameRec[]) {
  let w = 0;
  let d = 0;
  let l = 0;
  for (const g of list) {
    if (g.aScore === 1) w++;
    else if (g.aScore === 0.5) d++;
    else l++;
  }
  const n = list.length;
  const pts = w + 0.5 * d;
  return { n, w, d, l, pts, score: n > 0 ? pts / n : null };
}

/** Anslått ratingforskjell fra denne duellen (95 % intervall fra standardfeil på scoren). */
function ratingEstimate(list: GameRec[]) {
  const n = list.length;
  if (n === 0) return null;
  const mean = list.reduce((s, g) => s + g.aScore, 0) / n;
  const meanSq = list.reduce((s, g) => s + g.aScore * g.aScore, 0) / n;
  const variance = Math.max(0, meanSq - mean * mean);
  const se = Math.sqrt(variance / n);
  const p = clampP(mean, n);
  const pLow = clampP(mean - 1.96 * se, n);
  const pHigh = clampP(mean + 1.96 * se, n);
  return {
    diff: diffFromScore(p),
    low: diffFromScore(pLow),
    high: diffFromScore(pHigh),
  };
}

function signed(x: number): string {
  const r = Math.round(x);
  if (r === 0) return '0';
  return (r > 0 ? '+' : '−') + Math.abs(r);
}

function formatSeconds(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return m > 0 ? `${m} min ${rest} s` : `${rest} s`;
}

/** Kopi av et sett der ett element er slått av eller på (brukes av hjernefilteret). */
function toggleSetItem(current: Set<string>, item: string): Set<string> {
  const next = new Set(current);
  if (next.has(item)) next.delete(item);
  else next.add(item);
  return next;
}

const Pill: React.FC<{
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}> = ({ active, disabled, onClick, title, children }) => (
  <button
    type="button"
    disabled={disabled}
    title={title}
    onClick={onClick}
    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
      active
        ? 'bg-amber-400 border-amber-300 text-slate-950 font-bold shadow-sm'
        : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
    } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
  >
    {children}
  </button>
);

export const DuelView: React.FC<DuelViewProps> = ({ labBots, labBotsLoaded, userBots, onSaveBotRating }) => {
  const labSorted = useMemo(
    () => [...labBots].sort((x, y) => x.generationIndex - y.generationIndex),
    [labBots]
  );

  const participants = useMemo<Participant[]>(() => {
    const list: Participant[] = labSorted.map((b) => ({
      key: `lab:${b.id}`,
      label: `${formatBotDisplayTag(b)} · ${displayBotName(b.name)}`,
      tag: displayBotTag(b.mTag),
      isKids: false,
      weights: b.weights,
      searchDepth: getBotSearchDepth(b),
      brainFormat: getBotBrainFormat(b),
      featureSet: b.featureSet,
    }));
    // Malen for barnebotter er alltid en vanlig 5×5-K-bot (ikke 5MV2), så nullvektene får 335 inntak
    const kMal = labSorted.find((b) => b.featureSet === undefined && getBotBrainFormat(b) === '5x5');
    if (kMal) {
      // Barnebotter har ingen hjerne: nullvekter, D0 (samme som turneringen)
      const zero = createZeroWeightsLike(kMal.weights);
      for (const ub of userBots) {
        list.push({
          key: `kids:${ub.id}`,
          label: `★ ${displayBotName(ub.name)}`,
          tag: displayBotName(ub.name),
          isKids: true,
          weights: zero,
          searchDepth: 0,
          brainFormat: '5x5',
        });
      }
    }
    return list;
  }, [labSorted, userBots]);

  // Nett per bot for brettet som er valgt i duellen (nettene bygges på nytt når brettet endres).
  // 6M på 8×8 får det utvidede 842-nettet. Barnebotter har alltid nullvekter og 5×5-nett.
  const netByKeyForBoard = (board: GameBoardFormat): Map<string, MlpValueNetwork> => {
    const map = new Map<string, MlpValueNetwork>();
    for (const b of labSorted) {
      if (!canBotPlayOnBoard(b, board)) continue;
      map.set(`lab:${b.id}`, createNetForBotOnBoard(b, board, labSorted));
    }
    for (const p of participants) {
      if (p.isKids) map.set(p.key, createNetForBot({ brainFormat: p.brainFormat, weights: p.weights }));
    }
    return map;
  };
  // «Meg mot bot» har eget brettvalg (5×5 og 8×8). Nettene der bygges for 8×8, så 6M-botter (D0) spiller 842-nettet.
  // 5MV2-botter spiller bare 5×5 (nettet har flere inntak), så de får 5×5-nett og er ikke med i 8×8-kartet.
  const humanNetByKey = useMemo(() => {
    const map = netByKeyForBoard('8x8');
    for (const b of labSorted) {
      if (b.featureSet !== undefined && canBotPlayOnBoard(b, '5x5')) {
        map.set(`lab:${b.id}`, createNetForBotOnBoard(b, '5x5', labSorted));
      }
    }
    return map;
  }, [labSorted, participants]);

  // Botter som kan spille på 8×8 (6M og 8M med D0 og D1, 5M og barnebotter). HumanVsBotView velger selv brett og filtrerer på hjerne
  const humanParticipants = useMemo<Participant[]>(
    () => participants.filter((p) => canBotPlayOnBoard(p, '8x8') || canBotPlayOnBoard(p, '5x5')),
    [participants]
  );

  // Lab-botene per nøkkel (for målt rating i filteret og Hurtigrating)
  const botByKey = useMemo(
    () => new Map<string, LabTournamentBot>(labSorted.map((b): [string, LabTournamentBot] => [`lab:${b.id}`, b])),
    [labSorted]
  );

  // Temp-buffer til Hurtigrating (samme størrelse som duellen)
  const quickTempInput = useMemo(
    () => new Float32Array(Math.max(FEATURE_SET_DIMS.D, FEATURE_SET_6X6_DIMS.D, FEATURE_SET_8X8_DIMS.D, 842)),
    []
  );

  const defaultAKey = labSorted[0] ? `lab:${labSorted[0].id}` : participants[0]?.key ?? '';
  const defaultBKey = labSorted[labSorted.length - 1]
    ? `lab:${labSorted[labSorted.length - 1].id}`
    : participants[0]?.key ?? '';

  // Konfigurasjon
  const [board, setBoard] = useState<GameBoardFormat>('5x5');
  const netByKey = useMemo(() => netByKeyForBoard(board), [labSorted, participants, board]);
  const [countInput, setCountInput] = useState<number>(100);
  const [aKeyPick, setAKeyPick] = useState<string | null>(null);
  const [bKeyPick, setBKeyPick] = useState<string | null>(null);
  // Dybdefilter per side (0 = D0, 1 = D1). D-knappene filtrerer listen og velger dybde for den siden.
  const [aDepthPick, setADepthPick] = useState<0 | 1>(0);
  const [bDepthPick, setBDepthPick] = useState<0 | 1>(0);
  // Hjernefilter per side (tom = alle)
  const [aBrain, setABrain] = useState<Set<string>>(() => new Set());
  const [bBrain, setBBrain] = useState<Set<string>>(() => new Set());
  // Filter «Etablert rating» per side (av = alle botter)
  const [aEst, setAEst] = useState<boolean>(false);
  const [bEst, setBEst] = useState<boolean>(false);
  // Visning: rask («Bare resultat») eller trekk for trekk («Se partiene»)
  const [viewMode, setViewMode] = useState<ShowMode>('raskt');
  const [speed, setSpeed] = useState<DuelSpeed>('normal');
  const [visAlle, setVisAlle] = useState<boolean>(false);
  const [visCountInput, setVisCountInput] = useState<number>(DEFAULT_VISUAL_COUNT);

  // Hvem spiller: bot mot bot (duellen) eller meg mot bot
  const [mode, setMode] = useState<DuelMode>('bot-mot-bot');

  function switchMode(next: DuelMode) {
    if (next === mode) return;
    // Stopp en bot-mot-bot-duell som kjører, så den ikke fortsetter i den andre modusen
    stopRef.current = true;
    setMode(next);
  }

  // Kjøring
  const [running, setRunning] = useState<boolean>(false);
  const [games, setGames] = useState<GameRec[]>([]);
  const [openingMode, setOpeningMode] = useState<'same' | 'varied'>('same');
  const [variety, setVariety] = useState<VarietySummary | null>(null);
  const [runConfig, setRunConfig] = useState<RunConfig | null>(null);
  const [startedAt, setStartedAt] = useState<number>(0);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [live, setLive] = useState<LiveState | null>(null);
  const [visualPlaying, setVisualPlaying] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);
  const [lastStopped, setLastStopped] = useState<boolean>(false);
  const stopRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  const skipRef = useRef<boolean>(false);
  const speedRef = useRef<DuelSpeed>('normal');

  useEffect(() => {
    return () => {
      stopRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const h = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(h);
  }, [running]);

  // Hvilke botter som er med per brett (regler i canBotPlayOnBoard, labTournamentBots.ts):
  // 5×5: bare 5×5-hjerner. 6×6: 5×5-botter med D0 (og barnebotter), 6M med D0.
  // 8×8: 5×5-hjerner (D0 og D1), 6M og 8M (D0 og D1), barnebotter.
  const boardParticipants: Participant[] = participants.filter((p) => canBotPlayOnBoard(p, board));
  const depthCounts = countByDepth(boardParticipants, board);
  const brainCounts = countByBrain(boardParticipants);
  // Listene for A og B: D-filter, hjernefilter og alfabetisk sortering, hver for seg
  const aDFilter = effectiveDepth(boardParticipants, aDepthPick, board);
  const bDFilter = effectiveDepth(boardParticipants, bDepthPick, board);
  // Listene med etablert-filter av (bare botter med etablert rating på brettet, når filteret er på)
  const isEstablished = (p: Participant) => establishedRatingOn(p, board, botByKey) !== null;
  const listFor = (depth: 0 | 1, brain: Set<string>, est: boolean): Participant[] => {
    const base = visibleBots(boardParticipants, depth, brain, board);
    return est ? base.filter(isEstablished) : base;
  };
  const aList = listFor(aDepthPick, aBrain, aEst);
  const bList = listFor(bDepthPick, bBrain, bEst);
  const aEstCount = visibleBots(boardParticipants, aDepthPick, aBrain, board).filter(isEstablished).length;
  const bEstCount = visibleBots(boardParticipants, bDepthPick, bBrain, board).filter(isEstablished).length;
  const pickFrom = (list: Participant[], key: string | null): Participant | undefined =>
    list.find((p) => p.key === key) ??
    (key ? list.find((p) => p.key === key.replace(/__D\d+$/, '')) : undefined) ??
    list[0];
  const aP = pickFrom(aList, aKeyPick ?? defaultAKey);
  const bP = pickFrom(bList, bKeyPick ?? defaultBKey);

  // D1 på 5×5 og 8×8 for 5×5-lab-botter, og på 8×8 for 6M- og 8M-hjerner. Barnebotter er alltid D0.
  const depthAllowed = (p: Participant | undefined) => !!p && canPlayD1(p, board);
  const aD = depthAllowed(aP) ? aDFilter : 0;
  const bD = depthAllowed(bP) ? bDFilter : 0;

  // Endrer D-filter, hjernefilter eller etablert-filter for én side. Faller valgt bot ut, byttes den til første i listen.
  function changeSide(side: 'A' | 'B', patch: { depth?: 0 | 1; brain?: Set<string>; est?: boolean }) {
    const isA = side === 'A';
    const depth = patch.depth ?? (isA ? aDepthPick : bDepthPick);
    const brain = patch.brain ?? (isA ? aBrain : bBrain);
    const est = patch.est ?? (isA ? aEst : bEst);
    if (patch.depth !== undefined) (isA ? setADepthPick : setBDepthPick)(patch.depth);
    if (patch.brain !== undefined) (isA ? setABrain : setBBrain)(patch.brain);
    if (patch.est !== undefined) (isA ? setAEst : setBEst)(patch.est);
    const current = isA ? aP : bP;
    const next = listFor(depth, brain, est);
    if (!current || !next.some((p) => p.key === current.key)) {
      (isA ? setAKeyPick : setBKeyPick)(next[0]?.key ?? null);
    }
  }

  const rawCount = Number.isFinite(countInput) ? Math.round(countInput) : MIN_GAMES;
  const clampedCount = Math.min(MAX_GAMES, Math.max(MIN_GAMES, rawCount));
  const total = clampedCount % 2 === 1 ? clampedCount + 1 : clampedCount;
  const half = total / 2;

  const maxPliesForBoard = defaultMaxPliesFor(board);
  const canStart = !running && !!aP && !!bP && participants.length > 0;
  // Varierte åpninger finnes bare for 5×5. Hvert par av partier (A hvit, A svart) bruker samme åpning.
  const variedOpenings = openingMode === 'varied' && board === '5x5';

  // Antall partier som vises trekk for trekk (tallfeltet, eller alle)
  const visCount = Number.isFinite(visCountInput)
    ? Math.min(MAX_GAMES, Math.max(1, Math.round(visCountInput)))
    : DEFAULT_VISUAL_COUNT;

  function speedMs(): number {
    return DUEL_SPEEDS.find((s) => s.id === speedRef.current)?.ms ?? 1200;
  }

  /** Målt rating for en deltaker på valgt brett, eller null hvis den ikke finnes for valgt dybde. */
  function refRatingFor(p: Participant, depth: number): RefRating | null {
    if (p.isKids) return { rating: 100, games: null };
    if (depth !== p.searchDepth) return null;
    const bot = labSorted.find((b) => `lab:${b.id}` === p.key);
    if (!bot) return null;
    const rating = getBotFormatRating(bot, board);
    const games = getBotFormatGames(bot, board);
    if (rating === null || games < 10) return null;
    return { rating, games };
  }

  function startDuel() {
    if (!canStart || !aP || !bP) return;
    const aNet = netByKey.get(aP.key);
    const bNet = netByKey.get(bP.key);
    if (!aNet || !bNet) return;

    const cfg: RunConfig = {
      aLabel: aP.tag,
      bLabel: bP.tag,
      aDepth: aD,
      bDepth: bD,
      board,
      maxPlies: maxPliesForBoard,
      total,
      aInfo: botInfo(aP, aD),
      bInfo: botInfo(bP, bD),
      aRef: refRatingFor(aP, aD),
      bRef: refRatingFor(bP, bD),
      openings: variedOpenings ? 'varied' : 'same',
    };
    const tracker = new VarietyTracker();
    setVariety(null);
    stopRef.current = false;
    skipRef.current = false;
    pausedRef.current = false;
    speedRef.current = speed;
    const t0 = Date.now();
    // Hvor mange av de første partiene som vises trekk for trekk. Alle partier spilles etter samme seed som før.
    const visualN = viewMode === 'se' ? (visAlle ? total : Math.min(total, visCount)) : 0;
    setRunConfig(cfg);
    setGames([]);
    setStartedAt(t0);
    setNow(t0);
    setEndedAt(null);
    setLive(null);
    setPaused(false);
    setLastStopped(false);
    setVisualPlaying(visualN > 0);
    setRunning(true);

    // Bufferen må romme største inntakssett: 835 (5MV2), 1198 (6MV2), 2122 (8MV2) og 842 (8×8-hjerner)
    const tempInput = new Float32Array(Math.max(FEATURE_SET_DIMS.D, FEATURE_SET_6X6_DIMS.D, FEATURE_SET_8X8_DIMS.D, 842));
    // Oppsett for parti nummer i: farger, dybder og seed følger indeksen (samme som før)
    const gameOpts = (i: number, recordMoves: boolean): PlayGameOptions => {
      const aWhite = i % 2 === 0;
      return {
        board,
        whiteNet: aWhite ? aNet : bNet,
        blackNet: aWhite ? bNet : aNet,
        whiteDepth: aWhite ? aD : bD,
        blackDepth: aWhite ? bD : aD,
        rng: new SeededRandom(SEED_BASE + i * 97),
        tempInput,
        tieBreakNoise: TIE_BREAK_NOISE,
        maxPlies: maxPliesForBoard,
        recordMoves,
        ...(variedOpenings
          ? (() => {
              const op = openingForGame(i);
              return { startState: op.state, startPlies: op.uci.length };
            })()
          : {}),
      };
    };
    // Registrerer et ferdig parti i variasjonsmålingen (åpningstrekkene regnes med)
    const trackGame = (i: number, aWhite: boolean, moves: { uci: string; boardSnapshot?: number[] }[]) => {
      const op = variedOpenings ? openingForGame(i) : null;
      const opening = op ? op.uci.map((u, k) => ({ uci: u, boardSnapshot: op.plyBoards[k] })) : [];
      tracker.add({
        whiteBotId: aWhite ? 'A' : 'B',
        blackBotId: aWhite ? 'B' : 'A',
        moves: [...opening, ...moves],
      });
    };

    // Pause: venter til Fortsett, Neste parti eller Stopp
    const waitWhilePaused = async () => {
      while (pausedRef.current && !stopRef.current && !skipRef.current) {
        await sleep(100);
      }
    };
    // Venter ms, men avbrytes straks ved Neste parti eller Stopp. Ved 0 (Maks) gis bare en runde til tegning.
    const pauseMs = async (ms: number) => {
      if (ms <= 0 || skipRef.current) {
        await sleep(0);
        return;
      }
      const end = Date.now() + ms;
      while (!skipRef.current && !stopRef.current) {
        const left = end - Date.now();
        if (left <= 0) break;
        await sleep(Math.min(50, left));
      }
    };
    const endPauseMs = () => {
      const ms = speedMs();
      // Pausen mellom partier: 1,5–3 s for Rolig/Normal/Lynrask, ingen pause for Maks
      return ms <= 0 ? 0 : Math.max(1500, Math.min(3000, Math.floor(ms)));
    };

    // Spiller ett parti trekk for trekk. Returnerer null hvis duellen stoppes midt i partiet (ikke telt).
    const playVisualGame = async (i: number): Promise<GameRec | null> => {
      const aWhite = i % 2 === 0;
      skipRef.current = false;
      const gen = playGameSteps(gameOpts(i, true));
      const vop = variedOpenings ? openingForGame(i) : null;
      setLive({
        gameNo: i + 1,
        aWhite,
        current: vop
          ? {
              ply: vop.uci.length,
              moverTurn: vop.movers[vop.movers.length - 1],
              uci: vop.uci[vop.uci.length - 1],
              from: vop.lastFrom,
              to: vop.lastTo,
              boardSnapshot: vop.board,
              dim: 5,
            }
          : null,
        moves: vop ? vop.uci.map((u, k) => ({ uci: u, moverTurn: vop.movers[k] })) : [],
        endNote: null,
      });
      let step = gen.next();
      while (!step.done) {
        await waitWhilePaused();
        if (stopRef.current) return null;
        const info = step.value;
        setLive((prev) =>
          prev
            ? {
                ...prev,
                current: info,
                moves: [...prev.moves, { uci: info.uci, moverTurn: info.moverTurn }],
              }
            : prev
        );
        await pauseMs(speedMs());
        if (stopRef.current) return null;
        step = gen.next();
      }
      const res = step.value;
      trackGame(i, aWhite, res.moves);
      const rec: GameRec = {
        aWhite,
        result: res.result,
        endKind: res.endKind,
        plies: res.plies,
        aScore: scoreFor(aWhite, res.result),
      };
      const winnerText = rec.aScore === 1 ? 'A vant' : rec.aScore === 0 ? 'B vant' : 'Remis';
      setLive((prev) =>
        prev ? { ...prev, endNote: `Parti ${i + 1}: ${winnerText} · ${END_LABELS[rec.endKind]}` } : prev
      );
      await waitWhilePaused();
      await pauseMs(endPauseMs());
      skipRef.current = false;
      return rec;
    };

    const runGames = async () => {
      let i = 0;
      while (i < total && !stopRef.current) {
        if (i < visualN) {
          const rec = await playVisualGame(i);
          if (!rec) break;
          setGames((prev) => [...prev, rec]);
          setVariety(tracker.summary());
          i++;
          if (i >= visualN) setVisualPlaying(false);
          continue;
        }
        const batch: GameRec[] = [];
        const batchStart = performance.now();
        while (i < total && !stopRef.current && performance.now() - batchStart < BATCH_MS) {
          const aWhite = i % 2 === 0;
          const res = playOneGame(gameOpts(i, true));
          trackGame(i, aWhite, res.moves);
          batch.push({
            aWhite,
            result: res.result,
            endKind: res.endKind,
            plies: res.plies,
            aScore: scoreFor(aWhite, res.result),
          });
          i++;
        }
        if (batch.length > 0) {
          setGames((prev) => [...prev, ...batch]);
          setVariety(tracker.summary());
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      pausedRef.current = false;
      setPaused(false);
      setVisualPlaying(false);
      setLastStopped(stopRef.current);
      setRunning(false);
      setEndedAt(Date.now());
    };
    void runGames();
  }

  function stopDuel() {
    stopRef.current = true;
    pausedRef.current = false;
    setPaused(false);
  }

  function togglePause() {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  }

  // Neste parti: spill det pågående partiet ferdig raskt og gå videre
  function skipGame() {
    skipRef.current = true;
    pausedRef.current = false;
    setPaused(false);
  }

  function changeSpeed(s: DuelSpeed) {
    speedRef.current = s;
    setSpeed(s);
  }

  const stats = useMemo(
    () => ({
      total: tally(games),
      white: tally(games.filter((g) => g.aWhite)),
      black: tally(games.filter((g) => !g.aWhite)),
    }),
    [games]
  );

  const estimate = useMemo(() => ratingEstimate(games), [games]);
  const gameScores = useMemo(() => games.map((g) => g.aScore as number), [games]);

  const endCounts = useMemo(() => {
    const counts: Record<GameEndKind, number> = {
      checkmate: 0,
      stalemate: 0,
      threefold: 0,
      halfmove100: 0,
      max_plies: 0,
      insufficient: 0,
      other_draw: 0,
    };
    for (const g of games) counts[g.endKind]++;
    return counts;
  }, [games]);

  const avgPlies = useMemo(
    () => (games.length > 0 ? games.reduce((s, g) => s + g.plies, 0) / games.length : null),
    [games]
  );

  const elapsedMs = startedAt > 0 ? (endedAt ?? now) - startedAt : 0;
  const played = games.length;
  const runTotal = runConfig?.total ?? total;
  const etaMs =
    running && played > 0 ? ((runTotal - played) * elapsedMs) / played : null;

  const livePhase: DuelLivePhase = running
    ? visualPlaying
      ? 'visning'
      : 'bakgrunn'
    : lastStopped
    ? 'stoppet'
    : 'ferdig';

  const boardOptions: { id: GameBoardFormat | '7x7'; label: string; enabled: boolean }[] = [
    { id: '5x5', label: '5×5', enabled: true },
    { id: '6x6', label: '6×6', enabled: true },
    { id: '8x8', label: '8×8', enabled: true },
    { id: '7x7', label: '7×7 (kommer senere)', enabled: false },
  ];

  const renderBotCard = (
    side: 'A' | 'B',
    title: string,
    p: Participant | undefined,
    list: Participant[],
    brain: Set<string>,
    depthFilter: 0 | 1
  ) => {
    const note = !p
      ? null
      : p.isKids
      ? 'Barnebotter er alltid D0.'
      : board === '6x6'
      ? 'D1 finnes foreløpig ikke på 6×6.'
      : null;
    return (
      <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-2">
        <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{title}</div>
        <BotListFilterBar
          counts={brainCounts}
          selected={brain}
          onToggle={(tag) => changeSide(side, { brain: toggleSetItem(brain, tag) })}
          onClear={() => changeSide(side, { brain: new Set<string>() })}
          board={board}
          disabled={running}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Pill
            active={side === 'A' ? aEst : bEst}
            disabled={running}
            title={`Bare botter med etablert rating (minst ${ESTABLISHED_RATING_MIN_GAMES} ratingpartier på ${board})`}
            onClick={() => changeSide(side, { est: !(side === 'A' ? aEst : bEst) })}
          >
            {`Etablert rating (≥${ESTABLISHED_RATING_MIN_GAMES} partier) (${side === 'A' ? aEstCount : bEstCount})`}
          </Pill>
        </div>
        {list.length === 0 ? (
          <p className="text-sm text-slate-400">Ingen botter passer filteret</p>
        ) : (
          <select
            value={p?.key ?? ''}
            disabled={running}
            onChange={(e) => (side === 'A' ? setAKeyPick : setBKeyPick)(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-100 disabled:opacity-50"
          >
            {list.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        )}
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400 font-mono">Søkedybde:</span>
          <Pill
            active={depthFilter === 0}
            disabled={running}
            onClick={() => changeSide(side, { depth: 0 })}
          >
            {`D0 (${depthCounts.D0})`}
          </Pill>
          <Pill
            active={depthFilter === 1}
            disabled={running || depthCounts.D1 === 0}
            title={depthCounts.D1 === 0 ? 'Ingen botter på dette brettet kan spille D1' : undefined}
            onClick={() => changeSide(side, { depth: 1 })}
          >
            {`D1 (${depthCounts.D1})`}
          </Pill>
        </div>
        {note && <p className="text-[11px] text-slate-500">{note}</p>}
      </div>
    );
  };

  // Hurtigrating: Bot A mot valgte referanser (etablerte botter som kan spille brettet, uten A selv)
  const aNetQ = aP ? netByKey.get(aP.key) : undefined;
  // Bot A som kan få lagret rating: bare lab-botter (barnebotter og bruker-botter har ingen målt rating)
  const aLabBot = aP && !aP.isKids ? botByKey.get(aP.key) : undefined;
  const aSaveTarget: QuickRatingSaveTarget | null = aLabBot
    ? {
        botId: aLabBot.id,
        botDepth: getBotSearchDepth(aLabBot),
        currentRating: getBotFormatRating(aLabBot, board),
        currentGames: getBotFormatGames(aLabBot, board),
      }
    : null;
  const quickRefs: QuickRef[] = boardParticipants.flatMap((p) => {
    if (!aP || p.key === aP.key || !canBotPlayOnBoard(p, board)) return [];
    const r = establishedRatingOn(p, board, botByKey);
    return r ? [{ key: p.key, label: p.label, rating: r.rating, games: r.games, searchDepth: p.searchDepth }] : [];
  });
  // Oppsett for ett hurtigrating-parti. Farger veksler med partinummeret, og hver referanse har sin egen seed.
  const makeQuickGameOpts = (ref: QuickRef, refIndex: number, gi: number): PlayGameOptions => {
    const refNet = netByKey.get(ref.key);
    if (!aNetQ || !refNet) throw new Error('Mangler nett for Hurtigrating');
    const aWhite = gi % 2 === 0;
    return {
      board,
      whiteNet: aWhite ? aNetQ : refNet,
      blackNet: aWhite ? refNet : aNetQ,
      whiteDepth: aWhite ? aD : ref.searchDepth,
      blackDepth: aWhite ? ref.searchDepth : aD,
      rng: new SeededRandom(SEED_BASE + (refIndex + 1) * QUICK_SEED_STEP + gi * 97),
      tempInput: quickTempInput,
      tieBreakNoise: TIE_BREAK_NOISE,
      maxPlies: maxPliesForBoard,
      recordMoves: false,
    };
  };

  const modeSwitch = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-slate-400 font-semibold mr-1">Hvem spiller</span>
      <Pill active={mode === 'bot-mot-bot'} onClick={() => switchMode('bot-mot-bot')}>
        Bot mot bot
      </Pill>
      <Pill active={mode === 'meg-mot-bot'} onClick={() => switchMode('meg-mot-bot')}>
        Meg mot bot
      </Pill>
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5 text-slate-200">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
          <Swords className="w-6 h-6 text-amber-400" />
          Duell
        </h1>
        <p className="text-sm text-slate-400">
          {mode === 'meg-mot-bot'
            ? 'Spill selv mot en bot med fryst hjerne. Partiet endrer ingen rating og lagrer ingenting.'
            : 'Sett to botter mot hverandre med fryste hjerner. Duellen endrer ingen rating og lagrer ingenting.'}
        </p>
      </header>

      {modeSwitch}

      {mode === 'meg-mot-bot' ? (
        <HumanVsBotView participants={humanParticipants} netByKey={humanNetByKey} />
      ) : (
        <>
      {labBots.length === 0 && (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 text-sm text-slate-400">
          {labBotsLoaded ? 'Ingen lab-botter er lastet ennå.' : 'Laster botter …'}
        </div>
      )}

      {/* Konfigurasjon */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-5">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider">Konfigurasjon</h2>

        <div className="space-y-2">
          <div className="text-xs text-slate-400 font-semibold">Brett</div>
          <div className="flex flex-wrap gap-2">
            {boardOptions.map((opt) => (
              <Pill
                key={opt.id}
                active={board === opt.id}
                disabled={running || !opt.enabled}
                title={opt.enabled ? undefined : 'Kommer senere'}
                onClick={() => {
                  if (opt.enabled) setBoard(opt.id as GameBoardFormat);
                }}
              >
                {opt.label}
              </Pill>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400 font-semibold">Antall partier</div>
          <div className="flex flex-wrap items-center gap-2">
            {COUNT_PRESETS.map((n) => (
              <Pill key={n} active={clampedCount === n} disabled={running} onClick={() => setCountInput(n)}>
                {n}
              </Pill>
            ))}
            <input
              type="number"
              min={MIN_GAMES}
              max={MAX_GAMES}
              value={countInput}
              disabled={running}
              onChange={(e) => setCountInput(Number(e.target.value))}
              className="w-24 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-sm font-mono text-slate-100 disabled:opacity-50"
            />
          </div>
          <p className="text-xs text-slate-500 font-mono">
            = {half} med A som hvit og {half} med A som svart ({total} partier totalt)
          </p>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400 font-semibold">Partilengde</div>
          <p className="text-sm text-slate-300 font-mono">
            Partilengde: maks {maxPliesForBoard} halvtrekk (standard for brettet)
          </p>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400 font-semibold">Åpninger</div>
          <div className="flex flex-wrap gap-2">
            <Pill active={openingMode === 'same'} disabled={running} onClick={() => setOpeningMode('same')}>
              Samme start
            </Pill>
            <Pill
              active={openingMode === 'varied'}
              disabled={running || board !== '5x5'}
              onClick={() => setOpeningMode('varied')}
            >
              Varierte åpninger
            </Pill>
          </div>
          <p className="text-xs text-slate-500 font-mono">
            {board !== '5x5'
              ? 'Varierte åpninger finnes bare for 5×5.'
              : openingMode === 'varied'
              ? `Alle ${getOpenings5x5(OPENING_PLIES).length.toLocaleString('nb-NO')} ulike stillinger etter ${OPENING_PLIES} halvtrekk, i fast rekkefølge. Hver åpning spilles to ganger med byttede farger.`
              : 'Alle partier starter fra standardoppstillingen.'}
          </p>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400 font-semibold">Visning</div>
          <div className="flex flex-wrap gap-2">
            <Pill active={viewMode === 'raskt'} disabled={running} onClick={() => setViewMode('raskt')}>
              Bare resultat (raskt)
            </Pill>
            <Pill active={viewMode === 'se'} disabled={running} onClick={() => setViewMode('se')}>
              Se partiene
            </Pill>
          </div>
          {viewMode === 'se' && (
            <div className="space-y-3 rounded-xl bg-slate-950/60 border border-slate-800 p-3">
              <div className="space-y-2">
                <div className="text-xs text-slate-400 font-semibold">Fart</div>
                <div className="flex flex-wrap gap-2">
                  {DUEL_SPEEDS.map((s) => (
                    <Pill
                      key={s.id}
                      active={speed === s.id}
                      disabled={running}
                      onClick={() => changeSpeed(s.id)}
                    >
                      {s.label}
                    </Pill>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-xs text-slate-400 font-semibold">Hvor mange partier skal vises</div>
                <div className="flex flex-wrap items-center gap-2">
                  <Pill active={!visAlle} disabled={running} onClick={() => setVisAlle(false)}>
                    De første
                  </Pill>
                  <input
                    type="number"
                    min={1}
                    max={MAX_GAMES}
                    value={visCountInput}
                    disabled={running || visAlle}
                    onChange={(e) => setVisCountInput(Number(e.target.value))}
                    className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-sm font-mono text-slate-100 disabled:opacity-50"
                  />
                  <span className="text-xs text-slate-400">partier</span>
                  <Pill active={visAlle} disabled={running} onClick={() => setVisAlle(true)}>
                    Alle
                  </Pill>
                </div>
                <p className="text-[11px] text-slate-500">
                  Resten av partiene spilles raskt i bakgrunnen og telles i resultatet.
                </p>
              </div>
              {(aD === 1 || bD === 1) && (
                <p className="text-[11px] text-amber-300">
                  D1 er tregere: ett trekk kan ta lang tid, særlig på 8×8.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {renderBotCard('A', 'Bot A', aP, aList, aBrain, aDFilter)}
          {renderBotCard('B', 'Bot B', bP, bList, bBrain, bDFilter)}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={startDuel}
            disabled={!canStart}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Start duell
          </button>
          {running && (
            <button
              type="button"
              onClick={stopDuel}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-white text-sm font-bold cursor-pointer"
            >
              Stopp
            </button>
          )}
        </div>
      </section>

      {/* Se partiene: brettet mens partiene spilles, og siste stilling etterpå */}
      {viewMode === 'se' && live && runConfig && (
        <DuelLiveBoard
          dim={runConfig.board === '8x8' ? 8 : runConfig.board === '6x6' ? 6 : 5}
          botA={runConfig.aInfo}
          botB={runConfig.bInfo}
          aWhite={live.aWhite}
          current={live.current}
          moves={live.moves}
          maxPlies={runConfig.maxPlies}
          gameNo={live.gameNo}
          gameTotal={runConfig.total}
          score={{ aWins: stats.total.w, bWins: stats.total.l, draws: stats.total.d }}
          phase={livePhase}
          paused={paused}
          speed={speed}
          endNote={live.endNote}
          onTogglePause={togglePause}
          onNext={skipGame}
          onSpeedChange={changeSpeed}
          onStop={stopDuel}
        />
      )}

      {/* Resultat */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-5">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider">Resultat</h2>

        {runConfig ? (
          <>
            <div className="space-y-1">
              <div className="text-base font-semibold text-white">
                {`${runConfig.aLabel}-D${runConfig.aDepth} mot ${runConfig.bLabel}-D${runConfig.bDepth} · ${runConfig.board} · ${runConfig.total} partier · maks ${runConfig.maxPlies} halvtrekk${runConfig.openings === 'varied' ? ' · varierte åpninger' : ''}`}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono text-slate-400">
                <span>
                  {played} / {runTotal} partier
                </span>
                <span>Brukt tid: {formatSeconds(elapsedMs)}</span>
                {running && etaMs !== null && <span>Anslått tid igjen: {formatSeconds(etaMs)}</span>}
                {!running && endedAt !== null && played < runTotal && (
                  <span className="text-amber-300">Stoppet etter {played} partier</span>
                )}
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{ width: `${runTotal > 0 ? Math.round((played / runTotal) * 100) : 0}%` }}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm font-mono">
                <thead>
                  <tr className="text-left text-xs text-slate-400 border-b border-slate-800">
                    <th className="py-2 pr-3 font-semibold">Bot</th>
                    <th className="py-2 px-2 text-right font-semibold">Partier</th>
                    <th className="py-2 px-2 text-right font-semibold">Seire (antall og %)</th>
                    <th className="py-2 px-2 text-right font-semibold">Remis (antall og %)</th>
                    <th className="py-2 px-2 text-right font-semibold">Tap (antall og %)</th>
                    <th className="py-2 px-2 text-right font-semibold">Poeng</th>
                    <th className="py-2 px-2 text-right font-semibold">Score (%)</th>
                    <th className="py-2 pl-2 text-right font-semibold" title="Ratingforskjell i Elopoeng mot motstanderen, regnet fra scoren">
                      Rating mot motstander (Elo)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Totalt', stats.total],
                      ['Når A spiller hvit (B svart)', stats.white],
                      ['Når A spiller svart (B hvit)', stats.black],
                    ] as const
                  ).map(([group, t]) => {
                    const pctOf = (x: number) =>
                      t.n > 0
                        ? `${((x / t.n) * 100).toLocaleString('nb-NO', { maximumFractionDigits: 1 })} %`
                        : '–';
                    const botRows = [
                      {
                        key: 'A',
                        name: `A · ${runConfig.aLabel}-D${runConfig.aDepth}`,
                        w: t.w,
                        d: t.d,
                        l: t.l,
                        pts: t.pts,
                        score: t.score,
                      },
                      {
                        key: 'B',
                        name: `B · ${runConfig.bLabel}-D${runConfig.bDepth}`,
                        w: t.l,
                        d: t.d,
                        l: t.w,
                        pts: t.n - t.pts,
                        score: t.score === null ? null : 1 - t.score,
                      },
                    ];
                    return (
                      <React.Fragment key={group}>
                        <tr className="bg-slate-950/60">
                          <td colSpan={8} className="py-1.5 pr-3 text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                            {group}
                          </td>
                        </tr>
                        {botRows.map((r) => (
                          <tr key={`${group}-${r.key}`} className="border-b border-slate-800/60">
                            <td className="py-2 pr-3 text-slate-200">{r.name}</td>
                            <td className="py-2 px-2 text-right text-slate-300">{t.n}</td>
                            <td className="py-2 px-2 text-right text-emerald-300">
                              {r.w} <span className="text-slate-400">({pctOf(r.w)})</span>
                            </td>
                            <td className="py-2 px-2 text-right text-sky-300">
                              {r.d} <span className="text-slate-400">({pctOf(r.d)})</span>
                            </td>
                            <td className="py-2 px-2 text-right text-rose-300">
                              {r.l} <span className="text-slate-400">({pctOf(r.l)})</span>
                            </td>
                            <td className="py-2 px-2 text-right">
                              {r.pts.toLocaleString('nb-NO', { maximumFractionDigits: 1 })}
                            </td>
                            <td className="py-2 px-2 text-right font-bold text-amber-300">
                              {r.score === null
                                ? '–'
                                : `${(r.score * 100).toLocaleString('nb-NO', { maximumFractionDigits: 1 })} %`}
                            </td>
                            <td className="py-2 pl-2 text-right font-bold text-sky-300">
                              {r.score === null || t.n === 0
                                ? '–'
                                : `${signed(diffFromScore(clampP(r.score, t.n)))} Elo`}
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Anslått ratingforskjell
              </div>
              {estimate ? (
                <p className="text-sm text-white">
                  {`${runConfig.aLabel}-D${runConfig.aDepth} er cirka ${Math.abs(Math.round(estimate.diff))} ratingpoeng ${
                    Math.round(estimate.diff) >= 0 ? 'sterkere' : 'svakere'
                  } (95 %: ${signed(estimate.low)} til ${signed(estimate.high)})`}
                </p>
              ) : (
                <p className="text-sm text-slate-500">Ingen partier spilt ennå.</p>
              )}
              {estimate && (runConfig.bRef || runConfig.aRef) && (
                <p className="text-sm text-amber-200">
                  {runConfig.bRef
                    ? `Estimert rating for ${runConfig.aLabel}-D${runConfig.aDepth}: ${Math.round(runConfig.bRef.rating + estimate.diff)} (95 %: ${Math.round(runConfig.bRef.rating + estimate.low)} til ${Math.round(runConfig.bRef.rating + estimate.high)}), ut fra ${runConfig.bLabel}-D${runConfig.bDepth} med rating ${Math.round(runConfig.bRef.rating)}${runConfig.bRef.games === null ? ' (fast)' : ` (${runConfig.bRef.games} partier)`}.`
                    : runConfig.aRef
                      ? `Estimert rating for ${runConfig.bLabel}-D${runConfig.bDepth}: ${Math.round(runConfig.aRef.rating - estimate.diff)} (95 %: ${Math.round(runConfig.aRef.rating - estimate.high)} til ${Math.round(runConfig.aRef.rating - estimate.low)}), ut fra ${runConfig.aLabel}-D${runConfig.aDepth} med rating ${Math.round(runConfig.aRef.rating)}${runConfig.aRef.games === null ? ' (fast)' : ` (${runConfig.aRef.games} partier)`}.`
                      : ''}
                </p>
              )}
              {estimate && !runConfig.bRef && !runConfig.aRef && (
                <p className="text-[11px] text-slate-500">
                  Ingen av botene har målt rating på dette brettet (minst 10 partier), så et tall kan ikke regnes ut. Velg en motstander med rating.
                </p>
              )}
              <p className="text-[11px] text-slate-500">
                Ratingforskjellen og estimatet er anslag fra denne duellen og endrer ikke rating i tabellene.
              </p>
            </div>

            {variety && (
              <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1">
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  Variasjon ({runConfig.openings === 'varied' ? 'varierte åpninger' : 'samme start'})
                </div>
                {formatVarietyLines(variety).map((line) => (
                  <p key={line} className="text-xs font-mono text-slate-300">
                    {line}
                  </p>
                ))}
              </div>
            )}

            <DuelConvergence
              scores={gameScores}
              aName={`${runConfig.aLabel}-D${runConfig.aDepth}`}
              bName={`${runConfig.bLabel}-D${runConfig.bDepth}`}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  Slik endte partiene
                </div>
                {END_KINDS.map((k) => (
                  <div key={k} className="flex justify-between text-sm">
                    <span className="text-slate-300">{END_LABELS[k]}</span>
                    <span className="font-mono text-slate-100">{endCounts[k]}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  Gjennomsnittlig partilengde
                </div>
                <div className="text-sm font-mono text-slate-100">
                  {avgPlies === null ? '–' : `${avgPlies.toLocaleString('nb-NO', { maximumFractionDigits: 1 })} halvtrekk`}
                </div>
              </div>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-400">Ingen duell kjørt ennå. Velg botter og trykk «Start duell».</p>
        )}
      </section>

      {aP && aNetQ && (
        <QuickRatingPanel
          key={`${board}|${aP.key}|${aD}`}
          board={board}
          aName={`${aP.tag}-D${aD}`}
          aDepth={aD}
          aSave={aSaveTarget}
          refs={quickRefs}
          disabled={running}
          makeGameOpts={makeQuickGameOpts}
          onSaveBotRating={onSaveBotRating}
        />
      )}
        </>
      )}
    </div>
  );
};
