import { Chess, type Move } from 'chess.js';
import { SerializedMlpWeights, SizedAdamOptimizer, SizedMlpValueNetwork } from './mlpNetwork';
import { SeededRandom } from './prng';
import {
  INPUT_DIM_8X8,
  createEightByEightNet,
  encodeState8x8ToTensor,
  positionKey8x8,
} from './eightByEightBrain';
import { algebraicToSquare8x8, extractInt8Board8x8FromChess } from './multiBoardTransferEngine';
import {
  LabTournamentBot,
  isEightByEightBrainBot,
  getColorForGeneration,
  UNMEASURED_START_RATING,
} from './labTournamentBots';
import { TrainingHyperparameters, DEFAULT_HYPERPARAMETERS } from './trainerCore';
import {
  SparseReplayBuffer8x8,
  BoardFactEncoder8x8,
  BoardRecord8x8,
  newBoardRecord8x8,
} from './replayBuffer8x8';
import {
  FeatureSet8x8Id,
  FEATURE_SET_8X8_DIMS,
  createNetForFeatureSet8x8,
  createOptimizerForFeatureSet8x8,
  encodeStateForNet8x8,
  encodeWithFeatures8x8,
} from './featureSets8x8';
import {
  CastleRights8x8,
  computeFacts8x8FromRecord,
  createFacts8x8,
  Facts8x8,
  fenFromBoard8x8,
} from './chessFacts8x8';

/** Maks antall halvtrekk i ett parti før det avsluttes som remis (max_length). */
export const MAX_PLIES_8X8 = 200;

/** Felles tom repetisjonstabell for fakta-koding (fakta bruker ikke gjentakelser). */
const NO_REPETITIONS_8X8: Map<string, number> = new Map();

/** Gjenbrukt fakta-buffer for encodeFacts8x8FromRecord. Fylles på nytt for hver stilling. */
let recordFacts: Facts8x8 | null = null;

/**
 * Bygger 8×8-nettet for en vektliste. Uten inntakssett: dagens 842-nett (uendret). Med sett: nett med
 * inntakssettets størrelse og vektlengde-sjekk (feil kaster norsk Error).
 */
function buildEightNet(
  weights: SerializedMlpWeights,
  featureSet: FeatureSet8x8Id | undefined
): SizedMlpValueNetwork {
  if (featureSet === undefined) return createEightByEightNet(weights);
  const net = createNetForFeatureSet8x8(featureSet);
  if (weights.params.length !== net.params.length) {
    throw new Error(
      `8MV2-vekter må ha ${net.params.length} verdier (inntakssett ${featureSet}), fikk ${weights.params.length}`
    );
  }
  net.restoreWeights(weights);
  return net;
}

/** Skriver brett, tur, rokaderettigheter og en passant-felt for stillingen i `chess` til `rec`. */
export function fillBoardRecord(chess: Chess, rec: BoardRecord8x8): void {
  const { board } = extractInt8Board8x8FromChess(chess);
  rec.board.set(board);
  rec.turn = chess.turn() === 'w' ? 1 : -1;
  const parts = chess.fen().split(' ');
  const rights = parts[2];
  rec.castle =
    (rights.includes('K') ? 1 : 0) |
    (rights.includes('Q') ? 2 : 0) |
    (rights.includes('k') ? 4 : 0) |
    (rights.includes('q') ? 8 : 0);
  rec.ep = parts[3] === '-' ? -1 : algebraicToSquare8x8(parts[3]);
}

/**
 * FEN for en lagret stilling, med rokade og en passant slik de var i den ekte stillingen. Halvtrekk og
 * trekknummer settes til 0 1, som i fenFromBoard8x8. Fakta påvirkes ikke av dem for ikke-terminale stillinger.
 */
function factFen(board: Int8Array, turn: number, castle: number, ep: number): string {
  const placement = fenFromBoard8x8(board, turn === 1 ? 1 : -1).split(' ')[0];
  const rights =
    (castle & 1 ? 'K' : '') + (castle & 2 ? 'Q' : '') + (castle & 4 ? 'k' : '') + (castle & 8 ? 'q' : '');
  const epText = ep < 0 ? '-' : `${'abcdefgh'[ep % 8]}${Math.floor(ep / 8) + 1}`;
  return `${placement} ${turn === 1 ? 'w' : 'b'} ${rights || '-'} ${epText} 0 1`;
}

