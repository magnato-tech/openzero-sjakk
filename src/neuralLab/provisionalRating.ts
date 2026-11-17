import {
  LabTournamentBot,
  RatingBoardFormat,
  UNMEASURED_START_RATING,
  formatBotDisplayTag,
  getBotFormatGames,
  getBotFormatRating,
  getBotBrainFormat,
  getBotSearchDepth,
  isSixBySixBrainBot,
} from './labTournamentBots';
import { getRegisteredRating } from './brainInspection';
import { buildDepthComparisonRows } from './depthComparison';
import { displayBotTag } from './botDisplayName';

/** Standard økning per versjon når for få D0-botter er målt. */
export const DEFAULT_STEP_PER_VERSION = 12;

/** Minste antall målte D0-botter før den lineære økningen brukes. */
const MIN_BASIS_FOR_STEP = 3;

/** Sikkerhetsgrense for rekursjon gjennom rekken av versjoner. */
const MAX_RECURSION_DEPTH = 30;

export interface ProvisionalStart {
  rating: number;
  explanation: string;
}

interface StepInfo {
  step: number;
  basisCount: number;
  usedDefault: boolean;
}

interface GainInfo {
  gain: number;
  basisCount: number;
}

/**
 * Gjennomsnittlig økning i rating per versjon, som stigningstall i en rett linje
 * gjennom målte D0-botter (rating mot generationIndex). Færre enn 3 målte gir standard.
 */
export function computeAverageStepPerVersion(
  bots: LabTournamentBot[],
  fmt: RatingBoardFormat
): StepInfo {
  const points: { x: number; y: number }[] = [];
  for (const bot of bots) {
    if (getBotSearchDepth(bot) !== 0) continue;
    if (getBotBrainFormat(bot) !== '5x5') continue; // generationIndex er ikke sammenlignbar med 5×5-versjonene
    const r = getRegisteredRating(bot, fmt);
    if (r === null) continue;
    points.push({ x: bot.generationIndex, y: r });
  }

  const n = points.length;
  if (n < MIN_BASIS_FOR_STEP) {
    return { step: DEFAULT_STEP_PER_VERSION, basisCount: n, usedDefault: true };
  }

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const p of points) {
    sumX += p.x;
    sumY += p.y;
    sumXY += p.x * p.y;
    sumXX += p.x * p.x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) {
    return { step: DEFAULT_STEP_PER_VERSION, basisCount: n, usedDefault: true };
  }
  const slope = (n * sumXY - sumX * sumY) / denom;
  const step = Math.max(0, Math.round(slope * 10) / 10);
  return { step, basisCount: n, usedDefault: false };
}

/**
 * Gjennomsnittlig rating-gevinst per D-steg, målt på par (D0 og Dd) der begge har
 * registrert rating. Null dersom ingen målte par finnes ennå.
 */
export function computeAverageDepthGain(
  bots: LabTournamentBot[],
  fmt: RatingBoardFormat
): GainInfo | null {
  const { rows } = buildDepthComparisonRows(bots);
  const perStep: number[] = [];

  for (const row of rows) {
    const d0 = row.byDepth.get(0);
    if (!d0) continue;
    const r0 = getRegisteredRating(d0, fmt);
    if (r0 === null) continue;

    row.byDepth.forEach((bot, depth) => {
      if (depth <= 0) return;
      const rd = getRegisteredRating(bot, fmt);
      if (rd === null) return;
      perStep.push((rd - r0) / depth);
    });
  }

  if (perStep.length === 0) return null;
  const gain = perStep.reduce((acc, v) => acc + v, 0) / perStep.length;
  return { gain, basisCount: perStep.length };
}

interface Ctx {
  allBots: LabTournamentBot[];
  fmt: RatingBoardFormat;
  step: StepInfo | null;
  gain: GainInfo | null | undefined;
}

function getStep(ctx: Ctx): StepInfo {
  if (!ctx.step) ctx.step = computeAverageStepPerVersion(ctx.allBots, ctx.fmt);
  return ctx.step;
}

function getGain(ctx: Ctx): GainInfo | null {
  if (ctx.gain === undefined) ctx.gain = computeAverageDepthGain(ctx.allBots, ctx.fmt);
  return ctx.gain;
}

const NO_BASIS_TEXT = 'Ingen tidligere versjon å bygge på';

/** Rating som brukes for en bot når den bygges på: målt rating, ellers foreløpig rating. */
function effectiveRating(
  bot: LabTournamentBot,
  ctx: Ctx,
  guard: number,
  visited: Set<string>
): number {
  if (getBotFormatGames(bot, ctx.fmt) > 0) {
    return getBotFormatRating(bot, ctx.fmt) ?? UNMEASURED_START_RATING;
  }
  return provisionalFor(bot, ctx, guard + 1, visited).rating;
}

