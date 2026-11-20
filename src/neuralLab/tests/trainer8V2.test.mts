/**
 * Tester for 8MV2-trening (EightByEightTrainingLab med inntakssett D, 2122 inntak) og erfaringsminnet med brett.
 * Kjøres med: npx tsx src/neuralLab/tests/trainer8V2.test.mts
 *
 * (a) Trening: 4 partier fra en 8MV2-startbot (288 385 små tilfeldige vekter), ingen feil, ingen NaN.
 * (b) Navn: forfremmet referanse heter 8MV2-1, og eightRefToBot gir bot med featureSet D og brainFormat 8x8.
 * (c) Erfaringsminne med brett: batcher har 2122 verdier. 0..841 er lik direkte koding, og 842..2121 er lik
 *     encodeWithFeatures8x8 på den samme stillingen. Også for stillinger med rokade og en passant.
 * (d) Feil: vektlengde og manglende inntakssett kaster norske feil.
 *
 * Exit-kode 1 ved feil.
 */

import process from 'node:process';
import { Chess } from 'chess.js';
import { SeededRandom } from '../prng';
import {
  createNetForFeatureSet8x8,
  encodeWithFeatures8x8,
  FEATURE_SET_8X8_DIMS,
} from '../featureSets8x8';
import { encodeState8x8ToTensor, INPUT_DIM_8X8 } from '../eightByEightBrain';
import type { LabTournamentBot } from '../labTournamentBots';
import {
  EightByEightTrainingLab,
  EightRef,
  eightRefToBot,
  encodeFacts8x8FromRecord,
  fillBoardRecord,
} from '../trainerCore8x8';
import { DEFAULT_HYPERPARAMETERS } from '../trainerCore';
import { SparseReplayBuffer8x8, BoardRecord8x8, newBoardRecord8x8 } from '../replayBuffer8x8';

