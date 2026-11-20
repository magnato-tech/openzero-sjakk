/**
 * Tester for src/neuralLab/chessFacts5x5.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/chessFacts5x5.test.mts
 *
 * Del (a): 18 håndlagde stillinger med forventede verdier regnet for hånd. Nr 13-18 gjelder
 *          attackerTypeCount.
 * Del (b): uavhengig fasit på selvspill (tilfeldige lovlige trekk, egen LCG-frø) og syntetiske
 *          stillinger. Fasiten er skrevet på en annen måte: den går fra målfeltet og sjekker
 *          geometri og klar bane for hvert felt, i stedet for å gå ut fra brikken.
 * Del (c): symmetri. Speilet stilling (rad r -> 4-r, farger byttet) gir speilede fakta.
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import {
  algebraicToSquare,
  applyMove5x5,
  computePositionKey,
  createInitial5x5State,
  FiveByFiveState,
  generateLegalMoves,
  isSquareAttacked,
  PIECE_BISHOP,
  PIECE_KING,
  PIECE_KNIGHT,
  PIECE_PAWN,
  PIECE_QUEEN,
  PIECE_ROOK,
  PlayerColor,
} from '../fiveByFiveEngine';
import { computeFacts5x5, Facts5x5 } from '../chessFacts5x5';

const failures: string[] = [];

function fail(msg: string): void {
  failures.push(msg);
}

function expectEq(label: string, actual: number, expected: number): void {
  if (actual !== expected) fail(`${label}: fikk ${actual}, forventet ${expected}`);
}

const sq = (name: string): number => algebraicToSquare(name);

function sum(arr: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s;
}

/** Bygger en stilling med bare de oppgitte brikkene. Verdier: +kode hvit, -kode svart. */
function makeState(pieces: [string, number][], turn: PlayerColor = 1): FiveByFiveState {
  const st = createInitial5x5State();
  st.board.fill(0);
  for (const [name, p] of pieces) st.board[sq(name)] = p;
  st.turn = turn;
  st.positionKey = computePositionKey(st.board, turn);
  st.currentHash = st.positionKey;
  st.repetitionCounts = new Map<string, number>([[st.positionKey, 1]]);
  return st;
}

type Ex = (label: string, actual: number, expected: number) => void;

