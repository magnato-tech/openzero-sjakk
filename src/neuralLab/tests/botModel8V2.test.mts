/**
 * Tester for 8MV2-botter (8×8-hjerne med inntakssett D, 2122 inntak) i botmodellen, velgeren, filter og visning.
 * Kjøres med: npx tsx src/neuralLab/tests/botModel8V2.test.mts
 *
 * (a) Startbot fra 6MV2: id, mTag, featureSet, brainFormat 8x8, vektlengde 288 385, createNetForBot, feil lengde, feil kilde.
 * (b) Brett og tagger: canBotPlayOnBoard, getBotTags, getBotFormatRating, getNextEightByEightV2Index, filter.
 * (c) selectMoveNative8x8 (D0) og selectMoveNative8x8Depth1 (D1) gir lovlige trekk i startstillingen.
 * (d) Ett kort parti 8MV2 mot 8MV2 på 8×8, og avvisning av 8MV2 på 6×6.
 * (e) Eksisterende 842-hjerne går fortsatt den native veien.
 * (f) Visningsnavn.
 *
 * Exit-kode 1 ved feil.
 */

import process from 'node:process';
import { Chess } from 'chess.js';
import { SeededRandom } from '../prng';
import { PARAMS_6MV2_D } from '../expandV2To6x6';
import { PARAMS_8MV2_D } from '../expandV6To8';
import { createNetForFeatureSet8x8, encodeStateForNet8x8, FEATURE_SET_8X8_DIMS } from '../featureSets8x8';
import { SizedMlpValueNetwork } from '../mlpNetwork';
import type { MlpValueNetwork } from '../mlpNetwork';
import {
  buildEightByEightV2StartBot,
  canBotPlayOnBoard,
  createNetForBot,
  createNetForBotOnBoard,
  getBotBrainFormat,
  getBotFormatRating,
  getBotTags,
  getNextEightByEightV2Index,
} from '../labTournamentBots';
import type { LabTournamentBot } from '../labTournamentBots';
import {
  INPUT_DIM_8X8,
  isNativeNet8x8,
  isNet8x8V2,
  positionKey8x8,
  selectMoveNative8x8,
  selectMoveNative8x8Depth1,
} from '../eightByEightBrain';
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

// Egen LCG for tilfeldige vekter (deterministisk). Verdiene er små, som i startbotene.
let lcgState = 123456789;
function lcg(): number {
  lcgState = (lcgState * 1103515245 + 12345) % 2147483648;
  return lcgState / 2147483648;
}
function tilfeldigeVekter(antall: number): number[] {
  const out: number[] = new Array(antall);
  for (let i = 0; i < antall; i++) out[i] = (lcg() - 0.5) * 0.1;
  return out;
}

// 6MV2-kilde med tilfeldige vekter (170 113 verdier), inntakssett D, 6×6.
const src6 = mkBot({
  id: 'lab_6MV2-0',
  mTag: '6MV2-0',
  name: '6MV2-0 · test',
  brainFormat: '6x6',
  featureSet: 'D',
  searchDepth: 0,
  weights: { params: tilfeldigeVekter(PARAMS_6MV2_D) },
  initialLabElo: 100,
  ratingByFormat: {},
  gamesByFormat: {},
});
check('(a) kilde har 170113 vekter', src6.weights.params.length === 170113 && PARAMS_6MV2_D === 170113, String(src6.weights.params.length));

// (a) Startbot fra 6MV2
const v8 = buildEightByEightV2StartBot(src6, 0);
check('(a) id lab_8MV2-0', v8.id === 'lab_8MV2-0', v8.id);
check('(a) mTag 8MV2-0', v8.mTag === '8MV2-0', v8.mTag);
check('(a) featureSet D', v8.featureSet === 'D');
check('(a) brainFormat 8x8', v8.brainFormat === '8x8', String(v8.brainFormat));
check('(a) vektlengde 288385', v8.weights.params.length === 288385 && PARAMS_8MV2_D === 288385, String(v8.weights.params.length));
check('(a) 8x8-kilde og parent', v8.eightByEightSourceTag === '6MV2-0' && v8.eightByEightParentId === 'lab_6MV2-0');
check('(a) ny bot er ikke målt', v8.initialLabElo === 100 && Object.keys(v8.ratingByFormat ?? {}).length === 0);
check('(a) ny bot har ingen 8×8-rating', getBotFormatRating(v8, '8x8') === null);

