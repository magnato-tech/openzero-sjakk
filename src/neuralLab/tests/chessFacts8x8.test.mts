/**
 * Tester for src/neuralLab/chessFacts8x8.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/chessFacts8x8.test.mts
 *
 * Del (a): 12 håndregnede stillinger (FEN) med forventede verdier regnet for hånd, pluss en
 *          sluttstilling (matt) der mobilitet skal være 0 for begge sider.
 * Del (b): uavhengig fasit på 5 000 stillinger fra tilfeldig selvspill med chess.js (egen LCG):
 *          attackCount og attackerTypeCount mot chess.attackers(sq, color), attacked mot
 *          motsatt retning av samme kall, potential mot en brute-force-referanse på tomt brett,
 *          latent mot brute-force med egne brikker fjernet, mobilitet mot chess.moves({verbose})
 *          for siden i trekket og for den andre siden via FEN-kopi, og dominansklasser.
 *          I samme løkke: computeFacts8x8FromBoard gir like geometrifakta, og en mobilitetsforskjell
 *          finnes bare der rokade, en passant eller historikkbaserte remis kan gjøre utslag.
 * Del (c): symmetri. Speilet stilling (rad r -> 7-r, farger byttet, rokade og en passant speilet)
 *          gir speilede fakta, og dominansklassene byttes 1<->2 og 4<->5.
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { Chess, type Color, type Square } from 'chess.js';
import {
  computeFacts8x8,
  computeFacts8x8FromBoard,
  createFacts8x8,
  Facts8x8,
  fenFromBoard8x8,
} from '../chessFacts8x8';

const N = 8;
const SQ = 64;
const DOM_MIRROR = [0, 2, 1, 3, 5, 4];

const failures: string[] = [];

function fail(msg: string): void {
  failures.push(msg);
}

type Ex = (label: string, actual: number, expected: number) => void;

function expectEq(label: string, actual: number, expected: number): void {
  if (actual !== expected) fail(`${label}: fikk ${actual}, forventet ${expected}`);
}

/** Feltindeks fra algebraisk navn, f.eks. 'c3' -> 2*8+2. Samme indeksering som motoren. */
function sqOf(name: string): number {
  return (Number(name[1]) - 1) * N + (name.charCodeAt(0) - 97);
}

/** Algebraisk navn fra feltindeks. */
function nameOf(sq: number): Square {
  return (String.fromCharCode(97 + (sq % N)) + String(Math.floor(sq / N) + 1)) as Square;
}

function sum(arr: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s;
}

/** Tilfeldig tall i [0, 1) fra en enkel LCG med fast frø. Ikke Math.random. */
function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Brettet fra chess.js, skrevet av testen selv. 1..6 = bonde..konge, hvit positiv, svart negativ.
const TYPE_CODE: Record<string, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
const TYPE_INDEX: Record<string, number> = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };

function boardFromChess(chess: Chess): Int8Array {
  const out = new Int8Array(SQ);
  for (let sq = 0; sq < SQ; sq++) {
    const piece = chess.get(nameOf(sq));
    if (!piece) continue;
    const code = TYPE_CODE[piece.type];
    out[sq] = piece.color === 'w' ? code : -code;
  }
  return out;
}

/** Brute-force: kan brikken (abs, color) på `from` nå `to` på `board`? Startfeltet sjekkes ikke. */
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
  if (abs === 1) return dr === color && adc === 1; // bonde: ett steg fremover diagonalt
  if (abs === 2) return (adr === 1 && adc === 2) || (adr === 2 && adc === 1);
  if (abs === 6) return adr <= 1 && adc <= 1;
  const straight = dr === 0 || dc === 0;
  const diagonal = adr === adc;
  const clear = (): boolean => {
    const sr = Math.sign(dr);
    const sc = Math.sign(dc);
    let r = fr + sr;
    let c = fc + sc;
    while (r !== tr || c !== tc) {
      if (board[r * N + c] !== 0) return false;
      r += sr;
      c += sc;
    }
    return true;
  };
  if (abs === 4) return straight && clear();
  if (abs === 3) return diagonal && clear();
  if (abs === 5) return (straight || diagonal) && clear();
  return false;
}

