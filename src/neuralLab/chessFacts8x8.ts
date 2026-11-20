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
 * Ytelse: geometrien bruker faste retningstabeller og skriver direkte i `out`. `mobility` regnes
 * direkte på brettet (mobilityFromBoard8x8) uten chess.js. Bare `fen()` kalles på chess-banen.
 * `addMobilityReference` og `computeFacts8x8Reference` er den gamle chess.js-versjonen, kun for tester.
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

/**
 * Referanse for mobilitet med chess.js: den gamle, langsomme implementasjonen. Beholdes for tester
 * som sammenligner den raske telleren mot denne. Ikke brukt i beregningen.
 * Terminal stilling gir 0 for begge (mobility er da allerede 0).
 */
export function addMobilityReference(chess: Chess, f: Facts8x8): void {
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

// ---------------------------------------------------------------------------------------------
// Rask mobilitet direkte på Int8Array(64). Gir samme resultat som addMobilityReference.
// Ingen Chess-objekter, ingen strenger og ingen allokering per kall (unntatt fen() i chess-banen).
// Reglene følger chess.js 1.4 `_moves`: rokade krever rettighet, tomme felt og at kongen ikke står i
// sjakk eller passerer/havner på angrepet felt. Lovlighet sjekkes ved å gjøre trekket på brettet og
// angre det. Én forskjell fra chess.js: rokade krever at kongen står på e1/e8 (ellers kan ikke
// rettigheten gi rokade). Rettighet uten tårn gir rokade i både chess.js og denne telleren.
// ---------------------------------------------------------------------------------------------

/** Rokaderettigheter per side (hvit k/q, svart k/q). */
export interface CastleRights8x8 {
  wk: boolean;
  wq: boolean;
  bk: boolean;
  bq: boolean;
}

/** Ingen rokaderettigheter. Brukt når historikk og rokade ikke finnes (computeFacts8x8FromBoard). */
export const NO_CASTLE_RIGHTS_8X8: CastleRights8x8 = { wk: false, wq: false, bk: false, bq: false };

const MK_NORMAL = 0;
const MK_EP = 1;
const MK_SHORT = 2;
const MK_LONG = 3;
const MOB_MAX_PSEUDO = 1024;

// Forhåndsallokerte arbeidsbuffere. Brettet kopieres inn per kall og gjøres om og tilbake under kontroll.
const MOB_BOARD = new Int8Array(SQUARES_8X8);
const PM_FROM = new Int8Array(MOB_MAX_PSEUDO);
const PM_TO = new Int8Array(MOB_MAX_PSEUDO);
const PM_KIND = new Int8Array(MOB_MAX_PSEUDO);
const PM_KING_CAP = new Uint8Array(MOB_MAX_PSEUDO);

function pushPseudo(n: number, from: number, to: number, kind: number, kingCap: number): number {
  if (n >= MOB_MAX_PSEUDO) throw new Error('For mange pseudo-lovlige trekk i mobilitetsberegningen');
  PM_FROM[n] = from;
  PM_TO[n] = to;
  PM_KIND[n] = kind;
  PM_KING_CAP[n] = kingCap;
  return n + 1;
}

/** Første brikke-verdi på en stråle fra (r, c), 0 hvis strålen går ut av brettet. */
function rayHit(b: Int8Array, r: number, c: number, dr: number, dc: number): number {
  let nr = r + dr;
  let nc = c + dc;
  while (nr >= 0 && nr < BOARD_8X8 && nc >= 0 && nc < BOARD_8X8) {
    const p = b[nr * BOARD_8X8 + nc];
    if (p !== 0) return p;
    nr += dr;
    nc += dc;
  }
  return 0;
}

/** Angriper side `by` (1 hvit, -1 svart) feltet `sq`? Bønder, springere, konge og glidere. */
function isAttackedBy(b: Int8Array, sq: number, by: number): boolean {
  const r = (sq / BOARD_8X8) | 0;
  const c = sq % BOARD_8X8;
  // En angripende bonde står én rad bak feltet sett fra angriperens retning.
  const pr = r - by;
  if (pr >= 0 && pr < BOARD_8X8) {
    if (c > 0 && b[pr * BOARD_8X8 + c - 1] === by * PIECE_PAWN) return true;
    if (c < BOARD_8X8 - 1 && b[pr * BOARD_8X8 + c + 1] === by * PIECE_PAWN) return true;
  }
  for (let i = 0; i < 8; i++) {
    const nr = r + KNIGHT_DR[i];
    const nc = c + KNIGHT_DC[i];
    if (nr >= 0 && nr < BOARD_8X8 && nc >= 0 && nc < BOARD_8X8 && b[nr * BOARD_8X8 + nc] === by * PIECE_KNIGHT) {
      return true;
    }
    const kr = r + KING_DR[i];
    const kc = c + KING_DC[i];
    if (kr >= 0 && kr < BOARD_8X8 && kc >= 0 && kc < BOARD_8X8 && b[kr * BOARD_8X8 + kc] === by * PIECE_KING) {
      return true;
    }
  }
  for (let d = 0; d < 4; d++) {
    const o = rayHit(b, r, c, ORTHO_DR[d], ORTHO_DC[d]);
    if (o === by * PIECE_ROOK || o === by * PIECE_QUEEN) return true;
    const dg = rayHit(b, r, c, DIAG_DR[d], DIAG_DC[d]);
    if (dg === by * PIECE_BISHOP || dg === by * PIECE_QUEEN) return true;
  }
  return false;
}

/**
 * Pseudo-lovlige trekk for `color` (1 hvit, -1 svart) inn i PM_*-buffrene. Returnerer antallet.
 * Samme rekkefølge og betingelser som chess.js `_moves`. Trekk til samme felt fra samme brikke
 * finnes ikke to ganger (forvandling gir ett trekk, siden lovligheten er lik for alle fire).
 */
function genPseudo(b: Int8Array, color: number, kRight: boolean, qRight: boolean, ep: number): number {
  let n = 0;
  for (let from = 0; from < SQUARES_8X8; from++) {
    const p = b[from];
    if (p === 0 || p * color < 0) continue;
    const abs = p * color;
    const r = (from / BOARD_8X8) | 0;
    const c = from % BOARD_8X8;

    if (abs === PIECE_PAWN) {
      const nr = r + color;
      if (nr < 0 || nr >= BOARD_8X8) continue;
      const one = nr * BOARD_8X8 + c;
      if (b[one] === 0) {
        n = pushPseudo(n, from, one, MK_NORMAL, 0);
        if (r === (color === 1 ? 1 : 6)) {
          const two = one + BOARD_8X8 * color;
          if (b[two] === 0) n = pushPseudo(n, from, two, MK_NORMAL, 0);
        }
      }
      for (let dc = -1; dc <= 1; dc += 2) {
        const nc = c + dc;
        if (nc < 0 || nc >= BOARD_8X8) continue;
        const to = nr * BOARD_8X8 + nc;
        const tp = b[to];
        if (tp * color < 0) {
          n = pushPseudo(n, from, to, MK_NORMAL, tp === -color * PIECE_KING ? 1 : 0);
        } else if (to === ep) {
          n = pushPseudo(n, from, to, MK_EP, 0);
        }
      }
      continue;
    }

    if (abs === PIECE_KNIGHT || abs === PIECE_KING) {
      const dr = abs === PIECE_KNIGHT ? KNIGHT_DR : KING_DR;
      const dc = abs === PIECE_KNIGHT ? KNIGHT_DC : KING_DC;
      for (let i = 0; i < 8; i++) {
        const nr = r + dr[i];
        const nc = c + dc[i];
        if (nr < 0 || nr >= BOARD_8X8 || nc < 0 || nc >= BOARD_8X8) continue;
        const to = nr * BOARD_8X8 + nc;
        const tp = b[to];
        if (tp === 0) n = pushPseudo(n, from, to, MK_NORMAL, 0);
        else if (tp * color < 0) n = pushPseudo(n, from, to, MK_NORMAL, tp === -color * PIECE_KING ? 1 : 0);
      }
      // Rokade: kongen må stå på hjemmefeltet. Rettighet, tomme felt og angrepsfrie felt må finnes.
      if (abs === PIECE_KING && from === (color === 1 ? 4 : 60)) {
        const enemy = -color;
        if (
          kRight &&
          b[from + 1] === 0 &&
          b[from + 2] === 0 &&
          !isAttackedBy(b, from, enemy) &&
          !isAttackedBy(b, from + 1, enemy) &&
          !isAttackedBy(b, from + 2, enemy)
        ) {
          n = pushPseudo(n, from, from + 2, MK_SHORT, 0);
        }
        if (
          qRight &&
          b[from - 1] === 0 &&
          b[from - 2] === 0 &&
          b[from - 3] === 0 &&
          !isAttackedBy(b, from, enemy) &&
          !isAttackedBy(b, from - 1, enemy) &&
          !isAttackedBy(b, from - 2, enemy)
        ) {
          n = pushPseudo(n, from, from - 2, MK_LONG, 0);
        }
      }
      continue;
    }

    // Glidere: løper (diagonalt), tårn (ortogonalt), dronning (begge)
    const ortho = abs === PIECE_ROOK || abs === PIECE_QUEEN;
    const diag = abs === PIECE_BISHOP || abs === PIECE_QUEEN;
    for (let d = 0; d < 4; d++) {
      for (let pass = 0; pass < 2; pass++) {
        if (pass === 0 && !ortho) continue;
        if (pass === 1 && !diag) continue;
        const dr = pass === 0 ? ORTHO_DR[d] : DIAG_DR[d];
        const dc = pass === 0 ? ORTHO_DC[d] : DIAG_DC[d];
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < BOARD_8X8 && nc >= 0 && nc < BOARD_8X8) {
          const to = nr * BOARD_8X8 + nc;
          const tp = b[to];
          if (tp === 0) {
            n = pushPseudo(n, from, to, MK_NORMAL, 0);
          } else {
            if (tp * color < 0) n = pushPseudo(n, from, to, MK_NORMAL, tp === -color * PIECE_KING ? 1 : 0);
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    }
  }
  return n;
}

/**
 * Lovlige trekk for én side, telt inn i `arr` (antall ulike målfelt per fra-felt, uten kongefangst).
 * Returnerer antall lovlige trekk, inkludert kongefangst (brukes til terminalsjekken).
 * `b` må være MOB_BOARD. Brettet gjøres om og tilbake for hvert trekk.
 */
function sideMobility(b: Int8Array, color: number, kRight: boolean, qRight: boolean, ep: number, arr: Int8Array): number {
  let kingSq = -1;
  for (let sq = 0; sq < SQUARES_8X8; sq++) {
    if (b[sq] === color * PIECE_KING) {
      kingSq = sq;
      break;
    }
  }
  const n = genPseudo(b, color, kRight, qRight, ep);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const from = PM_FROM[i];
    const to = PM_TO[i];
    const kind = PM_KIND[i];
    const piece = b[from];

    let capSq = -1;
    let savedCap = 0;
    let rf = -1;
    let rt = -1;
    let savedRf = 0;
    let savedRt = 0;
    const savedTo = b[to];
    if (kind === MK_EP) {
      // En passant: den slåtte bonden står på samme rad som den som slår, i kolonnen til målfeltet.
      capSq = to - BOARD_8X8 * color;
      savedCap = b[capSq];
      b[capSq] = 0;
    } else if (kind === MK_SHORT) {
      rf = from + 3;
      rt = from + 1;
    } else if (kind === MK_LONG) {
      rf = from - 4;
      rt = from - 1;
    }
    if (rf >= 0) {
      savedRf = b[rf];
      savedRt = b[rt];
      b[rt] = b[rf];
      b[rf] = 0;
    }
    b[from] = 0;
    b[to] = piece;

    const ks = piece === color * PIECE_KING ? to : kingSq;
    // Ingen konge gir ingen lovlighetssjekk, som i chess.js.
    const legal = ks < 0 || !isAttackedBy(b, ks, -color);

    b[to] = savedTo;
    b[from] = piece;
    if (rf >= 0) {
      b[rt] = savedRt;
      b[rf] = savedRf;
    }
    if (capSq >= 0) b[capSq] = savedCap;

    if (legal) {
      total++;
      if (PM_KING_CAP[i] === 0) arr[from]++;
    }
  }
  return total;
}

/**
 * Mobilitet for begge sider fra brett og rettigheter. Fyller f.mobility og returnerer antall lovlige
 * trekk for siden i trekket (inkludert kongefangst). Nullstiller f.mobility først.
 */
function mobilityCore(
  board: Int8Array,
  turn: PlayerColor,
  cr: CastleRights8x8,
  ep: number,
  f: Facts8x8
): number {
  const t = turn === 1 ? 1 : -1;
  f.mobility[0].fill(0);
  f.mobility[1].fill(0);
  MOB_BOARD.set(board);
  const moverIdx = t === 1 ? 0 : 1;
  const mK = t === 1 ? cr.wk : cr.bk;
  const mQ = t === 1 ? cr.wq : cr.bq;
  const oK = t === 1 ? cr.bk : cr.wk;
  const oQ = t === 1 ? cr.bq : cr.wq;
  const legal = sideMobility(MOB_BOARD, t, mK, mQ, ep, f.mobility[moverIdx]);
  // Den andre siden får sine trekk fra stillingen med byttet tur: ingen en passant, rettighetene beholdes.
  sideMobility(MOB_BOARD, -t, oK, oQ, -1, f.mobility[1 - moverIdx]);
  return legal;
}

/** Samme som chess.js isInsufficientMaterial, gjort fra brettet. */
function insufficientMaterialFromBoard(board: Int8Array): boolean {
  let numPieces = 0;
  let bishops = 0;
  let knights = 0;
  let bishopSum = 0;
  for (let sq = 0; sq < SQUARES_8X8; sq++) {
    const p = board[sq];
    if (p === 0) continue;
    numPieces++;
    const abs = p > 0 ? p : -p;
    if (abs === PIECE_BISHOP) {
      bishops++;
      bishopSum += (((sq / BOARD_8X8) | 0) + (sq % BOARD_8X8)) & 1;
    } else if (abs === PIECE_KNIGHT) {
      knights++;
    }
  }
  if (numPieces === 2) return true;
  if (numPieces === 3 && (bishops === 1 || knights === 1)) return true;
  if (numPieces === bishops + 2) return bishopSum === 0 || bishopSum === bishops;
  return false;
}

/** Feltindeks for en passant fra FEN-feltet (-1 hvis `-`). Kalles med fen() bare én gang per stilling. */
function epSquareFromFen(fen: string): number {
  const ep = fen.split(' ')[3];
  return ep === '-' ? -1 : algebraicToSquare8x8(ep);
}

/** Mobilitet fra chess-objektet: rettigheter og en passant fra stillingen, remis fra chess.js. */
function addMobility(chess: Chess, board: Int8Array, f: Facts8x8): void {
  const turn: PlayerColor = chess.turn() === 'w' ? 1 : -1;
  const w = chess.getCastlingRights('w');
  const b = chess.getCastlingRights('b');
  const cr: CastleRights8x8 = { wk: w.k, wq: w.q, bk: b.k, bq: b.q };
  const legal = mobilityCore(board, turn, cr, epSquareFromFen(chess.fen()), f);
  // Samme terminalregel som før: ingen lovlige trekk for siden i trekket, eller remis.
  if (
    legal === 0 ||
    chess.isDrawByFiftyMoves() ||
    chess.isInsufficientMaterial() ||
    chess.isThreefoldRepetition()
  ) {
    f.mobility[0].fill(0);
    f.mobility[1].fill(0);
  }
}

/**
 * Mobilitet fra brett, tur, rokaderettigheter og en passant-felt (-1 hvis ingen). Gir samme `mobility`
 * som addMobilityReference på tilsvarende stilling med halvtrekk 0 og uten historikk. Terminal er
 * matt/patt eller for lite materiale, som i computeFacts8x8FromBoard. Fyller f.mobility fra nullstilt.
 */
export function mobilityFromBoard8x8(
  board: Int8Array,
  turn: PlayerColor,
  castleRights: CastleRights8x8,
  epSquare: number,
  f: Facts8x8
): void {
  const legal = mobilityCore(board, turn, castleRights, epSquare, f);
  if (legal === 0 || insufficientMaterialFromBoard(board)) {
    f.mobility[0].fill(0);
    f.mobility[1].fill(0);
  }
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
  addMobility(chess, board, f);
  addDominance(f);
  return f;
}

/**
 * Samme som computeFacts8x8, men mobilitet fra den gamle chess.js-referansen (addMobilityReference).
 * Brukes bare av tester og målinger for å sammenligne.
 */
export function computeFacts8x8Reference(chess: Chess, out?: Facts8x8): Facts8x8 {
  const f = out ?? createFacts8x8();
  resetFacts8x8(f);
  const { board } = extractInt8Board8x8FromChess(chess);
  addGeometry(board, f);
  addMobilityReference(chess, f);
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

/** Kaster feil for ugyldig brett, med samme krav som chess.js/fenFromBoard8x8 (64 felt, kjente koder, én konge hver). */
function validateBoard8x8(board: Int8Array): void {
  if (board.length !== SQUARES_8X8) throw new Error(`Brettet må ha 64 felt, fikk ${board.length}`);
  let whiteKings = 0;
  let blackKings = 0;
  for (let sq = 0; sq < SQUARES_8X8; sq++) {
    const p = board[sq];
    const abs = p > 0 ? p : -p;
    if (abs > PIECE_KING) throw new Error(`Ugyldig brikkekode ${p} på felt ${sq}`);
    if (p === PIECE_KING) whiteKings++;
    else if (p === -PIECE_KING) blackKings++;
  }
  if (whiteKings !== 1 || blackKings !== 1) throw new Error('Stillingen må ha nøyaktig én hvit og én svart konge');
}

/**
 * Samme facts som computeFacts8x8, men fra brett og tur alene (uten chess.js-historikk).
 *
 * Rokaderettigheter og en passant-felt sendes inn (samme som stillingen de er lagret fra). Remis etter
 * tre like stillinger og 50-trekksregelen oppdages ikke, fordi historikk og halvtrekkstelling ikke finnes.
 * Terminal stilling er matt, patt eller for lite materiale.
 */
export function computeFacts8x8FromRecord(
  board: Int8Array,
  turn: PlayerColor,
  castleRights: CastleRights8x8,
  epSquare: number,
  out?: Facts8x8
): Facts8x8 {
  validateBoard8x8(board);
  const f = out ?? createFacts8x8();
  resetFacts8x8(f);
  addGeometry(board, f);
  mobilityFromBoard8x8(board, turn, castleRights, epSquare, f);
  addDominance(f);
  return f;
}

/**
 * Samme facts som computeFacts8x8, men fra brett og tur alene, uten rokade og en passant (`- -`).
 * Mobilitet kan da avvike fra den ekte stillingen: rokade (g1/c1/g8/c8) og bondefangst på en
 * passant-felt mangler. Brukes ved replay der bare brettet er lagret. Se computeFacts8x8FromRecord.
 */
export function computeFacts8x8FromBoard(board: Int8Array, turn: PlayerColor, out?: Facts8x8): Facts8x8 {
  return computeFacts8x8FromRecord(board, turn, NO_CASTLE_RIGHTS_8X8, -1, out);
}
