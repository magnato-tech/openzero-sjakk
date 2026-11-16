import React, { useState, useEffect } from 'react';
import {
  X,
  Play,
  Pause,
  Square as StopIcon,
  RotateCcw,
  Sparkles,
  BarChart3,
  Sliders,
  Eye,
  CheckCircle2,
  AlertCircle,
  Brain,
  Layers,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Save,
  Check,
} from 'lucide-react';
import { activeModel } from '../ai/neuralNetwork';
import { SelfPlayTrainer, SelfPlayGame, RecordedPosition } from '../ai/selfPlayTrainer';
import { BenchmarkRunner, BenchmarkStorage, BenchmarkResult } from '../ai/benchmark';
import { Chessboard } from './Chessboard';
import { Chess } from 'chess.js';

interface AiDevelopmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'training' | 'benchmark' | 'inspection';
}

export const AiDevelopmentModal: React.FC<AiDevelopmentModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'training',
}) => {
  const [activeTab, setActiveTab] = useState<'training' | 'benchmark' | 'inspection'>(initialTab);

  // Training state
  const [targetGames, setTargetGames] = useState<number>(100);
  const [epsilon, setEpsilon] = useState<number>(0.2);
  const [isTraining, setIsTraining] = useState<boolean>(false);
  const [trainingProgress, setTrainingProgress] = useState<{ completed: number; target: number }>({
    completed: 0,
    target: 100,
  });
  const [saveStatus, setSaveStatus] = useState<{ message: string; isError?: boolean } | null>(null);

  // Benchmark state
  const [isBenchmarking, setIsBenchmarking] = useState<boolean>(false);
  const [benchmarkProgress, setBenchmarkProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 200,
  });
  const [benchmarks, setBenchmarks] = useState<{
    baseline: BenchmarkResult | null;
    postTraining: BenchmarkResult | null;
  }>(() => BenchmarkStorage.load());

  // Inspection state
  const [inspectedGame, setInspectedGame] = useState<SelfPlayGame | null>(SelfPlayTrainer.lastInspectedGame);
  const [currentPlyIndex, setCurrentPlyIndex] = useState<number>(0);

  // Sync state
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (SelfPlayTrainer.lastInspectedGame) {
      setInspectedGame(SelfPlayTrainer.lastInspectedGame);
      setCurrentPlyIndex(0);
    }
  }, [isOpen, activeTab]);

  if (!isOpen) return null;

  // Handlers for Training
  const handleStartTraining = async () => {
    if (isTraining) return;
    setIsTraining(true);
    setSaveStatus(null);
    setTrainingProgress({ completed: 0, target: targetGames });

    await SelfPlayTrainer.runTrainingSession(
      activeModel,
      targetGames,
      epsilon,
      (completed, target, lastGame) => {
        setTrainingProgress({ completed, target });
        setInspectedGame(lastGame);
      }
    );

    setIsTraining(false);
    const saveRes = activeModel.saveToStorage();
    if (saveRes.success) {
      setSaveStatus({ message: `Modell lagret (${(saveRes.bytesSaved || 0) / 1024 | 0} KB)` });
    } else {
      setSaveStatus({ message: saveRes.error || 'Feil under lagring av modell.', isError: true });
    }
  };

  const handleStopTraining = () => {
    SelfPlayTrainer.stopTraining();
    setIsTraining(false);
  };

  const handleManualSave = () => {
    const res = activeModel.saveToStorage();
    if (res.success) {
      setSaveStatus({ message: `Modellvekt vellykket lagret til minnet (${(res.bytesSaved || 0) / 1024 | 0} KB)` });
    } else {
      setSaveStatus({ message: res.error || 'Lagring feilet.', isError: true });
    }
  };

  const handleResetModel = () => {
    if (confirm('Nullstille OpenZero til helt ferske, tilfeldige vekter og tomt minne?')) {
      activeModel.initializeWeights(Date.now());
      activeModel.trainedPositionsCount = 0;
      activeModel.trainingUpdatesCount = 0;
      activeModel.gamesPlayedCount = 0;
      activeModel.abortedGamesCount = 0;
      activeModel.lastMseLoss = 0;
      activeModel.saveToStorage();
      SelfPlayTrainer.lastInspectedGame = null;
      setInspectedGame(null);
      setSaveStatus({ message: 'Modellen er nullstilt til tilfeldige vekter.' });
    }
  };

  // Handlers for Benchmarks
  const handleRunBaselineBenchmark = async () => {
    if (isBenchmarking) return;
    setIsBenchmarking(true);
    setBenchmarkProgress({ done: 0, total: 200 });

    const result = await BenchmarkRunner.runBenchmark(activeModel, 200, (done, total) => {
      setBenchmarkProgress({ done, total });
    });

    const updated = { ...benchmarks, baseline: result };
    setBenchmarks(updated);
    BenchmarkStorage.save(updated.baseline, updated.postTraining);
    setIsBenchmarking(false);
  };

  const handleRunPostTrainingBenchmark = async () => {
    if (isBenchmarking) return;
    setIsBenchmarking(true);
    setBenchmarkProgress({ done: 0, total: 200 });

    const result = await BenchmarkRunner.runBenchmark(activeModel, 200, (done, total) => {
      setBenchmarkProgress({ done, total });
    });

    const updated = { ...benchmarks, postTraining: result };
    setBenchmarks(updated);
    BenchmarkStorage.save(updated.baseline, updated.postTraining);
    setIsBenchmarking(false);
  };

  // Inspection board representation
  const selectedStep: RecordedPosition | null =
    inspectedGame && inspectedGame.positions.length > 0
      ? inspectedGame.positions[currentPlyIndex] || null
      : null;

  const inspectionGame = selectedStep ? new Chess(selectedStep.fen) : null;
  const boardMatrix = inspectionGame ? inspectionGame.board() : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-3 sm:p-5 animate-in fade-in duration-200">
      <div className="w-full max-w-4xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-800 bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-100">OpenZero MVP 0.5 Studio</h2>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  Selvspilling & Læring
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Lærbar verdifunksjon (838 → 256 → 64 → 1) uten forhåndskodet sjakkunnskap
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center border-b border-slate-800 bg-slate-950/60 px-4 pt-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('training')}
            className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'training'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Innstillinger → AI-trening</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('benchmark')}
            className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'benchmark'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Statistikk → AI-utvikling</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inspection')}
            className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'inspection'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Innsyn i læringen</span>
          </button>
        </div>

        {/* Tab Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 scrollbar-thin scrollbar-thumb-slate-700">
          {/* TAB 1: AI-TRENING */}
          {activeTab === 'training' && (
            <div className="space-y-5">
              {/* Instructions banner */}
              <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs text-slate-300 leading-relaxed flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-100">Ren selvspilling uten ferdig kunnskap: </span>
                  <span className="text-slate-400 text-[11px]">
                    OpenZero starter fra standard sjakkstilling og spiller mot seg selv. Stillinger registreres underveis,
                    og ved fullført parti tildeles læringsmålet (+0.99 for seier, -0.99 for tap, 0.0 for remis) fra perspektivet
                    til spilleren som skulle trekke. Partier som når maksimal lengde avbrytes og utelates fra treningen.
                  </span>
                </div>
              </div>

              {/* Training controls grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Antall partier */}
                <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-xl space-y-3">
                  <label className="text-xs font-bold text-slate-200 block">
                    Antall selvspilte partier i treningsøkten:
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[100, 1000, 10000].map((count) => (
                      <button
                        key={count}
                        type="button"
                        disabled={isTraining}
                        onClick={() => setTargetGames(count)}
                        className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          targetGames === count
                            ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/20'
                            : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-750'
                        }`}
                      >
                        {count.toLocaleString('nb-NO')} partier
                      </button>
                    ))}
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Kjører i responsive arbeidsenheter på 5 partier for å holde grensesnittet flytende.
                  </p>
                </div>

                {/* Utforskning (Epsilon) */}
                <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-200">
                      Utforskningsnivå (Epsilon-greedy):
                    </label>
                    <span className="text-xs font-mono font-bold text-amber-400">
                      {Math.round(epsilon * 100)}% tilfeldige trekk
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[0.05, 0.1, 0.2, 0.3].map((val) => (
                      <button
                        key={val}
                        type="button"
                        disabled={isTraining}
                        onClick={() => setEpsilon(val)}
                        className={`py-2 px-2 text-center rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          epsilon === val
                            ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/20'
                            : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-750'
                        }`}
                      >
                        {val * 100}%
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Sikrer at OpenZero utforsker varierte stillinger i selvspillingen.
                  </p>
                </div>
              </div>

              {/* Progress and status */}
              {isTraining && (
                <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2 animate-pulse">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-300">
                    <span>Trening pågår: {trainingProgress.completed} av {trainingProgress.target} partier</span>
                    <span className="font-mono">
                      {Math.round((trainingProgress.completed / trainingProgress.target) * 100)}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-400 transition-all duration-150"
                      style={{ width: `${(trainingProgress.completed / trainingProgress.target) * 100}%` }}
                    />
                  </div>
                </div>
              )}

              {saveStatus && (
                <div
                  className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                    saveStatus.isError
                      ? 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                      : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {saveStatus.isError ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{saveStatus.message}</span>
                </div>
              )}

              {/* Action buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {!isTraining ? (
                  <button
                    type="button"
                    onClick={handleStartTraining}
                    className="py-3 px-6 bg-amber-500 hover:bg-amber-450 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-lg shadow-amber-500/20 flex items-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Start selvspilling ({targetGames} partier)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopTraining}
                    className="py-3 px-6 bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-lg shadow-rose-500/20 flex items-center gap-2 cursor-pointer"
                  >
                    <StopIcon className="w-4 h-4 fill-current" />
                    <span>Stopp trening</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleManualSave}
                  disabled={isTraining}
                  className="py-3 px-4 bg-slate-800 hover:bg-slate-750 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>Lagre modell manuelt</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetModel}
                  disabled={isTraining}
                  className="ml-auto py-3 px-4 text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Nullstill til tilfeldige vekter</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: STATISTIKK & BENCHMARK */}
          {activeTab === 'benchmark' && (
            <div className="space-y-6">
              {/* Training telemetry overview */}
              <div>
                <h3 className="text-xs font-bold text-slate-300 tracking-wider uppercase mb-3 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-amber-400" />
                  <span>Trenings-telemetri (Faktisk gjennomførte data)</span>
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-xl">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Fullførte partier</span>
                    <span className="text-base font-bold text-slate-200 font-mono">
                      {SelfPlayTrainer.stats.completedGames}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-xl">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Avbrutte partier</span>
                    <span className="text-base font-bold text-rose-400 font-mono">
                      {SelfPlayTrainer.stats.abortedGames}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-xl">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Vektoppdateringer</span>
                    <span className="text-base font-bold text-amber-400 font-mono">
                      {activeModel.trainingUpdatesCount}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-xl">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Trenings-stillinger</span>
                    <span className="text-base font-bold text-emerald-400 font-mono">
                      {activeModel.trainedPositionsCount}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5 mt-2.5">
                  <div className="p-3 bg-slate-950/40 border border-slate-800/80 rounded-xl">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Siste MSE-feil</span>
                    <span className="text-sm font-bold text-slate-300 font-mono">
                      {activeModel.lastMseLoss ? activeModel.lastMseLoss.toFixed(4) : '—'}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-950/40 border border-slate-800/80 rounded-xl">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Faktisk vektendring (|ΔW|)</span>
                    <span className="text-sm font-bold text-amber-300 font-mono">
                      {activeModel.lastWeightDelta ? activeModel.lastWeightDelta.toFixed(3) : '—'}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-950/40 border border-slate-800/80 rounded-xl">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Fart (partier / min)</span>
                    <span className="text-sm font-bold text-slate-300 font-mono">
                      {SelfPlayTrainer.stats.gamesPerMinute || '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 200-Game Benchmark Comparison */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold text-slate-200 tracking-wider uppercase flex items-center gap-1.5">
                      <BarChart3 className="w-4 h-4 text-emerald-400" />
                      <span>Benchmark: 200 partier mot tilfeldig motstander</span>
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      100 som Hvit, 100 som Svart. Samme tilfeldighetsfrø ({BenchmarkRunner['BENCHMARK_SEED']}) for før- og etter-test.
                    </p>
                  </div>

                  {isBenchmarking && (
                    <span className="text-xs text-amber-400 font-bold animate-pulse">
                      Kjører benchmark ({benchmarkProgress.done} / {benchmarkProgress.total})...
                    </span>
                  )}
                </div>

                {/* Side-by-Side Comparison Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* FØR TRENING (BASELINE) */}
                  <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <span className="text-xs font-bold text-slate-200">Før trening (Baseline)</span>
                      <button
                        type="button"
                        onClick={handleRunBaselineBenchmark}
                        disabled={isBenchmarking || isTraining}
                        className="py-1 px-2.5 text-[11px] font-bold rounded-lg bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 cursor-pointer disabled:opacity-50"
                      >
                        {benchmarks.baseline ? 'Gjenta test' : 'Kjør 200 partier'}
                      </button>
                    </div>

                    {benchmarks.baseline ? (
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Total score:</span>
                          <span className="font-bold text-slate-100 font-mono">
                            {benchmarks.baseline.scorePercent}% (±{benchmarks.baseline.uncertaintyPercent}%)
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Resultat (S · R · T):</span>
                          <span className="font-mono text-slate-200">
                            {benchmarks.baseline.wins} seire · {benchmarks.baseline.draws} remis · {benchmarks.baseline.losses} tap
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Som Hvit:</span>
                          <span className="font-mono text-slate-300">
                            {benchmarks.baseline.whiteStats.scorePercent}% ({benchmarks.baseline.whiteStats.wins}-{benchmarks.baseline.whiteStats.draws}-{benchmarks.baseline.whiteStats.losses})
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Som Svart:</span>
                          <span className="font-mono text-slate-300">
                            {benchmarks.baseline.blackStats.scorePercent}% ({benchmarks.baseline.blackStats.wins}-{benchmarks.baseline.blackStats.draws}-{benchmarks.baseline.blackStats.losses})
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-800/60">
                          <span className="text-slate-400">Intern OpenZero-rating:</span>
                          <span className="font-bold font-mono text-amber-400">
                            {benchmarks.baseline.internalRating >= 0 ? `+${benchmarks.baseline.internalRating}` : benchmarks.baseline.internalRating} Elo
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="py-8 text-center text-xs text-slate-500 italic">
                        Ikke målt. Trykk «Kjør 200 partier» for å måle baseline.
                      </div>
                    )}
                  </div>

                  {/* ETTER TRENING */}
                  <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <span className="text-xs font-bold text-emerald-400">Etter trening (Trente vekter)</span>
                      <button
                        type="button"
                        onClick={handleRunPostTrainingBenchmark}
                        disabled={isBenchmarking || isTraining}
                        className="py-1 px-2.5 text-[11px] font-bold rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 cursor-pointer disabled:opacity-50"
                      >
                        {benchmarks.postTraining ? 'Gjenta test' : 'Kjør 200 partier'}
                      </button>
                    </div>

                    {benchmarks.postTraining ? (
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Total score:</span>
                          <span className="font-bold text-emerald-300 font-mono">
                            {benchmarks.postTraining.scorePercent}% (±{benchmarks.postTraining.uncertaintyPercent}%)
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Resultat (S · R · T):</span>
                          <span className="font-mono text-slate-200">
                            {benchmarks.postTraining.wins} seire · {benchmarks.postTraining.draws} remis · {benchmarks.postTraining.losses} tap
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Som Hvit:</span>
                          <span className="font-mono text-slate-300">
                            {benchmarks.postTraining.whiteStats.scorePercent}% ({benchmarks.postTraining.whiteStats.wins}-{benchmarks.postTraining.whiteStats.draws}-{benchmarks.postTraining.whiteStats.losses})
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Som Svart:</span>
                          <span className="font-mono text-slate-300">
                            {benchmarks.postTraining.blackStats.scorePercent}% ({benchmarks.postTraining.blackStats.wins}-{benchmarks.postTraining.blackStats.draws}-{benchmarks.postTraining.blackStats.losses})
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-800/60">
                          <span className="text-slate-400">Intern OpenZero-rating:</span>
                          <span className="font-bold font-mono text-emerald-400">
                            {benchmarks.postTraining.internalRating >= 0 ? `+${benchmarks.postTraining.internalRating}` : benchmarks.postTraining.internalRating} Elo
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="py-8 text-center text-xs text-slate-500 italic">
                        Ikke målt. Tren først modellen og trykk deretter «Kjør 200 partier».
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 italic">
                  * Intern OpenZero-rating er en sammenligningsskala der tilfeldig motstander er definert som 0 Elo. Ikke en offisiell FIDE-sjakkrating.
                </p>
              </div>
            </div>
          )}

          {/* TAB 3: INNSYN I LÆRINGEN */}
          {activeTab === 'inspection' && (
            <div className="space-y-4">
              {!inspectedGame ? (
                <div className="p-8 bg-slate-950/60 border border-slate-800 rounded-xl text-center text-xs text-slate-400 space-y-2">
                  <p>Ingen selvspilte partier er registrert ennå.</p>
                  <p className="text-[11px] text-slate-500">
                    Gå til «AI-trening» og spill minst ett parti for å inspisere stillingene og læringsmålene.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Game Summary header */}
                  <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-200">Selvspilt parti #{inspectedGame.gameId}: </span>
                      <span className={inspectedGame.winner === 'w' ? 'text-amber-400 font-semibold' : inspectedGame.winner === 'b' ? 'text-sky-400 font-semibold' : 'text-slate-400'}>
                        {inspectedGame.terminationReason}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {inspectedGame.totalPlies} halvtrekk ({inspectedGame.durationMs} ms)
                    </span>
                  </div>

                  {/* Move Stepper Controls */}
                  <div className="flex items-center justify-between p-2.5 bg-slate-800/80 rounded-xl border border-slate-700">
                    <button
                      type="button"
                      disabled={currentPlyIndex === 0}
                      onClick={() => setCurrentPlyIndex((prev) => Math.max(0, prev - 1))}
                      className="p-1.5 rounded-lg bg-slate-700 text-slate-200 hover:bg-slate-600 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-200">
                        Halvtrekk {currentPlyIndex + 1} av {inspectedGame.positions.length}
                      </span>
                      {selectedStep && (
                        <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                          {selectedStep.turn === 'w' ? 'Hvit' : 'Svart'}: {selectedStep.movePlayed}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={currentPlyIndex === inspectedGame.positions.length - 1}
                      onClick={() => setCurrentPlyIndex((prev) => Math.min(inspectedGame.positions.length - 1, prev + 1))}
                      className="p-1.5 rounded-lg bg-slate-700 text-slate-200 hover:bg-slate-600 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Step Analysis Details */}
                  {selectedStep && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Mini Board visualization */}
                      <div className="flex flex-col items-center justify-center p-3 bg-slate-950/70 border border-slate-800 rounded-xl">
                        <div className="w-full max-w-[260px] aspect-square">
                          <Chessboard
                            board={boardMatrix as any}
                            turn={selectedStep.turn}
                            selectedSquare={null}
                            legalMoves={[]}
                            legalCaptures={[]}
                            lastMove={null}
                            checkSquare={null}
                            isBotThinking={false}
                            onSquareClick={() => {}}
                          />
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono mt-2 break-all text-center">
                          {selectedStep.fen}
                        </span>
                      </div>

                      {/* Learning target details */}
                      <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl text-xs space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                          <span className="text-slate-400">Spiller i trekket:</span>
                          <span className="font-bold text-slate-200">
                            {selectedStep.turn === 'w' ? 'Hvit' : 'Svart'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Nettverkets prediksjon V(s):</span>
                          <span className="font-mono font-bold text-slate-200">
                            {selectedStep.networkPrediction >= 0 ? `+${selectedStep.networkPrediction.toFixed(3)}` : selectedStep.networkPrediction.toFixed(3)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Faktisk læringsmål (Target z):</span>
                          <span className={`font-mono font-bold ${selectedStep.target > 0 ? 'text-emerald-400' : selectedStep.target < 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                            {selectedStep.target > 0 ? `+${selectedStep.target.toFixed(2)}` : selectedStep.target.toFixed(2)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Kvadratisk feil (MSE):</span>
                          <span className="font-mono text-amber-300">
                            {(0.5 * Math.pow(selectedStep.networkPrediction - selectedStep.target, 2)).toFixed(4)}
                          </span>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-[11px] leading-relaxed text-slate-300 space-y-1">
                          <span className="font-bold text-amber-400 block">Beregning av læringssignal:</span>
                          <p>{selectedStep.explanation}</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between text-xs shrink-0">
          <span className="text-[11px] text-slate-500">
            OpenZero MVP 0.5 – Ekte selvspilling, 1-halvtrekk evaluering, terminale resultater som læringssignal
          </span>
          <button
            type="button"
            onClick={onClose}
            className="py-1.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
          >
            Lukk
          </button>
        </div>
      </div>
    </div>
  );
};
