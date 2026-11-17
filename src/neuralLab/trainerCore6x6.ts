import { SerializedMlpWeights, SizedAdamOptimizer, SizedMlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { createSixBySixNet, encodeState6x6ToTensor, INPUT_DIM_6X6 } from './sixBySixBrain';
import {
  State6x6,
  Move6x6,
  createInitial6x6State,
  generateLegalMoves6x6,
  applyMove6x6,
} from './multiBoardTransferEngine';
import {
  LabTournamentBot,
  isSixBySixBrainBot,
  getColorForGeneration,
  UNMEASURED_START_RATING,
} from './labTournamentBots';
import { TrainingHyperparameters, DEFAULT_HYPERPARAMETERS } from './trainerCore';
import { SparseReplayBuffer6x6 } from './replayBuffer6x6';

/** Maks antall halvtrekk i ett parti før det avsluttes som remis (max_length). */
const MAX_PLIES_6X6 = 150;

/** Frossen referansegenerasjon (6M0, 6M1, ...) som kandidaten har målt seg mot. */
export interface SixRef {
  refId: string; // '6M0', '6M1', ...
  generationNumber: number; // tallet i refId
  mTag: string; // samme som refId
  defeatedRefId: string | null;
  weights: SerializedMlpWeights;
  weightsChecksum: number;
  wins: number;
  losses: number;
  draws: number;
  decidedGames: number;
  winRate: number;
  promotedAtTrainingGames: number;
  promotedAtDecidedGames: number;
  promotedAtOptimizerSteps: number;
  promotedAtBlockNumber: number;
  trainingMs: number;
  timestamp: string;
}

/** Løpende tall for måleblokken som pågår. */
export interface SixBlockAccumulator {
  refId: string;
  wins: number;
  losses: number;
  draws: number;
  whiteGames: number;
  blackGames: number;
  totalPlies: number;
  draws3x: number;
}

/** Én fullført måleblokk i blokkloggen. */
export interface SixBlockRow {
  blockNumber: number;
  referenceId: string;
  wins: number;
  losses: number;
  draws: number;
  decidedGames: number;
  winRate: number;
  avgPlies: number;
  draws3x: number;
  promoted: boolean;
  newRefId: string | null;
  timestamp: string;
}

/** Siste parti som vises live i brettet. */
export interface SixLiveSnapshot {
  gameNumber: number;
  whiteLabel: string;
  blackLabel: string;
  state: State6x6;
  lastMove: Move6x6 | null;
  moveNotation: string[];
}

function newBlockAccumulator(refId: string): SixBlockAccumulator {
  return {
    refId,
    wins: 0,
    losses: 0,
    draws: 0,
    whiteGames: 0,
    blackGames: 0,
    totalPlies: 0,
    draws3x: 0,
  };
}

/**
 * Trener 6×6-hjernen (478 inntak) med TD(0): kandidaten spiller mot en frossen referanse,
 * måler seg i blokker, og blir ny referanse ved terskelen. Samme læring som 5×5-motoren,
 * men med sparsom replay-buffer og egne, enkle hjelpefunksjoner.
 */
export class SixBySixTrainingLab {
  public params: TrainingHyperparameters;
  public readonly rng: SeededRandom;
  public totalTrainingGames: number = 0;
  public elapsedTrainingMs: number = 0;
  public blockCounter: number = 0;
  public gamesPerSecond: number = 0; // settes utenfra (UI)
  public recentAvgGamePlies: number = 0; // glidende snitt 0.98/0.02 som i 5×5-motoren
  public references: SixRef[] = [];
  public activeRefIndex: number = 0;
  public blockLog: SixBlockRow[] = [];
  public latestLiveSnapshot: SixLiveSnapshot | null = null;
  public currentBlock: SixBlockAccumulator;
  public candidateGamesPlayed: number = 0;
  public candidateDecidedGames: number = 0;
  public candidateOptimizerSteps: number = 0;
  public candidateTrainingMoves: number = 0;
  public lastLoss: number = 0;
  public candidateInheritedGames: number = 0; // treningspartier arvet fra startboten (for epsilon og total)

  private onlineNet!: SizedMlpValueNetwork;
  private targetNet!: SizedMlpValueNetwork;
  private optimizer!: SizedAdamOptimizer;
  private replay!: SparseReplayBuffer6x6;
  private cachedOpponentNet: SizedMlpValueNetwork | null = null;
  private nextIndex: number = 0;
  private colorScheduleCursor: number = 0;
  private currentEpsilon: number = 0;
  private isSetUp: boolean = false;

  // Forhåndsallokerte buffere for hot loop
  private tempInput: Float32Array = new Float32Array(INPUT_DIM_6X6);
  private scoreBuf: Float64Array = new Float64Array(256);
  private batchS: Float32Array[] = [];
  private batchSNext: Float32Array[] = [];
  private batchRewards: Float32Array = new Float32Array(0);
  private batchTerminals: Uint8Array = new Uint8Array(0);
  private batchTargets: Float32Array = new Float32Array(0);

  constructor(seed: number, params?: Partial<TrainingHyperparameters>) {
    this.params = {
      ...DEFAULT_HYPERPARAMETERS,
      minReplayBeforeTrain: 256,
      replayCapacity: 60000,
      ...(params ?? {}),
    };
    this.rng = new SeededRandom(seed);
    this.currentBlock = newBlockAccumulator('');
  }

  public getActiveRef(): SixRef {
    return this.references[this.activeRefIndex];
  }

  /** Neste generasjonsnummer for en ny 6M-bot (brukes til navn). */
  public getNextGenerationNumber(): number {
    return this.nextIndex;
  }

  /**
   * Klargjør kandidat (fra startboten), motpart (første frosne referanse) og tellere.
   * Kaster feil hvis en av botene ikke har 6×6-hjerne.
   */
  public setup(startBot: LabTournamentBot, opponentBot: LabTournamentBot, nextIndex: number): void {
    if (!isSixBySixBrainBot(startBot) || !isSixBySixBrainBot(opponentBot)) {
      throw new Error('Trenerlaben 6×6 krever 6×6-hjerner (brainFormat 6x6) for både start- og motpartsbot');
    }

    this.onlineNet = createSixBySixNet(startBot.weights);
    this.targetNet = this.onlineNet.clone();
    this.optimizer = new SizedAdamOptimizer(INPUT_DIM_6X6);
    this.replay = new SparseReplayBuffer6x6(this.params.replayCapacity);

    this.candidateGamesPlayed = startBot.trainingGames;
    this.candidateInheritedGames = startBot.trainingGames;
    this.candidateOptimizerSteps = startBot.optimizerSteps;
    this.candidateDecidedGames = startBot.decidedGames;
    this.candidateTrainingMoves = 0;
    this.lastLoss = 0;

    this.references = [
      {
        refId: opponentBot.mTag,
        generationNumber: opponentBot.generationIndex,
        mTag: opponentBot.mTag,
        defeatedRefId: opponentBot.defeatedRefId ?? null,
        weights: opponentBot.weights,
        weightsChecksum: opponentBot.weightsChecksum,
        wins: 0,
        losses: 0,
        draws: 0,
        decidedGames: opponentBot.decidedGames,
        winRate: opponentBot.qualifyingWinRate ?? 0,
        promotedAtTrainingGames: opponentBot.trainingGames,
        promotedAtDecidedGames: opponentBot.decidedGames,
        promotedAtOptimizerSteps: opponentBot.optimizerSteps,
        promotedAtBlockNumber: 0,
        trainingMs: opponentBot.trainingMs,
        timestamp: opponentBot.createdAtIso,
      },
    ];
    this.activeRefIndex = 0;
    this.refreshOpponentNet();

    this.nextIndex = nextIndex;
    this.blockCounter = 0;
    this.blockLog = [];
    this.currentBlock = newBlockAccumulator(opponentBot.mTag);
    this.totalTrainingGames = 0;
    this.elapsedTrainingMs = 0;
    this.colorScheduleCursor = 0;
    this.recentAvgGamePlies = 0;
    this.latestLiveSnapshot = null;

    const bs = this.params.batchSize;
    this.batchS = [];
    this.batchSNext = [];
    for (let i = 0; i < bs; i++) {
      this.batchS.push(new Float32Array(INPUT_DIM_6X6));
      this.batchSNext.push(new Float32Array(INPUT_DIM_6X6));
    }
    this.batchRewards = new Float32Array(bs);
    this.batchTerminals = new Uint8Array(bs);
    this.batchTargets = new Float32Array(bs);

    this.isSetUp = true;
  }

  /**
   * Spiller ett parti. Kandidatens farge veksler mellom partiene.
   * Etter hvert trekk (begge sider) lagres overgangen, og et TD-steg tas med jevne mellomrom.
   * Når blokken er full, vurderes terskelen og eventuelt en ny referanse.
   */
  public runSingleTrainingGame(captureSnapshot: boolean = false): {
    plies: number;
    terminationReason: string;
    blockCompleted: boolean;
    completedBlock: SixBlockRow | null;
    promoted: SixRef | null;
  } {
    if (!this.isSetUp) {
      throw new Error('Kall setup() før runSingleTrainingGame()');
    }

    const t0 = performance.now();

    const candidateColor: 1 | -1 = this.colorScheduleCursor % 2 === 0 ? 1 : -1;
    this.colorScheduleCursor = (this.colorScheduleCursor + 1) % 2;

    const activeRef = this.getActiveRef();
    this.currentEpsilon = this.computeEpsilon();

    let state = createInitial6x6State();
    let prevStateBeforeLastMove: State6x6 | null = null;
    let lastMove: Move6x6 | null = null;
    const moveNotation: string[] = [];

    while (!state.isTerminal && state.plyCount < MAX_PLIES_6X6) {
      let chosen: { move: Move6x6; nextState: State6x6 };
      if (state.turn === candidateColor) {
        chosen = this.chooseMove(state, this.onlineNet, this.currentEpsilon, true);
      } else {
        chosen = this.chooseMove(state, this.getOpponentNet(), 0, false);
      }

      const nextState = chosen.nextState;
      lastMove = chosen.move;
      if (captureSnapshot) moveNotation.push(chosen.move.uci);

      const terminalReward = nextState.isTerminal
        ? nextState.terminalWinner === state.turn
          ? 1.0
          : 0.0
        : 0.0;
      this.replay.push(state, nextState, terminalReward, nextState.isTerminal);

      if (
        nextState.isTerminal &&
        nextState.terminalWinner === state.turn &&
        prevStateBeforeLastMove !== null
      ) {
        // Taperens siste trekk får straffen -1 (sett fra taperens side)
        this.replay.push(prevStateBeforeLastMove, state, -1.0, true);
      }

      prevStateBeforeLastMove = state;
      this.candidateTrainingMoves++;

      if (
        this.replay.size >= this.params.minReplayBeforeTrain &&
        this.candidateTrainingMoves % this.params.movesPerOptimizerStep === 0
      ) {
        this.runTdStep();
      }

      state = nextState;
    }

    const gameMs = Math.max(0.1, performance.now() - t0);
    this.elapsedTrainingMs += gameMs;
    this.candidateGamesPlayed++;
    this.totalTrainingGames++;

    const plies = state.plyCount;
    this.recentAvgGamePlies =
      this.recentAvgGamePlies === 0 ? plies : 0.98 * this.recentAvgGamePlies + 0.02 * plies;

    const terminationReason = state.isTerminal ? state.terminationReason : 'max_length';

    const blk = this.currentBlock;
    if (candidateColor === 1) blk.whiteGames++;
    else blk.blackGames++;
    blk.totalPlies += plies;
    if (terminationReason === 'threefold_repetition') blk.draws3x++;

    if (state.isTerminal && state.terminalWinner === candidateColor) {
      blk.wins++;
      this.candidateDecidedGames++;
    } else if (!state.isTerminal || state.terminalWinner === 0) {
      blk.draws++;
    } else {
      blk.losses++;
      this.candidateDecidedGames++;
    }

    if (captureSnapshot) {
      this.latestLiveSnapshot = {
        gameNumber: this.totalTrainingGames,
        whiteLabel: candidateColor === 1 ? 'Kandidat' : `Frossen ${activeRef.refId}`,
        blackLabel: candidateColor === -1 ? 'Kandidat' : `Frossen ${activeRef.refId}`,
        state,
        lastMove,
        moveNotation,
      };
    }

    let blockCompleted = false;
    let completedBlock: SixBlockRow | null = null;
    let promoted: SixRef | null = null;

    if (blk.wins + blk.losses >= this.params.decidedGamesPerBlock) {
      const fin = this.finalizeBlock(activeRef);
      blockCompleted = true;
      completedBlock = fin.row;
      promoted = fin.promoted;
    }

    return {
      plies,
      terminationReason,
      blockCompleted,
      completedBlock,
      promoted,
    };
  }

  public serializeCandidateWeights(): SerializedMlpWeights {
    return this.onlineNet.serializeWeights();
  }

  public getCandidateWeightNorm(): number {
    return this.onlineNet.getWeightNormL2();
  }

  /** Epsilon-plan som i NeuralCandidateAgent.updateEpsilon, basert på alle kandidatpartier (inkl. arvede). */
  private computeEpsilon(): number {
    const progress = Math.min(
      1.0,
      this.candidateGamesPlayed / Math.max(1, this.params.epsilonDecayGames)
    );
    return this.params.epsilonStart + progress * (this.params.epsilonEnd - this.params.epsilonStart);
  }

  private getOpponentNet(): SizedMlpValueNetwork {
    if (!this.cachedOpponentNet) {
      this.refreshOpponentNet();
    }
    return this.cachedOpponentNet as SizedMlpValueNetwork;
  }

  private refreshOpponentNet(): void {
    this.cachedOpponentNet = createSixBySixNet(this.getActiveRef().weights);
  }

  /**
   * Velger trekk for én side. Med utforskning (kandidaten) trekkes et tilfeldig lovlig trekk med
   * sannsynlighet epsilon. Ellers scores hvert trekk med nettet: -V(neste stilling), og en
   * tilfeldig blant likeverdige velges. Terminale stillinger scores direkte (1 for seier, 0 ellers).
   */
  private chooseMove(
    state: State6x6,
    net: SizedMlpValueNetwork,
    epsilon: number,
    exploratory: boolean
  ): { move: Move6x6; nextState: State6x6 } {
    const legal = generateLegalMoves6x6(state);
    if (legal.length === 0) {
      throw new Error('Ingen lovlige trekk i 6×6-treningen');
    }

    if (exploratory && epsilon > 0 && this.rng.nextFloat() < epsilon) {
      const move = legal[this.rng.nextInt(legal.length)];
      return { move, nextState: applyMove6x6(state, move) };
    }

    const n = legal.length;
    if (this.scoreBuf.length < n) {
      this.scoreBuf = new Float64Array(n * 2);
    }
    const scores = this.scoreBuf;
    const nextStates: State6x6[] = new Array(n);

    let bestScore = -Infinity;
    for (let i = 0; i < n; i++) {
      const next = applyMove6x6(state, legal[i]);
      nextStates[i] = next;
      let score: number;
      if (next.isTerminal) {
        score = next.terminalWinner === state.turn ? 1.0 : 0.0;
      } else {
        encodeState6x6ToTensor(next, this.tempInput, 0);
        score = -net.forward(this.tempInput);
      }
      scores[i] = score;
      if (score > bestScore) bestScore = score;
    }

    let ties = 0;
    for (let i = 0; i < n; i++) {
      if (Math.abs(scores[i] - bestScore) <= 1e-7) ties++;
    }

    let pick = ties > 1 ? this.rng.nextInt(ties) : 0;
    let chosenIdx = 0;
    for (let i = 0; i < n; i++) {
      if (Math.abs(scores[i] - bestScore) <= 1e-7) {
        if (pick === 0) {
          chosenIdx = i;
          break;
        }
        pick--;
      }
    }

    return { move: legal[chosenIdx], nextState: nextStates[chosenIdx] };
  }

  /** Ett TD(0)-steg: minibatch, Huber-tap via Adam, og Polyak-oppdatering av målnettet. */
  private runTdStep(): void {
    const p = this.params;
    const actual = this.replay.sampleBatch(
      p.batchSize,
      this.rng,
      this.batchS,
      this.batchSNext,
      this.batchRewards,
      this.batchTerminals
    );

    for (let i = 0; i < actual; i++) {
      if (this.batchTerminals[i] === 1) {
        this.batchTargets[i] = this.batchRewards[i];
      } else {
        this.batchTargets[i] = -p.gamma * this.targetNet.forward(this.batchSNext[i], 0, false);
      }
    }

    const info = this.optimizer.stepBatch(
      this.onlineNet,
      this.batchS,
      this.batchTargets,
      actual,
      p.learningRate,
      p.huberDelta,
      p.maxGradNorm
    );

    this.targetNet.polyakUpdateFrom(this.onlineNet, p.tau);
    this.candidateOptimizerSteps++;
    this.lastLoss = info.meanLoss;
  }

  /**
   * Avslutter den pågående blokken. Ved terskelen lagres kandidaten som ny referanse, og
   * en ny blokk starter mot den. Ellers starter en ny blokk mot samme referanse.
   */
  private finalizeBlock(activeRef: SixRef): { row: SixBlockRow; promoted: SixRef | null } {
    const blk = this.currentBlock;
    const decided = blk.wins + blk.losses;
    const totalGames = blk.wins + blk.losses + blk.draws;
    const winRate = blk.wins / Math.max(1, decided);
    const isPromoted = winRate >= this.params.promotionWinRateThreshold;
    const timestamp = new Date().toISOString();

    this.blockCounter++;

    const newRefId = isPromoted ? `6M${this.nextIndex}` : null;
    const row: SixBlockRow = {
      blockNumber: this.blockCounter,
      referenceId: blk.refId,
      wins: blk.wins,
      losses: blk.losses,
      draws: blk.draws,
      decidedGames: decided,
      winRate,
      avgPlies: blk.totalPlies / Math.max(1, totalGames),
      draws3x: blk.draws3x,
      promoted: isPromoted,
      newRefId,
      timestamp,
    };
    this.blockLog.push(row);

    let promoted: SixRef | null = null;
    if (isPromoted && newRefId !== null) {
      promoted = {
        refId: newRefId,
        generationNumber: this.nextIndex,
        mTag: newRefId,
        defeatedRefId: activeRef.refId,
        weights: this.onlineNet.serializeWeights(),
        weightsChecksum: this.onlineNet.getWeightsChecksum(),
        wins: blk.wins,
        losses: blk.losses,
        draws: blk.draws,
        decidedGames: decided,
        winRate,
        promotedAtTrainingGames: this.candidateGamesPlayed,
        promotedAtDecidedGames: this.candidateDecidedGames,
        promotedAtOptimizerSteps: this.candidateOptimizerSteps,
        promotedAtBlockNumber: this.blockCounter,
        trainingMs: this.elapsedTrainingMs,
        timestamp,
      };
      this.nextIndex++;
      this.references.push(promoted);
      this.activeRefIndex = this.references.length - 1;
      this.refreshOpponentNet();
    }

    this.currentBlock = newBlockAccumulator(this.getActiveRef().refId);

    return { row, promoted };
  }
}

/**
 * Lager en LabTournamentBot for en forfremmet 6M-referanse. Kumulative tall (partier, steg,
 * trening) tas fra referansen og startboten.
 */
export function sixRefToBot(
  ref: SixRef,
  startBot: LabTournamentBot,
  defeatedBot: LabTournamentBot | null,
  cumulativeTrainingGames: number
): LabTournamentBot {
  const bot: LabTournamentBot = {
    id: `lab_${ref.refId}`,
    mTag: ref.refId,
    generationIndex: ref.generationNumber,
    name: `${ref.refId} · Frossen generasjon (${Math.round(ref.winRate * 100)}% mot ${ref.defeatedRefId})`,
    modelVersionId: `sixbysix_${ref.refId}`,
    source: 'lab_frozen_ref',
    trainingGames: cumulativeTrainingGames,
    decidedGames: ref.promotedAtDecidedGames,
    optimizerSteps: ref.promotedAtOptimizerSteps,
    trainingMs: startBot.trainingMs + ref.trainingMs,
    qualifyingWinRate: ref.winRate,
    defeatedRefId: ref.defeatedRefId,
    holdOutProbeScore: 0,
    weightNormL2: createSixBySixNet(ref.weights).getWeightNormL2(),
    weightsChecksum: ref.weightsChecksum,
    initialLabElo: UNMEASURED_START_RATING,
    tournamentGamesPlayed: 0,
    ratingByFormat: {},
    gamesByFormat: {},
    ratingUpdatedAtByFormat: {},
    searchDepth: 0,
    colorHex: getColorForGeneration(ref.generationNumber),
    createdAtIso: ref.timestamp,
    weights: ref.weights,
    brainFormat: '6x6',
    sixBySixSourceTag: startBot.sixBySixSourceTag ?? startBot.mTag,
    sixBySixParentId: defeatedBot ? defeatedBot.id : startBot.id,
  };
  return bot;
}
