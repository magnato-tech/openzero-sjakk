import React from 'react';
import {
  Target,
  TrendingUp,
  Plus,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  Clock,
  Activity,
  Flame,
} from 'lucide-react';

export interface TreningsfremgangProps {
  selfPlayedGames: number;
  trainingTarget: number;
  onSetTarget?: (newTarget: number) => void;
  onAddSelfPlay?: (amount: number) => void;
  onResetSelfPlay?: () => void;
}

export interface TrainingStatusInfo {
  label: string;
  subtext: string;
  badgeClass: string;
  dotColor: string;
  isComplete: boolean;
  phase: string;
}

export function getTrainingStatus(selfPlayed: number, target: number): TrainingStatusInfo {
  const safeTarget = Math.max(1, target);
  const ratio = selfPlayed / safeTarget;

  if (selfPlayed <= 0) {
    return {
      label: 'Ikke påbegynt',
      subtext: 'Klar for oppstart av første selvspillingsrunde.',
      badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
      dotColor: 'bg-slate-400',
      isComplete: false,
      phase: 'Fase 0: Forberedelse',
    };
  }

  if (ratio < 0.25) {
    return {
      label: 'Tidlig utforskning',
      subtext: 'Botten spiller sine første partier og samler rådata fra brettet.',
      badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
      dotColor: 'bg-sky-400 animate-pulse',
      isComplete: false,
      phase: 'Fase 1: Innledende selvspilling',
    };
  }

  if (ratio < 0.75) {
    return {
      label: 'Aktiv trening',
      subtext: 'Akkumulerer partier og bygger opp stillingserfaring.',
      badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
      dotColor: 'bg-amber-400 animate-pulse',
      isComplete: false,
      phase: 'Fase 2: Datainnsamling',
    };
  }

  if (ratio < 1.0) {
    return {
      label: 'Sluttspurt mot målet',
      subtext: 'Nærmer seg fullført måltall for denne treningsmilepælen.',
      badgeClass: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
      dotColor: 'bg-orange-400 animate-pulse',
      isComplete: false,
      phase: 'Fase 3: Konsolidering',
    };
  }

  return {
    label: 'Treningsmål fullført',
    subtext: 'Definert partimål er nådd! Klar for neste modellmilepæl.',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    dotColor: 'bg-emerald-400',
    isComplete: true,
    phase: 'Fase 4: Milepæl nådd',
  };
}

const TARGET_PRESETS = [50, 100, 250, 500, 1000];

