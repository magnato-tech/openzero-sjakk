import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Activity,
  Cpu,
  ShieldCheck,
  Database,
  FileSpreadsheet,
  Sparkles,
  Trophy,
  Eye,
  Swords,
  Clock,
  FileText,
  Table2,
  Info,
  ArrowRight,
  Lock,
  Calculator,
} from 'lucide-react';
import {
  FiveByFiveTrainingLab,
  DEFAULT_HYPERPARAMETERS,
  DEFAULT_STOP_CONDITIONS,
  TrainingHyperparameters,
  RunStopConditions,
  BlockMeasurementRow,
  SerializedLabCheckpoint,
  LabRunExtras,
  FrozenGenerationModel,
  StoredEvalGameRecord,
  StopPointTriggerType,
  SavedBotGenerationEntry,
  GenerationSummaryTableRow,
  CustomSimulationEloConfig,
  DEFAULT_CUSTOM_SIMULATION_ELO_CONFIG,
  calculateCustomSimulationElo,
  selectMoveForFrozenModel,
} from '../neuralLab/trainerCore';
import {
  State5x5,
  Move5x5,
  PieceType,
  createInitial5x5State,
  generateLegalMoves,
  applyMove5x5,
  formatMove5x5,
} from '../neuralLab/fiveByFiveEngine';
import { MlpValueNetwork } from '../neuralLab/mlpNetwork';
import { SeededRandom } from '../neuralLab/prng';
import {
  saveAtomicCheckpointToIDB,
  saveStopPointCheckpointToIDB,
  loadCheckpointFromIDB,
  loadLatestValidCheckpointFromIDB,
  loadStopPointCheckpointFromIDB,
  getCheckpointMetadataFromIDB,
  saveCompleteLabStateAndSyncFirestore as saveCompleteLabStateAndSyncFirestoreRaw,
  syncLabMetadataToFirestore as syncLabMetadataToFirestoreRaw,
  fetchSavedBotGenerationsFromFirestore,
  downloadCheckpointFile,
  downloadEvaluationsCsv,
  downloadTrainingEffort50To60Csv,
  downloadReferenceHistoryCsv,
  downloadSavedBotGenerationsCsv,
  downloadStopPointsCsv,
  downloadFullRunReportMarkdown,
} from '../neuralLab/checkpointStore';
import {
  runAllVerificationTests,
  VerificationTestResult,
} from '../neuralLab/verificationSuite';
import {
  LabTournamentBot,
  loadOrInitializeEightLabTournamentBots,
  extractBotsFromLabCheckpoint,
  saveTournamentBotsToIDB,
  DEFAULT_TOURNAMENT_BOT_IDS,
  DEFAULT_16_TOURNAMENT_BOT_IDS,
  MAX_TOURNAMENT_BOTS,
  loadSavedSelectedTournamentBotIds,
  saveSelectedTournamentBotIds,
  getBotSearchDepth,
  getBotBrainFormat,
} from '../neuralLab/labTournamentBots';
import { ABRunController, ABRunSummary, extractRunSlotBots } from '../neuralLab/abRun';
import { LiveMetricDashboard } from './LiveMetricDashboard';
import { TrainingDurationCard } from './TrainingDurationCard';
import {
  GenerationModeCard,
  GenerationTagBadges,
  LearningModeCard,
  formatWallClockNb,
  type GenerationChoice,
  type TeacherChoice,
  type AbBChoice,
} from './TrainingModeCards';
import type { LearningOptions, GenerationOptions } from '../neuralLab/teacherOptions';
import {
  TrainingDurationConfig,
  computeEndAtMs,
  countNewBotsText,
  describeTimeUp,
  formatClock,
  formatRemaining,
  isTimedMode,
  loadTrainingDuration,
  saveTrainingDuration,
  summarizeRunGoal,
  timeUpReason,
} from '../neuralLab/trainingDuration';
import { displayBotName, displayBotTag } from '../neuralLab/botDisplayName';
import {
  FEATURE_SET_DIMS,
  FeatureSetId,
  encodeStateForNet,
  createNetForFeatureSet,
} from '../neuralLab/featureSets5x5';
import {
  LAB_DESIGN_OPTIONS,
  LabSetup,
  botFeatureSet,
  createLabForSetup,
  isV2LabSetup,
  labSetupFromCheckpoint,
  labSetupLabel,
  labStartModelRefId,
  startBotFilter,
} from '../neuralLab/labSetup';

// 5MV2-laben lagres bare lokalt (IndexedDB). Firestore-synk gjelder fortsatt dagens 5M-lab uendret.
async function saveCompleteLabStateAndSyncFirestore(
  lab: FiveByFiveTrainingLab,
  maxReplayEntries: number = 30000
) {
  if (lab.featureSet === 'K') {
    return saveCompleteLabStateAndSyncFirestoreRaw(lab, maxReplayEntries);
  }
  const idbRes = await saveAtomicCheckpointToIDB(lab.serializeCheckpoint(maxReplayEntries));
  lab.markSavedAt(idbRes.savedAt);
  return {
    savedAt: idbRes.savedAt,
    hasPreviousBackup: idbRes.hasPreviousBackup,
    firestoreSynced: false,
    syncedGenerationsCount: 0,
  };
}

async function syncLabMetadataToFirestore(lab: FiveByFiveTrainingLab) {
  if (lab.featureSet === 'K') {
    return syncLabMetadataToFirestoreRaw(lab);
  }
  return {
    synced: false,
    savedAtIso: lab.lastSavedAt || new Date().toISOString(),
    syncedCount: 0,
  };
}

// Botens inntakssett må passe labens: 5M-lab tar bare botter uten featureSet, 5MV2-lab bare samme sett
function botFitsLabFeatureSet(bot: { featureSet?: FeatureSetId }, featureSet: FeatureSetId): boolean {
  return botFeatureSet(bot) === featureSet;
}

// Slår sammen to botlister på id (den nye vinner). Fjerner ingen bot som bare finnes i den første.
function mergeBotsById(existing: LabTournamentBot[], incoming: LabTournamentBot[]): LabTournamentBot[] {
  const byId = new Map<string, LabTournamentBot>();
  for (const b of existing) byId.set(b.id, b);
  for (const b of incoming) byId.set(b.id, b);
  return Array.from(byId.values());
}

// Verdi for en stilling fra nettet, med inntak som nettet selv har (5M: 335, 5MV2: settets størrelse)
function valueForNetOnState(state: State5x5, net: MlpValueNetwork, buf: Float32Array): number {
  encodeStateForNet(state, net, buf);
  return net.forward(buf);
}

export interface NeuralTrainingLabViewProps {
  labTournamentBots?: LabTournamentBot[];
  selectedTournamentBotIds?: string[];
  pendingTrainingSetup?: {
    candidateBotId: string;
    frozenOpponentBotId: string;
    timestamp: number;
  } | null;
  onConsumePendingTrainingSetup?: () => void;
  onUpdateTournamentBots?: (nextBots: LabTournamentBot[], nextSelectedIds?: string[]) => void;
  onOpenTournament?: () => void;
  // Åpner Duell (A/B-test: knappen i oppsummeringen). Valgfri.
  onOpenDuel?: () => void;
  onRunningChange?: (running: boolean) => void;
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

const GENERATION_SEGMENT_COLORS = [
  '#38bdf8', // M0 (Sky)
  '#34d399', // M1 (Emerald)
  '#fbbf24', // M2 (Amber)
  '#c084fc', // M3 (Purple)
  '#fb7185', // M4 (Rose)
  '#2dd4bf', // M5 (Teal)
  '#f472b6', // M6 (Pink)
];

function getColorForRefId(refId: string): string {
  // «M119B» (serie B) får samme farge som M119. Tallet hentes med regex, ikke Number(), som gir NaN for «119B».
  const match = /^(?:MV2-|M)(\d+)/.exec(refId);
  const num = match ? Number(match[1]) : 0;
  return GENERATION_SEGMENT_COLORS[num % GENERATION_SEGMENT_COLORS.length];
}

function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${mins}m ${secs}s`;
}

function formatIsoTimestamp(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('nb-NO', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatFullDateTime(iso: string | null): string {
  if (!iso) return 'Ikke lagret ennå';
  try {
    const d = new Date(iso);
    return d.toLocaleString('nb-NO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

// En ny bot laget i den aktive treningsøkten (vises i tabellen «Nye botter fra denne treningen»)
interface NewBotRunRow {
  refId: string;
  defeatedRefId: string | null;
  winRate: number;
  wins: number;
  losses: number;
  draws: number;
  decidedGames: number;
  optimizerSteps: number;
  totalTrainingGames: number;
  blockNumber: number;
  createdAtIso: string;
}

// Visningsdata for treningsøkten (startet, evt. avsluttet)
interface RunInfo {
  target: number;
  startedAtMs: number;
  endedAtMs: number | null;
  startGames: number;
  // Tidsmodus (plan 018): sluttidspunkt og om antall nye botter også stopper
  endAtMs: number | null;
  alsoStopOnCount: boolean;
}

// Mutbar tilstand for treningsøkten, lest av treningsløkken uten å vente på React-rendring
interface RunSession {
  target: number;
  safetyStopGames: number;
  made: string[];
  gamesAtLastNewBot: number;
  startGames: number;
  startedAtMs: number;
  endAtMs: number | null;
  alsoStopOnCount: boolean;
  timeUpText: string;
}

function formatRunDuration(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  if (totalMin === 0) return `${Math.max(0, Math.floor(ms / 1000))} s`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h} t ${m} min`;
  return `${m} min`;
}

// Alle botter (fra laben og fra prop), sortert høyest rating først
function buildSortedBotPool(
  lab: FiveByFiveTrainingLab,
  labBots: LabTournamentBot[]
): LabTournamentBot[] {
  const ckptPool = extractBotsFromLabCheckpoint(lab.serializeCheckpoint(5000));
  const mapById = new Map<string, LabTournamentBot>();
  for (const b of ckptPool) mapById.set(b.id, b);
  for (const b of labBots) mapById.set(b.id, b);
  return Array.from(mapById.values()).sort((a, b) => {
    if (b.initialLabElo !== a.initialLabElo) return b.initialLabElo - a.initialLabElo;
    return b.generationIndex - a.generationIndex;
  });
}

