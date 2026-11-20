// Hurtigrating: anslag av én rating for en bot ut fra partier mot referansebotter med etablert rating.
// Ren logikk uten React. Endrer ingen rating i tabellene, med mindre brukeren lagrer den eksplisitt.

import { withBotFormatRating } from './labTournamentBots';
import type { LabTournamentBot } from './labTournamentBots';
import type { GameBoardFormat } from './matchRunner';

/** Minst så mange partier må være spilt før et hurtigrating-anslag kan lagres som rating. */
export const QUICK_SAVE_MIN_GAMES = 60;
/** Minst så mange ulike referanser må være brukt før et anslag kan lagres. */
export const QUICK_SAVE_MIN_REFS = 3;
/** Har botten allerede en rating med minst så mange partier, må lagring bekreftes. */
export const QUICK_OVERWRITE_MIN_GAMES = 10;

/**
 * Kan anslaget lagres som rating for botten? Grunn-teksten forklarer hvorfor ikke (tom når ok).
 * Rekkefølgen styrer hvilken grunn som vises først.
 */
export function canSaveQuickRating(input: {
  games: number;
  distinctRefs: number;
  depthOk: boolean;
  isLabBot: boolean;
}): { ok: boolean; grunn: string } {
  if (!input.isLabBot) {
    return { ok: false, grunn: 'Barnebotter og bruker-botter har ingen målt rating, så den kan ikke lagres.' };
  }
  if (!input.depthOk) {
    return { ok: false, grunn: 'Rating kan bare lagres for botens egen dybde.' };
  }
  if (input.games < QUICK_SAVE_MIN_GAMES) {
    return {
      ok: false,
      grunn: `Spill minst ${QUICK_SAVE_MIN_GAMES} partier før du kan lagre (så langt: ${input.games}).`,
    };
  }
  if (input.distinctRefs < QUICK_SAVE_MIN_REFS) {
    return {
      ok: false,
      grunn: `Bruk minst ${QUICK_SAVE_MIN_REFS} ulike referanser før du kan lagre (så langt: ${input.distinctRefs}).`,
    };
  }
  return { ok: true, grunn: '' };
}

/**
 * Skriver anslaget inn på ÉN bot og ÉT brett via withBotFormatRating (ratingen avrundes).
 * Andre botter og andre brett røres ikke. Finnes ikke botId, returneres samme liste (samme referanse).
 */
export function applyQuickRating(
  bots: LabTournamentBot[],
  botId: string,
  board: GameBoardFormat,
  rating: number,
  games: number
): LabTournamentBot[] {
  if (!bots.some((b) => b.id === botId)) return bots;
  const rounded = Math.round(rating);
  return bots.map((b) => (b.id === botId ? withBotFormatRating(b, board, rounded, games) : b));
}

/** Varig referanseliste per brett: nøkkel i localStorage og form. */
export const QUICK_REFS_STORAGE_KEY = 'openzero_quickrating_refs_v1';
export const QUICK_REF_BOARDS: GameBoardFormat[] = ['5x5', '6x6', '8x8'];
export type QuickRefLists = Record<GameBoardFormat, string[]>;

export function emptyQuickRefLists(): QuickRefLists {
  return { '5x5': [], '6x6': [], '8x8': [] };
}

/** Leser lagret tekst. Ugyldig eller manglende innhold gir tomme lister. */
export function parseQuickRefLists(raw: string | null | undefined): QuickRefLists {
  const out = emptyQuickRefLists();
  if (!raw) return out;
  try {
    const obj: unknown = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return out;
    for (const board of QUICK_REF_BOARDS) {
      const v = (obj as Record<string, unknown>)[board];
      if (Array.isArray(v)) {
        out[board] = Array.from(new Set(v.filter((x): x is string => typeof x === 'string')));
      }
    }
  } catch {
    // Ugyldig JSON: bruk tomme lister
  }
  return out;
}

/**
 * Deler en lagret liste i de som fortsatt finnes og er etablerte (valgt) og de som ikke er det (faller ut).
 */
export function selectStoredRefs(
  stored: string[],
  refKeys: string[]
): { selected: string[]; dropped: string[] } {
  const current = new Set(refKeys);
  return {
    selected: stored.filter((k) => current.has(k)),
    dropped: stored.filter((k) => !current.has(k)),
  };
}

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
