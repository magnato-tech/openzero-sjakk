/**
 * MONRAD-turnering (sveitsisk system) for 5×5-botter.
 *
 * Ren motor: ingen DOM, ingen IndexedDB, bare standardbiblioteket. Kan brukes i node og i appen.
 *
 * Bruk:
 *   const state = createMonrad(players, { rounds, gamesPerPairing });
 *   const par1 = pairRound1(state);            // runde 1: øvre halvdel mot nedre halvdel
 *   applyRoundResults(state, resultater);      // registrer oppgjørene for runden
 *   const par2 = pairNextRound(state);         // Monrad-parring for neste runde
 *   ...
 *   standings(state); isComplete(state);
 *   eloFromGames(partiposter, { anchorId, anchorRating });
 *
 * Konvensjoner:
 *   - state muteres av pairRound1/pairNextRound/applyRoundResults (de legger til/fyller inn en runde).
 *   - scoreMap/opponents/byes/gamesPlayed er vanlige objekter (JSON-vennlige).
 *   - Frirunde (bye) gir full poengsum for runden (gamesPerPairing poeng), men ingen partier og ingen motstander.
 */

export interface MonradPlayer {
  id: string;
  name: string;
  seedRating: number;
  seedTiebreak?: number;
}

/** b === null betyr frirunde (bye). */
export interface MonradPairing {
  a: string;
  b: string | null;
}

/** Oppgjøret mellom a og b i én runde. scoreA = sum av poeng for a over `games` partier (seier 1, remis 0.5). */
export interface MonradGameResult {
  a: string;
  b: string;
  scoreA: number;
  games: number;
}

export interface MonradRound {
  /** 1-basert rundenummer. */
  number: number;
  pairings: MonradPairing[];
  /** null så lenge runden ikke er registrert. Frirunder har ingen oppføring her. */
  results: MonradGameResult[] | null;
}

export interface MonradOptions {
  rounds: number;
  gamesPerPairing: number;
}

export interface MonradState {
  /** Spillerne i seed-rekkefølge (indeks 0 = best seed). */
  players: MonradPlayer[];
  /** id -> seedindeks (0-basert). */
  seedIndex: Record<string, number>;
  rounds: MonradRound[];
  totalRounds: number;
  gamesPerPairing: number;
  /** Total poengsum pr spiller (inkl. frirunder). */
  scoreMap: Record<string, number>;
  /** Motstandere spilt (frirunder er ikke med). Hver motstander står én gang pr spiller. */
  opponents: Record<string, string[]>;
  /** Antall partier pr spiller. */
  gamesPlayed: Record<string, number>;
  /** Antall frirunder pr spiller (bye-historikk). */
  byes: Record<string, number>;
  /** Rundene der hver spiller fikk frirunde, i rekkefølge. */
  byeHistory: Record<string, number[]>;
}

export interface MonradStanding {
  rank: number;
  id: string;
  name: string;
  score: number;
  gamesPlayed: number;
  buchholz: number;
  byes: number;
  seed: number;
}

/** Maks antall søkenoder i tilbakesporingen pr parring. Overskrides det, kastes en feil (ingen stille fallback). */
const MAX_SEARCH_NODES = 5_000_000;

// ---------------------------------------------------------------------------
// Oppsett og rangering
// ---------------------------------------------------------------------------

export function createMonrad(players: MonradPlayer[], options: MonradOptions): MonradState {
  if (players.length < 2) throw new Error('Monrad krever minst 2 spillere');
  if (!Number.isInteger(options.rounds) || options.rounds < 1) throw new Error('rounds må være et positivt heltall');
  if (!Number.isInteger(options.gamesPerPairing) || options.gamesPerPairing < 1) {
    throw new Error('gamesPerPairing må være et positivt heltall');
  }
  const ids = new Set<string>();
  for (const p of players) {
    if (ids.has(p.id)) throw new Error(`Duplisert spiller-id: ${p.id}`);
    ids.add(p.id);
  }
  const ranked = players.slice().sort((x, y) => {
    if (y.seedRating !== x.seedRating) return y.seedRating - x.seedRating;
    const ty = y.seedTiebreak ?? 0;
    const tx = x.seedTiebreak ?? 0;
    if (ty !== tx) return ty - tx;
    return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
  });
  const seedIndex: Record<string, number> = {};
  const scoreMap: Record<string, number> = {};
  const opponents: Record<string, string[]> = {};
  const gamesPlayed: Record<string, number> = {};
  const byes: Record<string, number> = {};
  const byeHistory: Record<string, number[]> = {};
  ranked.forEach((p, i) => {
    seedIndex[p.id] = i;
    scoreMap[p.id] = 0;
    opponents[p.id] = [];
    gamesPlayed[p.id] = 0;
    byes[p.id] = 0;
    byeHistory[p.id] = [];
  });
  return {
    players: ranked,
    seedIndex,
    rounds: [],
    totalRounds: options.rounds,
    gamesPerPairing: options.gamesPerPairing,
    scoreMap,
    opponents,
    gamesPlayed,
    byes,
    byeHistory,
  };
}

