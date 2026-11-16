import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChessMoveRecord, GameStatus, PieceColor, PieceType } from '../types/chess';
import {
  BotProfile,
  CHESS_FORMAT_CATEGORIES,
  DEFAULT_BOT,
  EloCalculationResult,
  FIDE_K_FACTORS,
  PlayerFormatRatings,
  calculateEloChange,
  getSkillRankForElo,
} from '../types/bot';
import {
  Trophy,
  RefreshCw,
  AlertCircle,
  BarChart3,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  ArrowLeft,
  Sparkles,
  Calculator,
  Gauge,
  X,
} from 'lucide-react';

interface GameStatusModalProps {
  status: GameStatus;
  moveHistory?: ChessMoveRecord[];
  materialDifference?: number;
  botName?: string;
  activeBot?: BotProfile;
  eloResult?: EloCalculationResult | null;
  playerRatings?: PlayerFormatRatings;
  onReset: () => void;
  onClose?: () => void;
}

const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAMES_NO: Record<PieceType, string> = {
  p: 'bonde',
  n: 'springer',
  b: 'løper',
  r: 'tårn',
  q: 'dronning',
  k: 'konge',
};

const PIECE_SYMBOLS: Record<PieceType, string> = {
  p: '♟',
  n: '♞',
  b: '♝',
  r: '♜',
  q: '♛',
  k: '♚',
};

export type MistakeSeverity = 'blunder' | 'mistake' | 'inaccuracy';

export interface AnalyzedMistake {
  id: string;
  moveNumber: number;
  color: PieceColor;
  playerLabel: string;
  moveSan: string;
  punishingReplySan: string;
  lostPiece?: PieceType;
  materialLoss: number; // Positive integer representing how many points this side lost
  materialBefore: number; // White - Black before move
  materialAfter: number; // White - Black after punishing reply
  severity: MistakeSeverity;
  symbol: '??' | '?' | '?!';
  severityLabel: string;
  explanation: string;
}

interface PlyEntry {
  plyIndex: number;
  moveNumber: number;
  color: PieceColor;
  san: string;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  materialBefore: number;
  materialAfter: number;
}

function formatSignedMaterial(diff: number): string {
  if (diff > 0) return `+${diff}`;
  if (diff < 0) return `${diff}`;
  return '0';
}

function formatSignedElo(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `${delta}`;
  return '±0';
}

const DIFFICULTY_PRESETS = [
  { label: 'Lett (450)', elo: 450 },
  { label: 'Middels (750)', elo: 750 },
  { label: 'Middels+ (950)', elo: 950 },
  { label: 'Utfordrende (1150)', elo: 1150 },
  { label: 'Vanskelig (1350)', elo: 1350 },
];

