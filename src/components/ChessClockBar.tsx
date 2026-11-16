import React from 'react';
import { Clock, Zap, TimerOff, RotateCcw } from 'lucide-react';
import {
  PieceColor,
  TIME_CONTROL_PRESETS,
  TimeControlId,
  TimeControlPreset,
} from '../types/chess';

export function formatChessClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped === 0) {
    return '0:00.0';
  }
  if (clamped < 10000) {
    const wholeSeconds = Math.floor(clamped / 1000);
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:0${wholeSeconds}.${tenths}`;
  }
  const totalSeconds = Math.ceil(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface SingleClockPillProps {
  side: PieceColor;
  playerName: string;
  timeMs: number;
  isActive: boolean;
  incrementSeconds: number;
  recentIncrementSeconds?: number | null;
  compact?: boolean;
}

export const SingleClockPill: React.FC<SingleClockPillProps> = ({
  side,
  playerName,
  timeMs,
  isActive,
  incrementSeconds,
  recentIncrementSeconds,
  compact = false,
}) => {
  const isLowTime = timeMs > 0 && timeMs < 30000;
  const isCriticalTime = timeMs > 0 && timeMs < 10000;
  const isFlagged = timeMs <= 0;

  return (
    <div
      className={`relative flex items-center justify-between gap-2.5 rounded-xl border transition-all duration-200 ${
        compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
      } ${
        isFlagged
          ? 'bg-rose-950/80 border-rose-500 text-rose-200 shadow-lg shadow-rose-500/20'
          : isActive
          ? isCriticalTime
            ? 'bg-rose-950/70 border-rose-400 text-rose-200 ring-1 ring-rose-400/40 animate-pulse'
            : isLowTime
            ? 'bg-amber-950/60 border-amber-400/80 text-amber-200 ring-1 ring-amber-400/30'
            : side === 'w'
            ? 'bg-emerald-950/50 border-emerald-400/70 text-emerald-100 ring-1 ring-emerald-400/25 shadow-md'
            : 'bg-amber-950/40 border-amber-400/70 text-amber-100 ring-1 ring-amber-400/25 shadow-md'
          : 'bg-slate-950/80 border-slate-800 text-slate-400'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            isFlagged
              ? 'bg-rose-500'
              : isActive
              ? isCriticalTime
                ? 'bg-rose-400 animate-ping'
                : side === 'w'
                ? 'bg-emerald-400 animate-pulse'
                : 'bg-amber-400 animate-pulse'
              : side === 'w'
              ? 'bg-slate-300/60'
              : 'bg-slate-600'
          }`}
        />
        <span
          className={`truncate font-semibold ${
            compact ? 'text-[10px] max-w-[75px]' : 'text-xs max-w-[110px]'
          } ${isActive ? 'text-white' : 'text-slate-400'}`}
        >
          {playerName}
        </span>
        {incrementSeconds > 0 && !compact && (
          <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-slate-900/90 text-amber-300 border border-slate-700/80 shrink-0">
            +{incrementSeconds}s
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {recentIncrementSeconds && recentIncrementSeconds > 0 ? (
          <span className="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.2 rounded animate-bounce">
            +{recentIncrementSeconds}s
          </span>
        ) : null}

        <span
          className={`font-mono tabular-nums font-black tracking-tight ${
            compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
          } ${
            isFlagged
              ? 'text-rose-400'
              : isCriticalTime
              ? 'text-rose-300'
              : isLowTime && isActive
              ? 'text-amber-300'
              : isActive
              ? 'text-white'
              : 'text-slate-300'
          }`}
        >
          {formatChessClock(timeMs)}
        </span>
      </div>
    </div>
  );
};

interface ChessClockBarProps {
  clockEnabled: boolean;
  timeControlId: TimeControlId;
  activeTimeControl: TimeControlPreset;
  whiteTimeMs: number;
  blackTimeMs: number;
  turn: PieceColor;
  isGameOver: boolean;
  botName: string;
  lastIncrementBonus: {
    color: PieceColor;
    seconds: number;
    timestamp: number;
  } | null;
  onToggleClock: (enabled?: boolean) => void;
  onSelectTimeControl: (presetId: TimeControlId) => void;
  onResetClocks?: () => void;
  isExpanded?: boolean;
  playerRatings?: import('../types/bot').PlayerFormatRatings;
}

export const ChessClockBar: React.FC<ChessClockBarProps> = ({
  clockEnabled,
  timeControlId,
  activeTimeControl,
  whiteTimeMs,
  blackTimeMs,
  turn,
  isGameOver,
  botName,
  lastIncrementBonus,
  onToggleClock,
  onSelectTimeControl,
  onResetClocks,
  playerRatings,
}) => {
  const withIncrementPresets = TIME_CONTROL_PRESETS.filter(
    (p) => p.category === 'med-tillegg'
  );
  const withoutIncrementPresets = TIME_CONTROL_PRESETS.filter(
    (p) => p.category === 'uten-tillegg'
  );

  const isBlitzActive = clockEnabled && activeTimeControl.minutes <= 5;
  const isRapidActive = clockEnabled && activeTimeControl.minutes > 5;
  const isClassicalActive = !clockEnabled;

  return (
    <div className="w-full bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 transition-all duration-300 shadow-xl">
      {/* Top Row: Optional Clock Toggle + Time Control Presets */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <Clock className={`w-3.5 h-3.5 ${clockEnabled ? 'text-amber-400' : 'text-slate-500'}`} />
              <span>Tidskontroll & Format-ELO</span>
            </div>

            {/* Toggle: Uten klokke vs Med klokke */}
            <button
              type="button"
              onClick={() => onToggleClock(false)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                !clockEnabled
                  ? 'bg-amber-400 text-slate-950 border-amber-400 font-bold shadow-xs'
                  : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
              title="Spill uten klokke (Klassisk format)"
            >
              <TimerOff className="w-3 h-3" />
              <span>Uten klokke</span>
              {playerRatings && (
                <span
                  className={`font-mono text-[10px] px-1 rounded tabular-nums ${
                    !clockEnabled
                      ? 'bg-slate-950/20 text-slate-950 font-black'
                      : 'bg-slate-900 text-amber-300/90'
                  }`}
                >
                  {playerRatings.byTimeControl.untimed?.elo ?? playerRatings.categories.classical.elo}
                </span>
              )}
            </button>
          </div>

          {clockEnabled && onResetClocks && (
            <button
              type="button"
              onClick={onResetClocks}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-[10px] font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Nullstill klokkene og start nytt parti med valgt tidskontroll"
            >
              <RotateCcw className="w-3 h-3 text-amber-400" />
              <span>Nullstill ({activeTimeControl.label})</span>
            </button>
          )}
        </div>

        {/* User ELO per Format Category Bar (Lynsjakk / Hurtigsjakk / Klassisk) */}
        {playerRatings && (
          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <div
              className={`px-2 py-1 rounded-lg border flex items-center justify-between text-[10px] transition-colors ${
                isBlitzActive
                  ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                  : 'bg-slate-950/60 border-slate-800/80 text-slate-400'
              }`}
              title="Din ELO-rating i Lynsjakk (3+5s, 5+5s, 3 min, 5 min)"
            >
              <span className="font-semibold truncate">⚡ Lyn</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {playerRatings.categories.blitz.elo}
              </span>
            </div>

            <div
              className={`px-2 py-1 rounded-lg border flex items-center justify-between text-[10px] transition-colors ${
                isRapidActive
                  ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                  : 'bg-slate-950/60 border-slate-800/80 text-slate-400'
              }`}
              title="Din ELO-rating i Hurtigsjakk (10+5s, 15+5s, 10 min, 15 min)"
            >
              <span className="font-semibold truncate">⏱️ Hurtig</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {playerRatings.categories.rapid.elo}
              </span>
            </div>

            <div
              className={`px-2 py-1 rounded-lg border flex items-center justify-between text-[10px] transition-colors ${
                isClassicalActive
                  ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                  : 'bg-slate-950/60 border-slate-800/80 text-slate-400'
              }`}
              title="Din ELO-rating i Klassisk (Uten klokke)"
            >
              <span className="font-semibold truncate">♟️ Klassisk</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {playerRatings.categories.classical.elo}
              </span>
            </div>
          </div>
        )}

        {/* Preset Selector Groups: 1) Med +5s pr trekk, 2) Uten tillegg */}
        <div className="flex flex-col gap-1.5 pt-1.5 border-t border-slate-800/70">
          {/* Group 1: Med tidstillegg (+5s pr trekk) */}
          <div className="flex items-center justify-between gap-1.5 bg-slate-950/60 px-2.5 py-1.5 rounded-xl border border-slate-800/80">
            <span className="text-[10px] font-semibold text-amber-300/90 flex items-center gap-1 shrink-0">
              <Zap className="w-3 h-3 text-amber-400" />
              <span>+5s/trekk:</span>
            </span>
            <div className="flex items-center gap-1 flex-wrap justify-end">
              {withIncrementPresets.map((preset) => {
                const isSelected = clockEnabled && timeControlId === preset.id;
                const formatElo = playerRatings?.byTimeControl?.[preset.id]?.elo;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectTimeControl(preset.id)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition-all cursor-pointer border flex items-center gap-1 ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-400 shadow-xs'
                        : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                    title={`${preset.minutes} minutter + ${preset.incrementSeconds} sekunder tillegg per trekk${
                      formatElo ? ` • Din rating i ${preset.label}: ${formatElo} ELO` : ''
                    }`}
                  >
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Group 2: Samme tider uten tidstillegg pr trekk */}
          <div className="flex items-center justify-between gap-1.5 bg-slate-950/60 px-2.5 py-1.5 rounded-xl border border-slate-800/80">
            <span className="text-[10px] font-semibold text-slate-400 flex items-center gap-1 shrink-0">
              <Clock className="w-3 h-3 text-slate-400" />
              <span>Uten tillegg:</span>
            </span>
            <div className="flex items-center gap-1 flex-wrap justify-end">
              {withoutIncrementPresets.map((preset) => {
                const isSelected = clockEnabled && timeControlId === preset.id;
                const formatElo = playerRatings?.byTimeControl?.[preset.id]?.elo;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectTimeControl(preset.id)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition-all cursor-pointer border flex items-center gap-1 ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-400 shadow-xs'
                        : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                    title={`${preset.minutes} minutter uten tidstillegg per trekk${
                      formatElo ? ` • Din rating i ${preset.label}: ${formatElo} ELO` : ''
                    }`}
                  >
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Live Dual Chess Clocks when clockEnabled is true */}
      {clockEnabled && (
        <div className="grid grid-cols-2 gap-2.5 mt-2.5 pt-2.5 border-t border-slate-800/80 animate-in fade-in duration-200">
          <SingleClockPill
            side="w"
            playerName="Hvit (Deg)"
            timeMs={whiteTimeMs}
            isActive={!isGameOver && turn === 'w'}
            incrementSeconds={activeTimeControl.incrementSeconds}
            recentIncrementSeconds={
              lastIncrementBonus?.color === 'w' ? lastIncrementBonus.seconds : null
            }
          />
          <SingleClockPill
            side="b"
            playerName={`Svart (${botName})`}
            timeMs={blackTimeMs}
            isActive={!isGameOver && turn === 'b'}
            incrementSeconds={activeTimeControl.incrementSeconds}
            recentIncrementSeconds={
              lastIncrementBonus?.color === 'b' ? lastIncrementBonus.seconds : null
            }
          />
        </div>
      )}
    </div>
  );
};
