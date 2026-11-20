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
 *
 * Exit-kode 1 ved avvik.
 */

import process from 'node:process';
import { estimateRatingMle, ratingDiffFromScore } from '../../neuralLab/quickRating';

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

if (feil > 0) {
  console.log(`\n${feil} feil`);
  process.exit(1);
}
console.log('\nAlle tester OK');
