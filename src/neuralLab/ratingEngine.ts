/**
 * Regnemotor for kalibreringsløp (plan 017, oppdrag A).
 *
 * Ren logikk uten UI og uten avhengighet til React eller nettleser.
 * Alle botter starter uten rating. Bare ankerbotter har fast rating
 * (opts.anchorRating). Motoren tar ingen startratinger inn.
 *
 * Alt er deterministisk gitt SeededRandom (prng.ts).
 */
import type { SeededRandom } from './prng';

// ---------------------------------------------------------------------------
// Typer og standardinnstillinger
// ---------------------------------------------------------------------------

/** Det motoren vet om en bot. Rating er ikke en del av input. */
export interface RatingBotInfo {
  id: string;
  category: string;
  generation: number;
  isAnchor: boolean;
}

export interface EngineOptions {
  /** Fast rating for ankerbotene (barnebottene). */
  anchorRating: number;
  /** Minst antall bidragende partier for å være målt. */
  minGamesMeasured: number;
  /** Høyeste usikkerhet (±Elo) for å være målt. */
  maxSeMeasured: number;
  /** Minst antall bidragende partier for brohode. */
  bridgeMinGames: number;
  /** Høyeste usikkerhet for brohode. */
  bridgeMaxSe: number;
  /** Antall nivåbånd innen en kategori. */
  bandCount: number;
  /** Antall botter i en turnering. */
  tournamentSize: number;
  /** Antall ankerbotter i hver ekstern turnering. */
  anchorsPerExternal: number;
  /** Minste usikkerhet for anslåtte botter. */
  estimatedMinSe: number;
}

/**
 * Høyeste usikkerhet (±Elo) for brohode. Eneste kilde for verdien: standardinnstillingene,
 * testene og ratingløpet bruker denne. Endres her hvis kravet må løsnes (for eksempel til 60),
 * eller overstyres per løp med RunnerConfig.bridgeMaxSe.
 */
export const BRIDGE_MAX_SE = 50;

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  anchorRating: 100,
  minGamesMeasured: 20,
  maxSeMeasured: 40,
  bridgeMinGames: 40,
  bridgeMaxSe: BRIDGE_MAX_SE,
  bandCount: 3,
  tournamentSize: 8,
  anchorsPerExternal: 2,
  estimatedMinSe: 60,
};

export interface RatingEstimate {
  id: string;
  /** NaN hvis botten ikke er koblet til ankeret. */
  rating: number;
  se: number;
  /** Partier som bidrar til botens rating. */
  games: number;
  /** Alle partier botten har spilt. */
  playedTotal: number;
  connected: boolean;
  measured: boolean;
  estimated: boolean;
  bridgehead: boolean;
}

// ---------------------------------------------------------------------------
// Partilogg (komprimert: tellinger per par, farge og fast-flagg)
// ---------------------------------------------------------------------------

export interface LogEntry {
  white: string;
  black: string;
  fixedWhite: boolean;
  fixedBlack: boolean;
  whiteWins: number;
  draws: number;
  blackWins: number;
}

export interface RatingLog {
  entries: Map<string, LogEntry>;
  /** Totalt antall partier lagt inn i loggen. */
  games: number;
}

function logKey(white: string, black: string, fixedWhite: boolean, fixedBlack: boolean): string {
  return `${white}|${black}|${fixedWhite ? 1 : 0}${fixedBlack ? 1 : 0}`;
}

export function createLog(): RatingLog {
  return { entries: new Map<string, LogEntry>(), games: 0 };
}

/**
 * Legger inn ett parti. scoreWhite er 1 (hvit vant), 0.5 (remis) eller 0 (svart vant).
 * fixed er bot-id-ene som var faste punkter i denne turneringen.
 */
export function addGame(
  log: RatingLog,
  white: string,
  black: string,
  scoreWhite: 0 | 0.5 | 1,
  fixed: string[] = [],
): void {
  const fixedWhite = fixed.includes(white);
  const fixedBlack = fixed.includes(black);
  const key = logKey(white, black, fixedWhite, fixedBlack);
  let entry = log.entries.get(key);
  if (!entry) {
    entry = { white, black, fixedWhite, fixedBlack, whiteWins: 0, draws: 0, blackWins: 0 };
    log.entries.set(key, entry);
  }
  if (scoreWhite === 1) entry.whiteWins++;
  else if (scoreWhite === 0.5) entry.draws++;
  else if (scoreWhite === 0) entry.blackWins++;
  else throw new Error(`Ugyldig poengsum for hvit: ${String(scoreWhite)}`);
  log.games++;
}

export function logGameCount(log: RatingLog): number {
  return log.games;
}

export function serializeLog(log: RatingLog): string {
  return JSON.stringify({ v: 1, games: log.games, entries: Array.from(log.entries.values()) });
}

export function deserializeLog(json: string): RatingLog {
  const parsed = JSON.parse(json) as { v?: number; games?: number; entries?: LogEntry[] };
  if (parsed.v !== 1) throw new Error('Ukjent versjon av partilogg');
  const log = createLog();
  for (const e of parsed.entries ?? []) {
    log.entries.set(logKey(e.white, e.black, e.fixedWhite, e.fixedBlack), { ...e });
  }
  log.games = parsed.games ?? 0;
  return log;
}

// ---------------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------------

const ELO_D = Math.LN10 / 400;
const MAX_ROUNDS = 200;
const CONV_TOL = 0.01;
const DAMPING = 0.8;
const MAX_STEP = 150;
const RATING_MIN = -500;
const RATING_MAX = 3000;
const INTERP_MIN_BANDWIDTH = 3;
const INTERP_RANGE_DIVISOR = 5;
const INTERP_SE_SINGLE = 120;

