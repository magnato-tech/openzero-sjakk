/**
 * Tester for src/neuralLab/expandV6To8.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/expandV6To8.test.mts
 *
 * (a) Lengder: inn 170 113, ut 288 385 (brief sa 288 257, feilregning, se expandV6To8.ts), og feil lengde kaster.
 * (b) De vanlige inntakene (kolonne 0..841) er lik buildEightFromSixStartWeights for en ekte 6M-hjerne
 *     (lab_6M24.f32) lagt inn i en 1198-kolonners 6MV2-vektliste med tilfeldige faktakolonner. Ref er null
 *     og lab_6M0.f32, med samme ref i begge kall.
 * (c) Faktaplan: for ett A-, ett B- og ett D-plan, 20 tilfeldige 8×8-felt og 5 skjulte enheter, er verdien lik
 *     kildeverdien på kartlagt 6×6-felt, ganget med pieceScale (og med 1,35 for B).
 * (d) b1, W2, b2, W3 og b3 er identiske med kilden.
 * (e) Resultatet kan lastes i new SizedMlpValueNetwork(2122) med restoreWeights, og gir en endelig verdi
 *     i [-1, 1] (tanh) for en tilfeldig 2122-vektor med verdier i [0, 1].
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { readFileSync } from 'node:fs';
import { expandWeights6MV2To8MV2, PARAMS_6MV2_D, PARAMS_8MV2_D } from '../expandV6To8';
import { buildEightFromSixStartWeights, EIGHT_FROM_SIX_OPTIONS } from '../eightFromSix';
import { SizedMlpValueNetwork, SerializedMlpWeights, HIDDEN_DIM_1 } from '../mlpNetwork';

const H = HIDDEN_DIM_1;
const IN6 = 1198;
const COMMON6 = 478;
const IN8 = 2122;
const COMMON8 = 842;
const TAIL_LEN = 16769;
const M6_PATH = 'C:/OpenZero-trening/data/lab_6M24.f32';
const M6_REF_PATH = 'C:/OpenZero-trening/data/lab_6M0.f32';

// Egne tabeller i testen, uavhengig av implementasjonen. Tilsvarer 6×6 -> 8×8 med speilet linje.
const ROW_MAP = [0, 1, 2, 2, 3, 3, 4, 5];
const FILE_MAP = [0, 1, 2, 3, 4, 5, 1, 0];

let failures = 0;
const fail = (msg: string): void => {
  failures++;
  console.log(`  feil: ${msg}`);
};

// Enkel LCG, deterministisk.
let seed = 20261120;
const rnd = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const rndInt = (n: number): number => Math.floor(rnd() * n);

function readF32(path: string): number[] {
  const buf = readFileSync(path);
  const f = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  return Array.from(f);
}

/** Bygger en 6MV2-vektliste: 478 kolonner fra 6M-hjernen, tilfeldige faktakolonner, tail fra 6M. */
function buildSrc6MV2(m6: number[]): SerializedMlpWeights {
  const p: number[] = new Array(IN6 * H + TAIL_LEN).fill(0);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < COMMON6; i++) p[j * IN6 + i] = m6[j * COMMON6 + i];
    for (let i = COMMON6; i < IN6; i++) p[j * IN6 + i] = rnd() * 2 - 1;
  }
  const tail6 = m6.slice(COMMON6 * H);
  for (let k = 0; k < tail6.length; k++) p[IN6 * H + k] = tail6[k];
  return { params: p };
}

function testA(): void {
  console.log('(a) Lengder');
  const before = failures;
  if (PARAMS_6MV2_D !== 170113) fail(`PARAMS_6MV2_D er ${PARAMS_6MV2_D}`);
  if (PARAMS_8MV2_D !== 288385) fail(`PARAMS_8MV2_D er ${PARAMS_8MV2_D}, forventet 288385`);
  const src: SerializedMlpWeights = { params: Array.from({ length: PARAMS_6MV2_D }, () => rnd() - 0.5) };
  const out = expandWeights6MV2To8MV2(src);
  if (out.params.length !== PARAMS_8MV2_D) fail(`ut-lengde ${out.params.length}`);
  for (const bad of [PARAMS_6MV2_D - 1, PARAMS_6MV2_D + 1, 77953]) {
    let threw = false;
    try {
      expandWeights6MV2To8MV2({ params: new Array(bad).fill(0) });
    } catch {
      threw = true;
    }
    if (!threw) fail(`kildelengde ${bad} kastet ikke feil`);
  }
  let threwRef = false;
  try {
    expandWeights6MV2To8MV2(src, { params: new Array(77953).fill(0) });
  } catch {
    threwRef = true;
  }
  if (!threwRef) fail('feil referanselengde kastet ikke feil');
  console.log(failures === before ? '  OK' : '  feil');
}

