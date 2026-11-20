/**
 * Nevral verdifunksjon (MLP: 335 -> 128 -> 128 -> 1) med ReLU i skjulte lag og tanh i utgangen.
 *
 * MlpValueNetwork og AdamOptimizer er 5×5-hjernen (335 inntak) med faste konstanter.
 * SizedMlpValueNetwork og SizedAdamOptimizer nederst i fila er de samme nettene med valgfri
 * inntaksstørrelse (f.eks. 478 for 6×6-hjernen).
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

// Offsets inn i den sammenhengende parametervektoren `params` for 5×5-hjernen (lengde 59 649)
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
  /** Antall inntak. 335 for 5×5-hjernen. Andre størrelser lages med SizedMlpValueNetwork. */
  public readonly inputDim: number;
  public readonly totalParams: number;

  public readonly params: Float32Array;
  public readonly W1: Float32Array;
  public readonly b1: Float32Array;
  public readonly W2: Float32Array;
  public readonly b2: Float32Array;
  public readonly W3: Float32Array;
  public readonly b3: Float32Array;

  protected readonly h1Buf: Float32Array;
  protected readonly h2Buf: Float32Array;
  public forwardCallCount: number = 0;
  /** Inntakssett (OpenZero v0.3): 'A'–'D' når nettet er laget for det settet. Udefinert for K (dagens nett). */
  public featureSet?: string;

  constructor(rng?: SeededRandom, inputDim: number = STATE_INPUT_DIM) {
    if (inputDim !== STATE_INPUT_DIM && new.target === MlpValueNetwork) {
      throw new Error('Bruk SizedMlpValueNetwork for andre inntaksstørrelser enn 335');
    }
    this.inputDim = inputDim;
    const offB1 = inputDim * HIDDEN_DIM_1;
    const offW2 = offB1 + HIDDEN_DIM_1;
    const offB2 = offW2 + HIDDEN_DIM_1 * HIDDEN_DIM_2;
    const offW3 = offB2 + HIDDEN_DIM_2;
    const offB3 = offW3 + HIDDEN_DIM_2 * OUTPUT_DIM;
    this.totalParams = offB3 + OUTPUT_DIM;

    this.params = new Float32Array(this.totalParams);
    this.W1 = this.params.subarray(0, offB1);
    this.b1 = this.params.subarray(offB1, offW2);
    this.W2 = this.params.subarray(offW2, offB2);
    this.b2 = this.params.subarray(offB2, offW3);
    this.W3 = this.params.subarray(offW3, offB3);
    this.b3 = this.params.subarray(offB3, this.totalParams);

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
    // Offsets regnes ut fra inntaksstørrelsen, slik at underklassen kan bruke samme funksjon.
    const offB1 = this.inputDim * HIDDEN_DIM_1;
    const offW2 = offB1 + HIDDEN_DIM_1;
    const offB2 = offW2 + HIDDEN_DIM_1 * HIDDEN_DIM_2;
    const offW3 = offB2 + HIDDEN_DIM_2;
    const offB3 = offW3 + HIDDEN_DIM_2 * OUTPUT_DIM;

    const std1 = Math.sqrt(2.0 / this.inputDim);
    for (let i = 0; i < offB1; i++) {
      this.params[i] = rng.nextGaussian() * std1;
    }
    for (let i = offB1; i < offW2; i++) {
      this.params[i] = 0.0;
    }

    const std2 = Math.sqrt(2.0 / HIDDEN_DIM_1);
    for (let i = offW2; i < offB2; i++) {
      this.params[i] = rng.nextGaussian() * std2;
    }
    for (let i = offB2; i < offW3; i++) {
      this.params[i] = 0.0;
    }

    const std3 = Math.sqrt(1.0 / HIDDEN_DIM_2);
    for (let i = offW3; i < offB3; i++) {
      this.params[i] = rng.nextGaussian() * std3;
    }
    this.params[offB3] = 0.0;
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
    if (other.params.length !== this.params.length) {
      throw new Error('Nettverkene har ulik størrelse');
    }
    this.params.set(other.params);
  }

  public clone(): MlpValueNetwork {
    const c = new MlpValueNetwork();
    c.copyFrom(this);
    if (this.featureSet !== undefined) c.featureSet = this.featureSet;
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
  /** Antall inntak i nettverket optimizeren hører til. 335 for 5×5-hjernen. */
  public readonly inputDim: number;
  public readonly totalParams: number;

  public readonly m: Float32Array;
  public readonly v: Float32Array;
  public readonly grads: Float32Array;
  public readonly gW3: Float32Array;
  public stepCount: number;
  public lr: number;
  public readonly beta1 = 0.9;
  public readonly beta2 = 0.999;
  public readonly eps = 1e-8;

  protected readonly h1Act: Float32Array;
  protected readonly h2Act: Float32Array;
  protected readonly dH2: Float32Array;
  protected readonly dH1: Float32Array;

  constructor(lr = 0.0003, inputDim: number = STATE_INPUT_DIM) {
    if (inputDim !== STATE_INPUT_DIM && new.target === AdamOptimizer) {
      throw new Error('Bruk SizedAdamOptimizer for andre inntaksstørrelser enn 335');
    }
    this.inputDim = inputDim;
    const offW3 =
      inputDim * HIDDEN_DIM_1 + HIDDEN_DIM_1 + HIDDEN_DIM_1 * HIDDEN_DIM_2 + HIDDEN_DIM_2;
    const offB3 = offW3 + HIDDEN_DIM_2 * OUTPUT_DIM;
    this.totalParams = offB3 + OUTPUT_DIM;

    this.m = new Float32Array(this.totalParams);
    this.v = new Float32Array(this.totalParams);
    this.grads = new Float32Array(this.totalParams);
    this.gW3 = this.grads.subarray(offW3, offB3);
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
    if (net.inputDim !== STATE_INPUT_DIM) {
      throw new Error('Optimizer og nettverk har ulik inntaksstørrelse');
    }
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

/**
 * Verdinettverk med valgfri inntaksstørrelse (f.eks. 478 for 6×6-hjernen): inputDim -> 128 -> 128 -> 1.
 *
 * De tunge funksjonene er egne her, og deles ikke med 5×5-hjernen. Målt 17.11.2026: når én felles
 * kode håndterte begge størrelser, ble 5×5 fra 5 til 25 % tregere.
 */
export class SizedMlpValueNetwork extends MlpValueNetwork {
  private readonly sOffB1: number;
  private readonly sOffW2: number;
  private readonly sOffB2: number;
  private readonly sOffW3: number;
  private readonly sOffB3: number;

  constructor(inputDim: number, rng?: SeededRandom) {
    super(rng, inputDim);
    this.sOffB1 = inputDim * HIDDEN_DIM_1;
    this.sOffW2 = this.sOffB1 + HIDDEN_DIM_1;
    this.sOffB2 = this.sOffW2 + HIDDEN_DIM_1 * HIDDEN_DIM_2;
    this.sOffW3 = this.sOffB2 + HIDDEN_DIM_2;
    this.sOffB3 = this.sOffW3 + HIDDEN_DIM_2 * OUTPUT_DIM;
  }

  /** Samme regnestykke som MlpValueNetwork.forward, med inntaksstørrelsen fra instansen. */
  public override forward(x: Float32Array, xOffset = 0, countForAudit = true): number {
    if (countForAudit) {
      forwardCallAuditCount++;
      this.forwardCallCount++;
    }
    const p = this.params;
    const h1 = this.h1Buf;
    const h2 = this.h2Buf;
    const inDim = this.inputDim;
    const offB1 = this.sOffB1;
    const offW2 = this.sOffW2;
    const offB2 = this.sOffB2;
    const offW3 = this.sOffW3;
    const offB3 = this.sOffB3;

    // Lag 1: inDim -> 128 med ReLU
    for (let j = 0; j < HIDDEN_DIM_1; j++) {
      let sum = p[offB1 + j];
      const wRow = j * inDim;
      for (let i = 0; i < inDim; i++) {
        const xv = x[xOffset + i];
        if (xv !== 0.0) {
          sum += p[wRow + i] * xv;
        }
      }
      h1[j] = sum > 0.0 ? sum : 0.0;
    }

    // Lag 2: 128 -> 128 med ReLU
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      let sum = p[offB2 + k];
      const wRow = offW2 + k * HIDDEN_DIM_1;
      for (let j = 0; j < HIDDEN_DIM_1; j++) {
        const h1v = h1[j];
        if (h1v > 0.0) {
          sum += p[wRow + j] * h1v;
        }
      }
      h2[k] = sum > 0.0 ? sum : 0.0;
    }

    // Lag 3: 128 -> 1 med tanh
    let z3 = p[offB3];
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      z3 += p[offW3 + k] * h2[k];
    }

    return Math.tanh(z3);
  }

  public override clone(): SizedMlpValueNetwork {
    const c = new SizedMlpValueNetwork(this.inputDim);
    c.copyFrom(this);
    if (this.featureSet !== undefined) c.featureSet = this.featureSet;
    return c;
  }

  public override polyakUpdateFrom(onlineNet: MlpValueNetwork, tau: number): void {
    if (onlineNet.params.length !== this.params.length) {
      throw new Error('Nettverkene har ulik størrelse');
    }
    const oneMinusTau = 1.0 - tau;
    const tParams = this.params;
    const oParams = onlineNet.params;
    const total = this.totalParams;
    for (let i = 0; i < total; i++) {
      tParams[i] = oneMinusTau * tParams[i] + tau * oParams[i];
    }
  }

  public override getWeightNormL2(): number {
    let sumSq = 0.0;
    const p = this.params;
    const total = this.totalParams;
    for (let i = 0; i < total; i++) {
      sumSq += p[i] * p[i];
    }
    return Math.sqrt(sumSq);
  }

  public override maxAbsDiffFrom(other: MlpValueNetwork): number {
    if (other.params.length !== this.params.length) {
      throw new Error('Nettverkene har ulik størrelse');
    }
    let maxD = 0;
    const total = this.totalParams;
    for (let i = 0; i < total; i++) {
      const d = Math.abs(this.params[i] - other.params[i]);
      if (d > maxD) maxD = d;
    }
    return maxD;
  }

  public override restore(data: SerializedMlpWeights): void {
    if (data?.params && data.params.length === this.totalParams) {
      this.params.set(data.params);
    }
  }
}

