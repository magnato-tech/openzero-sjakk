/**
 * Tester for 6MV2-botter (6×6-hjerne med inntakssett D, 1198 inntak) i botmodellen, velgeren og visningsnavn.
 * Kjøres med: npx tsx src/neuralLab/tests/botModel6V2.test.mts
 *
 * (a) Startbot fra 5MV2: id, mTag, featureSet, vektlengde 170 113, createNetForBot, feil lengde, bot uten featureSet.
 * (b) Brett og tagger: canBotPlayOnBoard, getBotTags, getBotFormatRating, getNextSixBySixV2Index, filter.
 * (c) Seks partier 6MV2 mot 6M0 med byttede farger.
 * (d) Identitet: selectMoveNative6x6 på 6M0-nettet gir samme (uci, score) som en egen beregning med encodeState6x6ToTensor.
 * (e) Visningsnavn.
 *
 * Exit-kode 1 ved feil.
 */

import process from 'node:process';
import { readFileSync } from 'node:fs';
import { createNetForFeatureSet, FeatureSetId } from '../featureSets5x5';
import { createNetForFeatureSet6x6, encodeStateForNet6x6, FEATURE_SET_6X6_DIMS } from '../featureSets6x6';
import { PARAMS_6MV2_D } from '../expandV2To6x6';
import { SeededRandom } from '../prng';
import {
  buildSixBySixV2StartBot,
  canBotPlayOnBoard,
  createNetForBot,
  getBotFormatRating,
  getBotTags,
  getNextSixBySixV2Index,
  getBotBrainFormat,
  createNetForBotOnBoard,
} from '../labTournamentBots';
import type { LabTournamentBot } from '../labTournamentBots';
import { createSixBySixNet, encodeState6x6ToTensor, selectMoveNative6x6, INPUT_DIM_6X6 } from '../sixBySixBrain';
import {
  createInitial6x6State,
  generateLegalMoves6x6,
  applyMove6x6,
} from '../multiBoardTransferEngine';
import type { State6x6 } from '../multiBoardTransferEngine';
import { playOneGame } from '../matchRunner';
import { displayBotName, displayBotTag, prefix5M } from '../botDisplayName';
import { brainTagOf, canPlayD1, filterByDepth, BRAIN_FILTER_TAGS, countByBrain } from '../botListFilter';
import type { BotListRow } from '../botListFilter';

let failures = 0;
function check(navn: string, ok: boolean, detalj: string = ''): void {
  console.log(`${ok ? 'OK  ' : 'FEIL'} ${navn}${detalj ? ` (${detalj})` : ''}`);
  if (!ok) failures++;
}