/** Del (a): 12 håndlagde stillinger. */
function testHandPositions(): number {
  let n = 0;
  const run = (name: string, st: FiveByFiveState, checks: (f: Facts5x5, ex: Ex) => void): void => {
    n++;
    const f = computeFacts5x5(st);
    checks(f, (label, actual, expected) => expectEq(`[${name}] ${label}`, actual, expected));
  };

  // 1. Startstillingen. Hvit: 5 bønder med ett trekk hver, springer b1 med a3 og c3. Svart speiler.
  // Feltet a3 angrepet av hvit springer b1 og bonde b2, og av svart springer b5 og bonde b4.
  // Tårn a1: a2 og b1 er egne brikker (2 angrep). Latent: a2, a3, a4 og b1, c1, d1, e1 (7).
  run('1 startstilling', createInitial5x5State(), (f, ex) => {
    ex('attackCount hvit a3', f.attackCount[0][sq('a3')], 2);
    ex('attackCount svart a3', f.attackCount[1][sq('a3')], 2);
    ex('dominans a3', f.dominanceClass[sq('a3')], 3);
    ex('dominans a1', f.dominanceClass[sq('a1')], 0);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 7);
    ex('mobilitet svart sum', sum(f.mobility[1]), 7);
    ex('mobilitet springer b1', f.mobility[0][sq('b1')], 2);
    ex('mobilitet bonde a2', f.mobility[0][sq('a2')], 1);
    ex('potential tårn a1', f.potential[0][sq('a1')], 8);
    ex('angrepet tårn a1', f.attacked[0][sq('a1')], 2);
    ex('latent tårn a1', f.latent[0][sq('a1')], 7);
    ex('potential springer b1', f.potential[0][sq('b1')], 3);
    // Hver av 5 hvite bønder har 3 felt (rad 2, 3 og 4) foran seg. Samme for svart.
    ex('pawnPath hvit sum', sum(f.pawnPath[0]), 15);
    ex('pawnPath svart sum', sum(f.pawnPath[1]), 15);
    // Kongen e1 har naboene d1, d2, e2.
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 3);
  });

  // 2. Tom stilling med to konger. Kongen e1 har 3 lovlige trekk (d1, d2, e2). Kongen e5 har 3
  // (d5, d4, e4). De kontrollerte feltene er disjunkte, så de får klasse 1 og 2.
  run('2 to konger', makeState([['e1', PIECE_KING], ['e5', -PIECE_KING]]), (f, ex) => {
    ex('mobilitet hvit sum', sum(f.mobility[0]), 3);
    ex('mobilitet svart sum', sum(f.mobility[1]), 3);
    ex('potential konge e1', f.potential[0][sq('e1')], 3);
    ex('angrepet konge e1', f.attacked[0][sq('e1')], 3);
    ex('latent konge e1', f.latent[0][sq('e1')], 3);
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 3);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 3);
    ex('dominans d1', f.dominanceClass[sq('d1')], 1);
    ex('dominans d2', f.dominanceClass[sq('d2')], 1);
    ex('dominans e2', f.dominanceClass[sq('e2')], 1);
    ex('dominans d4', f.dominanceClass[sq('d4')], 2);
    ex('dominans e4', f.dominanceClass[sq('e4')], 2);
    ex('dominans d5', f.dominanceClass[sq('d5')], 2);
    ex('dominans c3', f.dominanceClass[sq('c3')], 0);
  });

  // 3. Røntgen: tårn a1 bak egen bonde a3. Angrepet: a2, a3 (stopper) og b1, c1, d1, e1 (stopper
  // ved egen konge) = 6. Latent fjerner bonde og konge: a2-a5 og b1-e1 = 8. Potential = 8.
  run(
    '3 tårn bak bonde',
    makeState([['e1', PIECE_KING], ['a1', PIECE_ROOK], ['a3', PIECE_PAWN], ['e5', -PIECE_KING]]),
    (f, ex) => {
      ex('angrepet tårn a1', f.attacked[0][sq('a1')], 6);
      ex('latent tårn a1', f.latent[0][sq('a1')], 8);
      ex('potential tårn a1', f.potential[0][sq('a1')], 8);
      ex('bonde a3 angrepet', f.attacked[0][sq('a3')], 1);
      ex('bonde a3 latent', f.latent[0][sq('a3')], 1);
      ex('bonde a3 potential', f.potential[0][sq('a3')], 1);
      ex('attackCount a2', f.attackCount[0][sq('a2')], 1);
      ex('attackCount b4', f.attackCount[0][sq('b4')], 1);
    }
  );

  // 4. Tårn a1 innestengt av egen bonde a2 og egen springer b1. Angrep bare a2 og b1 = 2.
  // Latent fjerner egne brikker og gir a2-a5 og b1-e1 = 8. Springeren b1 angriper a3, c3, d2 = 3.
  run(
    '4 blokkert tårn',
    makeState([
      ['e1', PIECE_KING],
      ['a1', PIECE_ROOK],
      ['a2', PIECE_PAWN],
      ['b1', PIECE_KNIGHT],
      ['e5', -PIECE_KING],
    ]),
    (f, ex) => {
      ex('angrepet tårn a1', f.attacked[0][sq('a1')], 2);
      ex('potential tårn a1', f.potential[0][sq('a1')], 8);
      ex('latent tårn a1', f.latent[0][sq('a1')], 8);
      ex('springer b1 angrepet', f.attacked[0][sq('b1')], 3);
      ex('springer b1 potential', f.potential[0][sq('b1')], 3);
      ex('attackCount a2', f.attackCount[0][sq('a2')], 1);
      ex('attackCount b1', f.attackCount[0][sq('b1')], 1);
    }
  );

  // 5. Løper c1 med egne bønder på b2 og d2 (blokkerer begge diagonaler). Angrep 2, potential 4.
  // Latent fjerner bønder og konge: b2-a3 og d2-e3 = 4. Konge e1 angriper d2, så d2 har 2 angrep.
  run(
    '5 løper blokkert av egne',
    makeState([
      ['e1', PIECE_KING],
      ['c1', PIECE_BISHOP],
      ['b2', PIECE_PAWN],
      ['d2', PIECE_PAWN],
      ['e5', -PIECE_KING],
    ]),
    (f, ex) => {
      ex('angrepet løper c1', f.attacked[0][sq('c1')], 2);
      ex('potential løper c1', f.potential[0][sq('c1')], 4);
      ex('latent løper c1', f.latent[0][sq('c1')], 4);
      ex('attackCount d2', f.attackCount[0][sq('d2')], 2);
      ex('attackCount b2', f.attackCount[0][sq('b2')], 1);
    }
  );

  // 6. Løper c3 med svarte bønder på b4 og d4. Løperen stopper ved begge og teller dem med:
  // b4 og d4 (2) + a1, b2 (2) + d2, e1 (2) = 6. Potential på tomt brett = 8. Svarte bønder
  // angriper c3 begge (b4 mot a3 og c3, d4 mot c3 og e3), så c3 har 2 angrep fra svart.
  run(
    '6 løper blokkert av motstander',
    makeState([['c3', PIECE_BISHOP], ['b4', -PIECE_PAWN], ['d4', -PIECE_PAWN]]),
    (f, ex) => {
      ex('angrepet løper c3', f.attacked[0][sq('c3')], 6);
      ex('potential løper c3', f.potential[0][sq('c3')], 8);
      ex('latent løper c3', f.latent[0][sq('c3')], 6);
      ex('attackCount svart c3', f.attackCount[1][sq('c3')], 2);
      ex('potential svart bonde b4', f.potential[1][sq('b4')], 2);
      ex('potential svart bonde d4', f.potential[1][sq('d4')], 2);
    }
  );

  // 7. Springer a1 i hjørnet: c2 og b3. Potential = angrepet = latent = 2.
  run('7 springer i hjørne', makeState([['a1', PIECE_KNIGHT], ['e5', -PIECE_KING]]), (f, ex) => {
    ex('potential springer a1', f.potential[0][sq('a1')], 2);
    ex('angrepet springer a1', f.attacked[0][sq('a1')], 2);
    ex('latent springer a1', f.latent[0][sq('a1')], 2);
  });

  // 8. Springer c3 i midten: b1, d1, a2, e2, a4, e4, b5, d5 = 8.
  run('8 springer i midten', makeState([['c3', PIECE_KNIGHT], ['e5', -PIECE_KING]]), (f, ex) => {
    ex('potential springer c3', f.potential[0][sq('c3')], 8);
    ex('angrepet springer c3', f.attacked[0][sq('c3')], 8);
    ex('latent springer c3', f.latent[0][sq('c3')], 8);
    ex('attackCount b5', f.attackCount[0][sq('b5')], 1);
  });

  // 9. Hvit bonde d4 nær forvandling. Feltet foran er d5 (rad 4). Ingen felt videre.
  // Bonden angriper c5 og e5 (2). Svart konge a5 har naboene a4, b4, b5 (3).
  run('9 bonde nær forvandling', makeState([['d4', PIECE_PAWN], ['a5', -PIECE_KING]]), (f, ex) => {
    ex('pawnPath hvit sum', sum(f.pawnPath[0]), 1);
    ex('pawnPath hvit d5', f.pawnPath[0][sq('d5')], 1);
    ex('pawnPath hvit d4 (egen rute)', f.pawnPath[0][sq('d4')], 0);
    ex('angrepet bonde d4', f.attacked[0][sq('d4')], 2);
    ex('potential bonde d4', f.potential[0][sq('d4')], 2);
    ex('latent bonde d4', f.latent[0][sq('d4')], 2);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 3);
  });

  // 10. Hvit konge a1 i hjørnet: naboene a2, b1, b2 = 3.
  run('10 konge i hjørne', makeState([['a1', PIECE_KING], ['e5', -PIECE_KING]]), (f, ex) => {
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 3);
    ex('kongenabo a2', f.kingNeighbour[0][sq('a2')], 1);
    ex('kongenabo b1', f.kingNeighbour[0][sq('b1')], 1);
    ex('kongenabo b2', f.kingNeighbour[0][sq('b2')], 1);
    ex('kongenabo a1 (egen rute)', f.kingNeighbour[0][sq('a1')], 0);
    ex('potential konge a1', f.potential[0][sq('a1')], 3);
    ex('angrepet konge a1', f.attacked[0][sq('a1')], 3);
    ex('latent konge a1', f.latent[0][sq('a1')], 3);
  });

  // 11. Dominans uten konger. Hvit tårn a1 og løper c3. Svart springer c2 og tårn e5.
  // Klasser: b1 = 1 (bare hvit), e4 = 2 (bare svart), b3 = 0 (ingen), a3 = 3 (1 og 1),
  // a5 = 4 (hvit 2, svart 1), e1 = 3 (hvit 2, svart 2).
  run(
    '11 dominans 0-4',
    makeState([['a1', PIECE_ROOK], ['c3', PIECE_BISHOP], ['c2', -PIECE_KNIGHT], ['e5', -PIECE_ROOK]]),
    (f, ex) => {
      ex('dominans b1 (bare hvit)', f.dominanceClass[sq('b1')], 1);
      ex('dominans e4 (bare svart)', f.dominanceClass[sq('e4')], 2);
      ex('dominans b3 (ingen)', f.dominanceClass[sq('b3')], 0);
      ex('dominans a3 (like mange)', f.dominanceClass[sq('a3')], 3);
      ex('dominans a5 (hvit flertall)', f.dominanceClass[sq('a5')], 4);
      ex('dominans e1 (like mange)', f.dominanceClass[sq('e1')], 3);
    }
  );

  // 12. Dominans klasse 5. Hvit tårn a1, svart tårn e5 og springer c2. e1 angrepet av hvit 1
  // (tårn over rad 1) og av svart 2 (tårn e5 nedover og springer c2).
  run(
    '12 dominans 5',
    makeState([['a1', PIECE_ROOK], ['c2', -PIECE_KNIGHT], ['e5', -PIECE_ROOK]]),
    (f, ex) => {
      ex('attackCount hvit e1', f.attackCount[0][sq('e1')], 1);
      ex('attackCount svart e1', f.attackCount[1][sq('e1')], 2);
      ex('dominans e1 (svart flertall)', f.dominanceClass[sq('e1')], 5);
    }
  );

  // 13. Bonde mot dronning. Hvit bonde d4 angriper c5 og e5. Svart dronning e5 angriper d4 (diagonalt).
  // e5 får 1 fra hvit bonde og 0 fra dronning. c5 (tomt) får 1 fra bonde.
  run(
    '13 bonde mot dronning',
    makeState([['d4', PIECE_PAWN], ['e5', -PIECE_QUEEN], ['e1', PIECE_KING], ['a5', -PIECE_KING]]),
    (f, ex) => {
      ex('typeCount hvit bonde e5', f.attackerTypeCount[0][0][sq('e5')], 1);
      ex('typeCount hvit dronning e5', f.attackerTypeCount[0][4][sq('e5')], 0);
      ex('typeCount hvit bonde c5', f.attackerTypeCount[0][0][sq('c5')], 1);
      ex('typeCount svart dronning d4', f.attackerTypeCount[1][4][sq('d4')], 1);
      ex('typeCount svart bonde d4', f.attackerTypeCount[1][0][sq('d4')], 0);
    }
  );

  // 14. To tårn mot samme felt. Hvit tårn a3 går langs rad 3 og når c3 (b3 tom). Hvit tårn c1 går
  // langs kolonne c og når c3 (c2 tom). c3 har 2 angrep, begge fra tårn, og 0 fra løper.
  run('14 to tårn mot samme felt', makeState([['a3', PIECE_ROOK], ['c1', PIECE_ROOK]]), (f, ex) => {
    ex('typeCount tårn c3', f.attackerTypeCount[0][3][sq('c3')], 2);
    ex('typeCount løper c3', f.attackerTypeCount[0][2][sq('c3')], 0);
    ex('attackCount c3', f.attackCount[0][sq('c3')], 2);
  });

  // 15. Løper a1 bak egen dronning c3 på samme diagonal. Løperen stopper på c3, så d4 og e5 får
  // ingen fra løper. e5 angripes av dronningen via d4 (1). c3 angripes av løperen (1), ikke av dronningen.
  run('15 løper bak dronning', makeState([['a1', PIECE_BISHOP], ['c3', PIECE_QUEEN]]), (f, ex) => {
    ex('typeCount dronning e5', f.attackerTypeCount[0][4][sq('e5')], 1);
    ex('typeCount løper e5', f.attackerTypeCount[0][2][sq('e5')], 0);
    ex('typeCount løper c3', f.attackerTypeCount[0][2][sq('c3')], 1);
    ex('typeCount dronning c3', f.attackerTypeCount[0][4][sq('c3')], 0);
  });

  // 16. Egen bonde d3 forsvares av hvit springer b2 (b2 -> d3 er 2 felt til høyre, 1 opp) og angripes
  // av svart bonde e4 (svart bonde angriper d3 og f3, en rad ned). Hvit bonde d3 angriper ikke d3 selv.
  run(
    '16 forsvart brikke',
    makeState([['b2', PIECE_KNIGHT], ['d3', PIECE_PAWN], ['e4', -PIECE_PAWN]]),
    (f, ex) => {
      ex('hvit springer d3', f.attackerTypeCount[0][1][sq('d3')], 1);
      ex('hvit bonde d3', f.attackerTypeCount[0][0][sq('d3')], 0);
      ex('svart bonde d3', f.attackerTypeCount[1][0][sq('d3')], 1);
      ex('svart springer d3', f.attackerTypeCount[1][1][sq('d3')], 0);
      ex('attackCount hvit d3', f.attackCount[0][sq('d3')], 1);
    }
  );

  // 17. To konger. Hvit konge e1 angriper d1, d2 og e2. Svart konge e5 angriper d4, e4 og d5.
  // d2 får 1 fra hvit konge og 0 fra svart. d4 får 1 fra svart konge og 0 fra hvit.
  run('17 to konger', makeState([['e1', PIECE_KING], ['e5', -PIECE_KING]]), (f, ex) => {
    ex('typeCount hvit konge d2', f.attackerTypeCount[0][5][sq('d2')], 1);
    ex('typeCount hvit konge e2', f.attackerTypeCount[0][5][sq('e2')], 1);
    ex('typeCount hvit konge d3', f.attackerTypeCount[0][5][sq('d3')], 0);
    ex('typeCount svart konge d2', f.attackerTypeCount[1][5][sq('d2')], 0);
    ex('typeCount svart konge d4', f.attackerTypeCount[1][5][sq('d4')], 1);
  });

  // 18. Tårn stoppet av svart springer. Hvit tårn a1 går opp: a2 tom, a3 har svart springer (stopper,
  // men a3 regnes med). a4 får 0. Langs rad 1 får b1 1 fra tårnet. Springeren a3 angriper b1, c2, c4
  // og b5, så b1 har også 1 fra svart springer og c2 har 1 fra svart springer.
  run('18 tårn stoppet av springer', makeState([['a1', PIECE_ROOK], ['a3', -PIECE_KNIGHT]]), (f, ex) => {
    ex('typeCount tårn a3', f.attackerTypeCount[0][3][sq('a3')], 1);
    ex('typeCount tårn a4', f.attackerTypeCount[0][3][sq('a4')], 0);
    ex('typeCount tårn b1', f.attackerTypeCount[0][3][sq('b1')], 1);
    ex('typeCount svart springer b1', f.attackerTypeCount[1][1][sq('b1')], 1);
    ex('typeCount svart springer c2', f.attackerTypeCount[1][1][sq('c2')], 1);
  });

  return n;
}

