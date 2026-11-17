/**
 * Kjøremotor for ratingløpet (plan 017, oppdrag B1). Ingen React her.
 *
 * Løpet går i en fast syklus (ekstern turnering, deretter interne per kategori) og
 * kan stå i timevis. Tilstanden ligger i en RatingRunner per brett, slik at løpet
 * fortsetter selv om React-komponenten avmonteres. UI abonnerer med subscribe().
 *
 * Partiloggen og løpets tilstand lagres i IndexedDB i samme database og store som
 * botlisten, men under egen nøkkel (`rating_run_v1_<brett>`). Botlisten røres bare
 * ved publisering.
 */
import type { LabTournamentBot, PlayableBoardFormat } from './labTournamentBots';
import { displayBotName, displayBotTag } from './botDisplayName';
import {
  canBotPlayOnBoard,
  createNetForBotOnBoard,
  formatBotDisplayTag,
  getBotBrainFormat,
  getBotSearchDepth,
  getBotTags,
  loadTournamentBotsFromIDB,
  normalizeBotFormatRatings,
} from './labTournamentBots';
import { defaultMaxPliesFor, playOneGame } from './matchRunner';
import { INPUT_DIM } from './fiveByFiveEngine';
import type { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { pickSample, type SelectionMode, SELECTION_MODES } from './ratingSelection';
import { createZeroWeightsLike } from '../services/avaBots';
import {
  BRIDGE_CATEGORY_MIN,
  BRIDGE_MAX_SE,
  DEFAULT_ENGINE_OPTIONS,
  MAX_EXTERNAL_REPEATS,
  anchorConsistency,
  bridgeheadStatus,
  computeEstimates,
  convergence,
  createLog,
  createScheduler,
  deserializeLog,
  recordTournament,
  roundRobinPairings,
  serializeLog,
} from './ratingEngine';
import type {
  BridgeheadCategory,
  ConvergenceReport,
  EngineOptions,
  GameResult,
  RatingBotInfo,
  RatingEstimate,
  RatingLog,
  RatingScheduler,
  RatingState,
  SchedulerPosition,
  TournamentPlan,
} from './ratingEngine';

// ---------------------------------------------------------------------------
// Konstanter
// ---------------------------------------------------------------------------

/** Antall feil på rad før løpet pauses. */
const MAX_CONSECUTIVE_ERRORS = 5;
/** Tie-break-støy, samme verdi som Turnering bruker. */
const TIE_BREAK_NOISE = 0.015;
/** Hvor mange rangeringer som huskes for konvergens. */
const PREVIOUS_RANKINGS_KEPT = 5;
/** Standardfrø. Endres ikke, så et løp kan gjentas. */
const DEFAULT_SEED = 20261117;
/** Antall partier i en turnering med 8 botter (alle mot alle, hvit og svart). */
const GAMES_PER_TOURNAMENT_DEFAULT = 56;
/** Faste brohoder per intern turnering, og plasser til andre botter (8 botter totalt). */
const INTERNAL_FIXED = 2;
const INTERNAL_OTHERS = DEFAULT_ENGINE_OPTIONS.tournamentSize - INTERNAL_FIXED;
/** Fast rating for barnebotter (ankere). */
const ANCHOR_RATING = DEFAULT_ENGINE_OPTIONS.anchorRating;
/** Standard utvalgsmetode når ingen er valgt (plan 021). */
const DEFAULT_SELECTION_MODE: SelectionMode = 'jevnt';
/** Antatt tid per parti før noen partier er spilt (ms). */
const DEFAULT_GAME_MS = 1000;

/** Nøkkel for løpets tilstand i IndexedDB. Aldri botlisten-nøkkelen. */
const RUN_KEY_PREFIX = 'rating_run_v1_';

/**
 * Samme IndexedDB-oppsett som labTournamentBots.ts (openLabDB, STORE_NAME og TOURNAMENT_BOTS_KEY
 * der er ikke eksportert). Verdiene må holdes like, ellers leses ikke samme database.
 */
const LAB_DB_NAME = 'openzero_5x5_lab_db';
const LAB_DB_VERSION = 1;
const LAB_STORE_NAME = 'checkpoints';
const TOURNAMENT_BOTS_KEY = 'tournament_lab_bots_v2_m22';

// ---------------------------------------------------------------------------
// Typer
// ---------------------------------------------------------------------------

export type RunnerPhase = 'idle' | 'planning' | 'playing' | 'saving' | 'error';
export type RunnerKind = 'external' | 'internal';
export type GameScore = 0 | 0.5 | 1;

export interface RunnerStatus {
  running: boolean;
  paused: boolean;
  /** Om 5M-D1-botter er med i deltakerlisten (valget som sist ble startet med). */
  includeD1: boolean;
  /** Brohodekravet (±Elo) som løpet bruker nå. */
  bridgeMaxSe: number;
  phase: RunnerPhase;
  currentKind: RunnerKind | null;
  currentCategory: string | null;
  currentParticipants: { id: string; name: string }[];
  tournamentsDone: number;
  /** Fullførte sykluser (ekstern fase og intern fase ferdig i alle kategorier). */
  cyclesDone: number;
  /** Ekstern-runder i pågående syklus. */
  cycleExternalRounds: number;
  /** Interne turneringer i pågående syklus. */
  cycleInternalTournaments: number;
  /** Ekstern-runder i forrige fullførte syklus. */
  lastCycleExternalRounds: number;
  /** Interne turneringer i forrige fullførte syklus. */
  lastCycleInternalTournaments: number;
  /** Fremdrift i pågående syklus. */
  cycleProgress: CycleProgress;
  /** Partier som er forsøkt i pågående turnering (spilt eller hoppet over). */
  gameInTournament: number;
  /** Partier i pågående turnering (56 for 8 botter). */
  gamesInTournament: number;
  /** Partier i loggen totalt. */
  gamesTotal: number;
  /** Partier spilt siden siste Start (hoppede partier telles ikke). */
  gamesThisRun: number;
  startedAtMs: number | null;
  elapsedMs: number;
  consecutiveErrors: number;
  lastError: string | null;
  message: string;
  /** Ekstern runde nummer N på rad, når løpet sikrer brohoder. Ellers udefinert. */
  externalRepeat?: number;
  /** Brohode per kategori (kategorier med minst fire botter). */
  bridgeheads: BridgeheadCategory[];
  /** Alle kategorier har brohode. Først da starter vanlige interne runder. */
  bridgeheadsReady: boolean;
}

export interface BotRow {
  botId: string;
  name: string;
  mTag: string;
  category: string;
  generation: number;
  isAnchor: boolean;
  /** Rating i løpet. null hvis botten ikke henger sammen med ankeret ennå. */
  rating: number | null;
  /** Usikkerhet (±Elo). null hvis ukjent. */
  se: number | null;
  /** Partier som bidrar til ratingen. */
  games: number;
  playedTotal: number;
  measured: boolean;
  estimated: boolean;
  bridgehead: boolean;
  /** Botten er ikke valgt i utvalget for sin kategori. Trekkes ikke, har anslått rating (plan 021). */
  outsideSample: boolean;
}

/** Utvalg for én kategori (getSelectionInfo). */
export interface SelectionInfo {
  category: string;
  /** Botter i kategorien som kan spille brettet (uten ankere). */
  total: number;
  /** Botter i kategorien som er med i utvalget. */
  selected: number;
  mode: SelectionMode;
  /** Valgt grense, eller null for alle. */
  limit: number | null;
}

/** Anslag for hvor lang en syklus er (getCycleEstimate). */
export interface CycleEstimate {
  games: number;
  minutes: number;
}

/** Fremdrift for én kategori i syklusen: botter i utvalget (uten brohoder) som har / ikke har spilt intern. */
export interface CycleCategoryProgress {
  category: string;
  done: number;
  total: number;
}

/** Fremdrift i pågående syklus (status.cycleProgress). */
export interface CycleProgress {
  phase: 'ekstern' | 'intern';
  externalRound: number;
  externalMax: number;
  categories: CycleCategoryProgress[];
}

export interface RunnerConfig {
  board: PlayableBoardFormat;
  /**
   * 'continuous': til du stopper. 'cycles': et antall sykluser (cycles). 'until': til et klokkeslett.
   * 'count' er gammel verdi for 'cycles' og tolkes som 'cycles' (med antallet i count).
   */
  mode: 'continuous' | 'cycles' | 'until' | 'count';
  /** Antall sykluser i denne kjøringen (mode 'cycles'). Standard 1. */
  cycles?: number;
  /**
   * Hvor mange botter per kategori som er med (plan 021). Null eller mangler = alle i kategorien.
   * Standard: ingen grense. Gjelder fra neste turnering og lagres i løpets tilstand.
   */
  perCategory?: Record<string, number | null>;
  /** Hvordan utvalget plukkes. Standard 'jevnt'. */
  selectionMode?: SelectionMode;
  /** Gammelt felt for mode 'count': tolkes som antall sykluser. */
  count?: number;
  /** Epoketid i ms (mode 'until'). Sjekkes mellom turneringer. */
  untilMs?: number;
  /** Hviletid mellom turneringer. Standard 0. */
  restMs?: number;
  /**
   * Om 5M-D1-botter (dypere søk, 5–8 ganger tregere på 8×8) skal være med. Standard false.
   * Gjelder fra neste turnering og lagres i løpets tilstand.
   */
  includeD1?: boolean;
  /**
   * Brohodekravet (±Elo). Standard BRIDGE_MAX_SE (50). Overstyrer for dette løpet og lagres i løpets tilstand.
   */
  bridgeMaxSe?: number;
}

export interface PublishPreview {
  /** Målte botter som får ny rating. */
  willRate: number;
  /** Lab-botter i listen som ikke er målt, og som settes til «ikke målt» på brettet. */
  willClear: number;
  /** Botter i løpet som ikke er målt ennå (en del av willClear). */
  unmeasuredCount: number;
  /** Barnebotter i løpet (ankere, fast på 100). */
  anchors: number;
  /** 5M-D1-botter som er utenfor løpet fordi D1 ikke er valgt (en del av willClear). */
  d1Excluded: number;
}

/** Det motoren trenger om en barnebot. Barnebotter ligger i localStorage, ikke i botlisten. */
export interface UserBotLike {
  id: string;
  name: string;
}

export interface BotProviderResult {
  labBots: LabTournamentBot[];
  userBots: UserBotLike[];
}
export type BotProvider = () => BotProviderResult;

/** Spiller i et parti, slik playGame ser den. getNet() bygger nettet ved første kall. */
export interface PlayerCtx {
  id: string;
  name: string;
  depth: number;
  getNet(): MlpValueNetwork;
}

export type PlayGameFn = (
  white: PlayerCtx,
  black: PlayerCtx,
  rng: SeededRandom
) => Promise<GameScore> | GameScore;

/** Tilstand som lagres for løpet på ett brett. */
export interface PersistedRun {
  version: 1;
  logJson: string;
  schedulerState: SchedulerPosition;
  tournamentsDone: number;
  cyclesDone: number;
  /** Tellere for syklusen som pågår, og for forrige fullførte syklus. Manglende felt betyr 0. */
  cycleExternalRounds?: number;
  cycleInternalTournaments?: number;
  lastCycleExternalRounds?: number;
  lastCycleInternalTournaments?: number;
  firstExternalDone: boolean;
  startedAtMs: number | null;
  /** Siste rangeringer (høyst fem), eldste først. */
  previousRankings: string[][];
  /** Om 5M-D1-botter er med. Manglende felt betyr false. */
  includeD1?: boolean;
  /** Brohodekravet (±Elo). Manglende felt betyr BRIDGE_MAX_SE. */
  bridgeMaxSe?: number;
  /** Valgt grense per kategori (plan 021). Manglende felt betyr alle. */
  perCategory?: Record<string, number>;
  /** Utvalgsmetode. Manglende felt betyr 'jevnt'. */
  selectionMode?: SelectionMode;
  /** Utvalget per kategori: de valgte engine-id-ene. Endres bare ved start, endring eller «Oppdater utvalg». */
  selection?: Record<string, string[]>;
  /** Grense og modus som hvert lagret utvalg ble plukket med. */
  selectionMeta?: Record<string, { limit: number; mode: SelectionMode }>;
  /** Teller for «Oppdater utvalg», så en ny trekning med tilfeldig modus blir annerledes. */
  selectionRound?: number;
  /** Totalt tid og antall spilte partier, for tidsanslaget. */
  gameMsTotal?: number;
  gameMsCount?: number;
  updatedAt: string;
}

/** Lagringsinnretning. Standard er IndexedDB, tester bruker minnet. */
export interface RatingStorage {
  loadState(board: PlayableBoardFormat): Promise<PersistedRun | null>;
  /** null sletter løpets tilstand. */
  saveState(board: PlayableBoardFormat, run: PersistedRun | null): Promise<void>;
  /** Fersk botliste, eller null hvis den ikke finnes. */
  loadLabBots(): Promise<LabTournamentBot[] | null>;
  /**
   * Leser botlisten og skriver den tilbake i én atomisk operasjon.
   * update får den rå listen og returnerer den nye.
   */
  updateLabBots(update: (bots: LabTournamentBot[]) => LabTournamentBot[]): Promise<LabTournamentBot[]>;
}

export interface MemoryRatingStorage extends RatingStorage {
  getBots(): LabTournamentBot[];
}

export interface RatingRunnerOptions {
  board: PlayableBoardFormat;
  storage: RatingStorage;
  /** Spiller ett parti. Standard er playOneGame. */
  playGame?: PlayGameFn;
  /** Klokke i ms. Standard Date.now. */
  now?: () => number;
  /** Frø for trekning og partier. */
  seed?: number;
}

export interface TestRunnerOptions {
  board?: PlayableBoardFormat;
  labBots: LabTournamentBot[];
  userBots?: UserBotLike[];
  playGame?: PlayGameFn;
  now?: () => number;
  seed?: number;
  /** Lagring. Standard er en ny minnelagring med labBots. */
  storage?: RatingStorage;
}

// ---------------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------------

interface Participant {
  id: string;
  name: string;
  mTag: string;
  category: string;
  generation: number;
  isAnchor: boolean;
  depth: number;
  build: () => MlpValueNetwork;
}

function toInfo(p: Participant): RatingBotInfo {
  return { id: p.id, category: p.category, generation: p.generation, isAnchor: p.isAnchor };
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function yieldToUi(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** Bot-id i motoren: id og vektsum, så en endret bot ikke blandes med gammel logg. */
function labEngineId(bot: Pick<LabTournamentBot, 'id' | 'weightsChecksum'>): string {
  return `${bot.id}#${bot.weightsChecksum}`;
}

/**
 * D1-bot (5M, 6M eller 8M med søkedybde 1). Kategorien heter «5M-D1», «6M-D1» eller «8M-D1» i løpet.
 * Barnebotter er ikke med her (de er ikke i labBots).
 */
function isD1Bot(bot: Pick<LabTournamentBot, 'brainFormat' | 'searchDepth'>): boolean {
  return getBotTags(bot).depth === 'D1';
}

/** Fjerner 8×8-ratingen fra en bot. Andre brett røres ikke. */
function clear8x8(bot: LabTournamentBot): LabTournamentBot {
  const ratingByFormat = { ...(bot.ratingByFormat ?? {}) };
  const gamesByFormat = { ...(bot.gamesByFormat ?? {}) };
  const ratingUpdatedAtByFormat = { ...(bot.ratingUpdatedAtByFormat ?? {}) };
  delete ratingByFormat['8x8'];
  delete gamesByFormat['8x8'];
  delete ratingUpdatedAtByFormat['8x8'];
  return { ...bot, ratingByFormat, gamesByFormat, ratingUpdatedAtByFormat };
}

/** Gyldige grenser per kategori. null, undefined og tom verdi betyr alle, så de utelates. */
function normalizeLimits(raw: Record<string, number | null | undefined> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw) return out;
  for (const [cat, v] of Object.entries(raw)) {
    if (v === null || v === undefined) continue;
    if (!(Number.isInteger(v) && v >= 1)) {
      throw new Error(`Antall botter i ${cat} må være et heltall på minst 1`);
    }
    out[cat] = v;
  }
  return out;
}

function assertSelectionMode(mode: unknown): SelectionMode {
  if (typeof mode === 'string' && (SELECTION_MODES as string[]).includes(mode)) return mode as SelectionMode;
  throw new Error(`Ukjent utvalgsmetode: ${String(mode)}`);
}

/** Stabil 32-bits hash av kategorinavnet, så hver kategori får sitt eget frø. */
function hashCategory(cat: string): number {
  let h = 0;
  for (let i = 0; i < cat.length; i++) h = (Math.imul(h, 31) + cat.charCodeAt(i)) | 0;
  return h >>> 0;
}

// ---------------------------------------------------------------------------
// Lagring
// ---------------------------------------------------------------------------

function openLabDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LAB_DB_NAME, LAB_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LAB_STORE_NAME)) {
        db.createObjectStore(LAB_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** IndexedDB-lagring: løpets tilstand under egen nøkkel, botlisten i samme store som før. */
export function createIdbRatingStorage(): RatingStorage {
  return {
    loadLabBots: () => loadTournamentBotsFromIDB(),

    async loadState(board) {
      const db = await openLabDB();
      try {
        return await new Promise<PersistedRun | null>((resolve, reject) => {
          const tx = db.transaction(LAB_STORE_NAME, 'readonly');
          const req = tx.objectStore(LAB_STORE_NAME).get(RUN_KEY_PREFIX + board);
          req.onsuccess = () => resolve((req.result as PersistedRun | undefined) ?? null);
          req.onerror = () => reject(req.error);
        });
      } finally {
        db.close();
      }
    },

    async saveState(board, run) {
      const db = await openLabDB();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(LAB_STORE_NAME, 'readwrite');
          const store = tx.objectStore(LAB_STORE_NAME);
          if (run === null) store.delete(RUN_KEY_PREFIX + board);
          else store.put(run, RUN_KEY_PREFIX + board);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error('Lagring avbrutt'));
        });
      } finally {
        db.close();
      }
    },

    async updateLabBots(update) {
      const db = await openLabDB();
      try {
        return await new Promise<LabTournamentBot[]>((resolve, reject) => {
          const tx = db.transaction(LAB_STORE_NAME, 'readwrite');
          const store = tx.objectStore(LAB_STORE_NAME);
          const req = store.get(TOURNAMENT_BOTS_KEY);
          let next: LabTournamentBot[] | null = null;
          req.onsuccess = () => {
            const raw = req.result as unknown;
            if (!Array.isArray(raw) || raw.length < 23) {
              tx.abort();
              reject(new Error('Fant ingen botliste å publisere til'));
              return;
            }
            try {
              next = update(raw as LabTournamentBot[]);
              store.put(next, TOURNAMENT_BOTS_KEY);
            } catch (err) {
              tx.abort();
              reject(err);
            }
          };
          tx.oncomplete = () => resolve(next ?? []);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error('Publisering avbrutt'));
        });
      } finally {
        db.close();
      }
    },
  };
}

