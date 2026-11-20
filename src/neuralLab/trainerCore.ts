import {
  State5x5,
  Move5x5,
  createInitial5x5State,
  generateLegalMoves,
  applyMove5x5,
  formatMove5x5,
  createHoldOutProbeSuite,
} from './fiveByFiveEngine';
import {
  MlpValueNetwork,
  AdamOptimizer,
  SerializedMlpWeights,
  SerializedAdamState,
} from './mlpNetwork';
import { CompactReplayBuffer, SerializedReplayBuffer } from './replayBuffer';
import { SeededRandom, SerializedPRNGState } from './prng';
import { selectMoveForLabBot5x5Depth1 } from './depthSearch5x5';
import {
  createNetForFeatureSet,
  createOptimizerForFeatureSet,
  encodeFromPackedForSet,
  encodeStateForNet,
  FEATURE_SET_DIMS,
  FeatureSetId,
} from './featureSets5x5';
import {
  LearningOptions,
  GenerationOptions,
  DEFAULT_LEARNING_OPTIONS,
  DEFAULT_GENERATION_OPTIONS,
  normalizeLearningOptions,
  normalizeGenerationOptions,
} from './teacherOptions';

export type { LearningOptions, GenerationOptions } from './teacherOptions';
export { DEFAULT_LEARNING_OPTIONS, DEFAULT_GENERATION_OPTIONS } from './teacherOptions';

export type CandidateId = 'kandidat';

/** Bufferstørrelse for alle inntakssett (835 for D). Nettene leser bare sine første inputDim verdier. */
const TRAINER_BUF_DIM = FEATURE_SET_DIMS.D;

export interface TrainingHyperparameters {
  learningRate: number;               // Default: 0.0003
  gamma: number;                      // Default: 1.00
  tau: number;                        // Default: 0.005 (Polyak averaging)
  huberDelta: number;                 // Default: 1.0
  maxGradNorm: number;                // Default: 1.0
  batchSize: number;                  // Default: 64
  replayCapacity: number;             // Default: 100000
  minReplayBeforeTrain: number;       // Default: 256
  movesPerOptimizerStep: number;      // Default: 4
  epsilonStart: number;               // Default: 0.20
  epsilonEnd: number;                 // Default: 0.03
  epsilonDecayGames: number;          // Default: 5000
  decidedGamesPerBlock: number;       // Default: 100 (Justerbar blokkstørrelse på avgjorte partier; remiser inngår ikke)
  promotionWinRateThreshold: number;  // Default: 0.60 (Minst 60 seire av 100 avgjorte partier: seire / (seire + tap) >= 0.60)
}

export const DEFAULT_HYPERPARAMETERS: TrainingHyperparameters = {
  learningRate: 0.0003,
  gamma: 1.0,
  tau: 0.005,
  huberDelta: 1.0,
  maxGradNorm: 1.0,
  batchSize: 64,
  replayCapacity: 100000,
  minReplayBeforeTrain: 256,
  movesPerOptimizerStep: 4,
  epsilonStart: 0.20,
  epsilonEnd: 0.03,
  epsilonDecayGames: 5000,
  decidedGamesPerBlock: 100,
  promotionWinRateThreshold: 0.60,
};

/**
 * Stoppbetingelser for en kjøring.
 * Ved flere valgte betingelser stopper kjøringen når den første oppfylles.
 */
export interface RunStopConditions {
  stopByTimeEnabled: boolean;         // Stopp etter angitt treningstid
  maxTrainingTimeSec: number;         // Mål for aktiv treningstid (sekunder)
  stopByGamesEnabled: boolean;        // Stopp etter angitt antall treningspartier
  maxTrainingGames: number;           // Mål for totalt antall spilte treningspartier
  stopOnThresholdPassed: boolean;     // Stopp når kandidaten oppnår >= 60 % seire i en fullført måleblokk (ellers bytt til M_{k+1} og fortsett)
}

export const DEFAULT_STOP_CONDITIONS: RunStopConditions = {
  stopByTimeEnabled: false,
  maxTrainingTimeSec: 300,
  stopByGamesEnabled: false,
  maxTrainingGames: 2000,
  stopOnThresholdPassed: false, // Standard: fortsett automatisk mot M1, M2... ved terskelpassering (kan slås på for stopp ved 60 %)
};

export type StopPointTriggerType =
  | 'time_limit'
  | 'games_limit'
  | 'win_rate_60'
  | 'manual_stop';

/**
 * Metadata og modelloversikt for et lagret stopp-punkt der modell og treningstilstand ble lagret.
 */
export interface StopPointMetadata {
  stopPointId: string;
  stopPointNumber: number;
  runId: string;
  timestamp: string;
  triggerType: StopPointTriggerType;
  stopReason: string;
  totalTrainingGames: number;
  elapsedTrainingMs: number;
  completedBlocksCount: number;
  incompleteBlocksCount: number;
  activeReferenceId: string;
  candidateModelVersion: string;
  candidateWeightsChecksum: number;
}

/**
 * Lagret partilogg for et enkelt trenings-/måleparti i en blokk.
 */
export interface StoredEvalGameRecord {
  gameIndex: number;
  globalGameNumber: number;
  candidateColor: 1 | -1;
  resultForCandidate: 'win' | 'draw' | 'loss';
  terminationReason: State5x5['terminationReason'];
  plies: number;
  movesNotation: string[];
}

/**
 * Frossen referansegenerasjon M0, M1, M2 ...
 * - M0 er den frosne startmodellen ved treningsstart.
 * - M1, M2, ... er frosne kopier av kandidaten ved hver 60 %-passering.
 * Referansen lærer aldri mens den er motpart, og alle frosne generasjoner beholdes.
 */
export interface FrozenGenerationModel {
  refId: string; // 'M0', 'M1', 'M2', ...
  generationNumber: number; // 0, 1, 2, ...
  isStartModel: boolean;    // true for M0 (startmodellen frosset ved steg 0)
  candidateModelVersion: string;
  defeatedRefId: string | null; // null for M0, 'M0' for M1, 'M1' for M2, osv.
  promotedAtTrainingGames: number;
  promotedAtDecidedGames: number;
  promotedAtTrainingMoves: number;
  promotedAtOptimizerSteps: number;
  promotedAtBlockNumber: number;
  elapsedTrainingMs: number;
  timestamp: string;
  // Blokkstatistikk ved passering (winRate = wins / (wins + losses), remiser holdes utenfor beregningen):
  decidedGames: number; // wins + losses (f.eks. 100)
  wins: number;
  losses: number;
  draws: number;        // Logges, men inngår ikke i decidedGames eller winRate
  totalBlockGames: number; // wins + losses + draws
  winRate: number;      // seire / (seire + tap) >= 0.60
  ciLower: number;      // 95% bootstrap CI på avgjorte partier
  ciUpper: number;
  weights: SerializedMlpWeights;
  weightsChecksum: number;
  qualifyingBlockId: string | null;
  qualifyingGames: StoredEvalGameRecord[];
  lastSavedAt?: string;
  /** Fastsatt / kalibrert rating fra bot-profilen (utgangspunkt ved videre trening) */
  baseElo?: number;
  /** Angir at denne modellen ble satt som frossen referanse fra en eksisterende bot med fastsatt rating */
  isLoadedAnchorBot?: boolean;
  /** Valgfri metadata (plan 028). Gamle checkpoints uten feltene leses som før. */
  generationMode?: 'time' | 'winrate';
  generationMinutes?: number;
  teacher?: 'D1' | 'none';
  /** Faktisk klokketid generasjonen brukte (sekunder, injisert klokke). */
  wallClockSeconds?: number;
  /** Antall treningspartier i generasjonen. */
  gamesPlayed?: number;
  /** true hvis læreren var på i generasjonen (generasjonsnummer delelig med teacherEveryN). */
  teacherOn?: boolean;
  /** Serie i A/B-løp (plan 034). Mangler i vanlig kjøring. */
  series?: 'A' | 'B';
}

/**
 * Tilstand i treneren som ikke ligger i SerializedLabCheckpoint, men som påvirker videre trening (plan 034).
 * Brukes av ABRunController for at pause og gjenopptak skal gi samme videre forløp som uavbrutt kjøring.
 */
export interface LabRunExtras {
  colorScheduleCursor: number;
  teacherRng: SerializedPRNGState;
  generationClockStartMs: number | null;
  generationGamesAtStart: number;
  /** true når nettverket for aktiv referanse lå i cache ved lagring. */
  hasCachedActiveNet: boolean;
}

