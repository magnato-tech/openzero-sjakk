/**
 * Tester for den raske mobilitetstelleren i src/neuralLab/chessFacts8x8.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/mobility8x8Fast.test.mts
 *
 * Del (1): 20 000 stillinger fra tilfeldig selvspill (egen LCG, partier på opptil 120 halvtrekk).
 *          Ny mobility mot addMobilityReference (chess.js), alle 64 felt og begge sider. Hver fjerde
 *          stilling sjekkes også mot to baner som ikke har historikk: computeFacts8x8FromBoard (uten
 *          rokade og en passant) og computeFacts8x8FromRecord (med rettigheter og en passant).
 * Del (2): kuraterte stillinger (FEN og SAN-rekker): rokade begge sider og retninger, rokade blokkert,
 *          gjennom eller ut av sjakk, tårn tatt, en passant lovlig og ulovlig, forvandling, binding,
 *          sjakk, dobbelsjakk, matt, patt, konge ved kanten, remis og for lite materiale.
 *          Håndregnede tall for to rokadestillinger.
 * Del (3): hastighet, ms per stilling for computeFacts8x8Reference (gammel) og computeFacts8x8 (ny).
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { Chess } from 'chess.js';
import {
  addMobilityReference,
  computeFacts8x8,
  computeFacts8x8FromBoard,
  computeFacts8x8FromRecord,
  computeFacts8x8Reference,
  createFacts8x8,
  Facts8x8,
  fenFromBoard8x8,
} from '../chessFacts8x8';
import { algebraicToSquare8x8, extractInt8Board8x8FromChess } from '../multiBoardTransferEngine';

const failures: string[] = [];
let mismatchCount = 0;

function fail(msg: string): void {
  failures.push(msg);
}

/** Sammenligner mobility for alle 64 felt og begge sider. Teller avvik og rapporterer de første. */
function compareMobility(label: string, actual: Facts8x8, expected: Facts8x8): void {
  for (let s = 0; s < 2; s++) {
    for (let sq = 0; sq < 64; sq++) {
      const a = actual.mobility[s][sq];
      const e = expected.mobility[s][sq];
      if (a !== e) {
        mismatchCount++;
        if (failures.length < 30) {
          fail(`${label}: side ${s === 0 ? 'hvit' : 'svart'} felt ${sq}: ny ${a}, referanse ${e}`);
        }
        return;
      }
    }
  }
}

function sumSide(f: Facts8x8, side: number): number {
  let s = 0;
  for (let sq = 0; sq < 64; sq++) s += f.mobility[side][sq];
  return s;
}

/** Referanse med chess.js for stillingen selv (med historikk). */
function referenceFor(chess: Chess): Facts8x8 {
  const ref = createFacts8x8();
  addMobilityReference(chess, ref);
  return ref;
}

let posCount = 0;
let statsCastle = 0;
let statsEp = 0;
let statsCheck = 0;
let statsTerminal = 0;

/** Sjekker én stilling: ny mot referanse, og for `deep` også brettbanene. */
function checkPosition(label: string, chess: Chess, deep: boolean): void {
  posCount++;
  const fast = computeFacts8x8(chess);
  compareMobility(label, fast, referenceFor(chess));

  if (!deep) return;
  const { board } = extractInt8Board8x8FromChess(chess);
  const turn = chess.turn() === 'w' ? 1 : -1;

  // Uten rokade og en passant: referansen er chess.js på FEN '- -', som før.
  const refBoard = createFacts8x8();
  addMobilityReference(new Chess(fenFromBoard8x8(board, turn)), refBoard);
  compareMobility(`${label} [fra brett]`, computeFacts8x8FromBoard(board, turn), refBoard);

  // Med rettigheter og en passant: referansen er chess.js på samme stilling med halvtrekk 0.
  const parts = chess.fen().split(' ');
  const recFen = `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]} 0 1`;
  const refRec = createFacts8x8();
  addMobilityReference(new Chess(recFen), refRec);
  const cw = chess.getCastlingRights('w');
  const cb = chess.getCastlingRights('b');
  const rights = { wk: cw.k, wq: cw.q, bk: cb.k, bq: cb.q };
  const ep = parts[3] === '-' ? -1 : algebraicToSquare8x8(parts[3]);
  compareMobility(`${label} [fra post]`, computeFacts8x8FromRecord(board, turn, rights, ep), refRec);
}

// ---------------------------------------------------------------------------------------------
// Del (1): tilfeldig selvspill
// ---------------------------------------------------------------------------------------------

let seed = 20261120 >>> 0;
function rnd(): number {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}

const TARGET_RANDOM = 20000;
const speedFens: string[] = [];
let randomGames = 0;

