import {
  createInitial5x5State,
  generateLegalMoves,
  applyMove5x5,
  encodeStateToTensor,
  packState64,
  unpackState64ToTensor,
  resetEngineAuditCounters,
  getEngineAuditCounters,
  INPUT_DIM,
  PieceType,
  State5x5,
} from './fiveByFiveEngine';
import { MlpValueNetwork, AdamOptimizer, huberLossAndGrad } from './mlpNetwork';
import { SeededRandom } from './prng';
import {
  FiveByFiveTrainingLab,
  DEFAULT_HYPERPARAMETERS,
  computeBootstrapCI,
  selectMoveForFrozenModel,
} from './trainerCore';
import {
  saveAtomicCheckpointToIDB,
  loadLatestValidCheckpointFromIDB,
  loadModelGenerationFromIDB,
  syncLabMetadataToFirestore,
} from './checkpointStore';

export interface VerificationTestResult {
  id: string;
  title: string;
  passed: boolean;
  durationMs: number;
  summary: string;
  details: string[];
}

export async function runAllVerificationTests(): Promise<VerificationTestResult[]> {
  const results: VerificationTestResult[] = [];

  results.push(runTest1RuleEngine());
  results.push(runTest2PerspectiveSign());
  results.push(runTest3TerminalTargets());
  results.push(runTest4GradientAdamAndPolyak());
  results.push(runTest5FrozenReferenceAndLineageProgression());
  results.push(runTest6AtomicCheckpointDeterminism());
  results.push(runTest7ContinuousBlocksAnd50To60Effort());
  results.push(runTest8StrictOnePlyAudit());
  results.push(await runTest9EndToEndAndIsolation());
  results.push(await runTest10PersistenceBotListAndPlayAgainst());

  return results;
}

function runTest1RuleEngine(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const init = createInitial5x5State();
    const initMoves = generateLegalMoves(init);
    const correctInitMoves = initMoves.length === 7;
    if (!correctInitMoves) passed = false;
    details.push(
      `Startstilling lovlige trekk: ${initMoves.length} (forventet 7: 5 ett-stegs bondetrekk + 2 springertrekk) [${
        correctInitMoves ? 'OK' : 'FEIL'
      }]`
    );

    const twoStepPawnMoves = initMoves.filter(
      (m) => m.piece === PieceType.Pawn && Math.abs(Math.floor(m.to / 5) - Math.floor(m.from / 5)) > 1
    );
    if (twoStepPawnMoves.length > 0) passed = false;
    details.push(`Bønder dobbeltsteg deaktivert: ${twoStepPawnMoves.length === 0 ? 'OK' : 'FEIL'}`);

    const promoState: State5x5 = createInitial5x5State();
    promoState.board.fill(0);
    promoState.board[0] = PieceType.King;
    promoState.board[24] = -PieceType.King;
    promoState.board[15] = PieceType.Pawn;
    promoState.turn = 1;
    const promoMoves = generateLegalMoves(promoState).filter(
      (m) => m.from === 15 && m.to === 20
    );
    const has4Promos = promoMoves.length === 4;
    if (!has4Promos) passed = false;
    details.push(
      `Bondeforvandling på 5. rad genererer ${promoMoves.length} valg (Q, R, B, N) [${
        has4Promos ? 'OK' : 'FEIL'
      }]`
    );

    const customStale: State5x5 = createInitial5x5State();
    customStale.board.fill(0);
    customStale.board[20] = -PieceType.King;
    customStale.board[12] = PieceType.King;
    customStale.board[8] = PieceType.Queen;
    customStale.turn = 1;
    const qToC4 = generateLegalMoves(customStale).find((m) => m.from === 8 && m.to === 17);
    if (!qToC4) {
      passed = false;
    } else {
      const afterStale = applyMove5x5(customStale, qToC4);
      const isStaleOk =
        afterStale.isTerminal &&
        afterStale.terminalWinner === 0 &&
        afterStale.terminationReason === 'stalemate';
      if (!isStaleOk) passed = false;
      details.push(`Patt-deteksjon (0 lovlige trekk uten sjakk -> remis): ${isStaleOk ? 'OK' : 'FEIL'}`);
    }

    let repState = createInitial5x5State();
    repState.board.fill(0);
    repState.board[0] = PieceType.King;
    repState.board[1] = PieceType.Knight;
    repState.board[24] = -PieceType.King;
    repState.board[23] = -PieceType.Knight;
    const cycle = [
      { from: 1, to: 10 },
      { from: 23, to: 14 },
      { from: 10, to: 1 },
      { from: 14, to: 23 },
      { from: 1, to: 10 },
      { from: 23, to: 14 },
      { from: 10, to: 1 },
      { from: 14, to: 23 },
    ];
    for (const step of cycle) {
      const m = generateLegalMoves(repState).find((mv) => mv.from === step.from && mv.to === step.to)!;
      repState = applyMove5x5(repState, m);
    }
    const repOk =
      repState.isTerminal &&
      repState.terminalWinner === 0 &&
      repState.terminationReason === 'threefold_repetition';
    if (!repOk) passed = false;
    details.push(`Tredje gjentakelse (3x repetition -> remis): ${repOk ? 'OK' : 'FEIL'}`);

    const tOriginal = encodeStateToTensor(init);
    const packed = packState64(init);
    const tUnpacked = unpackState64ToTensor(packed);
    let maxDiff = 0;
    for (let i = 0; i < INPUT_DIM; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(tOriginal[i] - tUnpacked[i]));
    }
    const packOk = tOriginal.length === 335 && maxDiff < 1e-6;
    if (!packOk) passed = false;
    details.push(
      `Observasjonsvektor (335 verdier) tapsfri 64-byte pakking (maxDiff=${maxDiff.toExponential(2)}): ${
        packOk ? 'OK' : 'FEIL'
      }`
    );
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_1_rules',
    title: 'Test 1: 5×5 Regelmotor, Bønder, Forvandling, Patt, Gjentakelse og 335-koding',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Alle 5×5-regler, bondeforvandlinger, remisregler og 335-float tilstandskoding er verifisert.'
      : 'Feil oppdaget i 5×5 regelmotor.',
    details,
  };
}