function testB(m6: number[], m6ref: number[]): void {
  console.log('(b) Vanlige inntak lik buildEightFromSixStartWeights (null og lab_6M0 som ref)');
  const before = failures;
  const src = buildSrc6MV2(m6);
  const refV2 = buildSrc6MV2(m6ref);
  const srcSix: SerializedMlpWeights = { params: m6 };
  const refSix: SerializedMlpWeights = { params: m6ref };

  const cases: { name: string; ref: SerializedMlpWeights | null; refSixArg: SerializedMlpWeights | null }[] = [
    { name: 'ref null', ref: null, refSixArg: null },
    { name: 'ref lab_6M0', ref: refV2, refSixArg: refSix },
  ];
  for (const c of cases) {
    const out = expandWeights6MV2To8MV2(src, c.ref).params;
    const want = buildEightFromSixStartWeights(srcSix, c.refSixArg).weights.params;
    let maxDiff = 0;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < COMMON8; i++) {
        const d = Math.abs(out[j * IN8 + i] - want[j * COMMON8 + i]);
        if (d > maxDiff) maxDiff = d;
        if (d > 1e-12) {
          fail(`${c.name}: enhet ${j} inntak ${i}: ${out[j * IN8 + i]} vs ${want[j * COMMON8 + i]}`);
          break;
        }
      }
    }
    console.log(`  ${c.name}: maks avvik ${maxDiff}`);
  }
  console.log(failures === before ? '  OK' : '  feil');
}

function testC(): void {
  console.log('(c) Faktaplan (A, B, D) på kartlagt felt');
  const before = failures;
  const src: SerializedMlpWeights = { params: Array.from({ length: PARAMS_6MV2_D }, () => rnd() * 2 - 1) };
  const out = expandWeights6MV2To8MV2(src).params;
  const pieceScale = EIGHT_FROM_SIX_OPTIONS.pieceScale ?? 1;
  if (EIGHT_FROM_SIX_OPTIONS.fileMap !== 'mirror') fail('testen forutsetter speilet linjekart');
  const plans = [
    { name: 'A', p: rndInt(2) },
    { name: 'B', p: 2 + rndInt(8) },
    { name: 'D', p: 14 + rndInt(6) },
  ];
  for (const { name, p } of plans) {
    const scale = pieceScale * (p >= 2 && p <= 9 ? 27 / 20 : 1);
    for (let t = 0; t < 20; t++) {
      const j = rndInt(H);
      const r8 = rndInt(8);
      const c8 = rndInt(8);
      const got = out[j * IN8 + COMMON8 + p * 64 + r8 * 8 + c8];
      const want = scale * src.params[j * IN6 + COMMON6 + p * 36 + ROW_MAP[r8] * 6 + FILE_MAP[c8]];
      if (Math.abs(got - want) > 1e-12) fail(`plan ${name} (${p}) enhet ${j} rute (${r8},${c8}): ${got} vs ${want}`);
    }
  }
  console.log(failures === before ? '  OK' : '  feil');
}

function testD(m6: number[]): void {
  console.log('(d) b1, W2, b2, W3, b3 identiske');
  const before = failures;
  const src = buildSrc6MV2(m6);
  const out = expandWeights6MV2To8MV2(src).params;
  const s8 = IN8 * H;
  const s6 = IN6 * H;
  if (PARAMS_8MV2_D - s8 !== TAIL_LEN || PARAMS_6MV2_D - s6 !== TAIL_LEN) fail('halelengder ulik');
  for (let k = 0; k < TAIL_LEN; k++) {
    if (out[s8 + k] !== src.params[s6 + k]) {
      fail(`indeks ${s8 + k} avviker`);
      break;
    }
  }
  console.log(failures === before ? '  OK' : '  feil');
}

function testE(m6: number[]): void {
  console.log('(e) Lasting i SizedMlpValueNetwork(2122) og forward');
  const before = failures;
  const src = buildSrc6MV2(m6);
  const out = expandWeights6MV2To8MV2(src);
  const net = new SizedMlpValueNetwork(IN8);
  net.restoreWeights(out);
  const back = net.serialize().params;
  let same = back.length === out.params.length;
  for (let i = 0; same && i < back.length; i++) {
    if (Math.abs(back[i] - out.params[i]) > 1e-6) same = false;
  }
  if (!same) fail('restoreWeights tok ikke vektene (ulik lengde eller verdier)');
  const x = new Float32Array(IN8);
  for (let i = 0; i < IN8; i++) x[i] = rnd();
  const v = net.forward(x, 0, false);
  if (!Number.isFinite(v)) fail(`ikke endelig verdi: ${v}`);
  if (v < -1 || v > 1) fail(`verdi utenfor [-1, 1]: ${v}`);
  console.log(`  verdi: ${v}`);
  console.log(failures === before ? '  OK' : '  feil');
}

function main(): void {
  testA();
  const m6 = readF32(M6_PATH);
  const m6ref = readF32(M6_REF_PATH);
  if (m6.length !== 77953) fail(`lab_6M24.f32 har ${m6.length} verdier, forventet 77953`);
  if (m6ref.length !== 77953) fail(`lab_6M0.f32 har ${m6ref.length} verdier, forventet 77953`);
  testB(m6, m6ref);
  testC();
  testD(m6);
  testE(m6);
  if (failures === 0) {
    console.log('OK');
  } else {
    console.log(`feil: ${failures} avvik`);
    process.exitCode = 1;
  }
}

main();