/**
 * Fyller faktadelen (indeks 842 og oppover) av `out` for en lagret stilling i 8MV2-erfaringsminnet.
 * `scratch` er en buffer på full inntakslengde som kalleren eier. Gir samme faktadel som
 * encodeWithFeatures8x8 på den ekte stillingen (uten gjentakelsessjekk, som fakta ikke bruker).
 */
export function encodeFacts8x8FromRecord(
  board: Int8Array,
  turn: number,
  castle: number,
  ep: number,
  featureSet: FeatureSet8x8Id,
  scratch: Float32Array,
  out: Float32Array
): void {
  const chess = new Chess(factFen(board, turn, castle, ep));
  // Fakta regnes fra brettet og rettighetene (samme som FEN-stillingen gir), uten chess.js-mobilitet.
  const t: 1 | -1 = turn === 1 ? 1 : -1;
  const rights: CastleRights8x8 = {
    wk: (castle & 1) !== 0,
    wq: (castle & 2) !== 0,
    bk: (castle & 4) !== 0,
    bq: (castle & 8) !== 0,
  };
  if (recordFacts === null) recordFacts = createFacts8x8();
  const facts = computeFacts8x8FromRecord(board, t, rights, ep, recordFacts);
  encodeWithFeatures8x8(chess, featureSet, scratch, NO_REPETITIONS_8X8, facts);
  out.set(scratch.subarray(INPUT_DIM_8X8, FEATURE_SET_8X8_DIMS[featureSet]), INPUT_DIM_8X8);
}

