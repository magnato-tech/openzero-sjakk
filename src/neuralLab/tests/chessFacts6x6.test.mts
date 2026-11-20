/**
 * Tester for src/neuralLab/chessFacts6x6.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/chessFacts6x6.test.mts
 *
 * Del (a): 12 håndlagde stillinger med forventede verdier regnet for hånd. Stilling 11 og 12 har
 *          ingen konger, så mobility er 0 der og ikke sjekket.
 * Del (b): uavhengig fasit på selvspill (tilfeldige lovlige trekk, egen LCG-frø) og syntetiske
 *          stillinger. Fasiten er skrevet på en annen måte: den går fra målfeltet og sjekker
 *          geometri og klar bane for hvert felt, i stedet for å gå ut fra brikken.
 * Del (c): symmetri. Speilet stilling (rad r -> 5-r, farger byttet) gir speilede fakta.
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import {
  PIECE_BISHOP,
  PIECE_KING,
  PIECE_KNIGHT,
  PIECE_PAWN,
  PIECE_QUEEN,
  PIECE_ROOK,
  PlayerColor,
} from '../fiveByFiveEngine';
import {
  applyMove6x6,
  computePositionKey6x6,
  createInitial6x6State,
  generateLegalMoves6x6,
  isSquareAttacked6x6,
  State6x6,
} from '../multiBoardTransferEngine';
import { computeFacts6x6, Facts6x6 } from '../chessFacts6x6';

const N = 6;
const SQ = 36;

const failures: string[] = [];

function fail(msg: string): void {
  failures.push(msg);
}

function expectEq(label: string, actual: number, expected: number): void {
  if (actual !== expected) fail(`${label}: fikk ${actual}, forventet ${expected}`);
}

/** Feltindeks fra algebraisk navn, f.eks. 'c3' -> 2*6+2. Samme indeksering som motoren. */
const sq = (name: string): number => (Number(name[1]) - 1) * N + (name.charCodeAt(0) - 97);

function sum(arr: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s;
}

/** Bygger en stilling med bare de oppgitte brikkene. Verdier: +kode hvit, -kode svart. */
function makeState(pieces: [string, number][], turn: PlayerColor = 1): State6x6 {
  const st = createInitial6x6State();
  st.board.fill(0);
  for (const [name, p] of pieces) st.board[sq(name)] = p;
  st.turn = turn;
  st.positionKey = computePositionKey6x6(st.board, turn);
  st.repetitionCounts = new Map<string, number>([[st.positionKey, 1]]);
  st.prevPositionRepeated = false;
  st.isTerminal = false;
  st.terminationReason = 'ongoing';
  st.terminalWinner = null;
  st.plyCount = 0;
  st.halfmoveClock = 0;
  return st;
}

type Ex = (label: string, actual: number, expected: number) => void;

