/**
 * Kjøremotor for Monrad-turneringen (sveitsisk system) mellom botene på ett brett: 5×5, 6×6 eller 8×8. Ingen React her.
 *
 * Motoren (monrad.ts) er ren og brukes som den er. Kjøreren spiller partiene i biter og lagrer etter hver bit
 * i IndexedDB. Hvert brett har sin egen nøkkel: 5×5 `monrad_run_v1`, 6×6 `monrad_run_v1_6x6`, 8×8 `monrad_run_v1_8x8`.
 * Vektene lagres ikke, bare id-er, resultater og åpninger.
 *
 * Gjenopptak: alt som trengs for å fortsette ligger i lagringen. Partiene er deterministiske (frø per oppgjør og parti,
 * og åpningen per oppgjør er fast ut fra frø og runde), så et parti som ble avbrutt spilles om igjen og gir samme resultat.
 *
 * Partiene spilles med playOneGame (samme regler som Turnering, D0 mot D0). Barnebotter (isUserBot) er med som faste
 * referanser på 100. Når turneringen er ferdig, sendes ratingen til setOnComplete én gang, men bare når ankeret er en
 * barnebot. Serier kjører flere turneringer med samme deltakere og nytt frø.
 *
 * Eldre 5×5-løp (uten board, series, openingMode og anchorIsKid) fortsetter med de gamle tilfeldige åpningene og skriver
 * ingen rating, så de gir samme resultat som før.
 */