function kastet(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Minimal botpost for testene. Feltene som ikke brukes her er utelatt. */
function mkBot(partial: Record<string, unknown>): LabTournamentBot {
  return {
    id: 'lab_test',
    mTag: 'test',
    name: 'test',
    generationIndex: 0,
    weights: { params: [] },
    weightsChecksum: 0,
    colorHex: '#000000',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    ...partial,
  } as unknown as LabTournamentBot;
}

// Tilfeldige 5MV2-vekter med inntakssett D (835 inntak).
const net5 = createNetForFeatureSet('D' as FeatureSetId, new SeededRandom(4242));
const src5 = mkBot({
  id: 'lab_MV2-3',
  mTag: 'MV2-3',
  name: 'MV2-3 · test',
  brainFormat: undefined,
  featureSet: 'D',
  searchDepth: 0,
  weights: net5.serializeWeights(),
  initialLabElo: 100,
  ratingByFormat: {},
  gamesByFormat: {},
});

// (a) Startbot fra 5MV2
const v2 = buildSixBySixV2StartBot(src5, 0);
check('(a) id lab_6MV2-0', v2.id === 'lab_6MV2-0', v2.id);
check('(a) mTag 6MV2-0', v2.mTag === '6MV2-0', v2.mTag);
check('(a) featureSet D', v2.featureSet === 'D');
check('(a) brainFormat 6x6', v2.brainFormat === '6x6');
check('(a) vektlengde 170113', v2.weights.params.length === PARAMS_6MV2_D && PARAMS_6MV2_D === 170113, String(v2.weights.params.length));
check('(a) sixBySixSourceTag og parent', v2.sixBySixSourceTag === 'MV2-3' && v2.sixBySixParentId === 'lab_MV2-3');
check('(a) ny bot er ikke målt', v2.initialLabElo === 100 && Object.keys(v2.ratingByFormat ?? {}).length === 0);

const netV2 = createNetForBot(v2) as unknown as { inputDim: number; featureSet?: string; forward: (x: Float32Array, o: number, c: boolean) => number };
check('(a) createNetForBot gir inputDim 1198', netV2.inputDim === 1198 && netV2.inputDim === FEATURE_SET_6X6_DIMS.D, String(netV2.inputDim));
check('(a) nettet har featureSet D', netV2.featureSet === 'D');

// Samme verdi som createNetForFeatureSet6x6 + restore, på 20 stillinger fra tilfeldig selvspill.
const refNet = createNetForFeatureSet6x6('D');
refNet.restoreWeights(v2.weights);

// Egen LCG for stillinger og trekkvalg (deterministisk)
let lcgState = 987654321;
function lcg(): number {
  lcgState = (lcgState * 1103515245 + 12345) % 2147483648;
  return lcgState / 2147483648;
}

/** Tilfeldig selvspill: samler stillinger (ikke terminale) fra en serie partier. */
function samplePositions(count: number): State6x6[] {
  const out: State6x6[] = [];
  while (out.length < count) {
    let s = createInitial6x6State();
    let plies = 0;
    while (!s.isTerminal && plies < 200 && out.length < count) {
      const moves = generateLegalMoves6x6(s);
      if (moves.length === 0) break;
      if (lcg() < 0.9) out.push(s);
      s = applyMove6x6(s, moves[Math.floor(lcg() * moves.length)]);
      plies++;
    }
  }
  return out;
}

const positions20 = samplePositions(20);
const bufA = new Float32Array(FEATURE_SET_6X6_DIMS.D);
const bufB = new Float32Array(FEATURE_SET_6X6_DIMS.D);
let sameValues = true;
let maxDiff = 0;
for (const st of positions20) {
  encodeStateForNet6x6(st, refNet as never, bufA);
  const a = refNet.forward(bufA, 0, false);
  encodeStateForNet6x6(st, netV2 as never, bufB);
  const b = netV2.forward(bufB, 0, false);
  maxDiff = Math.max(maxDiff, Math.abs(a - b));
  if (a !== b) sameValues = false;
}
check('(a) createNetForBot gir samme verdi som createNetForFeatureSet6x6 + restore (20 stillinger)', sameValues, `maks avvik ${maxDiff}`);

// Feil vektlengde kaster norsk feil
const feilLengde = kastet(() => createNetForBot({ ...v2, weights: { params: v2.weights.params.slice(0, 1000) } } as LabTournamentBot));
check('(a) feil vektlengde kaster', feilLengde !== null, feilLengde ?? 'ingen feil');
// Bot med 6×6-hjerne og featureSet, men 5×5-størrelse på vektene, kaster også
const feilStor = kastet(() => createNetForBot({ ...v2, weights: { params: src5.weights.params } } as LabTournamentBot));
check('(a) 5MV2-vekter på 6MV2-bot kaster', feilStor !== null, feilStor ?? 'ingen feil');

// Kall med bot uten featureSet kaster
const utenSett = kastet(() => buildSixBySixV2StartBot(mkBot({ mTag: 'M26', brainFormat: undefined, weights: src5.weights }), 0));
check('(a) startbot fra bot uten featureSet kaster', utenSett !== null, utenSett ?? 'ingen feil');
const mot6x6 = kastet(() => buildSixBySixV2StartBot(mkBot({ mTag: '6M0', brainFormat: '6x6', featureSet: 'D', weights: src5.weights }), 0));
check('(a) startbot fra 6×6-bot kaster', mot6x6 !== null, mot6x6 ?? 'ingen feil');

// (b) Brett og tagger
check('(b) canBotPlayOnBoard 6x6 D0', canBotPlayOnBoard(v2, '6x6', 0) === true);
check('(b) canBotPlayOnBoard 6x6 D1 false', canBotPlayOnBoard(v2, '6x6', 1) === false);
check('(b) canBotPlayOnBoard 5x5 false', canBotPlayOnBoard(v2, '5x5') === false);
check('(b) canBotPlayOnBoard 8x8 false', canBotPlayOnBoard(v2, '8x8') === false);
check('(b) getBotTags 6MV2', getBotTags(v2).brain === '6MV2', getBotTags(v2).brain);
check('(b) getBotTags 5MV2 fortsatt 5MV2', getBotTags(src5).brain === '5MV2', getBotTags(src5).brain);
const bot6M = mkBot({ id: 'lab_6M0', mTag: '6M0', brainFormat: '6x6', weights: { params: [] } });
check('(b) getBotTags 6M', getBotTags(bot6M).brain === '6M', getBotTags(bot6M).brain);
check('(b) getBotFormatRating 6MV2 på 6x6 er null', getBotFormatRating(v2, '6x6') === null);
check('(b) getNextSixBySixV2Index([6MV2-0]) = 1', getNextSixBySixV2Index([v2]) === 1);
check('(b) getNextSixBySixV2Index([]) = 0', getNextSixBySixV2Index([]) === 0);
check('(b) getNextSixBySixV2Index ignorerer 6M', getNextSixBySixV2Index([bot6M, src5]) === 0);
check('(b) getBotBrainFormat 6MV2 er 6x6', getBotBrainFormat(v2) === '6x6');

// Filter og D1 for 6MV2
const row6v2: BotListRow = { key: 'lab:lab_6MV2-0', label: '6MV2-0 · test', isKids: false, brainFormat: '6x6', searchDepth: 0, featureSet: 'D' };
const row5v2: BotListRow = { key: 'lab:lab_MV2-3', label: 'MV2-3 · test', isKids: false, brainFormat: '5x5', searchDepth: 0, featureSet: 'D' };
const row6M: BotListRow = { key: 'lab:lab_6M0', label: '6M0 · test', isKids: false, brainFormat: '6x6', searchDepth: 0 };
check('(b) brainTagOf 6MV2', brainTagOf(row6v2) === '6MV2', brainTagOf(row6v2));
check('(b) brainTagOf 5MV2 fortsatt 5MV2', brainTagOf(row5v2) === '5MV2', brainTagOf(row5v2));
check('(b) brainTagOf 6M fortsatt 6M', brainTagOf(row6M) === '6M');
check('(b) BRAIN_FILTER_TAGS har 6MV2', BRAIN_FILTER_TAGS.includes('6MV2'));
check('(b) countByBrain teller 6MV2', countByBrain([row6v2, row5v2, row6M])['6MV2'] === 1);
check('(b) canPlayD1 6MV2 på 8x8 false', canPlayD1(row6v2, '8x8') === false);
const d1Row6v2: BotListRow = { ...row6v2, key: 'lab:lab_6MV2-0__D1', searchDepth: 1 };
check('(b) D1-filter skjuler 6MV2 på 8x8', filterByDepth([row6v2, row6M], 1, '8x8').every((r) => r.key !== row6v2.key));
check('(b) D1-rad for 6MV2 spilles ikke som D1', canPlayD1(d1Row6v2, '6x6') === false);

// Nett per brett: 6MV2 bare på 6×6, andre brett kaster
const net6x6Bord = createNetForBotOnBoard(v2, '6x6') as unknown as { inputDim: number };
check('(b) createNetForBotOnBoard 6MV2 på 6x6 gir 1198 inntak', net6x6Bord.inputDim === 1198, String(net6x6Bord.inputDim));
const kast5x5 = kastet(() => createNetForBotOnBoard(v2, '5x5'));
const kast8x8 = kastet(() => createNetForBotOnBoard(v2, '8x8'));
check('(b) createNetForBotOnBoard 6MV2 på 5x5 kaster', kast5x5 !== null, kast5x5 ?? 'ingen feil');
check('(b) createNetForBotOnBoard 6MV2 på 8x8 kaster', kast8x8 !== null, kast8x8 ?? 'ingen feil');

// (c) Seks partier 6MV2 mot 6M0 med byttede farger
const lab6M0Path = 'C:/OpenZero-trening/data/lab_6M0.f32';
const raw6 = readFileSync(lab6M0Path);
const ab6 = new ArrayBuffer(raw6.length);
new Uint8Array(ab6).set(raw6);
const f32_6M0 = new Float32Array(ab6);
const net6M0 = createSixBySixNet({ params: Array.from(f32_6M0) });
const tempPlay = new Float32Array(FEATURE_SET_6X6_DIMS.D);
let gyldige = 0;
let feilPartier: string | null = null;
for (let g = 0; g < 6; g++) {
  const v2Hvit = g % 2 === 0;
  try {
    const res = playOneGame({
      board: '6x6',
      whiteNet: (v2Hvit ? netV2 : net6M0) as never,
      blackNet: (v2Hvit ? net6M0 : netV2) as never,
      whiteDepth: 0,
      blackDepth: 0,
      rng: new SeededRandom(7000 + g),
      tempInput: tempPlay,
      tieBreakNoise: 0.015,
      maxPlies: 120,
      recordMoves: false,
    } as never);
    if (res.result === '1-0' || res.result === '0-1' || res.result === '1/2-1/2') gyldige++;
  } catch (e) {
    feilPartier = e instanceof Error ? e.message : String(e);
    break;
  }
}
check('(c) seks partier 6MV2 mot 6M0 uten feil og med gyldige resultater', feilPartier === null && gyldige === 6, feilPartier ?? `${gyldige} gyldige`);

// (d) Identitet for 6M0 (478 inntak): selectMoveNative6x6 mot egen beregning med encodeState6x6ToTensor
const idPositions = samplePositions(200);
let identiske = 0;
let avvik: string | null = null;
const bufRef = new Float32Array(INPUT_DIM_6X6);
const bufSel = new Float32Array(INPUT_DIM_6X6);
for (let i = 0; i < idPositions.length; i++) {
  const st = idPositions[i];
  const sel = selectMoveNative6x6(st, net6M0 as never, new SeededRandom(i + 1), bufSel, 0);
  // Egen beregning med den gamle koderen
  const reference = new Map<string, number>();
  for (const m of generateLegalMoves6x6(st)) {
    const next = applyMove6x6(st, m);
    let raw: number;
    if (next.isTerminal) {
      raw = next.terminalWinner === st.turn ? 1.0 : 0.0;
    } else {
      encodeState6x6ToTensor(next, bufRef, 0);
      raw = -net6M0.forward(bufRef, 0, false);
    }
    reference.set(m.uci, raw);
  }
  const got = new Map<string, number>(sel.allEvaluations.map((e) => [e.uci, e.score]));
  let same = got.size === reference.size;
  if (same) {
    for (const [uci, score] of reference) {
      if (got.get(uci) !== score) {
        same = false;
        break;
      }
    }
  }
  const bestRef = Math.max(...reference.values());
  if (same && sel.score === bestRef && reference.get(sel.move.uci) === sel.score) identiske++;
  else if (avvik === null) avvik = `stilling ${i}: ${got.size} mot ${reference.size} trekk, valgt ${sel.score} mot beste ${bestRef}`;
}
check('(d) selectMoveNative6x6 (6M0) gir samme (uci, score) på 200 stillinger', identiske === idPositions.length && avvik === null, avvik ?? `${identiske}/${idPositions.length}`);

// (e) Visningsnavn
check('(e) displayBotTag 6MV2-3', displayBotTag('6MV2-3') === '6MV2-3', displayBotTag('6MV2-3'));
check('(e) displayBotTag 6MV2-3-D0 uendret', displayBotTag('6MV2-3-D0') === '6MV2-3-D0', displayBotTag('6MV2-3-D0'));
check('(e) displayBotName 6MV2-3 · … uendret', displayBotName('6MV2-3 · Navn') === '6MV2-3 · Navn', displayBotName('6MV2-3 · Navn'));
check('(e) displayBotTag 5MV2-regel MV2-3 → 5MV2-3', displayBotTag('MV2-3') === '5MV2-3', displayBotTag('MV2-3'));
check('(e) displayBotTag 6M8 uendret', displayBotTag('6M8') === '6M8', displayBotTag('6M8'));
check('(e) displayBotTag M26 → 5M26', displayBotTag('M26') === '5M26', displayBotTag('M26'));
check('(e) prefix5M 6MV2 og 5MV2 i samme tekst', prefix5M('6MV2-0 (fra MV2-3)') === '6MV2-0 (fra 5MV2-3)', prefix5M('6MV2-0 (fra MV2-3)'));

console.log(failures === 0 ? 'ALLE TESTER OK' : `FEIL: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