const net8 = createNetForBot(v8) as unknown as MlpValueNetwork;
check('(a) createNetForBot gir inputDim 2122', net8.inputDim === 2122 && net8.inputDim === FEATURE_SET_8X8_DIMS.D, String(net8.inputDim));
check('(a) nettet har featureSet D', net8.featureSet === 'D');
check('(a) isNet8x8V2 på nettet', isNet8x8V2(net8));
check('(a) isNativeNet8x8 på nettet', isNativeNet8x8(net8));

// Feil vektlengde kaster norsk feil
const feilLengde = kastet(() => createNetForBot({ ...v8, weights: { params: v8.weights.params.slice(0, 1000) } } as LabTournamentBot));
check('(a) feil vektlengde kaster', feilLengde !== null, feilLengde ?? 'ingen feil');
// 6MV2-vekter (170113) på 8MV2-bot kaster
const feilKilde = kastet(() => createNetForBot({ ...v8, weights: src6.weights } as LabTournamentBot));
check('(a) 6MV2-vekter på 8MV2-bot kaster', feilKilde !== null, feilKilde ?? 'ingen feil');
// Startbot fra bot uten 6MV2-inntakssett kaster
const utenSett = kastet(() => buildEightByEightV2StartBot(mkBot({ mTag: '6M0', brainFormat: '6x6', weights: src6.weights }), 0));
check('(a) startbot fra 6×6-bot uten featureSet kaster', utenSett !== null, utenSett ?? 'ingen feil');
const fraSimpelt = kastet(() => buildEightByEightV2StartBot(mkBot({ mTag: 'M26', brainFormat: undefined, featureSet: 'D', weights: src6.weights }), 0));
check('(a) startbot fra 5MV2-bot kaster', fraSimpelt !== null, fraSimpelt ?? 'ingen feil');
const fraSetA = kastet(() => buildEightByEightV2StartBot(mkBot({ mTag: '6MV2-9', brainFormat: '6x6', featureSet: 'A', weights: src6.weights }), 0));
check('(a) startbot fra inntakssett A kaster', fraSetA !== null, fraSetA ?? 'ingen feil');
const fraAnnen = kastet(() => buildEightByEightV2StartBot(mkBot({ mTag: '8M0', brainFormat: '8x8', weights: src6.weights }), 0));
check('(a) startbot fra 8×8-bot kaster', fraAnnen !== null, fraAnnen ?? 'ingen feil');

// (b) Brett og tagger
check('(b) canBotPlayOnBoard 8x8 D0', canBotPlayOnBoard(v8, '8x8', 0) === true);
check('(b) canBotPlayOnBoard 8x8 D1', canBotPlayOnBoard(v8, '8x8', 1) === true);
check('(b) canBotPlayOnBoard 5x5 false', canBotPlayOnBoard(v8, '5x5') === false);
check('(b) canBotPlayOnBoard 6x6 false', canBotPlayOnBoard(v8, '6x6') === false);
check('(b) getBotTags 8MV2', getBotTags(v8).brain === '8MV2', getBotTags(v8).brain);
check('(b) getBotTags 6MV2 fortsatt 6MV2', getBotTags(src6).brain === '6MV2', getBotTags(src6).brain);
const bot8M = mkBot({ id: 'lab_8M0', mTag: '8M0', brainFormat: '8x8', weights: { params: [] } });
check('(b) getBotTags 8M', getBotTags(bot8M).brain === '8M', getBotTags(bot8M).brain);
check('(b) getBotBrainFormat 8MV2 er 8x8', getBotBrainFormat(v8) === '8x8');
check('(b) getNextEightByEightV2Index([]) = 0', getNextEightByEightV2Index([]) === 0);
check('(b) getNextEightByEightV2Index([8MV2-0]) = 1', getNextEightByEightV2Index([v8]) === 1);
check('(b) getNextEightByEightV2Index ignorerer 8M og 6MV2', getNextEightByEightV2Index([bot8M, src6]) === 0);