/** Brute-force: antall felter brikken på `q` når, på `board`. */
function refReach(board: ArrayLike<number>, q: number, abs: number, color: number): number {
  let n = 0;
  for (let t = 0; t < SQ; t++) if (refHits(board, q, t, abs, color)) n++;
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

/** Stillingen med `turn` satt til `color`, en passant satt til `-`, rokaderettighetene beholdt. */
function sideToMoveCopy(chess: Chess, color: Color): Chess {
  const parts = chess.fen().split(' ');
  parts[1] = color;
  parts[3] = '-';
  return new Chess(parts.join(' '));
}

/** Mobilitet for begge sider: ulike målfelt per fra-felt blant lovlige trekk. Terminal gir 0. */
function refMobility(chess: Chess): [Int8Array, Int8Array] {
  const out: [Int8Array, Int8Array] = [new Int8Array(SQ), new Int8Array(SQ)];
  if (chess.isGameOver()) return out;
  for (const color of ['w', 'b'] as const) {
    const probe = color === chess.turn() ? chess : sideToMoveCopy(chess, color);
    const seen = new Set<number>();
    for (const m of probe.moves({ verbose: true })) {
      if (m.captured === 'k') continue; // bare i kopi av ulovlig stilling, se computeFacts8x8
      const from = sqOf(m.from);
      const key = from * SQ + sqOf(m.to);
      if (!seen.has(key)) {
        seen.add(key);
        out[color === 'w' ? 0 : 1][from]++;
      }
    }
  }
  return out;
}

// ---------- Del (a): håndregnede stillinger ----------

function testHandPositions(): number {
  let n = 0;
  const run = (name: string, fen: string, checks: (f: Facts8x8, ex: Ex, chess: Chess) => void): void => {
    n++;
    const chess = new Chess(fen);
    const f = computeFacts8x8(chess);
    checks(f, (label, actual, expected) => expectEq(`[${name}] ${label}`, actual, expected), chess);
  };

  // 1. Startstilling. Hvit: 8 bønder med 2 trekk hver, springer b1 med a3 og c3, springer g1 med f3 og h3.
  // Mobilitet hver side: 16 + 4 = 20. f3 angripes av g2-bonde, e2-bonde og springer g1 (3).
  // a3 angripes av b2-bonde og springer b1 (2). Tårn a1: a2 og b1 er egne brikker (2 angrep).
  // Potensial på tomt brett: a2-a8 og b1-h1 = 14. Latent: a2-a7 (a7 er svart bonde, 6) og b1-h1 (7) = 13.
  // Bønder har 6 felt foran seg hver, så pawnPath er 48 per side.
  run('1 startstilling', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', (f, ex) => {
    ex('attackCount hvit f3', f.attackCount[0][sqOf('f3')], 3);
    ex('attackerTypeCount hvit bonde f3', f.attackerTypeCount[0][0][sqOf('f3')], 2);
    ex('attackerTypeCount hvit springer f3', f.attackerTypeCount[0][1][sqOf('f3')], 1);
    ex('attackCount hvit a3', f.attackCount[0][sqOf('a3')], 2);
    ex('attackCount svart a3', f.attackCount[1][sqOf('a3')], 0);
    ex('dominans a3 (klasse 1)', f.dominanceClass[sqOf('a3')], 1);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 20);
    ex('mobilitet svart sum', sum(f.mobility[1]), 20);
    ex('mobilitet springer b1', f.mobility[0][sqOf('b1')], 2);
    ex('mobilitet bonde a2', f.mobility[0][sqOf('a2')], 2);
    ex('mobilitet tårn a1', f.mobility[0][sqOf('a1')], 0);
    ex('potential tårn a1', f.potential[0][sqOf('a1')], 14);
    ex('angrepet tårn a1', f.attacked[0][sqOf('a1')], 2);
    ex('latent tårn a1', f.latent[0][sqOf('a1')], 13);
    ex('pawnPath hvit sum', sum(f.pawnPath[0]), 48);
    ex('pawnPath svart sum', sum(f.pawnPath[1]), 48);
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 5);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 5);
  });

  // 2. Bare to konger: e1 (hvit) og e8 (svart). K mot K er remis (manglende materiale), så mobilitet er 0
  // ifølge regelen (terminal). Konge-naboene er likevel 5 hver. Mobilitet for konger testes i 6, 7 og 9.
  // d1 og e2 er bare hvits (klasse 1). d7 og e7 er bare svarts (klasse 2).
  run('2 bare konger', '4k3/8/8/8/8/8/8/4K3 w - - 0 1', (f, ex) => {
    ex('mobilitet hvit sum (remis, 0)', sum(f.mobility[0]), 0);
    ex('mobilitet svart sum (remis, 0)', sum(f.mobility[1]), 0);
    ex('potential konge e1', f.potential[0][sqOf('e1')], 5);
    ex('angrepet konge e1', f.attacked[0][sqOf('e1')], 5);
    ex('latent konge e1', f.latent[0][sqOf('e1')], 5);
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 5);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 5);
    ex('dominans d1 (klasse 1)', f.dominanceClass[sqOf('d1')], 1);
    ex('dominans e2 (klasse 1)', f.dominanceClass[sqOf('e2')], 1);
    ex('dominans d7 (klasse 2)', f.dominanceClass[sqOf('d7')], 2);
    ex('dominans e7 (klasse 2)', f.dominanceClass[sqOf('e7')], 2);
    ex('dominans c3 (klasse 0)', f.dominanceClass[sqOf('c3')], 0);
  });

  // 3. Røntgen: tårn a1 bak egen bonde a3. Angrep: a2, a3 (stopper), b1, c1, d1, e1 (stopper ved
  // egen konge) = 6. Latent fjerner bonde og konge: a2-a8 og b1-h1 = 14. Potensial = 14.
  // Bonden a3 angriper b4 (1). Tårnet har 4 trekk (a2, b1, c1, d1). Bonden har 1 (a4). Konge 5.
  run('3 tårn bak bonde', '4k3/8/8/8/8/P7/8/R3K3 w - - 0 1', (f, ex) => {
    ex('angrepet tårn a1', f.attacked[0][sqOf('a1')], 6);
    ex('latent tårn a1', f.latent[0][sqOf('a1')], 14);
    ex('potential tårn a1', f.potential[0][sqOf('a1')], 14);
    ex('bonde a3 angrepet', f.attacked[0][sqOf('a3')], 1);
    ex('bonde a3 latent', f.latent[0][sqOf('a3')], 1);
    ex('bonde a3 potential', f.potential[0][sqOf('a3')], 1);
    ex('attackCount a2', f.attackCount[0][sqOf('a2')], 1);
    ex('attackCount b4', f.attackCount[0][sqOf('b4')], 1);
    ex('mobilitet tårn a1', f.mobility[0][sqOf('a1')], 4);
    ex('mobilitet bonde a3', f.mobility[0][sqOf('a3')], 1);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 10);
    ex('mobilitet svart sum', sum(f.mobility[1]), 5);
  });

  // 4. Tårn a1 innestengt av egen bonde a2 og egen springer b1. Angrep bare a2 og b1 = 2.
  // Potensial og latent er 14 (egne brikker fjernes). Springeren b1 angriper a3, c3, d2 = 3.
  // Hvit mobilitet: tårn 0, bonde a2 2 (a3, a4 ved dobbeltsteg), springer b1 3, konge e1 5 = 10.
  run('4 blokkert tårn', '4k3/8/8/8/8/8/P7/RN2K3 w - - 0 1', (f, ex) => {
    ex('angrepet tårn a1', f.attacked[0][sqOf('a1')], 2);
    ex('potential tårn a1', f.potential[0][sqOf('a1')], 14);
    ex('latent tårn a1', f.latent[0][sqOf('a1')], 14);
    ex('springer b1 angrepet', f.attacked[0][sqOf('b1')], 3);
    ex('springer b1 potential', f.potential[0][sqOf('b1')], 3);
    ex('attackCount a2', f.attackCount[0][sqOf('a2')], 1);
    ex('attackCount b1', f.attackCount[0][sqOf('b1')], 1);
    ex('mobilitet tårn a1', f.mobility[0][sqOf('a1')], 0);
    ex('mobilitet bonde a2', f.mobility[0][sqOf('a2')], 2);
    ex('mobilitet springer b1', f.mobility[0][sqOf('b1')], 3);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 10);
  });

  // 5. Løper c1 med egne bønder på b2 og d2 (blokkerer begge diagonaler). Angrep 2 (b2 og d2).
  // Potensial og latent er 7 (a3, b2 og d2, e3, f4, g5, h6). Hvit mobilitet: løper 0, bønder b2
  // og d2 2 hver (b3, b4 og d3, d4), konge e1 4 (d1, f1, e2, f2; d2 er egen bonde) = 8.
  // d2 angripes av løper og konge (2).
  run('5 løper blokkert av egne', '4k3/8/8/8/8/8/1P1P4/2B1K3 w - - 0 1', (f, ex) => {
    ex('angrepet løper c1', f.attacked[0][sqOf('c1')], 2);
    ex('potential løper c1', f.potential[0][sqOf('c1')], 7);
    ex('latent løper c1', f.latent[0][sqOf('c1')], 7);
    ex('attackCount d2', f.attackCount[0][sqOf('d2')], 2);
    ex('attackCount b2', f.attackCount[0][sqOf('b2')], 1);
    ex('mobilitet løper c1', f.mobility[0][sqOf('c1')], 0);
    ex('mobilitet bonde b2', f.mobility[0][sqOf('b2')], 2);
    ex('mobilitet konge e1', f.mobility[0][sqOf('e1')], 4);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 8);
  });

  // 6. Springer a1 i hjørnet: b3 og c2. Potensial = angrepet = latent = mobilitet = 2.
  // Svart bonde h7 gjør at stillingen ikke er remis (K+N mot K er manglende materiale).
  run('6 springer i hjørne', '4k3/7p/8/8/8/8/8/N3K3 w - - 0 1', (f, ex) => {
    ex('potensial springer a1', f.potential[0][sqOf('a1')], 2);
    ex('angrepet springer a1', f.attacked[0][sqOf('a1')], 2);
    ex('latent springer a1', f.latent[0][sqOf('a1')], 2);
    ex('mobilitet springer a1', f.mobility[0][sqOf('a1')], 2);
    ex('attackCount c2', f.attackCount[0][sqOf('c2')], 1);
    ex('mobilitet svart bonde h7', f.mobility[1][sqOf('h7')], 2);
  });

  // 7. Springer c3 i midten: a2, a4, b1, b5, d1, d5, e2, e4 = 8 (maks for springer).
  run('7 springer i midten', '4k3/7p/8/8/8/2N5/8/4K3 w - - 0 1', (f, ex) => {
    ex('potential springer c3', f.potential[0][sqOf('c3')], 8);
    ex('angrepet springer c3', f.attacked[0][sqOf('c3')], 8);
    ex('latent springer c3', f.latent[0][sqOf('c3')], 8);
    ex('mobilitet springer c3', f.mobility[0][sqOf('c3')], 8);
    ex('attackCount b5', f.attackCount[0][sqOf('b5')], 1);
  });

  // 8. Hvit bonde d7 nær forvandling. Feltet foran er d8 (siste rad), og pawnPath er bare d8.
  // Bonden angriper c8 og e8 (2). Forvandling til fire brikketyper gir fire trekk til samme felt,
  // men mobilitet teller ulike målfelt, så 1. Svart konge a8 har a7, b7, b8 (3). d8 angripes av ingen.
  run('8 bonde nær forvandling', 'k7/3P4/8/8/8/8/8/4K3 w - - 0 1', (f, ex) => {
    ex('pawnPath hvit sum', sum(f.pawnPath[0]), 1);
    ex('pawnPath hvit d8', f.pawnPath[0][sqOf('d8')], 1);
    ex('pawnPath hvit d7 (egen rute)', f.pawnPath[0][sqOf('d7')], 0);
    ex('angrepet bonde d7', f.attacked[0][sqOf('d7')], 2);
    ex('potential bonde d7', f.potential[0][sqOf('d7')], 2);
    ex('latent bonde d7', f.latent[0][sqOf('d7')], 2);
    ex('attackCount c8', f.attackCount[0][sqOf('c8')], 1);
    ex('attackCount d8', f.attackCount[0][sqOf('d8')], 0);
    ex('kongenabo svart sum', sum(f.kingNeighbour[1]), 3);
    ex('mobilitet bonde d7', f.mobility[0][sqOf('d7')], 1);
    ex('mobilitet svart konge', f.mobility[1][sqOf('a8')], 3);
  });

  // 9. Hvit konge a1 i hjørnet: naboene a2, b1, b2 = 3. Svart konge e8 har 5 trekk.
  // Hvit bonde h2 (2 trekk) gjør at stillingen ikke er remis. K mot K ville gi mobilitet 0.
  run('9 konge i hjørne', '4k3/8/8/8/8/8/7P/K7 w - - 0 1', (f, ex) => {
    ex('kongenabo hvit sum', sum(f.kingNeighbour[0]), 3);
    ex('kongenabo a2', f.kingNeighbour[0][sqOf('a2')], 1);
    ex('kongenabo b1', f.kingNeighbour[0][sqOf('b1')], 1);
    ex('kongenabo b2', f.kingNeighbour[0][sqOf('b2')], 1);
    ex('kongenabo a1 (egen rute)', f.kingNeighbour[0][sqOf('a1')], 0);
    ex('potential konge a1', f.potential[0][sqOf('a1')], 3);
    ex('angrepet konge a1', f.attacked[0][sqOf('a1')], 3);
    ex('latent konge a1', f.latent[0][sqOf('a1')], 3);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 5);
    ex('mobilitet bonde h2', f.mobility[0][sqOf('h2')], 2);
    ex('mobilitet svart sum', sum(f.mobility[1]), 5);
  });

  // 10. Rokade. Hvit konge e1 og tårn h1, rettighet K. Konge: d1, f1, d2, e2, f2 og g1 (rokade) = 6.
  // Tårn h1: h2-h8 (7) og g1, f1 (2) = 9. Hvit mobilitet 15. g1 angripes av tårnet (1), f1 av
  // tårnet og kongen (2). Svart konge e8 har 5 trekk. Svart har ingen rokaderettighet.
  run('10 rokade', '4k3/8/8/8/8/8/8/4K2R w K - 0 1', (f, ex) => {
    ex('mobilitet konge e1 (inkl. g1 rokade)', f.mobility[0][sqOf('e1')], 6);
    ex('mobilitet tårn h1', f.mobility[0][sqOf('h1')], 9);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 15);
    ex('mobilitet svart sum', sum(f.mobility[1]), 5);
    ex('attackCount g1', f.attackCount[0][sqOf('g1')], 1);
    ex('attackCount f1', f.attackCount[0][sqOf('f1')], 2);
  });

  // 11. En passant. Hvit bonde e5, svart bonde d5 (har nettopp gått d7-d5), en passant-felt d6.
  // Hvit bonde: e6 (fremover) og d6 (en passant) = 2. Svart bonde d5: d4 (1). Konger: hvit 5, svart 5.
  // d6 angripes av hvit bonde e5 (1). Svart bonde d5 angriper c4 og e4, ikke e5.
  run('11 en passant', '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', (f, ex) => {
    ex('mobilitet hvit bonde e5 (fremover + en passant)', f.mobility[0][sqOf('e5')], 2);
    ex('mobilitet svart bonde d5', f.mobility[1][sqOf('d5')], 1);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 7);
    ex('mobilitet svart sum', sum(f.mobility[1]), 6);
    ex('attackCount d6 hvit', f.attackCount[0][sqOf('d6')], 1);
    ex('attackCount d6 svart', f.attackCount[1][sqOf('d6')], 0);
  });

  // 12. Dominansklasser og angripertyper.
  // Hvit: tårn a1, løper c3, konge h2. Svart: springer e4, tårn f1, konge g8.
  // h4: ingen angriper (klasse 0). a2: bare hvit tårn (klasse 1). f2: bare svart, springer og tårn (klasse 2).
  // a1: hvit løper og svart tårn (1 og 1, klasse 3). e1: hvit tårn og løper (2) mot svart tårn (1), klasse 4.
  // f6: hvit løper (1) mot svart springer og tårn (2), klasse 5.
  run('12 dominans 0-5', '6k1/8/8/8/4n3/2B5/7K/R4r2 w - - 0 1', (f, ex) => {
    ex('dominans h4 (klasse 0)', f.dominanceClass[sqOf('h4')], 0);
    ex('dominans a2 (klasse 1)', f.dominanceClass[sqOf('a2')], 1);
    ex('dominans f2 (klasse 2)', f.dominanceClass[sqOf('f2')], 2);
    ex('dominans a1 (klasse 3)', f.dominanceClass[sqOf('a1')], 3);
    ex('dominans e1 (klasse 4)', f.dominanceClass[sqOf('e1')], 4);
    ex('dominans f6 (klasse 5)', f.dominanceClass[sqOf('f6')], 5);
    ex('attackCount hvit e1', f.attackCount[0][sqOf('e1')], 2);
    ex('attackCount svart e1', f.attackCount[1][sqOf('e1')], 1);
    ex('attackCount svart f6', f.attackCount[1][sqOf('f6')], 2);
    ex('typeCount hvit løper e1', f.attackerTypeCount[0][2][sqOf('e1')], 1);
    ex('typeCount hvit tårn e1', f.attackerTypeCount[0][3][sqOf('e1')], 1);
    ex('typeCount svart tårn e1', f.attackerTypeCount[1][3][sqOf('e1')], 1);
    ex('typeCount svart springer f2', f.attackerTypeCount[1][1][sqOf('f2')], 1);
  });

  // 13. Tillegg: sluttstilling (Fool's mate, 1. f3 e5 2. g4 Qh4#). Terminal, så mobilitet er 0 for begge.
  // Angrep telles likevel: svart dronning på h4 angriper h2 (via tomt h3), så attackCount h2 svart = 1.
  run('13 matt, mobilitet 0', 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', (f, ex, chess) => {
    ex('stillingen er terminal', chess.isGameOver() ? 1 : 0, 1);
    ex('mobilitet hvit sum', sum(f.mobility[0]), 0);
    ex('mobilitet svart sum', sum(f.mobility[1]), 0);
    ex('attackCount svart h2', f.attackCount[1][sqOf('h2')], 1);
  });

  return n;
}