/**
 * Adam-optimizer for SizedMlpValueNetwork. Samme regnestykke som AdamOptimizer,
 * med inntaksstørrelsen fra instansen. De tunge funksjonene er egne her (se SizedMlpValueNetwork).
 */
export class SizedAdamOptimizer extends AdamOptimizer {
  private readonly sOffB1: number;
  private readonly sOffW2: number;
  private readonly sOffB2: number;
  private readonly sOffW3: number;
  private readonly sOffB3: number;

  constructor(inputDim: number, lr = 0.0003) {
    super(lr, inputDim);
    this.sOffB1 = inputDim * HIDDEN_DIM_1;
    this.sOffW2 = this.sOffB1 + HIDDEN_DIM_1;
    this.sOffB2 = this.sOffW2 + HIDDEN_DIM_1 * HIDDEN_DIM_2;
    this.sOffW3 = this.sOffB2 + HIDDEN_DIM_2;
    this.sOffB3 = this.sOffW3 + HIDDEN_DIM_2 * OUTPUT_DIM;
  }

  public override accumulateBackward(
    net: MlpValueNetwork,
    x: Float32Array,
    dLoss_dPred: number,
    scale: number = 1.0
  ): { pred: number } {
    if (net.inputDim !== this.inputDim) {
      throw new Error('Optimizer og nettverk har ulik inntaksstørrelse');
    }
    const p = net.params;
    const g = this.grads;
    const h1 = this.h1Act;
    const h2 = this.h2Act;
    const dH2 = this.dH2;
    const dH1 = this.dH1;
    const inDim = this.inputDim;
    const offB1 = this.sOffB1;
    const offW2 = this.sOffW2;
    const offB2 = this.sOffB2;
    const offW3 = this.sOffW3;
    const offB3 = this.sOffB3;

    for (let j = 0; j < HIDDEN_DIM_1; j++) {
      let sum = p[offB1 + j];
      const wRow = j * inDim;
      for (let i = 0; i < inDim; i++) {
        const xv = x[i];
        if (xv !== 0.0) {
          sum += p[wRow + i] * xv;
        }
      }
      h1[j] = sum > 0.0 ? sum : 0.0;
    }

    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      let sum = p[offB2 + k];
      const wRow = offW2 + k * HIDDEN_DIM_1;
      for (let j = 0; j < HIDDEN_DIM_1; j++) {
        const h1v = h1[j];
        if (h1v > 0.0) {
          sum += p[wRow + j] * h1v;
        }
      }
      h2[k] = sum > 0.0 ? sum : 0.0;
    }