let failures = 0;
function check(name: string, ok: boolean, detail: string = ''): void {
  if (ok) {
    console.log(`OK   ${name}`);
  } else {
    failures++;
    console.log(`FEIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

const PARAMS_8MV2 = 288385;
const FULL = FEATURE_SET_8X8_DIMS.D;
const EMPTY_REP: Map<string, number> = new Map();

// Små tilfeldige vekter fra en egen LCG (ikke SeededRandom, så testen er uavhengig av nettets egen init)
function smallWeights(n: number, seed: number): number[] {
  const out = new Array<number>(n);
  let x = seed >>> 0;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out[i] = (x / 4294967296 - 0.5) * 0.02;
  }
  return out;
}

// 8MV2-startbot: brainFormat 8x8, featureSet D, 288 385 vekter
function makeStartBot(seed: number, mTag: string): LabTournamentBot {
  return {
    id: `lab_${mTag}`,
    mTag,
    generationIndex: 0,
    name: `${mTag} test`,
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
    weights: { params: smallWeights(PARAMS_8MV2, seed) },
    brainFormat: '8x8',
    featureSet: 'D',
  } as unknown as LabTournamentBot;
}

// Fullt 2122-inntak for en stilling (direkte koding)
function fullEncoding(fen: string): Float32Array {
  const out = new Float32Array(FULL);
  encodeWithFeatures8x8(new Chess(fen), 'D', out, EMPTY_REP);
  return out;
}

// Sparsom del (0..841) for en stilling, slik bufferen lagrer den
function baseEncoding(fen: string): Float32Array {
  const out = new Float32Array(INPUT_DIM_8X8);
  encodeState8x8ToTensor(new Chess(fen), EMPTY_REP, out, 0);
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

interface Transition {
  sFen: string;
  sNextFen: string;
  terminal: boolean;
}

// Tilfeldige overganger fra tilfeldige partier (ren chess.js, ingen nett)
function randomTransitions(seed: number, games: number, maxPlies: number): Transition[] {
  const rng = new SeededRandom(seed);
  const out: Transition[] = [];
  for (let g = 0; g < games; g++) {
    const chess = new Chess();
    let plies = 0;
    while (!chess.isGameOver() && plies < maxPlies) {
      const legal = chess.moves({ verbose: true });
      if (legal.length === 0) break;
      const sFen = chess.fen();
      chess.move(legal[rng.nextInt(legal.length)]);
      plies++;
      out.push({ sFen, sNextFen: chess.fen(), terminal: chess.isGameOver() });
    }
  }
  return out;
}

async function main(): Promise<void> {
  const params = {
    ...DEFAULT_HYPERPARAMETERS,
    decidedGamesPerBlock: 20,
    minReplayBeforeTrain: 16,
    batchSize: 8,
    movesPerOptimizerStep: 2,
  };

  // Nettet for 8MV2 har riktig størrelse
  const netLen = createNetForFeatureSet8x8('D').params.length;
  check('8MV2-nettet har 288 385 vekter', netLen === PARAMS_8MV2, `${netLen}`);

  // (a) 4 treningspartier uten feil og uten NaN
  const start = makeStartBot(11, '8MV2-0');
  const lab = new EightByEightTrainingLab(7, params, 'D', '8MV2-');
  lab.setup(start, start, 1);
  check('treneren har featureSet D og refIdPrefix 8MV2-', lab.featureSet === 'D' && lab.refIdPrefix === '8MV2-');
  let threw: string | null = null;
  try {
    for (let i = 0; i < 4; i++) lab.runSingleTrainingGame(false);
  } catch (e) {
    threw = e instanceof Error ? e.message : String(e);
  }
  check('4 treningspartier uten feil', threw === null, threw ?? '');
  const candW = lab.serializeCandidateWeights().params;
  check('kandidatnettet har 288 385 vekter', candW.length === PARAMS_8MV2, `${candW.length}`);
  check('ingen NaN eller uendelige vekter', allFinite(candW));
  check('partitelleren er 4', lab.totalTrainingGames === 4, `${lab.totalTrainingGames}`);
  check('et TD-steg er tatt', lab.candidateOptimizerSteps > 0, `${lab.candidateOptimizerSteps}`);

  // (b) forfremmelse gir navnet 8MV2-1. Terskel 0 og én avgjort blokk forfremmer på første avgjorte parti.
  const labP = new EightByEightTrainingLab(9, { ...params, decidedGamesPerBlock: 1, promotionWinRateThreshold: 0 }, 'D', '8MV2-');
  labP.setup(start, start, 1);
  let promotedRef: EightRef | null = null;
  let threwP: string | null = null;
  try {
    for (let i = 0; i < 6 && promotedRef === null; i++) {
      const res = labP.runSingleTrainingGame(false);
      if (res.promoted) promotedRef = res.promoted;
    }
  } catch (e) {
    threwP = e instanceof Error ? e.message : String(e);
  }
  check('partier uten feil til forfremmelse', threwP === null, threwP ?? '');
  check('forfremmelse på inntil 6 partier', promotedRef !== null);
  if (promotedRef !== null) {
    check('forfremmet referanse heter 8MV2-1', promotedRef.refId === '8MV2-1' && promotedRef.mTag === '8MV2-1', promotedRef.refId);
    check('referansen i laben har 8MV2-navn', labP.references.length >= 2 && labP.references[1].refId === '8MV2-1');
    const bot = eightRefToBot(promotedRef, start, null, 1, 'D');
    check(
      'eightRefToBot gir 8MV2-bot med featureSet D',
      bot.featureSet === 'D' && bot.id === 'lab_8MV2-1' && bot.mTag === '8MV2-1' && bot.brainFormat === '8x8',
      `${bot.featureSet} ${bot.id}`
    );
    check('botens vekter har 288 385 verdier og endelig norm', bot.weights.params.length === PARAMS_8MV2 && Number.isFinite(bot.weightNormL2) && bot.weightNormL2 > 0);
    let plainErr: string | null = null;
    try {
      eightRefToBot(promotedRef, start, null, 1);
    } catch (e) {
      plainErr = e instanceof Error ? e.message : String(e);
    }
    check(
      'eightRefToBot uten featureSet kaster feil på 288 385 vekter',
      plainErr !== null && plainErr.includes('8×8-vekter'),
      plainErr ?? 'ingen feil'
    );
  }

  // (c) erfaringsminne med brett: overganger fra tilfeldige partier og fra stillinger med rokade og en passant
  const trans = randomTransitions(21, 3, 40);
  const cap = trans.length + 8;
  const buf = new SparseReplayBuffer8x8(cap, true);
  const recS: BoardRecord8x8 = newBoardRecord8x8();
  const recSNext: BoardRecord8x8 = newBoardRecord8x8();
  for (const t of trans) {
    const sChess = new Chess(t.sFen);
    const nChess = new Chess(t.sNextFen);
    const tS = new Float32Array(FULL);
    const tN = new Float32Array(FULL);
    encodeState8x8ToTensor(sChess, EMPTY_REP, tS, 0);
    encodeState8x8ToTensor(nChess, EMPTY_REP, tN, 0);
    fillBoardRecord(sChess, recS);
    fillBoardRecord(nChess, recSNext);
    buf.push(tS, tN, 0, t.terminal, recS, recSNext);
  }
  check('buffer lagrer alle overganger', buf.size === trans.length, `${buf.size}/${trans.length}`);

  const scratch = new Float32Array(FULL);
  const encoder = (b: Int8Array, turn: number, castle: number, ep: number, out: Float32Array): void =>
    encodeFacts8x8FromRecord(b, turn, castle, ep, 'D', scratch, out);
  const n = Math.min(60, trans.length);
  const outS: Float32Array[] = Array.from({ length: n }, () => new Float32Array(FULL));
  const outSNext: Float32Array[] = Array.from({ length: n }, () => new Float32Array(FULL));
  const rewards = new Float32Array(n);
  const terms = new Uint8Array(n);
  const got = buf.sampleBatch(n, new SeededRandom(5), outS, outSNext, rewards, terms, encoder, encoder);
  check(`batch har ${n} rader`, got === n, `${got}`);
  check('batchrader har 2122 verdier', outS[0].length === FULL && outSNext[0].length === FULL);

  const baseS = trans.map((t) => baseEncoding(t.sFen));
  const baseN = trans.map((t) => baseEncoding(t.sNextFen));
  let matched = 0;
  let factsOkS = 0;
  let factsOkN = 0;
  let nonTerminal = 0;
  for (let i = 0; i < got; i++) {
    const j = trans.findIndex(
      (t, k) =>
        sameSlice(outS[i], baseS[k], 0, INPUT_DIM_8X8) &&
        (t.terminal || sameSlice(outSNext[i], baseN[k], 0, INPUT_DIM_8X8))
    );
    if (j < 0) continue;
    matched++;
    if (sameSlice(outS[i], fullEncoding(trans[j].sFen), INPUT_DIM_8X8, FULL)) factsOkS++;
    if (!trans[j].terminal) {
      nonTerminal++;
      if (sameSlice(outSNext[i], fullEncoding(trans[j].sNextFen), INPUT_DIM_8X8, FULL)) factsOkN++;
    }
  }
  check('alle batchrader finnes som overganger (842 første verdier)', matched === got, `${matched}/${got}`);
  check('faktadelen for s er lik encodeWithFeatures8x8', factsOkS === got, `${factsOkS}/${got}`);
  check('faktadelen for sNext er lik encodeWithFeatures8x8', factsOkN === nonTerminal, `${factsOkN}/${nonTerminal}`);

  // Rokade og en passant: brett, rett kode og fakta lik direkte koding
  const specials = [
    { fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', castle: 15, ep: -1 },
    { fen: 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3', castle: 15, ep: 45 },
  ];
  for (const sp of specials) {
    const rec = newBoardRecord8x8();
    fillBoardRecord(new Chess(sp.fen), rec);
    check(`rekord for ${sp.fen.split(' ')[0].slice(0, 12)}… har rokade ${sp.castle} og en passant ${sp.ep}`, rec.castle === sp.castle && rec.ep === sp.ep, `${rec.castle} ${rec.ep}`);
    const out = new Float32Array(FULL);
    encodeFacts8x8FromRecord(rec.board, rec.turn, rec.castle, rec.ep, 'D', new Float32Array(FULL), out);
    check(
      `fakta for ${sp.ep >= 0 ? 'en passant' : 'rokade'}-stillingen er lik direkte koding`,
      sameSlice(out, fullEncoding(sp.fen), INPUT_DIM_8X8, FULL)
    );
  }

  // (d) feil
  let lenErr: string | null = null;
  try {
    new EightByEightTrainingLab(3, params, 'D', '8MV2-').setup(
      { ...start, weights: { params: [1, 2, 3] } } as LabTournamentBot,
      start,
      1
    );
  } catch (e) {
    lenErr = e instanceof Error ? e.message : String(e);
  }
  check('feil vektlengde kaster norsk feil', lenErr !== null && lenErr.includes('8MV2-vekter'), lenErr ?? 'ingen feil');

  let setErr: string | null = null;
  try {
    new EightByEightTrainingLab(3, params, 'D', '8MV2-').setup(
      { ...start, featureSet: undefined } as LabTournamentBot,
      start,
      1
    );
  } catch (e) {
    setErr = e instanceof Error ? e.message : String(e);
  }
  check('bot uten inntakssett i 8MV2-trening kaster feil', setErr !== null && setErr.includes('inntakssett'), setErr ?? 'ingen feil');

  console.log(failures === 0 ? '\nALLE TESTER OK' : `\n${failures} FEIL`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
