// Test av ratingstigen for 8×8 (planShelf8x8). Kjøres med npx tsx.
import { planShelf8x8 } from '../../services/avachessBrainExport8MV2.ts';
import { PARAMS_8MV2_D } from '../expandV6To8.ts';
import { TOTAL_PARAMS_8X8 } from '../eightByEightBrain.ts';

let fails = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { fails++; console.log('FEIL:', name); }
};

const zeros = (n: number) => new Array<number>(n).fill(0);

// 8M: vanlig inntak (ingen featureSet). 8MV2: featureSet D.
const mk8M = (id: string, over: any = {}): any => ({
  id, mTag: id, generationIndex: 1, brainFormat: '8x8',
  weights: { params: zeros(TOTAL_PARAMS_8X8) }, ratingByFormat: { '8x8': 500 }, gamesByFormat: { '8x8': 40 },
  initialLabElo: 100, tournamentGamesPlayed: 0, ...over,
});
const mk8MV2 = (id: string, over: any = {}): any => ({
  id, mTag: id, generationIndex: 1, brainFormat: '8x8', featureSet: 'D',
  weights: { params: zeros(PARAMS_8MV2_D) }, ratingByFormat: { '8x8': 500 }, gamesByFormat: { '8x8': 40 },
  initialLabElo: 100, tournamentGamesPlayed: 0, ...over,
});
const mk5x5 = (id: string): any => ({
  id, mTag: id, generationIndex: 1, weights: { params: zeros(10) },
  ratingByFormat: { '5x5': 500 }, gamesByFormat: { '5x5': 40 }, initialLabElo: 500, tournamentGamesPlayed: 40,
});

// ---- 8M ----
const a = mk8M('a', { ratingByFormat: { '8x8': 417.4 }, gamesByFormat: { '8x8': 40 }, generationIndex: 1 });
const b = mk8M('b', { ratingByFormat: { '8x8': 418.2 }, gamesByFormat: { '8x8': 20 }, generationIndex: 2 });
const c = mk8M('c', { ratingByFormat: { '8x8': 655 }, gamesByFormat: { '8x8': 25 } });
const d = mk8M('d', { ratingByFormat: { '8x8': 50 }, gamesByFormat: { '8x8': 12 } });
const e = mk8M('e', { ratingByFormat: { '8x8': 2600 }, gamesByFormat: { '8x8': 15 } });
const f = mk8M('f', { ratingByFormat: {}, gamesByFormat: {} });
const g = mk8M('g', { ratingByFormat: { '8x8': 900 }, gamesByFormat: { '8x8': 5 } });
const h = mk8M('h', { searchDepth: 1, ratingByFormat: { '8x8': 900 }, gamesByFormat: { '8x8': 40 } });
const i = mk8M('i', { weights: { params: zeros(100) } });
const j = mk8MV2('j');
const k = mk5x5('k');

const plan = planShelf8x8([a, b, c, d, e, f, g, h, i, j, k], '8x8-m', 10);
const slots = plan.groups.map((x) => x.slot);

check('slot100 er none for 8×8', plan.slot100 === 'none');
check('plasser sortert stigende', slots.every((s, idx) => idx === 0 || slots[idx - 1] < s));
check('rundet partall: 417.4 og 418.2 går til 418', slots.includes(418) && !slots.includes(417));
check('655 går til 656', slots.includes(656));
check('rating 50 går til plass 100 (vanlig plass)', slots.includes(100));
check('rating 2600 begrenses til 2000', slots.includes(2000));

const g418 = plan.groups.find((x) => x.slot === 418);
check('to botter på plass 418 gir to kandidater', g418?.candidates.length === 2);
check('kandidater sortert: flest partier først', g418?.candidates[0].bot.id === 'a' && g418?.candidates[1].bot.id === 'b');
check('standardvalg er første kandidat', g418?.defaultBotId === 'a');
check('kandidat har rating, plass, partier og status', (() => {
  const cand = g418?.candidates[0];
  return !!cand && cand.rating === 417.4 && cand.slot === 418 && cand.games === 40 && cand.status === 'malt';
})());

