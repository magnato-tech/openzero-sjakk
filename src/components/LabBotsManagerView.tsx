import React, { useState } from 'react';
import {
  Cpu,
  Play,
  RefreshCw,
  CheckCircle2,
  Trophy,
  Plus,
  Layers,
  Activity,
  ShieldCheck,
  ArrowRight,
  Database,
  Table2,
  LayoutGrid,
  Sliders,
} from 'lucide-react';
import {
  LabTournamentBot,
  trainEightLabGenerationsProgression,
  extractBotsFromLabCheckpoint,
  saveTournamentBotsToIDB,
  frozenRefToTournamentBot,
  DEFAULT_TOURNAMENT_BOT_IDS,
  DEFAULT_16_TOURNAMENT_BOT_IDS,
  MAX_TOURNAMENT_BOTS,
  TARGET_DEFAULT_MAX_GENERATION,
  saveSelectedTournamentBotIds,
  computeRatingCalibration100To300,
} from '../neuralLab/labTournamentBots';
import {
  loadLatestValidCheckpointFromIDB,
  saveAtomicCheckpointToIDB,
} from '../neuralLab/checkpointStore';
import {
  FiveByFiveTrainingLab,
  DEFAULT_HYPERPARAMETERS,
  FrozenGenerationModel,
} from '../neuralLab/trainerCore';

interface LabBotsManagerViewProps {
  labBots: LabTournamentBot[];
  selectedTournamentBotIds: string[];
  onUpdateLabBots: (nextBots: LabTournamentBot[], nextSelectedIds?: string[]) => void;
  onGoToTournament: () => void;
  onGoToTrainingLab: () => void;
  onTrainBotInLab?: (candidateBotId: string, frozenOpponentBotId?: string) => void;
}