// ---------- Del (b): selvspill-fasit ----------

interface SelfPlayStats {
  positions: number;
  games: number;
  terminal: number;
  withCastling: number;
  withEnPassant: number;
}

/** Tilfeldige lovlige selvspill-stillinger fra chess.js. Kaller `cb` for hver stilling. */
function forEachSelfPlayPosition(seed: number, count: number, cb: (chess: Chess, idx: number) => void): SelfPlayStats {
  const rng = makeLcg(seed);
  const stats: SelfPlayStats = { positions: 0, games: 0, terminal: 0, withCastling: 0, withEnPassant: 0 };
  while (stats.positions < count) {
    const chess = new Chess();
    stats.games++;
    for (let ply = 0; ply < 300 && stats.positions < count; ply++) {
      const fen = chess.fen().split(' ');
      if (fen[2] !== '-') stats.withCastling++;
      if (fen[3] !== '-') stats.withEnPassant++;
      if (chess.isGameOver()) stats.terminal++;
      cb(chess, stats.positions);
      stats.positions++;
      if (chess.isGameOver()) break;
      const legal = chess.moves();
      if (legal.length === 0) break;
      chess.move(legal[Math.floor(rng() * legal.length)]);
    }
  }
  return stats;
}

/** Fasit-kontroll av én stilling. Hvert avvik legges i `failures`. */
function checkPosition(chess: Chess, idx: number, f: Facts8x8): void {
  const tag = `stilling ${idx} [${chess.fen()}]`;
  const board = boardFromChess(chess);
  const mob = refMobility(chess);

  const refAll: [Int8Array, Int8Array] = [new Int8Array(SQ), new Int8Array(SQ)];
  for (const color of ['w', 'b'] as const) {
    const s = color === 'w' ? 0 : 1;
    const side = color;
    // refAll får angrepstellingene for siden, brukt av dominanssjekken under


    // attackCount og attackerTypeCount mot chess.attackers(sq, color), og attacked via motsatt retning
    const refCount = new Int8Array(SQ);
    const refType: Int8Array[] = [];
    for (let t = 0; t < 6; t++) refType.push(new Int8Array(SQ));
    const attackedRef = new Int8Array(SQ);
    for (let t = 0; t < SQ; t++) {
      const attackers = chess.attackers(nameOf(t), side);
      refCount[t] = attackers.length;
      for (const a of attackers) {
        const piece = chess.get(a);
        if (!piece) {
          fail(`${tag} attackers gav tomt felt ${a}`);
          continue;
        }
        refType[TYPE_INDEX[piece.type]][t]++;
        attackedRef[sqOf(a)]++;
      }
    }
    refAll[s] = refCount;
    for (let t = 0; t < SQ; t++) {
      if (f.attackCount[s][t] !== refCount[t]) {
        fail(`${tag} attackCount ${side} felt ${t}: ${f.attackCount[s][t]} != ${refCount[t]}`);
      }
      let total = 0;
      for (let k = 0; k < 6; k++) {
        total += f.attackerTypeCount[s][k][t];
        if (f.attackerTypeCount[s][k][t] !== refType[k][t]) {
          fail(`${tag} attackerTypeCount ${side} type ${k} felt ${t}: ${f.attackerTypeCount[s][k][t]} != ${refType[k][t]}`);
        }
      }
      if (total !== f.attackCount[s][t]) fail(`${tag} sum attackerTypeCount ${side} felt ${t}`);
    }

    // Brikkevise verdier
    const own = withoutOwn(board, color === 'w' ? 1 : -1);
    const refKing = new Uint8Array(SQ);
    const refPath = new Uint8Array(SQ);
    for (let q = 0; q < SQ; q++) {
      const p = board[q];
      const isOwn = p !== 0 && Math.sign(p) === (color === 'w' ? 1 : -1);
      const abs = Math.abs(p);
      if (!isOwn) {
        if (f.attacked[s][q] !== 0 || f.potential[s][q] !== 0 || f.latent[s][q] !== 0) {
          fail(`${tag} brikkeverdi skal være 0 på felt ${q} for ${side}`);
        }
        continue;
      }
      const colorSign = color === 'w' ? 1 : -1;
      const refPot = refReach(new Int8Array(SQ), q, abs, colorSign);
      const refLat = refReach(own, q, abs, colorSign);
      if (f.attacked[s][q] !== attackedRef[q]) {
        fail(`${tag} attacked ${side} felt ${q}: ${f.attacked[s][q]} != ${attackedRef[q]}`);
      }
      if (f.potential[s][q] !== refPot) fail(`${tag} potential ${side} felt ${q}: ${f.potential[s][q]} != ${refPot}`);
      if (f.latent[s][q] !== refLat) fail(`${tag} latent ${side} felt ${q}: ${f.latent[s][q]} != ${refLat}`);
      if (f.potential[s][q] < f.attacked[s][q]) fail(`${tag} potential < attacked på felt ${q}`);
      if (f.latent[s][q] < f.attacked[s][q]) fail(`${tag} latent < attacked på felt ${q}`);
      for (const v of [f.attacked[s][q], f.potential[s][q], f.latent[s][q], f.mobility[s][q]]) {
        if (v < 0 || v > 27) fail(`${tag} verdi utenfor 0..27 på felt ${q}`);
      }
      if (abs === 6) {
        const r = Math.floor(q / N);
        const c = q % N;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if ((dr !== 0 || dc !== 0) && nr >= 0 && nr < N && nc >= 0 && nc < N) refKing[nr * N + nc] = 1;
          }
        }
      }
      if (abs === 1) {
        const c = q % N;
        const r = Math.floor(q / N);
        for (let nr = r + colorSign; nr >= 0 && nr < N; nr += colorSign) refPath[nr * N + c] = 1;
      }
    }
    for (let t = 0; t < SQ; t++) {
      if (f.kingNeighbour[s][t] !== refKing[t]) fail(`${tag} kingNeighbour ${side} felt ${t}`);
      if (f.pawnPath[s][t] !== refPath[t]) fail(`${tag} pawnPath ${side} felt ${t}`);
    }
  }

  // Mobilitet for begge sider
  for (let s = 0; s < 2; s++) {
    for (let q = 0; q < SQ; q++) {
      if (f.mobility[s][q] !== mob[s][q]) fail(`${tag} mobility side ${s} felt ${q}: ${f.mobility[s][q]} != ${mob[s][q]}`);
    }
  }

  // Dominansklasse mot fasit
  for (let t = 0; t < SQ; t++) {
    const w = refAll[0][t];
    const bl = refAll[1][t];
    let cls: number;
    if (w === 0 && bl === 0) cls = 0;
    else if (w > 0 && bl === 0) cls = 1;
    else if (bl > 0 && w === 0) cls = 2;
    else if (w === bl) cls = 3;
    else if (w > bl) cls = 4;
    else cls = 5;
    if (f.dominanceClass[t] !== cls) fail(`${tag} dominanceClass felt ${t}: ${f.dominanceClass[t]} != ${cls}`);
  }
}

