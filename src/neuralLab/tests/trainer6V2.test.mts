/**
 * Tester for 6MV2-trening (SixBySixTrainingLab med inntakssett D, 1198 inntak) og erfaringsminnet med brett.
 * Kjøres med: npx tsx src/neuralLab/tests/trainer6V2.test.mts
 *
 * (a) Trening: 150 partier fra en 6MV2-startbot (utvidet fra en 5MV2-bot), ingen feil, ingen NaN, nettet har 170 113 vekter.
 * (b) Navn: forfremmede referanser får navn 6MV2-<n>.
 * (c) Erfaringsminne: batcher med 1198 verdier; de første 478 er lik direkte koding, og faktadelen lik encodeWithFeatures6x6.
 * (d) Serialisering: buffer med brett gir samme batcher etter JSON-rundtur.
 * (e) Feil: vektlengde og feil inntakssett kaster norske feil.
 * (f) sixRefToBot med featureSet: riktig featureSet, id, vektlengde, brainFormat.
 *
 * Exit-kode 1 ved feil.
 */

import process from 'node:process';
import { createNetForFeatureSet } from '../featureSets5x5';
import { encodeWithFeatures6x6, FEATURE_SET_6X6_DIMS } from '../featureSets6x6';
import { PARAMS_6MV2_D } from '../expandV2To6x6';
import { SeededRandom } from '../prng';
import { buildSixBySixV2StartBot } from '../labTournamentBots';
import type { LabTournamentBot } from '../labTournamentBots';
import { SixBySixTrainingLab, sixRefToBot, SixRef } from '../trainerCore6x6';
import { DEFAULT_HYPERPARAMETERS } from '../trainerCore';
import { SparseReplayBuffer6x6, SerializedReplayBuffer6x6 } from '../replayBuffer6x6';
import { encodeState6x6ToTensor } from '../sixBySixBrain';
import {
  State6x6,
  createInitial6x6State,
  generateLegalMoves6x6,
  applyMove6x6,
} from '../multiBoardTransferEngine';

