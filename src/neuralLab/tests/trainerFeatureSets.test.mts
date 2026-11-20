/**
 * Tester for inntakssett i 5×5-treneren (OpenZero v0.3).
 * Kjøres med: npx tsx src/neuralLab/tests/trainerFeatureSets.test.mts
 *
 * (a) K er bit-identisk med gammel trener (HEAD, kopiert til src/neuralLab/_old/): samme frø (7),
 *     400 partier i vinnerandel-modus, og en variant med lavere blokkstørrelse slik at frysing skjer.
 * (b) For A–D: 150 partier uten feil, riktig inntaksstørrelse, ingen NaN, sjekkpunkt kan serialiseres
 *     og gjenopprettes med samme vekter, og K-laben avviser sjekkpunktet.
 * (c) 20 partier A-nett mot K-nett (og 4 på dybde 1) med matchRunner.playOneGame.
 * (d) Hastighet (rapport): treningspartier per sekund for K, A, B, C, D i 30 sekunder hver.
 * (e) Pakkede og levende stillinger (2 000 selvspillstillinger): for ikke-terminale stillinger er alle felt
 *     identisk, bortsett fra 330–334 som er 8-bit-kvantisert i pakkingen (avvik innen 0,5/255). Terminale
 *     stillinger avviker i mobilitetsfakta, fordi pakket format ikke har terminalflagget (uten betydning for trening).
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { performance } from 'node:perf_hooks';
import {
  applyMove5x5,
  createInitial5x5State,
  generateLegalMoves,
  packState64,
} from '../fiveByFiveEngine';
import {
  encodeFromPackedForSet,
  encodeWithFeatures,
  FEATURE_SET_DIMS,
  FEATURE_SET_IDS,
  FeatureSetId,
} from '../featureSets5x5';
import { FiveByFiveTrainingLab as NewLab, DEFAULT_HYPERPARAMETERS } from '../trainerCore';
import { MlpValueNetwork } from '../mlpNetwork';
import { SeededRandom } from '../prng';
import { playOneGame } from '../matchRunner';

// Gammel trener (HEAD) for (a). Lastes dynamisk og hoppes over hvis src/neuralLab/_old mangler.
// Lag kopien med: git show HEAD:src/neuralLab/<fil>.ts > src/neuralLab/_old/<fil>.ts og rett relative imports.
let OldLab: any = null;
try {
  OldLab = (await import(new URL('../_old/trainerCore.ts', import.meta.url).href)).FiveByFiveTrainingLab;
} catch {
  OldLab = null;
}

const failures: string[] = [];
function fail(msg: string): void {
  failures.push(msg);
  console.log(`  FEIL: ${msg}`);
}

function countDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let n = 0;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) n++;
  return n;
}

function hasNonFinite(a: ArrayLike<number>): boolean {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return true;
  return false;
}

function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Tilfeldige lovlige selvspillstillinger med fast frø. */
function selfPlayStates(seed: number, count: number): any[] {
  const rng = makeLcg(seed);
  const out: any[] = [];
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

function snapshot(lab: any): any {
  const c = lab.candidate;
  return {
    totalGames: lab.totalTrainingGames,
    trainingMoves: c.trainingMoves,
    optimizerSteps: c.optimizerSteps,
    gamesPlayed: c.gamesPlayed,
    decidedGamesPlayed: c.decidedGamesPlayed,
    replaySize: c.replayBuffer.size,
    onlineChecksum: c.onlineNet.getWeightsChecksum(),
    onlineParams: Float32Array.from(c.onlineNet.params),
    targetParams: Float32Array.from(c.targetNet.params),
    refs: lab.references.map((r: any) => ({
      refId: r.refId,
      gen: r.generationNumber,
      checksum: r.weightsChecksum,
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
    })),
    blockRows: lab.blockLog.map((b: any) => ({
      id: b.id,
      wins: b.wins,
      losses: b.losses,
      draws: b.draws,
      promoted: b.promotedAfterBlock,
      newRef: b.newReferenceId,
    })),
  };
}

// ---------- (a) ----------

function partA(label: string, overrides: Record<string, unknown>, games: number): void {
  console.log(`(a) ${label}: ${games} partier, frø 7`);
  if (!OldLab) {
    console.log('  hoppet over: src/neuralLab/_old finnes ikke (se kommentar øverst)');
    return;
  }
  const hyper = { ...DEFAULT_HYPERPARAMETERS, ...overrides } as any;

  const oldLab: any = new OldLab(7, hyper);
  for (let g = 0; g < games; g++) oldLab.runSingleTrainingGame(false);
  const oldSnap = snapshot(oldLab);

  const newLab: any = new NewLab(7, hyper);
  for (let g = 0; g < games; g++) newLab.runSingleTrainingGame(false);
  const newSnap = snapshot(newLab);

  const scalarKeys = [
    'totalGames',
    'trainingMoves',
    'optimizerSteps',
    'gamesPlayed',
    'decidedGamesPlayed',
    'replaySize',
    'onlineChecksum',
  ];
  for (const k of scalarKeys) {
    if (oldSnap[k] !== newSnap[k]) fail(`(a) ${label}: ${k} gammel ${oldSnap[k]} != ny ${newSnap[k]}`);
  }
  const dOnline = countDiff(oldSnap.onlineParams, newSnap.onlineParams);
  const dTarget = countDiff(oldSnap.targetParams, newSnap.targetParams);
  if (dOnline !== 0) fail(`(a) ${label}: ${dOnline} kandidatvekter avviker`);
  if (dTarget !== 0) fail(`(a) ${label}: ${dTarget} målnettvekter avviker`);
  if (JSON.stringify(oldSnap.refs) !== JSON.stringify(newSnap.refs)) fail(`(a) ${label}: frosne generasjoner avviker`);
  if (JSON.stringify(oldSnap.blockRows) !== JSON.stringify(newSnap.blockRows)) fail(`(a) ${label}: måleblokker avviker`);

  console.log(
    `  totalt partier: gammel ${oldSnap.totalGames}, ny ${newSnap.totalGames}; ` +
      `optimizer-steg ${oldSnap.optimizerSteps}/${newSnap.optimizerSteps}; ` +
      `frosne generasjoner (uten M0): gammel ${oldSnap.refs.length - 1}, ny ${newSnap.refs.length - 1}; ` +
      `måleblokker ${oldSnap.blockRows.length}/${newSnap.blockRows.length}; ` +
      `sjekksum gammel ${oldSnap.onlineChecksum} ny ${newSnap.onlineChecksum}; ` +
      `vektavvik ${dOnline}/${dTarget}`
  );
}

// ---------- (b) ----------

function partB(): { trained: Map<FeatureSetId, any> } {
  const trained = new Map<FeatureSetId, any>();
  for (const set of ['A', 'B', 'C', 'D'] as FeatureSetId[]) {
    console.log(`(b) sett ${set}: 150 partier`);
    const dim = FEATURE_SET_DIMS[set];
    const lab: any = new NewLab(7, undefined, undefined, set);
    try {
      for (let g = 0; g < 150; g++) lab.runSingleTrainingGame(false);
    } catch (e) {
      fail(`(b) ${set}: kastet feil under trening: ${(e as Error).message}`);
      continue;
    }
    const c = lab.candidate;
    if (c.onlineNet.inputDim !== dim) fail(`(b) ${set}: onlineNet.inputDim ${c.onlineNet.inputDim} != ${dim}`);
    if (c.targetNet.inputDim !== dim) fail(`(b) ${set}: targetNet.inputDim ${c.targetNet.inputDim} != ${dim}`);
    if (c.optimizer.inputDim !== dim) fail(`(b) ${set}: optimizer.inputDim ${c.optimizer.inputDim} != ${dim}`);
    if (c.onlineNet.featureSet !== set || c.targetNet.featureSet !== set) {
      fail(`(b) ${set}: featureSet ikke satt på målnettet`);
    }
    if (hasNonFinite(c.onlineNet.params) || hasNonFinite(c.targetNet.params)) fail(`(b) ${set}: NaN/uendelig i vekter`);
    if (hasNonFinite((c.optimizer as any).m) || hasNonFinite((c.optimizer as any).v)) {
      fail(`(b) ${set}: NaN/uendelig i Adam-tilstand`);
    }
    console.log(
      `  inntak ${c.onlineNet.inputDim}, optimizer-steg ${c.optimizerSteps}, replay ${c.replayBuffer.size}, ` +
        `vektnorm ${c.onlineNet.getWeightNormL2().toFixed(4)}`
    );
    if (c.optimizerSteps === 0) fail(`(b) ${set}: ingen optimizer-steg ble tatt (replay for liten?)`);

    // Sjekkpunkt: JSON-rundtur, gjenoppretting i ny lab med samme sett
    const ckpt = JSON.parse(JSON.stringify(lab.serializeCheckpoint()));
    if (ckpt.featureSet !== set) fail(`(b) ${set}: sjekkpunktet mangler featureSet (${ckpt.featureSet})`);
    const lab2: any = new NewLab(7, undefined, undefined, set);
    try {
      lab2.restoreCheckpoint(ckpt);
    } catch (e) {
      fail(`(b) ${set}: restoreCheckpoint kastet: ${(e as Error).message}`);
      continue;
    }
    const c2 = lab2.candidate;
    const d1 = countDiff(c.onlineNet.params, c2.onlineNet.params);
    const d2 = countDiff(c.targetNet.params, c2.targetNet.params);
    if (d1 !== 0 || d2 !== 0) fail(`(b) ${set}: gjenopprettede vekter avviker (${d1}/${d2})`);
    if (c.onlineNet.getWeightsChecksum() !== c2.onlineNet.getWeightsChecksum()) fail(`(b) ${set}: sjekksum avviker`);
    if (c.optimizer.stepCount !== c2.optimizer.stepCount) fail(`(b) ${set}: Adam-stepCount avviker`);
    if (c.replayBuffer.size !== c2.replayBuffer.size) fail(`(b) ${set}: replaystørrelse avviker`);
    console.log(`  sjekkpunkt: gjenopprettet med samme vekter (avvik ${d1}/${d2}), sjekksum ${c2.onlineNet.getWeightsChecksum()}`);

    // K-laben skal avvise et sett-sjekkpunkt (ellers ville vektene blitt lagt stille i feil størrelse)
    const labK: any = new NewLab(7);
    let rejected = false;
    try {
      labK.restoreCheckpoint(ckpt);
    } catch {
      rejected = true;
    }
    if (!rejected) fail(`(b) ${set}: K-lab aksepterte sjekkpunkt for ${set}`);

    trained.set(set, lab);
  }
  return { trained };
}

// ---------- (c) ----------

function partC(trainedA: any): void {
  console.log('(c) matchRunner: A-nett mot K-nett');
  const aNet = trainedA.candidate.onlineNet;
  const kNet = new MlpValueNetwork(new SeededRandom(3));
  let games = 0;
  const results: Record<string, number> = {};
  const run = (g: number, depth: number, aWhite: boolean) => {
    const res: any = playOneGame({
      board: '5x5',
      whiteNet: aWhite ? aNet : kNet,
      blackNet: aWhite ? kNet : aNet,
      whiteDepth: depth,
      blackDepth: depth,
      rng: new SeededRandom(5000 + g * 31 + depth),
      tempInput: new Float32Array(FEATURE_SET_DIMS.D),
      tieBreakNoise: 0.015,
      maxPlies: 200,
      recordMoves: false,
    } as any);
    results[String(res.result)] = (results[String(res.result)] ?? 0) + 1;
    games++;
  };
  try {
    for (let g = 0; g < 20; g++) run(g, 0, g % 2 === 0);
    for (let g = 0; g < 4; g++) run(100 + g, 1, g % 2 === 0);
  } catch (e) {
    fail(`(c) playOneGame kastet: ${(e as Error).message}`);
  }
  console.log(`  ${games} partier uten feil, resultater: ${JSON.stringify(results)}`);
}

// ---------- (d) ----------

function partD(): void {
  console.log('(d) hastighet (rapport): 30 sekunder per sett');
  for (const set of FEATURE_SET_IDS) {
    const lab: any = new NewLab(7, undefined, undefined, set);
    const t0 = performance.now();
    let n = 0;
    while (performance.now() - t0 < 30000) {
      lab.runSingleTrainingGame(false);
      n++;
    }
    const sec = (performance.now() - t0) / 1000;
    console.log(`  sett ${set} (inntak ${FEATURE_SET_DIMS[set]}): ${n} partier på ${sec.toFixed(1)} s = ${(n / sec).toFixed(2)} partier/s`);
  }
}

// ---------- (e) ----------

function partE(): void {
  console.log('(e) pakkede mot levende stillinger: 2 000 selvspillstillinger');
  const states = selfPlayStates(12345, 2000);
  const packed = new Uint8Array(64);
  const live = new Float32Array(FEATURE_SET_DIMS.D);
  const fromPacked = new Float32Array(FEATURE_SET_DIMS.D);
  const SUMMARY_LO = 330;
  const SUMMARY_HI = 334;
  const tol = 0.5 / 255 + 1e-6;

  for (const set of FEATURE_SET_IDS) {
    const dim = FEATURE_SET_DIMS[set];
    let otherMismatches = 0;
    let terminalMismatches = 0;
    let summaryMismatchStates = 0;
    let summaryMaxDiff = 0;
    let firstOther = '';
    for (let idx = 0; idx < states.length; idx++) {
      const st = states[idx];
      packState64(st, packed);
      encodeWithFeatures(st, set, live);
      fromPacked.fill(Number.NaN);
      encodeFromPackedForSet(packed, set, fromPacked);
      let stateHasSummaryDiff = false;
      let stateHasTerminalDiff = false;
      for (let i = 0; i < dim; i++) {
        const a = live[i];
        const b = fromPacked[i];
        if (Object.is(a, b)) continue;
        if (i >= SUMMARY_LO && i <= SUMMARY_HI && Math.abs(a - b) <= tol) {
          stateHasSummaryDiff = true;
          summaryMaxDiff = Math.max(summaryMaxDiff, Math.abs(a - b));
          continue;
        }
        // Terminale stillinger: live-fakta gir mobilitet 0 (ikke beregnet), pakket format har ikke terminalflagget.
        // Treneren forward'er aldri terminale stillinger (replay-S er ikke-terminal, SNext brukes bare når den ikke er terminal).
        if (st.isTerminal) {
          stateHasTerminalDiff = true;
          continue;
        }
        otherMismatches++;
        if (!firstOther) firstOther = `stilling ${idx} indeks ${i}: levende ${a}, pakket ${b}`;
      }
      if (stateHasTerminalDiff) terminalMismatches++;
      if (stateHasSummaryDiff) summaryMismatchStates++;
    }
    console.log(
      `  sett ${set}: ikke-terminale avvik utenom 330–334: ${otherMismatches}; ` +
        `terminale stillinger med avvik (forventet, se kommentar): ${terminalMismatches}; ` +
        `stillinger med avvik i 330–334: ${summaryMismatchStates} av ${states.length} ` +
        `(største avvik ${summaryMaxDiff.toExponential(2)})`
    );
    if (otherMismatches !== 0) fail(`(e) sett ${set}: ${otherMismatches} avvik for ikke-terminale stillinger. ${firstOther}`);
  }
}

// ---------- kjøring ----------

const onlyPart = process.env.ONLY_PART ?? 'abcde';
let trainedA: any = null;

if (onlyPart.includes('a')) {
  partA('K standard', {}, 400);
  partA('K med blokk 20 (flere frysinger)', { decidedGamesPerBlock: 20 }, 400);
}
if (onlyPart.includes('b') || onlyPart.includes('c')) {
  const { trained } = partB();
  trainedA = trained.get('A');
  if (onlyPart.includes('c') && trainedA) partC(trainedA);
}
if (onlyPart.includes('d')) partD();
if (onlyPart.includes('e')) partE();

if (failures.length > 0) {
  console.log(`\nMED FEIL: ${failures.length}`);
  process.exit(1);
}
console.log('\nOK');
process.exit(0);
