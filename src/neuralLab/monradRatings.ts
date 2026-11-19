/**
 * Ren Elo-beregning for en ferdig Monrad-turnering. Ingen lagring og ingen React her.
 *
 * Formelen er den samme som Turnering (TournamentView.tsx): hver bot starter på sin nåværende rating for brettet,
 * partiene gjennomgås i spilt rekkefølge, og K følger antall partier botten har spilt i formatet. Barnebotter
 * (isKid) står fast på 100 og flyttes aldri. Ratingen klemmes til [10, 3000] underveis og rundes til slutt.
 * Dette er vanlig Elo: ingen erstatning, ingen snitt og ingen MLE.
 */
import { computeBotFormatKFactor, UNMEASURED_START_RATING } from './labTournamentBots';
import type { MonradGameRecord } from './monradRunner';

export type MonradBoard = '5x5' | '6x6' | '8x8';

export interface MonradRatingBot {
  id: string;
  /** Barnebot: fast referanse på 100. */
  isKid: boolean;
  /** Nåværende rating for brettet. null = ikke målt (startes på UNMEASURED_START_RATING). */
  rating: number | null;
  /** Antall partier botten har spilt i formatet før denne turneringen. */
  priorGames: number;
}

export interface ComputeMonradEloInput {
  board: MonradBoard;
  /** Partiene i spilt rekkefølge. */
  games: MonradGameRecord[];
  bots: MonradRatingBot[];
}

export interface MonradRatingUpdate {
  /** Ny rating, avrundet. */
  rating: number;
  /** Partier i formatet etter turneringen (priorGames + spilte partier). */
  games: number;
  /** Ratingen botten startet turneringen på. */
  previous: number;
}

const KID_RATING = UNMEASURED_START_RATING;
const MIN_RATING = 10;
const MAX_RATING = 3000;

function clampRating(v: number): number {
  return Math.max(MIN_RATING, Math.min(MAX_RATING, v));
}

export function computeMonradEloUpdates(input: ComputeMonradEloInput): Map<string, MonradRatingUpdate> {
  const elo = new Map<string, number>();
  const previous = new Map<string, number>();
  const prior = new Map<string, number>();
  const played = new Map<string, number>();
  const isKid = new Map<string, boolean>();

  for (const b of input.bots) {
    const start = b.isKid ? KID_RATING : (b.rating ?? UNMEASURED_START_RATING);
    elo.set(b.id, start);
    previous.set(b.id, start);
    prior.set(b.id, Math.max(0, b.priorGames));
    played.set(b.id, 0);
    isKid.set(b.id, b.isKid);
  }

  for (const g of input.games) {
    const whiteId = g.aWhite ? g.a : g.b;
    const blackId = g.aWhite ? g.b : g.a;
    const rw = elo.get(whiteId);
    const rb = elo.get(blackId);
    if (rw === undefined || rb === undefined) {
      throw new Error(`Partiet ${g.a}–${g.b} inneholder en bot som ikke er med i beregningen`);
    }
    const actualWhite = g.aWhite ? g.scoreA : 1 - g.scoreA;
    const actualBlack = 1 - actualWhite;

    played.set(whiteId, (played.get(whiteId) ?? 0) + 1);
    played.set(blackId, (played.get(blackId) ?? 0) + 1);
    const kWhite = computeBotFormatKFactor((prior.get(whiteId) ?? 0) + (played.get(whiteId) ?? 0) - 1);
    const kBlack = computeBotFormatKFactor((prior.get(blackId) ?? 0) + (played.get(blackId) ?? 0) - 1);

    const expectedWhite = 1 / (1 + Math.pow(10, (rb - rw) / 400));
    const expectedBlack = 1 - expectedWhite;

    if (!isKid.get(whiteId)) elo.set(whiteId, clampRating(rw + kWhite * (actualWhite - expectedWhite)));
    if (!isKid.get(blackId)) elo.set(blackId, clampRating(rb + kBlack * (actualBlack - expectedBlack)));
  }

  const out = new Map<string, MonradRatingUpdate>();
  for (const b of input.bots) {
    out.set(b.id, {
      rating: Math.round(elo.get(b.id) ?? KID_RATING),
      games: (prior.get(b.id) ?? 0) + (played.get(b.id) ?? 0),
      previous: previous.get(b.id) ?? KID_RATING,
    });
  }
  return out;
}