/**
 * Kontroll av computeFacts8x8FromBoard mot den ekte stillingen. Geometrien skal være lik.
 * Mobilitet kan bare avvike der rokade, en passant eller historikkbaserte remis kan gjøre utslag.
 * Returnerer antall stillinger der mobiliteten avviker.
 */
function checkFromBoard(chess: Chess, idx: number, real: Facts8x8, fromBoard: Facts8x8): number {
  const tag = `stilling ${idx} (fra brett) [${chess.fen()}]`;
  const geo: [string, ArrayLike<number>, ArrayLike<number>][] = [];
  for (let s = 0; s < 2; s++) {
    geo.push([`attackCount ${s}`, real.attackCount[s], fromBoard.attackCount[s]]);
    geo.push([`potential ${s}`, real.potential[s], fromBoard.potential[s]]);
    geo.push([`attacked ${s}`, real.attacked[s], fromBoard.attacked[s]]);
    geo.push([`latent ${s}`, real.latent[s], fromBoard.latent[s]]);
    geo.push([`kingNeighbour ${s}`, real.kingNeighbour[s], fromBoard.kingNeighbour[s]]);
    geo.push([`pawnPath ${s}`, real.pawnPath[s], fromBoard.pawnPath[s]]);
    for (let k = 0; k < 6; k++) {
      geo.push([`attackerTypeCount ${s} type ${k}`, real.attackerTypeCount[s][k], fromBoard.attackerTypeCount[s][k]]);
    }
  }
  geo.push(['dominanceClass', real.dominanceClass, fromBoard.dominanceClass]);
  for (const [label, a, b] of geo) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        fail(`${tag} ${label} felt ${i}: brett ${b[i]} != ekte ${a[i]}`);
        break;
      }
    }
  }

  // Mobilitet: avvik er bare tillatt der rokade, en passant eller historikk kan gjøre utslag
  let mismatch = 0;
  let mobDiffers = false;
  for (let s = 0; s < 2; s++) {
    for (let q = 0; q < SQ; q++) {
      if (real.mobility[s][q] !== fromBoard.mobility[s][q]) mobDiffers = true;
    }
  }
  if (mobDiffers) {
    mismatch = 1;
    const fenParts = chess.fen().split(' ');
    const hasCastling = fenParts[2] !== '-';
    const hasEp = fenParts[3] !== '-';
    const boardChess = new Chess(fenFromBoard8x8(boardFromChess(chess), chess.turn() === 'w' ? 1 : -1));
    const historyChangesTerminal = boardChess.isGameOver() !== chess.isGameOver();
    if (!hasCastling && !hasEp && !historyChangesTerminal) {
      fail(`${tag} mobilitet avviker uten rokade, en passant eller historikkterminal`);
    }
  }
  return mismatch;
}

