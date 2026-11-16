/**
 * Nevral verdifunksjon (MLP: 335 -> 128 -> 128 -> 1) med ReLU i skjulte lag og tanh i utgangen.
 *
 * Implementerer eksakt analytisk backpropagation for Huber loss (delta = 1.0),
 * global L2-norm gradient clipping, Adam optimizer med bias-korreksjon (m_hat, v_hat),
 * og Polyak-oppdatering av målnettverk (tau = 0.005).
 */

import { STATE_INPUT_DIM } from './fiveByFiveEngine';
import { SeededRandom } from './prng';

export const HIDDEN_DIM_1 = 128;
export const HIDDEN_DIM_2 = 128;
export const OUTPUT_DIM = 1;

// Totalt antall parametere: (335*128 + 128) + (128*128 + 128) + (128*1 + 1) = 43008 + 16512 + 129 = 59649
export const TOTAL_PARAMS =
  STATE_INPUT_DIM * HIDDEN_DIM_1 +
  HIDDEN_DIM_1 +
  HIDDEN_DIM_1 * HIDDEN_DIM_2 +
  HIDDEN_DIM_2 +
  HIDDEN_DIM_2 * OUTPUT_DIM +
  OUTPUT_DIM;

// Offsets inn i den sammenhengende parametervektoren `params` (lengde 59 649)
const OFF_W1 = 0;
const OFF_B1 = OFF_W1 + STATE_INPUT_DIM * HIDDEN_DIM_1;
const OFF_W2 = OFF_B1 + HIDDEN_DIM_1;
const OFF_B2 = OFF_W2 + HIDDEN_DIM_1 * HIDDEN_DIM_2;
const OFF_W3 = OFF_B2 + HIDDEN_DIM_2;
const OFF_B3 = OFF_W3 + HIDDEN_DIM_2 * OUTPUT_DIM;

let forwardCallAuditCount = 0;
export function resetForwardAuditCounters(): void {
  forwardCallAuditCount = 0;
}
export function getForwardAuditCount(): number {
  return forwardCallAuditCount;
}

export function huberLossAndGrad(
  pred: number,
  target: number,
  delta: number = 1.0
): { loss: number; dLoss_dPred: number; absError: number } {
  const err = pred - target;
  const absError = Math.abs(err);
  if (absError <= delta) {
    return {
      loss: 0.5 * err * err,
      dLoss_dPred: err,
      absError,
    };
  }
  return {
    loss: delta * (absError - 0.5 * delta),
    dLoss_dPred: err > 0 ? delta : -delta,
    absError,
  };
}

export interface SerializedMlpWeights {
  params: number[];
}

export interface SerializedAdamState {
  m: number[];
  v: number[];
  stepCount: number;
  lr: number;
}

export class MlpValueNetwork {
  public readonly params: Float32Array;
  public readonly W1: Float32Array;
  public readonly b1: Float32Array;
  public readonly W2: Float32Array;
  public readonly b2: Float32Array;
  public readonly W3: Float32Array;
  public readonly b3: Float32Array;

  private readonly h1Buf: Float32Array;
  private readonly h2Buf: Float32Array;
  public forwardCallCount: number = 0;

  constructor(rng?: SeededRandom) {
    this.params = new Float32Array(TOTAL_PARAMS);
    this.W1 = this.params.subarray(OFF_W1, OFF_B1);
    this.b1 = this.params.subarray(OFF_B1, OFF_W2);
    this.W2 = this.params.subarray(OFF_W2, OFF_B2);
    this.b2 = this.params.subarray(OFF_B2, OFF_W3);
    this.W3 = this.params.subarray(OFF_W3, OFF_B3);
    this.b3 = this.params.subarray(OFF_B3, TOTAL_PARAMS);

    this.h1Buf = new Float32Array(HIDDEN_DIM_1);
    this.h2Buf = new Float32Array(HIDDEN_DIM_2);

    if (rng) {
      this.initializeRandom(rng);
    }
  }

  public resetForwardCounter(): void {
    this.forwardCallCount = 0;
    forwardCallAuditCount = 0;
  }

