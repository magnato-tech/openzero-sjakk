import { MlpValueNetwork, TOTAL_PARAMS, HIDDEN_DIM_1, HIDDEN_DIM_2, OUTPUT_DIM } from './mlpNetwork';
import { createInitial5x5State, encodeStateToTensor, STATE_INPUT_DIM } from './fiveByFiveEngine';
import { getBotFormatRating, getBotFormatGames } from './labTournamentBots';
import type { LabTournamentBot, RatingBoardFormat } from './labTournamentBots';

export interface LayerStats {
  key: 'W1' | 'b1' | 'W2' | 'b2' | 'W3' | 'b3';
  label: string;
  count: number;
  min: number;
  max: number;
  mean: number;
  std: number;
  l2: number;
  nearZeroShare: number; // andel med |w| < 1e-3
  histogram: number[]; // 30 bins jevnt fordelt over [min, maks]
}

const HISTOGRAM_BINS = 30;
const NEAR_ZERO = 1e-3;

// Offsetter i den flate parametervektoren (samme layout som mlpNetwork.ts)
const OFF_W1 = 0;
const OFF_B1 = OFF_W1 + STATE_INPUT_DIM * HIDDEN_DIM_1;
const OFF_W2 = OFF_B1 + HIDDEN_DIM_1;
const OFF_B2 = OFF_W2 + HIDDEN_DIM_1 * HIDDEN_DIM_2;
const OFF_W3 = OFF_B2 + HIDDEN_DIM_2;
const OFF_B3 = OFF_W3 + HIDDEN_DIM_2 * OUTPUT_DIM;

const LAYER_SPECS: { key: LayerStats['key']; label: string; offset: number; count: number }[] = [
  {
    key: 'W1',
    label: 'W1 – inndata → lag 1 (335 × 128)',
    offset: OFF_W1,
    count: STATE_INPUT_DIM * HIDDEN_DIM_1,
  },
  { key: 'b1', label: 'b1 – terskler lag 1 (128)', offset: OFF_B1, count: HIDDEN_DIM_1 },
  {
    key: 'W2',
    label: 'W2 – lag 1 → lag 2 (128 × 128)',
    offset: OFF_W2,
    count: HIDDEN_DIM_1 * HIDDEN_DIM_2,
  },
  { key: 'b2', label: 'b2 – terskler lag 2 (128)', offset: OFF_B2, count: HIDDEN_DIM_2 },
  {
    key: 'W3',
    label: 'W3 – lag 2 → utdata (128 × 1)',
    offset: OFF_W3,
    count: HIDDEN_DIM_2 * OUTPUT_DIM,
  },
  { key: 'b3', label: 'b3 – terskel utdata (1)', offset: OFF_B3, count: OUTPUT_DIM },
];

/** Statistikk per lag (W1, b1, W2, b2, W3, b3). */
export function computeLayerStats(params: ArrayLike<number>): LayerStats[] {
  // Lagene ligger på faste forskyvninger for 5×5-nettverket: andre lengder gir feil verdier
  if (params.length !== TOTAL_PARAMS) return [];
  return LAYER_SPECS.map(({ key, label, offset, count }) => {
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let sumSq = 0;
    let nearZero = 0;
    for (let i = 0; i < count; i++) {
      const v = params[offset + i];
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
      sumSq += v * v;
      if (Math.abs(v) < NEAR_ZERO) nearZero++;
    }
    const mean = sum / count;
    const variance = Math.max(0, sumSq / count - mean * mean);

    const histogram = new Array<number>(HISTOGRAM_BINS).fill(0);
    const span = max - min;
    for (let i = 0; i < count; i++) {
      const v = params[offset + i];
      let bin =
        span === 0
          ? Math.floor(HISTOGRAM_BINS / 2)
          : Math.floor(((v - min) / span) * HISTOGRAM_BINS);
      if (bin < 0) bin = 0;
      if (bin >= HISTOGRAM_BINS) bin = HISTOGRAM_BINS - 1;
      histogram[bin]++;
    }

    return {
      key,
      label,
      count,
      min,
      max,
      mean,
      std: Math.sqrt(variance),
      l2: Math.sqrt(sumSq),
      nearZeroShare: nearZero / count,
      histogram,
    };
  });
}

