import { CustomFigureConfig, DEFAULT_FIGURE_CONFIGS } from './customBot';
import { TIME_CONTROL_PRESETS, TimeControlId } from './chess';

export type BotColorVariant = 'sky' | 'amber' | 'emerald' | 'purple' | 'rose' | 'indigo';

export type ChessFormatCategory = 'blitz' | 'rapid' | 'classical';
export type RatedTimeFormatKey = 'untimed' | TimeControlId;

export interface FormatRatingRecord {
  elo: number;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  lastDelta: number;
}

export interface PlayerFormatRatings {
  categories: Record<ChessFormatCategory, FormatRatingRecord>;
  byTimeControl: Record<RatedTimeFormatKey, FormatRatingRecord>;
}

export interface FormatMetadata {
  category: ChessFormatCategory;
  categoryLabel: string;
  shortLabel: string;
  formatKey: RatedTimeFormatKey;
  timeControlLabel: string;
  defaultKFactor: number;
  description: string;
}

export const CHESS_FORMAT_CATEGORIES: {
  id: ChessFormatCategory;
  label: string;
  shortLabel: string;
  subtitle: string;
  defaultKFactor: number;
  timeControlsLabel: string;
}[] = [
  {
    id: 'blitz',
    label: 'Lynsjakk (Blitz)',
    shortLabel: 'Lynsjakk',
    subtitle: '3+5s, 5+5s, 3 min, 5 min',
    defaultKFactor: 20,
    timeControlsLabel: '3–5 min',
  },
  {
    id: 'rapid',
    label: 'Hurtigsjakk (Rapid)',
    shortLabel: 'Hurtigsjakk',
    subtitle: '10+5s, 15+5s, 10 min, 15 min',
    defaultKFactor: 20,
    timeControlsLabel: '10–15 min',
  },
  {
    id: 'classical',
    label: 'Klassisk (Uten klokke)',
    shortLabel: 'Klassisk',
    subtitle: 'Spill uten tidspress',
    defaultKFactor: 32,
    timeControlsLabel: 'Uten klokke',
  },
];

export const FIDE_K_FACTORS: {
  k: number;
  label: string;
  description: string;
}[] = [
  { k: 40, label: 'K=40 (Ny / Junior)', description: 'FIDE utviklingsfaktor (<30 partier / U18)' },
  { k: 32, label: 'K=32 (Klubb / Nett)', description: 'Klassisk klubb- og nettsjakk-faktor' },
  { k: 20, label: 'K=20 (FIDE Hurtig/Lyn)', description: 'FIDE standard for Hurtigsjakk, Lynsjakk og <2400' },
  { k: 10, label: 'K=10 (Elite 2400+)', description: 'FIDE-faktor for etablerte spillere over 2400 ELO' },
];

export function getFormatForTimeControl(
  clockEnabled: boolean,
  timeControlId: TimeControlId
): FormatMetadata {
  if (!clockEnabled) {
    return {
      category: 'classical',
      categoryLabel: 'Klassisk (Uten klokke)',
      shortLabel: 'Klassisk',
      formatKey: 'untimed',
      timeControlLabel: 'Uten klokke',
      defaultKFactor: 32,
      description: 'Klassisk parti uten klokke',
    };
  }

  const preset =
    TIME_CONTROL_PRESETS.find((p) => p.id === timeControlId) || TIME_CONTROL_PRESETS[1];
  const isBlitz = preset.minutes <= 5;

  if (isBlitz) {
    return {
      category: 'blitz',
      categoryLabel: 'Lynsjakk (Blitz)',
      shortLabel: 'Lynsjakk',
      formatKey: preset.id,
      timeControlLabel: preset.label,
      defaultKFactor: 20,
      description: `Lynsjakk (${preset.label})`,
    };
  }

  return {
    category: 'rapid',
    categoryLabel: 'Hurtigsjakk (Rapid)',
    shortLabel: 'Hurtigsjakk',
    formatKey: preset.id,
    timeControlLabel: preset.label,
    defaultKFactor: 20,
    description: `Hurtigsjakk (${preset.label})`,
  };
}

export function createDefaultFormatRecord(initialElo = 800): FormatRatingRecord {
  const safe = Math.max(100, Math.min(3000, Math.round(initialElo || 800)));
  return {
    elo: safe,
    gamesPlayed: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    lastDelta: 0,
  };
}