  /** Kaiming/He-initialisering for ReLU-lag og Xavier for tanh-utgangslag */
  public initializeRandom(rng: SeededRandom): void {
    const std1 = Math.sqrt(2.0 / STATE_INPUT_DIM);
    for (let i = OFF_W1; i < OFF_B1; i++) {
      this.params[i] = rng.nextGaussian() * std1;
    }
    for (let i = OFF_B1; i < OFF_W2; i++) {
      this.params[i] = 0.0;
    }

    const std2 = Math.sqrt(2.0 / HIDDEN_DIM_1);
    for (let i = OFF_W2; i < OFF_B2; i++) {
      this.params[i] = rng.nextGaussian() * std2;
    }
    for (let i = OFF_B2; i < OFF_W3; i++) {
      this.params[i] = 0.0;
    }

    const std3 = Math.sqrt(1.0 / HIDDEN_DIM_2);
    for (let i = OFF_W3; i < OFF_B3; i++) {
      this.params[i] = rng.nextGaussian() * std3;
    }
    this.params[OFF_B3] = 0.0;
  }

  /**
   * Evaluerer en enkelt kodet spilltilstand `x` (lengde 335, evt. ved `xOffset`)
   * og returnerer V(s) i [-1.0, +1.0].
   */
  public forward(x: Float32Array, xOffset = 0, countForAudit = true): number {
    if (countForAudit) {
      forwardCallAuditCount++;
      this.forwardCallCount++;
    }
    const p = this.params;
    const h1 = this.h1Buf;
    const h2 = this.h2Buf;

    // Lag 1: 335 -> 128 med ReLU
    for (let j = 0; j < HIDDEN_DIM_1; j++) {
      let sum = p[OFF_B1 + j];
      const wRow = OFF_W1 + j * STATE_INPUT_DIM;
      for (let i = 0; i < STATE_INPUT_DIM; i++) {
        const xv = x[xOffset + i];
        if (xv !== 0.0) {
          sum += p[wRow + i] * xv;
        }
      }
      h1[j] = sum > 0.0 ? sum : 0.0;
    }

    // Lag 2: 128 -> 128 med ReLU
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      let sum = p[OFF_B2 + k];
      const wRow = OFF_W2 + k * HIDDEN_DIM_1;
      for (let j = 0; j < HIDDEN_DIM_1; j++) {
        const h1v = h1[j];
        if (h1v > 0.0) {
          sum += p[wRow + j] * h1v;
        }
      }
      h2[k] = sum > 0.0 ? sum : 0.0;
    }

    // Lag 3: 128 -> 1 med tanh
    let z3 = p[OFF_B3];
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      z3 += p[OFF_W3 + k] * h2[k];
    }

    return Math.tanh(z3);
  }

  public copyFrom(other: MlpValueNetwork): void {
    this.params.set(other.params);
  }

  public clone(): MlpValueNetwork {
    const c = new MlpValueNetwork();
    c.copyFrom(this);
    return c;
  }

  /**
   * Polyak-oppdatering av dette målnettverket mot `onlineNet`:
   * theta_target = (1 - tau) * theta_target + tau * theta_online
   */
  public polyakUpdateFrom(onlineNet: MlpValueNetwork, tau: number): void {
    const oneMinusTau = 1.0 - tau;
    const tParams = this.params;
    const oParams = onlineNet.params;
    for (let i = 0; i < TOTAL_PARAMS; i++) {
      tParams[i] = oneMinusTau * tParams[i] + tau * oParams[i];
    }
  }

  public getWeightNormL2(): number {
    let sumSq = 0.0;
    const p = this.params;
    for (let i = 0; i < TOTAL_PARAMS; i++) {
      sumSq += p[i] * p[i];
    }
    return Math.sqrt(sumSq);
  }

  /** Eksakt 32-bits FNV-1a sjekksum over samtlige 59 649 parametere (Test 5 & Test 6) */
  public getWeightsChecksum(): number {
    const bytes = new Uint8Array(
      this.params.buffer,
      this.params.byteOffset,
      this.params.byteLength
    );
    let h1 = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h1 ^= bytes[i];
      h1 = Math.imul(h1, 0x01000193) >>> 0;
    }
    return h1 >>> 0;
  }

  public maxAbsDiffFrom(other: MlpValueNetwork): number {
    let maxD = 0;
    for (let i = 0; i < TOTAL_PARAMS; i++) {
      const d = Math.abs(this.params[i] - other.params[i]);
      if (d > maxD) maxD = d;
    }
    return maxD;
  }

  public serialize(): SerializedMlpWeights {
    return {
      params: Array.from(this.params),
    };
  }

  public serializeWeights(): SerializedMlpWeights {
    return this.serialize();
  }

  public restore(data: SerializedMlpWeights): void {
    if (data?.params && data.params.length === TOTAL_PARAMS) {
      this.params.set(data.params);
    }
  }

  public restoreWeights(data: SerializedMlpWeights): void {
    this.restore(data);
  }
}

