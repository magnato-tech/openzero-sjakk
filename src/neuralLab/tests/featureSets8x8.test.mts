/**
 * Tester for src/neuralLab/featureSets8x8.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/featureSets8x8.test.mts
 *
 * (a) Selvspill (2000 stillinger, egen LCG, chess.js): de første 842 verdiene er bit-identiske med
 *     encodeState8x8ToTensor med samme repetisjonsmappe. Alle verdier er endelige. Tillagte verdier
 *     ligger i [0, 1]. Hver faktagruppe står på riktig plass med riktig skalering, mot egne fakta
 *     beregnet i testen. Dominansplanene er en-hot. Facts-parameteren gir samme resultat som
 *     beregning inni funksjonen.
 * (b) Dimensjon 2122, og at out[2122] er urørt.
 * (c) Nettet: parameterantall 2122*128 + 128 + 128*128 + 128 + 128 + 1, featureSet === 'D', og
 *     encodeStateForNet8x8 velger riktig inntak (også for et nett uten featureSet, som gir 842 verdier).
 * (d) Treningssteg (1 og 20 steg) på tilfeldige mål, uten NaN og uten eksplosjon.
 * (e) Hastighet (rapport, feiler ikke).
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { Chess } from 'chess.js';
import { computeFacts8x8, createFacts8x8, Facts8x8 } from '../chessFacts8x8';
import { encodeState8x8ToTensor, positionKey8x8 } from '../eightByEightBrain';
import {
  createNetForFeatureSet8x8,
  createOptimizerForFeatureSet8x8,
  encodeStateForNet8x8,
  encodeWithFeatures8x8,
  FEATURE_SET_8X8_DIMS,
} from '../featureSets8x8';
import { SizedMlpValueNetwork } from '../mlpNetwork';
import { SeededRandom } from '../prng';

const DIM = FEATURE_SET_8X8_DIMS.D;
const BASE = 842;
const SQ = 64;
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

/** FEN for tilfeldige lovlige selvspillstillinger. Hver stilling kan rekonstrueres fra FEN. */
function selfPlayFens(seed: number, count: number): string[] {
  const rng = makeLcg(seed);
  const out: string[] = [];
  while (out.length < count) {
    const chess = new Chess();
    for (let ply = 0; ply < 300 && out.length < count; ply++) {
      out.push(chess.fen());
      if (chess.isGameOver()) break;
      const legal = chess.moves();
      if (legal.length === 0) break;
      chess.move(legal[Math.floor(rng() * legal.length)]);
    }
  }
  return out;
}

/** Repetisjonsmappe for posisjon nr. i: tom for halvparten, og en tidligere stilling for den andre. */
function repetitionFor(chess: Chess, i: number): Map<string, number> {
  const map = new Map<string, number>();
  if (i % 2 === 1) map.set(positionKey8x8(chess), 1);
  return map;
}

// ---------- (a) ----------

