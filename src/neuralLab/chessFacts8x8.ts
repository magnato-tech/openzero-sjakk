/**
 * Objektive sjakkfakta for 8×8 (OpenZero 8MV2), regnet fra sjakkreglene alene.
 *
 * Samme definisjoner som chessFacts6x6.ts, bare for 64 felt. Brettet hentes med
 * extractInt8Board8x8FromChess: index = rad * 8 + kolonne, rad 0 = hvits grunnlinje.
 * Positiv verdi = hvit, negativ = svart. Indeks 0 i faktaarrayene = hvit, 1 = svart.
 *
 * Tolkninger:
 * - "Angrep" er pseudo-lovlig: bindinger og sjakk ignoreres. Et felt regnes som angrepet også når
 *   en brikke (egen eller motstanders) står der. Glidere stopper ved første brikke i strålen, og
 *   feltet med den brikken regnes med. Dette er det chess.js gjør i `attackers(sq, color)`.
 * - Bønder angriper bare de to diagonale feltene fremover, uansett om det står en brikke der.
 * - Kongens kontrollfelt (`kingNeighbour`) er union over alle kongene til siden.
 * - `pawnPath` er union over alle bønder til siden: alle felt foran bonden på samme linje opp til
 *   forvandlingsraden, uavhengig av blokkering.
 * - `latent` fjerner alle egne brikker (inkludert egen konge) og regner angrepet for brikken på det
 *   brettet. Motstanderens brikker blokkerer fortsatt. Egen brikke står fortsatt på sitt felt.
 * - `mobility` teller ulike målfelter blant LOVLIGE trekk per brikke (chess.js `moves({verbose})`).
 *   Rokade teller som kongens målfelt. Forvandlinger til samme felt telles én gang.
 *   Siden som ikke er i trekket får sine lovlige trekk fra en kopi av stillingen med byttet tur:
 *   en passant-feltet settes til `-`, og rokaderettighetene beholdes.
 *   Kongefangst (`captured === 'k'`) teller ikke. Det kan bare oppstå i kopien når siden som er i
 *   trekket står i sjakk, og da er kopien ulovlig. Ingen lovlig stilling gir dette i den reelle siden.
 * - Ved terminal stilling (`chess.isGameOver()`: matt, patt, remis) er `mobility` 0 for begge sider.
 * - `dominanceClass` er definert fra hvits synspunkt (w = attackCount[0], b = attackCount[1]).
 * - `attackerTypeCount` er `attackCount` delt på brikketype (0 bonde, 1 springer, 2 løper,
 *   3 tårn, 4 dronning, 5 konge). Summen over typene er lik `attackCount`.
 *
 * Maks verdier: potensial og mobilitet er 27 på 8×8 (dronning i midten). Brukes i featureSets8x8.ts.
 *
 * Ytelse: geometrien bruker faste retningstabeller og skriver direkte i `out`. `mobility` bruker
 * chess.js, så den allokerer. `computeFacts8x8FromBoard` bygger to nye Chess-objekter per kall.
 */

import { Chess } from 'chess.js';
import {
  PIECE_BISHOP,
  PIECE_KING,
  PIECE_KNIGHT,
  PIECE_PAWN,
  PIECE_QUEEN,
  PIECE_ROOK,
  PlayerColor,
} from './fiveByFiveEngine';
import { algebraicToSquare8x8, extractInt8Board8x8FromChess } from './multiBoardTransferEngine';

export const BOARD_8X8 = 8;
export const SQUARES_8X8 = 64;
export const MAX_FACT_VALUE_8X8 = 27;

export interface Facts8x8 {
  // Alle arrays har lengde 64 (feltindeks som i motoren). Indeks 0 = hvit, 1 = svart.
  attackCount: [Int8Array, Int8Array];
  // attackerTypeCount[side][t][sq]: antall brikker av side og type t (0 bonde .. 5 konge) som
  // angriper sq. Samme definisjon som attackCount. Summen over t er lik attackCount[side][sq].
  attackerTypeCount: [Int8Array[], Int8Array[]];
  potential: [Int8Array, Int8Array];
  attacked: [Int8Array, Int8Array];
  latent: [Int8Array, Int8Array];
  mobility: [Int8Array, Int8Array];
  kingNeighbour: [Uint8Array, Uint8Array];
  pawnPath: [Uint8Array, Uint8Array];
  dominanceClass: Uint8Array; // 0..5
}