export class AdamOptimizer {
  public readonly m: Float32Array;
  public readonly v: Float32Array;
  public readonly grads: Float32Array;
  public readonly gW3: Float32Array;
  public stepCount: number;
  public lr: number;
  public readonly beta1 = 0.9;
  public readonly beta2 = 0.999;
  public readonly eps = 1e-8;

  private readonly h1Act: Float32Array;
  private readonly h2Act: Float32Array;
  private readonly dH2: Float32Array;
  private readonly dH1: Float32Array;

  constructor(lr = 0.0003) {
    this.m = new Float32Array(TOTAL_PARAMS);
    this.v = new Float32Array(TOTAL_PARAMS);
    this.grads = new Float32Array(TOTAL_PARAMS);
    this.gW3 = this.grads.subarray(OFF_W3, OFF_B3);
    this.stepCount = 0;
    this.lr = lr;

    this.h1Act = new Float32Array(HIDDEN_DIM_1);
    this.h2Act = new Float32Array(HIDDEN_DIM_2);
    this.dH2 = new Float32Array(HIDDEN_DIM_2);
    this.dH1 = new Float32Array(HIDDEN_DIM_1);
  }

  public zeroGrad(): void {
    this.grads.fill(0.0);
  }

  public reset(): void {
    this.m.fill(0.0);
    this.v.fill(0.0);
    this.grads.fill(0.0);
    this.stepCount = 0;
  }

  public accumulateBackward(
    net: MlpValueNetwork,
    x: Float32Array,
    dLoss_dPred: number,
    scale: number = 1.0
  ): { pred: number } {
    const p = net.params;
    const g = this.grads;
    const h1 = this.h1Act;
    const h2 = this.h2Act;
    const dH2 = this.dH2;
    const dH1 = this.dH1;

    for (let j = 0; j < HIDDEN_DIM_1; j++) {
      let sum = p[OFF_B1 + j];
      const wRow = OFF_W1 + j * STATE_INPUT_DIM;
      for (let i = 0; i < STATE_INPUT_DIM; i++) {
        const xv = x[i];
        if (xv !== 0.0) {
          sum += p[wRow + i] * xv;
        }
      }
      h1[j] = sum > 0.0 ? sum : 0.0;
    }

    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      let sum = p[OFF_B2 + k];
      const wRow = OFF_W2 + k * HIDDEN_DIM_1;
      for (let j = 0; j < HIDDEN_DIM_1; j++) {
        const h1v = h1[j];
        if (h1v > 0.0) {
          sum += p[wRow + j] * h1v;
        }
      }
      h2[k] = sum > 0.0 ? sum : 0.0;
    }

