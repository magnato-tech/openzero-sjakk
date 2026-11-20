import { State6x6 } from './multiBoardTransferEngine';
import { encodeState6x6ToTensor, INPUT_DIM_6X6 } from './sixBySixBrain';
import { SeededRandom } from './prng';

/** Maks antall ikke-null inntak per stilling. Den kodede 478-tensoren er nesten bare nuller. */
const MAX_ENTRIES = 56;

/** Antall felt på brettet (6×6). */
const SQUARES_6X6 = 36;

/**
 * Koder som fyller fakta-delen (indeks 478 og oppover) av inntaksvektoren fra brett og tur.
 * Skriver bare indeksene fra 478; de første 478 verdiene kommer fra den sparsomme lagringen.
 */
export type BoardFactEncoder = (board: Int8Array, turn: number, out: Float32Array) => void;

/**
 * Lagret form for 6×6-replay-bufferen. Inntakene pakkes tett: countS/countSNext er antall inntak per
 * overgang, og idx/val er de brukte inntakene etter hverandre. Lærerfeltene (plan 033) tas med bare når
 * minst én overgang har lærerverdi, så standardlagringen er uendret. Eldre data uten dem gir ingen lærer.
 * Brettfeltene (6MV2) tas med bare når bufferen lagrer brett (storeBoards). Eldre data uten dem gir ingen brett.
 */
export interface SerializedReplayBuffer6x6 {
  capacity: number;
  size: number;
  writeIdx: number;
  countS: number[];
  idxS: number[];
  valS: number[];
  countSNext: number[];
  idxSNext: number[];
  valSNext: number[];
  rewards: number[];
  terminals: number[];
  teacherTargets?: number[];
  hasTeacher?: number[];
  /** Brett for s, 36 verdier per overgang etter hverandre (bare med storeBoards). */
  boardsS?: number[];
  turnsS?: number[];
  /** Brett for sNext, 36 verdier per overgang etter hverandre (bare med storeBoards). */
  boardsSNext?: number[];
  turnsSNext?: number[];
}

/**
 * Sparsom sirkulær replay-buffer for 6×6-overganger (s, s_next, terminalReward, isTerminal).
 * Hver stilling lagres som indeks (Uint16) og verdi (Float32) for bare de ikke-null inntakene,
 * slik at en overgang tar rundt 0,5 kB i stedet for 3,8 kB for to tette 478-vektorer.
 * Kapasitet 60 000 gir ca. 40 MB.
 *
 * Valgfri lærerverdi (plan 033): teacherTargets[i] er D1-verdien for s, gyldig der hasTeacher[i] === 1.
 * Uten lærerverdi er hasTeacher 0 for overgangen, og læringen er uendret.
 *
 * Valgfri brettlagring (storeBoards, 6MV2): brettet og hvem som er i trekk lagres også for s og sNext,
 * slik at faktadelen av inntaket (indeks 478 og oppover) kan regnes ved uttak i sampleBatch. Av som
 * standard, og da er lagringen og formatet uendret.
 */
export class SparseReplayBuffer6x6 {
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
  public teacherTargets: Float32Array;
  public hasTeacher: Uint8Array;
  // Brett og tur for s og sNext. Lengde 0 når storeBoards er av.
  private boardS: Int8Array;
  private turnS: Int8Array;
  private boardSNext: Int8Array;
  private turnSNext: Int8Array;

  /** Felles mellomlager for kodingen før innlagring. Brukes av push og må ikke deles mellom kall. */
  private scratch: Float32Array = new Float32Array(INPUT_DIM_6X6);

  constructor(capacity: number = 60000, storeBoards: boolean = false) {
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
    this.teacherTargets = new Float32Array(capacity);
    this.hasTeacher = new Uint8Array(capacity);
    const boardLen = storeBoards ? capacity * SQUARES_6X6 : 0;
    const turnLen = storeBoards ? capacity : 0;
    this.boardS = new Int8Array(boardLen);
    this.turnS = new Int8Array(turnLen);
    this.boardSNext = new Int8Array(boardLen);
    this.turnSNext = new Int8Array(turnLen);
  }