export function createDefaultPlayerFormatRatings(initialElo = 800): PlayerFormatRatings {
  return {
    categories: {
      blitz: createDefaultFormatRecord(initialElo),
      rapid: createDefaultFormatRecord(initialElo),
      classical: createDefaultFormatRecord(initialElo),
    },
    byTimeControl: {
      untimed: createDefaultFormatRecord(initialElo),
      '3+5': createDefaultFormatRecord(initialElo),
      '5+5': createDefaultFormatRecord(initialElo),
      '10+5': createDefaultFormatRecord(initialElo),
      '15+5': createDefaultFormatRecord(initialElo),
      '3+0': createDefaultFormatRecord(initialElo),
      '5+0': createDefaultFormatRecord(initialElo),
      '10+0': createDefaultFormatRecord(initialElo),
      '15+0': createDefaultFormatRecord(initialElo),
    },
  };
}

export interface BotBrainConfig {
  sourceBotId: string;
  sourceMTag: string;
  modelVersionId: string;
  sourceGenerationIndex: number;
  sourceCalibratedElo: number;
  weights: { params: number[] };
  weightsChecksum: number;
  weightNormL2: number;
  optimizerSteps: number;
  trainingGames: number;
  holdOutProbeScore: number;
  assignedAtIso: string;
}

export interface BotProfile {
  id: string;
  name: string;
  version: string;
  avatarColor: BotColorVariant;
  description: string;
  personality: string;
  status: string;
  learningStatus: string;
  isBaseBot?: boolean;
  createdAt?: string;
  copiedFrom?: string;
  // Prototype strategy notes
  strategyNotes?: string;
  selectedTactics?: string[];
  // Training progress & self-play tracking
  selfPlayedGames?: number;
  trainingTarget?: number;
  // Difficulty & estimated Elo rating (Assigned rating, updated automatically when attaching a GenM brain)
  eloRating?: number;
  difficultyLabel?: string;
  // Attached GenM Neural Brain (transfers weights, chess profile, and calibrated strength from a GenM bot)
  attachedBrain?: BotBrainConfig;
  tournamentGamesPlayed?: number;
  lastMeasuredTournamentElo?: number;
  // Custom Figure Builder
  customFigure?: CustomFigureConfig;
  isCustomFigure?: boolean;
}

export interface BotDifficultyInfo {
  eloRating: number;
  difficultyLabel: string;
  tierColorClass: string;
}

export interface EloCalculationResult {
  previousElo: number;
  newElo: number;
  delta: number;
  botName: string;
  botElo: number;
  botDifficultyLabel: string;
  outcome: 'w' | 'b' | 'draw';
  actualScore: number;
  expectedScore: number;
  expectedScorePercent: number;
  kFactor: number;
  rawRatingDiff: number;
  cappedRatingDiff: number;
  isDiffCapped: boolean;
  winDeltaPreview: number;
  drawDeltaPreview: number;
  lossDeltaPreview: number;
  rankTitle: string;
  rankProgressPercent: number;
  rankMinElo: number;
  rankMaxElo: number;
  formatCategory: ChessFormatCategory;
  formatCategoryLabel: string;
  formatKey: RatedTimeFormatKey;
  timeControlLabel: string;
}

export function getSkillRankForElo(elo: number): {
  title: string;
  minElo: number;
  maxElo: number;
  progressPercent: number;
} {
  const tiers = [
    { title: 'Sjakkspire', minElo: 100, maxElo: 599 },
    { title: 'Bondebygger', minElo: 600, maxElo: 799 },
    { title: 'Klubbspiller', minElo: 800, maxElo: 999 },
    { title: 'Taktikermester', minElo: 1000, maxElo: 1199 },
    { title: 'Turneringsspiller', minElo: 1200, maxElo: 1499 },
    { title: 'Mesterkandidat', minElo: 1500, maxElo: 1999 },
    { title: 'Stormesterspire', minElo: 2000, maxElo: 3000 },
  ];
  const clamped = Math.max(100, Math.min(3000, Math.round(elo)));
  const found =
    tiers.find((t) => clamped >= t.minElo && clamped <= t.maxElo) || tiers[tiers.length - 1];
  const span = Math.max(1, found.maxElo - found.minElo);
  const progressPercent = Math.max(
    4,
    Math.min(100, Math.round(((clamped - found.minElo) / span) * 100))
  );
  return {
    title: found.title,
    minElo: found.minElo,
    maxElo: found.maxElo,
    progressPercent,
  };
}