    let z3 = p[OFF_B3];
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      z3 += p[OFF_W3 + k] * h2[k];
    }

    const pred = Math.tanh(z3);
    const dZ3 = dLoss_dPred * (1.0 - pred * pred) * scale;

    g[OFF_B3] += dZ3;
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      g[OFF_W3 + k] += dZ3 * h2[k];
      dH2[k] = h2[k] > 0.0 ? dZ3 * p[OFF_W3 + k] : 0.0;
    }

    dH1.fill(0.0);
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      const dk = dH2[k];
      if (dk === 0.0) continue;
      g[OFF_B2 + k] += dk;
      const wRow = OFF_W2 + k * HIDDEN_DIM_1;
      for (let j = 0; j < HIDDEN_DIM_1; j++) {
        const h1v = h1[j];
        if (h1v > 0.0) {
          g[wRow + j] += dk * h1v;
          dH1[j] += dk * p[wRow + j];
        }
      }
    }

    for (let j = 0; j < HIDDEN_DIM_1; j++) {
      const dj = dH1[j];
      if (dj === 0.0) continue;
      g[OFF_B1 + j] += dj;
      const wRow = OFF_W1 + j * STATE_INPUT_DIM;
      for (let i = 0; i < STATE_INPUT_DIM; i++) {
        const xv = x[i];
        if (xv !== 0.0) {
          g[wRow + i] += dj * xv;
        }
      }
    }

    return { pred };
  }

  /**
   * Utfører ett komplett mini-batch treningssteg (Huber-tap + L2-klipping + Adam-oppdatering).
   */
  public stepBatch(
    net: MlpValueNetwork,
    batchS: Float32Array[],
    batchTargets: Float32Array,
    batchSize: number,
    lr: number,
    huberDelta: number = 1.0,
    maxGradNorm: number = 1.0
  ): {
    meanLoss: number;
    meanAbsTdError: number;
    gradNormBeforeClip: number;
    saturationFraction: number;
  } {
    this.lr = lr;
    this.zeroGrad();
    const invBatch = 1.0 / Math.max(1, batchSize);

    let totalLoss = 0.0;
    let totalAbsErr = 0.0;
    let saturatedCount = 0;

    for (let b = 0; b < batchSize; b++) {
      const x = batchS[b];
      const pred = net.forward(x, 0, false);
      if (Math.abs(pred) > 0.98) {
        saturatedCount++;
      }
      const { loss, dLoss_dPred, absError } = huberLossAndGrad(
        pred,
        batchTargets[b],
        huberDelta
      );
      totalLoss += loss;
      totalAbsErr += absError;
      this.accumulateBackward(net, x, dLoss_dPred, invBatch);
    }

    let gradSq = 0.0;
    for (let i = 0; i < TOTAL_PARAMS; i++) {
      gradSq += this.grads[i] * this.grads[i];
    }
    const gradNormBeforeClip = Math.sqrt(gradSq);

    this.applyGradientsWithClipping(net, gradNormBeforeClip, maxGradNorm);

    return {
      meanLoss: totalLoss * invBatch,
      meanAbsTdError: totalAbsErr * invBatch,
      gradNormBeforeClip,
      saturationFraction: saturatedCount * invBatch,
    };
  }

  public applyGradientsWithClipping(
    net: MlpValueNetwork,
    rawGradNorm: number,
    maxGradNorm = 1.0
  ): number {
    const g = this.grads;
    let clippedNorm = rawGradNorm;

    if (maxGradNorm > 0.0 && rawGradNorm > maxGradNorm) {
      const scale = maxGradNorm / (rawGradNorm + 1e-12);
      for (let i = 0; i < TOTAL_PARAMS; i++) {
        g[i] *= scale;
      }
      clippedNorm = maxGradNorm;
    }

    this.stepCount++;
    const t = this.stepCount;
    const b1 = this.beta1;
    const b2 = this.beta2;
    const oneMinusB1 = 1.0 - b1;
    const oneMinusB2 = 1.0 - b2;
    const biasCorr1 = 1.0 - Math.pow(b1, t);
    const biasCorr2 = 1.0 - Math.pow(b2, t);
    const stepSize = this.lr / biasCorr1;
    const sqrtBiasCorr2 = Math.sqrt(biasCorr2);
    const eps = this.eps;

    const p = net.params;
    const m = this.m;
    const v = this.v;

    for (let i = 0; i < TOTAL_PARAMS; i++) {
      const gi = g[i];
      const mi = b1 * m[i] + oneMinusB1 * gi;
      const vi = b2 * v[i] + oneMinusB2 * gi * gi;
      m[i] = mi;
      v[i] = vi;
      p[i] -= (stepSize * mi) / (Math.sqrt(vi) / sqrtBiasCorr2 + eps);
    }

    return clippedNorm;
  }

  public maxAbsDiffFrom(other: AdamOptimizer): number {
    let maxD = Math.abs(this.stepCount - other.stepCount);
    for (let i = 0; i < TOTAL_PARAMS; i++) {
      maxD = Math.max(
        maxD,
        Math.abs(this.m[i] - other.m[i]),
        Math.abs(this.v[i] - other.v[i])
      );
    }
    return maxD;
  }

  public serialize(): SerializedAdamState {
    return {
      m: Array.from(this.m),
      v: Array.from(this.v),
      stepCount: this.stepCount,
      lr: this.lr,
    };
  }

  public restore(state: SerializedAdamState): void {
    if (state?.m && state.m.length === TOTAL_PARAMS) {
      this.m.set(state.m);
    }
    if (state?.v && state.v.length === TOTAL_PARAMS) {
      this.v.set(state.v);
    }
    this.stepCount = state?.stepCount || 0;
    if (typeof state?.lr === 'number') {
      this.lr = state.lr;
    }
  }
}
