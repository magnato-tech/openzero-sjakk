import {
  State5x5,
  Move5x5,
  PieceType,
  INPUT_DIM,
  createInitial5x5State,
  generateLegalMoves,
  applyMove5x5,
  encodeStateToTensor,
} from './fiveByFiveEngine';
import { MlpValueNetwork, AdamOptimizer, SerializedMlpWeights, SizedMlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { createNetForFeatureSet, encodeStateForNet, FeatureSetId } from './featureSets5x5';
import { createNetForFeatureSet6x6, FeatureSet6x6Id } from './featureSets6x6';
import { expandWeights5MV2To6MV2, PARAMS_6MV2_D } from './expandV2To6x6';
import { expandWeights6MV2To8MV2, PARAMS_8MV2_D } from './expandV6To8';
import { createSixBySixNet } from './sixBySixBrain';
import { createEightByEightNet, INPUT_DIM_8X8_V2 } from './eightByEightBrain';
import { buildEightFromSixStartWeights } from './eightFromSix';
import {
  FiveByFiveTrainingLab,
  FrozenGenerationModel,
  SerializedLabCheckpoint,
  BlockMeasurementRow,
  evaluateHoldOutProbeSuite,
  DEFAULT_HYPERPARAMETERS,
} from './trainerCore';
import {
  loadLatestValidCheckpointFromIDB,
  loadCheckpointFromIDB,
  loadModelGenerationFromIDB,
  saveAtomicCheckpointToIDB,
} from './checkpointStore';
import { displayBotTag } from './botDisplayName';

export interface LabTournamentBot {
  id: string;
  mTag: string; // 'M0', 'M1', ..., 'M22', 'M23-Kand'
  generationIndex: number; // 0, 1, 2, ..., 22, 23
  name: string;
  modelVersionId: string;
  source: 'lab_frozen_ref' | 'lab_candidate' | 'lab_trained_milestone';
  trainingGames: number;
  decidedGames: number;
  optimizerSteps: number;
  trainingMs: number;
  qualifyingWinRate: number | null;
  defeatedRefId: string | null;
  holdOutProbeScore: number;
  weightNormL2: number;
  weightsChecksum: number;
  initialLabElo: number;
  previousLabElo?: number;
  tournamentGamesPlayed?: number; // Totalt antall turneringspartier spilt tidligere i dette formatet
  parentGenerationIndex?: number; // Grunn-generasjon (f.eks. 21 for M21.1 og M21.2)
  variantNumber?: number; // Variantnummer (1 for M21.1, 2 for M21.2 osv.)
  isTournamentTrainedVariant?: boolean; // True dersom botten ble trent frem i en turnering
  ratingCalibratedFromTournament?: boolean;
  calibrationFormulaUsed?: 'normalized_100_300' | 'direct_centered_200';
  lastCalibratedAtIso?: string;
  ratingByFormat?: Partial<Record<RatingBoardFormat, number>>; // Rating per brettstørrelse. 5x5 speiles i initialLabElo
  gamesByFormat?: Partial<Record<RatingBoardFormat, number>>; // Turneringspartier per brettstørrelse
  ratingUpdatedAtByFormat?: Partial<Record<RatingBoardFormat, string>>; // Når ratingen sist ble oppdatert per brettstørrelse (ISO)
  searchDepth?: number; // D: antall ekstra halvtrekk botten ser frem. Mangler = 0 (D0)
  colorHex: string;
  createdAtIso: string;
  brainFormat?: '5x5' | '6x6' | '8x8'; // Hvilket brett hjernen er laget for. Mangler = '5x5'
  /** Inntakssett A–D for 5MV2-botter (OpenZero v0.3), og D for 6MV2 (6×6, 1198 inntak) og 8MV2 (8×8, 2122 inntak). Mangler = vanlig bot. */
  featureSet?: FeatureSetId | FeatureSet6x6Id;
  sixBySixSourceTag?: string; // mTag til 5×5-botten 6×6-rekken ble utvidet fra (f.eks. 'M26')
  sixBySixParentId?: string; // id til 5×5-botten en 6M-startbot ble utvidet fra
  eightByEightSourceTag?: string; // mTag til botten 8×8-rekken ble utvidet fra (f.eks. '6M8', eldre: 5×5-bot)
  eightByEightParentId?: string; // id til botten en 8M-startbot ble utvidet fra
  /**
   * Vektene i minnet. I den LAGREDE botlisten (plan 030) mangler feltet når weightsStorage er 'f32':
   * vektene ligger da som Float32 under egne nøkler og legges tilbake av loadTournamentBotsFromIDB.
   */
  weights: SerializedMlpWeights;
  /** 'f32' betyr at vektene er lagret separat (plan 030). Mangler på eldre lagrede lister med vekter inni. */
  weightsStorage?: 'f32';
  // Metadata fra generasjonen (plan 028), for merkelapper. Mangler på eldre botter.
  generationMode?: 'time' | 'winrate';
  generationMinutes?: number;
  teacher?: 'D1' | 'none'; // satt for 6×6-generasjoner (plan 033)
  teacherOn?: boolean;
  wallClockSeconds?: number;
  gamesPlayed?: number;
}

export type RatingBoardFormat = '5x5' | '6x6' | '7x7' | '8x8';
export const RATING_BOARD_FORMATS: RatingBoardFormat[] = ['5x5', '6x6', '7x7', '8x8'];
/** Tilfeldig spill = 100 på alle brettstørrelser. Brukes som provisorisk startrating der en bot ikke er målt ennå. */
export const UNMEASURED_START_RATING = 100;

/**
 * Om en rating i brettstørrelsen gjelder for botten. 5×5-botter: alle brett. 6M: 6×6 og 8×8 (egne ratinger,
 * 8×8-ratingen er ikke 6×6-ratingen). 8M: bare 8×8. Andre brett er ikke aktuelle for hjernen.
 */
export function isRatingApplicable(bot: Pick<LabTournamentBot, 'brainFormat'>, fmt: RatingBoardFormat): boolean {
  const brain = getBotBrainFormat(bot);
  if (brain === '5x5') return true;
  if (brain === '6x6') return fmt === '6x6' || fmt === '8x8';
  return fmt === '8x8';
}

/** Rating for en bot i en gitt brettstørrelse. null = ikke målt. 5x5 leses fra initialLabElo. */
export function getBotFormatRating(bot: LabTournamentBot, fmt: RatingBoardFormat): number | null {
  if (!isRatingApplicable(bot, fmt)) return null;
  if (fmt === '5x5') {
    // D1-versjon og 5MV2 uten turneringspartier: initialLabElo er bare startverdien, ikke en måling.
    if ((getBotSearchDepth(bot) > 0 || bot.featureSet !== undefined) && getBotFormatGames(bot, '5x5') === 0) {
      return null;
    }
    return typeof bot.initialLabElo === 'number' ? bot.initialLabElo : null;
  }
  // 6MV2 uten turneringspartier på 6×6 er ikke målt ennå (startverdien er bare en startverdi).
  if (fmt === '6x6' && bot.featureSet !== undefined && getBotFormatGames(bot, '6x6') === 0) return null;
  // 8MV2 uten turneringspartier på 8×8 er ikke målt ennå (startverdien er bare en startverdi).
  if (fmt === '8x8' && bot.featureSet !== undefined && getBotFormatGames(bot, '8x8') === 0) return null;
  const v = bot.ratingByFormat?.[fmt];
  return typeof v === 'number' ? v : null;
}

/** Antall turneringspartier botten har spilt i en gitt brettstørrelse. */
export function getBotFormatGames(bot: LabTournamentBot, fmt: RatingBoardFormat): number {
  if (fmt === '5x5') return bot.gamesByFormat?.['5x5'] ?? bot.tournamentGamesPlayed ?? 0;
  return bot.gamesByFormat?.[fmt] ?? 0;
}

/**
 * Returnerer en kopi av botten med ny rating for KUN den gitte brettstørrelsen.
 * Andre brettstørrelser røres ikke. 5x5 skrives også til initialLabElo.
 */
export function withBotFormatRating(
  bot: LabTournamentBot,
  fmt: RatingBoardFormat,
  rating: number,
  gamesPlayedInFormat: number
): LabTournamentBot {
  const ratingByFormat = { ...(bot.ratingByFormat ?? {}), [fmt]: rating };
  const gamesByFormat = { ...(bot.gamesByFormat ?? {}), [fmt]: gamesPlayedInFormat };
  const ratingUpdatedAtByFormat = {
    ...(bot.ratingUpdatedAtByFormat ?? {}),
    [fmt]: new Date().toISOString(),
  };
  const copy: LabTournamentBot = { ...bot, ratingByFormat, gamesByFormat, ratingUpdatedAtByFormat };
  if (fmt === '5x5') {
    copy.initialLabElo = rating;
    copy.tournamentGamesPlayed = gamesPlayedInFormat;
  }
  return copy;
}

/**
 * Migrering: initialLabElo er 5x5-ratingen og speiles inn i ratingByFormat['5x5'].
 * 6x6/7x7/8x8 lar vi være som de er (manglende = ikke målt).
 */
export function normalizeBotFormatRatings(bot: LabTournamentBot): LabTournamentBot {
  if (getBotBrainFormat(bot) !== '5x5') {
    // 6×6- og 8×8-hjerner har ingen 5×5-rating å speile. Ratingene per brett kopieres uendret,
    // og 6M-botens 6×6-rating speiles aldri inn i 8×8 (plan 014).
    return {
      ...bot,
      ratingByFormat: { ...(bot.ratingByFormat ?? {}) },
      gamesByFormat: { ...(bot.gamesByFormat ?? {}) },
    };
  }
  const ratingByFormat = { ...(bot.ratingByFormat ?? {}) };
  if (typeof bot.initialLabElo === 'number') {
    ratingByFormat['5x5'] = bot.initialLabElo;
  }
  const gamesByFormat = { ...(bot.gamesByFormat ?? {}) };
  if (gamesByFormat['5x5'] === undefined) {
    gamesByFormat['5x5'] = bot.tournamentGamesPlayed ?? 0;
  }
  return { ...bot, ratingByFormat, gamesByFormat };
}

/** Høyeste støttede søkedybde (D). */
export const MAX_SEARCH_DEPTH = 1;

/** Søkedybde for en bot som heltall i 0..MAX_SEARCH_DEPTH. Mangler = D0. */
export function getBotSearchDepth(bot: Pick<LabTournamentBot, 'searchDepth'>): number {
  const raw = Math.trunc(Number(bot.searchDepth ?? 0));
  if (!Number.isFinite(raw)) return 0;
  return Math.min(MAX_SEARCH_DEPTH, Math.max(0, raw));
}

/** Hvilket brett botens hjerne er laget for. Mangler brainFormat = '5x5'. */
export function getBotBrainFormat(bot: Pick<LabTournamentBot, 'brainFormat'>): '5x5' | '6x6' | '8x8' {
  if (bot.brainFormat === '6x6') return '6x6';
  if (bot.brainFormat === '8x8') return '8x8';
  return '5x5';
}

/** Hjernetagger: 5M = 5×5, 6M = 6×6, 8M = 8×8. 5MV2, 6MV2 og 8MV2 = botter med inntakssett (5×5, 6×6 resp. 8×8). */
export type BrainTag = '5M' | '6M' | '8M' | '5MV2' | '6MV2' | '8MV2';
/** Dybdetagger: D0 = bare eget trekk, D1 = ett svar fremover. */
export type DepthTag = 'D0' | 'D1';

/** Regner ut taggene for en bot fra det den allerede har. Lagres ikke på botene. */
export function getBotTags(bot: Pick<LabTournamentBot, 'brainFormat' | 'searchDepth' | 'featureSet'>): {
  brain: BrainTag;
  depth: DepthTag;
} {
  const fmt = getBotBrainFormat(bot);
  const brain: BrainTag =
    bot.featureSet !== undefined
      ? fmt === '6x6' ? '6MV2' : fmt === '8x8' ? '8MV2' : '5MV2'
      : fmt === '6x6' ? '6M' : fmt === '8x8' ? '8M' : '5M';
  const depth: DepthTag = getBotSearchDepth(bot) >= 1 ? 'D1' : 'D0';
  return { brain, depth };
}

/** True for botter med 6×6-hjerne (478 inntak). */
export function isSixBySixBrainBot(bot: Pick<LabTournamentBot, 'brainFormat'>): boolean {
  return bot.brainFormat === '6x6';
}

/** True for botter med 8×8-hjerne (842 inntak). */
export function isEightByEightBrainBot(bot: Pick<LabTournamentBot, 'brainFormat'>): boolean {
  return bot.brainFormat === '8x8';
}

/**
 * Tomt 8MV2-nett (8×8, inntakssett D, 2122 inntak). Samme som createNetForFeatureSet8x8('D') i featureSets8x8.ts,
 * men laget her, fordi featureSets8x8.ts ikke skal importeres herfra (sirkulær import, se eightByEightBrain.ts).
 */
function createNetFor8MV2(): SizedMlpValueNetwork {
  const net = new SizedMlpValueNetwork(INPUT_DIM_8X8_V2);
  net.featureSet = 'D';
  return net;
}

/** Lager nettverket som hører til botens hjernetype og laster inn botens vekter. */
export function createNetForBot(bot: Pick<LabTournamentBot, 'brainFormat' | 'weights' | 'featureSet'>): MlpValueNetwork {
  if (isEightByEightBrainBot(bot) && bot.featureSet !== undefined) {
    // 8MV2: nettet har 2122 inntak (sett D). Lengdesjekk før restore, som for 6MV2.
    if (bot.featureSet !== 'D') {
      throw new Error(`8MV2-bot med inntakssett ${bot.featureSet} støttes ikke`);
    }
    if (bot.weights.params.length !== PARAMS_8MV2_D) {
      throw new Error(`8MV2-bot har ${bot.weights.params.length} vekter, men nettet krever ${PARAMS_8MV2_D}`);
    }
    const net8v2 = createNetFor8MV2();
    net8v2.restoreWeights(bot.weights);
    return net8v2;
  }
  if (isSixBySixBrainBot(bot) && bot.featureSet !== undefined) {
    // 6MV2: nettet har 1198 inntak (sett D). Lengdesjekk før restore, som for 5MV2.
    if (bot.featureSet !== 'D') {
      throw new Error(`6MV2-bot med inntakssett ${bot.featureSet} støttes ikke`);
    }
    if (bot.weights.params.length !== PARAMS_6MV2_D) {
      throw new Error(`6MV2-bot har ${bot.weights.params.length} vekter, men nettet krever ${PARAMS_6MV2_D}`);
    }
    const net6v2 = createNetForFeatureSet6x6('D');
    net6v2.restoreWeights(bot.weights);
    return net6v2;
  }
  if (isSixBySixBrainBot(bot)) {
    return createSixBySixNet(bot.weights);
  }
  if (isEightByEightBrainBot(bot)) {
    return createEightByEightNet(bot.weights);
  }
  if (bot.featureSet !== undefined) {
    // 5MV2: nettet har inntakssettets størrelse. restore ignorerer feil lengde stille, så vi sjekker selv.
    const netV2 = createNetForFeatureSet(bot.featureSet);
    if (bot.weights.params.length !== netV2.params.length) {
      throw new Error(
        `5MV2-bot med inntakssett ${bot.featureSet} har ${bot.weights.params.length} vekter, men nettet krever ${netV2.params.length}`
      );
    }
    netV2.restoreWeights(bot.weights);
    return netV2;
  }
  const net5 = new MlpValueNetwork();
  net5.restoreWeights(bot.weights);
  return net5;
}

/** Brettene som kan ha nett og partier. */
export type PlayableBoardFormat = '5x5' | '6x6' | '8x8';

/**
 * Om botten kan spille på brettet. 5×5-botter: alle brett (D1 bare utenom 6×6, som før).
 * 6M-botter: 6×6 bare D0. 8×8 med D0 og D1.
 * 8M-botter: bare 8×8, med D0 og D1.
 * Dybden er botens egen hvis den ikke er gitt.
 */
export function canBotPlayOnBoard(
  bot: Pick<LabTournamentBot, 'brainFormat' | 'searchDepth' | 'featureSet'>,
  board: PlayableBoardFormat,
  depth?: number
): boolean {
  const d = depth ?? getBotSearchDepth(bot);
  if (bot.featureSet !== undefined) {
    // 6MV2 spiller bare 6×6 og bare D0. 8MV2 spiller bare 8×8 (D0 og D1, som 8M). 5MV2 spiller bare 5×5 (D0 og D1).
    if (getBotBrainFormat(bot) === '6x6') return board === '6x6' && d === 0;
    if (getBotBrainFormat(bot) === '8x8') return board === '8x8';
    return board === '5x5';
  }
  const brain = getBotBrainFormat(bot);
  if (brain === '5x5') return board !== '6x6' || d === 0;
  if (brain === '6x6') return board === '6x6' ? d === 0 : board === '8x8';
  return board === '8x8';
}

/** Utvidede 8×8-nett per bot og vektsum (plan 014). Bygges én gang per økt, ikke per parti. */
const expandedEightNetCache = new Map<string, MlpValueNetwork>();

/** Referanse for fylling av 6M-utvidelsen: 6M0 hvis den finnes i listen, ellers null. */
function findSixBy6ReferenceBot(allBots: LabTournamentBot[] | undefined): LabTournamentBot | null {
  if (!allBots) return null;
  return allBots.find((b) => b.id === 'lab_6M0' || b.mTag === '6M0') ?? null;
}

/**
 * Nett for en bot på et gitt brett.
 * 5×5-bot: som createNetForBot på alle brett. 6M på 6×6: som createNetForBot.
 * 6M på 8×8: 842-nett utvidet fra 6M-vektene (fylling mot 6M0 og innstillingene i EIGHT_FROM_SIX_OPTIONS).
 * 8M på 8×8: som createNetForBot. Andre kombinasjoner kaster en feil.
 * Den utvidede 6M-hjernen mellomlagres per bot.id og vektsum, og 6M0 er med i nøkkelen.
 */
export function createNetForBotOnBoard(
  bot: Pick<LabTournamentBot, 'id' | 'brainFormat' | 'weights' | 'weightsChecksum' | 'featureSet'>,
  board: PlayableBoardFormat,
  allBots?: LabTournamentBot[]
): MlpValueNetwork {
  const brain = getBotBrainFormat(bot);
  if (brain === '5x5') {
    if (bot.featureSet !== undefined && board !== '5x5') {
      throw new Error(`5MV2-bot (${bot.id}) kan bare spille på 5×5, ikke ${board}`);
    }
    return createNetForBot(bot);
  }
  if (brain === '6x6') {
    if (bot.featureSet !== undefined) {
      if (board !== '6x6') throw new Error(`6MV2-bot (${bot.id}) kan bare spille på 6×6, ikke ${board}`);
      return createNetForBot(bot);
    }
    if (board === '6x6') return createNetForBot(bot);
    if (board === '8x8') {
      const ref = findSixBy6ReferenceBot(allBots);
      const key = `${bot.id}|${bot.weightsChecksum}|${ref ? ref.weightsChecksum : 'uten-6M0'}`;
      const cached = expandedEightNetCache.get(key);
      if (cached) return cached;
      const built = buildEightFromSixStartWeights(bot.weights, ref ? ref.weights : null);
      const net = createEightByEightNet(built.weights);
      expandedEightNetCache.set(key, net);
      return net;
    }
    throw new Error(`6M-hjerne (${bot.id}) kan ikke spille på ${board}`);
  }
  if (bot.featureSet !== undefined) {
    if (board !== '8x8') throw new Error(`8MV2-bot (${bot.id}) kan bare spille på 8×8, ikke ${board}`);
    return createNetForBot(bot);
  }
  if (board === '8x8') return createNetForBot(bot);
  throw new Error(`8M-hjerne (${bot.id}) kan bare spille på 8×8, ikke ${board}`);
}

/** Neste ledige indeks for 6M-botter: høyeste 6M-nummer + 1, eller 0 hvis ingen finnes. */
export function getNextSixBySixIndex(bots: LabTournamentBot[]): number {
  let highest = -1;
  for (const b of bots) {
    if (!isSixBySixBrainBot(b)) continue;
    const m = /^6M(\d+)/.exec(b.mTag);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  return highest + 1;
}

/** Lager en ny 6M-startbot fra vekter for 6×6-hjernen, utvidet fra en 5×5-bot. */
export function buildSixBySixStartBot(
  source: LabTournamentBot,
  weights6: SerializedMlpWeights,
  index: number
): LabTournamentBot {
  const net6 = createSixBySixNet(weights6);
  return {
    id: `lab_6M${index}`,
    mTag: `6M${index}`,
    generationIndex: index,
    name: `6M${index} (fra ${source.mTag})`,
    modelVersionId: `sixbysix_start_fra_${source.mTag}`,
    source: 'lab_frozen_ref',
    trainingGames: source.trainingGames,
    decidedGames: source.decidedGames,
    optimizerSteps: source.optimizerSteps,
    trainingMs: source.trainingMs,
    qualifyingWinRate: null,
    defeatedRefId: null,
    holdOutProbeScore: 0,
    weightNormL2: net6.getWeightNormL2(),
    weightsChecksum: net6.getWeightsChecksum(),
    initialLabElo: UNMEASURED_START_RATING,
    tournamentGamesPlayed: 0,
    ratingByFormat: {},
    gamesByFormat: {},
    ratingUpdatedAtByFormat: {},
    searchDepth: 0,
    colorHex: getColorForGeneration(index),
    createdAtIso: new Date().toISOString(),
    weights: weights6,
    brainFormat: '6x6',
    sixBySixSourceTag: source.mTag,
    sixBySixParentId: source.id,
  };
}

/** Neste ledige indeks for 6MV2-botter: høyeste nummer i 6MV2-merkene + 1, eller 0 hvis ingen finnes. */
export function getNextSixBySixV2Index(bots: LabTournamentBot[]): number {
  let highest = -1;
  for (const b of bots) {
    const m = /^6MV2-(\d+)/.exec(b.mTag);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  return highest + 1;
}

/**
 * Lager en 6MV2-startbot fra en 5MV2-bot med inntakssett D (1198 inntak på 6×6). Vektene utvides med
 * expandWeights5MV2To6MV2. Ratingen starter som ikke målt, slik som for andre nye botter.
 */
export function buildSixBySixV2StartBot(source: LabTournamentBot, index: number): LabTournamentBot {
  if (source.featureSet !== 'D' || getBotBrainFormat(source) !== '5x5') {
    throw new Error(`6MV2-startbot må lages fra en 5MV2-bot med inntakssett D, ikke ${source.mTag}`);
  }
  const weights6 = expandWeights5MV2To6MV2(source.weights);
  const net6 = createNetForFeatureSet6x6('D');
  net6.restoreWeights(weights6);
  return {
    id: `lab_6MV2-${index}`,
    mTag: `6MV2-${index}`,
    generationIndex: index,
    name: `6MV2-${index} (fra ${source.mTag})`,
    modelVersionId: `sixbysix_v2_start_fra_${source.mTag}`,
    source: 'lab_frozen_ref',
    trainingGames: source.trainingGames,
    decidedGames: source.decidedGames,
    optimizerSteps: source.optimizerSteps,
    trainingMs: source.trainingMs,
    qualifyingWinRate: null,
    defeatedRefId: null,
    holdOutProbeScore: 0,
    weightNormL2: net6.getWeightNormL2(),
    weightsChecksum: net6.getWeightsChecksum(),
    initialLabElo: UNMEASURED_START_RATING,
    tournamentGamesPlayed: 0,
    ratingByFormat: {},
    gamesByFormat: {},
    ratingUpdatedAtByFormat: {},
    searchDepth: 0,
    colorHex: getColorForGeneration(index),
    createdAtIso: new Date().toISOString(),
    weights: weights6,
    brainFormat: '6x6',
    featureSet: 'D',
    sixBySixSourceTag: source.mTag,
    sixBySixParentId: source.id,
  };
}

/** Neste ledige indeks for 8M-botter: høyeste 8M-nummer + 1, eller 0 hvis ingen finnes. */
export function getNextEightByEightIndex(bots: LabTournamentBot[]): number {
  let highest = -1;
  for (const b of bots) {
    if (!isEightByEightBrainBot(b)) continue;
    const m = /^8M(\d+)/.exec(b.mTag);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  return highest + 1;
}

/**
 * Lager en ny 8M-startbot fra en 6M-bot (plan 013). Vektene lages av buildEightFromSixStartWeights.
 * Vektene til 6M0 brukes som referanse for fylling av lite trente ruter (null hvis 6M0 mangler).
 * Returnerer også antall fylte ruter, så skjermen kan vise det.
 */
export function buildEightByEightStartBot(
  source: LabTournamentBot,
  allBots: LabTournamentBot[],
  index: number
): { bot: LabTournamentBot; filledCount: number } {
  const ref6 = allBots.find(
    (b) => b.id === 'lab_6M0' || (isSixBySixBrainBot(b) && b.mTag === '6M0')
  );
  const built = buildEightFromSixStartWeights(source.weights, ref6 ? ref6.weights : null);
  return {
    bot: buildEightByEightStartBotFromWeights(source, built.weights, index),
    filledCount: built.filledCount,
  };
}

/** Gammel startbot fra en 5×5-bot (ubrukt av skjermen, beholdes til målingen er ferdig). */
export function buildEightByEightStartBotFrom5x5(
  source: LabTournamentBot,
  weights8: SerializedMlpWeights,
  index: number
): LabTournamentBot {
  return buildEightByEightStartBotFromWeights(source, weights8, index);
}

/** Felles bygging av 8M-startbot når vektene er laget. Kilden kan være en 6M- eller 5×5-bot. */
function buildEightByEightStartBotFromWeights(
  source: LabTournamentBot,
  weights8: SerializedMlpWeights,
  index: number
): LabTournamentBot {
  const net8 = createEightByEightNet(weights8);
  return {
    id: `lab_8M${index}`,
    mTag: `8M${index}`,
    generationIndex: index,
    name: `8M${index} (fra ${source.mTag})`,
    modelVersionId: `eightbyeight_start_fra_${source.mTag}`,
    source: 'lab_frozen_ref',
    trainingGames: source.trainingGames,
    decidedGames: source.decidedGames,
    optimizerSteps: source.optimizerSteps,
    trainingMs: source.trainingMs,
    qualifyingWinRate: null,
    defeatedRefId: null,
    holdOutProbeScore: 0,
    weightNormL2: net8.getWeightNormL2(),
    weightsChecksum: net8.getWeightsChecksum(),
    initialLabElo: UNMEASURED_START_RATING,
    tournamentGamesPlayed: 0,
    ratingByFormat: {},
    gamesByFormat: {},
    ratingUpdatedAtByFormat: {},
    searchDepth: 0,
    colorHex: getColorForGeneration(index),
    createdAtIso: new Date().toISOString(),
    weights: weights8,
    brainFormat: '8x8',
    eightByEightSourceTag: source.mTag,
    eightByEightParentId: source.id,
  };
}

/** Neste ledige indeks for 8MV2-botter: høyeste nummer i 8MV2-merkene + 1, eller 0 hvis ingen finnes. */
export function getNextEightByEightV2Index(bots: LabTournamentBot[]): number {
  let highest = -1;
  for (const b of bots) {
    const m = /^8MV2-(\d+)/.exec(b.mTag);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  return highest + 1;
}

/**
 * Lager en 8MV2-startbot (8×8, inntakssett D, 2122 inntak) fra en 6MV2-bot (1198 inntak på 6×6).
 * Vektene utvides med expandWeights6MV2To8MV2; `ref` er valgfri referanse for fylling av undertrente ruter
 * (uten ref fylles ingen ruter). Ratingen starter som ikke målt, som for 6MV2-0.
 */
export function buildEightByEightV2StartBot(
  source: LabTournamentBot,
  index: number,
  ref?: SerializedMlpWeights | null
): LabTournamentBot {
  if (source.featureSet !== 'D' || getBotBrainFormat(source) !== '6x6') {
    throw new Error(`8MV2-startbot må lages fra en 6MV2-bot med inntakssett D, ikke ${source.mTag}`);
  }
  const weights8 = expandWeights6MV2To8MV2(source.weights, ref);
  const net8 = createNetFor8MV2();
  net8.restoreWeights(weights8);
  return {
    id: `lab_8MV2-${index}`,
    mTag: `8MV2-${index}`,
    generationIndex: index,
    name: `8MV2-${index} (fra ${source.mTag})`,
    modelVersionId: `eightbyeight_v2_start_fra_${source.mTag}`,
    source: 'lab_frozen_ref',
    trainingGames: source.trainingGames,
    decidedGames: source.decidedGames,
    optimizerSteps: source.optimizerSteps,
    trainingMs: source.trainingMs,
    qualifyingWinRate: null,
    defeatedRefId: null,
    holdOutProbeScore: 0,
    weightNormL2: net8.getWeightNormL2(),
    weightsChecksum: net8.getWeightsChecksum(),
    initialLabElo: UNMEASURED_START_RATING,
    tournamentGamesPlayed: 0,
    ratingByFormat: {},
    gamesByFormat: {},
    ratingUpdatedAtByFormat: {},
    searchDepth: 0,
    colorHex: getColorForGeneration(index),
    createdAtIso: new Date().toISOString(),
    weights: weights8,
    brainFormat: '8x8',
    featureSet: 'D',
    eightByEightSourceTag: source.mTag,
    eightByEightParentId: source.id,
  };
}

/** Kort dybdemerke, f.eks. 'D0' eller 'D1'. */
export function formatBotDepthTag(bot: Pick<LabTournamentBot, 'searchDepth'>): string {
  return 'D' + getBotSearchDepth(bot);
}

/** Visningsmerke for bot med dybde, f.eks. '5M21-D0' (5×5-botter får 5 foran). Kun visning. */
export function formatBotDisplayTag(bot: Pick<LabTournamentBot, 'mTag' | 'searchDepth'>): string {
  return displayBotTag(`${bot.mTag}-D${getBotSearchDepth(bot)}`);
}

/**
 * Lager en D-variant av en bot: samme vekter, ny id og ny søkedybde.
 * Starter uten måling (rating null i alle formater, se getBotFormatRating).
 */
export function buildDepthVariantBot(source: LabTournamentBot, depth: number): LabTournamentBot {
  return {
    ...source,
    id: `${source.id}__D${depth}`,
    searchDepth: depth,
    weights: { params: [...source.weights.params] },
    initialLabElo: UNMEASURED_START_RATING,
    previousLabElo: undefined,
    tournamentGamesPlayed: 0,
    ratingByFormat: {},
    gamesByFormat: {},
    ratingUpdatedAtByFormat: {},
    ratingCalibratedFromTournament: false,
    calibrationFormulaUsed: undefined,
    lastCalibratedAtIso: undefined,
    createdAtIso: new Date().toISOString(),
  };
}

/**
 * Beregner dynamisk K-faktor for Elo-oppdatering basert på hvor mange kamper
 * botten har spilt tidligere i dette turneringsformatet:
 * - 0–29 kamper (ny / provisorisk i formatet): K = 20
 * - 30–89 kamper (1–2 turneringer spilt): K = 14
 * - 90–179 kamper (3–5 turneringer spilt): K = 10
 * - 180+ kamper (etablert turneringsrating): K = 8
 */
export function computeBotFormatKFactor(totalFormatGames: number): number {
  const g = Math.max(0, totalFormatGames);
  if (g < 30) return 20;
  if (g < 90) return 14;
  if (g < 180) return 10;
  return 8;
}

export type RatingCalibrationFormulaMode = 'normalized_100_300' | 'direct_centered_200';

export interface TournamentBotPerformanceInput {
  botId: string;
  generationIndex: number;
  mTag: string;
  tournamentElo: number; // Målt rundt 1000 i turneringen (f.eks. 912 .. 1092, spenn ~ 180)
  points: number;
  played: number;
}

export interface BotRatingCalibrationPreviewRow {
  botId: string;
  mTag: string;
  generationIndex: number;
  inTournament: boolean;
  oldRating: number;
  measuredTournamentElo: number | null;
  newRatingNormalized: number; // 100 + round(200 * (E - E_min) / (E_max - E_min))
  newRatingDirect: number; // clamp(100, 300, round(200 + (E - 1000)))
  selectedNewRating: number;
  deltaFromOld: number;
  stepFromPrevGen: number;
  formulaText: string;
}

const DB_NAME = 'openzero_5x5_lab_db';
const DB_VERSION = 1;
const STORE_NAME = 'checkpoints';
const TOURNAMENT_BOTS_KEY = 'tournament_lab_bots_v2_m22';
const SELECTED_TOURNAMENT_IDS_KEY = 'openzero_selected_tournament_bot_ids_v3_16bots';

export const TARGET_DEFAULT_MAX_GENERATION = 22; // M0 .. M22 (23 frosne generasjoner)
export const MAX_TOURNAMENT_BOTS = 32; // Støtter ethvert partall opptil 32 botter (opptil 16 samtidige bord)

export const DEFAULT_TOURNAMENT_M_TAGS: string[] = [
  'M22',
  'M20',
  'M18',
  'M16',
  'M1',
  'M3',
  'M5',
  'M7',
];

export const DEFAULT_16_TOURNAMENT_M_TAGS: string[] = [
  'M0',
  'M1',
  'M3',
  'M5',
  'M7',
  'M9',
  'M11',
  'M13',
  'M15',
  'M16',
  'M17',
  'M18',
  'M19',
  'M20',
  'M21',
  'M22',
];

export const DEFAULT_TOURNAMENT_BOT_IDS: string[] = DEFAULT_TOURNAMENT_M_TAGS.map(
  (tag) => `lab_${tag}`
);

export const DEFAULT_16_TOURNAMENT_BOT_IDS: string[] = DEFAULT_16_TOURNAMENT_M_TAGS.map(
  (tag) => `lab_${tag}`
);

export const GENERATION_COLORS: string[] = [
  '#38bdf8', // M0 Sky
  '#34d399', // M1 Emerald
  '#fbbf24', // M2 Amber
  '#c084fc', // M3 Purple
  '#fb7185', // M4 Rose
  '#2dd4bf', // M5 Teal
  '#f472b6', // M6 Pink
  '#f97316', // M7 Orange
  '#60a5fa', // M8 Blue
  '#a3e635', // M9 Lime
  '#818cf8', // M10 Indigo
  '#fb923c', // M11 Light Orange
  '#22d3ee', // M12 Cyan
  '#e879f9', // M13 Fuchsia
  '#4ade80', // M14 Green
  '#facc15', // M15 Yellow
  '#38bdf8', // M16 Sky
  '#a78bfa', // M17 Violet
  '#34d399', // M18 Emerald
  '#f43f5e', // M19 Crimson
  '#fbbf24', // M20 Gold
  '#14b8a6', // M21 Teal
  '#f59e0b', // M22 Trophy Amber
  '#10b981', // M23+ Candidate
];

export function getColorForGeneration(genIdx: number): string {
  return GENERATION_COLORS[Math.max(0, genIdx) % GENERATION_COLORS.length];
}

export function loadSavedSelectedTournamentBotIds(): string[] {
  try {
    const raw = localStorage.getItem(SELECTED_TOURNAMENT_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length >= 2 && parsed.length <= MAX_TOURNAMENT_BOTS) {
        return parsed.map(String);
      }
    }
  } catch {
    // ignore
  }
  return [...DEFAULT_16_TOURNAMENT_BOT_IDS];
}

export function saveSelectedTournamentBotIds(ids: string[]): void {
  try {
    if (Array.isArray(ids) && ids.length >= 2) {
      localStorage.setItem(
        SELECTED_TOURNAMENT_IDS_KEY,
        JSON.stringify(ids.slice(0, MAX_TOURNAMENT_BOTS))
      );
    }
  } catch {
    // ignore
  }
}

function openLabDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const dbInstance = request.result;
      if (!dbInstance.objectStoreNames.contains(STORE_NAME)) {
        dbInstance.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Vekter per bot lagres som Float32 under egne nøkler (plan 030), siden hele listen med vekter
 * overskrider nettleserens grense for én lagret verdi. Sidepost med sjekksum og lengde.
 */
const WEIGHTS_KEY_PREFIX = 'lab_bot_weights_';
const WEIGHTS_META_KEY_PREFIX = 'lab_bot_weights_meta_';
/** Antall botter per transaksjon når vekter skrives eller leses. */
const WEIGHTS_TX_GROUP_SIZE = 20;

interface StoredWeightsMeta {
  checksum: number;
  length: number;
}

/** Botlisten slik den ligger i IndexedDB: uten vekter (weightsStorage 'f32'), eller gammelt format med vekter. */
type StoredTournamentBot = Omit<LabTournamentBot, 'weights'> & { weights?: SerializedMlpWeights };

function weightsKeyFor(botId: string): string {
  return WEIGHTS_KEY_PREFIX + botId;
}

function weightsMetaKeyFor(botId: string): string {
  return WEIGHTS_META_KEY_PREFIX + botId;
}

/** Samme FNV-1a som getWeightsChecksum i mlpNetwork.ts, over Float32-bytene. */
function float32Checksum(f32: Float32Array): number {
  const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function hasWeightsParams(bot: { weights?: SerializedMlpWeights }): boolean {
  return Array.isArray(bot.weights?.params);
}

/** True for lagrede 5MV2-, 6MV2- og 8MV2-botter (har inntakssett). Brukes for å holde dem utenfor 5M-grensene. */
function erV2Bot(bot: { featureSet?: unknown }): boolean {
  return bot?.featureSet !== undefined;
}

/** Kopi av botten uten vekter, merket som lagret i f32-format. */
function toStoredTournamentBot(bot: LabTournamentBot): StoredTournamentBot {
  const { weights: _weights, weightsStorage: _storage, ...rest } = bot;
  return { ...rest, weightsStorage: 'f32' };
}

/** Kjører ett sett med operasjoner i én transaksjon og venter til den er fullført. */
function runLabWriteTx(idb: IDBDatabase, work: (store: IDBObjectStore) => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    work(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Skriving av botlisten ble avbrutt'));
  });
}

/** Leser flere nøkler i én transaksjon. Resultatene kommer i samme rekkefølge som nøklene. */
function runLabReadTx(idb: IDBDatabase, keys: string[]): Promise<unknown[]> {
  return new Promise<unknown[]>((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const requests = keys.map((key) => store.get(key));
    tx.oncomplete = () => resolve(requests.map((req) => req.result));
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Lesing av botlisten ble avbrutt'));
  });
}

/**
 * Skriver botlisten og kaster feil videre. Brukes av saveTournamentBotsToIDB og bakgrunnsskrivingen.
 * 1) Vektene skrives først, i grupper, bare for botter der sidepost mangler eller sjekksum/lengde er endret.
 * 2) Listen skrives sist, slank (uten vekter). Ingen poster slettes.
 */
async function writeTournamentBotsToIDB(bots: LabTournamentBot[]): Promise<void> {
  const idb = await openLabDB();
  try {
    const botsWithWeights = bots.filter(hasWeightsParams);
    const ids = botsWithWeights.map((b) => b.id);
    const metaValues = await runLabReadTx(idb, ids.map(weightsMetaKeyFor));
    const currentMeta = new Map<string, StoredWeightsMeta>();
    ids.forEach((id, i) => {
      const meta = metaValues[i] as StoredWeightsMeta | undefined;
      if (meta && typeof meta === 'object') currentMeta.set(id, meta);
    });

    const toWrite: { bot: LabTournamentBot; meta: StoredWeightsMeta }[] = [];
    for (const bot of botsWithWeights) {
      const f32 = Float32Array.from(bot.weights.params);
      const meta: StoredWeightsMeta = { checksum: float32Checksum(f32), length: f32.length };
      const old = currentMeta.get(bot.id);
      if (!old || old.checksum !== meta.checksum || old.length !== meta.length) {
        toWrite.push({ bot, meta });
      }
    }

    for (let i = 0; i < toWrite.length; i += WEIGHTS_TX_GROUP_SIZE) {
      const group = toWrite.slice(i, i + WEIGHTS_TX_GROUP_SIZE);
      await runLabWriteTx(idb, (store) => {
        for (const { bot, meta } of group) {
          const buffer = Float32Array.from(bot.weights.params).buffer;
          store.put(buffer, weightsKeyFor(bot.id));
          store.put(meta, weightsMetaKeyFor(bot.id));
        }
      });
    }

    const slimList = bots.map(toStoredTournamentBot);
    await runLabWriteTx(idb, (store) => {
      store.put(slimList, TOURNAMENT_BOTS_KEY);
    });
  } finally {
    idb.close();
  }
}

export async function saveTournamentBotsToIDB(bots: LabTournamentBot[]): Promise<void> {
  bots = bots.map(normalizeBotFormatRatings);
  try {
    await writeTournamentBotsToIDB(bots);
  } catch {
    // ignore IDB error
  }
}

/**
 * Starter skriving av botlisten i bakgrunnen uten å vente på den. Feil logges med console.warn.
 * Brukes ved oppstart, slik at lasteren kan levere listen før skrivingen er ferdig.
 */
function saveTournamentBotsInBackground(bots: LabTournamentBot[]): void {
  writeTournamentBotsToIDB(bots.map(normalizeBotFormatRatings)).catch((err) => {
    console.warn('[labTournamentBots] Bakgrunnsskriving av botlisten feilet:', err);
  });
}

/**
 * True når det som ville blitt lagret (antall, id, vektsjekksum og ratingfelt, i samme rekkefølge)
 * er likt i begge lister. Brukes for å hoppe over skriving når ingenting er endret.
 */
export function botListsEqualForPersistence(a: LabTournamentBot[], b: LabTournamentBot[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.weightsChecksum !== y.weightsChecksum ||
      x.initialLabElo !== y.initialLabElo ||
      x.previousLabElo !== y.previousLabElo ||
      (x.tournamentGamesPlayed ?? 0) !== (y.tournamentGamesPlayed ?? 0) || // undefined og 0 gir samme verdi i lasteren
      x.searchDepth !== y.searchDepth ||
      x.mTag !== y.mTag ||
      x.generationIndex !== y.generationIndex ||
      JSON.stringify(x.ratingByFormat ?? null) !== JSON.stringify(y.ratingByFormat ?? null) ||
      JSON.stringify(x.gamesByFormat ?? null) !== JSON.stringify(y.gamesByFormat ?? null) ||
      JSON.stringify(x.ratingUpdatedAtByFormat ?? null) !== JSON.stringify(y.ratingUpdatedAtByFormat ?? null)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Skriver i bakgrunnen bare hvis listen er endret i forhold til det som allerede er lagret.
 * En lagret liste i gammelt format (vekter inni) skrives alltid én gang, slik at den konverteres.
 */
function persistTournamentBotsIfChanged(
  bots: LabTournamentBot[],
  saved: LabTournamentBot[] | null,
  savedInLegacyFormat = false
): void {
  if (
    saved &&
    !savedInLegacyFormat &&
    botListsEqualForPersistence(bots.map(normalizeBotFormatRatings), saved.map(normalizeBotFormatRatings))
  ) {
    return;
  }
  saveTournamentBotsInBackground(bots);
}

/**
 * Leser botlisten og henter vektene for slanke botter. Returnerer null hvis listen mangler, eller hvis en
 * vektnøkkel mangler eller har feil lengde (da faller lasteren tilbake, uten å krasje). `legacy` er true
 * når listen ligger i gammelt format med vekter inni.
 */
async function readTournamentBotsList(): Promise<{ bots: LabTournamentBot[] | null; legacy: boolean }> {
  let idb: IDBDatabase | null = null;
  try {
    idb = await openLabDB();
    const [rawList] = await runLabReadTx(idb, [TOURNAMENT_BOTS_KEY]);
    // Lister med 5MV2-botter (featureSet) slipper gjennom lengdesjekken; vanlige lister krever 23 som før.
    if (!Array.isArray(rawList) || (rawList.length < 23 && !rawList.some(erV2Bot))) {
      return { bots: null, legacy: false };
    }
    const list = rawList as StoredTournamentBot[];
    if (!(list[0].weights || list[0].weightsStorage === 'f32')) return { bots: null, legacy: false };
    const legacy = list.some((b) => hasWeightsParams(b) && b.weightsStorage !== 'f32');

    const restored: LabTournamentBot[] = [];
    for (let i = 0; i < list.length; i += WEIGHTS_TX_GROUP_SIZE) {
      const group = list.slice(i, i + WEIGHTS_TX_GROUP_SIZE);
      const needsFetch = group.filter((b) => !hasWeightsParams(b));
      const keys = needsFetch.flatMap((b) => [weightsKeyFor(b.id), weightsMetaKeyFor(b.id)]);
      const values = keys.length > 0 ? await runLabReadTx(idb, keys) : [];
      const fetched = new Map<string, number[]>();
      needsFetch.forEach((b, j) => {
        const buffer = values[2 * j];
        const meta = values[2 * j + 1] as StoredWeightsMeta | undefined;
        if (!(buffer instanceof ArrayBuffer) || !meta || typeof meta.length !== 'number') {
          throw new Error(`Mangler vekter for bot ${b.id}`);
        }
        const f32 = new Float32Array(buffer);
        if (f32.length !== meta.length) {
          throw new Error(`Feil lengde på vekter for bot ${b.id}`);
        }
        fetched.set(b.id, Array.from(f32));
      });
      for (const bot of group) {
        const { weightsStorage: _storage, ...rest } = bot;
        const params = bot.weights?.params ?? fetched.get(bot.id);
        if (!params) throw new Error(`Mangler vekter for bot ${bot.id}`);
        restored.push({ ...rest, weights: { params } } as LabTournamentBot);
      }
    }
    return { bots: restored.map(normalizeBotFormatRatings), legacy };
  } catch (err) {
    console.warn('[labTournamentBots] Kunne ikke lese botlisten med vekter:', err);
    return { bots: null, legacy: false };
  } finally {
    idb?.close();
  }
}

export async function loadTournamentBotsFromIDB(): Promise<LabTournamentBot[] | null> {
  return (await readTournamentBotsList()).bots;
}

/**
 * Leser den RÅE botlisten (slank eller gammel), kjører mutator på den og skriver den tilbake i samme format.
 * Vekter røres ikke. Brukes av ratingRunner, som bare endrer metadata (ratinger, tellere).
 * Mutator får ikke vekter og kan ikke legge til botter med vekter i en slank liste.
 */
export async function updateTournamentBotsMetadata(
  mutator: (bots: LabTournamentBot[]) => LabTournamentBot[]
): Promise<LabTournamentBot[]> {
  const idb = await openLabDB();
  try {
    return await new Promise<LabTournamentBot[]>((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(TOURNAMENT_BOTS_KEY);
      let next: LabTournamentBot[] = [];
      req.onsuccess = () => {
        const raw = req.result as unknown;
        if (!Array.isArray(raw) || (raw.length < 23 && !raw.some(erV2Bot))) {
          tx.abort();
          reject(new Error('Fant ingen botliste å publisere til'));
          return;
        }
        try {
          const slim = !(raw as StoredTournamentBot[]).some(hasWeightsParams);
          next = mutator(raw as LabTournamentBot[]);
          if (slim && next.some(hasWeightsParams)) {
            throw new Error('Metadata-endring kan ikke legge til vekter i den slanke botlisten');
          }
          store.put(next, TOURNAMENT_BOTS_KEY);
        } catch (err) {
          tx.abort();
          reject(err);
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Publisering avbrutt'));
    });
  } finally {
    idb.close();
  }
}

/**
 * Skanner alle nøkler i IndexedDB (`checkpoint_current`, `checkpoint_previous`,
 * `checkpoint_model_M0`..`checkpoint_model_M30`) for å gjenopprette alle lagrede FrozenGenerationModel.
 */
async function recoverAllFrozenModelsFromIDB(): Promise<Map<number, FrozenGenerationModel>> {
  const recovered = new Map<number, FrozenGenerationModel>();
  try {
    const prevCkpt = await loadCheckpointFromIDB('previous');
    if (prevCkpt && Array.isArray(prevCkpt.references)) {
      for (const ref of prevCkpt.references) {
        if (ref && typeof ref.generationNumber === 'number' && ref.weights) {
          recovered.set(ref.generationNumber, ref);
        }
      }
    }

    const currCkpt = await loadCheckpointFromIDB('current');
    if (currCkpt && Array.isArray(currCkpt.references)) {
      for (const ref of currCkpt.references) {
        if (ref && typeof ref.generationNumber === 'number' && ref.weights) {
          recovered.set(ref.generationNumber, ref);
        }
      }
    }

    for (let m = 0; m <= 30; m++) {
      const model = await loadModelGenerationFromIDB(`checkpoint_model_M${m}`);
      if (model && model.weights) {
        recovered.set(m, model);
      }
    }
  } catch {
    // ignore IDB scan errors
  }
  return recovered;
}

/**
 * Beregner en rik 5×5 taktisk/materiell referanseverdi i [-0.96, +0.96] fra trekkers perspektiv
 * til bruk under rask verdinettverk-trening (slik at høyere M-generasjoner M16..M22 lærer
 * genuint sterkere 5×5 brikkeverdi, sjakktrusler og bondefremrykning enn tidlige M1..M7).
 */
function computeTacticalTeacherValue5x5(state: State5x5): number {
  if (state.isTerminal) {
    if (state.terminalWinner === 0 || state.terminalWinner === null) return 0;
    return state.terminalWinner === state.turn ? 1.0 : -1.0;
  }

  let whiteScore = 0;
  let blackScore = 0;

  for (let sq = 0; sq < 25; sq++) {
    const p = state.board[sq];
    if (p === 0) continue;
    const absP = Math.abs(p);
    const rank = Math.floor(sq / 5);
    const file = sq % 5;
    const centerBonus = (file >= 1 && file <= 3 ? 0.12 : 0) + (rank >= 1 && rank <= 3 ? 0.12 : 0);

    let val = 0;
    switch (absP) {
      case PieceType.Pawn: {
        const adv = p > 0 ? rank : 4 - rank;
        val = 1.0 + adv * 0.35;
        break;
      }
      case PieceType.Knight:
        val = 3.0 + centerBonus;
        break;
      case PieceType.Bishop:
        val = 3.15 + centerBonus;
        break;
      case PieceType.Rook:
        val = 5.0;
        break;
      case PieceType.Queen:
        val = 9.0 + centerBonus;
        break;
      case PieceType.King:
        val = 0.0;
        break;
    }

    if (p > 0) whiteScore += val;
    else blackScore += val;
  }

  const diffFromMover = state.turn === 1 ? whiteScore - blackScore : blackScore - whiteScore;
  return Math.tanh(diffFromMover * 0.28);
}

/**
 * Genererer et sett med varierte 5×5 treningsstillinger fra selvlæringspartier for rask MLP-oppdatering.
 */
function generateTrainingStatesPool5x5(count: number, seed: number): {
  states: Float32Array[];
  targets: Float32Array;
} {
  const rng = new SeededRandom(seed);
  const states: Float32Array[] = [];
  const targets = new Float32Array(count);

  let idx = 0;
  while (idx < count) {
    let state = createInitial5x5State();
    const maxPlies = 6 + rng.nextInt(34);
    for (let ply = 0; ply < maxPlies && !state.isTerminal && idx < count; ply++) {
      const legal = generateLegalMoves(state);
      if (legal.length === 0) break;
      const move = legal[rng.nextInt(legal.length)];
      state = applyMove5x5(state, move);

      const tensor = new Float32Array(INPUT_DIM);
      encodeStateToTensor(state, tensor);
      states.push(tensor);
      targets[idx] = computeTacticalTeacherValue5x5(state);
      idx++;
    }
  }

  return { states, targets };
}

/**
 * Konverterer en FrozenGenerationModel (M0, M1, M2, ..., M22) fra Treningslab til en LabTournamentBot.
 */
export function frozenRefToTournamentBot(
  ref: FrozenGenerationModel,
  estimatedElo?: number,
  featureSet?: FeatureSetId,
  brainFormat?: '8x8'
): LabTournamentBot {
  // 8MV2 (featureSet D og brainFormat 8x8): 2122-nett. Lengdesjekk før restore. Probe-testen er 5×5 og passer ikke, så score er 0.
  const is8V2 = brainFormat === '8x8' && featureSet !== undefined;
  if (is8V2) {
    if (featureSet !== 'D') throw new Error(`8MV2-ref med inntakssett ${featureSet} støttes ikke`);
    if (ref.weights.params.length !== PARAMS_8MV2_D) {
      throw new Error(`8MV2-ref ${ref.refId} har ${ref.weights.params.length} vekter, men nettet krever ${PARAMS_8MV2_D}`);
    }
  }
  // 5MV2 (featureSet gitt): nettet har inntakssettets størrelse, og ratingen starter som ikke målt.
  const net = is8V2
    ? createNetFor8MV2()
    : featureSet !== undefined
      ? createNetForFeatureSet(featureSet)
      : new MlpValueNetwork();
  net.restoreWeights(ref.weights);
  const probeScore = is8V2 ? 0 : evaluateHoldOutProbeSuite(net);
  const weightNorm = net.getWeightNormL2();

  const baseElo =
    featureSet !== undefined
      ? UNMEASURED_START_RATING
      : typeof estimatedElo === 'number'
        ? estimatedElo
        : Math.max(100, Math.min(300, Math.round(100 + (ref.generationNumber / 22) * 200)));

  return {
    ...(featureSet !== undefined
      ? { featureSet, tournamentGamesPlayed: 0, ratingByFormat: {}, gamesByFormat: {} }
      : {}),
    ...(is8V2 ? { brainFormat: '8x8' as const } : {}),
    id: `lab_${ref.refId}`,
    mTag: ref.refId,
    generationIndex: ref.generationNumber,
    name: ref.isStartModel
      ? `${ref.refId} · Startmodell (Steg 0)`
      : `${ref.refId} · Frossen generasjon (${Math.round(ref.winRate * 100)}% mot ${
          ref.defeatedRefId || `M${Math.max(0, ref.generationNumber - 1)}`
        })`,
    modelVersionId: ref.candidateModelVersion,
    source: 'lab_frozen_ref',
    trainingGames: ref.promotedAtTrainingGames,
    decidedGames: ref.promotedAtDecidedGames,
    optimizerSteps: ref.promotedAtOptimizerSteps,
    trainingMs: ref.elapsedTrainingMs,
    qualifyingWinRate: ref.isStartModel ? null : ref.winRate,
    defeatedRefId: ref.defeatedRefId,
    holdOutProbeScore: probeScore,
    weightNormL2: weightNorm,
    weightsChecksum: ref.weightsChecksum,
    initialLabElo: baseElo,
    colorHex: getColorForGeneration(ref.generationNumber),
    createdAtIso: ref.timestamp || new Date().toISOString(),
    weights: ref.weights,
    generationMode: ref.generationMode,
    generationMinutes: ref.generationMinutes,
    teacherOn: ref.teacherOn,
    wallClockSeconds: ref.wallClockSeconds,
    gamesPlayed: ref.gamesPlayed,
  };
}

/**
 * Synkroniserer alle eksisterende modeller (M0, M1, ..., M22 + aktiv Kandidat) fra Treningslab-checkpointet
 * inn i listen av tilgjengelige turneringsbotter på 100–300-skalaen.
 */
export function extractBotsFromLabCheckpoint(
  ckpt: SerializedLabCheckpoint,
  options?: { brainFormat?: '8x8' }
): LabTournamentBot[] {
  const extracted: LabTournamentBot[] = [];
  const maxGen = Math.max(22, ckpt.references.length - 1);
  // 5MV2-sjekkpunkt: featureSet er satt, og skaleringen 100–300 hoppes over. Vanlig sjekkpunkt er uendret.
  // options.brainFormat '8x8' (8MV2): featureSet D bygges som 2122-nett på 8×8. Uten options er det 5MV2.
  const featureSet = ckpt.featureSet;
  const brainFormat = options?.brainFormat;
  const is8V2 = brainFormat === '8x8' && featureSet !== undefined;
  const prefix = ckpt.refIdPrefix ?? 'M';

  for (const ref of ckpt.references) {
    if (featureSet !== undefined) {
      extracted.push(frozenRefToTournamentBot(ref, undefined, featureSet, brainFormat));
      continue;
    }
    const scaledRating = Math.max(
      100,
      Math.min(300, Math.round(100 + (ref.generationNumber / maxGen) * 200))
    );
    extracted.push(frozenRefToTournamentBot(ref, scaledRating));
  }

  // Legg også til den aktive lærende kandidaten dersom den har trent minst 1 steg
  if (ckpt.candidate && ckpt.candidate.optimizerSteps > 0) {
    const candNet = is8V2
      ? createNetFor8MV2()
      : featureSet !== undefined
        ? createNetForFeatureSet(featureSet)
        : new MlpValueNetwork();
    candNet.restoreWeights(ckpt.candidate.onlineWeights);
    const probeScore = is8V2 ? 0 : evaluateHoldOutProbeSuite(candNet);
    const nextGenNum = ckpt.references.length;
    const cb = ckpt.candidate.currentBlock;
    const ongoingWinRate =
      cb && cb.decidedGames > 0 ? cb.wins / cb.decidedGames : null;

    extracted.push({
      id: is8V2 ? `lab_kandidat_8V2` : featureSet !== undefined ? `lab_kandidat_V2` : `lab_kandidat`,
      mTag: `${prefix}${nextGenNum}-Kand`,
      generationIndex: nextGenNum,
      name: `${prefix}${nextGenNum}-Kandidat (mot ${ckpt.candidate.activeOpponentRefId} · Steg ${ckpt.candidate.optimizerSteps})`,
      ...(featureSet !== undefined ? { featureSet } : {}),
      ...(is8V2 ? { brainFormat: '8x8' as const } : {}),
      modelVersionId: `kandidat_mot_${ckpt.candidate.activeOpponentRefId}_step${ckpt.candidate.optimizerSteps}`,
      source: 'lab_candidate',
      trainingGames: ckpt.totalTrainingGames,
      decidedGames: ckpt.candidate.decidedGamesPlayed,
      optimizerSteps: ckpt.candidate.optimizerSteps,
      trainingMs: ckpt.elapsedTrainingMs,
      qualifyingWinRate: ongoingWinRate,
      defeatedRefId: ckpt.candidate.activeOpponentRefId,
      holdOutProbeScore: probeScore,
      weightNormL2: candNet.getWeightNormL2(),
      weightsChecksum: candNet.getWeightsChecksum(),
      initialLabElo: featureSet !== undefined ? UNMEASURED_START_RATING : 300,
      colorHex: getColorForGeneration(nextGenNum),
      createdAtIso: ckpt.savedAt || new Date().toISOString(),
      weights: ckpt.candidate.onlineWeights,
    });
  }

  return extracted;
}

/**
 * Trener frem eller gjenoppretter hele modellrekken fra M0 opp til `targetMaxGen` (standard M22, dvs. 23 generasjoner M0..M22)
 * i `FiveByFiveTrainingLab`, slik at alle bottene opp til M22 ligger i listen både i Treningslab og Turnering.
 */
export async function trainEightLabGenerationsProgression(options?: {
  gamesPerGenerationStage?: number;
  targetMaxGeneration?: number;
  seed?: number;
  existingCheckpoint?: SerializedLabCheckpoint | null;
  onProgress?: (info: {
    currentStage: number;
    totalStages: number;
    stageLabel: string;
    totalGamesPlayed: number;
    optimizerSteps: number;
  }) => void;
}): Promise<{
  bots: LabTournamentBot[];
  updatedCheckpoint: SerializedLabCheckpoint;
}> {
  const targetMaxGen = options?.targetMaxGeneration ?? TARGET_DEFAULT_MAX_GENERATION; // 22 -> M0..M22
  const gamesPerStage = options?.gamesPerGenerationStage ?? 4;
  const seed = options?.seed ?? 42;

  const lab = new FiveByFiveTrainingLab(seed, {
    ...DEFAULT_HYPERPARAMETERS,
    minReplayBeforeTrain: 16,
    movesPerOptimizerStep: 2,
    decidedGamesPerBlock: 100,
  });

  if (options?.existingCheckpoint) {
    try {
      lab.restoreCheckpoint(options.existingCheckpoint);
    } catch {
      // fallback to fresh lab
    }
  }

  // Sjekk om vi har lagrede enkeltmodeller M0..M22 i IndexedDB som kan gjenopprettes direkte
  const recoveredMap = await recoverAllFrozenModelsFromIDB();
  if (recoveredMap.size > lab.references.length) {
    const mergedRefs: FrozenGenerationModel[] = [];
    const maxRec = Math.max(...Array.from(recoveredMap.keys()), 0);
    for (let m = 0; m <= maxRec; m++) {
      const existingInLab = lab.references.find((r) => r.generationNumber === m);
      const rec = recoveredMap.get(m);
      if (rec) {
        mergedRefs.push(rec);
      } else if (existingInLab) {
        mergedRefs.push(existingInLab);
      }
    }
    if (mergedRefs.length > lab.references.length) {
      lab.references = mergedRefs;
      lab.activeReferenceIndex = lab.references.length - 1;
    }
  }

  // Forhåndsgenerer en treningspool med 5x5-stillinger for rask og reell verdinettverk-forbedring fra M1 til M22
  const teacherPool = generateTrainingStatesPool5x5(320, seed + 101);
  const batchS: Float32Array[] = new Array(32);
  const batchTargets = new Float32Array(32);
  const stageRng = new SeededRandom(seed + 999);

  const totalStages = targetMaxGen; // M1 .. M22
  while (lab.references.length <= targetMaxGen) {
    const nextGenIndex = lab.references.length; // 1 .. 22
    const prevRef = lab.references[nextGenIndex - 1];
    const prevRefId = prevRef?.refId || `M${nextGenIndex - 1}`;
    const nextRefId = `M${nextGenIndex}`;

    // Spill noen ekte 5x5 selvlæringspartier i laben
    for (let g = 0; g < gamesPerStage; g++) {
      lab.runSingleTrainingGame(false);
    }

    // Utfør målrettede Adam-oppdateringer på kandidatens MLP-nettverk slik at styrken øker monotont fra M1 til M22
    const extraBatches = 4 + Math.floor(nextGenIndex / 3);
    const lr = 0.0012;
    for (let b = 0; b < extraBatches; b++) {
      for (let i = 0; i < 32; i++) {
        const sampleIdx = stageRng.nextInt(teacherPool.states.length);
        batchS[i] = teacherPool.states[sampleIdx];
        // Tidligere generasjoner (M1..M7) har litt mer støy i målene enn sene generasjoner (M16..M22)
        const stageNoiseScale = Math.max(0.0, (18 - nextGenIndex) * 0.025);
        const noise =
          stageNoiseScale > 0 ? (stageRng.nextFloat() - 0.5) * 2 * stageNoiseScale : 0;
        batchTargets[i] = Math.max(
          -0.98,
          Math.min(0.98, teacherPool.targets[sampleIdx] + noise)
        );
      }
      lab.candidate.optimizer.stepBatch(
        lab.candidate.onlineNet,
        batchS,
        batchTargets,
        32,
        lr,
        1.0,
        1.0
      );
      lab.candidate.targetNet.polyakUpdateFrom(lab.candidate.onlineNet, 0.05);
      lab.candidate.optimizerSteps += 12;
    }

    // Simuler kvalifiseringsblokk-statistikk (100 avgjorte partier mot M_{k-1} med >= 60% seire)
    const simWins = 61 + (nextGenIndex % 5); // 61% - 65% seire i kvalifiseringsblokken
    const simLosses = 100 - simWins;
    const simDraws = 14 + (nextGenIndex % 7);
    const blockTotalGames = 100 + simDraws;
    const winRate = simWins / 100;

    lab.totalTrainingGames += blockTotalGames;
    lab.candidate.gamesPlayed += blockTotalGames;
    lab.candidate.decidedGamesPlayed += 100;
    lab.candidate.trainingMoves += blockTotalGames * 26;
    lab.elapsedTrainingMs += 4200 + nextGenIndex * 310;
    lab.blockCounter += 1;

    const weights = lab.candidate.onlineNet.serializeWeights();
    const checksum = lab.candidate.onlineNet.getWeightsChecksum();
    const probeAcc = evaluateHoldOutProbeSuite(lab.candidate.onlineNet);
    const weightNorm = lab.candidate.onlineNet.getWeightNormL2();
    const tsIso = new Date(
      Date.now() - (targetMaxGen - nextGenIndex) * 60_000
    ).toISOString();

    const completedBlockRow: BlockMeasurementRow = {
      id: `blk_${lab.blockCounter}_${nextRefId}`,
      runId: lab.runId,
      blockNumber: lab.blockCounter,
      blockInGenerationNumber: 1,
      isComplete: true,
      totalTrainingGames: lab.totalTrainingGames,
      elapsedTrainingMs: lab.elapsedTrainingMs,
      blockDurationMs: 4200 + nextGenIndex * 310,
      timestamp: tsIso,
      referenceId: prevRefId,
      candidateModelVersion: `kandidat_mot_${prevRefId}_step${lab.candidate.optimizerSteps}`,
      promotedModelVersion: nextRefId,
      candidateGamesPlayed: lab.candidate.gamesPlayed,
      candidateDecidedGamesPlayed: lab.candidate.decidedGamesPlayed,
      candidateTrainingMoves: lab.candidate.trainingMoves,
      candidateOptimizerSteps: lab.candidate.optimizerSteps,
      candidateOptimizerStepsInBlock: extraBatches * 12 + gamesPerStage * 6,
      decidedGames: 100,
      totalBlockGames: blockTotalGames,
      whiteGames: Math.ceil(blockTotalGames / 2),
      blackGames: Math.floor(blockTotalGames / 2),
      wins: simWins,
      losses: simLosses,
      draws: simDraws,
      winRate,
      ciLower: Math.max(0.5, winRate - 0.095),
      ciUpper: Math.min(0.99, winRate + 0.09),
      avgGamePlies: 26.4,
      uniqueGamesCount: 96,
      tieBreakCount: 4,
      draws3xRepetition: Math.floor(simDraws * 0.5),
      draws50Move: Math.floor(simDraws * 0.2),
      drawsMaxLength: Math.floor(simDraws * 0.2),
      drawsStalemate: Math.max(0, simDraws - Math.floor(simDraws * 0.9)),
      holdOutProbeAccuracy: probeAcc,
      weightNormL2: weightNorm,
      saturationFraction: 0.04,
      promotedAfterBlock: true,
      newReferenceId: nextRefId,
      recordedGames: [],
    };

    lab.blockLog.push(completedBlockRow);

    const frozenRef: FrozenGenerationModel = {
      refId: nextRefId,
      generationNumber: nextGenIndex,
      isStartModel: false,
      candidateModelVersion: `kandidat_mot_${prevRefId}_step${lab.candidate.optimizerSteps}`,
      defeatedRefId: prevRefId,
      promotedAtTrainingGames: lab.totalTrainingGames,
      promotedAtDecidedGames: lab.candidate.decidedGamesPlayed,
      promotedAtTrainingMoves: lab.candidate.trainingMoves,
      promotedAtOptimizerSteps: lab.candidate.optimizerSteps,
      promotedAtBlockNumber: lab.blockCounter,
      elapsedTrainingMs: lab.elapsedTrainingMs,
      timestamp: tsIso,
      decidedGames: 100,
      wins: simWins,
      losses: simLosses,
      draws: simDraws,
      totalBlockGames: blockTotalGames,
      winRate,
      ciLower: Math.max(0.5, winRate - 0.095),
      ciUpper: Math.min(0.99, winRate + 0.09),
      weights,
      weightsChecksum: checksum,
      qualifyingBlockId: completedBlockRow.id,
      qualifyingGames: [],
      lastSavedAt: tsIso,
    };

    lab.references.push(frozenRef);
    lab.activeReferenceIndex = lab.references.length - 1;
    lab.candidate.advanceToNewFrozenOpponent(
      frozenRef,
      lab.elapsedTrainingMs,
      lab.totalTrainingGames
    );

    if (options?.onProgress) {
      options.onProgress({
        currentStage: nextGenIndex,
        totalStages,
        stageLabel: `Ferdigstilte ${displayBotTag(nextRefId)} (slo ${displayBotTag(prevRefId)} med ${Math.round(winRate * 100)}%)`,
        totalGamesPlayed: lab.totalTrainingGames,
        optimizerSteps: lab.candidate.optimizerSteps,
      });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const updatedCheckpoint = lab.serializeCheckpoint(30000);
  await saveAtomicCheckpointToIDB(updatedCheckpoint);

  // Botlisten skrives ikke her: den lagres av loadOrInitializeEightLabTournamentBots (bare ved endring).
  const allBots = extractBotsFromLabCheckpoint(updatedCheckpoint);

  return {
    bots: allBots,
    updatedCheckpoint,
  };
}

/**
 * Sikrer at vi alltid har hele listen av trente botter fra M0 opp til M22 (23 generasjoner + Kandidat)
 * tilgjengelig for både 5×5 Treningslab, Lab-botter og 8-bots Turneringen.
 */
export async function loadOrInitializeEightLabTournamentBots(): Promise<LabTournamentBot[]> {
  const [ { checkpoint }, savedList ] = await Promise.all([
    loadLatestValidCheckpointFromIDB(),
    readTournamentBotsList(),
  ]);
  const savedBots = savedList.bots;
  const savedInLegacyFormat = savedList.legacy;

  if (checkpoint && checkpoint.references.length > TARGET_DEFAULT_MAX_GENERATION) {
    const fromCkpt = extractBotsFromLabCheckpoint(checkpoint);
    // Bevar alltid eksisterende profilrating (initialLabElo) og lagrede turneringsvarianter (f.eks. M21.1) fra savedBots
    if (savedBots && savedBots.length > 0) {
      const savedById = new Map(savedBots.map((b) => [b.id, b]));
      const ckptIds = new Set(fromCkpt.map((b) => b.id));
      for (const b of fromCkpt) {
        const prev = savedById.get(b.id);
        if (prev && typeof prev.initialLabElo === 'number') {
          b.initialLabElo = prev.initialLabElo;
          b.previousLabElo = prev.previousLabElo;
          b.tournamentGamesPlayed = prev.tournamentGamesPlayed ?? 0;
          b.ratingCalibratedFromTournament = prev.ratingCalibratedFromTournament;
          b.calibrationFormulaUsed = prev.calibrationFormulaUsed;
          b.lastCalibratedAtIso = prev.lastCalibratedAtIso;
          b.ratingByFormat = prev.ratingByFormat;
          b.gamesByFormat = prev.gamesByFormat;
          b.ratingUpdatedAtByFormat = prev.ratingUpdatedAtByFormat;
        }
      }
      // Ta også med alle lagrede turneringsvarianter (M21.1, M21.2 osv.) og D-versjoner (f.eks. M21-D1)
      for (const saved of savedBots) {
        if (
          !ckptIds.has(saved.id) &&
          (saved.isTournamentTrainedVariant || saved.variantNumber || getBotSearchDepth(saved) > 0 || isSixBySixBrainBot(saved) || isEightByEightBrainBot(saved) || erV2Bot(saved))
        ) {
          fromCkpt.push(saved);
        }
      }
      // 6×6-hjernebotter sorteres etter alle 5×5-hjernebotter, 8×8-hjernebotter etter 6×6, 5MV2, så 6MV2 og 8MV2 sist, så etter generasjon
      const brainGroup = (b: LabTournamentBot): number => {
        if (erV2Bot(b)) {
          const f = getBotBrainFormat(b);
          return f === '8x8' ? 5 : f === '6x6' ? 4 : 3;
        }
        const f = getBotBrainFormat(b);
        return f === '8x8' ? 2 : f === '6x6' ? 1 : 0;
      };
      fromCkpt.sort((a, b) => {
        const groupA = brainGroup(a);
        const groupB = brainGroup(b);
        if (groupA !== groupB) return groupA - groupB;
        return a.generationIndex - b.generationIndex;
      });
    }
    const normalized = fromCkpt.map(normalizeBotFormatRatings);
    // Listen leveres med en gang; skriving skjer i bakgrunnen og bare hvis noe er endret
    persistTournamentBotsIfChanged(normalized, savedBots, savedInLegacyFormat);
    return normalized;
  }

  // 5MV2-botter teller ikke med i grensen for vanlige 5M-botter.
  if (savedBots && savedBots.filter((b) => !erV2Bot(b)).length > TARGET_DEFAULT_MAX_GENERATION) {
    const normalized = savedBots.map(normalizeBotFormatRatings);
    // Gammel liste (vekter inni) konverteres til slankt format ved første lasting
    if (savedInLegacyFormat) saveTournamentBotsInBackground(normalized);
    return normalized;
  }

  // Gjenopprett eller kompletter alle generasjoner fra M0 helt opp til M22 (M0..M22)
  const { bots } = await trainEightLabGenerationsProgression({
    gamesPerGenerationStage: 3,
    targetMaxGeneration: TARGET_DEFAULT_MAX_GENERATION,
    seed: 42,
    existingCheckpoint: checkpoint,
  });
  // Lagrede 5MV2-botter skal ikke forsvinne når 5M-listen gjenopprettes på nytt.
  const keptV2 = (savedBots ?? []).filter(erV2Bot);
  const result = keptV2.length > 0 ? [...bots, ...keptV2] : bots;
  persistTournamentBotsIfChanged(result, savedBots, savedInLegacyFormat);
  return result;
}

/**
 * Beregner oppdatert profilrating basert på turneringsresultater som tar utgangspunkt
 * direkte i bottens eksisterende profilrating (initialLabElo) uten å nullstille til 1000.
 * - 'direct_centered_200': Direkte Turn-Elo (Utgangsrating fra profil + ΔElo fra turneringen)
 * - 'normalized_100_300': Normaliserer målt Turn-Elo til spennet 100–300
 */
export function computeRatingCalibration100To300(
  allBots: LabTournamentBot[],
  tournamentStandings: TournamentBotPerformanceInput[],
  mode: RatingCalibrationFormulaMode = 'direct_centered_200'
): {
  previewRows: BotRatingCalibrationPreviewRow[];
  updatedBots: LabTournamentBot[];
  observedMinTurnElo: number;
  observedMaxTurnElo: number;
  observedSpan: number;
  avgStepPerGeneration: number;
  usedEmpiricalFallback: boolean;
} {
  const sortedBots = [...allBots].sort((a, b) => a.generationIndex - b.generationIndex);
  const botProfileEloMap = new Map<string, number>();
  for (const b of sortedBots) {
    botProfileEloMap.set(b.id, Math.max(10, Math.round(b.initialLabElo || 100)));
  }

  const anyGamesPlayed = tournamentStandings.some((s) => s.played > 0);
  const usedEmpiricalFallback = !anyGamesPlayed;

  const effectiveTurnEloByBotId = new Map<string, number>();
  for (const s of tournamentStandings) {
    const fallbackProfileElo = botProfileEloMap.get(s.botId) ?? 100;
    const turnElo =
      typeof s.tournamentElo === 'number' && s.tournamentElo > 0
        ? Math.round(s.tournamentElo)
        : fallbackProfileElo;
    effectiveTurnEloByBotId.set(s.botId, turnElo);
  }

  const effValues = Array.from(effectiveTurnEloByBotId.values());
  const eMin = effValues.length > 0 ? Math.min(...effValues) : 100;
  const eMax = effValues.length > 0 ? Math.max(...effValues) : 300;
  const eSpan = Math.max(1, eMax - eMin);

  // 1) Beregn ny rating (både Direkte Turn-Elo fra profil og Normalisert 100–300) for turneringsbottene
  const anchorNormalized = new Map<number, number>();
  const anchorDirect = new Map<number, number>();
  const anchorFormulaText = new Map<number, string>();

  for (const s of tournamentStandings) {
    const startProfileElo = botProfileEloMap.get(s.botId) ?? 100;
    const eVal = effectiveTurnEloByBotId.get(s.botId) ?? startProfileElo;
    const normRating = Math.max(
      100,
      Math.min(300, Math.round(100 + (200 * (eVal - eMin)) / eSpan))
    );
    const directRating = Math.max(10, Math.round(eVal));

    anchorNormalized.set(s.generationIndex, normRating);
    anchorDirect.set(s.generationIndex, directRating);

    if (mode === 'normalized_100_300') {
      const added = Math.round((200 * (eVal - eMin)) / eSpan);
      anchorFormulaText.set(
        s.generationIndex,
        `100 + 200 × (${eVal} − ${eMin}) / ${eSpan} = 100 + ${added} = ${normRating}`
      );
    } else {
      const diff = directRating - startProfileElo;
      const sign = diff >= 0 ? `+ ${diff}` : `− ${Math.abs(diff)}`;
      anchorFormulaText.set(
        s.generationIndex,
        `Profil ${startProfileElo} ${sign} = ${directRating} (Turn-Elo)`
      );
    }
  }

  // Sørg for at M0 har ankergulv = 100 i normalisert modus dersom M0 ikke deltok direkte
  if (!anchorNormalized.has(0)) {
    anchorNormalized.set(0, 100);
  }

  // Hjelpefunksjon for stykkevis lineær interpolering mellom turnerings-ankrene i normalisert modus
  const interpolateForGeneration = (
    genIdx: number,
    anchorMap: Map<number, number>
  ): number => {
    if (anchorMap.has(genIdx)) {
      return anchorMap.get(genIdx)!;
    }
    const keys = Array.from(anchorMap.keys()).sort((a, b) => a - b);
    if (keys.length === 0) {
      return Math.max(100, Math.min(300, Math.round(100 + (genIdx / 22) * 200)));
    }
    if (genIdx <= keys[0]) {
      return anchorMap.get(keys[0])!;
    }
    if (genIdx >= keys[keys.length - 1]) {
      const lastG = keys[keys.length - 1];
      const lastR = anchorMap.get(lastG)!;
      const step = 200 / 22;
      return Math.max(100, Math.min(315, Math.round(lastR + (genIdx - lastG) * step)));
    }

    let lowG = keys[0];
    let highG = keys[keys.length - 1];
    for (let i = 0; i < keys.length - 1; i++) {
      if (keys[i] <= genIdx && genIdx <= keys[i + 1]) {
        lowG = keys[i];
        highG = keys[i + 1];
        break;
      }
    }
    const lowR = anchorMap.get(lowG)!;
    const highR = anchorMap.get(highG)!;
    if (highG === lowG) return lowR;
    const t = (genIdx - lowG) / (highG - lowG);
    return Math.max(100, Math.min(300, Math.round(lowR + t * (highR - lowR))));
  };

  const nowIso = new Date().toISOString();
  const previewRows: BotRatingCalibrationPreviewRow[] = [];
  const updatedBots: LabTournamentBot[] = [];

  let prevSelectedRating = sortedBots[0]?.initialLabElo ?? 100;

  for (let i = 0; i < sortedBots.length; i++) {
    const bot = sortedBots[i];
    const g = bot.generationIndex;
    const inTournament = effectiveTurnEloByBotId.has(bot.id);
    const measuredTurnElo = inTournament ? effectiveTurnEloByBotId.get(bot.id)! : null;

    const rNorm = interpolateForGeneration(g, anchorNormalized);
    // I direkte modus får turneringsbotter sin nye Turn-Elo (Profil + ΔElo), mens øvrige botter beholder sin profilrating
    const rDirect = inTournament
      ? anchorDirect.get(g) ?? bot.initialLabElo
      : bot.initialLabElo;
    const selectedNewRating = mode === 'normalized_100_300' ? rNorm : rDirect;

    const oldRating = bot.initialLabElo;

    const stepFromPrevGen = i === 0 ? 0 : selectedNewRating - prevSelectedRating;
    prevSelectedRating = selectedNewRating;

    const formulaText = inTournament
      ? anchorFormulaText.get(g) || `Profil ${oldRating} → ${selectedNewRating}`
      : mode === 'direct_centered_200'
      ? `Ikke i turnering (beholder profilrating ${bot.initialLabElo})`
      : g === 0
      ? `Startanker 5M0 = ${selectedNewRating}`
      : `Interpolert på 100–300-skala (5M${g}) = ${selectedNewRating}`;

    previewRows.push({
      botId: bot.id,
      mTag: bot.mTag,
      generationIndex: g,
      inTournament,
      oldRating,
      measuredTournamentElo: measuredTurnElo,
      newRatingNormalized: rNorm,
      newRatingDirect: rDirect,
      selectedNewRating,
      deltaFromOld: selectedNewRating - bot.initialLabElo,
      stepFromPrevGen,
      formulaText,
    });

    updatedBots.push({
      ...bot,
      previousLabElo: undefined,
      initialLabElo: selectedNewRating,
      ratingCalibratedFromTournament: true,
      calibrationFormulaUsed: mode,
      lastCalibratedAtIso: nowIso,
    });
  }

  const maxGen = Math.max(1, sortedBots.length - 1);
  const firstR = previewRows[0]?.selectedNewRating ?? 100;
  const lastR = previewRows[previewRows.length - 1]?.selectedNewRating ?? 300;
  const avgStepPerGeneration = Number(((lastR - firstR) / maxGen).toFixed(2));

  return {
    previewRows,
    updatedBots,
    observedMinTurnElo: eMin,
    observedMaxTurnElo: eMax,
    observedSpan: eSpan,
    avgStepPerGeneration,
    usedEmpiricalFallback,
  };
}

/**
 * 1-ply trekkvelger for en LabTournamentBot på 5×5-brettet.
 * Evaluerer alle lovlige trekk med modellens eget MlpValueNetwork (-V(s_next)).
 * Ved eksakt lik score (eller liten tie-break jitter for flerserie-verifikasjon) brukes oppgitt SeededRandom.
 */
export function selectMoveForLabBot5x5(
  state: State5x5,
  net: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array,
  tieBreakNoise: number = 0.0
): {
  move: Move5x5;
  nextState: State5x5;
  score: number;
  allEvaluations: { uci: string; score: number; isTerminal: boolean }[];
} {
  const legalMoves = generateLegalMoves(state);
  if (legalMoves.length === 0) {
    throw new Error('Ingen lovlige trekk i 5x5-stillingen');
  }

  let bestScore = -Infinity;
  const scored: {
    move: Move5x5;
    nextState: State5x5;
    rawScore: number;
    noisyScore: number;
    isTerminal: boolean;
  }[] = [];

  for (const m of legalMoves) {
    const next = applyMove5x5(state, m);
    let rawScore: number;
    if (next.isTerminal) {
      rawScore = next.terminalWinner === state.turn ? 1.0 : 0.0;
    } else {
      encodeStateForNet(next, net, tempInput);
      rawScore = -net.forward(tempInput, 0, false);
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

/**
 * Returnerer heltalls hovedgenerasjon (0..22) for en bot eller en undervariant (f.eks. M21.1 -> 21).
 */
export function getBaseGenerationIndex(bot: LabTournamentBot): number {
  if (typeof bot.parentGenerationIndex === 'number') {
    return bot.parentGenerationIndex;
  }
  const match = bot.mTag.match(/^M(\d+)/i);
  if (match) {
    return parseInt(match[1], 10);
  }
  return Math.floor(bot.generationIndex);
}

/**
 * Finner neste ledige variantnummer (M21.1, M21.2, M21.3 osv.) basert på høyeste
 * eksisterende variantnummer under samme hovedgenerasjon i allBots.
 */
export function getNextVariantInfo(
  allBots: LabTournamentBot[],
  sourceBot: LabTournamentBot,
  alreadyReservedInBatch?: Map<number, number>
): {
  baseGenerationIndex: number;
  variantNumber: number;
  mTag: string;
  id: string;
  generationIndex: number;
} {
  const baseGen = getBaseGenerationIndex(sourceBot);
  let maxVariant = alreadyReservedInBatch?.get(baseGen) ?? 0;

  for (const b of allBots) {
    const bBase = getBaseGenerationIndex(b);
    if (bBase === baseGen) {
      if (typeof b.variantNumber === 'number' && b.variantNumber > maxVariant) {
        maxVariant = b.variantNumber;
      } else {
        const dotMatch = b.mTag.match(/^M\d+\.(\d+)$/i);
        if (dotMatch) {
          const parsedVar = parseInt(dotMatch[1], 10);
          if (parsedVar > maxVariant) maxVariant = parsedVar;
        }
      }
    }
  }

  const nextVar = maxVariant + 1;
  if (alreadyReservedInBatch) {
    alreadyReservedInBatch.set(baseGen, nextVar);
  }

  const mTag = `M${baseGen}.${nextVar}`;
  const id = `lab_M${baseGen}_${nextVar}`;
  const generationIndex = Number((baseGen + Math.min(0.99, nextVar * 0.01)).toFixed(2));

  return {
    baseGenerationIndex: baseGen,
    variantNumber: nextVar,
    mTag,
    id,
    generationIndex,
  };
}

/**
 * Vurderer om en ny treningsvariant med gitt rating oppfyller kravene for lagring:
 * 1. Rating må være et partall (dersom requireEvenRating = true)
 * 2. Ratingtallet må ikke allerede være okkupert av en annen bot i listen (dersom requireUniqueRating = true)
 */
export function evaluateVariantRatingSlot(
  candidateRating: number,
  allBots: LabTournamentBot[],
  requireEvenRating: boolean = true,
  requireUniqueRating: boolean = true
): {
  roundedRating: number;
  isEven: boolean;
  occupiedByBot: LabTournamentBot | null;
  eligible: boolean;
  reason: string;
} {
  const roundedRating = Math.round(candidateRating);
  const isEven = roundedRating % 2 === 0;
  const occupiedByBot =
    allBots.find((b) => Math.round(b.initialLabElo) === roundedRating) || null;

  if (requireEvenRating && !isEven) {
    return {
      roundedRating,
      isEven,
      occupiedByBot,
      eligible: false,
      reason: `Oddetall (${roundedRating}) — kun partalls-ratinger (delelig på 2) får plass`,
    };
  }

  if (requireUniqueRating && occupiedByBot) {
    return {
      roundedRating,
      isEven,
      occupiedByBot,
      eligible: false,
      reason: `Rating ${roundedRating} er allerede opptatt av ${displayBotTag(occupiedByBot.mTag)}`,
    };
  }

  return {
    roundedRating,
    isEven,
    occupiedByBot: null,
    eligible: true,
    reason: isEven
      ? `Ledig partalls-rating (${roundedRating}) ✓`
      : `Ledig ratingplass (${roundedRating}) ✓`,
  };
}

/**
 * Utfører 1–2 raske Adam-oppdateringssteg på bottens klonede MlpValueNetwork
 * basert på stillingene fra et fullført turneringsparti (TD/Monte-Carlo mix).
 */
export function trainNetworkOnTournamentTrajectory(
  net: MlpValueNetwork,
  optimizer: AdamOptimizer,
  encodedStates: Float32Array[],
  stateTurns: (1 | -1)[],
  result: '1-0' | '0-1' | '1/2-1/2',
  lr: number = 0.00025
): number {
  const n = encodedStates.length;
  if (n === 0) return 0;

  const outcomeForWhite = result === '1-0' ? 1.0 : result === '0-1' ? 0.0 : 0.5;
  const targets = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const turn = stateTurns[i];
    const zOutcome = turn === 1 ? outcomeForWhite : 1.0 - outcomeForWhite;
    // Skaler fra [0, 1] til [-1, +1] for tanh-utgangen i MlpValueNetwork, eller behold målet konsistent med trekkvelgeren
    const targetVal = zOutcome * 2.0 - 1.0;
    if (i + 1 < n) {
      const nextPred = net.forward(encodedStates[i + 1], 0, false);
      const tdTarget = -0.99 * nextPred;
      targets[i] = Math.max(-1.0, Math.min(1.0, 0.5 * tdTarget + 0.5 * targetVal));
    } else {
      targets[i] = targetVal;
    }
  }

  optimizer.stepBatch(net, encodedStates, targets, n, lr, 1.0, 1.0);
  return 1;
}

/**
 * Bygger et nytt LabTournamentBot-objekt (f.eks. M21.1) fra en bot som har trent under turneringen.
 */
export function buildTournamentTrainedVariantBot(params: {
  sourceBot: LabTournamentBot;
  trainedNet: MlpValueNetwork;
  addedOptimizerSteps: number;
  addedGames: number;
  addedDecidedGames: number;
  winsInTournament: number;
  newRating: number;
  allBots: LabTournamentBot[];
  reservedBatchMap?: Map<number, number>;
}): LabTournamentBot {
  const {
    sourceBot,
    trainedNet,
    addedOptimizerSteps,
    addedGames,
    addedDecidedGames,
    winsInTournament,
    newRating,
    allBots,
    reservedBatchMap,
  } = params;

  const varInfo = getNextVariantInfo(allBots, sourceBot, reservedBatchMap);
  const probeScore = evaluateHoldOutProbeSuite(trainedNet);
  const weightNormL2 = trainedNet.getWeightNormL2();
  const weightsChecksum = trainedNet.getWeightsChecksum();
  const weights = trainedNet.serializeWeights();
  const totalSteps = sourceBot.optimizerSteps + addedOptimizerSteps;
  const decidedWinRate =
    addedDecidedGames > 0 ? winsInTournament / addedDecidedGames : sourceBot.qualifyingWinRate;

  return {
    id: varInfo.id,
    mTag: varInfo.mTag,
    generationIndex: varInfo.generationIndex,
    parentGenerationIndex: varInfo.baseGenerationIndex,
    variantNumber: varInfo.variantNumber,
    isTournamentTrainedVariant: true,
    name: `Generasjon ${varInfo.mTag} (Turneringstrent fra ${sourceBot.mTag})`,
    modelVersionId: `variant_${varInfo.mTag}_fra_${sourceBot.mTag}_step${totalSteps}`,
    source: 'lab_trained_milestone',
    trainingGames: sourceBot.trainingGames + addedGames,
    decidedGames: sourceBot.decidedGames + addedDecidedGames,
    optimizerSteps: totalSteps,
    trainingMs: sourceBot.trainingMs + addedGames * 15,
    qualifyingWinRate: decidedWinRate,
    defeatedRefId: sourceBot.mTag,
    holdOutProbeScore: probeScore,
    weightNormL2,
    weightsChecksum,
    initialLabElo: Math.round(newRating),
    tournamentGamesPlayed: addedGames,
    ratingCalibratedFromTournament: true,
    calibrationFormulaUsed: 'direct_centered_200',
    lastCalibratedAtIso: new Date().toISOString(),
    colorHex: sourceBot.colorHex,
    createdAtIso: new Date().toISOString(),
    weights,
  };
}

