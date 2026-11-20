/**
 * Tester for oppsett av 5×5-laben (dagens 5M og 5MV2) og startbot-filter.
 * Kjøres med: npx tsx src/neuralLab/tests/labSetupV2.test.mts
 *
 * (a) Sjekkpunkt uten featureSet/refIdPrefix gir lab med sett K og prefiks M.
 * (b) Sjekkpunkt med sett D og prefiks MV2- gir lab med disse, og restoreCheckpoint går.
 * (c) Startbot-filter: K-lab ser bare botter uten featureSet, D-lab bare botter med D.
 * (d) En lab med feil sett avviser sjekkpunktet (restoreCheckpoint kaster).
 *
 * Exit-kode 1 ved feil.
 */

import process from 'node:process';
import {
  FiveByFiveTrainingLab,
  DEFAULT_HYPERPARAMETERS,
  DEFAULT_STOP_CONDITIONS,
} from '../trainerCore';
import {
  labSetupFromCheckpoint,
  labFromCheckpoint,
  createLabForSetup,
  startBotFilter,
  labSetupLabel,
  labStartModelRefId,
  LAB_SETUP_5M,
  LAB_DESIGN_OPTIONS,
  isV2LabSetup,
} from '../labSetup';

let failures = 0;
function check(navn: string, ok: boolean, detalj: string = ''): void {
  console.log(`${ok ? 'OK  ' : 'FEIL'} ${navn}${detalj ? ` (${detalj})` : ''}`);
  if (!ok) failures++;
}

function kastet(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

const params = { ...DEFAULT_HYPERPARAMETERS, decidedGamesPerBlock: 20 };

// (a) Vanlig 5M-sjekkpunkt: ingen av feltene skal være satt
const k = new FiveByFiveTrainingLab(7, params, DEFAULT_STOP_CONDITIONS);
const kCkpt = k.serializeCheckpoint(1000);
check('5M-sjekkpunkt har ikke featureSet-feltet', kCkpt.featureSet === undefined);
check('5M-sjekkpunkt har ikke refIdPrefix-feltet', kCkpt.refIdPrefix === undefined);
const kSetup = labSetupFromCheckpoint(kCkpt);
check('5M-sjekkpunkt gir sett K og prefiks M', kSetup.featureSet === 'K' && kSetup.refIdPrefix === 'M');
const kLab = labFromCheckpoint(kCkpt);
check('labFromCheckpoint gir K-lab med prefiks M', kLab.featureSet === 'K' && kLab.refIdPrefix === 'M');
check('K-lab startmodell heter M0', kLab.getActiveReference().refId === 'M0');
check('LAB_SETUP_5M er K og M', LAB_SETUP_5M.featureSet === 'K' && LAB_SETUP_5M.refIdPrefix === 'M');
check('Dagens (5M) er første valg i dialogen', LAB_DESIGN_OPTIONS[0].setup.featureSet === 'K');
check('5M er ikke V2', !isV2LabSetup(LAB_SETUP_5M));
check('etikett for 5M', labSetupLabel(LAB_SETUP_5M) === 'Dagens (5M)');

// (b) 5MV2 sett D med prefiks MV2-
const d = createLabForSetup(7, params, DEFAULT_STOP_CONDITIONS, { featureSet: 'D', refIdPrefix: 'MV2-' });
const dCkpt = d.serializeCheckpoint(1000);
check('5MV2-sjekkpunkt har featureSet D', dCkpt.featureSet === 'D');
check('5MV2-sjekkpunkt har refIdPrefix MV2-', dCkpt.refIdPrefix === 'MV2-');
const dSetup = labSetupFromCheckpoint(dCkpt);
check('5MV2-sjekkpunkt gir sett D og prefiks MV2-', dSetup.featureSet === 'D' && dSetup.refIdPrefix === 'MV2-');
const dLab = labFromCheckpoint(dCkpt);
check('labFromCheckpoint gir D-lab med prefiks MV2-', dLab.featureSet === 'D' && dLab.refIdPrefix === 'MV2-');
check('D-lab startmodell heter MV2-0', dLab.getActiveReference().refId === 'MV2-0');
check('startmodell-id for D er MV2-0', labStartModelRefId({ featureSet: 'D', refIdPrefix: 'MV2-' }) === 'MV2-0');
check('etikett for sett D', labSetupLabel({ featureSet: 'D', refIdPrefix: 'MV2-' }) === '5MV2 sett D');
check('D er V2', isV2LabSetup({ featureSet: 'D', refIdPrefix: 'MV2-' }));

// (c) Startbot-filter
const bots = [
  { id: 'lab_M3', name: 'M3' },
  { id: 'lab_M4', name: 'M4', featureSet: undefined },
  { id: 'lab_MV2-0', name: 'MV2-0', featureSet: 'D' as const },
  { id: 'lab_MV2-1', name: 'MV2-1', featureSet: 'A' as const },
  { id: 'lab_MV2-2', name: 'MV2-2', featureSet: 'D' as const },
];
const kBots = startBotFilter(bots, 'K').map((b) => b.id);
check('K-lab ser bare botter uten featureSet', kBots.join(',') === 'lab_M3,lab_M4', kBots.join(','));
const dBots = startBotFilter(bots, 'D').map((b) => b.id);
check('D-lab ser bare botter med D', dBots.join(',') === 'lab_MV2-0,lab_MV2-2', dBots.join(','));
const aBots = startBotFilter(bots, 'A').map((b) => b.id);
check('A-lab ser bare A-botter', aBots.join(',') === 'lab_MV2-1', aBots.join(','));

// (d) Feil sett avvises
const feilK = kastet(() => createLabForSetup(7, params, DEFAULT_STOP_CONDITIONS, { featureSet: 'K', refIdPrefix: 'M' }).restoreCheckpoint(dCkpt));
check('K-lab avviser D-sjekkpunkt', feilK !== null, feilK ?? '');
const feilD = kastet(() => createLabForSetup(7, params, DEFAULT_STOP_CONDITIONS, { featureSet: 'D', refIdPrefix: 'MV2-' }).restoreCheckpoint(kCkpt));
check('D-lab avviser 5M-sjekkpunkt', feilD !== null, feilD ?? '');
const feilPrefiks = kastet(() => createLabForSetup(7, params, DEFAULT_STOP_CONDITIONS, { featureSet: 'D', refIdPrefix: 'M' }).restoreCheckpoint(dCkpt));
check('D-lab med prefiks M avviser MV2-sjekkpunkt', feilPrefiks !== null, feilPrefiks ?? '');

console.log(failures === 0 ? '\nAlle tester OK' : `\n${failures} feil`);
process.exit(failures === 0 ? 0 : 1);
