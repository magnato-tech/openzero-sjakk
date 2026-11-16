import { TENSOR_SIZE } from './boardTensor';

export interface NetworkSaveResult {
  success: boolean;
  error?: string;
  bytesSaved?: number;
}

export interface SerializedNetwork {
  version: number;
  inputSize: number;
  hidden1: number;
  hidden2: number;
  w1: number[];
  b1: number[];
  w2: number[];
  b2: number[];
  w3: number[];
  b3: number[];
  trainedPositionsCount: number;
  trainingUpdatesCount: number;
  gamesPlayedCount: number;
  abortedGamesCount: number;
  lastMseLoss: number;
}

/**
 * OpenZero MLP Value Network (838 -> 256 -> 64 -> 1).
 * Predicts the position value in [-0.99, +0.99] from the perspective
 * of the player whose turn it is.
 */
export class NeuralValueNetwork {
  public static readonly INPUT_SIZE = TENSOR_SIZE; // 838
  public static readonly HIDDEN_1 = 256;
  public static readonly HIDDEN_2 = 64;
  public static readonly OUTPUT_SIZE = 1;
  public static readonly MAX_VALUE = 0.99;

  // Layer 1: 256 x 838
  public w1: Float32Array;
  public b1: Float32Array;
  // Layer 2: 64 x 256
  public w2: Float32Array;
  public b2: Float32Array;
  // Layer 3: 1 x 64
  public w3: Float32Array;
  public b3: Float32Array;

  // Adam optimizer velocity & momentum states
  private mw1: Float32Array;
  private vw1: Float32Array;
  private mw2: Float32Array;
  private vw2: Float32Array;
  private mw3: Float32Array;
  private vw3: Float32Array;
  public t: number = 0;

  // Metrics
  public trainedPositionsCount: number = 0;
  public trainingUpdatesCount: number = 0;
  public gamesPlayedCount: number = 0;
  public abortedGamesCount: number = 0;
  public lastMseLoss: number = 0;
  public lastWeightDelta: number = 0;

  constructor() {
    this.w1 = new Float32Array(NeuralValueNetwork.HIDDEN_1 * NeuralValueNetwork.INPUT_SIZE);
    this.b1 = new Float32Array(NeuralValueNetwork.HIDDEN_1);
    this.w2 = new Float32Array(NeuralValueNetwork.HIDDEN_2 * NeuralValueNetwork.HIDDEN_1);
    this.b2 = new Float32Array(NeuralValueNetwork.HIDDEN_2);
    this.w3 = new Float32Array(NeuralValueNetwork.OUTPUT_SIZE * NeuralValueNetwork.HIDDEN_2);
    this.b3 = new Float32Array(NeuralValueNetwork.OUTPUT_SIZE);

    this.mw1 = new Float32Array(this.w1.length);
    this.vw1 = new Float32Array(this.w1.length);
    this.mw2 = new Float32Array(this.w2.length);
    this.vw2 = new Float32Array(this.w2.length);
    this.mw3 = new Float32Array(this.w3.length);
    this.vw3 = new Float32Array(this.w3.length);

    this.initializeWeights();
  }

  /**
   * Initializes weights with random He/Xavier uniform distributions.
   */
  public initializeWeights(seed?: number) {
    let rng = seed !== undefined ? this.createPrng(seed) : Math.random;

    const scale1 = Math.sqrt(2 / NeuralValueNetwork.INPUT_SIZE);
    for (let i = 0; i < this.w1.length; i++) {
      this.w1[i] = (rng() * 2 - 1) * scale1;
    }
    this.b1.fill(0);

    const scale2 = Math.sqrt(2 / NeuralValueNetwork.HIDDEN_1);
    for (let i = 0; i < this.w2.length; i++) {
      this.w2[i] = (rng() * 2 - 1) * scale2;
    }
    this.b2.fill(0);

    const scale3 = Math.sqrt(2 / NeuralValueNetwork.HIDDEN_2);
    for (let i = 0; i < this.w3.length; i++) {
      this.w3[i] = (rng() * 2 - 1) * scale3;
    }
    this.b3.fill(0);

    this.mw1.fill(0);
    this.vw1.fill(0);
    this.mw2.fill(0);
    this.vw2.fill(0);
    this.mw3.fill(0);
    this.vw3.fill(0);
    this.t = 0;
    this.lastWeightDelta = 0;
  }