function openRound(state: MonradState): MonradRound | null {
  const last = state.rounds[state.rounds.length - 1];
  return last && last.results === null ? last : null;
}

function playedBefore(state: MonradState, a: string, b: string): boolean {
  return state.opponents[a].includes(b);
}

/** Rangering: poengsum synkende, Buchholz synkende, deretter seed. */
function rankedIds(state: MonradState): string[] {
  const buch = buchholzMap(state);
  return state.players
    .map((p) => p.id)
    .sort((x, y) => {
      const ds = state.scoreMap[y] - state.scoreMap[x];
      if (ds !== 0) return ds;
      const db = buch[y] - buch[x];
      if (db !== 0) return db;
      return state.seedIndex[x] - state.seedIndex[y];
    });
}

function buchholzMap(state: MonradState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of state.players) {
    let sum = 0;
    for (const opp of state.opponents[p.id]) sum += state.scoreMap[opp];
    out[p.id] = sum;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Parring
// ---------------------------------------------------------------------------

/** Runde 1: øvre halvdel mot nedre halvdel. Ved odde n får laveste rangerte frirunde først. */
export function pairRound1(state: MonradState): MonradPairing[] {
  if (state.rounds.length > 0) throw new Error('Runde 1 er allerede parret');
  const n = state.players.length;
  let list = state.players.map((p) => p.id);
  const pairings: MonradPairing[] = [];
  if (n % 2 === 1) {
    const bye = list[list.length - 1];
    list = list.slice(0, -1);
    pairings.push({ a: bye, b: null });
  }
  const m = list.length / 2;
  for (let i = 0; i < m; i++) pairings.push({ a: list[i], b: list[i + m] });
  state.rounds.push({ number: 1, pairings, results: null });
  return pairings;
}

/** Tilbakesporing: parrer ids i rekkefølge (høyest først), uten omkamper. null hvis ingen gyldig parring finnes. */
function pairWithoutRematches(
  ids: string[],
  played: (a: string, b: string) => boolean,
  budget: { nodes: number },
): Array<[string, string]> | null {
  if (ids.length === 0) return [];
  if (++budget.nodes > MAX_SEARCH_NODES) {
    throw new Error('Monrad-parring: søkebudsjett brukt opp (for mange omkamp-konflikter)');
  }
  const a = ids[0];
  for (let j = 1; j < ids.length; j++) {
    const b = ids[j];
    if (played(a, b)) continue;
    const rest = ids.slice(1, j).concat(ids.slice(j + 1));
    const sub = pairWithoutRematches(rest, played, budget);
    if (sub) {
      sub.unshift([a, b]);
      return sub;
    }
  }
  return null;
}

/**
 * Monrad-parring for neste runde.
 * Rangering: poeng, Buchholz, seed. Høyest rangerte uparede spiller parres med den nærmest rangerte neste
 * som den ikke har spilt mot. Tilbakesporing gir en gyldig parring uten omkamper når en finnes.
 * Ved odde antall får den lavest rangerte som har færrest frirunder frirunde (først uten tidligere frirunde).
 */
export function pairNextRound(state: MonradState): MonradPairing[] {
  if (state.rounds.length === 0) throw new Error('Bruk pairRound1 for runde 1');
  if (openRound(state)) throw new Error('Forrige runde er ikke registrert (applyRoundResults mangler)');
  if (state.rounds.length >= state.totalRounds) throw new Error('Alle runder er spilt');

  const ranked = rankedIds(state);
  const played = (a: string, b: string) => playedBefore(state, a, b);
  const budget = { nodes: 0 };
  let pairings: MonradPairing[] | null = null;

  if (ranked.length % 2 === 0) {
    const sub = pairWithoutRematches(ranked, played, budget);
    if (!sub) throw new Error('Ingen parring uten omkamper finnes for denne runden');
    pairings = sub.map(([a, b]) => ({ a, b }));
  } else {
    // Kandidater til frirunde: færrest frirunder først, deretter lavest rangerte.
    const rankIndex: Record<string, number> = {};
    ranked.forEach((id, i) => (rankIndex[id] = i));
    const candidates = ranked.slice().sort((x, y) => {
      const db = state.byes[x] - state.byes[y];
      if (db !== 0) return db;
      return rankIndex[y] - rankIndex[x];
    });
    for (const bye of candidates) {
      const rest = ranked.filter((id) => id !== bye);
      const sub = pairWithoutRematches(rest, played, budget);
      if (sub) {
        pairings = [{ a: bye, b: null }, ...sub.map(([a, b]) => ({ a, b }))];
        break;
      }
    }
    if (!pairings) throw new Error('Ingen parring uten omkamper finnes for denne runden');
  }

  state.rounds.push({ number: state.rounds.length + 1, pairings, results: null });
  return pairings;
}

// ---------------------------------------------------------------------------
// Resultater
// ---------------------------------------------------------------------------

/**
 * Registrerer resultatene for den åpne runden. Må gi ett oppgjør per ikke-frirunde parring
 * (a/b kan stå i motsatt rekkefølge; scoreA snus da automatisk). Frirunder gir full poengsum automatisk.
 */
export function applyRoundResults(state: MonradState, results: MonradGameResult[]): MonradState {
  const round = openRound(state);
  if (!round) throw new Error('Ingen åpen runde å registrere');
  const gp = state.gamesPerPairing;
  const expected = new Map<string, MonradPairing>();
  for (const p of round.pairings) {
    if (p.b === null) continue;
    expected.set(pairKey(p.a, p.b), p);
  }
  const normalized: MonradGameResult[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    const key = pairKey(r.a, r.b);
    const pairing = expected.get(key);
    if (!pairing) throw new Error(`Resultat for ukjent parring: ${r.a} mot ${r.b}`);
    if (seen.has(key)) throw new Error(`Duplisert resultat for ${r.a} mot ${r.b}`);
    seen.add(key);
    if (r.games !== gp) throw new Error(`Antall partier (${r.games}) skal være ${gp}`);
    if (!(r.scoreA >= 0 && r.scoreA <= r.games)) throw new Error(`Ugyldig scoreA ${r.scoreA}`);
    const sameOrder = pairing.a === r.a;
    normalized.push(
      sameOrder
        ? { a: pairing.a, b: pairing.b as string, scoreA: r.scoreA, games: r.games }
        : { a: pairing.a, b: pairing.b as string, scoreA: r.games - r.scoreA, games: r.games },
    );
  }
  if (seen.size !== expected.size) {
    const missing = [...expected.keys()].filter((k) => !seen.has(k));
    throw new Error(`Mangler resultat for ${missing.length} parring(er), f.eks. ${missing[0]}`);
  }
  // Frirunder
  for (const p of round.pairings) {
    if (p.b !== null) continue;
    state.scoreMap[p.a] += gp;
    state.byes[p.a] += 1;
    state.byeHistory[p.a].push(round.number);
  }
  // Partier
  for (const r of normalized) {
    state.scoreMap[r.a] += r.scoreA;
    state.scoreMap[r.b!] += r.games - r.scoreA;
    state.gamesPlayed[r.a] += r.games;
    state.gamesPlayed[r.b!] += r.games;
    state.opponents[r.a].push(r.b!);
    state.opponents[r.b!].push(r.a);
  }
  round.results = normalized;
  return state;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

// ---------------------------------------------------------------------------
// Stilling
// ---------------------------------------------------------------------------

export function standings(state: MonradState): MonradStanding[] {
  const buch = buchholzMap(state);
  const byId: Record<string, MonradPlayer> = {};
  for (const p of state.players) byId[p.id] = p;
  return rankedIds(state).map((id, i) => ({
    rank: i + 1,
    id,
    name: byId[id].name,
    score: state.scoreMap[id],
    gamesPlayed: state.gamesPlayed[id],
    buchholz: buch[id],
    byes: state.byes[id],
    seed: state.seedIndex[id] + 1,
  }));
}

export function isComplete(state: MonradState): boolean {
  if (state.rounds.length !== state.totalRounds) return false;
  const last = state.rounds[state.rounds.length - 1];
  return last.results !== null;
}

// ---------------------------------------------------------------------------
// Elo fra partier (maksimal sannsynlighet)
// ---------------------------------------------------------------------------

export interface EloGameRecord {
  a: string;
  b: string;
  /** Poeng for a pr parti, 0..1 (seier 1, remis 0.5, tap 0). Gjelder for hvert av `games` partier. */
  scoreA: number;
  /** Antall partier som ligger bak dette oppgjøret (standard 1). */
  games?: number;
}

export interface EloOptions {
  anchorId?: string;
  /** Rating til ankeret, og til referansen i pseudo-prioren. Standard 100 (tilfeldig spill). */
  anchorRating?: number;
  /** Elo-skala. Standard 400. */
  scale?: number;
  /** Ekstra spillere som skal med (f.eks. de som bare har fått frirunde). */
  playerIds?: string[];
}

export interface EloRow {
  id: string;
  rating: number;
  /** Standardfeil fra informasjonsmatrisen (0 for ankeret). */
  se: number;
  /** Ytelsesrating fra score: snitt motstanderrating + 400·log10(s/(1−s)), s klemt til [0.02, 0.98]. NaN uten partier. */
  performanceRating: number;
  games: number;
  scoreFraction: number;
}

export interface EloResult {
  rows: EloRow[];
  byId: Record<string, EloRow>;
  iterations: number;
  converged: boolean;
}

/** Pseudo-prior: 0,25 pseudo-parti med remis (0,5) mot en fast referanse på anchorRating, for hver spiller. */
const PRIOR_GAMES = 0.25;
const ELO_MAX_ITER = 100;

/**
 * Elo-ratinger ved maksimal sannsynlighet over alle partier.
 * Forventet score E_a = 1/(1+10^((R_b−R_a)/scale)). Log-likelihood summeres over alle oppgjør og løses med Newton
 * (Bradley–Terry-form). Pseudo-prioren gjør at 0 % og 100 % gir endelige ratinger. Ankeret (valgfritt) fikses på anchorRating.
 */
export function eloFromGames(records: EloGameRecord[], options: EloOptions = {}): EloResult {
  const anchorRating = options.anchorRating ?? 100;
  const scale = options.scale ?? 400;
  const k = Math.LN10 / scale;

  const idSet = new Set<string>(options.playerIds ?? []);
  for (const r of records) {
    idSet.add(r.a);
    idSet.add(r.b);
  }
  const ids = [...idSet].sort();
  const n = ids.length;
  const index = new Map<string, number>();
  ids.forEach((id, i) => index.set(id, i));
  const anchorIdx = options.anchorId !== undefined && index.has(options.anchorId) ? index.get(options.anchorId)! : -1;

  // Frie variabler (ankeret holdes fast)
  const free: number[] = [];
  for (let i = 0; i < n; i++) if (i !== anchorIdx) free.push(i);
  const pos = new Map<number, number>();
  free.forEach((i, p) => pos.set(i, p));

  const sigmoidE = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / scale));

  // Gradient og informasjonsmatrise (for frie variabler) i gitt rating-punkt
  const evaluate = (rating: number[]) => {
    const m = free.length;
    const grad = new Array<number>(n).fill(0);
    const info: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const add = (i: number, j: number, v: number) => {
      const pi = pos.get(i);
      const pj = pos.get(j);
      if (pi !== undefined && pj !== undefined) info[pi][pj] += v;
    };
    for (const r of records) {
      const ia = index.get(r.a)!;
      const ib = index.get(r.b)!;
      const g = r.games ?? 1;
      const e = sigmoidE(rating[ia], rating[ib]);
      const c = g * k * (r.scoreA - e);
      grad[ia] += c;
      grad[ib] -= c;
      const w = g * k * k * e * (1 - e);
      add(ia, ia, w);
      add(ib, ib, w);
      add(ia, ib, -w);
      add(ib, ia, -w);
    }
    for (let i = 0; i < n; i++) {
      const e = sigmoidE(rating[i], anchorRating);
      grad[i] += PRIOR_GAMES * k * (0.5 - e);
      add(i, i, PRIOR_GAMES * k * k * e * (1 - e));
    }
    return { grad, info };
  };

  const rating = new Array<number>(n).fill(anchorRating);
  let iterations = 0;
  let converged = false;
  while (iterations < ELO_MAX_ITER) {
    iterations++;
    const { grad, info } = evaluate(rating);
    // Newton-steg: R += I^{-1} G (I = informasjonsmatrisen, positiv definit)
    const inv = invertMatrix(info);
    const g = free.map((i) => grad[i]);
    let maxStep = 0;
    const step = new Array<number>(free.length).fill(0);
    for (let p = 0; p < free.length; p++) {
      let s = 0;
      for (let q = 0; q < free.length; q++) s += inv[p][q] * g[q];
      step[p] = s;
      if (Math.abs(s) > maxStep) maxStep = Math.abs(s);
    }
    for (let p = 0; p < free.length; p++) rating[free[p]] += step[p];
    if (maxStep < 1e-7) {
      converged = true;
      break;
    }
  }
  // Kovarians i endelig punkt (gir SE)
  const { info: finalInfo } = evaluate(rating);
  const finalInv = invertMatrix(finalInfo);

  return finishElo(ids, index, rating, finalInv, pos, records, scale, iterations, converged);
}

