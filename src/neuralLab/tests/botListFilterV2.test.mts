/**
 * Tester for hjernefilteret i src/neuralLab/botListFilter.ts med 5MV2-botter.
 * Kjøres med: npx tsx src/neuralLab/tests/botListFilterV2.test.mts
 *
 * (a) brainTagOf: 5M, 6M, 8M, Mine og 5MV2 (featureSet satt) gir riktige tagger.
 * (b) countByBrain: en 5MV2-rad telles som '5MV2' og ikke som '5M'. T2 telles som før.
 * (c) filterByBrain med {'5MV2'} gir bare V2-rader.
 * (d) Eksisterende tagger er uendret, og BRAIN_FILTER_TAGS inneholder 5MV2.
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import {
  BRAIN_FILTER_TAGS,
  brainTagOf,
  countByBrain,
  filterByBrain,
  type BotListRow,
} from '../../neuralLab/botListFilter';

let feil = 0;
function sjekk(navn: string, ok: boolean, detalj = ''): void {
  console.log(`${ok ? 'OK  ' : 'FEIL'} ${navn}${detalj ? ` (${detalj})` : ''}`);
  if (!ok) feil++;
}

function rad(
  key: string,
  label: string,
  over: Partial<BotListRow> = {}
): BotListRow {
  return {
    key,
    label,
    isKids: false,
    brainFormat: '5x5',
    searchDepth: 0,
    ...over,
  };
}

const rader: BotListRow[] = [
  rad('lab:M1', '5M1-D0 · Alfa', { brainFormat: '5x5' }),
  rad('lab:M2', '5M2-D1 · Beta', { brainFormat: '5x5', searchDepth: 1 }),
  rad('lab:6M0', '6M0-D0 · Gamma', { brainFormat: '6x6' }),
  rad('lab:8M0', '8M0-D0 · Delta', { brainFormat: '8x8' }),
  rad('lab:kids', '★ Barnebot', { isKids: true }),
  rad('lab:6M1T2', '6M1T2-D0 · Test', { brainFormat: '6x6' }),
  rad('lab:MV2-1', '5MV2-1 · V2-en', { brainFormat: '5x5', featureSet: 'A' }),
  rad('lab:MV2-2__D1', '5MV2-2-D1 · V2-to', { brainFormat: '5x5', featureSet: 'D', searchDepth: 1 }),
];

// (a) Tagger per rad
sjekk("brainTagOf 5M", brainTagOf(rader[0]) === '5M');
sjekk("brainTagOf 5M D1", brainTagOf(rader[1]) === '5M');
sjekk("brainTagOf 6M", brainTagOf(rader[2]) === '6M');
sjekk("brainTagOf 8M", brainTagOf(rader[3]) === '8M');
sjekk("brainTagOf Mine (barnebot)", brainTagOf(rader[4]) === 'Mine');
sjekk("brainTagOf T2-rad gir 6M (T2 er eget tillegg)", brainTagOf(rader[5]) === '6M');
sjekk("brainTagOf 5MV2 (featureSet A)", brainTagOf(rader[6]) === '5MV2');
sjekk("brainTagOf 5MV2 (featureSet D, D1)", brainTagOf(rader[7]) === '5MV2');
sjekk(
  "brainTagOf barnebot med featureSet er fortsatt Mine",
  brainTagOf({ isKids: true, brainFormat: '5x5', featureSet: 'A' }) === 'Mine'
);
sjekk("brainTagOf uten featureSet-felt er 5M", brainTagOf({ isKids: false, brainFormat: '5x5' }) === '5M');

// (b) Tellinger
const telling = countByBrain(rader);
sjekk('countByBrain 5M = 2', telling['5M'] === 2, `fikk ${telling['5M']}`);
sjekk('countByBrain 5MV2 = 2', telling['5MV2'] === 2, `fikk ${telling['5MV2']}`);
sjekk('countByBrain 6M = 2 (6M0 og 6M1T2)', telling['6M'] === 2, `fikk ${telling['6M']}`);
sjekk('countByBrain 8M = 1', telling['8M'] === 1, `fikk ${telling['8M']}`);
sjekk('countByBrain Mine = 1', telling.Mine === 1, `fikk ${telling.Mine}`);
sjekk('countByBrain T2 = 1', telling.T2 === 1, `fikk ${telling.T2}`);

// (c) Filter
const bareV2 = filterByBrain(rader, new Set(['5MV2']));
sjekk(
  'filterByBrain {5MV2} gir bare V2-rader',
  bareV2.length === 2 && bareV2.every((r) => r.featureSet !== undefined),
  `fikk ${bareV2.map((r) => r.key).join(', ')}`
);
sjekk(
  'filterByBrain {5M} inneholder ikke V2-rader',
  filterByBrain(rader, new Set(['5M'])).every((r) => r.featureSet === undefined) &&
    filterByBrain(rader, new Set(['5M'])).length === 2
);
sjekk(
  'filterByBrain {5M, 5MV2} gir fire rader (eller-logikk)',
  filterByBrain(rader, new Set(['5M', '5MV2'])).length === 4
);
sjekk(
  'filterByBrain {T2} gir T2-raden',
  filterByBrain(rader, new Set(['T2'])).length === 1 &&
    filterByBrain(rader, new Set(['T2']))[0].key === 'lab:6M1T2'
);
sjekk('filterByBrain tom mengde gir alle', filterByBrain(rader, new Set()).length === rader.length);

// (d) Eksisterende tagger uendret og 5MV2 er med i listen
sjekk(
  'BRAIN_FILTER_TAGS har 5MV2, 6MV2, 8MV2 og beholder de andre',
  ['5M', '5MV2', '6M', '6MV2', '8M', '8MV2', 'Mine', 'T2'].every((t) => BRAIN_FILTER_TAGS.includes(t as never)) &&
    BRAIN_FILTER_TAGS.length === 8,
  BRAIN_FILTER_TAGS.join(' ')
);
sjekk(
  'countByBrain har alle nøklene',
  Object.keys(telling).sort().join(',') === ['5M', '5MV2', '6M', '6MV2', '8M', '8MV2', 'Mine', 'T2'].sort().join(',')
);

if (feil > 0) {
  console.log(`\n${feil} feil`);
  process.exit(1);
}
console.log('\nAlle tester OK');
