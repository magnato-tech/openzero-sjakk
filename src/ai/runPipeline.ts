import { NeuralValueNetwork } from './neuralNetwork';
import { SelfPlayTrainer } from './selfPlayTrainer';
import { BenchmarkRunner, BenchmarkResult } from './benchmark';
import path from 'path';
import fs from 'fs';

const TMP_DIR = path.join(process.cwd(), 'tmp');
if (!fs.existsSync(TMP_DIR)) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

const STATE_FILE = path.join(TMP_DIR, 'pipeline_state.json');
const FINAL_FILE = path.join(TMP_DIR, 'final_mvp_benchmark.json');

interface PipelineState {
  step: 'baseline' | 'training' | 'post' | 'done';
  baselineResult?: BenchmarkResult;
  postResult?: BenchmarkResult;
  gamesCompleted: number;
  gamesAborted: number;
  totalLoss: number;
  trainTimeSec: number;
  modelWeights?: {
    w1: number[];
    b1: number[];
    w2: number[];
    b2: number[];
    w3: number[];
    b3: number[];
    t: number;
    trainingUpdatesCount: number;
    trainedPositionsCount: number;
    gamesPlayedCount: number;
    abortedGamesCount: number;
  };
}

function loadState(): PipelineState {
  if (fs.existsSync(STATE_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
    } catch {
      // fallback
    }
  }
  return {
    step: 'baseline',
    gamesCompleted: 0,
    gamesAborted: 0,
    totalLoss: 0,
    trainTimeSec: 0,
  };
}

function saveState(state: PipelineState) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function modelToState(model: NeuralValueNetwork) {
  return {
    w1: Array.from(model.w1),
    b1: Array.from(model.b1),
    w2: Array.from(model.w2),
    b2: Array.from(model.b2),
    w3: Array.from(model.w3),
    b3: Array.from(model.b3),
    t: model.t,
    trainingUpdatesCount: model.trainingUpdatesCount,
    trainedPositionsCount: model.trainedPositionsCount,
    gamesPlayedCount: model.gamesPlayedCount,
    abortedGamesCount: model.abortedGamesCount,
  };
}

function modelFromState(model: NeuralValueNetwork, data: PipelineState['modelWeights']) {
  if (!data) return;
  model.w1.set(data.w1);
  model.b1.set(data.b1);
  model.w2.set(data.w2);
  model.b2.set(data.b2);
  model.w3.set(data.w3);
  model.b3.set(data.b3);
  model.t = data.t;
  model.trainingUpdatesCount = data.trainingUpdatesCount;
  model.trainedPositionsCount = data.trainedPositionsCount;
  model.gamesPlayedCount = data.gamesPlayedCount;
  model.abortedGamesCount = data.abortedGamesCount;
}

