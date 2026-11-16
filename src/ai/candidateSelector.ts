import { Chess, Move } from 'chess.js';
import { boardToTensor } from './boardTensor';
import { NeuralValueNetwork } from './neuralNetwork';

export interface EvaluatedCandidate {
  move: Move;
  candidateValue: number; // Value from perspective of moving player in [-1.0, +1.0]
  isTerminalWin: boolean;
  isTerminalDraw: boolean;
}

export interface CandidateSelectionResult {
  chosenMove: Move;
  allCandidates: EvaluatedCandidate[];
  chosenValue: number;
  isExploration: boolean;
}

/**
 * 1-ply (one half-move) candidate evaluator and selector.
 * Evaluates candidate moves strictly according to MVP 0.5 specification:
 * - Generates resulting position for each move.
 * - Rule engine checks terminal states:
 *   * Sjakkmatt: verdi -1 for motstanderen som står for tur, dermed +1 (seier) for den som trakk.
 *   * Remis: verdi 0.
 *   * Ikke-terminal: nettverksevaluering V(s') snus (-V(s')) fra trekkers perspektiv.
 * - Terminale seire (+1.0) prioriteres strengt foran nettverksevalueringer (som er avgrenset til [-0.99, +0.99]).
 */
export class CandidateSelector {
  public static evaluateCandidates(
    game: Chess,
    network: NeuralValueNetwork
  ): EvaluatedCandidate[] {
    if (game.isGameOver()) return [];

    const legalMoves = game.moves({ verbose: true });
    const evaluated: EvaluatedCandidate[] = [];

    for (const move of legalMoves) {
      game.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion || (move.flags.includes('p') ? 'q' : undefined),
      });

      // 1. Terminal state check
      if (game.isCheckmate()) {
        // Opponent is checkmated: terminal win (+1.0)
        evaluated.push({
          move,
          candidateValue: 1.0,
          isTerminalWin: true,
          isTerminalDraw: false,
        });
      } else if (game.isDraw() || game.isStalemate()) {
        // Terminal draw: 0.0
        evaluated.push({
          move,
          candidateValue: 0.0,
          isTerminalWin: false,
          isTerminalDraw: true,
        });
      } else {
        // 2. Non-terminal: evaluate from opponent's perspective and negate
        const tensor = boardToTensor(game);
        const oppPerspectiveValue = network.evaluate(tensor); // in [-0.99, +0.99]
        const moverValue = -oppPerspectiveValue; // in [-0.99, +0.99]

        evaluated.push({
          move,
          candidateValue: moverValue,
          isTerminalWin: false,
          isTerminalDraw: false,
        });
      }

      game.undo();
    }

    return evaluated;
  }

  public static selectMove(
    game: Chess,
    network: NeuralValueNetwork,
    epsilon = 0.0
  ): CandidateSelectionResult | null {
    const candidates = this.evaluateCandidates(game, network);
    if (candidates.length === 0) return null;

    // Epsilon-greedy exploration
    if (epsilon > 0 && Math.random() < epsilon) {
      const randomCandidate = candidates[Math.floor(Math.random() * candidates.length)];
      return {
        chosenMove: randomCandidate.move,
        allCandidates: candidates,
        chosenValue: randomCandidate.candidateValue,
        isExploration: true,
      };
    }

    // Sort descending by candidate value
    candidates.sort((a, b) => b.candidateValue - a.candidateValue);

    // Pick among best moves (handle ties with equal score)
    const bestValue = candidates[0].candidateValue;
    const bestMoves = candidates.filter((c) => Math.abs(c.candidateValue - bestValue) < 1e-5);
    const chosen = bestMoves[Math.floor(Math.random() * bestMoves.length)];

    return {
      chosenMove: chosen.move,
      allCandidates: candidates,
      chosenValue: bestValue,
      isExploration: false,
    };
  }
}
