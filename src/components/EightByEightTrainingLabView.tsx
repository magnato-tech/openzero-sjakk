import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Play, Square, CheckCircle2, AlertTriangle, Info, Eye, Sparkles, ArrowRight } from 'lucide-react';
import { Chess } from 'chess.js';
import { DEFAULT_HYPERPARAMETERS, TrainingHyperparameters } from '../neuralLab/trainerCore';
import { PieceType } from '../neuralLab/fiveByFiveEngine';
import {
  EightByEightTrainingLab,
  EightBlockAccumulator,
  MAX_PLIES_8X8,
  eightRefToBot,
} from '../neuralLab/trainerCore8x8';
import { TrainingDurationCard } from './TrainingDurationCard';
import {
  TrainingDurationConfig,
  computeEndAtMs,
  countNewBotsText,
  describeTimeUp,
  formatClock,
  formatRemaining,
  isTimedMode,
  loadTrainingDuration,
  saveTrainingDuration,
  summarizeRunGoal,
  timeUpReason,
} from '../neuralLab/trainingDuration';
import {
  LabTournamentBot,
  getBotFormatRating,
  getBotSearchDepth,
  getBotBrainFormat,
  isEightByEightBrainBot,
  getNextEightByEightIndex,
  getNextEightByEightV2Index,
  buildEightByEightStartBot,
  saveTournamentBotsToIDB,
} from '../neuralLab/labTournamentBots';
import { displayBotTag } from '../neuralLab/botDisplayName';

export interface EightByEightTrainingLabViewProps {
  labTournamentBots: LabTournamentBot[];
  onUpdateTournamentBots: (nextBots: LabTournamentBot[]) => void;
  onGoToLabBots?: () => void;
  onOpenTournament?: () => void;
  // Melder til wrapper-siden når treningen starter og stopper
  onRunningChange?: (running: boolean) => void;
  // Bot som skal være utgangspunkt og første motstander (fra «Tren i Lab» på Turnering eller Treningsbotter)
  requestedStartBotId?: string;
  requestedStamp?: number;
}

const PIECE_UNICODE: Record<number, string> = {
  [PieceType.King]: '♔',
  [PieceType.Queen]: '♕',
  [PieceType.Rook]: '♖',
  [PieceType.Bishop]: '♗',
  [PieceType.Knight]: '♘',
  [PieceType.Pawn]: '♙',
  [-PieceType.King]: '♚',
  [-PieceType.Queen]: '♛',
  [-PieceType.Rook]: '♜',
  [-PieceType.Bishop]: '♝',
  [-PieceType.Knight]: '♞',
  [-PieceType.Pawn]: '♟',
};

const FILES_ALL = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const BOARD_SIZE = 8;

// Standard startstilling på 8×8 (vises før første parti)
const START_8X8_BOARD: number[] = (() => {
  const b: number[] = new Array<number>(64).fill(0);
  const back: number[] = [
    PieceType.Rook,
    PieceType.Knight,
    PieceType.Bishop,
    PieceType.Queen,
    PieceType.King,
    PieceType.Bishop,
    PieceType.Knight,
    PieceType.Rook,
  ];
  for (let f = 0; f < 8; f++) {
    b[f] = back[f];
    b[8 + f] = PieceType.Pawn;
    b[48 + f] = -PieceType.Pawn;
    b[56 + f] = -back[f];
  }
  return b;
})();

// Tom måleblokk før treningen er startet
const EMPTY_BLOCK: EightBlockAccumulator = {
  refId: '',
  wins: 0,
  losses: 0,
  draws: 0,
  whiteGames: 0,
  blackGames: 0,
  totalPlies: 0,
  draws3x: 0,
};

// En ny bot laget i den aktive treningsøkten (vises i tabellen «Nye botter fra denne treningen»)
interface NewBotRunRow {
  refId: string;
  defeatedRefId: string | null;
  winRate: number;
  wins: number;
  losses: number;
  draws: number;
  decidedGames: number;
  optimizerSteps: number;
  totalTrainingGames: number;
  blockNumber: number;
  createdAtIso: string;
  sourceTag: string | null; // 6M-botten rekken er utvidet fra (f.eks. '6M8'; eldre rekker: 5×5-bot)
}

// Visningsdata for treningsøkten (startet, evt. avsluttet)
interface RunInfo {
  target: number;
  startedAtMs: number;
  endedAtMs: number | null;
  startGames: number;
  // Tidsmodus (plan 018): sluttidspunkt og om antall nye botter også stopper
  endAtMs: number | null;
  alsoStopOnCount: boolean;
}

// Mutbar tilstand for treningsøkten, lest av treningsløkken uten å vente på React-rendring
interface RunSession {
  target: number;
  safetyStopGames: number;
  made: string[];
  gamesAtLastNewBot: number;
  startGames: number;
  startedAtMs: number;
  endAtMs: number | null;
  alsoStopOnCount: boolean;
  timeUpText: string;
}