/** Del (a): 12 håndlagde stillinger. */
function testHandPositions(): number {
  let n = 0;
  const run = (name: string, st: State6x6, checks: (f: Facts6x6, ex: Ex) => void): void => {
    n++;
    const f = computeFacts6x6(st);
    checks(f, (label, actual, expected) => expectEq(`[${name}] ${label}`, actual, expected));
  };

  // 1. Startstillingen. Hvit: 6 bønder med ett trekk hver, springer b1 med a3 og c3. Svart speiler.
  // a3 angripes av hvit springer b1 og bonde b2 (2), og av ingen svart brikke.
  // Tårn a1: a2 og b1 er egne brikker (2 angrep). Potensial på tomt brett: a2-a6 og b1-f1 (10).
  // Latent: a2-a5 (a5 er svart bonde) og b1-f1 (9). Springer b1 angriper d2, a3, c3 (3).
  run('1 startstilling', createInitial6x6State(), (f, ex) => {
    ex('attackCount hvit a3', f.attackCount[0][sq('a3')], 2);
    ex('attackCount svart a3', f.attackCount[1][sq('a3')], 0);
    ex('dominans a3', f.dominanceClass[sq('a3')], 1);
    // Hver av 6 hvite bønder har 1 trekk, springer b1 har 2 (a3, c3). Samme for svart.
    ex('mobilitet hvit sum', sum(f.mobility[0]), 8);
    ex('mobilitet svart sum', sum(f.mobility[1]), 8);
    ex('mobilitet springer b1', f.mobility[0][sq('b1')], 2);
    ex('mobilitet bonde a2', f.mobility[0][sq('a2')], 1);
    ex('potential tårn a1', f.potential[0][sq('a1')], 10);
    ex('angrepet tårn a1', f.attacked[0][sq('a1')], 2);
    ex('latent tårn a1', f.latent[0][sq('a1')], 9);
    ex('potential springer b1', f.potential[0][sq('b1')], 3);
    ex('angrepet springer b1', f.attacked[0][sq('b1')], 3);
    // Hver av 6 hvite bønder har 4 felt (rad 2-5) foran seg. Samme for svart.
    ex('pawnPath hvit sum', sum(f.pawnPath[0]), 24);
    ex('pawnPath svart sum', sum(f.pawnPath[1]), 24);
    // Kongen e1 har naboene d1, f1, d2, e2, f2. Svart konge e6 har 5 tilsvarende.
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 5);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 5);
  });

  // 2. To konger. Hvit konge e1 har 5 lovlige trekk (d1, f1, d2, e2, f2). Svart konge e6 har 5
  // (d6, f6, d5, e5, f5). Kontrollfeltene er disjunkte, så d1 og e2 får klasse 1 og d5 og e5 klasse 2.
  run('2 to konger', makeState([['e1', PIECE_KING], ['e6', -PIECE_KING]]), (f, ex) => {
    ex('mobilitet hvit sum', sum(f.mobility[0]), 5);
    ex('mobilitet svart sum', sum(f.mobility[1]), 5);
    ex('potential konge e1', f.potential[0][sq('e1')], 5);
    ex('angrepet konge e1', f.attacked[0][sq('e1')], 5);
    ex('latent konge e1', f.latent[0][sq('e1')], 5);
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 5);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 5);
    ex('dominans d1', f.dominanceClass[sq('d1')], 1);
    ex('dominans d2', f.dominanceClass[sq('d2')], 1);
    ex('dominans e2', f.dominanceClass[sq('e2')], 1);
    ex('dominans d5', f.dominanceClass[sq('d5')], 2);
    ex('dominans e5', f.dominanceClass[sq('e5')], 2);
    ex('dominans c3', f.dominanceClass[sq('c3')], 0);
    ex('dominans e3', f.dominanceClass[sq('e3')], 0);
  });

  // 3. Røntgen: tårn a1 bak egen bonde a3. Angrep: a2, a3 (stopper) og b1, c1, d1, e1 (stopper ved
  // egen konge) = 6. Latent fjerner bonde og konge: a2-a6 og b1-f1 = 10. Potensial = 10.
  // Bonden a3 angriper bare b4 (1). Konge e1 gir 5 trekk, tårnet 4 (a2, b1, c1, d1), bonden 1 (a4).
  run(
    '3 tårn bak bonde',
    makeState([['e1', PIECE_KING], ['a1', PIECE_ROOK], ['a3', PIECE_PAWN], ['e6', -PIECE_KING]]),
    (f, ex) => {
      ex('angrepet tårn a1', f.attacked[0][sq('a1')], 6);
      ex('latent tårn a1', f.latent[0][sq('a1')], 10);
      ex('potential tårn a1', f.potential[0][sq('a1')], 10);
      ex('bonde a3 angrepet', f.attacked[0][sq('a3')], 1);
      ex('bonde a3 latent', f.latent[0][sq('a3')], 1);
      ex('bonde a3 potential', f.potential[0][sq('a3')], 1);
      ex('attackCount a2', f.attackCount[0][sq('a2')], 1);
      ex('attackCount b4', f.attackCount[0][sq('b4')], 1);
      ex('mobilitet tårn a1', f.mobility[0][sq('a1')], 4);
      ex('mobilitet hvit sum', sum(f.mobility[0]), 10);
      ex('mobilitet svart sum', sum(f.mobility[1]), 5);
    }
  );

  // 4. Tårn a1 innestengt av egen bonde a2 og egen springer b1. Angrep bare a2 og b1 = 2.
  // Latent fjerner egne brikker og gir 10. Springeren b1 angriper d2, a3, c3 = 3 (ingen blokkering).
  // Hvit mobilitet: tårn 0, bonde a2 1 (a3), springer b1 3, konge e1 5 = 9.
  run(
    '4 blokkert tårn',
    makeState([
      ['e1', PIECE_KING],
      ['a1', PIECE_ROOK],
      ['a2', PIECE_PAWN],
      ['b1', PIECE_KNIGHT],
      ['e6', -PIECE_KING],
    ]),
    (f, ex) => {
      ex('angrepet tårn a1', f.attacked[0][sq('a1')], 2);
      ex('potential tårn a1', f.potential[0][sq('a1')], 10);
      ex('latent tårn a1', f.latent[0][sq('a1')], 10);
      ex('springer b1 angrepet', f.attacked[0][sq('b1')], 3);
      ex('springer b1 potential', f.potential[0][sq('b1')], 3);
      ex('attackCount a2', f.attackCount[0][sq('a2')], 1);
      ex('attackCount b1', f.attackCount[0][sq('b1')], 1);
      ex('mobilitet tårn a1', f.mobility[0][sq('a1')], 0);
      ex('mobilitet hvit sum', sum(f.mobility[0]), 9);
    }
  );

  // 5. Løper c1 med egne bønder på b2 og d2 (blokkerer begge diagonaler). Angrep 2, potensial 5.
  // Latent fjerner egne bønder og gir b2, a3 og d2, e3, f4 = 5. Konge e1 angriper d2, så d2 har 2 angrep.
  // Hvit mobilitet: løper 0, bønder b2 og d2 1 hver (b3, d3), konge e1 4 (d1, f1, e2, f2) = 6.
  run(
    '5 løper blokkert av egne',
    makeState([
      ['e1', PIECE_KING],
      ['c1', PIECE_BISHOP],
      ['b2', PIECE_PAWN],
      ['d2', PIECE_PAWN],
      ['e6', -PIECE_KING],
    ]),
    (f, ex) => {
      ex('angrepet løper c1', f.attacked[0][sq('c1')], 2);
      ex('potential løper c1', f.potential[0][sq('c1')], 5);
      ex('latent løper c1', f.latent[0][sq('c1')], 5);
      ex('attackCount d2', f.attackCount[0][sq('d2')], 2);
      ex('attackCount b2', f.attackCount[0][sq('b2')], 1);
      ex('mobilitet løper c1', f.mobility[0][sq('c1')], 0);
      ex('mobilitet hvit sum', sum(f.mobility[0]), 6);
    }
  );

  // 6. Løper c3 med svarte bønder på b4 og d4. Løperen stopper ved begge og teller dem med:
  // b4 og d4 (2) + a1, b2 (2) + d2, e1 (2) = 6. Potensial på tomt brett: a5, b4 og d4, e5, f6 og
  // a1, b2 og d2, e1 = 9. Svarte bønder angriper c3 begge (2). Hvit konge e1 står på e1 (egen rute).
  // Mobilitet: løper b4, d4 (fangst), b2, a1, d2 = 5. Konge e1 = 5. Svart: bønder b4 og d4 har
  // 2 hver (fremover og fangst på c3), konge e6 har 5. Svart sum 9.
  run(
    '6 løper blokkert av motstander',
    makeState([
      ['c3', PIECE_BISHOP],
      ['b4', -PIECE_PAWN],
      ['d4', -PIECE_PAWN],
      ['e1', PIECE_KING],
      ['e6', -PIECE_KING],
    ]),
    (f, ex) => {
      ex('angrepet løper c3', f.attacked[0][sq('c3')], 6);
      ex('potential løper c3', f.potential[0][sq('c3')], 9);
      ex('latent løper c3', f.latent[0][sq('c3')], 6);
      ex('attackCount svart c3', f.attackCount[1][sq('c3')], 2);
      ex('potential svart bonde b4', f.potential[1][sq('b4')], 2);
      ex('potential svart bonde d4', f.potential[1][sq('d4')], 2);
      ex('mobilitet løper c3', f.mobility[0][sq('c3')], 5);
      ex('mobilitet hvit sum', sum(f.mobility[0]), 10);
      ex('mobilitet bonde b4', f.mobility[1][sq('b4')], 2);
      ex('mobilitet svart sum', sum(f.mobility[1]), 9);
    }
  );

  // 7. Springer a1 i hjørnet: c2 og b3. Potensial = angrepet = latent = 2.
  run(
    '7 springer i hjørne',
    makeState([
      ['a1', PIECE_KNIGHT],
      ['e1', PIECE_KING],
      ['e6', -PIECE_KING],
    ]),
    (f, ex) => {
      ex('potensial springer a1', f.potential[0][sq('a1')], 2);
      ex('angrepet springer a1', f.attacked[0][sq('a1')], 2);
      ex('latent springer a1', f.latent[0][sq('a1')], 2);
      ex('mobilitet springer a1', f.mobility[0][sq('a1')], 2);
      ex('attackCount c2', f.attackCount[0][sq('c2')], 1);
    }
  );

  // 8. Springer c3 i midten: b1, d1, a2, e2, a4, e4, b5, d5 = 8 (maks for springer).
  run(
    '8 springer i midten',
    makeState([
      ['c3', PIECE_KNIGHT],
      ['e1', PIECE_KING],
      ['e6', -PIECE_KING],
    ]),
    (f, ex) => {
      ex('potential springer c3', f.potential[0][sq('c3')], 8);
      ex('angrepet springer c3', f.attacked[0][sq('c3')], 8);
      ex('latent springer c3', f.latent[0][sq('c3')], 8);
      ex('mobilitet springer c3', f.mobility[0][sq('c3')], 8);
      ex('attackCount b5', f.attackCount[0][sq('b5')], 1);
    }
  );

  // 9. Hvit bonde d5 nær forvandling. Feltet foran er d6 (rad 5, siste rad). Ingen felt videre.
  // Bonden angriper c6 og e6 (2). Svart konge a6 har naboene a5, b5, b6 (3). Forvandling gir
  // 4 trekk til samme felt, men mobilitet teller ulike målfelter, så 1.
  run('9 bonde nær forvandling', makeState([['d5', PIECE_PAWN], ['e1', PIECE_KING], ['a6', -PIECE_KING]]), (f, ex) => {
    ex('pawnPath hvit sum', sum(f.pawnPath[0]), 1);
    ex('pawnPath hvit d6', f.pawnPath[0][sq('d6')], 1);
    ex('pawnPath hvit d5 (egen rute)', f.pawnPath[0][sq('d5')], 0);
    ex('angrepet bonde d5', f.attacked[0][sq('d5')], 2);
    ex('potential bonde d5', f.potential[0][sq('d5')], 2);
    ex('latent bonde d5', f.latent[0][sq('d5')], 2);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 3);
    ex('mobilitet bonde d5', f.mobility[0][sq('d5')], 1);
  });

  // 10. Hvit konge a1 i hjørnet: naboene a2, b1, b2 = 3.
  run('10 konge i hjørne', makeState([['a1', PIECE_KING], ['e6', -PIECE_KING]]), (f, ex) => {
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 3);
    ex('kongenabo a2', f.kingNeighbour[0][sq('a2')], 1);
    ex('kongenabo b1', f.kingNeighbour[0][sq('b1')], 1);
    ex('kongenabo b2', f.kingNeighbour[0][sq('b2')], 1);
    ex('kongenabo a1 (egen rute)', f.kingNeighbour[0][sq('a1')], 0);
    ex('potential konge a1', f.potential[0][sq('a1')], 3);
    ex('angrepet konge a1', f.attacked[0][sq('a1')], 3);
    ex('latent konge a1', f.latent[0][sq('a1')], 3);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 3);
    ex('mobilitet svart sum', sum(f.mobility[1]), 5);
  });

  // 11. Dominans uten konger (mobilitet ikke sjekket). Hvit tårn a1 og løper c3. Svart springer e4 og
  // tårn f1. Klasser: f6 = 5 (hvit 1, svart 2), e1 = 4 (hvit 2, svart 1), a1 = 3 (1 og 1),
  // d2 = 3 (1 og 1), f2 = 2 (bare svart, 2), c2 = 0 (ingen), a2 = 1 (bare hvit), f1 = 1 (bare hvit).
  run(
    '11 dominans 0-5',
    makeState([
      ['a1', PIECE_ROOK],
      ['c3', PIECE_BISHOP],
      ['e4', -PIECE_KNIGHT],
      ['f1', -PIECE_ROOK],
    ]),
    (f, ex) => {
      ex('dominans f6 (klasse 5)', f.dominanceClass[sq('f6')], 5);
      ex('dominans e1 (klasse 4)', f.dominanceClass[sq('e1')], 4);
      ex('dominans a1 (klasse 3)', f.dominanceClass[sq('a1')], 3);
      ex('dominans d2 (klasse 3)', f.dominanceClass[sq('d2')], 3);
      ex('dominans f2 (klasse 2)', f.dominanceClass[sq('f2')], 2);
      ex('dominans c2 (klasse 0)', f.dominanceClass[sq('c2')], 0);
      ex('dominans a2 (klasse 1)', f.dominanceClass[sq('a2')], 1);
      ex('dominans f1 (klasse 1)', f.dominanceClass[sq('f1')], 1);
      ex('attackCount hvit e1', f.attackCount[0][sq('e1')], 2);
      ex('attackCount svart e1', f.attackCount[1][sq('e1')], 1);
      ex('attackCount svart f6', f.attackCount[1][sq('f6')], 2);
    }
  );

  // 12. Angripertyper (ingen konger). Hvit bonde d4 angriper c5 og e5. Svart dronning e5 angriper d4
  // (diagonalt). Hvit tårn a3 går langs rad 3 og når c3. Hvit tårn c1 går langs kolonne c og når
  // c3 og c5 (c2, c3, c4 tomme). Dermed: c3 har 2 fra tårn, c5 har 1 fra bonde og 1 fra tårn.
  run(
    '12 angripertyper',
    makeState([
      ['d4', PIECE_PAWN],
      ['e5', -PIECE_QUEEN],
      ['a3', PIECE_ROOK],
      ['c1', PIECE_ROOK],
    ]),
    (f, ex) => {
      ex('typeCount hvit bonde e5', f.attackerTypeCount[0][0][sq('e5')], 1);
      ex('typeCount hvit dronning e5', f.attackerTypeCount[0][4][sq('e5')], 0);
      ex('typeCount hvit bonde c5', f.attackerTypeCount[0][0][sq('c5')], 1);
      ex('typeCount hvit tårn c5', f.attackerTypeCount[0][3][sq('c5')], 1);
      ex('typeCount tårn c3', f.attackerTypeCount[0][3][sq('c3')], 2);
      ex('typeCount løper c3', f.attackerTypeCount[0][2][sq('c3')], 0);
      ex('attackCount c3', f.attackCount[0][sq('c3')], 2);
      ex('typeCount svart dronning d4', f.attackerTypeCount[1][4][sq('d4')], 1);
      ex('typeCount svart bonde d4', f.attackerTypeCount[1][0][sq('d4')], 0);
    }
  );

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
  terminal: number;
}