/** Euklidsk norm over alle parametere. */
export function computeTotalL2(params: ArrayLike<number>): number {
  let sumSq = 0;
  for (let i = 0; i < params.length; i++) sumSq += params[i] * params[i];
  return Math.sqrt(sumSq);
}

/** True dersom alle parametere er null (botten har ingen hjerne). */
export function isAllZero(params: ArrayLike<number>): boolean {
  for (let i = 0; i < params.length; i++) {
    if (params[i] !== 0) return false;
  }
  return true;
}

/** Viktighet per inndata: sum av |W1| over alle 128 skjulte enheter. Lengde 335. */
export function computeInputImportance(params: ArrayLike<number>): Float32Array {
  // Tom (lengde 0) når vektene ikke er 5×5-hjernens; ellers ville offsetene peke feil
  if (params.length !== TOTAL_PARAMS) return new Float32Array(0);
  const importance = new Float32Array(STATE_INPUT_DIM);
  for (let j = 0; j < HIDDEN_DIM_1; j++) {
    const rowBase = j * STATE_INPUT_DIM;
    for (let i = 0; i < STATE_INPUT_DIM; i++) {
      importance[i] += Math.abs(params[rowBase + i]);
    }
  }
  return importance;
}

/** Hjernens vurdering av startstillingen (for den som er i trekket). null hvis vektene har feil lengde. */
export function evaluateStartPosition(params: ArrayLike<number>): number | null {
  if (params.length !== TOTAL_PARAMS) return null;
  const net = new MlpValueNetwork();
  net.restore({ params: Array.from(params) });
  return net.forward(encodeStateToTensor(createInitial5x5State()), 0, false);
}

/** K-faktor etter antall ratingpartier i formatet. */
export function kFactorForGames(games: number): number {
  if (games < 30) return 20;
  if (games < 90) return 14;
  if (games < 180) return 10;
  return 8;
}

/** Plass i eksporten for en rating: jevn, mellom 100 og 2000. */
export function shelfSlotForRating(rating: number): number {
  return Math.min(2000, Math.max(100, 2 * Math.round(rating / 2)));
}

/** Minste antall ratingpartier i et brettformat før ratingen registreres (NSF krever 5; vi bruker 10). */
export const MIN_RATING_GAMES = 10;

/** Etablert rating på et brett: minst så mange ratingpartier. Brukes av Duell-filteret og Hurtigrating. */
export const ESTABLISHED_RATING_MIN_GAMES = 30;

/** Fargetrinn etter antall ratingpartier: oransje fra 10, gul fra 30, grønn fra 50. */
export type RatingTier = 'none' | 'orange' | 'yellow' | 'green';

export function ratingTierForGames(games: number): RatingTier {
  if (games >= 50) return 'green';
  if (games >= 30) return 'yellow';
  if (games >= MIN_RATING_GAMES) return 'orange';
  return 'none';
}

export const RATING_TIER_TEXT_CLASS: Record<RatingTier, string> = {
  none: 'text-slate-500',
  orange: 'text-orange-400',
  yellow: 'text-yellow-300',
  green: 'text-emerald-400',
};

/** Registrert rating: null når botten ikke har rating eller har færre enn MIN_RATING_GAMES ratingpartier. */
export function getRegisteredRating(bot: LabTournamentBot, fmt: RatingBoardFormat): number | null {
  const rating = getBotFormatRating(bot, fmt);
  if (rating === null) return null;
  return getBotFormatGames(bot, fmt) >= MIN_RATING_GAMES ? rating : null;
}

export type RatingStatus = 'ikke_malt' | 'forelopig' | 'gammel_kalibrering' | 'malt' | 'godt_malt';

export function ratingStatusFor(bot: LabTournamentBot, fmt: RatingBoardFormat): RatingStatus {
  const rating = getBotFormatRating(bot, fmt);
  if (rating === null) return 'ikke_malt';
  const games = getBotFormatGames(bot, fmt);
  if (games < MIN_RATING_GAMES) return 'ikke_malt';
  // Gammel kalibrering: 5×5-rating fra før vi begynte å lagre tidspunkt for hver oppdatering.
  if (
    fmt === '5x5' &&
    !bot.ratingUpdatedAtByFormat?.[fmt] &&
    (bot.ratingCalibratedFromTournament || bot.calibrationFormulaUsed)
  ) {
    return 'gammel_kalibrering';
  }
  if (games < 30) return 'forelopig';
  if (games < 50) return 'malt';
  return 'godt_malt';
}