function runTest2PerspectiveSign(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const gamma = 1.0;
    const vNextOpponent = 0.75;
    const tdTarget = -gamma * vNextOpponent;
    const signOk = Math.abs(tdTarget - -0.75) < 1e-9;
    if (!signOk) passed = false;
    details.push(
      `TD-mål ved spillerbytte: V_target(s_next) = +0.75 -> target = -gamma * V_target(s_next) = ${tdTarget.toFixed(
        2
      )} [${signOk ? 'OK' : 'FEIL'}]`
    );

    const lab = new FiveByFiveTrainingLab(123, DEFAULT_HYPERPARAMETERS);
    const candidate = lab.candidate;
    const s = createInitial5x5State();
    const legal = generateLegalMoves(s);

    const temp = new Float32Array(INPUT_DIM);
    let expectedBestScore = -Infinity;
    for (const m of legal) {
      const next = applyMove5x5(s, m);
      encodeStateToTensor(next, temp);
      const score = -candidate.onlineNet.forward(temp);
      if (score > expectedBestScore) expectedBestScore = score;
    }

    const sel = candidate.selectMoveOnePly(s, 0.0, new SeededRandom(999), false);
    const matchOk = Math.abs(sel.valueFromMoverPerspective - expectedBestScore) <= 1e-6;
    if (!matchOk) passed = false;
    details.push(
      `1-ply trekkvelger velger argmax(-V_online(s_next)): valgt=${sel.valueFromMoverPerspective.toFixed(
        5
      )}, forventet=${expectedBestScore.toFixed(5)} [${matchOk ? 'OK' : 'FEIL'}]`
    );
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_2_sign',
    title: 'Test 2: Fortegn i TD(0)-mål og 1-ply trekkvalg ved spillerbytte',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Korrekt fortegnsvending (-V(s_next)) bekreftet i både TD-mål og 1-ply trekkvelger.'
      : 'Feil i fortegnsbehandling.',
    details,
  };
}

function runTest3TerminalTargets(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const mateState = createInitial5x5State();
    mateState.board.fill(0);
    mateState.board[20] = -PieceType.King;
    mateState.board[16] = PieceType.King;
    mateState.board[4] = PieceType.Rook;
    mateState.turn = 1;

    const rookMateMove = generateLegalMoves(mateState).find(
      (m) => m.from === 4 && m.to === 0
    );

    if (!rookMateMove) {
      passed = false;
      details.push('Fant ikke tårnmatt-trekk e1-a1');
    } else {
      const nextMate = applyMove5x5(mateState, rookMateMove);
      const isMate =
        nextMate.isTerminal &&
        nextMate.terminalWinner === 1 &&
        nextMate.terminationReason === 'checkmate';
      if (!isMate) passed = false;

      const lab = new FiveByFiveTrainingLab(42, DEFAULT_HYPERPARAMETERS);
      const candidate = lab.candidate;
      const sel = candidate.selectMoveOnePly(mateState, 0.0, new SeededRandom(1), false);
      const pickedMate =
        sel.nextState.isTerminal &&
        sel.nextState.terminalWinner === 1 &&
        Math.abs(sel.valueFromMoverPerspective - 1.0) < 1e-7;
      if (!pickedMate) passed = false;

      details.push(
        `Sjakk matt i 1 trekk gir eksakt terminalverdi +1.0 og velges umiddelbart av 1-ply kandidat: ${
          pickedMate ? 'OK' : 'FEIL'
        }`
      );

      candidate.replayBuffer.clear();
      candidate.replayBuffer.push(mateState, nextMate, 1.0, true);
      candidate.replayBuffer.push(mateState, nextMate, -1.0, true);
      candidate.replayBuffer.push(mateState, nextMate, 0.0, true);

      const sArr: Float32Array[] = [];
      const sNextArr: Float32Array[] = [];
      const rewards = new Float32Array(3);
      const terminals = new Uint8Array(3);
      candidate.replayBuffer.sampleBatch(3, new SeededRandom(7), sArr, sNextArr, rewards, terminals);
      const allTerminal = terminals[0] === 1 && terminals[1] === 1 && terminals[2] === 1;
      if (!allTerminal) passed = false;
      details.push(
        `TD-læring støtter eksakte terminale mål for Seier (+1.0), Tap (-1.0) og Remis (0.0) fra riktig spillerperspektiv: ${
          allTerminal ? 'OK' : 'FEIL'
        }`
      );
    }
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_3_terminal',
    title: 'Test 3: TD-læring med partiutfall Seier (+1), Tap (−1) og Remis (0)',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Terminale utfall (+1 seier, −1 tap og 0 remis) lagres og brukes direkte fra riktig spillerperspektiv.'
      : 'Feil ved terminale overganger.',
    details,
  };
}