/** Minnelagring for tester. Gir samme grensesnitt uten IndexedDB. */
export function createMemoryRatingStorage(initialBots: LabTournamentBot[]): MemoryRatingStorage {
  let bots: LabTournamentBot[] = initialBots;
  const runs = new Map<PlayableBoardFormat, string>();
  return {
    async loadLabBots() {
      return bots.length > 0 ? bots : null;
    },
    async loadState(board) {
      const raw = runs.get(board);
      return raw === undefined ? null : (JSON.parse(raw) as PersistedRun);
    },
    async saveState(board, run) {
      if (run === null) runs.delete(board);
      else runs.set(board, JSON.stringify(run));
    },
    async updateLabBots(update) {
      bots = update(bots);
      return bots;
    },
    getBots() {
      return bots;
    },
  };
}

// ---------------------------------------------------------------------------
// Kjøremotor
// ---------------------------------------------------------------------------

export class RatingRunner {
  readonly board: PlayableBoardFormat;
  /** Kalles etter publisering med den nye botlisten. Settes av UI. */
  onPublished?: (bots: LabTournamentBot[]) => void;

  private readonly storage: RatingStorage;
  private readonly playGame: PlayGameFn;
  private readonly now: () => number;
  private readonly seed: number;
  private readonly tempInput = new Float32Array(INPUT_DIM);
  private readonly subscribers = new Set<() => void>();
  private readonly netCache = new Map<string, MlpValueNetwork>();

