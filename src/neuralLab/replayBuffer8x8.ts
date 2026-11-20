import { INPUT_DIM_8X8 } from './eightByEightBrain';
import { FEATURE_SET_8X8_DIMS } from './featureSets8x8';
import { SeededRandom } from './prng';

/**
 * Maks antall ikke-null inntak per kodet 8×8-tensor (bare de 842 første inntakene lagres sparsomt).
 * En stilling har høyst 32 brikker (32 inntak), pluss metaverdier (768..772), gjentakelsesstatus (771/772)
 * og summene 840/841. Med gjentakelsesskanning av (SCAN_REPETITION_MOVES_8X8 = false) er 773..839 alltid 0.
 * 64 gir god margin. Faktadelen (842..2121, 8MV2) lagres ikke sparsomt: den er tett og regnes ved uttak.
 */
const MAX_ENTRIES = 64;

/** Antall felt på brettet (8×8). */
const SQUARES_8X8 = 64;

/** Full inntakslengde for 8MV2 (sett D). Faktadelen 842..2121 fylles av encoder i sampleBatch. */
const FULL_DIM_8X8 = FEATURE_SET_8X8_DIMS.D;

/**
 * Koder som fyller fakta-delen (indeks 842 og oppover) av inntaksvektoren fra brett, tur, rokaderettigheter
 * og en passant-felt. Skriver bare indeksene fra 842; de første 842 verdiene kommer fra den sparsomme lagringen.
 * castle: bit 1 = K, 2 = Q, 4 = k, 8 = q. ep: en passant-felt (0..63), -1 uten.
 */
export type BoardFactEncoder8x8 = (
  board: Int8Array,
  turn: number,
  castle: number,
  ep: number,
  out: Float32Array
) => void;

/** Brett og stilling for én side av en overgang. Brukes bare når bufferen lagrer brett (storeBoards). */
export interface BoardRecord8x8 {
  board: Int8Array;
  turn: number;
  castle: number;
  ep: number;
}

/** Ny tom brettpost (64 felt, hvit å trekke, ingen rokade, ingen en passant). */
export function newBoardRecord8x8(): BoardRecord8x8 {
  return { board: new Int8Array(SQUARES_8X8), turn: 1, castle: 0, ep: -1 };
}

/**
 * Sparsom sirkulær replay-buffer for 8×8-overganger (tensorS, tensorSNext, terminalReward, isTerminal).
 * Tensorene er ferdig kodet (842 inntak) når de legges inn, slik at bufferen ikke trenger chess.js.
 * Hver tensor lagres som indeks (Uint16) og verdi (Float32) for bare de ikke-null inntakene.
 * Kapasitet 40 000 gir omtrent 31 MB.
 *
 * Valgfri brettlagring (storeBoards, 8MV2): brett, tur, rokade og en passant lagres også for s og sNext,
 * slik at faktadelen (842 og oppover) kan regnes ved uttak i sampleBatch. Av som standard, og da er
 * lagringen og resultatet uendret.
 */
export class SparseReplayBuffer8x8 {
  public static readonly MAX_ENTRIES = MAX_ENTRIES;

  public readonly capacity: number;
  public readonly storeBoards: boolean;
  public size: number = 0;
  public writeIdx: number = 0;

  private idxS: Uint16Array;
  private valS: Float32Array;
  private countS: Uint8Array;
  private idxSNext: Uint16Array;
  private valSNext: Float32Array;
  private countSNext: Uint8Array;
  private rewards: Float32Array;
  private terminals: Uint8Array;
  // Brett, tur, rokade og en passant for s og sNext. Lengde 0 når storeBoards er av.
  private boardS: Int8Array;
  private turnS: Int8Array;
  private castleS: Uint8Array;
  private epS: Int8Array;
  private boardSNext: Int8Array;
  private turnSNext: Int8Array;
  private castleSNext: Uint8Array;
  private epSNext: Int8Array;

  constructor(capacity: number = 40000, storeBoards: boolean = false) {
    this.capacity = capacity;
    this.storeBoards = storeBoards;
    this.idxS = new Uint16Array(capacity * MAX_ENTRIES);
    this.valS = new Float32Array(capacity * MAX_ENTRIES);
    this.countS = new Uint8Array(capacity);
    this.idxSNext = new Uint16Array(capacity * MAX_ENTRIES);
    this.valSNext = new Float32Array(capacity * MAX_ENTRIES);
    this.countSNext = new Uint8Array(capacity);
    this.rewards = new Float32Array(capacity);
    this.terminals = new Uint8Array(capacity);
    const boardLen = storeBoards ? capacity * SQUARES_8X8 : 0;
    const slotLen = storeBoards ? capacity : 0;
    this.boardS = new Int8Array(boardLen);
    this.turnS = new Int8Array(slotLen);
    this.castleS = new Uint8Array(slotLen);
    this.epS = new Int8Array(slotLen);
    this.boardSNext = new Int8Array(boardLen);
    this.turnSNext = new Int8Array(slotLen);
    this.castleSNext = new Uint8Array(slotLen);
    this.epSNext = new Int8Array(slotLen);
  }

