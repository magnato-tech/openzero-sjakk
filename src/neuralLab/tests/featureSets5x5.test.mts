/**
 * Tester for src/neuralLab/featureSets5x5.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/featureSets5x5.test.mts
 *
 * (a) Selvspill (2000 stillinger, egen LCG): K er bit-identisk med encodeStateToTensor, settene er
 *     nøstet, alle verdier er endelige, tillagte verdier ligger i [0, 1], og facts-parameteren gir
 *     samme resultat som beregning inni funksjonen.
 * (b) Dimensjoner, og at out[dim] er urørt.
 * (c) K-nettet med samme frø er identisk med new MlpValueNetwork(rng).
 * (d) Ett treningssteg per sett (og 20 steg), uten NaN og uten eksplosjon.
 * (e) Hastighet (rapport, feiler ikke).
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { performance } from 'node:perf_hooks';
import {
  applyMove5x5,
  createInitial5x5State,
  encodeStateToTensor,
  FiveByFiveState,
  generateLegalMoves,
  STATE_INPUT_DIM,
} from '../fiveByFiveEngine';
import { computeFacts5x5, createFacts5x5 } from '../chessFacts5x5';
import {
  createNetForFeatureSet,
  createOptimizerForFeatureSet,
  encodeWithFeatures,
  FEATURE_SET_DIMS,
  FEATURE_SET_IDS,
  FeatureSetId,
} from '../featureSets5x5';
import { MlpValueNetwork } from '../mlpNetwork';
import { SeededRandom } from '../prng';

const failures: string[] = [];

function fail(msg: string): void {
  failures.push(msg);
}

/** Tilfeldig tall i [0, 1) fra en enkel LCG med fast frø. Ikke Math.random. */
function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Tilfeldige lovlige selvspillstillinger. Hver stilling er et nytt objekt. */
function selfPlayStates(seed: number, count: number): FiveByFiveState[] {
  const rng = makeLcg(seed);
  const out: FiveByFiveState[] = [];
  while (out.length < count) {
    let st = createInitial5x5State();
    for (let ply = 0; ply < 400 && out.length < count; ply++) {
      out.push(st);
      if (st.isTerminal) break;
      const legal = generateLegalMoves(st, false);
      if (legal.length === 0) break;
      st = applyMove5x5(st, legal[Math.floor(rng() * legal.length)]);
    }
  }
  return out;
}

/** Tall som er bit-identiske (inkl. fortegn på 0 og NaN-sjekk via Object.is). */
function bitEq(a: number, b: number): boolean {
  return Object.is(a, b);
}

// ---------- (a) ----------

function testSelfPlayInvariants(count: number, seed: number): { positions: number; fails: number } {
  const states = selfPlayStates(seed, count);
  const startFail = failures.length;
  const order: FeatureSetId[] = FEATURE_SET_IDS;
  const bufs = new Map<FeatureSetId, Float32Array>();
  const bufsFacts = new Map<FeatureSetId, Float32Array>();
  for (const id of order) {
    bufs.set(id, new Float32Array(FEATURE_SET_DIMS[id]));
    bufsFacts.set(id, new Float32Array(FEATURE_SET_DIMS[id]));
  }
  const factsScratch = createFacts5x5();
  const ref = new Float32Array(STATE_INPUT_DIM);

  for (let idx = 0; idx < states.length; idx++) {
    const st = states[idx];
    const tag = `stilling ${idx}`;
    encodeStateToTensor(st, ref, 0);

    for (const id of order) {
      const buf = bufs.get(id)!;
      encodeWithFeatures(st, id, buf);
      const dim = FEATURE_SET_DIMS[id];

      for (let i = 0; i < STATE_INPUT_DIM; i++) {
        if (!bitEq(buf[i], ref[i])) {
          fail(`${tag} sett ${id}: indeks ${i} ${buf[i]} != encodeStateToTensor ${ref[i]}`);
          break;
        }
      }
      for (let i = 0; i < dim; i++) {
        if (!Number.isFinite(buf[i])) {
          fail(`${tag} sett ${id}: indeks ${i} ikke endelig`);
          break;
        }
      }
      for (let i = STATE_INPUT_DIM; i < dim; i++) {
        if (buf[i] < 0 || buf[i] > 1) {
          fail(`${tag} sett ${id}: tillagt indeks ${i} utenfor [0,1]: ${buf[i]}`);
          break;
        }
      }

      // facts-parameteren skal gi samme resultat som beregning inni funksjonen
      const facts = computeFacts5x5(st, factsScratch);
      const bufF = bufsFacts.get(id)!;
      encodeWithFeatures(st, id, bufF, facts);
      for (let i = 0; i < dim; i++) {
        if (!bitEq(bufF[i], buf[i])) {
          fail(`${tag} sett ${id}: facts-parameter gir ulik verdi på indeks ${i}`);
          break;
        }
      }
    }

    // Nøsting: hvert mindre sett er prefiks av det større
    for (let a = 0; a < order.length; a++) {
      for (let b = a + 1; b < order.length; b++) {
        const small = bufs.get(order[a])!;
        const large = bufs.get(order[b])!;
        const dimSmall = FEATURE_SET_DIMS[order[a]];
        for (let i = 0; i < dimSmall; i++) {
          if (!bitEq(small[i], large[i])) {
            fail(`${tag}: sett ${order[a]} er ikke prefiks av ${order[b]} på indeks ${i}`);
            break;
          }
        }
      }
    }
  }
  return { positions: states.length, fails: failures.length - startFail };
}

