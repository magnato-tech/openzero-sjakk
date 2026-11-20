/**
 * Tester for 5MV2-botter (inntakssett A–D) i botmodellen og visningsnavn.
 * Kjøres med: npx tsx src/neuralLab/tests/botModelV2.test.mts
 *
 * (a) 5MV2-lab (sett A, prefiks 'MV2-'): bot, id, featureSet, rating, nett, feil lengde, brett, tagger, dybde og kandidat.
 * (b) Vanlig K-lab: bot uten featureSet, tag 5M, createNetForBot som før.
 * (c) Visningsnavn: nye 5MV2-navn og eksisterende navn som skal være uendret.
 *
 * Exit-kode 1 ved feil.
 */

import process from 'node:process';
import { FiveByFiveTrainingLab, DEFAULT_HYPERPARAMETERS, DEFAULT_STOP_CONDITIONS } from '../trainerCore';
import { createNetForFeatureSet, encodeStateForNet } from '../featureSets5x5';
import { MlpValueNetwork } from '../mlpNetwork';
import { encodeStateToTensor, createInitial5x5State, generateLegalMoves, applyMove5x5 } from '../fiveByFiveEngine';
import type { State5x5 } from '../fiveByFiveEngine';
import { SeededRandom } from '../prng';
import {
  extractBotsFromLabCheckpoint,
  getBotFormatRating,
  createNetForBot,
  canBotPlayOnBoard,
  getBotTags,
  buildDepthVariantBot,
  UNMEASURED_START_RATING,
} from '../labTournamentBots';
import type { LabTournamentBot } from '../labTournamentBots';
import { prefix5M, displayBotTag, displayBotName } from '../botDisplayName';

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

/** Tilfeldige stillinger fra startstillingen, til sammen n stillinger. */
function tilfeldigeStillinger(n: number, seed: number): State5x5[] {
  const rng = new SeededRandom(seed);
  const out: State5x5[] = [];
  let state = createInitial5x5State();
  while (out.length < n) {
    const moves = generateLegalMoves(state);
    if (state.isTerminal || moves.length === 0) {
      state = createInitial5x5State();
      continue;
    }
    out.push(state);
    state = applyMove5x5(state, moves[rng.nextInt(moves.length)]);
  }
  return out;
}

// ===================== (a) 5MV2-lab =====================
const paramsV2 = { ...DEFAULT_HYPERPARAMETERS, decidedGamesPerBlock: 20 };
const labV2 = new FiveByFiveTrainingLab(7, paramsV2, DEFAULT_STOP_CONDITIONS, 'A', 'MV2-');
for (let i = 0; i < 200; i++) labV2.runSingleTrainingGame(false);

const ckptV2 = labV2.serializeCheckpoint();
const botsV2 = extractBotsFromLabCheckpoint(ckptV2);
const bot0 = botsV2.find((b) => b.mTag === 'MV2-0');
const expectedParamsA = createNetForFeatureSet('A').params.length;
const expectedParamsK = new MlpValueNetwork().params.length;

check('(a) det finnes en bot med mTag MV2-0', bot0 !== undefined, botsV2.map((b) => b.mTag).join(', '));

if (bot0) {
  check('(a) id er lab_MV2-0', bot0.id === 'lab_MV2-0', bot0.id);
  check('(a) featureSet er A', bot0.featureSet === 'A', String(bot0.featureSet));
  check(
    '(a) initialLabElo er UNMEASURED_START_RATING',
    bot0.initialLabElo === UNMEASURED_START_RATING,
    String(bot0.initialLabElo)
  );
  check(
    '(a) getBotFormatRating(bot, 5x5) er null (0 partier)',
    getBotFormatRating(bot0, '5x5') === null,
    String(getBotFormatRating(bot0, '5x5'))
  );
}