const KNIGHT_DR = [-2, -2, -1, -1, 1, 1, 2, 2];
const KNIGHT_DC = [-1, 1, -2, 2, -2, 2, -1, 1];
const KING_DR = [-1, -1, -1, 0, 0, 1, 1, 1];
const KING_DC = [-1, 0, 1, -1, 1, -1, 0, 1];
const ORTHO_DR = [-1, 1, 0, 0];
const ORTHO_DC = [0, 0, -1, 1];
const DIAG_DR = [-1, -1, 1, 1];
const DIAG_DC = [-1, 1, -1, 1];

// Gjenbrukt markør for ulike (fra, til)-par i mobility. Nullstilles etter hver bruk.
const MOBILITY_SEEN = new Uint8Array(SQUARES_8X8 * SQUARES_8X8);

const FEN_LETTERS = ['', 'p', 'n', 'b', 'r', 'q', 'k'];

/** Seks Int8Array(64), én per brikketype 0..5. */
function makeTypeCounts(): Int8Array[] {
  const out: Int8Array[] = [];
  for (let t = 0; t < 6; t++) out.push(new Int8Array(SQUARES_8X8));
  return out;
}

export function createFacts8x8(): Facts8x8 {
  return {
    attackCount: [new Int8Array(SQUARES_8X8), new Int8Array(SQUARES_8X8)],
    attackerTypeCount: [makeTypeCounts(), makeTypeCounts()],
    potential: [new Int8Array(SQUARES_8X8), new Int8Array(SQUARES_8X8)],
    attacked: [new Int8Array(SQUARES_8X8), new Int8Array(SQUARES_8X8)],
    latent: [new Int8Array(SQUARES_8X8), new Int8Array(SQUARES_8X8)],
    mobility: [new Int8Array(SQUARES_8X8), new Int8Array(SQUARES_8X8)],
    kingNeighbour: [new Uint8Array(SQUARES_8X8), new Uint8Array(SQUARES_8X8)],
    pawnPath: [new Uint8Array(SQUARES_8X8), new Uint8Array(SQUARES_8X8)],
    dominanceClass: new Uint8Array(SQUARES_8X8),
  };
}

function resetFacts8x8(f: Facts8x8): void {
  for (let s = 0; s < 2; s++) {
    f.attackCount[s].fill(0);
    for (const arr of f.attackerTypeCount[s]) arr.fill(0);
    f.potential[s].fill(0);
    f.attacked[s].fill(0);
    f.latent[s].fill(0);
    f.mobility[s].fill(0);
    f.kingNeighbour[s].fill(0);
    f.pawnPath[s].fill(0);
  }
  f.dominanceClass.fill(0);
}

/**
 * Teller felter brikken på `sq` angriper.
 * - `ownTransparent`: egne brikker fjernes fra brettet (brukes til `latent`).
 * - `emptyBoard`: brettet regnes som tomt (brukes til `potential`).
 * - `sink`: hvis gitt, økes `sink[t]` for hvert angrepet felt `t` (brukes til `attackCount`).
 * - `typeSink`: hvis gitt, økes `typeSink[t]` på samme måte (brukes til `attackerTypeCount`).
 */
function castAttacks(
  board: Int8Array,
  sq: number,
  abs: number,
  color: number,
  ownTransparent: boolean,
  emptyBoard: boolean,
  sink: Int8Array | null,
  typeSink: Int8Array | null
): number {
  const r = (sq / BOARD_8X8) | 0;
  const c = sq % BOARD_8X8;
  let count = 0;

  if (abs === PIECE_PAWN) {
    const nr = r + color;
    if (nr >= 0 && nr < BOARD_8X8) {
      for (let dc = -1; dc <= 1; dc += 2) {
        const nc = c + dc;
        if (nc >= 0 && nc < BOARD_8X8) {
          count++;
          if (sink !== null) sink[nr * BOARD_8X8 + nc]++;
          if (typeSink !== null) typeSink[nr * BOARD_8X8 + nc]++;
        }
      }
    }
    return count;
  }

  if (abs === PIECE_KNIGHT || abs === PIECE_KING) {
    const dr = abs === PIECE_KNIGHT ? KNIGHT_DR : KING_DR;
    const dc = abs === PIECE_KNIGHT ? KNIGHT_DC : KING_DC;
    const n = dr.length;
    for (let i = 0; i < n; i++) {
      const nr = r + dr[i];
      const nc = c + dc[i];
      if (nr >= 0 && nr < BOARD_8X8 && nc >= 0 && nc < BOARD_8X8) {
        count++;
        if (sink !== null) sink[nr * BOARD_8X8 + nc]++;
        if (typeSink !== null) typeSink[nr * BOARD_8X8 + nc]++;
      }
    }
    return count;
  }

  // Glidere: tårn og dronning (ortogonalt), løper og dronning (diagonalt)
  if (abs === PIECE_ROOK || abs === PIECE_QUEEN) {
    for (let d = 0; d < 4; d++) {
      count += castRay(board, r, c, ORTHO_DR[d], ORTHO_DC[d], color, ownTransparent, emptyBoard, sink, typeSink);
    }
  }
  if (abs === PIECE_BISHOP || abs === PIECE_QUEEN) {
    for (let d = 0; d < 4; d++) {
      count += castRay(board, r, c, DIAG_DR[d], DIAG_DC[d], color, ownTransparent, emptyBoard, sink, typeSink);
    }
  }
  return count;
}