  /**
   * Legger en overgang inn i bufferen. tensorS og tensorSNext er ferdig kodede tensorer (kopieres inn fra
   * de første 842 verdiene). terminalReward er fra perspektivet til spilleren som trakk i s.
   * Med storeBoards må recS og recSNext oppgis (brett og stilling for s og sNext).
   */
  public push(
    tensorS: Float32Array,
    tensorSNext: Float32Array,
    terminalReward: number,
    isTerminal: boolean,
    recS?: BoardRecord8x8,
    recSNext?: BoardRecord8x8
  ): void {
    const slot = this.writeIdx;
    const base = slot * MAX_ENTRIES;

    this.countS[slot] = this.storeSparse(tensorS, this.idxS, this.valS, base);
    this.countSNext[slot] = this.storeSparse(tensorSNext, this.idxSNext, this.valSNext, base);

    if (this.storeBoards) {
      if (!recS || !recSNext) {
        throw new Error('Erfaringsminnet for 8MV2 lagrer brett, men push fikk ikke brett for s og sNext');
      }
      const bb = slot * SQUARES_8X8;
      this.boardS.set(recS.board, bb);
      this.turnS[slot] = recS.turn;
      this.castleS[slot] = recS.castle;
      this.epS[slot] = recS.ep;
      this.boardSNext.set(recSNext.board, bb);
      this.turnSNext[slot] = recSNext.turn;
      this.castleSNext[slot] = recSNext.castle;
      this.epSNext[slot] = recSNext.ep;
    }

    this.rewards[slot] = terminalReward;
    this.terminals[slot] = isTerminal ? 1 : 0;

    this.writeIdx = (slot + 1) % this.capacity;
    if (this.size < this.capacity) {
      this.size++;
    }
  }

  /**
   * Trekker en tilfeldig minibatch og legger den ut i de forhåndsallokerte tensorene.
   * Returnerer faktisk batchstørrelse (min av batchSize og buffer-størrelse).
   * Med storeBoards og oppgitt encoder fylles faktadelen (indeks 842 og oppover) av outS fra brettet.
   * encoderNext brukes for sNext, og bare for ikke-terminale overganger (terminal sNext brukes ikke til forward).
   * Uten encoder, eller uten storeBoards, er resultatet som før. Ved encoder må outS og outSNext ha full
   * inntakslengde (2122). En tom rad allokeres med full lengde når en encoder er oppgitt.
   */
  public sampleBatch(
    batchSize: number,
    rng: SeededRandom,
    outS: Float32Array[],
    outSNext: Float32Array[],
    outRewards: Float32Array,
    outTerminals: Uint8Array,
    encoder?: BoardFactEncoder8x8,
    encoderNext?: BoardFactEncoder8x8
  ): number {
    const actual = Math.min(batchSize, this.size);
    const rowDim = encoder || encoderNext ? FULL_DIM_8X8 : INPUT_DIM_8X8;
    for (let i = 0; i < actual; i++) {
      const idx = rng.nextInt(this.size);
      const base = idx * MAX_ENTRIES;

      if (!outS[i]) {
        outS[i] = new Float32Array(rowDim);
      }
      if (!outSNext[i]) {
        outSNext[i] = new Float32Array(rowDim);
      }

      this.scatterSparse(outS[i], this.idxS, this.valS, this.countS[idx], base);
      this.scatterSparse(outSNext[i], this.idxSNext, this.valSNext, this.countSNext[idx], base);

      if (this.storeBoards) {
        const bb = idx * SQUARES_8X8;
        if (encoder) {
          encoder(
            this.boardS.subarray(bb, bb + SQUARES_8X8),
            this.turnS[idx],
            this.castleS[idx],
            this.epS[idx],
            outS[i]
          );
        }
        if (encoderNext && this.terminals[idx] === 0) {
          encoderNext(
            this.boardSNext.subarray(bb, bb + SQUARES_8X8),
            this.turnSNext[idx],
            this.castleSNext[idx],
            this.epSNext[idx],
            outSNext[i]
          );
        }
      }

      outRewards[i] = this.rewards[idx];
      outTerminals[i] = this.terminals[idx];
    }
    return actual;
  }

  public clear(): void {
    this.size = 0;
    this.writeIdx = 0;
    this.countS.fill(0);
    this.countSNext.fill(0);
    this.rewards.fill(0);
    this.terminals.fill(0);
    if (this.storeBoards) {
      this.boardS.fill(0);
      this.turnS.fill(0);
      this.castleS.fill(0);
      this.epS.fill(0);
      this.boardSNext.fill(0);
      this.turnSNext.fill(0);
      this.castleSNext.fill(0);
      this.epSNext.fill(0);
    }
  }

  public getMemoryUsageBytes(): number {
    return (
      this.idxS.byteLength +
      this.valS.byteLength +
      this.countS.byteLength +
      this.idxSNext.byteLength +
      this.valSNext.byteLength +
      this.countSNext.byteLength +
      this.rewards.byteLength +
      this.terminals.byteLength +
      this.boardS.byteLength +
      this.turnS.byteLength +
      this.castleS.byteLength +
      this.epS.byteLength +
      this.boardSNext.byteLength +
      this.turnSNext.byteLength +
      this.castleSNext.byteLength +
      this.epSNext.byteLength
    );
  }

  /** Skriver de ikke-null inntakene i tensoren til indeks/verdi-arrayene fra base. Returnerer antall. */
  private storeSparse(
    tensor: Float32Array,
    idxArr: Uint16Array,
    valArr: Float32Array,
    base: number
  ): number {
    let n = 0;
    for (let i = 0; i < INPUT_DIM_8X8; i++) {
      const v = tensor[i];
      if (v !== 0.0) {
        if (n >= MAX_ENTRIES) {
          throw new Error('8×8-tensoren har flere ikke-null inntak enn MAX_ENTRIES');
        }
        idxArr[base + n] = i;
        valArr[base + n] = v;
        n++;
      }
    }
    return n;
  }

  /** Nuller ut out-vektoren og legger de lagrede inntakene inn i den. */
  private scatterSparse(
    out: Float32Array,
    idxArr: Uint16Array,
    valArr: Float32Array,
    count: number,
    base: number
  ): void {
    out.fill(0.0);
    for (let k = 0; k < count; k++) {
      out[idxArr[base + k]] = valArr[base + k];
    }
  }
}