  /**
   * Legger en overgang inn i bufferen. terminalReward er fra perspektivet til spilleren som trakk i s.
   * teacherValue er valgfri: når den er satt, lagres den som lærerverdi for s.
   */
  public push(
    s: State6x6,
    sNext: State6x6,
    terminalReward: number,
    isTerminal: boolean,
    teacherValue?: number
  ): void {
    const slot = this.writeIdx;
    const base = slot * MAX_ENTRIES;

    encodeState6x6ToTensor(s, this.scratch, 0);
    this.countS[slot] = this.storeSparse(this.scratch, this.idxS, this.valS, base);

    encodeState6x6ToTensor(sNext, this.scratch, 0);
    this.countSNext[slot] = this.storeSparse(this.scratch, this.idxSNext, this.valSNext, base);

    if (this.storeBoards) {
      const bb = slot * SQUARES_6X6;
      this.boardS.set(s.board, bb);
      this.turnS[slot] = s.turn;
      this.boardSNext.set(sNext.board, bb);
      this.turnSNext[slot] = sNext.turn;
    }

    this.rewards[slot] = terminalReward;
    this.terminals[slot] = isTerminal ? 1 : 0;
    if (teacherValue !== undefined) {
      this.teacherTargets[slot] = teacherValue;
      this.hasTeacher[slot] = 1;
    } else {
      this.hasTeacher[slot] = 0;
    }

    this.writeIdx = (slot + 1) % this.capacity;
    if (this.size < this.capacity) {
      this.size++;
    }
  }