    let z3 = p[offB3];
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      z3 += p[offW3 + k] * h2[k];
    }

    const pred = Math.tanh(z3);
    const dZ3 = dLoss_dPred * (1.0 - pred * pred) * scale;

    g[offB3] += dZ3;
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      g[offW3 + k] += dZ3 * h2[k];
      dH2[k] = h2[k] > 0.0 ? dZ3 * p[offW3 + k] : 0.0;
    }

    dH1.fill(0.0);
    for (let k = 0; k < HIDDEN_DIM_2; k++) {
      const dk = dH2[k];
      if (dk === 0.0) continue;
      g[offB2 + k] += dk;
      const wRow = offW2 + k * HIDDEN_DIM_1;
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
      g[offB1 + j] += dj;
      const wRow = j * inDim;
      for (let i = 0; i < inDim; i++) {
        const xv = x[i];
        if (xv !== 0.0) {
          g[wRow + i] += dj * xv;
        }
      }
    }

    return { pred };
  }

  public override stepBatch(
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
    if (net.inputDim !== this.inputDim) {
      throw new Error('Optimizer og nettverk har ulik inntaksstørrelse');
    }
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
    const g = this.grads;
    const total = this.totalParams;
    for (let i = 0; i < total; i++) {
      gradSq += g[i] * g[i];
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

  public override applyGradientsWithClipping(
    net: MlpValueNetwork,
    rawGradNorm: number,
    maxGradNorm = 1.0
  ): number {
    const g = this.grads;
    const total = this.totalParams;
    let clippedNorm = rawGradNorm;

    if (maxGradNorm > 0.0 && rawGradNorm > maxGradNorm) {
      const scale = maxGradNorm / (rawGradNorm + 1e-12);
      for (let i = 0; i < total; i++) {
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

    for (let i = 0; i < total; i++) {
      const gi = g[i];
      const mi = b1 * m[i] + oneMinusB1 * gi;
      const vi = b2 * v[i] + oneMinusB2 * gi * gi;
      m[i] = mi;
      v[i] = vi;
      p[i] -= (stepSize * mi) / (Math.sqrt(vi) / sqrtBiasCorr2 + eps);
    }

    return clippedNorm;
  }

  public override maxAbsDiffFrom(other: AdamOptimizer): number {
    if (other.m.length !== this.m.length) {
      throw new Error('Optimizerne har ulik størrelse');
    }
    let maxD = Math.abs(this.stepCount - other.stepCount);
    const total = this.totalParams;
    for (let i = 0; i < total; i++) {
      maxD = Math.max(
        maxD,
        Math.abs(this.m[i] - other.m[i]),
        Math.abs(this.v[i] - other.v[i])
      );
    }
    return maxD;
  }

  public override restore(state: SerializedAdamState): void {
    if (state?.m && state.m.length === this.totalParams) {
      this.m.set(state.m);
    }
    if (state?.v && state.v.length === this.totalParams) {
      this.v.set(state.v);
    }
    this.stepCount = state?.stepCount || 0;
    if (typeof state?.lr === 'number') {
      this.lr = state.lr;
    }
  }
}