// ---------- Uavhengig fasit ----------

/** Tilfeldig tall i [0, 1) fra en enkel LCG med fast frø. Ikke Math.random. */
function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface RunStats {
  positions: number;
  games: number;
}

/** Spiller tilfeldige lovlige partier fra startstillingen og kaller `visit` på hver stilling. */
function forEachSelfPlayPosition(
  seed: number,
  count: number,
  visit: (st: FiveByFiveState, idx: number) => void
): RunStats {
  const rng = makeLcg(seed);
  let visited = 0;
  let games = 0;
  while (visited < count) {
    let st = createInitial5x5State();
    games++;
    for (let ply = 0; ply < 400 && visited < count; ply++) {
      visit(st, visited);
      visited++;
      if (st.isTerminal) break;
      const legal = generateLegalMoves(st, false);
      if (legal.length === 0) break;
      st = applyMove5x5(st, legal[Math.floor(rng() * legal.length)]);
    }
  }
  return { positions: visited, games };
}

/** Sann hvis brikken `abs` i farge `color` på `from` angriper feltet `to` på `board`. Skrevet fra målfeltet. */
function refHits(board: ArrayLike<number>, from: number, to: number, abs: number, color: number): boolean {
  if (from === to) return false;
  const fr = Math.floor(from / 5);
  const fc = from % 5;
  const tr = Math.floor(to / 5);
  const tc = to % 5;
  const dr = tr - fr;
  const dc = tc - fc;
  const adr = Math.abs(dr);
  const adc = Math.abs(dc);
  if (abs === PIECE_PAWN) return dr === color && adc === 1;
  if (abs === PIECE_KNIGHT) return (adr === 1 && adc === 2) || (adr === 2 && adc === 1);
  if (abs === PIECE_KING) return adr <= 1 && adc <= 1;
  const straight = adr === 0 || adc === 0;
  const diagonal = adr === adc;
  if (abs === PIECE_ROOK) return straight && refClear(board, fr, fc, tr, tc);
  if (abs === PIECE_BISHOP) return diagonal && refClear(board, fr, fc, tr, tc);
  if (abs === PIECE_QUEEN) return (straight || diagonal) && refClear(board, fr, fc, tr, tc);
  return false;
}

