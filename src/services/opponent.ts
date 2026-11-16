import { Chess, Move } from 'chess.js';
import { CandidateSelector } from '../ai/candidateSelector';
import { activeModel } from '../ai/neuralNetwork';
import { selectRandomMoveWithMateInOne } from './avaBots';

export interface BotMoveResult {
  from: string;
  to: string;
  promotion?: string;
  san: string;
  candidateValue?: number;
}

export type OpponentType = 'openzero' | 'random';

/**
 * Opponent service for OpenZero MVP 0.5.
 * Uses CandidateSelector (1-ply neural evaluation + terminal checkmate +1.0 priority)
 * or purely random legal moves.
 */
export class OpponentService {
  public static selectMove(
    game: Chess,
    type: OpponentType = 'openzero'
  ): BotMoveResult | null {
    if (game.isGameOver()) return null;

    if (type === 'random') {
      const legalMoves: Move[] = game.moves({ verbose: true });
      if (legalMoves.length === 0) return null;
      const chosen = legalMoves[Math.floor(Math.random() * legalMoves.length)];
      return {
        from: chosen.from,
        to: chosen.to,
        promotion: chosen.promotion || (chosen.flags.includes('p') ? 'q' : undefined),
        san: chosen.san,
      };
    }

    const decision = CandidateSelector.selectMove(game, activeModel, 0.0);
    if (!decision) return null;

    const chosen = decision.chosenMove;
    return {
      from: chosen.from,
      to: chosen.to,
      promotion: chosen.promotion || (chosen.flags.includes('p') ? 'q' : undefined),
      san: chosen.san,
      candidateValue: decision.chosenValue,
    };
  }
}

// User bots ("Mine botter"): no brain. Mate in one if available, otherwise a random legal move.
export const RandomOpponent = {
  selectMove: (game: Chess): BotMoveResult | null => {
    const chosen = selectRandomMoveWithMateInOne(game);
    if (!chosen) return null;
    return {
      from: chosen.from,
      to: chosen.to,
      promotion: chosen.promotion || (chosen.flags.includes('p') ? 'q' : undefined),
      san: chosen.san,
    };
  },
};
