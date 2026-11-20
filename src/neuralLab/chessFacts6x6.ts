/**
 * Objektive sjakkfakta for 6x6 (OpenZero 6MV2), regnet fra sjakkreglene alene.
 *
 * Samme definisjoner som chessFacts5x5.ts, bare for 36 felt og State6x6.
 * Ingen vurderinger, ingen brikkeverdier og ingen vekter. Feltindeks som i motoren:
 * index = rad * 6 + kolonne, rad 0 = hvits grunnlinje. Indeks 0 i faktaarrayene = hvit, 1 = svart.
 *
 * Tolkninger (samme som 5×5, den mest bokstavelige lesningen av oppgaven):
 * - "Angrep" er pseudo-lovlig: bindinger og sjakk ignoreres. Et felt regnes som angrepet også når
 *   en brikke (egen eller motstanders) står der. Glidere stopper ved første brikke i strålen, og
 *   feltet med den brikken regnes med.
 * - Bønder angriper bare de to diagonale feltene fremover, uansett om det står en brikke der.
 * - Kongens kontrollfelt (`kingNeighbour`) er union over alle kongene til siden.
 * - `pawnPath` er union over alle bønder til siden.
 * - `latent` fjerner alle egne brikker (inkludert egen konge) og regner angrepet for brikken
 *   på det brettet. Motstanderens brikker blokkerer fortsatt. Egen brikke står fortsatt på sitt felt.
 * - `mobility` teller ulike målfelter blant lovlige trekk for hver brikke. Siden som ikke er i
 *   trekket får sine lovlige trekk ved å kopiere stillingen med motsatt `turn`.
 * - Ved terminal stilling er `mobility` 0 for begge sider.
 * - `dominanceClass` er definert fra hvits synspunkt (w = attackCount[0], b = attackCount[1]).
 * - `attackerTypeCount` er `attackCount` delt på brikketype (0 bonde .. 5 konge). Summen over
 *   typene er lik `attackCount`.
 *
 * Motorens regler for bonde (ett skritt, ingen dobbelskritt, ingen en passant), forvandling på
 * siste rad og rokade (finnes ikke) er de samme som 5×5, så ingen tolkning er nødvendig for dem.
 *
 * Maks verdier: potensial og mobilitet er 20 på 6×6 (dronning i midten). Brukes i featureSets6x6.ts.
 *
 * Ytelse: `computeFacts6x6` bruker faste retningstabeller og skriver direkte i `out`. Unntaket er
 * `mobility`, som bruker `generateLegalMoves6x6` som oppgaven krever og derfor allokerer.
 */

import { PIECE_BISHOP, PIECE_KING, PIECE_KNIGHT, PIECE_PAWN, PIECE_QUEEN, PIECE_ROOK, PlayerColor } from './fiveByFiveEngine';
import { generateLegalMoves6x6, Move6x6, State6x6 } from './multiBoardTransferEngine';

export const BOARD_6X6 = 6;
export const SQUARES_6X6 = 36;