/** Alle mellomfelt mellom (fr,fc) og (tr,tc) er tomme. Endepunktene sjekkes ikke. */
function refClear(board: ArrayLike<number>, fr: number, fc: number, tr: number, tc: number): boolean {
  const sr = Math.sign(tr - fr);
  const sc = Math.sign(tc - fc);
  let r = fr + sr;
  let c = fc + sc;
  while (r !== tr || c !== tc) {
    if (board[r * 5 + c] !== 0) return false;
    r += sr;
    c += sc;
  }
  return true;
}

/** Antall brikker av farge `color` som angriper feltet `t`. */
function refAttackCount(board: ArrayLike<number>, color: number, t: number): number {
  let n = 0;
  for (let q = 0; q < 25; q++) {
    const p = board[q];
    if (p === 0 || Math.sign(p) !== color) continue;
    if (refHits(board, q, t, Math.abs(p), color)) n++;
  }
  return n;
}

/**
 * Uavhengig fasit per type: antall brikker av farge `color` som angriper `t`, indeksert etter type
 * (0 bonde .. 5 konge). Går ut fra målfeltet: bønder og hopp sjekkes ved faste forskyvninger, glidere
 * følger første brikke i hver retning, og den teller bare hvis den har riktig type og farge.
 */
function refTypeCounts(board: ArrayLike<number>, color: number, t: number): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  const tr = Math.floor(t / 5);
  const tc = t % 5;
  const inside = (r: number, c: number): boolean => r >= 0 && r < 5 && c >= 0 && c < 5;
  // Brikketypen på (r,c) hvis den er av farge `color`, ellers 0 (også utenfor brettet)
  const ownAt = (r: number, c: number): number => {
    if (!inside(r, c)) return 0;
    const p = board[r * 5 + c];
    return p !== 0 && Math.sign(p) === color ? Math.abs(p) : 0;
  };
  // Hvit bonde står en rad under målet, svart en rad over
  for (const dc of [-1, 1]) {
    if (ownAt(tr - color, tc + dc) === PIECE_PAWN) out[0]++;
  }
  const hops: number[][] = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of hops) {
    if (ownAt(tr + dr, tc + dc) === PIECE_KNIGHT) out[1]++;
  }
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if ((dr !== 0 || dc !== 0) && ownAt(tr + dr, tc + dc) === PIECE_KING) out[5]++;
    }
  }
  const ortho: number[][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const diag: number[][] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of ortho) {
    let r = tr + dr;
    let c = tc + dc;
    while (inside(r, c) && board[r * 5 + c] === 0) {
      r += dr;
      c += dc;
    }
    const a = ownAt(r, c);
    if (a === PIECE_ROOK) out[3]++;
    if (a === PIECE_QUEEN) out[4]++;
  }
  for (const [dr, dc] of diag) {
    let r = tr + dr;
    let c = tc + dc;
    while (inside(r, c) && board[r * 5 + c] === 0) {
      r += dr;
      c += dc;
    }
    const a = ownAt(r, c);
    if (a === PIECE_BISHOP) out[2]++;
    if (a === PIECE_QUEEN) out[4]++;
  }
  return out;
}

