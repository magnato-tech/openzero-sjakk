import React from 'react';
import { Trophy, Frown, Equal, Hash, RotateCcw } from 'lucide-react';

export interface MatchStats {
  wins: number;
  losses: number;
  draws: number;
  total: number;
}

interface ScoreboardProps {
  stats: MatchStats;
  onResetStats: () => void;
}

export const Scoreboard: React.FC<ScoreboardProps> = ({ stats, onResetStats }) => {
  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl">
      <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-800">
        <h3 className="text-xs font-bold text-slate-200 tracking-wider uppercase flex items-center gap-1.5">
          <Trophy className="w-3.5 h-3.5 text-amber-400" />
          <span>Partistatistikk</span>
        </h3>
        {stats.total > 0 && (
          <button
            type="button"
            onClick={onResetStats}
            title="Nullstill statistikk"
            className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Nullstill</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-4 gap-2 text-center">
        {/* Wins */}
        <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
          <span className="text-[10px] font-semibold text-emerald-400 block uppercase">Seire</span>
          <span className="text-base font-bold text-emerald-300 font-mono tabular-nums">
            {stats.wins}
          </span>
        </div>

        {/* Losses */}
        <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
          <span className="text-[10px] font-semibold text-rose-400 block uppercase">Tap</span>
          <span className="text-base font-bold text-rose-300 font-mono tabular-nums">
            {stats.losses}
          </span>
        </div>

        {/* Draws */}
        <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <span className="text-[10px] font-semibold text-amber-400 block uppercase">Remis</span>
          <span className="text-base font-bold text-amber-300 font-mono tabular-nums">
            {stats.draws}
          </span>
        </div>

        {/* Total */}
        <div className="p-2 rounded-xl bg-slate-800/60 border border-slate-700/60">
          <span className="text-[10px] font-semibold text-slate-400 block uppercase">Totalt</span>
          <span className="text-base font-bold text-slate-200 font-mono tabular-nums">
            {stats.total}
          </span>
        </div>
      </div>
    </div>
  );
};