  /**
   * Trekker en tilfeldig minibatch og legger den ut i de forhåndsallokerte tensorene.
   * Returnerer faktisk batchstørrelse (min av batchSize og buffer-størrelse).
   * Lærerfeltene fylles bare når utbufferne er oppgitt.
   *
   * Med storeBoards og oppgitt encoder fylles faktadelen (indeks 478 og oppover) av outS fra brettet.
   * encoderNext brukes for sNext, og bare for ikke-terminale overganger (terminal sNext brukes ikke til forward).
   * Uten encoder, eller uten storeBoards, er resultatet som før. Ved encoder må outS og outSNext være
   * forhåndsallokert med full inntakslengde (1198), for en tom rad allokeres 478 verdier.
   */
  public sampleBatch(
    batchSize: number,
    rng: SeededRandom,
    outS: Float32Array[],
    outSNext: Float32Array[],
    outRewards: Float32Array,
    outTerminals: Uint8Array,
    outTeacherTargets?: Float32Array,
    outHasTeacher?: Uint8Array,
    encoder?: BoardFactEncoder,
    encoderNext?: BoardFactEncoder
  ): number {
    const actual = Math.min(batchSize, this.size);
    for (let i = 0; i < actual; i++) {
      const idx = rng.nextInt(this.size);
      const base = idx * MAX_ENTRIES;

      if (!outS[i]) {
        outS[i] = new Float32Array(INPUT_DIM_6X6);
      }
      if (!outSNext[i]) {
        outSNext[i] = new Float32Array(INPUT_DIM_6X6);
      }

      this.scatterSparse(outS[i], this.idxS, this.valS, this.countS[idx], base);
      this.scatterSparse(outSNext[i], this.idxSNext, this.valSNext, this.countSNext[idx], base);

      if (this.storeBoards) {
        const bb = idx * SQUARES_6X6;
        if (encoder) {
          encoder(this.boardS.subarray(bb, bb + SQUARES_6X6), this.turnS[idx], outS[i]);
        }
        if (encoderNext && this.terminals[idx] === 0) {
          encoderNext(
            this.boardSNext.subarray(bb, bb + SQUARES_6X6),
            this.turnSNext[idx],
            outSNext[i]
          );
        }
      }

      outRewards[i] = this.rewards[idx];
      outTerminals[i] = this.terminals[idx];
      if (outTeacherTargets && outHasTeacher) {
        outTeacherTargets[i] = this.teacherTargets[idx];
        outHasTeacher[i] = this.hasTeacher[idx];
      }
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
    this.teacherTargets.fill(0);
    this.hasTeacher.fill(0);
    if (this.storeBoards) {
      this.boardS.fill(0);
      this.turnS.fill(0);
      this.boardSNext.fill(0);
      this.turnSNext.fill(0);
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
      this.teacherTargets.byteLength +
      this.hasTeacher.byteLength +
      this.boardS.byteLength +
      this.turnS.byteLength +
      this.boardSNext.byteLength +
      this.turnSNext.byteLength
    );
  }

  /**
   * Serialiserer de aktive overgangene. Lærerfeltene tas med bare når en overgang har lærerverdi.
   * Brettfeltene tas med bare når storeBoards er på.
   */
  public serialize(): SerializedReplayBuffer6x6 {
    const n = this.size;
    const s = packEntries(this.idxS, this.valS, this.countS, n);
    const sNext = packEntries(this.idxSNext, this.valSNext, this.countSNext, n);
    const out: SerializedReplayBuffer6x6 = {
      capacity: this.capacity,
      size: n,
      writeIdx: this.writeIdx % Math.max(1, this.capacity),
      countS: Array.from(this.countS.subarray(0, n)),
      idxS: s.idx,
      valS: s.val,
      countSNext: Array.from(this.countSNext.subarray(0, n)),
      idxSNext: sNext.idx,
      valSNext: sNext.val,
      rewards: Array.from(this.rewards.subarray(0, n)),
      terminals: Array.from(this.terminals.subarray(0, n)),
    };
    if (this.hasTeacher.subarray(0, n).some((f) => f === 1)) {
      out.teacherTargets = Array.from(this.teacherTargets.subarray(0, n));
      out.hasTeacher = Array.from(this.hasTeacher.subarray(0, n));
    }
    if (this.storeBoards) {
      out.boardsS = Array.from(this.boardS.subarray(0, n * SQUARES_6X6));
      out.turnsS = Array.from(this.turnS.subarray(0, n));
      out.boardsSNext = Array.from(this.boardSNext.subarray(0, n * SQUARES_6X6));
      out.turnsSNext = Array.from(this.turnSNext.subarray(0, n));
    }
    return out;
  }

  /**
   * Leser en lagret buffer. Data uten lærerfelt (eldre checkpoint) gir ingen lærerverdier.
   * Når bufferen lagrer brett, må data ha brettfeltene dersom det finnes overganger, ellers kastes en feil.
   */
  public restore(data: SerializedReplayBuffer6x6): void {
    this.clear();
    const n = Math.min(data.size, this.capacity);
    this.size = n;
    this.writeIdx = data.writeIdx % this.capacity;
    this.countS.set(data.countS.slice(0, n));
    this.countSNext.set(data.countSNext.slice(0, n));
    this.rewards.set(data.rewards.slice(0, n));
    this.terminals.set(data.terminals.slice(0, n));
    unpackEntries(data.idxS, data.valS, this.countS, n, this.idxS, this.valS);
    unpackEntries(data.idxSNext, data.valSNext, this.countSNext, n, this.idxSNext, this.valSNext);
    if (data.hasTeacher && data.teacherTargets) {
      this.hasTeacher.set(data.hasTeacher.slice(0, n));
      this.teacherTargets.set(data.teacherTargets.slice(0, n));
    }
    if (this.storeBoards && n > 0) {
      if (!data.boardsS || !data.boardsSNext || !data.turnsS || !data.turnsSNext) {
        throw new Error('Erfaringsminnet mangler brett, og bufferen for 6MV2 lagrer brett');
      }
      this.boardS.set(data.boardsS.slice(0, n * SQUARES_6X6));
      this.turnS.set(data.turnsS.slice(0, n));
      this.boardSNext.set(data.boardsSNext.slice(0, n * SQUARES_6X6));
      this.turnSNext.set(data.turnsSNext.slice(0, n));
    }
  }

  /** Skriver de ikke-null inntakene i tensoren til indeks/verdi-arrayene fra base. Returnerer antall. */
  private storeSparse(
    tensor: Float32Array,
    idxArr: Uint16Array,
    valArr: Float32Array,
    base: number
  ): number {
    let n = 0;
    for (let i = 0; i < INPUT_DIM_6X6 && n < MAX_ENTRIES; i++) {
      const v = tensor[i];
      if (v !== 0.0) {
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

/** Pakker de brukte inntakene for de første n overgangene til tette lister. */
function packEntries(
  idxArr: Uint16Array,
  valArr: Float32Array,
  counts: Uint8Array,
  n: number
): { idx: number[]; val: number[] } {
  const idx: number[] = [];
  const val: number[] = [];
  for (let i = 0; i < n; i++) {
    const base = i * MAX_ENTRIES;
    for (let k = 0; k < counts[i]; k++) {
      idx.push(idxArr[base + k]);
      val.push(valArr[base + k]);
    }
  }
  return { idx, val };
}

/** Omvendt av packEntries: fyller inntakene for de første n overgangene fra de tette listene. */
function unpackEntries(
  idxList: number[],
  valList: number[],
  counts: Uint8Array,
  n: number,
  idxArr: Uint16Array,
  valArr: Float32Array
): void {
  let p = 0;
  for (let i = 0; i < n; i++) {
    const base = i * MAX_ENTRIES;
    for (let k = 0; k < counts[i]; k++, p++) {
      idxArr[base + k] = idxList[p];
      valArr[base + k] = valList[p];
    }
  }
}