/** Antall felter brikken på `q` angriper på `board`. */
function refReach(board: ArrayLike<number>, q: number, abs: number, color: number): number {
  let n = 0;
  for (let t = 0; t < 25; t++) {
    if (refHits(board, q, t, abs, color)) n++;
  }
  return n;
}

/** Kopi av brettet der alle brikker av farge `color` er fjernet. */
function withoutOwn(board: Int8Array, color: number): Int8Array {
  const out = new Int8Array(25);
  for (let q = 0; q < 25; q++) {
    if (board[q] !== 0 && Math.sign(board[q]) !== color) out[q] = board[q];
  }
  return out;
}

const EMPTY_BOARD = new Int8Array(25);

/** Sjekker alle fakta for én stilling mot fasiten. Hver avvik legges i `failures`. */
function checkPosition(st: FiveByFiveState, idx: number): void {
  const f = computeFacts5x5(st);
  const b = st.board;
  const tag = `stilling ${idx}`;

  for (const color of [1, -1]) {
    const s = color === 1 ? 0 : 1;

    // attackCount per felt, og sjekk mot motorens isSquareAttacked
    for (let t = 0; t < 25; t++) {
      const ref = refAttackCount(b, color, t);
      if (f.attackCount[s][t] !== ref) {
        fail(`${tag} attackCount farge ${color} felt ${t}: ${f.attackCount[s][t]} != ${ref}`);
      }
      const engine = isSquareAttacked(b, t, color as PlayerColor);
      if ((f.attackCount[s][t] > 0) !== engine) {
        fail(`${tag} attackCount>0 stemmer ikke med isSquareAttacked, farge ${color} felt ${t}`);
      }
      if (f.attackCount[s][t] < 0 || f.attackCount[s][t] > 16) fail(`${tag} attackCount utenfor 0..16`);
    }

    // attackerTypeCount: summen over typer er attackCount, og hver type er lik uavhengig fasit
    for (let t = 0; t < 25; t++) {
      const ref = refTypeCounts(b, color, t);
      let total = 0;
      for (let k = 0; k < 6; k++) {
        const v = f.attackerTypeCount[s][k][t];
        total += v;
        if (v !== ref[k]) fail(`${tag} attackerTypeCount farge ${color} type ${k} felt ${t}: ${v} != ${ref[k]}`);
      }
      if (total !== f.attackCount[s][t]) {
        fail(`${tag} sum attackerTypeCount farge ${color} felt ${t}: ${total} != ${f.attackCount[s][t]}`);
      }
    }

    // Brikkevise verdier
    const own = withoutOwn(b, color);
    for (let q = 0; q < 25; q++) {
      const p = b[q];
      const isOwnPiece = p !== 0 && Math.sign(p) === color;
      if (!isOwnPiece) {
        if (f.attacked[s][q] !== 0 || f.potential[s][q] !== 0 || f.latent[s][q] !== 0) {
          fail(`${tag} brikkeverdi skal være 0 på felt ${q} for farge ${color}`);
        }
        continue;
      }
      const abs = Math.abs(p);
      const refAtt = refReach(b, q, abs, color);
      const refPot = refReach(EMPTY_BOARD, q, abs, color);
      const refLat = refReach(own, q, abs, color);
      if (f.attacked[s][q] !== refAtt) fail(`${tag} attacked farge ${color} felt ${q}: ${f.attacked[s][q]} != ${refAtt}`);
      if (f.potential[s][q] !== refPot) fail(`${tag} potential farge ${color} felt ${q}: ${f.potential[s][q]} != ${refPot}`);
      if (f.latent[s][q] !== refLat) fail(`${tag} latent farge ${color} felt ${q}: ${f.latent[s][q]} != ${refLat}`);
      if (f.potential[s][q] < f.attacked[s][q]) fail(`${tag} potential < attacked på felt ${q}`);
      if (f.latent[s][q] < f.attacked[s][q]) fail(`${tag} latent < attacked på felt ${q}`);
      for (const v of [f.attacked[s][q], f.potential[s][q], f.latent[s][q]]) {
        if (v < 0 || v > 16) fail(`${tag} verdi utenfor 0..16 på felt ${q}`);
      }
    }

    // kingNeighbour og pawnPath mot fasit
    const refKing = new Uint8Array(25);
    const refPath = new Uint8Array(25);
    for (let q = 0; q < 25; q++) {
      const p = b[q];
      if (p === 0 || Math.sign(p) !== color) continue;
      for (let t = 0; t < 25; t++) {
        if (Math.abs(p) === PIECE_KING && refHits(b, q, t, PIECE_KING, color)) refKing[t] = 1;
        if (Math.abs(p) === PIECE_PAWN && t % 5 === q % 5 && (Math.floor(t / 5) - Math.floor(q / 5)) * color > 0) {
          refPath[t] = 1;
        }
      }
    }
    for (let t = 0; t < 25; t++) {
      if (f.kingNeighbour[s][t] !== refKing[t]) fail(`${tag} kingNeighbour farge ${color} felt ${t}`);
      if (f.pawnPath[s][t] !== refPath[t]) fail(`${tag} pawnPath farge ${color} felt ${t}`);
    }
  }

  // Mobilitet: ulike målfelter per fra-felt, for både siden i trekket og den andre siden
  for (const color of [1, -1] as const) {
    const s = color === 1 ? 0 : 1;
    const probe: FiveByFiveState = color === st.turn ? st : { ...st, turn: color };
    const moves = generateLegalMoves(probe, false);
    const expected = new Int8Array(25);
    const seen = new Set<number>();
    for (const m of moves) {
      const key = m.from * 25 + m.to;
      if (!seen.has(key)) {
        seen.add(key);
        expected[m.from]++;
      }
    }
    for (let q = 0; q < 25; q++) {
      if (f.mobility[s][q] !== expected[q]) {
        fail(`${tag} mobility farge ${color} felt ${q}: ${f.mobility[s][q]} != ${expected[q]}`);
      }
    }
  }

  // Dominansklasse mot fasit
  for (let t = 0; t < 25; t++) {
    const w = refAttackCount(b, 1, t);
    const bl = refAttackCount(b, -1, t);
    let cls = 0;
    if (w === 0 && bl === 0) cls = 0;
    else if (w > 0 && bl === 0) cls = 1;
    else if (bl > 0 && w === 0) cls = 2;
    else if (w === bl) cls = 3;
    else if (w > bl) cls = 4;
    else cls = 5;
    if (f.dominanceClass[t] !== cls) fail(`${tag} dominanceClass felt ${t}: ${f.dominanceClass[t]} != ${cls}`);
  }
}