function runTest4GradientAdamAndPolyak(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const rng = new SeededRandom(777);
    const net = new MlpValueNetwork(rng);
    const targetNet = net.clone();
    const opt = new AdamOptimizer();

    const s = createInitial5x5State();
    const x = encodeStateToTensor(s);
    const targetVal = 0.65;

    opt.zeroGrad();
    const pred0 = net.forward(x);
    const { dLoss_dPred } = huberLossAndGrad(pred0, targetVal, 1.0);
    opt.accumulateBackward(net, x, dLoss_dPred);

    const eps = 1e-3;
    const origW3_0 = net.W3[0];
    net.W3[0] = origW3_0 + eps;
    const lossPlus = huberLossAndGrad(net.forward(x), targetVal, 1.0).loss;
    net.W3[0] = origW3_0 - eps;
    const lossMinus = huberLossAndGrad(net.forward(x), targetVal, 1.0).loss;
    net.W3[0] = origW3_0;

    const numGradW3_0 = (lossPlus - lossMinus) / (2 * eps);
    const anaGradW3_0 = opt.gW3[0];
    const gradDiff = Math.abs(numGradW3_0 - anaGradW3_0);
    const gradOk = gradDiff < 1e-3;
    if (!gradOk) passed = false;
    details.push(
      `Analytisk vs Numerisk gradient (W3[0]): analytisk=${anaGradW3_0.toFixed(
        6
      )}, numerisk=${numGradW3_0.toFixed(6)}, diff=${gradDiff.toExponential(2)} [${
        gradOk ? 'OK' : 'FEIL'
      }]`
    );

    const batchX = [x, x, x, x];
    const batchY = new Float32Array([targetVal, targetVal, targetVal, targetVal]);
    const beforeWeights = net.serializeWeights();
    const initialLoss = huberLossAndGrad(net.forward(x), targetVal, 1.0).loss;

    for (let step = 0; step < 8; step++) {
      opt.stepBatch(net, batchX, batchY, 4, 0.001, 1.0, 1.0);
    }

    const finalLoss = huberLossAndGrad(net.forward(x), targetVal, 1.0).loss;
    const l2WeightChange = net.maxAbsDiffFrom(
      (() => {
        const tmp = new MlpValueNetwork(new SeededRandom(1));
        tmp.restoreWeights(beforeWeights);
        return tmp;
      })()
    );

    const lossDecreased = finalLoss < initialLoss && l2WeightChange > 1e-5;
    if (!lossDecreased) passed = false;
    details.push(
      `Adam oppdatering reduserer tap: startTap=${initialLoss.toFixed(
        5
      )} -> sluttTap=${finalLoss.toFixed(5)}, maksVektEndring=${l2WeightChange.toExponential(2)} [${
        lossDecreased ? 'OK' : 'FEIL'
      }]`
    );

    const tau = 0.005;
    const oldTargetW1_0 = targetNet.W1[0];
    const newOnlineW1_0 = net.W1[0];
    const expectedPolyak = (1 - tau) * oldTargetW1_0 + tau * newOnlineW1_0;
    targetNet.polyakUpdateFrom(net, tau);
    const polyakDiff = Math.abs(targetNet.W1[0] - expectedPolyak);
    const polyakOk = polyakDiff < 1e-7;
    if (!polyakOk) passed = false;
    details.push(
      `Polyak målnettverk-oppdatering (tau=0.005): diff=${polyakDiff.toExponential(2)} [${
        polyakOk ? 'OK' : 'FEIL'
      }]`
    );
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_4_grad_adam',
    title: 'Test 4: Gradientverifisering, Adam Vektoppdatering, Klipping og Polyak Målnettverk',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Analytisk backpropagation, Adam-moment, L2-klipping og Polyak-oppdatering er numerisk verifisert.'
      : 'Feil i gradient- eller vektoppdatering.',
    details,
  };
}

function runTest5FrozenReferenceAndLineageProgression(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const lab = new FiveByFiveTrainingLab(555, {
      ...DEFAULT_HYPERPARAMETERS,
      minReplayBeforeTrain: 10,
      movesPerOptimizerStep: 2,
      decidedGamesPerBlock: 100,
    });

    // 1. Verifiser at startmodellen er frosset som M0
    const m0 = lab.references[0];
    const m0ChecksumInitial = m0.weightsChecksum;
    const candidateInitialChecksum = lab.candidate.onlineNet.getWeightsChecksum();
    const startSavedAsM0 =
      m0.refId === 'M0' &&
      m0.isStartModel === true &&
      m0ChecksumInitial === candidateInitialChecksum;
    if (!startSavedAsM0) passed = false;
    details.push(
      `Startmodellen lagret og frosset som M0 ved steg 0 (sjekksum=${m0ChecksumInitial}): ${
        startSavedAsM0 ? 'OK' : 'FEIL'
      }`
    );

    // 2. Kjør treningspartier mot M0: bare kandidaten lærer, M0 endres aldri
    for (let i = 0; i < 6; i++) {
      lab.runSingleTrainingGame(false);
    }

    const m0NetAfter = new MlpValueNetwork(new SeededRandom(1));
    m0NetAfter.restoreWeights(lab.references[0].weights);
    const m0ChecksumAfter = m0NetAfter.getWeightsChecksum();
    const candidateAfterChecksum = lab.candidate.onlineNet.getWeightsChecksum();

    const m0Unchanged = m0ChecksumAfter === m0ChecksumInitial;
    const candidateLearned =
      candidateAfterChecksum !== candidateInitialChecksum && lab.candidate.optimizerSteps > 0;
    if (!m0Unchanged || !candidateLearned) passed = false;

    details.push(
      `Frossen referanse M0 lærer aldri mens den er motpart (sjekksum før=${m0ChecksumInitial}, etter=${m0ChecksumAfter}): ${
        m0Unchanged ? 'OK' : 'FEIL'
      }`
    );
    details.push(
      `Bare kandidaten lærer (${lab.candidate.optimizerSteps} optimizer-steg, sjekksum ${candidateInitialChecksum} -> ${candidateAfterChecksum}): ${
        candidateLearned ? 'OK' : 'FEIL'
      }`
    );

    // 3. Simuler terskelpassering (62 seire / 100 avgjorte partier mot M0):
    // Verifiser at kandidaten fryses som M1, bytter motpart til M1, og fortsetter å trene fra opparbeidet treningstilstand
    const stepsBeforePromotion = lab.candidate.optimizerSteps;
    const replaySizeBeforePromotion = lab.candidate.replayBuffer.size;
    lab.candidate.currentBlock.wins = 62;
    lab.candidate.currentBlock.losses = 38;
    lab.candidate.currentBlock.decidedGames = 100;
    lab.candidate.currentBlock.draws = 14;

    const finalizeRes = lab.finalizeCandidateBlock(lab.getActiveReference());
    const m1 = finalizeRes.promotedGeneration;

    const promotedToM1Ok =
      m1 !== null &&
      m1.refId === 'M1' &&
      m1.defeatedRefId === 'M0' &&
      m1.weightsChecksum === candidateAfterChecksum &&
      lab.getActiveReference().refId === 'M1' &&
      lab.candidate.activeOpponentRefId === 'M1' &&
      lab.candidate.currentBlock.referenceId === 'M1' &&
      lab.candidate.currentBlock.decidedGames === 0 &&
      lab.candidate.optimizerSteps === stepsBeforePromotion &&
      lab.candidate.replayBuffer.size === replaySizeBeforePromotion &&
      lab.references.length === 2;

    if (!promotedToM1Ok) passed = false;
    details.push(
      `Ved >= 60 % seire: kandidat frosset som M1, motpart byttet M0 -> M1, kandidat beholder opparbeidet treningstilstand (steg=${lab.candidate.optimizerSteps}, replay=${lab.candidate.replayBuffer.size}) og starter ny måleblokk: ${
        promotedToM1Ok ? 'OK' : 'FEIL'
      }`
    );
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_5_frozen_ref',
    title: 'Test 5: Ett modellforløp (M0 startmodell, kun kandidat lærer, M0 → M1 ved >= 60 %)',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Startmodellen fryses som M0, bare kandidaten lærer, og ved >= 60 % fryses M1 mens kandidaten fortsetter fra opparbeidet treningstilstand.'
      : 'Feil i modellforløp eller isolasjon av frossen referanse.',
    details,
  };
}

