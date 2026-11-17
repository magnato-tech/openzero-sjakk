import React from 'react';
import { ArrowRight } from 'lucide-react';
import { BotProfile } from '../types/bot';
import { BotAvatar } from './BotAvatar';
import { AVA_BOT_RATING, AVA_BOT_PLAYSTYLE_LABEL } from '../services/avaBots';

interface AvaKonfigViewProps {
  userBots: BotProfile[];
  /** Går til fanen Eksport. Valgfri: uten prop vises ingen lenke. */
  onGoToExport?: () => void;
}

export const AvaKonfigView: React.FC<AvaKonfigViewProps> = ({ userBots, onGoToExport }) => {
  return (
    <div className="max-w-5xl mx-auto w-full flex flex-col gap-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-slate-800/80 pb-5">
        <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">AvaKonfig</h1>
        <p className="text-sm text-slate-400">Barnebottene til AvaChess.</p>
      </div>

      {/* Barnebotter (read-only) */}
      <section className="flex flex-col gap-4">
        <h2 className="text-base sm:text-lg font-bold text-white">Barnebotter</h2>

        {userBots.length === 0 ? (
          <div className="bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 text-sm text-slate-400">
            Ingen barnebotter ennå.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {userBots.map((bot) => (
              <div
                key={bot.id}
                className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 flex flex-col gap-4"
              >
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl flex items-center justify-center p-1.5 shrink-0 border border-slate-800 bg-slate-950/80 overflow-hidden">
                    <BotAvatar
                      color={bot.avatarColor}
                      customFigure={bot.customFigure}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-lg font-bold text-white truncate">{bot.name}</h3>
                    <span className="inline-block mt-1.5 px-2 py-0.5 rounded-full border border-slate-700 bg-slate-950/80 text-[11px] font-mono text-amber-300">
                      Rating {AVA_BOT_RATING}
                    </span>
                  </div>
                </div>

                <p className="text-sm text-slate-300 leading-relaxed">{bot.personality}</p>

                <div className="text-xs text-slate-400 border-t border-slate-800/80 pt-3">
                  {AVA_BOT_PLAYSTYLE_LABEL}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Eksport har egen fane */}
      <section className="flex flex-col gap-4">
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 flex flex-col sm:flex-row sm:items-center gap-4 sm:justify-between">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-bold text-white">Eksport til AvaChess har fått egen fane.</h2>
            <p className="text-sm text-slate-400">
              Der velger du brett, krav til rating og type fil, ser ratingstigen og laster ned fila.
            </p>
          </div>
          {onGoToExport && (
            <button
              type="button"
              onClick={onGoToExport}
              className="shrink-0 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-slate-100 transition-colors cursor-pointer flex items-center gap-2"
            >
              <span>Gå til Eksport</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