function provisionalFor(
  bot: LabTournamentBot,
  ctx: Ctx,
  guard: number,
  visited: Set<string>
): ProvisionalStart {
  const fallback = (explanation: string): ProvisionalStart => ({
    rating: UNMEASURED_START_RATING,
    explanation,
  });

  if (guard > MAX_RECURSION_DEPTH || visited.has(bot.id)) return fallback(NO_BASIS_TEXT);
  const nextVisited = new Set(visited);
  nextVisited.add(bot.id);

  const depth = getBotSearchDepth(bot);

  // D>0: D0-versjonen + gjennomsnittlig D-gevinst per steg.
  if (depth > 0) {
    const baseId = bot.id.replace(/__D\d+$/, '');
    const base =
      ctx.allBots.find((b) => b.id === baseId) ??
      ctx.allBots.find((b) => b.mTag === bot.mTag && getBotSearchDepth(b) === 0);
    if (!base) return fallback('Ingen D0-versjon å bygge på');

    const baseRating = effectiveRating(base, ctx, guard, nextVisited);
    const baseTag = formatBotDisplayTag(base);
    const gain = getGain(ctx);
    if (!gain) {
      return {
        rating: Math.round(baseRating),
        explanation: `${baseTag} (${baseRating}), ingen målte D-par ennå`,
      };
    }
    return {
      rating: Math.round(baseRating + gain.gain * depth),
      explanation: `${baseTag} (${baseRating}) + ${Math.round(gain.gain)} per D (snitt av ${gain.basisCount} målte par)`,
    };
  }

  // 6M-bot på 8×8 uten målt rating: 6×6-ratingen overføres ikke (ulike skalaer), så den er ikke målt (100).
  if (isSixBySixBrainBot(bot) && ctx.fmt === '8x8') {
    return fallback('Utvidet 6M på 8×8 (ikke målt)');
  }

  // 6×6-hjerne uten egen slåtte-referanse: bygges på 5×5-botten den ble utvidet fra.
  if (isSixBySixBrainBot(bot) && ctx.fmt === '6x6' && !bot.defeatedRefId) {
    const source =
      ctx.allBots.find((b) => b.id === bot.sixBySixParentId) ??
      ctx.allBots.find(
        (b) =>
          b.mTag === bot.sixBySixSourceTag &&
          getBotSearchDepth(b) === 0 &&
          getBotBrainFormat(b) === '5x5'
      );
    if (source && source.id !== bot.id) {
      const sourceRating = effectiveRating(source, ctx, guard, nextVisited);
      return {
        rating: Math.round(sourceRating),
        explanation: `Utvidet fra ${displayBotTag(source.mTag)} (${sourceRating})`,
      };
    }
  }

  // 8×8-hjerne uten egen slåtte-referanse.
  // Kilde er 6M-bot: 6×6-ratingen overføres ikke (ulike skalaer), så 8×8 er ikke målt (100).
  // Kilde er 5×5-bot (eldre 8M-botter): bygges på kildebotten hvis den er målt på 8×8, ellers ikke målt.
  if (getBotBrainFormat(bot) === '8x8' && ctx.fmt === '8x8' && !bot.defeatedRefId) {
    const source =
      ctx.allBots.find((b) => b.id === bot.eightByEightParentId) ??
      ctx.allBots.find(
        (b) =>
          b.mTag === bot.eightByEightSourceTag &&
          getBotSearchDepth(b) === 0 &&
          (getBotBrainFormat(b) === '5x5' || getBotBrainFormat(b) === '6x6')
      );
    const sourceTag = source?.mTag ?? bot.eightByEightSourceTag;
    const sourceIs6x6 = source ? isSixBySixBrainBot(source) : /^6M\d+/.test(sourceTag ?? '');
    if (sourceIs6x6 && source?.id !== bot.id) {
      return fallback(`Utvidet fra ${displayBotTag(sourceTag ?? '')} (ikke målt)`);
    }
    if (source && source.id !== bot.id && getBotFormatGames(source, '8x8') > 0) {
      const sourceRating = getBotFormatRating(source, '8x8');
      if (sourceRating !== null) {
        return {
          rating: Math.round(sourceRating),
          explanation: `Utvidet fra ${displayBotTag(source.mTag)} (${Math.round(sourceRating)})`,
        };
      }
    }
  }

  // D0 som har slått en tidligere versjon: den versjonens rating + økning per versjon.
  if (bot.defeatedRefId) {
    const ref = bot.defeatedRefId;
    const parent =
      ctx.allBots.find((b) => b.id === `lab_${ref}`) ??
      ctx.allBots.find((b) => b.mTag === ref && getBotSearchDepth(b) === 0);
    if (!parent || parent.id === bot.id) return fallback(NO_BASIS_TEXT);

    const parentRating = effectiveRating(parent, ctx, guard, nextVisited);
    const step = getStep(ctx);
    const basis = step.usedDefault ? '(standard)' : `(snitt av ${step.basisCount} målte)`;
    return {
      rating: Math.round(parentRating + step.step),
      explanation: `${displayBotTag(parent.mTag)} (${parentRating}) + ${step.step} per versjon ${basis}`,
    };
  }

  return fallback(NO_BASIS_TEXT);
}

/**
 * Foreløpig startrating for en bot uten ratingpartier i brettformatet.
 * Null dersom botten allerede har ratingpartier. Verdien lagres aldri som rating.
 */
export function getProvisionalStartRating(
  bot: LabTournamentBot,
  allBots: LabTournamentBot[],
  fmt: RatingBoardFormat
): ProvisionalStart | null {
  if (getBotFormatGames(bot, fmt) > 0) return null;
  const ctx: Ctx = { allBots, fmt, step: null, gain: undefined };
  return provisionalFor(bot, ctx, 0, new Set<string>());
}

/**
 * Startrating brukt i turneringen. Botter med ratingpartier fortsetter fra målt rating,
 * botter uten får den foreløpige verdien.
 */
export function getTournamentStartRating(
  bot: LabTournamentBot,
  allBots: LabTournamentBot[],
  fmt: RatingBoardFormat
): { rating: number; provisional: ProvisionalStart | null } {
  if (getBotFormatGames(bot, fmt) > 0) {
    return { rating: getBotFormatRating(bot, fmt) ?? UNMEASURED_START_RATING, provisional: null };
  }
  const p = getProvisionalStartRating(bot, allBots, fmt);
  if (!p) return { rating: UNMEASURED_START_RATING, provisional: null };
  return { rating: p.rating, provisional: p };
}