  private botProvider: BotProvider = () => ({ labBots: [], userBots: [] });

  // Persistert tilstand
  private scheduler: RatingScheduler = createScheduler();
  private log: RatingLog = createLog();
  private tournamentsDone = 0;
  private cyclesDone = 0;
  /** Sykluser fullført i denne kjøringen (for mode 'cycles'). */
  private cyclesThisRun = 0;
  private cycleExternalRounds = 0;
  private cycleInternalTournaments = 0;
  private lastCycleExternalRounds = 0;
  private lastCycleInternalTournaments = 0;
  private firstExternalDone = false;
  private startedAtMs: number | null = null;
  private previousRankings: string[][] = [];
  /** Om 5M-D1-botter er med i deltakerlisten. Standard av. */
  private includeD1 = false;
  /** Brohodekravet for dette løpet. */
  private bridgeMaxSe = BRIDGE_MAX_SE;
  /** Ekstern runde nummer N på rad i gjentatt ekstern fase. Undefinert ellers. */
  private externalRepeat: number | undefined = undefined;
  /** Grense per kategori (antall botter). Kategorier uten grense er med alle. */
  private perCategory: Record<string, number> = {};
  private selectionMode: SelectionMode = DEFAULT_SELECTION_MODE;
  /** Utvalget per kategori: de valgte engine-id-ene. */
  private selection: Record<string, string[]> = {};
  /** Grense og modus som hvert utvalg ble plukket med. Utvalget plukkes på nytt når de endrer seg. */
  private selectionMeta: Record<string, { limit: number; mode: SelectionMode }> = {};
  /** Teller for «Oppdater utvalg». */
  private selectionRound = 0;
  /** Botter (ikke-ankere) som ikke er med i utvalget for sin kategori. */
  private outsideSet = new Set<string>();
  /** Deltakerne som kan trekkes: ankere og botter i utvalget. */
  private active: Participant[] = [];
  /** Tid brukt på spilte partier (ms), til tidsanslaget. */
  private gameMsTotal = 0;
  private gameMsCount = 0;

  // Lastet og kjøring
  private loadPromise: Promise<void> | null = null;
  private running = false;
  private paused = false;
  private stopRequested = false;
  private loopDone: Promise<void> = Promise.resolve();
  private resumeWaiters: Array<() => void> = [];
  private phase: RunnerPhase = 'idle';
  private message = 'Ikke startet';
  private currentKind: RunnerKind | null = null;
  private currentCategory: string | null = null;
  private currentParticipants: { id: string; name: string }[] = [];
  private gameInTournament = 0;
  private gamesInTournament = GAMES_PER_TOURNAMENT_DEFAULT;
  private gamesThisRun = 0;
  private tournamentsThisRun = 0;
  private consecutiveErrors = 0;
  private lastError: string | null = null;