/** Frossen referansegenerasjon (8M0, 8M1, ...) som kandidaten har målt seg mot. */
export interface EightRef {
  refId: string; // '8M0', '8M1', ...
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
export interface EightBlockAccumulator {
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
export interface EightBlockRow {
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
export interface EightLiveSnapshot {
  gameNumber: number;
  whiteLabel: string;
  blackLabel: string;
  fen: string;
  board: number[]; // 64 verdier, samme orientering som extractInt8Board8x8FromChess
  lastMove: { from: number; to: number; uci: string } | null;
  moveNotation: string[];
}

export type EightTerminationReason =
  | 'checkmate'
  | 'stalemate'
  | 'threefold_repetition'
  | 'insufficient_material'
  | 'fifty_move_rule'
  | 'max_length';

function newBlockAccumulator(refId: string): EightBlockAccumulator {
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
 * Trener 8×8-hjernen (842 inntak) med TD(0): kandidaten spiller mot en frossen referanse,
 * måler seg i blokker, og blir ny referanse ved terskelen. Samme læring som 6×6-treneren, med
 * chess.js som regelmotor og en repetisjonsmappe per parti.
 *
 * KODEREGEL (må være lik under søk, se selectMoveNative8x8): encodeState8x8ToTensor får en mappe som
 * IKKE inneholder stillingen som kodes. Stillingen kodes først, og nøkkelen legges i mappen etterpå.
 */
export class EightByEightTrainingLab {
  public params: TrainingHyperparameters;
  public readonly rng: SeededRandom;
  public totalTrainingGames: number = 0;
  public elapsedTrainingMs: number = 0;
  public blockCounter: number = 0;
  public gamesPerSecond: number = 0; // settes utenfra (UI)
  public recentAvgGamePlies: number = 0; // glidende snitt 0.98/0.02 som i 6×6-motoren
  public references: EightRef[] = [];
  public activeRefIndex: number = 0;
  public blockLog: EightBlockRow[] = [];
  public latestLiveSnapshot: EightLiveSnapshot | null = null;
  public currentBlock: EightBlockAccumulator;
  public candidateGamesPlayed: number = 0;
  public candidateDecidedGames: number = 0;
  public candidateOptimizerSteps: number = 0;
  public candidateTrainingMoves: number = 0;
  public lastLoss: number = 0;
  public candidateInheritedGames: number = 0; // treningspartier arvet fra startboten (for epsilon og total)

  /** Inntakssett for nettet (8MV2 = 'D'). Udefinert = dagens 8M med 842 inntak. */
  public readonly featureSet: FeatureSet8x8Id | undefined;
  /** Prefiks på nye referanse-id-er (8M eller 8MV2-). */
  public readonly refIdPrefix: string;
  /** Inntaksstørrelsen for nettet og buffere (842 eller 2122). */
  private readonly inputDim: number;

  private onlineNet!: SizedMlpValueNetwork;
  private targetNet!: SizedMlpValueNetwork;
  private optimizer!: SizedAdamOptimizer;
  private replay!: SparseReplayBuffer8x8;
  private cachedOpponentNet: SizedMlpValueNetwork | null = null;
  private nextIndex: number = 0;
  private colorScheduleCursor: number = 0;
  private currentEpsilon: number = 0;
  private isSetUp: boolean = false;

  // Forhåndsallokerte buffere for hot loop (størrelse etter inntakssettet)
  private tempInput: Float32Array;
  // Tre tensorbuffere som roteres per halvtrekk: forrige stilling, nåværende og neste
  private bufPrev: Float32Array;
  private bufCur: Float32Array;
  private bufNext: Float32Array;
  // Brett og stilling for de tre samme posisjonene (bare brukt med inntakssett)
  private recPrev: BoardRecord8x8 = newBoardRecord8x8();
  private recCur: BoardRecord8x8 = newBoardRecord8x8();
  private recNext: BoardRecord8x8 = newBoardRecord8x8();
  // Fakta-koding fra brett (8MV2): buffer for hele inntaket
  private factScratch: Float32Array;
  private scoreBuf: Float64Array = new Float64Array(256);
  private batchS: Float32Array[] = [];
  private batchSNext: Float32Array[] = [];
  private batchRewards: Float32Array = new Float32Array(0);
  private batchTerminals: Uint8Array = new Uint8Array(0);
  private batchTargets: Float32Array = new Float32Array(0);

  /**
   * featureSet: inntakssett for nettet (8MV2 = 'D', 2122 inntak). Udefinert gir dagens 8M-trening (842 inntak).
   * refIdPrefix: prefikset på nye referanser (standard '8M', gir 8M0, 8M1 ...; 8MV2 bruker '8MV2-').
   */
  constructor(
    seed: number,
    params?: Partial<TrainingHyperparameters>,
    featureSet: FeatureSet8x8Id | undefined = undefined,
    refIdPrefix: string = '8M'
  ) {
    this.params = {
      ...DEFAULT_HYPERPARAMETERS,
      minReplayBeforeTrain: 256,
      replayCapacity: 40000,
      ...(params ?? {}),
    };
    this.featureSet = featureSet;
    this.refIdPrefix = refIdPrefix;
    this.inputDim = featureSet !== undefined ? FEATURE_SET_8X8_DIMS[featureSet] : INPUT_DIM_8X8;
    this.tempInput = new Float32Array(this.inputDim);
    this.bufPrev = new Float32Array(this.inputDim);
    this.bufCur = new Float32Array(this.inputDim);
    this.bufNext = new Float32Array(this.inputDim);
    this.factScratch = new Float32Array(featureSet !== undefined ? this.inputDim : 0);
    this.rng = new SeededRandom(seed);
    this.currentBlock = newBlockAccumulator('');
  }

  /** Koder fyller faktadelen (842..2121) av erfaringsminnet fra brett, tur, rokade og en passant. */
  private readonly encodeFactsFromRecord: BoardFactEncoder8x8 = (board, turn, castle, ep, out) => {
    if (this.featureSet === undefined) return;
    encodeFacts8x8FromRecord(board, turn, castle, ep, this.featureSet, this.factScratch, out);
  };

  public getActiveRef(): EightRef {
    return this.references[this.activeRefIndex];
  }

  /** Neste generasjonsnummer for en ny 8M-bot (brukes til navn). */
  public getNextGenerationNumber(): number {
    return this.nextIndex;
  }

  /**
   * Klargjør kandidat (fra startboten), motpart (første frosne referanse) og tellere.
   * Kaster feil hvis en av botene ikke har 8×8-hjerne.
   */
  public setup(startBot: LabTournamentBot, opponentBot: LabTournamentBot, nextIndex: number): void {
    if (!isEightByEightBrainBot(startBot) || !isEightByEightBrainBot(opponentBot)) {
      throw new Error('Trenerlaben 8×8 krever 8×8-hjerner (brainFormat 8x8) for både start- og motpartsbot');
    }
    if (this.featureSet !== undefined) {
      for (const bot of [startBot, opponentBot]) {
        if (bot.featureSet !== this.featureSet) {
          throw new Error(
            `8MV2-trening krever botter med inntakssett ${this.featureSet}, men ${bot.mTag} har ${bot.featureSet ?? 'ingen'}`
          );
        }
      }
    }

    this.onlineNet = buildEightNet(startBot.weights, this.featureSet);
    this.targetNet = this.onlineNet.clone();
    this.optimizer =
      this.featureSet !== undefined
        ? createOptimizerForFeatureSet8x8(this.featureSet)
        : new SizedAdamOptimizer(INPUT_DIM_8X8);
    // Erfaringsminnet lagrer brettet bare for 8MV2, så faktadelen kan regnes ved uttak
    this.replay = new SparseReplayBuffer8x8(this.params.replayCapacity, this.featureSet !== undefined);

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
      this.batchS.push(new Float32Array(this.inputDim));
      this.batchSNext.push(new Float32Array(this.inputDim));
    }
    this.batchRewards = new Float32Array(bs);
    this.batchTerminals = new Uint8Array(bs);
    this.batchTargets = new Float32Array(bs);

    this.isSetUp = true;
  }

  /**
   * Spiller ett parti. Kandidatens farge veksler mellom partiene.
   * Etter hvert trekk (begge sider) lagres overgangen som ferdig kodede tensorer, og et TD-steg tas
   * med jevne mellomrom. Når blokken er full, vurderes terskelen og eventuelt en ny referanse.
   */
  public runSingleTrainingGame(captureSnapshot: boolean = false): {
    plies: number;
    terminationReason: string;
    blockCompleted: boolean;
    completedBlock: EightBlockRow | null;
    promoted: EightRef | null;
  } {
    if (!this.isSetUp) {
      throw new Error('Kall setup() før runSingleTrainingGame()');
    }

    const t0 = performance.now();

    const candidateColor: 1 | -1 = this.colorScheduleCursor % 2 === 0 ? 1 : -1;
    this.colorScheduleCursor = (this.colorScheduleCursor + 1) % 2;

    const activeRef = this.getActiveRef();
    this.currentEpsilon = this.computeEpsilon();

    const chess = new Chess();
    const rep = new Map<string, number>();
    // Startstillingen kodes med tom mappe, og nøkkelen legges inn etterpå
    let prev = this.bufPrev;
    let cur = this.bufCur;
    let next = this.bufNext;
    let prevRec = this.recPrev;
    let curRec = this.recCur;
    let nextRec = this.recNext;
    encodeState8x8ToTensor(chess, rep, cur, 0);
    if (this.featureSet !== undefined) fillBoardRecord(chess, curRec);
    rep.set(positionKey8x8(chess), 1);

    let hasPrev = false;
    let plies = 0;
    let isTerminal = false;
    let terminalWinner: 1 | -1 | 0 = 0;
    let terminationReason: EightTerminationReason = 'max_length';
    let lastMove: Move | null = null;
    const moveNotation: string[] = [];

    while (!isTerminal && plies < MAX_PLIES_8X8) {
      const mover: 1 | -1 = chess.turn() === 'w' ? 1 : -1;
      let chosen: Move;
      if (mover === candidateColor) {
        chosen = this.chooseMove(chess, this.onlineNet, rep, this.currentEpsilon, true);
      } else {
        chosen = this.chooseMove(chess, this.getOpponentNet(), rep, 0, false);
      }

      chess.move(chosen);
      lastMove = chosen;
      plies++;
      if (captureSnapshot) moveNotation.push(uciOf(chosen));

      // Ny stilling kodes FØR nøkkelen legges i mappen, akkurat som i søket
      encodeState8x8ToTensor(chess, rep, next, 0);
      if (this.featureSet !== undefined) fillBoardRecord(chess, nextRec);
      const key = positionKey8x8(chess);
      rep.set(key, (rep.get(key) || 0) + 1);

      isTerminal = chess.isGameOver();
      if (isTerminal) {
        const outcome = this.terminalOutcome(chess, mover);
        terminalWinner = outcome.winner;
        terminationReason = outcome.reason;
      }

      const terminalReward = isTerminal && terminalWinner === mover ? 1.0 : 0.0;
      this.replay.push(cur, next, terminalReward, isTerminal, curRec, nextRec);

      if (isTerminal && terminalWinner === mover && hasPrev) {
        // Taperens siste trekk får straffen -1 (fra taperens side): fra stillingen før taperens trekk
        this.replay.push(prev, cur, -1.0, true, prevRec, curRec);
      }

      hasPrev = true;
      this.candidateTrainingMoves++;

      if (
        this.replay.size >= this.params.minReplayBeforeTrain &&
        this.candidateTrainingMoves % this.params.movesPerOptimizerStep === 0
      ) {
        this.runTdStep();
      }

      // Roter buffere: forrige <- nåværende, nåværende <- neste, og den gamle forrige blir ledig
      const freed = prev;
      prev = cur;
      cur = next;
      next = freed;
      const freedRec = prevRec;
      prevRec = curRec;
      curRec = nextRec;
      nextRec = freedRec;
    }

    const gameMs = Math.max(0.1, performance.now() - t0);
    this.elapsedTrainingMs += gameMs;
    this.candidateGamesPlayed++;
    this.totalTrainingGames++;

    this.recentAvgGamePlies =
      this.recentAvgGamePlies === 0 ? plies : 0.98 * this.recentAvgGamePlies + 0.02 * plies;

    const blk = this.currentBlock;
    if (candidateColor === 1) blk.whiteGames++;
    else blk.blackGames++;
    blk.totalPlies += plies;
    if (terminationReason === 'threefold_repetition') blk.draws3x++;

    if (isTerminal && terminalWinner === candidateColor) {
      blk.wins++;
      this.candidateDecidedGames++;
    } else if (!isTerminal || terminalWinner === 0) {
      blk.draws++;
    } else {
      blk.losses++;
      this.candidateDecidedGames++;
    }

    if (captureSnapshot) {
      const { board } = extractInt8Board8x8FromChess(chess);
      this.latestLiveSnapshot = {
        gameNumber: this.totalTrainingGames,
        whiteLabel: candidateColor === 1 ? 'Kandidat' : `Frossen ${activeRef.refId}`,
        blackLabel: candidateColor === -1 ? 'Kandidat' : `Frossen ${activeRef.refId}`,
        fen: chess.fen(),
        board: Array.from(board),
        lastMove: lastMove
          ? {
              from: algebraicToSquare8x8(lastMove.from),
              to: algebraicToSquare8x8(lastMove.to),
              uci: uciOf(lastMove),
            }
          : null,
        moveNotation,
      };
    }

    let blockCompleted = false;
    let completedBlock: EightBlockRow | null = null;
    let promoted: EightRef | null = null;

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
    this.cachedOpponentNet = buildEightNet(this.getActiveRef().weights, this.featureSet);
  }

  /** Utfall etter et trekk som har gjort stillingen terminal. Vinneren er den som trakk (matt). */
  private terminalOutcome(
    chess: Chess,
    mover: 1 | -1
  ): { winner: 1 | -1 | 0; reason: EightTerminationReason } {
    if (chess.isCheckmate()) return { winner: mover, reason: 'checkmate' };
    if (chess.isStalemate()) return { winner: 0, reason: 'stalemate' };
    if (chess.isThreefoldRepetition()) return { winner: 0, reason: 'threefold_repetition' };
    if (chess.isInsufficientMaterial()) return { winner: 0, reason: 'insufficient_material' };
    return { winner: 0, reason: 'fifty_move_rule' };
  }

  /**
   * Velger trekk for én side, etter samme regel som selectMoveNative8x8: hvert lovlige trekk spilles,
   * stillingen kodes med repetisjonsmappen som den er, og nettet gir -V. Terminale stillinger scores
   * direkte (1 for matt, 0 ellers). Med utforskning (kandidaten) velges et tilfeldig trekk med
   * sannsynlighet epsilon. Ellers velges tilfeldig blant like gode (|diff| ≤ 1e-7).
   * Returnerer trekket uten at det er spilt på chess.
   */
  private chooseMove(
    chess: Chess,
    net: SizedMlpValueNetwork,
    rep: Map<string, number>,
    epsilon: number,
    exploratory: boolean
  ): Move {
    const legal = chess.moves({ verbose: true });
    if (legal.length === 0) {
      throw new Error('Ingen lovlige trekk i 8×8-treningen');
    }

    if (exploratory && epsilon > 0 && this.rng.nextFloat() < epsilon) {
      return legal[this.rng.nextInt(legal.length)];
    }

    const n = legal.length;
    if (this.scoreBuf.length < n) {
      this.scoreBuf = new Float64Array(n * 2);
    }
    const scores = this.scoreBuf;

    let bestScore = -Infinity;
    for (let i = 0; i < n; i++) {
      chess.move(legal[i]);
      let score: number;
      if (chess.isGameOver()) {
        score = chess.isCheckmate() ? 1.0 : 0.0;
      } else {
        encodeStateForNet8x8(chess, net, this.tempInput, rep);
        score = -net.forward(this.tempInput, 0, false);
      }
      chess.undo();
      scores[i] = score;
      if (score > bestScore) bestScore = score;
    }

    let ties = 0;
    for (let i = 0; i < n; i++) {
      if (Math.abs(scores[i] - bestScore) <= 1e-7) ties++;
    }

    const pick = ties > 1 ? this.rng.nextInt(ties) : 0;
    let seen = 0;
    let chosenIdx = 0;
    for (let i = 0; i < n; i++) {
      if (Math.abs(scores[i] - bestScore) <= 1e-7) {
        if (seen === pick) {
          chosenIdx = i;
          break;
        }
        seen++;
      }
    }

    return legal[chosenIdx];
  }

  /** Ett TD(0)-steg: minibatch, Huber-tap via Adam, og Polyak-oppdatering av målnettet. */
  private runTdStep(): void {
    const p = this.params;
    const factEncoder = this.featureSet !== undefined ? this.encodeFactsFromRecord : undefined;
    const actual = this.replay.sampleBatch(
      p.batchSize,
      this.rng,
      this.batchS,
      this.batchSNext,
      this.batchRewards,
      this.batchTerminals,
      factEncoder,
      factEncoder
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
  private finalizeBlock(activeRef: EightRef): { row: EightBlockRow; promoted: EightRef | null } {
    const blk = this.currentBlock;
    const decided = blk.wins + blk.losses;
    const totalGames = blk.wins + blk.losses + blk.draws;
    const winRate = blk.wins / Math.max(1, decided);
    const isPromoted = winRate >= this.params.promotionWinRateThreshold;
    const timestamp = new Date().toISOString();

    this.blockCounter++;

    const newRefId = isPromoted ? `${this.refIdPrefix}${this.nextIndex}` : null;
    const row: EightBlockRow = {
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

    let promoted: EightRef | null = null;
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

/** Trekk i UCI-form med algebraiske ruter, f.eks. 'e2e4' eller 'e7e8q'. */
function uciOf(mv: Move): string {
  return `${mv.from}${mv.to}${mv.promotion || ''}`;
}

/**
 * Lager en LabTournamentBot for en forfremmet 8M-referanse. Kumulative tall (partier, steg,
 * trening) tas fra referansen og startboten.
 */
export function eightRefToBot(
  ref: EightRef,
  startBot: LabTournamentBot,
  defeatedBot: LabTournamentBot | null,
  cumulativeTrainingGames: number,
  featureSet: FeatureSet8x8Id | undefined = undefined
): LabTournamentBot {
  const bot: LabTournamentBot = {
    ...(featureSet !== undefined ? { featureSet } : {}),
    id: `lab_${ref.refId}`,
    mTag: ref.refId,
    generationIndex: ref.generationNumber,
    name: `${ref.refId} · Frossen generasjon (${Math.round(ref.winRate * 100)}% mot ${ref.defeatedRefId})`,
    modelVersionId: `eightbyeight_${ref.refId}`,
    source: 'lab_frozen_ref',
    trainingGames: cumulativeTrainingGames,
    decidedGames: ref.promotedAtDecidedGames,
    optimizerSteps: ref.promotedAtOptimizerSteps,
    trainingMs: startBot.trainingMs + ref.trainingMs,
    qualifyingWinRate: ref.winRate,
    defeatedRefId: ref.defeatedRefId,
    holdOutProbeScore: 0,
    weightNormL2: buildEightNet(ref.weights, featureSet).getWeightNormL2(),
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
    brainFormat: '8x8',
    eightByEightSourceTag: startBot.eightByEightSourceTag ?? startBot.mTag,
    eightByEightParentId: defeatedBot ? defeatedBot.id : startBot.id,
  };
  return bot;
}