let failures = 0;
function check(name: string, ok: boolean, detail: string = ''): void {
  if (ok) {
    console.log(`OK   ${name}`);
  } else {
    failures++;
    console.log(`FEIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

// 5MV2-kilde: en tilfeldig bot med inntakssett D (1198 inntak på 6×6 utvides fra denne)
function makeFiveV2Source(seed: number): LabTournamentBot {
  const net = createNetForFeatureSet('D', new SeededRandom(seed));
  return {
    id: 'lab_M0_V2_test',
    mTag: 'M0V2',
    generationIndex: 0,
    name: 'M0V2 test',
    source: 'lab_frozen_ref',
    trainingGames: 0,
    decidedGames: 0,
    optimizerSteps: 0,
    trainingMs: 0,
    qualifyingWinRate: null,
    defeatedRefId: null,
    holdOutProbeScore: 0,
    weightNormL2: 0,
    weightsChecksum: 0,
    initialLabElo: 100,
    tournamentGamesPlayed: 0,
    ratingByFormat: {},
    gamesByFormat: {},
    ratingUpdatedAtByFormat: {},
    searchDepth: 0,
    colorHex: '#000000',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    weights: { params: Array.from(net.params) },
    brainFormat: '5x5',
    featureSet: 'D',
  } as unknown as LabTournamentBot;
}

// Tilfeldige overganger (s, sNext, terminal) fra tilfeldige partier
function randomPairs(seed: number, n: number): { s: State6x6; sNext: State6x6 }[] {
  const rng = new SeededRandom(seed);
  const out: { s: State6x6; sNext: State6x6 }[] = [];
  let st = createInitial6x6State();
  while (out.length < n) {
    if (st.isTerminal) {
      st = createInitial6x6State();
      continue;
    }
    const legal = generateLegalMoves6x6(st);
    const sNext = applyMove6x6(st, legal[rng.nextInt(legal.length)]);
    out.push({ s: st, sNext });
    st = sNext;
  }
  return out;
}

// Fullt 1198-inntak for en stilling (direkte koding)
function fullEncoding(st: State6x6): Float32Array {
  const out = new Float32Array(FEATURE_SET_6X6_DIMS.D);
  encodeWithFeatures6x6(st, 'D', out);
  return out;
}

function baseEncoding(st: State6x6): Float32Array {
  const out = new Float32Array(478);
  encodeState6x6ToTensor(st, out, 0);
  return out;
}

function sameSlice(a: ArrayLike<number>, b: ArrayLike<number>, from: number, to: number): boolean {
  for (let i = from; i < to; i++) if (a[i] !== b[i]) return false;
  return true;
}

function allFinite(arr: ArrayLike<number>): boolean {
  for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false;
  return true;
}

async function main(): Promise<void> {
  const source = makeFiveV2Source(11);
  const start = buildSixBySixV2StartBot(source, 0);
  check('startbot har featureSet D og 170 113 vekter', start.featureSet === 'D' && start.weights.params.length === PARAMS_6MV2_D && PARAMS_6MV2_D === 170113, `${start.weights.params.length}`);

  // (a) 150 treningspartier
  const params = { ...DEFAULT_HYPERPARAMETERS, decidedGamesPerBlock: 20 };
  const lab = new SixBySixTrainingLab(7, params, 'D', '6MV2-');
  lab.setup(start, start, 1);
  lab.setLearningOptions({ teacherEnabled: false });
  let threw: string | null = null;
  try {
    for (let i = 0; i < 150; i++) lab.runSingleTrainingGame(false);
  } catch (e) {
    threw = e instanceof Error ? e.message : String(e);
  }
  check('150 treningspartier uten feil', threw === null, threw ?? '');
  const candW = lab.serializeCandidateWeights().params;
  check('ingen NaN eller uendelige vekter', allFinite(candW));
  check('kandidatnettet har 170 113 vekter', candW.length === PARAMS_6MV2_D);
  check('treneren har featureSet D og refIdPrefix 6MV2-', lab.featureSet === 'D' && lab.refIdPrefix === '6MV2-');
  check('partitelleren er 150', lab.totalTrainingGames === 150, `${lab.totalTrainingGames}`);

  // Lærer på i alle generasjoner (1198-lærer): 20 partier uten feil og uten NaN
  const labT = new SixBySixTrainingLab(13, params, 'D', '6MV2-');
  labT.setup(start, start, 1);
  labT.setLearningOptions({ teacherEnabled: true, teacherFraction: 1, teacherWeight: 0.5, teacherEveryN: 1 });
  let teacherErr: string | null = null;
  try {
    for (let i = 0; i < 20; i++) labT.runSingleTrainingGame(false);
  } catch (e) {
    teacherErr = e instanceof Error ? e.message : String(e);
  }
  check('lærer (1198) gir 20 partier uten feil', teacherErr === null && allFinite(labT.serializeCandidateWeights().params), teacherErr ?? '');

  // (b) navn på forfremmede referanser i tidsmodus (klokken styres av testen)
  let clockMs = 0;
  const lab2 = new SixBySixTrainingLab(9, params, 'D', '6MV2-');
  lab2.setup(start, start, 1);
  lab2.nowMs = () => clockMs;
  lab2.setLearningOptions({ teacherEnabled: false });
  lab2.setGenerationOptions({ mode: 'time', minutes: 1 });
  let promotedRef: SixRef | null = null;
  for (let i = 0; i < 6 && promotedRef === null; i++) {
    clockMs += 61000;
    const res = lab2.runSingleTrainingGame(false);
    if (res.promoted) promotedRef = res.promoted;
  }
  check('tidsmodus gir en forfremmelse', promotedRef !== null);
  check(
    'forfremmet referanse heter 6MV2-1',
    promotedRef !== null && promotedRef.refId === '6MV2-1' && promotedRef.mTag === '6MV2-1',
    promotedRef?.refId ?? 'ingen'
  );
  check(
    'referansen i laben har 6MV2-navn',
    lab2.references.length >= 2 && lab2.references[1].refId === '6MV2-1'
  );

  // (f) sixRefToBot med featureSet
  if (promotedRef !== null) {
    const bot = sixRefToBot(promotedRef, start, null, 0, lab2.featureSet);
    check(
      'sixRefToBot gir 6MV2-bot med featureSet D og id lab_6MV2-1',
      bot.featureSet === 'D' && bot.id === 'lab_6MV2-1' && bot.mTag === '6MV2-1' && bot.brainFormat === '6x6',
      `${bot.featureSet} ${bot.id}`
    );
    check('sixRefToBot gir 170 113 vekter', bot.weights.params.length === PARAMS_6MV2_D);
    let mismatch: string | null = null;
    try {
      sixRefToBot(promotedRef, start, null, 0);
    } catch (e) {
      mismatch = e instanceof Error ? e.message : String(e);
    }
    check(
      'sixRefToBot uten featureSet på 1198-vekter kaster feil',
      mismatch !== null && mismatch.includes('6×6-vekter'),
      mismatch ?? 'ingen feil'
    );
  }

  // (e) feil
  let lenErr: string | null = null;
  try {
    new SixBySixTrainingLab(3, params, 'D', '6MV2-').setup(
      { ...start, weights: { params: [1, 2, 3] } } as LabTournamentBot,
      start,
      1
    );
  } catch (e) {
    lenErr = e instanceof Error ? e.message : String(e);
  }
  check('feil vektlengde kaster norsk feil', lenErr !== null && lenErr.includes('6MV2-vekter'), lenErr ?? 'ingen feil');
  let setErr: string | null = null;
  try {
    new SixBySixTrainingLab(3, params, 'D', '6MV2-').setup(
      { ...start, featureSet: undefined } as LabTournamentBot,
      start,
      1
    );
  } catch (e) {
    setErr = e instanceof Error ? e.message : String(e);
  }
  check('bot uten inntakssett i 6MV2-trening kaster feil', setErr !== null && setErr.includes('inntakssett'), setErr ?? 'ingen feil');

  // (c) erfaringsminne med brett: 60 overganger, alle trukket ut
  const pairs = randomPairs(21, 60);
  const buf = new SparseReplayBuffer6x6(100, true);
  for (const p of pairs) buf.push(p.s, p.sNext, 0, p.sNext.isTerminal);
  check('buffer lagrer brett', buf.storeBoards && buf.size === 60);
  const encoder = (board: Int8Array, turn: number, out: Float32Array): void => {
    const tmp = new Float32Array(FEATURE_SET_6X6_DIMS.D);
    encodeWithFeatures6x6(
      {
        board,
        turn: turn as State6x6['turn'],
        halfmoveClock: 0,
        plyCount: 0,
        positionKey: '',
        repetitionCounts: new Map(),
        isTerminal: false,
        terminationReason: 'ongoing',
        terminalWinner: null,
      },
      'D',
      tmp
    );
    out.set(tmp.subarray(478, 1198), 478);
  };
  const outS: Float32Array[] = Array.from({ length: 60 }, () => new Float32Array(1198));
  const outSNext: Float32Array[] = Array.from({ length: 60 }, () => new Float32Array(1198));
  const rewards = new Float32Array(60);
  const terms = new Uint8Array(60);
  const n = buf.sampleBatch(60, new SeededRandom(5), outS, outSNext, rewards, terms, undefined, undefined, encoder, encoder);
  check('batch har 60 rader', n === 60);
  check('batchrader har 1198 verdier', outS[0].length === 1198 && outSNext[0].length === 1198);

  // Hver rad skal være lik en av overgangene: 478 første fra direkte koding, faktadelen fra encodeWithFeatures6x6
  const bases = pairs.map((p) => baseEncoding(p.s));
  const fulls = pairs.map((p) => fullEncoding(p.s));
  const basesNext = pairs.map((p) => baseEncoding(p.sNext));
  const fullsNext = pairs.map((p) => fullEncoding(p.sNext));
  let matchBase = 0;
  let matchFacts = 0;
  let matchNextBase = 0;
  let matchNextFacts = 0;
  for (let i = 0; i < n; i++) {
    const j = bases.findIndex((b) => sameSlice(outS[i], b, 0, 478));
    if (j >= 0) {
      matchBase++;
      if (sameSlice(outS[i], fulls[j], 478, 1198)) matchFacts++;
    }
    if (terms[i] === 0) {
      const k = basesNext.findIndex((b) => sameSlice(outSNext[i], b, 0, 478));
      if (k >= 0) {
        matchNextBase++;
        if (sameSlice(outSNext[i], fullsNext[k], 478, 1198)) matchNextFacts++;
      }
    }
  }
  check('de første 478 verdiene for s er lik direkte koding', matchBase === n, `${matchBase}/${n}`);
  check('faktadelen for s er lik encodeWithFeatures6x6', matchFacts === n, `${matchFacts}/${n}`);
  const nonTerminalRows = Array.from(terms).filter((t) => t === 0).length;
  check('de første 478 verdiene for sNext er lik direkte koding', matchNextBase === nonTerminalRows, `${matchNextBase}/${nonTerminalRows}`);
  check('faktadelen for sNext er lik encodeWithFeatures6x6', matchNextFacts === nonTerminalRows, `${matchNextFacts}/${nonTerminalRows}`);
  check('minst 50 overganger testet', pairs.length >= 50);

  // (d) serialisering og deserialisering
  const ser: SerializedReplayBuffer6x6 = JSON.parse(JSON.stringify(buf.serialize()));
  check('serialisering har brettfeltene', Array.isArray(ser.boardsS) && ser.boardsS.length === 60 * 36);
  const buf2 = new SparseReplayBuffer6x6(100, true);
  buf2.restore(ser);
  check('restore gir samme størrelse og skrivepeker', buf2.size === 60 && buf2.writeIdx === buf.writeIdx);
  const outS2: Float32Array[] = Array.from({ length: 60 }, () => new Float32Array(1198));
  const outSNext2: Float32Array[] = Array.from({ length: 60 }, () => new Float32Array(1198));
  const rewards2 = new Float32Array(60);
  const terms2 = new Uint8Array(60);
  buf2.sampleBatch(60, new SeededRandom(5), outS2, outSNext2, rewards2, terms2, undefined, undefined, encoder, encoder);
  let same = true;
  for (let i = 0; i < 60 && same; i++) {
    if (!sameSlice(outS[i], outS2[i], 0, 1198) || !sameSlice(outSNext[i], outSNext2[i], 0, 1198)) same = false;
    if (rewards[i] !== rewards2[i] || terms[i] !== terms2[i]) same = false;
  }
  check('etter rundtur gir samme batcher', same);

  // Standard buffer (uten brett) har ikke brettfelt i serialiseringen
  const plain = new SparseReplayBuffer6x6(10);
  plain.push(pairs[0].s, pairs[0].sNext, 0, false);
  check('buffer uten brett skriver ikke brettfelt', plain.serialize().boardsS === undefined);

  console.log(failures === 0 ? '\nALLE TESTER OK' : `\n${failures} FEIL`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
