/**
 * Tester for src/neuralLab/expandV2To6x6.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/expandV2To6x6.test.mts
 *
 * (a) Lengder: inn 123 649, ut 170 113, og feil lengde kaster.
 * (b) De vanlige inntakene (kolonne 0..477) er lik expandWeights5x5To6x6 for en ekte 5M-hjerne
 *     (lab_M128.f32) lagt inn i en 835-kolonners 5MV2-vektliste med tilfeldige faktakolonner.
 * (c) Faktaplan: for ett A-, ett B- og ett D-plan, 20 tilfeldige 6×6-felt og 5 skjulte enheter,
 *     er verdien lik kildeverdien på kartlagt felt (ganget med 1,25 for B).
 * (d) b1, W2, b2, W3 og b3 er identiske med kilden.
 * (e) Resultatet kan lastes i new SizedMlpValueNetwork(1198) med restoreWeights, og gir en endelig
 *     verdi i [-1, 1] (tanh) for en tilfeldig 1198-vektor med verdier i [0, 1].
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { readFileSync } from 'node:fs';
import { expandWeights5MV2To6MV2, PARAMS_5MV2_D, PARAMS_6MV2_D } from '../expandV2To6x6';
import { expandWeights5x5To6x6 } from '../sixBySixBrain';
import { SizedMlpValueNetwork, SerializedMlpWeights, HIDDEN_DIM_1 } from '../mlpNetwork';

const H = HIDDEN_DIM_1;
const IN5 = 835;
const IN6 = 1198;
const COMMON5 = 335;
const COMMON6 = 478;
const M5_PATH = 'C:/OpenZero-trening/kalibrering5/data/lab_M128.f32';

const ROW_MAP = [0, 1, 2, 2, 3, 4];
const COL_MAP = [0, 1, 2, 3, 4, 4];

let failures = 0;
const fail = (msg: string): void => {
  failures++;
  console.log(`  feil: ${msg}`);
};

// Enkel LCG, deterministisk.
let seed = 20261119;
const rnd = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const rndInt = (n: number): number => Math.floor(rnd() * n);

function readM5(): number[] {
  const buf = readFileSync(M5_PATH);
  const f = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  return Array.from(f);
}

function testA(): void {
  console.log('(a) Lengder');
  const before = failures;
  const src: SerializedMlpWeights = { params: Array.from({ length: PARAMS_5MV2_D }, () => rnd() - 0.5) };
  const out = expandWeights5MV2To6MV2(src);
  if (PARAMS_5MV2_D !== 123649) fail(`PARAMS_5MV2_D er ${PARAMS_5MV2_D}`);
  if (PARAMS_6MV2_D !== 170113) fail(`PARAMS_6MV2_D er ${PARAMS_6MV2_D}`);
  if (out.params.length !== PARAMS_6MV2_D) fail(`ut-lengde ${out.params.length}`);
  for (const bad of [PARAMS_5MV2_D - 1, PARAMS_5MV2_D + 1, 59649]) {
    let threw = false;
    try {
      expandWeights5MV2To6MV2({ params: new Array(bad).fill(0) });
    } catch {
      threw = true;
    }
    if (!threw) fail(`lengde ${bad} kastet ikke feil`);
  }
  console.log(failures === before ? '  OK' : '  feil');
}

function buildSrc5MV2(m5: number[]): SerializedMlpWeights {
  const p: number[] = new Array(PARAMS_5MV2_D).fill(0);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < COMMON5; i++) p[j * IN5 + i] = m5[j * COMMON5 + i];
    for (let i = COMMON5; i < IN5; i++) p[j * IN5 + i] = rnd() * 2 - 1;
  }
  const tail5Start = COMMON5 * H;
  const tail5 = m5.slice(tail5Start);
  for (let k = 0; k < tail5.length; k++) p[IN5 * H + k] = tail5[k];
  return { params: p };
}

function testB(m5: number[]): void {
  console.log('(b) Vanlige inntak lik expandWeights5x5To6x6');
  const before = failures;
  const src = buildSrc5MV2(m5);
  const out = expandWeights5MV2To6MV2(src).params;
  const ref = expandWeights5x5To6x6({ params: m5 }).params;
  let maxDiff = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < COMMON6; i++) {
      const d = Math.abs(out[j * IN6 + i] - ref[j * COMMON6 + i]);
      if (d > maxDiff) maxDiff = d;
      if (d > 1e-12) {
        fail(`enhet ${j} inntak ${i}: ${out[j * IN6 + i]} vs ${ref[j * COMMON6 + i]}`);
        break;
      }
    }
  }
  console.log(`  maks avvik: ${maxDiff}`);
  console.log(failures === before ? '  OK' : '  feil');
}

function testC(): void {
  console.log('(c) Faktaplan (A, B, D) på kartlagt felt');
  const before = failures;
  const src: SerializedMlpWeights = { params: Array.from({ length: PARAMS_5MV2_D }, () => rnd() * 2 - 1) };
  const out = expandWeights5MV2To6MV2(src).params;
  const plans = [
    { name: 'A', p: 1 },
    { name: 'B', p: 2 + rndInt(8) },
    { name: 'D', p: 14 + rndInt(6) },
  ];
  for (const { name, p } of plans) {
    const scale = p >= 2 && p <= 9 ? 20 / 16 : 1;
    for (let t = 0; t < 20; t++) {
      const j = rndInt(H);
      const r6 = rndInt(6);
      const c6 = rndInt(6);
      const got = out[j * IN6 + COMMON6 + p * 36 + r6 * 6 + c6];
      const want = scale * src.params[j * IN5 + COMMON5 + p * 25 + ROW_MAP[r6] * 5 + COL_MAP[c6]];
      if (Math.abs(got - want) > 1e-12) fail(`plan ${name} (${p}) enhet ${j} rute (${r6},${c6}): ${got} vs ${want}`);
    }
  }
  console.log(failures === before ? '  OK' : '  feil');
}

function testD(m5: number[]): void {
  console.log('(d) b1, W2, b2, W3, b3 identiske');
  const before = failures;
  const src = buildSrc5MV2(m5);
  const out = expandWeights5MV2To6MV2(src).params;
  const s6 = IN6 * H;
  const s5 = IN5 * H;
  const tailLen = PARAMS_5MV2_D - s5;
  if (PARAMS_6MV2_D - s6 !== tailLen) fail('halelengder ulik');
  for (let k = 0; k < tailLen; k++) {
    if (out[s6 + k] !== src.params[s5 + k]) {
      fail(`indeks ${s6 + k} avviker`);
      break;
    }
  }
  console.log(failures === before ? '  OK' : '  feil');
}

function testE(m5: number[]): void {
  console.log('(e) Lasting i SizedMlpValueNetwork(1198) og forward');
  const before = failures;
  const src = buildSrc5MV2(m5);
  const out = expandWeights5MV2To6MV2(src);
  const net = new SizedMlpValueNetwork(IN6);
  net.restoreWeights(out);
  const back = net.serialize().params;
  let same = back.length === out.params.length;
  for (let i = 0; same && i < back.length; i++) {
    if (Math.abs(back[i] - out.params[i]) > 1e-6) same = false;
  }
  if (!same) fail('restoreWeights tok ikke vektene (ulik lengde eller verdier)');
  const x = new Float32Array(IN6);
  for (let i = 0; i < IN6; i++) x[i] = rnd();
  const v = net.forward(x, 0, false);
  if (!Number.isFinite(v)) fail(`ikke endelig verdi: ${v}`);
  if (v < -1 || v > 1) fail(`verdi utenfor [-1, 1]: ${v}`);
  console.log(`  verdi: ${v}`);
  console.log(failures === before ? '  OK' : '  feil');
}

function main(): void {
  testA();
  const m5 = readM5();
  if (m5.length !== 59649) fail(`lab_M128.f32 har ${m5.length} verdier, forventet 59649`);
  testB(m5);
  testC();
  testD(m5);
  testE(m5);
  if (failures === 0) {
    console.log('OK');
  } else {
    console.log(`feil: ${failures} avvik`);
    process.exitCode = 1;
  }
}

main();