function castRay(
  board: Int8Array,
  r: number,
  c: number,
  dr: number,
  dc: number,
  color: number,
  ownTransparent: boolean,
  emptyBoard: boolean,
  sink: Int8Array | null,
  typeSink: Int8Array | null
): number {
  let count = 0;
  let nr = r + dr;
  let nc = c + dc;
  while (nr >= 0 && nr < BOARD_8X8 && nc >= 0 && nc < BOARD_8X8) {
    const t = nr * BOARD_8X8 + nc;
    count++;
    if (sink !== null) sink[t]++;
    if (typeSink !== null) typeSink[t]++;
    if (!emptyBoard) {
      const p = board[t];
      // Stopp ved første brikke. Egne brikker er gjennomsiktige når ownTransparent er satt.
      if (p !== 0 && !(ownTransparent && p * color > 0)) break;
    }
    nr += dr;
    nc += dc;
  }
  return count;
}

/** Geometrifakta fra brettet alene: attackCount, attackerTypeCount, potential, attacked, latent, kingNeighbour, pawnPath. */
function addGeometry(board: Int8Array, f: Facts8x8): void {
  for (let sq = 0; sq < SQUARES_8X8; sq++) {
    const p = board[sq];
    if (p === 0) continue;
    const side = p > 0 ? 0 : 1;
    const color = p > 0 ? 1 : -1;
    const abs = p > 0 ? p : -p;

    // attackerTypeCount[side][abs - 1]: type 0 = bonde .. 5 = konge
    castAttacks(board, sq, abs, color, false, false, f.attackCount[side], f.attackerTypeCount[side][abs - 1]);
    f.potential[side][sq] = castAttacks(board, sq, abs, color, false, true, null, null);
    f.attacked[side][sq] = castAttacks(board, sq, abs, color, false, false, null, null);
    f.latent[side][sq] = castAttacks(board, sq, abs, color, true, false, null, null);

    const r = (sq / BOARD_8X8) | 0;
    const c = sq % BOARD_8X8;

    if (abs === PIECE_KING) {
      for (let i = 0; i < 8; i++) {
        const nr = r + KING_DR[i];
        const nc = c + KING_DC[i];
        if (nr >= 0 && nr < BOARD_8X8 && nc >= 0 && nc < BOARD_8X8) {
          f.kingNeighbour[side][nr * BOARD_8X8 + nc] = 1;
        }
      }
    }

    if (abs === PIECE_PAWN) {
      // Hvit bonde går mot økende rad til rad 7, svart mot minkende rad til rad 0.
      if (color === 1) {
        for (let nr = r + 1; nr < BOARD_8X8; nr++) f.pawnPath[side][nr * BOARD_8X8 + c] = 1;
      } else {
        for (let nr = r - 1; nr >= 0; nr--) f.pawnPath[side][nr * BOARD_8X8 + c] = 1;
      }
    }
  }
}

/** Ett trekk fra chess.js eller en tilsvarende form. `captured` er brikketypen som slås, om noen. */
interface MoveLike {
  from: string;
  to: string;
  captured?: string;
}

/**
 * Teller ulike (fra, til)-par per fra-felt. `arr` får antall ulike målfelt per fra-felt.
 * Kongefangst hoppes over (se toppkommentaren). Begge løkkene bruker samme filter.
 */
function countDistinctTargets(moves: readonly MoveLike[], arr: Int8Array): void {
  for (const m of moves) {
    if (m.captured === 'k') continue;
    const key = algebraicToSquare8x8(m.from) * SQUARES_8X8 + algebraicToSquare8x8(m.to);
    if (MOBILITY_SEEN[key] === 0) {
      MOBILITY_SEEN[key] = 1;
      arr[algebraicToSquare8x8(m.from)]++;
    }
  }
  for (const m of moves) {
    if (m.captured === 'k') continue;
    MOBILITY_SEEN[algebraicToSquare8x8(m.from) * SQUARES_8X8 + algebraicToSquare8x8(m.to)] = 0;
  }
}

/** Stillingen med byttet tur: en passant-feltet settes til `-`, rokaderettighetene beholdes. */
function otherSideChess(chess: Chess): Chess {
  const parts = chess.fen().split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  return new Chess(parts.join(' '));
}

