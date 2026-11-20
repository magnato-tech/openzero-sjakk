// Hurtigrating: anslag av én rating for en bot ut fra partier mot referansebotter med etablert rating.
// Ren logikk uten React. Endrer ingen rating i tabellene.

export interface QuickRefResult {
  rating: number; // referansens rating
  games: number; // antall partier mot referansen
  points: number; // poeng for botten som testes (seier 1, remis 0,5)
}

export interface QuickRatingEstimate {
  rating: number;
  low: number; // nedre grense i 95 % intervall
  high: number; // øvre grense i 95 % intervall
  totalGames: number;
}

const RATING_LOW = -2000;
const RATING_HIGH = 6000;
const LN10_OVER_400 = Math.log(10) / 400;
const Z_95 = 1.96;

/** Forventet score for rating r mot referanse med rating R (Elo-formelen). */
function expectedScore(r: number, R: number): number {
  return 1 / (1 + Math.pow(10, -(r - R) / 400));
}

/** Poeng begrenset til [0,5, n − 0,5] så et perfekt eller tomt resultat gir et endelig tall. */
function clampPoints(points: number, games: number): number {
  return Math.min(games - 0.5, Math.max(0.5, points));
}

/**
 * Maksimum-likelihood-estimat av ratingen r som løser Σ n_i / (1 + 10^(−(r − R_i)/400)) = Σ poeng_i.
 * 95 % intervall fra Fisher-informasjonen I = Σ n_i p_i (1 − p_i) (ln10/400)², se = 1/√I.
 * Returnerer null hvis det ikke finnes noen partier.
 */
export function estimateRatingMle(refs: QuickRefResult[]): QuickRatingEstimate | null {
  const items = refs.filter((r) => r.games > 0 && Number.isFinite(r.rating));
  if (items.length === 0) return null;

  const totalGames = items.reduce((s, r) => s + r.games, 0);
  const targetPoints = items.reduce((s, r) => s + clampPoints(r.points, r.games), 0);

  // Forventet poengsum øker med r, så bisection finner nullpunktet
  const gap = (r: number): number => {
    let expected = 0;
    for (const it of items) expected += it.games * expectedScore(r, it.rating);
    return expected - targetPoints;
  };
  let lo = RATING_LOW;
  let hi = RATING_HIGH;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (gap(mid) > 0) hi = mid;
    else lo = mid;
  }
  const rating = (lo + hi) / 2;

  let info = 0;
  for (const it of items) {
    const p = expectedScore(rating, it.rating);
    info += it.games * p * (1 - p) * LN10_OVER_400 * LN10_OVER_400;
  }
  const se = 1 / Math.sqrt(info);
  return {
    rating,
    low: rating - Z_95 * se,
    high: rating + Z_95 * se,
    totalGames,
  };
}

/**
 * Ratingforskjell i Elo fra en score (poeng av partier), med samme begrensing som Duell-fanen.
 * null hvis det ikke er spilt partier.
 */
export function ratingDiffFromScore(points: number, games: number): number | null {
  if (games <= 0) return null;
  const lo = 0.5 / games;
  const hi = 1 - 0.5 / games;
  const p = Math.min(hi, Math.max(lo, points / games));
  return -400 * Math.log10(1 / p - 1);
}