console.log(`Del 1: selvspill til ${TARGET_RANDOM} stillinger ...`);
const t1 = performance.now();
while (posCount < TARGET_RANDOM) {
  randomGames++;
  const chess = new Chess();
  for (let ply = 0; ply <= 120 && posCount < TARGET_RANDOM; ply++) {
    const deep = posCount % 4 === 0;
    const label = `selvspill parti ${randomGames} halvtrekk ${ply}`;
    checkPosition(label, chess, deep);
    if (chess.getCastlingRights('w').k || chess.getCastlingRights('w').q) statsCastle++;
    else if (chess.getCastlingRights('b').k || chess.getCastlingRights('b').q) statsCastle++;
    if (chess.fen().split(' ')[3] !== '-') statsEp++;
    if (chess.isCheck()) statsCheck++;
    if (chess.isGameOver()) {
      statsTerminal++;
      break;
    }
    if (posCount % 60 === 7 && speedFens.length < 300) speedFens.push(chess.fen());
    const moves = chess.moves();
    if (moves.length === 0) break;
    chess.move(moves[Math.floor(rnd() * moves.length)]);
  }
}
const t1Ms = performance.now() - t1;
console.log(
  `  ${posCount} stillinger fra ${randomGames} partier på ${(t1Ms / 1000).toFixed(1)} s. ` +
    `Med rokaderett (en av sidene): ${statsCastle}, med en passant: ${statsEp}, i sjakk: ${statsCheck}, ` +
    `terminal: ${statsTerminal}.`
);

// ---------------------------------------------------------------------------------------------
// Del (2): kuraterte stillinger
// ---------------------------------------------------------------------------------------------

type Curated =
  | { name: string; fen: string; zero?: boolean; sums?: [number, number] }
  | { name: string; sans: string[]; zero?: boolean; sums?: [number, number] };