// ---------- (b) ----------

function testDimensions(): number {
  const startFail = failures.length;
  const expected: Record<FeatureSetId, number> = { K: 335, A: 385, B: 585, C: 685, D: 835 };
  for (const id of FEATURE_SET_IDS) {
    if (FEATURE_SET_DIMS[id] !== expected[id]) {
      fail(`dimensjon ${id}: ${FEATURE_SET_DIMS[id]} != ${expected[id]}`);
    }
  }
  if (FEATURE_SET_IDS.join(',') !== 'K,A,B,C,D') fail(`FEATURE_SET_IDS er ${FEATURE_SET_IDS.join(',')}`);

  const states = selfPlayStates(9, 20);
  const SENTINEL = 7.5;
  for (const id of FEATURE_SET_IDS) {
    const dim = FEATURE_SET_DIMS[id];
    const buf = new Float32Array(dim + 1);
    for (const st of states) {
      buf.fill(SENTINEL);
      encodeWithFeatures(st, id, buf);
      if (buf[dim] !== SENTINEL) fail(`sett ${id}: out[${dim}] ble skrevet over`);
    }
    if (buf.length !== dim + 1) fail(`sett ${id}: bufferlengde`);
  }
  return failures.length - startFail;
}

// ---------- (c) ----------

function testKIdentical(count: number): number {
  const startFail = failures.length;
  const netA = createNetForFeatureSet('K', new SeededRandom(7));
  const netB = new MlpValueNetwork(new SeededRandom(7));
  if (!(netA instanceof MlpValueNetwork) || netA.inputDim !== 335) fail('K-nett: feil type eller inntak');
  if (netA.params.length !== netB.params.length) fail('K-nett: ulik parameterlengde');
  const n = Math.min(netA.params.length, netB.params.length);
  for (let i = 0; i < n; i++) {
    if (!bitEq(netA.params[i], netB.params[i])) {
      fail(`K-nett: vekt ${i} ulik`);
      break;
    }
  }
  const states = selfPlayStates(13, count);
  const buf = new Float32Array(335);
  for (let idx = 0; idx < states.length; idx++) {
    encodeWithFeatures(states[idx], 'K', buf);
    const pa = netA.forward(buf, 0, false);
    const pb = netB.forward(buf, 0, false);
    if (!bitEq(pa, pb)) {
      fail(`K-nett: verdi ulik på stilling ${idx}: ${pa} != ${pb}`);
      break;
    }
  }
  return failures.length - startFail;
}

// ---------- (d) ----------

