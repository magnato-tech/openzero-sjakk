// Variasjonsmåling for turneringspartier (plan 036): hvor ulike er partiene i en serie?
// Ren logikk uten React. Samler trekkfølger (UCI) og stillinger etter hvert parti, bruker kompakte tallhasher
// i stedet for tekststrenger slik at 50 000+ partier ikke fyller minnet.

/** Halvtrekk-lengder vi teller unike åpninger (trekkfølger) for. */
export const VARIETY_PREFIX_PLIES = [2, 4, 6, 8, 10, 12, 16, 20, 30] as const;
/** Halvtrekk der vi også teller unike STILLINGER (transposisjoner slås sammen). */
export const VARIETY_POSITION_PLIES = [2, 4, 6] as const;

export interface VarietyMoveLike {
  uci: string;
  boardSnapshot?: number[]; // stillingen ETTER trekket
}

export interface VarietyGameLike {
  whiteBotId: string;
  blackBotId: string;
  moves?: VarietyMoveLike[];
}

export interface VarietySummary {
  games: number;
  gamesWithMoves: number;
  uniqueGames: number;
  averagePlies: number;
  /** Unike åpninger (trekkfølger) etter n halvtrekk, av partier som varte minst n halvtrekk. */
  prefixes: { plies: number; gamesReaching: number; unique: number }[];
  /** Unike stillinger etter n halvtrekk, av partier som varte minst n halvtrekk. */
  positions: { plies: number; gamesReaching: number; unique: number }[];
  /** Innen samme par og samme farger: sum over par av unike partier mot antall partier. */
  withinPair: { pairs: number; games: number; uniqueGames: number };
  /** Hvor mange partier som er identiske med et tidligere parti i serien (samme trekkfølge). */
  duplicateGames: number;
}

/** 53-bits hash av en tekst som kan fortsettes (rullende), slik at prefikser hashes billig. */
function mixHash(h1: number, h2: number, text: string): [number, number] {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  // skille mellom trekk
  h1 ^= 0x2c;
  h1 = Math.imul(h1, 0x01000193) >>> 0;
  h2 = Math.imul(h2 ^ 0x2c, 0x85ebca6b) >>> 0;
  return [h1, h2];
}

function combine(h1: number, h2: number): number {
  return (h1 & 0x1fffff) * 4294967296 + h2;
}

function hashBoard(snapshot: number[], mover: number): number {
  let h1 = 0x811c9dc5;
  let h2 = 0x9747b28c;
  for (let i = 0; i < snapshot.length; i++) {
    const v = (snapshot[i] + 16) & 0xff;
    h1 ^= v;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ v, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  h1 ^= mover & 0xff;
  h1 = Math.imul(h1, 0x01000193) >>> 0;
  return combine(h1, h2);
}

export class VarietyTracker {
  private games = 0;
  private gamesWithMoves = 0;
  private totalPlies = 0;
  private duplicateGames = 0;
  private readonly allGames = new Set<number>();
  private readonly prefixSets = new Map<number, Set<number>>();
  private readonly prefixReach = new Map<number, number>();
  private readonly positionSets = new Map<number, Set<number>>();
  private readonly positionReach = new Map<number, number>();
  private readonly pairGames = new Map<string, { n: number; set: Set<number> }>();

  constructor() {
    for (const n of VARIETY_PREFIX_PLIES) {
      this.prefixSets.set(n, new Set());
      this.prefixReach.set(n, 0);
    }
    for (const n of VARIETY_POSITION_PLIES) {
      this.positionSets.set(n, new Set());
      this.positionReach.set(n, 0);
    }
  }

  /** Legger til ett ferdig parti. Partier uten lagrede trekk telles, men gir ingen variasjonsdata. */
  add(game: VarietyGameLike): void {
    this.games += 1;
    const moves = game.moves;
    if (!moves || moves.length === 0) return;
    this.gamesWithMoves += 1;
    this.totalPlies += moves.length;

    let h1 = 0x811c9dc5;
    let h2 = 0x9747b28c;
    for (let i = 0; i < moves.length; i++) {
      [h1, h2] = mixHash(h1, h2, moves[i].uci);
      const ply = i + 1;
      const pset = this.prefixSets.get(ply);
      if (pset) {
        pset.add(combine(h1, h2));
        this.prefixReach.set(ply, (this.prefixReach.get(ply) ?? 0) + 1);
      }
      const qset = this.positionSets.get(ply);
      const snap = moves[i].boardSnapshot;
      if (qset && snap) {
        qset.add(hashBoard(snap, ply % 2));
        this.positionReach.set(ply, (this.positionReach.get(ply) ?? 0) + 1);
      }
    }
    const gameHash = combine(h1, h2);
    if (this.allGames.has(gameHash)) this.duplicateGames += 1;
    this.allGames.add(gameHash);

    const key = `${game.whiteBotId}|${game.blackBotId}`;
    let entry = this.pairGames.get(key);
    if (!entry) {
      entry = { n: 0, set: new Set() };
      this.pairGames.set(key, entry);
    }
    entry.n += 1;
    entry.set.add(gameHash);
  }

  summary(): VarietySummary {
    let pairGamesTotal = 0;
    let pairUnique = 0;
    for (const e of this.pairGames.values()) {
      pairGamesTotal += e.n;
      pairUnique += e.set.size;
    }
    return {
      games: this.games,
      gamesWithMoves: this.gamesWithMoves,
      uniqueGames: this.allGames.size,
      averagePlies: this.gamesWithMoves > 0 ? this.totalPlies / this.gamesWithMoves : 0,
      prefixes: VARIETY_PREFIX_PLIES.map((n) => ({
        plies: n,
        gamesReaching: this.prefixReach.get(n) ?? 0,
        unique: this.prefixSets.get(n)?.size ?? 0,
      })),
      positions: VARIETY_POSITION_PLIES.map((n) => ({
        plies: n,
        gamesReaching: this.positionReach.get(n) ?? 0,
        unique: this.positionSets.get(n)?.size ?? 0,
      })),
      withinPair: { pairs: this.pairGames.size, games: pairGamesTotal, uniqueGames: pairUnique },
      duplicateGames: this.duplicateGames,
    };
  }
}

/** Kort norsk tekst til visning. */
export function formatVarietyLines(s: VarietySummary): string[] {
  const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)} %` : '–');
  const lines: string[] = [];
  lines.push(
    `Variasjon: ${s.uniqueGames.toLocaleString('nb-NO')} unike partier av ${s.gamesWithMoves.toLocaleString('nb-NO')} (${pct(s.uniqueGames, s.gamesWithMoves)}), snitt ${s.averagePlies.toFixed(1)} halvtrekk.`
  );
  lines.push(
    `Innen samme par og farger: ${s.withinPair.uniqueGames.toLocaleString('nb-NO')} unike av ${s.withinPair.games.toLocaleString('nb-NO')} (${pct(s.withinPair.uniqueGames, s.withinPair.games)}) over ${s.withinPair.pairs} oppsett.`
  );
  lines.push(
    'Unike åpninger etter halvtrekk: ' +
      s.prefixes.map((p) => `${p.plies}: ${p.unique.toLocaleString('nb-NO')}`).join(' · ')
  );
  lines.push(
    'Unike stillinger etter halvtrekk: ' +
      s.positions.map((p) => `${p.plies}: ${p.unique.toLocaleString('nb-NO')}`).join(' · ') +
      ' (mulig: 53, 3 232 og 25 182 for 2, 4 og 6)'
  );
  return lines;
}
