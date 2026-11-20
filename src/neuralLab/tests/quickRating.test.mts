/**
 * Tester for Hurtigrating-estimatet i src/neuralLab/quickRating.ts.
 * Kjøres med: npx tsx src/neuralLab/tests/quickRating.test.mts
 *
 * (a) Tomme partier gir null.
 * (b) Symmetri: like score mot to symmetriske referanser (50 %) gir snittet av ratingene.
 * (c) Ett referanse med 75 % gir R + 400·log10(3).
 * (d) Flere referanser gir tall mellom de enkelte estimatene.
 * (e) Flere partier gir smalere intervall.
 * (f) 100 % score (og 0 %) gir et endelig tall.
 * (g) canSaveQuickRating: lagringsreglene og grunn-teksten.
 * (h) Referanselisten: parsing fra localStorage-tekst og utvalg av lagrede referanser.
 * (i) applyQuickRating endrer bare valgt bot og valgt brett.
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import {
  applyQuickRating,
  canSaveQuickRating,
  estimateRatingMle,
  parseQuickRefLists,
  QUICK_REFS_STORAGE_KEY,
  ratingDiffFromScore,
  selectStoredRefs,
} from '../../neuralLab/quickRating';
import type { LabTournamentBot } from '../../neuralLab/labTournamentBots';

let feil = 0;
function sjekk(navn: string, ok: boolean, detalj = ''): void {
  console.log(`${ok ? 'OK  ' : 'FEIL'} ${navn}${detalj ? ` (${detalj})` : ''}`);
  if (!ok) feil++;
}

const naer = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;

// (a) Ingen partier
sjekk('tom liste gir null', estimateRatingMle([]) === null);
sjekk('bare null-partier gir null', estimateRatingMle([{ rating: 1000, games: 0, points: 0 }]) === null);

// (b) Symmetri: 50 % mot 1000 og 1200 gir 1100
const sym = estimateRatingMle([
  { rating: 1000, games: 20, points: 10 },
  { rating: 1200, games: 20, points: 10 },
]);
sjekk('symmetri: 50 % mot 1000 og 1200 gir 1100', sym !== null && naer(sym.rating, 1100), sym ? sym.rating.toFixed(3) : 'null');

// Ett enkelt referanse med 50 % gir referansens egen rating
const enkel50 = estimateRatingMle([{ rating: 1000, games: 20, points: 10 }]);
sjekk('50 % mot én referanse gir referansens rating', enkel50 !== null && naer(enkel50.rating, 1000), enkel50 ? enkel50.rating.toFixed(3) : 'null');

// (c) 75 % mot 1000 gir 1000 + 400·log10(3)
const v75 = estimateRatingMle([{ rating: 1000, games: 20, points: 15 }]);
const forventet75 = 1000 + 400 * Math.log10(3);
sjekk(
  '75 % mot én referanse gir R + 400·log10(3)',
  v75 !== null && naer(v75.rating, forventet75, 0.01),
  v75 ? `${v75.rating.toFixed(3)} forventet ${forventet75.toFixed(3)}` : 'null'
);

// (d) Flere referanser gir tall mellom enkeltestimatene
const e1 = estimateRatingMle([{ rating: 1000, games: 20, points: 15 }])!.rating;
const e2 = estimateRatingMle([{ rating: 1200, games: 20, points: 10 }])!.rating;
const flere = estimateRatingMle([
  { rating: 1000, games: 20, points: 15 },
  { rating: 1200, games: 20, points: 10 },
])!;
const lav = Math.min(e1, e2);
const hoy = Math.max(e1, e2);
sjekk(
  'flere referanser gir tall mellom enkeltestimatene',
  flere.rating > lav && flere.rating < hoy,
  `${flere.rating.toFixed(2)} mellom ${lav.toFixed(2)} og ${hoy.toFixed(2)}`
);

// (e) Flere partier gir smalere intervall ved samme score
const faa = estimateRatingMle([{ rating: 1000, games: 20, points: 15 }])!;
const mange = estimateRatingMle([{ rating: 1000, games: 80, points: 60 }])!;
const bredde = (x: { low: number; high: number }) => x.high - x.low;
sjekk(
  'intervall krymper med flere partier',
  bredde(mange) < bredde(faa) && faa.low < faa.rating && faa.rating < faa.high,
  `20 partier ${bredde(faa).toFixed(1)}, 80 partier ${bredde(mange).toFixed(1)}`
);

// (f) 100 % og 0 % gir endelige tall
const full = estimateRatingMle([{ rating: 1000, games: 10, points: 10 }]);
const tom = estimateRatingMle([{ rating: 1000, games: 10, points: 0 }]);
sjekk(
  '100 % score gir endelig tall',
  full !== null && Number.isFinite(full.rating) && Number.isFinite(full.low) && Number.isFinite(full.high) && full.rating > 1000,
  full ? full.rating.toFixed(2) : 'null'
);
sjekk(
  '0 % score gir endelig tall',
  tom !== null && Number.isFinite(tom.rating) && tom.rating < 1000,
  tom ? tom.rating.toFixed(2) : 'null'
);

// ratingDiffFromScore: 50 % gir 0, 75 % gir 400·log10(3)
sjekk('ratingDiffFromScore 50 % gir 0', naer(ratingDiffFromScore(10, 20) ?? 99, 0));
sjekk('ratingDiffFromScore 75 % gir 400·log10(3)', naer(ratingDiffFromScore(15, 20) ?? 0, 400 * Math.log10(3)));
sjekk('ratingDiffFromScore uten partier gir null', ratingDiffFromScore(0, 0) === null);

// (g) canSaveQuickRating: grunn i rekkefølgen bot, dybde, partier, referanser
const alleOk = { games: 60, distinctRefs: 3, depthOk: true, isLabBot: true };
sjekk('lagring: 60 partier mot 3 referanser og riktig dybde er ok', canSaveQuickRating(alleOk).ok === true);
sjekk('lagring: ok gir tom grunn', canSaveQuickRating(alleOk).grunn === '');
sjekk('lagring: barnebot kan ikke lagres', canSaveQuickRating({ ...alleOk, isLabBot: false }).ok === false);
sjekk('lagring: feil dybde kan ikke lagres', canSaveQuickRating({ ...alleOk, depthOk: false }).grunn.includes('egen dybde'));
sjekk('lagring: 59 partier kan ikke lagres', canSaveQuickRating({ ...alleOk, games: 59 }).ok === false);
sjekk('lagring: 2 referanser kan ikke lagres', canSaveQuickRating({ ...alleOk, distinctRefs: 2 }).ok === false);
sjekk(
  'lagring: manglende bot gir grunn først',
  canSaveQuickRating({ games: 0, distinctRefs: 0, depthOk: false, isLabBot: false }).grunn.includes('Barnebotter')
);

// (h) parseQuickRefLists og selectStoredRefs
const tomme = parseQuickRefLists(null);
sjekk('referanseliste: null gir tomme lister', tomme['5x5'].length === 0 && tomme['8x8'].length === 0);
sjekk('referanseliste: ugyldig JSON gir tomme lister', parseQuickRefLists('{ikke json')['6x6'].length === 0);
const lest = parseQuickRefLists(JSON.stringify({ '5x5': ['lab:a', 'lab:a', 42, 'kids:b'], '6x6': 'feil' }));
sjekk(
  'referanseliste: ikke-tekst filtreres bort og duplikater fjernes',
  lest['5x5'].length === 2 && lest['5x5'][0] === 'lab:a' && lest['5x5'][1] === 'kids:b',
  lest['5x5'].join(',')
);
sjekk('referanseliste: feil type gir tom liste for brettet', lest['6x6'].length === 0);
sjekk('referanseliste: nøkkelen er fast', QUICK_REFS_STORAGE_KEY === 'openzero_quickrating_refs_v1');
const valgt = selectStoredRefs(['lab:a', 'lab:b', 'lab:c'], ['lab:b', 'lab:c', 'lab:d']);
sjekk(
  'selectStoredRefs: finnes og etablert velges, resten faller ut',
  valgt.selected.join(',') === 'lab:b,lab:c' && valgt.dropped.join(',') === 'lab:a',
  `valgt ${valgt.selected.join(',')} / ut ${valgt.dropped.join(',')}`
);

// (i) applyQuickRating: bare valgt bot og valgt brett endres
const lag = (id: string, brainFormat?: '6x6'): LabTournamentBot =>
  ({
    id,
    generationIndex: 0,
    name: id,
    initialLabElo: 1000,
    ratingByFormat: { '5x5': 1000, '6x6': 900 },
    gamesByFormat: { '5x5': 30, '6x6': 40 },
    brainFormat,
  }) as unknown as LabTournamentBot;
const boter = [lag('a'), lag('b')];
const etter = applyQuickRating(boter, 'a', '6x6', 440.4, 100);
sjekk('applyQuickRating: returnerer ny liste', etter !== boter);
sjekk('applyQuickRating: andre bot er samme objekt', etter[1] === boter[1]);
sjekk(
  'applyQuickRating: 6x6-rating avrundet og partier satt',
  etter[0].ratingByFormat?.['6x6'] === 440 && etter[0].gamesByFormat?.['6x6'] === 100
);
sjekk(
  'applyQuickRating: andre brett på samme bot er uendret',
  etter[0].ratingByFormat?.['5x5'] === 1000 && etter[0].gamesByFormat?.['5x5'] === 30
);
sjekk('applyQuickRating: 6x6 røper ikke initialLabElo', etter[0].initialLabElo === 1000);
const etter5 = applyQuickRating(boter, 'b', '5x5', 1200, 50);
sjekk(
  'applyQuickRating 5x5: skriver også initialLabElo, bare for valgt bot',
  etter5[1].initialLabElo === 1200 && etter5[1].tournamentGamesPlayed === 50 && etter5[0] === boter[0]
);
sjekk('applyQuickRating: ukjent id gir samme liste', applyQuickRating(boter, 'finnes-ikke', '5x5', 1, 1) === boter);
sjekk('applyQuickRating: inndata endres ikke', boter[0].ratingByFormat?.['6x6'] === 900);

if (feil > 0) {
  console.log(`\n${feil} feil`);
  process.exit(1);
}
console.log('\nAlle tester OK');