const CURATED: Curated[] = [
  { name: 'startstilling', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
  {
    name: 'kiwipete hvit',
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  },
  {
    name: 'kiwipete svart',
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R b KQkq - 0 1',
  },
  { name: 'rokade begge sider, hvit', fen: '4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', sums: [26, 5] },
  { name: 'ingen rokaderett, hvit', fen: '4k3/8/8/8/8/8/8/R3K2R w - - 0 1', sums: [24, 5] },
  { name: 'rokade begge sider, begge farger', fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1' },
  { name: 'rokade begge sider, svart å trekke', fen: 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1' },
  { name: 'rokade blokkert på begge sider', fen: 'r3k2r/8/8/8/8/8/8/RN2K1NR w KQkq - 0 1' },
  { name: 'rokade kort blokkert, lang åpen', fen: 'r3k2r/8/8/8/8/8/8/R3K1NR w KQkq - 0 1' },
  { name: 'rokade gjennom angrepet felt f1', fen: '4k3/8/8/5r2/8/8/8/4K2R w K - 0 1' },
  { name: 'rokade ut av sjakk', fen: '4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1' },
  { name: 'rokade inn på angrepet g1', fen: '6k1/8/8/8/8/8/6r1/4K2R w K - 0 1' },
  { name: 'lang rokade, d1 angrepet', fen: '3rk3/8/8/8/8/8/8/R3K3 w Q - 0 1' },
  { name: 'lang rokade, b1 angrepet men ikke passert', fen: '1r2k3/8/8/8/8/8/8/R3K2R w KQ - 0 1' },
  { name: 'rokade mot bondeangrep på e1/g1', fen: '4k3/8/8/8/8/8/5p2/R3K2R w KQ - 0 1' },
  { name: 'rokade mot bondeangrep på f1', fen: '4k3/8/8/8/8/8/6p1/R3K2R w K - 0 1' },
  {
    name: 'rokade hvit etter åpning',
    sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O'],
  },
  {
    name: 'rokade begge sider etter åpning',
    sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3', 'O-O'],
  },
  {
    name: 'lang rokade hvit etter åpning',
    sans: ['d4', 'd5', 'Nc3', 'Nc6', 'Bf4', 'Bf5', 'Qd2', 'Qd7', 'O-O-O'],
  },
  {
    name: 'tårn tatt, kort rokade borte',
    sans: ['g4', 'b6', 'a3', 'Bb7', 'a4', 'Bxh1'],
  },
  {
    name: 'en passant lovlig (hvit)',
    sans: ['e4', 'a6', 'e5', 'd5'],
  },
  {
    name: 'en passant lovlig (svart)',
    sans: ['e4', 'd5', 'e5', 'f5'],
  },
  {
    name: 'en passant ulovlig pga. binding på raden',
    fen: '8/8/8/KPpr4/8/8/8/7k w - c6 0 1',
  },
  {
    name: 'en passant ved kanten',
    sans: ['a4', 'e6', 'a5', 'b5'],
  },
  { name: 'forvandling, fire brikker til a8', fen: '8/P7/8/8/8/8/8/k1K5 w - - 0 1' },
  { name: 'forvandling med slag b8', fen: '1n6/P7/8/8/8/8/8/k1K5 w - - 0 1' },
  { name: 'forvandling svart til a1', fen: '8/8/8/8/8/8/p7/2K1k3 b - - 0 1' },
  { name: 'bonde blokkert av bonde', fen: '4k3/8/8/8/8/4p3/4P3/4K3 w - - 0 1' },
  { name: 'bundet løper på e-linjen', fen: '4r1k1/8/8/8/8/8/4B3/4K3 w - - 0 1' },
  { name: 'bundet springer på e-linjen', fen: '4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1' },
  { name: 'konge i sjakk med få svar', fen: '4k3/8/8/8/8/8/3q4/4K3 w - - 0 1' },
  { name: 'dobbelsjakk', fen: '4k3/8/8/8/1b6/5n2/8/4K3 w - - 0 1' },
  { name: 'patt', fen: 'k7/2Q5/1K6/8/8/8/8/8 b - - 0 1', zero: true },
  { name: 'matt, dame og konge', fen: '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', zero: true },
  { name: 'matt med tårn', fen: 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1', zero: true },
  { name: 'konge ved hjørnet, ikke terminal', fen: 'k7/8/8/8/8/8/8/K6R w - - 0 1' },
  { name: 'konge ved kanten med tårn', fen: '7k/8/8/8/8/8/8/K6R b - - 0 1' },
  { name: 'konge mot konge', fen: '8/8/8/4k3/8/8/4K3/8 w - - 0 1', zero: true },
  { name: 'konge og løper mot konge', fen: '8/8/8/4k3/8/8/4KB2/8 w - - 0 1', zero: true },
  { name: 'konge og springer mot konge', fen: '8/8/8/4k3/8/8/4KN2/8 w - - 0 1', zero: true },
  { name: 'løpere på samme farge', fen: '4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1', zero: true },
  { name: 'løpere på ulik farge', fen: '2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1' },
  { name: 'remis etter 50 trekk', fen: '4k3/8/8/8/8/8/8/4K2R w K - 100 80', zero: true },
  {
    name: 'remis etter tre like stillinger',
    sans: ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'],
    zero: true,
  },
];

let curatedCount = 0;
for (const c of CURATED) {
  curatedCount++;
  let chess: Chess;
  if ('fen' in c) {
    chess = new Chess(c.fen);
  } else {
    chess = new Chess();
    for (const san of c.sans) chess.move(san);
  }
  checkPosition(`kuratert: ${c.name}`, chess, true);
  const fast = computeFacts8x8(chess);
  if (c.zero) {
    if (sumSide(fast, 0) !== 0 || sumSide(fast, 1) !== 0) {
      fail(`kuratert: ${c.name}: forventet 0 for begge sider, fikk ${sumSide(fast, 0)} og ${sumSide(fast, 1)}`);
    }
  }
  if (c.sums) {
    const [w, b] = c.sums;
    if (sumSide(fast, 0) !== w || sumSide(fast, 1) !== b) {
      fail(`kuratert: ${c.name}: forventet ${w} og ${b}, fikk ${sumSide(fast, 0)} og ${sumSide(fast, 1)}`);
    }
  }
}
console.log(`Del 2: ${curatedCount} kuraterte stillinger sjekket.`);

// ---------------------------------------------------------------------------------------------
// Del (3): hastighet
// ---------------------------------------------------------------------------------------------

const speedPositions = speedFens.map((fen) => new Chess(fen));
// Oppvarming, så JIT er i gang før målingen.
for (const c of speedPositions.slice(0, 20)) {
  computeFacts8x8Reference(c);
  computeFacts8x8(c);
}

const tOld0 = performance.now();
for (const c of speedPositions) computeFacts8x8Reference(c);
const oldMs = (performance.now() - tOld0) / speedPositions.length;

const tNew0 = performance.now();
for (const c of speedPositions) computeFacts8x8(c);
const newMs = (performance.now() - tNew0) / speedPositions.length;

console.log(`Del 3: ${speedPositions.length} stillinger`);
console.log(`  gammel computeFacts8x8 (chess.js-referanse): ${oldMs.toFixed(3)} ms per stilling`);
console.log(`  ny computeFacts8x8:                           ${newMs.toFixed(3)} ms per stilling`);
console.log(`  mål under 0,4 ms: ${newMs < 0.4 ? 'nådd' : 'IKKE nådd'}`);

// ---------------------------------------------------------------------------------------------
// Resultat
// ---------------------------------------------------------------------------------------------

console.log(`Totalt sjekket: ${posCount} stillinger med ${mismatchCount} avvik i mobility.`);

if (failures.length > 0 || mismatchCount > 0) {
  for (const msg of failures) console.error(`feil: ${msg}`);
  console.error(`FEIL: ${mismatchCount} avvik totalt.`);
  process.exit(1);
}
console.log('OK: mobilitet fra raske telleren er identisk med chess.js-referansen.');