function testTrainingStep(set: FeatureSetId, steps: number, batchSize: number, lr: number): { first: number; last: number } {
  const dim = FEATURE_SET_DIMS[set];
  const net = createNetForFeatureSet(set, new SeededRandom(99));
  const opt = createOptimizerForFeatureSet(set, lr);
  const pool = selfPlayStates(31337, steps * batchSize);
  const targetRng = makeLcg(4242);
  const losses: number[] = [];

  for (let s = 0; s < steps; s++) {
    const batchS: Float32Array[] = [];
    const targets = new Float32Array(batchSize);
    for (let b = 0; b < batchSize; b++) {
      const x = new Float32Array(dim);
      encodeWithFeatures(pool[s * batchSize + b], set, x);
      batchS.push(x);
      targets[b] = -1 + 2 * targetRng();
    }
    const res = opt.stepBatch(net, batchS, targets, batchSize, lr);
    if (!Number.isFinite(res.meanLoss)) fail(`sett ${set} steg ${s}: tap ikke endelig (${res.meanLoss})`);
    if (!Number.isFinite(res.gradNormBeforeClip)) fail(`sett ${set} steg ${s}: gradnorm ikke endelig`);
    losses.push(res.meanLoss);
  }

  let nanWeights = 0;
  for (let i = 0; i < net.params.length; i++) {
    if (Number.isNaN(net.params[i]) || !Number.isFinite(net.params[i])) nanWeights++;
  }
  if (nanWeights > 0) fail(`sett ${set}: ${nanWeights} vekter er NaN eller uendelige etter trening`);

  const first = losses[0];
  const last = losses[losses.length - 1];
  if (!(last < 10 * first)) fail(`sett ${set}: tapet eksploderte, første ${first}, siste ${last}`);
  return { first, last };
}

// ---------- (e) ----------

function testSpeed(count: number): void {
  const states = selfPlayStates(4711, count);
  console.log(`(e) Hastighet på ${count} stillinger (ikke en feiltest):`);
  for (const id of FEATURE_SET_IDS) {
    const dim = FEATURE_SET_DIMS[id];
    const big = new Float32Array(count * dim);

    const t0 = performance.now();
    for (let i = 0; i < count; i++) {
      encodeWithFeatures(states[i], id, big.subarray(i * dim, (i + 1) * dim));
    }
    const tEnc = performance.now() - t0;

    const net = createNetForFeatureSet(id, new SeededRandom(3));
    let sink = 0;
    const t1 = performance.now();
    for (let i = 0; i < count; i++) {
      sink += net.forward(big, i * dim, false);
    }
    const tFwd = performance.now() - t1;

    const encRate = Math.round(count / (tEnc / 1000));
    const fwdRate = Math.round(count / (tFwd / 1000));
    console.log(
      `  sett ${id} (dim ${dim}): encodeWithFeatures ${encRate} stillinger/s, fremoverpassering ${fwdRate} stillinger/s (sink ${sink.toFixed(3)})`
    );
  }
}

// ---------- main ----------

function main(): void {
  const aStart = failures.length;
  const a = testSelfPlayInvariants(2000, 20261119);
  console.log(`(a) Selvspill: ${a.positions} stillinger, ${failures.length - aStart} avvik`);

  const bStart = failures.length;
  testDimensions();
  console.log(`(b) Dimensjoner og urørt out[dim]: ${failures.length - bStart} avvik`);

  const cStart = failures.length;
  testKIdentical(200);
  console.log(`(c) K-nett identisk med MlpValueNetwork: 200 stillinger, ${failures.length - cStart} avvik`);

  const dStart = failures.length;
  for (const id of FEATURE_SET_IDS) {
    const one = testTrainingStep(id, 1, 32, 0.0003);
    const twenty = testTrainingStep(id, 20, 32, 0.0003);
    console.log(
      `(d) Sett ${id}: tap steg 1 = ${one.first.toFixed(5)}; 20 steg: første ${twenty.first.toFixed(5)}, siste ${twenty.last.toFixed(5)}`
    );
  }
  console.log(`(d) Treningssteg: ${failures.length - dStart} avvik`);

  testSpeed(5000);

  if (failures.length > 0) {
    console.log(`FEIL: ${failures.length} avvik totalt. Første:`);
    for (const line of failures.slice(0, 30)) console.log(`  ${line}`);
    process.exit(1);
  }
  console.log('OK');
}

main();
