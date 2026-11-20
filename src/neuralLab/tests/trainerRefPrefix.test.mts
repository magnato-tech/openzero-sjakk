/**
 * Tester for navneprefiks (refIdPrefix) i 5×5-treneren (5MV2).
 * Kjøres med: npx tsx src/neuralLab/tests/trainerRefPrefix.test.mts
 *
 * (a) Lab med inntakssett A og prefiks 'MV2-' gir referanser som heter MV2-0, MV2-1, MV2-2 ... (ingen vanlig M<n>).
 * (b) Sjekkpunktet har refIdPrefix 'MV2-' og featureSet 'A'.
 * (c) Ny lab med samme sett og prefiks gjenoppretter sjekkpunktet med samme vekter.
 * (d) En vanlig K-lab og en A-lab med prefiks 'M' avviser sjekkpunktet.
 * (e) En vanlig K-lab sitt sjekkpunkt har IKKE feltet refIdPrefix.
 *
 * Exit-kode 1 ved feil.
 */

import process from 'node:process';
import { FiveByFiveTrainingLab, DEFAULT_HYPERPARAMETERS, DEFAULT_STOP_CONDITIONS } from '../trainerCore';

let failures = 0;
function check(navn: string, ok: boolean, detalj: string = ''): void {
  console.log(`${ok ? 'OK  ' : 'FEIL'} ${navn}${detalj ? ` (${detalj})` : ''}`);
  if (!ok) failures++;
}

function lagLab(featureSet: 'K' | 'A', prefix?: string): FiveByFiveTrainingLab {
  const params = { ...DEFAULT_HYPERPARAMETERS, decidedGamesPerBlock: 20 };
  return prefix === undefined
    ? new FiveByFiveTrainingLab(7, params, DEFAULT_STOP_CONDITIONS, featureSet)
    : new FiveByFiveTrainingLab(7, params, DEFAULT_STOP_CONDITIONS, featureSet, prefix);
}

function kastet(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

// --- MV2-lab: 300 treningspartier ---
const lab = lagLab('A', 'MV2-');
for (let i = 0; i < 300; i++) lab.runSingleTrainingGame(false);

const refIds = lab.references.map((r) => r.refId);
const forste = lab.references[0];
check('første referanse er MV2-0 og startmodell', forste?.refId === 'MV2-0' && forste?.isStartModel === true, refIds.join(', '));

const alleMV2 = refIds.every((id, i) => id === `MV2-${i}`);
check('referansene er MV2-0, MV2-1, MV2-2 ... i rekkefølge', alleMV2, refIds.join(', '));

const ingenVanlige = refIds.every((id) => id.startsWith('MV2-'));
check('ingen refId er vanlig M<n> (alle starter med MV2-)', ingenVanlige);

const ckpt = lab.serializeCheckpoint();
check('sjekkpunkt har refIdPrefix = MV2-', ckpt.refIdPrefix === 'MV2-', String(ckpt.refIdPrefix));
check('sjekkpunkt har featureSet = A', ckpt.featureSet === 'A', String(ckpt.featureSet));

// --- Gjenoppretting i ny lab med samme sett og prefiks ---
const ny = lagLab('A', 'MV2-');
const feilGjen = kastet(() => ny.restoreCheckpoint(ckpt));
check('ny MV2-lab (A) kan restoreCheckpoint', feilGjen === null, feilGjen ?? '');
const likeVekter =
  feilGjen === null && ny.candidate.onlineNet.getWeightsChecksum() === lab.candidate.onlineNet.getWeightsChecksum();
check('gjenopprettet lab har samme vekter', likeVekter);
check('gjenopprettet refId-liste er lik', ny.references.map((r) => r.refId).join(',') === refIds.join(','));

// --- Feil lab-type skal avvise sjekkpunktet ---
const feilK = kastet(() => lagLab('K').restoreCheckpoint(ckpt));
check('vanlig K-lab kaster ved restoreCheckpoint', feilK !== null, feilK ?? 'ingen feil');

const feilMPrefiks = kastet(() => lagLab('A').restoreCheckpoint(ckpt));
check('A-lab med prefiks M kaster ved restoreCheckpoint', feilMPrefiks !== null, feilMPrefiks ?? 'ingen feil');

// --- Vanlig K/M-lab: sjekkpunkt uten refIdPrefix ---
const vanlig = lagLab('K');
vanlig.runSingleTrainingGame(false);
const vanligCkpt = vanlig.serializeCheckpoint();
check('vanlig K/M-lab har refId M0 som startmodell', vanlig.references[0]?.refId === 'M0');
check('vanlig K/M-sjekkpunkt har IKKE feltet refIdPrefix', !('refIdPrefix' in vanligCkpt));

if (failures > 0) {
  console.log(`\nFEIL: ${failures} kontroll(er) feilet.`);
  process.exit(1);
}
console.log('\nOK: alle kontroller bestått.');
