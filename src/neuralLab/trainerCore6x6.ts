import { SerializedMlpWeights, SizedAdamOptimizer, SizedMlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import { createSixBySixNet, INPUT_DIM_6X6 } from './sixBySixBrain';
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
import { SparseReplayBuffer6x6, BoardFactEncoder } from './replayBuffer6x6';
import {
  LearningOptions,
  GenerationOptions,
  DEFAULT_LEARNING_OPTIONS,
  DEFAULT_GENERATION_OPTIONS,
  normalizeLearningOptions,
  normalizeGenerationOptions,
} from './teacherOptions';
import { teacherTargetD1_6x6 } from './teacherTarget6x6';
import { teacherTargetD1_6x6V2 } from './teacherTarget6x6V2';
import {
  FeatureSet6x6Id,
  FEATURE_SET_6X6_DIMS,
  createNetForFeatureSet6x6,
  createOptimizerForFeatureSet6x6,
  encodeStateForNet6x6,
  encodeWithFeatures6x6,
} from './featureSets6x6';

/** Maks antall halvtrekk i ett parti før det avsluttes som remis (max_length). */
const MAX_PLIES_6X6 = 150;

/** Felles tom repetisjonstabell for minimale stillinger som bare brukes til fakta (ingen gjentakelser). */
const NO_REPETITIONS: Map<string, number> = new Map();

/**
 * Bygger 6×6-nettet for en vektliste. Uten inntakssett: dagens 478-nett (uendret). Med sett: nett med
 * inntakssettets størrelse og vektlengde-sjekk (feil kaster norsk Error).
 */
function buildSixBySixNet(
  weights: SerializedMlpWeights,
  featureSet: FeatureSet6x6Id | undefined
): SizedMlpValueNetwork {
  if (featureSet === undefined) return createSixBySixNet(weights);
  const net = createNetForFeatureSet6x6(featureSet);
  if (weights.params.length !== net.params.length) {
    throw new Error(
      `6MV2-vekter må ha ${net.params.length} verdier (inntakssett ${featureSet}), fikk ${weights.params.length}`
    );
  }
  net.restoreWeights(weights);
  return net;
}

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
  // Metadata for generasjonen (plan 033, som i 5×5). Mangler på startmodellen og eldre referanser.
  generationMode?: 'time' | 'winrate';
  generationMinutes?: number;
  teacher?: 'D1' | 'none';
  teacherOn?: boolean;
  /** Faktisk klokketid generasjonen brukte (sekunder, injisert klokke). */
  wallClockSeconds?: number;
  /** Antall treningspartier i generasjonen. */
  gamesPlayed?: number;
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

/** Én fullført (eller tidsavbrutt) måleblokk i blokkloggen. */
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
  /** false når blokken ble lukket av klokken før den var full (tidsmodus). */
  isComplete: boolean;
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
 * måler seg i blokker, og blir ny referanse ved terskelen (seiersmodus) eller ved klokken (tidsmodus).
 * Valgfri D1-lærer (plan 033) og samme læring som 5×5-motoren, med sparsom replay-buffer.
 */
export class SixBySixTrainingLab {
  public params: TrainingHyperparameters;
  /** Inntakssett for nettet (6MV2 = 'D'). Udefinert = dagens 6M med 478 inntak. */
  public readonly featureSet: FeatureSet6x6Id | undefined;
  /** Prefiks på nye referanse-id-er (6M eller 6MV2-). */
  public readonly refIdPrefix: string;
  /** Inntaksstørrelsen for nettet og buffere (478 eller 1198). */
  private readonly inputDim: number;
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

  // Treningslab 6×6 (plan 033). Standard er av: dagens læring og ny generasjon ved 60 % seiere.
  public learningOptions: LearningOptions = { ...DEFAULT_LEARNING_OPTIONS };
  public generationOptions: GenerationOptions = { ...DEFAULT_GENERATION_OPTIONS };
  /** Injiserbar klokke i millisekunder (tester bruker en simulert klokke). */
  public nowMs: () => number = () => Date.now();
  /** Starttid for pågående generasjon. null = starter ved neste parti. */
  public generationClockStartMs: number | null = null;
  /** Antall kandidatpartier da pågående generasjon startet. */
  private generationGamesAtStart: number = 0;
  // Egen PRNG for lærerens trekk av overganger, så treningens egen strøm er uendret.
  private teacherRng: SeededRandom;
  private tempTeacherInput: Float32Array;

  private onlineNet!: SizedMlpValueNetwork;
  private targetNet!: SizedMlpValueNetwork;
  private optimizer!: SizedAdamOptimizer;
  private replay!: SparseReplayBuffer6x6;
  private cachedOpponentNet: SizedMlpValueNetwork | null = null;
  private nextIndex: number = 0;
  private colorScheduleCursor: number = 0;
  private currentEpsilon: number = 0;
  private isSetUp: boolean = false;

  // Forhåndsallokerte buffere for hot loop (størrelse etter inntakssettet)
  private tempInput: Float32Array;
  private scoreBuf: Float64Array = new Float64Array(256);
  // Fakta-koding fra brett og tur (6MV2): minimal stilling og buffer for hele 1198-inntaket
  private factScratch: Float32Array = new Float32Array(0);
  private batchS: Float32Array[] = [];
  private batchSNext: Float32Array[] = [];
  private batchRewards: Float32Array = new Float32Array(0);
  private batchTerminals: Uint8Array = new Uint8Array(0);
  private batchTargets: Float32Array = new Float32Array(0);
  private batchTeacherTargets: Float32Array = new Float32Array(0);
  private batchHasTeacher: Uint8Array = new Uint8Array(0);

  /**
   * featureSet: inntakssett for nettet (6MV2 = 'D', 1198 inntak). Udefinert gir dagens 6M-trening (478 inntak).
   * refIdPrefix: prefikset på nye referanser (standard '6M', gir 6M0, 6M1 ...; 6MV2 bruker '6MV2-').
   */
  constructor(
    seed: number,
    params?: Partial<TrainingHyperparameters>,
    featureSet: FeatureSet6x6Id | undefined = undefined,
    refIdPrefix: string = '6M'
  ) {
    this.params = {
      ...DEFAULT_HYPERPARAMETERS,
      minReplayBeforeTrain: 256,
      replayCapacity: 60000,
      ...(params ?? {}),
    };
    this.featureSet = featureSet;
    this.refIdPrefix = refIdPrefix;
    this.inputDim = featureSet !== undefined ? FEATURE_SET_6X6_DIMS[featureSet] : INPUT_DIM_6X6;
    this.tempInput = new Float32Array(this.inputDim);
    this.tempTeacherInput = new Float32Array(this.inputDim);
    this.rng = new SeededRandom(seed);
    this.teacherRng = new SeededRandom((seed ^ 0x7e57c0de) >>> 0);
    this.currentBlock = newBlockAccumulator('');
  }

  /** Brett- og turkoder for erfaringsminnet (6MV2): fyller faktadelen 478..1197 av inntaket. */
  private readonly encodeFactsFromBoard: BoardFactEncoder = (board, turn, out) => {
    if (this.featureSet === undefined) return;
    if (this.factScratch.length !== this.inputDim) {
      this.factScratch = new Float32Array(this.inputDim);
    }
    // Fakta regnes bare av brett og tur. Feltene som ellers hører til stillingen settes til nøytrale verdier.
    const st: State6x6 = {
      board,
      turn: turn as State6x6['turn'],
      halfmoveClock: 0,
      plyCount: 0,
      positionKey: '',
      repetitionCounts: NO_REPETITIONS,
      isTerminal: false,
      terminationReason: 'ongoing',
      terminalWinner: null,
    };
    encodeWithFeatures6x6(st, this.featureSet, this.factScratch);
    out.set(this.factScratch.subarray(INPUT_DIM_6X6, this.inputDim), INPUT_DIM_6X6);
  };

  public getActiveRef(): SixRef {
    return this.references[this.activeRefIndex];
  }

  /** Neste generasjonsnummer for en ny 6M-bot (brukes til navn). */
  public getNextGenerationNumber(): number {
    return this.nextIndex;
  }

  /**
   * Setter læremodus (plan 033). Delvise valg slås sammen med standardverdier.
   * Kan kalles når som helst; gjelder fra neste overgang og treningssteg.
   */
  public setLearningOptions(partial: Partial<LearningOptions>): void {
    this.learningOptions = normalizeLearningOptions({ ...this.learningOptions, ...partial });
  }

  /**
   * Setter generasjonsmodus (plan 033). Endres modus eller minutter, starter generasjonsklokken på nytt
   * ved neste parti. Uendret verdi nullstiller ikke klokken.
   */
  public setGenerationOptions(partial: Partial<GenerationOptions>): void {
    const next = normalizeGenerationOptions({ ...this.generationOptions, ...partial });
    const changed =
      next.mode !== this.generationOptions.mode ||
      next.minutes !== this.generationOptions.minutes ||
      next.teacherGenerationMinutes !== this.generationOptions.teacherGenerationMinutes;
    this.generationOptions = next;
    if (changed) this.generationClockStartMs = null;
  }

  /** Generasjonsnummeret som trenes nå: aktiv referanse + 1 (6M0 gir 1). */
  private currentTrainingGenerationNumber(): number {
    return this.getActiveRef().generationNumber + 1;
  }

  /** Lærer på for denne generasjonen? Krever teacherEnabled og at nummeret er delelig med teacherEveryN. */
  private isTeacherGenerationNumber(generationNumber: number): boolean {
    const o = this.learningOptions;
    return o.teacherEnabled && o.teacherEveryN > 0 && generationNumber % o.teacherEveryN === 0;
  }

  /** Varighet i minutter for generasjonen (lærergenerasjoner kan ha egen tid). */
  private generationMinutesFor(teacherOn: boolean): number {
    return teacherOn ? this.generationOptions.teacherGenerationMinutes : this.generationOptions.minutes;
  }

  /** true når tidsmodus er valgt og generasjonen har vart minst sin varighet. */
  private isTimeGenerationDue(): boolean {
    if (this.generationOptions.mode !== 'time' || this.generationClockStartMs === null) return false;
    const teacherOn = this.isTeacherGenerationNumber(this.currentTrainingGenerationNumber());
    return this.nowMs() - this.generationClockStartMs >= this.generationMinutesFor(teacherOn) * 60000;
  }

  /**
   * Klargjør kandidat (fra startboten), motpart (første frosne referanse) og tellere.
   * Kaster feil hvis en av botene ikke har 6×6-hjerne.
   */
  public setup(startBot: LabTournamentBot, opponentBot: LabTournamentBot, nextIndex: number): void {
    if (!isSixBySixBrainBot(startBot) || !isSixBySixBrainBot(opponentBot)) {
      throw new Error('Trenerlaben 6×6 krever 6×6-hjerner (brainFormat 6x6) for både start- og motpartsbot');
    }

    if (this.featureSet !== undefined) {
      for (const bot of [startBot, opponentBot]) {
        if (bot.featureSet !== this.featureSet) {
          throw new Error(
            `6MV2-trening krever botter med inntakssett ${this.featureSet}, men ${bot.mTag} har ${bot.featureSet ?? 'ingen'}`
          );
        }
      }
    }

    this.onlineNet = buildSixBySixNet(startBot.weights, this.featureSet);
    this.targetNet = this.onlineNet.clone();
    this.optimizer =
      this.featureSet !== undefined
        ? createOptimizerForFeatureSet6x6(this.featureSet)
        : new SizedAdamOptimizer(INPUT_DIM_6X6);
    // Erfaringsminnet lagrer brettet bare for 6MV2, så faktadelen kan regnes ved uttak
    this.replay = new SparseReplayBuffer6x6(this.params.replayCapacity, this.featureSet !== undefined);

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
    this.generationClockStartMs = null;
    this.generationGamesAtStart = this.candidateGamesPlayed;

    const bs = this.params.batchSize;
    this.batchS = [];
    this.batchSNext = [];
    for (let i = 0; i < bs; i++) {
      this.batchS.push(new Float32Array(this.inputDim));
      this.batchSNext.push(new Float32Array(this.inputDim));
    }
    this.batchRewards = new Float32Array(bs);
    this.batchTerminals = new Uint8Array(bs);
    this.batchTargets = new Float32Array(bs);
    this.batchTeacherTargets = new Float32Array(bs);
    this.batchHasTeacher = new Uint8Array(bs);

    this.isSetUp = true;
  }

  /**
   * Spiller ett parti. Kandidatens farge veksler mellom partiene.
   * Etter hvert trekk (begge sider) lagres overgangen, og et TD-steg tas med jevne mellomrom.
   * Når blokken er full, vurderes terskelen og eventuelt en ny referanse. I tidsmodus fryses
   * kandidaten når klokken har passert generasjonens varighet, uten 60 %-krav.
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

    if (this.generationClockStartMs === null) {
      this.generationClockStartMs = this.nowMs();
    }
    const learning = this.learningOptions;
    const teacherOn = this.isTeacherGenerationNumber(this.currentTrainingGenerationNumber());
    const teacherWeight = teacherOn ? learning.teacherWeight : 0;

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

      // Lærer (plan 033): for en andel av ikke-terminale overganger regnes D1-verdien av den frosne
      // motstanderen for s, og lagres som ekstra målverdi. Terminale overganger får ingen lærer.
      let teacherValue: number | undefined = undefined;
      if (
        teacherOn &&
        !nextState.isTerminal &&
        this.teacherRng.nextFloat() < learning.teacherFraction
      ) {
        teacherValue =
          this.featureSet !== undefined
            ? teacherTargetD1_6x6V2(state, this.getOpponentNet(), this.tempTeacherInput)
            : teacherTargetD1_6x6(state, this.getOpponentNet(), this.tempTeacherInput);
      }
      this.replay.push(state, nextState, terminalReward, nextState.isTerminal, teacherValue);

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
        this.runTdStep(teacherWeight);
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

    // Tidsmodus: klokken gater, uten 60 %-krav. Ellers lukkes blokken når den er full.
    const timeDue = this.isTimeGenerationDue();
    if (timeDue || blk.wins + blk.losses >= this.params.decidedGamesPerBlock) {
      const fin = this.finalizeBlock(activeRef, { forcePromotion: timeDue });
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
    this.cachedOpponentNet = buildSixBySixNet(this.getActiveRef().weights, this.featureSet);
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
        encodeStateForNet6x6(next, net, this.tempInput);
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

  /**
   * Ett TD(0)-steg: minibatch, Huber-tap via Adam, og Polyak-oppdatering av målnettet.
   * Lærer (plan 033): for overganger med lagret lærerverdi blandes målet
   * (1 − teacherWeight) · dagens mål + teacherWeight · lærerverdi. Med vekt 0 (standard) er målet dagens.
   */
  private runTdStep(teacherWeight: number = 0): void {
    const p = this.params;
    const factEncoder = this.featureSet !== undefined ? this.encodeFactsFromBoard : undefined;
    const actual = this.replay.sampleBatch(
      p.batchSize,
      this.rng,
      this.batchS,
      this.batchSNext,
      this.batchRewards,
      this.batchTerminals,
      this.batchTeacherTargets,
      this.batchHasTeacher,
      factEncoder,
      factEncoder
    );

    for (let i = 0; i < actual; i++) {
      let target: number;
      if (this.batchTerminals[i] === 1) {
        target = this.batchRewards[i];
      } else {
        target = -p.gamma * this.targetNet.forward(this.batchSNext[i], 0, false);
      }
      if (teacherWeight > 0 && this.batchHasTeacher[i] === 1) {
        target = (1 - teacherWeight) * target + teacherWeight * this.batchTeacherTargets[i];
      }
      this.batchTargets[i] = target;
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
   * Avslutter den pågående blokken. Ved seiersmodus og terskelen (eller ved klokken i tidsmodus, med
   * forcePromotion) lagres kandidaten som ny referanse, og en ny blokk starter mot den. Ellers starter
   * en ny blokk mot samme referanse. Samme kodevei for seier og tid, slik at referansene blir like.
   */
  private finalizeBlock(
    activeRef: SixRef,
    options: { forcePromotion: boolean }
  ): { row: SixBlockRow; promoted: SixRef | null } {
    const blk = this.currentBlock;
    const decided = blk.wins + blk.losses;
    const totalGames = blk.wins + blk.losses + blk.draws;
    const winRate = blk.wins / Math.max(1, decided);
    const isComplete = decided >= this.params.decidedGamesPerBlock;
    const meetsPromotion =
      options.forcePromotion ||
      (this.generationOptions.mode === 'winrate' &&
        isComplete &&
        winRate >= this.params.promotionWinRateThreshold);
    const timestamp = new Date().toISOString();

    this.blockCounter++;

    const newRefId = meetsPromotion ? `${this.refIdPrefix}${this.nextIndex}` : null;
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
      isComplete,
      promoted: meetsPromotion,
      newRefId,
      timestamp,
    };
    this.blockLog.push(row);

    let promoted: SixRef | null = null;
    if (meetsPromotion && newRefId !== null) {
      promoted = this.freezeCandidateAsNewReference(activeRef, {
        refId: newRefId,
        winRate,
        decided,
        timestamp,
        blockNumber: this.blockCounter,
      });
    }

    this.currentBlock = newBlockAccumulator(this.getActiveRef().refId);

    return { row, promoted };
  }

  /**
   * Felles kodevei for å fryse kandidaten som ny frossen referanse M_{k+1}. Brukes både ved
   * seiersterskelen og ved klokken (tidsmodus). Motparten byttes, og klokken og partitelleren
   * starter på nytt for den nye generasjonen.
   */
  private freezeCandidateAsNewReference(
    activeRef: SixRef,
    stats: {
      refId: string;
      winRate: number;
      decided: number;
      timestamp: string;
      blockNumber: number;
    }
  ): SixRef {
    // Metadata for generasjonen som nå avsluttes (før den nye referansen settes inn)
    const closingGenNumber = this.currentTrainingGenerationNumber();
    const teacherOn = this.isTeacherGenerationNumber(closingGenNumber);
    const nowMs = this.nowMs();
    const wallClockSeconds =
      this.generationClockStartMs === null
        ? 0
        : Math.max(0, (nowMs - this.generationClockStartMs) / 1000);
    const gamesPlayed = this.candidateGamesPlayed - this.generationGamesAtStart;

    const promoted: SixRef = {
      refId: stats.refId,
      generationNumber: this.nextIndex,
      mTag: stats.refId,
      defeatedRefId: activeRef.refId,
      weights: this.onlineNet.serializeWeights(),
      weightsChecksum: this.onlineNet.getWeightsChecksum(),
      wins: this.currentBlock.wins,
      losses: this.currentBlock.losses,
      draws: this.currentBlock.draws,
      decidedGames: stats.decided,
      winRate: stats.winRate,
      promotedAtTrainingGames: this.candidateGamesPlayed,
      promotedAtDecidedGames: this.candidateDecidedGames,
      promotedAtOptimizerSteps: this.candidateOptimizerSteps,
      promotedAtBlockNumber: stats.blockNumber,
      trainingMs: this.elapsedTrainingMs,
      timestamp: stats.timestamp,
      generationMode: this.generationOptions.mode,
      generationMinutes: this.generationMinutesFor(teacherOn),
      teacher: teacherOn ? 'D1' : 'none',
      teacherOn,
      wallClockSeconds,
      gamesPlayed,
    };
    this.nextIndex++;
    this.references.push(promoted);
    this.activeRefIndex = this.references.length - 1;
    this.refreshOpponentNet();

    // Ny generasjon starter: klokken og partiteller nullstilles
    this.generationClockStartMs = nowMs;
    this.generationGamesAtStart = this.candidateGamesPlayed;

    return promoted;
  }
}

/**
 * Lager en LabTournamentBot for en forfremmet 6M-referanse. Kumulative tall (partier, steg,
 * trening) tas fra referansen og startboten. Generasjonsmetadata (plan 033) følger med.
 */
export function sixRefToBot(
  ref: SixRef,
  startBot: LabTournamentBot,
  defeatedBot: LabTournamentBot | null,
  cumulativeTrainingGames: number,
  featureSet: FeatureSet6x6Id | undefined = undefined
): LabTournamentBot {
  const bot: LabTournamentBot = {
    ...(featureSet !== undefined ? { featureSet } : {}),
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
    weightNormL2: buildSixBySixNet(ref.weights, featureSet).getWeightNormL2(),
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
    generationMode: ref.generationMode,
    generationMinutes: ref.generationMinutes,
    teacher: ref.teacher,
    teacherOn: ref.teacherOn,
    wallClockSeconds: ref.wallClockSeconds,
    gamesPlayed: ref.gamesPlayed,
  };
  return bot;
}
