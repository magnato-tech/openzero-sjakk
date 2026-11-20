import { State5x5, INPUT_DIM, packState64, unpackState64ToTensor } from './fiveByFiveEngine';
import { SeededRandom } from './prng';

export interface SerializedReplayBuffer {
  capacity: number;
  size: number;
  writeIdx: number;
  statesS: number[];
  statesSNext: number[];
  rewards: number[];
  terminals: number[];
  /** Valgfritt: lærerverdier og flagg. Utelates når ingen overgang har lærerverdi (dagens format). */
  teacherTargets?: number[];
  hasTeacher?: number[];
}

/**
 * Memory-compact Circular Replay Buffer for Off-Policy TD(0) Learning.
 * Stores each transition (s, s_next, terminalReward, isTerminal) in 136 bytes:
 * - s: 64 bytes (packed board, side to move, halfmoveClock, gamePly, repetition counts)
 * - s_next: 64 bytes
 * - terminalReward: 4 bytes (Float32)
 * - isTerminal: 1 byte (Uint8)
 *
 * At capacity = 100,000 transitions per bot, memory usage is ~13.3 MB per bot (~66.5 MB for all 5 bots).
 */
export class CompactReplayBuffer {
  public readonly capacity: number;
  public size: number = 0;
  public writeIdx: number = 0;

  public statesS: Uint8Array;
  public statesSNext: Uint8Array;
  public rewards: Float32Array;
  public terminals: Uint8Array;
  /** Lærerverdi (D1 av frosset referanse) for stillingen s, gyldig der hasTeacher[i] === 1. */
  public teacherTargets: Float32Array;
  public hasTeacher: Uint8Array;

  private tempPackS: Uint8Array = new Uint8Array(64);
  private tempPackSNext: Uint8Array = new Uint8Array(64);

  constructor(capacity: number = 100000) {
    this.capacity = capacity;
    this.statesS = new Uint8Array(capacity * 64);
    this.statesSNext = new Uint8Array(capacity * 64);
    this.rewards = new Float32Array(capacity);
    this.terminals = new Uint8Array(capacity);
    this.teacherTargets = new Float32Array(capacity);
    this.hasTeacher = new Uint8Array(capacity);
  }

  /**
   * Pushes a transition (s -> s_next) into the circular buffer.
   * terminalReward is from the perspective of the player who moved in state s (+1.0 for win, 0.0 for draw).
   * teacherValue er valgfri: når den er satt, lagres den som lærerverdi for s (se teacherTargetD1).
   */
  public push(
    s: State5x5,
    sNext: State5x5,
    terminalReward: number,
    isTerminal: boolean,
    teacherValue?: number
  ): void {
    packState64(s, this.tempPackS);
    packState64(sNext, this.tempPackSNext);

    const byteOffset = this.writeIdx * 64;
    this.statesS.set(this.tempPackS, byteOffset);
    this.statesSNext.set(this.tempPackSNext, byteOffset);
    this.rewards[this.writeIdx] = terminalReward;
    this.terminals[this.writeIdx] = isTerminal ? 1 : 0;
    if (teacherValue !== undefined) {
      this.teacherTargets[this.writeIdx] = teacherValue;
      this.hasTeacher[this.writeIdx] = 1;
    } else {
      this.hasTeacher[this.writeIdx] = 0;
    }

    this.writeIdx = (this.writeIdx + 1) % this.capacity;
    if (this.size < this.capacity) {
      this.size++;
    }
  }

