/**
 * Deterministisk, serialiserbar tilfeldighetsgenerator (xoshiro128** / Mulberry32)
 * Sikrer at treningsforløp, utforskning, tie-breaking, batch-trekning og
 * bootstrap-evaluering kan lagres i et checkpoint og gjenopptas bit-eksakt.
 */

export interface SerializedPrngState {
  s0: number;
  s1: number;
  s2: number;
  s3: number;
  callCount: number;
}

export type SerializedPRNGState = SerializedPrngState;

export class SeededRandom {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;
  private callCount: number;

  constructor(seed = 20261108) {
    this.callCount = 0;
    // SplitMix32-inspirert oppstart fra én 32-bits seed
    let z = seed >>> 0;
    const nextSeed = (): number => {
      z = (z + 0x9e3779b9) >>> 0;
      let t = z ^ (z >>> 16);
      t = Math.imul(t, 0x21f0aaad);
      t = t ^ (t >>> 15);
      t = Math.imul(t, 0x735a2d97);
      return (t ^ (t >>> 15)) >>> 0;
    };

    this.s0 = nextSeed();
    this.s1 = nextSeed();
    this.s2 = nextSeed();
    this.s3 = nextSeed();
    if (this.s0 === 0 && this.s1 === 0 && this.s2 === 0 && this.s3 === 0) {
      this.s0 = 1;
    }
  }

  /** Returnerer neste 32-bits usignerte heltall i [0, 2^32 - 1] */
  public nextUint32(): number {
    this.callCount++;
    const result = Math.imul(this.rotl(Math.imul(this.s1, 5), 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;

    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;

    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = this.rotl(this.s3, 11);

    return result;
  }

  /** Returnerer uniformt flyttall i [0, 1) */
  public nextFloat(): number {
    return this.nextUint32() / 4294967296.0;
  }

  /** Returnerer uniformt heltall i [0, maxExclusive - 1] */
  public nextInt(maxExclusive: number): number {
    if (maxExclusive <= 1) return 0;
    return Math.floor(this.nextFloat() * maxExclusive);
  }

  /** Normalfordelt tall (Box-Muller) med mean=0, std=1 */
  public nextGaussian(): number {
    let u = 0;
    let v = 0;
    while (u === 0) u = this.nextFloat();
    while (v === 0) v = this.nextFloat();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  /** Fisher-Yates in-place shuffle med denne deterministiske PRNG-en */
  public shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.nextInt(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  public serialize(): SerializedPrngState {
    return {
      s0: this.s0 >>> 0,
      s1: this.s1 >>> 0,
      s2: this.s2 >>> 0,
      s3: this.s3 >>> 0,
      callCount: this.callCount,
    };
  }

  public restore(state: SerializedPrngState): void {
    this.s0 = state.s0 >>> 0;
    this.s1 = state.s1 >>> 0;
    this.s2 = state.s2 >>> 0;
    this.s3 = state.s3 >>> 0;
    this.callCount = state.callCount || 0;
  }

  public clone(): SeededRandom {
    const copy = new SeededRandom(1);
    copy.restore(this.serialize());
    return copy;
  }

  public getCallCount(): number {
    return this.callCount;
  }

  private rotl(x: number, k: number): number {
    return ((x << k) | (x >>> (32 - k))) >>> 0;
  }
}