export const Treningsfremgang: React.FC<TreningsfremgangProps> = ({
  selfPlayedGames = 0,
  trainingTarget = 100,
  onSetTarget,
  onAddSelfPlay,
  onResetSelfPlay,
}) => {
  const safeTarget = Math.max(1, trainingTarget);
  const percentage = Math.min(100, Math.round((selfPlayedGames / safeTarget) * 100));
  const statusInfo = getTrainingStatus(selfPlayedGames, safeTarget);
  const remainingGames = Math.max(0, safeTarget - selfPlayedGames);

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
      {/* 1. Header with Icon, Title and Calculated Status Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-white tracking-tight">Treningsfremgang</h3>
              {/* Tydelig merking av treningsstatusen */}
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusInfo.badgeClass}`}
              >
                <span className={`w-2 h-2 rounded-full ${statusInfo.dotColor}`} />
                <span>{statusInfo.label}</span>
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Gjennomførte selvspilte partier (self-play) i forhold til definert treningsmåltall
            </p>
          </div>
        </div>

        {/* Calculated Percentage & Numbers Highlight */}
        <div className="flex items-center gap-2.5 bg-slate-950/80 px-3.5 py-2 rounded-xl border border-slate-800 self-start sm:self-auto">
          <TrendingUp className="w-4 h-4 text-amber-400" />
          <div className="flex items-baseline gap-1.5 font-mono text-xs">
            <span className="font-bold text-white text-sm">{selfPlayedGames}</span>
            <span className="text-slate-400">/ {safeTarget} partier</span>
            <span className="font-bold text-amber-400 text-sm ml-1">({percentage}%)</span>
          </div>
        </div>
      </div>

      {/* 2. Status Highlight Box (Tydelig statusforklaring) */}
      <div className="mb-5 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="flex items-start gap-2.5">
          {statusInfo.isComplete ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <Activity className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-200">{statusInfo.phase}:</span>
              <span className="font-bold text-amber-400">{statusInfo.label}</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{statusInfo.subtext}</p>
          </div>
        </div>

        <div className="shrink-0 self-end sm:self-auto font-mono text-[11px] text-slate-400 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
          Progresjon: <strong className="text-amber-400">{percentage}%</strong>
        </div>
      </div>

      {/* 3. The Visual Progress Bar */}
      <div className="space-y-2 mb-5">
        <div className="flex items-center justify-between text-xs font-medium">
          <span className="text-slate-300">
            Fremdrift: <strong className="text-white font-mono">{selfPlayedGames}</strong> av{' '}
            <strong className="text-slate-200 font-mono">{safeTarget}</strong> partier
          </span>
          <span className="font-mono text-amber-400 font-bold text-sm">{percentage}%</span>
        </div>

        {/* Outer Progress Track */}
        <div
          className="w-full h-5 sm:h-6 bg-slate-950 rounded-full border border-slate-800 p-0.5 overflow-hidden shadow-inner relative flex items-center"
          role="progressbar"
          aria-valuenow={selfPlayedGames}
          aria-valuemin={0}
          aria-valuemax={safeTarget}
          aria-label={`Treningsfremgang: ${percentage}% fullført`}
        >
          {/* Animated Fill Bar */}
          <div
            className={`h-full rounded-full transition-all duration-500 ease-out flex items-center justify-end pr-2 text-[10px] font-bold text-slate-950 select-none shadow-[0_0_12px_rgba(245,158,11,0.25)] ${
              statusInfo.isComplete
                ? 'bg-gradient-to-r from-emerald-500 to-emerald-400'
                : 'bg-gradient-to-r from-amber-500 via-amber-400 to-emerald-400'
            }`}
            style={{ width: `${Math.max(percentage > 0 ? 3 : 0, percentage)}%` }}
          >
            {percentage >= 14 && <span>{percentage}%</span>}
          </div>
        </div>

        {/* Scale Milestones */}
        <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono px-1">
          <span>0 partier (0%)</span>
          <span>25%</span>
          <span>50%</span>
          <span>75%</span>
          <span>Mål: {safeTarget} partier (100%)</span>
        </div>
      </div>

      {/* 4. Metric Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 mb-5">
        <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3">
          <span className="text-[10px] text-slate-400 uppercase font-semibold block mb-0.5">
            Gjennomført
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-bold text-amber-400 font-mono">{selfPlayedGames}</span>
            <span className="text-xs text-slate-400">partier</span>
          </div>
        </div>

        <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3">
          <span className="text-[10px] text-slate-400 uppercase font-semibold block mb-0.5">
            Treningsmåltall
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-bold text-slate-200 font-mono">{safeTarget}</span>
            <span className="text-xs text-slate-400">partier</span>
          </div>
        </div>

        <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3">
          <span className="text-[10px] text-slate-400 uppercase font-semibold block mb-0.5">
            Prosentvis oppnåelse
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-bold text-emerald-400 font-mono">{percentage}%</span>
          </div>
        </div>

        <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3">
          <span className="text-[10px] text-slate-400 uppercase font-semibold block mb-0.5">
            Gjenstående
          </span>
          <div className="flex items-baseline gap-1.5">
            <span
              className={`text-xl font-bold font-mono ${
                statusInfo.isComplete ? 'text-emerald-400' : 'text-slate-300'
              }`}
            >
              {remainingGames}
            </span>
            <span className="text-xs text-slate-400">
              {statusInfo.isComplete ? '(ferdig!)' : 'partier'}
            </span>
          </div>
        </div>
      </div>

      {/* 5. Target Presets & Testing Controls */}
      <div className="pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        {/* Preset Target Selector */}
        {onSetTarget && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-300 mr-1">Sett treningsmåltall:</span>
            {TARGET_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onSetTarget(preset)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                  safeTarget === preset
                    ? 'bg-amber-400 text-slate-950 border-amber-400 shadow-sm'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        )}

        {/* Self-play simulation & reset buttons */}
        {(onAddSelfPlay || onResetSelfPlay) && (
          <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
            {onAddSelfPlay && (
              <>
                <button
                  type="button"
                  onClick={() => onAddSelfPlay(1)}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-semibold rounded-xl border border-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
                  title="Registrer 1 gjennomført selvspilt parti"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-400" />
                  <span>+1 parti</span>
                </button>

                <button
                  type="button"
                  onClick={() => onAddSelfPlay(10)}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-semibold rounded-xl border border-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
                  title="Registrer 10 gjennomførte selvspilte partier"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-400" />
                  <span>+10</span>
                </button>
              </>
            )}

            {onResetSelfPlay && selfPlayedGames > 0 && (
              <button
                type="button"
                onClick={onResetSelfPlay}
                className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-colors cursor-pointer"
                title="Nullstill selvspilte partier"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Explanatory concept banner */}
      <div className="mt-4 pt-3 border-t border-slate-800/60 flex items-start gap-2 text-[11px] text-slate-400 leading-relaxed">
        <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
        <span>
          I OpenZero trenes botten gjennom selvspilling (self-play). Treningsstatusen oppdateres
          fortløpende underveis etter hvert som partier fullføres mot måltallet.
        </span>
      </div>
    </div>
  );
};