export async function runNextStep(batchSize = 250) {
  const state = loadState();
  const model = new NeuralValueNetwork();
  model.initializeWeights(42);

  if (state.modelWeights) {
    modelFromState(model, state.modelWeights);
  }

  console.log(`Current state: step=${state.step}, gamesCompleted=${state.gamesCompleted}/${1000}`);

  if (state.step === 'baseline') {
    console.log('Running Baseline Benchmark (200 games against uniform random opponent)...');
    const t0 = performance.now();
    const baseline = await BenchmarkRunner.runBenchmark(model, 200, (done) => {
      if (done % 50 === 0) console.log(`Baseline progress: ${done}/200`);
    });
    const baselineSec = (performance.now() - t0) / 1000;
    console.log(`Baseline finished in ${baselineSec.toFixed(1)}s`);
    console.log(`Baseline score: ${baseline.scorePercent}% (±${baseline.uncertaintyPercent}%)`);
    console.log(`Baseline W-D-L: ${baseline.wins}W - ${baseline.draws}D - ${baseline.losses}L (Rating: ${baseline.internalRating} Elo)`);
    console.log(`White: ${baseline.whiteStats.scorePercent}% (${baseline.whiteStats.wins}-${baseline.whiteStats.draws}-${baseline.whiteStats.losses})`);
    console.log(`Black: ${baseline.blackStats.scorePercent}% (${baseline.blackStats.wins}-${baseline.blackStats.draws}-${baseline.blackStats.losses})`);

    state.baselineResult = baseline;
    state.step = 'training';
    state.modelWeights = modelToState(model);
    saveState(state);
    return;
  }

  if (state.step === 'training') {
    const targetTotal = 1000;
    const remaining = targetTotal - (state.gamesCompleted + state.gamesAborted);
    const toPlay = Math.min(batchSize, remaining);

    console.log(`Running Self-Play Training batch of ${toPlay} games (Overall progress: ${state.gamesCompleted + state.gamesAborted}/${targetTotal})...`);
    const t0 = performance.now();

    for (let i = 0; i < toPlay; i++) {
      const g0 = performance.now();
      const res = SelfPlayTrainer.playSingleGame(model, 0.2, 120);
      const gSec = (performance.now() - g0) / 1000;
      state.trainTimeSec += gSec;

      if (res.status === 'completed') {
        state.gamesCompleted++;
        state.totalLoss += res.mseLoss || 0;
      } else {
        state.gamesAborted++;
      }

      if ((i + 1) % 25 === 0 || i === toPlay - 1) {
        state.modelWeights = modelToState(model);
        saveState(state);
        console.log(`Batch progress: ${i + 1}/${toPlay} | Completed: ${state.gamesCompleted}, Aborted: ${state.gamesAborted}, Total time: ${state.trainTimeSec.toFixed(1)}s, Last MSE: ${(model.lastMseLoss || 0).toFixed(4)}, |ΔW|: ${(model.lastWeightDelta || 0).toFixed(3)}`);
      }
    }

    console.log(`Batch finished. Total training time: ${state.trainTimeSec.toFixed(1)}s`);
    console.log(`Total trained positions: ${model.trainedPositionsCount}, Total updates: ${model.trainingUpdatesCount}`);

    if (state.gamesCompleted + state.gamesAborted >= targetTotal) {
      console.log('All 1,000 self-play games reached! Moving to post-training benchmark.');
      state.step = 'post';
    }
    state.modelWeights = modelToState(model);
    saveState(state);
    return;
  }

  if (state.step === 'post') {
    console.log('Running Post-Training Benchmark (200 games against identical random opponent and seed)...');
    const t0 = performance.now();
    const post = await BenchmarkRunner.runBenchmark(model, 200, (done) => {
      if (done % 50 === 0) console.log(`Post-training progress: ${done}/200`);
    });
    const postSec = (performance.now() - t0) / 1000;
    console.log(`Post-training benchmark finished in ${postSec.toFixed(1)}s`);
    console.log(`Post score: ${post.scorePercent}% (±${post.uncertaintyPercent}%)`);
    console.log(`Post W-D-L: ${post.wins}W - ${post.draws}D - ${post.losses}L (Rating: ${post.internalRating} Elo)`);
    console.log(`White: ${post.whiteStats.scorePercent}% (${post.whiteStats.wins}-${post.whiteStats.draws}-${post.whiteStats.losses})`);
    console.log(`Black: ${post.blackStats.scorePercent}% (${post.blackStats.wins}-${post.blackStats.draws}-${post.blackStats.losses})`);

    state.postResult = post;
    state.step = 'done';
    saveState(state);

    const finalSummary = {
      baseline: state.baselineResult,
      post: state.postResult,
      training: {
        completedGames: state.gamesCompleted,
        abortedGames: state.gamesAborted,
        totalLoss: state.totalLoss,
        avgLoss: state.totalLoss / (state.gamesCompleted || 1),
        trainTimeSec: state.trainTimeSec,
        gamesPerMinute: (state.gamesCompleted / (state.trainTimeSec || 1)) * 60,
        trainedPositions: model.trainedPositionsCount,
        weightUpdates: model.trainingUpdatesCount,
        lastWeightDelta: model.lastWeightDelta,
      },
    };

    fs.writeFileSync(FINAL_FILE, JSON.stringify(finalSummary, null, 2));
    console.log('=== BENCHMARK PIPELINE COMPLETE ===');
    console.log(JSON.stringify(finalSummary, null, 2));
  }
}

const batchArg = process.argv[2] ? parseInt(process.argv[2], 10) : 100;
runNextStep(batchArg).catch(console.error);