const alleV2 = botsV2.filter((b) => b.featureSet !== undefined);
check('(a) alle V2-botene finnes (minst en)', alleV2.length > 0, `${alleV2.length} stk`);
check(
  '(a) alle V2-botene har vektlengde for inntak 385',
  alleV2.length > 0 && alleV2.every((b) => b.weights.params.length === expectedParamsA),
  `forventet ${expectedParamsA}, fikk ${alleV2.map((b) => b.weights.params.length).join('/')}`
);
check('(a) 385-vektlengden skiller seg fra 335-nettet', expectedParamsA !== expectedParamsK);

if (bot0) {
  const botNet = createNetForBot(bot0);
  check('(a) createNetForBot gir nett med inputDim 385', botNet.inputDim === 385, String(botNet.inputDim));

  const refNet = createNetForFeatureSet('A');
  refNet.restoreWeights(labV2.references[0].weights);
  const stillinger = tilfeldigeStillinger(50, 99);
  const bufBot = new Float32Array(835);
  const bufRef = new Float32Array(835);
  let likeVerdier = true;
  let avvik = '';
  for (const s of stillinger) {
    encodeStateForNet(s, botNet, bufBot);
    encodeStateForNet(s, refNet, bufRef);
    const v1 = botNet.forward(bufBot);
    const v2 = refNet.forward(bufRef);
    if (v1 !== v2) {
      likeVerdier = false;
      avvik = `${v1} != ${v2}`;
      break;
    }
  }
  check('(a) createNetForBot gir samme verdi som lab-referansenettet på 50 stillinger', likeVerdier, avvik);

  const forkortet: LabTournamentBot = { ...bot0, weights: { params: bot0.weights.params.slice(0, -1) } };
  const feilLengde = kastet(() => createNetForBot(forkortet));
  check('(a) feil vektlengde kaster ved createNetForBot', feilLengde !== null, feilLengde ?? 'ingen feil');

  check('(a) canBotPlayOnBoard(bot, 6x6) er false', canBotPlayOnBoard(bot0, '6x6') === false);
  check('(a) canBotPlayOnBoard(bot, 5x5) er true (D0)', canBotPlayOnBoard(bot0, '5x5', 0) === true);
  check('(a) canBotPlayOnBoard(bot, 5x5) er true (D1)', canBotPlayOnBoard(bot0, '5x5', 1) === true);
  check('(a) canBotPlayOnBoard(bot, 8x8) er false', canBotPlayOnBoard(bot0, '8x8') === false);

  const tags = getBotTags(bot0);
  check("(a) getBotTags(bot).brain er '5MV2'", tags.brain === '5MV2', tags.brain);

  const d1 = buildDepthVariantBot(bot0, 1);
  check('(a) buildDepthVariantBot beholder featureSet', d1.featureSet === 'A', String(d1.featureSet));
  check(
    '(a) buildDepthVariantBot beholder vektlengde',
    d1.weights.params.length === expectedParamsA,
    String(d1.weights.params.length)
  );
  check('(a) D1-varianten har samme nettinndata (385)', createNetForBot(d1).inputDim === 385);
}

const kand = botsV2.find((b) => b.id === 'lab_kandidat_V2');
if (kand) {
  check("(a) kandidat-boten har id 'lab_kandidat_V2'", kand.id === 'lab_kandidat_V2', kand.id);
  check('(a) kandidat-boten har featureSet A', kand.featureSet === 'A');
} else {
  console.log('    (kandidat-sjekk hoppet over: ingen aktiv kandidat med optimizerSteps > 0 i dette sjekkpunktet)');
}

// ===================== (b) Vanlig K-lab =====================
const labK = new FiveByFiveTrainingLab(7, paramsV2, DEFAULT_STOP_CONDITIONS);
for (let i = 0; i < 40; i++) labK.runSingleTrainingGame(false);
const botsK = extractBotsFromLabCheckpoint(labK.serializeCheckpoint());
const k0 = botsK.find((b) => b.mTag === 'M0');