/** Mobilitet for begge sider. Terminal stilling gir 0 for begge (mobility er da allerede 0). */
function addMobility(chess: Chess, f: Facts8x8): void {
  const moverSide = chess.turn() === 'w' ? 0 : 1;
  const moverMoves = chess.moves({ verbose: true });
  // Dette gir samme resultat som chess.isGameOver(): matt og patt er at det ikke finnes lovlige
  // trekk, og resten er remisreglene. Her genereres trekkene bare én gang.
  if (
    moverMoves.length === 0 ||
    chess.isDrawByFiftyMoves() ||
    chess.isInsufficientMaterial() ||
    chess.isThreefoldRepetition()
  ) {
    return;
  }
  countDistinctTargets(moverMoves, f.mobility[moverSide]);
  countDistinctTargets(otherSideChess(chess).moves({ verbose: true }), f.mobility[1 - moverSide]);
}

/** Dominansklasse 0..5 per felt, fra hvits synspunkt. */
function addDominance(f: Facts8x8): void {
  for (let sq = 0; sq < SQUARES_8X8; sq++) {
    const w = f.attackCount[0][sq];
    const b = f.attackCount[1][sq];
    let cls: number;
    if (w === 0 && b === 0) cls = 0;
    else if (w > 0 && b === 0) cls = 1;
    else if (b > 0 && w === 0) cls = 2;
    else if (w === b) cls = 3;
    else if (w > b) cls = 4; // b > 0 her, siden w > 0 og b > 0
    else cls = 5; // b > w og w > 0
    f.dominanceClass[sq] = cls;
  }
}

/**
 * Beregner alle faktaarrayene for stillingen `chess`. Gjenbruker `out` hvis gitt (nullstilles først).
 * Mobilitet kommer fra chess.js med stillingens egne rokade- og en passant-rettigheter.
 */
export function computeFacts8x8(chess: Chess, out?: Facts8x8): Facts8x8 {
  const f = out ?? createFacts8x8();
  resetFacts8x8(f);
  const { board } = extractInt8Board8x8FromChess(chess);
  addGeometry(board, f);
  addMobility(chess, f);
  addDominance(f);
  return f;
}

/**
 * Skriver brettet og tur som FEN uten rokade og en passant (`- -`), med halvtrekk 0 og trekk 1.
 * Brukes av computeFacts8x8FromBoard. Kaster feil hvis chess.js avviser stillingen.
 */
export function fenFromBoard8x8(board: Int8Array, turn: PlayerColor): string {
  if (board.length !== SQUARES_8X8) throw new Error(`Brettet må ha 64 felt, fikk ${board.length}`);
  let placement = '';
  for (let row = BOARD_8X8 - 1; row >= 0; row--) {
    let empty = 0;
    for (let col = 0; col < BOARD_8X8; col++) {
      const p = board[row * BOARD_8X8 + col];
      if (p === 0) {
        empty++;
        continue;
      }
      if (empty > 0) {
        placement += empty;
        empty = 0;
      }
      const letter = FEN_LETTERS[Math.abs(p)];
      if (letter === undefined) throw new Error(`Ugyldig brikkekode ${p} på felt ${row * BOARD_8X8 + col}`);
      placement += p > 0 ? letter.toUpperCase() : letter;
    }
    if (empty > 0) placement += empty;
    if (row > 0) placement += '/';
  }
  return `${placement} ${turn === 1 ? 'w' : 'b'} - - 0 1`;
}

/**
 * Samme facts som computeFacts8x8, men fra brett og tur alene (uten chess.js-historikk).
 *
 * Geometrifaktene (attackCount, attackerTypeCount, potential, attacked, latent, kingNeighbour,
 * pawnPath, dominanceClass) er identiske med computeFacts8x8 på samme stilling.
 *
 * Mobilitet kan avvike fra den ekte stillingen på tre måter:
 * - Rokade finnes ikke (`- -`), så kongens rokademål g1/c1/g8/c8 mangler.
 * - En passant finnes ikke, så bondefangst på en passant-felt mangler.
 * - Terminal stilling er bare matt, patt og for lite materiale. Remis etter tre like stillinger og
 *   50-trekksregelen oppdages ikke, fordi halvtrekkstelleren og historikken ikke finnes.
 * Brukes ved replay, der bare brettet er lagret.
 */
export function computeFacts8x8FromBoard(board: Int8Array, turn: PlayerColor, out?: Facts8x8): Facts8x8 {
  const f = out ?? createFacts8x8();
  resetFacts8x8(f);
  addGeometry(board, f);
  addMobility(new Chess(fenFromBoard8x8(board, turn)), f);
  addDominance(f);
  return f;
}