import type { LabTournamentBot } from './labTournamentBots';
import {
  canBotPlayOnBoard,
  createNetForBotOnBoard,
  getBotFormatGames,
  getBotFormatRating,
  getBotSearchDepth,
  UNMEASURED_START_RATING,
} from './labTournamentBots';
import { defaultMaxPliesFor, playOneGame } from './matchRunner';
import {
  applyMove5x5,
  createInitial5x5State,
  generateLegalMoves,
  STATE_INPUT_DIM,
  type FiveByFiveState,
} from './fiveByFiveEngine';
import { getOpenings5x5 } from './openings5x5';
import { getOpenings6x6 } from './openings6x6';
import { openingByIndex8x8 } from './openings8x8';
import type { State6x6 } from './multiBoardTransferEngine';
import { INPUT_DIM_6X6 } from './sixBySixBrain';
import { FEATURE_SET_DIMS } from './featureSets5x5';
import { FEATURE_SET_6X6_DIMS } from './featureSets6x6';
import { INPUT_DIM_8X8, INPUT_DIM_8X8_V2 } from './eightByEightBrain';
import type { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import {
  computeMonradEloUpdates,
  type ComputeMonradEloInput,
  type MonradBoard,
  type MonradRatingBot,
  type MonradRatingUpdate,
} from './monradRatings';
import {
  applyRoundResults,
  createMonrad,
  eloFromGames,
  isComplete,
  pairNextRound,
  pairRound1,
  standings,
  type EloResult,
  type MonradGameResult,
  type MonradPlayer,
  type MonradRound,
  type MonradState,
} from './monrad';

export type { MonradBoard, MonradRatingUpdate } from './monradRatings';

// ---------------------------------------------------------------------------
// Konstanter
// ---------------------------------------------------------------------------

/** Nøkkel for Monrad-løpet per brett i IndexedDB. Aldri botlisten-nøkkelen. */
const MONRAD_RUN_KEY_BY_BOARD: Record<MonradBoard, string> = {
  '5x5': 'monrad_run_v1',
  '6x6': 'monrad_run_v1_6x6',
  '8x8': 'monrad_run_v1_8x8',
};
/** Samme IndexedDB-oppsett som labTournamentBots.ts og ratingRunner.ts. */
const LAB_DB_NAME = 'openzero_5x5_lab_db';
const LAB_DB_VERSION = 1;
const LAB_STORE_NAME = 'checkpoints';

/** Tie-break-støy, samme verdi som Turnering og ratingløpet bruker. */
const TIE_BREAK_NOISE = 0.015;
/** Eldre 5×5-løp: åpningen er 4 tilfeldige halvtrekk. */
const OPENING_PLIES = 4;
const OPENING_ATTEMPTS = 10_000;
/** En bit spiller høyst så mange partier, og stopper tidligere hvis den bruker mer enn så mange ms. */
const CHUNK_MAX_GAMES = 20;
const CHUNK_MAX_MS = 60;

export const MONRAD_DEFAULT_ROUNDS = 15;
/** Fast 2 partier per oppgjør: hvit og svart på samme åpning. */
export const MONRAD_DEFAULT_GAMES_PER_PAIRING = 2;
/** Standardfrø. Endres ikke, så en turnering kan gjentas. */
export const MONRAD_DEFAULT_SEED = 20261118;
/** Frøet øker med dette fra en turnering i serien til den neste. */
const SERIES_SEED_STEP = 7919;

/** Ankeret i Elo-beregningen uten barnebot: bot med mTag M0 (ellers laveste seed) settes til 100. */
const ANCHOR_TAG = 'M0';
const ANCHOR_RATING = 100;

// ---------------------------------------------------------------------------
// Typer
// ---------------------------------------------------------------------------

/** Bot i botlisten. Barnebotter har isUserBot = true og nullvekter. */
export type MonradBotInput = LabTournamentBot & { isUserBot?: boolean };
export type BotProvider = () => MonradBotInput[];

export interface MonradConfig {
  /** Deltakerne i den rekkefølgen de ble valgt. Ingen vekter. */
  botIds: string[];
  rounds: number;
  /** Partier per oppgjør. Partall, halvparten med hver farge på samme åpning. */
  gamesPerPairing: number;
  seed: number;
  /** Brettet turneringen spilles på. Mangler i gamle lagrede turneringer = '5x5'. */
  board: MonradBoard;
}

/** Plassen i serien. index er 1-basert, og total er antall turneringer i serien. */
export interface MonradSeries {
  index: number;
  total: number;
}

export interface MonradLabel {
  name: string;
  mTag: string;
}

/** Ett spilt parti. scoreA er poeng for a (1, 0.5 eller 0). */
export interface MonradGameRecord {
  round: number;
  a: string;
  b: string;
  aWhite: boolean;
  scoreA: number;
  plies: number;
  reason: string;
}

/** Åpningen som brukes i ett oppgjør (UCI-form). */
export interface MonradOpeningRecord {
  round: number;
  a: string;
  b: string;
  uci: string;
}

interface MonradRunPersisted {
  version: 1;
  config: MonradConfig;
  anchorId: string;
  /** True når ankeret er en barnebot. Bare da skrives ratingen. */
  anchorIsKid: boolean;
  labels: Record<string, MonradLabel>;
  state: MonradState;
  games: MonradGameRecord[];
  openings: MonradOpeningRecord[];
  /** 'list' = åpningslisten for brettet (nye løp). 'random4' = eldre 5×5-løp med tilfeldige åpninger. */
  openingMode: 'list' | 'random4';
  series: MonradSeries;
  /** True når ratingen er skrevet (eller det ikke skulle skrives). Hindrer dobbeltskriving. */
  ratingsApplied: boolean;
  gameMsTotal: number;
  gameMsCount: number;
  startedAtMs: number | null;
  updatedAt: string;
}

export type MonradPhase = 'idle' | 'playing' | 'done' | 'error';

export interface MonradStatus {
  hasRun: boolean;
  running: boolean;
  paused: boolean;
  complete: boolean;
  phase: MonradPhase;
  message: string;
  lastError: string | null;
  config: MonradConfig | null;
  roundsTotal: number;
  roundsDone: number;
  /** Rundenummeret som spilles nå (eller siste runde når turneringen er ferdig). 0 uten løp. */
  currentRound: number;
  roundGamesDone: number;
  roundGamesTotal: number;
  gamesDone: number;
  /** Nøyaktig: rundene × halvparten av botene (nedrundet) × partier per oppgjør. */
  gamesTotal: number;
  /** Snitt ms per parti, over alle partier i turneringen. null før første parti. */
  avgGameMs: number | null;
  /** Anslag for gjenstående tid i ms. null når det ikke kan regnes ut. */
  etaMs: number | null;
  /** Plassen i serien (1-basert). 0 uten løp. */
  seriesIndex: number;
  /** Antall turneringer i serien. 0 uten løp. */
  seriesTotal: number;
}

export interface MonradRow {
  rank: number;
  id: string;
  name: string;
  mTag: string;
  score: number;
  gamesPlayed: number;
  buchholz: number;
  byes: number;
  /** Seed-plass (1 = best seed). */
  seed: number;
  /** Elo fra eloFromGames. null hvis den ikke kan beregnes. */
  rating: number | null;
  /** Standardfeil i Elo. null for ankeret og når den ikke kan beregnes. */
  se: number | null;
  isAnchor: boolean;
}

export interface MonradStartConfig {
  botIds: string[];
  rounds: number;
  /** Standard 2. Partall på minst 2. */
  gamesPerPairing?: number;
  seed?: number;
  /** Må være samme brett som kjøreren. Standard er kjørerens brett. */
  board?: MonradBoard;
  /** Antall turneringer i serien. Standard 1. */
  series?: { total: number };
}

/** Åpningen for ett oppgjør, slik playOneGame trenger den. */
interface GameOpening {
  uci: string[];
  startState?: FiveByFiveState;
  startState6x6?: State6x6;
  startMoves8x8?: string[];
}

type RatingCallback = (updates: Map<string, MonradRatingUpdate>, board: MonradBoard) => Promise<void> | void;

// ---------------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------------

/**
 * Om en bot kan være med i Monrad på et brett. Barnebotter (isUserBot) er alltid med.
 * Andre må være D0, ikke være en -Kand-kandidat, og kunne spille på brettet (canBotPlayOnBoard).
 */
export function isMonradEligible(
  bot: Pick<LabTournamentBot, 'brainFormat' | 'searchDepth' | 'mTag'> & { isUserBot?: boolean },
  board: MonradBoard = '5x5'
): boolean {
  if (bot.isUserBot === true) return true;
  if (getBotSearchDepth(bot) !== 0) return false;
  if (bot.mTag.endsWith('-Kand')) return false;
  return canBotPlayOnBoard(bot, board, 0);
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function yieldToUi(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** Stabil 32-bits hash, så hvert oppgjør og parti får sitt eget frø. */
function mixHash(...xs: number[]): number {
  let h = 0x2026;
  for (const x of xs) h = Math.imul(h ^ (x + 0x9e3779b9), 0x85ebca6b) ^ (h >>> 13);
  return h >>> 0;
}

function isRunComplete(run: MonradRunPersisted): boolean {
  return isComplete(run.state);
}

/** Turneringen er helt ferdig: alle runder spilt, rating håndtert og ingen flere turneringer i serien. */
function runIsFinished(run: MonradRunPersisted): boolean {
  return isRunComplete(run) && run.ratingsApplied && run.series.index >= run.series.total;
}

/** Eldre 5×5-åpning: 4 tilfeldige halvtrekk, og avsluttede åpninger kastes og trekkes på nytt. Uendret for eldre løp. */
function makeLegacyOpening(seed: number): { state: FiveByFiveState; uci: string[] } {
  for (let attempt = 0; attempt < OPENING_ATTEMPTS; attempt++) {
    const rng = new SeededRandom(mixHash(seed, attempt));
    let s: FiveByFiveState = createInitial5x5State();
    const uci: string[] = [];
    for (let p = 0; p < OPENING_PLIES && !s.isTerminal; p++) {
      const moves = generateLegalMoves(s, false);
      if (moves.length === 0) break;
      const m = moves[rng.nextInt(moves.length)];
      uci.push(m.uci);
      s = applyMove5x5(s, m);
    }
    if (!s.isTerminal && uci.length === OPENING_PLIES) return { state: s, uci };
  }
  throw new Error('Fant ingen åpning uten avslutning');
}

/**
 * Åpningsindeks for oppgjør k (0-basert) i runde r: idx = (seed % len + (r-1) * parPerRunde + k) % len.
 * Ulike turneringer (ulikt seed) og runder får ulike åpninger. Begge partiene i et oppgjør bruker samme indeks.
 */
function listIndex(seed: number, round: number, pairsPerRound: number, k: number, len: number): number {
  const base = ((seed % len) + len) % len;
  return (base + (round - 1) * pairsPerRound + k) % len;
}

/** Eldre løp får bare board, series og ratingsApplied satt til standardverdier ved lesing. Ingenting skrives. */
function normalizeRun(raw: MonradRunPersisted | null): MonradRunPersisted | null {
  if (!raw) return null;
  return {
    ...raw,
    config: { ...raw.config, board: raw.config.board ?? '5x5' },
    anchorIsKid: raw.anchorIsKid ?? false,
    openingMode: raw.openingMode ?? 'random4',
    series: raw.series ?? { index: 1, total: 1 },
    ratingsApplied: raw.ratingsApplied ?? true,
  };
}

// ---------------------------------------------------------------------------
// Lagring (IndexedDB)
// ---------------------------------------------------------------------------

function openLabDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LAB_DB_NAME, LAB_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LAB_STORE_NAME)) db.createObjectStore(LAB_STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readRunFromIDB(key: string): Promise<MonradRunPersisted | null> {
  const db = await openLabDB();
  try {
    return await new Promise<MonradRunPersisted | null>((resolve, reject) => {
      const tx = db.transaction(LAB_STORE_NAME, 'readonly');
      const req = tx.objectStore(LAB_STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as MonradRunPersisted | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeRunToIDB(key: string, run: MonradRunPersisted | null): Promise<void> {
  const db = await openLabDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LAB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LAB_STORE_NAME);
      if (run === null) store.delete(key);
      else store.put(run, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Lagring av Monrad-turneringen ble avbrutt'));
    });
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// Kjører
// ---------------------------------------------------------------------------

export class MonradRunner {
  readonly board: MonradBoard;
  private readonly storageKey: string;
  private botProvider: BotProvider = () => [];
  private onComplete: RatingCallback | null = null;
  private subscribers = new Set<() => void>();
  private run: MonradRunPersisted | null = null;
  private loaded = false;
  private loadPromise: Promise<void> | null = null;

  private running = false;
  private paused = false;
  private stopRequested = false;
  private resumeWaiters: Array<() => void> = [];
  private loopDone: Promise<void> = Promise.resolve();
  private phase: MonradPhase = 'idle';
  private message = 'Ikke startet';
  private lastError: string | null = null;

  /** Netter bygget fra botlisten, per bot-id. Bygges ved første bruk i denne økten. */
  private nets = new Map<string, MlpValueNetwork>();
  /** Dekker største inntak (842 for 8×8-hjerner, 1198 for 6MV2, 2122 for 8MV2), så ingen trenger ny buffer. */
  private tempInput = new Float32Array(
    Math.max(
      STATE_INPUT_DIM,
      INPUT_DIM_6X6,
      INPUT_DIM_8X8,
      FEATURE_SET_DIMS.D,
      FEATURE_SET_6X6_DIMS.D,
      INPUT_DIM_8X8_V2
    )
  );
  private eloCache: { run: MonradRunPersisted; count: number; result: EloResult | null } | null = null;

  constructor(board: MonradBoard = '5x5') {
    this.board = board;
    this.storageKey = MONRAD_RUN_KEY_BY_BOARD[board];
  }

  setBotProvider(fn: BotProvider): void {
    this.botProvider = fn;
  }

  /** Kobler lagringen av ratingen. Kalles nøyaktig én gang per ferdig turnering med barnebot-anker. */
  setOnComplete(cb: RatingCallback | null): void {
    this.onComplete = cb;
  }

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
        // Feil i UI skal ikke stoppe turneringen
      }
    }
  }

  /** Leser lagret turnering én gang. En pågående (ikke ferdig) turnering står som pauset til Fortsett trykkes. */
  load(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        this.run = normalizeRun(await readRunFromIDB(this.storageKey));
        this.loaded = true;
        const run = this.run;
        if (run) {
          this.message = runIsFinished(run)
            ? 'Turneringen er ferdig.'
            : isRunComplete(run)
              ? 'Turneringen er ferdig. Trykk Fortsett for å fullføre ratingen og serien.'
              : 'Turneringen er pauset. Trykk Fortsett for å gå videre der den slapp.';
        }
        this.notify();
      })();
    }
    return this.loadPromise;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  getStatus(): MonradStatus {
    const run = this.run;
    const n = run ? run.config.botIds.length : 0;
    const perRound = Math.floor(n / 2);
    const gp = run ? run.config.gamesPerPairing : 0;
    const gamesTotal = run ? run.config.rounds * perRound * gp : 0;
    const gamesDone = run ? run.games.length : 0;
    const cur: MonradRound | undefined = run ? run.state.rounds[run.state.rounds.length - 1] : undefined;
    const openRound = cur && cur.results === null ? cur : undefined;
    const roundGamesDone =
      openRound && run ? run.games.filter((g) => g.round === openRound.number).length : 0;
    const avgGameMs = run && run.gameMsCount > 0 ? run.gameMsTotal / run.gameMsCount : null;
    const remaining = gamesTotal - gamesDone;
    return {
      hasRun: run !== null,
      running: this.running,
      paused: this.paused,
      complete: run ? isRunComplete(run) : false,
      phase: this.phase,
      message: this.message,
      lastError: this.lastError,
      config: run ? run.config : null,
      roundsTotal: run ? run.config.rounds : 0,
      roundsDone: run ? run.state.rounds.filter((r) => r.results !== null).length : 0,
      currentRound: cur ? cur.number : 0,
      roundGamesDone,
      roundGamesTotal: openRound ? perRound * gp : 0,
      gamesDone,
      gamesTotal,
      avgGameMs,
      etaMs: avgGameMs !== null && remaining > 0 ? remaining * avgGameMs : null,
      seriesIndex: run ? run.series.index : 0,
      seriesTotal: run ? run.series.total : 0,
    };
  }

  /** Monrad-tilstanden (runder, parringer, resultater). null uten løp. */
  getState(): MonradState | null {
    return this.run ? this.run.state : null;
  }

  getGames(): readonly MonradGameRecord[] {
    return this.run ? this.run.games : [];
  }

  getOpenings(): readonly MonradOpeningRecord[] {
    return this.run ? this.run.openings : [];
  }

  getLabels(): Record<string, MonradLabel> {
    return this.run ? this.run.labels : {};
  }

  getConfig(): MonradConfig | null {
    return this.run ? this.run.config : null;
  }

  /** Stillingen med Elo (eloFromGames, ankeret 100). Beregnes på nytt bare når antall partier endres. */
  getStandings(): MonradRow[] {
    const run = this.run;
    if (!run) return [];
    const rows = standings(run.state);
    const elo = this.getElo();
    return rows.map((r) => {
      const e = elo?.byId[r.id];
      const isAnchor = r.id === run.anchorId;
      return {
        rank: r.rank,
        id: r.id,
        name: run.labels[r.id]?.name ?? r.name,
        mTag: run.labels[r.id]?.mTag ?? '',
        score: r.score,
        gamesPlayed: r.gamesPlayed,
        buchholz: r.buchholz,
        byes: r.byes,
        seed: r.seed,
        rating: e ? e.rating : isAnchor ? ANCHOR_RATING : null,
        se: e && !isAnchor ? e.se : null,
        isAnchor,
      };
    });
  }

  /**
   * Ratingen turneringen gir for hver bot, uten å skrive noe. Brukes av onComplete og kan kalles av panelet.
   * null uten løp. Kaster feil hvis en deltaker mangler i botlisten.
   */
  getRatingUpdates(bots: MonradBotInput[]): Map<string, MonradRatingUpdate> | null {
    const run = this.run;
    if (!run) return null;
    return this.buildRatingUpdates(run, bots);
  }

  private buildRatingUpdates(run: MonradRunPersisted, bots: MonradBotInput[]): Map<string, MonradRatingUpdate> {
    const byId = new Map(bots.map((b) => [b.id, b]));
    const board = run.config.board;
    const inputs: MonradRatingBot[] = run.config.botIds.map((id) => {
      const bot = byId.get(id);
      if (!bot) throw new Error(`Botten ${run.labels[id]?.mTag ?? id} finnes ikke i botlisten lenger`);
      const kid = bot.isUserBot === true;
      return {
        id,
        isKid: kid,
        rating: kid ? ANCHOR_RATING : getBotFormatRating(bot, board),
        priorGames: getBotFormatGames(bot, board),
      };
    });
    const input: ComputeMonradEloInput = { board, games: run.games, bots: inputs };
    return computeMonradEloUpdates(input);
  }

  private getElo(): EloResult | null {
    const run = this.run;
    if (!run) return null;
    const count = run.games.length;
    if (this.eloCache && this.eloCache.run === run && this.eloCache.count === count) return this.eloCache.result;
    let result: EloResult | null = null;
    try {
      result = eloFromGames(
        run.games.map((g) => ({ a: g.a, b: g.b, scoreA: g.scoreA, games: 1 })),
        {
          anchorId: run.anchorId,
          anchorRating: ANCHOR_RATING,
          playerIds: run.state.players.map((p) => p.id),
        }
      );
    } catch {
      result = null;
    }
    this.eloCache = { run, count, result };
    return result;
  }

  /**
   * Starter en ny turnering (eller en serie). Kaster feil hvis en pågående (ikke ferdig) turnering finnes,
   * eller hvis valget er ugyldig. Ratingen skrives først når turneringen er ferdig, og bare med barnebot-anker.
   */
  async start(config: MonradStartConfig): Promise<void> {
    await this.load();
    if (this.running) throw new Error('Turneringen kjører allerede');
    if (this.run && !runIsFinished(this.run)) {
      throw new Error('Det finnes en pågående Monrad-turnering. Fortsett den, eller slett den først.');
    }
    const board = config.board ?? this.board;
    if (board !== this.board) throw new Error(`Denne kjøreren er for ${this.board}, ikke ${board}`);
    const gamesPerPairing = config.gamesPerPairing ?? MONRAD_DEFAULT_GAMES_PER_PAIRING;
    const total = config.series?.total ?? 1;
    if (!Number.isInteger(total) || total < 1) throw new Error('Antall turneringer i serien må være et heltall på minst 1');
    if (!Number.isInteger(config.rounds) || config.rounds < 1) {
      throw new Error('Antall runder må være et heltall på minst 1');
    }
    if (!Number.isInteger(gamesPerPairing) || gamesPerPairing < 2 || gamesPerPairing % 2 !== 0) {
      throw new Error('Partier per oppgjør må være et partall på minst 2');
    }
    if (config.botIds.length < 2) throw new Error('Velg minst to botter');
    if (new Set(config.botIds).size !== config.botIds.length) throw new Error('Samme bot er valgt flere ganger');

    this.run = this.buildRun(
      {
        botIds: config.botIds.slice(),
        rounds: config.rounds,
        gamesPerPairing,
        seed: config.seed ?? MONRAD_DEFAULT_SEED,
        board,
        series: { index: 1, total },
      },
      this.botProvider()
    );
    this.nets.clear();
    this.eloCache = null;
    this.lastError = null;
    await this.persist();
    this.startLoop();
  }

  /** Lager et nytt løp fra valget. Kaster feil hvis en deltaker ikke kan spille på brettet. Skriver ingenting. */
  private buildRun(
    c: {
      botIds: string[];
      rounds: number;
      gamesPerPairing: number;
      seed: number;
      board: MonradBoard;
      series: MonradSeries;
    },
    bots: MonradBotInput[]
  ): MonradRunPersisted {
    const byId = new Map(bots.map((b) => [b.id, b]));
    const labels: Record<string, MonradLabel> = {};
    const players: MonradPlayer[] = c.botIds.map((id) => {
      const bot = byId.get(id);
      if (!bot) throw new Error(`Botten ${id} finnes ikke i botlisten`);
      if (!isMonradEligible(bot, c.board)) {
        throw new Error(`${bot.mTag} kan ikke være med på ${c.board}`);
      }
      labels[id] = { name: bot.name, mTag: bot.mTag };
      // Seeding etter ratingen på brettet (ikke 5×5-ratingen), og 100 for botter som ikke er målt ennå.
      const startRating = getBotFormatRating(bot, c.board) ?? UNMEASURED_START_RATING;
      return {
        id,
        name: bot.name,
        seedRating: startRating,
        seedTiebreak: bot.generationIndex,
      };
    });
    const state = createMonrad(players, { rounds: c.rounds, gamesPerPairing: c.gamesPerPairing });
    const kidIds = c.botIds.filter((id) => byId.get(id)?.isUserBot === true);
    const anchorId =
      kidIds[0] ??
      (state.players.find((p) => labels[p.id].mTag === ANCHOR_TAG) ?? state.players[state.players.length - 1]).id;
    return {
      version: 1,
      config: {
        botIds: c.botIds.slice(),
        rounds: c.rounds,
        gamesPerPairing: c.gamesPerPairing,
        seed: c.seed,
        board: c.board,
      },
      anchorId,
      anchorIsKid: kidIds.length > 0,
      labels,
      state,
      games: [],
      openings: [],
      openingMode: 'list',
      series: c.series,
      ratingsApplied: false,
      gameMsTotal: 0,
      gameMsCount: 0,
      startedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
    };
  }

  /** Fortsetter en pauset eller stoppet turnering der den slapp, eller skriver ratingen og starter neste i serien. */
  resume(): void {
    const run = this.run;
    if (!run || runIsFinished(run)) return;
    if (this.running) {
      if (!this.paused) return;
      this.paused = false;
      this.phase = 'playing';
      this.message = 'Fortsetter…';
      this.wakeWaiters();
      this.notify();
      return;
    }
    this.lastError = null;
    this.startLoop();
  }

  /** Pauser etter pågående bit. */
  pause(): void {
    if (!this.running || this.paused) return;
    this.paused = true;
    this.message = 'Pauser etter pågående parti…';
    this.notify();
  }

  /** Stopper etter pågående bit. Turneringen kan fortsettes med resume(). Ingen ny turnering i serien starter. */
  stop(): void {
    if (!this.running) return;
    this.stopRequested = true;
    this.message = 'Stopper etter pågående parti…';
    this.wakeWaiters();
    this.notify();
  }

  /** Sletter turneringen fra lagringen. Bare når den ikke kjører. */
  async reset(): Promise<void> {
    if (this.running) throw new Error('Stopp turneringen først');
    this.run = null;
    this.eloCache = null;
    this.nets.clear();
    this.lastError = null;
    this.phase = 'idle';
    this.message = 'Ikke startet';
    await writeRunToIDB(this.storageKey, null);
    this.notify();
  }

  /** Løses når kjøringen har stoppet. */
  whenIdle(): Promise<void> {
    return this.loopDone;
  }

  private startLoop(): void {
    this.running = true;
    this.paused = false;
    this.stopRequested = false;
    this.phase = 'playing';
    this.message = 'Starter…';
    this.notify();
    this.loopDone = this.loop().finally(() => {
      this.running = false;
      this.paused = false;
      this.stopRequested = false;
      this.notify();
    });
  }

  private wakeWaiters(): void {
    const waiters = this.resumeWaiters;
    this.resumeWaiters = [];
    for (const w of waiters) w();
  }

  private waitForResume(): Promise<void> {
    return new Promise<void>((resolve) => this.resumeWaiters.push(resolve));
  }

  private async persist(): Promise<void> {
    if (!this.run) return;
    this.run.updatedAt = new Date().toISOString();
    await writeRunToIDB(this.storageKey, this.run);
  }

  private async loop(): Promise<void> {
    try {
      for (;;) {
        const run = this.run;
        if (!run) return;
        if (isRunComplete(run)) {
          // Ferdig turnering: rating, så neste i serien. Stoppet turnering skriver ingenting.
          if (await this.finishTournament(run)) continue;
          return;
        }
        if (this.stopRequested) {
          this.phase = 'idle';
          this.message = 'Stoppet. Trykk Fortsett for å gå videre.';
          return;
        }
        if (this.paused) {
          this.phase = 'idle';
          this.message = 'Pauset.';
          this.notify();
          await this.waitForResume();
          continue;
        }

        // Parring: runde 1, eller Monrad-parring etter forrige runde. Lagres med én gang.
        const st = run.state;
        const last = st.rounds[st.rounds.length - 1];
        if (!last) {
          pairRound1(st);
          await this.persist();
        } else if (last.results !== null) {
          pairNextRound(st);
          await this.persist();
        }
        const open = st.rounds[st.rounds.length - 1];

        this.phase = 'playing';
        this.message = `Runde ${open.number} av ${run.config.rounds}`;
        await this.playChunk(run, open);

        if (this.roundGamesComplete(run, open)) {
          this.finishRound(run, open);
        }
        await this.persist();
        this.notify();
        await yieldToUi();
      }
    } catch (err) {
      this.phase = 'error';
      this.lastError = errMsg(err);
      this.message = `Feil: ${this.lastError}. Trykk Fortsett for å prøve igjen.`;
      this.notify();
    }
  }

  /**
   * Kalles når alle runder er spilt. Skriver ratingen nøyaktig én gang (bare med barnebot-anker), og starter
   * neste turnering i serien hvis den finnes og stopp ikke er bedt. Returnerer true når loopen skal fortsette
   * med et nytt løp.
   */
  private async finishTournament(run: MonradRunPersisted): Promise<boolean> {
    if (!run.ratingsApplied) {
      if (!run.anchorIsKid) {
        run.ratingsApplied = true;
        this.message = 'Ingen barnebot med: ingen rating skrives.';
        await this.persist();
      } else {
        const cb = this.onComplete;
        if (!cb) {
          this.phase = 'idle';
          this.message = 'Turneringen er ferdig. Ratingen skrives når lagringen er klar. Trykk Fortsett for å prøve igjen.';
          this.notify();
          return false;
        }
        let updates: Map<string, MonradRatingUpdate>;
        try {
          updates = this.buildRatingUpdates(run, this.botProvider());
        } catch (err) {
          this.phase = 'error';
          this.lastError = errMsg(err);
          this.message = `Feil ved rating: ${this.lastError}. Trykk Fortsett for å prøve igjen.`;
          this.notify();
          return false;
        }
        // Markeres og lagres før skrivingen, så ratingen aldri skrives to ganger ved omlasting.
        run.ratingsApplied = true;
        await this.persist();
        try {
          await cb(updates, run.config.board);
          this.message = 'Ratingen er skrevet til botene.';
        } catch (err) {
          this.phase = 'error';
          this.lastError = errMsg(err);
          this.message = `Turneringen er ferdig, men ratingen ble ikke skrevet: ${this.lastError}`;
          this.notify();
          return false;
        }
      }
    }

    const s = run.series;
    if (s.index >= s.total) {
      this.phase = 'done';
      this.message = s.total > 1 ? `Serien er ferdig (${s.total} turneringer).` : 'Turneringen er ferdig.';
      this.notify();
      return false;
    }
    if (this.stopRequested) {
      this.phase = 'idle';
      this.message = 'Stoppet. Turneringen er ferdig; trykk Fortsett for å starte neste i serien.';
      this.notify();
      return false;
    }

    const next = this.buildRun(
      {
        botIds: run.config.botIds.slice(),
        rounds: run.config.rounds,
        gamesPerPairing: run.config.gamesPerPairing,
        seed: run.config.seed + SERIES_SEED_STEP,
        board: run.config.board,
        series: { index: s.index + 1, total: s.total },
      },
      this.botProvider()
    );
    this.nets.clear();
    this.eloCache = null;
    this.run = next;
    await this.persist();
    this.phase = 'playing';
    this.message = `Turnering ${next.series.index} av ${next.series.total} i serien starter…`;
    this.notify();
    return true;
  }

  private nonByePairings(round: MonradRound): Array<{ a: string; b: string }> {
    return round.pairings.filter((p): p is { a: string; b: string } => p.b !== null);
  }

  private roundGamesComplete(run: MonradRunPersisted, round: MonradRound): boolean {
    const total = this.nonByePairings(round).length * run.config.gamesPerPairing;
    return run.games.filter((g) => g.round === round.number).length >= total;
  }

  /** Spiller partier i runden til bitgrensen, eller til runden er ferdig. Stopper også ved stoppforespørsel. */
  private async playChunk(run: MonradRunPersisted, round: MonradRound): Promise<void> {
    const gp = run.config.gamesPerPairing;
    const pairs = this.nonByePairings(round);
    const total = pairs.length * gp;
    let c = run.games.filter((g) => g.round === round.number).length;
    const t0 = performance.now();
    let played = 0;
    while (c < total && played < CHUNK_MAX_GAMES && performance.now() - t0 < CHUNK_MAX_MS) {
      if (this.stopRequested || this.paused) break;
      const k = Math.floor(c / gp);
      const g = c % gp;
      const pair = pairs[k];
      const k1 = k + 1; // 1-basert, som i frøene
      const opening = this.openingFor(run, round.number, k, k1);
      if (!run.openings.some((o) => o.round === round.number && o.a === pair.a && o.b === pair.b)) {
        run.openings.push({ round: round.number, a: pair.a, b: pair.b, uci: opening.uci.join(' ') });
      }
      const aWhite = g % 2 === 0;
      const t1 = performance.now();
      const rec = this.playFromOpening(
        run,
        round.number,
        pair.a,
        pair.b,
        aWhite,
        opening,
        mixHash(run.config.seed, round.number, k1, g + 1)
      );
      run.gameMsTotal += performance.now() - t1;
      run.gameMsCount += 1;
      run.games.push(rec);
      c++;
      played++;
      this.notify();
    }
    if (played > 0) await this.persist();
  }

  /** Åpningen for oppgjør k (0-basert) i runden. Nye løp bruker listen for brettet, eldre løp de gamle åpningene. */
  private openingFor(run: MonradRunPersisted, round: number, k: number, k1: number): GameOpening {
    if (run.openingMode !== 'list') {
      const legacy = makeLegacyOpening(mixHash(run.config.seed, round, k1, 77));
      return { uci: legacy.uci, startState: legacy.state };
    }
    const pairsPerRound = Math.floor(run.config.botIds.length / 2);
    switch (run.config.board) {
      case '5x5': {
        const list = getOpenings5x5();
        const o = list[listIndex(run.config.seed, round, pairsPerRound, k, list.length)];
        return { uci: o.uci, startState: o.state };
      }
      case '6x6': {
        const list = getOpenings6x6();
        const o = list[listIndex(run.config.seed, round, pairsPerRound, k, list.length)];
        return { uci: o.uci, startState6x6: o.state };
      }
      case '8x8': {
        const o = openingByIndex8x8(listIndex(run.config.seed, round, pairsPerRound, k, 1_000_000));
        return { uci: o.uci, startMoves8x8: o.uci };
      }
    }
  }

  /** Spiller ett parti fra åpningen med playOneGame (samme regler som Turnering, D0 mot D0). */
  private playFromOpening(
    run: MonradRunPersisted,
    round: number,
    a: string,
    b: string,
    aWhite: boolean,
    opening: GameOpening,
    gameSeed: number
  ): MonradGameRecord {
    const board = run.config.board;
    const whiteNet = this.netFor(aWhite ? a : b, run);
    const blackNet = this.netFor(aWhite ? b : a, run);
    const result = playOneGame({
      board,
      whiteNet,
      blackNet,
      whiteDepth: 0,
      blackDepth: 0,
      rng: new SeededRandom(gameSeed >>> 0),
      tempInput: this.tempInput,
      tieBreakNoise: TIE_BREAK_NOISE,
      maxPlies: defaultMaxPliesFor(board),
      recordMoves: false,
      startState: opening.startState,
      startState6x6: opening.startState6x6,
      startMoves8x8: opening.startMoves8x8,
      startPlies: opening.uci.length,
    });
    const scoreWhite = result.result === '1-0' ? 1 : result.result === '0-1' ? 0 : 0.5;
    const scoreA = aWhite ? scoreWhite : 1 - scoreWhite;
    return {
      round,
      a,
      b,
      aWhite,
      scoreA,
      plies: result.plies,
      reason: result.reason,
    };
  }

  private netFor(botId: string, run: MonradRunPersisted): MlpValueNetwork {
    const cached = this.nets.get(botId);
    if (cached) return cached;
    const all = this.botProvider();
    const bot = all.find((b) => b.id === botId);
    if (!bot) throw new Error(`Botten ${run.labels[botId]?.mTag ?? botId} finnes ikke i botlisten lenger`);
    if (!isMonradEligible(bot, run.config.board)) {
      throw new Error(`${bot.mTag} kan ikke spille på ${run.config.board} lenger`);
    }
    const net = createNetForBotOnBoard(bot, run.config.board, all);
    this.nets.set(botId, net);
    return net;
  }

  /** Registrerer runden i motoren når alle partier er spilt. Frirunder får full poengsum av motoren. */
  private finishRound(run: MonradRunPersisted, round: MonradRound): void {
    const gp = run.config.gamesPerPairing;
    const results: MonradGameResult[] = this.nonByePairings(round).map((p) => {
      let scoreA = 0;
      for (const g of run.games) {
        if (g.round === round.number && g.a === p.a && g.b === p.b) scoreA += g.scoreA;
      }
      return { a: p.a, b: p.b, scoreA, games: gp };
    });
    applyRoundResults(run.state, results);
  }
}

// ---------------------------------------------------------------------------
// Fabrikk
// ---------------------------------------------------------------------------

const runners = new Map<MonradBoard, MonradRunner>();

/**
 * Én Monrad-kjører per brett i hele appen. Lever selv om React-komponenten avmonteres.
 * Uten argument gir 5×5-kjøreren, så eksisterende kall fungerer som før.
 */
export function getMonradRunner(board: MonradBoard = '5x5'): MonradRunner {
  let runner = runners.get(board);
  if (!runner) {
    runner = new MonradRunner(board);
    runners.set(board, runner);
  }
  return runner;
}