export const NeuralTrainingLabView: React.FC<NeuralTrainingLabViewProps> = ({
  labTournamentBots = [],
  selectedTournamentBotIds = DEFAULT_TOURNAMENT_BOT_IDS,
  pendingTrainingSetup = null,
  onConsumePendingTrainingSetup,
  onUpdateTournamentBots,
  onOpenTournament,
  onOpenDuel,
  onRunningChange,
}) => {
  const labRef = useRef<FiveByFiveTrainingLab>(
    new FiveByFiveTrainingLab(42, DEFAULT_HYPERPARAMETERS, DEFAULT_STOP_CONDITIONS)
  );

  const [status, setStatus] = useState<'stopped' | 'running' | 'completing_block'>('stopped');
  // Melder til wrapper-siden (TrainingLabView) når treningen starter og stopper.
  useEffect(() => {
    onRunningChange?.(status === 'running');
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    return () => {
      onRunningChange?.(false);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [uiTick, setUiTick] = useState<number>(0);
  const [deviceInfo, setDeviceInfo] = useState<string>('Lokal CPU Float32 SIMD (100 % Offline)');
  const [gamesPerBatchFrame, setGamesPerBatchFrame] = useState<number>(8);
  const [curveXAxisMode, setCurveXAxisMode] = useState<'games' | 'time'>('games');
  const [labMainWorkspaceTab, setLabMainWorkspaceTab] = useState<
    'active_workflow' | 'complete_table_and_history'
  >('active_workflow');
  const [activeSubTab, setActiveSubTab] = useState<
    'tournament_roster' | 'effort_and_chart' | 'report' | 'blocks' | 'references' | 'verification'
  >('tournament_roster');
  const [rosterSortMode, setRosterSortMode] = useState<
    'rating_desc' | 'rating_asc' | 'gen_asc' | 'gen_desc'
  >('rating_desc');
  const [completeTableFilterMode, setCompleteTableFilterMode] = useState<
    'committed_only' | 'all_versions'
  >('committed_only');
  const [committedRefIds, setCommittedRefIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('avachess_neural_lab_committed_ref_ids_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return Array.from({ length: 23 }, (_, i) => `M${i}`);
  });
  const [sessionStagedRefIds, setSessionStagedRefIds] = useState<string[]>([]);
  const [selectedCandidateSourceBotId, setSelectedCandidateSourceBotId] = useState<string>('');
  const [selectedFrozenOpponentBotId, setSelectedFrozenOpponentBotId] = useState<string>('');
  // Konfigurasjon og kjøring av «lag N nye botter» (aktiv trening)
  const [trainStartBotId, setTrainStartBotId] = useState<string>('');
  const [trainOpponentBotId, setTrainOpponentBotId] = useState<string>('');
  const [targetNewBots, setTargetNewBots] = useState<number>(1);
  const [safetyStopGames, setSafetyStopGames] = useState<number>(20000);
  // Hvor lenge treningen skal gå (antall nye botter, timer eller klokkeslett)
  const [durationCfg, setDurationCfgState] = useState<TrainingDurationConfig>(() =>
    loadTrainingDuration()
  );
  const setDurationCfg = (cfg: TrainingDurationConfig) => {
    setDurationCfgState(cfg);
    saveTrainingDuration(cfg);
  };
  const countIgnoredByTime = isTimedMode(durationCfg) && !durationCfg.alsoStopOnCount;
  // Læremodus og ny generasjon (plan 028). Valgene sendes til treneren før Start, ved ny lab og ved gjenoppretting.
  const [teacherChoice, setTeacherChoice] = useState<TeacherChoice>('off');
  const [teacherEveryNDraft, setTeacherEveryNDraft] = useState<number>(10);
  const [teacherFractionPct, setTeacherFractionPct] = useState<number>(25);
  const [teacherWeightPct, setTeacherWeightPct] = useState<number>(50);
  const [generationModeChoice, setGenerationModeChoice] = useState<GenerationChoice>('winrate');
  const [genMinutesDraft, setGenMinutesDraft] = useState<number>(2);
  const [teacherGenMinutesDraft, setTeacherGenMinutesDraft] = useState<number>(5);
  // A/B-test (kort 8, fjerde valg): metode for løp B og byttetid i minutter
  const [abBChoice, setAbBChoice] = useState<AbBChoice>('all');
  const [abSwitchMinDraft, setAbSwitchMinDraft] = useState<number>(5);
  const trainerOptions = useMemo(() => {
    const everyN = Number.isFinite(teacherEveryNDraft) ? Math.max(2, Math.floor(teacherEveryNDraft)) : 10;
    // A/B-test: løp A er som i dag, så læreren er av i den delte innstillingen (løp B får egne valg i abRunOptions)
    const teacherOn = teacherChoice === 'all' || teacherChoice === 'every_n';
    const learning: LearningOptions = {
      teacherEnabled: teacherOn,
      teacherFraction: Math.min(1, Math.max(0, teacherFractionPct / 100)),
      teacherWeight: Math.min(1, Math.max(0, teacherWeightPct / 100)),
      teacherEveryN: teacherChoice === 'every_n' ? everyN : 1,
    };
    const generation: GenerationOptions = {
      mode: generationModeChoice,
      minutes: genMinutesDraft,
      // Lærergenerasjoner har egen tid bare når læreren kun er med hver N. generasjon (også for løp B i A/B-test)
      teacherGenerationMinutes:
        teacherChoice === 'every_n' || (teacherChoice === 'ab' && abBChoice === 'every_n')
          ? teacherGenMinutesDraft
          : genMinutesDraft,
    };
    return { learning, generation };
  }, [
    teacherChoice,
    teacherEveryNDraft,
    teacherFractionPct,
    teacherWeightPct,
    generationModeChoice,
    genMinutesDraft,
    teacherGenMinutesDraft,
    abBChoice,
  ]);
  const trainerOptionsRef = useRef(trainerOptions);
  trainerOptionsRef.current = trainerOptions;
  // Valg for de to løpene i A/B-test. Generasjonsvalgene er like for begge (rettferdig sammenligning).
  const abRunOptions = useMemo(() => {
    const everyN = Number.isFinite(teacherEveryNDraft) ? Math.max(2, Math.floor(teacherEveryNDraft)) : 10;
    const fraction = Math.min(1, Math.max(0, teacherFractionPct / 100));
    const weight = Math.min(1, Math.max(0, teacherWeightPct / 100));
    return {
      A: {
        learning: { teacherEnabled: false, teacherFraction: fraction, teacherWeight: weight, teacherEveryN: 1 },
        generation: trainerOptions.generation,
      },
      B: {
        learning: {
          teacherEnabled: true,
          teacherFraction: fraction,
          teacherWeight: weight,
          teacherEveryN: abBChoice === 'every_n' ? everyN : 1,
        },
        generation: trainerOptions.generation,
      },
    };
  }, [trainerOptions, teacherEveryNDraft, teacherFractionPct, teacherWeightPct, abBChoice]);
  // A/B-test-tilstand. abActiveRef er sann bare mens et A/B-løp går. checkpoint_current røres ikke i A/B-modus.
  const abControllerRef = useRef<ABRunController | null>(null);
  const abActiveRef = useRef<boolean>(false);
  const abLastSaveMsRef = useRef<number>(0);
  const abSharedStartRef = useRef<{ start: SerializedLabCheckpoint; extras: LabRunExtras } | null>(null);
  const [abFinalSummary, setAbFinalSummary] = useState<ABRunSummary | null>(null);
  // Siste verdier av botliste og callback, slik at treningsløkken (som kjører i en effekt) ser dem uten utdatert closure
  const labTournamentBotsRef = useRef<LabTournamentBot[]>(labTournamentBots);
  labTournamentBotsRef.current = labTournamentBots;
  const onUpdateTournamentBotsRef = useRef(onUpdateTournamentBots);
  onUpdateTournamentBotsRef.current = onUpdateTournamentBots;
  // Tidspunkt for siste periodiske bakgrunnslagring (plan 029: hvert 100. parti eller hvert minutt)
  const lastPeriodicSaveMsRef = useRef<number>(Date.now());
  const applyTrainerOptions = (lab: FiveByFiveTrainingLab) => {
    lab.setLearningOptions(trainerOptionsRef.current.learning);
    lab.setGenerationOptions(trainerOptionsRef.current.generation);
  };
  // Bytter labben til oppsettet (5M eller 5MV2) som sjekkpunktet er lagret med, før restoreCheckpoint.
  // Gjør ingenting når oppsettet allerede er det samme, så 5M-oppførselen er uendret.
  const adoptLabForCheckpoint = (ckpt: SerializedLabCheckpoint) => {
    const setup = labSetupFromCheckpoint(ckpt);
    const cur = labRef.current;
    if (cur.featureSet === setup.featureSet && cur.refIdPrefix === setup.refIdPrefix) return;
    abControllerRef.current = null;
    abActiveRef.current = false;
    abSharedStartRef.current = null;
    const fresh = createLabForSetup(ckpt.seed, cur.params, cur.stopConditions, setup);
    labRef.current = fresh;
    applyTrainerOptions(fresh);
    setDesignDraft(setup.featureSet);
  };
  useEffect(() => {
    applyTrainerOptions(labRef.current);
  }, [trainerOptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const [trainViewMode, setTrainViewMode] = useState<'resultat' | 'partiene'>('resultat');
  const [newBotsThisRun, setNewBotsThisRun] = useState<NewBotRunRow[]>([]);
  const [runInfo, setRunInfo] = useState<RunInfo | null>(null);
  const [runMessage, setRunMessage] = useState<{
    tone: 'success' | 'warning' | 'info';
    text: string;
  } | null>(null);
  const runSessionRef = useRef<RunSession | null>(null);
  const commitRef = useRef<(refIds: string[]) => Promise<void>>(async () => {});
  const [localSelectedBotIds, setLocalSelectedBotIds] = useState<string[]>(() =>
    selectedTournamentBotIds && selectedTournamentBotIds.length === 8
      ? selectedTournamentBotIds
      : loadSavedSelectedTournamentBotIds()
  );

  useEffect(() => {
    if (selectedTournamentBotIds && selectedTournamentBotIds.length > 0) {
      setLocalSelectedBotIds(selectedTournamentBotIds);
    }
  }, [selectedTournamentBotIds]);

  // Filter state for block table (per reference generation M0, M1, M2...)
  const [filterRefId, setFilterRefId] = useState<string>('ALL');
  const [inspectedBlockId, setInspectedBlockId] = useState<string | null>(null);
  const [inspectedChartPoint, setInspectedChartPoint] = useState<BlockMeasurementRow | null>(null);

  // Live Metric Dashboard state (V(s) distribution over last 1000 positions)
  const [metricPerspective, setMetricPerspective] = useState<'candidate' | 'mover'>('candidate');
  const [metricPhaseFilter, setMetricPhaseFilter] = useState<
    'all' | 'opening' | 'middlegame' | 'endgame'
  >('all');

  // Hyperparameter and Stop Conditions form state (collapsed by default for clean workflow)
  const [paramDraft, setParamDraft] = useState<TrainingHyperparameters>({
    ...DEFAULT_HYPERPARAMETERS,
  });
  const [stopDraft, setStopDraft] = useState<RunStopConditions>({
    ...DEFAULT_STOP_CONDITIONS,
  });
  const [seedDraft, setSeedDraft] = useState<number>(42);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  // «Ny trening»-panelet: valgt design (inntakssett; K = dagens 5M) og om panelet er åpent
  const [designDraft, setDesignDraft] = useState<FeatureSetId>('K');
  const [newExperimentOpen, setNewExperimentOpen] = useState<boolean>(false);

  // Checkpoint status
  const [checkpointMeta, setCheckpointMeta] = useState<{
    hasCurrent: boolean;
    currentSavedAt: string | null;
    currentGames: number;
    currentStopReason: string | null;
    hasPrevious: boolean;
    previousSavedAt: string | null;
    previousGames: number;
  }>({
    hasCurrent: false,
    currentSavedAt: null,
    currentGames: 0,
    currentStopReason: null,
    hasPrevious: false,
    previousSavedAt: null,
    previousGames: 0,
  });
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [saveConfirmationBanner, setSaveConfirmationBanner] = useState<{
    title: string;
    detail: string;
    savedAtIso: string;
    firestoreSynced: boolean;
  } | null>(null);
  const [firestoreSyncedCount, setFirestoreSyncedCount] = useState<number>(0);

  // Verification Suite state
  const [verificationResults, setVerificationResults] = useState<VerificationTestResult[] | null>(
    null
  );
  const [isRunningTests, setIsRunningTests] = useState<boolean>(false);

  // Generation inspection & Head-to-Head Verification Match state
  const [inspectedGenId, setInspectedGenId] = useState<string | null>(null);
  const [expandedEloRowKey, setExpandedEloRowKey] = useState<string | null>(null);
  const [matchModelAId, setMatchModelAId] = useState<string>('M0');
  const [matchModelBId, setMatchModelBId] = useState<string>('M0');
  const [headToHeadResult, setHeadToHeadResult] = useState<{
    modelAId: string;
    modelBId: string;
    decidedGames: number;
    totalGames: number;
    winsA: number;
    lossesA: number;
    draws: number;
    winRateA: number;
    ciLowerA: number;
    ciUpperA: number;
    sampleGames: StoredEvalGameRecord[];
  } | null>(null);

  // Tilpasset 5×5 Simulering Elo-kalkulator & M-versjonsliste state
  const [customEloConfig, setCustomEloConfig] = useState<CustomSimulationEloConfig>({
    ...DEFAULT_CUSTOM_SIMULATION_ELO_CONFIG,
  });
  const [mVersionSortOrder, setMVersionSortOrder] = useState<'m_asc' | 'elo_desc'>('m_asc');
  const [calcRefBotKey, setCalcRefBotKey] = useState<string>('M0');
  const [calcWins, setCalcWins] = useState<number>(60);
  const [calcLosses, setCalcLosses] = useState<number>(40);
  const [calcDraws, setCalcDraws] = useState<number>(12);

  // Interactive 5x5 board mode: 'live_selfplay' vs 'human_vs_model'
  const [boardMode, setBoardMode] = useState<'live_selfplay' | 'human_vs_model'>('live_selfplay');
  const [selectedOpponentId, setSelectedOpponentId] = useState<string>('kandidat');
  const [humanColor, setHumanColor] = useState<1 | -1>(1);
  const [interactiveState, setInteractiveState] = useState<State5x5>(() =>
    createInitial5x5State()
  );
  const [selectedSquare, setSelectedSquare] = useState<number | null>(null);
  const [pendingPromotionMoves, setPendingPromotionMoves] = useState<Move5x5[] | null>(null);
  const [interactiveMoveHistory, setInteractiveMoveHistory] = useState<string[]>([]);
  const [botLastThinkingMoves, setBotLastThinkingMoves] = useState<
    { notation: string; score: number; isSelected: boolean }[]
  >([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const botListSectionRef = useRef<HTMLDivElement | null>(null);
  const boardSectionRef = useRef<HTMLDivElement | null>(null);

  const showTemporaryToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 6500);
  }, []);

  // Automatisk innlasting av siste gyldige treningstilstand når appen åpnes
  useEffect(() => {
    let mounted = true;
    const nav = navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } };
    if (nav.gpu && typeof nav.gpu.requestAdapter === 'function') {
      nav.gpu
        .requestAdapter()
        .then((adapter) => {
          if (adapter && mounted) {
            setDeviceInfo('WebGPU Tilgjengelig + Lokal Float32 SIMD (Ingen nettverkskall)');
          }
        })
        .catch(() => {});
    }

    (async () => {
      try {
        // Sikre at alle treningsgenerasjoner M0..M22 er gjenopprettet/initialisert i IndexedDB
        const initializedBots = await loadOrInitializeEightLabTournamentBots();
        const latest = await loadLatestValidCheckpointFromIDB();
        if (!mounted) return;
        if (onUpdateTournamentBots && initializedBots.length > 0) {
          // 5MV2-sjekkpunkt: eksisterende botter (også 5M) beholdes, og 5MV2-botene slås sammen på id
          const v2Checkpoint =
            latest.checkpoint !== null && isV2LabSetup(labSetupFromCheckpoint(latest.checkpoint));
          onUpdateTournamentBots(
            v2Checkpoint
              ? mergeBotsById(labTournamentBotsRef.current, initializedBots)
              : initializedBots
          );
        }
        if (latest.checkpoint) {
          const ckpt = latest.checkpoint;
          adoptLabForCheckpoint(ckpt);
          labRef.current.restoreCheckpoint(ckpt);
          applyTrainerOptions(labRef.current);
          setParamDraft({ ...labRef.current.params });
          setStopDraft({ ...labRef.current.stopConditions });
          setSeedDraft(ckpt.seed);
          const meta = await getCheckpointMetadataFromIDB();
          if (mounted) {
            setCheckpointMeta(meta);
            setUiTick((t) => t + 1);
            const activeRefId = labRef.current.getActiveReference().refId;
            setSaveConfirmationBanner({
              title: 'Siste gyldige treningstilstand ble lastet inn automatisk',
              detail: `Kjøring ${ckpt.runId}: ${ckpt.totalTrainingGames} spilte partier (${
                labRef.current.candidate.optimizerSteps
              } optimizer-steg), aktiv frossen referanse ${displayBotTag(activeRefId)} (${
                labRef.current.references.length
              } lagrede generasjoner: ${labRef.current.references
                .map((r) => r.refId)
                .join(', ')}). Klikk «Start» for å fortsette uten å starte fra null.`,
              savedAtIso: ckpt.savedAt,
              firestoreSynced: true,
            });
          }
          // Synkroniser også metadata til Firestore i bakgrunnen
          const fsRes = await syncLabMetadataToFirestore(labRef.current);
          if (mounted && fsRes.synced) {
            setFirestoreSyncedCount(fsRes.syncedCount);
          }
        } else {
          // Ingen tidligere checkpoint i IndexedDB: lagre starttilstand (M0 + kandidat) med det samme
          const initRes = await saveCompleteLabStateAndSyncFirestore(labRef.current, 10000);
          const meta = await getCheckpointMetadataFromIDB();
          if (mounted) {
            setCheckpointMeta(meta);
            if (initRes.firestoreSynced) {
              setFirestoreSyncedCount(initRes.syncedGenerationsCount);
            }
            setUiTick((t) => t + 1);
          }
        }

        // Hent eventuelle Firestore-registrerte generasjoner
        const fsItems = await fetchSavedBotGenerationsFromFirestore();
        if (mounted && fsItems.length > 0) {
          setFirestoreSyncedCount((prev) => Math.max(prev, fsItems.length));
        }
      } catch {
        // Fallback ved privat nettlesermodus
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // A/B-test: slår sammen botene fra begge løpene inn i botlisten (id-sammenligning, ingen duplikater).
  // Kalles hver gang en ny generasjon fryses i et løp, og ved stopp. Rører ikke checkpoint_current.
  const refreshAbTournamentBots = useCallback((ctrl: ABRunController) => {
    const fresh: LabTournamentBot[] = [
      ...extractRunSlotBots(ctrl.snapshotForStorage('A')),
      ...extractRunSlotBots(ctrl.snapshotForStorage('B')),
    ];
    const byId = new Map<string, LabTournamentBot>();
    for (const b of labTournamentBotsRef.current) byId.set(b.id, b);
    for (const b of fresh) byId.set(b.id, b);
    const list = Array.from(byId.values());
    labTournamentBotsRef.current = list;
    saveTournamentBotsToIDB(list).catch(() => {});
    onUpdateTournamentBotsRef.current?.(list);
  }, []);

  // Avslutter A/B-testen: lagrer begge løpene i sine egne nøkler, setter labens tilstand tilbake til startpunktet
  // og viser oppsummeringen. checkpoint_current, Firestore og stoppunkter røres ikke.
  const finishAbRun = useCallback(
    (text: string, tone: 'success' | 'warning' | 'info') => {
      const ctrl = abControllerRef.current;
      const lab = labRef.current;
      abActiveRef.current = false;
      runSessionRef.current = null;
      setStatus('stopped');
      if (ctrl) {
        const now = Date.now();
        setAbFinalSummary(ctrl.getSummary(now));
        refreshAbTournamentBots(ctrl);
        // saveToIDB tar øyeblikksbildet synkront før første await, så det er trygt å sette labens tilstand tilbake etterpå
        ctrl.saveToIDB(now).catch(() => {
          showTemporaryToast('Kunne ikke lagre A/B-løpene i nettleserens lagring.');
        });
      }
      const shared = abSharedStartRef.current;
      if (shared) {
        lab.restoreCheckpoint(shared.start);
        lab.restoreRunExtras(shared.extras);
      }
      lab.setRefIdSuffix('');
      lab.nowMs = () => Date.now();
      setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
      setRunMessage({ tone, text });
      setUiTick((t) => t + 1);
    },
    [refreshAbTournamentBots, showTemporaryToast]
  );

  const persistStopState = useCallback(
    async (triggerType: StopPointTriggerType, reason: string) => {
      const lab = labRef.current;
      const stopMeta = lab.recordStopPoint(triggerType, reason);
      setStatus('stopped');
      const ckpt = lab.serializeCheckpoint(30000);
      let fsSynced = false;
      try {
        await saveStopPointCheckpointToIDB(stopMeta.stopPointId, ckpt);
        const fsRes = await syncLabMetadataToFirestore(lab);
        fsSynced = fsRes.synced;
        if (fsRes.synced) {
          setFirestoreSyncedCount(fsRes.syncedCount);
        }
        const meta = await getCheckpointMetadataFromIDB();
        setCheckpointMeta(meta);
      } catch {
        // Ignore IDB quota errors in private browsing
      }
      const incBlk = lab.candidate.currentBlock;
      const incTotal = incBlk.wins + incBlk.losses + incBlk.draws;
      setSaveConfirmationBanner({
        title: `Trening stoppet kontrollert — lagring bekreftet kl. ${formatIsoTimestamp(
          ckpt.savedAt
        )}`,
        detail: `${reason} Kandidatens vekter (sjekksum ${lab.candidate.onlineNet.getWeightsChecksum()}), målnettverk, Adam-optimizer, erfaringsbuffer (${
          lab.candidate.replayBuffer.size
        } overganger), PRNG, ${lab.references.length} generasjoner (${lab.references
          .map((r) => r.refId)
          .join(', ')}) og ${
          incTotal > 0
            ? `pågående ufullført måleblokk (${incBlk.decidedGames}/${lab.params.decidedGamesPerBlock} avgjorte mot ${incBlk.referenceId})`
            : 'måleblokker'
        } er lagret i IndexedDB${fsSynced ? ' og synkronisert til Firestore' : ''}.`,
        savedAtIso: ckpt.savedAt,
        firestoreSynced: fsSynced,
      });
      setUiTick((t) => t + 1);
      showTemporaryToast(
        `Lagring bekreftet (${formatIsoTimestamp(ckpt.savedAt)}): Stopp-punkt #${
          stopMeta.stopPointNumber
        } lagret uten å nullstille botten.`
      );
    },
    [showTemporaryToast]
  );

  // Continuous single-lineage training & block measurement loop
  useEffect(() => {
    if (status !== 'running') return;

    let cancelled = false;
    let lastTime = performance.now();
    let gamesInWindow = 0;
    // Klokketid ved forrige tidssjekk (plan 018), brukt til å oppdage at maskinen har sovet
    let lastWallCheck = Date.now();

    const stepLoop = () => {
      if (cancelled) return;
      const lab = labRef.current;
      lab.params = { ...paramDraft };
      lab.stopConditions = { ...stopDraft };
      const cond = lab.stopConditions;
      const tStart = performance.now();
      // Aktiv A/B-kontroller (null i vanlig trening)
      const ab = abActiveRef.current ? abControllerRef.current : null;

      for (let i = 0; i < gamesPerBatchFrame; i++) {
        const captureSnap = i === gamesPerBatchFrame - 1;
        // A/B-test: bytter løp hvis byttetiden er brukt opp. Kalles mellom partier.
        if (ab) ab.tick();
        const res = lab.runSingleTrainingGame(captureSnap);
        gamesInWindow++;

        if (res.blockCompleted && res.completedBlockRow) {
          const row = res.completedBlockRow;
          setInspectedChartPoint(row);

          if (ab) {
            // A/B-test: ny generasjon i løpet som kjører. Botene går i botlisten, checkpoint_current røres ikke.
            if (res.promotedNewReference) {
              const gen = res.promotedNewReference;
              refreshAbTournamentBots(ab);
              showTemporaryToast(
                `Ny generasjon ${displayBotTag(gen.refId)} i løp ${ab.getActiveSeries() ?? ''} (slo ${displayBotTag(
                  gen.defeatedRefId ?? ''
                )}, ${(gen.winRate * 100).toFixed(1)} %).`
              );
            }
          } else if (res.promotedNewReference) {
            const gen = res.promotedNewReference;
            const sess = runSessionRef.current;
            if (sess) {
              // Treningsøkt «lag N nye botter»: ny bot lagres automatisk og vises i tabellen
              sess.made.push(gen.refId);
              sess.gamesAtLastNewBot = lab.totalTrainingGames;
              setNewBotsThisRun((prev) => [
                {
                  refId: gen.refId,
                  defeatedRefId: gen.defeatedRefId,
                  winRate: gen.winRate,
                  wins: gen.wins,
                  losses: gen.losses,
                  draws: gen.draws,
                  decidedGames: gen.decidedGames,
                  optimizerSteps: gen.promotedAtOptimizerSteps,
                  totalTrainingGames: gen.promotedAtTrainingGames,
                  blockNumber: gen.promotedAtBlockNumber,
                  createdAtIso: gen.timestamp,
                },
                ...prev,
              ]);
              commitRef.current([gen.refId]);
              // Treningen fortsetter fra den nye boten: vis det i blokken og unngå ny oppsetting ved neste Start
              const newBotId = `lab_${gen.refId}`;
              setTrainStartBotId(newBotId);
              setTrainOpponentBotId(newBotId);
              setSelectedCandidateSourceBotId(newBotId);
              setSelectedFrozenOpponentBotId(newBotId);

              // I tidsmodus stopper antall nye botter bare hvis «også»-avkrysningen er på
              const countStopOn = sess.endAtMs === null || sess.alsoStopOnCount;
              if (countStopOn && sess.made.length >= sess.target) {
                cancelled = true;
                runSessionRef.current = null;
                const firstId = sess.made[0];
                const lastId = sess.made[sess.made.length - 1];
                const doneText = `Treningen er ferdig: ${
                  sess.target === 1 ? '1 ny bot' : `${sess.target} nye botter`
                } (${firstId}${lastId !== firstId ? `–${lastId}` : ''}) · ${(
                  lab.totalTrainingGames - sess.startGames
                ).toLocaleString('nb-NO')} partier · ${formatRunDuration(
                  Date.now() - sess.startedAtMs
                )}`;
                setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
                setRunMessage({ tone: 'success', text: doneText });
                persistStopState('win_rate_60', doneText);
                return;
              }

              showTemporaryToast(
                `Ny bot ${displayBotTag(gen.refId)} laget og lagret i Treningsbotter (slo ${
                  displayBotTag(gen.defeatedRefId ?? '')
                }, ${(gen.winRate * 100).toFixed(1)} %). Den blir neste motstander.`
              );
              saveCompleteLabStateAndSyncFirestore(lab, 25000)
                .then((resSync) => {
                  if (resSync.firestoreSynced) {
                    setFirestoreSyncedCount(resSync.syncedGenerationsCount);
                  }
                  return getCheckpointMetadataFromIDB();
                })
                .then(setCheckpointMeta)
                .catch(() => {});
            } else {
              // Reserve (uten treningsøkt): gammel mellomlagring
              setSessionStagedRefIds((prev) =>
                prev.includes(gen.refId) ? prev : [gen.refId, ...prev]
              );
              if (cond.stopOnThresholdPassed) {
                cancelled = true;
                persistStopState(
                  'win_rate_60',
                  `Terskel nådd (>= ${Math.round(
                    lab.params.promotionWinRateThreshold * 100
                  )} % i fullført måleblokk): Kandidaten oppnådde ${(gen.winRate * 100).toFixed(
                    1
                  )} % (${gen.wins}/${gen.decidedGames} avgjorte, +${gen.draws} remiser) mot ${
                    displayBotTag(gen.defeatedRefId ?? '')
                  } i blokk #${row.blockNumber}. Kandidatens modell er frosset som ${displayBotTag(gen.refId)} og lagt i «Nye frosne versjoner i denne økten».`
                );
                return;
              } else {
                saveCompleteLabStateAndSyncFirestore(lab, 25000)
                  .then((resSync) => {
                    if (resSync.firestoreSynced) {
                      setFirestoreSyncedCount(resSync.syncedGenerationsCount);
                    }
                    return getCheckpointMetadataFromIDB();
                  })
                  .then(setCheckpointMeta)
                  .catch(() => {});
                showTemporaryToast(
                  `Terskel nådd i blokk #${row.blockNumber}! Frosset som ${displayBotTag(gen.refId)}.`
                );
              }
            }
          } else {
            // Lagre checkpoint ved hver fullførte blokk
            saveCompleteLabStateAndSyncFirestore(lab, 25000)
              .then((resSync) => {
                if (resSync.firestoreSynced) {
                  setFirestoreSyncedCount(resSync.syncedGenerationsCount);
                }
                return getCheckpointMetadataFromIDB();
              })
              .then(setCheckpointMeta)
              .catch(() => {});
          }
        } else if (
          !ab &&
          (lab.totalTrainingGames % 100 === 0 ||
          Date.now() - lastPeriodicSaveMsRef.current >= 60_000)
        ) {
          // Periodisk bakgrunnslagring hvert 100. parti eller hvert minutt, det som kommer først (plan 029).
          // Lukking av fanen taper høyst ett minutt fremgang.
          lastPeriodicSaveMsRef.current = Date.now();
          const ckpt = lab.serializeCheckpoint(20000);
          saveAtomicCheckpointToIDB(ckpt)
            .then(() => getCheckpointMetadataFromIDB())
            .then(setCheckpointMeta)
            .catch(() => {});
        } else if (ab && Date.now() - abLastSaveMsRef.current >= 60_000) {
          // A/B-test: begge løpene lagres i sine egne nøkler hvert minutt (checkpoint_current røres ikke)
          abLastSaveMsRef.current = Date.now();
          ab.saveToIDB().catch(() => {});
        }

        // Sikkerhetsstopp: stopp hvis ingen ny bot er laget innen valgt antall partier.
        // Av i A/B-test: der styres tiden av «Hvor lenge skal treningen gå?», og sikkerhetsstoppen teller ny bot i ett løp.
        const sessSafe = runSessionRef.current;
        if (
          !ab &&
          sessSafe &&
          lab.totalTrainingGames - sessSafe.gamesAtLastNewBot >= sessSafe.safetyStopGames
        ) {
          cancelled = true;
          runSessionRef.current = null;
          const safeText = `Sikkerhetsstopp: ingen ny bot etter ${sessSafe.safetyStopGames.toLocaleString(
            'nb-NO'
          )} partier. ${sessSafe.made.length} av ${sessSafe.target} nye botter ble laget.`;
          setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
          setRunMessage({ tone: 'warning', text: safeText });
          persistStopState('games_limit', safeText);
          return;
        }

        // Tidsstopp (plan 018): sjekkes etter hvert fullførte parti, før neste parti starter
        const sessTime = runSessionRef.current;
        if (sessTime && sessTime.endAtMs !== null) {
          const nowWall = Date.now();
          const timeUp = timeUpReason(sessTime.endAtMs, lastWallCheck, nowWall);
          lastWallCheck = nowWall;
          if (timeUp) {
            cancelled = true;
            runSessionRef.current = null;
            if (ab) {
              finishAbRun(
                `A/B-testen er ferdig: ${sessTime.timeUpText} gikk ut${
                  timeUp === 'slept' ? ' · Tiden gikk ut mens maskinen sov' : ''
                }. Begge løp er stoppet og lagret.`,
                timeUp === 'slept' ? 'warning' : 'success'
              );
              return;
            }
            const timeDoneText = `Treningen er ferdig: ${sessTime.timeUpText} gikk ut · ${countNewBotsText(
              sessTime.made.length
            )} · ${(lab.totalTrainingGames - sessTime.startGames).toLocaleString(
              'nb-NO'
            )} partier${timeUp === 'slept' ? ' · Tiden gikk ut mens maskinen sov' : ''}`;
            setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
            setRunMessage({ tone: timeUp === 'slept' ? 'warning' : 'success', text: timeDoneText });
            persistStopState('time_limit', timeDoneText);
            return;
          }
        }

        // Sjekk stoppbetingelse 2: Etter angitt antall treningspartier
        if (cond.stopByGamesEnabled && lab.totalTrainingGames >= cond.maxTrainingGames) {
          cancelled = true;
          const incCount = lab.getIncompleteBlockSnapshots().length;
          persistStopState(
            'games_limit',
            `Antall treningspartier nådd (${lab.totalTrainingGames} / ${
              cond.maxTrainingGames
            } partier). ${
              incCount > 0
                ? 'Pågående ufullført måleblokk er merket som ufullført og gir ikke opprykk.'
                : ''
            }`
          );
          return;
        }

        // Sjekk stoppbetingelse 1: Etter angitt treningstid
        if (
          cond.stopByTimeEnabled &&
          lab.elapsedTrainingMs >= cond.maxTrainingTimeSec * 1000
        ) {
          cancelled = true;
          const incCount = lab.getIncompleteBlockSnapshots().length;
          persistStopState(
            'time_limit',
            `Treningstid nådd (${(lab.elapsedTrainingMs / 1000).toFixed(1)} s / ${
              cond.maxTrainingTimeSec
            } s). ${
              incCount > 0
                ? 'Pågående ufullført måleblokk er merket som ufullført og gir ikke opprykk.'
                : ''
            }`
          );
          return;
        }

        if (performance.now() - tStart > 28) {
          break;
        }
      }

      const now = performance.now();
      const elapsedSec = (now - lastTime) / 1000;
      if (elapsedSec >= 0.4) {
        lab.gamesPerSecond = gamesInWindow / elapsedSec;
        gamesInWindow = 0;
        lastTime = now;
      }

      setUiTick((t) => t + 1);
      if (!cancelled) {
        setTimeout(stepLoop, 8);
      }
    };

    const timerId = setTimeout(stepLoop, 8);
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [
    status,
    gamesPerBatchFrame,
    paramDraft,
    stopDraft,
    persistStopState,
    showTemporaryToast,
    finishAbRun,
    refreshAbTournamentBots,
  ]);

  const handleStartTraining = async () => {
    if (isRunning) return;
    const startBot = d0BotsNewestFirst.find((b) => b.id === effectiveStartBotId) || null;
    const opponentBot = d0BotsNewestFirst.find((b) => b.id === effectiveOpponentBotId) || startBot;
    if (!startBot || !opponentBot) {
      showTemporaryToast('Fant ingen D0-bot å trene fra.');
      return;
    }
    const abMode = teacherChoice === 'ab';
    if (abMode && !isTimedMode(durationCfg)) {
      showTemporaryToast('A/B-test krever en tidsgrense under «Hvor lenge skal treningen gå?».');
      return;
    }
    // Sett kandidat og motstander først, hvis de er endret i konfigurasjonen
    if (
      startBot.id !== selectedCandidateSourceBotId ||
      opponentBot.id !== selectedFrozenOpponentBotId
    ) {
      await handleConfigureCandidateAndFrozenFromBots(startBot.id, opponentBot.id, {
        persist: !abMode,
      });
    }

    const lab = labRef.current;
    applyTrainerOptions(lab);
    // A/B-test: begge løp starter fra samme startpunkt. Standardmodus berører ikke kontrolleren.
    setAbFinalSummary(null);
    abActiveRef.current = false;
    if (abMode) {
      const sharedStart = lab.serializeCheckpoint(30000);
      const sharedExtras = lab.serializeRunExtras();
      abSharedStartRef.current = { start: sharedStart, extras: sharedExtras };
      const ctrl = new ABRunController(lab, { switchEveryMs: Math.max(1, abSwitchMinDraft) * 60000 });
      ctrl.init(sharedStart, abRunOptions.A, abRunOptions.B);
      abControllerRef.current = ctrl;
      abActiveRef.current = true;
      abLastSaveMsRef.current = Date.now();
    } else {
      abControllerRef.current = null;
      abSharedStartRef.current = null;
    }
    const nextParams = { ...paramDraft };
    const nextStop: RunStopConditions = {
      ...stopDraft,
      stopOnThresholdPassed: false,
      stopByGamesEnabled: false,
      stopByTimeEnabled: false,
    };
    setStopDraft(nextStop);
    lab.params = nextParams;
    lab.stopConditions = nextStop;
    lab.markRunStarted();

    const startedAtMs = Date.now();
    const startGames = lab.totalTrainingGames;
    const endAtMs = computeEndAtMs(durationCfg, startedAtMs);
    const alsoStopOnCount = durationCfg.alsoStopOnCount;
    runSessionRef.current = {
      target: targetNewBots,
      safetyStopGames,
      made: [],
      gamesAtLastNewBot: startGames,
      startGames,
      startedAtMs,
      endAtMs,
      alsoStopOnCount,
      timeUpText: describeTimeUp(durationCfg),
    };
    setRunInfo({
      target: targetNewBots,
      startedAtMs,
      endedAtMs: null,
      startGames,
      endAtMs,
      alsoStopOnCount,
    });
    setNewBotsThisRun([]);
    setRunMessage({
      tone: 'info',
      text:
        endAtMs !== null
          ? `Treningen er i gang. Den stopper ${formatClock(endAtMs)}${
              alsoStopOnCount ? ` eller når ${countNewBotsText(targetNewBots)} er laget` : ''
            }.`
          : `Treningen er i gang. Den lager ${countNewBotsText(targetNewBots)}.`,
    });
    setStatus('running');
    setUiTick((t) => t + 1);
  };

  const handleManualStopRun = () => {
    const lab = labRef.current;
    const incBlk = lab.candidate.currentBlock;
    const incDecided = incBlk.wins + incBlk.losses;
    const incTotal = incDecided + incBlk.draws;
    persistStopState(
      'manual_stop',
      `Stoppet kontrollert med «Stopp trening» ved ${lab.totalTrainingGames} partier (${(
        lab.elapsedTrainingMs / 1000
      ).toFixed(1)} s). ${
        incTotal > 0
          ? `Ufullført måleblokk mot ${incBlk.referenceId} (${incDecided}/${lab.params.decidedGamesPerBlock} avgjorte, +${incBlk.draws} remiser) er beholdt.`
          : ''
      }`
    );
  };

  const handleStopTraining = () => {
    if (abActiveRef.current && abControllerRef.current) {
      finishAbRun(
        'A/B-testen ble stoppet med «Stopp». Begge løp er lagret. Standardlagringen (checkpoint_current) er ikke endret.',
        'info'
      );
      return;
    }
    const sess = runSessionRef.current;
    const madeCount = sess ? sess.made.length : newBotsThisRun.length;
    runSessionRef.current = null;
    setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
    handleManualStopRun();
    setRunMessage({
      tone: 'info',
      text: `Treningen ble stoppet. ${madeCount} nye ${
        madeCount === 1 ? 'bot' : 'botter'
      } fra denne treningen er beholdt.`,
    });
  };

  const handleOpenFullGenerationHistory = () => {
    setLabMainWorkspaceTab('complete_table_and_history');
    setActiveSubTab('references');
    setTimeout(() => {
      botListSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleStartNewExperiment = async () => {
    setStatus('stopped');
    const design =
      LAB_DESIGN_OPTIONS.find((o) => o.setup.featureSet === designDraft) ?? LAB_DESIGN_OPTIONS[0];
    const freshLab = createLabForSetup(seedDraft, paramDraft, stopDraft, design.setup);
    labRef.current = freshLab;
    abControllerRef.current = null;
    abActiveRef.current = false;
    abSharedStartRef.current = null;
    applyTrainerOptions(freshLab);
    setNewExperimentOpen(false);
    setConfirmReset(false);
    setInspectedGenId(null);
    setInspectedBlockId(null);
    setInspectedChartPoint(null);
    setHeadToHeadResult(null);
    setSessionStagedRefIds([]);
    try {
      const syncRes = await saveCompleteLabStateAndSyncFirestore(freshLab, 15000);
      if (syncRes.firestoreSynced) {
        setFirestoreSyncedCount(syncRes.syncedGenerationsCount);
      }
      const meta = await getCheckpointMetadataFromIDB();
      setCheckpointMeta(meta);
    } catch {
      // Ignore IDB errors
    }
    setUiTick((t) => t + 1);
    showTemporaryToast(
      `Ny trening (${freshLab.runId}, ${labSetupLabel(design.setup)}) opprettet med nye tilfeldige vekter (seed=${seedDraft}): Startmodellen er frosset som ${displayBotTag(labStartModelRefId(design.setup))}.`
    );
  };

  const handleSaveCheckpoint = async (downloadJson: boolean) => {
    const lab = labRef.current;
    const resSync = await saveCompleteLabStateAndSyncFirestore(
      lab,
      downloadJson ? 15000 : 35000
    );
    if (resSync.firestoreSynced) {
      setFirestoreSyncedCount(resSync.syncedGenerationsCount);
    }
    const meta = await getCheckpointMetadataFromIDB();
    setCheckpointMeta(meta);
    setSaveConfirmationBanner({
      title: `Lagring bekreftet kl. ${formatIsoTimestamp(resSync.savedAt)}`,
      detail: `Komplett treningstilstand (${lab.totalTrainingGames} partier, ${
        lab.candidate.optimizerSteps
      } optimizer-steg, pågående måleblokk mot ${
        lab.candidate.currentBlock.referenceId
      }) er lagret i IndexedDB${
        resSync.firestoreSynced ? ' og synkronisert til Firestore' : ''
      }.`,
      savedAtIso: resSync.savedAt,
      firestoreSynced: resSync.firestoreSynced,
    });
    setUiTick((t) => t + 1);
    if (downloadJson) {
      const ckpt = lab.serializeCheckpoint(15000);
      downloadCheckpointFile(ckpt);
      showTemporaryToast(
        'Checkpoint lagret i IndexedDB, synkronisert til Firestore og lastet ned som .json-fil.'
      );
    } else {
      showTemporaryToast('Checkpoint lagret i IndexedDB og metadata synkronisert til Firestore.');
    }
  };

  const handleRestoreFromIDB = async (slot: 'current' | 'previous') => {
    setStatus('stopped');
    const ckpt = await loadCheckpointFromIDB(slot);
    if (!ckpt) {
      showTemporaryToast('Fant ingen gyldig checkpoint i valgt spor.');
      return;
    }
    adoptLabForCheckpoint(ckpt);
    labRef.current.restoreCheckpoint(ckpt);
    applyTrainerOptions(labRef.current);
    setParamDraft({ ...labRef.current.params });
    setStopDraft({ ...labRef.current.stopConditions });
    setSeedDraft(ckpt.seed);
    setUiTick((t) => t + 1);
    showTemporaryToast(
      `Lastet inn checkpoint (${ckpt.runId || 'kjøring'}, ${
        ckpt.totalTrainingGames
      } partier, aktiv frossen referanse ${displayBotTag(labRef.current.getActiveReference().refId)}). Klikk «Fortsett kjøring» for å trene videre.`
    );
  };

  const handleRestoreFromStopPoint = async (stopPointId: string) => {
    setStatus('stopped');
    const ckpt = await loadStopPointCheckpointFromIDB(stopPointId);
    if (!ckpt) {
      showTemporaryToast('Fant ingen lagret treningstilstand for dette stopp-punktet i IndexedDB.');
      return;
    }
    adoptLabForCheckpoint(ckpt);
    labRef.current.restoreCheckpoint(ckpt);
    applyTrainerOptions(labRef.current);
    setParamDraft({ ...labRef.current.params });
    setStopDraft({ ...labRef.current.stopConditions });
    setSeedDraft(ckpt.seed);
    setUiTick((t) => t + 1);
    showTemporaryToast(
      `Gjenopprettet modell og treningstilstand fra stopp-punkt ${stopPointId} (${ckpt.totalTrainingGames} partier, aktiv referanse ${displayBotTag(labRef.current.getActiveReference().refId)}).`
    );
  };

  const handleDownloadStopPointJson = async (stopPointId: string) => {
    const ckpt = await loadStopPointCheckpointFromIDB(stopPointId);
    if (!ckpt) {
      showTemporaryToast('Fant ingen lagret checkpoint for dette stopp-punktet.');
      return;
    }
    downloadCheckpointFile(ckpt);
    showTemporaryToast(`Lastet ned modell- og treningstilstand (.json) for ${stopPointId}.`);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result)) as SerializedLabCheckpoint;
        if (!parsed || !parsed.candidate || !Array.isArray(parsed.references)) {
          showTemporaryToast('Ugyldig checkpoint-filformat.');
          return;
        }
        setStatus('stopped');
        adoptLabForCheckpoint(parsed);
        labRef.current.restoreCheckpoint(parsed);
        applyTrainerOptions(labRef.current);
        setParamDraft({ ...labRef.current.params });
        setStopDraft({ ...labRef.current.stopConditions });
        setSeedDraft(parsed.seed);
        setUiTick((t) => t + 1);
        showTemporaryToast(
          `Checkpoint importert fra fil (${parsed.totalTrainingGames} treningspartier).`
        );
      } catch {
        showTemporaryToast('Kunne ikke lese checkpoint-filen.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunVerificationSuite = async () => {
    setIsRunningTests(true);
    setActiveSubTab('verification');
    setTimeout(async () => {
      const results = await runAllVerificationTests();
      setVerificationResults(results);
      setIsRunningTests(false);
    }, 30);
  };

  const handleRunHeadToHeadMatch = () => {
    const lab = labRef.current;
    const modelA = lab.references.find((r) => r.refId === matchModelAId) || lab.references[0];
    const modelB = lab.references.find((r) => r.refId === matchModelBId) || lab.references[0];
    const res = lab.playGenerationVsGenerationMatch(modelA, modelB, lab.params.decidedGamesPerBlock);
    setHeadToHeadResult({
      modelAId: modelA.refId,
      modelBId: modelB.refId,
      ...res,
    });
  };

  const computeOpponentMove = useCallback(
    (
      opponentId: string,
      state: State5x5
    ): {
      move: Move5x5;
      nextState: State5x5;
      candidates: { notation: string; score: number; isSelected: boolean }[];
    } => {
      const lab = labRef.current;
      const rng = new SeededRandom(Date.now());

      if (opponentId === 'kandidat') {
        const sel = lab.candidate.selectMoveOnePly(state, 0.0, rng, true);
        return {
          move: sel.move,
          nextState: sel.nextState,
          candidates: sel.candidates.map((c) => ({
            notation: c.moveNotation,
            score: c.valueFromMoverPerspective,
            isSelected: c.isSelected,
          })),
        };
      }

      const genModel =
        lab.references.find((r) => r.refId === opponentId) || lab.references[0];
      const net = createNetForFeatureSet(lab.featureSet, rng);
      net.restoreWeights(genModel.weights);
      const temp = new Float32Array(FEATURE_SET_DIMS.D);
      const sel = selectMoveForFrozenModel(state, genModel, net, rng, temp);

      const legal = generateLegalMoves(state);
      const cands = legal
        .map((m) => {
          const next = applyMove5x5(state, m);
          const sVal = next.isTerminal
            ? next.terminalWinner === state.turn
              ? 1.0
              : 0.0
            : -valueForNetOnState(next, net, temp);
          return {
            notation: formatMove5x5(m),
            score: sVal,
            isSelected:
              m.from === sel.move.from &&
              m.to === sel.move.to &&
              m.promotion === sel.move.promotion,
          };
        })
        .sort((a, b) => b.score - a.score);

      return {
        move: sel.move,
        nextState: sel.nextState,
        candidates: cands,
      };
    },
    []
  );

  const startNewInteractiveGame = useCallback(
    (opponentId: string, playerColor: 1 | -1, scrollToBoard: boolean = false) => {
      setLabMainWorkspaceTab('active_workflow');
      setBoardMode('human_vs_model');
      setSelectedOpponentId(opponentId);
      setHumanColor(playerColor);
      const init = createInitial5x5State();
      setInteractiveState(init);
      setSelectedSquare(null);
      setPendingPromotionMoves(null);
      setInteractiveMoveHistory([]);
      setBotLastThinkingMoves([]);

      if (playerColor === -1) {
        const reply = computeOpponentMove(opponentId, init);
        setInteractiveState(reply.nextState);
        setInteractiveMoveHistory([formatMove5x5(reply.move)]);
        setBotLastThinkingMoves(reply.candidates);
      }

      if (scrollToBoard) {
        setTimeout(() => {
          boardSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 40);
      }
    },
    [computeOpponentMove]
  );

  const executeHumanMoveOn5x5 = (move: Move5x5) => {
    const afterHuman = applyMove5x5(interactiveState, move);
    const updatedHist = [...interactiveMoveHistory, formatMove5x5(move)];
    setSelectedSquare(null);
    setPendingPromotionMoves(null);

    if (afterHuman.isTerminal) {
      labRef.current.recordHumanGamePlayedAgainst(selectedOpponentId);
      setInteractiveState(afterHuman);
      setInteractiveMoveHistory(updatedHist);
      setUiTick((t) => t + 1);
      return;
    }

    const reply = computeOpponentMove(selectedOpponentId, afterHuman);
    if (reply.nextState.isTerminal) {
      labRef.current.recordHumanGamePlayedAgainst(selectedOpponentId);
      setUiTick((t) => t + 1);
    }
    setInteractiveState(reply.nextState);
    setInteractiveMoveHistory([...updatedHist, formatMove5x5(reply.move)]);
    setBotLastThinkingMoves(reply.candidates);
  };

  const handleSquareClick5x5 = (sqIdx: number) => {
    if (boardMode !== 'human_vs_model') return;
    if (interactiveState.isTerminal || interactiveState.turn !== humanColor) return;

    const legalMoves = generateLegalMoves(interactiveState);

    if (selectedSquare !== null) {
      const matchingMoves = legalMoves.filter(
        (m) => m.from === selectedSquare && m.to === sqIdx
      );
      if (matchingMoves.length === 1) {
        executeHumanMoveOn5x5(matchingMoves[0]);
        return;
      } else if (matchingMoves.length > 1) {
        setPendingPromotionMoves(matchingMoves);
        return;
      }
    }

    const piece = interactiveState.board[sqIdx];
    if (piece * humanColor > 0) {
      setSelectedSquare(sqIdx);
      setPendingPromotionMoves(null);
    } else {
      setSelectedSquare(null);
      setPendingPromotionMoves(null);
    }
  };

  const lab = labRef.current;
  void uiTick;
  const candidate = lab.candidate;
  const activeRef = lab.getActiveReference();
  const memStats = lab.getEstimatedMemoryUsageMB();
  const isRunning = status === 'running';
  const labSetupNow: LabSetup = { featureSet: lab.featureSet, refIdPrefix: lab.refIdPrefix };

  // Bots sorted by calibrated tournament/profile rating (highest first) for selecting Candidate & Frozen Reference
  // 6×6- og 8×8-hjerner trenes ikke i 5×5-laben, så de tas ikke med som startbot, motstander eller kandidatkilde
  const botsSortedByRatingDesc = useMemo(
    () => buildSortedBotPool(lab, labTournamentBots).filter((b) => getBotBrainFormat(b) === '5x5'),
    [labTournamentBots, lab, uiTick]
  );

  // Botene som kan velges som utgangspunkt, kandidat og motstander: bare samme inntakssett som labben.
  // Hele botlisten (botsSortedByRatingDesc) beholdes for tabell og synk, så andre sett ikke fjernes.
  const labBotsSorted = useMemo(
    () => startBotFilter(botsSortedByRatingDesc, lab.featureSet),
    [botsSortedByRatingDesc, lab.featureSet]
  );
  const highestRatedLabBot = labBotsSorted[0] || null;

  // Konfigurasjon: D0-botter, nyeste (høyest generasjon) først. Standard utgangspunkt = nyeste.
  const d0BotsNewestFirst = useMemo(
    () =>
      labBotsSorted
        .filter((b) => getBotSearchDepth(b) === 0)
        .sort((a, b) => b.generationIndex - a.generationIndex),
    [labBotsSorted]
  );
  const newestD0Bot = d0BotsNewestFirst[0] || null;
  // Valgt bot som ikke finnes i labens liste (for eksempel fra det andre settet) faller tilbake til nyeste
  const effectiveStartBotId =
    (d0BotsNewestFirst.some((b) => b.id === trainStartBotId) ? trainStartBotId : newestD0Bot?.id) || '';
  const effectiveOpponentBotId =
    (d0BotsNewestFirst.some((b) => b.id === trainOpponentBotId) ? trainOpponentBotId : '') ||
    effectiveStartBotId;
  const startBotObj = d0BotsNewestFirst.find((b) => b.id === effectiveStartBotId) || null;
  const opponentBotObj = d0BotsNewestFirst.find((b) => b.id === effectiveOpponentBotId) || null;
  // Oppsummeringslinjen (kort 9). Generasjon etter tid viser minutter, og læremodus står i klartekst (som i 6×6).
  const summaryGenerationText5 =
    generationModeChoice === 'time'
      ? `ny generasjon hver ${String(genMinutesDraft).replace('.', ',')} min${
          teacherChoice === 'every_n' || (teacherChoice === 'ab' && abBChoice === 'every_n')
            ? ` (lærergenerasjoner ${String(teacherGenMinutesDraft).replace('.', ',')} min)`
            : ''
        }`
      : `ny bot ved ≥ ${Math.round(paramDraft.promotionWinRateThreshold * 100)} % av ${
          paramDraft.decidedGamesPerBlock
        } avgjorte partier`;
  const summaryTeacherText5 =
    teacherChoice === 'off'
      ? ''
      : teacherChoice === 'all'
      ? ' · D1 som lærer i alle generasjoner'
      : teacherChoice === 'every_n'
      ? ` · D1 som lærer i hver ${trainerOptions.learning.teacherEveryN}. generasjon`
      : ' · A/B-test: A som i dag mot B med D1-lærer';
  // I A/B-test er sikkerhetsstoppen av (tiden styrer), så den står ikke i linjen
  const summaryRuleText5 = `${summaryGenerationText5}${summaryTeacherText5}${
    teacherChoice === 'ab'
      ? ''
      : ` · sikkerhetsstopp etter ${safetyStopGames.toLocaleString('nb-NO')} partier uten ny bot`
  }`;
  const summaryLine5 = `Trener videre fra ${displayBotTag(startBotObj?.mTag ?? '—')} mot ${displayBotTag(
    opponentBotObj?.mTag ?? '—'
  )} · D0 · ${summarizeRunGoal(durationCfg, targetNewBots)} · ${summaryRuleText5}`;
  // A/B-panelet: live under treningen, og oppsummering etter stopp (til neste Start)
  const abSummaryShown: ABRunSummary | null =
    isRunning && abControllerRef.current ? abControllerRef.current.getSummary() : abFinalSummary;
  const showLiveBoard = trainViewMode === 'partiene' || boardMode === 'human_vs_model';
  const runMadeCount = newBotsThisRun.length;
  const runEndMs = runInfo ? (runInfo.endedAtMs ?? Date.now()) : 0;
  // Tidsmodus (plan 018): gjenstående tid og om antall nye botter er en stoppbetingelse
  const runCountStopActive = runInfo ? runInfo.endAtMs === null || runInfo.alsoStopOnCount : true;
  const runTimeLeftMs = runInfo && runInfo.endAtMs !== null ? runInfo.endAtMs - Date.now() : null;
  const runTimeFraction =
    runInfo && runInfo.endAtMs !== null
      ? Math.min(
          1,
          Math.max(0, (Date.now() - runInfo.startedAtMs) / Math.max(1, runInfo.endAtMs - runInfo.startedAtMs))
        )
      : 0;
  const runTimeFinished =
    runInfo !== null &&
    runInfo.endAtMs !== null &&
    runInfo.endedAtMs !== null &&
    runInfo.endedAtMs >= runInfo.endAtMs;

  useEffect(() => {
    if (highestRatedLabBot) {
      setSelectedCandidateSourceBotId((prev) => prev || highestRatedLabBot.id);
      setSelectedFrozenOpponentBotId((prev) => prev || highestRatedLabBot.id);
    }
  }, [highestRatedLabBot]);

  const handleConfigureCandidateAndFrozenFromBots = useCallback(
    async (candBotId: string, oppBotId: string, opts?: { persist?: boolean }) => {
      const candBot = labBotsSorted.find((b) => b.id === candBotId) || highestRatedLabBot;
      const oppBot = labBotsSorted.find((b) => b.id === oppBotId) || candBot || highestRatedLabBot;
      if (!candBot || !oppBot) return;

      setStatus('stopped');
      setLabMainWorkspaceTab('active_workflow');
      labRef.current.configureCandidateAndFrozenOpponentFromBots(candBot, oppBot);
      setSelectedCandidateSourceBotId(candBot.id);
      setSelectedFrozenOpponentBotId(oppBot.id);

      // I A/B-test skrives ikke checkpoint_current (opp-setupen lagres bare som vanlig når persist er på)
      if (opts?.persist !== false) {
        try {
          const ckpt = labRef.current.serializeCheckpoint(25000);
          await saveAtomicCheckpointToIDB(ckpt);
          const meta = await getCheckpointMetadataFromIDB();
          setCheckpointMeta(meta);
        } catch {
          // ignore
        }
      }

      setUiTick((t) => t + 1);
      showTemporaryToast(
        `Satt opp for videre trening: Kandidat = ${displayBotTag(candBot.mTag)} (${candBot.initialLabElo} Elo) · Frossen motstander = ${displayBotTag(oppBot.mTag)} (${oppBot.initialLabElo} Elo). Klikk «Start» for å trene!`
      );
    },
    [labBotsSorted, highestRatedLabBot, showTemporaryToast]
  );

  // Consume incoming pendingTrainingSetup from TournamentView or LabBotsManagerView
  useEffect(() => {
    if (!pendingTrainingSetup || labBotsSorted.length === 0) return;
    handleConfigureCandidateAndFrozenFromBots(
      pendingTrainingSetup.candidateBotId,
      pendingTrainingSetup.frozenOpponentBotId
    );
    if (onConsumePendingTrainingSetup) {
      onConsumePendingTrainingSetup();
    }
  }, [
    pendingTrainingSetup,
    labBotsSorted.length,
    handleConfigureCandidateAndFrozenFromBots,
    onConsumePendingTrainingSetup,
  ]);

  // Tabell 3: Treningsmengde fra 50 % til 60 % per referansegenerasjon (M0, M1, M2...)
  const effort50To60Rows = useMemo(() => {
    return lab.computeTrainingEffort50To60Table(isRunning);
  }, [lab, isRunning, uiTick]);

  // Fullstendig liste over lagrede AI-versjoner og generasjoner (Lærende kandidat + M0, M1, M2 ...)
  const savedBotGenerationsList: SavedBotGenerationEntry[] = useMemo(() => {
    return lab.getSavedBotsAndGenerationsList(customEloConfig);
  }, [lab, customEloConfig, uiTick]);

  // Sortert liste etter M-nummer (M0 -> M1 -> M2 ... -> M{N}-Kandidat) eller etter estimert Elo
  const sortedMVersionList: SavedBotGenerationEntry[] = useMemo(() => {
    const copy = [...savedBotGenerationsList];
    if (mVersionSortOrder === 'elo_desc') {
      return copy.sort((a, b) => {
        if (b.estimatedSimElo !== a.estimatedSimElo) {
          return b.estimatedSimElo - a.estimatedSimElo;
        }
        return b.mIndex - a.mIndex;
      });
    }
    return copy.sort((a, b) => a.mIndex - b.mIndex);
  }, [savedBotGenerationsList, mVersionSortOrder]);

  // Tabell over M0, M1, M2 ... med dato passert, totalt antall spilte partier per generasjon, gjennomsnittlig seiersandel og oppnådd rating
  const generationSummaryRows: GenerationSummaryTableRow[] = useMemo(() => {
    const rows = lab.computeGenerationSummaryTable(customEloConfig);
    if (mVersionSortOrder === 'elo_desc') {
      return [...rows].sort((a, b) => {
        if (b.achievedRating !== a.achievedRating) {
          return b.achievedRating - a.achievedRating;
        }
        return b.mIndex - a.mIndex;
      });
    }
    return rows;
  }, [lab, customEloConfig, mVersionSortOrder, uiTick]);

  // Interaktiv simulerings-kalkulator resultat mot valgt referanse-M-versjon
  const selectedCalcRefEntry: SavedBotGenerationEntry = useMemo(() => {
    return (
      savedBotGenerationsList.find((e) => e.botKey === calcRefBotKey) ||
      savedBotGenerationsList.find((e) => e.botKey === 'M0') ||
      savedBotGenerationsList[0]
    );
  }, [savedBotGenerationsList, calcRefBotKey]);

  const interactiveCalcResult = useMemo(() => {
    return calculateCustomSimulationElo(
      selectedCalcRefEntry ? selectedCalcRefEntry.estimatedSimElo : customEloConfig.m0AnchorElo,
      calcWins,
      calcLosses,
      calcDraws,
      customEloConfig,
      lab.params.promotionWinRateThreshold
    );
  }, [
    selectedCalcRefEntry,
    customEloConfig,
    calcWins,
    calcLosses,
    calcDraws,
    lab.params.promotionWinRateThreshold,
  ]);

  // Sanntids V(s)-distribusjon for de siste 1000 stillingene (Live Metric Dashboard)
  const liveValueDistSnapshot = useMemo(() => {
    return lab.getLiveValueDistributionSnapshot(metricPerspective, metricPhaseFilter);
  }, [lab, metricPerspective, metricPhaseFilter, uiTick]);

  const handleRefreshValueDistributionSample = useCallback(() => {
    labRef.current.refreshValueDistributionSample();
    setUiTick((t) => t + 1);
    showTemporaryToast(
      'Re-evaluerte 1000 representative 5×5-stillinger med kandidatens nåværende verdinettverk V(s).'
    );
  }, [showTemporaryToast]);

  const selectedOpponentEntry: SavedBotGenerationEntry = useMemo(() => {
    return (
      savedBotGenerationsList.find((e) => e.botKey === selectedOpponentId) ||
      savedBotGenerationsList[0]
    );
  }, [savedBotGenerationsList, selectedOpponentId]);

  // Ufullførte måleblokker (merkes som ufullført og gir ikke opprykk)
  const incompleteBlockSnapshots = useMemo(() => {
    return lab.getIncompleteBlockSnapshots();
  }, [lab, uiTick]);

  // Kombinert blokkliste (inkludert ufullført blokk ved stopp)
  const allBlockRowsIncludingIncomplete = useMemo(() => {
    const combined = [...lab.blockLog, ...(status === 'stopped' ? incompleteBlockSnapshots : [])];
    return combined
      .filter((r) => (filterRefId === 'ALL' ? true : r.referenceId === filterRefId))
      .slice()
      .reverse();
  }, [lab.blockLog, incompleteBlockSnapshots, status, filterRefId, uiTick]);

  const inspectedBlockRow: BlockMeasurementRow | null = useMemo(() => {
    if (!inspectedBlockId) return null;
    return (
      lab.blockLog.find((r) => r.id === inspectedBlockId) ||
      incompleteBlockSnapshots.find((r) => r.id === inspectedBlockId) ||
      null
    );
  }, [inspectedBlockId, lab.blockLog, incompleteBlockSnapshots, uiTick]);

  const displayedState: State5x5 =
    boardMode === 'human_vs_model'
      ? interactiveState
      : lab.latestLiveSnapshot?.state || createInitial5x5State();

  const displayedCandidates = useMemo(() => {
    if (boardMode === 'human_vs_model') {
      return botLastThinkingMoves;
    }
    if (lab.latestLiveSnapshot?.topCandidates && lab.latestLiveSnapshot.topCandidates.length > 0) {
      return lab.latestLiveSnapshot.topCandidates.map((c) => ({
        notation: c.moveNotation,
        score: c.valueFromMoverPerspective,
        isSelected: c.isSelected,
      }));
    }
    const legal = generateLegalMoves(displayedState);
    const temp = new Float32Array(FEATURE_SET_DIMS.D);
    return legal
      .map((m) => {
        const next = applyMove5x5(displayedState, m);
        const s = next.isTerminal
          ? next.terminalWinner === displayedState.turn
            ? 1.0
            : 0.0
          : -valueForNetOnState(next, candidate.onlineNet, temp);
        return {
          notation: formatMove5x5(m),
          score: s,
          isSelected: false,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
  }, [boardMode, botLastThinkingMoves, lab, candidate, displayedState, uiTick]);

  const legalTargetsFromSelected = useMemo(() => {
    if (boardMode !== 'human_vs_model' || selectedSquare === null) return new Set<number>();
    const moves = generateLegalMoves(interactiveState).filter((m) => m.from === selectedSquare);
    return new Set(moves.map((m) => m.to));
  }, [boardMode, selectedSquare, interactiveState]);

  const inspectedGeneration: FrozenGenerationModel | null = useMemo(() => {
    if (!inspectedGenId) return null;
    return lab.references.find((r) => r.refId === inspectedGenId) || null;
  }, [inspectedGenId, lab.references, uiTick]);

  const blk = candidate.currentBlock;
  const liveDecided = blk.wins + blk.losses;
  const liveTotal = blk.wins + blk.losses + blk.draws;
  const liveWinRate = liveDecided > 0 ? blk.wins / liveDecided : 0;
  const blockProgressPct = Math.min(
    100,
    (liveDecided / Math.max(1, lab.params.decidedGamesPerBlock)) * 100
  );
  const latestBlock = lab.blockLog.length > 0 ? lab.blockLog[lab.blockLog.length - 1] : null;

  // Nye frosne versjoner i denne økten (Staging-liste ved >= 60 % seier), sortert med nyeste frosne øverst
  const stagedFrozenGenerations = useMemo(() => {
    const uncommittedOrSession = lab.references.filter(
      (r) => !r.isStartModel && (!committedRefIds.includes(r.refId) || sessionStagedRefIds.includes(r.refId))
    );
    return [...uncommittedOrSession].sort((a, b) => b.generationNumber - a.generationNumber);
  }, [lab.references, committedRefIds, sessionStagedRefIds, uiTick]);

  const handleCommitStagedVersionsToCompleteTable = useCallback(
    async (refIdsToCommit: string[]) => {
      if (refIdsToCommit.length === 0) return;
      const nextCommitted = Array.from(new Set([...committedRefIds, ...refIdsToCommit]));
      setCommittedRefIds(nextCommitted);
      try {
        localStorage.setItem(
          'avachess_neural_lab_committed_ref_ids_v1',
          JSON.stringify(nextCommitted)
        );
      } catch {
        // ignore
      }

      setSessionStagedRefIds((prev) => prev.filter((id) => !refIdsToCommit.includes(id)));

      // Bygges fra laben selv, slik at nyeste frosne versjon alltid er med
      const updatedPool = buildSortedBotPool(labRef.current, labTournamentBots);
      try {
        await saveTournamentBotsToIDB(updatedPool);
        await saveCompleteLabStateAndSyncFirestore(labRef.current, 25000);
      } catch {
        // ignore
      }
      if (onUpdateTournamentBots) {
        onUpdateTournamentBots(updatedPool, localSelectedBotIds);
      }
      setUiTick((t) => t + 1);
      showTemporaryToast(
        `Lagret ${refIdsToCommit.length === 1 ? 'ny bot' : `${refIdsToCommit.length} nye botter`} (${refIdsToCommit.join(
          ', '
        )}) i Treningsbotter.`
      );
    },
    [
      committedRefIds,
      labTournamentBots,
      onUpdateTournamentBots,
      localSelectedBotIds,
      showTemporaryToast,
    ]
  );
  // Treningsløkken kaller alltid den nyeste versjonen av denne funksjonen (unngår utdaterte closures)
  commitRef.current = handleCommitStagedVersionsToCompleteTable;

  return (
    <div className="w-full max-w-[1600px] mx-auto px-3 sm:px-6 py-4 space-y-5 text-slate-100">
      {/* Status Toast */}
      {statusToast && (
        <div className="bg-sky-500/15 border border-sky-400/40 text-sky-200 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs font-medium shadow-lg">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
            <span>{statusToast}</span>
          </div>
          <button
            onClick={() => setStatusToast(null)}
            className="text-sky-300 hover:text-white text-[11px] ml-4"
          >
            Lukk
          </button>
        </div>
      )}

      {/* Save Confirmation & Auto-Restored Training State Banner */}
      {saveConfirmationBanner && (
        <div className="bg-emerald-500/15 border border-emerald-400/40 text-emerald-100 px-4 py-3 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs shadow-lg">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 font-bold text-emerald-300">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{saveConfirmationBanner.title}</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-[10px] font-mono text-emerald-200">
                {saveConfirmationBanner.firestoreSynced
                  ? `Firestore + IndexedDB (${firestoreSyncedCount || savedBotGenerationsList.length} modeller)`
                  : 'IndexedDB lagret'}
              </span>
            </div>
            <p className="text-[11px] text-slate-200 leading-relaxed">
              {saveConfirmationBanner.detail}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-[10px] text-emerald-300">
              Lagret: {formatFullDateTime(saveConfirmationBanner.savedAtIso)}
            </span>
            <button
              onClick={() => setSaveConfirmationBanner(null)}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-slate-200 text-[11px] cursor-pointer"
            >
              Skjul
            </button>
          </div>
        </div>
      )}

      {/* TOP WORKSPACE BAR (MONDAY.COM 2-FANE ARKITEKTUR) */}
      <div className="bg-[#111726]/95 border border-white/15 rounded-2xl p-3 sm:p-4 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLabMainWorkspaceTab('active_workflow')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              labMainWorkspaceTab === 'active_workflow'
                ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border border-white/10'
            }`}
          >
            <Play className="w-4 h-4 fill-current" />
            <span>1. Aktiv Trening (60 %-motor & Nye Frosne Versjoner)</span>
            {stagedFrozenGenerations.length > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                  labMainWorkspaceTab === 'active_workflow'
                    ? 'bg-slate-950 text-emerald-300'
                    : 'bg-emerald-500 text-slate-950'
                }`}
              >
                {stagedFrozenGenerations.length} ny
                {stagedFrozenGenerations.length === 1 ? '' : 'e'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setLabMainWorkspaceTab('complete_table_and_history')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              labMainWorkspaceTab === 'complete_table_and_history'
                ? 'bg-amber-400 text-slate-950 shadow-lg shadow-amber-400/25'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border border-white/10'
            }`}
          >
            <Trophy className="w-4 h-4" />
            <span>
              2. Komplett Tabell & Gamle Lister ({committedRefIds.length} lagrede · V(s) & Grafer)
            </span>
          </button>
        </div>

        {/* Status-indikatorer til høyre i toppbaren */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span
            className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1.5 ${
              status === 'running'
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                : 'bg-slate-900 border-white/10 text-slate-300'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status === 'running' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {status === 'running' ? 'TRENER NÅ' : 'KLAR / STOPPET'}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-sky-300">
            Motstander: <strong>{displayBotTag(activeRef.refId ?? '')}</strong>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-amber-300">
            Mål: <strong>&ge; {Math.round(lab.params.promotionWinRateThreshold * 100)} % seier</strong>
          </span>
          {isV2LabSetup(labSetupNow) && (
            <span className="px-2.5 py-1 rounded-lg bg-fuchsia-500/15 border border-fuchsia-400/40 text-fuchsia-200 font-bold">
              Design: {labSetupLabel(labSetupNow)}, startmodell {displayBotTag(labStartModelRefId(labSetupNow))}
            </span>
          )}
          <button
            type="button"
            onClick={() => setNewExperimentOpen((v) => !v)}
            disabled={isRunning}
            className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/15 text-slate-200 hover:text-white font-bold disabled:opacity-50 cursor-pointer"
          >
            Ny trening…
          </button>
        </div>
      </div>

      {/* =====================================================================
          HOVEDFANE 1: AKTIV TRENING (3-STEGS MONDAY.COM ARBEIDSFLYT)
         ===================================================================== */}
      {/* «Ny trening»-panel: design (inntakssett) og frø. Starter en ny trening i denne labben. */}
      {newExperimentOpen && (
        <div className="bg-slate-900/95 border border-fuchsia-400/40 rounded-2xl p-4 sm:p-5 shadow-xl space-y-3 text-xs">
          <div className="pb-2 border-b border-white/10">
            <h2 className="text-base font-bold text-white">Ny trening</h2>
            <p className="text-slate-400 mt-0.5">
              Velg design og frø, og start en ny trening fra nye tilfeldige vekter.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className="font-bold text-white">Design</span>
              <select
                value={designDraft}
                onChange={(e) => setDesignDraft(e.target.value as FeatureSetId)}
                className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-white"
              >
                {LAB_DESIGN_OPTIONS.map((o) => (
                  <option key={o.setup.featureSet} value={o.setup.featureSet}>
                    {o.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400">
                {LAB_DESIGN_OPTIONS.find((o) => o.setup.featureSet === designDraft)?.forklaring ?? ''}
              </p>
            </label>
            <label className="space-y-1.5">
              <span className="font-bold text-white">Frø</span>
              <input
                type="number"
                value={seedDraft}
                onChange={(e) => {
                  const v = Math.floor(Number(e.target.value));
                  if (Number.isFinite(v)) setSeedDraft(v);
                }}
                className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white"
              />
            </label>
          </div>
          {designDraft !== 'K' && (
            <div className="bg-amber-500/15 border border-amber-400/40 text-amber-100 rounded-xl px-3 py-2 leading-relaxed">
              Dette erstatter labens nåværende treningstilstand. Lagrede botter beholdes, og du kan alltid starte ny trening fra en lagret bot.
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleStartNewExperiment()}
              disabled={isRunning}
              className="px-3.5 py-2 rounded-xl bg-fuchsia-400 hover:bg-fuchsia-300 text-slate-950 font-bold disabled:opacity-50 cursor-pointer"
            >
              Start ny trening
            </button>
            <button
              type="button"
              onClick={() => setNewExperimentOpen(false)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 border border-white/15 text-slate-200 hover:text-white font-bold cursor-pointer"
            >
              Avbryt
            </button>
          </div>
        </div>
      )}

      {labMainWorkspaceTab === 'active_workflow' && (
        <div className="space-y-5">
          {/* KONFIGURASJON: ALT SOM STILLES INN FØR TRENINGEN STARTES */}
          <div className="bg-slate-900/95 border border-emerald-500/30 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
            <div className="pb-3 border-b border-white/10">
              <h2 className="text-base sm:text-lg font-bold text-white">Konfigurer treningen</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Still inn alt her og trykk Start. Treningen stopper av seg selv når ønsket antall nye botter er laget.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {/* 1. Utgangspunkt */}
              <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">1</span>
                  <span className="font-bold text-white">Utgangspunkt</span>
                </div>
                <p className="text-[11px] text-slate-400">Bot som trenes videre. Standard er den nyeste i rekken.</p>
                <select
                  value={effectiveStartBotId}
                  disabled={isRunning}
                  onChange={(e) => setTrainStartBotId(e.target.value)}
                  className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-xs text-white disabled:opacity-50"
                >
                  {d0BotsNewestFirst.map((b) => (
                    <option key={b.id} value={b.id}>
                      {displayBotTag(b.mTag)} · {b.optimizerSteps.toLocaleString('nb-NO')} steg
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Første motstander */}
              <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">2</span>
                  <span className="font-bold text-white">Første motstander</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Den frosne versjonen kandidaten må slå. Etter hver ny bot blir den nye versjonen neste motstander.
                </p>
                <select
                  value={effectiveOpponentBotId}
                  disabled={isRunning}
                  onChange={(e) => setTrainOpponentBotId(e.target.value)}
                  className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-xs text-white disabled:opacity-50"
                >
                  {d0BotsNewestFirst.map((b) => (
                    <option key={b.id} value={b.id}>
                      {displayBotTag(b.mTag)} · {b.optimizerSteps.toLocaleString('nb-NO')} steg
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Dybde D */}
              <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">3</span>
                  <span className="font-bold text-white">Dybde D</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold">D0</span>
                  <button
                    type="button"
                    disabled
                    className="px-3 py-1.5 rounded-lg bg-slate-800 border border-white/5 text-slate-500 cursor-not-allowed"
                  >
                    D1 · Kommer i egen plan
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">Kandidat og motstander trener alltid med samme D.</p>
              </div>

              {/* 4. Antall nye botter */}
              <div
                className={`bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2 ${
                  countIgnoredByTime ? 'opacity-50' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">4</span>
                  <span className="font-bold text-white">Antall nye botter</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[1, 3, 5, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={isRunning || countIgnoredByTime}
                      onClick={() => setTargetNewBots(n)}
                      className={`px-3.5 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                        targetNewBots === n
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-800 text-slate-200 border border-white/10'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400">
                  {countIgnoredByTime
                    ? 'Ignoreres når treningen går på tid. Kryss av «Stopp også …» under for å bruke den også.'
                    : 'Treningen stopper når så mange nye botter er laget.'}
                </p>
              </div>

              {/* 5. Hvor lenge treningen skal gå (plan 018) */}
              <TrainingDurationCard
                step={5}
                value={durationCfg}
                onChange={setDurationCfg}
                disabled={isRunning}
                safetyStopGames={safetyStopGames}
                onSetSafetyStop={setSafetyStopGames}
              />

              {/* 6. Krav for ny bot */}
              <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">6</span>
                  <span className="font-bold text-white">Krav for ny bot</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400 block">Seiersandel</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={50}
                        max={95}
                        step={1}
                        disabled={isRunning}
                        value={Math.round(paramDraft.promotionWinRateThreshold * 100)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) {
                            setParamDraft({ ...paramDraft, promotionWinRateThreshold: v / 100 });
                          }
                        }}
                        onBlur={() =>
                          setParamDraft({
                            ...paramDraft,
                            promotionWinRateThreshold: Math.max(
                              0.5,
                              Math.min(0.95, paramDraft.promotionWinRateThreshold)
                            ),
                          })
                        }
                        className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                      />
                      <span className="text-slate-300">%</span>
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400 block">Avgjorte partier per måleblokk</span>
                    <input
                      type="number"
                      min={5}
                      step={5}
                      disabled={isRunning}
                      value={paramDraft.decidedGamesPerBlock}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setParamDraft({ ...paramDraft, decidedGamesPerBlock: v });
                        }
                      }}
                      onBlur={() =>
                        setParamDraft({
                          ...paramDraft,
                          decidedGamesPerBlock: Math.max(5, paramDraft.decidedGamesPerBlock),
                        })
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setParamDraft({ ...paramDraft, decidedGamesPerBlock: 25 })}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold cursor-pointer disabled:opacity-50"
                >
                  Hurtig (25)
                </button>
                {Math.round(paramDraft.promotionWinRateThreshold * 100) === 60 ? (
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    60 % er standard. Startratingen for nye botter (snitt-økning per versjon) er
                    beregnet ut fra botter trent med 60 %.
                  </p>
                ) : (
                  <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-2 text-[11px] text-amber-200 leading-relaxed">
                    <strong>Advarsel:</strong> Kravet er endret fra 60 % til{' '}
                    {Math.round(paramDraft.promotionWinRateThreshold * 100)} %. Startratingen for nye
                    botter bygger på botter trent med 60 %, så estimatet blir mindre treffsikkert.
                    Vi har ingen tall for hvor mye. Behold 60 % hvis du ikke har en god grunn.
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() =>
                        setParamDraft({ ...paramDraft, promotionWinRateThreshold: 0.6 })
                      }
                      className="ml-2 px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                    >
                      Tilbake til 60 %
                    </button>
                  </div>
                )}
              </div>

              {/* 7. Ny generasjon (plan 028) */}
              <GenerationModeCard
                step={7}
                disabled={isRunning}
                choice={generationModeChoice}
                onChoice={setGenerationModeChoice}
                winRatePct={Math.round(paramDraft.promotionWinRateThreshold * 100)}
                minutes={genMinutesDraft}
                onMinutes={setGenMinutesDraft}
                showTeacherMinutes={
                  generationModeChoice === 'time' &&
                  (teacherChoice === 'every_n' || (teacherChoice === 'ab' && abBChoice === 'every_n'))
                }
                teacherMinutes={teacherGenMinutesDraft}
                onTeacherMinutes={setTeacherGenMinutesDraft}
              />

              {/* 8. Læremodus (plan 028) */}
              <LearningModeCard
                step={8}
                disabled={isRunning}
                choice={teacherChoice}
                onChoice={setTeacherChoice}
                everyN={teacherEveryNDraft}
                onEveryN={setTeacherEveryNDraft}
                fractionPct={teacherFractionPct}
                onFractionPct={setTeacherFractionPct}
                weightPct={teacherWeightPct}
                onWeightPct={setTeacherWeightPct}
                showAbOption
                abBChoice={abBChoice}
                onAbBChoice={setAbBChoice}
                abSwitchMin={abSwitchMinDraft}
                onAbSwitchMin={setAbSwitchMinDraft}
              />

              {/* 9. Sikkerhetsstopp */}
              <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">9</span>
                  <span className="font-bold text-white">Sikkerhetsstopp</span>
                </div>
                <label className="space-y-1 block">
                  <span className="text-[11px] text-slate-400 block">Partier uten ny bot før stopp</span>
                  <input
                    type="number"
                    min={500}
                    step={500}
                    disabled={isRunning}
                    value={safetyStopGames}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) setSafetyStopGames(v);
                    }}
                    onBlur={() => setSafetyStopGames(Math.max(500, safetyStopGames))}
                    className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                  />
                </label>
                <p className="text-[11px] text-slate-400">Hindrer at treningen går i det uendelige.</p>
              </div>

              {/* 10. Hastighet */}
              <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">10</span>
                  <span className="font-bold text-white">Hastighet</span>
                </div>
                <label className="space-y-1 block">
                  <span className="text-[11px] text-slate-400 block">Partier per oppdatering (1-25)</span>
                  <input
                    type="number"
                    min="1"
                    max="25"
                    disabled={isRunning}
                    value={gamesPerBatchFrame}
                    onChange={(e) =>
                      setGamesPerBatchFrame(Math.max(1, Math.min(25, Number(e.target.value))))
                    }
                    className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                  />
                </label>
                <p className="text-[11px] text-slate-400">Høyere tall gir raskere trening.</p>
              </div>

              {/* 11. Visning */}
              <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">11</span>
                  <span className="font-bold text-white">Visning</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setTrainViewMode('resultat')}
                    className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      trainViewMode === 'resultat'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-800 text-slate-200 border border-white/10'
                    }`}
                  >
                    Bare resultat (raskt)
                  </button>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setTrainViewMode('partiene')}
                    className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      trainViewMode === 'partiene'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-800 text-slate-200 border border-white/10'
                    }`}
                  >
                    Se partiene
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">«Se partiene» viser brettet med partiene som spilles.</p>
              </div>
            </div>

            {/* 9. Oppsummering og 10. Start / Stopp */}
            <div className="bg-slate-950/90 border border-white/10 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <p className="text-xs font-mono text-slate-200 leading-relaxed">
                <span className="text-emerald-300 font-bold">Oppsummering: </span>
                {summaryLine5}
              </p>
              {isRunning ? (
                <button
                  type="button"
                  onClick={handleStopTraining}
                  className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-base shadow-lg shadow-rose-500/30 cursor-pointer shrink-0"
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span>Stopp</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartTraining}
                  disabled={!startBotObj}
                  className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold text-base shadow-lg shadow-amber-400/25 cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Start</span>
                </button>
              )}
            </div>
          </div>

          {/* A/B-test: kompakt panel med løp A og B side om side (plan 034, trinn 1) */}
          {abSummaryShown && (
            <div className="bg-[#111726]/95 border border-violet-400/40 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white">A/B-test</h3>
                <span className="text-xs font-mono text-slate-300">{isRunning ? 'kjører nå' : 'stoppet'}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {(['A', 'B'] as const).map((s) => {
                  const slot = abSummaryShown.slots[s];
                  const aktiv = isRunning && slot.aktiv;
                  return (
                    <div
                      key={s}
                      className={`rounded-lg border p-3 space-y-1.5 text-xs font-mono ${
                        aktiv ? 'border-emerald-400/60 bg-emerald-500/10' : 'border-white/10 bg-slate-950/60'
                      }`}
                    >
                      <div className="font-bold text-white">
                        Løp {s} {aktiv && <span className="text-emerald-300">●</span>}
                      </div>
                      <div className="text-slate-300">Metode: {slot.metode}</div>
                      <div className="text-slate-300">Brukt tid: {formatRunDuration(slot.elapsedMs)}</div>
                      <div className="text-slate-300">Partier: {slot.gamesPlayed.toLocaleString('nb-NO')}</div>
                      <div className="text-slate-300">Nye generasjoner: {slot.generationsMade}</div>
                      <div className="text-slate-300">
                        Siste: {slot.lastRefId ? `${displayBotTag(slot.lastRefId)} (serie ${s})` : '—'}
                      </div>
                    </div>
                  );
                })}
              </div>
              {!isRunning && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs font-mono text-slate-200 leading-relaxed">
                    {`Siste A: ${
                      abSummaryShown.slots.A.lastRefId ? displayBotTag(abSummaryShown.slots.A.lastRefId) : '—'
                    } · Siste B: ${
                      abSummaryShown.slots.B.lastRefId ? displayBotTag(abSummaryShown.slots.B.lastRefId) : '—'
                    }`}
                  </p>
                  {onOpenDuel && (
                    <button
                      type="button"
                      onClick={onOpenDuel}
                      className="px-4 py-2.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-bold text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <Swords className="w-4 h-4" />
                      <span>Åpne Duell</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Melding etter start, stopp, ferdig eller sikkerhetsstopp */}
          {runMessage && (
            <div
              className={`rounded-xl px-4 py-3 text-xs font-medium flex items-start gap-2 border ${
                runMessage.tone === 'success'
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : runMessage.tone === 'warning'
                  ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                  : 'bg-sky-500/15 border-sky-400/40 text-sky-200'
              }`}
            >
              {runMessage.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : runMessage.tone === 'warning' ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" />
              ) : (
                <Info className="w-4 h-4 shrink-0 text-sky-300" />
              )}
              <span>{runMessage.text}</span>
            </div>
          )}

          <div className={`grid grid-cols-1 gap-5 ${showLiveBoard ? 'lg:grid-cols-12' : ''}`}>
            {/* Venstre kolonne: brettet, bare synlig med «Se partiene» */}
            {showLiveBoard && (
              <div ref={boardSectionRef} className="lg:col-span-5 space-y-4">
                <div className="bg-[#111726]/95 border border-white/10 rounded-2xl p-4 shadow-xl space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Eye className="w-4 h-4 text-sky-400" />
                      <h2 className="text-sm font-bold text-white">
                        {boardMode === 'live_selfplay'
                          ? `Kandidat mot Frossen ${displayBotTag(activeRef.refId ?? '')} (5×5)`
                          : `Spill mot: ${selectedOpponentEntry.generationId} (5×5)`}
                      </h2>
                    </div>
                    {boardMode === 'human_vs_model' && (
                      <button
                        type="button"
                        onClick={() => setBoardMode('live_selfplay')}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-[11px] text-slate-200 cursor-pointer"
                      >
                        Tilbake til live
                      </button>
                    )}
                  </div>

                  {boardMode === 'human_vs_model' && (
                    <div className="bg-slate-900/95 p-3 rounded-xl border border-emerald-500/40 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400 font-semibold">Motstander:</span>
                          <select
                            value={selectedOpponentId}
                            onChange={(e) => startNewInteractiveGame(e.target.value, humanColor)}
                            className="bg-slate-950 border border-white/15 rounded-lg px-2 py-1 font-mono text-xs text-white"
                          >
                            {savedBotGenerationsList.map((entry) => (
                              <option key={entry.botKey} value={entry.botKey}>
                                {entry.generationId} — {entry.modelVersionId} ({entry.eloLabel})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => startNewInteractiveGame(selectedOpponentId, 1)}
                            className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer ${
                              humanColor === 1
                                ? 'bg-white text-slate-950 font-bold'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            Hvit
                          </button>
                          <button
                            onClick={() => startNewInteractiveGame(selectedOpponentId, -1)}
                            className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer ${
                              humanColor === -1
                                ? 'bg-white text-slate-950 font-bold'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            Svart
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 5x5 Chessboard Grid */}
                  <div className="relative aspect-square w-full max-w-[320px] mx-auto border-2 border-slate-700 rounded-xl overflow-hidden shadow-inner">
                    <div className="grid grid-cols-5 grid-rows-5 w-full h-full">
                      {[4, 3, 2, 1, 0].map((rank) =>
                        [0, 1, 2, 3, 4].map((file) => {
                          const sqIdx = rank * 5 + file;
                          const isLight = (rank + file) % 2 === 1;
                          const piece = displayedState.board[sqIdx];
                          const isSelected = selectedSquare === sqIdx;
                          const isLegalDest = legalTargetsFromSelected.has(sqIdx);
                          const lastMove =
                            boardMode === 'live_selfplay' ? lab.latestLiveSnapshot?.lastMove : null;
                          const isLastMoveSq =
                            lastMove && (lastMove.from === sqIdx || lastMove.to === sqIdx);

                          return (
                            <div
                              key={sqIdx}
                              onClick={() => handleSquareClick5x5(sqIdx)}
                              className={`relative flex items-center justify-center select-none transition-colors ${
                                boardMode === 'human_vs_model' ? 'cursor-pointer' : ''
                              } ${
                                isSelected
                                  ? 'bg-sky-500/60'
                                  : isLastMoveSq
                                  ? 'bg-amber-400/35'
                                  : isLight
                                  ? 'bg-[#cbd5e1] text-slate-900'
                                  : 'bg-[#475569] text-slate-100'
                              }`}
                            >
                              {file === 0 && (
                                <span
                                  className={`absolute top-0.5 left-1 text-[9px] font-mono font-bold ${
                                    isLight ? 'text-slate-700' : 'text-slate-300'
                                  }`}
                                >
                                  {rank + 1}
                                </span>
                              )}
                              {rank === 0 && (
                                <span
                                  className={`absolute bottom-0.5 right-1 text-[9px] font-mono font-bold ${
                                    isLight ? 'text-slate-700' : 'text-slate-300'
                                  }`}
                                >
                                  {['a', 'b', 'c', 'd', 'e'][file]}
                                </span>
                              )}

                              {isLegalDest && (
                                <span className="absolute w-3.5 h-3.5 rounded-full bg-emerald-400/80 ring-2 ring-slate-950/50 z-10" />
                              )}

                              {piece !== 0 && (
                                <span
                                  className={`text-3xl sm:text-4xl leading-none drop-shadow ${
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

                    {pendingPromotionMoves && (
                      <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-4 z-20 space-y-3">
                        <div className="text-xs font-bold text-white">Velg bondeforvandling:</div>
                        <div className="flex items-center gap-2">
                          {pendingPromotionMoves.map((pm) => (
                            <button
                              key={pm.promotion}
                              onClick={() => executeHumanMoveOn5x5(pm)}
                              className="px-3 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/40 border border-sky-400/50 text-2xl cursor-pointer"
                            >
                              {PIECE_UNICODE[(pm.promotion || PieceType.Queen) * humanColor]}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-900/90 rounded-xl p-2.5 border border-white/5 text-xs font-mono flex items-center justify-between">
                    <span className="text-slate-400">
                      Halvtrekk: <strong className="text-white">{displayedState.gamePly}/200</strong>
                    </span>
                    <span className="text-sky-300 font-bold">
                      {displayedState.isTerminal
                        ? displayedState.terminalWinner === 1
                          ? 'Hvit vant'
                          : displayedState.terminalWinner === -1
                          ? 'Svart vant'
                          : 'Remis'
                        : displayedState.turn === 1
                        ? 'Hvit i trekket'
                        : 'Svart i trekket'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Høyre kolonne: fremdrift, måling og tabellen over nye botter */}
            <div className={`space-y-4 ${showLiveBoard ? 'lg:col-span-7' : ''}`}>
              {runInfo && (
                <div
                  className={`rounded-2xl p-4 sm:p-5 shadow-xl space-y-3 border ${
                    isRunning
                      ? 'bg-[#111726]/95 border-emerald-500/40'
                      : 'bg-[#111726]/95 border-white/15'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-white">
                      {runCountStopActive
                        ? `Ny bot ${Math.min(runMadeCount + 1, runInfo.target)} av ${runInfo.target}`
                        : `${countNewBotsText(runMadeCount)} laget`}
                    </h3>
                    <span className="text-xs font-mono text-slate-300">
                      {runMadeCount} laget ·{' '}
                      {isRunning
                        ? 'kjører nå'
                        : runTimeFinished || (runCountStopActive && runMadeCount >= runInfo.target)
                        ? 'ferdig'
                        : 'stoppet'}
                    </span>
                  </div>
                  {runCountStopActive && (
                    <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-white/5">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-300"
                        style={{ width: `${Math.min(100, (runMadeCount / runInfo.target) * 100)}%` }}
                      />
                    </div>
                  )}
                  {isRunning && runInfo.endAtMs !== null && runTimeLeftMs !== null && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-mono text-sky-200">
                        Gjenstår: {formatRemaining(runTimeLeftMs)} · stopper {formatClock(runInfo.endAtMs)}
                      </p>
                      <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-white/5">
                        <div
                          className="h-full bg-sky-400 transition-all duration-300"
                          style={{ width: `${runTimeFraction * 100}%` }}
                        />
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                    <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-400 block">Partier i denne treningen</span>
                      <span className="font-bold text-white mt-0.5 block">
                        {(lab.totalTrainingGames - runInfo.startGames).toLocaleString('nb-NO')}
                      </span>
                    </div>
                    <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-400 block">Totalt spilte partier</span>
                      <span className="font-bold text-white mt-0.5 block">
                        {lab.totalTrainingGames.toLocaleString('nb-NO')}
                      </span>
                    </div>
                    <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-400 block">Tid brukt</span>
                      <span className="font-bold text-white mt-0.5 block">
                        {formatRunDuration(runEndMs - runInfo.startedAtMs)}
                      </span>
                    </div>
                  </div>
                  {isRunning && (
                    <p className="text-[11px] text-amber-300">
                      Ikke bytt fane eller last siden på nytt mens treningen går.
                    </p>
                  )}
                </div>
              )}

              {/* Pågående måleblokk og seiersprosent mot kravet */}
              <div className="bg-[#111726]/95 border border-sky-500/30 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
                <h3 className="text-sm font-bold text-white">Måling nå</h3>
                <div className="bg-slate-950/90 border border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-mono text-slate-300">
                      Pågående måleblokk <strong>#{lab.blockCounter + 1}</strong> mot{' '}
                      <strong className="text-sky-300">{blk.referenceId}</strong>:
                    </div>
                    <div className="text-xs font-mono font-bold text-sky-300">
                      {liveDecided} / {lab.params.decidedGamesPerBlock} avgjorte partier ({Math.round(blockProgressPct)} %)
                    </div>
                  </div>

                  <div className="w-full h-2.5 bg-slate-900 rounded-full overflow-hidden border border-white/5">
                    <div
                      className="h-full bg-sky-400 transition-all duration-200"
                      style={{ width: `${blockProgressPct}%` }}
                    />
                  </div>

                  <div className="pt-2 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-slate-300">
                        Nåværende seiersprosent (<code className="text-emerald-300">seire / avgjorte</code>):
                      </span>
                      <span
                        className={`text-sm font-bold ${
                          liveDecided > 0 && liveWinRate >= lab.params.promotionWinRateThreshold
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }`}
                      >
                        {liveDecided > 0
                          ? `${(liveWinRate * 100).toFixed(1)} % (Krav: >= ${Math.round(
                              lab.params.promotionWinRateThreshold * 100
                            )} %)`
                          : `0.0 % (Krav: >= ${Math.round(
                              lab.params.promotionWinRateThreshold * 100
                            )} %)`}
                      </span>
                    </div>

                    <div className="relative w-full h-4 bg-slate-900 rounded-full overflow-hidden border border-white/10">
                      <div
                        className={`h-full transition-all duration-200 ${
                          liveWinRate >= lab.params.promotionWinRateThreshold
                            ? 'bg-emerald-400'
                            : 'bg-amber-400'
                        }`}
                        style={{ width: `${Math.min(100, liveWinRate * 100)}%` }}
                      />
                      {/* Vertikal 60 % markør */}
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_#fff]"
                        style={{
                          left: `${Math.min(100, lab.params.promotionWinRateThreshold * 100)}%`,
                        }}
                        title="Opprykksterskel"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 text-xs font-mono">
                    <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-400 block">Seire / Tap / Remis</span>
                      <span className="font-bold text-white mt-0.5 block">
                        <span className="text-emerald-400">{blk.wins}S</span> /{' '}
                        <span className="text-rose-400">{blk.losses}T</span> /{' '}
                        <span className="text-amber-300">{blk.draws}R</span>
                      </span>
                    </div>
                    <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-400 block">Neste versjon ved &ge; 60 %</span>
                      <span className="font-bold text-emerald-300 mt-0.5 block">
                        Fryses som 5M{lab.references.length}
                      </span>
                    </div>
                    <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-400 block">Totalt spilte partier</span>
                      <span className="font-bold text-white mt-0.5 block">
                        {lab.totalTrainingGames.toLocaleString('nb-NO')} ({lab.gamesPerSecond.toFixed(1)}/s)
                      </span>
                    </div>
                    <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-400 block">Siste fullførte blokk</span>
                      <span className="font-bold text-sky-300 mt-0.5 block truncate">
                        {latestBlock
                          ? `#${latestBlock.blockNumber}: ${(latestBlock.winRate * 100).toFixed(1)} % mot ${latestBlock.referenceId}`
                          : 'Ingen fullført ennå'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Tabell: nye botter fra denne treningen, fortløpende (nyeste øverst) */}
              <div className="bg-[#111726]/95 border border-amber-400/40 rounded-2xl p-4 sm:p-5 shadow-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-white">Nye botter fra denne treningen</h3>
                  <span className="text-[11px] text-slate-400">Nyeste øverst · lagres automatisk i Treningsbotter</span>
                </div>

                {newBotsThisRun.length === 0 ? (
                  <div className="bg-slate-950/80 border border-dashed border-white/15 rounded-xl p-6 text-center text-xs text-slate-400">
                    Ingen nye botter ennå. De dukker opp her når de blir laget.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                      <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-white/10">
                        <tr>
                          <th className="p-2.5">Ny bot</th>
                          <th className="p-2.5">Slo</th>
                          <th className="p-2.5">Seiersandel</th>
                          <th className="p-2.5">Avgjorte partier</th>
                          <th className="p-2.5">Treningssteg</th>
                          <th className="p-2.5">Totalt partier</th>
                          <th className="p-2.5">Tidspunkt</th>
                          <th className="p-2.5">Rating</th>
                          <th className="p-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {newBotsThisRun.map((row) => (
                          <tr key={row.refId} className="hover:bg-white/5">
                            <td className="p-2.5">
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-bold">
                                {displayBotTag(row.refId ?? '')}
                              </span>
                            </td>
                            <td className="p-2.5 text-sky-300 font-bold">Mot {displayBotTag(row.defeatedRefId ?? '—')}</td>
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold">
                                {(row.winRate * 100).toFixed(1)} %
                              </span>{' '}
                              <span className="text-slate-400">
                                ({row.wins}S / {row.losses}T / {row.draws}R)
                              </span>
                            </td>
                            <td className="p-2.5 text-slate-200">{row.decidedGames}</td>
                            <td className="p-2.5 text-white font-bold">
                              {row.optimizerSteps.toLocaleString('nb-NO')}
                            </td>
                            <td className="p-2.5 text-slate-200">
                              {row.totalTrainingGames.toLocaleString('nb-NO')}
                            </td>
                            <td className="p-2.5 text-slate-300">{formatIsoTimestamp(row.createdAtIso)}</td>
                            <td className="p-2.5 text-slate-400 italic">Ikke målt</td>
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[10px]">
                                Lagret i Treningsbotter
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sikkerhetskopi */}
          <div className="bg-slate-950/80 border border-white/10 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-300">Sikkerhetskopi</span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveCheckpoint(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-emerald-300 font-medium cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Lagre tilstand nå</span>
              </button>
              <button
                type="button"
                onClick={() => handleSaveCheckpoint(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                <span>Eksport .json</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-300 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-purple-400" />
                <span>Importer .json</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          HOVEDFANE 2: KOMPLETT TABELL & GAMLE LISTER (ARKIV, V(s) & GRAFER)
         ===================================================================== */}
      {labMainWorkspaceTab === 'complete_table_and_history' && (
        <div className="space-y-4">
          <div className="space-y-4">
            {/* Under-navigasjon inne i Fane 2 */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#111726]/95 border border-white/10 rounded-2xl p-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setActiveSubTab('tournament_roster')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activeSubTab === 'tournament_roster'
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'bg-amber-400/15 text-amber-300 border border-amber-400/30 hover:bg-amber-400/25'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>
                    Komplett Bot-tabell (Sortert på høyest rating ↓) & Turneringsuttak
                  </span>
                </button>

                <button
                  onClick={() => setActiveSubTab('effort_and_chart')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activeSubTab === 'effort_and_chart'
                      ? 'bg-sky-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>V(s)-Dashboard, Utviklingsgraf & 50%→60% Tabell</span>
                </button>

                <button
                  onClick={() => setActiveSubTab('blocks')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activeSubTab === 'blocks'
                      ? 'bg-sky-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span>Gamle Lister: Måleblokker ({lab.blockLog.length})</span>
                </button>

                <button
                  onClick={() => setActiveSubTab('references')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activeSubTab === 'references'
                      ? 'bg-sky-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>
                    Gamle Lister: Generasjoner & Elo-kalkulator ({savedBotGenerationsList.length})
                  </span>
                </button>

                <button
                  onClick={() => setActiveSubTab('report')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activeSubTab === 'report'
                      ? 'bg-sky-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Rapport & CSV-eksport</span>
                </button>

                <button
                  onClick={() => setActiveSubTab('verification')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activeSubTab === 'verification'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verifikasjon (10 tester)</span>
                </button>
              </div>
            </div>

            {/* SUBTAB 0: KOMPLETT BOT-TABELL (MASTER-TABELL SORTERT PÅ HØYEST RATING ØVERST) */}
            {activeSubTab === 'tournament_roster' && (() => {
              const allPool: LabTournamentBot[] = botsSortedByRatingDesc;
              const currentPool: LabTournamentBot[] =
                completeTableFilterMode === 'committed_only'
                  ? allPool.filter(
                      (b) => committedRefIds.includes(b.mTag) || b.generationIndex <= 22
                    )
                  : allPool;

              const applySelection = (nextIds: string[]) => {
                setLocalSelectedBotIds(nextIds);
                saveSelectedTournamentBotIds(nextIds);
                saveTournamentBotsToIDB(allPool);
                if (onUpdateTournamentBots) {
                  onUpdateTournamentBots(allPool, nextIds);
                }
              };

              const toggleBotInTournament = (botId: string) => {
                const idx = localSelectedBotIds.indexOf(botId);
                if (idx !== -1) {
                  if (localSelectedBotIds.length <= 2) return;
                  applySelection(localSelectedBotIds.filter((id) => id !== botId));
                } else {
                  if (localSelectedBotIds.length >= MAX_TOURNAMENT_BOTS) {
                    applySelection([...localSelectedBotIds.slice(0, MAX_TOURNAMENT_BOTS - 1), botId]);
                  } else {
                    applySelection([...localSelectedBotIds, botId]);
                  }
                }
              };

              return (
                <div
                  ref={botListSectionRef}
                  className="bg-[#111726]/95 border border-amber-400/40 rounded-2xl p-4 sm:p-5 space-y-5 shadow-2xl"
                >
                  {/* Top Header & Direct Launch Button */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/10">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded bg-amber-400 text-slate-950 text-xs font-mono font-bold">
                          KOMPLETT BOT-TABELL ({currentPool.length} versjoner)
                        </span>
                        <span className="px-2.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-mono">
                          Valgt til turnering: {localSelectedBotIds.length} / {MAX_TOURNAMENT_BOTS} plasser
                        </span>
                      </div>
                      <h3 className="text-base sm:text-lg font-bold text-white mt-1.5">
                        Den Komplette Bot-tabellen — Sortert med høyest rating øverst som standard
                      </h3>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Her ligger alle godkjente og lagrede treningsbotter. Velg hvilken som helst bot for videre trening i Fane 1, eller plukk ut opptil {MAX_TOURNAMENT_BOTS} deltakere til turneringen.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setLabMainWorkspaceTab('active_workflow')}
                        className="px-3.5 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>← Tilbake til Aktiv Trening</span>
                      </button>
                      {onOpenTournament && (
                        <button
                          type="button"
                          onClick={() => {
                            saveTournamentBotsToIDB(allPool);
                            if (onUpdateTournamentBots) {
                              onUpdateTournamentBots(allPool, localSelectedBotIds);
                            }
                            onOpenTournament();
                          }}
                          className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center gap-2 shadow-lg shadow-amber-400/20 cursor-pointer"
                        >
                          <Trophy className="w-4 h-4" />
                          <span>Start Turnering med disse {localSelectedBotIds.length} bottene →</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Preset Quick-Selection Bar & Current 16 Slots */}
                  <div className="bg-slate-950/90 border border-white/10 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">
                        De opptil {MAX_TOURNAMENT_BOTS} valgte plassene i turneringen (klikk på en plass for å fjerne, eller bruk hurtigvalg):
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => applySelection([...DEFAULT_16_TOURNAMENT_BOT_IDS])}
                          className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-mono font-bold cursor-pointer"
                        >
                          16 botter (5M0–5M22 bredde)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            applySelection([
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
                            ])
                          }
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-mono cursor-pointer"
                        >
                          Topp 16 (5M7–5M22)
                        </button>
                        <button
                          type="button"
                          onClick={() => applySelection([...DEFAULT_TOURNAMENT_BOT_IDS])}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-mono cursor-pointer"
                        >
                          8 botter (Standard)
                        </button>
                      </div>
                    </div>

                    {/* 16 Slot Cards */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                      {Array.from({ length: MAX_TOURNAMENT_BOTS }, (_, slotIdx) => {
                        const botId = localSelectedBotIds[slotIdx];
                        const bot = allPool.find((b) => b.id === botId);
                        return (
                          <div
                            key={slotIdx}
                            onClick={() => bot && toggleBotInTournament(bot.id)}
                            className={`p-2 rounded-xl border text-xs font-mono flex flex-col justify-between gap-1 transition cursor-pointer ${
                              bot
                                ? 'bg-slate-900 border-amber-400/60 hover:border-rose-400'
                                : 'bg-slate-900/40 border-dashed border-slate-700 text-slate-500'
                            }`}
                            title={bot ? 'Klikk for å fjerne fra turneringsplassen' : 'Ledig plass'}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-slate-400">Plass #{slotIdx + 1}</span>
                              {bot && (
                                <span className="text-[10px] text-amber-300 font-bold">
                                  {bot.initialLabElo}
                                </span>
                              )}
                            </div>
                            {bot ? (
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="w-5 h-5 rounded-md font-bold text-[10px] flex items-center justify-center text-slate-950 shrink-0"
                                  style={{ backgroundColor: bot.colorHex }}
                                >
                                  {displayBotTag(bot.mTag)}
                                </span>
                                <span className="font-bold text-white truncate">{displayBotTag(bot.mTag)}</span>
                              </div>
                            ) : (
                              <div className="text-[10px] text-slate-500 py-0.5">Ledig</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Sorterings- og filterlinje for Komplett Tabell */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/90 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-200">
                        Sorter Komplett Tabell:
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRosterSortMode((prev) =>
                            prev === 'rating_desc' ? 'rating_asc' : 'rating_desc'
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg font-mono font-bold cursor-pointer ${
                          rosterSortMode === 'rating_desc' || rosterSortMode === 'rating_asc'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-900 text-slate-300 hover:text-white'
                        }`}
                      >
                        Høyest Rating {rosterSortMode === 'rating_asc' ? '↑' : '↓'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRosterSortMode((prev) =>
                            prev === 'gen_asc' ? 'gen_desc' : 'gen_asc'
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg font-mono font-bold cursor-pointer ${
                          rosterSortMode === 'gen_asc' || rosterSortMode === 'gen_desc'
                            ? 'bg-sky-400 text-slate-950'
                            : 'bg-slate-900 text-slate-300 hover:text-white'
                        }`}
                      >
                        M-versjonsnummer {rosterSortMode === 'gen_desc' ? '↓' : '↑'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCompleteTableFilterMode((prev) =>
                            prev === 'committed_only' ? 'all_versions' : 'committed_only'
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/15 text-slate-300 hover:text-white font-mono text-[11px] cursor-pointer"
                      >
                        {completeTableFilterMode === 'committed_only'
                          ? `Viser lagrede i Komplett Tabell (${currentPool.length})`
                          : `Viser alle inkl. ulagrede (${allPool.length})`}
                      </button>
                      {highestRatedLabBot && (
                        <span className="font-mono text-amber-300 font-bold">
                          #1 Rating: {displayBotTag(highestRatedLabBot.mTag)} ({highestRatedLabBot.initialLabElo} Elo)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-white/10 max-h-[540px] overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                      <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase sticky top-0 z-10 border-b border-white/10">
                        <tr>
                          <th className="p-2.5">Turneringsplass</th>
                          <th
                            onClick={() =>
                              setRosterSortMode((prev) =>
                                prev === 'gen_asc' ? 'gen_desc' : 'gen_asc'
                              )
                            }
                            className="p-2.5 cursor-pointer hover:text-white select-none"
                          >
                            M-versjon{' '}
                            {rosterSortMode === 'gen_asc'
                              ? '↑'
                              : rosterSortMode === 'gen_desc'
                              ? '↓'
                              : ''}
                          </th>
                          <th className="p-2.5">Beskrivelse & Modell-ID</th>
                          <th className="p-2.5">Motpart slått</th>
                          <th className="p-2.5">Kvalifisering</th>
                          <th className="p-2.5">Adam-steg & Partier</th>
                          <th className="p-2.5">5×5 Probe</th>
                          <th
                            onClick={() =>
                              setRosterSortMode((prev) =>
                                prev === 'rating_desc' ? 'rating_asc' : 'rating_desc'
                              )
                            }
                            className="p-2.5 text-amber-300 cursor-pointer hover:text-amber-200 select-none"
                          >
                            Turneringsrating{' '}
                            {rosterSortMode === 'rating_desc'
                              ? '↓'
                              : rosterSortMode === 'rating_asc'
                              ? '↑'
                              : ''}
                          </th>
                          <th className="p-2.5 text-right">Handling & Tren videre</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {[...currentPool]
                          .sort((a, b) => {
                            if (rosterSortMode === 'rating_desc') {
                              if (b.initialLabElo !== a.initialLabElo)
                                return b.initialLabElo - a.initialLabElo;
                              return b.generationIndex - a.generationIndex;
                            }
                            if (rosterSortMode === 'rating_asc') {
                              if (a.initialLabElo !== b.initialLabElo)
                                return a.initialLabElo - b.initialLabElo;
                              return a.generationIndex - b.generationIndex;
                            }
                            if (rosterSortMode === 'gen_desc') {
                              return b.generationIndex - a.generationIndex;
                            }
                            return a.generationIndex - b.generationIndex;
                          })
                          .map((bot) => {
                            const slotIndex = localSelectedBotIds.indexOf(bot.id);
                            const isSelected = slotIndex !== -1;
                            const isTopRated = highestRatedLabBot?.id === bot.id;
                            return (
                              <tr
                                key={bot.id}
                                onClick={() => toggleBotInTournament(bot.id)}
                                className={`transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-amber-400/15 hover:bg-amber-400/20'
                                    : 'hover:bg-white/5'
                                }`}
                              >
                                <td className="p-2.5">
                                  {isSelected ? (
                                    <span className="px-2 py-1 rounded-md bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1">
                                      Plass #{slotIndex + 1} ✓
                                    </span>
                                  ) : (
                                    <span className="px-2 py-1 rounded-md bg-slate-900 border border-white/10 text-slate-400 text-xs">
                                      Ikke valgt
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="px-2.5 py-1 rounded-lg font-bold text-slate-950 inline-block"
                                      style={{ backgroundColor: bot.colorHex }}
                                    >
                                      {displayBotTag(bot.mTag)}
                                    </span>
                                    {isTopRated && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold">
                                        #1 Rating
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-2.5">
                                  <div className="font-bold text-white font-sans">{displayBotName(bot.name)}</div>
                                  <GenerationTagBadges gen={bot} />
                                  <div className="text-[11px] text-slate-400">{bot.modelVersionId}</div>
                                </td>
                                <td className="p-2.5 text-sky-300 font-bold">
                                  {bot.defeatedRefId ? `Mot ${displayBotTag(bot.defeatedRefId ?? '')}` : 'Startanker (Steg 0)'}
                                </td>
                                <td className="p-2.5">
                                  {bot.qualifyingWinRate !== null ? (
                                    <span className="text-emerald-400 font-bold">
                                      {(bot.qualifyingWinRate * 100).toFixed(1)} % seire
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">50.0 % (Anker)</span>
                                  )}
                                </td>
                                <td className="p-2.5">
                                  <div className="text-white font-bold">
                                    {bot.optimizerSteps.toLocaleString('nb-NO')} steg
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {bot.trainingGames.toLocaleString('nb-NO')} partier
                                  </div>
                                </td>
                                <td className="p-2.5 text-emerald-300 font-bold">
                                  {Math.round(bot.holdOutProbeScore * 100)} %
                                </td>
                                <td className="p-2.5">
                                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold">
                                    {bot.initialLabElo} Elo
                                  </span>
                                </td>
                                <td className="p-2.5 text-right">
                                  <div
                                    className="flex flex-wrap items-center justify-end gap-1.5"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleConfigureCandidateAndFrozenFromBots(bot.id, bot.id)
                                      }
                                      disabled={!botFitsLabFeatureSet(bot, lab.featureSet)}
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                        isTopRated
                                          ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow'
                                          : 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200'
                                      }`}
                                      title={`Sett ${displayBotTag(bot.mTag)} (${bot.initialLabElo} Elo) som både Kandidat og Frossen motstander i Aktiv Trening`}
                                    >
                                      {isTopRated
                                        ? '★ Sett #1 som Kandidat & Frossen'
                                        : 'Sett som Kandidat & Frossen'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleBotInTournament(bot.id)}
                                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                                        isSelected
                                          ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200'
                                          : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                                      }`}
                                    >
                                      {isSelected ? 'Fjern' : '+ Velg til turnering'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        startNewInteractiveGame(
                                          bot.source === 'lab_candidate' ? 'kandidat' : bot.mTag,
                                          1,
                                          true
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 text-xs font-bold cursor-pointer"
                                    >
                                      Spill mot
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* SUBTAB 1: V(s)-DASHBOARD, SAMMENHENGENDE UTVIKLINGSGRAF & 50%->60% TABELL */}
            {activeSubTab === 'effort_and_chart' && (
              <div className="space-y-4">
                <LiveMetricDashboard
                  snapshot={liveValueDistSnapshot}
                  perspective={metricPerspective}
                  onChangePerspective={setMetricPerspective}
                  phaseFilter={metricPhaseFilter}
                  onChangePhaseFilter={setMetricPhaseFilter}
                  onRefreshSample={handleRefreshValueDistributionSample}
                  candidateModelLabel={candidate.getModelVersionLabel()}
                  activeReferenceId={displayBotTag(activeRef.refId)}
                  optimizerSteps={candidate.optimizerSteps}
                  lastHuberLoss={candidate.lastLoss}
                  lastTdError={candidate.lastTdError}
                  isRunning={isRunning}
                />
                {/* Sammenhengende Utviklingsgraf med markerte referansebytter */}
                <div className="bg-[#111726]/95 border border-white/10 rounded-2xl p-4 space-y-3 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Sammenhengende Treningshistorikk med Markerte Referansebytter (5M0 → 5M1 → 5M2 …)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Ett råmålepunkt per fullført blokk for kandidaten. Y-akse: Seiersandel{' '}
                      <code className="text-emerald-300">seire / (seire + tap)</code>. Hvert
                      referansebytte ved &ge; 60 % er markert vertikalt og starter et nytt
                      kurvesegment mot den nye frosne referansen.
                    </p>
                  </div>

                  {/* X-Axis Mode Toggle: Spilte partier vs. Treningstid */}
                  <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-white/10 text-xs">
                    <button
                      onClick={() => setCurveXAxisMode('games')}
                      className={`px-2.5 py-1 rounded-lg font-mono text-[11px] cursor-pointer ${
                        curveXAxisMode === 'games'
                          ? 'bg-sky-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      X-akse: Totalt spilte partier
                    </button>
                    <button
                      onClick={() => setCurveXAxisMode('time')}
                      className={`px-2.5 py-1 rounded-lg font-mono text-[11px] cursor-pointer ${
                        curveXAxisMode === 'time'
                          ? 'bg-sky-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      X-akse: Treningstid (s)
                    </button>
                  </div>
                </div>

                {/* SVG Development Chart */}
                <div className="w-full h-[270px] bg-slate-950/90 rounded-xl border border-white/10 p-3 relative">
                  {lab.blockLog.length === 0 ? (
                    <div className="w-full h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 space-y-2">
                      <Activity className="w-6 h-6 text-sky-400 animate-pulse" />
                      <div>
                        Ingen fullførte måleblokker ennå (Pågående blokk mot {displayBotTag(activeRef.refId ?? '')}:{' '}
                        {liveDecided} / {lab.params.decidedGamesPerBlock} avgjorte partier).
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Klikk «Start trening mot 5M0» eller «Fullfør pågående måleblokk nå» for å
                        plotte første blokkpunkt.
                      </div>
                    </div>
                  ) : (
                    (() => {
                      const W = 780;
                      const H = 225;
                      const padL = 48;
                      const padR = 24;
                      const padT = 22;
                      const padB = 32;
                      const plotW = W - padL - padR;
                      const plotH = H - padT - padB;

                      const getXVal = (r: BlockMeasurementRow) =>
                        curveXAxisMode === 'games'
                          ? r.totalTrainingGames
                          : r.elapsedTrainingMs / 1000;

                      const maxX = Math.max(
                        1,
                        ...lab.blockLog.map(getXVal)
                      );
                      const minX = 0;

                      const xToPx = (x: number) =>
                        padL + ((x - minX) / Math.max(1e-6, maxX - minX)) * plotW;
                      const yToPx = (y: number) =>
                        padT + (1 - Math.max(0, Math.min(1, y))) * plotH;

                      const y50Px = yToPx(0.5);
                      const y60Px = yToPx(lab.params.promotionWinRateThreshold);

                      // Group blockLog by referenceId so each reference generation has its own distinct curve segment
                      const distinctRefsInLog = Array.from(
                        new Set(lab.blockLog.map((b) => b.referenceId))
                      );

                      // Vertical reference-switch markers (when promotedAfterBlock === true)
                      const promotionBlocks = lab.blockLog.filter((b) => b.promotedAfterBlock);

                      return (
                        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible">
                          {/* Horizontal grid lines */}
                          {[0.0, 0.25, 0.5, 0.6, 0.75, 1.0].map((gv) => {
                            const py = yToPx(gv);
                            const is50 = Math.abs(gv - 0.5) < 1e-4;
                            const is60 =
                              Math.abs(gv - lab.params.promotionWinRateThreshold) < 1e-4;
                            return (
                              <g key={gv}>
                                <line
                                  x1={padL}
                                  y1={py}
                                  x2={W - padR}
                                  y2={py}
                                  stroke={
                                    is60
                                      ? '#34d399'
                                      : is50
                                      ? '#fbbf24'
                                      : 'rgba(255,255,255,0.07)'
                                  }
                                  strokeWidth={is60 || is50 ? 1.5 : 1}
                                  strokeDasharray={is60 ? '6 4' : is50 ? '4 4' : undefined}
                                />
                                <text
                                  x={padL - 6}
                                  y={py + 3}
                                  textAnchor="end"
                                  className={`text-[10px] font-mono ${
                                    is60
                                      ? 'fill-emerald-400 font-bold'
                                      : is50
                                      ? 'fill-amber-300 font-bold'
                                      : 'fill-slate-500'
                                  }`}
                                >
                                  {Math.round(gv * 100)}%
                                </text>
                              </g>
                            );
                          })}

                          {/* Threshold Labels */}
                          <text
                            x={W - padR - 4}
                            y={y60Px - 4}
                            textAnchor="end"
                            className="text-[9px] font-mono fill-emerald-400 font-bold"
                          >
                            60 % opprykksterskel (fryser ny referanse 5M1, 5M2…)
                          </text>
                          <text
                            x={W - padR - 4}
                            y={y50Px - 4}
                            textAnchor="end"
                            className="text-[9px] font-mono fill-amber-300"
                          >
                            50 % terskel
                          </text>

                          {/* Vertical markers for reference switches (M0 -> M1, M1 -> M2, ...) */}
                          {promotionBlocks.map((pb) => {
                            const px = xToPx(getXVal(pb));
                            return (
                              <g key={`switch_${pb.id}`}>
                                <line
                                  x1={px}
                                  y1={padT}
                                  x2={px}
                                  y2={H - padB}
                                  stroke="#38bdf8"
                                  strokeWidth={1.5}
                                  strokeDasharray="3 3"
                                />
                                <rect
                                  x={px - 36}
                                  y={2}
                                  width={72}
                                  height={15}
                                  rx={4}
                                  fill="#0f172a"
                                  stroke="#38bdf8"
                                  strokeWidth={1}
                                />
                                <text
                                  x={px}
                                  y={12}
                                  textAnchor="middle"
                                  className="text-[9px] font-mono fill-sky-300 font-bold"
                                >
                                  {pb.referenceId} → {pb.newReferenceId}
                                </text>
                              </g>
                            );
                          })}

                          {/* Separate curve segment per reference generation for the single candidate */}
                          {distinctRefsInLog.map((refId) => {
                            const segPts = lab.blockLog.filter((b) => b.referenceId === refId);
                            if (segPts.length === 0) return null;
                            const segColor = getColorForRefId(refId);
                            const polyPoints = segPts
                              .map((p) => `${xToPx(getXVal(p))},${yToPx(p.winRate)}`)
                              .join(' ');

                            return (
                              <g key={`seg_${refId}`}>
                                {segPts.length > 1 && (
                                  <polyline
                                    fill="none"
                                    stroke={segColor}
                                    strokeWidth={2.5}
                                    points={polyPoints}
                                  />
                                )}
                                {segPts.map((pt) => {
                                  const cx = xToPx(getXVal(pt));
                                  const cy = yToPx(pt.winRate);
                                  const isSelected = inspectedChartPoint?.id === pt.id;
                                  return (
                                    <g
                                      key={pt.id}
                                      className="cursor-pointer"
                                      onClick={() => setInspectedChartPoint(pt)}
                                    >
                                      <circle
                                        cx={cx}
                                        cy={cy}
                                        r={isSelected ? 6.5 : pt.promotedAfterBlock ? 5.5 : 4}
                                        fill={pt.promotedAfterBlock ? '#10b981' : segColor}
                                        stroke="#0f172a"
                                        strokeWidth={1.5}
                                      />
                                      <title>
                                        {`Blokk #${pt.blockNumber} (Kandidat mot ${pt.referenceId})\nSeiersandel: ${(
                                          pt.winRate * 100
                                        ).toFixed(1)} %\nSeire: ${pt.wins} | Tap: ${
                                          pt.losses
                                        } | Remiser: ${pt.draws}\nModell-ID: ${
                                          pt.candidateModelVersion
                                        }${
                                          pt.promotedModelVersion
                                            ? ` -> Frosset som ${pt.promotedModelVersion}`
                                            : ''
                                        }`}
                                      </title>
                                    </g>
                                  );
                                })}
                              </g>
                            );
                          })}

                          {/* X-axis label */}
                          <text
                            x={padL + plotW / 2}
                            y={H - 6}
                            textAnchor="middle"
                            className="text-[10px] font-mono fill-slate-400"
                          >
                            {curveXAxisMode === 'games'
                              ? `Totalt spilte partier i modellforløpet (0 → ${lab.totalTrainingGames})`
                              : `Aktiv treningstid i sekunder (0s → ${(
                                  lab.elapsedTrainingMs / 1000
                                ).toFixed(1)}s)`}
                          </text>
                        </svg>
                      );
                    })()
                  )}
                </div>

                {/* Legend per Reference Segment & Point Inspector */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <div className="flex flex-wrap items-center gap-3">
                    {lab.references.map((ref) => (
                      <div key={ref.refId} className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: getColorForRefId(ref.refId) }}
                        />
                        <span className="text-slate-300">Segment mot {displayBotTag(ref.refId ?? '')}</span>
                      </div>
                    ))}
                  </div>

                  {inspectedChartPoint && (
                    <div className="bg-slate-900 border border-sky-500/40 rounded-xl px-3 py-1.5 flex flex-wrap items-center gap-3 text-[11px]">
                      <span className="text-sky-300 font-bold">
                        Blokk #{inspectedChartPoint.blockNumber} (Mot{' '}
                        {inspectedChartPoint.referenceId}):
                      </span>
                      <span className="text-emerald-400 font-bold">
                        Seire: {inspectedChartPoint.wins}
                      </span>
                      <span className="text-rose-400 font-bold">
                        Tap: {inspectedChartPoint.losses}
                      </span>
                      <span className="text-amber-300 font-bold">
                        Remiser: {inspectedChartPoint.draws}
                      </span>
                      <span className="text-white font-bold">
                        Seiersandel: {(inspectedChartPoint.winRate * 100).toFixed(1)} %
                      </span>
                      <span className="text-slate-300">
                        Modell-ID: {inspectedChartPoint.candidateModelVersion}
                        {inspectedChartPoint.promotedModelVersion
                          ? ` → Frosset som ${inspectedChartPoint.promotedModelVersion}`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Tabell: Treningsmengde fra 50 % til 60 % med én rad per referansegenerasjon (M0, M1, M2...) */}
              <div className="bg-[#111726]/95 border border-white/10 rounded-2xl p-4 space-y-3 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Treningsmengde fra 50 % til 60 % per Referansegenerasjon (5M0, 5M1, 5M2 …)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Én rad per frossen referansegenerasjon som kandidaten møter i modellforløpet.
                      Mellomliggende blokker der seiersandelen faller inngår i treningsmengden. Hvis
                      både 50 % og 60 % passeres i første kvalifiserende blokk, merkes dette{' '}
                      <span className="text-amber-300 font-mono">
                        «Begge terskler passert i samme blokk»
                      </span>
                      .
                    </p>
                  </div>

                  <button
                    onClick={() => downloadTrainingEffort50To60Csv(effort50To60Rows)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-bold transition cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Eksporter tabell (CSV)</span>
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left border-collapse text-[11px] font-mono">
                    <thead className="bg-slate-900/95 text-slate-400 uppercase text-[10px]">
                      <tr>
                        <th className="p-2.5">Kjørings-ID</th>
                        <th className="p-2.5">Referanse (Motpart)</th>
                        <th className="p-2.5">Første blokk &ge; 50 %</th>
                        <th className="p-2.5">Første påfølgende &ge; 60 %</th>
                        <th className="p-2.5">Avgjorte (50→60 %)</th>
                        <th className="p-2.5">Totalt inkl. remis (50→60 %)</th>
                        <th className="p-2.5">Treningstid & Steg (50→60 %)</th>
                        <th className="p-2.5">Samlet mot referanse til 60 %</th>
                        <th className="p-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {effort50To60Rows.map((r) => (
                        <tr
                          key={r.referenceId}
                          className={
                            r.reached60
                              ? 'bg-emerald-500/10 hover:bg-emerald-500/15'
                              : 'hover:bg-white/5'
                          }
                        >
                          <td className="p-2.5 text-slate-400">{r.runId}</td>
                          <td className="p-2.5">
                            <span className="font-bold text-sky-300">{r.referenceId}</span>
                            <span className="text-slate-400 ml-1">
                              → {r.targetNextReferenceId}
                            </span>
                          </td>
                          <td className="p-2.5">
                            {r.reached50 ? (
                              <div>
                                <span className="text-amber-300 font-bold">
                                  Blokk #{r.first50BlockNumber} (
                                  {((r.first50WinRate || 0) * 100).toFixed(1)} %)
                                </span>
                                <div className="text-[10px] text-slate-400">
                                  {r.first50Wins}S/{r.first50Losses}T (+{r.first50Draws}R) •{' '}
                                  {r.first50ModelId}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-500">Ikke nådd ennå</span>
                            )}
                          </td>
                          <td className="p-2.5">
                            {r.reached60 ? (
                              <div>
                                <span className="text-emerald-400 font-bold">
                                  Blokk #{r.first60BlockNumber} (
                                  {((r.first60WinRate || 0) * 100).toFixed(1)} %) →{' '}
                                  {r.targetNextReferenceId}
                                </span>
                                <div className="text-[10px] text-slate-400">
                                  {r.first60Wins}S/{r.first60Losses}T (+{r.first60Draws}R) •{' '}
                                  {r.first60ModelId}
                                </div>
                                {r.thresholdNote && (
                                  <div className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px]">
                                    {r.thresholdNote}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-500">Ikke nådd ennå</span>
                            )}
                          </td>
                          <td className="p-2.5 font-bold text-white">
                            {r.decidedGamesBetween50And60 !== null
                              ? `${r.decidedGamesBetween50And60} avgjorte`
                              : '—'}
                          </td>
                          <td className="p-2.5 text-slate-200">
                            {r.totalGamesBetween50And60 !== null
                              ? `${r.totalGamesBetween50And60} partier (${
                                  r.drawsBetween50And60 || 0
                                } remis)`
                              : '—'}
                          </td>
                          <td className="p-2.5 text-slate-200">
                            {r.trainingMsBetween50And60 !== null ? (
                              <div>
                                <span>{formatDurationMs(r.trainingMsBetween50And60)}</span>
                                <div className="text-[10px] text-slate-400">
                                  {r.optimizerStepsBetween50And60 ?? 0} steg
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-2.5 text-slate-200">
                            {r.cumulativeDecidedGamesTo60 !== null ? (
                              <div>
                                <span className="text-white font-bold">
                                  {r.cumulativeDecidedGamesTo60} avgj. / {r.cumulativeTotalGamesTo60}{' '}
                                  totalt
                                </span>
                                <div className="text-[10px] text-slate-400">
                                  {r.cumulativeOptimizerStepsTo60 ?? 0} steg •{' '}
                                  {formatDurationMs(r.cumulativeTrainingMsTo60 || 0)}
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-2.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                r.status === 'Terskel nådd'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                  : r.status === 'Pågår'
                                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                                  : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                              }`}
                            >
                              {r.status === 'Terskel nådd'
                                ? `Terskel nådd (${r.targetNextReferenceId})`
                                : r.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Generasjonstabell (M0, M1, M2 …): Dato passert, Totalt antall spilte partier per generasjon, Gjennomsnittlig seiersandel & Oppnådd rating */}
              <div className="bg-[#111726]/95 border border-amber-500/30 rounded-2xl p-4 space-y-4 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-white">
                        Generasjonstabell (5M0, 5M1, 5M2 …): Dato passert, Spilte partier per generasjon, Gjennomsnittlig seiersandel & Oppnådd rating
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-mono tabular-nums">
                        5M0 = {customEloConfig.m0AnchorElo} • Skala S = {customEloConfig.logisticScale} • Prior α = {customEloConfig.bayesianPriorGames}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Oversikt over hver generasjon <strong>5M0, 5M1, 5M2 …</strong> (samt pågående kandidat <strong>5M{lab.references.length}</strong>) med tidspunkt passert, totalt antall spilte partier per generasjon, gjennomsnittlig seiersandel og oppnådd 5×5 Elo-rating.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setMVersionSortOrder((prev) => (prev === 'm_asc' ? 'elo_desc' : 'm_asc'))
                      }
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-slate-200 text-xs font-mono cursor-pointer"
                    >
                      {mVersionSortOrder === 'm_asc'
                        ? 'Sortering: 5M0 → M-Kandidat'
                        : 'Sortering: Høyest Rating'}
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenFullGenerationHistory}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold transition cursor-pointer"
                    >
                      <Calculator className="w-3.5 h-3.5 text-amber-400" />
                      <span>Tilpass Elo-kalkulator & Full liste</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                    <thead className="bg-slate-900/95 text-slate-400 uppercase text-[10px]">
                      <tr>
                        <th className="p-2.5">Generasjon (M-nr.)</th>
                        <th className="p-2.5">Dato passert / Oppnådd</th>
                        <th className="p-2.5">Totalt spilte partier per generasjon</th>
                        <th className="p-2.5">Gjennomsnittlig seiersandel</th>
                        <th className="p-2.5">Oppnådd rating (5×5 Elo)</th>
                        <th className="p-2.5">Status & Spill mot</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {generationSummaryRows.map((row) => {
                        const isCand = row.status === 'Under trening (Kandidat)';
                        const isActiveRef = row.status === 'Aktiv frossen referanse';
                        return (
                          <tr
                            key={`gen_summary_${row.botKey}`}
                            className={
                              isCand
                                ? 'bg-emerald-500/10 hover:bg-emerald-500/15'
                                : isActiveRef
                                ? 'bg-sky-500/10 hover:bg-sky-500/15'
                                : 'hover:bg-white/5'
                            }
                          >
                            {/* 1. Generasjon (M0, M1, M2...) */}
                            <td className="p-2.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`px-2 py-0.5 rounded font-bold text-xs ${
                                    isCand
                                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                                      : isActiveRef
                                      ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                                      : 'bg-slate-800 text-slate-200 border border-white/15'
                                  }`}
                                >
                                  {row.generationId}
                                </span>
                                {row.opponentId ? (
                                  <span className="text-[10px] text-sky-300">
                                    mot {displayBotTag(row.opponentId ?? '')}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-400">
                                    Startmodell (Steg 0)
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {row.modelVersionId}
                              </div>
                            </td>

                            {/* 2. Dato passert */}
                            <td className="p-2.5">
                              {row.botKey === 'M0' ? (
                                <div>
                                  {row.passedNextAtIso ? (
                                    <>
                                      <div className="text-emerald-300 font-bold">
                                        Passert til {row.nextGenerationId}: {formatFullDateTime(row.passedNextAtIso)}
                                      </div>
                                      <div className="text-[10px] text-slate-400">
                                        Opprettet (5M0): {formatFullDateTime(row.createdAtIso)}
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div className="text-sky-300 font-bold">
                                        Ikke passert ennå (Aktiv motpart)
                                      </div>
                                      <div className="text-[10px] text-slate-400">
                                        Frosset ved start: {formatFullDateTime(row.createdAtIso)}
                                      </div>
                                    </>
                                  )}
                                </div>
                              ) : isCand ? (
                                <div>
                                  <div className="text-amber-300 font-bold">
                                    Pågår (sikter mot ≥ {(lab.params.promotionWinRateThreshold * 100).toFixed(0)} %)
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    Startet mot {displayBotTag(row.opponentId ?? '')}: {formatFullDateTime(row.createdAtIso)}
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div className="text-emerald-300 font-bold">
                                    {formatFullDateTime(row.datePassedIso)}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {row.passedNextAtIso
                                      ? `Viderepassert til ${row.nextGenerationId}: ${formatFullDateTime(row.passedNextAtIso)}`
                                      : 'Nåværende aktive referanse'}
                                  </div>
                                </div>
                              )}
                            </td>

                            {/* 3. Totalt antall spilte partier per generasjon */}
                            <td className="p-2.5">
                              <div className="font-bold text-white">
                                {row.totalGamesInGeneration.toLocaleString('nb-NO')} partier i generasjonen
                              </div>
                              <div className="text-[10px] text-slate-300 mt-0.5">
                                {row.decidedGamesInGeneration} avgjorte (
                                <span className="text-emerald-400">{row.winsInGeneration}S</span> /{' '}
                                <span className="text-rose-400">{row.lossesInGeneration}T</span>) •{' '}
                                <span className="text-amber-300">{row.drawsInGeneration} remis</span> •{' '}
                                {row.blocksInGeneration} {row.blocksInGeneration === 1 ? 'blokk' : 'blokker'}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Kumulativt totalt: {row.cumulativeTotalGames.toLocaleString('nb-NO')} partier
                              </div>
                            </td>

                            {/* 4. Gjennomsnittlig seiersandel */}
                            <td className="p-2.5">
                              {row.averageWinRate !== null ? (
                                <div>
                                  <div className="text-white font-bold text-xs">
                                    {(row.averageWinRate * 100).toFixed(1)} % snitt i generasjonen
                                  </div>
                                  <div className="text-[10px] text-slate-400 mt-0.5">
                                    {row.qualifyingWinRate !== null && !isCand && row.botKey !== 'M0'
                                      ? `Ved passering: ${(row.qualifyingWinRate * 100).toFixed(1)} %`
                                      : row.botKey === 'M0' && row.qualifyingWinRate !== null
                                      ? `Passert ved: ${(row.qualifyingWinRate * 100).toFixed(1)} %`
                                      : row.meanBlockWinRate !== null
                                      ? `Blokksnitt: ${(row.meanBlockWinRate * 100).toFixed(1)} %`
                                      : ''}
                                  </div>
                                </div>
                              ) : row.botKey === 'M0' ? (
                                <div>
                                  <span className="text-slate-300 font-bold">50.0 % (Startanker)</span>
                                  <div className="text-[10px] text-slate-500">0 partier spilt mot 5M0 ennå</div>
                                </div>
                              ) : (
                                <span className="text-slate-500">Ikke spilt avgjorte partier ennå</span>
                              )}
                            </td>

                            {/* 5. Oppnådd rating */}
                            <td className="p-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold text-xs">
                                  {row.achievedRating} Elo
                                </span>
                                {row.botKey !== 'M0' && row.ratingDeltaFromPrev !== null && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      row.ratingDeltaFromPrev >= 0
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-rose-500/20 text-rose-300'
                                    }`}
                                  >
                                    {row.ratingDeltaFromPrev >= 0
                                      ? `+${row.ratingDeltaFromPrev}`
                                      : row.ratingDeltaFromPrev}{' '}
                                    mot {displayBotTag(row.opponentId ?? '')}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {row.botKey === 'M0'
                                  ? 'Fast startanker i 5×5-formatet'
                                  : `Kumulativt ${
                                      row.ratingDeltaFromM0 >= 0
                                        ? `+${row.ratingDeltaFromM0}`
                                        : row.ratingDeltaFromM0
                                    } Elo over 5M0${
                                      row.ratingCiLower !== null && row.ratingCiUpper !== null
                                        ? ` • 95% KI [${row.ratingCiLower}, ${row.ratingCiUpper}]`
                                        : ''
                                    }`}
                              </div>
                            </td>

                            {/* 6. Status & Spill mot */}
                            <td className="p-2.5">
                              <div className="flex flex-col gap-1 items-start">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    isCand
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                      : isActiveRef
                                      ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                                      : 'bg-purple-500/20 text-purple-300 border border-purple-400/30'
                                  }`}
                                >
                                  {row.status}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => startNewInteractiveGame(row.botKey, 1, true)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold cursor-pointer"
                                >
                                  Spill mot {row.generationId.split(' ')[0]}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUBTAB 2: RAPPORT OG EKSPORT */}
          {activeSubTab === 'report' && (
            <div className="bg-[#111726]/95 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-5 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white">
                    Kjøringsrapport og CSV-eksport (Ett Modellforløp 5M0 → 5M1 → 5M2 …)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Inneholder konfigurasjon, start- og sluttid, aktiv treningstid, stoppårsak,
                    treningsmengde 50 % → 60 % per referansegenerasjon, blokkresultater og
                    generasjonshistorikk.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => downloadFullRunReportMarkdown(lab, isRunning)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Last ned komplett rapport (.md)</span>
                  </button>
                  <button
                    onClick={() => downloadTrainingEffort50To60Csv(effort50To60Rows)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 font-bold text-xs cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>CSV: 50 % → 60 % per generasjon</span>
                  </button>
                  <button
                    onClick={() =>
                      downloadEvaluationsCsv([...lab.blockLog, ...incompleteBlockSnapshots])
                    }
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 font-bold text-xs cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>CSV: Måleblokker</span>
                  </button>
                  <button
                    onClick={() => downloadReferenceHistoryCsv(lab.references)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 font-bold text-xs cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>CSV: Generasjonshistorikk (5M0, 5M1…)</span>
                  </button>
                  <button
                    onClick={() => downloadStopPointsCsv(lab.stopPoints)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-200 font-bold text-xs cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>CSV: Stopp-punkter ({lab.stopPoints.length})</span>
                  </button>
                </div>
              </div>

              {/* 1. Konfigurasjon, Start/Sluttid, Aktiv treningstid og Stoppårsak */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
                <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3.5 space-y-1.5">
                  <div className="text-sky-300 font-bold uppercase">
                    Kjøringstidspunkt, Aktiv Treningstid og Stoppårsak
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Kjørings-ID:</span>
                    <span className="text-white font-bold">{lab.runId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Starttid:</span>
                    <span className="text-slate-200">{lab.runStartedAt || 'Ikke startet'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Sluttid:</span>
                    <span className="text-slate-200">
                      {lab.runEndedAt || (isRunning ? 'Pågår' : 'Ikke avsluttet')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Aktiv treningstid:</span>
                    <span className="text-emerald-300 font-bold">
                      {formatDurationMs(lab.elapsedTrainingMs)} ({Math.round(lab.elapsedTrainingMs)}{' '}
                      ms)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Totalt spilte partier:</span>
                    <span className="text-white font-bold">{lab.totalTrainingGames}</span>
                  </div>
                  <div className="pt-1 border-t border-white/10">
                    <span className="text-slate-400 block">Stoppårsak:</span>
                    <span className="text-amber-300 font-bold">
                      {lab.lastStopReason ||
                        (isRunning ? 'Kjøring pågår' : 'Ingen stoppbetingelse utløst ennå')}
                    </span>
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3.5 space-y-1.5">
                  <div className="text-emerald-300 font-bold uppercase">
                    Modellforløp og Progresjonsregel (5M0 → 5M1 → 5M2 …)
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Startmodell:</span>
                    <span className="text-white font-bold">
                      Frosset som referanse 5M0 ved steg 0
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Aktiv lærende kandidat:</span>
                    <span className="text-emerald-300">{candidate.getModelVersionLabel()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Blokkstørrelse:</span>
                    <span className="text-white font-bold">
                      {lab.params.decidedGamesPerBlock} avgjorte partier (remiser utenfor beregning)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Seiersandel-formel:</span>
                    <span className="text-emerald-300">seire / (seire + tap)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Ved &ge; 60 % seire:</span>
                    <span className="text-sky-300">
                      Frys som 5M{lab.references.length}, bytt motpart og fortsett fra opparbeidet tilstand
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Nettverk & Seed:</span>
                    <span className="text-slate-200">
                      1-ply MLP (335→128→128→1), lr={lab.params.learningRate}, seed={lab.seed}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2. Generasjonshistorikk (M0, M1, M2...) i rapporten */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Generasjonshistorikk (5M0, 5M1, 5M2 …)
                </div>
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead className="bg-slate-900 text-slate-400 text-[10px] uppercase">
                      <tr>
                        <th className="p-2">Generasjon</th>
                        <th className="p-2">Passerte mot</th>
                        <th className="p-2">Kandidatens Modell-ID ved frysing</th>
                        <th className="p-2">Seire / Avgjorte</th>
                        <th className="p-2">Tap</th>
                        <th className="p-2">Remiser</th>
                        <th className="p-2">Totalt partier ved frysing</th>
                        <th className="p-2">Optimizer-steg</th>
                        <th className="p-2">Aktiv treningstid</th>
                        <th className="p-2">Vektsjekksum</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {lab.references.map((ref) => (
                        <tr key={ref.refId}>
                          <td className="p-2 font-bold text-sky-300">{displayBotTag(ref.refId ?? '')}</td>
                          <td className="p-2 text-slate-300">
                            {displayBotTag(ref.defeatedRefId ?? '') || 'Startmodell'}
                          </td>
                          <td className="p-2 text-white">{ref.candidateModelVersion}</td>
                          <td className="p-2 text-emerald-400 font-bold">
                            {ref.isStartModel
                              ? 'Frossen startmodell (steg 0)'
                              : `${(ref.winRate * 100).toFixed(1)} % (${ref.wins}/${
                                  ref.decidedGames
                                })`}
                          </td>
                          <td className="p-2 text-rose-400">
                            {ref.isStartModel ? '—' : ref.losses}
                          </td>
                          <td className="p-2 text-amber-300">
                            {ref.isStartModel ? '—' : ref.draws}
                          </td>
                          <td className="p-2 text-slate-300">{ref.promotedAtTrainingGames}</td>
                          <td className="p-2 text-slate-300">{ref.promotedAtOptimizerSteps}</td>
                          <td className="p-2 text-slate-300">
                            {ref.isStartModel ? '0s' : formatDurationMs(ref.elapsedTrainingMs)}
                          </td>
                          <td className="p-2 text-slate-400">{ref.weightsChecksum}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUBTAB 3: MÅLEBLOKKER I DET SAMMENHENGENDE MODELLFORLØPET */}
          {activeSubTab === 'blocks' && (
            <div className="bg-[#111726]/95 border border-white/10 rounded-2xl p-4 space-y-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Måleblokker i det Sammenhengende Modellforløpet
                  </h3>
                  <p className="text-xs text-slate-400">
                    Filtrer etter frossen referansegenerasjon (5M0, 5M1, 5M2 …). En ufullført måleblokk
                    ved stopp merkes «Ufullført (gir ikke opprykk)».
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={filterRefId}
                    onChange={(e) => setFilterRefId(e.target.value)}
                    className="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white"
                  >
                    <option value="ALL">Alle referansegenerasjoner (5M0, 5M1…)</option>
                    {lab.references.map((r) => (
                      <option key={r.refId} value={r.refId}>
                        Mot {displayBotTag(r.refId ?? '')}
                      </option>
                    ))}
                  </select>

                  <button
                    onClick={() => downloadEvaluationsCsv(allBlockRowsIncludingIncomplete)}
                    disabled={allBlockRowsIncludingIncomplete.length === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-bold transition cursor-pointer disabled:opacity-40"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Eksporter blokkresultater (CSV)</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[420px] rounded-xl border border-white/10">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead className="bg-slate-900/95 text-slate-400 text-[10px] uppercase sticky top-0">
                    <tr>
                      <th className="p-2.5">Blokk #</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Motpart (Referanse)</th>
                      <th className="p-2.5">Kandidatens Modell-ID</th>
                      <th className="p-2.5">Seire</th>
                      <th className="p-2.5">Tap</th>
                      <th className="p-2.5">Remiser</th>
                      <th className="p-2.5">Seiersandel</th>
                      <th className="p-2.5">Totalt partier</th>
                      <th className="p-2.5">Optimizer-steg</th>
                      <th className="p-2.5">Treningstid</th>
                      <th className="p-2.5">Partilogger</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {allBlockRowsIncludingIncomplete.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="p-8 text-center text-slate-500">
                          Ingen måleblokker er startet ennå. Klikk «Start trening mot 5M0» eller
                          «Fullfør pågående måleblokk nå».
                        </td>
                      </tr>
                    ) : (
                      allBlockRowsIncludingIncomplete.map((r) => (
                        <tr
                          key={r.id}
                          className={
                            !r.isComplete
                              ? 'bg-amber-500/10 hover:bg-amber-500/15'
                              : r.promotedAfterBlock
                              ? 'bg-emerald-500/10 hover:bg-emerald-500/15'
                              : 'hover:bg-white/5'
                          }
                        >
                          <td className="p-2.5 text-slate-300">
                            #{r.blockNumber}{' '}
                            <span className="text-[10px] text-slate-500">
                              (gen #{r.blockInGenerationNumber})
                            </span>
                          </td>
                          <td className="p-2.5">
                            {r.isComplete ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                Fullført ({r.decidedGames} avgj.)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                                Ufullført ({r.decidedGames}/{lab.params.decidedGamesPerBlock} — gir
                                ikke opprykk)
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-sky-300 font-bold">{r.referenceId}</td>
                          <td className="p-2.5 text-slate-300">
                            <span>{r.candidateModelVersion}</span>
                            {r.promotedModelVersion && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-bold">
                                → Frosset som {r.promotedModelVersion}
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-emerald-400 font-bold">{r.wins}</td>
                          <td className="p-2.5 text-rose-400 font-bold">{r.losses}</td>
                          <td className="p-2.5 text-amber-300">{r.draws}</td>
                          <td
                            className={`p-2.5 font-bold ${
                              r.isComplete &&
                              r.winRate >= lab.params.promotionWinRateThreshold
                                ? 'text-emerald-400'
                                : 'text-slate-200'
                            }`}
                          >
                            {r.decidedGames > 0
                              ? `${(r.winRate * 100).toFixed(1)} % (${r.wins}/${r.decidedGames})`
                              : '—'}
                          </td>
                          <td className="p-2.5 text-slate-300">
                            {r.totalTrainingGames.toLocaleString('nb-NO')}
                          </td>
                          <td className="p-2.5 text-slate-300">
                            {r.candidateOptimizerSteps.toLocaleString('nb-NO')}
                          </td>
                          <td className="p-2.5 text-slate-300">
                            {formatDurationMs(r.elapsedTrainingMs)}
                          </td>
                          <td className="p-2.5">
                            <button
                              onClick={() =>
                                setInspectedBlockId(inspectedBlockId === r.id ? null : r.id)
                              }
                              className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[10px] font-bold cursor-pointer"
                            >
                              {inspectedBlockId === r.id
                                ? 'Skjul logg'
                                : `Se ${r.recordedGames.length} partier`}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {inspectedBlockRow && (
                <div className="bg-slate-950/90 border border-sky-500/30 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-sky-300">
                      Partilogger for Blokk #{inspectedBlockRow.blockNumber} (
                      {inspectedBlockRow.isComplete
                        ? 'Fullført'
                        : 'Ufullført — gir ikke opprykk'}{' '}
                      • Kandidat mot {inspectedBlockRow.referenceId} • Modell-ID:{' '}
                      {inspectedBlockRow.candidateModelVersion})
                    </div>
                    <button
                      onClick={() => setInspectedBlockId(null)}
                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      Lukk
                    </button>
                  </div>
                  <div className="max-h-[220px] overflow-y-auto border border-white/10 rounded-lg divide-y divide-white/5 text-[11px] font-mono">
                    {inspectedBlockRow.recordedGames.map((g) => (
                      <div
                        key={g.gameIndex}
                        className="p-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                      >
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-slate-500">
                            Blokkparti #{g.gameIndex} (Globalt #{g.globalGameNumber})
                          </span>
                          <span className="text-slate-300">
                            ({g.candidateColor === 1 ? 'Kandidat Hvit' : 'Kandidat Svart'})
                          </span>
                          <span
                            className={`px-1.5 py-0.2 rounded font-bold ${
                              g.resultForCandidate === 'win'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : g.resultForCandidate === 'draw'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {g.resultForCandidate === 'win'
                              ? 'SEIER (1)'
                              : g.resultForCandidate === 'draw'
                              ? 'REMIS (utenfor nevner)'
                              : 'TAP (0)'}
                          </span>
                          <span className="text-slate-400">
                            ({g.plies} ply, {g.terminationReason})
                          </span>
                        </div>
                        <div className="text-slate-400 truncate max-w-[440px]">
                          {g.movesNotation.join(' ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 4: BOTLISTE OG GENERASJONSHISTORIKK (LÆRENDE KANDIDAT OG M0, M1, M2 ...) + TILPASSET ELO-KALKULATOR */}
          {activeSubTab === 'references' && (
            <div
              ref={botListSectionRef}
              className="bg-[#111726]/95 border border-sky-500/30 rounded-2xl p-4 sm:p-5 space-y-5 shadow-xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-white">
                      Alle AI-versjoner med M-nummer og Estimert Elo (5M0 … M
                      {lab.references.length - 1} + 5M{lab.references.length}-Kandidat)
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-mono tabular-nums">
                      Intern 5×5 Elo-skala (5M0 anker = {customEloConfig.m0AnchorElo})
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Viser alle lagrede AI-versjoner med M-nummer, partier i simuleringen, samlet
                    treningsmengde, estimert 5×5 Elo fra vår tilpassede kalkulator, status,
                    tidspunkt for siste lagring og direkte knapp for «Spill mot».
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setMVersionSortOrder((prev) => (prev === 'm_asc' ? 'elo_desc' : 'm_asc'))
                    }
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-slate-200 text-xs font-mono cursor-pointer"
                  >
                    {mVersionSortOrder === 'm_asc'
                      ? 'Rekkefølge: 5M0 → M-Kandidat'
                      : 'Rekkefølge: Høyest Elo først'}
                  </button>
                  <button
                    onClick={() => downloadSavedBotGenerationsCsv(savedBotGenerationsList)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-bold cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Eksporter AI-versjoner & Elo (CSV)</span>
                  </button>
                  <button
                    onClick={() => downloadReferenceHistoryCsv(lab.references)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>CSV: Frosne referanser</span>
                  </button>
                </div>
              </div>

              {/* TILPASSET 5×5 SIMULERING ELO-KALKULATOR */}
              <div className="bg-slate-900/95 border border-amber-500/35 rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <Calculator className="w-4 h-4 text-amber-400 shrink-0" />
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-white">
                        Tilpasset Elo-kalkulator for 5×5-simuleringen (5M0 → 5M1 → 5M2 …)
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Tilpasset vårt kontinuerlige modellforløp der kun kandidaten lærer mot én aktiv frossen referanse, remiser logges utenfor opprykksnevneren som standard, og opprykk skjer ved &ge; {(lab.params.promotionWinRateThreshold * 100).toFixed(0)} % seire.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCustomEloConfig({ ...DEFAULT_CUSTOM_SIMULATION_ELO_CONFIG })
                    }
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-mono text-slate-300 cursor-pointer"
                  >
                    Tilbakestill kalkulator (Standard)
                  </button>
                </div>

                {/* Del 1: Kalkulator-konfigurasjon som styrer hele AI-versjonslisten i sanntid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs font-mono">
                  <div className="bg-slate-950/90 border border-white/10 rounded-xl p-2.5 space-y-1">
                    <label className="block text-[10px] text-slate-400 uppercase">
                      1. Start-anker R(5M0)
                    </label>
                    <input
                      type="number"
                      min={400}
                      max={3000}
                      step={50}
                      value={customEloConfig.m0AnchorElo}
                      onChange={(e) =>
                        setCustomEloConfig((prev) => ({
                          ...prev,
                          m0AnchorElo: Math.max(100, Number(e.target.value) || 1000),
                        }))
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-white font-bold tabular-nums"
                    />
                    <div className="text-[10px] text-slate-500">
                      Nullpunkt for 5M0 i 5×5
                    </div>
                  </div>

                  <div className="bg-slate-950/90 border border-white/10 rounded-xl p-2.5 space-y-1">
                    <label className="block text-[10px] text-slate-400 uppercase">
                      2. Logistisk skala (S)
                    </label>
                    <select
                      value={customEloConfig.logisticScale}
                      onChange={(e) =>
                        setCustomEloConfig((prev) => ({
                          ...prev,
                          logisticScale: Number(e.target.value) || 400,
                        }))
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-white font-bold tabular-nums"
                    >
                      <option value={400}>400 (+70 Elo ved 60 %)</option>
                      <option value={320}>320 (+56 Elo ved 60 %)</option>
                      <option value={250}>250 (+44 Elo ved 60 %)</option>
                      <option value={500}>500 (+88 Elo ved 60 %)</option>
                    </select>
                    <div className="text-[10px] text-slate-500">
                      ΔR = S · log10(p / (1−p))
                    </div>
                  </div>

                  <div className="bg-slate-950/90 border border-white/10 rounded-xl p-2.5 space-y-1">
                    <label className="block text-[10px] text-slate-400 uppercase">
                      3. Håndtering av remiser
                    </label>
                    <select
                      value={customEloConfig.scoreFormula}
                      onChange={(e) =>
                        setCustomEloConfig((prev) => ({
                          ...prev,
                          scoreFormula: e.target.value as CustomSimulationEloConfig['scoreFormula'],
                        }))
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-white font-bold"
                    >
                      <option value="decided_only">Kun avgjorte: S / (S + T)</option>
                      <option value="draws_half_weight">Inkl. remis: (S + 0.5R) / N</option>
                    </select>
                    <div className="text-[10px] text-slate-500">
                      {customEloConfig.scoreFormula === 'decided_only'
                        ? 'Følger 60%-opprykkskravet'
                        : 'Klassisk FIDE-score med ½p'}
                    </div>
                  </div>

                  <div className="bg-slate-950/90 border border-white/10 rounded-xl p-2.5 space-y-1">
                    <label className="block text-[10px] text-slate-400 uppercase">
                      4. Simuleringsgrunnlag
                    </label>
                    <select
                      value={customEloConfig.aggregationMode}
                      onChange={(e) =>
                        setCustomEloConfig((prev) => ({
                          ...prev,
                          aggregationMode:
                            e.target.value as CustomSimulationEloConfig['aggregationMode'],
                        }))
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-white font-bold"
                    >
                      <option value="qualifying_block">Kvalifiserings-/aktiv blokk</option>
                      <option value="weighted_all_blocks">EWMA-vektet over blokker</option>
                      <option value="cumulative_vs_ref">Alle partier mot referanse</option>
                    </select>
                    <div className="text-[10px] text-slate-500">
                      Partigrunnlag per M-versjon
                    </div>
                  </div>

                  <div className="bg-slate-950/90 border border-white/10 rounded-xl p-2.5 space-y-1">
                    <label className="block text-[10px] text-slate-400 uppercase">
                      5. Bayesiansk demping (α)
                    </label>
                    <select
                      value={customEloConfig.bayesianPriorGames}
                      onChange={(e) =>
                        setCustomEloConfig((prev) => ({
                          ...prev,
                          bayesianPriorGames: Number(e.target.value),
                        }))
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-white font-bold tabular-nums"
                    >
                      <option value={0}>0 (Rå udempet score)</option>
                      <option value={2}>2 (Lett stabilisering - std.)</option>
                      <option value={6}>6 (Moderat demping)</option>
                      <option value={12}>12 (Konservativ ved få partier)</option>
                    </select>
                    <div className="text-[10px] text-slate-500">
                      p_eff = (W + 0.5α) / (N + α)
                    </div>
                  </div>
                </div>

                {/* Del 2: Interaktiv testkalkulator for simuleringspartier mot valgt M-versjon */}
                <div className="bg-slate-950/90 border border-white/10 rounded-xl p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-300">
                      Interaktiv Simuleringskalkulator: Beregn Elo ut fra spill mot valgt M-versjon
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCalcRefBotKey(activeRef.refId);
                          setCalcWins(candidate.currentBlock.wins);
                          setCalcLosses(candidate.currentBlock.losses);
                          setCalcDraws(candidate.currentBlock.draws);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-[11px] font-mono text-sky-200 cursor-pointer"
                      >
                        Hent pågående blokk ({candidate.currentBlock.wins}S/{candidate.currentBlock.losses}T mot {displayBotTag(activeRef.refId ?? '')})
                      </button>
                      {lab.blockLog.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const lastBlk = lab.blockLog[lab.blockLog.length - 1];
                            setCalcRefBotKey(lastBlk.referenceId);
                            setCalcWins(lastBlk.wins);
                            setCalcLosses(lastBlk.losses);
                            setCalcDraws(lastBlk.draws);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-[11px] font-mono text-emerald-200 cursor-pointer"
                        >
                          Hent siste fullførte blokk (#{lab.blockLog[lab.blockLog.length - 1].blockNumber})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs font-mono tabular-nums">
                    <div className="md:col-span-3 space-y-1">
                      <label className="block text-[10px] text-slate-400">
                        Motpart (M-versjon)
                      </label>
                      <select
                        value={calcRefBotKey}
                        onChange={(e) => setCalcRefBotKey(e.target.value)}
                        className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white font-bold"
                      >
                        {sortedMVersionList.map((e) => (
                          <option key={`calc_opt_${e.botKey}`} value={e.botKey}>
                            {displayBotTag(e.mNumber)} ({e.estimatedSimElo} Elo)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2 space-y-1">
                      <label className="block text-[10px] text-emerald-400">
                        Seire (S)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        value={calcWins}
                        onChange={(e) => setCalcWins(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-emerald-500/40 rounded-lg px-2.5 py-1.5 text-emerald-300 font-bold"
                      />
                    </div>

                    <div className="md:col-span-2 space-y-1">
                      <label className="block text-[10px] text-rose-400">
                        Tap (T)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        value={calcLosses}
                        onChange={(e) => setCalcLosses(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-rose-500/40 rounded-lg px-2.5 py-1.5 text-rose-300 font-bold"
                      />
                    </div>

                    <div className="md:col-span-2 space-y-1">
                      <label className="block text-[10px] text-amber-300">
                        Remiser (R)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        value={calcDraws}
                        onChange={(e) => setCalcDraws(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-amber-200 font-bold"
                      />
                    </div>

                    <div className="md:col-span-3 bg-slate-900/95 border border-amber-400/40 rounded-xl p-2.5 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-slate-400">Estimert 5×5 Elo:</span>
                        <span className="text-sm font-bold text-amber-300">
                          {interactiveCalcResult.estimatedElo !== null
                            ? `${interactiveCalcResult.estimatedElo} Elo`
                            : `${interactiveCalcResult.opponentElo} Elo`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">
                          Seiersandel:{' '}
                          <strong className="text-white">
                            {interactiveCalcResult.rawWinRateDecided !== null
                              ? `${(interactiveCalcResult.rawWinRateDecided * 100).toFixed(1)}%`
                              : '—'}
                          </strong>
                        </span>
                        <span
                          className={`font-bold ${
                            (interactiveCalcResult.deltaElo ?? 0) >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          ΔElo:{' '}
                          {interactiveCalcResult.deltaElo !== null
                            ? interactiveCalcResult.deltaElo >= 0
                              ? `+${interactiveCalcResult.deltaElo}`
                              : interactiveCalcResult.deltaElo
                            : '0'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 flex items-center justify-between">
                        <span>
                          95% KI:{' '}
                          {interactiveCalcResult.eloCiLower !== null
                            ? `[${interactiveCalcResult.eloCiLower}, ${interactiveCalcResult.eloCiUpper}]`
                            : '—'}
                        </span>
                        <span
                          className={
                            (interactiveCalcResult.rawWinRateDecided ?? 0) >=
                            lab.params.promotionWinRateThreshold
                              ? 'text-emerald-400 font-bold'
                              : 'text-amber-300'
                          }
                        >
                          {(interactiveCalcResult.rawWinRateDecided ?? 0) >=
                          lab.params.promotionWinRateThreshold
                            ? 'Kvalifiserer til ny M!'
                            : `Krav: +${interactiveCalcResult.requiredDeltaForPromotion} Elo`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] font-mono text-slate-400 bg-slate-900/70 px-3 py-1.5 rounded-lg border border-white/5">
                    Formel: <span className="text-slate-200">{interactiveCalcResult.formulaText}</span>
                  </div>
                </div>
              </div>

              {/* Generasjonstabell (M0, M1, M2 …): Dato passert, Totalt antall spilte partier per generasjon, Gjennomsnittlig seiersandel & Oppnådd rating */}
              <div className="bg-slate-900/90 border border-emerald-500/30 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-white">
                      Generasjonsoversikt (5M0, 5M1, 5M2 …): Dato passert, Totalt antall spilte partier per generasjon, Gjennomsnittlig seiersandel & Oppnådd rating
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Oppsummerer hver generasjon fra startmodellen 5M0 til pågående kandidat 5M{lab.references.length}.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                    <thead className="bg-slate-950/95 text-slate-400 text-[10px] uppercase">
                      <tr>
                        <th className="p-2.5">Generasjon</th>
                        <th className="p-2.5">Dato passert / Oppnådd</th>
                        <th className="p-2.5">Totalt antall spilte partier per generasjon</th>
                        <th className="p-2.5">Gjennomsnittlig seiersandel</th>
                        <th className="p-2.5">Oppnådd rating</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {generationSummaryRows.map((row) => {
                        const isCand = row.status === 'Under trening (Kandidat)';
                        const isActiveRef = row.status === 'Aktiv frossen referanse';
                        return (
                          <tr
                            key={`ref_gen_summary_${row.botKey}`}
                            className={
                              isCand
                                ? 'bg-emerald-500/10'
                                : isActiveRef
                                ? 'bg-sky-500/10'
                                : 'hover:bg-white/5'
                            }
                          >
                            <td className="p-2.5">
                              <span
                                className={`px-2 py-0.5 rounded font-bold text-xs ${
                                  isCand
                                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                                    : isActiveRef
                                    ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                                    : 'bg-slate-800 text-slate-200 border border-white/15'
                                }`}
                              >
                                {row.generationId}
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {row.opponentId ? `Mot ${displayBotTag(row.opponentId ?? '')}` : 'Startmodell (Steg 0)'}
                              </div>
                            </td>
                            <td className="p-2.5">
                              {row.botKey === 'M0' ? (
                                row.passedNextAtIso ? (
                                  <div>
                                    <div className="text-emerald-300 font-bold">
                                      Passert: {formatFullDateTime(row.passedNextAtIso)}
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      Startet: {formatFullDateTime(row.createdAtIso)}
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <div className="text-sky-300 font-bold">
                                      Ikke passert ennå (Aktiv)
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      Startet: {formatFullDateTime(row.createdAtIso)}
                                    </div>
                                  </div>
                                )
                              ) : isCand ? (
                                <span className="text-amber-300 font-bold">Pågår nå</span>
                              ) : (
                                <div>
                                  <div className="text-emerald-300 font-bold">
                                    {formatFullDateTime(row.datePassedIso)}
                                  </div>
                                  {row.passedNextAtIso && (
                                    <div className="text-[10px] text-slate-400">
                                      Slått av {row.nextGenerationId}: {formatFullDateTime(row.passedNextAtIso)}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="p-2.5">
                              <div className="font-bold text-white">
                                {row.totalGamesInGeneration.toLocaleString('nb-NO')} partier
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {row.decidedGamesInGeneration} avgjorte ({row.winsInGeneration}S / {row.lossesInGeneration}T) • {row.drawsInGeneration} remis • Kumulativt: {row.cumulativeTotalGames.toLocaleString('nb-NO')}
                              </div>
                            </td>
                            <td className="p-2.5">
                              {row.averageWinRate !== null ? (
                                <div>
                                  <span className="text-white font-bold">
                                    {(row.averageWinRate * 100).toFixed(1)} %
                                  </span>
                                  {row.qualifyingWinRate !== null && !isCand && (
                                    <div className="text-[10px] text-emerald-300">
                                      Passeringsblokk: {(row.qualifyingWinRate * 100).toFixed(1)} %
                                    </div>
                                  )}
                                </div>
                              ) : row.botKey === 'M0' ? (
                                <span className="text-slate-300">50.0 % (Startanker)</span>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </td>
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold">
                                {row.achievedRating} Elo
                              </span>
                              {row.botKey !== 'M0' && row.ratingDeltaFromPrev !== null && (
                                <span className="ml-1.5 text-[10px] text-emerald-300 font-bold">
                                  ({row.ratingDeltaFromPrev >= 0 ? `+${row.ratingDeltaFromPrev}` : row.ratingDeltaFromPrev})
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Hovedtabell: Lagrede AI-versjoner med M-nummer, simuleringspartier, treningsmengde og estimert 5×5 Elo */}
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                  <thead className="bg-slate-900/95 text-slate-400 text-[10px] uppercase">
                    <tr>
                      <th className="p-2.5">M-nr.</th>
                      <th className="p-2.5">1. Navn og Modell-/Generasjons-ID</th>
                      <th className="p-2.5">2. Format</th>
                      <th className="p-2.5">3. Spill i simuleringen & Totalt i 5×5</th>
                      <th className="p-2.5">4. Samlet treningsmengde frem til versjonen</th>
                      <th className="p-2.5">5. Estimert Elo (Intern 5×5), ΔElo & 95 % KI</th>
                      <th className="p-2.5">6. Status</th>
                      <th className="p-2.5">7. Siste lagring</th>
                      <th className="p-2.5">8. Handling</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {sortedMVersionList.map((entry) => {
                      const isSelectedOnBoard =
                        boardMode === 'human_vs_model' && selectedOpponentId === entry.botKey;
                      const isEloExpanded = expandedEloRowKey === entry.botKey;
                      const genObj = lab.references.find((r) => r.refId === entry.botKey);

                      return (
                        <React.Fragment key={entry.botKey}>
                          <tr
                            className={`${
                              isSelectedOnBoard
                                ? 'bg-emerald-500/15'
                                : entry.status === 'Lærende kandidat'
                                ? 'bg-emerald-500/5 hover:bg-emerald-500/10'
                                : entry.status === 'Aktiv frossen referanse'
                                ? 'bg-sky-500/10 hover:bg-sky-500/15'
                                : 'hover:bg-white/5'
                            }`}
                          >
                            {/* M-nummer */}
                            <td className="p-2.5">
                              <span
                                className={`px-2 py-1 rounded-lg text-xs font-bold inline-block ${
                                  entry.status === 'Lærende kandidat'
                                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                                    : entry.status === 'Aktiv frossen referanse'
                                    ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                                    : 'bg-slate-800 text-slate-200 border border-white/15'
                                }`}
                              >
                                {displayBotTag(entry.mNumber)}
                              </span>
                              {entry.opponentMNumber && (
                                <div className="text-[10px] text-slate-400 mt-1">
                                  mot <strong className="text-sky-300">{entry.opponentMNumber}</strong>
                                </div>
                              )}
                            </td>

                            {/* 1. Navn og modell-/generasjons-ID */}
                            <td className="p-2.5">
                              <div className="font-bold text-white font-sans">{displayBotName(entry.name)}</div>
                              {genObj && <GenerationTagBadges gen={genObj} />}
                              <div className="text-[11px] text-sky-300 mt-0.5">
                                ID: <span className="font-bold">{entry.modelVersionId}</span>
                              </div>
                              <div className="text-[10px] text-slate-400">
                                Vektsjekksum: {entry.weightsChecksum}
                              </div>
                            </td>

                            {/* 2. Brettformat */}
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded bg-white/10 text-white font-bold">
                                {entry.boardFormat}
                              </span>
                            </td>

                            {/* 3. Spill i simuleringen + Antall spilte partier i formatet */}
                            <td className="p-2.5">
                              {entry.botKey === 'M0' ? (
                                <div className="font-bold text-white">
                                  {entry.gamesPlayedInFormat.toLocaleString('nb-NO')} partier (Motpart)
                                </div>
                              ) : (
                                <div className="font-bold text-white">
                                  <span className="text-emerald-400">{entry.simWinsAgainstOpponent}S</span> /{' '}
                                  <span className="text-rose-400">{entry.simLossesAgainstOpponent}T</span> /{' '}
                                  <span className="text-amber-300">+{entry.simDrawsAgainstOpponent}R</span>{' '}
                                  {entry.simWinRateAgainstOpponent !== null && (
                                    <span className="text-sky-300">
                                      ({(entry.simWinRateAgainstOpponent * 100).toFixed(1)} %)
                                    </span>
                                  )}
                                </div>
                              )}
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                Totalt i 5×5: {entry.gamesPlayedInFormat.toLocaleString('nb-NO')} ({entry.decidedGamesInFormat} avgj. • {entry.drawsInFormat} remis)
                              </div>
                            </td>

                            {/* 4. Samlet treningsmengde frem til modellversjonen */}
                            <td className="p-2.5">
                              <div className="text-slate-200 font-bold">
                                {entry.cumulativeTrainingGames.toLocaleString('nb-NO')}{' '}
                                treningspartier ({entry.cumulativeDecidedGames} avgj.)
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {entry.cumulativeOptimizerSteps.toLocaleString('nb-NO')} Adam-steg •{' '}
                                {formatDurationMs(entry.cumulativeTrainingMs)}
                              </div>
                              {genObj && genObj.wallClockSeconds !== undefined && (
                                <div className="text-[10px] text-slate-400">
                                  Denne generasjonen: {formatWallClockNb(genObj.wallClockSeconds)} •{' '}
                                  {(genObj.gamesPlayed ?? 0).toLocaleString('nb-NO')} partier
                                </div>
                              )}
                            </td>

                            {/* 5. Estimert Elo (Intern 5×5) med ΔElo, 95 % KI og forklaring av beregningsgrunnlaget */}
                            <td className="p-2.5 max-w-[310px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-400/40">
                                  {entry.estimatedSimElo} Elo (Intern 5×5)
                                </span>
                                {entry.eloDeltaFromOpponent !== null && entry.botKey !== 'M0' && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      entry.eloDeltaFromOpponent >= 0
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-rose-500/20 text-rose-300'
                                    }`}
                                  >
                                    {entry.eloDeltaFromOpponent >= 0
                                      ? `+${entry.eloDeltaFromOpponent}`
                                      : entry.eloDeltaFromOpponent}{' '}
                                    mot {entry.opponentMNumber}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedEloRowKey(isEloExpanded ? null : entry.botKey)
                                  }
                                  className="text-[10px] text-sky-300 hover:underline cursor-pointer"
                                >
                                  {isEloExpanded ? 'Skjul formel' : 'Vis grunnlag'}
                                </button>
                              </div>
                              {entry.eloCiLower !== null &&
                                entry.eloCiUpper !== null &&
                                entry.botKey !== 'M0' && (
                                  <div className="text-[10px] text-emerald-300/90 mt-0.5">
                                    95 % KI: [{entry.eloCiLower}, {entry.eloCiUpper}] (±{entry.eloPlusMinus95} Elo) • Kumulativt {entry.eloDeltaFromM0 >= 0 ? `+${entry.eloDeltaFromM0}` : entry.eloDeltaFromM0} over 5M0
                                  </div>
                                )}
                              <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                                {entry.eloRating === null
                                  ? `Ikke beregnet (${entry.eloBasisSummary})`
                                  : entry.eloBasisSummary}
                              </div>
                            </td>

                            {/* 6. Status: lærende kandidat, aktiv frossen referanse eller arkivert */}
                            <td className="p-2.5">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  entry.status === 'Lærende kandidat'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                    : entry.status === 'Aktiv frossen referanse'
                                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                                    : 'bg-purple-500/20 text-purple-300 border border-purple-400/30'
                                }`}
                              >
                                {entry.status}
                              </span>
                            </td>

                            {/* 7. Tidspunkt for siste lagring */}
                            <td className="p-2.5">
                              <div className="text-slate-200 text-[11px]">
                                {formatFullDateTime(entry.lastSavedAt)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                IDB: {entry.checkpointKey}
                              </div>
                            </td>

                            {/* 8. Knappen «Spill mot» */}
                            <td className="p-2.5">
                              <div className="flex flex-col gap-1">
                                <button
                                  type="button"
                                  onClick={() => startNewInteractiveGame(entry.botKey, 1, true)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                    isSelectedOnBoard
                                      ? 'bg-emerald-500 text-slate-950 shadow'
                                      : 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200'
                                  }`}
                                >
                                  <Swords className="w-3.5 h-3.5" />
                                  <span>
                                    {isSelectedOnBoard ? 'Valgt på brettet' : 'Spill mot'}
                                  </span>
                                </button>
                                {genObj && !genObj.isStartModel && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setInspectedGenId(
                                        inspectedGenId === genObj.refId ? null : genObj.refId
                                      )
                                    }
                                    className="px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-[10px] text-sky-300 cursor-pointer text-center"
                                  >
                                    {inspectedGenId === genObj.refId
                                      ? 'Skjul partier'
                                      : `Kval. partier (${genObj.qualifyingGames.length})`}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {/* Utvidet forklaring av beregningsgrunnlaget for 5×5 Elo */}
                          {isEloExpanded && (
                            <tr className="bg-slate-950/90">
                              <td colSpan={9} className="p-3 border-l-2 border-amber-400">
                                <div className="text-[11px] font-sans text-slate-200 space-y-1">
                                  <div className="font-bold text-amber-300">
                                    Detaljert beregningsgrunnlag for {displayBotTag(entry.mNumber)} — {displayBotName(entry.name)} ({entry.estimatedSimElo} Elo / {entry.eloLabel}):
                                  </div>
                                  <p>{entry.eloExplanation}</p>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {inspectedGeneration && (
                <div className="bg-slate-950/90 border border-sky-500/30 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-sky-300">
                      Kvalifiserende måleblokk for {displayBotTag(inspectedGeneration.refId ?? '')} (mot{' '}
                      {displayBotTag(inspectedGeneration.defeatedRefId ?? '')})
                    </span>
                    <GenerationTagBadges gen={inspectedGeneration} />
                    <button
                      onClick={() => setInspectedGenId(null)}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Lukk
                    </button>
                  </div>
                  <div className="max-h-[180px] overflow-y-auto divide-y divide-white/5 text-[11px] font-mono">
                    {inspectedGeneration.qualifyingGames.slice(0, 50).map((g) => (
                      <div key={g.gameIndex} className="py-1.5 flex justify-between gap-2">
                        <span>
                          Parti #{g.gameIndex} ({g.candidateColor === 1 ? 'Hvit' : 'Svart'}):{' '}
                          <strong>{g.resultForCandidate.toUpperCase()}</strong> ({g.plies} ply)
                        </span>
                        <span className="text-slate-400 truncate max-w-[380px]">
                          {g.movesNotation.join(' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Direkte duell mellom frosne generasjoner */}
              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3.5 space-y-3">
                <div className="text-xs font-bold text-white">
                  Etterprøvingsduell mellom to frosne generasjoner ({lab.params.decidedGamesPerBlock}{' '}
                  avgjorte partier — endrer aldri frosne vekter)
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={matchModelAId}
                    onChange={(e) => setMatchModelAId(e.target.value)}
                    className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white"
                  >
                    {lab.references.map((r) => (
                      <option key={r.refId} value={r.refId}>
                        Modell A: {displayBotTag(r.refId ?? '')}
                      </option>
                    ))}
                  </select>
                  <span className="text-slate-400 font-mono">mot</span>
                  <select
                    value={matchModelBId}
                    onChange={(e) => setMatchModelBId(e.target.value)}
                    className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white"
                  >
                    {lab.references.map((r) => (
                      <option key={r.refId} value={r.refId}>
                        Modell B: {displayBotTag(r.refId ?? '')}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleRunHeadToHeadMatch}
                    className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-bold cursor-pointer"
                  >
                    Kjør duell
                  </button>
                </div>

                {headToHeadResult && (
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs font-mono flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{headToHeadResult.modelAId}</strong> mot{' '}
                      <strong>{headToHeadResult.modelBId}</strong>:
                    </span>
                    <span className="text-emerald-400 font-bold">
                      Seiersandel for {headToHeadResult.modelAId}:{' '}
                      {(headToHeadResult.winRateA * 100).toFixed(1)} % ({headToHeadResult.winsA}S /{' '}
                      {headToHeadResult.lossesA}T / +{headToHeadResult.draws}R)
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUBTAB 5: VERIFIKASJONSSUITE (10 TESTER) */}
          {activeSubTab === 'verification' && (
            <div className="bg-[#111726]/95 border border-white/10 rounded-2xl p-4 space-y-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Innebygd Verifikasjonssuite (10 Automatiserte Tester — inkl. Stopp/Gjenoppta,
                    Botliste & «Spill mot»)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Dokumenterer med faktisk kjøring at trening kan stoppes, appen lukkes/åpnes og
                    gjenopptas fra lagret tilstand, at kandidaten beholder opparbeidet tilstand, at
                    alle generasjoner bevares, at botlisten vises med intern 5×5 Elo, og at «Spill
                    mot» aldri endrer arkiverte vekter.
                  </p>
                </div>
                <button
                  onClick={handleRunVerificationSuite}
                  disabled={isRunningTests}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {isRunningTests ? 'Kjører 10 tester...' : 'Kjør alle 10 verifikasjonstester nå'}
                </button>
              </div>

              {!verificationResults ? (
                <div className="p-6 text-center text-xs text-slate-400 bg-slate-950/60 rounded-xl border border-white/5">
                  Klikk «Kjør alle 10 verifikasjonstester nå» for å verifisere hele treningsløpet,
                  vedvarende lagring (IDB + Firestore), botliste og «Spill mot».
                </div>
              ) : (
                <div className="space-y-2.5">
                  {verificationResults.map((res) => (
                    <div
                      key={res.id}
                      className={`p-3 rounded-xl border text-xs ${
                        res.passed
                          ? 'bg-emerald-950/20 border-emerald-500/30'
                          : 'bg-rose-950/30 border-rose-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-bold text-white">
                          {res.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-rose-400" />
                          )}
                          <span>{res.title}</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          {res.durationMs.toFixed(1)} ms
                        </span>
                      </div>
                      <p className="text-slate-300 mt-1">{res.summary}</p>
                      <ul className="mt-1.5 space-y-0.5 text-[11px] font-mono text-slate-400 list-disc list-inside">
                        {res.details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      )}
    </div>
  );
};