// Nett per brett: 8MV2 bare på 8×8
const netBord = createNetForBotOnBoard(v8, '8x8') as unknown as { inputDim: number };
check('(b) createNetForBotOnBoard 8MV2 på 8x8 gir 2122 inntak', netBord.inputDim === 2122, String(netBord.inputDim));
const kast5 = kastet(() => createNetForBotOnBoard(v8, '5x5'));
const kast6 = kastet(() => createNetForBotOnBoard(v8, '6x6'));
check('(b) createNetForBotOnBoard 8MV2 på 5x5 kaster', kast5 !== null, kast5 ?? 'ingen feil');
check('(b) createNetForBotOnBoard 8MV2 på 6x6 kaster', kast6 !== null, kast6 ?? 'ingen feil');

// Filter og D1 for 8MV2
const row8v2: BotListRow = { key: 'lab:lab_8MV2-0', label: '8MV2-0-D0 · test', isKids: false, brainFormat: '8x8', searchDepth: 0, featureSet: 'D' };
const row8v2D1: BotListRow = { ...row8v2, key: 'lab:lab_8MV2-0__D1', label: '8MV2-0-D1 · test', searchDepth: 1 };
const row8M: BotListRow = { key: 'lab:lab_8M0', label: '8M0-D0 · test', isKids: false, brainFormat: '8x8', searchDepth: 0 };
const row6v2: BotListRow = { key: 'lab:lab_6MV2-0', label: '6MV2-0 · test', isKids: false, brainFormat: '6x6', searchDepth: 0, featureSet: 'D' };
check('(b) brainTagOf 8MV2', brainTagOf(row8v2) === '8MV2', brainTagOf(row8v2));
check('(b) brainTagOf 8M fortsatt 8M (skjult fra 8MV2)', brainTagOf(row8M) === '8M', brainTagOf(row8M));
check('(b) brainTagOf 6MV2 fortsatt 6MV2', brainTagOf(row6v2) === '6MV2', brainTagOf(row6v2));
check('(b) BRAIN_FILTER_TAGS har 8MV2', BRAIN_FILTER_TAGS.includes('8MV2'));
const tellinger = countByBrain([row8v2, row8v2D1, row8M, row6v2]);
check('(b) countByBrain teller 8MV2 og 8M hver for seg', tellinger['8MV2'] === 2 && tellinger['8M'] === 1, JSON.stringify(tellinger));
check('(b) canPlayD1 8MV2 på 8x8 true', canPlayD1(row8v2, '8x8') === true);
check('(b) canPlayD1 8MV2 på 6x6 false', canPlayD1(row8v2, '6x6') === false);
const d1Liste = filterByDepth([row8v2, row8v2D1, row8M], 1, '8x8');
check('(b) D1-filter på 8x8 viser 8MV2-D1-raden', d1Liste.some((r) => r.key === row8v2D1.key));
check('(b) D0-filter viser 8MV2 med D0', filterByDepth([row8v2, row8v2D1], 0, '8x8').some((r) => r.key === row8v2.key));

// (c) Velgeren i startstilling: D0 og D1 gir lovlige trekk
const startStilling = new Chess();
const lovlige = new Set(startStilling.moves());
const tempInput = new Float32Array(Math.max(INPUT_DIM_8X8, FEATURE_SET_8X8_DIMS.D));
const rep = new Map<string, number>([[positionKey8x8(startStilling), 1]]);
const tid0 = Date.now();
const sel0 = selectMoveNative8x8(startStilling, net8, new SeededRandom(11), tempInput, 0, rep, encodeStateForNet8x8);
const ms0 = Date.now() - tid0;
check('(c) selectMoveNative8x8 (D0) gir lovlig trekk i startstillingen', lovlige.has(sel0.san), `${sel0.san} (${ms0} ms)`);
check('(c) D0 gir 20 vurderte trekk', sel0.allEvaluations.length === 20, String(sel0.allEvaluations.length));