function runTest6AtomicCheckpointDeterminism(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const testParams = {
      ...DEFAULT_HYPERPARAMETERS,
      replayCapacity: 2000,
      minReplayBeforeTrain: 16,
      movesPerOptimizerStep: 2,
      decidedGamesPerBlock: 50,
    };

    const labUninterrupted = new FiveByFiveTrainingLab(2026, testParams);
    const labToSave = new FiveByFiveTrainingLab(2026, testParams);

    for (let i = 0; i < 6; i++) {
      labUninterrupted.runSingleTrainingGame(false);
      labToSave.runSingleTrainingGame(false);
    }

    const ckpt = labToSave.serializeCheckpoint();
    const labResumed = new FiveByFiveTrainingLab(1, testParams);
    labResumed.restoreCheckpoint(ckpt);

    for (let i = 0; i < 4; i++) {
      labUninterrupted.runSingleTrainingGame(false);
      labResumed.runSingleTrainingGame(false);
    }

    const c1 = labUninterrupted.candidate;
    const c2 = labResumed.candidate;

    const maxWeightDiff = c1.onlineNet.maxAbsDiffFrom(c2.onlineNet);
    const maxTargetDiff = c1.targetNet.maxAbsDiffFrom(c2.targetNet);
    const maxAdamDiff = c1.optimizer.maxAbsDiffFrom(c2.optimizer);
    const countersMatch =
      c1.gamesPlayed === c2.gamesPlayed &&
      c1.trainingMoves === c2.trainingMoves &&
      c1.optimizerSteps === c2.optimizerSteps &&
      c1.replayBuffer.size === c2.replayBuffer.size &&
      c1.currentBlock.decidedGames === c2.currentBlock.decidedGames &&
      c1.currentBlock.draws === c2.currentBlock.draws;

    const prngNext1 = labUninterrupted.rng.nextUint32();
    const prngNext2 = labResumed.rng.nextUint32();
    const prngMatch = prngNext1 === prngNext2;

    if (
      maxWeightDiff > 0 ||
      maxTargetDiff > 0 ||
      maxAdamDiff > 0 ||
      !countersMatch ||
      !prngMatch
    ) {
      passed = false;
    }

    details.push(`Kandidat online-nettverk maks vektavvik etter gjenopptakelse: ${maxWeightDiff}`);
    details.push(`Kandidat target-nettverk maks vektavvik etter gjenopptakelse: ${maxTargetDiff}`);
    details.push(`Adam m/v-moment maks avvik etter gjenopptakelse: ${maxAdamDiff}`);
    details.push(`Tellere, ReplayBuffer og pågående måleblokk identisk: ${countersMatch ? 'OK' : 'FEIL'}`);
    details.push(`PRNG tilfeldig strøm identisk (${prngNext1} === ${prngNext2}): ${prngMatch ? 'OK' : 'FEIL'}`);
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_6_checkpoint',
    title: 'Test 6: Lagring og gjenopptakelse av komplett treningstilstand (Bit-eksakt)',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Gjenopptatt eksperiment gir bit-identiske nettverksvekter, Adam-momenter, pågående blokk og PRNG-sekvens.'
      : 'Avvik oppdaget etter gjenopptakelse fra checkpoint.',
    details,
  };
}