const reasonOf = (id: string) => plan.excluded.find((x) => x.bot.id === id)?.reason ?? null;
check('ikke målt havner i excluded', (reasonOf('f') ?? '').startsWith('Ikke målt på 8×8'));
check('for få partier havner i excluded', (reasonOf('g') ?? '').startsWith('Under 10 ratingpartier på 8×8'));
check('D1 havner i excluded', (reasonOf('h') ?? '').includes('D1'));
check('feil vektlengde havner i excluded', (reasonOf('i') ?? '').includes('Vektene'));
check('annen familie (8MV2) havner i excluded', (reasonOf('j') ?? '').includes('Annen familie'));
check('5×5-bot havner i excluded', reasonOf('k') !== null);
check('ingen bot er både kandidat og utelatt', plan.groups.every((gr) => gr.candidates.every((cand) => !plan.excluded.some((x) => x.bot.id === cand.bot.id))));

// Krav til antall partier
const plan30 = planShelf8x8([a, b], '8x8-m', 30);
check('minGames 30: bot med 20 partier utelates', plan30.groups.length === 1 && plan30.groups[0].candidates.length === 1);
check('minGames 30: årsak nevner 30', (plan30.excluded[0]?.reason ?? '').includes('Under 30'));

// ---- 8MV2 ----
const v1 = mk8MV2('v1', { ratingByFormat: { '8x8': 417.4 }, gamesByFormat: { '8x8': 40 } });
const v2 = mk8MV2('v2', { ratingByFormat: { '8x8': 300 }, gamesByFormat: { '8x8': 12 } });
const v3 = mk8MV2('v3', { ratingByFormat: {}, gamesByFormat: {} });
const v4 = mk8MV2('v4', { searchDepth: 1, ratingByFormat: { '8x8': 600 }, gamesByFormat: { '8x8': 40 } });
const v5 = mk8MV2('v5', { weights: { params: zeros(100) } });
const plan2 = planShelf8x8([v1, v2, v3, v4, v5, a, c], '8x8-v2', 10);
check('8MV2: 8M-bot utelates som annen familie', (plan2.excluded.find((x) => x.bot.id === 'a')?.reason ?? '').includes('Annen familie'));
check('8MV2: riktig plass for 417.4', plan2.groups.some((x) => x.slot === 418 && x.candidates[0].bot.id === 'v1'));
check('8MV2: 300 ligger på plass 300', plan2.groups.some((x) => x.slot === 300));
check('8MV2: ikke målt utelates', (plan2.excluded.find((x) => x.bot.id === 'v3')?.reason ?? '').startsWith('Ikke målt'));
check('8MV2: 12 partier går med når minGames=10', plan2.groups.some((x) => x.candidates.some((cand) => cand.bot.id === 'v2')));
check('8MV2: D1 utelates', (plan2.excluded.find((x) => x.bot.id === 'v4')?.reason ?? '').includes('D1'));
check('8MV2: feil vektlengde utelates', (plan2.excluded.find((x) => x.bot.id === 'v5')?.reason ?? '').includes('Vektene'));
check('8MV2: D1-bot på rating 600 er ikke med på plass 600', !plan2.groups.some((x) => x.slot === 600));

// Plan for 8M skal ikke ta med 8MV2-botene
const plan8MOnly = planShelf8x8([v1, v2, a], '8x8-m', 10);
check('8M-plan: ingen 8MV2-bot blir kandidat', plan8MOnly.groups.every((gr) => gr.candidates.every((cand) => cand.bot.featureSet === undefined)));

console.log(fails === 0 ? 'ALLE TESTER OK' : `${fails} FEIL`);
process.exit(fails === 0 ? 0 : 1);