check('(b) det finnes en vanlig bot M0', k0 !== undefined);
if (k0) {
  check('(b) vanlig bot har ikke featureSet', k0.featureSet === undefined, String(k0.featureSet));
  check("(b) vanlig bot har tag '5M'", getBotTags(k0).brain === '5M', getBotTags(k0).brain);
  check('(b) vanlig bot kan spille på 6x6 med D0', canBotPlayOnBoard(k0, '6x6', 0));
  const kNet = createNetForBot(k0);
  check('(b) createNetForBot gir 335-nett', kNet.inputDim === 335, String(kNet.inputDim));
  const refK = new MlpValueNetwork();
  refK.restoreWeights(labK.references[0].weights);
  const buf = new Float32Array(835);
  let likK = true;
  for (const s of tilfeldigeStillinger(20, 5)) {
    encodeStateForNet(s, kNet, buf);
    const a = kNet.forward(buf);
    encodeStateToTensor(s, buf, 0);
    const b = refK.forward(buf);
    if (a !== b) {
      likK = false;
      break;
    }
  }
  check('(b) createNetForBot gir samme verdi som vanlig nett', likK);
}

// ===================== (c) Visningsnavn =====================
const eksempler: [string, string][] = [
  // Nye 5MV2-navn
  ['MV2-3', '5MV2-3'],
  ['MV2-3-D1', '5MV2-3-D1'],
  ['MV2-3-Kand', '5MV2-3-Kand'],
  ['MV2-3 · Frossen generasjon (60% mot MV2-2)', '5MV2-3 · Frossen generasjon (60% mot 5MV2-2)'],
  ['MV2-0 · Startmodell (Steg 0)', '5MV2-0 · Startmodell (Steg 0)'],
  // Eksisterende navn som må være uendret (5M-tillegget er uendret)
  ['M21', '5M21'],
  ['M5-D1', '5M5-D1'],
  ['M26-D0', '5M26-D0'],
  ['M22.1', '5M22.1'],
  ['M21.1', '5M21.1'],
  ['M21.2', '5M21.2'],
  ['M23-Kand', '5M23-Kand'],
  ['M0 · Startmodell (Steg 0)', '5M0 · Startmodell (Steg 0)'],
  ['M3 · Frossen generasjon (60% mot M2)', '5M3 · Frossen generasjon (60% mot 5M2)'],
  ['mot M25', 'mot 5M25'],
  ['Monrad M9', 'Monrad 5M9'],
  ['M12-D1', '5M12-D1'],
  ['6M3', '6M3'],
  ['6M8', '6M8'],
  ['6M3-D1', '6M3-D1'],
  ['8M2', '8M2'],
  ['8M20', '8M20'],
  ['Mester', 'Mester'],
  ['Zero v0.1', 'Zero v0.1'],
  ['5M21', '5M21'],
  ['M', 'M'],
  ['M-D1', 'M-D1'],
  ['MV2-', 'MV2-'],
  ['lab_M26', 'lab_5M26'],
];

for (const [inn, ut] of eksempler) {
  const p = prefix5M(inn);
  check(`(c) prefix5M('${inn}')`, p === ut, `fikk '${p}'`);
}
check("(c) displayBotTag('MV2-3') = '5MV2-3'", displayBotTag('MV2-3') === '5MV2-3');
check("(c) displayBotTag('MV2-3-D1') = '5MV2-3-D1'", displayBotTag('MV2-3-D1') === '5MV2-3-D1');
check("(c) displayBotTag('MV2-3-Kand') = '5MV2-3-Kand'", displayBotTag('MV2-3-Kand') === '5MV2-3-Kand');
check("(c) displayBotTag('M21') = '5M21'", displayBotTag('M21') === '5M21');
check("(c) displayBotTag('6M3') = '6M3'", displayBotTag('6M3') === '6M3');
check(
  '(c) displayBotName med MV2-3-navn',
  displayBotName('MV2-3 · Frossen generasjon (60% mot MV2-2)') === '5MV2-3 · Frossen generasjon (60% mot 5MV2-2)'
);
check("(c) displayBotName('M21 · Startmodell') = '5M21 · Startmodell'", displayBotName('M21 · Startmodell') === '5M21 · Startmodell');

if (failures > 0) {
  console.log(`\nFEIL: ${failures} kontroll(er) feilet.`);
  process.exit(1);
}
console.log('\nOK: alle kontroller bestått.');
