import { State6x6 } from './multiBoardTransferEngine';
import { encodeState6x6ToTensor, INPUT_DIM_6X6 } from './sixBySixBrain';
import { SeededRandom } from './prng';

/** Maks antall ikke-null inntak per stilling. Den kodede 478-tensoren er nesten bare nuller. */
const MAX_ENTRIES = 56;

/**
 * Sparsom sirkulær replay-buffer for 6×6-overganger (s, s_next, terminalReward, isTerminal).
 * Hver stilling lagres som indeks (Uint16) og verdi (Float32) for bare de ikke-null inntakene,
 * slik at en overgang tar rundt 0,5 kB i stedet for 3,8 kB for to tette 478-vektorer.
 * Kapasitet 60 000 gir ca. 40 MB.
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
  }

  /**
   * Legger en overgang inn i bufferen. terminalReward er fra perspektivet til spilleren som trakk i s.
   */
  public push(s: State6x6, sNext: State6x6, terminalReward: number, isTerminal: boolean): void {
    const slot = this.writeIdx;
    const base = slot * MAX_ENTRIES;

    encodeState6x6ToTensor(s, this.scratch, 0);
    this.countS[slot] = this.storeSparse(this.scratch, this.idxS, this.valS, base);

    encodeState6x6ToTensor(sNext, this.scratch, 0);
    this.countSNext[slot] = this.storeSparse(this.scratch, this.idxSNext, this.valSNext, base);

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
   */
  public sampleBatch(
    batchSize: number,
    rng: SeededRandom,
    outS: Float32Array[],
    outSNext: Float32Array[],
    outRewards: Float32Array,
    outTerminals: Uint8Array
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
      this.terminals.byteLength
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
