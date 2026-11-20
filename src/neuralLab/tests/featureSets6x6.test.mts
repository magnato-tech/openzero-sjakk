/**
 * Tester for src/neuralLab/featureSets6x6.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/featureSets6x6.test.mts
 *
 * (a) Selvspill (2000 stillinger, egen LCG): de første 478 verdiene er bit-identiske med
 *     encodeState6x6ToTensor, alle verdier er endelige, tillagte verdier ligger i [0, 1], hver
 *     gruppe står på riktig plass og skalering, dominansplanene er en-hot, og facts-parameteren
 *     gir samme resultat som beregning inni funksjonen.
 * (b) Dimensjon 1198, og at out[1198] er urørt.
 * (c) Nettet: riktig parameterantall, featureSet === 'D', og encodeStateForNet6x6 velger riktig
 *     inntak (også for et nett uten featureSet, som gir de 478 verdiene).
 * (d) Ett treningssteg (og 20 steg) på tilfeldige mål, uten NaN og uten eksplosjon.
 * (e) Hastighet (rapport, feiler ikke).
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { performance } from 'node:perf_hooks';
import {
  applyMove6x6,
  createInitial6x6State,
  generateLegalMoves6x6,
  State6x6,
} from '../multiBoardTransferEngine';
import { computeFacts6x6, createFacts6x6, Facts6x6 } from '../chessFacts6x6';
import { encodeState6x6ToTensor, INPUT_DIM_6X6 } from '../sixBySixBrain';
import {
  createNetForFeatureSet6x6,
  createOptimizerForFeatureSet6x6,
  encodeStateForNet6x6,
  encodeWithFeatures6x6,
  FEATURE_SET_6X6_DIMS,
} from '../featureSets6x6';
import { SizedMlpValueNetwork } from '../mlpNetwork';
import { SeededRandom } from '../prng';

const DIM = FEATURE_SET_6X6_DIMS.D;
const SQ = 36;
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
function selfPlayStates(seed: number, count: number): State6x6[] {
  const rng = makeLcg(seed);
  const out: State6x6[] = [];
  while (out.length < count) {
    let st = createInitial6x6State();
    for (let ply = 0; ply < 400 && out.length < count; ply++) {
      out.push(st);
      if (st.isTerminal) break;
      const legal = generateLegalMoves6x6(st);
      if (legal.length === 0) break;
      st = applyMove6x6(st, legal[Math.floor(rng() * legal.length)]);
    }
  }
  return out;
}

/** Tall som er bit-identiske (inkl. fortegn på 0). */
function bitEq(a: number, b: number): boolean {
  return Object.is(a, b);
}

// ---------- (a) ----------

function testSelfPlayInvariants(count: number, seed: number): number {
  const startFail = failures.length;
  const states = selfPlayStates(seed, count);
  const buf = new Float32Array(DIM);
  const bufF = new Float32Array(DIM);
  const ref = new Float32Array(INPUT_DIM_6X6);
  const factsScratch = createFacts6x6();

  for (let idx = 0; idx < states.length; idx++) {
    const st = states[idx];
    const tag = `stilling ${idx}`;
    encodeState6x6ToTensor(st, ref, 0);
    encodeWithFeatures6x6(st, 'D', buf);

    for (let i = 0; i < INPUT_DIM_6X6; i++) {
      if (!bitEq(buf[i], ref[i])) {
        fail(`${tag}: indeks ${i} ${buf[i]} != encodeState6x6ToTensor ${ref[i]}`);
        break;
      }
    }
    for (let i = 0; i < DIM; i++) {
      if (!Number.isFinite(buf[i])) {
        fail(`${tag}: indeks ${i} ikke endelig`);
        break;
      }
    }
    for (let i = INPUT_DIM_6X6; i < DIM; i++) {
      if (buf[i] < 0 || buf[i] > 1) {
        fail(`${tag}: tillagt indeks ${i} utenfor [0,1]: ${buf[i]}`);
        break;
      }
    }

    // Layout og skalering mot fakta. Fakta beregnes her en gang til, med egen buffer.
    const f: Facts6x6 = computeFacts6x6(st, factsScratch);
    let o = INPUT_DIM_6X6;
    for (let s = 0; s < 2; s++) {
      for (let sq = 0; sq < SQ; sq++) {
        // Forventet verdi avrundes til float32, som bufferen er
        if (!bitEq(buf[o++], Math.fround(Math.min(f.attackCount[s][sq], 4) / 4))) fail(`${tag}: A-plass ${o - 1} feil`);
      }
    }
    const groups = [f.potential, f.attacked, f.latent, f.mobility];
    for (let g = 0; g < groups.length; g++) {
      for (let s = 0; s < 2; s++) {
        for (let sq = 0; sq < SQ; sq++) {
          if (!bitEq(buf[o++], Math.fround(Math.min(groups[g][s][sq], 20) / 20))) fail(`${tag}: B-plass ${o - 1} feil`);
        }
      }
    }
    for (let s = 0; s < 2; s++) {
      for (let sq = 0; sq < SQ; sq++) {
        if (!bitEq(buf[o++], f.kingNeighbour[s][sq])) fail(`${tag}: C-kingNeighbour plass ${o - 1} feil`);
      }
    }
    for (let s = 0; s < 2; s++) {
      for (let sq = 0; sq < SQ; sq++) {
        if (!bitEq(buf[o++], f.pawnPath[s][sq])) fail(`${tag}: C-pawnPath plass ${o - 1} feil`);
      }
    }
    for (let c = 0; c < 6; c++) {
      for (let sq = 0; sq < SQ; sq++) {
        if (!bitEq(buf[o++], f.dominanceClass[sq] === c ? 1 : 0)) fail(`${tag}: D-plan ${c} plass ${o - 1} feil`);
      }
    }
    if (o !== DIM) fail(`${tag}: layout ender på ${o}, forventet ${DIM}`);

    // facts-parameteren skal gi samme resultat som beregning inni funksjonen
    encodeWithFeatures6x6(st, 'D', bufF, f);
    for (let i = 0; i < DIM; i++) {
      if (!bitEq(bufF[i], buf[i])) {
        fail(`${tag}: facts-parameter gir ulik verdi på indeks ${i}`);
        break;
      }
    }
  }
  return failures.length - startFail;
}

