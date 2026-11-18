/**
 * Kjøremotor for Monrad-turneringen (sveitsisk system) mellom 5×5-botter. Ingen React her.
 *
 * Motoren (monrad.ts) er ren og brukes som den er. Kjøreren spiller partiene i biter og lagrer etter hver bit
 * i IndexedDB under nøkkelen `monrad_run_v1` (samme database og store som botlisten). Vektene lagres ikke, bare
 * id-er, resultater og åpninger.
 *
 * Gjenopptak: alt som trengs for å fortsette ligger i lagringen. Partiene er deterministiske (frø per oppgjør og
 * parti, og åpningen per oppgjør kommer fra et frø), så et parti som ble avbrutt av sideinnlasting spilles om igjen
 * og gir samme resultat. Ingen rating skrives til botene.
 *
 * Partier: samme 5×5 D0-spill som playOneGame og ratingRunner, men startet fra en varied åpning (4 tilfeldige
 * halvtrekk). playOneGame starter alltid fra startstillingen, så spilløkken her følger playOneGame sin 5×5-gren
 * steg for steg (samme selektor, støy, maks halvtrekk og sluttreglene).
 */
import type { LabTournamentBot } from './labTournamentBots';
import { createNetForBot, getBotBrainFormat, getBotSearchDepth } from './labTournamentBots';
import { defaultMaxPliesFor } from './matchRunner';
import {
  applyMove5x5,
  createInitial5x5State,
  generateLegalMoves,
  STATE_INPUT_DIM,
  type FiveByFiveState,
} from './fiveByFiveEngine';
import { selectMoveForLabBot5x5WithDepth } from './depthSearch5x5';
import type { MlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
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

// ---------------------------------------------------------------------------
// Konstanter
// ---------------------------------------------------------------------------

/** Nøkkel for Monrad-løpets tilstand i IndexedDB. Aldri botlisten-nøkkelen. */
const MONRAD_RUN_KEY = 'monrad_run_v1';
/** Samme IndexedDB-oppsett som labTournamentBots.ts og ratingRunner.ts. */
const LAB_DB_NAME = 'openzero_5x5_lab_db';
const LAB_DB_VERSION = 1;
const LAB_STORE_NAME = 'checkpoints';

/** Tie-break-støy, samme verdi som Turnering og ratingløpet bruker. */
const TIE_BREAK_NOISE = 0.015;
/** Åpningen er 4 tilfeldige halvtrekk, samme som varied-modus i A/B-testen. */
const OPENING_PLIES = 4;
const OPENING_ATTEMPTS = 10_000;
/** En bit spiller høyst så mange partier, og stopper tidligere hvis den bruker mer enn så mange ms. */
const CHUNK_MAX_GAMES = 20;
const CHUNK_MAX_MS = 60;

export const MONRAD_DEFAULT_ROUNDS = 15;
export const MONRAD_DEFAULT_GAMES_PER_PAIRING = 10;
/** Standardfrø. Endres ikke, så en turnering kan gjentas. */
export const MONRAD_DEFAULT_SEED = 20261118;

/** Ankeret i Elo-beregningen: bot med mTag M0 (ellers laveste seed) settes til 100. */
const ANCHOR_TAG = 'M0';
const ANCHOR_RATING = 100;

// ---------------------------------------------------------------------------
// Typer
// ---------------------------------------------------------------------------

export interface MonradConfig {
  /** Deltakerne i den rekkefølgen de ble valgt. Ingen vekter. */
  botIds: string[];
  rounds: number;
  /** Partier per oppgjør. Partall, halvparten med hver farge på samme åpning. */
  gamesPerPairing: number;
  seed: number;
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

/** Åpningen som brukes i ett oppgjør (4 halvtrekk i UCI-form). */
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
  labels: Record<string, MonradLabel>;
  state: MonradState;
  games: MonradGameRecord[];
  openings: MonradOpeningRecord[];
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

export type BotProvider = () => LabTournamentBot[];

// ---------------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------------

/** Bare botter med 5×5-hjerne og D0 er med i Monrad. Kandidat-botter (-Kand) er ikke med. */
export function isMonradEligible(
  bot: Pick<LabTournamentBot, 'brainFormat' | 'searchDepth' | 'mTag'>
): boolean {
  if (getBotBrainFormat(bot) !== '5x5') return false;
  if (getBotSearchDepth(bot) !== 0) return false;
  return !bot.mTag.endsWith('-Kand');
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

/** Åpningen for et oppgjør: 4 tilfeldige halvtrekk, og avsluttede åpninger kastes og trekkes på nytt. */
function makeOpening(seed: number): { state: FiveByFiveState; uci: string[] } {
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

async function readRunFromIDB(): Promise<MonradRunPersisted | null> {
  const db = await openLabDB();
  try {
    return await new Promise<MonradRunPersisted | null>((resolve, reject) => {
      const tx = db.transaction(LAB_STORE_NAME, 'readonly');
      const req = tx.objectStore(LAB_STORE_NAME).get(MONRAD_RUN_KEY);
      req.onsuccess = () => resolve((req.result as MonradRunPersisted | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeRunToIDB(run: MonradRunPersisted | null): Promise<void> {
  const db = await openLabDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LAB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LAB_STORE_NAME);
      if (run === null) store.delete(MONRAD_RUN_KEY);
      else store.put(run, MONRAD_RUN_KEY);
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
  private botProvider: BotProvider = () => [];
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
  private tempInput = new Float32Array(STATE_INPUT_DIM);
  private eloCache: { run: MonradRunPersisted; count: number; result: EloResult | null } | null = null;

  setBotProvider(fn: BotProvider): void {
    this.botProvider = fn;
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
        this.run = await readRunFromIDB();
        this.loaded = true;
        if (this.run) {
          this.message = isRunComplete(this.run)
            ? 'Turneringen er ferdig.'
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
   * Starter en ny turnering. Kaster feil hvis en pågående (ikke ferdig) turnering finnes, eller hvis valget er
   * ugyldig. Ingen vekter eller rating skrives til botene.
   */
  async start(config: Omit<MonradConfig, 'seed'> & { seed?: number }): Promise<void> {
    await this.load();
    if (this.running) throw new Error('Turneringen kjører allerede');
    if (this.run && !isRunComplete(this.run)) {
      throw new Error('Det finnes en pågående Monrad-turnering. Fortsett den, eller slett den først.');
    }
    if (!Number.isInteger(config.rounds) || config.rounds < 1) {
      throw new Error('Antall runder må være et heltall på minst 1');
    }
    if (!Number.isInteger(config.gamesPerPairing) || config.gamesPerPairing < 2 || config.gamesPerPairing % 2 !== 0) {
      throw new Error('Partier per oppgjør må være et partall på minst 2');
    }
    if (config.botIds.length < 2) throw new Error('Velg minst to botter');
    if (new Set(config.botIds).size !== config.botIds.length) throw new Error('Samme bot er valgt flere ganger');

    const byId = new Map(this.botProvider().map((b) => [b.id, b]));
    const labels: Record<string, MonradLabel> = {};
    const players: MonradPlayer[] = config.botIds.map((id) => {
      const bot = byId.get(id);
      if (!bot) throw new Error(`Botten ${id} finnes ikke i botlisten`);
      if (!isMonradEligible(bot)) throw new Error(`${bot.mTag} er ikke en 5×5 D0-bot og kan ikke være med`);
      labels[id] = { name: bot.name, mTag: bot.mTag };
      return {
        id,
        name: bot.name,
        seedRating: Number.isFinite(bot.initialLabElo) ? bot.initialLabElo : 0,
        seedTiebreak: bot.generationIndex,
      };
    });
    const state = createMonrad(players, { rounds: config.rounds, gamesPerPairing: config.gamesPerPairing });
    const anchor =
      state.players.find((p) => labels[p.id].mTag === ANCHOR_TAG) ?? state.players[state.players.length - 1];

    this.nets.clear();
    this.eloCache = null;
    this.lastError = null;
    this.run = {
      version: 1,
      config: {
        botIds: config.botIds.slice(),
        rounds: config.rounds,
        gamesPerPairing: config.gamesPerPairing,
        seed: config.seed ?? MONRAD_DEFAULT_SEED,
      },
      anchorId: anchor.id,
      labels,
      state,
      games: [],
      openings: [],
      gameMsTotal: 0,
      gameMsCount: 0,
      startedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
    };
    await this.persist();
    this.startLoop();
  }

  /** Fortsetter en pauset eller stoppet turnering der den slapp. Starter ikke en ny. */
  resume(): void {
    if (!this.run || isRunComplete(this.run)) return;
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

  /** Stopper etter pågående bit. Turneringen kan fortsettes med resume(). */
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
    await writeRunToIDB(null);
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
    await writeRunToIDB(this.run);
  }

  private async loop(): Promise<void> {
    try {
      for (;;) {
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
        const run = this.run;
        if (!run) return;
        if (isRunComplete(run)) {
          this.phase = 'done';
          this.message = 'Turneringen er ferdig.';
          this.notify();
          return;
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
      const opening = makeOpening(mixHash(run.config.seed, round.number, k1, 77));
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
        opening.state,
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

  /** Spiller ett parti fra åpningen (5×5, D0 mot D0). Samme spilløkke som playOneGame sin 5×5-gren. */
  private playFromOpening(
    run: MonradRunPersisted,
    round: number,
    a: string,
    b: string,
    aWhite: boolean,
    opening: FiveByFiveState,
    gameSeed: number
  ): MonradGameRecord {
    const whiteNet = this.netFor(aWhite ? a : b, run);
    const blackNet = this.netFor(aWhite ? b : a, run);
    const rng = new SeededRandom(gameSeed >>> 0);
    const maxPlies = defaultMaxPliesFor('5x5');
    let s: FiveByFiveState = opening;
    let plies = OPENING_PLIES;
    while (!s.isTerminal && plies < maxPlies) {
      const net = s.turn === 1 ? whiteNet : blackNet;
      const sel = selectMoveForLabBot5x5WithDepth(0, s, net, rng, this.tempInput, TIE_BREAK_NOISE);
      s = sel.nextState;
      plies++;
    }
    const winner = s.isTerminal ? (s.terminalWinner === 1 ? 1 : s.terminalWinner === -1 ? -1 : 0) : 0;
    const scoreWhite = winner === 1 ? 1 : winner === -1 ? 0 : 0.5;
    const scoreA = aWhite ? scoreWhite : 1 - scoreWhite;
    return {
      round,
      a,
      b,
      aWhite,
      scoreA,
      plies,
      reason: s.isTerminal ? String(s.terminationReason) : 'max_plies',
    };
  }

  private netFor(botId: string, run: MonradRunPersisted): MlpValueNetwork {
    const cached = this.nets.get(botId);
    if (cached) return cached;
    const bot = this.botProvider().find((b) => b.id === botId);
    if (!bot) throw new Error(`Botten ${run.labels[botId]?.mTag ?? botId} finnes ikke i botlisten lenger`);
    if (!isMonradEligible(bot)) throw new Error(`${bot.mTag} er ikke en 5×5 D0-bot lenger`);
    const net = createNetForBot(bot);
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

let singleton: MonradRunner | null = null;

/** Én Monrad-kjører i hele appen. Lever selv om React-komponenten avmonteres. */
export function getMonradRunner(): MonradRunner {
  if (!singleton) singleton = new MonradRunner();
  return singleton;
}