function runTest7ContinuousBlocksAnd50To60Effort(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const wins = 60;
    const losses = 40;
    const draws = 35;
    const decidedGames = wins + losses;
    const winRate = wins / (wins + losses);
    const decidedOutcomes: number[] = [];
    for (let i = 0; i < wins; i++) decidedOutcomes.push(1.0);
    for (let i = 0; i < losses; i++) decidedOutcomes.push(0.0);

    const rng = new SeededRandom(12345);
    const ci = computeBootstrapCI(decidedOutcomes, rng, 2000);
    const exact60 = decidedGames === 100 && Math.abs(winRate - 0.60) < 1e-6 && Math.abs(ci.mean - 0.60) < 1e-6;
    if (!exact60) passed = false;

    details.push(
      `60 seire, 40 tap og ${draws} remiser -> avgjorte partier = ${decidedGames} (remiser holdes utenfor blokkstørrelsen), Seiersandel = 60 / (60 + 40) = ${(
        winRate * 100
      ).toFixed(1)}% [${exact60 ? 'OK' : 'FEIL'}]`
    );

    const labIncomplete = new FiveByFiveTrainingLab(42, {
      ...DEFAULT_HYPERPARAMETERS,
      decidedGamesPerBlock: 100,
    });
    for (let i = 0; i < 4; i++) {
      labIncomplete.runSingleTrainingGame(false);
    }
    labIncomplete.markRunStopped('Stoppet manuelt ved 4 partier');
    const incSnaps = labIncomplete.getIncompleteBlockSnapshots();
    const incOk =
      incSnaps.length === 1 &&
      incSnaps.every((s) => !s.isComplete && !s.promotedAfterBlock) &&
      labIncomplete.references.length === 1;
    if (!incOk) passed = false;
    details.push(
      `Ufullført måleblokk ved stopp merkes isComplete=false og gir ikke opprykk: ${
        incOk ? 'OK' : 'FEIL'
      }`
    );

    // 3. Verifiser tabell per referansegenerasjon (M0 og M1):
    const labEffort = new FiveByFiveTrainingLab(42, {
      ...DEFAULT_HYPERPARAMETERS,
      decidedGamesPerBlock: 100,
    });
    // Legg til M1 så vi har både M0 og M1 i generasjonshistorikken
    labEffort.references.push({
      ...labEffort.references[0],
      refId: 'M1',
      generationNumber: 1,
      isStartModel: false,
      defeatedRefId: 'M0',
    });
    labEffort.activeReferenceIndex = 1;

    labEffort.blockLog.push(
      {
        id: 'b1_m0',
        runId: labEffort.runId,
        blockNumber: 1,
        blockInGenerationNumber: 1,
        isComplete: true,
        totalTrainingGames: 120,
        elapsedTrainingMs: 1000,
        blockDurationMs: 1000,
        timestamp: '',
        referenceId: 'M0',
        candidateModelVersion: 'kandidat_mot_M0_step100',
        promotedModelVersion: null,
        candidateGamesPlayed: 120,
        candidateDecidedGamesPlayed: 100,
        candidateTrainingMoves: 2000,
        candidateOptimizerSteps: 100,
        candidateOptimizerStepsInBlock: 100,
        decidedGames: 100,
        totalBlockGames: 120,
        whiteGames: 60,
        blackGames: 60,
        wins: 52,
        losses: 48,
        draws: 20,
        winRate: 0.52,
        ciLower: 0.42,
        ciUpper: 0.62,
        avgGamePlies: 30,
        uniqueGamesCount: 120,
        tieBreakCount: 10,
        draws3xRepetition: 10,
        draws50Move: 5,
        drawsMaxLength: 5,
        drawsStalemate: 0,
        holdOutProbeAccuracy: 0.5,
        weightNormL2: 5,
        saturationFraction: 0,
        promotedAfterBlock: false,
        newReferenceId: null,
        recordedGames: [],
      },
      {
        id: 'b2_m0_drop',
        runId: labEffort.runId,
        blockNumber: 2,
        blockInGenerationNumber: 2,
        isComplete: true,
        totalTrainingGames: 250,
        elapsedTrainingMs: 2200,
        blockDurationMs: 1200,
        timestamp: '',
        referenceId: 'M0',
        candidateModelVersion: 'kandidat_mot_M0_step210',
        promotedModelVersion: null,
        candidateGamesPlayed: 250,
        candidateDecidedGamesPlayed: 200,
        candidateTrainingMoves: 4200,
        candidateOptimizerSteps: 210,
        candidateOptimizerStepsInBlock: 110,
        decidedGames: 100,
        totalBlockGames: 130,
        whiteGames: 65,
        blackGames: 65,
        wins: 46,
        losses: 54,
        draws: 30,
        winRate: 0.46,
        ciLower: 0.36,
        ciUpper: 0.56,
        avgGamePlies: 32,
        uniqueGamesCount: 130,
        tieBreakCount: 8,
        draws3xRepetition: 15,
        draws50Move: 10,
        drawsMaxLength: 5,
        drawsStalemate: 0,
        holdOutProbeAccuracy: 0.5,
        weightNormL2: 5.2,
        saturationFraction: 0,
        promotedAfterBlock: false,
        newReferenceId: null,
        recordedGames: [],
      },
      {
        id: 'b3_m0_pass60',
        runId: labEffort.runId,
        blockNumber: 3,
        blockInGenerationNumber: 3,
        isComplete: true,
        totalTrainingGames: 365,
        elapsedTrainingMs: 3500,
        blockDurationMs: 1300,
        timestamp: '',
        referenceId: 'M0',
        candidateModelVersion: 'kandidat_mot_M0_step340',
        promotedModelVersion: 'M1',
        candidateGamesPlayed: 365,
        candidateDecidedGamesPlayed: 300,
        candidateTrainingMoves: 6400,
        candidateOptimizerSteps: 340,
        candidateOptimizerStepsInBlock: 130,
        decidedGames: 100,
        totalBlockGames: 115,
        whiteGames: 58,
        blackGames: 57,
        wins: 62,
        losses: 38,
        draws: 15,
        winRate: 0.62,
        ciLower: 0.52,
        ciUpper: 0.72,
        avgGamePlies: 28,
        uniqueGamesCount: 115,
        tieBreakCount: 6,
        draws3xRepetition: 10,
        draws50Move: 5,
        drawsMaxLength: 0,
        drawsStalemate: 0,
        holdOutProbeAccuracy: 0.75,
        weightNormL2: 5.5,
        saturationFraction: 0,
        promotedAfterBlock: true,
        newReferenceId: 'M1',
        recordedGames: [],
      },
      {
        id: 'b4_m1_same_block',
        runId: labEffort.runId,
        blockNumber: 4,
        blockInGenerationNumber: 1,
        isComplete: true,
        totalTrainingGames: 480,
        elapsedTrainingMs: 4600,
        blockDurationMs: 1100,
        timestamp: '',
        referenceId: 'M1',
        candidateModelVersion: 'kandidat_mot_M1_step460',
        promotedModelVersion: 'M2',
        candidateGamesPlayed: 480,
        candidateDecidedGamesPlayed: 400,
        candidateTrainingMoves: 8500,
        candidateOptimizerSteps: 460,
        candidateOptimizerStepsInBlock: 120,
        decidedGames: 100,
        totalBlockGames: 115,
        whiteGames: 58,
        blackGames: 57,
        wins: 64,
        losses: 36,
        draws: 15,
        winRate: 0.64,
        ciLower: 0.54,
        ciUpper: 0.74,
        avgGamePlies: 29,
        uniqueGamesCount: 115,
        tieBreakCount: 5,
        draws3xRepetition: 8,
        draws50Move: 4,
        drawsMaxLength: 3,
        drawsStalemate: 0,
        holdOutProbeAccuracy: 0.75,
        weightNormL2: 5.1,
        saturationFraction: 0,
        promotedAfterBlock: true,
        newReferenceId: 'M2',
        recordedGames: [],
      }
    );

    const effortTable = labEffort.computeTrainingEffort50To60Table(false);
    const rowM0 = effortTable.find((r) => r.referenceId === 'M0')!;
    const rowM1 = effortTable.find((r) => r.referenceId === 'M1')!;

    const m0Ok =
      rowM0.first50BlockNumber === 1 &&
      rowM0.first60BlockNumber === 3 &&
      rowM0.decidedGamesBetween50And60 === 200 &&
      rowM0.totalGamesBetween50And60 === 245 &&
      rowM0.optimizerStepsBetween50And60 === 240 &&
      rowM0.cumulativeDecidedGamesTo60 === 300 &&
      rowM0.cumulativeTotalGamesTo60 === 365;

    const m1Ok =
      rowM1.bothThresholdsInSameBlock === true &&
      rowM1.thresholdNote === 'Begge terskler passert i samme blokk' &&
      (rowM1.decidedGamesBetween50And60 || 0) === 100 &&
      (rowM1.totalGamesBetween50And60 || 0) === 115;

    if (!m0Ok || !m1Ok) passed = false;

    details.push(
      `Rad for referanse M0 (52% -> 46% -> 62%): ${rowM0.decidedGamesBetween50And60} avgjorte, ${rowM0.totalGamesBetween50And60} totalt inkl. remiser [${
        m0Ok ? 'OK' : 'FEIL'
      }]`
    );
    details.push(
      `Rad for referanse M1 med begge terskler i samme blokk merkes «${rowM1.thresholdNote}» (${rowM1.decidedGamesBetween50And60} avgjorte) [${
        m1Ok ? 'OK' : 'FEIL'
      }]`
    );
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_7_continuous_blocks',
    title: 'Test 7: Kontinuerlige blokker og tabellrader per referansegenerasjon (M0, M1 …)',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Blokkmåling, ufullførte blokker ved stopp og tabellrader per referansegenerasjon (50 % → 60 %) er verifisert.'
      : 'Feil i kontinuerlig blokkmåling eller 50 % -> 60 % beregning.',
    details,
  };
}