export function getBotDifficultyInfo(bot: BotProfile): BotDifficultyInfo {
  const baseById: Record<string, { elo: number; label: string }> = {
    'zero-v0-1': { elo: 450, label: 'Nybegynner (Lett)' },
    'base-pet-bobby': { elo: 600, label: 'Vennlig (Lett+)' },
    'base-rabbit-kanon': { elo: 750, label: 'Rask utfordrer (Middels)' },
    'base-human-mia': { elo: 950, label: 'Klubbspiller (Middels+)' },
    'base-wild-lovehjerte': { elo: 1150, label: 'Taktisk jeger (Utfordrende)' },
    'base-dragon-foniks': { elo: 1350, label: 'Dragemester (Vanskelig)' },
  };

  const preset = baseById[bot.id];
  const trainingBonus = Math.min(250, Math.floor((bot.selfPlayedGames || 0) * 1.5));
  const tacticsBonus = Math.min(120, (bot.selectedTactics?.length || 0) * 25);
  const rawElo =
    typeof bot.eloRating === 'number'
      ? bot.eloRating
      : preset
      ? preset.elo + trainingBonus
      : 700 + trainingBonus + tacticsBonus;

  const eloRating = Math.max(250, Math.min(2400, Math.round(rawElo)));

  let difficultyLabel = bot.difficultyLabel || preset?.label || 'Middels';
  let tierColorClass = 'text-sky-300 border-sky-500/40 bg-sky-500/15';

  if (eloRating < 550) {
    if (!bot.difficultyLabel && !preset) difficultyLabel = 'Nybegynner (Lett)';
    tierColorClass = 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15';
  } else if (eloRating < 850) {
    if (!bot.difficultyLabel && !preset) difficultyLabel = 'Utfordrer (Middels)';
    tierColorClass = 'text-sky-300 border-sky-500/40 bg-sky-500/15';
  } else if (eloRating < 1100) {
    if (!bot.difficultyLabel && !preset) difficultyLabel = 'Klubbspiller (Middels+)';
    tierColorClass = 'text-amber-300 border-amber-500/40 bg-amber-500/15';
  } else if (eloRating < 1300) {
    if (!bot.difficultyLabel && !preset) difficultyLabel = 'Taktisk (Utfordrende)';
    tierColorClass = 'text-orange-300 border-orange-500/40 bg-orange-500/15';
  } else {
    if (!bot.difficultyLabel && !preset) difficultyLabel = 'Mester (Vanskelig)';
    tierColorClass = 'text-rose-300 border-rose-500/40 bg-rose-500/15';
  }

  return {
    eloRating,
    difficultyLabel,
    tierColorClass,
  };
}

/**
 * Offisiell FIDE ELO-kalkulator (basert på FIDE Rating Regulations):
 * - Ratingforskjell D = R_motstander - R_spiller (begrenset til maks ±400 poeng iht. FIDE-regelen).
 * - Forventet score: W_e = 1 / (1 + 10^(D / 400))
 * - Ratingendring: ΔR = K * (W - W_e), der W er 1.0 (seier), 0.5 (remis) eller 0.0 (tap).
 */
export function calculateFideElo(
  playerElo: number,
  opponentElo: number,
  outcome: 'w' | 'b' | 'draw',
  kFactor = 20,
  useFide400Cap = true
): {
  previousElo: number;
  opponentElo: number;
  newElo: number;
  delta: number;
  expectedScore: number;
  expectedScorePercent: number;
  actualScore: number;
  kFactor: number;
  rawRatingDiff: number;
  cappedRatingDiff: number;
  isDiffCapped: boolean;
  winDeltaPreview: number;
  drawDeltaPreview: number;
  lossDeltaPreview: number;
} {
  const safePlayerElo = Math.max(10, Math.min(3000, Math.round(playerElo || 100)));
  const safeOppElo = Math.max(10, Math.min(3000, Math.round(opponentElo || 100)));
  const safeK = Math.max(8, Math.min(60, Math.round(kFactor || 20)));

  const rawRatingDiff = safeOppElo - safePlayerElo;
  const cappedRatingDiff = useFide400Cap
    ? Math.max(-400, Math.min(400, rawRatingDiff))
    : rawRatingDiff;
  const isDiffCapped = Math.abs(rawRatingDiff) > 400 && useFide400Cap;

  // Official FIDE expected score formula
  const expectedScore = 1 / (1 + Math.pow(10, cappedRatingDiff / 400));
  const expectedScorePercent = Math.round(expectedScore * 100);

  const computeDeltaForScore = (score: number): number => {
    const raw = Math.round(safeK * (score - expectedScore));
    if (score === 1) return Math.max(1, raw);
    if (score === 0) return Math.min(-1, raw);
    return raw;
  };

  const winDeltaPreview = computeDeltaForScore(1.0);
  const drawDeltaPreview = computeDeltaForScore(0.5);
  const lossDeltaPreview = computeDeltaForScore(0.0);

  const actualScore = outcome === 'w' ? 1.0 : outcome === 'draw' ? 0.5 : 0.0;
  const delta =
    outcome === 'w'
      ? winDeltaPreview
      : outcome === 'draw'
      ? drawDeltaPreview
      : lossDeltaPreview;

  const newElo = Math.max(10, Math.min(3000, safePlayerElo + delta));

  return {
    previousElo: safePlayerElo,
    opponentElo: safeOppElo,
    newElo,
    delta,
    expectedScore,
    expectedScorePercent,
    actualScore,
    kFactor: safeK,
    rawRatingDiff,
    cappedRatingDiff,
    isDiffCapped,
    winDeltaPreview,
    drawDeltaPreview,
    lossDeltaPreview,
  };
}