  private createPrng(seed: number) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  private relu(x: number): number {
    return x > 0 ? x : 0.01 * x;
  }

  private reluDerivative(x: number): number {
    return x > 0 ? 1.0 : 0.01;
  }

  private evalH1: Float32Array = new Float32Array(NeuralValueNetwork.HIDDEN_1);
  private evalH2: Float32Array = new Float32Array(NeuralValueNetwork.HIDDEN_2);
  private activeIdxBuf: Int32Array = new Int32Array(NeuralValueNetwork.INPUT_SIZE);

  /**
   * Fast evaluation without garbage collection allocations for 1-ply search.
   */
  public evaluate(input: Float32Array): number {
    let activeCount = 0;
    for (let j = 0; j < NeuralValueNetwork.INPUT_SIZE; j++) {
      if (input[j] !== 0) {
        this.activeIdxBuf[activeCount++] = j;
      }
    }

    // Layer 1: 838 -> 256 using only active features
    for (let i = 0; i < NeuralValueNetwork.HIDDEN_1; i++) {
      let sum = this.b1[i];
      const offset = i * NeuralValueNetwork.INPUT_SIZE;
      for (let k = 0; k < activeCount; k++) {
        const j = this.activeIdxBuf[k];
        sum += this.w1[offset + j] * input[j];
      }
      this.evalH1[i] = sum > 0 ? sum : 0.01 * sum;
    }

    // Layer 2: 256 -> 64
    for (let i = 0; i < NeuralValueNetwork.HIDDEN_2; i++) {
      let sum = this.b2[i];
      const offset = i * NeuralValueNetwork.HIDDEN_1;
      for (let j = 0; j < NeuralValueNetwork.HIDDEN_1; j++) {
        sum += this.w2[offset + j] * this.evalH1[j];
      }
      this.evalH2[i] = sum > 0 ? sum : 0.01 * sum;
    }

    // Layer 3: 64 -> 1 with tanh bounded to [-0.99, +0.99]
    let outSum = this.b3[0];
    for (let j = 0; j < NeuralValueNetwork.HIDDEN_2; j++) {
      outSum += this.w3[j] * this.evalH2[j];
    }
    return NeuralValueNetwork.MAX_VALUE * Math.tanh(outSum);
  }

  /**
   * Forward pass: computes value in [-0.99, +0.99] with full activation retention for backpropagation.
   */
  public forward(input: Float32Array): {
    val: number;
    outSum: number;
    h1: Float32Array;
    h2: Float32Array;
  } {
    const h1 = new Float32Array(NeuralValueNetwork.HIDDEN_1);
    const h2 = new Float32Array(NeuralValueNetwork.HIDDEN_2);

    let activeCount = 0;
    for (let j = 0; j < NeuralValueNetwork.INPUT_SIZE; j++) {
      if (input[j] !== 0) {
        this.activeIdxBuf[activeCount++] = j;
      }
    }

    // Layer 1: 838 -> 256
    for (let i = 0; i < NeuralValueNetwork.HIDDEN_1; i++) {
      let sum = this.b1[i];
      const offset = i * NeuralValueNetwork.INPUT_SIZE;
      for (let k = 0; k < activeCount; k++) {
        const j = this.activeIdxBuf[k];
        sum += this.w1[offset + j] * input[j];
      }
      h1[i] = this.relu(sum);
    }

    // Layer 2: 256 -> 64
    for (let i = 0; i < NeuralValueNetwork.HIDDEN_2; i++) {
      let sum = this.b2[i];
      const offset = i * NeuralValueNetwork.HIDDEN_1;
      for (let j = 0; j < NeuralValueNetwork.HIDDEN_1; j++) {
        sum += this.w2[offset + j] * h1[j];
      }
      h2[i] = this.relu(sum);
    }

    // Layer 3: 64 -> 1 with tanh bounded to [-0.99, +0.99]
    let outSum = this.b3[0];
    for (let j = 0; j < NeuralValueNetwork.HIDDEN_2; j++) {
      outSum += this.w3[j] * h2[j];
    }
    const val = NeuralValueNetwork.MAX_VALUE * Math.tanh(outSum);

    return { val, outSum, h1, h2 };
  }