// ---------- (b) ----------

function testDimensions(): number {
  const startFail = failures.length;
  if (DIM !== 1198) fail(`dimensjon D: ${DIM} != 1198`);
  if (INPUT_DIM_6X6 !== 478) fail(`INPUT_DIM_6X6: ${INPUT_DIM_6X6} != 478`);

  const states = selfPlayStates(9, 20);
  const SENTINEL = 7.5;
  const buf = new Float32Array(DIM + 1);
  for (const st of states) {
    buf.fill(SENTINEL);
    encodeWithFeatures6x6(st, 'D', buf);
    if (buf[DIM] !== SENTINEL) fail(`sett D: out[${DIM}] ble skrevet over`);
  }
  if (buf.length !== DIM + 1) fail('sett D: bufferlengde');
  return failures.length - startFail;
}

// ---------- (c) ----------

function testNetwork(count: number): number {
  const startFail = failures.length;
  const net = createNetForFeatureSet6x6('D', new SeededRandom(7));
  if (!(net instanceof SizedMlpValueNetwork)) fail('D-nett: feil type');
  if (net.inputDim !== 1198) fail(`D-nett: inntak ${net.inputDim} != 1198`);
  if (net.featureSet !== 'D') fail(`D-nett: featureSet ${String(net.featureSet)} != 'D'`);
  const expectedParams = 1198 * 128 + 128 + 128 * 128 + 128 + 128 + 1;
  if (net.params.length !== expectedParams) fail(`D-nett: ${net.params.length} parametere, forventet ${expectedParams}`);

  const states = selfPlayStates(13, count);
  const buf = new Float32Array(DIM);
  const bufNet = new Float32Array(DIM + 1);
  const plain = new SizedMlpValueNetwork(INPUT_DIM_6X6, new SeededRandom(5));
  const plainBuf = new Float32Array(INPUT_DIM_6X6 + 1);
  const plainRef = new Float32Array(INPUT_DIM_6X6);

  for (let idx = 0; idx < states.length; idx++) {
    const st = states[idx];
    encodeWithFeatures6x6(st, 'D', buf);
    const pv = net.forward(buf, 0, false);
    if (!Number.isFinite(pv)) fail(`D-nett: verdi ikke endelig på stilling ${idx}`);

    // encodeStateForNet6x6 med D-nett er lik encodeWithFeatures6x6
    bufNet.fill(7.5);
    encodeStateForNet6x6(st, net, bufNet);
    for (let i = 0; i < DIM; i++) {
      if (!bitEq(bufNet[i], buf[i])) {
        fail(`stilling ${idx}: encodeStateForNet6x6 (D) ulik på indeks ${i}`);
        break;
      }
    }
    if (bufNet[DIM] !== 7.5) fail(`stilling ${idx}: encodeStateForNet6x6 (D) skrev over out[${DIM}]`);

    // Nett uten featureSet får de 478 verdiene, og resten av bufferen er urørt
    plainBuf.fill(7.5);
    encodeStateForNet6x6(st, plain, plainBuf);
    encodeState6x6ToTensor(st, plainRef, 0);
    for (let i = 0; i < INPUT_DIM_6X6; i++) {
      if (!bitEq(plainBuf[i], plainRef[i])) {
        fail(`stilling ${idx}: encodeStateForNet6x6 (uten featureSet) ulik på indeks ${i}`);
        break;
      }
    }
    if (plainBuf[INPUT_DIM_6X6] !== 7.5) fail(`stilling ${idx}: encodeStateForNet6x6 (uten featureSet) skrev over`);
  }
  return failures.length - startFail;
}

