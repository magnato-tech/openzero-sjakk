import { Chess, Move } from 'chess.js';

/** Fast rating for all user bots ("Mine botter"). They have no brain. */
export const AVA_BOT_RATING = 100;

/** Playstyle text shown for all user bots. */
export const AVA_BOT_PLAYSTYLE_LABEL = 'Tilfeldige trekk · ser matt i ett';

/**
 * Move rule for user bots:
 * - If any legal move gives immediate checkmate, pick one of those at random.
 * - Otherwise pick a uniformly random legal move.
 * Returns null if the game is over or there are no legal moves.
 */
export function selectRandomMoveWithMateInOne(game: Chess): Move | null {
  if (game.isGameOver()) return null;

  const legalMoves = game.moves({ verbose: true }) as Move[];
  if (legalMoves.length === 0) return null;

  const mates: Move[] = [];
  for (const move of legalMoves) {
    const probe = new Chess(game.fen());
    probe.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (probe.isCheckmate()) {
      mates.push(move);
    }
  }

  const pool = mates.length > 0 ? mates : legalMoves;
  return pool[Math.floor(Math.random() * pool.length)];
}

function zeroLike(value: unknown): unknown {
  if (typeof value === 'number') return 0;
  if (ArrayBuffer.isView(value)) {
    const ctor = value.constructor as new (length: number) => ArrayBufferView & ArrayLike<number>;
    return new ctor((value as unknown as ArrayLike<number>).length);
  }
  if (Array.isArray(value)) return value.map((item) => zeroLike(item));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = zeroLike(inner);
    }
    return out;
  }
  return value;
}

/**
 * Deep copy of a network weights object (e.g. `{ params: number[] | Float32Array }`)
 * with every numeric parameter set to 0. A zero network outputs 0 for every
 * non-terminal position, so the tournament selectors reduce to "win if mate, else random".
 */
export function createZeroWeightsLike<T>(weights: T): T {
  return zeroLike(weights) as T;
}