/** Spiller tilfeldige lovlige partier fra startstillingen og kaller `visit` på hver stilling. */
function forEachSelfPlayPosition(
  seed: number,
  count: number,
  visit: (st: State6x6, idx: number) => void
): RunStats {
  const rng = makeLcg(seed);
  let visited = 0;
  let games = 0;
  let terminal = 0;
  while (visited < count) {
    let st = createInitial6x6State();
    games++;
    for (let ply = 0; ply < 400 && visited < count; ply++) {
      visit(st, visited);
      visited++;
      if (st.isTerminal) {
        terminal++;
        break;
      }
      const legal = generateLegalMoves6x6(st);
      if (legal.length === 0) break;
      st = applyMove6x6(st, legal[Math.floor(rng() * legal.length)]);
    }
  }
  return { positions: visited, games, terminal };
}

/** Sann hvis brikken `abs` i farge `color` på `from` angriper feltet `to` på `board`. Skrevet fra målfeltet. */
function refHits(board: ArrayLike<number>, from: number, to: number, abs: number, color: number): boolean {
  if (from === to) return false;
  const fr = Math.floor(from / N);
  const fc = from % N;
  const tr = Math.floor(to / N);
  const tc = to % N;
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
    if (board[r * N + c] !== 0) return false;
    r += sr;
    c += sc;
  }
  return true;
}