// ---------- (d) ----------

function testTrainingStep(steps: number, batchSize: number, lr: number): { first: number; last: number } {
  const net = createNetForFeatureSet6x6('D', new SeededRandom(99));
  const opt = createOptimizerForFeatureSet6x6('D', lr);
  const pool = selfPlayStates(31337, steps * batchSize);
  const targetRng = makeLcg(4242);
  const losses: number[] = [];

  for (let s = 0; s < steps; s++) {
    const batchS: Float32Array[] = [];
    const targets = new Float32Array(batchSize);
    for (let b = 0; b < batchSize; b++) {
      const x = new Float32Array(DIM);
      encodeWithFeatures6x6(pool[s * batchSize + b], 'D', x);
      batchS.push(x);
      targets[b] = -1 + 2 * targetRng();
    }
    const res = opt.stepBatch(net, batchS, targets, batchSize, lr);
    if (!Number.isFinite(res.meanLoss)) fail(`sett D steg ${s}: tap ikke endelig (${res.meanLoss})`);
    if (!Number.isFinite(res.gradNormBeforeClip)) fail(`sett D steg ${s}: gradnorm ikke endelig`);
    losses.push(res.meanLoss);
  }

  let nanWeights = 0;
  for (let i = 0; i < net.params.length; i++) {
    if (Number.isNaN(net.params[i]) || !Number.isFinite(net.params[i])) nanWeights++;
  }
  if (nanWeights > 0) fail(`sett D: ${nanWeights} vekter er NaN eller uendelige etter trening`);

  const first = losses[0];
  const last = losses[losses.length - 1];
  if (!(last < 10 * first)) fail(`sett D: tapet eksploderte, første ${first}, siste ${last}`);
  return { first, last };
}

// ---------- (e) ----------

function testSpeed(count: number): void {
  const states = selfPlayStates(4711, count);
  const ref = new Float32Array(INPUT_DIM_6X6);
  const big = new Float32Array(count * DIM);
  const net = createNetForFeatureSet6x6('D', new SeededRandom(3));

  const t0 = performance.now();
  for (let i = 0; i < count; i++) {
    encodeState6x6ToTensor(states[i], ref, 0);
  }
  const tBase = performance.now() - t0;

  const t1 = performance.now();
  for (let i = 0; i < count; i++) {
    encodeWithFeatures6x6(states[i], 'D', big.subarray(i * DIM, (i + 1) * DIM));
  }
  const tEnc = performance.now() - t1;

  let sink = 0;
  const t2 = performance.now();
  for (let i = 0; i < count; i++) {
    sink += net.forward(big, i * DIM, false);
  }
  const tFwd = performance.now() - t2;

  const rate = (n: number, ms: number): number => Math.round(n / (ms / 1000));
  console.log(`(e) Hastighet på ${count} stillinger (ikke en feiltest):`);
  console.log(`  encodeState6x6ToTensor (478): ${rate(count, tBase)} stillinger/s`);
  console.log(`  encodeWithFeatures6x6 (1198): ${rate(count, tEnc)} stillinger/s`);
  console.log(`  fremoverpassering 1198-nett: ${rate(count, tFwd)} stillinger/s (sink ${sink.toFixed(3)})`);
}

// ---------- main ----------

function main(): void {
  const aStart = failures.length;
  testSelfPlayInvariants(2000, 20261119);
  console.log(`(a) Selvspill: 2000 stillinger, ${failures.length - aStart} avvik`);

  const bStart = failures.length;
  testDimensions();
  console.log(`(b) Dimensjon og urørt out[1198]: ${failures.length - bStart} avvik`);

  const cStart = failures.length;
  testNetwork(200);
  console.log(`(c) Nett og encodeStateForNet6x6: 200 stillinger, ${failures.length - cStart} avvik`);

  const dStart = failures.length;
  const one = testTrainingStep(1, 32, 0.0003);
  const twenty = testTrainingStep(20, 32, 0.0003);
  console.log(
    `(d) Sett D: tap steg 1 = ${one.first.toFixed(5)}; 20 steg: første ${twenty.first.toFixed(5)}, siste ${twenty.last.toFixed(5)}`
  );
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