function testSelfPlayInvariants(count: number, seed: number): number {
  const start = failures.length;
  const fens = selfPlayFens(seed, count);
  const ref = new Float32Array(BASE);
  const buf = new Float32Array(DIM + 1);
  const bufFacts = new Float32Array(DIM + 1);
  const factsScratch = createFacts8x8();

  for (let idx = 0; idx < fens.length; idx++) {
    const chess = new Chess(fens[idx]);
    const tag = `stilling ${idx} [${fens[idx]}]`;
    const rep = repetitionFor(chess, idx);

    // Referanse: dagens 842 inntak med samme repetisjonsmappe
    encodeState8x8ToTensor(chess, rep, ref, 0);

    // Sentinel i siste plass: skal være urørt
    buf.fill(-7);
    encodeWithFeatures8x8(chess, 'D', buf, rep);
    for (let i = 0; i < BASE; i++) {
      if (!Object.is(buf[i], ref[i])) {
        fail(`${tag}: indeks ${i} ${buf[i]} != encodeState8x8ToTensor ${ref[i]}`);
        break;
      }
    }
    if (buf[DIM] !== -7) fail(`${tag}: out[${DIM}] ble endret`);

    for (let i = 0; i < DIM; i++) {
      if (!Number.isFinite(buf[i])) {
        fail(`${tag}: indeks ${i} ikke endelig`);
        break;
      }
    }
    for (let i = BASE; i < DIM; i++) {
      if (buf[i] < 0 || buf[i] > 1) {
        fail(`${tag}: tillagt indeks ${i} utenfor [0,1]: ${buf[i]}`);
        break;
      }
    }

    // Layout og skalering mot egne fakta. Fakta beregnes her på nytt, med egen buffer.
    const f: Facts8x8 = computeFacts8x8(chess, factsScratch);
    let o = BASE;
    for (let s = 0; s < 2; s++) {
      for (let sq = 0; sq < SQ; sq++) {
        const want = Math.fround(Math.min(f.attackCount[s][sq], 4) / 4);
        if (!Object.is(buf[o], want)) fail(`${tag}: A-plass ${o} forventet ${want}, fikk ${buf[o]}`);
        o++;
      }
    }
    const groups: [string, Int8Array[]][] = [
      ['potential', f.potential],
      ['attacked', f.attacked],
      ['latent', f.latent],
      ['mobility', f.mobility],
    ];
    for (const [label, arrs] of groups) {
      for (let s = 0; s < 2; s++) {
        for (let sq = 0; sq < SQ; sq++) {
          const want = Math.fround(Math.min(arrs[s][sq], 27) / 27);
          if (!Object.is(buf[o], want)) fail(`${tag}: B-plass ${o} (${label} ${s}) forventet ${want}, fikk ${buf[o]}`);
          o++;
        }
      }
    }
    for (const arrs of [f.kingNeighbour, f.pawnPath]) {
      for (let s = 0; s < 2; s++) {
        for (let sq = 0; sq < SQ; sq++) {
          if (buf[o] !== arrs[s][sq]) fail(`${tag}: C-plass ${o} forventet ${arrs[s][sq]}, fikk ${buf[o]}`);
          o++;
        }
      }
    }
    for (let c = 0; c < 6; c++) {
      for (let sq = 0; sq < SQ; sq++) {
        const want = f.dominanceClass[sq] === c ? 1 : 0;
        if (buf[o] !== want) fail(`${tag}: D-plass ${o} (klasse ${c}) forventet ${want}, fikk ${buf[o]}`);
        o++;
      }
    }
    if (o !== DIM) fail(`${tag}: layout endte på ${o}, forventet ${DIM}`);

    // facts-parameteren gir samme vektor som beregning inni funksjonen
    bufFacts.fill(-7);
    encodeWithFeatures8x8(chess, 'D', bufFacts, rep, f);
    for (let i = 0; i < DIM; i++) {
      if (!Object.is(bufFacts[i], buf[i])) {
        fail(`${tag}: facts-parameter gir annen verdi på indeks ${i}`);
        break;
      }
    }
    if (bufFacts[DIM] !== -7) fail(`${tag}: out[${DIM}] ble endret (facts-variant)`);
  }
  return failures.length - start;
}

// ---------- (b) ----------

function testDimensions(): number {
  const start = failures.length;
  if (DIM !== 2122) fail(`dimensjon ${DIM}, forventet 2122`);
  if (BASE + 128 + 512 + 256 + 384 !== DIM) fail('gruppene summerer ikke til 2122');
  const chess = new Chess();
  const out = new Float32Array(DIM + 3);
  out.fill(0.5);
  encodeWithFeatures8x8(chess, 'D', out);
  for (let i = DIM; i < DIM + 3; i++) {
    if (out[i] !== 0.5) fail(`out[${i}] ble endret (forventet 0.5, fikk ${out[i]})`);
  }
  return failures.length - start;
}

// ---------- (c) ----------

function testNetwork(count: number, seed: number): number {
  const start = failures.length;
  const net = createNetForFeatureSet8x8('D', new SeededRandom(7));
  const expectedParams = 2122 * 128 + 128 + 128 * 128 + 128 + 128 + 1;
  if (net.inputDim !== 2122) fail(`nett inputDim ${net.inputDim}, forventet 2122`);
  if (net.totalParams !== expectedParams) fail(`parameterantall ${net.totalParams}, forventet ${expectedParams}`);
  if (net.params.length !== expectedParams) fail(`params.length ${net.params.length}, forventet ${expectedParams}`);
  if (expectedParams !== 288385) fail('forventet parameterantall er feil i testen');
  if (net.featureSet !== 'D') fail(`featureSet ${String(net.featureSet)}, forventet 'D'`);

  const legacy = new SizedMlpValueNetwork(BASE, new SeededRandom(8));
  if (legacy.featureSet !== undefined) fail('nett uten sett skal ikke ha featureSet');

  const fens = selfPlayFens(seed, count);
  const outNet = new Float32Array(DIM + 1);
  const outLegacy = new Float32Array(BASE + 1);
  const outRef = new Float32Array(DIM + 1);
  const refLegacy = new Float32Array(BASE + 1);
  for (let idx = 0; idx < fens.length; idx++) {
    const chess = new Chess(fens[idx]);
    const rep = repetitionFor(chess, idx);
    outNet.fill(-3);
    outLegacy.fill(-3);
    outRef.fill(-3);
    refLegacy.fill(-3);

    encodeStateForNet8x8(chess, net, outNet, rep);
    encodeWithFeatures8x8(chess, 'D', outRef, rep);
    for (let i = 0; i < DIM; i++) {
      if (!Object.is(outNet[i], outRef[i])) {
        fail(`nett stilling ${idx}: indeks ${i} avviker fra encodeWithFeatures8x8`);
        break;
      }
    }
    if (outNet[DIM] !== -3) fail(`nett stilling ${idx}: out[${DIM}] ble endret`);

    encodeStateForNet8x8(chess, legacy, outLegacy, rep);
    encodeState8x8ToTensor(chess, rep, refLegacy, 0);
    for (let i = 0; i < BASE; i++) {
      if (!Object.is(outLegacy[i], refLegacy[i])) {
        fail(`eldre nett stilling ${idx}: indeks ${i} avviker fra encodeState8x8ToTensor`);
        break;
      }
    }
    if (outLegacy[BASE] !== -3) fail(`eldre nett stilling ${idx}: out[${BASE}] ble endret`);
  }
  return failures.length - start;
}