/** Antall brikker av farge `color` som angriper feltet `t`. */
function refAttackCount(board: ArrayLike<number>, color: number, t: number): number {
  let n = 0;
  for (let q = 0; q < SQ; q++) {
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
  const tr = Math.floor(t / N);
  const tc = t % N;
  const inside = (r: number, c: number): boolean => r >= 0 && r < N && c >= 0 && c < N;
  // Brikketypen på (r,c) hvis den er av farge `color`, ellers 0 (også utenfor brettet)
  const ownAt = (r: number, c: number): number => {
    if (!inside(r, c)) return 0;
    const p = board[r * N + c];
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
    while (inside(r, c) && board[r * N + c] === 0) {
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
    while (inside(r, c) && board[r * N + c] === 0) {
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
  for (let t = 0; t < SQ; t++) {
    if (refHits(board, q, t, abs, color)) n++;
  }
  return n;
}

/** Kopi av brettet der alle brikker av farge `color` er fjernet. */
function withoutOwn(board: Int8Array, color: number): Int8Array {
  const out = new Int8Array(SQ);
  for (let q = 0; q < SQ; q++) {
    if (board[q] !== 0 && Math.sign(board[q]) !== color) out[q] = board[q];
  }
  return out;
}

const EMPTY_BOARD = new Int8Array(SQ);

/** Sjekker alle fakta for én stilling mot fasiten. Hver avvik legges i `failures`. */
function checkPosition(st: State6x6, idx: number): void {
  const f = computeFacts6x6(st);
  const b = st.board;
  const tag = `stilling ${idx}`;

  for (const color of [1, -1]) {
    const s = color === 1 ? 0 : 1;

    // attackCount per felt, og sjekk mot motorens isSquareAttacked6x6
    for (let t = 0; t < SQ; t++) {
      const ref = refAttackCount(b, color, t);
      if (f.attackCount[s][t] !== ref) {
        fail(`${tag} attackCount farge ${color} felt ${t}: ${f.attackCount[s][t]} != ${ref}`);
      }
      const engine = isSquareAttacked6x6(b, t, color as PlayerColor);
      if ((f.attackCount[s][t] > 0) !== engine) {
        fail(`${tag} attackCount>0 stemmer ikke med isSquareAttacked6x6, farge ${color} felt ${t}`);
      }
      if (f.attackCount[s][t] < 0 || f.attackCount[s][t] > SQ) fail(`${tag} attackCount utenfor 0..36`);
    }

    // attackerTypeCount: summen over typer er attackCount, og hver type er lik uavhengig fasit
    for (let t = 0; t < SQ; t++) {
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
    for (let q = 0; q < SQ; q++) {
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
        if (v < 0 || v > 20) fail(`${tag} verdi utenfor 0..20 på felt ${q}`);
      }
    }

    // kingNeighbour og pawnPath mot fasit
    const refKing = new Uint8Array(SQ);
    const refPath = new Uint8Array(SQ);
    for (let q = 0; q < SQ; q++) {
      const p = b[q];
      if (p === 0 || Math.sign(p) !== color) continue;
      for (let t = 0; t < SQ; t++) {
        if (Math.abs(p) === PIECE_KING && refHits(b, q, t, PIECE_KING, color)) refKing[t] = 1;
        if (
          Math.abs(p) === PIECE_PAWN &&
          t % N === q % N &&
          (Math.floor(t / N) - Math.floor(q / N)) * color > 0
        ) {
          refPath[t] = 1;
        }
      }
    }
    for (let t = 0; t < SQ; t++) {
      if (f.kingNeighbour[s][t] !== refKing[t]) fail(`${tag} kingNeighbour farge ${color} felt ${t}`);
      if (f.pawnPath[s][t] !== refPath[t]) fail(`${tag} pawnPath farge ${color} felt ${t}`);
    }
  }

  // Mobilitet: ulike målfelter per fra-felt, for både siden i trekket og den andre siden.
  // Ved terminal stilling er forventet 0 for begge sider (samme regel som i motoren).
  for (const color of [1, -1] as const) {
    const s = color === 1 ? 0 : 1;
    const expected = new Int8Array(SQ);
    if (!st.isTerminal) {
      const probe: State6x6 = color === st.turn ? st : { ...st, turn: color };
      const moves = generateLegalMoves6x6(probe);
      const seen = new Set<number>();
      for (const m of moves) {
        const key = m.from * SQ + m.to;
        if (!seen.has(key)) {
          seen.add(key);
          expected[m.from]++;
        }
      }
    }
    for (let q = 0; q < SQ; q++) {
      if (f.mobility[s][q] !== expected[q]) {
        fail(`${tag} mobility farge ${color} felt ${q}: ${f.mobility[s][q]} != ${expected[q]}`);
      }
    }
  }

  // Dominansklasse mot fasit
  for (let t = 0; t < SQ; t++) {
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

/** Del (b): selvspill-fasit. Teller også terminale stillinger og største observerte verdier. */
function testSelfPlayFasit(count: number, seed: number): RunStats & { maxPotential: number; maxMobility: number } {
  let maxPotential = 0;
  let maxMobility = 0;
  const stats = forEachSelfPlayPosition(seed, count, (st, idx) => {
    checkPosition(st, idx);
    const f = computeFacts6x6(st);
    for (let s = 0; s < 2; s++) {
      for (let q = 0; q < SQ; q++) {
        if (f.potential[s][q] > maxPotential) maxPotential = f.potential[s][q];
        if (f.mobility[s][q] > maxMobility) maxMobility = f.mobility[s][q];
      }
    }
  });
  return { ...stats, maxPotential, maxMobility };
}

/** Syntetiske stillinger: én hvit brikke pluss hvit konge, svart konge og tilfeldige svarte brikker. */
function testSyntheticLatent(count: number, seed: number): { positions: number; latentChecks: number } {
  const rng = makeLcg(seed);
  let latentChecks = 0;
  for (let i = 0; i < count; i++) {
    const board = new Int8Array(SQ);
    const free: number[] = [];
    for (let k = 0; k < SQ; k++) free.push(k);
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

    const turn: PlayerColor = rng() < 0.5 ? 1 : -1;
    const st = createInitial6x6State();
    st.board = board;
    st.turn = turn;
    st.positionKey = computePositionKey6x6(board, turn);
    st.repetitionCounts = new Map<string, number>([[st.positionKey, 1]]);
    st.isTerminal = false;
    st.terminationReason = 'ongoing';
    st.terminalWinner = null;

    checkPosition(st, 100000 + i);

    // latent == attacked når kongen ikke ligger i angrepsmengden til brikken
    const f = computeFacts6x6(st);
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

/** Speiler stillingen: rad r -> 5-r, og fargene byttes. */
function mirrorState(st: State6x6): State6x6 {
  const board = new Int8Array(SQ);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      board[(N - 1 - r) * N + c] = -st.board[r * N + c];
    }
  }
  return { ...st, board, turn: (-st.turn) as PlayerColor };
}

const mirrorSq = (t: number): number => (N - 1 - Math.floor(t / N)) * N + (t % N);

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
  const series = (f: Facts6x6, s: number): ArrayLike<number>[] => [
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
    const fo = computeFacts6x6(st);
    const fm = computeFacts6x6(m);
    for (let s = 0; s < 2; s++) {
      const orig = series(fo, s);
      const mir = series(fm, 1 - s);
      for (let k = 0; k < names.length; k++) {
        for (let t = 0; t < SQ; t++) {
          if (orig[k][t] !== mir[k][mirrorSq(t)]) {
            fail(`symmetri stilling ${idx}: ${names[k]} side ${s} felt ${t}: ${orig[k][t]} != ${mir[k][mirrorSq(t)]}`);
          }
        }
      }
    }
    for (let t = 0; t < SQ; t++) {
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
  console.log(
    `(b) Selvspill-fasit: ${fasit.positions} stillinger fra ${fasit.games} partier (${fasit.terminal} terminale), ${fasitFail} avvik`
  );
  console.log(`    største observerte potensial ${fasit.maxPotential}, største mobilitet ${fasit.maxMobility}`);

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