export const GameStatusModal: React.FC<GameStatusModalProps> = ({
  status,
  moveHistory = [],
  materialDifference = 0,
  botName = 'Bot',
  activeBot = DEFAULT_BOT,
  eloResult = null,
  playerRatings,
  onReset,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'summary' | 'analysis'>('summary');
  const [showCalculatorDetails, setShowCalculatorDetails] = useState<boolean>(false);
  const [simulatedPlayerElo, setSimulatedPlayerElo] = useState<number | null>(null);
  const [simulatedBotElo, setSimulatedBotElo] = useState<number | null>(null);
  const [simulatedOutcome, setSimulatedOutcome] = useState<'w' | 'b' | 'draw' | null>(null);
  const [simulatedKFactor, setSimulatedKFactor] = useState<number | null>(null);

  // Fallback calculation if eloResult wasn't passed explicitly
  const effectiveEloResult = useMemo<EloCalculationResult>(() => {
    const baseResult =
      eloResult ||
      calculateEloChange(
        800,
        activeBot,
        status.winner === 'w' ? 'w' : status.winner === 'b' ? 'b' : 'draw'
      );

    if (
      simulatedPlayerElo === null &&
      simulatedBotElo === null &&
      simulatedOutcome === null &&
      simulatedKFactor === null
    ) {
      return baseResult;
    }

    return calculateEloChange(
      simulatedPlayerElo ?? baseResult.previousElo,
      activeBot,
      simulatedOutcome ?? baseResult.outcome,
      simulatedBotElo ?? baseResult.botElo,
      {
        kFactor: simulatedKFactor ?? baseResult.kFactor,
        formatCategory: baseResult.formatCategory,
        formatCategoryLabel: baseResult.formatCategoryLabel,
        formatKey: baseResult.formatKey,
        timeControlLabel: baseResult.timeControlLabel,
      }
    );
  }, [
    eloResult,
    activeBot,
    status.winner,
    simulatedPlayerElo,
    simulatedBotElo,
    simulatedOutcome,
    simulatedKFactor,
  ]);

  const isSimulating =
    simulatedPlayerElo !== null ||
    simulatedBotElo !== null ||
    simulatedOutcome !== null ||
    simulatedKFactor !== null;

  // Smooth animated counter for player's ELO rating (previousElo -> newElo)
  const [animatedElo, setAnimatedElo] = useState<number>(effectiveEloResult.previousElo);

  useEffect(() => {
    const startVal = effectiveEloResult.previousElo;
    const endVal = effectiveEloResult.newElo;
    setAnimatedElo(startVal);

    if (startVal === endVal) return;

    let rafId = 0;
    const durationMs = 950;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Ease out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      const current = Math.round(startVal + (endVal - startVal) * eased);
      setAnimatedElo(current);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    const delayTimer = window.setTimeout(() => {
      rafId = requestAnimationFrame(step);
    }, 180);

    return () => {
      clearTimeout(delayTimer);
      cancelAnimationFrame(rafId);
    };
  }, [effectiveEloResult.previousElo, effectiveEloResult.newElo, activeTab]);

  // Build ply-by-ply material timeline & detect the biggest material mistakes
  const analysisData = useMemo(() => {
    const plies: PlyEntry[] = [];
    let runningDiff = 0;

    for (const rec of moveHistory) {
      if (rec.white) {
        const before = runningDiff;
        if (typeof rec.white.materialDiffAfter === 'number') {
          runningDiff = rec.white.materialDiffAfter;
        } else {
          if (rec.white.captured) runningDiff += PIECE_VALUES[rec.white.captured] || 0;
          if (rec.white.promotion) {
            runningDiff += (PIECE_VALUES[rec.white.promotion] || 0) - PIECE_VALUES.p;
          }
        }
        plies.push({
          plyIndex: plies.length,
          moveNumber: rec.moveNumber,
          color: 'w',
          san: rec.white.san,
          piece: rec.white.piece,
          captured: rec.white.captured,
          promotion: rec.white.promotion,
          materialBefore: before,
          materialAfter: runningDiff,
        });
      }

      if (rec.black) {
        const before = runningDiff;
        if (typeof rec.black.materialDiffAfter === 'number') {
          runningDiff = rec.black.materialDiffAfter;
        } else {
          if (rec.black.captured) runningDiff -= PIECE_VALUES[rec.black.captured] || 0;
          if (rec.black.promotion) {
            runningDiff -= (PIECE_VALUES[rec.black.promotion] || 0) - PIECE_VALUES.p;
          }
        }
        plies.push({
          plyIndex: plies.length,
          moveNumber: rec.moveNumber,
          color: 'b',
          san: rec.black.san,
          piece: rec.black.piece,
          captured: rec.black.captured,
          promotion: rec.black.promotion,
          materialBefore: before,
          materialAfter: runningDiff,
        });
      }
    }

    const mistakes: AnalyzedMistake[] = [];

    for (let i = 0; i < plies.length - 1; i++) {
      const ply = plies[i];
      const reply = plies[i + 1];

      // Only evaluate when the opponent's reply actually changed material (capture or promotion)
      if (!reply.captured && !reply.promotion) continue;

      const matBefore = ply.materialBefore;
      const matAfterReply = reply.materialAfter;

      // Net material change from the perspective of `ply.color` across (ply + opponent reply)
      const netDeltaForMover =
        ply.color === 'w' ? matAfterReply - matBefore : -(matAfterReply - matBefore);

      if (netDeltaForMover < 0) {
        const loss = Math.abs(netDeltaForMover);
        let severity: MistakeSeverity = 'inaccuracy';
        let symbol: '??' | '?' | '?!' = '?!';
        let severityLabel = 'Unøyaktighet';

        if (loss >= 5) {
          severity = 'blunder';
          symbol = '??';
          severityLabel = 'Bukk';
        } else if (loss >= 3) {
          severity = 'mistake';
          symbol = '?';
          severityLabel = 'Feiltrekk';
        }

        const playerLabel = ply.color === 'w' ? 'Hvit (Deg)' : `Svart (${botName})`;
        const moveNotation =
          ply.color === 'w' ? `${ply.moveNumber}. ${ply.san}` : `${ply.moveNumber}... ${ply.san}`;
        const replyNotation =
          reply.color === 'w'
            ? `${reply.moveNumber}. ${reply.san}`
            : `${reply.moveNumber}... ${reply.san}`;

        let explanation = '';
        if (ply.captured && reply.captured) {
          const gainedName = PIECE_NAMES_NO[ply.captured];
          const lostName = PIECE_NAMES_NO[reply.captured];
          explanation = `Ugunstig bytte: slo ${gainedName}, men mistet ${lostName} etter ${replyNotation} (−${loss}p).`;
        } else if (reply.captured) {
          const lostName = PIECE_NAMES_NO[reply.captured];
          explanation = `Lot ${lostName} stå ubeskyttet – straffet av ${replyNotation} (−${loss}p).`;
        } else if (reply.promotion) {
          const promName = PIECE_NAMES_NO[reply.promotion];
          explanation = `Tillot bondeforvandling til ${promName} i ${replyNotation} (−${loss}p).`;
        }

        mistakes.push({
          id: `m_${ply.plyIndex}`,
          moveNumber: ply.moveNumber,
          color: ply.color,
          playerLabel,
          moveSan: `${moveNotation}${symbol}`,
          punishingReplySan: replyNotation,
          lostPiece: reply.captured,
          materialLoss: loss,
          materialBefore: matBefore,
          materialAfter: matAfterReply,
          severity,
          symbol,
          severityLabel,
          explanation,
        });
      }
    }

    // Sort biggest material blunders first, breaking ties by earlier move
    const sortedMistakes = [...mistakes].sort((a, b) => {
      if (b.materialLoss !== a.materialLoss) return b.materialLoss - a.materialLoss;
      return a.moveNumber - b.moveNumber;
    });

    const whiteMistakes = mistakes.filter((m) => m.color === 'w');
    const blackMistakes = mistakes.filter((m) => m.color === 'b');

    const countBySeverity = (list: AnalyzedMistake[]) => ({
      blunders: list.filter((m) => m.severity === 'blunder').length,
      mistakes: list.filter((m) => m.severity === 'mistake').length,
      inaccuracies: list.filter((m) => m.severity === 'inaccuracy').length,
      totalLoss: list.reduce((sum, m) => sum + m.materialLoss, 0),
    });

    // Build per-round material checkpoints for the mini timeline chart
    const roundTimeline = moveHistory.map((rec) => {
      const matAfterRound =
        rec.black?.materialDiffAfter ?? rec.white?.materialDiffAfter ?? 0;
      return {
        moveNumber: rec.moveNumber,
        whiteSan: rec.white?.san || '',
        blackSan: rec.black?.san || '',
        materialDiff: matAfterRound,
      };
    });

    return {
      plies,
      allMistakes: mistakes,
      topMistakes: sortedMistakes.slice(0, 6),
      biggestMistake: sortedMistakes[0] || null,
      whiteCounts: countBySeverity(whiteMistakes),
      blackCounts: countBySeverity(blackMistakes),
      roundTimeline,
    };
  }, [moveHistory, botName]);

  if (!status.isOver) return null;

  const isWin = status.winner === 'w';
  const isLoss = status.winner === 'b';
  const isDraw = status.winner === 'draw';

  const prevRankInfo = getSkillRankForElo(effectiveEloResult.previousElo);

  const renderAnimatedEloCard = () => {
    const isPositive = effectiveEloResult.delta > 0;
    const isNegative = effectiveEloResult.delta < 0;

    return (
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="w-full p-3.5 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900/95 to-slate-950 border border-slate-800 shadow-xl text-left mb-4 relative overflow-hidden"
      >
        {/* Subtle animated background glow */}
        <motion.div
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{ opacity: [0.15, 0.35, 0.2], scale: [0.85, 1.08, 1] }}
          transition={{ duration: 2.2, repeat: Infinity, repeatType: 'reverse' }}
          className={`absolute -right-8 -top-8 w-36 h-36 rounded-full blur-2xl pointer-events-none ${
            isPositive
              ? 'bg-emerald-500/30'
              : isNegative
              ? 'bg-rose-500/30'
              : 'bg-amber-400/25'
          }`}
        />

        {/* Top Header Row */}
        <div className="flex items-center justify-between gap-2 mb-2.5 relative z-10">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Gauge className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-white flex flex-wrap items-center gap-1.5">
                <span>Estimerte ferdighetspoeng (FIDE ELO)</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono">
                  {effectiveEloResult.formatCategoryLabel} · {effectiveEloResult.timeControlLabel}
                </span>
                {isSimulating && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-400/20 text-amber-300 border border-amber-400/40 font-mono">
                    Simulering
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Motstander: <strong className="text-slate-200">{effectiveEloResult.botName}</strong> ·{' '}
                {effectiveEloResult.botDifficultyLabel} ({effectiveEloResult.botElo} ELO) · K={effectiveEloResult.kFactor}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowCalculatorDetails((prev) => !prev)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
              showCalculatorDetails
                ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
            }`}
            title="Åpne interaktiv FIDE ELO-kalkulator for å se poengutslag på tvers av vanskelighetsgrader, K-faktorer og kampresultater"
          >
            <Calculator className="w-3.5 h-3.5 text-amber-400" />
            <span>{showCalculatorDetails ? 'Skjul kalkulator' : 'ELO-kalkulator'}</span>
          </button>
        </div>

        {/* Main Animated ELO Number + Delta Badge */}
        <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-950/90 border border-slate-800/90 relative z-10">
          <div className="flex items-baseline gap-2.5">
            <div className="flex flex-col">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Din ELO i {effectiveEloResult.formatCategoryLabel}
              </span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-xs font-mono text-slate-500 line-through tabular-nums">
                  {effectiveEloResult.previousElo}
                </span>
                <motion.span
                  key={effectiveEloResult.newElo}
                  initial={{ scale: 0.85, opacity: 0.5 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                  className="text-2xl font-black font-mono text-white tracking-tight tabular-nums"
                >
                  {animatedElo}
                </motion.span>
                <span className="text-[11px] font-bold text-amber-300">
                  {effectiveEloResult.rankTitle}
                </span>
              </div>
            </div>
          </div>

          {/* Animated ELO Delta Pill */}
          <AnimatePresence mode="popLayout">
            <motion.div
              key={`${effectiveEloResult.delta}_${effectiveEloResult.botElo}_${effectiveEloResult.outcome}_${effectiveEloResult.kFactor}`}
              initial={{ scale: 0.5, opacity: 0, y: 8 }}
              animate={{ scale: [0.5, 1.12, 1], opacity: 1, y: 0 }}
              exit={{ scale: 0.8, opacity: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className={`px-3 py-1.5 rounded-xl border-2 flex items-center gap-1.5 font-mono font-black text-sm shadow-lg tabular-nums ${
                isPositive
                  ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-300 shadow-emerald-500/10'
                  : isNegative
                  ? 'bg-rose-500/20 border-rose-400/70 text-rose-300 shadow-rose-500/10'
                  : 'bg-amber-400/20 border-amber-400/60 text-amber-300'
              }`}
            >
              {isPositive ? (
                <TrendingUp className="w-4 h-4 text-emerald-400 animate-bounce" />
              ) : isNegative ? (
                <TrendingDown className="w-4 h-4 text-rose-400 animate-pulse" />
              ) : (
                <Sparkles className="w-4 h-4 text-amber-300" />
              )}
              <span>{formatSignedElo(effectiveEloResult.delta)} ELO</span>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* User ELO Overview across all 3 Formats (Lynsjakk / Hurtigsjakk / Klassisk) */}
        {playerRatings && (
          <div className="grid grid-cols-3 gap-1.5 mt-2 relative z-10">
            {CHESS_FORMAT_CATEGORIES.map((fmt) => {
              const rec = playerRatings.categories[fmt.id];
              const isPlayedFormat = effectiveEloResult.formatCategory === fmt.id;
              return (
                <div
                  key={fmt.id}
                  className={`px-2.5 py-1.5 rounded-xl border flex items-center justify-between text-[10px] ${
                    isPlayedFormat
                      ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                      : 'bg-slate-950/70 border-slate-800/80 text-slate-400'
                  }`}
                >
                  <span className="font-bold truncate">{fmt.shortLabel}</span>
                  <span className="font-mono font-black text-white tabular-nums">
                    {isPlayedFormat ? animatedElo : rec.elo} ELO
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Animated Skill Tier Progress Bar */}
        <div className="mt-2.5 relative z-10">
          <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono mb-1 tabular-nums">
            <span>
              Nivå: <strong className="text-slate-200">{effectiveEloResult.rankTitle}</strong> (
              {effectiveEloResult.rankMinElo}–{effectiveEloResult.rankMaxElo} ELO)
            </span>
            <span>
              Forventet score (W_e): <strong className="text-amber-300">{effectiveEloResult.expectedScorePercent}%</strong>
            </span>
          </div>

          <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800 relative">
            <motion.div
              initial={{ width: `${prevRankInfo.progressPercent}%` }}
              animate={{ width: `${effectiveEloResult.rankProgressPercent}%` }}
              transition={{ duration: 0.9, ease: 'easeOut', delay: 0.15 }}
              className={`h-full rounded-full ${
                isPositive
                  ? 'bg-gradient-to-r from-amber-400 via-emerald-400 to-teal-300'
                  : isNegative
                  ? 'bg-gradient-to-r from-amber-500 to-rose-400'
                  : 'bg-gradient-to-r from-sky-400 to-amber-300'
              }`}
            />
          </div>
        </div>

        {/* Expandable Interactive FIDE ELO Calculator ("Hva om?" & Breakdown) */}
        <AnimatePresence>
          {showCalculatorDetails && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22 }}
              className="mt-3 pt-3 border-t border-slate-800/90 space-y-2.5 overflow-hidden relative z-10"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-200">
                  FIDE ELO-kalkulator (K={effectiveEloResult.kFactor} · W_e = 1 / (1 + 10^(D/400)))
                </span>
                {isSimulating && (
                  <button
                    type="button"
                    onClick={() => {
                      setSimulatedPlayerElo(null);
                      setSimulatedBotElo(null);
                      setSimulatedOutcome(null);
                      setSimulatedKFactor(null);
                    }}
                    className="text-[10px] font-bold text-amber-300 hover:text-amber-200 underline cursor-pointer"
                  >
                    Tilbakestill til faktisk kamp
                  </button>
                )}
              </div>

              {/* Custom Player & Opponent ELO Inputs */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                    Din ELO før kamp:
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    value={effectiveEloResult.previousElo}
                    onChange={(e) => setSimulatedPlayerElo(Number(e.target.value) || 800)}
                    className="w-full px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                    Motstanders ELO:
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    value={effectiveEloResult.botElo}
                    onChange={(e) => setSimulatedBotElo(Number(e.target.value) || 800)}
                    className="w-full px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              {/* 3 Outcome Buttons showing exact ELO adjustment for Win / Draw / Loss */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSimulatedOutcome('w')}
                  className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                    effectiveEloResult.outcome === 'w'
                      ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                      : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase">Seier (1.0p)</div>
                  <div className="text-xs font-black font-mono text-emerald-400 mt-0.5 tabular-nums">
                    {formatSignedElo(effectiveEloResult.winDeltaPreview)} ELO
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSimulatedOutcome('draw')}
                  className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                    effectiveEloResult.outcome === 'draw'
                      ? 'bg-amber-400/20 border-amber-400/70 text-amber-200'
                      : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase">Remis (0.5p)</div>
                  <div className="text-xs font-black font-mono text-amber-300 mt-0.5 tabular-nums">
                    {formatSignedElo(effectiveEloResult.drawDeltaPreview)} ELO
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSimulatedOutcome('b')}
                  className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                    effectiveEloResult.outcome === 'b'
                      ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
                      : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase">Tap (0.0p)</div>
                  <div className="text-xs font-black font-mono text-rose-400 mt-0.5 tabular-nums">
                    {formatSignedElo(effectiveEloResult.lossDeltaPreview)} ELO
                  </div>
                </button>
              </div>

              {/* FIDE K-Factor & Opponent Difficulty Presets */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[10px] font-semibold text-slate-400 mr-1">K-faktor:</span>
                  {FIDE_K_FACTORS.map((kf) => (
                    <button
                      key={kf.k}
                      type="button"
                      onClick={() => setSimulatedKFactor(kf.k)}
                      className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                        effectiveEloResult.kFactor === kf.k
                          ? 'bg-amber-400 text-slate-950 border-amber-300'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                      title={kf.description}
                    >
                      K={kf.k}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {DIFFICULTY_PRESETS.map((preset) => {
                    const isSelected = effectiveEloResult.botElo === preset.elo;
                    return (
                      <button
                        key={preset.elo}
                        type="button"
                        onClick={() => setSimulatedBotElo(preset.elo)}
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-sky-400 text-slate-950 border-sky-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-700/80 rounded-2xl p-5 sm:p-6 shadow-2xl flex flex-col max-h-[90vh]">
        {/* Top Navigation Tabs + Optional Close Button */}
        <div className="flex items-center justify-between gap-2 pb-3.5 mb-4 border-b border-slate-800">
          <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'summary'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Partiresultat</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('analysis')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'analysis'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Analyseresultat</span>
              {analysisData.allMistakes.length > 0 && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                    activeTab === 'analysis'
                      ? 'bg-slate-950/25 text-slate-950'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  }`}
                >
                  {analysisData.allMistakes.length}
                </span>
              )}
            </button>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              title="Lukk vindu og se sluttstillingen på brettet"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* TAB 1: RESULT SUMMARY */}
        {activeTab === 'summary' && (
          <div className="flex flex-col items-center text-center overflow-y-auto pr-0.5">
            {/* Status Icon */}
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-2.5 border ${
                isWin
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                  : isLoss
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                  : 'bg-slate-700/30 border-slate-600/40 text-slate-300'
              }`}
            >
              {isWin && <Trophy className="w-7 h-7" />}
              {isLoss && <AlertCircle className="w-7 h-7" />}
              {isDraw && <span className="text-xl font-bold font-mono">½–½</span>}
            </div>

            {/* Title */}
            <h2 className="text-xl sm:text-2xl font-bold text-slate-100 mb-1">
              {isWin ? 'Seier til Hvit!' : isLoss ? 'Svart vinner!' : 'Remis!'}
            </h2>

            {/* Description / Cause */}
            <p className="text-xs sm:text-sm text-slate-400 mb-3.5 max-w-xs">{status.description}</p>

            {/* Animated Estimerte ferdighetspoeng (ELO) Calculator Card */}
            {renderAnimatedEloCard()}

            {/* Quick Material & Mistake Teaser Card */}
            <div className="w-full p-3.5 bg-slate-950/90 rounded-xl border border-slate-800 text-left mb-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
                  <span>Kort oppsummering av partiet</span>
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {moveHistory.length} trekkrunder • Materiell:{' '}
                  <strong
                    className={
                      materialDifference > 0
                        ? 'text-emerald-400'
                        : materialDifference < 0
                        ? 'text-rose-400'
                        : 'text-slate-300'
                    }
                  >
                    {formatSignedMaterial(materialDifference)}
                  </strong>
                </span>
              </div>

              {analysisData.biggestMistake ? (
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800/90 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        Største feiltrekk ({analysisData.biggestMistake.symbol})
                      </span>
                      <span className="text-xs font-mono font-bold text-white">
                        {analysisData.biggestMistake.moveSan}
                      </span>
                      <span className="text-[11px] text-slate-400 truncate">
                        ({analysisData.biggestMistake.playerLabel})
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-1">
                      {analysisData.biggestMistake.explanation}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('analysis')}
                    className="px-2.5 py-1.5 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 text-[11px] font-bold rounded-lg shrink-0 transition-colors cursor-pointer"
                  >
                    Se analyse
                  </button>
                </div>
              ) : (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>Ingen store materiellbukker registrert i dette partiet!</span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-2.5 w-full">
              <button
                type="button"
                onClick={() => setActiveTab('analysis')}
                className="flex-1 py-3 px-4 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <BarChart3 className="w-4 h-4 text-amber-400" />
                <span>Analyseresultat</span>
              </button>

              <button
                type="button"
                onClick={onReset}
                className="flex-1 py-3 px-4 bg-amber-500 hover:bg-amber-450 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Nytt parti</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: ANALYSERESULTAT (Result Review with Animated ELO + Material-Difference Mistake Summary) */}
        {activeTab === 'analysis' && (
          <div className="flex flex-col gap-3.5 overflow-y-auto pr-1">
            {/* Header */}
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>Analyseresultat – ELO, Materiell & Feiltrekk</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Resultatrevisjon med estimerte ferdighetspoeng og oppsummering av partiets største feiltrekk.
                </p>
              </div>
            </div>

            {/* Animated Estimerte ferdighetspoeng (ELO) Calculator Card in Result Review */}
            {renderAnimatedEloCard()}

            {/* Side-by-side Player Mistake Counters */}
            <div className="grid grid-cols-2 gap-2.5">
              {/* White (Player) */}
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-100">Hvit (Deg)</span>
                  <span className="text-[11px] font-mono text-slate-400">
                    Tap: −{analysisData.whiteCounts.totalLoss}p
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25">
                    <div className="text-xs font-black font-mono text-rose-400">
                      {analysisData.whiteCounts.blunders}
                    </div>
                    <div className="text-[10px] text-rose-300/90 font-semibold">Bukk ??</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25">
                    <div className="text-xs font-black font-mono text-amber-400">
                      {analysisData.whiteCounts.mistakes}
                    </div>
                    <div className="text-[10px] text-amber-300/90 font-semibold">Feil ?</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-sky-500/10 border border-sky-500/25">
                    <div className="text-xs font-black font-mono text-sky-400">
                      {analysisData.whiteCounts.inaccuracies}
                    </div>
                    <div className="text-[10px] text-sky-300/90 font-semibold">Unøy. ?!</div>
                  </div>
                </div>
              </div>

              {/* Black (Bot) */}
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-100 truncate">
                    Svart ({botName})
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    Tap: −{analysisData.blackCounts.totalLoss}p
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25">
                    <div className="text-xs font-black font-mono text-rose-400">
                      {analysisData.blackCounts.blunders}
                    </div>
                    <div className="text-[10px] text-rose-300/90 font-semibold">Bukk ??</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25">
                    <div className="text-xs font-black font-mono text-amber-400">
                      {analysisData.blackCounts.mistakes}
                    </div>
                    <div className="text-[10px] text-amber-300/90 font-semibold">Feil ?</div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-sky-500/10 border border-sky-500/25">
                    <div className="text-xs font-black font-mono text-sky-400">
                      {analysisData.blackCounts.inaccuracies}
                    </div>
                    <div className="text-[10px] text-sky-300/90 font-semibold">Unøy. ?!</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Material Balance Timeline Chart */}
            {analysisData.roundTimeline.length > 0 && (
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Materialforskjell gjennom partiet
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Grønn = Hvit leder • Rød = Svart leder
                  </span>
                </div>
                <div className="h-14 flex items-center gap-[2px] px-1 bg-slate-900/90 rounded-lg border border-slate-800/80 overflow-x-auto">
                  {analysisData.roundTimeline.map((pt) => {
                    const absDiff = Math.abs(pt.materialDiff);
                    const heightClass =
                      absDiff === 0
                        ? 'h-1'
                        : absDiff <= 1
                        ? 'h-2.5'
                        : absDiff <= 3
                        ? 'h-5'
                        : absDiff <= 5
                        ? 'h-7'
                        : absDiff <= 8
                        ? 'h-9'
                        : 'h-11';
                    const isPositive = pt.materialDiff > 0;
                    const isNegative = pt.materialDiff < 0;
                    return (
                      <div
                        key={pt.moveNumber}
                        className="flex-1 min-w-[6px] h-full flex flex-col justify-center items-center group relative"
                        title={`Trekk ${pt.moveNumber}: ${pt.whiteSan} ${pt.blackSan} (Materiell: ${formatSignedMaterial(pt.materialDiff)})`}
                      >
                        <div
                          className={`w-full rounded-xs transition-all ${heightClass} ${
                            isPositive
                              ? 'bg-emerald-400/85'
                              : isNegative
                              ? 'bg-rose-400/85'
                              : 'bg-slate-600/60'
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Ranked List of Biggest Mistakes */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
                  <span>Partiets største feiltrekk</span>
                </span>
                <span className="text-[11px] text-slate-400">
                  Sortert etter materielltap
                </span>
              </div>

              {analysisData.topMistakes.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                  <div className="text-xs font-bold text-slate-200">
                    Ingen feiltrekk med materielltap funnet!
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Ingen av spillerne mistet materiell uten lik gjenvinning i påfølgende trekk.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {analysisData.topMistakes.map((mistake, idx) => {
                    const badgeColors =
                      mistake.severity === 'blunder'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        : mistake.severity === 'mistake'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-sky-500/20 text-sky-300 border-sky-500/40';

                    return (
                      <div
                        key={mistake.id}
                        className="p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 transition-colors flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center font-mono font-black text-xs shrink-0 ${badgeColors}`}
                          >
                            {mistake.symbol}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-mono text-slate-400">
                                #{idx + 1}
                              </span>
                              <span className="text-xs font-mono font-bold text-white">
                                {mistake.moveSan}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${badgeColors}`}
                              >
                                {mistake.severityLabel}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                • {mistake.playerLabel}
                              </span>
                            </div>
                            <p className="text-xs text-slate-300 mt-1 leading-snug">
                              {mistake.explanation}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs font-mono font-black text-rose-400">
                            −{mistake.materialLoss}p
                            {mistake.lostPiece && (
                              <span className="ml-1" title={PIECE_NAMES_NO[mistake.lostPiece]}>
                                {PIECE_SYMBOLS[mistake.lostPiece]}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                            {formatSignedMaterial(mistake.materialBefore)} →{' '}
                            {formatSignedMaterial(mistake.materialAfter)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Actions in Analysis Tab */}
            <div className="flex gap-2.5 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Tilbake</span>
              </button>

              <button
                type="button"
                onClick={onReset}
                className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-450 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Nytt parti</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