function testSelfPlayFasit(count: number, seed: number): SelfPlayStats & { mobilityDiffers: number; maxPotential: number; maxMobility: number } {
  const buf = createFacts8x8();
  const bufBoard = createFacts8x8();
  let mobilityDiffers = 0;
  let maxPotential = 0;
  let maxMobility = 0;
  const stats = forEachSelfPlayPosition(seed, count, (chess, idx) => {
    const f = computeFacts8x8(chess, buf); // gjenbruker bufferen, som skal nullstilles korrekt
    checkPosition(chess, idx, f);
    const turn = chess.turn() === 'w' ? 1 : -1;
    const fb = computeFacts8x8FromBoard(boardFromChess(chess), turn, bufBoard);
    mobilityDiffers += checkFromBoard(chess, idx, f, fb);
    for (let s = 0; s < 2; s++) {
      for (let q = 0; q < SQ; q++) {
        if (f.potential[s][q] > maxPotential) maxPotential = f.potential[s][q];
        if (f.mobility[s][q] > maxMobility) maxMobility = f.mobility[s][q];
      }
    }
  });
  return { ...stats, mobilityDiffers, maxPotential, maxMobility };
}

// ---------- Del (c): symmetri ----------

const SWAP_CASE = (s: string): string =>
  s.replace(/[a-zA-Z]/g, (ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()));

