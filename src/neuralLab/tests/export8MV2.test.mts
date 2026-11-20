// Test av eksportpakker for 8×8 (8M og 8MV2). Kjøres med npx tsx.
import {
  buildBrainPackage8x8, buildSingleBrainFile8x8, exportBlocker8x8, familyOfBot, ratingSlot8MV2, verifyBrainPackage8x8,
} from '../../services/avachessBrainExport8MV2.ts';
import { PARAMS_8MV2_D } from '../expandV6To8.ts';
import { TOTAL_PARAMS_8X8 } from '../eightByEightBrain.ts';

let fails = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { fails++; console.log('FEIL:', name); }
};

let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const mkParams = (n: number) => Array.from({ length: n }, () => (rnd() - 0.5) * 0.2);
const p2 = mkParams(PARAMS_8MV2_D);
const p1 = mkParams(TOTAL_PARAMS_8X8);

const mkV2 = (over: any = {}): any => ({
  id: 'lab_8MV2-1', mTag: '8MV2-1', generationIndex: 1, brainFormat: '8x8', featureSet: 'D',
  weights: { params: p2 }, ratingByFormat: { '8x8': 417.4 }, gamesByFormat: { '8x8': 40 }, initialLabElo: 100,
  tournamentGamesPlayed: 0, ...over,
});
const mkM = (over: any = {}): any => ({
  id: 'lab_8M3', mTag: '8M3', generationIndex: 3, brainFormat: '8x8',
  weights: { params: p1 }, ratingByFormat: { '8x8': 655 }, gamesByFormat: { '8x8': 25 }, initialLabElo: 100,
  tournamentGamesPlayed: 0, ...over,
});

check('rating rundes til partall og begrenses til 100–2000',
  ratingSlot8MV2(417.4) === 418 && ratingSlot8MV2(50) === 100 && ratingSlot8MV2(655) === 656 && ratingSlot8MV2(2600) === 2000);
check('familier', familyOfBot(mkV2()) === '8x8-v2' && familyOfBot(mkM()) === '8x8-m' && familyOfBot({ brainFormat: '5x5' } as any) === null);
check('målt 8MV2 kan eksporteres', exportBlocker8x8(mkV2()) === null);
check('målt 8M kan eksporteres', exportBlocker8x8(mkM()) === null);
check('uten rating stoppes', exportBlocker8x8(mkV2({ ratingByFormat: {}, gamesByFormat: {} })) !== null);
check('for få partier stoppes', exportBlocker8x8(mkM({ gamesByFormat: { '8x8': 3 } })) !== null);
check('feil vektlengde stoppes', exportBlocker8x8(mkV2({ weights: { params: p2.slice(0, 100) } })) !== null);
check('D1 stoppes', exportBlocker8x8(mkM({ searchDepth: 1 })) !== null);

for (const [name, bot, params, dim, count, family] of [
  ['8MV2', mkV2(), p2, 2122, 288385, '8x8-v2'],
  ['8M', mkM(), p1, 842, 124545, '8x8-m'],
] as const) {
  const pkg = await buildBrainPackage8x8(bot);
  check(`${name}: skjema`, pkg.schema === (family === '8x8-v2' ? 'openzero-brain.v2' : 'openzero-brain.v1') && pkg.board === (family === '8x8-v2' ? '8x8-v2' : '8x8') &&
    pkg.network.inputDim === dim && pkg.network.paramCount === count);
  check(`${name}: verifisering uten feil`, (await verifyBrainPackage8x8(pkg, params)).length === 0);
  const bad = { ...pkg, network: { ...pkg.network, sha256: '0'.repeat(64) } };
  check(`${name}: feil sha oppdages`, (await verifyBrainPackage8x8(bad as any, params)).length > 0);
  const file = await buildSingleBrainFile8x8(bot);
  check(`${name}: fil én linje, familien i filnavnet`,
    file.errors.length === 0 && file.text.trim().split('\n').length === 1 && file.filename.includes(family));
  const parsed = JSON.parse(file.text);
  check(`${name}: fil kan leses tilbake`, parsed.network.sha256 === pkg.network.sha256 && parsed.rating === pkg.rating);
}

console.log(fails === 0 ? 'ALLE TESTER OK' : `${fails} FEIL`);
process.exit(fails === 0 ? 0 : 1);
