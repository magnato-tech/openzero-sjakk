import { State6x6 } from './multiBoardTransferEngine';
import { encodeState6x6ToTensor, INPUT_DIM_6X6 } from './sixBySixBrain';
import { SeededRandom } from './prng';

/** Maks antall ikke-null inntak per stilling. Den kodede 478-tensoren er nesten bare nuller. */
const MAX_ENTRIES = 56;

/**
 * Lagret form for 6×6-replay-bufferen. Inntakene pakkes tett: countS/countSNext er antall inntak per
 * overgang, og idx/val er de brukte inntakene etter hverandre. Lærerfeltene (plan 033) tas med bare når
 * minst én overgang har lærerverdi, så standardlagringen er uendret. Eldre data uten dem gir ingen lærer.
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
}

/**
 * Sparsom sirkulær replay-buffer for 6×6-overganger (s, s_next, terminalReward, isTerminal).
 * Hver stilling lagres som indeks (Uint16) og verdi (Float32) for bare de ikke-null inntakene,
 * slik at en overgang tar rundt 0,5 kB i stedet for 3,8 kB for to tette 478-vektorer.
 * Kapasitet 60 000 gir ca. 40 MB.
 *
 * Valgfri lærerverdi (plan 033): teacherTargets[i] er D1-verdien for s, gyldig der hasTeacher[i] === 1.
 * Uten lærerverdi er hasTeacher 0 for overgangen, og læringen er uendret.
 */
export class SparseReplayBuffer6x6 {
  public static readonly MAX_ENTRIES = MAX_ENTRIES;

  public readonly capacity: number;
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

  /** Felles mellomlager for kodingen før innlagring. Brukes av push og må ikke deles mellom kall. */
  private scratch: Float32Array = new Float32Array(INPUT_DIM_6X6);

  constructor(capacity: number = 60000) {
    this.capacity = capacity;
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
   */
  public sampleBatch(
    batchSize: number,
    rng: SeededRandom,
    outS: Float32Array[],
    outSNext: Float32Array[],
    outRewards: Float32Array,
    outTerminals: Uint8Array,
    outTeacherTargets?: Float32Array,
    outHasTeacher?: Uint8Array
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
      this.hasTeacher.byteLength
    );
  }

  /** Serialiserer de aktive overgangene. Lærerfeltene tas med bare når en overgang har lærerverdi. */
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
    return out;
  }

  /** Leser en lagret buffer. Data uten lærerfelt (eldre checkpoint) gir ingen lærerverdier. */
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