/** Speiler FEN: rader snus, farger byttet, tur byttet, rokade og en passant speilet. */
function mirrorFen(fen: string): string {
  const [placement, turn, castling, ep, half, full] = fen.split(' ');
  const ranks = placement.split('/').reverse().map(SWAP_CASE).join('/');
  const t = turn === 'w' ? 'b' : 'w';
  let c = '-';
  if (castling !== '-') {
    const mapped = SWAP_CASE(castling).split('');
    c = ['K', 'Q', 'k', 'q'].filter((x) => mapped.includes(x)).join('');
  }
  const e = ep === '-' ? '-' : ep[0] + String(9 - Number(ep[1]));
  return [ranks, t, c, e, half, full].join(' ');
}

function testSymmetry(count: number, seed: number): { avvik: number; checked: number } {
  const start = failures.length;
  let checked = 0;
  forEachSelfPlayPosition(seed, count, (chess, idx) => {
    const real = computeFacts8x8(chess);
    const mirror = computeFacts8x8(new Chess(mirrorFen(chess.fen())));
    checked++;
    const tag = `symmetri stilling ${idx} [${chess.fen()}]`;
    for (let s = 0; s < 2; s++) {
      for (let q = 0; q < SQ; q++) {
        const r = Math.floor(q / N);
        const c = q % N;
        const mq = (N - 1 - r) * N + c;
        const os = 1 - s;
        if (mirror.attackCount[s][mq] !== real.attackCount[os][q]) fail(`${tag} attackCount ${s} ${q}`);
        if (mirror.potential[s][mq] !== real.potential[os][q]) fail(`${tag} potential ${s} ${q}`);
        if (mirror.attacked[s][mq] !== real.attacked[os][q]) fail(`${tag} attacked ${s} ${q}`);
        if (mirror.latent[s][mq] !== real.latent[os][q]) fail(`${tag} latent ${s} ${q}`);
        if (mirror.mobility[s][mq] !== real.mobility[os][q]) fail(`${tag} mobility ${s} ${q}`);
        if (mirror.kingNeighbour[s][mq] !== real.kingNeighbour[os][q]) fail(`${tag} kingNeighbour ${s} ${q}`);
        if (mirror.pawnPath[s][mq] !== real.pawnPath[os][q]) fail(`${tag} pawnPath ${s} ${q}`);
        for (let k = 0; k < 6; k++) {
          if (mirror.attackerTypeCount[s][k][mq] !== real.attackerTypeCount[os][k][q]) fail(`${tag} typeCount ${s} ${k} ${q}`);
        }
      }
    }
    for (let q = 0; q < SQ; q++) {
      const r = Math.floor(q / N);
      const c = q % N;
      const mq = (N - 1 - r) * N + c;
      if (mirror.dominanceClass[mq] !== DOM_MIRROR[real.dominanceClass[q]]) fail(`${tag} dominanceClass ${q}`);
    }
  });
  if (checked !== count) fail(`symmetri: sjekket ${checked} av ${count}`);
  return { avvik: failures.length - start, checked };
}