const startD1 = new Chess();
const repD1 = new Map<string, number>([[positionKey8x8(startD1), 1]]);
const tid1 = Date.now();
const sel1 = selectMoveNative8x8Depth1(startD1, net8, new SeededRandom(12), tempInput, 0, repD1, encodeStateForNet8x8);
const ms1 = Date.now() - tid1;
check('(c) selectMoveNative8x8Depth1 (D1) gir lovlig trekk i startstillingen', lovlige.has(sel1.san), `${sel1.san} (${ms1} ms)`);
// Uten koder kaster 8MV2-velgeren en norsk feil (koderen kommer fra featureSets8x8 hos kalleren)
const utenKoder = kastet(() => selectMoveNative8x8(new Chess(), net8, new SeededRandom(13), tempInput, 0, new Map()));
check('(c) 8MV2 uten koder kaster norsk feil', utenKoder !== null && utenKoder.includes('krever koderen'), utenKoder ?? 'ingen feil');

// (d) Ett kort parti 8MV2 mot 8MV2 på 8×8, og avvisning av 8MV2 på 6×6
let partiFeil: string | null = null;
let partiResultat = '';
try {
  const res = playOneGame({
    board: '8x8',
    whiteNet: net8 as never,
    blackNet: net8 as never,
    whiteDepth: 0,
    blackDepth: 0,
    rng: new SeededRandom(7777),
    tempInput: new Float32Array(FEATURE_SET_8X8_DIMS.D),
    tieBreakNoise: 0.015,
    maxPlies: 6,
    recordMoves: false,
  } as never);
  partiResultat = `resultat ${res.result}`;
} catch (e) {
  partiFeil = e instanceof Error ? e.message : String(e);
}
check('(d) kort parti 8MV2 mot 8MV2 på 8×8 uten feil', partiFeil === null, partiFeil ?? partiResultat);
const avvist6 = kastet(() =>
  playOneGame({
    board: '6x6',
    whiteNet: net8 as never,
    blackNet: net8 as never,
    whiteDepth: 0,
    blackDepth: 0,
    rng: new SeededRandom(1),
    tempInput: new Float32Array(FEATURE_SET_8X8_DIMS.D),
    tieBreakNoise: 0,
    maxPlies: 2,
    recordMoves: false,
  } as never)
);
check('(d) 8MV2 på 6×6 avvises i playOneGame', avvist6 !== null, avvist6 ?? 'ingen feil');

// (e) Eksisterende 842-hjerne går fortsatt den native veien
const net842 = new SizedMlpValueNetwork(INPUT_DIM_8X8, new SeededRandom(99)) as unknown as MlpValueNetwork;
check('(e) 842-nett er native 8×8', isNativeNet8x8(net842) && !isNet8x8V2(net842));
const sel842 = selectMoveNative8x8(new Chess(), net842, new SeededRandom(5), new Float32Array(INPUT_DIM_8X8), 0, new Map([[positionKey8x8(new Chess()), 1]]));
check('(e) selectMoveNative8x8 på 842-nett gir lovlig trekk', lovlige.has(sel842.san), sel842.san);
const net5x5 = new SizedMlpValueNetwork(335, new SeededRandom(3)) as unknown as MlpValueNetwork;
check('(e) 335-nett er ikke native 8×8', !isNativeNet8x8(net5x5));

// (f) Visningsnavn
check('(f) displayBotTag 8MV2-3 uendret', displayBotTag('8MV2-3') === '8MV2-3', displayBotTag('8MV2-3'));
check('(f) displayBotTag 8MV2-3-D1 uendret', displayBotTag('8MV2-3-D1') === '8MV2-3-D1', displayBotTag('8MV2-3-D1'));
check('(f) displayBotName 8MV2-0 · Navn uendret', displayBotName('8MV2-0 · Navn') === '8MV2-0 · Navn', displayBotName('8MV2-0 · Navn'));
check('(f) prefix5M 8MV2 og 6MV2 i samme tekst', prefix5M('8MV2-0 (fra 6MV2-3)') === '8MV2-0 (fra 6MV2-3)', prefix5M('8MV2-0 (fra 6MV2-3)'));
check('(f) displayBotTag 8M8 uendret', displayBotTag('8M8') === '8M8', displayBotTag('8M8'));
check('(f) displayBotTag 5MV2-regel MV2-3 → 5MV2-3', displayBotTag('MV2-3') === '5MV2-3', displayBotTag('MV2-3'));

console.log(failures === 0 ? 'ALLE TESTER OK' : `FEIL: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