  /**
   * Trains on a batch of examples { input, target } using Adam optimizer.
   * Target is in [-0.99, +0.99].
   * Returns average MSE loss.
   */
  public trainBatch(
    batch: Array<{ input: Float32Array; target: number }>,
    learningRate = 0.002
  ): number {
    if (batch.length === 0) return 0;
    this.t++;
    this.trainingUpdatesCount++;

    const beta1 = 0.9;
    const beta2 = 0.999;
    const eps = 1e-8;

    const gw1 = new Float32Array(this.w1.length);
    const gb1 = new Float32Array(this.b1.length);
    const gw2 = new Float32Array(this.w2.length);
    const gb2 = new Float32Array(this.b2.length);
    const gw3 = new Float32Array(this.w3.length);
    let gb3 = 0;

    let totalLoss = 0;

    for (const { input, target } of batch) {
      const { val, outSum, h1, h2 } = this.forward(input);
      const error = val - target; // dLoss / dVal
      totalLoss += 0.5 * error * error;

      // dVal / dOutSum = MAX_VALUE * (1 - tanh^2(outSum))
      const tanhVal = Math.tanh(outSum);
      const dOut = error * NeuralValueNetwork.MAX_VALUE * (1 - tanhVal * tanhVal);

      // Gradients Layer 3
      gb3 += dOut;
      const dH2 = new Float32Array(NeuralValueNetwork.HIDDEN_2);
      for (let j = 0; j < NeuralValueNetwork.HIDDEN_2; j++) {
        gw3[j] += dOut * h2[j];
        dH2[j] = dOut * this.w3[j];
      }

      // Gradients Layer 2
      const dH1 = new Float32Array(NeuralValueNetwork.HIDDEN_1);
      for (let i = 0; i < NeuralValueNetwork.HIDDEN_2; i++) {
        const dPre2 = dH2[i] * this.reluDerivative(h2[i]);
        gb2[i] += dPre2;
        const offset = i * NeuralValueNetwork.HIDDEN_1;
        for (let j = 0; j < NeuralValueNetwork.HIDDEN_1; j++) {
          gw2[offset + j] += dPre2 * h1[j];
          dH1[j] += dPre2 * this.w2[offset + j];
        }
      }

      // Gradients Layer 1
      let activeCount = 0;
      for (let j = 0; j < NeuralValueNetwork.INPUT_SIZE; j++) {
        if (input[j] !== 0) {
          this.activeIdxBuf[activeCount++] = j;
        }
      }

      for (let i = 0; i < NeuralValueNetwork.HIDDEN_1; i++) {
        const dPre1 = dH1[i] * this.reluDerivative(h1[i]);
        gb1[i] += dPre1;
        const offset = i * NeuralValueNetwork.INPUT_SIZE;
        for (let k = 0; k < activeCount; k++) {
          const j = this.activeIdxBuf[k];
          gw1[offset + j] += dPre1 * input[j];
        }
      }
    }

    const batchSize = batch.length;
    let weightDeltaSum = 0;

    // Apply Adam updates and record actual weight changes
    const applyAdam = (
      w: Float32Array,
      grad: Float32Array,
      m: Float32Array,
      v: Float32Array
    ) => {
      for (let i = 0; i < w.length; i++) {
        const g = grad[i] / batchSize;
        m[i] = beta1 * m[i] + (1 - beta1) * g;
        v[i] = beta2 * v[i] + (1 - beta2) * g * g;

        const mHat = m[i] / (1 - Math.pow(beta1, this.t));
        const vHat = v[i] / (1 - Math.pow(beta2, this.t));

        const delta = (learningRate * mHat) / (Math.sqrt(vHat) + eps);
        w[i] -= delta;
        weightDeltaSum += Math.abs(delta);
      }
    };

    applyAdam(this.w1, gw1, this.mw1, this.vw1);
    applyAdam(this.w2, gw2, this.mw2, this.vw2);
    applyAdam(this.w3, gw3, this.mw3, this.vw3);

    for (let i = 0; i < this.b1.length; i++) {
      this.b1[i] -= (learningRate * gb1[i]) / batchSize;
    }
    for (let i = 0; i < this.b2.length; i++) {
      this.b2[i] -= (learningRate * gb2[i]) / batchSize;
    }
    this.b3[0] -= (learningRate * gb3) / batchSize;

    this.lastWeightDelta = weightDeltaSum;
    this.trainedPositionsCount += batch.length;
    const avgLoss = totalLoss / batchSize;
    this.lastMseLoss = avgLoss;

    return avgLoss;
  }

