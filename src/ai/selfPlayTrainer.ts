import { Chess } from 'chess.js';
import { boardToTensor } from './boardTensor';
import { NeuralValueNetwork } from './neuralNetwork';
import { CandidateSelector } from './candidateSelector';

export interface RecordedPosition {
  ply: number;
  fen: string;
  turn: 'w' | 'b';
  inputTensor: Float32Array;
  networkPrediction: number;
  target: number;
  movePlayed: string;
  isTerminal: boolean;
  explanation: string;
}

export interface SelfPlayGame {
  gameId: number;
  status: 'completed' | 'aborted';
  winner: 'w' | 'b' | 'draw' | 'aborted';
  terminationReason: string;
  totalPlies: number;
  positions: RecordedPosition[];
  durationMs: number;
  mseLoss?: number;
}

export interface TrainingStats {
  completedGames: number;
  abortedGames: number;
  totalUpdates: number;
  totalPositionsTrained: number;
  whiteWins: number;
  blackWins: number;
  draws: number;
  drawReasons: Record<string, number>;
  avgPlies: number;
  lastMseLoss: number;
  gamesPerMinute: number;
  elapsedSeconds: number;
}

export class SelfPlayTrainer {
  public static lastInspectedGame: SelfPlayGame | null = null;
  public static isTraining = false;
  private static stopRequested = false;

  // Aggregate statistics across training
  public static stats: TrainingStats = {
    completedGames: 0,
    abortedGames: 0,
    totalUpdates: 0,
    totalPositionsTrained: 0,
    whiteWins: 0,
    blackWins: 0,
    draws: 0,
    drawReasons: {},
    avgPlies: 0,
    lastMseLoss: 0,
    gamesPerMinute: 0,
    elapsedSeconds: 0,
  };