  /**
   * Samples a random minibatch of transitions using the deterministic PRNG
   * and unpacks states directly into preallocated Float32Array tensors.
   */
  public sampleBatch(
    batchSize: number,
    rng: SeededRandom,
    outBatchS: Float32Array[],
    outBatchSNext: Float32Array[],
    outRewards: Float32Array,
    outTerminals: Uint8Array,
    outTeacherTargets?: Float32Array,
    outHasTeacher?: Uint8Array,
    encoder?: (packed: Uint8Array, out: Float32Array) => void,
    dim: number = INPUT_DIM
  ): number {
    const actualBatch = Math.min(batchSize, this.size);
    for (let i = 0; i < actualBatch; i++) {
      const idx = rng.nextInt(this.size);
      const byteOffset = idx * 64;

      const packedS = this.statesS.subarray(byteOffset, byteOffset + 64);
      const packedSNext = this.statesSNext.subarray(byteOffset, byteOffset + 64);

      if (!outBatchS[i]) {
        outBatchS[i] = new Float32Array(dim);
      }
      if (!outBatchSNext[i]) {
        outBatchSNext[i] = new Float32Array(dim);
      }

      if (encoder) {
        encoder(packedS, outBatchS[i]);
        encoder(packedSNext, outBatchSNext[i]);
      } else {
        unpackState64ToTensor(packedS, outBatchS[i]);
        unpackState64ToTensor(packedSNext, outBatchSNext[i]);
      }
      outRewards[i] = this.rewards[idx];
      outTerminals[i] = this.terminals[idx];
      if (outTeacherTargets && outHasTeacher) {
        outTeacherTargets[i] = this.teacherTargets[idx];
        outHasTeacher[i] = this.hasTeacher[idx];
      }
    }
    return actualBatch;
  }

  public clear(): void {
    this.size = 0;
    this.writeIdx = 0;
    this.statesS.fill(0);
    this.statesSNext.fill(0);
    this.rewards.fill(0);
    this.terminals.fill(0);
    this.teacherTargets.fill(0);
    this.hasTeacher.fill(0);
  }

  /**
   * Serializes the active portion of the replay buffer.
   * Can optionally cap maxSerializedEntries if exporting a lightweight file,
   * or serialize all `this.size` entries for exact atomic checkpoint restoration.
   */
  public serialize(maxEntries?: number): SerializedReplayBuffer {
    const count = maxEntries !== undefined ? Math.min(this.size, maxEntries) : this.size;
    const out: SerializedReplayBuffer = {
      capacity: this.capacity,
      size: count,
      writeIdx: this.writeIdx % Math.max(1, this.capacity),
      statesS: Array.from(this.statesS.subarray(0, count * 64)),
      statesSNext: Array.from(this.statesSNext.subarray(0, count * 64)),
      rewards: Array.from(this.rewards.subarray(0, count)),
      terminals: Array.from(this.terminals.subarray(0, count)),
    };
    // Lærerfeltene skrives bare når minst én overgang har lærerverdi, så standardcheckpoints er uendret.
    if (this.hasTeacher.subarray(0, count).some((f) => f === 1)) {
      out.teacherTargets = Array.from(this.teacherTargets.subarray(0, count));
      out.hasTeacher = Array.from(this.hasTeacher.subarray(0, count));
    }
    return out;
  }

  public restore(data: SerializedReplayBuffer): void {
    this.size = Math.min(data.size, this.capacity);
    this.writeIdx = data.writeIdx % this.capacity;
    this.statesS.set(data.statesS.slice(0, this.size * 64));
    this.statesSNext.set(data.statesSNext.slice(0, this.size * 64));
    this.rewards.set(data.rewards.slice(0, this.size));
    this.terminals.set(data.terminals.slice(0, this.size));
    if (data.hasTeacher && data.teacherTargets) {
      this.hasTeacher.set(data.hasTeacher.slice(0, this.size));
      this.teacherTargets.set(data.teacherTargets.slice(0, this.size));
    } else {
      // Eldre checkpoint uten lærerverdier: ingen overgang har lærerverdi
      this.hasTeacher.fill(0, 0, this.size);
    }
  }

  public getMemoryUsageBytes(): number {
    return (
      this.statesS.byteLength +
      this.statesSNext.byteLength +
      this.rewards.byteLength +
      this.terminals.byteLength
    );
  }
}
