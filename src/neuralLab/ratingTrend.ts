/**
 * Trend per kategori i karusellpanelet (plan 025, del 1).
 *
 * Ren beregning, ingen React. Påvirker ikke ratingregningen: resultatet brukes
 * bare til å vise tall og en kommentar.
 */

export interface TrendRow {
  category: string;
  generation: number;
  rating: number | null;
  se: number | null;
  measured: boolean;
  isAnchor: boolean;
  outsideSample?: boolean;
}

export type TrendComment = 'jevn' | 'flater ut' | 'faller' | 'for få målte';

export interface CategoryTrend {
  category: string;
  /** Målte botter blant botene i utvalget. */
  measured: number;
  /** Botter i utvalget (ikke utenfor utvalget, ikke anker). */
  inSample: number;
  /** Elo per generasjon gjennom alle målte botene. null hvis for få. */
  slopeAll: number | null;
  /** Elo per generasjon gjennom de 5 nyeste målte botene. null hvis for få. */
  slopeRecent: number | null;
  comment: TrendComment;
}

/** Minst så mange målte botter før en trend regnes ut. */
const MIN_MEASURED = 4;
/** Minst så mange ulike generasjoner før en linje kan tegnes. */
const MIN_GENERATIONS = 3;
/** Hvor mange av de nyeste målte botene som brukes for «siste». */
const RECENT_COUNT = 5;
/** Minste usikkerhet i vekten, så en bot med svært liten se ikke dominerer. */
const MIN_SE = 10;
/** Usikkerhet brukt når se mangler. Gir en bot uten se middels vekt. */
const UNKNOWN_SE = 50;

const CATEGORY_ORDER = ['5M-D0', '5M-D1', '6M', '6M-D1', '8M', '8M-D1'];

interface Point {
  generation: number;
  rating: number;
  se: number | null;
}

/**
 * Vektet minste kvadraters stigning (rating mot generasjon).
 * Vekt = 1/max(se, MIN_SE)². Returnerer null ved for få ulike generasjoner
 * eller degenerert x-spredning.
 */
function weightedSlope(points: Point[]): number | null {
  const generations = new Set(points.map((p) => p.generation));
  if (points.length < 2 || generations.size < MIN_GENERATIONS) return null;

  let sumW = 0;
  let sumWx = 0;
  let sumWy = 0;
  const weights = points.map((p) => {
    const se = p.se !== null && Number.isFinite(p.se) ? Math.max(p.se, MIN_SE) : UNKNOWN_SE;
    return 1 / (se * se);
  });
  points.forEach((p, i) => {
    const w = weights[i];
    sumW += w;
    sumWx += w * p.generation;
    sumWy += w * p.rating;
  });
  const meanX = sumWx / sumW;
  const meanY = sumWy / sumW;

  let num = 0;
  let den = 0;
  points.forEach((p, i) => {
    const w = weights[i];
    const dx = p.generation - meanX;
    num += w * dx * (p.rating - meanY);
    den += w * dx * dx;
  });
  if (den === 0) return null;
  return num / den;
}

function categorySortKey(category: string): [number, string] {
  const idx = CATEGORY_ORDER.indexOf(category);
  return [idx === -1 ? CATEGORY_ORDER.length : idx, category];
}

/**
 * Regner ut trend for hver kategori. Ankere ignoreres. Botter utenfor utvalget
 * teller ikke i «målte» eller «i utvalget», og brukes ikke i linjene.
 */
export function computeCategoryTrends(rows: TrendRow[]): CategoryTrend[] {
  const byCategory = new Map<string, TrendRow[]>();
  for (const row of rows) {
    if (row.isAnchor) continue;
    const list = byCategory.get(row.category) ?? [];
    list.push(row);
    byCategory.set(row.category, list);
  }

  const trends: CategoryTrend[] = [];
  for (const [category, catRows] of byCategory) {
    const sample = catRows.filter((r) => !r.outsideSample);
    const measuredRows = sample.filter(
      (r) => r.measured && r.rating !== null && Number.isFinite(r.rating)
    );
    const points: Point[] = measuredRows.map((r) => ({
      generation: r.generation,
      rating: r.rating as number,
      se: r.se,
    }));

    const slopeAll = points.length >= MIN_MEASURED ? weightedSlope(points) : null;

    // De RECENT_COUNT nyeste målte (høyest generasjon først)
    const newest = [...points]
      .sort((a, b) => b.generation - a.generation)
      .slice(0, RECENT_COUNT);
    const slopeRecent = weightedSlope(newest);

    let comment: TrendComment;
    if (slopeAll === null) {
      comment = 'for få målte';
    } else if (slopeRecent !== null && slopeRecent < 0) {
      comment = 'faller';
    } else if (slopeRecent !== null && slopeAll > 0 && slopeRecent < slopeAll / 3) {
      comment = 'flater ut';
    } else {
      comment = 'jevn';
    }

    trends.push({
      category,
      measured: points.length,
      inSample: sample.length,
      slopeAll,
      slopeRecent,
      comment,
    });
  }

  return trends.sort((a, b) => {
    const [ia, sa] = categorySortKey(a.category);
    const [ib, sb] = categorySortKey(b.category);
    if (ia !== ib) return ia - ib;
    return sa.localeCompare(sb, 'nb');
  });
}