function merge(partial: Partial<EngineOptions>): EngineOptions {
  return { ...DEFAULT_ENGINE_OPTIONS, ...partial };
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function cmpGen(a: RatingBotInfo, b: RatingBotInfo): number {
  return a.generation - b.generation || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Kobler to ting etter rating-estimat. Estimat uten se (NaN) tas som 400. */
export function isBridgehead(estimate: RatingEstimate, partial: Partial<EngineOptions> = {}): boolean {
  const o = merge(partial);
  // Anker har se = 0, og ingen annen bot får se = 0. Det brukes til å utelate ankere.
  return estimate.connected && estimate.se > 0 && estimate.games >= o.bridgeMinGames && estimate.se <= o.bridgeMaxSe;
}

function isMeasuredRule(games: number, se: number, connected: boolean, partial: Partial<EngineOptions>): boolean {
  const o = merge(partial);
  return connected && games >= o.minGamesMeasured && se <= o.maxSeMeasured;
}

// ---------------------------------------------------------------------------
// Maksimum sannsynlighet over hele loggen
// ---------------------------------------------------------------------------

/** Tarjan: returnerer sammenhengende komponenter, avhengigheter først. */
function dependencyOrder(nodes: string[], deps: Map<string, string[]>): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];

  const visit = (v: string): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of deps.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      out.push(comp.sort());
    }
  };

  for (const v of nodes) if (!index.has(v)) visit(v);
  return out;
}

/**
 * Regner ut rating for alle botter fra hele loggen samtidig.
 *
 * Modell: Elo med 400-skala, forventet score for hvit 1/(1+10^((rb-ra)/400)).
 * Uavgjort er 0,5 poeng. Ankere er faste. I en oppføring der en side er fast
 * (faste punkter), bidrar tellingen bare til den andre sidens parameter.
 * En bot som er fast på begge sider ignoreres. Svak regularisering: én tenkt
 * uavgjort mot en bot på anchorRating per bot.
 */