// ---------- Hovedløp ----------

function main(): void {
  const aStart = failures.length;
  const handCount = testHandPositions();
  console.log(`(a) Håndregnede stillinger: ${handCount} stillinger, ${failures.length - aStart} avvik`);

  const bStart = failures.length;
  const t0 = performance.now();
  const stats = testSelfPlayFasit(5000, 20261120);
  const ms = performance.now() - t0;
  console.log(
    `(b) Selvspill: ${stats.positions} stillinger i ${stats.games} partier, ${stats.terminal} terminale, ` +
      `${stats.withCastling} med rokaderettighet, ${stats.withEnPassant} med en passant-felt. ` +
      `Største potensial ${stats.maxPotential}, største mobilitet ${stats.maxMobility}. ` +
      `Mobilitetsforskjell brett mot ekte stilling: ${stats.mobilityDiffers} (forklart av rokade, en passant eller historikk). ` +
      `Tid ${ms.toFixed(0)} ms. ${failures.length - bStart} avvik`
  );

  const cStart = failures.length;
  const sym = testSymmetry(1000, 77123);
  console.log(`(c) Symmetri: ${sym.checked} speilede stillinger, ${sym.avvik} avvik`);

  if (failures.length > 0) {
    console.log(`FEIL: ${failures.length} avvik totalt. Første:`);
    for (const line of failures.slice(0, 30)) console.log(`  ${line}`);
    process.exit(1);
  }
  console.log('OK');
  process.exit(0);
}

main();