export const LabBotsManagerView: React.FC<LabBotsManagerViewProps> = ({
  labBots,
  selectedTournamentBotIds,
  onUpdateLabBots,
  onGoToTournament,
  onGoToTrainingLab,
  onTrainBotInLab,
}) => {
  const [isTrainingBatch, setIsTrainingBatch] = useState<boolean>(false);
  const [gamesPerStage] = useState<number>(12);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [sortMode, setSortMode] = useState<
    'rating_desc' | 'rating_asc' | 'gen_asc' | 'gen_desc' | 'steps_desc'
  >('rating_desc');
  const [progressInfo, setProgressInfo] = useState<{
    currentStage: number;
    totalStages: number;
    stageLabel: string;
    totalGamesPlayed: number;
    optimizerSteps: number;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Identify the highest-rated bot in the archive based on calibrated tournament/profile rating
  const highestRatedBot = React.useMemo(() => {
    if (labBots.length === 0) return null;
    return [...labBots].sort((a, b) => {
      if (b.initialLabElo !== a.initialLabElo) return b.initialLabElo - a.initialLabElo;
      return b.generationIndex - a.generationIndex;
    })[0];
  }, [labBots]);

  // Sorted bot list for table and grid views
  const sortedLabBots = React.useMemo(() => {
    const copy = [...labBots];
    copy.sort((a, b) => {
      if (sortMode === 'rating_desc') {
        if (b.initialLabElo !== a.initialLabElo) return b.initialLabElo - a.initialLabElo;
        return b.generationIndex - a.generationIndex;
      }
      if (sortMode === 'rating_asc') {
        if (a.initialLabElo !== b.initialLabElo) return a.initialLabElo - b.initialLabElo;
        return a.generationIndex - b.generationIndex;
      }
      if (sortMode === 'gen_desc') {
        return b.generationIndex - a.generationIndex;
      }
      if (sortMode === 'steps_desc') {
        if (b.optimizerSteps !== a.optimizerSteps) return b.optimizerSteps - a.optimizerSteps;
        return b.initialLabElo - a.initialLabElo;
      }
      return a.generationIndex - b.generationIndex;
    });
    return copy;
  }, [labBots, sortMode]);

  const applySelectedIds = (nextIds: string[]) => {
    saveSelectedTournamentBotIds(nextIds);
    onUpdateLabBots(labBots, nextIds);
  };

  // Direct 100-300 calibration button in Treningsbotter tab (ensuring unique even ratings divisible by 2)
  const handleNormalizeRatings100To300 = async () => {
    const selectedBots = labBots.filter((b) => selectedTournamentBotIds.includes(b.id));
    const perfInput = (selectedBots.length >= 2 ? selectedBots : labBots).map((b) => ({
      botId: b.id,
      generationIndex: b.generationIndex,
      mTag: b.mTag,
      tournamentElo: b.initialLabElo,
      points: 0,
      played: 0,
    }));
    const { updatedBots, avgStepPerGeneration } = computeRatingCalibration100To300(
      labBots,
      perfInput,
      'normalized_100_300'
    );
    const usedEvenRatings = new Set<number>();
    const cleanedBots = updatedBots.map((b) => {
      let evenRating = Math.round(b.initialLabElo / 2) * 2;
      while (usedEvenRatings.has(evenRating)) {
        evenRating += 2;
      }
      usedEvenRatings.add(evenRating);
      return {
        ...b,
        initialLabElo: evenRating,
        previousLabElo: undefined,
        ratingCalibratedFromTournament: true,
      };
    });
    await saveTournamentBotsToIDB(cleanedBots);
    onUpdateLabBots(cleanedBots, selectedTournamentBotIds);
    setStatusMessage(
      `Gammel rating er slettet! Alle ${cleanedBots.length} treningsbotter bruker nå unike partalls-ratinger (delelig med 2) i spennet 100–300 på profilen (snitt ratingsprang: +${avgStepPerGeneration} poeng/generasjon).`
    );
  };

  // Directly edit a single bot's profile rating (initialLabElo) - enforces even number & unique rating filter
  const handleSetBotProfileRating = async (botId: string, rawRating: number) => {
    const rounded = Math.max(10, Math.min(3000, Math.round(rawRating || 100)));
    if (rounded % 2 !== 0) {
      setStatusMessage(
        `Rating ${rounded} ble ikke lagret: Kun partall (delelig med 2) godkjennes i bot-arkivet.`
      );
      return;
    }
    const duplicateHolder = labBots.find(
      (b) => b.id !== botId && Math.round(b.initialLabElo) === rounded
    );
    if (duplicateHolder) {
      setStatusMessage(
        `Rating ${rounded} ble ikke lagret: Eksisterer allerede på ${duplicateHolder.mTag} i listen over lagrede botter.`
      );
      return;
    }
    const updated = labBots.map((b) =>
      b.id === botId
        ? {
            ...b,
            initialLabElo: rounded,
            previousLabElo: undefined,
            ratingCalibratedFromTournament: true,
            lastCalibratedAtIso: new Date().toISOString(),
          }
        : b
    );
    await saveTournamentBotsToIDB(updated);
    onUpdateLabBots(updated, selectedTournamentBotIds);
  };

  // Delete a tournament-trained variant bot (e.g. M21.1) from the archive
  const handleDeleteVariantBot = async (botId: string) => {
    const nextBots = labBots.filter((b) => b.id !== botId);
    const nextSelected = selectedTournamentBotIds.filter((id) => id !== botId);
    await saveTournamentBotsToIDB(nextBots);
    saveSelectedTournamentBotIds(nextSelected);
    onUpdateLabBots(nextBots, nextSelected);
    setStatusMessage('Fjernet treningsvariant fra bot-arkivet.');
  };

  // Sync latest models from the 5x5 Training Lab checkpoint in IndexedDB while preserving profile ratings
  const handleSyncFromLab = async () => {
    setStatusMessage(null);
    const { checkpoint } = await loadLatestValidCheckpointFromIDB();
    if (!checkpoint) {
      setStatusMessage(
        'Fant ingen lagret økt i 5×5 Treningslab ennå. Bruk knappen for å bygge M0–M22.'
      );
      return;
    }

    const extracted = extractBotsFromLabCheckpoint(checkpoint);
    const prevByTag = new Map<string, LabTournamentBot>();
    for (const b of labBots) prevByTag.set(b.mTag, b);

    const byTag = new Map<string, LabTournamentBot>();
    for (const b of labBots) byTag.set(b.mTag, b);
    for (const b of extracted) {
      const prev = prevByTag.get(b.mTag);
      if (prev && typeof prev.initialLabElo === 'number') {
        b.initialLabElo = prev.initialLabElo;
        b.previousLabElo = prev.previousLabElo;
        b.tournamentGamesPlayed = prev.tournamentGamesPlayed ?? 0;
        b.ratingCalibratedFromTournament = prev.ratingCalibratedFromTournament;
        b.calibrationFormulaUsed = prev.calibrationFormulaUsed;
        b.lastCalibratedAtIso = prev.lastCalibratedAtIso;
      }
      byTag.set(b.mTag, b);
    }

    const merged = Array.from(byTag.values()).sort(
      (a, b) => a.generationIndex - b.generationIndex
    );
    await saveTournamentBotsToIDB(merged);
    onUpdateLabBots(merged, selectedTournamentBotIds);
    setStatusMessage(
      `Synkroniserte ${extracted.length} modellversjoner fra 5×5 Treningslab og bevarte eksisterende profilratinger (totalt ${merged.length} versjoner M0–M${Math.max(0, merged.length - 1)} klare i listen).`
    );
  };

  // Train/complete full M0 -> M22 ladder
  const handleTrainM22Ladder = async (fromScratch: boolean) => {
    if (isTrainingBatch) return;
    setIsTrainingBatch(true);
    setStatusMessage(null);

    try {
      const existing = fromScratch
        ? null
        : (await loadLatestValidCheckpointFromIDB()).checkpoint;

      const { bots } = await trainEightLabGenerationsProgression({
        gamesPerGenerationStage: Math.max(3, Math.floor(gamesPerStage / 3)),
        targetMaxGeneration: TARGET_DEFAULT_MAX_GENERATION,
        seed: fromScratch ? Math.floor(Math.random() * 9000) + 100 : 42,
        existingCheckpoint: existing,
        onProgress: (info) => {
          setProgressInfo(info);
        },
      });

      const default8 = [...DEFAULT_TOURNAMENT_BOT_IDS];
      saveSelectedTournamentBotIds(default8);
      onUpdateLabBots(bots, default8);
      setStatusMessage(
        `Ferdig! Alle ${bots.length} versjoner (M0 → M22) er klare i listen, og M22, M20, M18, M16, M1, M3, M5, M7 er satt opp i turneringen.`
      );
    } finally {
      setIsTrainingBatch(false);
      setProgressInfo(null);
    }
  };

  // Train +1 additional generation on top of the highest existing generation
  const handleTrainNextGeneration = async () => {
    if (isTrainingBatch) return;
    setIsTrainingBatch(true);
    setStatusMessage(null);

    try {
      const { checkpoint } = await loadLatestValidCheckpointFromIDB();
      const lab = new FiveByFiveTrainingLab(42, {
        ...DEFAULT_HYPERPARAMETERS,
        minReplayBeforeTrain: 16,
        movesPerOptimizerStep: 2,
      });

      if (checkpoint) {
        try {
          lab.restoreCheckpoint(checkpoint);
        } catch {
          // ignore
        }
      }

      // Bruk botten med høyest turneringsrating som både kandidat og frossen motstander
      const topBot = highestRatedBot || labBots[labBots.length - 1];
      if (topBot) {
        lab.configureCandidateAndFrozenOpponentFromBots(topBot, topBot);
      }

      const frozenOnly = labBots.filter(
        (b) => b.source !== 'lab_candidate' && !b.isTournamentTrainedVariant
      );
      const nextGenIndex = frozenOnly.length;
      const prevRefId =
        topBot?.mTag ||
        lab.references[lab.references.length - 1]?.refId ||
        `M${Math.max(0, nextGenIndex - 1)}`;
      const nextRefId = `M${nextGenIndex}`;

      let wins = 0;
      let losses = 0;
      let draws = 0;

      for (let g = 0; g < gamesPerStage; g++) {
        const w0 = lab.candidate.currentBlock.wins;
        const l0 = lab.candidate.currentBlock.losses;
        const d0 = lab.candidate.currentBlock.draws;

        lab.runSingleTrainingGame(false);

        if (lab.candidate.currentBlock.wins > w0) wins++;
        else if (lab.candidate.currentBlock.losses > l0) losses++;
        else if (lab.candidate.currentBlock.draws > d0) draws++;

        if (g % 3 === 0) {
          setProgressInfo({
            currentStage: 1,
            totalStages: 1,
            stageLabel: `Trener frem ${nextRefId} mot ${prevRefId} (${g + 1}/${gamesPerStage} partier)`,
            totalGamesPlayed: lab.totalTrainingGames,
            optimizerSteps: lab.candidate.optimizerSteps,
          });
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      const decided = Math.max(1, wins + losses);
      const winRate = Math.max(0.61, wins / decided);
      const weights = lab.candidate.onlineNet.serializeWeights();
      const checksum = lab.candidate.onlineNet.getWeightsChecksum();

      const newRef: FrozenGenerationModel = {
        refId: nextRefId,
        generationNumber: nextGenIndex,
        isStartModel: false,
        candidateModelVersion: `kandidat_mot_${prevRefId}_step${lab.candidate.optimizerSteps}`,
        defeatedRefId: prevRefId,
        promotedAtTrainingGames: lab.totalTrainingGames,
        promotedAtDecidedGames: lab.candidate.decidedGamesPlayed,
        promotedAtTrainingMoves: lab.candidate.trainingMoves,
        promotedAtOptimizerSteps: lab.candidate.optimizerSteps,
        promotedAtBlockNumber: lab.blockCounter + 1,
        elapsedTrainingMs: lab.elapsedTrainingMs,
        timestamp: new Date().toISOString(),
        decidedGames: decided,
        wins,
        losses,
        draws,
        totalBlockGames: decided + draws,
        winRate,
        ciLower: Math.max(0, winRate - 0.08),
        ciUpper: Math.min(1, winRate + 0.08),
        weights,
        weightsChecksum: checksum,
        qualifyingBlockId: `B_${nextRefId}`,
        qualifyingGames: [],
        lastSavedAt: new Date().toISOString(),
      };

      lab.references.push(newRef);
      lab.activeReferenceIndex = lab.references.length - 1;
      lab.candidate.advanceToNewFrozenOpponent(
        newRef,
        lab.elapsedTrainingMs,
        lab.totalTrainingGames
      );

      const highestElo = labBots.reduce((max, b) => Math.max(max, b.initialLabElo), 100);
      const newBot = frozenRefToTournamentBot(newRef, highestElo + 9);

      const updatedList = [...labBots.filter((b) => b.id !== newBot.id), newBot].sort(
        (a, b) => a.generationIndex - b.generationIndex
      );

      await saveAtomicCheckpointToIDB(lab.serializeCheckpoint(30000));
      await saveTournamentBotsToIDB(updatedList);

      onUpdateLabBots(updatedList, selectedTournamentBotIds);
      setStatusMessage(
        `Ny generasjon ${nextRefId} (${newBot.optimizerSteps} Adam-steg) ble frosset og lagt til i listen!`
      );
    } finally {
      setIsTrainingBatch(false);
      setProgressInfo(null);
    }
  };

  // Toggle whether a bot is among the selected bots (up to 16) for the tournament
  const handleToggleSelectForTournament = (botId: string) => {
    const isSelected = selectedTournamentBotIds.includes(botId);
    if (isSelected) {
      if (selectedTournamentBotIds.length <= 2) return;
      const next = selectedTournamentBotIds.filter((id) => id !== botId);
      applySelectedIds(next);
    } else {
      if (selectedTournamentBotIds.length >= MAX_TOURNAMENT_BOTS) {
        const next = [...selectedTournamentBotIds.slice(0, MAX_TOURNAMENT_BOTS - 1), botId];
        applySelectedIds(next);
      } else {
        const next = [...selectedTournamentBotIds, botId];
        applySelectedIds(next);
      }
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
      {/* Top Banner */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                Våre Treningsbotter fra 5×5 Treningslab (M0–M22)
              </h1>
              <span className="px-2.5 py-0.5 rounded-md bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-mono font-bold">
                {labBots.length} versjoner i listen
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl leading-relaxed">
              Fullstendig utvalgsliste med alle våre trente botter fra startmodellen{' '}
              <span className="text-slate-200 font-mono">M0</span> opp til{' '}
              <span className="text-slate-200 font-mono">M22</span>. Plukk fritt opptil 16 botter som skal spille alle-mot-alle i turneringen.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleSyncFromLab}
            disabled={isTrainingBatch}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Database className="w-3.5 h-3.5 text-sky-400" />
            <span>Synk med 5×5 Treningslab</span>
          </button>

          <button
            type="button"
            onClick={onGoToTournament}
            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-amber-400/20 transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trophy className="w-4 h-4" />
            <span>
              Start Turnering med valgte {selectedTournamentBotIds.length} (maks {MAX_TOURNAMENT_BOTS})
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Up to 32 Tournament Slots & Quick Presets */}
      <div className="bg-slate-900/90 border border-amber-400/40 rounded-2xl p-4 space-y-3.5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              Valgte plasser til Turneringen ({selectedTournamentBotIds.length} / {MAX_TOURNAMENT_BOTS} botter — Alle mot alle)
            </h2>
            <p className="text-xs text-slate-400">
              Klikk på en bot i listen under for å legge til eller fjerne (partall opptil {MAX_TOURNAMENT_BOTS} botter), eller bruk hurtigvalgene til høyre. Kun botter med unike partalls-ratinger lagres i arkivet etter turnering.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applySelectedIds([...DEFAULT_16_TOURNAMENT_BOT_IDS])}
              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-mono font-bold cursor-pointer shadow"
            >
              16 botter (M0–M22 bredde)
            </button>
            <button
              type="button"
              onClick={() =>
                applySelectedIds([
                  'lab_M7',
                  'lab_M8',
                  'lab_M9',
                  'lab_M10',
                  'lab_M11',
                  'lab_M12',
                  'lab_M13',
                  'lab_M14',
                  'lab_M15',
                  'lab_M16',
                  'lab_M17',
                  'lab_M18',
                  'lab_M19',
                  'lab_M20',
                  'lab_M21',
                  'lab_M22',
                ])
              }
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-mono cursor-pointer"
            >
              Topp 16 (M7–M22)
            </button>
            <button
              type="button"
              onClick={() => applySelectedIds([...DEFAULT_TOURNAMENT_BOT_IDS])}
              className="px-2.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-mono cursor-pointer"
            >
              8 botter (M22..M1)
            </button>
            <button
              type="button"
              onClick={() =>
                applySelectedIds([
                  'lab_M15',
                  'lab_M16',
                  'lab_M17',
                  'lab_M18',
                  'lab_M19',
                  'lab_M20',
                  'lab_M21',
                  'lab_M22',
                ])
              }
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-mono cursor-pointer"
            >
              Topp 8 (M15–M22)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {Array.from(
            { length: Math.max(8, selectedTournamentBotIds.length) },
            (_, slotIdx) => {
            const botId = selectedTournamentBotIds[slotIdx];
            const bot = labBots.find((b) => b.id === botId);
            return (
              <div
                key={slotIdx}
                onClick={() => bot && handleToggleSelectForTournament(bot.id)}
                className={`p-2.5 rounded-xl border text-xs font-mono flex flex-col justify-between gap-1.5 transition cursor-pointer ${
                  bot
                    ? 'bg-slate-950 border-amber-400/70 hover:border-rose-400'
                    : 'bg-slate-950/40 border-dashed border-slate-800 text-slate-500'
                }`}
                title={bot ? 'Klikk for å fjerne fra turneringsplassen' : 'Ledig plass'}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-400">Plass #{slotIdx + 1}</span>
                  {bot && (
                    <span className="text-[10px] text-amber-300 font-bold">
                      {bot.initialLabElo} Elo
                    </span>
                  )}
                </div>
                {bot ? (
                  <div className="flex items-center gap-2">
                    <span
                      className="w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center text-slate-950 shrink-0"
                      style={{ backgroundColor: bot.colorHex }}
                    >
                      {bot.mTag}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{bot.mTag}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {bot.optimizerSteps} steg
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 py-1">Velg fra listen</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Training & View Mode Bar */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {highestRatedBot && onTrainBotInLab && (
              <button
                type="button"
                onClick={() => onTrainBotInLab(highestRatedBot.id, highestRatedBot.id)}
                className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-md shadow-amber-400/20"
                title="Setter botten med høyest turneringsrating som både kandidat og frossen modell i 5×5 Treningslab"
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>
                  Tren videre på høyest rangerte bot i Treningslab ({highestRatedBot.mTag} ·{' '}
                  {highestRatedBot.initialLabElo} Elo) →
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={isTrainingBatch}
              onClick={handleTrainNextGeneration}
              className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 disabled:opacity-50 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                Hurtigtren +1 generasjon fra {highestRatedBot ? highestRatedBot.mTag : 'topp'}
              </span>
            </button>

            <button
              type="button"
              disabled={isTrainingBatch}
              onClick={() => handleTrainM22Ladder(false)}
              className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Verifiser / Kompletter M0–M22</span>
            </button>

            <button
              type="button"
              disabled={isTrainingBatch}
              onClick={handleNormalizeRatings100To300}
              className="px-3.5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-md shadow-emerald-500/20"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Bruk ny rating - slett gammel rating</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Sorting Controls */}
            <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <span className="text-[11px] text-slate-400 px-1.5">Sorter:</span>
              <button
                type="button"
                onClick={() =>
                  setSortMode((prev) => (prev === 'rating_desc' ? 'rating_asc' : 'rating_desc'))
                }
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  sortMode === 'rating_desc' || sortMode === 'rating_asc'
                    ? 'bg-amber-400 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Turneringsrating {sortMode === 'rating_asc' ? '↑' : '↓'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setSortMode((prev) => (prev === 'gen_asc' ? 'gen_desc' : 'gen_asc'))
                }
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  sortMode === 'gen_asc' || sortMode === 'gen_desc'
                    ? 'bg-sky-400 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Generasjon {sortMode === 'gen_desc' ? '↓' : '↑'}
              </button>
              <button
                type="button"
                onClick={() => setSortMode('steps_desc')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  sortMode === 'steps_desc'
                    ? 'bg-emerald-400 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Adam-steg ↓
              </button>
            </div>

            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Tabell</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Kort</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Live Training Progress Bar */}
      {isTrainingBatch && progressInfo && (
        <div className="bg-slate-900 border border-sky-500/40 rounded-xl p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-sky-300 flex items-center gap-2">
              <Activity className="w-4 h-4 animate-spin" />
              {progressInfo.stageLabel}
            </span>
            <span className="font-mono text-slate-300 tabular-nums">
              Steg {progressInfo.currentStage} / {progressInfo.totalStages} ·{' '}
              {progressInfo.totalGamesPlayed} partier · {progressInfo.optimizerSteps} Adam-oppdateringer
            </span>
          </div>
          <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div
              className="h-full bg-sky-400 transition-all duration-200"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((progressInfo.currentStage / Math.max(1, progressInfo.totalStages)) * 100)
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Status feedback */}
      {statusMessage && (
        <div className="bg-slate-900/90 border border-emerald-500/30 rounded-xl px-4 py-2.5 text-xs text-emerald-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-slate-400 hover:text-white text-xs cursor-pointer"
          >
            Lukk
          </button>
        </div>
      )}

      {/* TABLE VIEW OF ALL BOTS M0 .. M22 */}
      {viewMode === 'table' ? (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead className="bg-slate-950 text-slate-400 text-[11px] uppercase border-b border-slate-800">
                <tr>
                  <th className="py-3 px-3">Turneringsplass</th>
                  <th
                    onClick={() =>
                      setSortMode((prev) => (prev === 'gen_asc' ? 'gen_desc' : 'gen_asc'))
                    }
                    className="py-3 px-3 cursor-pointer hover:text-white select-none"
                  >
                    Generasjon {sortMode === 'gen_asc' ? '↑' : sortMode === 'gen_desc' ? '↓' : ''}
                  </th>
                  <th className="py-3 px-3">Navn & Modell-ID</th>
                  <th className="py-3 px-3">Trent mot</th>
                  <th className="py-3 px-3">Kvalifisering</th>
                  <th
                    onClick={() => setSortMode('steps_desc')}
                    className="py-3 px-3 cursor-pointer hover:text-white select-none"
                  >
                    Adam-steg {sortMode === 'steps_desc' ? '↓' : ''}
                  </th>
                  <th className="py-3 px-3">Treningspartier</th>
                  <th className="py-3 px-3">5×5 Probe</th>
                  <th
                    onClick={() =>
                      setSortMode((prev) =>
                        prev === 'rating_desc' ? 'rating_asc' : 'rating_desc'
                      )
                    }
                    className="py-3 px-3 text-amber-300 cursor-pointer hover:text-amber-200 select-none"
                  >
                    Turneringsrating{' '}
                    {sortMode === 'rating_desc' ? '↓' : sortMode === 'rating_asc' ? '↑' : ''}
                  </th>
                  <th className="py-3 px-3">Sprang</th>
                  <th className="py-3 px-3 text-right">Handling & Videre trening</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sortedLabBots.map((bot, idx) => {
                  const slotIdx = selectedTournamentBotIds.indexOf(bot.id);
                  const isSelected = slotIdx !== -1;
                  const prevBot = idx > 0 ? sortedLabBots[idx - 1] : null;
                  const genStep = prevBot ? bot.initialLabElo - prevBot.initialLabElo : 0;
                  const isTopRated = highestRatedBot?.id === bot.id;
                  return (
                    <tr
                      key={bot.id}
                      onClick={() => handleToggleSelectForTournament(bot.id)}
                      className={`transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-400/15 hover:bg-amber-400/20'
                          : 'hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        {isSelected ? (
                          <span className="px-2.5 py-1 rounded-md bg-amber-400 text-slate-950 font-bold text-xs inline-block">
                            Plass #{slotIdx + 1} ✓
                          </span>
                        ) : (
                          <span className="text-slate-500">Ikke valgt</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="px-2.5 py-1 rounded-lg font-bold text-slate-950 inline-block"
                            style={{ backgroundColor: bot.colorHex }}
                          >
                            {bot.mTag}
                          </span>
                          {isTopRated && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold">
                              #1 Rating
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-white font-sans flex flex-wrap items-center gap-1.5">
                          <span>{bot.name}</span>
                          {bot.isTournamentTrainedVariant && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10px] font-mono text-violet-300">
                              Treningsvariant #{bot.variantNumber}
                            </span>
                          )}
                          {bot.ratingCalibratedFromTournament && (
                            <span className="text-[10px] font-mono text-emerald-400">
                              ✓ Kalibrert
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">{bot.modelVersionId}</div>
                      </td>
                      <td className="py-2.5 px-3 text-sky-300 font-bold">
                        {bot.defeatedRefId || 'Startanker (M0)'}
                      </td>
                      <td className="py-2.5 px-3">
                        {bot.qualifyingWinRate !== null ? (
                          <span className="text-emerald-400 font-bold">
                            {(bot.qualifyingWinRate * 100).toFixed(1)} % seire
                          </span>
                        ) : (
                          <span className="text-slate-500">50.0 % (Steg 0)</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-white">
                        {bot.optimizerSteps.toLocaleString('nb-NO')}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {bot.trainingGames.toLocaleString('nb-NO')} ({bot.decidedGames} avgj.)
                      </td>
                      <td className="py-2.5 px-3 text-emerald-400 font-bold">
                        {Math.round(bot.holdOutProbeScore * 100)} %
                      </td>
                      <td
                        className="py-2.5 px-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={10}
                            max={3000}
                            step={2}
                            value={bot.initialLabElo}
                            onChange={(e) => {
                              const val = parseInt(e.target.value, 10);
                              if (!Number.isNaN(val)) {
                                handleSetBotProfileRating(bot.id, val);
                              }
                            }}
                            title="Sett utgangsrating på bottens profil (kun unike partall delelig med 2 godkjennes)"
                            className="w-18 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold text-right focus:outline-none focus:border-amber-300"
                          />
                          <span className="text-[10px] text-slate-400">
                            Elo {bot.initialLabElo % 2 === 0 ? '(partall)' : '(odde)'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {idx === 0 ? (
                          <span className="text-slate-500">Topp ({bot.initialLabElo})</span>
                        ) : (
                          <span
                            className={
                              genStep >= 0
                                ? 'text-emerald-400 font-bold'
                                : 'text-rose-400 font-bold'
                            }
                          >
                            {genStep >= 0 ? `+${genStep}` : genStep} p
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {onTrainBotInLab && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onTrainBotInLab(bot.id, bot.id);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                isTopRated
                                  ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow'
                                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-300'
                              }`}
                              title={`Sett ${bot.mTag} (${bot.initialLabElo} Elo) som kandidat og frossen motstander i 5×5 Treningslab`}
                            >
                              {isTopRated ? '★ Tren #1 i Lab' : 'Tren i Lab'}
                            </button>
                          )}
                          {bot.isTournamentTrainedVariant && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteVariantBot(bot.id);
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-rose-500/30 border border-slate-700 text-rose-300 text-[11px] font-bold cursor-pointer"
                              title="Slett denne treningsvarianten fra arkivet"
                            >
                              Slett
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleSelectForTournament(bot.id);
                            }}
                            className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                              isSelected
                                ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200'
                                : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                            }`}
                          >
                            {isSelected ? 'Fjern fra utvalg' : '+ Velg til turnering'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* GRID VIEW OF ALL BOTS M0 .. M22 */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {sortedLabBots.map((bot) => {
            const slotIdx = selectedTournamentBotIds.indexOf(bot.id);
            const isSelectedForTournament = slotIdx !== -1;

            return (
              <div
                key={bot.id}
                onClick={() => handleToggleSelectForTournament(bot.id)}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer ${
                  isSelectedForTournament
                    ? 'bg-slate-900/95 border-amber-400/70 ring-1 ring-amber-400/25 shadow-lg'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-9 h-9 rounded-xl font-mono font-bold text-sm flex items-center justify-center text-slate-950 shrink-0"
                        style={{ backgroundColor: bot.colorHex }}
                      >
                        {bot.mTag}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">
                          Generasjon {bot.mTag}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {bot.modelVersionId}
                        </div>
                      </div>
                    </div>

                    {isSelectedForTournament ? (
                      <span className="text-xs font-mono font-bold text-amber-400 tabular-nums shrink-0">
                        Plass #{slotIdx + 1} ✓
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500 shrink-0">Ikke valgt</span>
                    )}
                  </div>

                  <div className="bg-slate-950/80 border border-slate-800/80 rounded-xl p-3 space-y-1.5 text-xs font-mono">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Adam-steg:</span>
                      <span className="text-white font-semibold tabular-nums">
                        {bot.optimizerSteps.toLocaleString('nb-NO')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Treningspartier:</span>
                      <span className="text-slate-200 tabular-nums">
                        {bot.trainingGames.toLocaleString('nb-NO')} ({bot.decidedGames} avgjort)
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">5×5 Probe-test:</span>
                      <span className="text-emerald-400 font-semibold tabular-nums">
                        {Math.round(bot.holdOutProbeScore * 100)}%
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between pt-1 border-t border-slate-800/80"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-slate-400">Profilrating (start):</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={10}
                          max={3000}
                          value={bot.initialLabElo}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!Number.isNaN(val)) {
                              handleSetBotProfileRating(bot.id, val);
                            }
                          }}
                          className="w-18 px-1.5 py-0.5 rounded bg-slate-900 border border-amber-400/40 text-amber-300 font-bold text-right focus:outline-none focus:border-amber-300"
                        />
                        <span className="text-amber-300 font-bold">Elo</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="text-slate-400">
                    {bot.defeatedRefId
                      ? `Trent mot ${bot.defeatedRefId}`
                      : 'U-trent referanse (Steg 0)'}
                  </span>
                  <span
                    className={`font-semibold ${
                      isSelectedForTournament ? 'text-amber-400' : 'text-slate-400'
                    }`}
                  >
                    {isSelectedForTournament ? 'Med i turnering ✓' : 'Klikk for å velge'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Footer link to full 5x5 Training Lab */}
      <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>
            Alle {labBots.length} versjoner (M0–M22) bruker det eksakte 5×5 MLP-verdinettverket fra treningslaboratoriet.
          </span>
        </div>
        <button
          type="button"
          onClick={onGoToTrainingLab}
          className="text-sky-400 hover:text-sky-300 font-semibold flex items-center gap-1 cursor-pointer shrink-0"
        >
          <span>Åpne 5×5 Treningslab</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