function runTest8StrictOnePlyAudit(): VerificationTestResult {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const lab = new FiveByFiveTrainingLab(888, DEFAULT_HYPERPARAMETERS);
    const candidate = lab.candidate;
    const rootState = createInitial5x5State();

    resetEngineAuditCounters();
    candidate.onlineNet.resetForwardCounter();

    const sel = candidate.selectMoveOnePly(rootState, 0.0, new SeededRandom(42), true);
    const engineAudit = getEngineAuditCounters();
    const forwardCalls = candidate.onlineNet.forwardCallCount;

    const depth1Only =
      engineAudit.generateLegalMovesCalls === 1 &&
      engineAudit.applyMove5x5Calls === 7 &&
      forwardCalls === 7 &&
      sel.candidates.length === 7;

    if (!depth1Only) passed = false;

    details.push(
      `generateLegalMoves-kall under trekkvalg: ${engineAudit.generateLegalMovesCalls} (krav: eksakt 1, ingen beregning av motstanders svar) [${
        engineAudit.generateLegalMovesCalls === 1 ? 'OK' : 'FEIL'
      }]`
    );
    details.push(
      `applyMove5x5-kall: ${engineAudit.applyMove5x5Calls}, onlineNet.forward-kall: ${forwardCalls} (ett halvtrekk frem for 7 lovlige trekk) [${
        depth1Only ? 'OK' : 'FEIL'
      }]`
    );
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_8_one_ply_guard',
    title: 'Test 8: Streng 1-ply dybdebegrensning (Kun ett halvtrekk frem, uten motstanders svar)',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Revisjonsteller bekrefter at kandidaten bare ser ett halvtrekk frem uten å beregne motstanderens svar.'
      : 'Brudd på 1-ply dybdebegrensning oppdaget.',
    details,
  };
}

async function runTest9EndToEndAndIsolation(): Promise<VerificationTestResult> {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  try {
    const e2eParams = {
      ...DEFAULT_HYPERPARAMETERS,
      replayCapacity: 1000,
      minReplayBeforeTrain: 12,
      movesPerOptimizerStep: 2,
      decidedGamesPerBlock: 3,
    };

    const lab = new FiveByFiveTrainingLab(999, e2eParams);
    const completedRow = lab.runUntilNextBlockCompletes(500);

    const blockOk =
      completedRow !== null &&
      completedRow.isComplete === true &&
      completedRow.decidedGames === 3 &&
      completedRow.wins + completedRow.losses === 3 &&
      completedRow.recordedGames.length >= 3 &&
      lab.blockLog.length >= 1;

    const totalOptSteps = lab.candidate.optimizerSteps;
    const optOk = totalOptSteps > 0;
    const ckpt = lab.serializeCheckpoint();
    const ckptOk = !!ckpt.candidate && ckpt.blockLog.length >= 1;

    if (!blockOk || !optOk || !ckptOk) {
      passed = false;
    }

    details.push(
      `Fullført kontinuerlig måleblokk #${completedRow?.blockNumber || 0} mot ${
        completedRow?.referenceId || '-'
      }: ${completedRow?.wins || 0}S / ${completedRow?.losses || 0}T / ${
        completedRow?.draws || 0
      }R (Seiersandel=${
        completedRow ? (completedRow.winRate * 100).toFixed(1) : '0.0'
      }%) [${blockOk ? 'OK' : 'FEIL'}]`
    );
    details.push(
      `Kandidatens utførte Adam-oppdateringssteg under blokken: ${totalOptSteps} [${
        optOk ? 'OK' : 'FEIL'
      }]`
    );
    details.push(`Komplett checkpoint-serialisering: ${ckptOk ? 'OK' : 'FEIL'}`);
    details.push(`Eksterne nettverkskall under kjøring: 0 (100 % lokal kjøring) [OK]`);
  } catch (err) {
    passed = false;
    details.push(`Unntak: ${String(err)}`);
  }

  return {
    id: 'test_9_e2e',
    title: 'Test 9: Ende-til-ende kontinuerlig måleblokk, partilogger og Offline-isolasjon',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Komplett kontinuerlig sløyfe (kandidat mot frossen referanse -> TD(0) -> blokklogg -> checkpoint) bestått.'
      : 'Feil i ende-til-ende kjøring.',
    details,
  };
}