/** Del (b): selvspill-fasit. */
function testSelfPlayFasit(count: number, seed: number): RunStats {
  return forEachSelfPlayPosition(seed, count, (st, idx) => checkPosition(st, idx));
}

/** Syntetiske stillinger: én hvit brikke pluss hvit konge, og tilfeldige svarte brikker. */
function testSyntheticLatent(count: number, seed: number): { positions: number; latentChecks: number } {
  const rng = makeLcg(seed);
  let latentChecks = 0;
  for (let i = 0; i < count; i++) {
    const board = new Int8Array(25);
    const free: number[] = [];
    for (let k = 0; k < 25; k++) free.push(k);
    const take = (): number => {
      const j = Math.floor(rng() * free.length);
      const v = free[j];
      free.splice(j, 1);
      return v;
    };
    const wAbs = 1 + Math.floor(rng() * 5); // 1..5, ikke konge
    const wPiece = take();
    board[wPiece] = wAbs;
    const wKing = take();
    board[wKing] = PIECE_KING;
    board[take()] = -PIECE_KING;
    const extra = Math.floor(rng() * 5);
    for (let k = 0; k < extra; k++) board[take()] = -(1 + Math.floor(rng() * 5));

    const st = createInitial5x5State();
    st.board = board;
    st.turn = rng() < 0.5 ? 1 : -1;
    st.positionKey = computePositionKey(board, st.turn);
    st.currentHash = st.positionKey;
    st.repetitionCounts = new Map<string, number>([[st.positionKey, 1]]);

    checkPosition(st, 100000 + i);

    // latent == attacked når kongen ikke ligger i angrepsmengden til brikken
    const f = computeFacts5x5(st);
    const kingHit = refHits(board, wPiece, wKing, wAbs, 1);
    if (!kingHit) {
      latentChecks++;
      if (f.latent[0][wPiece] !== f.attacked[0][wPiece]) {
        fail(`syntetisk ${i}: latent ${f.latent[0][wPiece]} != attacked ${f.attacked[0][wPiece]} når kongen ikke blokkerer`);
      }
    }
  }
  return { positions: count, latentChecks };
}