export function extractEmbeddedEloFromModelVersion(versionStr?: string | null): number | null {
  if (!versionStr) return null;
  const m = versionStr.match(/_elo(\d+)(?:_|$)/i);
  if (!m) return null;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

export type SavedBotStatusLabel =
  | 'Lærende kandidat'
  | 'Aktiv frossen referanse'
  | 'Arkivert';

/**
 * Konfigurasjon for den tilpassede 5×5-simulerings Elo-kalkulatoren.
 * Tilpasset vårt kontinuerlige modellforløp (M0 -> M1 -> M2 ...) der:
 * - Kun kandidaten lærer mot én aktiv frossen referanse M_k
 * - Seiersandel i simuleringen måles som seire / (seire + tap) i blokker (remiser utenfor nevner som standard)
 * - Opprykk og frys til M_{k+1} skjer ved >= 60 % seire av avgjorte partier
 */
export interface CustomSimulationEloConfig {
  /** Start-Elo (ankerverdi) for den frosne startmodellen M0 i 5×5-formatet (standard: 100) */
  m0AnchorElo: number;
  /** Logistisk skalafaktor S i ΔElo = S · log10(p / (1 − p)) (standard: 400 -> +70 Elo ved 60 % seire) */
  logisticScale: number;
  /**
   * Hvordan partier i simuleringen vektes i Elo-formelen:
   * - 'decided_only': p = seire / (seire + tap) — remiser holdes utenfor nevner (vår 5×5-standard)
   * - 'draws_half_weight': p = (seire + 0.5 · remiser) / (seire + tap + remiser) — klassisk FIDE-score
   */
  scoreFormula: 'decided_only' | 'draws_half_weight';
  /**
   * Hvilke simuleringspartier som brukes for hver M-versjon:
   * - 'qualifying_block': Kvalifiseringsblokken (>= 60 %) som frøs M_k, og aktiv/siste blokk for kandidaten
   * - 'weighted_all_blocks': Eksponentielt vektet snitt over alle måleblokker mot samme referanse M_{k-1}
   * - 'cumulative_vs_ref': Alle spilte partier mot referansen M_{k-1} samlet i simuleringen
   */
  aggregationMode: 'qualifying_block' | 'weighted_all_blocks' | 'cumulative_vs_ref';
  /**
   * Bayesiansk Laplace-demping (antall virtuelle 50/50-partier α lagt til ved små utvalg):
   * p_eff = (W + 0.5·α) / (N + α). Forhindrer ekstreme utslag når få partier er spilt i pågående blokk.
   */
  bayesianPriorGames: number;
  /**
   * Hvis true, vises M0 med numerisk anker-Elo (f.eks. 100) i grensesnittet også før første parti er spilt.
   */
  alwaysAnchorM0?: boolean;
}

export const DEFAULT_CUSTOM_SIMULATION_ELO_CONFIG: CustomSimulationEloConfig = {
  m0AnchorElo: 100,
  logisticScale: 400,
  scoreFormula: 'decided_only',
  aggregationMode: 'qualifying_block',
  bayesianPriorGames: 2,
  alwaysAnchorM0: false,
};

export interface CustomSimulationEloResult {
  opponentElo: number;
  wins: number;
  losses: number;
  draws: number;
  decidedGames: number;
  totalGames: number;
  rawWinRateDecided: number | null;
  rawClassicalScore: number | null;
  effectiveProbability: number | null;
  deltaElo: number | null;
  estimatedElo: number | null;
  eloCiLower: number | null;
  eloCiUpper: number | null;
  eloPlusMinus95: number | null;
  requiredDeltaForPromotion: number;
  formulaText: string;
}

/**
 * Tilpasset Elo-kalkulator for 5×5-simuleringen.
 * Beregner estimert Elo, ΔElo mot referanse-M-versjon, og 95 % konfidensintervall i Elo
 * ut fra seire, tap og remiser i simuleringen.
 */
export function calculateCustomSimulationElo(
  opponentElo: number,
  wins: number,
  losses: number,
  draws: number,
  config: CustomSimulationEloConfig = DEFAULT_CUSTOM_SIMULATION_ELO_CONFIG,
  promotionThreshold: number = 0.6
): CustomSimulationEloResult {
  const decidedGames = Math.max(0, wins + losses);
  const totalGames = Math.max(0, decidedGames + draws);
  const scale = Math.max(100, Math.min(800, config.logisticScale || 400));
  const prior = Math.max(0, config.bayesianPriorGames ?? 0);

  const clampedPromo = Math.min(0.99, Math.max(0.51, promotionThreshold));
  const requiredDeltaForPromotion = Math.round(
    scale * Math.log10(clampedPromo / (1 - clampedPromo))
  );

  const rawWinRateDecided = decidedGames > 0 ? wins / decidedGames : null;
  const rawClassicalScore = totalGames > 0 ? (wins + 0.5 * draws) / totalGames : null;

  const sampleSize =
    config.scoreFormula === 'draws_half_weight' ? totalGames : decidedGames;
  const rawSuccesses =
    config.scoreFormula === 'draws_half_weight' ? wins + 0.5 * draws : wins;

  if (sampleSize <= 0) {
    return {
      opponentElo,
      wins,
      losses,
      draws,
      decidedGames,
      totalGames,
      rawWinRateDecided,
      rawClassicalScore,
      effectiveProbability: null,
      deltaElo: null,
      estimatedElo: null,
      eloCiLower: null,
      eloCiUpper: null,
      eloPlusMinus95: null,
      requiredDeltaForPromotion,
      formulaText: `Ingen ${
        config.scoreFormula === 'draws_half_weight' ? 'spilte' : 'avgjorte'
      } partier ennå (forankret til R_motpart = ${opponentElo})`,
    };
  }

  // Bayesiansk / Laplace-regulert seiersandel for stabile estimater i pågående blokker
  const pSmoothed = (rawSuccesses + 0.5 * prior) / (sampleSize + prior);
  const effectiveProbability = Math.min(0.97, Math.max(0.03, pSmoothed));
  const deltaElo = Math.round(
    scale * Math.log10(effectiveProbability / (1 - effectiveProbability))
  );
  const estimatedElo = opponentElo + deltaElo;

  // 95 % Wilson-basert konfidensintervall omsatt til Elo-skalaen
  const z = 1.96;
  const nEff = sampleSize + prior;
  const pHat = effectiveProbability;
  const denom = 1 + (z * z) / nEff;
  const center = (pHat + (z * z) / (2 * nEff)) / denom;
  const halfWidth =
    (z * Math.sqrt((pHat * (1 - pHat)) / nEff + (z * z) / (4 * nEff * nEff))) / denom;

  const pLow = Math.min(0.97, Math.max(0.03, center - halfWidth));
  const pHigh = Math.min(0.97, Math.max(0.03, center + halfWidth));

  const eloCiLower =
    opponentElo + Math.round(scale * Math.log10(pLow / (1 - pLow)));
  const eloCiUpper =
    opponentElo + Math.round(scale * Math.log10(pHigh / (1 - pHigh)));
  const eloPlusMinus95 = Math.round((eloCiUpper - eloCiLower) / 2);

  const formulaText = `R = ${opponentElo} + round(${scale} · log10(${(
    effectiveProbability * 100
  ).toFixed(1)}% / ${(100 - effectiveProbability * 100).toFixed(1)}%)) = ${opponentElo} ${
    deltaElo >= 0 ? `+ ${deltaElo}` : `− ${Math.abs(deltaElo)}`
  } = ${estimatedElo} (±${eloPlusMinus95} Elo, 95% KI [${eloCiLower}, ${eloCiUpper}])`;

  return {
    opponentElo,
    wins,
    losses,
    draws,
    decidedGames,
    totalGames,
    rawWinRateDecided,
    rawClassicalScore,
    effectiveProbability,
    deltaElo,
    estimatedElo,
    eloCiLower,
    eloCiUpper,
    eloPlusMinus95,
    requiredDeltaForPromotion,
    formulaText,
  };
}

/**
 * Oppføring i den fullstendige listen over lagrede AI-versjoner og generasjoner (M0, M1, M2 … og lærende kandidat).
 */
export interface SavedBotGenerationEntry {
  botKey: string;                 // 'kandidat' | 'M0' | 'M1' | 'M2' ...
  runId: string;
  mNumber: string;                // Eksplisitt M-nummer: 'M0', 'M1', 'M2', ... eller 'M{N}-Kandidat'
  mIndex: number;                 // 0 for M0, 1 for M1, ..., N for Kandidat på vei mot M{N}
  opponentMNumber: string | null; // Hvilken M-versjon denne ble målt/trent mot ('M0', 'M1', ... eller null for M0)
  name: string;                   // Navn på botten/generasjonen
  generationId: string;           // 'Kandidat' | 'M0' | 'M1' ...
  modelVersionId: string;         // Modell-/generasjons-ID (f.eks. 'kandidat_mot_M0_step1420' eller 'M0: kandidat_startmodell_step0')
  boardFormat: '5×5';             // Brettformat (alltid '5×5')
  gamesPlayedInFormat: number;    // Antall spilte partier i 5×5-formatet
  decidedGamesInFormat: number;   // Antall avgjorte partier i 5×5-formatet
  drawsInFormat: number;          // Antall remiser i 5×5-formatet
  simWinsAgainstOpponent: number; // Seire i simuleringen mot referansemotpart (M_{k-1})
  simLossesAgainstOpponent: number;// Tap i simuleringen mot referansemotpart (M_{k-1})
  simDrawsAgainstOpponent: number;// Remiser i simuleringen mot referansemotpart (M_{k-1})
  simDecidedAgainstOpponent: number;// Avgjorte partier i simuleringen mot referansemotpart
  simWinRateAgainstOpponent: number | null; // Seiersandel seire / (seire + tap) i simuleringen
  effectiveSimScore: number | null; // Effektiv score p_eff brukt i den tilpassede Elo-kalkulatoren
  cumulativeTrainingGames: number;// Samlet treningspartier frem til modellversjonen
  cumulativeDecidedGames: number; // Samlet avgjorte treningspartier frem til modellversjonen
  cumulativeTrainingMoves: number;// Samlet trekk frem til modellversjonen
  cumulativeOptimizerSteps: number;// Samlet Adam optimizer-steg frem til modellversjonen
  cumulativeTrainingMs: number;   // Samlet treningstid (ms) frem til modellversjonen
  eloRating: number | null;       // Intern 5×5 Elo-rating, eller null («Ikke beregnet») hvis grunnlag mangler
  estimatedSimElo: number;        // Alltid beregnet numerisk 5×5 Elo fra den tilpassede simuleringskalkulatoren
  eloDeltaFromOpponent: number | null; // ΔElo mot direkte referansemotpart
  eloDeltaFromM0: number;         // Kumulativ ΔElo relativt til startmodellen M0
  eloCiLower: number | null;      // 95 % KI nedre grense i Elo
  eloCiUpper: number | null;      // 95 % KI øvre grense i Elo
  eloPlusMinus95: number | null;  // ±Elo usikkerhetsmargin (95 % KI)
  eloLabel: string;               // F.eks. '1070 (Intern 5×5)' eller 'Ikke beregnet'
  eloBasisSummary: string;        // Kort oppsummering av beregningsgrunnlaget
  eloExplanation: string;         // Fullstendig forklaring av beregningsgrunnlaget for 5×5-ratingen
  status: SavedBotStatusLabel;    // 'Lærende kandidat' | 'Aktiv frossen referanse' | 'Arkivert'
  lastSavedAt: string | null;     // Tidspunkt for siste lagring (ISO)
  checkpointKey: string;          // Kobling til vedvarende checkpoint i IndexedDB
  weightsChecksum: number;        // Vektsjekksum for verifikasjon av uendrede arkiverte vekter
}

/**
 * Rad i sammendragstabellen for generasjoner (M0, M1, M2 … + aktiv kandidat) med:
 * - Dato passert / oppnådd
 * - Totalt antall spilte partier per generasjon (og kumulativt)
 * - Gjennomsnittlig seiersandel (samt kvalifiseringsblokkens seiersandel)
 * - Oppnådd rating (Intern 5×5 Elo)
 */
export interface GenerationSummaryTableRow {
  generationId: string;           // 'M0', 'M1', 'M2', ... eller 'M{N}-Kandidat'
  mIndex: number;                 // 0, 1, 2, ...
  botKey: string;                 // 'M0', 'M1', ... eller 'kandidat'
  modelVersionId: string;         // Modell-ID ved frys/nåværende steg
  opponentId: string | null;      // Hvilken referanse som ble møtt for å oppnå denne generasjonen ('M0' for M1, osv.)
  nextGenerationId: string | null;// Hvilken generasjon som avløste denne da den ble passert ('M1' for M0, osv.)
  createdAtIso: string | null;    // Tidspunkt da denne generasjonen ble frosset/opprettet
  datePassedIso: string | null;   // Dato passert (for M1, M2...: når terskelen >= 60 % ble passert; for M0: når M0 ble passert til M1 eller opprettet)
  passedNextAtIso: string | null; // Tidspunkt da denne generasjonen selv ble slått som motpart av neste generasjon
  blocksInGeneration: number;     // Antall måleblokker spilt i generasjonen
  totalGamesInGeneration: number; // Totalt antall spilte partier (avgjorte + remiser) i generasjonen
  decidedGamesInGeneration: number;// Avgjorte partier (seire + tap) i generasjonen
  winsInGeneration: number;       // Seire i generasjonen
  lossesInGeneration: number;     // Tap i generasjonen
  drawsInGeneration: number;      // Remiser i generasjonen
  gamesAsFrozenOpponent: number;  // Antall partier der denne generasjonen har spilt som frossen referansemotpart
  cumulativeTotalGames: number;   // Kumulativt antall spilte partier frem til og med denne generasjonen
  averageWinRate: number | null;  // Gjennomsnittlig seiersandel over alle avgjorte partier i generasjonen: sum(wins) / sum(wins + losses)
  meanBlockWinRate: number | null;// Gjennomsnitt av blokkenes seiersandel i generasjonen
  qualifyingWinRate: number | null;// Seiersandel i selve passeringsblokken (>= 60 %)
  achievedRating: number;         // Oppnådd rating (Intern 5×5 Elo fra tilpasset kalkulator)
  eloRatingOrNull: number | null; // Null hvis 0 avgjorte partier i hele kjøringen og ikke alwaysAnchorM0
  ratingDeltaFromPrev: number | null; // ΔElo mot forrige generasjon
  ratingDeltaFromM0: number;      // Kumulativ ΔElo over M0
  ratingCiLower: number | null;   // 95 % KI nedre grense
  ratingCiUpper: number | null;   // 95 % KI øvre grense
  ratingPlusMinus95: number | null;// ±Elo usikkerhet (95 % KI)
  status: 'Passert (Arkivert)' | 'Aktiv frossen referanse' | 'Under trening (Kandidat)';
}

/**
 * Pågående måleblokk-akkumulator for den aktive kandidaten mot gjeldende frosne referanse.
 * En ufullført blokk ved stopp merkes som ufullført og gir ikke opprykk.
 */
export interface OngoingBlockAccumulator {
  referenceId: string;
  decidedGames: number; // wins + losses
  wins: number;
  losses: number;
  draws: number;
  whiteGames: number;
  blackGames: number;
  totalPlies: number;
  tieBreakCount: number;
  draws3xRepetition: number;
  draws50Move: number;
  drawsMaxLength: number;
  drawsStalemate: number;
  uniqueTrajectories: string[];
  recordedGames: StoredEvalGameRecord[];
  blockStartElapsedMs: number;
  blockStartTotalGames: number;
  blockStartCandidateGames: number;
  blockStartCandidateDecidedGames: number;
  blockStartCandidateOptimizerSteps: number;
}

/**
 * Oppsummert blokkresultat etter N (standard 100) avgjorte treningspartier mot gjeldende referanse.
 * Beskriver prestasjonen i det kontinuerlige modellforløpet mens kandidaten lærer.
 */
export interface BlockMeasurementRow {
  id: string;
  runId: string;
  blockNumber: number;           // Globalt blokknummer i det sammenhengende modellforløpet (1, 2, 3...)
  blockInGenerationNumber: number; // Blokknummer mot denne referansegenerasjonen (1, 2, ...)
  isComplete: boolean;           // true for fullført blokk, false for ufullført blokk ved stopp
  totalTrainingGames: number;    // Samlet antall treningspartier ved blokkens slutt
  elapsedTrainingMs: number;     // Samlet aktiv treningstid ved blokkens slutt (ms)
  blockDurationMs: number;       // Treningstid under denne blokken (ms)
  timestamp: string;
  referenceId: string;           // 'M0', 'M1', ... (motpart i denne blokken)
  candidateModelVersion: string; // Kandidatens modell-ID ved blokkens slutt, f.eks. 'kandidat_mot_M0_step1420'
  promotedModelVersion: string | null; // 'M1', 'M2', ... hvis blokken utløste nytt referansenivå
  candidateGamesPlayed: number;        // Samlet antall spilte partier for kandidaten (inkl. remiser)
  candidateDecidedGamesPlayed: number; // Samlet antall avgjorte partier for kandidaten
  candidateTrainingMoves: number;
  candidateOptimizerSteps: number;     // Samlet antall optimizer-steg for kandidaten ved blokkens slutt
  candidateOptimizerStepsInBlock: number; // Optimizer-steg utført i løpet av denne blokken
  decidedGames: number;          // seire + tap i denne blokken (standard 100)
  totalBlockGames: number;       // seire + tap + remiser i denne blokken
  whiteGames: number;
  blackGames: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;               // PRIMÆRMÅL: seire / (seire + tap)
  ciLower: number;               // 95% bootstrap CI på avgjorte partier
  ciUpper: number;
  avgGamePlies: number;
  uniqueGamesCount: number;
  tieBreakCount: number;
  draws3xRepetition: number;
  draws50Move: number;
  drawsMaxLength: number;
  drawsStalemate: number;
  holdOutProbeAccuracy: number;
  weightNormL2: number;
  saturationFraction: number;
  promotedAfterBlock: boolean;
  newReferenceId: string | null;
  recordedGames: StoredEvalGameRecord[];
}

export type EvaluationMeasurementRow = BlockMeasurementRow;

/**
 * Rad i tabellen «Treningsmengde fra 50 % til 60 %» per referansegenerasjon (M0, M1, M2...).
 * Ett enkelt modellforløp: én rad per referansegenerasjon som kandidaten møter.
 */
export interface TrainingEffort50To60Row {
  runId: string;
  referenceId: string;             // 'M0', 'M1', 'M2' ... (motpart)
  targetNextReferenceId: string;   // 'M1', 'M2', 'M3' ... (ny frossen referanse ved >= 60 %)
  completedBlocksAgainstRef: number;
  ongoingDecidedGames: number;
  ongoingTotalGames: number;

  // Første fullførte blokk med >= 50 % seire mot denne referansen
  reached50: boolean;
  first50BlockNumber: number | null;
  first50WinRate: number | null;
  first50ModelId: string | null;
  first50Wins: number | null;
  first50Losses: number | null;
  first50Draws: number | null;

  // Første påfølgende fullførte blokk med >= 60 % seire mot denne referansen
  reached60: boolean;
  first60BlockNumber: number | null;
  first60WinRate: number | null;
  first60ModelId: string | null;
  first60Wins: number | null;
  first60Losses: number | null;
  first60Draws: number | null;

  // Spesialtilfelle: begge terskler (50 % og 60 %) passert i samme blokk
  bothThresholdsInSameBlock: boolean;
  thresholdNote: string | null; // «Begge terskler passert i samme blokk» når bothThresholdsInSameBlock === true

  // Treningsmengde mellom 50 %-målepunktet og 60 %-målepunktet (inkluderer eventuelle mellomliggende blokker der seiersandelen falt)
  decidedGamesBetween50And60: number | null;
  totalGamesBetween50And60: number | null; // inkludert remiser
  drawsBetween50And60: number | null;
  trainingMsBetween50And60: number | null;
  optimizerStepsBetween50And60: number | null;

  // Samlet treningsmengde mot denne referansegenerasjonen frem til 60 %-passeringen (eller hittil hvis ikke nådd)
  cumulativeDecidedGamesTo60: number | null;
  cumulativeTotalGamesTo60: number | null; // inkludert remiser
  cumulativeDrawsTo60: number | null;
  cumulativeOptimizerStepsTo60: number | null;
  cumulativeTrainingMsTo60: number | null;

  // Samlet kumulativ treningsmengde i hele modellforløpet (fra M0 start) ved 60 %-passeringen
  globalTrainingGamesAt60: number | null;
  globalOptimizerStepsAt60: number | null;
  globalElapsedMsAt60: number | null;

  // Status: 'Pågår' | 'Terskel nådd' | 'Stoppet'
  status: 'Pågår' | 'Terskel nådd' | 'Stoppet';
}

export interface LossHistoryPoint {
  totalTrainingGames: number;
  elapsedTrainingMs: number;
  referenceId: string;
  optimizerStep: number;
  huberLoss: number;
  meanTdError: number;
  gradNorm: number;
  weightNormL2: number;
  saturationFraction: number;
}

export interface LiveMoveCandidate {
  moveNotation: string;
  move: Move5x5;
  valueFromMoverPerspective: number;
  isTerminal: boolean;
  isSelected: boolean;
  wasExploratory: boolean;
}

export interface LiveSelfPlaySnapshot {
  gameNumber: number;
  whiteActorLabel: string;
  blackActorLabel: string;
  state: State5x5;
  lastMove: Move5x5 | null;
  moveHistoryNotation: string[];
  topCandidates: LiveMoveCandidate[];
}

export const VALUE_HISTOGRAM_BINS = 20; // 20 bins fra -1.00 til +1.00 (bredde 0.10)
export const VALUE_HISTORY_WINDOW = 1000; // Glidende vindu over de siste 1000 vurderte stillingene

export interface ValueHistogramBin {
  binIndex: number;
  minVal: number;               // f.eks. -1.00
  maxVal: number;               // f.eks. -0.90
  centerVal: number;            // f.eks. -0.95
  label: string;                // f.eks. "[-1.0, -0.9)"
  count: number;                // Antall blant de siste 1000 stillingene (etter evt. fasefilter)
  fraction: number;             // Andel i [0, 1]
  targetCount: number;          // Antall i dette binnet for målnettverket V_target(s)
  targetFraction: number;       // Andel i [0, 1] for målnettverket V_target(s)
  m0BaselineFraction: number;   // Andel ved steg 0 (M0) for visuell sammenligning av læring
  avgPly: number;               // Gjennomsnittlig trekkdybde (ply) for stillingene i dette binnet
  zone: 'loss' | 'neutral' | 'win'; // V < -0.20 | -0.20 <= V <= +0.20 | V > +0.20
  isSaturatedBin: boolean;      // true for ytterbinsene [-1.0, -0.9) og (+0.9, +1.0]
}

export interface LiveValueDistributionSnapshot {
  windowCapacity: number;       // 1000
  windowSize: number;           // Antall lagrede stillinger i ringbufferen (opptil 1000)
  filteredCount: number;        // Antall stillinger i valgt fasefilter
  selfPlayPositionsCount: number; // Totalt antall selvlærte stillinger vurdert i kjøringen
  isPreTrainingBaseline: boolean; // true hvis kun M0-startutvalg før første treningsparti
  perspective: 'candidate' | 'mover';
  phaseFilter: 'all' | 'opening' | 'middlegame' | 'endgame';
  bins: ValueHistogramBin[];
  mean: number;
  median: number;
  stdDev: number;
  m0BaselineStdDev: number;
  iqr: number;                  // Interkvartilbredde (P75 - P25)
  p10: number;
  p25: number;
  p75: number;
  p90: number;
  minObserved: number;
  maxObserved: number;
  lossZoneFraction: number;     // V(s) < -0.20
  neutralZoneFraction: number;  // -0.20 <= V(s) <= +0.20
  winZoneFraction: number;      // V(s) > +0.20
  saturation90Fraction: number; // |V(s)| >= 0.90
  saturation95Fraction: number; // |V(s)| >= 0.95
  meanTargetDiff: number;       // Gjennomsnittlig |V_online(s) - V_target(s)| over vinduet
  phaseCounts: {
    opening: number;            // ply <= 12
    middlegame: number;         // 13 <= ply <= 36
    endgame: number;            // ply >= 37
  };
  learningStageDiagnosis: {
    stageCode: 'untrained_narrow' | 'differentiating' | 'balanced_spread' | 'high_saturation';
    title: string;
    description: string;
  };
}

export interface SerializedValueHistoryState {
  candidateValues: number[];
  moverValues: number[];
  targetValues: number[];
  plies: number[];
  writeIdx: number;
  count: number;
  selfPlayPositionsEvaluated: number;
  m0BaselineFractionsCandidate: number[];
  m0BaselineFractionsMover: number[];
  m0BaselineStdDev: number;
}

function createEmptyBlockAccumulator(
  referenceId: string,
  elapsedMs: number,
  totalGames: number,
  candidateGames: number = 0,
  candidateDecidedGames: number = 0,
  candidateOptimizerSteps: number = 0
): OngoingBlockAccumulator {
  return {
    referenceId,
    decidedGames: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    whiteGames: 0,
    blackGames: 0,
    totalPlies: 0,
    tieBreakCount: 0,
    draws3xRepetition: 0,
    draws50Move: 0,
    drawsMaxLength: 0,
    drawsStalemate: 0,
    uniqueTrajectories: [],
    recordedGames: [],
    blockStartElapsedMs: elapsedMs,
    blockStartTotalGames: totalGames,
    blockStartCandidateGames: candidateGames,
    blockStartCandidateDecidedGames: candidateDecidedGames,
    blockStartCandidateOptimizerSteps: candidateOptimizerSteps,
  };
}

/**
 * Den ene aktive lærende kandidaten i det sammenhengende modellforløpet.
 * Bare kandidaten lærer; den aktive frosne referansen (M0, M1, M2...) endres aldri.
 */
export class NeuralCandidateAgent {
  public readonly id: CandidateId = 'kandidat';
  public readonly name: string = 'Aktiv Lærende Kandidat';
  public onlineNet: MlpValueNetwork;
  public targetNet: MlpValueNetwork;
  public optimizer: AdamOptimizer;
  public replayBuffer: CompactReplayBuffer;

  public gamesPlayed: number = 0;
  public decidedGamesPlayed: number = 0;
  public trainingMoves: number = 0;
  public optimizerSteps: number = 0;
  public completedBlocksCount: number = 0;
  public completedBlocksInCurrentRef: number = 0;
  public generationLineageCount: number = 0;
  public epsilon: number;
  public activeOpponentRefId: string;

  public lastLoss: number = 0;
  public lastTdError: number = 0;
  public lastGradNorm: number = 0;
  public weightNormL2: number = 0;
  public saturationFraction: number = 0;

  public currentBlock: OngoingBlockAccumulator;

  // Ringbuffer for de siste 1000 vurderte stillingene V(s) i [-1.0, +1.0]
  public valueHistoryCandidate: Float32Array = new Float32Array(VALUE_HISTORY_WINDOW);
  public valueHistoryMover: Float32Array = new Float32Array(VALUE_HISTORY_WINDOW);
  public valueHistoryTargetNet: Float32Array = new Float32Array(VALUE_HISTORY_WINDOW);
  public valueHistoryPlies: Uint16Array = new Uint16Array(VALUE_HISTORY_WINDOW);
  public valueHistoryWriteIdx: number = 0;
  public valueHistoryCount: number = 0;
  public selfPlayPositionsEvaluated: number = 0;
  public m0BaselineFractionsCandidate: Float32Array = new Float32Array(VALUE_HISTOGRAM_BINS);
  public m0BaselineFractionsMover: Float32Array = new Float32Array(VALUE_HISTOGRAM_BINS);
  public m0BaselineStdDev: number = 0;

  private batchS: Float32Array[] = [];
  private batchSNext: Float32Array[] = [];
  private batchRewards: Float32Array;
  private batchTerminals: Uint8Array;
  private batchTargets: Float32Array;
  private batchTeacherTargets: Float32Array;
  private batchHasTeacher: Uint8Array;
  private tempEvalInput: Float32Array = new Float32Array(TRAINER_BUF_DIM);
  // Inntakssett (OpenZero v0.3). K sender ingen koder/dimensjon til replay-bufferen: uendret sti.
  public readonly featureSet: FeatureSetId;
  private readonly sampleEncoder?: (packed: Uint8Array, out: Float32Array) => void;
  private readonly sampleDim?: number;

  constructor(
    rng: SeededRandom,
    params: TrainingHyperparameters,
    featureSet: FeatureSetId = 'K',
    refIdPrefix: string = 'M'
  ) {
    this.featureSet = featureSet;
    this.activeOpponentRefId = `${refIdPrefix}0`;
    if (featureSet !== 'K') {
      this.sampleEncoder = (packed, out) => encodeFromPackedForSet(packed, featureSet, out);
      this.sampleDim = FEATURE_SET_DIMS[featureSet];
    }
    this.onlineNet = createNetForFeatureSet(featureSet, rng);
    this.targetNet = this.onlineNet.clone();
    this.optimizer = createOptimizerForFeatureSet(featureSet);
    this.replayBuffer = new CompactReplayBuffer(params.replayCapacity);
    this.epsilon = params.epsilonStart;
    this.currentBlock = createEmptyBlockAccumulator(`${refIdPrefix}0`, 0, 0, 0, 0, 0);

    this.batchRewards = new Float32Array(params.batchSize);
    this.batchTerminals = new Uint8Array(params.batchSize);
    this.batchTargets = new Float32Array(params.batchSize);
    this.batchTeacherTargets = new Float32Array(params.batchSize);
    this.batchHasTeacher = new Uint8Array(params.batchSize);
    this.weightNormL2 = this.onlineNet.getWeightNormL2();
  }

  /**
   * Registrerer én stillingsvurdering V(s) i ringbufferen for de siste 1000 stillingene.
   */
  public recordPositionEvaluation(
    vCandidate: number,
    vMover: number,
    vTargetCandidate: number,
    ply: number,
    isSelfPlay: boolean = true
  ): void {
    const idx = this.valueHistoryWriteIdx;
    this.valueHistoryCandidate[idx] = Math.max(-1.0, Math.min(1.0, vCandidate));
    this.valueHistoryMover[idx] = Math.max(-1.0, Math.min(1.0, vMover));
    this.valueHistoryTargetNet[idx] = Math.max(-1.0, Math.min(1.0, vTargetCandidate));
    this.valueHistoryPlies[idx] = Math.max(0, Math.min(65535, ply));

    this.valueHistoryWriteIdx = (idx + 1) % VALUE_HISTORY_WINDOW;
    if (this.valueHistoryCount < VALUE_HISTORY_WINDOW) {
      this.valueHistoryCount++;
    }
    if (isSelfPlay) {
      this.selfPlayPositionsEvaluated++;
    }
  }

  public getModelVersionLabel(): string {
    return `kandidat_mot_${this.activeOpponentRefId}_step${this.optimizerSteps}`;
  }

  public updateEpsilon(params: TrainingHyperparameters): void {
    const progress = Math.min(1.0, this.gamesPlayed / Math.max(1, params.epsilonDecayGames));
    this.epsilon =
      params.epsilonStart + progress * (params.epsilonEnd - params.epsilonStart);
  }

  /**
   * Ved terskelpassering (>= 60 % seire av 100 avgjorte partier):
   * - Kandidatens gjeldende modell er lagret og frosset som M_{k+1}.
   * - Motpart byttes fra M_k til M_{k+1}.
   * - Kandidaten fortsetter å trene fra opparbeidet treningstilstand (beholder onlineNet, targetNet,
   *   Adam-momenter og replayBuffer).
   * - En ny måleblokk startes mot M_{k+1}.
   */
  public advanceToNewFrozenOpponent(
    newRefModel: FrozenGenerationModel,
    elapsedMs: number,
    totalGames: number
  ): void {
    this.activeOpponentRefId = newRefModel.refId;
    this.generationLineageCount = newRefModel.generationNumber;
    this.completedBlocksInCurrentRef = 0;
    this.weightNormL2 = this.onlineNet.getWeightNormL2();
    this.currentBlock = createEmptyBlockAccumulator(
      newRefModel.refId,
      elapsedMs,
      totalGames,
      this.gamesPlayed,
      this.decidedGamesPlayed,
      this.optimizerSteps
    );
  }

  public resetBlockForReference(
    refId: string,
    elapsedMs: number,
    totalGames: number
  ): void {
    this.activeOpponentRefId = refId;
    this.currentBlock = createEmptyBlockAccumulator(
      refId,
      elapsedMs,
      totalGames,
      this.gamesPlayed,
      this.decidedGamesPlayed,
      this.optimizerSteps
    );
  }

  /**
   * Strengt 1-ply trekkvelger:
   * Kandidaten prøver hvert lovlige trekk og vurderer stillingen som oppstår (ett halvtrekk frem),
   * uten å beregne motstanderens svar.
   */
  public selectMoveOnePly(
    state: State5x5,
    epsilon: number,
    rng: SeededRandom,
    collectCandidates: boolean = false
  ): {
    move: Move5x5;
    nextState: State5x5;
    valueFromMoverPerspective: number;
    wasExploratory: boolean;
    tieBreakTriggered: boolean;
    candidates: LiveMoveCandidate[];
  } {
    const legalMoves = generateLegalMoves(state);
    if (legalMoves.length === 0) {
      throw new Error('Ingen lovlige trekk i selectMoveOnePly');
    }

    const scoredMoves: {
      move: Move5x5;
      nextState: State5x5;
      score: number;
      isTerminal: boolean;
    }[] = [];

    let bestScore = -Infinity;

    for (let i = 0; i < legalMoves.length; i++) {
      const move = legalMoves[i];
      const nextState = applyMove5x5(state, move);
      let score: number;

      if (nextState.isTerminal) {
        score = nextState.terminalWinner === state.turn ? 1.0 : 0.0;
      } else {
        encodeStateForNet(nextState, this.onlineNet, this.tempEvalInput);
        const vNext = this.onlineNet.forward(this.tempEvalInput);
        score = -vNext;
      }

      if (score > bestScore) {
        bestScore = score;
      }

      scoredMoves.push({
        move,
        nextState,
        score,
        isTerminal: nextState.isTerminal,
      });
    }

    const bestIndices: number[] = [];
    for (let i = 0; i < scoredMoves.length; i++) {
      if (Math.abs(scoredMoves[i].score - bestScore) <= 1e-7) {
        bestIndices.push(i);
      }
    }

    const tieBreakTriggered = bestIndices.length > 1;
    let chosenIdx: number;
    let wasExploratory = false;

    if (epsilon > 0 && rng.nextFloat() < epsilon) {
      chosenIdx = rng.nextInt(scoredMoves.length);
      wasExploratory = true;
    } else if (bestIndices.length === 1) {
      chosenIdx = bestIndices[0];
    } else {
      chosenIdx = bestIndices[rng.nextInt(bestIndices.length)];
    }

    const chosen = scoredMoves[chosenIdx];

    let candidates: LiveMoveCandidate[] = [];
    if (collectCandidates) {
      candidates = scoredMoves
        .map((sm, idx) => ({
          moveNotation: formatMove5x5(sm.move),
          move: sm.move,
          valueFromMoverPerspective: sm.score,
          isTerminal: sm.isTerminal,
          isSelected: idx === chosenIdx,
          wasExploratory: idx === chosenIdx && wasExploratory,
        }))
        .sort((a, b) => b.valueFromMoverPerspective - a.valueFromMoverPerspective);
    }

    return {
      move: chosen.move,
      nextState: chosen.nextState,
      valueFromMoverPerspective: chosen.score,
      wasExploratory,
      tieBreakTriggered,
      candidates,
    };
  }

  /**
   * Utfører ett TD(0) oppdateringssteg med Huber-tap, L2 gradientklipping,
   * Adam optimizer og Polyak målnettverk-oppdatering.
   *
   * Terminale overganger bruker eksakt partiutfall fra riktig spillerperspektiv:
   * +1.0 for seier, -1.0 for tap, og 0.0 for remis.
   * Ikke-terminale overganger bruker TD-målet: target = -gamma * V_target(s_next).
   *
   * Lærer (plan 028): for overganger med lagret lærerverdi blandes målet:
   * target = (1 − teacherWeight) · dagens_mål + teacherWeight · lærerverdi.
   * Med teacherWeight = 0 (standard) er målet nøyaktig dagens mål.
   */
  public trainStep(
    rng: SeededRandom,
    params: TrainingHyperparameters,
    teacherWeight: number = 0
  ): {
    meanLoss: number;
    meanAbsTdError: number;
    gradNorm: number;
    weightNormL2: number;
    saturationFraction: number;
  } | null {
    if (this.replayBuffer.size < params.minReplayBeforeTrain) {
      return null;
    }

    const batchSize = params.batchSize;
    if (this.batchRewards.length < batchSize) {
      this.batchRewards = new Float32Array(batchSize);
      this.batchTerminals = new Uint8Array(params.batchSize);
      this.batchTargets = new Float32Array(params.batchSize);
      this.batchTeacherTargets = new Float32Array(params.batchSize);
      this.batchHasTeacher = new Uint8Array(params.batchSize);
    }

    const actualBatch = this.replayBuffer.sampleBatch(
      batchSize,
      rng,
      this.batchS,
      this.batchSNext,
      this.batchRewards,
      this.batchTerminals,
      this.batchTeacherTargets,
      this.batchHasTeacher,
      this.sampleEncoder,
      this.sampleDim
    );

    for (let i = 0; i < actualBatch; i++) {
      let target: number;
      if (this.batchTerminals[i] === 1) {
        target = this.batchRewards[i];
      } else {
        const vNextTarget = this.targetNet.forward(this.batchSNext[i]);
        target = -params.gamma * vNextTarget;
      }
      if (teacherWeight > 0 && this.batchHasTeacher[i] === 1) {
        target = (1 - teacherWeight) * target + teacherWeight * this.batchTeacherTargets[i];
      }
      this.batchTargets[i] = target;
    }

    const { meanLoss, meanAbsTdError, gradNormBeforeClip, saturationFraction } =
      this.optimizer.stepBatch(
        this.onlineNet,
        this.batchS,
        this.batchTargets,
        actualBatch,
        params.learningRate,
        params.huberDelta,
        params.maxGradNorm
      );

    this.targetNet.polyakUpdateFrom(this.onlineNet, params.tau);

    this.optimizerSteps++;
    this.lastLoss = meanLoss;
    this.lastTdError = meanAbsTdError;
    this.lastGradNorm = gradNormBeforeClip;
    this.weightNormL2 = this.onlineNet.getWeightNormL2();
    this.saturationFraction = saturationFraction;

    return {
      meanLoss,
      meanAbsTdError,
      gradNorm: gradNormBeforeClip,
      weightNormL2: this.weightNormL2,
      saturationFraction,
    };
  }
}

/**
 * Velger trekk for en frossen referansegenerasjon (M0, M1, M2 ...).
 * Referansen bruker sitt frosne verdinettverk (ett halvtrekk frem) og lærer aldri.
 */
export function selectMoveForFrozenModel(
  state: State5x5,
  refModel: FrozenGenerationModel,
  cachedRefNet: MlpValueNetwork | null,
  rng: SeededRandom,
  tempInput: Float32Array
): {
  move: Move5x5;
  nextState: State5x5;
  tieBreakTriggered: boolean;
} {
  const legalMoves = generateLegalMoves(state);
  if (!cachedRefNet) {
    const chosenMove = legalMoves[rng.nextInt(legalMoves.length)];
    return {
      move: chosenMove,
      nextState: applyMove5x5(state, chosenMove),
      tieBreakTriggered: legalMoves.length > 1,
    };
  }

  let bestRefScore = -Infinity;
  const refScored: { move: Move5x5; next: State5x5; score: number }[] = [];
  for (const m of legalMoves) {
    const next = applyMove5x5(state, m);
    let sVal: number;
    if (next.isTerminal) {
      sVal = next.terminalWinner === state.turn ? 1.0 : 0.0;
    } else {
      encodeStateForNet(next, cachedRefNet, tempInput);
      sVal = -cachedRefNet.forward(tempInput);
    }
    if (sVal > bestRefScore) bestRefScore = sVal;
    refScored.push({ move: m, next, score: sVal });
  }

  const bestRefIndices: number[] = [];
  for (let idx = 0; idx < refScored.length; idx++) {
    if (Math.abs(refScored[idx].score - bestRefScore) <= 1e-7) {
      bestRefIndices.push(idx);
    }
  }
  const pick = refScored[bestRefIndices[rng.nextInt(bestRefIndices.length)]];
  return {
    move: pick.move,
    nextState: pick.next,
    tieBreakTriggered: bestRefIndices.length > 1,
  };
}

/**
 * Lærerverdi for stillingen `state` (plan 028): D1-verdien til trekkvelgeren i depthSearch5x5
 * med den frosne referansen `refNet` (forrige generasjon), uten noen trening.
 *
 * Fortegnskonvensjon: samme som netto V(s). Verdien er fra synspunktet til den som skal trekke i `state`
 * (state.turn), i [-1, +1]. Det samsvarer med TD-målet -gamma · V(s_neste), siden s_neste har motparten i trekk.
 * D1 er maks over egne trekk av min over motpartens svar: etter svaret er vi i trekk igjen, og
 * V(etter svar) er da allerede fra vårt perspektiv (ingen fortegnsvending). Matt i ett gir +1, remis 0.
 *
 * `rng` og `tempInput` er egne buffere, så treningens egen PRNG og tilstand røres ikke. D1 uten tie-break-støy
 * gir samme verdi uansett hvilket av de likeverdige trekkene som velges.
 */
export function teacherTargetD1(
  state: State5x5,
  refNet: MlpValueNetwork,
  rng: SeededRandom,
  tempInput: Float32Array
): number {
  return selectMoveForLabBot5x5Depth1(state, refNet, rng, tempInput, 0.0).score;
}

export function computeBootstrapCI(
  outcomes: number[],
  rng: SeededRandom,
  numResamples: number = 2000
): { mean: number; ciLower: number; ciUpper: number } {
  const n = outcomes.length;
  if (n === 0) {
    return { mean: 0, ciLower: 0, ciUpper: 0 };
  }

  let sum = 0;
  for (let i = 0; i < n; i++) sum += outcomes[i];
  const mean = sum / n;

  const sampleMeans = new Float32Array(numResamples);
  for (let b = 0; b < numResamples; b++) {
    let bSum = 0;
    for (let i = 0; i < n; i++) {
      bSum += outcomes[rng.nextInt(n)];
    }
    sampleMeans[b] = bSum / n;
  }

  sampleMeans.sort();
  const lowerIdx = Math.floor(0.025 * numResamples);
  const upperIdx = Math.min(numResamples - 1, Math.floor(0.975 * numResamples));

  return {
    mean,
    ciLower: sampleMeans[lowerIdx],
    ciUpper: sampleMeans[upperIdx],
  };
}

export function evaluateHoldOutProbeSuite(net: MlpValueNetwork): number {
  const suite = createHoldOutProbeSuite();
  if (suite.length === 0) return 0;

  let passed = 0;
  const tempInput = new Float32Array(TRAINER_BUF_DIM);

  for (const probe of suite) {
    const legalMoves = generateLegalMoves(probe.state);
    if (legalMoves.length === 0) continue;

    let bestScore = -Infinity;
    let bestUci = '';
    for (const move of legalMoves) {
      const next = applyMove5x5(probe.state, move);
      let score: number;
      if (next.isTerminal) {
        score = next.terminalWinner === probe.state.turn ? 1.0 : 0.0;
      } else {
        encodeStateForNet(next, net, tempInput);
        score = -net.forward(tempInput);
      }
      if (score > bestScore) {
        bestScore = score;
        bestUci = move.uci;
      }
    }

    if (probe.goodMoveUcis.includes(bestUci)) {
      passed += 1.0;
    } else {
      encodeStateForNet(probe.state, net, tempInput);
      const rawVal = net.forward(tempInput);
      if (rawVal * probe.expectedBestSign > 0.05) {
        passed += 0.5;
      }
    }
  }

  return passed / suite.length;
}

export interface SerializedCandidateState {
  activeOpponentRefId: string;
  generationLineageCount: number;
  completedBlocksCount: number;
  completedBlocksInCurrentRef: number;
  onlineWeights: SerializedMlpWeights;
  targetWeights: SerializedMlpWeights;
  optimizerState: SerializedAdamState;
  replayBuffer: SerializedReplayBuffer;
  gamesPlayed: number;
  decidedGamesPlayed: number;
  trainingMoves: number;
  optimizerSteps: number;
  epsilon: number;
  lastLoss: number;
  lastTdError: number;
  lastGradNorm: number;
  weightNormL2: number;
  saturationFraction: number;
  currentBlock: OngoingBlockAccumulator;
  valueHistory?: SerializedValueHistoryState;
}

export interface SerializedLabCheckpoint {
  version: number;
  savedAt: string;
  runId: string;
  runStartedAt: string | null;
  runEndedAt: string | null;
  lastStopReason: string | null;
  stopConditions: RunStopConditions;
  stopPoints: StopPointMetadata[];
  seed: number;
  prngState: SerializedPRNGState;
  hyperparameters: TrainingHyperparameters;
  totalTrainingGames: number;
  elapsedTrainingMs: number;
  blockCounter: number;
  activeReferenceIndex: number;
  references: FrozenGenerationModel[];
  blockLog: BlockMeasurementRow[];
  lossHistory: LossHistoryPoint[];
  candidate: SerializedCandidateState;
  lastSavedAt?: string | null;
  humanGamesPlayedAgainst?: Record<string, number>;
  /** Inntakssett. Utelates for K, så K-sjekkpunkter er uendret. */
  featureSet?: FeatureSetId;
  /** Navneprefiks. Utelates for 'M', så vanlige 5M-sjekkpunkter er uendret. */
  refIdPrefix?: string;
}

/**
 * Treningslaboratorium med ett enkelt, sammenhengende modellforløp:
 * 1. Startmodellen lagres og fryses som M0.
 * 2. Én kandidat trenes mot M0 (bare kandidaten lærer).
 * 3. Treningspartiene måles fortløpende i blokker på 100 avgjorte partier (remiser logges, men holdes utenfor beregningen).
 * 4. Ved minst 60 seire av 100 avgjorte partier:
 *    - Kandidatens gjeldende modell lagres og fryses som M1.
 *    - Motpart byttes fra M0 til M1.
 *    - Kandidaten fortsetter å trene fra opparbeidet treningstilstand.
 *    - Ny måleblokk startes.
 * 5. Prosessen gjentas (M1 -> M2 -> M3 ...), og alle frosne generasjoner beholdes.
 */
export class FiveByFiveTrainingLab {
  public seed: number;
  public rng: SeededRandom;
  public params: TrainingHyperparameters;
  public stopConditions: RunStopConditions;

  public runId: string;
  public runStartedAt: string | null = null;
  public runEndedAt: string | null = null;
  public lastStopReason: string | null = null;
  public stopPoints: StopPointMetadata[] = [];

  public candidate: NeuralCandidateAgent;
  /** Inntakssett for kandidat, referanser og målnett (OpenZero v0.3). Standard K. */
  public readonly featureSet: FeatureSetId;
  /** Navneprefiks for frosne generasjoner og kandidat (standard 'M' gir M0, M1 ...). */
  public readonly refIdPrefix: string;

  public totalTrainingGames: number = 0;
  public elapsedTrainingMs: number = 0;
  public blockCounter: number = 0;
  public references: FrozenGenerationModel[] = [];
  public activeReferenceIndex: number = 0;

  public blockLog: BlockMeasurementRow[] = [];
  public lossHistory: LossHistoryPoint[] = [];
  public lastSavedAt: string | null = null;
  public humanGamesPlayedAgainst: Record<string, number> = {};
  public knownBotProfileElos: Record<string, { elo: number; checksum?: number }> = {};
  public candidateBaseElo: number | null = null;

  private colorScheduleCursor: number = 0;
  private cachedActiveRefNet: MlpValueNetwork | null = null;
  private cachedActiveRefId: string = '';
  private tempRefInput: Float32Array = new Float32Array(TRAINER_BUF_DIM);
  private tempMetricInput: Float32Array = new Float32Array(TRAINER_BUF_DIM);

  // Treningslab 2.0 (plan 028). Standard er av: dagens læring og ny generasjon ved 60 % seiere.
  public learningOptions: LearningOptions = { ...DEFAULT_LEARNING_OPTIONS };
  public generationOptions: GenerationOptions = { ...DEFAULT_GENERATION_OPTIONS };
  /** Injiserbar klokke i millisekunder (tester bruker en simulert klokke). */
  public nowMs: () => number = () => Date.now();
  /** Starttid for pågående generasjon. null = starter ved neste parti. */
  public generationClockStartMs: number | null = null;
  /** Antall spilte partier da pågående generasjon startet. */
  private generationGamesAtStart: number = 0;
  // Egen PRNG for lærerens trekk av stillinger og for D1-tie-break, så standardstrømmen er uendret.
  private teacherRng: SeededRandom;
  private tempTeacherInput: Float32Array = new Float32Array(TRAINER_BUF_DIM);
  // A/B-løp (plan 034). Tomt suffiks og ingen serie = vanlig kjøring, uendret.
  private refIdSuffix: string = '';
  private refSeries: 'A' | 'B' | null = null;

  public gamesPerSecond: number = 0;
  public recentAvgGamePlies: number = 0;
  public recentDrawBreakdown: Record<string, number> = {
    threefold_repetition: 0,
    fifty_move_rule: 0,
    hundred_halfmove_rule: 0,
    max_length: 0,
    max_ply_200: 0,
    stalemate: 0,
    checkmate: 0,
    ongoing: 0,
  };
  public latestLiveSnapshot: LiveSelfPlaySnapshot | null = null;

  constructor(
    seed: number = 42,
    params: TrainingHyperparameters = DEFAULT_HYPERPARAMETERS,
    stopConditions: RunStopConditions = DEFAULT_STOP_CONDITIONS,
    featureSet: FeatureSetId = 'K',
    refIdPrefix: string = 'M'
  ) {
    this.seed = seed;
    this.featureSet = featureSet;
    this.refIdPrefix = refIdPrefix;
    this.rng = new SeededRandom(seed);
    this.teacherRng = new SeededRandom((seed ^ 0x7e57c0de) >>> 0);
    this.params = { ...params };
    this.stopConditions = { ...stopConditions };
    this.runId = `kjoring_s${seed}_${Date.now().toString(36).slice(-4)}`;

    // Opprett den ene lærende kandidaten
    this.candidate = new NeuralCandidateAgent(this.rng, this.params, featureSet, refIdPrefix);

    // 1. Lagre startmodellen som frossen referanse M0
    this.initM0FrozenStartModel();

    // 2. Populer initial 1000-stillings V(s)-fordeling fra M0 (lesekunnskap uten å endre trenings-PRNG eller vekter)
    this.seedInitialValueHistoryFromStartModel();
  }

  /**
   * 1. Lagrer kandidatens startmodell (ved steg 0) som frossen referanse M0.
   */
  private initM0FrozenStartModel(): void {
    const initialWeights = this.candidate.onlineNet.serializeWeights();
    const initialChecksum = this.candidate.onlineNet.getWeightsChecksum();

    const m0: FrozenGenerationModel = {
      refId: `${this.refIdPrefix}0`,
      generationNumber: 0,
      isStartModel: true,
      candidateModelVersion: 'kandidat_startmodell_step0',
      defeatedRefId: null,
      promotedAtTrainingGames: 0,
      promotedAtDecidedGames: 0,
      promotedAtTrainingMoves: 0,
      promotedAtOptimizerSteps: 0,
      promotedAtBlockNumber: 0,
      elapsedTrainingMs: 0,
      timestamp: new Date().toISOString(),
      decidedGames: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      totalBlockGames: 0,
      winRate: 0.0,
      ciLower: 0.0,
      ciUpper: 0.0,
      weights: initialWeights,
      weightsChecksum: initialChecksum,
      qualifyingBlockId: null,
      qualifyingGames: [],
      lastSavedAt: new Date().toISOString(),
      baseElo: 100,
    };

    this.references = [m0];
    this.activeReferenceIndex = 0;
    this.lastSavedAt = m0.lastSavedAt || new Date().toISOString();

    const net = createNetForFeatureSet(this.featureSet, this.rng);
    net.restoreWeights(initialWeights);
    this.cachedActiveRefNet = net;
    this.cachedActiveRefId = `${this.refIdPrefix}0`;
  }

  public getActiveReference(): FrozenGenerationModel {
    return this.references[this.activeReferenceIndex];
  }

  /**
   * Setter læremodus (plan 028). Delvise valg slås sammen med standardverdier.
   * Kan kalles når som helst; gjelder fra neste overgang og treningssteg.
   */
  public setLearningOptions(partial: Partial<LearningOptions>): void {
    this.learningOptions = normalizeLearningOptions({ ...this.learningOptions, ...partial });
  }

  /**
   * Setter generasjonsmodus (plan 028). Endres modus eller minutter, starter generasjonsklokken på nytt
   * ved neste parti. Uendret verdi nullstiller ikke klokken.
   */
  public setGenerationOptions(partial: Partial<GenerationOptions>): void {
    const next = normalizeGenerationOptions({ ...this.generationOptions, ...partial });
    const changed =
      next.mode !== this.generationOptions.mode ||
      next.minutes !== this.generationOptions.minutes ||
      next.teacherGenerationMinutes !== this.generationOptions.teacherGenerationMinutes;
    this.generationOptions = next;
    if (changed) this.generationClockStartMs = null;
  }

  /** Generasjonsnummeret som trenes nå: aktiv referanse + 1 (M0 gir 1). */
  private currentTrainingGenerationNumber(): number {
    return this.getActiveReference().generationNumber + 1;
  }

  /**
   * A/B-løp (plan 034): nye frosne generasjoner heter M<n><suffiks>, f.eks. M119B. Generasjonsnummeret n
   * fortsetter som før. Serie settes som metadata på nye generasjoner. Standard: tomt suffiks, ingen serie.
   */
  public setRefIdSuffix(suffix: string, series: 'A' | 'B' | null = null): void {
    this.refIdSuffix = suffix;
    this.refSeries = series;
  }

  /**
   * A/B-løp (plan 034): tilstand utenfor checkpointet som trengs for at pause og gjenopptak skal gi
   * samme videre forløp som uavbrutt kjøring (fargeplan, PRNG for lærer, generasjonsklokke, nettverkscache).
   */
  public serializeRunExtras(): LabRunExtras {
    const activeRef = this.getActiveReference();
    return {
      colorScheduleCursor: this.colorScheduleCursor,
      teacherRng: this.teacherRng.serialize(),
      generationClockStartMs: this.generationClockStartMs,
      generationGamesAtStart: this.generationGamesAtStart,
      hasCachedActiveNet: this.cachedActiveRefNet !== null && this.cachedActiveRefId === activeRef.refId,
    };
  }

  /** Gjenoppretter tilleggstilstanden. Kalles etter restoreCheckpoint. */
  public restoreRunExtras(extras: LabRunExtras): void {
    this.colorScheduleCursor = extras.colorScheduleCursor;
    this.teacherRng.restore(extras.teacherRng);
    this.generationClockStartMs = extras.generationClockStartMs;
    this.generationGamesAtStart = extras.generationGamesAtStart;
    if (extras.hasCachedActiveNet) {
      // Egen PRNG til konstruktøren: labens PRNG-strøm skal ikke forskyves (i uavbrutt kjøring lå nettverket i cache).
      const activeRef = this.getActiveReference();
      const net = createNetForFeatureSet(this.featureSet, new SeededRandom(0));
      net.restoreWeights(activeRef.weights);
      this.cachedActiveRefNet = net;
      this.cachedActiveRefId = activeRef.refId;
    } else {
      this.cachedActiveRefNet = null;
      this.cachedActiveRefId = '';
    }
  }

  /** Lærer på for denne generasjonen? Krever teacherEnabled og at nummeret er delelig med teacherEveryN. */
  private isTeacherGenerationNumber(generationNumber: number): boolean {
    const o = this.learningOptions;
    return o.teacherEnabled && o.teacherEveryN > 0 && generationNumber % o.teacherEveryN === 0;
  }

  /** Varighet i minutter for generasjonen (lærergenerasjoner kan ha egen tid). */
  private generationMinutesFor(teacherOn: boolean): number {
    return teacherOn ? this.generationOptions.teacherGenerationMinutes : this.generationOptions.minutes;
  }

  /** true når tidsmodus er valgt og generasjonen har vart minst sin varighet. */
  private isTimeGenerationDue(): boolean {
    if (this.generationOptions.mode !== 'time' || this.generationClockStartMs === null) return false;
    const teacherOn = this.isTeacherGenerationNumber(this.currentTrainingGenerationNumber());
    return this.nowMs() - this.generationClockStartMs >= this.generationMinutesFor(teacherOn) * 60000;
  }

  public getNextGenerationNumber(): number {
    const activeRef = this.getActiveReference();
    const maxGen = this.references.reduce((m, r) => Math.max(m, r.generationNumber || 0), 0);
    return Math.max(this.references.length, (activeRef?.generationNumber ?? 0) + 1, maxGen + 1);
  }

  /**
   * Synkroniserer fastsatte/kalibrerte profilratinger (initialLabElo) fra bot-biblioteket (M0..M22)
   * inn i Treningslabbens referanser, slik at videre trening alltid henter og bruker bottens
   * faktiske rating som utgangspunkt og aldri antar 1000.
   */
  public syncKnownBotProfileRatings(
    bots: ReadonlyArray<{ mTag: string; initialLabElo: number; weightsChecksum?: number }>
  ): void {
    for (const b of bots) {
      if (!b || !b.mTag || typeof b.initialLabElo !== 'number' || b.initialLabElo <= 0) continue;
      this.knownBotProfileElos[b.mTag] = {
        elo: Math.round(b.initialLabElo),
        checksum: b.weightsChecksum,
      };
    }

    for (const ref of this.references) {
      const embedded = extractEmbeddedEloFromModelVersion(ref.candidateModelVersion);
      if (embedded !== null) {
        ref.baseElo = embedded;
        ref.isLoadedAnchorBot = true;
      }
      const known = this.knownBotProfileElos[ref.refId];
      if (known) {
        const wasPromotedInBlockLog = this.blockLog.some(
          (blk) => blk.promotedAfterBlock && blk.newReferenceId === ref.refId
        );
        if (
          ref.isStartModel ||
          ref.isLoadedAnchorBot ||
          !wasPromotedInBlockLog ||
          (known.checksum !== undefined && known.checksum === ref.weightsChecksum)
        ) {
          ref.baseElo = known.elo;
        }
      }
    }
  }

  private getActiveRefNetwork(): MlpValueNetwork {
    const activeRef = this.getActiveReference();
    if (this.cachedActiveRefId !== activeRef.refId || !this.cachedActiveRefNet) {
      const net = createNetForFeatureSet(this.featureSet, this.rng);
      net.restoreWeights(activeRef.weights);
      this.cachedActiveRefNet = net;
      this.cachedActiveRefId = activeRef.refId;
    }
    return this.cachedActiveRefNet;
  }

  public markRunStarted(): void {
    if (!this.runStartedAt) {
      this.runStartedAt = new Date().toISOString();
    }
    this.runEndedAt = null;
    this.lastStopReason = null;
  }

  public markRunStopped(reason: string): void {
    this.runEndedAt = new Date().toISOString();
    this.lastStopReason = reason;
  }

  /**
   * Registrerer et stopp-punkt med kandidatens modellversjon, sjekksum og treningstilstand ved stopp.
   */
  public recordStopPoint(
    triggerType: StopPointTriggerType,
    reason: string
  ): StopPointMetadata {
    this.markRunStopped(reason);
    const stopPointNumber = this.stopPoints.length + 1;

    const meta: StopPointMetadata = {
      stopPointId: `stop_${stopPointNumber}_g${this.totalTrainingGames}`,
      stopPointNumber,
      runId: this.runId,
      timestamp: this.runEndedAt || new Date().toISOString(),
      triggerType,
      stopReason: reason,
      totalTrainingGames: this.totalTrainingGames,
      elapsedTrainingMs: this.elapsedTrainingMs,
      completedBlocksCount: this.blockLog.length,
      incompleteBlocksCount: this.getIncompleteBlockSnapshots().length,
      activeReferenceId: this.getActiveReference().refId,
      candidateModelVersion: this.candidate.getModelVersionLabel(),
      candidateWeightsChecksum: this.candidate.onlineNet.getWeightsChecksum(),
    };

    this.stopPoints.push(meta);
    return meta;
  }

  /**
   * Spiller ett kontinuerlig trenings- og måleparti mellom den ene kandidaten og aktiv frossen referanse M_k.
   * Bare kandidaten lærer; referansen er helt frossen.
   */
  public runSingleTrainingGame(captureSnapshot: boolean = false): {
    plies: number;
    terminationReason: State5x5['terminationReason'];
    blockCompleted: boolean;
    completedBlockRow: BlockMeasurementRow | null;
    promotedNewReference: FrozenGenerationModel | null;
  } {
    if (!this.runStartedAt) {
      this.runStartedAt = new Date().toISOString();
    }

    const t0 = performance.now();

    // Kandidaten veksler mellom Hvit (+1) og Svart (-1) i annethvert parti mot den frosne referansen
    const candidateColor: 1 | -1 = this.colorScheduleCursor % 2 === 0 ? 1 : -1;
    this.colorScheduleCursor = (this.colorScheduleCursor + 1) % 2;

    const candidate = this.candidate;
    const activeRef = this.getActiveReference();
    const activeRefNet = this.getActiveRefNetwork();

    if (candidate.currentBlock.referenceId !== activeRef.refId) {
      candidate.resetBlockForReference(
        activeRef.refId,
        this.elapsedTrainingMs,
        this.totalTrainingGames
      );
    }

    candidate.updateEpsilon(this.params);

    if (this.generationClockStartMs === null) {
      this.generationClockStartMs = this.nowMs();
    }

    const learning = this.learningOptions;
    const teacherOn = this.isTeacherGenerationNumber(this.currentTrainingGenerationNumber());
    const teacherWeight = teacherOn ? learning.teacherWeight : 0;

    let state = createInitial5x5State();
    let lastMove: Move5x5 | null = null;
    const moveHistoryNotation: string[] = [];
    let latestCandidates: LiveMoveCandidate[] = [];
    let gameTieBreaks = 0;

    let prevStateBeforeLastMove: State5x5 | null = null;

    while (!state.isTerminal) {
      // Sanntids V(s)-evaluering av nåværende ikke-terminale stilling for Live Metric Dashboard (siste 1000 stillinger).
      // Bruker countForAudit = false slik at 1-ply verifikasjonstester og trenings-PRNG forblir uberørt.
      encodeStateForNet(state, candidate.onlineNet, this.tempMetricInput);
      const vMoverNow = candidate.onlineNet.forward(this.tempMetricInput, 0, false);
      const vTargetMoverNow = candidate.targetNet.forward(this.tempMetricInput, 0, false);
      const perspectiveSign = state.turn === candidateColor ? 1.0 : -1.0;
      candidate.recordPositionEvaluation(
        perspectiveSign * vMoverNow,
        vMoverNow,
        perspectiveSign * vTargetMoverNow,
        state.gamePly,
        true
      );

      let nextState: State5x5;
      let chosenMove: Move5x5;

      if (state.turn === candidateColor) {
        const shouldCapture = captureSnapshot && state.gamePly % 4 === 0;
        const selection = candidate.selectMoveOnePly(
          state,
          candidate.epsilon,
          this.rng,
          shouldCapture
        );
        if (selection.tieBreakTriggered) gameTieBreaks++;
        chosenMove = selection.move;
        nextState = selection.nextState;
        if (captureSnapshot && selection.candidates.length > 0) {
          latestCandidates = selection.candidates.slice(0, 6);
        }
      } else {
        // Frossen referanse M_k spiller uten utforskning og uten noen vektoppdatering
        const refSel = selectMoveForFrozenModel(
          state,
          activeRef,
          activeRefNet,
          this.rng,
          this.tempRefInput
        );
        if (refSel.tieBreakTriggered) gameTieBreaks++;
        chosenMove = refSel.move;
        nextState = refSel.nextState;
      }

      lastMove = chosenMove;
      moveHistoryNotation.push(formatMove5x5(chosenMove));

      let terminalReward = 0.0;
      if (nextState.isTerminal) {
        terminalReward = nextState.terminalWinner === state.turn ? 1.0 : 0.0;
      }

      // Lærer (plan 028): for en andel av ikke-terminale overganger regnes D1-verdien av den frosne referansen
      // for s. Terminale overganger får ingen lærer. Egen PRNG brukes, så standardstrømmen er uendret.
      let teacherValue: number | undefined = undefined;
      if (
        teacherOn &&
        !nextState.isTerminal &&
        this.teacherRng.nextFloat() < learning.teacherFraction
      ) {
        teacherValue = teacherTargetD1(state, activeRefNet, this.teacherRng, this.tempTeacherInput);
      }

      // Bare kandidaten lagrer erfaringer og oppdaterer sitt verdinettverk
      candidate.replayBuffer.push(state, nextState, terminalReward, nextState.isTerminal, teacherValue);

      if (
        nextState.isTerminal &&
        nextState.terminalWinner === state.turn &&
        prevStateBeforeLastMove !== null
      ) {
        candidate.replayBuffer.push(prevStateBeforeLastMove, state, -1.0, true);
      }

      prevStateBeforeLastMove = state;
      candidate.trainingMoves++;

      if (
        candidate.replayBuffer.size >= this.params.minReplayBeforeTrain &&
        candidate.trainingMoves % this.params.movesPerOptimizerStep === 0
      ) {
        const stepInfo = candidate.trainStep(this.rng, this.params, teacherWeight);
        if (stepInfo && candidate.optimizerSteps % 20 === 0) {
          this.lossHistory.push({
            totalTrainingGames: this.totalTrainingGames + 1,
            elapsedTrainingMs: this.elapsedTrainingMs,
            referenceId: activeRef.refId,
            optimizerStep: candidate.optimizerSteps,
            huberLoss: stepInfo.meanLoss,
            meanTdError: stepInfo.meanAbsTdError,
            gradNorm: stepInfo.gradNorm,
            weightNormL2: stepInfo.weightNormL2,
            saturationFraction: stepInfo.saturationFraction,
          });
          if (this.lossHistory.length > 2500) {
            this.lossHistory.splice(0, this.lossHistory.length - 2500);
          }
        }
      }

      state = nextState;
    }

    const gameElapsedMs = Math.max(0.1, performance.now() - t0);
    this.elapsedTrainingMs += gameElapsedMs;
    candidate.gamesPlayed++;
    this.totalTrainingGames++;

    const plies = state.gamePly;
    this.recentAvgGamePlies =
      this.recentAvgGamePlies === 0 ? plies : 0.98 * this.recentAvgGamePlies + 0.02 * plies;

    if (state.terminationReason) {
      this.recentDrawBreakdown[state.terminationReason] =
        (this.recentDrawBreakdown[state.terminationReason] || 0) + 1;
    }

    if (captureSnapshot) {
      this.latestLiveSnapshot = {
        gameNumber: this.totalTrainingGames,
        whiteActorLabel: candidateColor === 1 ? 'Kandidat' : `Frossen ${activeRef.refId}`,
        blackActorLabel: candidateColor === -1 ? 'Kandidat' : `Frossen ${activeRef.refId}`,
        state,
        lastMove,
        moveHistoryNotation,
        topCandidates: latestCandidates,
      };
    }

    const blk = candidate.currentBlock;
    if (candidateColor === 1) blk.whiteGames++;
    else blk.blackGames++;
    blk.totalPlies += plies;
    blk.tieBreakCount += gameTieBreaks;

    const trajKey = `${candidateColor}:${moveHistoryNotation.join(' ')}`;
    if (!blk.uniqueTrajectories.includes(trajKey)) {
      blk.uniqueTrajectories.push(trajKey);
    }

    let resultForCandidate: 'win' | 'draw' | 'loss';
    if (state.terminalWinner === candidateColor) {
      blk.wins++;
      blk.decidedGames++;
      candidate.decidedGamesPlayed++;
      resultForCandidate = 'win';
    } else if (state.terminalWinner === 0) {
      // Remiser telles og logges, men holdes utenfor blokkstørrelsen og seiersandelen
      blk.draws++;
      resultForCandidate = 'draw';
      if (state.terminationReason === 'threefold_repetition') blk.draws3xRepetition++;
      else if (
        state.terminationReason === 'fifty_move_rule' ||
        state.terminationReason === 'hundred_halfmove_rule'
      ) {
        blk.draws50Move++;
      } else if (
        state.terminationReason === 'max_length' ||
        state.terminationReason === 'max_ply_200'
      ) {
        blk.drawsMaxLength++;
      } else if (state.terminationReason === 'stalemate') {
        blk.drawsStalemate++;
      }
    } else {
      blk.losses++;
      blk.decidedGames++;
      candidate.decidedGamesPlayed++;
      resultForCandidate = 'loss';
    }

    const totalGamesInBlockSoFar = blk.wins + blk.losses + blk.draws;
    if (blk.recordedGames.length < 300) {
      blk.recordedGames.push({
        gameIndex: totalGamesInBlockSoFar,
        globalGameNumber: this.totalTrainingGames,
        candidateColor,
        resultForCandidate,
        terminationReason: state.terminationReason,
        plies,
        movesNotation: moveHistoryNotation,
      });
    }

    let blockCompleted = false;
    let completedBlockRow: BlockMeasurementRow | null = null;
    let promotedNewReference: FrozenGenerationModel | null = null;

    // Tidsmodus (plan 028): når klokken har passert generasjonens varighet fryses kandidaten uten 60 %-krav.
    // Da lukkes den pågående måleblokken som ufullført (isComplete: false), og klokken starter på nytt.
    const timeDue = this.isTimeGenerationDue();

    if (timeDue || blk.decidedGames >= this.params.decidedGamesPerBlock) {
      const finalizeRes = this.finalizeCandidateBlock(activeRef, { forcePromotion: timeDue });
      blockCompleted = true;
      completedBlockRow = finalizeRes.row;
      promotedNewReference = finalizeRes.promotedGeneration;
    }

    return {
      plies,
      terminationReason: state.terminationReason,
      blockCompleted,
      completedBlockRow,
      promotedNewReference,
    };
  }

  /**
   * Ferdigstiller en fullført måleblokk når `blk.decidedGames >= decidedGamesPerBlock`.
   * Ved minst 60 % seire (f.eks. 60 av 100 avgjorte partier):
   * - Lagrer og fryser kandidatens gjeldende modell som M_{k+1}.
   * - Bytter motpart fra M_k til M_{k+1}.
   * - Fortsetter å trene kandidaten fra opparbeidet treningstilstand.
   * - Starter en ny måleblokk.
   */
  public finalizeCandidateBlock(
    activeRef: FrozenGenerationModel,
    options: { forcePromotion?: boolean } = {}
  ): {
    row: BlockMeasurementRow;
    promotedGeneration: FrozenGenerationModel | null;
  } {
    const candidate = this.candidate;
    const blk = candidate.currentBlock;
    this.blockCounter++;
    candidate.completedBlocksCount++;
    candidate.completedBlocksInCurrentRef++;

    const decided = Math.max(1, blk.wins + blk.losses);
    const winRate = blk.wins / decided; // Eksakt: seire / (seire + tap)
    const totalBlockGames = blk.wins + blk.losses + blk.draws;

    const decidedOutcomes: number[] = [];
    for (let i = 0; i < blk.wins; i++) decidedOutcomes.push(1.0);
    for (let i = 0; i < blk.losses; i++) decidedOutcomes.push(0.0);
    const ci = computeBootstrapCI(decidedOutcomes, this.rng, 2000);

    const probeAcc = evaluateHoldOutProbeSuite(candidate.onlineNet);
    const candidateModelVersion = candidate.getModelVersionLabel();
    const timestamp = new Date().toISOString();

    // Seiersmodus: 60 %-kravet gater. Tidsmodus: bare klokken gater (forcePromotion), og
    // måleblokkens seiersandel er kun informasjon.
    const meetsPromotion =
      options.forcePromotion === true ||
      (this.generationOptions.mode === 'winrate' &&
        blk.decidedGames >= this.params.decidedGamesPerBlock &&
        winRate >= this.params.promotionWinRateThreshold);

    const nextGenNumber = this.getNextGenerationNumber();
    const newRefId = meetsPromotion ? `${this.refIdPrefix}${nextGenNumber}${this.refIdSuffix}` : null;

    const row: BlockMeasurementRow = {
      id: `block_${this.blockCounter}_mot_${activeRef.refId}`,
      runId: this.runId,
      blockNumber: this.blockCounter,
      blockInGenerationNumber: candidate.completedBlocksInCurrentRef,
      isComplete: blk.decidedGames >= this.params.decidedGamesPerBlock,
      totalTrainingGames: this.totalTrainingGames,
      elapsedTrainingMs: this.elapsedTrainingMs,
      blockDurationMs: Math.max(1, this.elapsedTrainingMs - blk.blockStartElapsedMs),
      timestamp,
      referenceId: activeRef.refId,
      candidateModelVersion,
      promotedModelVersion: newRefId,
      candidateGamesPlayed: candidate.gamesPlayed,
      candidateDecidedGamesPlayed: candidate.decidedGamesPlayed,
      candidateTrainingMoves: candidate.trainingMoves,
      candidateOptimizerSteps: candidate.optimizerSteps,
      candidateOptimizerStepsInBlock: Math.max(
        0,
        candidate.optimizerSteps - (blk.blockStartCandidateOptimizerSteps || 0)
      ),
      decidedGames: blk.wins + blk.losses,
      totalBlockGames,
      whiteGames: blk.whiteGames,
      blackGames: blk.blackGames,
      wins: blk.wins,
      losses: blk.losses,
      draws: blk.draws,
      winRate,
      ciLower: ci.ciLower,
      ciUpper: ci.ciUpper,
      avgGamePlies: totalBlockGames > 0 ? blk.totalPlies / totalBlockGames : 0,
      uniqueGamesCount: blk.uniqueTrajectories.length,
      tieBreakCount: blk.tieBreakCount,
      draws3xRepetition: blk.draws3xRepetition,
      draws50Move: blk.draws50Move,
      drawsMaxLength: blk.drawsMaxLength,
      drawsStalemate: blk.drawsStalemate,
      holdOutProbeAccuracy: probeAcc,
      weightNormL2: candidate.onlineNet.getWeightNormL2(),
      saturationFraction: candidate.saturationFraction,
      promotedAfterBlock: meetsPromotion,
      newReferenceId: newRefId,
      recordedGames: blk.recordedGames.slice(),
    };

    this.blockLog.push(row);

    let promotedGeneration: FrozenGenerationModel | null = null;

    if (meetsPromotion && newRefId) {
      promotedGeneration = this.freezeCandidateAsNewReference(activeRef, {
        refId: newRefId,
        generationNumber: nextGenNumber,
        candidateModelVersion,
        timestamp,
        blockId: row.id,
        blockNumber: this.blockCounter,
        decidedGames: blk.wins + blk.losses,
        wins: blk.wins,
        losses: blk.losses,
        draws: blk.draws,
        totalBlockGames,
        winRate,
        ciLower: ci.ciLower,
        ciUpper: ci.ciUpper,
        qualifyingGames: blk.recordedGames.slice(),
      });
    } else {
      // Terskelen ble ikke nådd i denne blokken: start ny måleblokk mot samme referanse M_k
      candidate.resetBlockForReference(
        activeRef.refId,
        this.elapsedTrainingMs,
        this.totalTrainingGames
      );
    }

    return { row, promotedGeneration };
  }

  /**
   * Felles kodevei for å fryse kandidaten som ny frossen referanse M_{k+1}.
   * Brukes både ved 60 %-passering (seiersmodus) og ved klokkeslett (tidsmodus). Motparten byttes,
   * og kandidaten fortsetter å trene fra samme treningstilstand med en ny måleblokk.
   */
  private freezeCandidateAsNewReference(
    activeRef: FrozenGenerationModel,
    stats: {
      refId: string;
      generationNumber: number;
      candidateModelVersion: string;
      timestamp: string;
      blockId: string;
      blockNumber: number;
      decidedGames: number;
      wins: number;
      losses: number;
      draws: number;
      totalBlockGames: number;
      winRate: number;
      ciLower: number;
      ciUpper: number;
      qualifyingGames: StoredEvalGameRecord[];
    }
  ): FrozenGenerationModel {
    const candidate = this.candidate;

    // Tidslogg og lærerstatus for generasjonen som nå avsluttes (før den nye referansen settes inn)
    const closingGenNumber = this.currentTrainingGenerationNumber();
    const teacherOn = this.isTeacherGenerationNumber(closingGenNumber);
    const genMinutes = this.generationMinutesFor(teacherOn);
    const nowMs = this.nowMs();
    const wallClockSeconds =
      this.generationClockStartMs === null ? 0 : Math.max(0, (nowMs - this.generationClockStartMs) / 1000);
    const gamesPlayed = candidate.gamesPlayed - this.generationGamesAtStart;

    // 4.a: Lagre og frys kandidatens gjeldende modell som M_{k+1}
    const frozenWeights = candidate.onlineNet.serializeWeights();
    const checksum = candidate.onlineNet.getWeightsChecksum();

    const promotedGeneration: FrozenGenerationModel = {
      refId: stats.refId,
      generationNumber: stats.generationNumber,
      isStartModel: false,
      candidateModelVersion: stats.candidateModelVersion,
      defeatedRefId: activeRef.refId,
      promotedAtTrainingGames: this.totalTrainingGames,
      promotedAtDecidedGames: candidate.decidedGamesPlayed,
      promotedAtTrainingMoves: candidate.trainingMoves,
      promotedAtOptimizerSteps: candidate.optimizerSteps,
      promotedAtBlockNumber: stats.blockNumber,
      elapsedTrainingMs: this.elapsedTrainingMs,
      timestamp: stats.timestamp,
      decidedGames: stats.decidedGames,
      wins: stats.wins,
      losses: stats.losses,
      draws: stats.draws,
      totalBlockGames: stats.totalBlockGames,
      winRate: stats.winRate,
      ciLower: stats.ciLower,
      ciUpper: stats.ciUpper,
      weights: frozenWeights,
      weightsChecksum: checksum,
      qualifyingBlockId: stats.blockId,
      qualifyingGames: stats.qualifyingGames,
      lastSavedAt: stats.timestamp,
      // Metadata (plan 028): generasjonsmodus, minutter, lærer og tidslogg
      generationMode: this.generationOptions.mode,
      generationMinutes: genMinutes,
      teacher: teacherOn ? 'D1' : 'none',
      teacherOn,
      wallClockSeconds,
      gamesPlayed,
      ...(this.refSeries ? { series: this.refSeries } : {}),
    };

    // 4.b: Behold alle frosne generasjoner og bytt motpart fra M_k til M_{k+1}
    this.references.push(promotedGeneration);
    this.activeReferenceIndex = this.references.length - 1;
    this.lastSavedAt = stats.timestamp;
    this.cachedActiveRefNet = null;
    this.cachedActiveRefId = '';

    // Ny generasjon starter: klokken og partiteller nullstilles
    this.generationClockStartMs = nowMs;
    this.generationGamesAtStart = candidate.gamesPlayed;

    // 4.c & 4.d: Fortsett å trene kandidaten fra opparbeidet treningstilstand og start en ny måleblokk mot M_{k+1}
    candidate.advanceToNewFrozenOpponent(
      promotedGeneration,
      this.elapsedTrainingMs,
      this.totalTrainingGames
    );

    return promotedGeneration;
  }

  /**
   * Returnerer øyeblikksbilde av kandidatens pågående, ufullførte måleblokk (hvis noen).
   * En ufullført måleblokk merkes som ufullført (`isComplete: false`) og gir aldri opprykk.
   */
  public getIncompleteBlockSnapshots(): BlockMeasurementRow[] {
    const candidate = this.candidate;
    const blk = candidate.currentBlock;
    const totalBlockGames = blk.wins + blk.losses + blk.draws;
    if (totalBlockGames === 0) return [];

    const decided = blk.wins + blk.losses;
    const winRate = decided > 0 ? blk.wins / decided : 0;

    return [
      {
        id: `incomplete_mot_${blk.referenceId}_b${this.blockCounter + 1}`,
        runId: this.runId,
        blockNumber: this.blockCounter + 1,
        blockInGenerationNumber: candidate.completedBlocksInCurrentRef + 1,
        isComplete: false, // Ufullført måleblokk -> gir ikke opprykk
        totalTrainingGames: this.totalTrainingGames,
        elapsedTrainingMs: this.elapsedTrainingMs,
        blockDurationMs: Math.max(1, this.elapsedTrainingMs - blk.blockStartElapsedMs),
        timestamp: new Date().toISOString(),
        referenceId: blk.referenceId,
        candidateModelVersion: candidate.getModelVersionLabel(),
        promotedModelVersion: null,
        candidateGamesPlayed: candidate.gamesPlayed,
        candidateDecidedGamesPlayed: candidate.decidedGamesPlayed,
        candidateTrainingMoves: candidate.trainingMoves,
        candidateOptimizerSteps: candidate.optimizerSteps,
        candidateOptimizerStepsInBlock: Math.max(
          0,
          candidate.optimizerSteps - (blk.blockStartCandidateOptimizerSteps || 0)
        ),
        decidedGames: decided,
        totalBlockGames,
        whiteGames: blk.whiteGames,
        blackGames: blk.blackGames,
        wins: blk.wins,
        losses: blk.losses,
        draws: blk.draws,
        winRate,
        ciLower: 0,
        ciUpper: 0,
        avgGamePlies: totalBlockGames > 0 ? blk.totalPlies / totalBlockGames : 0,
        uniqueGamesCount: blk.uniqueTrajectories.length,
        tieBreakCount: blk.tieBreakCount,
        draws3xRepetition: blk.draws3xRepetition,
        draws50Move: blk.draws50Move,
        drawsMaxLength: blk.drawsMaxLength,
        drawsStalemate: blk.drawsStalemate,
        holdOutProbeAccuracy: 0,
        weightNormL2: candidate.weightNormL2,
        saturationFraction: candidate.saturationFraction,
        promotedAfterBlock: false,
        newReferenceId: null,
        recordedGames: blk.recordedGames.slice(),
      },
    ];
  }

  /**
   * Beregner tabellen «Treningsmengde fra 50 % til 60 %» med én rad per referansegenerasjon (M0, M1, M2...).
   * - Beholder mellomliggende resultater selv om seiersandelen faller mellom 50 %-blokken og 60 %-blokken.
   * - Hvis begge terskler (50 % og 60 %) passeres i første kvalifiserende måleblokk mot en referanse,
   *   merkes dette «Begge terskler passert i samme blokk», uten å antyde null treningsbehov.
   */
  public computeTrainingEffort50To60Table(isRunActive: boolean): TrainingEffort50To60Row[] {
    const rows: TrainingEffort50To60Row[] = [];
    const activeRefId = this.getActiveReference().refId;
    const candidate = this.candidate;

    for (const ref of this.references) {
      const refId = ref.refId;
      const targetNextRefId = `${this.refIdPrefix}${ref.generationNumber + 1}${this.refIdSuffix}`;

      const refBlocks = this.blockLog.filter(
        (b) => b.referenceId === refId && b.isComplete
      );

      const ongoingForThisRef =
        candidate.currentBlock.referenceId === refId ? candidate.currentBlock : null;
      const ongoingDecided = ongoingForThisRef
        ? ongoingForThisRef.wins + ongoingForThisRef.losses
        : 0;
      const ongoingTotal = ongoingForThisRef
        ? ongoingForThisRef.wins + ongoingForThisRef.losses + ongoingForThisRef.draws
        : 0;

      if (refBlocks.length === 0 && ongoingTotal === 0 && refId !== activeRefId) {
        continue;
      }

      // Finn første fullførte blokk med >= 50 % seire (winRate >= 0.50) mot denne referansen
      const idx50 = refBlocks.findIndex((b) => b.winRate >= 0.50);
      const block50 = idx50 >= 0 ? refBlocks[idx50] : null;

      // Finn første påfølgende fullførte blokk (idx >= idx50) med >= 60 % seire mot denne referansen
      let idx60 = -1;
      if (idx50 >= 0) {
        for (let j = idx50; j < refBlocks.length; j++) {
          if (refBlocks[j].winRate >= this.params.promotionWinRateThreshold) {
            idx60 = j;
            break;
          }
        }
      }
      const block60 = idx60 >= 0 ? refBlocks[idx60] : null;

      const bothThresholdsInSameBlock = block50 !== null && block60 !== null && idx50 === idx60;
      const thresholdNote = bothThresholdsInSameBlock
        ? 'Begge terskler passert i samme blokk'
        : null;

      // Beregn treningsmengde mellom målepunktene (50 %-blokk -> 60 %-blokk)
      let decidedBetween: number | null = null;
      let totalBetween: number | null = null;
      let drawsBetween: number | null = null;
      let msBetween: number | null = null;
      let stepsBetween: number | null = null;

      if (block50 && block60) {
        if (bothThresholdsInSameBlock) {
          // Begge terskler passert i samme blokk: vis blokkens faktiske treningsmengde så det aldri antydes null treningsbehov
          decidedBetween = block60.decidedGames;
          totalBetween = block60.totalBlockGames;
          drawsBetween = block60.draws;
          msBetween = block60.blockDurationMs;
          stepsBetween = block60.candidateOptimizerStepsInBlock;
        } else {
          // Summer alle fullførte blokker etter block50 frem til og med block60 (inkluderer blokker der seiersandelen falt)
          let decSum = 0;
          let totSum = 0;
          let drwSum = 0;
          let msSum = 0;
          let stpSum = 0;
          for (let j = idx50 + 1; j <= idx60; j++) {
            decSum += refBlocks[j].decidedGames;
            totSum += refBlocks[j].totalBlockGames;
            drwSum += refBlocks[j].draws;
            msSum += refBlocks[j].blockDurationMs;
            stpSum += refBlocks[j].candidateOptimizerStepsInBlock;
          }
          decidedBetween = decSum;
          totalBetween = totSum;
          drawsBetween = drwSum;
          msBetween = msSum;
          stepsBetween =
            stpSum > 0
              ? stpSum
              : Math.max(0, block60.candidateOptimizerSteps - block50.candidateOptimizerSteps);
        }
      } else if (block50 && !block60) {
        // 50 % er nådd, men 60 % er ikke nådd ennå: summer mellomliggende fullførte blokker + pågående blokk
        let decSum = ongoingDecided;
        let totSum = ongoingTotal;
        let drwSum = ongoingForThisRef ? ongoingForThisRef.draws : 0;
        let msSum = ongoingForThisRef
          ? Math.max(0, this.elapsedTrainingMs - ongoingForThisRef.blockStartElapsedMs)
          : 0;
        let stpSum = ongoingForThisRef
          ? Math.max(
              0,
              candidate.optimizerSteps - ongoingForThisRef.blockStartCandidateOptimizerSteps
            )
          : 0;

        for (let j = idx50 + 1; j < refBlocks.length; j++) {
          decSum += refBlocks[j].decidedGames;
          totSum += refBlocks[j].totalBlockGames;
          drwSum += refBlocks[j].draws;
          msSum += refBlocks[j].blockDurationMs;
          stpSum += refBlocks[j].candidateOptimizerStepsInBlock;
        }
        decidedBetween = decSum;
        totalBetween = totSum;
        drawsBetween = drwSum;
        msBetween = msSum;
        stepsBetween = stpSum;
      }

      // Samlet treningsmengde mot denne referansegenerasjonen frem til 60 %-passeringen (eller hittil hvis ikke passert)
      const endIdx = idx60 >= 0 ? idx60 : refBlocks.length - 1;
      let cumDecided = 0;
      let cumTotal = 0;
      let cumDraws = 0;
      let cumSteps = 0;
      let cumMs = 0;

      for (let j = 0; j <= endIdx; j++) {
        if (j >= 0 && j < refBlocks.length) {
          cumDecided += refBlocks[j].decidedGames;
          cumTotal += refBlocks[j].totalBlockGames;
          cumDraws += refBlocks[j].draws;
          cumSteps += refBlocks[j].candidateOptimizerStepsInBlock;
          cumMs += refBlocks[j].blockDurationMs;
        }
      }

      if (!block60 && ongoingForThisRef) {
        cumDecided += ongoingDecided;
        cumTotal += ongoingTotal;
        cumDraws += ongoingForThisRef.draws;
        cumSteps += Math.max(
          0,
          candidate.optimizerSteps - ongoingForThisRef.blockStartCandidateOptimizerSteps
        );
        cumMs += Math.max(0, this.elapsedTrainingMs - ongoingForThisRef.blockStartElapsedMs);
      }

      let status: 'Pågår' | 'Terskel nådd' | 'Stoppet';
      if (block60 !== null) {
        status = 'Terskel nådd';
      } else if (refId === activeRefId && isRunActive) {
        status = 'Pågår';
      } else {
        status = 'Stoppet';
      }

      rows.push({
        runId: this.runId,
        referenceId: refId,
        targetNextReferenceId: targetNextRefId,
        completedBlocksAgainstRef: refBlocks.length,
        ongoingDecidedGames: ongoingDecided,
        ongoingTotalGames: ongoingTotal,

        reached50: block50 !== null,
        first50BlockNumber: block50 ? block50.blockNumber : null,
        first50WinRate: block50 ? block50.winRate : null,
        first50ModelId: block50 ? block50.candidateModelVersion : null,
        first50Wins: block50 ? block50.wins : null,
        first50Losses: block50 ? block50.losses : null,
        first50Draws: block50 ? block50.draws : null,

        reached60: block60 !== null,
        first60BlockNumber: block60 ? block60.blockNumber : null,
        first60WinRate: block60 ? block60.winRate : null,
        first60ModelId: block60 ? block60.candidateModelVersion : null,
        first60Wins: block60 ? block60.wins : null,
        first60Losses: block60 ? block60.losses : null,
        first60Draws: block60 ? block60.draws : null,

        bothThresholdsInSameBlock,
        thresholdNote,

        decidedGamesBetween50And60: decidedBetween,
        totalGamesBetween50And60: totalBetween,
        drawsBetween50And60: drawsBetween,
        trainingMsBetween50And60: msBetween,
        optimizerStepsBetween50And60: stepsBetween,

        cumulativeDecidedGamesTo60: cumDecided > 0 ? cumDecided : null,
        cumulativeTotalGamesTo60: cumTotal > 0 ? cumTotal : null,
        cumulativeDrawsTo60: cumTotal > 0 ? cumDraws : null,
        cumulativeOptimizerStepsTo60: cumSteps > 0 ? cumSteps : null,
        cumulativeTrainingMsTo60: cumMs > 0 ? cumMs : null,

        globalTrainingGamesAt60: block60 ? block60.totalTrainingGames : null,
        globalOptimizerStepsAt60: block60 ? block60.candidateOptimizerSteps : null,
        globalElapsedMsAt60: block60 ? block60.elapsedTrainingMs : null,

        status,
      });
    }

    return rows;
  }

  public runUntilNextBlockCompletes(maxSafetyGames: number = 3500): BlockMeasurementRow | null {
    for (let i = 0; i < maxSafetyGames; i++) {
      const res = this.runSingleTrainingGame(i % 25 === 0);
      if (res.blockCompleted && res.completedBlockRow) {
        return res.completedBlockRow;
      }
    }
    return null;
  }

  public playGenerationVsGenerationMatch(
    modelA: FrozenGenerationModel,
    modelB: FrozenGenerationModel,
    targetDecidedGames: number = 100
  ): {
    decidedGames: number;
    totalGames: number;
    winsA: number;
    lossesA: number;
    draws: number;
    winRateA: number;
    ciLowerA: number;
    ciUpperA: number;
    sampleGames: StoredEvalGameRecord[];
  } {
    const netA = createNetForFeatureSet(this.featureSet, this.rng);
    netA.restoreWeights(modelA.weights);

    const netB = createNetForFeatureSet(this.featureSet, this.rng);
    netB.restoreWeights(modelB.weights);

    const tempInput = new Float32Array(TRAINER_BUF_DIM);
    let winsA = 0;
    let lossesA = 0;
    let draws = 0;
    let totalGames = 0;
    const decidedOutcomesA: number[] = [];
    const sampleGames: StoredEvalGameRecord[] = [];

    const maxTotalGames = targetDecidedGames * 5;
    while (winsA + lossesA < targetDecidedGames && totalGames < maxTotalGames) {
      const colorA: 1 | -1 = totalGames % 2 === 0 ? 1 : -1;
      totalGames++;
      let state = createInitial5x5State();
      const moveSeq: string[] = [];

      while (!state.isTerminal) {
        if (state.turn === colorA) {
          const selA = selectMoveForFrozenModel(state, modelA, netA, this.rng, tempInput);
          moveSeq.push(formatMove5x5(selA.move));
          state = selA.nextState;
        } else {
          const selB = selectMoveForFrozenModel(state, modelB, netB, this.rng, tempInput);
          moveSeq.push(formatMove5x5(selB.move));
          state = selB.nextState;
        }
      }

      let resultForA: 'win' | 'draw' | 'loss';
      if (state.terminalWinner === colorA) {
        winsA++;
        decidedOutcomesA.push(1.0);
        resultForA = 'win';
      } else if (state.terminalWinner === 0) {
        draws++;
        resultForA = 'draw';
      } else {
        lossesA++;
        decidedOutcomesA.push(0.0);
        resultForA = 'loss';
      }

      if (sampleGames.length < 100) {
        sampleGames.push({
          gameIndex: totalGames,
          globalGameNumber: totalGames,
          candidateColor: colorA,
          resultForCandidate: resultForA,
          terminationReason: state.terminationReason,
          plies: state.gamePly,
          movesNotation: moveSeq,
        });
      }
    }

    const decidedGames = Math.max(1, winsA + lossesA);
    const ci = computeBootstrapCI(decidedOutcomesA, this.rng, 2000);
    return {
      decidedGames: winsA + lossesA,
      totalGames,
      winsA,
      lossesA,
      draws,
      winRateA: winsA / decidedGames,
      ciLowerA: ci.ciLower,
      ciUpperA: ci.ciUpper,
      sampleGames,
    };
  }

  public serializeCheckpoint(maxReplayEntries?: number): SerializedLabCheckpoint {
    const c = this.candidate;
    const candidateSerialized: SerializedCandidateState = {
      activeOpponentRefId: c.activeOpponentRefId,
      generationLineageCount: c.generationLineageCount,
      completedBlocksCount: c.completedBlocksCount,
      completedBlocksInCurrentRef: c.completedBlocksInCurrentRef,
      onlineWeights: c.onlineNet.serializeWeights(),
      targetWeights: c.targetNet.serializeWeights(),
      optimizerState: c.optimizer.serialize(),
      replayBuffer: c.replayBuffer.serialize(maxReplayEntries),
      gamesPlayed: c.gamesPlayed,
      decidedGamesPlayed: c.decidedGamesPlayed,
      trainingMoves: c.trainingMoves,
      optimizerSteps: c.optimizerSteps,
      epsilon: c.epsilon,
      lastLoss: c.lastLoss,
      lastTdError: c.lastTdError,
      lastGradNorm: c.lastGradNorm,
      weightNormL2: c.weightNormL2,
      saturationFraction: c.saturationFraction,
      currentBlock: {
        ...c.currentBlock,
        uniqueTrajectories: c.currentBlock.uniqueTrajectories.slice(),
        recordedGames: c.currentBlock.recordedGames.slice(),
      },
      valueHistory: {
        candidateValues: Array.from(c.valueHistoryCandidate),
        moverValues: Array.from(c.valueHistoryMover),
        targetValues: Array.from(c.valueHistoryTargetNet),
        plies: Array.from(c.valueHistoryPlies),
        writeIdx: c.valueHistoryWriteIdx,
        count: c.valueHistoryCount,
        selfPlayPositionsEvaluated: c.selfPlayPositionsEvaluated,
        m0BaselineFractionsCandidate: Array.from(c.m0BaselineFractionsCandidate),
        m0BaselineFractionsMover: Array.from(c.m0BaselineFractionsMover),
        m0BaselineStdDev: c.m0BaselineStdDev,
      },
    };

    const nowIso = new Date().toISOString();
    this.lastSavedAt = nowIso;

    return {
      version: 4,
      savedAt: nowIso,
      lastSavedAt: nowIso,
      humanGamesPlayedAgainst: { ...this.humanGamesPlayedAgainst },
      runId: this.runId,
      runStartedAt: this.runStartedAt,
      runEndedAt: this.runEndedAt,
      lastStopReason: this.lastStopReason,
      stopConditions: { ...this.stopConditions },
      stopPoints: this.stopPoints.map((sp) => ({ ...sp })),
      seed: this.seed,
      prngState: this.rng.serialize(),
      hyperparameters: { ...this.params },
      totalTrainingGames: this.totalTrainingGames,
      elapsedTrainingMs: this.elapsedTrainingMs,
      blockCounter: this.blockCounter,
      activeReferenceIndex: this.activeReferenceIndex,
      references: this.references.map((r) => ({ ...r })),
      blockLog: this.blockLog.map((e) => ({ ...e })),
      lossHistory: this.lossHistory.map((l) => ({ ...l })),
      candidate: candidateSerialized,
      ...(this.featureSet !== 'K' ? { featureSet: this.featureSet } : {}),
      ...(this.refIdPrefix !== 'M' ? { refIdPrefix: this.refIdPrefix } : {}),
    };
  }

  public restoreCheckpoint(ckpt: SerializedLabCheckpoint): void {
    // Nettene har inntaksstørrelsen til laben; et sjekkpunkt fra et annet sett kan ikke gjenopprettes.
    const ckptSet: FeatureSetId = ckpt.featureSet ?? 'K';
    if (ckptSet !== this.featureSet) {
      throw new Error(
        `Sjekkpunktet bruker inntakssett ${ckptSet}, men laben er laget for ${this.featureSet}`
      );
    }
    const ckptPrefix: string = ckpt.refIdPrefix ?? 'M';
    if (ckptPrefix !== this.refIdPrefix) {
      throw new Error(
        `Sjekkpunktet bruker navneprefiks ${ckptPrefix}, men laben er laget for ${this.refIdPrefix}`
      );
    }
    this.seed = ckpt.seed;
    this.rng.restore(ckpt.prngState);
    this.params = { ...DEFAULT_HYPERPARAMETERS, ...ckpt.hyperparameters };
    if (ckpt.stopConditions) {
      this.stopConditions = { ...DEFAULT_STOP_CONDITIONS, ...ckpt.stopConditions };
    }
    this.stopPoints = (ckpt.stopPoints || []).map((sp) => ({ ...sp }));
    this.runId = (ckpt.runId || `kjoring_s${ckpt.seed}_gjenopptatt`).replace(/[^a-zA-Z0-9_-]/g, '_');
    this.runStartedAt = ckpt.runStartedAt || ckpt.savedAt || null;
    this.runEndedAt = ckpt.runEndedAt || null;
    this.lastStopReason = ckpt.lastStopReason || null;
    this.lastSavedAt = ckpt.lastSavedAt || ckpt.savedAt || null;
    this.humanGamesPlayedAgainst = { ...(ckpt.humanGamesPlayedAgainst || {}) };
    this.totalTrainingGames = ckpt.totalTrainingGames;
    this.elapsedTrainingMs = ckpt.elapsedTrainingMs || 0;
    this.blockCounter = ckpt.blockCounter || 0;
    this.activeReferenceIndex = ckpt.activeReferenceIndex;
    this.references = ckpt.references.map((r) => {
      const embeddedElo = extractEmbeddedEloFromModelVersion(r.candidateModelVersion);
      return {
        ...r,
        baseElo:
          typeof r.baseElo === 'number' && r.baseElo > 0
            ? Math.round(r.baseElo)
            : embeddedElo !== null
            ? embeddedElo
            : r.isStartModel
            ? 100
            : undefined,
        isLoadedAnchorBot: r.isLoadedAnchorBot ?? embeddedElo !== null,
      };
    });
    this.blockLog = (ckpt.blockLog || []).map((e) => ({ ...e, isComplete: e.isComplete ?? true }));
    this.lossHistory = (ckpt.lossHistory || []).map((l) => ({ ...l }));
    this.cachedActiveRefNet = null;
    this.cachedActiveRefId = '';

    if (ckpt.candidate) {
      const cData = ckpt.candidate;
      const c = this.candidate;
      c.activeOpponentRefId = cData.activeOpponentRefId || `${this.refIdPrefix}0`;
      c.generationLineageCount = cData.generationLineageCount || 0;
      c.completedBlocksCount = cData.completedBlocksCount || 0;
      c.completedBlocksInCurrentRef = cData.completedBlocksInCurrentRef || 0;
      c.onlineNet.restoreWeights(cData.onlineWeights);
      c.targetNet.restoreWeights(cData.targetWeights);
      c.optimizer.restore(cData.optimizerState);
      c.replayBuffer.restore(cData.replayBuffer);
      c.gamesPlayed = cData.gamesPlayed;
      c.decidedGamesPlayed = cData.decidedGamesPlayed ?? cData.gamesPlayed;
      c.trainingMoves = cData.trainingMoves;
      c.optimizerSteps = cData.optimizerSteps;
      c.epsilon = cData.epsilon;
      c.lastLoss = cData.lastLoss;
      c.lastTdError = cData.lastTdError;
      c.lastGradNorm = cData.lastGradNorm;
      c.weightNormL2 = cData.weightNormL2;
      c.saturationFraction = cData.saturationFraction;
      if (cData.currentBlock) {
        c.currentBlock = {
          ...cData.currentBlock,
          blockStartCandidateGames: cData.currentBlock.blockStartCandidateGames ?? 0,
          blockStartCandidateDecidedGames: cData.currentBlock.blockStartCandidateDecidedGames ?? 0,
          blockStartCandidateOptimizerSteps:
            cData.currentBlock.blockStartCandidateOptimizerSteps ?? 0,
          uniqueTrajectories: (cData.currentBlock.uniqueTrajectories || []).slice(),
          recordedGames: (cData.currentBlock.recordedGames || []).slice(),
        };
      }

      if (cData.valueHistory && cData.valueHistory.count > 0) {
        const vh = cData.valueHistory;
        c.valueHistoryCandidate.set(vh.candidateValues.slice(0, VALUE_HISTORY_WINDOW));
        c.valueHistoryMover.set(vh.moverValues.slice(0, VALUE_HISTORY_WINDOW));
        c.valueHistoryTargetNet.set(vh.targetValues.slice(0, VALUE_HISTORY_WINDOW));
        c.valueHistoryPlies.set(vh.plies.slice(0, VALUE_HISTORY_WINDOW));
        c.valueHistoryWriteIdx = vh.writeIdx % VALUE_HISTORY_WINDOW;
        c.valueHistoryCount = Math.min(VALUE_HISTORY_WINDOW, vh.count);
        c.selfPlayPositionsEvaluated = vh.selfPlayPositionsEvaluated ?? c.trainingMoves;
        if (vh.m0BaselineFractionsCandidate?.length === VALUE_HISTOGRAM_BINS) {
          c.m0BaselineFractionsCandidate.set(vh.m0BaselineFractionsCandidate);
        }
        if (vh.m0BaselineFractionsMover?.length === VALUE_HISTOGRAM_BINS) {
          c.m0BaselineFractionsMover.set(vh.m0BaselineFractionsMover);
        }
        c.m0BaselineStdDev = vh.m0BaselineStdDev || 0.08;
      } else {
        // Bakoverkompatibel gjenoppbygging av 1000-stillings V(s)-vindu fra nåværende nettverk
        this.refreshValueDistributionSample();
      }
    }
  }

  /**
   * Populerer ringbufferen for de siste 1000 stillingene ved steg 0 (M0) uten å røre trenings-PRNG eller vekter,
   * og lagrer M0-startfordelingen som fast referanseprofil for Live Metric Dashboard.
   */
  public seedInitialValueHistoryFromStartModel(): void {
    const localRng = new SeededRandom((this.seed ^ 0x5f3759df) >>> 0);
    const c = this.candidate;
    c.valueHistoryWriteIdx = 0;
    c.valueHistoryCount = 0;
    c.selfPlayPositionsEvaluated = 0;

    const m0BinsCand = new Float32Array(VALUE_HISTOGRAM_BINS);
    const m0BinsMover = new Float32Array(VALUE_HISTOGRAM_BINS);
    let sumVal = 0;
    let sumSq = 0;

    let state = createInitial5x5State();
    let candidateColor: 1 | -1 = 1;

    for (let i = 0; i < VALUE_HISTORY_WINDOW; i++) {
      if (state.isTerminal || state.gamePly >= 80) {
        state = createInitial5x5State();
        candidateColor = candidateColor === 1 ? -1 : 1;
      }
      const legal = generateLegalMoves(state);
      if (legal.length === 0) {
        state = createInitial5x5State();
        continue;
      }

      encodeStateForNet(state, c.onlineNet, this.tempMetricInput);
      const vMover = c.onlineNet.forward(this.tempMetricInput, 0, false);
      const vTargetMover = c.targetNet.forward(this.tempMetricInput, 0, false);
      const sign = state.turn === candidateColor ? 1.0 : -1.0;
      const vCand = sign * vMover;
      const vTargetCand = sign * vTargetMover;

      c.recordPositionEvaluation(vCand, vMover, vTargetCand, state.gamePly, false);

      const binCand = Math.min(
        VALUE_HISTOGRAM_BINS - 1,
        Math.max(0, Math.floor(((vCand + 1.0) / 2.0) * VALUE_HISTOGRAM_BINS))
      );
      const binMover = Math.min(
        VALUE_HISTOGRAM_BINS - 1,
        Math.max(0, Math.floor(((vMover + 1.0) / 2.0) * VALUE_HISTOGRAM_BINS))
      );
      m0BinsCand[binCand]++;
      m0BinsMover[binMover]++;
      sumVal += vCand;
      sumSq += vCand * vCand;

      const chosen = legal[localRng.nextInt(legal.length)];
      state = applyMove5x5(state, chosen);
    }

    for (let b = 0; b < VALUE_HISTOGRAM_BINS; b++) {
      c.m0BaselineFractionsCandidate[b] = m0BinsCand[b] / VALUE_HISTORY_WINDOW;
      c.m0BaselineFractionsMover[b] = m0BinsMover[b] / VALUE_HISTORY_WINDOW;
    }
    const mean = sumVal / VALUE_HISTORY_WINDOW;
    c.m0BaselineStdDev = Math.sqrt(Math.max(0, sumSq / VALUE_HISTORY_WINDOW - mean * mean));
  }

  /**
   * Re-evaluerer 1000 representative 5×5-stillinger med kandidatens nåværende nettverk og målnettverk
   * uten å endre trenings-PRNG eller modellvekter.
   */
  public refreshValueDistributionSample(): void {
    const localRng = new SeededRandom((this.seed ^ 0x9e3779b9 ^ this.totalTrainingGames) >>> 0);
    const c = this.candidate;
    const savedSelfPlayCount = c.selfPlayPositionsEvaluated;

    let state = createInitial5x5State();
    let candidateColor: 1 | -1 = 1;

    for (let i = 0; i < VALUE_HISTORY_WINDOW; i++) {
      if (state.isTerminal || state.gamePly >= 85) {
        state = createInitial5x5State();
        candidateColor = candidateColor === 1 ? -1 : 1;
      }
      const legal = generateLegalMoves(state);
      if (legal.length === 0) {
        state = createInitial5x5State();
        continue;
      }

      encodeStateForNet(state, c.onlineNet, this.tempMetricInput);
      const vMover = c.onlineNet.forward(this.tempMetricInput, 0, false);
      const vTargetMover = c.targetNet.forward(this.tempMetricInput, 0, false);
      const sign = state.turn === candidateColor ? 1.0 : -1.0;

      c.recordPositionEvaluation(
        sign * vMover,
        vMover,
        sign * vTargetMover,
        state.gamePly,
        false
      );

      // Bruk en blanding av nettverksstyrte og utforskende trekk for realistisk stillingsutvalg
      if (localRng.nextFloat() < 0.35) {
        state = applyMove5x5(state, legal[localRng.nextInt(legal.length)]);
      } else {
        let bestMove = legal[0];
        let bestScore = -Infinity;
        for (const m of legal) {
          const next = applyMove5x5(state, m);
          if (next.isTerminal) {
            bestMove = m;
            break;
          }
          encodeStateForNet(next, c.onlineNet, this.tempMetricInput);
          const sc = -c.onlineNet.forward(this.tempMetricInput, 0, false);
          if (sc > bestScore) {
            bestScore = sc;
            bestMove = m;
          }
        }
        state = applyMove5x5(state, bestMove);
      }
    }

    c.selfPlayPositionsEvaluated = savedSelfPlayCount;
  }

  /**
   * Beregner sanntids-histogram (20 bins i [-1.0, +1.0]) og fordelingsstatistikk for V(s)
   * over de siste 1000 vurderte stillingene.
   */
  public getLiveValueDistributionSnapshot(
    perspective: 'candidate' | 'mover' = 'candidate',
    phaseFilter: 'all' | 'opening' | 'middlegame' | 'endgame' = 'all'
  ): LiveValueDistributionSnapshot {
    const c = this.candidate;
    const count = c.valueHistoryCount;
    const primaryArr =
      perspective === 'candidate' ? c.valueHistoryCandidate : c.valueHistoryMover;
    const targetArr = c.valueHistoryTargetNet;
    const baselineFractions =
      perspective === 'candidate'
        ? c.m0BaselineFractionsCandidate
        : c.m0BaselineFractionsMover;

    const binCounts = new Uint32Array(VALUE_HISTOGRAM_BINS);
    const targetBinCounts = new Uint32Array(VALUE_HISTOGRAM_BINS);
    const binPlySums = new Float64Array(VALUE_HISTOGRAM_BINS);

    const filteredValues: number[] = [];
    let sumVal = 0;
    let sumSq = 0;
    let lossCount = 0;
    let neutralCount = 0;
    let winCount = 0;
    let sat90Count = 0;
    let sat95Count = 0;
    let sumTargetDiff = 0;

    let openingCount = 0;
    let middlegameCount = 0;
    let endgameCount = 0;

    for (let i = 0; i < count; i++) {
      const ply = c.valueHistoryPlies[i];
      if (ply <= 12) openingCount++;
      else if (ply <= 36) middlegameCount++;
      else endgameCount++;

      if (phaseFilter === 'opening' && ply > 12) continue;
      if (phaseFilter === 'middlegame' && (ply <= 12 || ply > 36)) continue;
      if (phaseFilter === 'endgame' && ply <= 36) continue;

      const v = primaryArr[i];
      const vt = perspective === 'candidate' ? targetArr[i] : targetArr[i];

      filteredValues.push(v);
      sumVal += v;
      sumSq += v * v;
      sumTargetDiff += Math.abs(c.valueHistoryCandidate[i] - c.valueHistoryTargetNet[i]);

      if (v < -0.2) lossCount++;
      else if (v > 0.2) winCount++;
      else neutralCount++;

      const absV = Math.abs(v);
      if (absV >= 0.9) sat90Count++;
      if (absV >= 0.95) sat95Count++;

      const bIdx = Math.min(
        VALUE_HISTOGRAM_BINS - 1,
        Math.max(0, Math.floor(((v + 1.0) / 2.0) * VALUE_HISTOGRAM_BINS))
      );
      binCounts[bIdx]++;
      binPlySums[bIdx] += ply;

      const tIdx = Math.min(
        VALUE_HISTOGRAM_BINS - 1,
        Math.max(0, Math.floor(((vt + 1.0) / 2.0) * VALUE_HISTOGRAM_BINS))
      );
      targetBinCounts[tIdx]++;
    }

    const n = filteredValues.length;
    const invN = n > 0 ? 1.0 / n : 0.0;
    const mean = n > 0 ? sumVal * invN : 0.0;
    const variance = n > 0 ? Math.max(0, sumSq * invN - mean * mean) : 0.0;
    const stdDev = Math.sqrt(variance);

    filteredValues.sort((a, b) => a - b);
    const getPercentile = (p: number): number => {
      if (n === 0) return 0;
      const idx = Math.min(n - 1, Math.max(0, Math.floor(p * (n - 1))));
      return filteredValues[idx];
    };

    const p10 = getPercentile(0.1);
    const p25 = getPercentile(0.25);
    const median = getPercentile(0.5);
    const p75 = getPercentile(0.75);
    const p90 = getPercentile(0.9);
    const iqr = p75 - p25;
    const minObserved = n > 0 ? filteredValues[0] : 0;
    const maxObserved = n > 0 ? filteredValues[n - 1] : 0;

    const bins: ValueHistogramBin[] = [];
    const binWidth = 2.0 / VALUE_HISTOGRAM_BINS; // 0.10
    for (let b = 0; b < VALUE_HISTOGRAM_BINS; b++) {
      const minVal = -1.0 + b * binWidth;
      const maxVal = minVal + binWidth;
      const centerVal = minVal + 0.5 * binWidth;
      const cnt = binCounts[b];
      const tCnt = targetBinCounts[b];
      const zone: 'loss' | 'neutral' | 'win' =
        centerVal < -0.2 ? 'loss' : centerVal > 0.2 ? 'win' : 'neutral';

      bins.push({
        binIndex: b,
        minVal,
        maxVal,
        centerVal,
        label: `[${minVal >= 0 ? '+' : ''}${minVal.toFixed(1)}, ${
          maxVal >= 0 ? '+' : ''
        }${maxVal.toFixed(1)}${b === VALUE_HISTOGRAM_BINS - 1 ? ']' : ')'}`,
        count: cnt,
        fraction: cnt * invN,
        targetCount: tCnt,
        targetFraction: tCnt * invN,
        m0BaselineFraction: baselineFractions[b] || 0,
        avgPly: cnt > 0 ? binPlySums[b] / cnt : 0,
        zone,
        isSaturatedBin: b === 0 || b === VALUE_HISTOGRAM_BINS - 1,
      });
    }

    const saturation90Fraction = sat90Count * invN;
    const saturation95Fraction = sat95Count * invN;

    let stageCode: LiveValueDistributionSnapshot['learningStageDiagnosis']['stageCode'] =
      'untrained_narrow';
    let title = 'Udifferensiert startfordeling (Smal topp nær V(s) ≈ 0)';
    let description =
      'Verdifunksjonen har lav spredning og samler de fleste stillinger tett rundt 0.00. Botten skiller ennå i liten grad mellom vinnende og tapende posisjoner.';

    if (saturation95Fraction > 0.35) {
      stageCode = 'high_saturation';
      title = 'Høy Tanh-metning ved yttergrensene (±1.0)';
      description = `Over ${(saturation95Fraction * 100).toFixed(
        1
      )} % av de siste 1000 stillingene ligger i ekstrem-sonen |V(s)| ≥ 0.95 der tanh-gradienten (1 − V²) flater ut.`;
    } else if (stdDev >= 0.24 && winCount * invN >= 0.15 && lossCount * invN >= 0.1) {
      stageCode = 'balanced_spread';
      title = 'Tydelig Verdidifferensiering (Bred separasjon mellom vinn/remis/tap)';
      description = `Spredningen (σ = ${stdDev.toFixed(
        3
      )}) er vesentlig bredere enn M0-startmodellen (σ_M0 = ${c.m0BaselineStdDev.toFixed(
        3
      )}). Nettverket separerer aktivt fordelaktige (+), nøytrale (0) og tapsutsatte (−) stillinger.`;
    } else if (c.optimizerSteps > 0 && stdDev > c.m0BaselineStdDev * 1.25) {
      stageCode = 'differentiating';
      title = 'Aktiv TD(0) Verdipropagering (Utvidende fordeling)';
      description = `Belønningssignaler fra avgjorte partier (±1) brer seg bakover fra sluttspill til midtspill. Spredningen har økt fra σ = ${c.m0BaselineStdDev.toFixed(
        3
      )} (M0) til σ = ${stdDev.toFixed(3)}.`;
    }

    return {
      windowCapacity: VALUE_HISTORY_WINDOW,
      windowSize: count,
      filteredCount: n,
      selfPlayPositionsCount: c.selfPlayPositionsEvaluated,
      isPreTrainingBaseline: c.selfPlayPositionsEvaluated === 0,
      perspective,
      phaseFilter,
      bins,
      mean,
      median,
      stdDev,
      m0BaselineStdDev: c.m0BaselineStdDev,
      iqr,
      p10,
      p25,
      p75,
      p90,
      minObserved,
      maxObserved,
      lossZoneFraction: lossCount * invN,
      neutralZoneFraction: neutralCount * invN,
      winZoneFraction: winCount * invN,
      saturation90Fraction,
      saturation95Fraction,
      meanTargetDiff: sumTargetDiff * invN,
      phaseCounts: {
        opening: openingCount,
        middlegame: middlegameCount,
        endgame: endgameCount,
      },
      learningStageDiagnosis: {
        stageCode,
        title,
        description,
      },
    };
  }

  public getEstimatedMemoryUsageMB(): {
    replayBuffersMB: number;
    networksAndAdamMB: number;
    telemetryMB: number;
    totalMB: number;
  } {
    const replayBytes = this.candidate.replayBuffer.getMemoryUsageBytes();
    const networksBytes = (4 + this.references.length) * 60033 * 4;
    const telemetryBytes =
      this.blockLog.length * 1024 + this.lossHistory.length * 128 + VALUE_HISTORY_WINDOW * 16;

    const replayBuffersMB = replayBytes / (1024 * 1024);
    const networksAndAdamMB = networksBytes / (1024 * 1024);
    const telemetryMB = telemetryBytes / (1024 * 1024);

    return {
      replayBuffersMB,
      networksAndAdamMB,
      telemetryMB,
      totalMB: replayBuffersMB + networksAndAdamMB + telemetryMB,
    };
  }

  /**
   * Registrerer et ferdigspilt parti mot en valgt modell på 5×5-brettet uten å endre modellens vekter.
   */
  public recordHumanGamePlayedAgainst(botKey: string): void {
    this.humanGamesPlayedAgainst[botKey] = (this.humanGamesPlayedAgainst[botKey] || 0) + 1;
  }

  /**
   * Oppdaterer tidspunkt for siste vedvarende lagring (checkpoint + Firestore).
   */
  public markSavedAt(isoTimestamp: string): void {
    this.lastSavedAt = isoTimestamp;
    const activeRef = this.getActiveReference();
    if (activeRef && !activeRef.lastSavedAt) {
      activeRef.lastSavedAt = isoTimestamp;
    }
  }

  /**
   * Returnerer fullstendig liste over lagrede AI-versjoner og generasjoner (Lærende kandidat + M0, M1, M2 …)
   * med eksplisitt M-nummer, simuleringsstatistikk, tilpasset 5×5 Elo-beregning, 95 % konfidensintervall,
   * forklaring av beregningsgrunnlaget, treningsmengde, status og siste lagringstidspunkt.
   */
  public getSavedBotsAndGenerationsList(
    customConfig?: Partial<CustomSimulationEloConfig>
  ): SavedBotGenerationEntry[] {
    const cfg: CustomSimulationEloConfig = {
      ...DEFAULT_CUSTOM_SIMULATION_ELO_CONFIG,
      ...customConfig,
    };
    const m0Ref = this.references.find((r) => r.isStartModel || r.refId === `${this.refIdPrefix}0`);
    const resolvedM0Anchor =
      this.knownBotProfileElos[`${this.refIdPrefix}0`]?.elo ??
      (typeof m0Ref?.baseElo === 'number' && m0Ref.baseElo > 0 ? m0Ref.baseElo : null) ??
      (cfg.m0AnchorElo && cfg.m0AnchorElo !== 1000 ? cfg.m0AnchorElo : 100);
    const m0Anchor = Math.round(resolvedM0Anchor);
    const promoThreshold = this.params.promotionWinRateThreshold || 0.6;

    const activeRef = this.getActiveReference();
    const c = this.candidate;
    const blk = c.currentBlock;

    // 1. Beregn antall spilte og avgjorte partier i 5×5-formatet per referansegenerasjon (som motpart)
    const refStatsMap: Record<
      string,
      { totalGames: number; decidedGames: number; draws: number }
    > = {};

    for (const ref of this.references) {
      refStatsMap[ref.refId] = {
        totalGames: this.humanGamesPlayedAgainst[ref.refId] || 0,
        decidedGames: 0,
        draws: 0,
      };
    }

    for (const b of this.blockLog) {
      if (!refStatsMap[b.referenceId]) {
        refStatsMap[b.referenceId] = { totalGames: 0, decidedGames: 0, draws: 0 };
      }
      refStatsMap[b.referenceId].totalGames += b.totalBlockGames;
      refStatsMap[b.referenceId].decidedGames += b.decidedGames;
      refStatsMap[b.referenceId].draws += b.draws;
    }

    const ongoingTotal = blk.wins + blk.losses + blk.draws;
    const ongoingDecided = blk.wins + blk.losses;
    if (ongoingTotal > 0 && refStatsMap[blk.referenceId]) {
      refStatsMap[blk.referenceId].totalGames += ongoingTotal;
      refStatsMap[blk.referenceId].decidedGames += ongoingDecided;
      refStatsMap[blk.referenceId].draws += blk.draws;
    }

    // Hjelpefunksjon for å hente aggregerte seire/tap/remiser mot en gitt referanse M_{k-1}
    const aggregateGamesAgainstRef = (
      targetRefId: string,
      upToBlockNumber: number | null,
      fallbackWins: number,
      fallbackLosses: number,
      fallbackDraws: number
    ): { wins: number; losses: number; draws: number; modeLabel: string } => {
      const blocks = this.blockLog.filter(
        (b) =>
          b.referenceId === targetRefId &&
          b.isComplete &&
          (upToBlockNumber === null || b.blockNumber <= upToBlockNumber)
      );

      if (cfg.aggregationMode === 'qualifying_block' || blocks.length === 0) {
        return {
          wins: fallbackWins,
          losses: fallbackLosses,
          draws: fallbackDraws,
          modeLabel:
            upToBlockNumber !== null
              ? `kvalifiseringsblokk #${upToBlockNumber}`
              : 'siste/pågående måleblokk',
        };
      }

      if (cfg.aggregationMode === 'cumulative_vs_ref') {
        let sumW = 0;
        let sumL = 0;
        let sumD = 0;
        for (const b of blocks) {
          sumW += b.wins;
          sumL += b.losses;
          sumD += b.draws;
        }
        if (upToBlockNumber === null && blk.referenceId === targetRefId && ongoingTotal > 0) {
          sumW += blk.wins;
          sumL += blk.losses;
          sumD += blk.draws;
        }
        return {
          wins: sumW,
          losses: sumL,
          draws: sumD,
          modeLabel: `alle ${blocks.length} simuleringsblokker mot ${targetRefId}`,
        };
      }

      // 'weighted_all_blocks': Eksponentielt vektet snitt (λ = 0.65) over blokkene mot targetRefId
      const lambda = 0.65;
      let weightedW = 0;
      let weightedL = 0;
      let weightedD = 0;
      let weightSum = 0;
      let totalDec = 0;
      let totalDrw = 0;

      const allItems = blocks.map((b) => ({
        w: b.wins,
        l: b.losses,
        d: b.draws,
      }));
      if (upToBlockNumber === null && blk.referenceId === targetRefId && ongoingTotal > 0) {
        allItems.push({ w: blk.wins, l: blk.losses, d: blk.draws });
      }

      for (let idx = 0; idx < allItems.length; idx++) {
        const distFromLatest = allItems.length - 1 - idx;
        const wFactor = Math.pow(lambda, distFromLatest);
        weightedW += allItems[idx].w * wFactor;
        weightedL += allItems[idx].l * wFactor;
        weightedD += allItems[idx].d * wFactor;
        weightSum += wFactor;
        totalDec += allItems[idx].w + allItems[idx].l;
        totalDrw += allItems[idx].d;
      }

      const normScale =
        weightSum > 0
          ? totalDec / Math.max(1e-6, weightedW + weightedL)
          : 1;
      const effWins = Math.round(weightedW * normScale);
      const effLosses = Math.max(0, totalDec - effWins);
      const effDraws = totalDrw;

      return {
        wins: effWins,
        losses: effLosses,
        draws: effDraws,
        modeLabel: `EWMA-vektet snitt (${allItems.length} blokker mot ${targetRefId})`,
      };
    };

    // 2. Beregn tilpasset 5×5 Elo-stige for M0, M1, M2 ...
    // VIKTIG: Hvis en bot har en fastsatt/kalibrert rating (baseElo fra bot-profilen eller innlastet modell),
    // skal vi ALLTID hente og bruke denne verdien som utgangspunkt for videre trening, og ALDRI anta 1000!
    const totalDecidedInRun = c.decidedGamesPlayed;
    const refEloMap: Record<
      string,
      {
        elo: number | null;
        estimatedSimElo: number;
        deltaFromParent: number | null;
        deltaFromM0: number;
        ciLower: number | null;
        ciUpper: number | null;
        plusMinus95: number | null;
        wins: number;
        losses: number;
        draws: number;
        decided: number;
        winRate: number | null;
        effectiveScore: number | null;
        opponentMNumber: string | null;
        label: string;
        summary: string;
        explanation: string;
      }
    > = {};

    for (let i = 0; i < this.references.length; i++) {
      const ref = this.references[i];
      const stats = refStatsMap[ref.refId] || { totalGames: 0, decidedGames: 0, draws: 0 };

      const embeddedElo = extractEmbeddedEloFromModelVersion(ref.candidateModelVersion);
      const wasPromotedInBlockLog = this.blockLog.some(
        (b) => b.promotedAfterBlock && b.newReferenceId === ref.refId
      );
      const knownProfile = this.knownBotProfileElos[ref.refId];
      const matchesKnownProfile =
        knownProfile &&
        (!wasPromotedInBlockLog ||
          ref.isLoadedAnchorBot ||
          (knownProfile.checksum !== undefined && knownProfile.checksum === ref.weightsChecksum));

      const establishedBotElo: number | null =
        typeof ref.baseElo === 'number' && ref.baseElo > 0
          ? Math.round(ref.baseElo)
          : embeddedElo !== null
          ? embeddedElo
          : matchesKnownProfile
          ? knownProfile.elo
          : null;

      if (ref.isStartModel) {
        const startAnchor = establishedBotElo ?? m0Anchor;
        const hasNoDecidedYet =
          totalDecidedInRun === 0 && stats.decidedGames === 0 && !cfg.alwaysAnchorM0;

        if (hasNoDecidedYet) {
          refEloMap[ref.refId] = {
            elo: null,
            estimatedSimElo: startAnchor,
            deltaFromParent: 0,
            deltaFromM0: 0,
            ciLower: startAnchor,
            ciUpper: startAnchor,
            plusMinus95: 0,
            wins: 0,
            losses: 0,
            draws: stats.draws,
            decided: 0,
            winRate: null,
            effectiveScore: 0.5,
            opponentMNumber: null,
            label: 'Ikke beregnet',
            summary: `Mangler avgjorte 5×5-partier (anker ${startAnchor} aktiveres ved måling)`,
            explanation: `Ikke beregnet: Ingen avgjorte partier er spilt i 5×5-formatet ennå. Når målepartier spilles mot M0, fungerer M0 som fast intern 5×5-referanse med anker R(M0) = ${startAnchor}.`,
          };
        } else {
          refEloMap[ref.refId] = {
            elo: startAnchor,
            estimatedSimElo: startAnchor,
            deltaFromParent: 0,
            deltaFromM0: 0,
            ciLower: startAnchor,
            ciUpper: startAnchor,
            plusMinus95: 0,
            wins: 0,
            losses: 0,
            draws: stats.draws,
            decided: stats.decidedGames,
            winRate: null,
            effectiveScore: 0.5,
            opponentMNumber: null,
            label: `${startAnchor} (Intern 5×5)`,
            summary: `Fast 5×5-anker R(M0) = ${startAnchor} (${stats.decidedGames} avgjorte motpartspartier)`,
            explanation: `Intern 5×5-rating: M0 er den frosne startmodellen ved steg 0 og definerer nullpunktet R(M0) = ${startAnchor} på den interne 5×5-skalaen (${stats.totalGames} spilte / ${stats.decidedGames} avgjorte partier mot M0). Kan ikke sammenlignes med 8×8-sjakk.`,
          };
        }
      } else if (
        establishedBotElo !== null &&
        (ref.isLoadedAnchorBot || embeddedElo !== null || !wasPromotedInBlockLog)
      ) {
        // Botten har en fastsatt/kalibrert rating fra sin profil (f.eks. M18 med 397 Elo).
        // Vi henter og bruker denne verdien direkte som utgangspunkt for videre trening!
        const parentId = ref.defeatedRefId || (i > 0 ? this.references[i - 1].refId : null);
        const parentElo: number =
          parentId
            ? refEloMap[parentId]?.estimatedSimElo ??
              this.knownBotProfileElos[parentId]?.elo ??
              establishedBotElo
            : establishedBotElo;
        const deltaFromParent = parentId ? establishedBotElo - parentElo : 0;

        refEloMap[ref.refId] = {
          elo: establishedBotElo,
          estimatedSimElo: establishedBotElo,
          deltaFromParent,
          deltaFromM0: establishedBotElo - m0Anchor,
          ciLower: establishedBotElo,
          ciUpper: establishedBotElo,
          plusMinus95: 0,
          wins: ref.wins,
          losses: ref.losses,
          draws: ref.draws,
          decided: ref.wins + ref.losses,
          winRate: ref.decidedGames > 0 ? ref.wins / ref.decidedGames : null,
          effectiveScore: ref.decidedGames > 0 ? ref.wins / ref.decidedGames : 0.5,
          opponentMNumber: ref.defeatedRefId,
          label: `${establishedBotElo} (Profilrating)`,
          summary: `Fastsatt rating fra bot-profil: R(${ref.refId}) = ${establishedBotElo} Elo (utgangspunkt for videre trening)`,
          explanation: `Intern 5×5-rating: Hentet direkte fra bottens fastsatte profilrating R(${ref.refId}) = ${establishedBotElo} Elo som utgangspunkt for videre trening (${stats.totalGames} spilte / ${stats.decidedGames} avgjorte partier som frossen motstander).`,
        };
      } else {
        const parentId = ref.defeatedRefId || `${this.refIdPrefix}${Math.max(0, i - 1)}`;
        const parentEntry = refEloMap[parentId];
        const parentElo =
          parentEntry?.estimatedSimElo ??
          this.knownBotProfileElos[parentId]?.elo ??
          establishedBotElo ??
          m0Anchor;

        const agg = aggregateGamesAgainstRef(
          parentId,
          ref.promotedAtBlockNumber,
          ref.wins,
          ref.losses,
          ref.draws
        );

        const refCalcConfig: CustomSimulationEloConfig = {
          ...cfg,
          bayesianPriorGames: cfg.bayesianPriorGames,
        };

        const calc = calculateCustomSimulationElo(
          parentElo,
          agg.wins,
          agg.losses,
          agg.draws,
          refCalcConfig,
          promoThreshold
        );

        const computedElo = calc.estimatedElo ?? parentElo;
        const deltaElo = calc.deltaElo ?? 0;
        const deltaFromM0 = computedElo - m0Anchor;

        refEloMap[ref.refId] = {
          elo: computedElo,
          estimatedSimElo: computedElo,
          deltaFromParent: deltaElo,
          deltaFromM0,
          ciLower: calc.eloCiLower,
          ciUpper: calc.eloCiUpper,
          plusMinus95: calc.eloPlusMinus95,
          wins: agg.wins,
          losses: agg.losses,
          draws: agg.draws,
          decided: agg.wins + agg.losses,
          winRate: calc.rawWinRateDecided,
          effectiveScore: calc.effectiveProbability,
          opponentMNumber: parentId,
          label: `${computedElo} (Intern 5×5)`,
          summary: `R(${parentId})=${parentElo} ${deltaElo >= 0 ? `+${deltaElo}` : deltaElo} (${agg.wins}S/${agg.losses}T i ${agg.modeLabel})`,
          explanation: `Intern 5×5-rating: Beregnet med utgangspunkt i ${parentId} (R=${parentElo}) fra ${agg.modeLabel}, der ${ref.refId} vant ${agg.wins} av ${
            agg.wins + agg.losses
          } avgjorte partier (${((calc.rawWinRateDecided ?? 0) * 100).toFixed(1)} %, +${
            agg.draws
          } remiser). ${calc.formulaText}. Kun intern for 5×5-formatet.`,
        };
      }
    }

    // 3. Beregn tilpasset 5×5 Elo for den aktive lærende kandidaten (M{N}-Kandidat)
    const nextMIndex = this.getNextGenerationNumber();
    const candidateMNumber = `${this.refIdPrefix}${nextMIndex}${this.refIdSuffix}-Kandidat`;
    const baseRefElo =
      refEloMap[activeRef.refId]?.estimatedSimElo ??
      activeRef.baseElo ??
      this.knownBotProfileElos[activeRef.refId]?.elo ??
      this.candidateBaseElo ??
      m0Anchor;

    const activeRefBlocks = this.blockLog.filter(
      (b) => b.referenceId === activeRef.refId && b.isComplete
    );
    const latestActiveRefBlock =
      activeRefBlocks.length > 0 ? activeRefBlocks[activeRefBlocks.length - 1] : null;

    let candWins = 0;
    let candLosses = 0;
    let candDraws = 0;
    let candSourceDesc = '';

    if (cfg.aggregationMode !== 'qualifying_block' && (activeRefBlocks.length > 0 || ongoingTotal > 0)) {
      const agg = aggregateGamesAgainstRef(
        activeRef.refId,
        null,
        blk.wins,
        blk.losses,
        blk.draws
      );
      candWins = agg.wins;
      candLosses = agg.losses;
      candDraws = agg.draws;
      candSourceDesc = agg.modeLabel;
    } else if (blk.referenceId === activeRef.refId && ongoingDecided >= 1) {
      candWins = blk.wins;
      candLosses = blk.losses;
      candDraws = blk.draws;
      candSourceDesc = `pågående måleblokk #${this.blockCounter + 1}`;
    } else if (latestActiveRefBlock && latestActiveRefBlock.decidedGames >= 1) {
      candWins = latestActiveRefBlock.wins;
      candLosses = latestActiveRefBlock.losses;
      candDraws = latestActiveRefBlock.draws;
      candSourceDesc = `siste fullførte måleblokk #${latestActiveRefBlock.blockNumber}`;
    }

    const candCalc = calculateCustomSimulationElo(
      baseRefElo,
      candWins,
      candLosses,
      candDraws,
      cfg,
      promoThreshold
    );

    let candidateElo: number | null = null;
    let candidateEstimatedSimElo = baseRefElo;
    let candidateDeltaFromOpponent: number | null = null;
    let candidateEloLabel = 'Ikke beregnet';
    let candidateEloSummary = `Utgangspunkt R(${activeRef.refId})=${baseRefElo} (0 nye avgjorte partier mot ${activeRef.refId} ennå)`;
    let candidateEloExplanation =
      `Ikke beregnet: Kandidaten har ikke spilt avgjorte målepartier mot ${activeRef.refId} (R=${baseRefElo}) ennå. Starter videre trening fra R=${baseRefElo}.`;

    if (candCalc.estimatedElo !== null && candCalc.deltaElo !== null) {
      candidateElo = candCalc.estimatedElo;
      candidateEstimatedSimElo = candCalc.estimatedElo;
      candidateDeltaFromOpponent = candCalc.deltaElo;
      candidateEloLabel = `${candidateElo} (Intern 5×5)`;
      candidateEloSummary = `R(${activeRef.refId})=${baseRefElo} ${
        candCalc.deltaElo >= 0 ? `+${candCalc.deltaElo}` : candCalc.deltaElo
      } (${candWins}S/${candLosses}T i ${candSourceDesc})`;
      candidateEloExplanation = `Intern 5×5-rating: Beregnet relativt til aktiv frossen referanse ${
        activeRef.refId
      } (utgangspunkt R=${baseRefElo}) fra ${candSourceDesc} (${candWins} seire, ${candLosses} tap, ${candDraws} remiser; ${
        candWins + candLosses
      } avgjorte partier). ${candCalc.formulaText}. Kun intern for 5×5-formatet.`;
    } else if (!activeRef.isStartModel && refEloMap[activeRef.refId]?.elo !== null) {
      candidateElo = baseRefElo;
      candidateEstimatedSimElo = baseRefElo;
      candidateDeltaFromOpponent = 0;
      candidateEloLabel = `${candidateElo} (Utgangspunkt ${activeRef.refId})`;
      candidateEloSummary = `Utgangspunkt fra ${activeRef.refId}: ${baseRefElo} Elo (0 nye avgjorte mot ${activeRef.refId} ennå)`;
      candidateEloExplanation = `Intern 5×5-rating: Kandidaten har ${baseRefElo} Elo som utgangspunkt for videre trening mot ${activeRef.refId} (R=${baseRefElo}) og har 0 avgjorte partier i den pågående blokken foreløpig.`;
    } else if (cfg.alwaysAnchorM0) {
      candidateElo = baseRefElo;
      candidateEstimatedSimElo = baseRefElo;
      candidateDeltaFromOpponent = 0;
      candidateEloLabel = `${baseRefElo} (Startnivå ${activeRef.refId})`;
      candidateEloSummary = `Startnivå R(${activeRef.refId})=${baseRefElo} (0 avgjorte partier spilt ennå)`;
    }

    const candidateHumanGames = this.humanGamesPlayedAgainst['kandidat'] || 0;
    const candidateTotalInFormat = c.gamesPlayed + candidateHumanGames;
    const candidateDraws = Math.max(0, c.gamesPlayed - c.decidedGamesPlayed);

    const list: SavedBotGenerationEntry[] = [];

    // Oppføring 1: Den lærende kandidaten (M{N}-Kandidat)
    list.push({
      botKey: 'kandidat',
      runId: this.runId,
      mNumber: candidateMNumber,
      mIndex: nextMIndex,
      opponentMNumber: activeRef.refId,
      name: `Aktiv Lærende Kandidat (${candidateMNumber} mot ${activeRef.refId})`,
      generationId: 'Kandidat',
      modelVersionId: c.getModelVersionLabel(),
      boardFormat: '5×5',
      gamesPlayedInFormat: candidateTotalInFormat,
      decidedGamesInFormat: c.decidedGamesPlayed,
      drawsInFormat: candidateDraws,
      simWinsAgainstOpponent: candWins,
      simLossesAgainstOpponent: candLosses,
      simDrawsAgainstOpponent: candDraws,
      simDecidedAgainstOpponent: candWins + candLosses,
      simWinRateAgainstOpponent: candCalc.rawWinRateDecided,
      effectiveSimScore: candCalc.effectiveProbability,
      cumulativeTrainingGames: this.totalTrainingGames,
      cumulativeDecidedGames: c.decidedGamesPlayed,
      cumulativeTrainingMoves: c.trainingMoves,
      cumulativeOptimizerSteps: c.optimizerSteps,
      cumulativeTrainingMs: this.elapsedTrainingMs,
      eloRating: candidateElo,
      estimatedSimElo: candidateEstimatedSimElo,
      eloDeltaFromOpponent: candidateDeltaFromOpponent,
      eloDeltaFromM0: candidateEstimatedSimElo - m0Anchor,
      eloCiLower: candCalc.eloCiLower,
      eloCiUpper: candCalc.eloCiUpper,
      eloPlusMinus95: candCalc.eloPlusMinus95,
      eloLabel: candidateEloLabel,
      eloBasisSummary: candidateEloSummary,
      eloExplanation: candidateEloExplanation,
      status: 'Lærende kandidat',
      lastSavedAt: this.lastSavedAt || this.runEndedAt || this.runStartedAt,
      checkpointKey: 'checkpoint_current',
      weightsChecksum: c.onlineNet.getWeightsChecksum(),
    });

    // Oppføringer 2..N: Alle frosne generasjoner i kronologisk rekkefølge (M0, M1, M2 ...)
    for (let i = 0; i < this.references.length; i++) {
      const ref = this.references[i];
      const isCurrentActiveRef = i === this.activeReferenceIndex;
      const status: SavedBotStatusLabel = isCurrentActiveRef
        ? 'Aktiv frossen referanse'
        : 'Arkivert';
      const refStats = refStatsMap[ref.refId] || {
        totalGames: 0,
        decidedGames: 0,
        draws: 0,
      };
      const eloInfo = refEloMap[ref.refId];

      list.push({
        botKey: ref.refId,
        runId: this.runId,
        mNumber: ref.refId,
        mIndex: i,
        opponentMNumber: eloInfo ? eloInfo.opponentMNumber : ref.defeatedRefId,
        name: ref.isStartModel
          ? `Referanse ${ref.refId} (Frossen Startmodell)`
          : `Referanse ${ref.refId} (Slo ${ref.defeatedRefId} med ${(ref.winRate * 100).toFixed(1)} %)`,
        generationId: ref.refId,
        modelVersionId: `${ref.refId} (${ref.candidateModelVersion})`,
        boardFormat: '5×5',
        gamesPlayedInFormat: refStats.totalGames,
        decidedGamesInFormat: refStats.decidedGames,
        drawsInFormat: refStats.draws,
        simWinsAgainstOpponent: eloInfo ? eloInfo.wins : ref.wins,
        simLossesAgainstOpponent: eloInfo ? eloInfo.losses : ref.losses,
        simDrawsAgainstOpponent: eloInfo ? eloInfo.draws : ref.draws,
        simDecidedAgainstOpponent: eloInfo ? eloInfo.decided : ref.decidedGames,
        simWinRateAgainstOpponent: eloInfo ? eloInfo.winRate : ref.isStartModel ? null : ref.winRate,
        effectiveSimScore: eloInfo ? eloInfo.effectiveScore : null,
        cumulativeTrainingGames: ref.promotedAtTrainingGames,
        cumulativeDecidedGames: ref.promotedAtDecidedGames,
        cumulativeTrainingMoves: ref.promotedAtTrainingMoves,
        cumulativeOptimizerSteps: ref.promotedAtOptimizerSteps,
        cumulativeTrainingMs: ref.elapsedTrainingMs,
        eloRating: eloInfo ? eloInfo.elo : null,
        estimatedSimElo: eloInfo ? eloInfo.estimatedSimElo : m0Anchor,
        eloDeltaFromOpponent: eloInfo ? eloInfo.deltaFromParent : null,
        eloDeltaFromM0: eloInfo ? eloInfo.deltaFromM0 : 0,
        eloCiLower: eloInfo ? eloInfo.ciLower : null,
        eloCiUpper: eloInfo ? eloInfo.ciUpper : null,
        eloPlusMinus95: eloInfo ? eloInfo.plusMinus95 : null,
        eloLabel: eloInfo ? eloInfo.label : 'Ikke beregnet',
        eloBasisSummary: eloInfo ? eloInfo.summary : 'Ikke beregnet',
        eloExplanation: eloInfo
          ? eloInfo.explanation
          : 'Ikke beregnet: Mangler avgjorte målepartier i 5×5-formatet.',
        status,
        lastSavedAt: ref.lastSavedAt || this.lastSavedAt || ref.timestamp,
        checkpointKey: `checkpoint_model_${ref.refId}`,
        weightsChecksum: ref.weightsChecksum,
      });
    }

    return list;
  }

  /**
   * Beregner oversiktstabell for M0, M1, M2 … (og pågående kandidat) med:
   * - Dato passert / oppnådd
   * - Totalt antall spilte partier per generasjon
   * - Gjennomsnittlig seiersandel i generasjonen
   * - Oppnådd rating (Intern 5×5 Elo)
   */
  public computeGenerationSummaryTable(
    customConfig?: Partial<CustomSimulationEloConfig>
  ): GenerationSummaryTableRow[] {
    const savedList = this.getSavedBotsAndGenerationsList(customConfig);
    const entryByKey: Record<string, SavedBotGenerationEntry> = {};
    for (const item of savedList) {
      entryByKey[item.botKey] = item;
    }

    const blk = this.candidate.currentBlock;
    const ongoingDecided = blk.wins + blk.losses;
    const ongoingTotal = ongoingDecided + blk.draws;

    const rows: GenerationSummaryTableRow[] = [];

    // 1. Frosne generasjoner M0, M1, M2 ...
    for (let i = 0; i < this.references.length; i++) {
      const ref = this.references[i];
      const nextRef = i + 1 < this.references.length ? this.references[i + 1] : null;
      const isCurrentActiveRef = i === this.activeReferenceIndex;
      const savedEntry = entryByKey[ref.refId];

      // Blokker der denne generasjonen (ref.refId) var den frosne motparten
      const blocksAgainstThisRef = this.blockLog.filter(
        (b) => b.referenceId === ref.refId && b.isComplete
      );
      let gamesAgainstThisRef = this.humanGamesPlayedAgainst[ref.refId] || 0;
      let decidedAgainstThisRef = 0;
      let drawsAgainstThisRef = 0;
      let candWinsAgainstThisRef = 0;
      let candLossesAgainstThisRef = 0;

      for (const b of blocksAgainstThisRef) {
        gamesAgainstThisRef += b.totalBlockGames;
        decidedAgainstThisRef += b.decidedGames;
        drawsAgainstThisRef += b.draws;
        candWinsAgainstThisRef += b.wins;
        candLossesAgainstThisRef += b.losses;
      }

      if (blk.referenceId === ref.refId && ongoingTotal > 0) {
        gamesAgainstThisRef += ongoingTotal;
        decidedAgainstThisRef += ongoingDecided;
        drawsAgainstThisRef += blk.draws;
        candWinsAgainstThisRef += blk.wins;
        candLossesAgainstThisRef += blk.losses;
      }

      if (ref.isStartModel) {
        // For M0: M0 er startmodellen ved steg 0.
        // Partier spilt i M0-etappen er partiene der kandidaten trente mot M0 (pluss ev. menneskepartier).
        // Fra M0 sitt perspektiv som motpart vant M0 candLossesAgainstThisRef og tapte candWinsAgainstThisRef,
        // mens kandidaten mot M0 hadde seiersandel candWinsAgainstThisRef / decidedAgainstThisRef.
        const m0AvgWinRateForCandidate =
          decidedAgainstThisRef > 0
            ? candWinsAgainstThisRef / decidedAgainstThisRef
            : null;
        const m0MeanBlockWinRate =
          blocksAgainstThisRef.length > 0
            ? blocksAgainstThisRef.reduce((acc, b) => acc + b.winRate, 0) /
              blocksAgainstThisRef.length
            : m0AvgWinRateForCandidate;

        rows.push({
          generationId: ref.refId,
          mIndex: i,
          botKey: ref.refId,
          modelVersionId: ref.candidateModelVersion,
          opponentId: null,
          nextGenerationId: nextRef ? nextRef.refId : null,
          createdAtIso: ref.timestamp,
          datePassedIso: nextRef ? nextRef.timestamp : ref.timestamp,
          passedNextAtIso: nextRef ? nextRef.timestamp : null,
          blocksInGeneration:
            blocksAgainstThisRef.length +
            (blk.referenceId === ref.refId && ongoingTotal > 0 ? 1 : 0),
          totalGamesInGeneration: gamesAgainstThisRef,
          decidedGamesInGeneration: decidedAgainstThisRef,
          winsInGeneration: candWinsAgainstThisRef,
          lossesInGeneration: candLossesAgainstThisRef,
          drawsInGeneration: drawsAgainstThisRef,
          gamesAsFrozenOpponent: gamesAgainstThisRef,
          cumulativeTotalGames: gamesAgainstThisRef,
          averageWinRate: m0AvgWinRateForCandidate,
          meanBlockWinRate: m0MeanBlockWinRate,
          qualifyingWinRate: nextRef ? nextRef.winRate : null,
          achievedRating: savedEntry ? savedEntry.estimatedSimElo : ref.baseElo ?? 100,
          eloRatingOrNull: savedEntry ? savedEntry.eloRating : null,
          ratingDeltaFromPrev: 0,
          ratingDeltaFromM0: 0,
          ratingCiLower: savedEntry ? savedEntry.eloCiLower : ref.baseElo ?? 100,
          ratingCiUpper: savedEntry ? savedEntry.eloCiUpper : ref.baseElo ?? 100,
          ratingPlusMinus95: 0,
          status: isCurrentActiveRef ? 'Aktiv frossen referanse' : 'Passert (Arkivert)',
        });
      } else {
        // For M1, M2, ...:
        // Denne generasjonen ble oppnådd ved å slå parentRefId (f.eks. M0 for M1).
        const parentRefId = ref.defeatedRefId || `${this.refIdPrefix}${i - 1}`;
        const blocksToAchieveThisGen = this.blockLog.filter(
          (b) =>
            b.referenceId === parentRefId &&
            b.isComplete &&
            b.blockNumber <= ref.promotedAtBlockNumber
        );

        let sumW = 0;
        let sumL = 0;
        let sumD = 0;
        let sumTot = 0;
        let sumBlockWR = 0;

        if (blocksToAchieveThisGen.length > 0) {
          for (const b of blocksToAchieveThisGen) {
            sumW += b.wins;
            sumL += b.losses;
            sumD += b.draws;
            sumTot += b.totalBlockGames;
            sumBlockWR += b.winRate;
          }
        } else {
          sumW = ref.wins;
          sumL = ref.losses;
          sumD = ref.draws;
          sumTot = ref.totalBlockGames;
          sumBlockWR = ref.winRate;
        }

        const sumDec = sumW + sumL;
        const avgWR = sumDec > 0 ? sumW / sumDec : ref.winRate;
        const meanBlkWR =
          blocksToAchieveThisGen.length > 0
            ? sumBlockWR / blocksToAchieveThisGen.length
            : ref.winRate;

        rows.push({
          generationId: ref.refId,
          mIndex: ref.generationNumber || i,
          botKey: ref.refId,
          modelVersionId: ref.candidateModelVersion,
          opponentId: parentRefId,
          nextGenerationId: nextRef ? nextRef.refId : null,
          createdAtIso: ref.timestamp,
          datePassedIso: ref.timestamp,
          passedNextAtIso: nextRef ? nextRef.timestamp : null,
          blocksInGeneration: Math.max(1, blocksToAchieveThisGen.length),
          totalGamesInGeneration: sumTot,
          decidedGamesInGeneration: sumDec,
          winsInGeneration: sumW,
          lossesInGeneration: sumL,
          drawsInGeneration: sumD,
          gamesAsFrozenOpponent: gamesAgainstThisRef,
          cumulativeTotalGames: ref.promotedAtTrainingGames,
          averageWinRate: avgWR,
          meanBlockWinRate: meanBlkWR,
          qualifyingWinRate: ref.winRate,
          achievedRating: savedEntry ? savedEntry.estimatedSimElo : ref.baseElo ?? 100,
          eloRatingOrNull: savedEntry ? savedEntry.eloRating : null,
          ratingDeltaFromPrev: savedEntry ? savedEntry.eloDeltaFromOpponent : null,
          ratingDeltaFromM0: savedEntry ? savedEntry.eloDeltaFromM0 : 0,
          ratingCiLower: savedEntry ? savedEntry.eloCiLower : null,
          ratingCiUpper: savedEntry ? savedEntry.eloCiUpper : null,
          ratingPlusMinus95: savedEntry ? savedEntry.eloPlusMinus95 : null,
          status: isCurrentActiveRef ? 'Aktiv frossen referanse' : 'Passert (Arkivert)',
        });
      }
    }

    // 2. Pågående kandidattrinn M{N}-Kandidat (som trener mot den nåværende aktive referansen M_{N-1})
    const activeRef = this.getActiveReference();
    const candEntry = entryByKey['kandidat'];
    const nextGenIdx = this.getNextGenerationNumber();
    const activeStageBlocks = this.blockLog.filter(
      (b) => b.referenceId === activeRef.refId && b.isComplete
    );

    let stageW = 0;
    let stageL = 0;
    let stageD = 0;
    let stageTot = 0;
    let stageBlockWRSum = 0;
    let stageBlockCount = activeStageBlocks.length;

    for (const b of activeStageBlocks) {
      stageW += b.wins;
      stageL += b.losses;
      stageD += b.draws;
      stageTot += b.totalBlockGames;
      stageBlockWRSum += b.winRate;
    }

    if (blk.referenceId === activeRef.refId && ongoingTotal > 0) {
      stageW += blk.wins;
      stageL += blk.losses;
      stageD += blk.draws;
      stageTot += ongoingTotal;
      if (ongoingDecided > 0) {
        stageBlockWRSum += blk.wins / ongoingDecided;
        stageBlockCount += 1;
      }
    }

    const stageDec = stageW + stageL;
    const stageAvgWR = stageDec > 0 ? stageW / stageDec : null;
    const stageMeanBlkWR = stageBlockCount > 0 ? stageBlockWRSum / stageBlockCount : null;

    rows.push({
      generationId: `${this.refIdPrefix}${nextGenIdx}${this.refIdSuffix} (Kandidat)`,
      mIndex: nextGenIdx,
      botKey: 'kandidat',
      modelVersionId: this.candidate.getModelVersionLabel(),
      opponentId: activeRef.refId,
      nextGenerationId: null,
      createdAtIso: this.runStartedAt,
      datePassedIso: null,
      passedNextAtIso: null,
      blocksInGeneration: stageBlockCount,
      totalGamesInGeneration: stageTot,
      decidedGamesInGeneration: stageDec,
      winsInGeneration: stageW,
      lossesInGeneration: stageL,
      drawsInGeneration: stageD,
      gamesAsFrozenOpponent: this.humanGamesPlayedAgainst['kandidat'] || 0,
      cumulativeTotalGames: this.totalTrainingGames,
      averageWinRate: stageAvgWR,
      meanBlockWinRate: stageMeanBlkWR,
      qualifyingWinRate:
        ongoingDecided > 0
          ? blk.wins / ongoingDecided
          : activeStageBlocks.length > 0
          ? activeStageBlocks[activeStageBlocks.length - 1].winRate
          : null,
      achievedRating:
        candEntry
          ? candEntry.estimatedSimElo
          : activeRef.baseElo ?? this.candidateBaseElo ?? 100,
      eloRatingOrNull: candEntry ? candEntry.eloRating : null,
      ratingDeltaFromPrev: candEntry ? candEntry.eloDeltaFromOpponent : null,
      ratingDeltaFromM0: candEntry ? candEntry.eloDeltaFromM0 : 0,
      ratingCiLower: candEntry ? candEntry.eloCiLower : null,
      ratingCiUpper: candEntry ? candEntry.eloCiUpper : null,
      ratingPlusMinus95: candEntry ? candEntry.eloPlusMinus95 : null,
      status: 'Under trening (Kandidat)',
    });

    return rows;
  }

  /**
   * Setter en valgt bot (f.eks. botten med høyest turneringsrating) som den aktive lærende kandidaten.
   * Kandidaten overtar bottens eksakte nevrale nettverksvekter og dens fastsatte rating som utgangspunkt.
   */
  public setCandidateFromBotModel(bot: {
    mTag: string;
    name: string;
    generationIndex: number;
    optimizerSteps: number;
    trainingGames: number;
    decidedGames: number;
    initialLabElo: number;
    weights: SerializedMlpWeights;
    weightsChecksum: number;
  }): void {
    this.candidateBaseElo = Math.round(bot.initialLabElo);
    this.knownBotProfileElos[bot.mTag] = {
      elo: Math.round(bot.initialLabElo),
      checksum: bot.weightsChecksum,
    };
    this.candidate.onlineNet.restoreWeights(bot.weights);
    this.candidate.targetNet.restoreWeights(bot.weights);
    this.candidate.weightNormL2 = this.candidate.onlineNet.getWeightNormL2();
    this.candidate.optimizerSteps = bot.optimizerSteps;
    this.candidate.gamesPlayed = bot.trainingGames;
    this.candidate.decidedGamesPlayed = bot.decidedGames;
    const activeRef = this.getActiveReference();
    this.candidate.resetBlockForReference(
      activeRef.refId,
      this.elapsedTrainingMs,
      this.totalTrainingGames
    );
    this.refreshValueDistributionSample();
  }

  /**
   * Setter en valgt bot (f.eks. botten med høyest turneringsrating) som den aktive frosne referansen
   * som kandidaten skal trenes mot, og lagrer bottens fastsatte rating (baseElo) som utgangspunkt for videre trening.
   */
  public setFrozenReferenceFromBotModel(bot: {
    mTag: string;
    name: string;
    generationIndex: number;
    optimizerSteps: number;
    trainingGames: number;
    decidedGames: number;
    initialLabElo: number;
    weights: SerializedMlpWeights;
    weightsChecksum: number;
    defeatedRefId?: string | null;
    qualifyingWinRate?: number | null;
  }): FrozenGenerationModel {
    const botElo = Math.round(bot.initialLabElo);
    this.knownBotProfileElos[bot.mTag] = {
      elo: botElo,
      checksum: bot.weightsChecksum,
    };

    const existingIdx = this.references.findIndex((r) => r.refId === bot.mTag);
    let targetRef: FrozenGenerationModel;

    if (existingIdx !== -1) {
      this.references[existingIdx] = {
        ...this.references[existingIdx],
        weights: bot.weights,
        weightsChecksum: bot.weightsChecksum,
        candidateModelVersion: `${bot.mTag}_elo${botElo}_step${bot.optimizerSteps}`,
        baseElo: botElo,
        isLoadedAnchorBot: true,
      };
      this.activeReferenceIndex = existingIdx;
      targetRef = this.references[existingIdx];
    } else {
      const newRef: FrozenGenerationModel = {
        refId: bot.mTag,
        generationNumber: Math.max(0, Math.round(bot.generationIndex)),
        isStartModel: bot.mTag === `${this.refIdPrefix}0`,
        candidateModelVersion: `${bot.mTag}_elo${botElo}_step${bot.optimizerSteps}`,
        defeatedRefId: bot.defeatedRefId ?? null,
        promotedAtTrainingGames: bot.trainingGames,
        promotedAtDecidedGames: bot.decidedGames,
        promotedAtTrainingMoves: bot.optimizerSteps * 4,
        promotedAtOptimizerSteps: bot.optimizerSteps,
        promotedAtBlockNumber: this.blockCounter,
        elapsedTrainingMs: this.elapsedTrainingMs,
        timestamp: new Date().toISOString(),
        decidedGames: Math.max(100, bot.decidedGames),
        wins: Math.round((bot.qualifyingWinRate ?? 0.62) * 100),
        losses: 100 - Math.round((bot.qualifyingWinRate ?? 0.62) * 100),
        draws: 12,
        totalBlockGames: 112,
        winRate: bot.qualifyingWinRate ?? 0.62,
        ciLower: Math.max(0, (bot.qualifyingWinRate ?? 0.62) - 0.08),
        ciUpper: Math.min(1, (bot.qualifyingWinRate ?? 0.62) + 0.08),
        weights: bot.weights,
        weightsChecksum: bot.weightsChecksum,
        qualifyingBlockId: `B_${bot.mTag}`,
        qualifyingGames: [],
        lastSavedAt: new Date().toISOString(),
        baseElo: botElo,
        isLoadedAnchorBot: true,
      };
      this.references.push(newRef);
      this.activeReferenceIndex = this.references.length - 1;
      targetRef = newRef;
    }

    const net = createNetForFeatureSet(this.featureSet, this.rng);
    net.restoreWeights(targetRef.weights);
    this.cachedActiveRefNet = net;
    this.cachedActiveRefId = targetRef.refId;

    this.candidate.resetBlockForReference(
      targetRef.refId,
      this.elapsedTrainingMs,
      this.totalTrainingGames
    );

    return targetRef;
  }

  /**
   * Setter både lærende kandidat og frossen referanse i ett kall (f.eks. når brukeren velger
   * botten med høyest turneringsrating til videre trening i 5×5 Treningslab).
   */
  public configureCandidateAndFrozenOpponentFromBots(
    candidateBot: {
      mTag: string;
      name: string;
      generationIndex: number;
      optimizerSteps: number;
      trainingGames: number;
      decidedGames: number;
      initialLabElo: number;
      weights: SerializedMlpWeights;
      weightsChecksum: number;
    },
    opponentBot: {
      mTag: string;
      name: string;
      generationIndex: number;
      optimizerSteps: number;
      trainingGames: number;
      decidedGames: number;
      initialLabElo: number;
      weights: SerializedMlpWeights;
      weightsChecksum: number;
      defeatedRefId?: string | null;
      qualifyingWinRate?: number | null;
    }
  ): void {
    this.setFrozenReferenceFromBotModel(opponentBot);
    this.setCandidateFromBotModel(candidateBot);
  }
}