// ---------- (d) ----------

function testTrainingStep(steps: number, batchSize: number, lr: number): { first: number; last: number } {
  const net = createNetForFeatureSet8x8('D', new SeededRandom(99));
  const opt = createOptimizerForFeatureSet8x8('D', lr);
  const fens = selfPlayFens(31337, steps * batchSize);
  const targetRng = makeLcg(4242);
  const losses: number[] = [];

  for (let s = 0; s < steps; s++) {
    const batchS: Float32Array[] = [];
    const targets = new Float32Array(batchSize);
    for (let b = 0; b < batchSize; b++) {
      const idx = s * batchSize + b;
      const x = new Float32Array(DIM);
      encodeWithFeatures8x8(new Chess(fens[idx]), 'D', x);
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
    if (!Number.isFinite(net.params[i])) nanWeights++;
  }
  if (nanWeights > 0) fail(`sett D: ${nanWeights} vekter er NaN eller uendelige etter trening`);

  const first = losses[0];
  const last = losses[losses.length - 1];
  if (!(last < 10 * first)) fail(`sett D: tapet eksploderte, første ${first}, siste ${last}`);
  return { first, last };
}

// ---------- (e) ----------

function testSpeed(count: number): void {
  const fens = selfPlayFens(555, count);
  const chesses = fens.map((f) => new Chess(f));
  const base = new Float32Array(BASE);
  const full = new Float32Array(DIM);

  let t0 = performance.now();
  for (const c of chesses) encodeState8x8ToTensor(c, new Map(), base, 0);
  const tBase = performance.now() - t0;

  t0 = performance.now();
  for (const c of chesses) encodeWithFeatures8x8(c, 'D', full, new Map());
  const tFull = performance.now() - t0;

  const f = createFacts8x8();
  t0 = performance.now();
  for (const c of chesses) computeFacts8x8(c, f);
  const tFacts = performance.now() - t0;

  const per = (ms: number): string => ((ms * 1000) / count).toFixed(1);
  console.log(
    `(e) Hastighet over ${count} stillinger: 842-inntak ${per(tBase)} µs, sett D ${per(tFull)} µs, ` +
      `der fakta alene ${per(tFacts)} µs per stilling`
  );
}

function main(): void {
  const aStart = failures.length;
  const selfPlay = testSelfPlayInvariants(2000, 20261120);
  console.log(`(a) Selvspill: 2000 stillinger, ${failures.length - aStart} avvik (${selfPlay} i sum)`);

  const bStart = failures.length;
  testDimensions();
  console.log(`(b) Dimensjon 2122 og urørt out[2122]: ${failures.length - bStart} avvik`);

  const cStart = failures.length;
  testNetwork(200, 20261121);
  console.log(`(c) Nett og encodeStateForNet8x8: 200 stillinger, ${failures.length - cStart} avvik`);

  const dStart = failures.length;
  const one = testTrainingStep(1, 32, 0.0003);
  const twenty = testTrainingStep(20, 32, 0.0003);
  console.log(
    `(d) Sett D: tap steg 1 = ${one.first.toFixed(5)}; 20 steg: første ${twenty.first.toFixed(5)}, siste ${twenty.last.toFixed(5)}`
  );
  console.log(`(d) Treningssteg: ${failures.length - dStart} avvik`);

  testSpeed(2000);

  if (failures.length > 0) {
    console.log(`FEIL: ${failures.length} avvik totalt. Første:`);
    for (const line of failures.slice(0, 30)) console.log(`  ${line}`);
    process.exit(1);
  }
  console.log('OK');
  process.exit(0);
}

main();