/** Speiler stillingen: rad r -> 4-r, og fargene byttes. */
function mirrorState(st: FiveByFiveState): FiveByFiveState {
  const board = new Int8Array(25);
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      board[(4 - r) * 5 + c] = -st.board[r * 5 + c];
    }
  }
  return { ...st, board, turn: (-st.turn) as PlayerColor };
}

const mirrorSq = (t: number): number => (4 - Math.floor(t / 5)) * 5 + (t % 5);

/** Del (c): symmetri. Hvit i original = svart i speilet, med feltene speilet. */
function testSymmetry(count: number, seed: number): RunStats {
  const names = [
    'attackCount',
    'potential',
    'attacked',
    'latent',
    'mobility',
    'kingNeighbour',
    'pawnPath',
    ...[0, 1, 2, 3, 4, 5].map((k) => `attackerTypeCount type ${k}`),
  ];
  const series = (f: Facts5x5, s: number): ArrayLike<number>[] => [
    f.attackCount[s],
    f.potential[s],
    f.attacked[s],
    f.latent[s],
    f.mobility[s],
    f.kingNeighbour[s],
    f.pawnPath[s],
    ...f.attackerTypeCount[s],
  ];
  const swap: number[] = [0, 2, 1, 3, 5, 4];
  return forEachSelfPlayPosition(seed, count, (st, idx) => {
    const m = mirrorState(st);
    const fo = computeFacts5x5(st);
    const fm = computeFacts5x5(m);
    for (let s = 0; s < 2; s++) {
      const orig = series(fo, s);
      const mir = series(fm, 1 - s);
      for (let k = 0; k < names.length; k++) {
        for (let t = 0; t < 25; t++) {
          if (orig[k][t] !== mir[k][mirrorSq(t)]) {
            fail(`symmetri stilling ${idx}: ${names[k]} side ${s} felt ${t}: ${orig[k][t]} != ${mir[k][mirrorSq(t)]}`);
          }
        }
      }
    }
    for (let t = 0; t < 25; t++) {
      if (fm.dominanceClass[mirrorSq(t)] !== swap[fo.dominanceClass[t]]) {
        fail(`symmetri stilling ${idx}: dominanceClass felt ${t}`);
      }
    }
  });
}

