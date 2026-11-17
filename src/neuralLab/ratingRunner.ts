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
import { createZeroWeightsLike } from '../services/avaBots';
import {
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
/** Fast rating for barnebotter (ankere). */
const ANCHOR_RATING = DEFAULT_ENGINE_OPTIONS.anchorRating;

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
  cyclesDone: number;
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
}

export interface RunnerConfig {
  board: PlayableBoardFormat;
  mode: 'continuous' | 'count' | 'until';
  /** Antall turneringer i denne kjøringen (mode 'count'). */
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
  firstExternalDone: boolean;
  startedAtMs: number | null;
  /** Siste rangeringer (høyst fem), eldste først. */
  previousRankings: string[][];
  /** Om 5M-D1-botter er med. Manglende felt betyr false. */
  includeD1?: boolean;
  /** Brohodekravet (±Elo). Manglende felt betyr BRIDGE_MAX_SE. */
  bridgeMaxSe?: number;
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

/** 5M-D1: 5×5-botter med søkedybde 1. Kategorien heter «5M-D1» i løpet. */
function isD1Bot(bot: Pick<LabTournamentBot, 'brainFormat' | 'searchDepth'>): boolean {
  const tags = getBotTags(bot);
  return tags.brain === '5M' && tags.depth === 'D1';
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
  private firstExternalDone = false;
  private startedAtMs: number | null = null;
  private previousRankings: string[][] = [];
  /** Om 5M-D1-botter er med i deltakerlisten. Standard av. */
  private includeD1 = false;
  /** Brohodekravet for dette løpet. */
  private bridgeMaxSe = BRIDGE_MAX_SE;
  /** Ekstern runde nummer N på rad i gjentatt ekstern fase. Undefinert ellers. */
  private externalRepeat: number | undefined = undefined;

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
      this.participants.map(toInfo),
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
        name: p.name,
        mTag: p.mTag,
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
      };
    });
  }

  getConvergence(): ConvergenceReport | null {
    return this.convergenceReport;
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
          ? `Løp gjenopprettet: ${this.tournamentsDone} turneringer, ${this.log.games} partier`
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
    }
    if (!run) return;
    this.log = deserializeLog(run.logJson);
    this.scheduler = createScheduler();
    this.scheduler.setState(run.schedulerState);
    this.tournamentsDone = run.tournamentsDone;
    this.cyclesDone = run.cyclesDone;
    this.firstExternalDone = run.firstExternalDone;
    this.startedAtMs = run.startedAtMs;
    this.previousRankings = run.previousRankings.map((r) => [...r]);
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
      firstExternalDone: this.firstExternalDone,
      startedAtMs: this.startedAtMs,
      previousRankings: this.previousRankings.map((r) => [...r]),
      includeD1: this.includeD1,
      bridgeMaxSe: this.bridgeMaxSe,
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
    this.firstExternalDone = false;
    this.startedAtMs = null;
    this.previousRankings = [];
    this.gamesThisRun = 0;
    this.tournamentsThisRun = 0;
    this.consecutiveErrors = 0;
    this.lastError = null;
    this.convergenceReport = null;
    await this.storage.saveState(this.board, null);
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
    if (config.mode === 'count' && !(Number.isInteger(config.count) && (config.count ?? 0) >= 1)) {
      throw new Error('Antall turneringer må være et heltall på minst 1');
    }
    if (config.mode === 'until' && !Number.isFinite(config.untilMs)) {
      throw new Error('Sluttidspunkt mangler');
    }
    const cfg: RunnerConfig = { ...config, restMs: Math.max(0, config.restMs ?? 0) };
    if (config.bridgeMaxSe !== undefined && !(Number.isFinite(config.bridgeMaxSe) && config.bridgeMaxSe > 0)) {
      throw new Error('Brohodekravet må være et positivt tall');
    }
    // Valget gjelder fra neste turnering (refreshBots kjøres ved starten av hver)
    this.includeD1 = config.includeD1 === true;
    this.bridgeMaxSe = config.bridgeMaxSe ?? BRIDGE_MAX_SE;
    this.externalRepeat = undefined;
    this.running = true;
    this.paused = false;
    this.stopRequested = false;
    this.gamesThisRun = 0;
    this.tournamentsThisRun = 0;
    this.consecutiveErrors = 0;
    this.phase = 'planning';
    this.message = 'Starter…';
    this.notify();
    this.loopDone = this.mainLoop(cfg);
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

  private limitReached(cfg: RunnerConfig): boolean {
    if (cfg.mode === 'count') return this.tournamentsThisRun >= (cfg.count ?? 0);
    if (cfg.mode === 'until') return this.now() >= (cfg.untilMs ?? Infinity);
    return false;
  }

  private async mainLoop(cfg: RunnerConfig): Promise<void> {
    try {
      await this.ensureLoaded();
      while (!this.stopRequested) {
        if (this.limitReached(cfg)) {
          this.message =
            cfg.mode === 'count'
              ? `Ferdig: ${this.tournamentsThisRun} turneringer kjørt`
              : 'Stoppet ved valgt sluttidspunkt';
          break;
        }
        if (this.paused) {
          await this.waitForResume();
          continue;
        }
        const outcome = await this.runOneTournament();
        if (outcome === 'stopped') break;
        if (outcome === 'done' && cfg.restMs && cfg.restMs > 0 && !this.stopRequested) {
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
    this.message = `Hviler ${Math.round(ms / 1000)} sekunder mellom turneringer`;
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
    this.message = 'Henter botliste og planlegger turnering…';
    this.notify();

    await this.refreshBots();
    if (this.participants.length < 2) {
      return this.block(`Ingen botter kan spille på ${this.board} ennå. Legg inn botter og trykk Fortsett.`);
    }

    const bots = this.participants.map(toInfo);
    const state: RatingState = {
      bots,
      estimates: this.estimates,
      gamesCount: new Map<string, number>(),
      cycleIndex: this.cyclesDone,
      firstExternalDone: this.firstExternalDone,
    };
    for (const [id, e] of this.estimates) state.gamesCount.set(id, e.playedTotal);

    const tRng = new SeededRandom(this.tournamentSeed());
    const plan: TournamentPlan = this.scheduler.next(state, tRng, this.engineOpts());
    this.cyclesDone = state.cycleIndex;
    this.firstExternalDone = state.firstExternalDone;
    if (plan.ids.length < 2) {
      return this.block('Kunne ikke lage en turnering med minst to botter. Trykk Fortsett for å prøve igjen.');
    }

    const bridges = bridgeheadStatus(bots, this.estimates, this.engineOpts());
    const readyCount = bridges.filter((c) => c.ready).length;
    const allReady = readyCount === bridges.length;
    const weakCats = plan.kind === 'internal' && plan.weak ? ` · svakt brohode (midlertidig)` : '';
    this.externalRepeat = plan.kind === 'external' && !allReady ? plan.repeat : undefined;
    let phaseMessage: string;
    if (plan.kind === 'external' && !allReady) {
      const cap = plan.repeat >= MAX_EXTERNAL_REPEATS ? ' Tak nådd: svake brohoder brukes der de mangler.' : '';
      phaseMessage = `Ekstern runde ${plan.repeat}: sikrer brohoder (${readyCount} av ${bridges.length} kategorier har brohode).${cap}`;
    } else if (plan.kind === 'external') {
      phaseMessage = `Syklus ${state.cycleIndex}: ekstern turnering (${plan.ids.length} botter)`;
    } else {
      phaseMessage = `Syklus ${state.cycleIndex}: intern turnering ${plan.category} (${plan.ids.length} botter)${weakCats}`;
    }

    const byId = new Map(this.participants.map((p) => [p.id, p]));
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
        const score = await this.playGame(this.ctx(w), this.ctx(b), new SeededRandom(this.gameSeed(g)));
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
    this.message = 'Lagrer turneringen…';
    this.notify();
    if (results.length > 0) recordTournament(this.log, plan, results);
    if (!stopped) {
      this.tournamentsDone++;
      this.tournamentsThisRun++;
    }

    this.estimates = computeEstimates(bots, this.log, this.engineOpts());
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
        if (!stopped) this.message = `Turnering ${this.tournamentsDone} ferdig (${results.length} partier)`;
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
    this.estimates = computeEstimates(this.participants.map(toInfo), this.log, this.engineOpts());
    const ids = new Set(this.participants.map((p) => p.id));
    for (const key of [...this.netCache.keys()]) {
      if (!ids.has(key)) this.netCache.delete(key);
    }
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
      // Om botten kan være med: etter botens egen dybde (6M/8M-D1 finnes ikke på 8×8).
      // Partiene spilles med dybde 0 for 6M og 8M.
      const brain = getBotBrainFormat(bot);
      if (!canBotPlayOnBoard(bot, this.board)) continue;
      // 5M-D1 er tregere (dypere søk) og tas bare med når det er valgt
      if (!this.includeD1 && isD1Bot(bot)) continue;
      const depth = brain === '5x5' ? getBotSearchDepth(bot) : 0;
      const id = labEngineId(bot);
      if (seen.has(id)) continue;
      seen.add(id);
      const tags = getBotTags(bot);
      out.push({
        id,
        name: bot.name,
        mTag: formatBotDisplayTag(bot),
        category: tags.brain === '5M' ? `5M-${tags.depth}` : tags.brain,
        generation: bot.generationIndex,
        isAnchor: false,
        depth,
        build: () => createNetForBotOnBoard(bot, this.board, labBots),
      });
    }
    return out;
  }

  private updateConvergenceFromEstimates(): void {
    if (this.participants.length === 0) {
      this.convergenceReport = null;
      return;
    }
    const prev = this.previousRankings.length > 0 ? this.previousRankings[0] : null;
    this.convergenceReport = convergence(this.estimates, prev, this.participants.map(toInfo), this.engineOpts());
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