/**
 * Estimerte ferdighetspoeng-kalkulator (FIDE Elo-formel med formatstøtte).
 * Justerer spillerens ELO i valgt format basert på motstanderens vanskegrad (botElo), K-faktor og kampresultat.
 */
export function calculateEloChange(
  playerElo: number,
  bot: BotProfile,
  outcome: 'w' | 'b' | 'draw',
  overrideBotElo?: number,
  options?: {
    kFactor?: number;
    formatCategory?: ChessFormatCategory;
    formatCategoryLabel?: string;
    formatKey?: RatedTimeFormatKey;
    timeControlLabel?: string;
  }
): EloCalculationResult {
  const botDiff = getBotDifficultyInfo(bot);
  const botElo =
    typeof overrideBotElo === 'number'
      ? Math.max(100, Math.min(3000, Math.round(overrideBotElo)))
      : botDiff.eloRating;

  const formatCategory = options?.formatCategory || 'classical';
  const formatCategoryLabel =
    options?.formatCategoryLabel ||
    (formatCategory === 'blitz'
      ? 'Lynsjakk (Blitz)'
      : formatCategory === 'rapid'
      ? 'Hurtigsjakk (Rapid)'
      : 'Klassisk (Uten klokke)');
  const formatKey = options?.formatKey || 'untimed';
  const timeControlLabel = options?.timeControlLabel || 'Uten klokke';
  const kFactor =
    typeof options?.kFactor === 'number'
      ? options.kFactor
      : formatCategory === 'classical'
      ? 32
      : 20;

  const fide = calculateFideElo(playerElo, botElo, outcome, kFactor, true);
  const rankInfo = getSkillRankForElo(fide.newElo);

  return {
    previousElo: fide.previousElo,
    newElo: fide.newElo,
    delta: fide.delta,
    botName: bot.name,
    botElo: fide.opponentElo,
    botDifficultyLabel: botDiff.difficultyLabel,
    outcome,
    actualScore: fide.actualScore,
    expectedScore: fide.expectedScore,
    expectedScorePercent: fide.expectedScorePercent,
    kFactor: fide.kFactor,
    rawRatingDiff: fide.rawRatingDiff,
    cappedRatingDiff: fide.cappedRatingDiff,
    isDiffCapped: fide.isDiffCapped,
    winDeltaPreview: fide.winDeltaPreview,
    drawDeltaPreview: fide.drawDeltaPreview,
    lossDeltaPreview: fide.lossDeltaPreview,
    rankTitle: rankInfo.title,
    rankProgressPercent: rankInfo.progressPercent,
    rankMinElo: rankInfo.minElo,
    rankMaxElo: rankInfo.maxElo,
    formatCategory,
    formatCategoryLabel,
    formatKey,
    timeControlLabel,
  };
}

export const DEFAULT_BOT: BotProfile = {
  id: 'zero-v0-1',
  name: 'Zero v0.1',
  version: 'v0.1',
  avatarColor: 'sky',
  description: 'Den originale OpenZero-treningspartneren. Velger ett tilfeldig lovlig trekk hver runde uten selvlæring.',
  personality: 'Nysgjerrig og vennlig robot',
  status: 'Tilfeldige lovlige trekk',
  learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
  isBaseBot: true,
  strategyNotes: 'Pass på kongen og prøv å finne et lovlig trekk!',
  selectedTactics: ['Spill et tilfeldig lovlig trekk', 'Unngå ulovlige trekk'],
  selfPlayedGames: 0,
  trainingTarget: 100,
  eloRating: 450,
  difficultyLabel: 'Nybegynner (Lett)',
};

