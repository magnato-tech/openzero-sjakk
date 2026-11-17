import { INPUT_DIM_8X8 } from './eightByEightBrain';
import { SeededRandom } from './prng';

/**
 * Maks antall ikke-null inntak per kodet 8×8-tensor. En stilling har høyst 32 brikker (32 inntak),
 * pluss metaverdier (768..772), gjentakelsesstatus (771/772) og summene 840/841. Med gjentakelsesskanning
 * av (SCAN_REPETITION_MOVES_8X8 = false) er 773..839 alltid 0. 64 gir god margin.
 */
const MAX_ENTRIES = 64;

/**
 * Sparsom sirkulær replay-buffer for 8×8-overganger (tensorS, tensorSNext, terminalReward, isTerminal).
 * Tensorene er ferdig kodet (842 inntak) når de legges inn, slik at bufferen ikke trenger chess.js.
 * Hver tensor lagres som indeks (Uint16) og verdi (Float32) for bare de ikke-null inntakene.
 * Kapasitet 40 000 gir omtrent 31 MB.
 */
export class SparseReplayBuffer8x8 {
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

  constructor(capacity: number = 40000) {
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
   * Legger en overgang inn i bufferen. tensorS og tensorSNext er ferdig kodede 842-tensorer (kopieres inn).
   * terminalReward er fra perspektivet til spilleren som trakk i s.
   */
  public push(
    tensorS: Float32Array,
    tensorSNext: Float32Array,
    terminalReward: number,
    isTerminal: boolean
  ): void {
    const slot = this.writeIdx;
    const base = slot * MAX_ENTRIES;

    this.countS[slot] = this.storeSparse(tensorS, this.idxS, this.valS, base);
    this.countSNext[slot] = this.storeSparse(tensorSNext, this.idxSNext, this.valSNext, base);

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
        outS[i] = new Float32Array(INPUT_DIM_8X8);
      }
      if (!outSNext[i]) {
        outSNext[i] = new Float32Array(INPUT_DIM_8X8);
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