  public clone(): NeuralValueNetwork {
    const copy = new NeuralValueNetwork();
    copy.w1.set(this.w1);
    copy.b1.set(this.b1);
    copy.w2.set(this.w2);
    copy.b2.set(this.b2);
    copy.w3.set(this.w3);
    copy.b3.set(this.b3);
    copy.trainedPositionsCount = this.trainedPositionsCount;
    copy.trainingUpdatesCount = this.trainingUpdatesCount;
    copy.gamesPlayedCount = this.gamesPlayedCount;
    copy.abortedGamesCount = this.abortedGamesCount;
    copy.lastMseLoss = this.lastMseLoss;
    return copy;
  }

  public saveToStorage(storageKey = 'openzero_mvp05_weights'): NetworkSaveResult {
    try {
      const data: SerializedNetwork = {
        version: 1,
        inputSize: NeuralValueNetwork.INPUT_SIZE,
        hidden1: NeuralValueNetwork.HIDDEN_1,
        hidden2: NeuralValueNetwork.HIDDEN_2,
        w1: Array.from(this.w1),
        b1: Array.from(this.b1),
        w2: Array.from(this.w2),
        b2: Array.from(this.b2),
        w3: Array.from(this.w3),
        b3: Array.from(this.b3),
        trainedPositionsCount: this.trainedPositionsCount,
        trainingUpdatesCount: this.trainingUpdatesCount,
        gamesPlayedCount: this.gamesPlayedCount,
        abortedGamesCount: this.abortedGamesCount,
        lastMseLoss: this.lastMseLoss,
      };
      const json = JSON.stringify(data);
      localStorage.setItem(storageKey, json);
      return { success: true, bytesSaved: json.length };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Kunne ikke lagre modell til localStorage (lagringskvote overskredet).',
      };
    }
  }

  public loadFromStorage(storageKey = 'openzero_mvp05_weights'): boolean {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return false;
      const data: SerializedNetwork = JSON.parse(raw);
      if (data && data.w1 && data.w1.length === this.w1.length) {
        this.w1.set(data.w1);
        this.b1.set(data.b1);
        this.w2.set(data.w2);
        this.b2.set(data.b2);
        this.w3.set(data.w3);
        this.b3.set(data.b3);
        this.trainedPositionsCount = data.trainedPositionsCount || 0;
        this.trainingUpdatesCount = data.trainingUpdatesCount || 0;
        this.gamesPlayedCount = data.gamesPlayedCount || 0;
        this.abortedGamesCount = data.abortedGamesCount || 0;
        this.lastMseLoss = data.lastMseLoss || 0;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}

// Global active OpenZero model
export const activeModel = new NeuralValueNetwork();