// De 6 standard grunntypene som ligger klare under "Mine botter" fra start (og kan redigeres fritt)
export const DEFAULT_BOTS: BotProfile[] = [
  DEFAULT_BOT,
  {
    id: 'base-dragon-foniks',
    name: 'Føniks Storm',
    version: 'v1.0-fabeldyr',
    avatarColor: 'emerald',
    description: 'En magisk sjakkdrage med vinger og dragehorn. Elsker modige trekk over hele brettet!',
    personality: 'Magisk og eventyrlysten drage',
    status: 'Tilfeldige lovlige trekk',
    learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
    isBaseBot: true,
    isCustomFigure: true,
    customFigure: DEFAULT_FIGURE_CONFIGS.mythical,
    strategyNotes: 'Bruk dragevingene og pass på dronningen!',
    selectedTactics: ['Kontroller sentrum (e4/d4)'],
    selfPlayedGames: 0,
    trainingTarget: 100,
    eloRating: 1350,
    difficultyLabel: 'Dragemester (Vanskelig)',
  },
  {
    id: 'base-rabbit-kanon',
    name: 'Kanon-Kaninen',
    version: 'v1.0-kanin',
    avatarColor: 'rose',
    description: 'En lynrask og spretten sjakk-kanin med lange ører og sløyfe. Ekspert på overraskende springerhopp!',
    personality: 'Spretten og lynrask kanin',
    status: 'Tilfeldige lovlige trekk',
    learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
    isBaseBot: true,
    isCustomFigure: true,
    customFigure: DEFAULT_FIGURE_CONFIGS.rabbit,
    strategyNotes: 'Hopp frem med springerne tidlig i partiet!',
    selectedTactics: ['Utvikle springere og løpere tidlig'],
    selfPlayedGames: 0,
    trainingTarget: 100,
    eloRating: 750,
    difficultyLabel: 'Rask utfordrer (Middels)',
  },
  {
    id: 'base-pet-bobby',
    name: 'Bobby Boff',
    version: 'v1.0-kjaeledyr',
    avatarColor: 'amber',
    description: 'En trofast og blid valp med hengeører og bjellehalsbånd. Alltid klar for et vennlig parti!',
    personality: 'Søt og trofast sjakkvenn',
    status: 'Tilfeldige lovlige trekk',
    learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
    isBaseBot: true,
    isCustomFigure: true,
    customFigure: DEFAULT_FIGURE_CONFIGS.pet,
    strategyNotes: 'Pass godt på bøndene og hold troppene samlet.',
    selectedTactics: ['Roker tidlig for å sikre kongen'],
    selfPlayedGames: 0,
    trainingTarget: 100,
    eloRating: 600,
    difficultyLabel: 'Vennlig (Lett+)',
  },
  {
    id: 'base-wild-lovehjerte',
    name: 'Løvehjerte',
    version: 'v1.0-viltdyr',
    avatarColor: 'amber',
    description: 'En modig villmarkshelt med skarpt jegerblikk og gullmedalje. Liker aktive angrep!',
    personality: 'Modig og listig villmarkskjempe',
    status: 'Tilfeldige lovlige trekk',
    learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
    isBaseBot: true,
    isCustomFigure: true,
    customFigure: DEFAULT_FIGURE_CONFIGS.wild_animal,
    strategyNotes: 'Angrip på kongefløyen og jakt på motstanderens brikker!',
    selectedTactics: ['Se etter åpne linjer for tårnene'],
    selfPlayedGames: 0,
    trainingTarget: 100,
    eloRating: 1150,
    difficultyLabel: 'Taktisk jeger (Utfordrende)',
  },
  {
    id: 'base-human-mia',
    name: 'Mester Mia',
    version: 'v1.0-menneske',
    avatarColor: 'indigo',
    description: 'Ung sjakkmester med hettegenser og kule solbriller. Spiller med stort smil og kreative ideer.',
    personality: 'Kreativ og blid mesterspire',
    status: 'Tilfeldige lovlige trekk',
    learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
    isBaseBot: true,
    isCustomFigure: true,
    customFigure: DEFAULT_FIGURE_CONFIGS.human,
    strategyNotes: 'Tenk ett trekk frem og beskytt kongen!',
    selectedTactics: ['Kontroller sentrum (e4/d4)'],
    selfPlayedGames: 0,
    trainingTarget: 100,
    eloRating: 950,
    difficultyLabel: 'Klubbspiller (Middels+)',
  },
];