function finishElo(
  ids: string[],
  index: Map<string, number>,
  rating: number[],
  inv: number[][],
  pos: Map<number, number>,
  records: EloGameRecord[],
  scale: number,
  iterations: number,
  converged: boolean,
): EloResult {
  const n = ids.length;
  const games = new Array<number>(n).fill(0);
  const scoreSum = new Array<number>(n).fill(0);
  const oppSum = new Array<number>(n).fill(0); // sum g·R_motstander
  for (const r of records) {
    const ia = index.get(r.a)!;
    const ib = index.get(r.b)!;
    const g = r.games ?? 1;
    games[ia] += g;
    games[ib] += g;
    scoreSum[ia] += g * r.scoreA;
    scoreSum[ib] += g * (1 - r.scoreA);
    oppSum[ia] += g * rating[ib];
    oppSum[ib] += g * rating[ia];
  }
  const rows: EloRow[] = ids.map((id, i) => {
    const p = pos.get(i);
    const se = p === undefined ? 0 : Math.sqrt(inv[p][p]);
    const gm = games[i];
    let perf = Number.NaN;
    let frac = Number.NaN;
    if (gm > 0) {
      frac = scoreSum[i] / gm;
      const s = Math.min(0.98, Math.max(0.02, frac));
      perf = oppSum[i] / gm + scale * Math.log10(s / (1 - s));
    }
    return { id, rating: rating[i], se, performanceRating: perf, games: gm, scoreFraction: frac };
  });
  const byId: Record<string, EloRow> = {};
  for (const row of rows) byId[row.id] = row;
  return { rows, byId, iterations, converged };
}

/** Inverterer en symmetrisk positiv definit matrise (Gauss-Jordan med delvis pivotering). */
function invertMatrix(a: number[][]): number[][] {
  const m = a.length;
  const aug: number[][] = a.map((row, i) => {
    const r = row.slice();
    for (let j = 0; j < m; j++) r.push(i === j ? 1 : 0);
    return r;
  });
  for (let col = 0; col < m; col++) {
    let piv = col;
    for (let r = col + 1; r < m; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[piv][col])) piv = r;
    }
    if (Math.abs(aug[piv][col]) < 1e-300) throw new Error('Singulær informasjonsmatrise');
    [aug[col], aug[piv]] = [aug[piv], aug[col]];
    const d = aug[col][col];
    for (let j = 0; j < 2 * m; j++) aug[col][j] /= d;
    for (let r = 0; r < m; r++) {
      if (r === col) continue;
      const f = aug[r][col];
      if (f === 0) continue;
      for (let j = 0; j < 2 * m; j++) aug[r][j] -= f * aug[col][j];
    }
  }
  return aug.map((row) => row.slice(m));
}
