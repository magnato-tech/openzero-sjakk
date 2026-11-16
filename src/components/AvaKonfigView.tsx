import React, { useState } from 'react';
import { Download, Info, CheckCircle2 } from 'lucide-react';
import { BotProfile } from '../types/bot';
import { LabTournamentBot } from '../neuralLab/labTournamentBots';
import { BotAvatar } from './BotAvatar';
import { AVA_BOT_RATING, AVA_BOT_PLAYSTYLE_LABEL } from '../services/avaBots';
import { downloadBrainLibraryJson } from '../services/brainLibraryExport';
import { soundEffects } from '../audio/soundFx';

interface AvaKonfigViewProps {
  userBots: BotProfile[];
  labBots: LabTournamentBot[];
}

export const AvaKonfigView: React.FC<AvaKonfigViewProps> = ({ userBots, labBots }) => {
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const handleExport = () => {
    const brainCount = downloadBrainLibraryJson(labBots, userBots);
    soundEffects.playCapture();
    setExportStatus(
      `Eksporterte ${brainCount} treningsbotter (hjerner) og ${userBots.length} barnebotter til JSON.`
    );
  };

  const hasLabBots = labBots.length > 0;

  return (
    <div className="max-w-5xl mx-auto w-full flex flex-col gap-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-slate-800/80 pb-5">
        <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">AvaKonfig</h1>
        <p className="text-sm text-slate-400">Barnebottene til AvaChess og eksport av hjernebiblioteket.</p>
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

      {/* Eksport til AvaChess */}
      <section className="flex flex-col gap-4">
        <h2 className="text-base sm:text-lg font-bold text-white">Eksport til AvaChess</h2>

        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3 text-sm text-slate-300 leading-relaxed">
            <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p>
              Filen inneholder alle trente bots sine vekter og rating for 5×5, 6×6, 7×7 og 8×8 hver for seg.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <button
              type="button"
              onClick={handleExport}
              disabled={!hasLabBots}
              className={`w-full sm:w-auto px-5 py-2.5 font-black text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center gap-2 ${
                hasLabBots
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-lg shadow-amber-400/20 cursor-pointer'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Download className="w-4 h-4" />
              <span>Eksporter Hjernebibliotek (JSON)</span>
            </button>
            {!hasLabBots && (
              <span className="text-xs text-slate-400">
                Ingen treningsbotter (hjerner) er lastet inn ennå, så eksport er ikke tilgjengelig.
              </span>
            )}
          </div>

          {exportStatus && (
            <div className="flex items-center gap-2 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{exportStatus}</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