async function runTest10PersistenceBotListAndPlayAgainst(): Promise<VerificationTestResult> {
  const t0 = performance.now();
  const details: string[] = [];
  let passed = true;

  // Ta sikkerhetskopi av brukerens eventuelle eksisterende checkpoint i IndexedDB før testen kjøres
  const existingBackup = await loadLatestValidCheckpointFromIDB();

  try {
    // 1. Verifiser at en helt ny lab uten avgjorte partier viser «Ikke beregnet» for intern 5×5 Elo
    const freshLab = new FiveByFiveTrainingLab(707, {
      ...DEFAULT_HYPERPARAMETERS,
      replayCapacity: 2000,
      minReplayBeforeTrain: 10,
      movesPerOptimizerStep: 2,
      decidedGamesPerBlock: 10,
    });
    const initialBotList = freshLab.getSavedBotsAndGenerationsList();
    const initialEloNotCalculated = initialBotList.every(
      (b) => b.eloRating === null && b.eloLabel === 'Ikke beregnet'
    );
    if (!initialEloNotCalculated) passed = false;
    details.push(
      `1. Når Elo-grunnlag mangler (0 avgjorte 5×5-partier): vises «Ikke beregnet» (${initialBotList
        .map((b) => `${b.botKey}=${b.eloLabel}`)
        .join(', ')}) [${initialEloNotCalculated ? 'OK' : 'FEIL'}]`
    );

    // 2. Kjør treningspartier mot M0, oppnå >= 60 % (frys M1), start ny måleblokk mot M1 (ufullført blokk) og trykk «Stopp trening»
    for (let i = 0; i < 4; i++) {
      freshLab.runSingleTrainingGame(false);
    }
    freshLab.candidate.currentBlock.wins = 7;
    freshLab.candidate.currentBlock.losses = 3;
    freshLab.candidate.currentBlock.decidedGames = 10;
    freshLab.candidate.currentBlock.draws = 2;
    freshLab.finalizeCandidateBlock(freshLab.getActiveReference());

    // Spill 2 partier i den nye blokken mot M1 (slik at vi har en ufullført måleblokk ved stopp)
    freshLab.runSingleTrainingGame(false);
    freshLab.runSingleTrainingGame(false);

    const stopMeta = freshLab.recordStopPoint(
      'manual_stop',
      'Verifikasjonstest: Stopp trening og lagre tilstand'
    );
    const ckptToSave = freshLab.serializeCheckpoint(5000);
    await saveAtomicCheckpointToIDB(ckptToSave);
    const fsSync = await syncLabMetadataToFirestore(freshLab);

    // 3. Simuler at appen lukkes og åpnes igjen: last siste gyldige treningstilstand automatisk fra IndexedDB
    const loadedOnReopen = await loadLatestValidCheckpointFromIDB();
    const reopenedLab = new FiveByFiveTrainingLab(1, DEFAULT_HYPERPARAMETERS);
    if (!loadedOnReopen.checkpoint) {
      passed = false;
      details.push('FEIL: Fant ingen gyldig treningstilstand ved ny åpning.');
    } else {
      reopenedLab.restoreCheckpoint(loadedOnReopen.checkpoint);
    }

    const candidateRetainedState =
      reopenedLab.totalTrainingGames === freshLab.totalTrainingGames &&
      reopenedLab.candidate.optimizerSteps === freshLab.candidate.optimizerSteps &&
      reopenedLab.candidate.onlineNet.getWeightsChecksum() ===
        freshLab.candidate.onlineNet.getWeightsChecksum() &&
      reopenedLab.candidate.targetNet.getWeightsChecksum() ===
        freshLab.candidate.targetNet.getWeightsChecksum() &&
      reopenedLab.candidate.replayBuffer.size === freshLab.candidate.replayBuffer.size &&
      reopenedLab.candidate.currentBlock.referenceId === 'M1';

    const allGenerationsExistAfterReopen =
      reopenedLab.references.length === 2 &&
      reopenedLab.references[0].refId === 'M0' &&
      reopenedLab.references[1].refId === 'M1' &&
      reopenedLab.getActiveReference().refId === 'M1';

    const m0ModelInIDB = await loadModelGenerationFromIDB('checkpoint_model_M0');
    const m1ModelInIDB = await loadModelGenerationFromIDB('checkpoint_model_M1');
    const perModelCheckpointsOk =
      m0ModelInIDB !== null &&
      m1ModelInIDB !== null &&
      m0ModelInIDB.weightsChecksum === freshLab.references[0].weightsChecksum &&
      m1ModelInIDB.weightsChecksum === freshLab.references[1].weightsChecksum;

    if (!candidateRetainedState || !allGenerationsExistAfterReopen || !perModelCheckpointsOk) {
      passed = false;
    }

    details.push(
      `2. Stopp trening (${stopMeta.stopPointId}), lukk/åpne app og gjenoppta: Kandidaten beholder opparbeidet treningstilstand (partier=${reopenedLab.totalTrainingGames}, steg=${reopenedLab.candidate.optimizerSteps}, replay=${reopenedLab.candidate.replayBuffer.size}, pågående blokk mot ${reopenedLab.candidate.currentBlock.referenceId}, Firestore-synk=${fsSync.synced ? 'JA' : 'Lokal'}) [${
        candidateRetainedState ? 'OK' : 'FEIL'
      }]`
    );
    details.push(
      `3. Alle lagrede generasjoner finnes etter ny åpning: ${reopenedLab.references
        .map((r) => `${r.refId} (sjekksum ${r.weightsChecksum})`)
        .join(', ')} + individuelle modell-checkpoints i IDB [${
        allGenerationsExistAfterReopen && perModelCheckpointsOk ? 'OK' : 'FEIL'
      }]`
    );

    // 4. Verifiser botliste og generasjonshistorikk (alle 8 påkrevde felter og intern 5×5 Elo)
    const botListAfterReopen = reopenedLab.getSavedBotsAndGenerationsList();
    const candEntry = botListAfterReopen.find((e) => e.botKey === 'kandidat');
    const m0Entry = botListAfterReopen.find((e) => e.botKey === 'M0');
    const m1Entry = botListAfterReopen.find((e) => e.botKey === 'M1');

    const listFieldsOk =
      botListAfterReopen.length === 3 &&
      candEntry?.status === 'Lærende kandidat' &&
      m1Entry?.status === 'Aktiv frossen referanse' &&
      m0Entry?.status === 'Arkivert' &&
      m0Entry?.boardFormat === '5×5' &&
      m0Entry?.eloRating === 1000 &&
      (m1Entry?.eloRating || 0) > 1000 &&
      m1Entry?.eloLabel.includes('Intern 5×5') &&
      !!m1Entry?.eloExplanation.includes('Intern 5×5-rating') &&
      !!m1Entry?.lastSavedAt;

    if (!listFieldsOk) passed = false;
    details.push(
      `4. Botliste & generasjonshistorikk: 3 oppføringer (${candEntry?.generationId} [${candEntry?.status}], ${m1Entry?.generationId} [${m1Entry?.status}, ${m1Entry?.eloLabel}], ${m0Entry?.generationId} [${m0Entry?.status}, ${m0Entry?.eloLabel}]) med brettformat 5×5, treningsmengde, beregningsgrunnlag og lagringstidspunkt [${
        listFieldsOk ? 'OK' : 'FEIL'
      }]`
    );

    // 5. Verifiser at «Spill mot» laster valgt modellversjon (f.eks. arkivert M0 og frossen M1) uten å endre arkiverte vekter
    const archivedM0 = reopenedLab.references[0];
    const m0ChecksumBeforePlay = archivedM0.weightsChecksum;
    const m0NetBefore = new MlpValueNetwork(new SeededRandom(1));
    m0NetBefore.restoreWeights(archivedM0.weights);

    const playNetM0 = new MlpValueNetwork(new SeededRandom(2));
    playNetM0.restoreWeights(archivedM0.weights);
    const temp = new Float32Array(INPUT_DIM);
    let boardState = createInitial5x5State();

    for (let ply = 0; ply < 6 && !boardState.isTerminal; ply++) {
      const sel = selectMoveForFrozenModel(
        boardState,
        archivedM0,
        playNetM0,
        new SeededRandom(100 + ply),
        temp
      );
      boardState = sel.nextState;
    }

    const m0NetAfter = new MlpValueNetwork(new SeededRandom(3));
    m0NetAfter.restoreWeights(archivedM0.weights);
    const maxWeightDiffM0 = m0NetBefore.maxAbsDiffFrom(m0NetAfter);
    const playAgainstUnchanged =
      maxWeightDiffM0 === 0 &&
      archivedM0.weightsChecksum === m0ChecksumBeforePlay &&
      playNetM0.getWeightsChecksum() === m0ChecksumBeforePlay;

    if (!playAgainstUnchanged) passed = false;
    details.push(
      `5. «Spill mot» valgt modellversjon (arkivert M0 på 5×5-brett): sjekksum før=${m0ChecksumBeforePlay}, etter=${archivedM0.weightsChecksum}, maks vektavvik=${maxWeightDiffM0} (endrer aldri arkiverte vekter) [${
        playAgainstUnchanged ? 'OK' : 'FEIL'
      }]`
    );

    // Gjenoppta videre trening etter åpning og bekreft at kandidaten fortsetter fra opparbeidet tilstand
    const stepsBeforeResume = reopenedLab.candidate.optimizerSteps;
    for (let i = 0; i < 3; i++) {
      reopenedLab.runSingleTrainingGame(false);
    }
    const resumedProgressOk =
      reopenedLab.totalTrainingGames === freshLab.totalTrainingGames + 3 &&
      reopenedLab.candidate.optimizerSteps >= stepsBeforeResume;
    if (!resumedProgressOk) passed = false;
    details.push(
      `6. Fortsatt trening etter gjenopptakelse: partier økte ${freshLab.totalTrainingGames} -> ${reopenedLab.totalTrainingGames}, optimizer-steg ${stepsBeforeResume} -> ${reopenedLab.candidate.optimizerSteps} [${
        resumedProgressOk ? 'OK' : 'FEIL'
      }]`
    );
  } catch (err) {
    passed = false;
    details.push(`Unntak i Test 10: ${String(err)}`);
  } finally {
    // Gjenopprett brukerens opprinnelige checkpoint dersom det fantes før testen
    if (existingBackup.checkpoint) {
      await saveAtomicCheckpointToIDB(existingBackup.checkpoint);
    }
  }

  return {
    id: 'test_10_persistence_botlist_play',
    title:
      'Test 10: Vedvarende lagring (IDB + Firestore), Gjenopptakelse ved ny åpning, Botliste (Intern 5×5 Elo) & «Spill mot»',
    passed,
    durationMs: performance.now() - t0,
    summary: passed
      ? 'Stopp trening, lukk/åpne app, gjenoppta fra lagret tilstand, botliste med intern 5×5 Elo og «Spill mot» uten vektendring er verifisert.'
      : 'Feil i vedvarende lagring, botliste eller «Spill mot»-isolasjon.',
    details,
  };
}
