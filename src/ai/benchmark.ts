import { Chess, Move } from 'chess.js';
import { NeuralValueNetwork } from './neuralNetwork';
import { CandidateSelector } from './candidateSelector';

export interface BenchmarkBreakdown {
  wins: number;
  draws: number;
  losses: number;
  scorePercent: number;
}

export interface BenchmarkResult {
  id: string;
  timestamp: string;
  totalGames: number;
  completedGames: number;
  wins: number;
  draws: number;
  losses: number;
  scorePercent: number;
  uncertaintyPercent: number;
  internalRating: number; // 0 = baseline against random
  whiteStats: BenchmarkBreakdown;
  blackStats: BenchmarkBreakdown;
  terminationReasons: Record<string, number>;
  seedUsed: number;
}

/**
 * Standard 200-game Benchmark against a random legal opponent.
 * 100 games as White, 100 games as Black.
 * Uses a reproducible pseudo-random seed so baseline (Before) and post-training (After)
 * are tested on the exact same randomized opening variations.
 * Benchmark games are strictly NEVER used for neural training.
 */
export class BenchmarkRunner {
  private static readonly BENCHMARK_SEED = 20261027;

  // Simple, deterministic pseudo-random generator (LCG)
  private static createPrng(seed: number) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  public static async runBenchmark(
    network: NeuralValueNetwork,
    totalGames = 200,
    onProgress?: (done: number, total: number) => void
  ): Promise<BenchmarkResult> {
    const prng = this.createPrng(this.BENCHMARK_SEED);

    let wins = 0;
    let draws = 0;
    let losses = 0;
    let whiteWins = 0;
    let whiteDraws = 0;
    let whiteLosses = 0;
    let blackWins = 0;
    let blackDraws = 0;
    let blackLosses = 0;
    const terminationReasons: Record<string, number> = {};

    const half = Math.floor(totalGames / 2);

    for (let gameIdx = 0; gameIdx < totalGames; gameIdx++) {
      // First 100 games OpenZero is White ('w'); next 100 OpenZero is Black ('b')
      const openZeroColor: 'w' | 'b' = gameIdx < half ? 'w' : 'b';

      const game = new Chess();
      let plies = 0;
      const maxPlies = 120;

      // Deterministic opening variation: 2 random legal plies using PRNG to ensure game variety
      for (let openingPly = 0; openingPly < 2; openingPly++) {
        const legal = game.moves({ verbose: true });
        if (legal.length > 0) {
          const moveIdx = Math.floor(prng() * legal.length);
          game.move(legal[moveIdx]);
        }
      }

      // Play out the game
      while (!game.isGameOver() && plies < maxPlies) {
        plies++;
        const turn = game.turn();

        if (turn === openZeroColor) {
          // OpenZero plays (greedy 1-ply evaluation, epsilon = 0.0)
          const decision = CandidateSelector.selectMove(game, network, 0.0);
          if (!decision) break;
          game.move(decision.chosenMove);
        } else {
          // Random opponent plays uniform random legal move
          const legal = game.moves({ verbose: true });
          if (legal.length === 0) break;
          const randomMove = legal[Math.floor(prng() * legal.length)];
          game.move(randomMove);
        }
      }

      // Record result
      let reason = 'Remis ved 50-trekk / avkortet';
      if (game.isCheckmate()) {
        const winner = game.turn() === 'w' ? 'b' : 'w';
        reason = winner === openZeroColor ? 'Sjakkmatt til OpenZero' : 'Sjakkmatt til Motstander';
        if (winner === openZeroColor) {
          wins++;
          if (openZeroColor === 'w') whiteWins++;
          else blackWins++;
        } else {
          losses++;
          if (openZeroColor === 'w') whiteLosses++;
          else blackLosses++;
        }
      } else {
        // Draw
        draws++;
        if (openZeroColor === 'w') whiteDraws++;
        else blackDraws++;
        if (game.isStalemate()) reason = 'Remis ved patt';
        else if (game.isThreefoldRepetition()) reason = 'Remis ved gjentakelse';
        else if (game.isInsufficientMaterial()) reason = 'Remis ved utilstrekkelig materiell';
      }

      terminationReasons[reason] = (terminationReasons[reason] || 0) + 1;

      if ((gameIdx + 1) % 10 === 0 && onProgress) {
        onProgress(gameIdx + 1, totalGames);
        await new Promise((r) => setTimeout(r, 10));
      }
    }

    const scoreTotal = wins + 0.5 * draws;
    const scorePercent = Number(((scoreTotal / totalGames) * 100).toFixed(1));
    const p = Math.max(0.01, Math.min(0.99, scoreTotal / totalGames));
    const uncertaintyPercent = Number((Math.sqrt((p * (1 - p)) / totalGames) * 100).toFixed(1));

    // Internal rating relative to random play (0 Elo baseline)
    // Formula: Delta R = -400 * log10(1/p - 1)
    const internalRating = Math.round(-400 * Math.log10(1 / p - 1));

    const whiteGames = half;
    const blackGames = totalGames - half;

    return {
      id: `bench_${Date.now()}`,
      timestamp: new Date().toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' }),
      totalGames,
      completedGames: totalGames,
      wins,
      draws,
      losses,
      scorePercent,
      uncertaintyPercent,
      internalRating,
      whiteStats: {
        wins: whiteWins,
        draws: whiteDraws,
        losses: whiteLosses,
        scorePercent: Number((((whiteWins + 0.5 * whiteDraws) / whiteGames) * 100).toFixed(1)),
      },
      blackStats: {
        wins: blackWins,
        draws: blackDraws,
        losses: blackLosses,
        scorePercent: Number((((blackWins + 0.5 * blackDraws) / blackGames) * 100).toFixed(1)),
      },
      terminationReasons,
      seedUsed: this.BENCHMARK_SEED,
    };
  }
}

export class BenchmarkStorage {
  private static readonly KEY = 'openzero_benchmark_records';

  public static load(): { baseline: BenchmarkResult | null; postTraining: BenchmarkResult | null } {
    try {
      const raw = localStorage.getItem(this.KEY);
      if (!raw) return { baseline: null, postTraining: null };
      return JSON.parse(raw);
    } catch {
      return { baseline: null, postTraining: null };
    }
  }

  public static save(baseline: BenchmarkResult | null, postTraining: BenchmarkResult | null) {
    try {
      localStorage.setItem(this.KEY, JSON.stringify({ baseline, postTraining }));
    } catch {
      // Storage quota safety
    }
  }

  public static clear() {
    localStorage.removeItem(this.KEY);
  }
}