function formatRunDuration(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  if (totalMin === 0) return `${Math.max(0, Math.floor(ms / 1000))} s`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h} t ${m} min`;
  return `${m} min`;
}

function formatIsoTimestamp(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('nb-NO', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

// Design for treningen (valg i konfigurasjonen, ikke lagret): dagens 8M med 842 inntak, eller 8MV2 med inntakssett D
type LabDesign = 'dagens' | 'v2';

// Neste ledige indeks for designet (8M-rekken eller 8MV2-rekken)
function nextIndexForDesign(bots: LabTournamentBot[], design: LabDesign): number {
  return design === 'v2' ? getNextEightByEightV2Index(bots) : getNextEightByEightIndex(bots);
}

export const EightByEightTrainingLabView: React.FC<EightByEightTrainingLabViewProps> = ({
  labTournamentBots,
  onUpdateTournamentBots,
  onGoToLabBots,
  onRunningChange,
  requestedStartBotId,
  requestedStamp,
}) => {
  // Treningslaben lages først når treningen startes
  const labRef = useRef<EightByEightTrainingLab | null>(null);
  // Alltid siste liste over botter (brukes av lagringen, slik at den ikke bruker en utdatert liste)
  const botsRef = useRef<LabTournamentBot[]>(labTournamentBots);
  const onUpdateRef = useRef(onUpdateTournamentBots);
  const runSessionRef = useRef<RunSession | null>(null);
  const runStartBotRef = useRef<LabTournamentBot | null>(null);
  // Indeks for neste 8M-bot (vises som «Fryses som 8M…»)
  const nextTagRef = useRef<number | null>(null);
  const startingRef = useRef<boolean>(false);

  const [status, setStatus] = useState<'stopped' | 'running'>('stopped');
  const [uiTick, setUiTick] = useState<number>(0);
  const [gamesPerBatchFrame, setGamesPerBatchFrame] = useState<number>(4);
  // Design (dagens 8M eller 8MV2). Tilstand i komponenten, ikke lagret. Standard: dagens.
  const [design, setDesign] = useState<LabDesign>('dagens');
  // Brukerens valg i konfigurasjonen (tom streng = standardvalg)
  const [trainStartChoice, setTrainStartChoice] = useState<string>('');
  const [trainOpponentChoice, setTrainOpponentChoice] = useState<string>('');
  const [targetNewBots, setTargetNewBots] = useState<number>(1);
  const [safetyStopGames, setSafetyStopGames] = useState<number>(20000);
  // Hvor lenge treningen skal gå (antall nye botter, timer eller klokkeslett)
  const [durationCfg, setDurationCfgState] = useState<TrainingDurationConfig>(() =>
    loadTrainingDuration()
  );
  const setDurationCfg = (cfg: TrainingDurationConfig) => {
    setDurationCfgState(cfg);
    saveTrainingDuration(cfg);
  };
  const countIgnoredByTime = isTimedMode(durationCfg) && !durationCfg.alsoStopOnCount;
  const [trainViewMode, setTrainViewMode] = useState<'resultat' | 'partiene'>('resultat');
  const [paramDraft, setParamDraft] = useState<TrainingHyperparameters>({
    ...DEFAULT_HYPERPARAMETERS,
  });
  const [newBotsThisRun, setNewBotsThisRun] = useState<NewBotRunRow[]>([]);
  const [runInfo, setRunInfo] = useState<RunInfo | null>(null);
  const [runMessage, setRunMessage] = useState<{
    tone: 'success' | 'warning' | 'info';
    text: string;
  } | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  useEffect(() => {
    onRunningChange?.(status === 'running');
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    return () => {
      onRunningChange?.(false);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    botsRef.current = labTournamentBots;
  }, [labTournamentBots]);

  useEffect(() => {
    onUpdateRef.current = onUpdateTournamentBots;
  }, [onUpdateTournamentBots]);

  const showTemporaryToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 6500);
  }, []);

  // 6M-botter (D0). Kan utvides til 8×8. 5×5-botter tilbys ikke som kilde. I 8MV2-designet tilbys ingen 6M-kilder.
  const sixStartOptions = useMemo(
    () =>
      labTournamentBots.filter(
        (b) =>
          design === 'dagens' &&
          getBotBrainFormat(b) === '6x6' &&
          getBotSearchDepth(b) === 0 &&
          b.featureSet === undefined
      ),
    [labTournamentBots, design]
  );

  // 8×8-botter, nyeste først. Dagens: bare botter uten inntakssett. 8MV2: bare 8×8-botter med inntakssett D.
  const eightBotsNewest = useMemo(
    () =>
      labTournamentBots
        .filter(
          (b) =>
            isEightByEightBrainBot(b) &&
            (design === 'v2' ? b.featureSet === 'D' : b.featureSet === undefined)
        )
        .sort((a, b) => b.generationIndex - a.generationIndex),
    [labTournamentBots, design]
  );

  // De fem sterkeste utgangspunktene. 6M-botter rangeres på 6×6-rating, 8M-botter på 8×8-rating.
  // Umålte botter rangeres ikke.
  const topStartOptions = useMemo(() => {
    const ranked: { bot: LabTournamentBot; rating: number }[] = [];
    for (const b of sixStartOptions) {
      const r = getBotFormatRating(b, '6x6');
      if (r !== null) ranked.push({ bot: b, rating: r });
    }
    for (const b of eightBotsNewest) {
      const r = getBotFormatRating(b, '8x8');
      if (r !== null) ranked.push({ bot: b, rating: r });
    }
    ranked.sort((a, b) => b.rating - a.rating);
    return ranked.slice(0, 5).map((x) => x.bot);
  }, [sixStartOptions, eightBotsNewest]);

  // Standard utgangspunkt: nyeste 8M-bot, ellers sterkeste 6M-bot, ellers nyeste 6M-bot
  const newestEight = eightBotsNewest[0] ?? null;
  const newestSix =
    [...sixStartOptions].sort((a, b) => b.generationIndex - a.generationIndex)[0] ?? null;
  const defaultStartBot =
    newestEight ??
    topStartOptions.find((b) => getBotBrainFormat(b) === '6x6') ??
    newestSix;
  const selectedStartBot: LabTournamentBot | null =
    trainStartChoice !== ''
      ? [...eightBotsNewest, ...sixStartOptions].find((b) => b.id === trainStartChoice) ?? null
      : null;
  const startBotObj: LabTournamentBot | null = selectedStartBot ?? defaultStartBot;

  // Listen: de fem sterkeste, pluss nyeste 8M-bot og valgt bot hvis de ikke allerede er med
  const startOptionList: LabTournamentBot[] = [...topStartOptions];
  for (const extra of [newestEight, startBotObj]) {
    if (extra && !startOptionList.some((b) => b.id === extra.id)) startOptionList.push(extra);
  }

  const startIsSix = startBotObj !== null && getBotBrainFormat(startBotObj) === '6x6';
  const opponentBotObj: LabTournamentBot | null = startIsSix
    ? null
    : eightBotsNewest.find((b) => b.id === trainOpponentChoice) ?? startBotObj;

  const isRunning = status === 'running';
  // Alt som stilles inn er låst mens treningen går
  const isLocked = isRunning;
  const runMadeCount = newBotsThisRun.length;
  const runEndMs = runInfo ? (runInfo.endedAtMs ?? Date.now()) : 0;
  // Tidsmodus (plan 018): gjenstående tid og om antall nye botter er en stoppbetingelse
  const runCountStopActive = runInfo ? runInfo.endAtMs === null || runInfo.alsoStopOnCount : true;
  const runTimeLeftMs = runInfo && runInfo.endAtMs !== null ? runInfo.endAtMs - Date.now() : null;
  const runTimeFraction =
    runInfo && runInfo.endAtMs !== null
      ? Math.min(
          1,
          Math.max(0, (Date.now() - runInfo.startedAtMs) / Math.max(1, runInfo.endAtMs - runInfo.startedAtMs))
        )
      : 0;
  const runTimeFinished =
    runInfo !== null &&
    runInfo.endAtMs !== null &&
    runInfo.endedAtMs !== null &&
    runInfo.endedAtMs >= runInfo.endAtMs;

  // Ber om en 6M- eller 8M-bot som utgangspunkt («Fortsett rekke» for 8M). Ignoreres mens en trening går,
  // og hvis boten ikke finnes blant 6M- eller 8M-botter (5×5 tilbys ikke). Kjøres bare når forespørselen endrer seg
  useEffect(() => {
    if (!requestedStartBotId || status === 'running') return;
    const bot = [...eightBotsNewest, ...sixStartOptions].find((b) => b.id === requestedStartBotId);
    if (!bot) return;
    setTrainStartChoice(bot.id);
    setTrainOpponentChoice(bot.id);
  }, [requestedStartBotId, requestedStamp]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleStartTraining = async () => {
    if (isRunning || startingRef.current || !startBotObj) return;
    startingRef.current = true;
    try {
      let runStart: LabTournamentBot;
      let runOpponent: LabTournamentBot;
      let nextIndex: number;
      let creationText: string | null = null;

      if (startIsSix) {
        // Ny 8×8-rekke: utvid 6M-botten til en 8×8-startbot, lagre den og trene fra den
        const source = startBotObj;
        const index = getNextEightByEightIndex(botsRef.current);
        const { bot: newStart, filledCount } = buildEightByEightStartBot(
          source,
          botsRef.current,
          index
        );
        const next = [...botsRef.current, newStart];
        botsRef.current = next;
        try {
          await saveTournamentBotsToIDB(next);
        } catch {
          // ignore
        }
        onUpdateRef.current(next);
        setTrainStartChoice(newStart.id);
        setTrainOpponentChoice('');
        runStart = newStart;
        runOpponent = newStart;
        nextIndex = index + 1;
        creationText = `Ny 8×8-rekke: ${displayBotTag(newStart.mTag)} ble laget som utvidet kopi av ${displayBotTag(source.mTag)} (${filledCount} lite trente ruter fylt) og lagret i Treningsbotter.`;
      } else {
        // Fortsett rekken: trener videre fra valgt 8×8-bot mot valgt motstander
        runStart = startBotObj;
        runOpponent = opponentBotObj ?? startBotObj;
        nextIndex = nextIndexForDesign(botsRef.current, design);
      }

      const startedAtMs = Date.now();
      const lab =
        design === 'v2'
          ? new EightByEightTrainingLab(Date.now() & 0xffff, { ...paramDraft }, 'D', '8MV2-')
          : new EightByEightTrainingLab(Date.now() & 0xffff, { ...paramDraft });
      lab.setup(runStart, runOpponent, nextIndex);
      labRef.current = lab;
      runStartBotRef.current = runStart;
      nextTagRef.current = nextIndex;

      const startGames = lab.totalTrainingGames;
      const endAtMs = computeEndAtMs(durationCfg, startedAtMs);
      const alsoStopOnCount = durationCfg.alsoStopOnCount;
      runSessionRef.current = {
        target: targetNewBots,
        safetyStopGames,
        made: [],
        gamesAtLastNewBot: startGames,
        startGames,
        startedAtMs,
        endAtMs,
        alsoStopOnCount,
        timeUpText: describeTimeUp(durationCfg),
      };
      setRunInfo({
        target: targetNewBots,
        startedAtMs,
        endedAtMs: null,
        startGames,
        endAtMs,
        alsoStopOnCount,
      });
      setNewBotsThisRun([]);
      const startText =
        endAtMs !== null
          ? `Treningen er i gang. Den stopper ${formatClock(endAtMs)}${
              alsoStopOnCount ? ` eller når ${countNewBotsText(targetNewBots)} er laget` : ''
            }.`
          : `Treningen er i gang. Den lager ${countNewBotsText(targetNewBots)}.`;
      setRunMessage({ tone: 'info', text: creationText ? `${creationText} ${startText}` : startText });
      setStatus('running');
      setUiTick((t) => t + 1);
    } finally {
      startingRef.current = false;
    }
  };

  const handleStopTraining = () => {
    const sess = runSessionRef.current;
    const madeCount = sess ? sess.made.length : newBotsThisRun.length;
    runSessionRef.current = null;
    setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
    setStatus('stopped');
    setRunMessage({
      tone: 'info',
      text: `Treningen ble stoppet. ${madeCount} nye ${
        madeCount === 1 ? 'bot' : 'botter'
      } fra denne treningen er beholdt.`,
    });
    setUiTick((t) => t + 1);
  };

  // Treningsløkken: kjører partier i batcher og hviler mellom batchene, så siden forblir responsiv
  useEffect(() => {
    if (status !== 'running') return;

    let cancelled = false;
    let lastTime = performance.now();
    let gamesInWindow = 0;
    // Klokketid ved forrige tidssjekk (plan 018), brukt til å oppdage at maskinen har sovet
    let lastWallCheck = Date.now();
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const stepLoop = () => {
      if (cancelled) return;
      const lab = labRef.current;
      const sess = runSessionRef.current;
      const runStart = runStartBotRef.current;
      if (!lab || !sess || !runStart) return;
      const tStart = performance.now();

      for (let i = 0; i < gamesPerBatchFrame; i++) {
        // Brettet oppdateres bare for siste parti i batchen, og bare når «Se partiene» er valgt
        const captureSnapshot = trainViewMode === 'partiene' && i === gamesPerBatchFrame - 1;
        const res = lab.runSingleTrainingGame(captureSnapshot);
        gamesInWindow++;

        if (res.promoted) {
          const promoted = res.promoted;
          const defeated =
            botsRef.current.find((b) => b.mTag === promoted.defeatedRefId) ?? null;
          const newBot = eightRefToBot(
            promoted,
            runStart,
            defeated,
            runStart.trainingGames + lab.totalTrainingGames,
            lab.featureSet
          );
          const cur = botsRef.current;
          const next = cur.some((b) => b.id === newBot.id)
            ? cur.map((b) => (b.id === newBot.id ? newBot : b))
            : [...cur, newBot];
          botsRef.current = next;
          void saveTournamentBotsToIDB(next);
          onUpdateRef.current(next);
          nextTagRef.current =
            lab.featureSet !== undefined ? getNextEightByEightV2Index(next) : getNextEightByEightIndex(next);
          // Treningen fortsetter fra den nye botten: vis det i konfigurasjonen (som i 6×6-laben)
          setTrainStartChoice(newBot.id);
          setTrainOpponentChoice(newBot.id);

          sess.made.push(promoted.refId);
          sess.gamesAtLastNewBot = lab.totalTrainingGames;
          setNewBotsThisRun((prev) => [
            {
              refId: promoted.refId,
              defeatedRefId: promoted.defeatedRefId,
              winRate: promoted.winRate,
              wins: promoted.wins,
              losses: promoted.losses,
              draws: promoted.draws,
              decidedGames: promoted.decidedGames,
              optimizerSteps: promoted.promotedAtOptimizerSteps,
              totalTrainingGames: promoted.promotedAtTrainingGames,
              blockNumber: promoted.promotedAtBlockNumber,
              createdAtIso: promoted.timestamp,
              sourceTag: newBot.eightByEightSourceTag ?? null,
            },
            ...prev,
          ]);

          // I tidsmodus stopper antall nye botter bare hvis «også»-avkrysningen er på
          const countStopOn = sess.endAtMs === null || sess.alsoStopOnCount;
          if (countStopOn && sess.made.length >= sess.target) {
            // Ferdig: alle ønskede botter er laget
            cancelled = true;
            runSessionRef.current = null;
            const firstId = sess.made[0];
            const lastId = sess.made[sess.made.length - 1];
            const doneText = `Treningen er ferdig: ${
              sess.target === 1 ? '1 ny bot' : `${sess.target} nye botter`
            } (${firstId}${lastId !== firstId ? `–${lastId}` : ''}) · ${(
              lab.totalTrainingGames - sess.startGames
            ).toLocaleString('nb-NO')} partier · ${formatRunDuration(
              Date.now() - sess.startedAtMs
            )}`;
            setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
            setRunMessage({ tone: 'success', text: doneText });
            setStatus('stopped');
            setUiTick((t) => t + 1);
            return;
          }

          showTemporaryToast(
            `Ny bot ${displayBotTag(promoted.refId)} laget og lagret i Treningsbotter (slo ${
              displayBotTag(promoted.defeatedRefId ?? '')
            }, ${(promoted.winRate * 100).toFixed(1)} %). Den blir neste motstander.`
          );
        }

        // Sikkerhetsstopp: stopp hvis ingen ny bot er laget innen valgt antall partier
        if (lab.totalTrainingGames - sess.gamesAtLastNewBot >= sess.safetyStopGames) {
          cancelled = true;
          runSessionRef.current = null;
          const safeText = `Sikkerhetsstopp: ingen ny bot etter ${sess.safetyStopGames.toLocaleString(
            'nb-NO'
          )} partier. ${sess.made.length} av ${sess.target} nye botter ble laget.`;
          setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
          setRunMessage({ tone: 'warning', text: safeText });
          setStatus('stopped');
          setUiTick((t) => t + 1);
          return;
        }

        // Tidsstopp (plan 018): sjekkes etter hvert fullførte parti, før neste parti starter
        if (sess.endAtMs !== null) {
          const nowWall = Date.now();
          const timeUp = timeUpReason(sess.endAtMs, lastWallCheck, nowWall);
          lastWallCheck = nowWall;
          if (timeUp) {
            cancelled = true;
            runSessionRef.current = null;
            const timeDoneText = `Treningen er ferdig: ${sess.timeUpText} gikk ut · ${countNewBotsText(
              sess.made.length
            )} · ${(lab.totalTrainingGames - sess.startGames).toLocaleString(
              'nb-NO'
            )} partier${timeUp === 'slept' ? ' · Tiden gikk ut mens maskinen sov' : ''}`;
            setRunInfo((prev) => (prev ? { ...prev, endedAtMs: Date.now() } : prev));
            setRunMessage({ tone: timeUp === 'slept' ? 'warning' : 'success', text: timeDoneText });
            setStatus('stopped');
            setUiTick((t) => t + 1);
            return;
          }
        }

        if (performance.now() - tStart > 28) {
          break;
        }
      }

      const now = performance.now();
      const elapsedSec = (now - lastTime) / 1000;
      if (elapsedSec >= 0.4) {
        lab.gamesPerSecond = gamesInWindow / elapsedSec;
        gamesInWindow = 0;
        lastTime = now;
      }

      setUiTick((t) => t + 1);
      if (!cancelled) {
        timerId = setTimeout(stepLoop, 8);
      }
    };

    timerId = setTimeout(stepLoop, 8);
    return () => {
      cancelled = true;
      if (timerId !== undefined) clearTimeout(timerId);
    };
  }, [status, gamesPerBatchFrame, trainViewMode, showTemporaryToast]);

  // Visning av laben (tom før første Start)
  const lab = labRef.current;
  void uiTick;
  const activeRefId = lab ? lab.getActiveRef().refId : '—';
  const blk = lab ? lab.currentBlock : EMPTY_BLOCK;
  const thresholdPct = Math.round(
    (lab ? lab.params.promotionWinRateThreshold : paramDraft.promotionWinRateThreshold) * 100
  );
  const neededDecided = lab ? lab.params.decidedGamesPerBlock : paramDraft.decidedGamesPerBlock;
  const liveDecided = blk.wins + blk.losses;
  const liveWinRate = liveDecided > 0 ? blk.wins / liveDecided : 0;
  const blockProgressPct = Math.min(100, (liveDecided / Math.max(1, neededDecided)) * 100);
  const latestBlock = lab && lab.blockLog.length > 0 ? lab.blockLog[lab.blockLog.length - 1] : null;
  const nextTagPrefix = design === 'v2' ? '8MV2-' : '8M';
  // Under en trening: indeksen fra treneren. Ellers neste ledige for valgt design.
  const nextTagIndex =
    isRunning && nextTagRef.current !== null
      ? nextTagRef.current
      : nextIndexForDesign(labTournamentBots, design);
  const drawsRepeatPct = blk.draws > 0 ? (blk.draws3x / blk.draws) * 100 : 0;

  const snap = lab ? lab.latestLiveSnapshot : null;
  const displayedBoard: ArrayLike<number> = snap ? snap.board : START_8X8_BOARD;
  const lastMove = snap ? snap.lastMove : null;
  const plyCount = snap ? snap.moveNotation.length : 0;

  // Status for partiet som vises (sjakkregler fra FEN: matt, remis eller hvem som er i trekket)
  const boardStatusText = useMemo(() => {
    if (!snap) return 'Hvit i trekket';
    const chess = new Chess(snap.fen);
    if (chess.isCheckmate()) return chess.turn() === 'w' ? 'Svart vant' : 'Hvit vant';
    if (chess.isGameOver()) return 'Remis';
    return chess.turn() === 'w' ? 'Hvit i trekket' : 'Svart i trekket';
  }, [snap]);

  // Brettet vises bare med «Se partiene»
  const showLiveBoard = trainViewMode === 'partiene';
  const boardRanksDesc = Array.from({ length: BOARD_SIZE }, (_, i) => BOARD_SIZE - 1 - i);
  const boardFilesIdx = Array.from({ length: BOARD_SIZE }, (_, i) => i);

  // Oppsummering i konfigurasjonen
  const summaryGoalText = summarizeRunGoal(durationCfg, targetNewBots);
  const summaryRuleText = `ny bot ved ≥ ${Math.round(
    paramDraft.promotionWinRateThreshold * 100
  )} % av ${paramDraft.decidedGamesPerBlock} avgjorte partier · sikkerhetsstopp etter ${safetyStopGames.toLocaleString(
    'nb-NO'
  )} partier uten ny bot`;
  const noStartText = design === 'v2' ? 'Ingen 8MV2-bot finnes ennå.' : 'Fant ingen bot å trene fra.';
  const summaryText = !startBotObj
    ? noStartText
    : startIsSix
    ? `Ny 8×8-rekke utvidet fra ${displayBotTag(startBotObj.mTag)} · D0 · ${summaryGoalText} · ${summaryRuleText}`
    : `Trener videre fra ${displayBotTag(startBotObj.mTag)} mot ${opponentBotObj?.mTag ?? '—'} · D0 · ${summaryGoalText} · ${summaryRuleText}`;

  return (
    <div className="w-full max-w-[1600px] mx-auto px-3 sm:px-6 py-4 space-y-5 text-slate-100">
      {/* Status Toast */}
      {statusToast && (
        <div className="bg-sky-500/15 border border-sky-400/40 text-sky-200 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs font-medium shadow-lg">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
            <span>{statusToast}</span>
          </div>
          <button
            onClick={() => setStatusToast(null)}
            className="text-sky-300 hover:text-white text-[11px] ml-4"
          >
            Lukk
          </button>
        </div>
      )}

      {/* TOP WORKSPACE BAR */}
      <div className="bg-[#111726]/95 border border-white/15 rounded-2xl p-3 sm:p-4 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>8×8 Aktiv trening</span>
          </button>
        </div>

        {/* Status-indikatorer til høyre i toppbaren */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span
            className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1.5 ${
              status === 'running'
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                : 'bg-slate-900 border-white/10 text-slate-300'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status === 'running' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {status === 'running' ? 'TRENER NÅ' : 'KLAR / STOPPET'}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-sky-300">
            Motstander: <strong>{displayBotTag(activeRefId)}</strong>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-amber-300">
            Mål: <strong>&ge; {thresholdPct} % seier</strong>
          </span>
        </div>
      </div>

      <p className="text-xs text-slate-400 px-1">
        {design === 'v2'
          ? 'Trener 8MV2-hjerner (2122 inntak, med sjakkfakta) videre fra en 8MV2-bot. Botter og ratinger for andre design røres ikke.'
          : 'Trener 8×8-hjerner (842 inntak) som starter som en utvidet kopi av en 6M-bot (6×6). 6M-bottene og ratingene deres røres ikke.'}
      </p>

      {/* KONFIGURASJON: ALT SOM STILLES INN FØR TRENINGEN STARTES */}
      <div className="space-y-5">
        <div className="bg-slate-900/95 border border-emerald-500/30 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
          <div className="pb-3 border-b border-white/10">
            <h2 className="text-base sm:text-lg font-bold text-white">Konfigurer treningen</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Still inn alt her og trykk Start. Treningen stopper av seg selv når ønsket antall nye botter er laget.
            </p>
          </div>

          <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2 text-xs">
            <span className="font-bold text-white block">Design</span>
            <select
              value={design}
              disabled={isLocked}
              onChange={(e) => {
                setDesign(e.target.value as LabDesign);
                setTrainStartChoice('');
                setTrainOpponentChoice('');
              }}
              className="w-full md:w-auto bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-xs text-white disabled:opacity-50"
            >
              <option value="dagens">Dagens (8M)</option>
              <option value="v2">8MV2 sett D</option>
            </select>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {design === 'v2'
                ? '8MV2: 8×8 med sjakkfakta som ekstra inntak (angrep, brikkefrihet, geometri og dominansklasser). Fortsetter fra en 8MV2-bot.'
                : 'Dagens 8×8-trening med 842 inntak. Starter fra en 6M-bot eller fortsetter fra en 8M-bot.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {/* 1. Utgangspunkt */}
            <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">1</span>
                <span className="font-bold text-white">Utgangspunkt</span>
              </div>
              <p className="text-[11px] text-slate-400">
                {design === 'v2'
                  ? 'Fortsett rekke: en 8MV2-bot trenes videre.'
                  : 'Ny rekke: en 6M-bot utvides til 8×8. Fortsett rekke: en 8M-bot trenes videre.'}
              </p>
              <select
                value={startBotObj?.id ?? ''}
                disabled={isLocked || startOptionList.length === 0}
                onChange={(e) => setTrainStartChoice(e.target.value)}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-xs text-white disabled:opacity-50"
              >
                {startOptionList.length === 0 && (
                  <option value="">
                    {design === 'v2' ? 'Ingen 8MV2-bot finnes ennå' : 'Ingen 6M-bot å utvide til 8×8'}
                  </option>
                )}
                {startOptionList.map((b) => {
                  const is6 = getBotBrainFormat(b) === '6x6';
                  const rating = is6 ? getBotFormatRating(b, '6x6') : getBotFormatRating(b, '8x8');
                  return (
                    <option key={b.id} value={b.id}>
                      {`${displayBotTag(b.mTag)} · ${is6 ? '6×6' : '8×8'}: ${rating ?? 'ikke målt'}`}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* 2. Første motstander */}
            <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">2</span>
                <span className="font-bold text-white">Første motstander</span>
              </div>
              {startIsSix || !startBotObj ? (
                <div className="rounded-lg border border-white/10 bg-slate-900/80 p-2.5 text-[11px] text-slate-300 leading-relaxed">
                  Den nye 8×8-botten (kopien av utgangspunktet). Etter hver ny bot blir den nye versjonen neste motstander.
                </div>
              ) : (
                <>
                  <p className="text-[11px] text-slate-400">
                    Den frosne versjonen kandidaten må slå. Etter hver ny bot blir den nye versjonen neste motstander.
                  </p>
                  <select
                    value={opponentBotObj?.id ?? ''}
                    disabled={isLocked}
                    onChange={(e) => setTrainOpponentChoice(e.target.value)}
                    className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-xs text-white disabled:opacity-50"
                  >
                    {eightBotsNewest.map((b) => (
                      <option key={b.id} value={b.id}>
                        {`${displayBotTag(b.mTag)} · ${b.optimizerSteps.toLocaleString('nb-NO')} steg`}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>

            {/* 3. Dybde D */}
            <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">3</span>
                <span className="font-bold text-white">Dybde D</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold">D0</span>
                <button
                  type="button"
                  disabled
                  className="px-3 py-1.5 rounded-lg bg-slate-800 border border-white/5 text-slate-500 cursor-not-allowed"
                >
                  D1 · Kommer i egen plan
                </button>
              </div>
              <p className="text-[11px] text-slate-400">Kandidat og motstander trener alltid med samme D.</p>
            </div>

            {/* 4. Antall nye botter */}
            <div
              className={`bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2 ${
                countIgnoredByTime ? 'opacity-50' : ''
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">4</span>
                <span className="font-bold text-white">Antall nye botter</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[1, 3, 5, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={isLocked || countIgnoredByTime}
                    onClick={() => setTargetNewBots(n)}
                    className={`px-3.5 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      targetNewBots === n
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-800 text-slate-200 border border-white/10'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-400">
                {countIgnoredByTime
                  ? 'Ignoreres når treningen går på tid. Kryss av «Stopp også …» under for å bruke den også.'
                  : 'Treningen stopper når så mange nye botter er laget.'}
              </p>
            </div>

            {/* 5. Hvor lenge treningen skal gå (plan 018) */}
            <TrainingDurationCard
              step={5}
              value={durationCfg}
              onChange={setDurationCfg}
              disabled={isLocked}
              safetyStopGames={safetyStopGames}
              onSetSafetyStop={setSafetyStopGames}
            />

            {/* 6. Krav for ny bot */}
            <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">6</span>
                <span className="font-bold text-white">Krav for ny bot</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">Seiersandel</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={50}
                      max={95}
                      step={1}
                      disabled={isLocked}
                      value={Math.round(paramDraft.promotionWinRateThreshold * 100)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setParamDraft({ ...paramDraft, promotionWinRateThreshold: v / 100 });
                        }
                      }}
                      onBlur={() =>
                        setParamDraft({
                          ...paramDraft,
                          promotionWinRateThreshold: Math.max(
                            0.5,
                            Math.min(0.95, paramDraft.promotionWinRateThreshold)
                          ),
                        })
                      }
                      className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                    />
                    <span className="text-slate-300">%</span>
                  </div>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">Avgjorte partier per måleblokk</span>
                  <input
                    type="number"
                    min={5}
                    step={5}
                    disabled={isLocked}
                    value={paramDraft.decidedGamesPerBlock}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        setParamDraft({ ...paramDraft, decidedGamesPerBlock: v });
                      }
                    }}
                    onBlur={() =>
                      setParamDraft({
                        ...paramDraft,
                        decidedGamesPerBlock: Math.max(5, paramDraft.decidedGamesPerBlock),
                      })
                    }
                    className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                  />
                </label>
              </div>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => setParamDraft({ ...paramDraft, decidedGamesPerBlock: 25 })}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold cursor-pointer disabled:opacity-50"
              >
                Hurtig (25)
              </button>
              {Math.round(paramDraft.promotionWinRateThreshold * 100) === 60 ? (
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  60 % er standard. Startratingen for nye botter (snitt-økning per versjon) er
                  beregnet ut fra botter trent med 60 %.
                </p>
              ) : (
                <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-2 text-[11px] text-amber-200 leading-relaxed">
                  <strong>Advarsel:</strong> Kravet er endret fra 60 % til{' '}
                  {Math.round(paramDraft.promotionWinRateThreshold * 100)} %. Startratingen for nye
                  botter bygger på botter trent med 60 %, så estimatet blir mindre treffsikkert.
                  Vi har ingen tall for hvor mye. Behold 60 % hvis du ikke har en god grunn.
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      setParamDraft({ ...paramDraft, promotionWinRateThreshold: 0.6 })
                    }
                    className="ml-2 px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Tilbake til 60 %
                  </button>
                </div>
              )}
            </div>

            {/* 7. Sikkerhetsstopp */}
            <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">7</span>
                <span className="font-bold text-white">Sikkerhetsstopp</span>
              </div>
              <label className="space-y-1 block">
                <span className="text-[11px] text-slate-400 block">Partier uten ny bot før stopp</span>
                <input
                  type="number"
                  min={500}
                  step={500}
                  disabled={isLocked}
                  value={safetyStopGames}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setSafetyStopGames(v);
                  }}
                  onBlur={() => setSafetyStopGames(Math.max(500, safetyStopGames))}
                  className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                />
              </label>
              <p className="text-[11px] text-slate-400">Hindrer at treningen går i det uendelige.</p>
            </div>

            {/* 7. Hastighet */}
            <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">8</span>
                <span className="font-bold text-white">Hastighet</span>
              </div>
              <label className="space-y-1 block">
                <span className="text-[11px] text-slate-400 block">Partier per oppdatering (1-25)</span>
                <input
                  type="number"
                  min="1"
                  max="25"
                  disabled={isLocked}
                  value={gamesPerBatchFrame}
                  onChange={(e) =>
                    setGamesPerBatchFrame(Math.max(1, Math.min(25, Number(e.target.value))))
                  }
                  className="w-full bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                />
              </label>
              <p className="text-[11px] text-slate-400">Høyere tall gir raskere trening. 8×8-partier er tyngre enn 6×6-partier.</p>
            </div>

            {/* 8. Visning */}
            <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">9</span>
                <span className="font-bold text-white">Visning</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() => setTrainViewMode('resultat')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    trainViewMode === 'resultat'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-200 border border-white/10'
                  }`}
                >
                  Bare resultat (raskt)
                </button>
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() => setTrainViewMode('partiene')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    trainViewMode === 'partiene'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-200 border border-white/10'
                  }`}
                >
                  Se partiene
                </button>
              </div>
              <p className="text-[11px] text-slate-400">«Se partiene» viser brettet med partiene som spilles.</p>
            </div>
          </div>

          {/* 9. Oppsummering og Start / Stopp */}
          <div className="bg-slate-950/90 border border-white/10 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <p className="text-xs font-mono text-slate-200 leading-relaxed">
              <span className="text-emerald-300 font-bold">Oppsummering: </span>
              {summaryText}
            </p>
            {isRunning ? (
              <button
                type="button"
                onClick={handleStopTraining}
                className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-base shadow-lg shadow-rose-500/30 cursor-pointer shrink-0"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Stopp</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartTraining}
                disabled={!startBotObj}
                className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-base shrink-0 bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 shadow-lg shadow-amber-400/25 cursor-pointer disabled:cursor-not-allowed"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start</span>
              </button>
            )}
          </div>

          {!startBotObj && <p className="text-[11px] text-amber-300">{noStartText}</p>}

          <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 leading-relaxed">
            8×8-trening er tregere enn 6×6-trening, og et parti tar typisk noen sekunder. Treningstilstanden (Adam og erfaringsbuffer)
            lagres ikke mellom økter ennå: neste Start fortsetter fra den siste lagrede botten.
          </div>
        </div>

        {/* Melding etter start, stopp, ferdig eller sikkerhetsstopp */}
        {runMessage && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-medium flex items-start gap-2 border ${
              runMessage.tone === 'success'
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                : runMessage.tone === 'warning'
                ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                : 'bg-sky-500/15 border-sky-400/40 text-sky-200'
            }`}
          >
            {runMessage.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : runMessage.tone === 'warning' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" />
            ) : (
              <Info className="w-4 h-4 shrink-0 text-sky-300" />
            )}
            <span>{runMessage.text}</span>
          </div>
        )}

        <div className={`grid grid-cols-1 gap-5 ${showLiveBoard ? 'lg:grid-cols-12' : ''}`}>
          {/* Venstre kolonne: brettet, bare synlig med «Se partiene» */}
          {showLiveBoard && (
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#111726]/95 border border-white/10 rounded-2xl p-4 shadow-xl space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-sky-400" />
                    <h2 className="text-sm font-bold text-white">
                      {`Kandidat mot Frossen ${displayBotTag(activeRefId)} (8×8)`}
                    </h2>
                  </div>
                </div>

                {/* 8×8 Chessboard Grid */}
                <div className="relative aspect-square w-full max-w-[320px] mx-auto border-2 border-slate-700 rounded-xl overflow-hidden shadow-inner">
                  <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
                    {boardRanksDesc.map((rank) =>
                      boardFilesIdx.map((file) => {
                        const sqIdx = rank * BOARD_SIZE + file;
                        const isLight = (rank + file) % 2 === 1;
                        const piece = displayedBoard[sqIdx];
                        const isLastMoveSq =
                          lastMove && (lastMove.from === sqIdx || lastMove.to === sqIdx);

                        return (
                          <div
                            key={sqIdx}
                            className={`relative flex items-center justify-center select-none transition-colors ${
                              isLastMoveSq
                                ? 'bg-amber-400/35'
                                : isLight
                                ? 'bg-[#cbd5e1] text-slate-900'
                                : 'bg-[#475569] text-slate-100'
                            }`}
                          >
                            {file === 0 && (
                              <span
                                className={`absolute top-0.5 left-1 text-[9px] font-mono font-bold ${
                                  isLight ? 'text-slate-700' : 'text-slate-300'
                                }`}
                              >
                                {rank + 1}
                              </span>
                            )}
                            {rank === 0 && (
                              <span
                                className={`absolute bottom-0.5 right-1 text-[9px] font-mono font-bold ${
                                  isLight ? 'text-slate-700' : 'text-slate-300'
                                }`}
                              >
                                {FILES_ALL[file]}
                              </span>
                            )}

                            {piece !== 0 && (
                              <span
                                className={`text-2xl sm:text-3xl leading-none drop-shadow ${
                                  piece > 0
                                    ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                                    : 'text-slate-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)]'
                                }`}
                              >
                                {PIECE_UNICODE[piece]}
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="bg-slate-900/90 rounded-xl p-2.5 border border-white/5 text-xs font-mono flex items-center justify-between">
                  <span className="text-slate-400">
                    Halvtrekk: <strong className="text-white">{`${plyCount}/${MAX_PLIES_8X8}`}</strong>
                  </span>
                  <span className="text-sky-300 font-bold">{boardStatusText}</span>
                </div>
              </div>
            </div>
          )}

          {/* Høyre kolonne: fremdrift, måling og tabellen over nye botter */}
          <div className={`space-y-4 ${showLiveBoard ? 'lg:col-span-7' : ''}`}>
            {runInfo && (
              <div
                className={`rounded-2xl p-4 sm:p-5 shadow-xl space-y-3 border ${
                  isRunning
                    ? 'bg-[#111726]/95 border-emerald-500/40'
                    : 'bg-[#111726]/95 border-white/15'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-white">
                    {runCountStopActive
                      ? `Ny bot ${Math.min(runMadeCount + 1, runInfo.target)} av ${runInfo.target}`
                      : `${countNewBotsText(runMadeCount)} laget`}
                  </h3>
                  <span className="text-xs font-mono text-slate-300">
                    {runMadeCount} laget ·{' '}
                    {isRunning
                      ? 'kjører nå'
                      : runTimeFinished || (runCountStopActive && runMadeCount >= runInfo.target)
                      ? 'ferdig'
                      : 'stoppet'}
                  </span>
                </div>
                {runCountStopActive && (
                  <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-white/5">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-300"
                      style={{ width: `${Math.min(100, (runMadeCount / runInfo.target) * 100)}%` }}
                    />
                  </div>
                )}
                {isRunning && runInfo.endAtMs !== null && runTimeLeftMs !== null && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-mono text-sky-200">
                      Gjenstår: {formatRemaining(runTimeLeftMs)} · stopper {formatClock(runInfo.endAtMs)}
                    </p>
                    <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-white/5">
                      <div
                        className="h-full bg-sky-400 transition-all duration-300"
                        style={{ width: `${runTimeFraction * 100}%` }}
                      />
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Partier i denne treningen</span>
                    <span className="font-bold text-white mt-0.5 block">
                      {(lab ? lab.totalTrainingGames - runInfo.startGames : 0).toLocaleString('nb-NO')}
                    </span>
                  </div>
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Totalt spilte partier</span>
                    <span className="font-bold text-white mt-0.5 block">
                      {(lab ? lab.totalTrainingGames : 0).toLocaleString('nb-NO')}
                    </span>
                  </div>
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Tid brukt</span>
                    <span className="font-bold text-white mt-0.5 block">
                      {formatRunDuration(runEndMs - runInfo.startedAtMs)}
                    </span>
                  </div>
                </div>
                {isRunning && (
                  <p className="text-[11px] text-amber-300">
                    Ikke bytt fane eller last siden på nytt mens treningen går.
                  </p>
                )}
              </div>
            )}

            {/* Pågående måleblokk og seiersprosent mot kravet */}
            <div className="bg-[#111726]/95 border border-sky-500/30 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
              <h3 className="text-sm font-bold text-white">Måling nå</h3>
              <div className="bg-slate-950/90 border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono text-slate-300">
                    Pågående måleblokk <strong>#{(lab ? lab.blockCounter : 0) + 1}</strong> mot{' '}
                    <strong className="text-sky-300">{displayBotTag(blk.refId ?? '') || '—'}</strong>:
                  </div>
                  <div className="text-xs font-mono font-bold text-sky-300">
                    {liveDecided} / {neededDecided} avgjorte partier ({Math.round(blockProgressPct)} %)
                  </div>
                </div>

                <div className="w-full h-2.5 bg-slate-900 rounded-full overflow-hidden border border-white/5">
                  <div
                    className="h-full bg-sky-400 transition-all duration-200"
                    style={{ width: `${blockProgressPct}%` }}
                  />
                </div>

                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-300">
                      Nåværende seiersprosent (<code className="text-emerald-300">seire / avgjorte</code>):
                    </span>
                    <span
                      className={`text-sm font-bold ${
                        liveDecided > 0 && liveWinRate >= thresholdPct / 100
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {`${(liveWinRate * 100).toFixed(1)} % (Krav: >= ${thresholdPct} %)`}
                    </span>
                  </div>

                  <div className="relative w-full h-4 bg-slate-900 rounded-full overflow-hidden border border-white/10">
                    <div
                      className={`h-full transition-all duration-200 ${
                        liveDecided > 0 && liveWinRate >= thresholdPct / 100
                          ? 'bg-emerald-400'
                          : 'bg-amber-400'
                      }`}
                      style={{ width: `${Math.min(100, liveWinRate * 100)}%` }}
                    />
                    {/* Vertikal terskelmarkør */}
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_#fff]"
                      style={{ left: `${Math.min(100, thresholdPct)}%` }}
                      title="Opprykksterskel"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 text-xs font-mono">
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Seire / Tap / Remis</span>
                    <span className="font-bold text-white mt-0.5 block">
                      <span className="text-emerald-400">{blk.wins}S</span> /{' '}
                      <span className="text-rose-400">{blk.losses}T</span> /{' '}
                      <span className="text-amber-300">{blk.draws}R</span>
                    </span>
                  </div>
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">{`Neste versjon ved ≥ ${thresholdPct} %`}</span>
                    <span className="font-bold text-emerald-300 mt-0.5 block">
                      {`Fryses som ${nextTagPrefix}${nextTagIndex}`}
                    </span>
                  </div>
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Totalt spilte partier</span>
                    <span className="font-bold text-white mt-0.5 block">
                      {`${(lab ? lab.totalTrainingGames : 0).toLocaleString('nb-NO')} (${(lab
                        ? lab.gamesPerSecond
                        : 0
                      ).toFixed(1)}/s)`}
                    </span>
                  </div>
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Siste fullførte blokk</span>
                    <span className="font-bold text-sky-300 mt-0.5 block truncate">
                      {latestBlock
                        ? `#${latestBlock.blockNumber}: ${(latestBlock.winRate * 100).toFixed(1)} % mot ${latestBlock.referenceId}`
                        : 'Ingen fullført ennå'}
                    </span>
                  </div>
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Snittlengde partier</span>
                    <span className="font-bold text-white mt-0.5 block">
                      {`${(lab ? lab.recentAvgGamePlies : 0).toFixed(1)} halvtrekk`}
                    </span>
                  </div>
                  <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-400 block">Remis ved gjentakelse</span>
                    <span className="font-bold text-white mt-0.5 block">
                      {`${drawsRepeatPct.toFixed(1)} %`}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tabell: nye botter fra denne treningen, fortløpende (nyeste øverst) */}
            <div className="bg-[#111726]/95 border border-amber-400/40 rounded-2xl p-4 sm:p-5 shadow-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-bold text-white">Nye botter fra denne treningen</h3>
                <span className="text-[11px] text-slate-400">Nyeste øverst · lagres automatisk i Treningsbotter</span>
              </div>

              {newBotsThisRun.length === 0 ? (
                <div className="bg-slate-950/80 border border-dashed border-white/15 rounded-xl p-6 text-center text-xs text-slate-400">
                  Ingen nye botter ennå. De dukker opp her når de blir laget.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                    <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-white/10">
                      <tr>
                        <th className="p-2.5">Ny bot</th>
                        <th className="p-2.5">Slo</th>
                        <th className="p-2.5">Seiersandel</th>
                        <th className="p-2.5">Avgjorte partier</th>
                        <th className="p-2.5">Treningssteg</th>
                        <th className="p-2.5">Totalt partier</th>
                        <th className="p-2.5">Tidspunkt</th>
                        <th className="p-2.5">Rating</th>
                        <th className="p-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {newBotsThisRun.map((row) => (
                        <tr key={row.refId} className="hover:bg-white/5">
                          <td className="p-2.5">
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-bold">
                              {displayBotTag(row.refId ?? '')}
                            </span>
                          </td>
                          <td className="p-2.5 text-sky-300 font-bold">Mot {displayBotTag(row.defeatedRefId ?? '—')}</td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold">
                              {(row.winRate * 100).toFixed(1)} %
                            </span>{' '}
                            <span className="text-slate-400">
                              ({row.wins}S / {row.losses}T / {row.draws}R)
                            </span>
                          </td>
                          <td className="p-2.5 text-slate-200">{row.decidedGames}</td>
                          <td className="p-2.5 text-white font-bold">
                            {row.optimizerSteps.toLocaleString('nb-NO')}
                          </td>
                          <td className="p-2.5 text-slate-200">
                            {row.totalTrainingGames.toLocaleString('nb-NO')}
                          </td>
                          <td className="p-2.5 text-slate-300">{formatIsoTimestamp(row.createdAtIso)}</td>
                          <td className="p-2.5 text-slate-400 italic">
                            {row.sourceTag ? `Utvidet fra ${displayBotTag(row.sourceTag ?? '')} (ikke målt)` : 'Ikke målt'}
                          </td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[10px]">
                              Lagret i Treningsbotter
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {onGoToLabBots && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onGoToLabBots}
              className="flex items-center gap-1.5 text-xs text-sky-300 hover:text-white underline underline-offset-4 cursor-pointer"
            >
              <span>Gå til Treningsbotter</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