  // Avledet fra botlisten og loggen (oppdateres ved hver turnering)
  private participants: Participant[] = [];
  private labBotsCache: LabTournamentBot[] = [];
  private estimates = new Map<string, RatingEstimate>();
  private convergenceReport: ConvergenceReport | null = null;

  constructor(options: RatingRunnerOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.playGame = options.playGame ?? ((w, b, rng) => this.playDefault(w, b, rng));
    this.now = options.now ?? (() => Date.now());
    this.seed = (options.seed ?? DEFAULT_SEED) >>> 0;
  }

  // -------------------------------------------------------------------------
  // Abonnement og status
  // -------------------------------------------------------------------------

  subscribe(fn: () => void): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of [...this.subscribers]) {
      try {
        fn();
      } catch {
        // Feil i UI skal ikke stoppe løpet
      }
    }
  }

  /** Motor-innstillinger for dette løpet. Standard er BRIDGE_MAX_SE for brohode. */
  private engineOpts(): Partial<EngineOptions> {
    return { bridgeMaxSe: this.bridgeMaxSe };
  }

  getStatus(): RunnerStatus {
    const bridgeheads = bridgeheadStatus(
      this.active.map(toInfo),
      this.estimates,
      this.engineOpts(),
    );
    return {
      running: this.running,
      paused: this.paused,
      includeD1: this.includeD1,
      bridgeMaxSe: this.bridgeMaxSe,
      phase: this.phase,
      currentKind: this.currentKind,
      currentCategory: this.currentCategory,
      currentParticipants: this.currentParticipants.map((p) => ({ ...p })),
      tournamentsDone: this.tournamentsDone,
      cyclesDone: this.cyclesDone,
      cycleExternalRounds: this.cycleExternalRounds,
      cycleInternalTournaments: this.cycleInternalTournaments,
      lastCycleExternalRounds: this.lastCycleExternalRounds,
      lastCycleInternalTournaments: this.lastCycleInternalTournaments,
      cycleProgress: this.cycleProgressNow(),
      gameInTournament: this.gameInTournament,
      gamesInTournament: this.gamesInTournament,
      gamesTotal: this.log.games,
      gamesThisRun: this.gamesThisRun,
      startedAtMs: this.startedAtMs,
      elapsedMs: this.startedAtMs === null ? 0 : Math.max(0, this.now() - this.startedAtMs),
      consecutiveErrors: this.consecutiveErrors,
      lastError: this.lastError,
      message: this.message,
      externalRepeat: this.externalRepeat,
      bridgeheads,
      bridgeheadsReady: bridgeheads.every((c) => c.ready),
    };
  }

  getRows(): BotRow[] {
    return this.participants.map((p) => {
      const e = this.estimates.get(p.id);
      const rating = e && Number.isFinite(e.rating) ? e.rating : p.isAnchor ? ANCHOR_RATING : null;
      return {
        botId: p.id,
        name: displayBotName(p.name),
        mTag: displayBotTag(p.mTag),
        category: p.category,
        generation: p.generation,
        isAnchor: p.isAnchor,
        rating,
        se: e && Number.isFinite(e.se) ? e.se : null,
        games: e?.games ?? 0,
        playedTotal: e?.playedTotal ?? 0,
        measured: e?.measured ?? false,
        estimated: e?.estimated ?? false,
        bridgehead: e?.bridgehead ?? false,
        outsideSample: !p.isAnchor && this.outsideSet.has(p.id),
      };
    });
  }

  getConvergence(): ConvergenceReport | null {
    return this.convergenceReport;
  }

  /** Valgt grense per kategori og utvalgsmetode, slik UI skal vise dem. */
  getSelectionConfig(): { perCategory: Record<string, number>; mode: SelectionMode } {
    return { perCategory: { ...this.perCategory }, mode: this.selectionMode };
  }

  /** Antall botter per kategori, og hvor mange som er i utvalget. */
  getSelectionInfo(): SelectionInfo[] {
    const byCat = new Map<string, { total: number; selected: number }>();
    for (const p of this.participants) {
      if (p.isAnchor) continue;
      const e = byCat.get(p.category) ?? { total: 0, selected: 0 };
      e.total++;
      if (!this.outsideSet.has(p.id)) e.selected++;
      byCat.set(p.category, e);
    }
    return [...byCat.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([category, v]) => ({
        category,
        total: v.total,
        selected: v.selected,
        mode: this.selectionMode,
        limit: this.perCategory[category] ?? null,
      }));
  }

  /**
   * Anslag for en syklus (plan 024): ekstern-runder (1 når brohoder finnes, ellers 4 som anslag)
   * pluss interne turneringer per kategori med brohode, ceil((utvalg - 2) / 6), minst 1. Bare
   * botene i utvalget telles. Tiden per parti er løpende snitt av spilte partier (standard 1000 ms).
   */
  getCycleEstimate(): CycleEstimate {
    const members = new Map<string, { size: number; bridges: number }>();
    for (const p of this.active) {
      if (p.isAnchor) continue;
      const e = members.get(p.category) ?? { size: 0, bridges: 0 };
      e.size++;
      if (this.estimates.get(p.id)?.bridgehead === true) e.bridges++;
      members.set(p.category, e);
    }
    const anyBridge = [...members.values()].some((e) => e.bridges > 0);
    const rounds = anyBridge ? 1 : 4;
    let internal = 0;
    for (const e of members.values()) {
      if (e.size < BRIDGE_CATEGORY_MIN || e.bridges === 0) continue;
      internal += Math.max(1, Math.ceil((e.size - INTERNAL_FIXED) / INTERNAL_OTHERS));
    }
    const games = GAMES_PER_TOURNAMENT_DEFAULT * (rounds + internal);
    const avgMs = this.gameMsCount > 0 ? this.gameMsTotal / this.gameMsCount : DEFAULT_GAME_MS;
    return { games, minutes: (games * avgMs) / 60000 };
  }

  /** Fremdrift i pågående syklus, per kategori med minst fire botter i utvalget. */
  private cycleProgressNow(): CycleProgress {
    const pos = this.scheduler.getState();
    const seen = new Set(pos.internalSeen);
    const byCat = new Map<string, Participant[]>();
    for (const p of this.active) {
      if (p.isAnchor) continue;
      const list = byCat.get(p.category) ?? [];
      list.push(p);
      byCat.set(p.category, list);
    }
    const categories: CycleCategoryProgress[] = [...byCat.entries()]
      .filter(([, list]) => list.length >= BRIDGE_CATEGORY_MIN)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([category, list]) => {
        const nonBridge = list.filter((p) => this.estimates.get(p.id)?.bridgehead !== true);
        return {
          category,
          done: nonBridge.filter((p) => seen.has(p.id)).length,
          total: nonBridge.length,
        };
      });
    return {
      phase: Object.keys(pos.internalRuns).length > 0 ? 'intern' : 'ekstern',
      externalRound: this.cycleExternalRounds,
      externalMax: MAX_EXTERNAL_REPEATS,
      categories,
    };
  }

  setBotProvider(fn: BotProvider): void {
    this.botProvider = fn;
  }

  anchorCheck(): { games: number; shareFirstHalf: number; ok: boolean } {
    const anchorIds = this.participants.filter((p) => p.isAnchor).map((p) => p.id);
    return anchorConsistency(this.log, anchorIds);
  }

  getPublishPreview(): PublishPreview {
    const labs = this.participants.filter((p) => !p.isAnchor);
    const measuredIds = new Set(
      labs.filter((p) => this.estimates.get(p.id)?.measured === true).map((p) => p.id)
    );
    const willRate = measuredIds.size;
    // Alle lab-botter i listen som ikke er målt, også D1-botter utenfor løpet, settes til «ikke målt»
    const willClear = this.labBotsCache.filter((b) => !measuredIds.has(labEngineId(b))).length;
    const d1Excluded = this.includeD1
      ? 0
      : this.labBotsCache.filter((b) => isD1Bot(b) && canBotPlayOnBoard(b, this.board)).length;
    return {
      willRate,
      willClear,
      unmeasuredCount: labs.length - willRate,
      anchors: this.participants.filter((p) => p.isAnchor).length,
      d1Excluded,
    };
  }

  // -------------------------------------------------------------------------
  // Lasting
  // -------------------------------------------------------------------------

  /** Leser løpets tilstand fra lagring og henter botlisten. Trygt å kalle flere ganger. */
  async load(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = this.readStoredState().catch((err: unknown) => {
        this.loadPromise = null;
        throw err;
      });
    }
    await this.loadPromise;
    await this.refreshBots();
    this.updateConvergenceFromEstimates();
    if (!this.running) {
      this.message =
        this.tournamentsDone > 0 || this.log.games > 0
          ? `Løp gjenopprettet: ${this.cyclesDone} sykluser, ${this.log.games} partier`
          : 'Nytt løp. Trykk Start for å begynne.';
    }
    this.notify();
  }

  private async readStoredState(): Promise<void> {
    const run = await this.storage.loadState(this.board);
    // Et valg gjort med start() skal ikke overskrives av lagret tilstand som leses etterpå
    if (!this.running) {
      this.includeD1 = run?.includeD1 === true;
      this.bridgeMaxSe = run?.bridgeMaxSe ?? BRIDGE_MAX_SE;
      this.perCategory = normalizeLimits(run?.perCategory);
      this.selectionMode = run?.selectionMode ?? DEFAULT_SELECTION_MODE;
    }
    if (!run) return;
    this.log = deserializeLog(run.logJson);
    this.scheduler = createScheduler();
    this.scheduler.setState(run.schedulerState);
    this.tournamentsDone = run.tournamentsDone;
    this.cyclesDone = run.cyclesDone;
    this.cycleExternalRounds = run.cycleExternalRounds ?? 0;
    this.cycleInternalTournaments = run.cycleInternalTournaments ?? 0;
    this.lastCycleExternalRounds = run.lastCycleExternalRounds ?? 0;
    this.lastCycleInternalTournaments = run.lastCycleInternalTournaments ?? 0;
    this.firstExternalDone = run.firstExternalDone;
    this.startedAtMs = run.startedAtMs;
    this.previousRankings = run.previousRankings.map((r) => [...r]);
    // Utvalget leses alltid: start() kan ha kjørt før lasting, og utvalget skal fortsatt gjelde
    this.selection = Object.fromEntries(Object.entries(run.selection ?? {}).map(([k, v]) => [k, [...v]]));
    this.selectionMeta = { ...(run.selectionMeta ?? {}) };
    this.selectionRound = run.selectionRound ?? 0;
    this.gameMsTotal = run.gameMsTotal ?? 0;
    this.gameMsCount = run.gameMsCount ?? 0;
  }

  private async ensureLoaded(): Promise<void> {
    await this.load();
  }

  private async persist(): Promise<void> {
    const run: PersistedRun = {
      version: 1,
      logJson: serializeLog(this.log),
      schedulerState: this.scheduler.getState(),
      tournamentsDone: this.tournamentsDone,
      cyclesDone: this.cyclesDone,
      cycleExternalRounds: this.cycleExternalRounds,
      cycleInternalTournaments: this.cycleInternalTournaments,
      lastCycleExternalRounds: this.lastCycleExternalRounds,
      lastCycleInternalTournaments: this.lastCycleInternalTournaments,
      firstExternalDone: this.firstExternalDone,
      startedAtMs: this.startedAtMs,
      previousRankings: this.previousRankings.map((r) => [...r]),
      includeD1: this.includeD1,
      bridgeMaxSe: this.bridgeMaxSe,
      perCategory: { ...this.perCategory },
      selectionMode: this.selectionMode,
      selection: Object.fromEntries(Object.entries(this.selection).map(([k, v]) => [k, [...v]])),
      selectionMeta: { ...this.selectionMeta },
      selectionRound: this.selectionRound,
      gameMsTotal: this.gameMsTotal,
      gameMsCount: this.gameMsCount,
      updatedAt: new Date(this.now()).toISOString(),
    };
    await this.storage.saveState(this.board, run);
  }

  /** Tømmer loggen og løpets tilstand. Botlisten røres ikke. Krever at løpet står stille. */
  async resetRun(): Promise<void> {
    if (this.running) throw new Error('Stopp løpet før du nullstiller loggen');
    await this.ensureLoaded();
    this.log = createLog();
    this.scheduler = createScheduler();
    this.tournamentsDone = 0;
    this.cyclesDone = 0;
    this.cyclesThisRun = 0;
    this.cycleExternalRounds = 0;
    this.cycleInternalTournaments = 0;
    this.lastCycleExternalRounds = 0;
    this.lastCycleInternalTournaments = 0;
    this.firstExternalDone = false;
    this.startedAtMs = null;
    this.previousRankings = [];
    this.gamesThisRun = 0;
    this.tournamentsThisRun = 0;
    this.consecutiveErrors = 0;
    this.lastError = null;
    this.convergenceReport = null;
    // Valgt utvalg og grenser er innstillinger, og beholdes. Uten grenser slettes tilstanden som før.
    if (Object.keys(this.perCategory).length > 0) await this.persist();
    else await this.storage.saveState(this.board, null);
    await this.refreshBots();
    this.message = 'Loggen er nullstilt. Trykk Start for å begynne på nytt.';
    this.notify();
  }

  // -------------------------------------------------------------------------
  // Publisering
  // -------------------------------------------------------------------------

  /**
   * Skriver målte ratinger til botlisten for brettet. Andre lab-botter settes til «ikke målt»
   * på brettet. Barnebotter røres ikke. Andre brett røres ikke.
   */
  async publish(): Promise<{ rated: number; cleared: number }> {
    if (this.board !== '8x8') throw new Error('Publisering er bare klar for 8×8 ennå');
    await this.ensureLoaded();
    await this.refreshBots();
    if (this.log.games === 0) throw new Error('Ingen partier i loggen. Kjør løpet før du publiserer.');

    const measured = new Map<string, RatingEstimate>();
    for (const p of this.participants) {
      if (p.isAnchor) continue;
      const e = this.estimates.get(p.id);
      if (e && e.measured && Number.isFinite(e.rating)) measured.set(p.id, e);
    }
    const iso = new Date(this.now()).toISOString();
    let rated = 0;
    let cleared = 0;

    const next = await this.storage.updateLabBots((raw) =>
      raw.map(normalizeBotFormatRatings).map((bot) => {
        const e = measured.get(labEngineId(bot));
        if (!e) {
          cleared++;
          return clear8x8(bot);
        }
        rated++;
        return {
          ...bot,
          ratingByFormat: { ...(bot.ratingByFormat ?? {}), '8x8': Math.round(e.rating) },
          gamesByFormat: { ...(bot.gamesByFormat ?? {}), '8x8': e.games },
          ratingUpdatedAtByFormat: { ...(bot.ratingUpdatedAtByFormat ?? {}), '8x8': iso },
          ratingCalibratedFromTournament: true,
          lastCalibratedAtIso: iso,
        };
      })
    );

    this.labBotsCache = next;
    await this.refreshBots();
    this.onPublished?.(next);
    this.message = `Publisert: ${rated} målte, ${cleared} satt til ikke målt`;
    this.notify();
    return { rated, cleared };
  }

  // -------------------------------------------------------------------------
  // Kontroll
  // -------------------------------------------------------------------------

  start(config: RunnerConfig): void {
    if (this.running) throw new Error('Løpet kjører allerede');
    if (config.board !== this.board) {
      throw new Error(`Denne motoren er for ${this.board}, ikke ${config.board}`);
    }
    // Gammel verdi 'count' tolkes som 'cycles', med antallet i count
    const legacyCount = config.mode === 'count';
    const runMode: RunnerConfig['mode'] = legacyCount ? 'cycles' : config.mode;
    const cycles = legacyCount ? (config.count ?? config.cycles ?? 1) : (config.cycles ?? 1);
    if (runMode === 'cycles' && !(Number.isInteger(cycles) && cycles >= 1)) {
      throw new Error('Antall sykluser må være et heltall på minst 1');
    }
    if (runMode === 'until' && !Number.isFinite(config.untilMs)) {
      throw new Error('Sluttidspunkt mangler');
    }
    const cfg: RunnerConfig = { ...config, mode: runMode, cycles, restMs: Math.max(0, config.restMs ?? 0) };
    if (config.bridgeMaxSe !== undefined && !(Number.isFinite(config.bridgeMaxSe) && config.bridgeMaxSe > 0)) {
      throw new Error('Brohodekravet må være et positivt tall');
    }
    // Mangler perCategory, er alle botter med (som før)
    const limits = normalizeLimits(config.perCategory);
    const mode = config.selectionMode === undefined ? DEFAULT_SELECTION_MODE : assertSelectionMode(config.selectionMode);
    // Valget gjelder fra neste turnering (refreshBots kjøres ved starten av hver)
    this.includeD1 = config.includeD1 === true;
    this.bridgeMaxSe = config.bridgeMaxSe ?? BRIDGE_MAX_SE;
    this.perCategory = limits;
    this.selectionMode = mode;
    this.externalRepeat = undefined;
    this.running = true;
    this.paused = false;
    this.stopRequested = false;
    this.gamesThisRun = 0;
    this.tournamentsThisRun = 0;
    this.cyclesThisRun = 0;
    this.consecutiveErrors = 0;
    this.phase = 'planning';
    this.message = 'Starter…';
    this.notify();
    this.loopDone = this.mainLoop(cfg);
  }

  /**
   * Endrer grenser per kategori og utvalgsmetode. Krever at løpet er stoppet eller pauset.
   * Utvalget plukkes på nytt for kategoriene som endres. Gjelder fra neste turnering.
   * includeD1 settes bare når det er gitt, så UI kan vise D1-kategoriene før start.
   */
  async setSelectionConfig(
    perCategory: Record<string, number | null>,
    mode: SelectionMode,
    includeD1?: boolean,
  ): Promise<void> {
    if (this.running && !this.paused) throw new Error('Stopp eller pause løpet før du endrer utvalget');
    const limits = normalizeLimits(perCategory);
    const nextMode = assertSelectionMode(mode);
    await this.ensureLoaded();
    this.perCategory = limits;
    this.selectionMode = nextMode;
    if (includeD1 !== undefined) this.includeD1 = includeD1;
    await this.refreshBots();
    await this.persist();
    this.updateConvergenceFromEstimates();
    if (!this.running) this.message = 'Utvalget er oppdatert. Gjelder fra neste turnering.';
    this.notify();
  }

  /**
   * Plukker utvalget på nytt for alle kategorier med grense. Botter som har partier i loggen
   * og brohoder beholdes så langt det går. Krever at løpet er stoppet eller pauset.
   */
  async refreshSelection(): Promise<void> {
    if (this.running && !this.paused) throw new Error('Stopp eller pause løpet før du oppdaterer utvalget');
    await this.ensureLoaded();
    this.selectionRound++;
    this.selection = {};
    this.selectionMeta = {};
    await this.refreshBots();
    await this.persist();
    this.updateConvergenceFromEstimates();
    if (!this.running) this.message = 'Utvalget er plukket på nytt. Gjelder fra neste turnering.';
    this.notify();
  }

  /** Pauser etter pågående parti. */
  pause(): void {
    if (!this.running || this.paused) return;
    this.paused = true;
    this.message = 'Pauser etter pågående parti…';
    this.notify();
  }

  /** Fortsetter et pauset løp. Nullstiller feilteller. */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.consecutiveErrors = 0;
    this.phase = this.currentKind ? 'playing' : 'planning';
    this.message = 'Fortsetter…';
    this.wakeWaiters();
    this.notify();
  }

  /** Stopper etter pågående parti. Løpet er ferdig når whenIdle() er løst. */
  stop(): void {
    if (!this.running) return;
    this.stopRequested = true;
    this.message = 'Stopper etter pågående parti…';
    this.wakeWaiters();
    this.notify();
  }

  /** Løses når løpet har stoppet (for tester og for UI som vil vente). */
  whenIdle(): Promise<void> {
    return this.loopDone;
  }

  private wakeWaiters(): void {
    const waiters = this.resumeWaiters;
    this.resumeWaiters = [];
    for (const w of waiters) w();
  }

  private waitForResume(): Promise<void> {
    return new Promise<void>((resolve) => this.resumeWaiters.push(resolve));
  }

  /** Stoppregel som sjekkes mellom turneringer. 'cycles' stopper først når en syklus er helt ferdig. */
  private limitReached(cfg: RunnerConfig): boolean {
    if (cfg.mode === 'cycles') return this.cyclesThisRun >= (cfg.cycles ?? 1);
    if (cfg.mode === 'until') return this.now() >= (cfg.untilMs ?? Infinity);
    return false;
  }

  private async mainLoop(cfg: RunnerConfig): Promise<void> {
    try {
      await this.ensureLoaded();
      while (!this.stopRequested) {
        if (this.limitReached(cfg)) {
          this.message =
            cfg.mode === 'cycles'
              ? `Ferdig: ${this.cyclesThisRun} ${this.cyclesThisRun === 1 ? 'syklus' : 'sykluser'} kjørt`
              : 'Stoppet ved valgt sluttidspunkt';
          break;
        }
        if (this.paused) {
          await this.waitForResume();
          continue;
        }
        const outcome = await this.runOneTournament();
        if (outcome === 'stopped') break;
        if (outcome === 'done' && cfg.restMs && cfg.restMs > 0 && !this.stopRequested && !this.limitReached(cfg)) {
          await this.rest(cfg.restMs);
        }
      }
      if (this.stopRequested) this.message = 'Stoppet. Trykk Start for å fortsette løpet.';
    } catch (err) {
      this.lastError = errMsg(err);
      this.phase = 'error';
      this.message = `Løpet stoppet på grunn av en feil: ${this.lastError}`;
    } finally {
      this.running = false;
      this.paused = false;
      this.stopRequested = false;
      this.currentKind = null;
      this.currentCategory = null;
      this.currentParticipants = [];
      this.externalRepeat = undefined;
      if (this.phase !== 'error') this.phase = 'idle';
      this.notify();
    }
  }

  private async rest(ms: number): Promise<void> {
    const end = this.now() + ms;
    this.phase = 'idle';
    this.message = `Hviler ${Math.round(ms / 1000)} sekunder mellom rundene`;
    this.notify();
    while (!this.stopRequested && !this.paused && this.now() < end) {
      await sleep(Math.min(250, Math.max(1, end - this.now())));
    }
  }

  // -------------------------------------------------------------------------
  // Turnering
  // -------------------------------------------------------------------------

  private block(message: string): 'blocked' {
    this.paused = true;
    this.phase = 'idle';
    this.message = message;
    this.currentKind = null;
    this.currentCategory = null;
    this.currentParticipants = [];
    this.notify();
    return 'blocked';
  }

  private tournamentSeed(): number {
    return (this.seed + Math.imul(this.tournamentsDone, 7919)) >>> 0;
  }

  private gameSeed(gameIndex: number): number {
    return (
      this.seed ^ Math.imul(this.tournamentsDone + 1, 100003) ^ Math.imul(gameIndex + 1, 2654435761)
    ) >>> 0;
  }

  private async runOneTournament(): Promise<'done' | 'stopped' | 'blocked'> {
    this.phase = 'planning';
    this.message = 'Henter botliste og planlegger runde…';
    this.notify();

    await this.refreshBots();
    if (this.active.length < 2) {
      return this.block(`Ingen botter kan spille på ${this.board} ennå. Legg inn botter og trykk Fortsett.`);
    }

    const bots = this.active.map(toInfo);
    const state: RatingState = {
      bots,
      estimates: this.estimates,
      gamesCount: new Map<string, number>(),
      cycleIndex: this.cyclesDone + 1,
      firstExternalDone: this.firstExternalDone,
    };
    for (const [id, e] of this.estimates) state.gamesCount.set(id, e.playedTotal);

    const tRng = new SeededRandom(this.tournamentSeed());
    const plan: TournamentPlan = this.scheduler.next(state, tRng, this.engineOpts());
    const cycleNo = this.cyclesDone + 1;
    this.firstExternalDone = state.firstExternalDone;
    if (plan.ids.length < 2) {
      return this.block('Kunne ikke lage en runde med minst to botter. Trykk Fortsett for å prøve igjen.');
    }

    const bridges = bridgeheadStatus(bots, this.estimates, this.engineOpts());
    const readyCount = bridges.filter((c) => c.ready).length;
    const allReady = readyCount === bridges.length;
    const weakCats = plan.kind === 'internal' && plan.weak ? ` · svakt brohode (midlertidig)` : '';
    this.externalRepeat = plan.kind === 'external' && !allReady ? plan.repeat : undefined;
    let phaseMessage: string;
    if (plan.kind === 'external') {
      const cap = plan.repeat >= MAX_EXTERNAL_REPEATS ? ' Tak nådd: svake brohoder brukes der de mangler.' : '';
      phaseMessage = `Syklus ${cycleNo}: ekstern runde ${plan.repeat} av maks ${MAX_EXTERNAL_REPEATS} (${readyCount} av ${bridges.length} kategorier har brohode).${cap}`;
    } else {
      // Fremdrift før denne turneringen: hvor mange botter i kategorien har spilt intern
      const prog = this.cycleProgressNow().categories.find((c) => c.category === plan.category);
      const frac = prog ? `${prog.done} av ${prog.total}` : `${plan.ids.length} av ${plan.ids.length}`;
      phaseMessage = `Syklus ${cycleNo}: intern fase, ${plan.category} ${frac} botter har spilt${weakCats}`;
    }

    const byId = new Map(this.active.map((p) => [p.id, p]));
    const pairings = roundRobinPairings(plan.ids, tRng);
    const results: GameResult[] = [];

    this.currentKind = plan.kind;
    this.currentCategory = plan.kind === 'internal' ? plan.category : null;
    this.currentParticipants = plan.ids.map((id) => ({ id, name: byId.get(id)?.name ?? id }));
    this.gamesInTournament = pairings.length;
    this.gameInTournament = 0;
    if (this.startedAtMs === null) this.startedAtMs = this.now();
    this.phase = 'playing';
    this.message = phaseMessage;
    this.notify();

    let stopped = false;
    for (let g = 0; g < pairings.length; g++) {
      while (this.paused && !this.stopRequested) await this.waitForResume();
      if (this.stopRequested) {
        stopped = true;
        break;
      }
      await yieldToUi();

      const pair = pairings[g];
      const w = byId.get(pair.white);
      const b = byId.get(pair.black);
      if (!w || !b) {
        this.gameInTournament = g + 1;
        continue;
      }
      try {
        const t0 = performance.now();
        const score = await this.playGame(this.ctx(w), this.ctx(b), new SeededRandom(this.gameSeed(g)));
        this.gameMsTotal += performance.now() - t0;
        this.gameMsCount++;
        results.push({ white: pair.white, black: pair.black, scoreWhite: score });
        this.consecutiveErrors = 0;
        this.gamesThisRun++;
      } catch (err) {
        this.consecutiveErrors++;
        this.lastError = `${w.name} mot ${b.name}: ${errMsg(err)}`;
        if (this.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          this.paused = true;
          this.phase = 'error';
          this.message = `Pauset etter ${this.consecutiveErrors} feil på rad. Trykk Fortsett for å prøve igjen.`;
        }
      }
      this.gameInTournament = g + 1;
      this.notify();
    }

    // Partiene som ble spilt, legges inn også ved stopp. Avbrutte partier telles ikke.
    this.phase = 'saving';
    this.message = 'Lagrer runden…';
    this.notify();
    if (results.length > 0) recordTournament(this.log, plan, results);
    if (!stopped) {
      this.tournamentsDone++;
      this.tournamentsThisRun++;
    }

    // Alle botter får estimat (også utenfor utvalget), men bare utvalget er med i konvergensen
    this.estimates = this.withOutside(computeEstimates(this.participants.map(toInfo), this.log, this.engineOpts()));

    // Ved avbrudd telles bare botene som faktisk spilte. Fullførte turneringer teller alle deltakerne.
    const playedIds = stopped ? Array.from(new Set(results.flatMap((r) => [r.white, r.black]))) : plan.ids;
    const cycleDone = this.scheduler.recordPlayed(
      {
        bots: this.active.map(toInfo),
        estimates: this.estimates,
        gamesCount: new Map<string, number>(),
        cycleIndex: cycleNo,
        firstExternalDone: this.firstExternalDone,
      },
      plan,
      playedIds,
      this.engineOpts(),
    );
    if (!stopped) {
      if (plan.kind === 'external') this.cycleExternalRounds++;
      else this.cycleInternalTournaments++;
    }
    if (cycleDone) {
      this.lastCycleExternalRounds = this.cycleExternalRounds;
      this.lastCycleInternalTournaments = this.cycleInternalTournaments;
      this.cycleExternalRounds = 0;
      this.cycleInternalTournaments = 0;
      this.cyclesDone++;
      this.cyclesThisRun++;
    }

    if (!stopped) {
      const prev = this.previousRankings.length > 0 ? this.previousRankings[0] : null;
      this.convergenceReport = convergence(this.estimates, prev, bots, this.engineOpts());
      this.previousRankings.push(this.convergenceReport.ranking);
      while (this.previousRankings.length > PREVIOUS_RANKINGS_KEPT) this.previousRankings.shift();
    }

    this.currentKind = null;
    this.currentCategory = null;
    this.currentParticipants = [];
    this.gameInTournament = 0;

    try {
      await this.persist();
      if (!this.paused) {
        this.phase = 'idle';
        if (cycleDone) {
          this.message = `Syklus ${cycleNo} ferdig: ${this.lastCycleExternalRounds} ekstern runder, ${this.lastCycleInternalTournaments} intern runder`;
        } else if (!stopped) {
          this.message = `Runde ${this.tournamentsDone} ferdig (${results.length} partier)`;
        }
      }
    } catch (err) {
      this.lastError = `Lagring feilet: ${errMsg(err)}`;
      this.paused = true;
      this.phase = 'error';
      this.message = 'Lagring feilet. Løpet er pauset. Trykk Fortsett for å prøve igjen.';
    }
    this.notify();
    return stopped ? 'stopped' : 'done';
  }

  private ctx(p: Participant): PlayerCtx {
    return { id: p.id, name: p.name, depth: p.depth, getNet: () => this.getNet(p) };
  }

  private getNet(p: Participant): MlpValueNetwork {
    let net = this.netCache.get(p.id);
    if (!net) {
      net = p.build();
      this.netCache.set(p.id, net);
    }
    return net;
  }

  /** Standard spilling: playOneGame på brettet, med samme oppsett som Turnering. */
  private playDefault(w: PlayerCtx, b: PlayerCtx, rng: SeededRandom): GameScore {
    const r = playOneGame({
      board: this.board,
      whiteNet: w.getNet(),
      blackNet: b.getNet(),
      whiteDepth: w.depth,
      blackDepth: b.depth,
      rng,
      tempInput: this.tempInput,
      tieBreakNoise: TIE_BREAK_NOISE,
      maxPlies: defaultMaxPliesFor(this.board),
      recordMoves: false,
    });
    if (r.result === '1-0') return 1;
    if (r.result === '0-1') return 0;
    return 0.5;
  }

  /**
   * Henter botlisten (IDB, med provider som reserve) og bygger deltakerne. Oppdaterer også
   * estimatene fra loggen. Kalles ved hver turnering, ved load og etter publisering.
   */
  private async refreshBots(): Promise<void> {
    const provided = this.botProvider();
    let fromStorage: LabTournamentBot[] | null = null;
    try {
      fromStorage = await this.storage.loadLabBots();
    } catch {
      fromStorage = null;
    }
    const labs = fromStorage && fromStorage.length > 0 ? fromStorage : provided.labBots;
    this.labBotsCache = labs;
    this.participants = this.buildParticipants(labs, provided.userBots);
    // Estimatene regnes over alle botter, så utvalget ikke endrer ratingen til de som er med
    const fit = computeEstimates(this.participants.map(toInfo), this.log, this.engineOpts());
    this.ensureSelection(fit);
    this.estimates = this.withOutside(fit);
    this.active = this.participants.filter((p) => p.isAnchor || !this.outsideSet.has(p.id));
    const ids = new Set(this.participants.map((p) => p.id));
    for (const key of [...this.netCache.keys()]) {
      if (!ids.has(key)) this.netCache.delete(key);
    }
  }

  /**
   * Sørger for at hver kategori med grense har et utvalg som passer (samme grense og modus).
   * Nye botter tas ikke inn i et lagret utvalg. Slettede erstattes. Uten grense: alle botter.
   */
  private ensureSelection(estimates: Map<string, RatingEstimate>): void {
    const byCat = new Map<string, Participant[]>();
    for (const p of this.participants) {
      if (p.isAnchor) continue;
      const list = byCat.get(p.category) ?? [];
      list.push(p);
      byCat.set(p.category, list);
    }
    const gamesOf = (id: string): number => estimates.get(id)?.playedTotal ?? 0;
    const nextSel: Record<string, string[]> = {};
    const nextMeta: Record<string, { limit: number; mode: SelectionMode }> = {};
    const outside = new Set<string>();

    for (const [cat, list] of byCat) {
      const limit: number | undefined = this.perCategory[cat];
      if (limit === undefined) continue;
      const rng = new SeededRandom((this.seed ^ hashCategory(cat) ^ Math.imul(this.selectionRound + 1, 2654435761)) >>> 0);
      const cands = list.map((p) => ({ id: p.id, generation: p.generation }));
      const stored = this.selection[cat];
      const meta = this.selectionMeta[cat];
      let chosen: string[];
      if (stored && meta && meta.limit === limit && meta.mode === this.selectionMode) {
        const present = new Set(list.map((p) => p.id));
        const survivors = stored.filter((id) => present.has(id));
        if (survivors.length === stored.length) {
          chosen = [...stored];
        } else {
          // Slettede (eller endrede) botter erstattes, og de som er igjen beholdes
          const kept = new Set(survivors);
          const rest = cands.filter((c) => !kept.has(c.id));
          const fill = pickSample(rest, Math.max(0, limit - survivors.length), this.selectionMode, new Set(), rng, gamesOf);
          chosen = [...survivors, ...fill];
        }
      } else {
        const mustKeep = new Set(
          list
            .filter((p) => gamesOf(p.id) > 0 || estimates.get(p.id)?.bridgehead === true)
            .map((p) => p.id)
        );
        chosen = pickSample(cands, limit, this.selectionMode, mustKeep, rng, gamesOf);
      }
      nextSel[cat] = chosen;
      nextMeta[cat] = { limit, mode: this.selectionMode };
      const chosenSet = new Set(chosen);
      for (const p of list) if (!chosenSet.has(p.id)) outside.add(p.id);
    }
    this.selection = nextSel;
    this.selectionMeta = nextMeta;
    this.outsideSet = outside;
  }

  /**
   * Botter utenfor utvalget får anslått rating og merkes som anslått, ikke målt. De får ikke
   * brohode, og de publiseres ikke. Estimatene for resten røres ikke.
   */
  private withOutside(est: Map<string, RatingEstimate>): Map<string, RatingEstimate> {
    if (this.outsideSet.size === 0) return est;
    const out = new Map(est);
    for (const id of this.outsideSet) {
      const e = est.get(id);
      if (!e) continue;
      out.set(id, { ...e, measured: false, estimated: Number.isFinite(e.rating), bridgehead: false });
    }
    return out;
  }

  private buildParticipants(labBots: LabTournamentBot[], userBots: UserBotLike[]): Participant[] {
    const out: Participant[] = [];
    const seen = new Set<string>();

    // Barnebotter: som i Turnering, med nullvekter fra M0 (samme nett som «Mine botter»)
    const reference = [...labBots].sort((a, b) => a.generationIndex - b.generationIndex)[0];
    if (reference) {
      const zeroWeights = createZeroWeightsLike(reference.weights);
      for (const ub of userBots) {
        if (seen.has(ub.id)) continue;
        seen.add(ub.id);
        const synthetic = {
          id: ub.id,
          brainFormat: undefined,
          weights: zeroWeights,
          weightsChecksum: reference.weightsChecksum,
        };
        out.push({
          id: ub.id,
          name: ub.name,
          mTag: ub.name,
          category: 'anker',
          generation: 0,
          isAnchor: true,
          depth: 0,
          build: () => createNetForBotOnBoard(synthetic, this.board, labBots),
        });
      }
    }

    for (const bot of labBots) {
      // Om botten kan være med på brettet, med botens egen dybde (regler i canBotPlayOnBoard).
      if (!canBotPlayOnBoard(bot, this.board)) continue;
      // D1-botter (5M, 6M og 8M) er tregere (dypere søk) og tas bare med når det er valgt
      if (!this.includeD1 && isD1Bot(bot)) continue;
      const depth = getBotSearchDepth(bot);
      const id = labEngineId(bot);
      if (seen.has(id)) continue;
      seen.add(id);
      const tags = getBotTags(bot);
      out.push({
        id,
        name: bot.name,
        mTag: formatBotDisplayTag(bot),
        category: tags.brain === '5M' || tags.depth === 'D1' ? `${tags.brain}-${tags.depth}` : tags.brain,
        generation: bot.generationIndex,
        isAnchor: false,
        depth,
        build: () => createNetForBotOnBoard(bot, this.board, labBots),
      });
    }
    return out;
  }

  private updateConvergenceFromEstimates(): void {
    if (this.active.length === 0) {
      this.convergenceReport = null;
      return;
    }
    const prev = this.previousRankings.length > 0 ? this.previousRankings[0] : null;
    this.convergenceReport = convergence(this.estimates, prev, this.active.map(toInfo), this.engineOpts());
  }
}

// ---------------------------------------------------------------------------
// Fabrikker
// ---------------------------------------------------------------------------

const runnersByBoard = new Map<PlayableBoardFormat, RatingRunner>();

/** Ett løp per brett i hele appen. Lever selv om React-komponenten avmonteres. */
export function getRatingRunner(board: PlayableBoardFormat): RatingRunner {
  let runner = runnersByBoard.get(board);
  if (!runner) {
    runner = new RatingRunner({ board, storage: createIdbRatingStorage() });
    runnersByBoard.set(board, runner);
  }
  return runner;
}

/** Ny, uavhengig instans for tester. Ikke singleton. Standard er minnelagring og test-botliste. */
export function createRatingRunnerForTest(options: TestRunnerOptions): RatingRunner {
  const storage = options.storage ?? createMemoryRatingStorage(options.labBots);
  const runner = new RatingRunner({
    board: options.board ?? '8x8',
    storage,
    playGame: options.playGame,
    now: options.now,
    seed: options.seed,
  });
  runner.setBotProvider(() => ({ labBots: options.labBots, userBots: options.userBots ?? [] }));
  return runner;
}