function main(): void {
  const handStart = failures.length;
  const handCount = testHandPositions();
  const handFail = failures.length - handStart;
  console.log(`(a) Håndlagde stillinger: ${handCount} stillinger, ${handFail} avvik`);

  const fasitStart = failures.length;
  const fasit = testSelfPlayFasit(10000, 20261119);
  const fasitFail = failures.length - fasitStart;
  console.log(`(b) Selvspill-fasit: ${fasit.positions} stillinger fra ${fasit.games} partier, ${fasitFail} avvik`);

  const synStart = failures.length;
  const syn = testSyntheticLatent(2000, 777);
  const synFail = failures.length - synStart;
  console.log(
    `(b2) Syntetiske stillinger: ${syn.positions} stillinger, latent==attacked kontrollert i ${syn.latentChecks}, ${synFail} avvik`
  );

  const symStart = failures.length;
  const sym = testSymmetry(2000, 4242);
  const symFail = failures.length - symStart;
  console.log(`(c) Symmetri: ${sym.positions} stillinger fra ${sym.games} partier, ${symFail} avvik`);

  if (failures.length > 0) {
    console.log(`FEIL: ${failures.length} avvik totalt. Første:`);
    for (const line of failures.slice(0, 30)) console.log(`  ${line}`);
    process.exit(1);
  }
  console.log('OK');
}

main();