  /**
   * Plays a single self-play game from the starting chess position.
   * If the game reaches maxPlies without finishing, it is marked as 'aborted'
   * and strictly excluded from training.
   */
  public static playSingleGame(
    network: NeuralValueNetwork,
    epsilon = 0.2,
    maxPlies = 140
  ): SelfPlayGame {
    const startTime = performance.now();
    const game = new Chess();
    const recordedSteps: Array<{
      ply: number;
      fen: string;
      turn: 'w' | 'b';
      tensor: Float32Array;
      prediction: number;
      moveSan: string;
    }> = [];

    let plies = 0;
    while (!game.isGameOver() && plies < maxPlies) {
      plies++;
      const currentFen = game.fen();
      const currentTurn = game.turn();
      const tensor = boardToTensor(game);
      const prediction = network.evaluate(tensor);

      const decision = CandidateSelector.selectMove(game, network, epsilon);
      if (!decision) break;

      recordedSteps.push({
        ply: plies,
        fen: currentFen,
        turn: currentTurn,
        tensor,
        prediction,
        moveSan: decision.chosenMove.san,
      });

      game.move({
        from: decision.chosenMove.from,
        to: decision.chosenMove.to,
        promotion: decision.chosenMove.promotion || 'q',
      });
    }

    const durationMs = Math.round(performance.now() - startTime);

    // Check if game reached max length without terminal finish -> Abort
    if (!game.isGameOver()) {
      network.abortedGamesCount++;
      this.stats.abortedGames++;

      const abortedGame: SelfPlayGame = {
        gameId: network.gamesPlayedCount + network.abortedGamesCount,
        status: 'aborted',
        winner: 'aborted',
        terminationReason: `Maksimal partilengde nådd (${maxPlies} halvtrekk uten avgjørelse) – Avbrutt og utelatt fra trening`,
        totalPlies: plies,
        positions: [],
        durationMs,
      };
      this.lastInspectedGame = abortedGame;
      return abortedGame;
    }

    // Determine actual rule-based outcome
    let winner: 'w' | 'b' | 'draw' = 'draw';
    let terminationReason = '';

    if (game.isCheckmate()) {
      winner = game.turn() === 'w' ? 'b' : 'w';
      terminationReason = winner === 'w' ? 'Sjakkmatt til Hvit' : 'Sjakkmatt til Svart';
    } else if (game.isStalemate()) {
      winner = 'draw';
      terminationReason = 'Remis ved patt';
    } else if (game.isThreefoldRepetition()) {
      winner = 'draw';
      terminationReason = 'Remis ved tre gangers stillingsgjentakelse';
    } else if (game.isInsufficientMaterial()) {
      winner = 'draw';
      terminationReason = 'Remis ved utilstrekkelig materiell';
    } else {
      winner = 'draw';
      terminationReason = 'Remis etter 50-trekksregelen';
    }

    // Build recorded positions with explicit outcome-based targets (+0.99, -0.99, 0.0)
    const positions: RecordedPosition[] = recordedSteps.map((step) => {
      let target = 0.0;
      let explanation = '';

      if (winner === 'draw') {
        target = 0.0;
        explanation = `Remisparti (${terminationReason}). Læringsmålet for ${step.turn === 'w' ? 'Hvit' : 'Svart'} er 0.0.`;
      } else if (step.turn === winner) {
        target = 0.99;
        explanation = `${step.turn === 'w' ? 'Hvit' : 'Svart'} trakk i denne stillingen og vant partiet (${terminationReason}). Læringsmålet er derfor +0.99.`;
      } else {
        target = -0.99;
        explanation = `${step.turn === 'w' ? 'Hvit' : 'Svart'} trakk i denne stillingen og tapte partiet (${terminationReason}). Læringsmålet er derfor -0.99.`;
      }

      return {
        ply: step.ply,
        fen: step.fen,
        turn: step.turn,
        inputTensor: step.tensor,
        networkPrediction: step.prediction,
        target,
        movePlayed: step.moveSan,
        isTerminal: false,
        explanation,
      };
    });

    // Add final terminal position
    if (positions.length > 0) {
      const last = positions[positions.length - 1];
      positions.push({
        ply: plies + 1,
        fen: game.fen(),
        turn: game.turn(),
        inputTensor: boardToTensor(game),
        networkPrediction: network.evaluate(boardToTensor(game)),
        target: winner === 'draw' ? 0.0 : (game.turn() === winner ? 0.99 : -0.99),
        movePlayed: 'Slutt',
        isTerminal: true,
        explanation: `Terminal stilling (${terminationReason}). Partiet er avsluttet.`,
      });
    }

    // Train on actual game outcome
    const trainingBatch = positions.slice(0, -1).map((p) => ({
      input: p.inputTensor,
      target: p.target,
    }));

    const mseLoss = network.trainBatch(trainingBatch);
    network.gamesPlayedCount++;

    // Update aggregate stats
    this.stats.completedGames++;
    this.stats.totalUpdates = network.trainingUpdatesCount;
    this.stats.totalPositionsTrained = network.trainedPositionsCount;
    this.stats.lastMseLoss = mseLoss;
    if (winner === 'w') this.stats.whiteWins++;
    else if (winner === 'b') this.stats.blackWins++;
    else {
      this.stats.draws++;
      this.stats.drawReasons[terminationReason] = (this.stats.drawReasons[terminationReason] || 0) + 1;
    }
    this.stats.avgPlies = Math.round(
      (this.stats.avgPlies * (this.stats.completedGames - 1) + plies) / this.stats.completedGames
    );

    const completedGame: SelfPlayGame = {
      gameId: network.gamesPlayedCount,
      status: 'completed',
      winner,
      terminationReason,
      totalPlies: plies,
      positions,
      durationMs,
      mseLoss,
    };

    this.lastInspectedGame = completedGame;
    return completedGame;
  }

  public static stopTraining() {
    this.stopRequested = true;
    this.isTraining = false;
  }

  /**
   * Runs an asynchronous training session of targetGames in non-blocking batches.
   */
  public static async runTrainingSession(
    network: NeuralValueNetwork,
    targetGames: number,
    epsilon: number,
    onProgress?: (completed: number, target: number, latestGame: SelfPlayGame) => void
  ): Promise<void> {
    if (this.isTraining) return;
    this.isTraining = true;
    this.stopRequested = false;

    let gamesDone = 0;
    const sessionStartTime = performance.now();

    while (gamesDone < targetGames && !this.stopRequested) {
      // Run a chunk of 5 games
      const chunkSize = Math.min(5, targetGames - gamesDone);
      let lastGame: SelfPlayGame | null = null;

      for (let i = 0; i < chunkSize; i++) {
        lastGame = this.playSingleGame(network, epsilon);
        if (lastGame.status === 'completed') {
          gamesDone++;
        }
      }

      const elapsedSec = (performance.now() - sessionStartTime) / 1000;
      this.stats.elapsedSeconds = Math.round(elapsedSec);
      this.stats.gamesPerMinute = Math.round((gamesDone / (elapsedSec || 1)) * 60);

      if (lastGame && onProgress) {
        onProgress(gamesDone, targetGames, lastGame);
      }

      // Yield 15ms to UI thread for smooth interactivity
      await new Promise((resolve) => setTimeout(resolve, 15));
    }

    this.isTraining = false;
    this.stopRequested = false;
    network.saveToStorage();
  }
}