export interface Facts6x6 {
  // Alle arrays har lengde 36 (feltindeks som i motoren). Indeks 0 = hvit, 1 = svart.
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
const MOBILITY_SEEN = new Uint8Array(SQUARES_6X6 * SQUARES_6X6);

/** Seks Int8Array(36), én per brikketype 0..5. */
function makeTypeCounts(): Int8Array[] {
  const out: Int8Array[] = [];
  for (let t = 0; t < 6; t++) out.push(new Int8Array(SQUARES_6X6));
  return out;
}

export function createFacts6x6(): Facts6x6 {
  return {
    attackCount: [new Int8Array(SQUARES_6X6), new Int8Array(SQUARES_6X6)],
    attackerTypeCount: [makeTypeCounts(), makeTypeCounts()],
    potential: [new Int8Array(SQUARES_6X6), new Int8Array(SQUARES_6X6)],
    attacked: [new Int8Array(SQUARES_6X6), new Int8Array(SQUARES_6X6)],
    latent: [new Int8Array(SQUARES_6X6), new Int8Array(SQUARES_6X6)],
    mobility: [new Int8Array(SQUARES_6X6), new Int8Array(SQUARES_6X6)],
    kingNeighbour: [new Uint8Array(SQUARES_6X6), new Uint8Array(SQUARES_6X6)],
    pawnPath: [new Uint8Array(SQUARES_6X6), new Uint8Array(SQUARES_6X6)],
    dominanceClass: new Uint8Array(SQUARES_6X6),
  };
}

function resetFacts(f: Facts6x6): void {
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
  const r = (sq / BOARD_6X6) | 0;
  const c = sq % BOARD_6X6;
  let count = 0;

  if (abs === PIECE_PAWN) {
    const nr = r + color;
    if (nr >= 0 && nr < BOARD_6X6) {
      for (let dc = -1; dc <= 1; dc += 2) {
        const nc = c + dc;
        if (nc >= 0 && nc < BOARD_6X6) {
          count++;
          if (sink !== null) sink[nr * BOARD_6X6 + nc]++;
          if (typeSink !== null) typeSink[nr * BOARD_6X6 + nc]++;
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
      if (nr >= 0 && nr < BOARD_6X6 && nc >= 0 && nc < BOARD_6X6) {
        count++;
        if (sink !== null) sink[nr * BOARD_6X6 + nc]++;
        if (typeSink !== null) typeSink[nr * BOARD_6X6 + nc]++;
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
  while (nr >= 0 && nr < BOARD_6X6 && nc >= 0 && nc < BOARD_6X6) {
    const t = nr * BOARD_6X6 + nc;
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

/** Teller ulike (fra, til)-par per fra-felt. `arr` får antall ulike målfelter per fra-felt. */
function countDistinctTargets(moves: Move6x6[], arr: Int8Array): void {
  for (let i = 0; i < moves.length; i++) {
    const key = moves[i].from * SQUARES_6X6 + moves[i].to;
    if (MOBILITY_SEEN[key] === 0) {
      MOBILITY_SEEN[key] = 1;
      arr[moves[i].from]++;
    }
  }
  for (let i = 0; i < moves.length; i++) {
    MOBILITY_SEEN[moves[i].from * SQUARES_6X6 + moves[i].to] = 0;
  }
}

/**
 * Beregner alle faktaarrayene for `state`. Gjenbruker `out` hvis gitt (nullstilles først).
 */
export function computeFacts6x6(state: State6x6, out?: Facts6x6): Facts6x6 {
  const f = out ?? createFacts6x6();
  resetFacts(f);
  const board = state.board;

  for (let sq = 0; sq < SQUARES_6X6; sq++) {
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

    if (abs === PIECE_KING) {
      const r = (sq / BOARD_6X6) | 0;
      const c = sq % BOARD_6X6;
      for (let i = 0; i < 8; i++) {
        const nr = r + KING_DR[i];
        const nc = c + KING_DC[i];
        if (nr >= 0 && nr < BOARD_6X6 && nc >= 0 && nc < BOARD_6X6) {
          f.kingNeighbour[side][nr * BOARD_6X6 + nc] = 1;
        }
      }
    }

    if (abs === PIECE_PAWN) {
      // Hvit bonde går mot økende rad til rad 5, svart mot minkende rad til rad 0.
      const r = (sq / BOARD_6X6) | 0;
      const c = sq % BOARD_6X6;
      if (color === 1) {
        for (let nr = r + 1; nr < BOARD_6X6; nr++) f.pawnPath[side][nr * BOARD_6X6 + c] = 1;
      } else {
        for (let nr = r - 1; nr >= 0; nr--) f.pawnPath[side][nr * BOARD_6X6 + c] = 1;
      }
    }
  }

  if (!state.isTerminal) {
    const moverSide = state.turn === 1 ? 0 : 1;
    countDistinctTargets(generateLegalMoves6x6(state), f.mobility[moverSide]);
    const other: State6x6 = { ...state, turn: (-state.turn) as PlayerColor };
    countDistinctTargets(generateLegalMoves6x6(other), f.mobility[1 - moverSide]);
  }

  for (let sq = 0; sq < SQUARES_6X6; sq++) {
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

  return f;
}