export function fitRatings(
  bots: RatingBotInfo[],
  log: RatingLog,
  partial: Partial<EngineOptions> = {},
): Map<string, RatingEstimate> {
  const o = merge(partial);
  const D = ELO_D;
  const info = new Map<string, RatingBotInfo>();
  for (const b of bots) info.set(b.id, b);

  // Partier mellom kjente botter. Ukjente id-er hoppes over.
  interface Ent {
    w: string;
    b: string;
    fw: boolean;
    fb: boolean;
    n: number;
    sw: number;
  }
  const ents: Ent[] = [];
  const played = new Map<string, number>();
  for (const b of bots) played.set(b.id, 0);
  for (const e of log.entries.values()) {
    if (!info.has(e.white) || !info.has(e.black)) continue;
    const n = e.whiteWins + e.draws + e.blackWins;
    if (n <= 0) continue;
    ents.push({ w: e.white, b: e.black, fw: e.fixedWhite, fb: e.fixedBlack, n, sw: e.whiteWins + 0.5 * e.draws });
    played.set(e.white, played.get(e.white)! + n);
    played.set(e.black, played.get(e.black)! + n);
  }

  // Sammenheng via union-find over alle partier, uavhengig av fast-flagg
  const parent = new Map<string, string>();
  for (const b of bots) parent.set(b.id, b.id);
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let y = x;
    while (y !== root) {
      const next = parent.get(y)!;
      parent.set(y, root);
      y = next;
    }
    return root;
  };
  for (const e of ents) {
    const ra = find(e.w);
    const rb = find(e.b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const anchorRoots = new Set<string>();
  for (const b of bots) if (b.isAnchor) anchorRoots.add(find(b.id));
  const connected = (id: string): boolean => anchorRoots.has(find(id));

  // Bidrag: en oppføring bidrar til den frie, ikke-ankerbotens parameter
  interface Contrib {
    opp: string;
    sc: number;
    n: number;
    oppConst: boolean;
  }
  const contrib = new Map<string, Contrib[]>();
  for (const b of bots) if (!b.isAnchor && connected(b.id)) contrib.set(b.id, []);
  for (const e of ents) {
    const wConst = info.get(e.w)!.isAnchor || e.fw;
    const bConst = info.get(e.b)!.isAnchor || e.fb;
    if (!wConst && contrib.has(e.w)) contrib.get(e.w)!.push({ opp: e.b, sc: e.sw, n: e.n, oppConst: bConst });
    if (!bConst && contrib.has(e.b)) contrib.get(e.b)!.push({ opp: e.w, sc: e.n - e.sw, n: e.n, oppConst: wConst });
  }

  const nodes = Array.from(contrib.keys()).sort();
  const deps = new Map<string, string[]>();
  for (const id of nodes) {
    deps.set(
      id,
      contrib.get(id)!.map((c) => c.opp).filter((opp) => !info.get(opp)!.isAnchor),
    );
  }

  // Løs bot for bot, én komponent om gangen (avhengigheter først).
  // Da blir ratingen til en bot uavhengig av botter den ikke er avhengig av.
  const r = new Map<string, number>();
  for (const b of bots) r.set(b.id, o.anchorRating);
  for (const comp of dependencyOrder(nodes, deps)) {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      let maxChange = 0;
      for (const id of comp) {
        const ri = r.get(id)!;
        let g = 0;
        let h = 0;
        for (const c of contrib.get(id)!) {
          const p = sigmoid(D * (ri - r.get(c.opp)!));
          g += (c.sc - c.n * p) * D;
          h += c.n * p * (1 - p) * D * D;
        }
        // Svak regularisering: én tenkt uavgjort mot anchorRating
        const pp = sigmoid(D * (ri - o.anchorRating));
        g += (0.5 - pp) * D;
        h += pp * (1 - pp) * D * D;

        const step = clamp((DAMPING * g) / h, -MAX_STEP, MAX_STEP);
        const next = clamp(ri + step, RATING_MIN, RATING_MAX);
        maxChange = Math.max(maxChange, Math.abs(next - ri));
        r.set(id, next);
      }
      if (maxChange < CONV_TOL) break;
    }
  }

  // Usikkerhet: Fisher-informasjon (inkl. regularisering) og tillegg for faste motstandere
  const se0 = new Map<string, number>();
  const games = new Map<string, number>();
  for (const b of bots) if (b.isAnchor) se0.set(b.id, 0);
  for (const id of nodes) {
    const ri = r.get(id)!;
    let fisher = 0;
    let gsum = 0;
    for (const c of contrib.get(id)!) {
      const p = sigmoid(D * (ri - r.get(c.opp)!));
      fisher += c.n * p * (1 - p) * D * D;
      gsum += c.n;
    }
    const pp = sigmoid(D * (ri - o.anchorRating));
    fisher += pp * (1 - pp) * D * D;
    se0.set(id, 1 / Math.sqrt(fisher));
    games.set(id, gsum);
  }
  const se = new Map<string, number>();
  for (const id of nodes) {
    const g = games.get(id)!;
    const perFixed = new Map<string, number>();
    for (const c of contrib.get(id)!) {
      if (c.oppConst) perFixed.set(c.opp, (perFixed.get(c.opp) ?? 0) + c.n);
    }
    const own = se0.get(id)!;
    let variance = own * own;
    if (g > 0) {
      for (const [opp, cnt] of perFixed) {
        const share = cnt / g;
        const oppSe = se0.get(opp) ?? 0;
        variance += share * share * oppSe * oppSe;
      }
    }
    se.set(id, Math.sqrt(variance));
  }

  const out = new Map<string, RatingEstimate>();
  for (const b of bots) {
    const pl = played.get(b.id) ?? 0;
    if (b.isAnchor) {
      out.set(b.id, {
        id: b.id,
        rating: o.anchorRating,
        se: 0,
        games: pl,
        playedTotal: pl,
        connected: true,
        measured: true,
        estimated: false,
        bridgehead: false,
      });
      continue;
    }
    if (!contrib.has(b.id)) {
      out.set(b.id, {
        id: b.id,
        rating: NaN,
        se: NaN,
        games: 0,
        playedTotal: pl,
        connected: false,
        measured: false,
        estimated: false,
        bridgehead: false,
      });
      continue;
    }
    const g = games.get(b.id)!;
    const s = se.get(b.id)!;
    const est: RatingEstimate = {
      id: b.id,
      rating: r.get(b.id)!,
      se: s,
      games: g,
      playedTotal: pl,
      connected: true,
      measured: isMeasuredRule(g, s, true, o),
      estimated: false,
      bridgehead: false,
    };
    est.bridgehead = isBridgehead(est, o);
    out.set(b.id, est);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Interpolering innen kategori
// ---------------------------------------------------------------------------

interface Point {
  x: number;
  y: number;
  w: number;
}

/** Lokal lineær kjerneregresjon (Gauss-kjerne). Returnerer verdi og kjernevekt. */
function localLinear(x: number, pts: Point[], h: number): { value: number; kernelSum: number } {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let t0 = 0;
  let t1 = 0;
  let kernelSum = 0;
  for (const p of pts) {
    const d = p.x - x;
    const kern = Math.exp(-0.5 * (d / h) * (d / h));
    kernelSum += kern;
    const k = kern * p.w;
    s0 += k;
    s1 += k * d;
    s2 += k * d * d;
    t0 += k * p.y;
    t1 += k * d * p.y;
  }
  if (s0 <= 0) return { value: NaN, kernelSum };
  const den = s0 * s2 - s1 * s1;
  const value = den > 1e-9 * s0 * s0 ? (s2 * t0 - s1 * t1) / den : t0 / s0;
  return { value, kernelSum };
}

/**
 * Anslår rating for ikke-målte botter i én kategori ut fra en glatt kurve
 * gjennom de målte botene mot generasjon. Ikke-målte botter som er koblet til
 * ankeret (eget fit) får invers-varians-snitt av fit og kurve. Ukoblede får ren kurve.
 * Returnerer bare de oppdaterte oppføringene (ikke-målte botter i kategorien).
 */
export function interpolateCategory(
  botsIKategori: RatingBotInfo[],
  estimates: Map<string, RatingEstimate>,
  partial: Partial<EngineOptions> = {},
): Map<string, RatingEstimate> {
  const o = merge(partial);
  const out = new Map<string, RatingEstimate>();
  const bots = botsIKategori.filter((b) => !b.isAnchor);
  const unmeasured = bots.filter((b) => !estimates.get(b.id)?.measured);
  if (unmeasured.length === 0) return out;

  const pts: Point[] = [];
  for (const b of bots) {
    const e = estimates.get(b.id);
    if (e && e.measured) pts.push({ x: b.generation, y: e.rating, w: 1 / (e.se * e.se) });
  }

  const make = (b: RatingBotInfo, rating: number, se: number, estimated: boolean): RatingEstimate => {
    const e = estimates.get(b.id);
    return {
      id: b.id,
      rating,
      se,
      games: e?.games ?? 0,
      playedTotal: e?.playedTotal ?? 0,
      connected: e?.connected ?? false,
      measured: false,
      estimated,
      bridgehead: e?.bridgehead ?? false,
    };
  };

  /**
   * Plasserer én ikke-målt bot. Med kurve og eget fit (koblet, endelig rating) blandes de
   * med invers varians. Uten eget fit brukes ren kurve. Uten kurve beholdes fit-verdiene.
   */
  const place = (b: RatingBotInfo, curve: { rating: number; se: number } | null): void => {
    const e = estimates.get(b.id);
    if (!curve) {
      out.set(b.id, make(b, e?.rating ?? NaN, e?.se ?? NaN, false));
      return;
    }
    const ownOk = e !== undefined && e.connected && Number.isFinite(e.rating) && Number.isFinite(e.se) && e.se > 0;
    if (e && ownOk) {
      const wf = 1 / (e.se * e.se);
      const wk = 1 / (curve.se * curve.se);
      const rating = (e.rating * wf + curve.rating * wk) / (wf + wk);
      out.set(b.id, make(b, rating, 1 / Math.sqrt(wf + wk), true));
      return;
    }
    out.set(b.id, make(b, curve.rating, curve.se, true));
  };

  if (pts.length === 0) {
    for (const b of unmeasured) place(b, null);
    return out;
  }
  if (pts.length === 1) {
    for (const b of unmeasured) place(b, { rating: pts[0].y, se: INTERP_SE_SINGLE });
    return out;
  }

  let minGen = Infinity;
  let maxGen = -Infinity;
  for (const b of bots) {
    minGen = Math.min(minGen, b.generation);
    maxGen = Math.max(maxGen, b.generation);
  }
  const h = Math.max((maxGen - minGen) / INTERP_RANGE_DIVISOR, INTERP_MIN_BANDWIDTH);

  // Restvarians rundt kurven i de målte botene
  let sumSq = 0;
  for (const p of pts) {
    const resid = p.y - localLinear(p.x, pts, h).value;
    sumSq += resid * resid;
  }
  const restVar = sumSq / Math.max(1, pts.length - 2);

  for (const b of unmeasured) {
    const { value, kernelSum } = localLinear(b.generation, pts, h);
    const curveVar = restVar / Math.max(1, kernelSum);
    const curveSe = Math.max(o.estimatedMinSe, Math.sqrt(restVar + curveVar));
    place(b, { rating: value, se: curveSe });
  }
  return out;
}

/**
 * Endelig rating per bot: fra fitRatings, og for ikke-målte botter erstattes
 * ratingen av et anslag fra interpolateCategory.
 */
export function computeEstimates(
  bots: RatingBotInfo[],
  log: RatingLog,
  partial: Partial<EngineOptions> = {},
): Map<string, RatingEstimate> {
  const o = merge(partial);
  const fit = fitRatings(bots, log, o);
  const byCategory = new Map<string, RatingBotInfo[]>();
  for (const b of bots) {
    if (b.isAnchor) continue;
    const list = byCategory.get(b.category) ?? [];
    list.push(b);
    byCategory.set(b.category, list);
  }
  const final = new Map<string, RatingEstimate>(fit);
  for (const group of byCategory.values()) {
    for (const [id, est] of interpolateCategory(group, fit, o)) final.set(id, est);
  }
  return final;
}

// ---------------------------------------------------------------------------
// Trekning av turneringer
// ---------------------------------------------------------------------------

export interface RatingState {
  bots: RatingBotInfo[];
  estimates: Map<string, RatingEstimate>;
  /** Partier per bot (playedTotal) som brukes i vekting. */
  gamesCount: Map<string, number>;
  cycleIndex: number;
  firstExternalDone: boolean;
  /** Ankerne i forrige ekstern turnering. Settes av planleggeren. */
  previousAnchors?: string[];
  /** Botene som har spilt ekstern turnering. Kandidater til gjengangere. Settes av planleggeren. */
  externalPlayed?: string[];
}

export interface ExternalPlan {
  kind: 'external';
  ids: string[];
  /** Nummer på ekstern runde på rad (1 = første). Settes av planleggeren. */
  repeat: number;
}

export interface InternalPlan {
  kind: 'internal';
  category: string;
  ids: string[];
  fixed: string[];
  /** True når det faste punktet er et midlertidig (svakt) brohode uten brohode i kategorien. */
  weak: boolean;
}

/** Minst så mange botter må en kategori ha før den må ha brohode. */
export const BRIDGE_CATEGORY_MIN = 4;
/** Høyst så mange ekstern-runder på rad før svake brohoder tas i bruk. */
export const MAX_EXTERNAL_REPEATS = 8;

export interface BridgeheadCategory {
  category: string;
  /** Kategorien har minst ett brohode. */
  ready: boolean;
}

/** Brohodestatus per kategori (kategorier med minst BRIDGE_CATEGORY_MIN botter). */
export function bridgeheadStatus(
  bots: RatingBotInfo[],
  estimates: Map<string, RatingEstimate>,
  partial: Partial<EngineOptions> = {},
): BridgeheadCategory[] {
  const o = merge(partial);
  return buildCategories(bots, o.bandCount)
    .filter((c) => c.members.length >= BRIDGE_CATEGORY_MIN)
    .map((c) => ({
      category: c.name,
      ready: c.members.some((b) => estimates.get(b.id)?.bridgehead === true),
    }));
}

export type TournamentPlan = ExternalPlan | InternalPlan;

interface CategoryInfo {
  name: string;
  members: RatingBotInfo[];
  bandOf: Map<string, number>;
}

/** Kategorier uten ankere. Nivåbånd etter generasjon (lavt, midt, høyt). */
function buildCategories(bots: RatingBotInfo[], bandCount: number): CategoryInfo[] {
  const byName = new Map<string, RatingBotInfo[]>();
  for (const b of bots) {
    if (b.isAnchor) continue;
    const list = byName.get(b.category) ?? [];
    list.push(b);
    byName.set(b.category, list);
  }
  const out: CategoryInfo[] = [];
  for (const [name, list] of byName) {
    list.sort(cmpGen);
    const bandOf = new Map<string, number>();
    list.forEach((b, rank) => {
      bandOf.set(b.id, Math.min(bandCount - 1, Math.floor((rank * bandCount) / list.length)));
    });
    out.push({ name, members: list, bandOf });
  }
  out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return out;
}

/** Vekt for trekning: usikre og lite spilte botter trekkes oftere. */
function drawWeight(id: string, state: RatingState): number {
  const e = state.estimates.get(id);
  const se = e && Number.isFinite(e.se) ? e.se : 400;
  const games = state.gamesCount.get(id) ?? 0;
  return 1 + 3 * (se / (se + 100)) + 2 / (1 + games);
}

/** Trekker én bot fra poolen med vekt. Fjerner den fra poolen. */
function takeWeighted(pool: string[], state: RatingState, rng: SeededRandom): string {
  const weights = pool.map((id) => drawWeight(id, state));
  const total = weights.reduce((a, b) => a + b, 0);
  let x = rng.nextFloat() * total;
  let k = 0;
  for (; k < pool.length - 1; k++) {
    x -= weights[k];
    if (x < 0) break;
  }
  const [id] = pool.splice(k, 1);
  return id;
}

/** Velger `count` botter fra poolen, spredt jevnt over nivåbåndene. */
function spreadPick(
  pool: string[],
  bandOf: Map<string, number>,
  bandCount: number,
  count: number,
  state: RatingState,
  rng: SeededRandom,
): string[] {
  const pools: string[][] = Array.from({ length: bandCount }, () => []);
  for (const id of pool) pools[bandOf.get(id) ?? 0].push(id);
  const chosen = new Array<number>(bandCount).fill(0);
  const out: string[] = [];
  while (out.length < count) {
    let best = -1;
    for (let b = 0; b < bandCount; b++) {
      if (pools[b].length > 0 && (best < 0 || chosen[b] < chosen[best])) best = b;
    }
    if (best < 0) break;
    out.push(takeWeighted(pools[best], state, rng));
    chosen[best]++;
  }
  return out;
}

/**
 * Ekstern turnering: anker først, så én representant per kategori, så de
 * største kategoriene får resten. Gjengangere er brohoder (omtrent halvparten).
 * Første ekstern turnering bruker bare lavt og midt nivåbånd.
 */
export function planExternal(
  state: RatingState,
  rng: SeededRandom,
  partial: Partial<EngineOptions> = {},
): ExternalPlan {
  const o = merge(partial);
  const ids: string[] = [];

  // Ankere: de med færrest partier. De samme som sist velges igjen hvis de fortsatt har færrest (eller like mange).
  const anchors = state.bots.filter((b) => b.isAnchor).map((b) => b.id).sort();
  const nAnchors = Math.min(o.anchorsPerExternal, anchors.length);
  const anchorGames = (id: string): number => state.gamesCount.get(id) ?? state.estimates.get(id)?.playedTotal ?? 0;
  const byFewest = [...anchors].sort((a, b) => anchorGames(a) - anchorGames(b) || (a < b ? -1 : a > b ? 1 : 0));
  const cutoff = nAnchors > 0 ? anchorGames(byFewest[nAnchors - 1]) : 0;
  const prevAnchors = state.previousAnchors ?? [];
  const keepPrev =
    nAnchors > 0 &&
    prevAnchors.length === nAnchors &&
    prevAnchors.every((id) => anchors.includes(id) && anchorGames(id) <= cutoff);
  ids.push(...(keepPrev ? prevAnchors : byFewest.slice(0, nAnchors)));

  const restrict = !state.firstExternalDone;
  const maxAllowedBand = Math.max(1, o.bandCount - 1);
  const allowed = (cat: CategoryInfo, id: string): boolean =>
    !restrict || (cat.bandOf.get(id) ?? 0) < maxAllowedBand;
  const eligibleOf = (cat: CategoryInfo): string[] =>
    cat.members.filter((b) => allowed(cat, b.id)).map((b) => b.id);

  const cats = buildCategories(state.bots, o.bandCount).filter((c) => eligibleOf(c).length > 0);
  cats.sort((a, b) => b.members.length - a.members.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const slots = o.tournamentSize - ids.length;
  const counts = new Map<string, number>();
  let total = 0;
  for (const c of cats) {
    if (total >= slots) break;
    counts.set(c.name, 1);
    total++;
  }
  let progressed = true;
  while (total < slots && progressed) {
    progressed = false;
    for (const c of cats) {
      if (total >= slots) break;
      const k = counts.get(c.name) ?? 0;
      if (k > 0 && k < eligibleOf(c).length) {
        counts.set(c.name, k + 1);
        total++;
        progressed = true;
      }
    }
  }

  const isBro = (id: string): boolean => state.estimates.get(id)?.bridgehead === true;
  const played = new Set(state.externalPlayed ?? []);
  const ratedGames = (id: string): number => state.estimates.get(id)?.games ?? 0;
  for (const c of cats) {
    const k = counts.get(c.name) ?? 0;
    if (k === 0) continue;
    const eligible = eligibleOf(c);
    const bro = eligible.filter(isBro);
    const nonBro = eligible.filter((id) => !isBro(id));
    const picks: string[] = [];
    if (bro.length === 0) {
      // Ingen brohode ennå: kandidater (har spilt ekstern før, flest partier) først, så nye botter
      const cand = nonBro
        .filter((id) => played.has(id))
        .sort((x, y) => ratedGames(y) - ratedGames(x) || (x < y ? -1 : x > y ? 1 : 0));
      picks.push(...cand.slice(0, k));
      const fresh = nonBro.filter((id) => !picks.includes(id));
      picks.push(...spreadPick(fresh, c.bandOf, o.bandCount, k - picks.length, state, rng));
    } else {
      // Har brohode: omtrent halvparten gjengangere fra brohodene, resten nye
      const returning = Math.min(Math.ceil(k / 2), bro.length);
      for (let i = 0; i < returning; i++) picks.push(takeWeighted(bro, state, rng));
      picks.push(...spreadPick(nonBro, c.bandOf, o.bandCount, k - returning, state, rng));
      while (picks.length < k && bro.length > 0) picks.push(takeWeighted(bro, state, rng));
    }
    ids.push(...picks);
  }

  return { kind: 'external', ids, repeat: 1 };
}

/**
 * Intern turnering i én kategori: to brohoder (faste punkter) med lavest
 * usikkerhet, resten stratifisert over nivåbåndene. Null uten brohode.
 */
export function planInternal(
  category: string,
  state: RatingState,
  rng: SeededRandom,
  partial: Partial<EngineOptions> = {},
  opts: { allowWeak?: boolean; seen?: Set<string> } = {},
): InternalPlan | null {
  const o = merge(partial);
  const cat = buildCategories(
    state.bots.filter((b) => b.category === category),
    o.bandCount,
  )[0];
  if (!cat || cat.members.length < 4) return null;

  const bySe = (a: RatingBotInfo, b: RatingBotInfo): number => {
    const sa = state.estimates.get(a.id)!.se;
    const sb = state.estimates.get(b.id)!.se;
    return sa - sb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  };
  let brohoder = cat.members.filter((b) => state.estimates.get(b.id)?.bridgehead === true).sort(bySe);
  let weak = false;
  if (brohoder.length === 0) {
    // Svakt brohode (bare når løpet har gitt opp å vente): den tilkoblede botten med lavest usikkerhet
    if (!opts.allowWeak) return null;
    const candidates = cat.members
      .filter((b) => {
        const e = state.estimates.get(b.id);
        return e !== undefined && e.connected && e.games > 0 && Number.isFinite(e.se) && e.se > 0;
      })
      .sort(bySe);
    if (candidates.length === 0) return null;
    brohoder = [candidates[0]];
    weak = true;
  }

  const fixed = brohoder.slice(0, 2).map((b) => b.id);
  const total = Math.min(o.tournamentSize, cat.members.length);
  const need = total - fixed.length;
  // Usette botter (ikke brohode, ikke spilt intern i denne syklusen) prioriteres. Resten fyller opp.
  const seen = opts.seen ?? new Set<string>();
  const unseen = cat.members
    .filter((b) => !fixed.includes(b.id) && state.estimates.get(b.id)?.bridgehead !== true && !seen.has(b.id))
    .map((b) => b.id);
  const rest = cat.members.filter((b) => !fixed.includes(b.id) && !unseen.includes(b.id)).map((b) => b.id);
  const picks = spreadPick(unseen, cat.bandOf, o.bandCount, Math.min(need, unseen.length), state, rng);
  picks.push(...spreadPick(rest, cat.bandOf, o.bandCount, need - picks.length, state, rng));
  return { kind: 'internal', category, ids: [...fixed, ...picks], fixed, weak };
}

export interface RatingScheduler {
  /** Neste turnering. Starter en ny syklus med ekstern runde når forrige er fullført. */
  next(state: RatingState, rng: SeededRandom, partial?: Partial<EngineOptions>): TournamentPlan;
  /**
   * Registrerer en turnering som er ferdig (eller avbrutt). playedIds er botene som skal
   * regnes som spilt intern i syklusen (ved avbrudd: bare de som faktisk spilte). Returnerer
   * true når syklusen nettopp ble fullført.
   */
  recordPlayed(
    state: RatingState,
    plan: TournamentPlan,
    playedIds: string[],
    partial?: Partial<EngineOptions>,
  ): boolean;
  getState(): SchedulerPosition;
  setState(position: SchedulerPosition): void;
}

export interface SchedulerPosition {
  started: boolean;
  /** Kategoriene i syklusen, i rekkefølge. */
  queue: string[];
  /** Peker til kategorien som spilles nå i queue. */
  idx: number;
  /** Ekstern-runder på rad. Nullstilles av en intern turnering og ved ny syklus. */
  externalRun: number;
  /** Brohode mangler fortsatt etter MAX_EXTERNAL_REPEATS: svake brohoder brukes i denne syklusen. */
  relaxed: boolean;
  /** Ankerne i forrige ekstern turnering. */
  lastAnchors: string[];
  /** Botene som har spilt ekstern turnering (kandidater til gjengangere). */
  externalPlayed: string[];
  /** Botene i utvalget som har spilt minst én intern turnering i denne syklusen. */
  internalSeen: string[];
  /** Antall interne turneringer per kategori i denne syklusen. */
  internalRuns: Record<string, number>;
  /** Syklusen er fullført (intern fase ferdig i alle kategorier). Neste kall starter ny syklus. */
  cycleComplete: boolean;
}

function freshPosition(): SchedulerPosition {
  return {
    started: false,
    queue: [],
    idx: 0,
    externalRun: 0,
    relaxed: false,
    lastAnchors: [],
    externalPlayed: [],
    internalSeen: [],
    internalRuns: {},
    cycleComplete: false,
  };
}

/** Finnes en tilkoblet bot i kategorien som kan være svakt brohode? (samme regel som planInternal) */
function hasWeakCandidate(cat: CategoryInfo, state: RatingState): boolean {
  return cat.members.some((b) => {
    const e = state.estimates.get(b.id);
    return e !== undefined && e.connected && e.games > 0 && Number.isFinite(e.se) && e.se > 0;
  });
}

/**
 * Er intern fase ferdig for kategorien i denne syklusen? Ferdig når alle botene i utvalget
 * (uten brohoder) har spilt minst én intern turnering, og kategorien har spilt minst én.
 * Kategorier med færre enn BRIDGE_CATEGORY_MIN botter hoppes over. Uten brohode (og uten
 * svakt brohode etter relaksering) kan kategorien ikke spilles, og er derfor ferdig.
 */
function categoryDone(cat: CategoryInfo, state: RatingState, pos: SchedulerPosition): boolean {
  if (cat.members.length < BRIDGE_CATEGORY_MIN) return true;
  const isBro = (id: string): boolean => state.estimates.get(id)?.bridgehead === true;
  const hasBridge = cat.members.some((b) => isBro(b.id));
  if (!hasBridge) {
    if (!pos.relaxed) return false;
    if (!hasWeakCandidate(cat, state)) return true;
  }
  const seen = new Set(pos.internalSeen);
  const unseen = cat.members.filter((b) => !isBro(b.id) && !seen.has(b.id));
  return unseen.length === 0 && (pos.internalRuns[cat.name] ?? 0) >= 1;
}

/** Hopper over ferdige kategorier i syklusen (peker i queue). */
function skipDone(cats: Map<string, CategoryInfo>, state: RatingState, pos: SchedulerPosition): void {
  while (pos.idx < pos.queue.length) {
    const cat = cats.get(pos.queue[pos.idx]);
    if (cat && !categoryDone(cat, state, pos)) break;
    pos.idx++;
  }
}

/**
 * Syklus: ekstern runde(r) til brohodene er klare, deretter interne turneringer i hver kategori
 * til alle botter i utvalget (uten brohoder) har spilt minst én. Syklusen er fullført når intern
 * fase er ferdig for alle kategorier. Kategorier uten brohode etter MAX_EXTERNAL_REPEATS
 * ekstern-runder på rad brukes med svakt brohode i den gjeldende syklusen.
 */
export function createScheduler(): RatingScheduler {
  let pos: SchedulerPosition = freshPosition();

  const external = (state: RatingState, rng: SeededRandom, o: EngineOptions): TournamentPlan => {
    state.previousAnchors = [...pos.lastAnchors];
    state.externalPlayed = [...pos.externalPlayed];
    const plan = planExternal(state, rng, o);
    state.firstExternalDone = true;
    pos.externalRun++;
    const anchorIds = new Set(state.bots.filter((b) => b.isAnchor).map((b) => b.id));
    pos.lastAnchors = plan.ids.filter((id) => anchorIds.has(id));
    pos.externalPlayed = Array.from(new Set([...pos.externalPlayed, ...plan.ids]));
    return { ...plan, repeat: pos.externalRun };
  };

  /** Ny syklus: nullstiller syklusen og planlegger første ekstern runde. */
  const startCycle = (state: RatingState, rng: SeededRandom, o: EngineOptions): TournamentPlan => {
    pos = {
      ...pos,
      started: true,
      cycleComplete: false,
      internalSeen: [],
      internalRuns: {},
      relaxed: false,
      externalRun: 0,
      idx: 0,
      queue: buildCategories(state.bots, o.bandCount).map((c) => c.name),
    };
    return external(state, rng, o);
  };

  return {
    next(state, rng, partial = {}) {
      const o = merge(partial);
      if (!pos.started || pos.cycleComplete) return startCycle(state, rng, o);
      const cats = new Map(buildCategories(state.bots, o.bandCount).map((c) => [c.name, c]));
      for (;;) {
        skipDone(cats, state, pos);
        // Kan ikke skje: recordPlayed fullfører syklusen når alle kategoriene er ferdige
        if (pos.idx >= pos.queue.length) return startCycle(state, rng, o);
        const missing = bridgeheadStatus(state.bots, state.estimates, o).some((c) => !c.ready);
        if (missing && !pos.relaxed) {
          if (pos.externalRun < MAX_EXTERNAL_REPEATS) return external(state, rng, o);
          pos.relaxed = true;
        }
        if (!missing) pos.relaxed = false;
        const plan = planInternal(pos.queue[pos.idx], state, rng, o, {
          allowWeak: pos.relaxed,
          seen: new Set(pos.internalSeen),
        });
        if (plan) {
          pos.externalRun = 0;
          return plan;
        }
        pos.idx++;
      }
    },
    recordPlayed(state, plan, playedIds, partial = {}) {
      const o = merge(partial);
      if (!pos.started || pos.cycleComplete) return false;
      if (plan.kind === 'internal') {
        const seen = new Set(pos.internalSeen);
        for (const id of playedIds) seen.add(id);
        pos.internalSeen = [...seen];
        pos.internalRuns = { ...pos.internalRuns, [plan.category]: (pos.internalRuns[plan.category] ?? 0) + 1 };
      }
      const cats = new Map(buildCategories(state.bots, o.bandCount).map((c) => [c.name, c]));
      skipDone(cats, state, pos);
      if (pos.idx >= pos.queue.length) {
        pos.cycleComplete = true;
        pos.internalSeen = [];
        pos.internalRuns = {};
        return true;
      }
      return false;
    },
    getState() {
      return {
        ...pos,
        queue: [...pos.queue],
        lastAnchors: [...pos.lastAnchors],
        externalPlayed: [...pos.externalPlayed],
        internalSeen: [...pos.internalSeen],
        internalRuns: { ...pos.internalRuns },
      };
    },
    setState(position) {
      pos = {
        ...freshPosition(),
        ...position,
        queue: [...(position.queue ?? [])],
        lastAnchors: [...(position.lastAnchors ?? [])],
        externalPlayed: [...(position.externalPlayed ?? [])],
        internalSeen: [...(position.internalSeen ?? [])],
        internalRuns: { ...(position.internalRuns ?? {}) },
        cycleComplete: position.cycleComplete === true,
      };
    },
  };
}

export interface Pairing {
  white: string;
  black: string;
}

/** Alle ordnede par, stokket deterministisk. */
export function roundRobinPairings(ids: string[], rng: SeededRandom): Pairing[] {
  const out: Pairing[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = 0; j < ids.length; j++) {
      if (i !== j) out.push({ white: ids[i], black: ids[j] });
    }
  }
  return rng.shuffle(out);
}

export interface GameResult {
  white: string;
  black: string;
  scoreWhite: 0 | 0.5 | 1;
}

/** Legger en turneringsplan sine partier inn i loggen. */
export function recordTournament(log: RatingLog, plan: TournamentPlan, results: GameResult[]): void {
  const fixed = plan.kind === 'internal' ? plan.fixed : [];
  for (const r of results) addGame(log, r.white, r.black, r.scoreWhite, fixed);
}

// ---------------------------------------------------------------------------
// Stopp, kontroll og simulering
// ---------------------------------------------------------------------------

export interface ConvergenceReport {
  maxSeMeasured: number;
  measuredCount: number;
  totalCount: number;
  rankChange: number;
  ranking: string[];
  suggestStop: boolean;
}

export function convergence(
  estimates: Map<string, RatingEstimate>,
  previousRanking: string[] | null,
  bots: RatingBotInfo[],
  partial: Partial<EngineOptions> = {},
): ConvergenceReport {
  void partial;
  const nonAnchor = bots.filter((b) => !b.isAnchor);
  const totalCount = nonAnchor.length;
  let measuredCount = 0;
  let maxSeMeasured = 0;
  const ranked: { id: string; rating: number; measured: boolean }[] = [];
  for (const b of nonAnchor) {
    const e = estimates.get(b.id);
    if (!e) continue;
    if (e.measured) {
      measuredCount++;
      maxSeMeasured = Math.max(maxSeMeasured, e.se);
    }
    if (Number.isFinite(e.rating)) ranked.push({ id: b.id, rating: e.rating, measured: e.measured });
  }
  ranked.sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ranking = ranked.map((x) => x.id);

  let rankChange = 0;
  if (previousRanking) {
    const prev = new Map<string, number>();
    previousRanking.forEach((id, i) => prev.set(id, i));
    const now = new Map<string, number>();
    ranking.forEach((id, i) => now.set(id, i));
    let sum = 0;
    let cnt = 0;
    for (const x of ranked) {
      if (x.measured && prev.has(x.id)) {
        sum += Math.abs(now.get(x.id)! - prev.get(x.id)!);
        cnt++;
      }
    }
    rankChange = cnt > 0 ? sum / cnt : 0;
  }

  const suggestStop = maxSeMeasured < 25 && rankChange < 1.5 && measuredCount >= 0.7 * totalCount;
  return { maxSeMeasured, measuredCount, totalCount, rankChange, ranking, suggestStop };
}

/**
 * Kontroll av ankerne: partier mellom ankere. Ok hvis det er færre enn 20
 * partier, eller hvert anker med minst 10 partier har poengandel mellom 0,3 og 0,7.
 */
export function anchorConsistency(
  log: RatingLog,
  anchorIds: string[],
): { games: number; shareFirstHalf: number; ok: boolean } {
  const set = new Set(anchorIds);
  const perGames = new Map<string, number>();
  const perScore = new Map<string, number>();
  const add = (id: string, n: number, s: number): void => {
    perGames.set(id, (perGames.get(id) ?? 0) + n);
    perScore.set(id, (perScore.get(id) ?? 0) + s);
  };
  let games = 0;
  for (const e of log.entries.values()) {
    if (!set.has(e.white) || !set.has(e.black)) continue;
    const n = e.whiteWins + e.draws + e.blackWins;
    const sw = e.whiteWins + 0.5 * e.draws;
    games += n;
    add(e.white, n, sw);
    add(e.black, n, n - sw);
  }
  let totalGames = 0;
  let totalScore = 0;
  for (const id of set) {
    totalGames += perGames.get(id) ?? 0;
    totalScore += perScore.get(id) ?? 0;
  }
  const shareFirstHalf = totalGames > 0 ? totalScore / totalGames : NaN;

  let ok = true;
  if (games >= 20) {
    for (const id of set) {
      const g = perGames.get(id) ?? 0;
      if (g < 10) continue;
      const share = perScore.get(id)! / g;
      if (share < 0.3 || share > 0.7) ok = false;
    }
  }
  return { games, shareFirstHalf, ok };
}

/** Simulerer ett parti med uavgjort-modell. trueA er hvit, trueB er svart. */
export function simulateGame(trueA: number, trueB: number, rng: SeededRandom): 0 | 0.5 | 1 {
  const p = 1 / (1 + Math.pow(10, (trueB - trueA) / 400));
  const q = 0.45 * 4 * p * (1 - p);
  const u = rng.nextFloat();
  if (u < p - q / 2) return 1;
  if (u < p - q / 2 + q) return 0.5;
  return 0;
}
