import React, { useState } from 'react';
import { BotProfile } from '../types/bot';
import { BotAvatar } from './BotAvatar';
import {
  Play,
  CheckCircle2,
  ChevronRight,
  Sparkles,
  ArrowLeft,
  Trash2,
  Dice5,
  Lightbulb,
  Target,
  Info,
  X,
  Pencil,
  Cpu,
} from 'lucide-react';

interface MyBotsViewProps {
  bots: BotProfile[];
  activeBotId: string;
  onSelectBot: (botId: string) => void;
  onOpenProfile: (botId: string) => void;
  onAddNewBot?: (newBot: BotProfile) => void;
  onDeleteBot: (botId: string) => void;
  onGoToGame: () => void;
  onOpenCharacterBuilder: (botToEdit?: BotProfile) => void;
}

export const MyBotsView: React.FC<MyBotsViewProps> = ({
  bots,
  activeBotId,
  onSelectBot,
  onOpenProfile,
  onDeleteBot,
  onGoToGame,
  onOpenCharacterBuilder,
}) => {
  // ID for hvilken bot som har teknisk (i)-panel åpent
  const [openInfoBotId, setOpenInfoBotId] = useState<string | null>(null);
  // Vis/skjul generell teknisk MVP-info i toppen
  const [showGeneralTechInfo, setShowGeneralTechInfo] = useState<boolean>(false);

  const infoBot = bots.find((b) => b.id === openInfoBotId) || null;

  return (
    <div className="max-w-5xl mx-auto w-full flex flex-col gap-6 animate-in fade-in duration-200">
      {/* Header & Main Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onGoToGame}
            className="p-2 -ml-1 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            title="Tilbake til sjakkbrettet"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">Mine botter</h1>
          <button
            type="button"
            onClick={() => setShowGeneralTechInfo((prev) => !prev)}
            className={`p-1.5 rounded-full border transition-all cursor-pointer ${
              showGeneralTechInfo
                ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
            title="Teknisk informasjon for spesielt interesserte"
            aria-label="Teknisk informasjon"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>

        {/* Eneste opprett-knapp: Lag min egen bot */}
        <button
          type="button"
          onClick={() => onOpenCharacterBuilder()}
          className="w-full sm:w-auto px-5 py-2.5 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-xs sm:text-sm rounded-xl transition-all shadow-lg shadow-amber-400/20 flex items-center justify-center gap-2 cursor-pointer"
        >
          <Sparkles className="w-4 h-4 fill-slate-950 stroke-none" />
          <span>Lag min egen bot</span>
        </button>
      </div>

      {/* Skjult teknisk MVP 0-info som kun vises når brukeren trykker på (i) i toppen */}
      {showGeneralTechInfo && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 text-xs text-slate-300 flex items-start justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="flex items-start gap-3">
            <Cpu className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <span className="font-bold text-white">Teknisk status (MVP 0): </span>
              <span>
                Alle botter spiller med de offisielle FIDE-sjakkreglene og velger tilfeldige lovlige trekk.
                Selvlæring, treningsløkker og nevrale modellvekter aktiveres i en senere versjon.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGeneralTechInfo(false)}
            className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
            title="Lukk"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Oversiktlig rutenett: Kun ikonbilde og navn på kortene, med (i) for teknisk info */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {bots.map((bot) => {
          const isActive = bot.id === activeBotId;

          return (
            <div
              key={bot.id}
              onClick={() => {
                onSelectBot(bot.id);
                onGoToGame();
              }}
              className={`group relative rounded-2xl border transition-all p-5 flex items-center gap-4 cursor-pointer ${
                isActive
                  ? 'bg-slate-900/95 border-amber-400/70 shadow-xl shadow-amber-500/10 ring-1 ring-amber-400/30'
                  : 'bg-slate-900/75 border-slate-800/90 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              {/* Ikonbilde */}
              <div
                className={`w-20 h-20 rounded-2xl flex items-center justify-center p-1.5 shrink-0 border transition-transform duration-200 group-hover:scale-105 overflow-hidden ${
                  isActive
                    ? 'bg-slate-950 border-amber-400/50 shadow-inner'
                    : 'bg-slate-950/80 border-slate-800'
                }`}
              >
                <BotAvatar
                  color={bot.avatarColor}
                  customFigure={bot.customFigure}
                  className="w-full h-full"
                />
              </div>

              {/* Navn og enkel spillstatus */}
              <div className="flex-1 min-w-0 pr-6">
                <h2 className="text-lg font-bold text-white truncate group-hover:text-amber-300 transition-colors">
                  {bot.name}
                </h2>
                <div className="mt-1.5 flex items-center gap-2">
                  {isActive ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Valgt motstander</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 group-hover:text-slate-200 transition-colors">
                      <Play className="w-3 h-3 fill-current" />
                      <span>Klikk for å spille</span>
                    </span>
                  )}
                </div>
              </div>

              {/* (i)-knapp for tekniske detaljer for spesielt interesserte */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenInfoBotId(bot.id);
                }}
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 hover:border-amber-400/50 text-slate-300 hover:text-amber-300 flex items-center justify-center transition-all cursor-pointer z-10"
                title={`Teknisk informasjon og innstillinger for ${bot.name}`}
                aria-label={`Teknisk informasjon for ${bot.name}`}
              >
                <Info className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Teknisk informasjonsmodal (åpnes kun når man klikker på (i)) */}
      {infoBot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setOpenInfoBotId(null)}
        >
          <div
            className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl relative animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-2xl bg-slate-950 border border-slate-800 p-1.5 shrink-0 overflow-hidden">
                  <BotAvatar
                    color={infoBot.avatarColor}
                    customFigure={infoBot.customFigure}
                    className="w-full h-full"
                  />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-bold text-white">{infoBot.name}</h3>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {infoBot.version}
                    </span>
                  </div>
                  <p className="text-xs text-amber-400 font-medium mt-0.5">
                    {infoBot.personality}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpenInfoBotId(null)}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                title="Lukk"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Teknisk innhold */}
            <div className="py-4 space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                {infoBot.description}
              </p>

              <div className="space-y-2 bg-slate-950/70 border border-slate-800/90 rounded-2xl p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-amber-400" />
                  <span>Tekniske spesifikasjoner</span>
                </div>

                <div className="flex items-center justify-between text-xs py-1 border-b border-slate-800/60">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Dice5 className="w-3.5 h-3.5 text-amber-400" />
                    Trekkvalg:
                  </span>
                  <span className="text-slate-200 font-medium">{infoBot.status}</span>
                </div>

                <div className="flex items-center justify-between text-xs py-1 border-b border-slate-800/60">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-amber-400" />
                    Treningsfremgang:
                  </span>
                  <span className="text-slate-200 font-medium">
                    {infoBot.selfPlayedGames ?? 0} / {infoBot.trainingTarget ?? 100} selvspilte partier
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-slate-400">Læringsmotor:</span>
                  <span className="text-slate-300 font-medium">{infoBot.learningStatus}</span>
                </div>
              </div>
            </div>

            {/* Handlinger for spesielt interesserte */}
            <div className="pt-3 border-t border-slate-800 flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = infoBot.id;
                    setOpenInfoBotId(null);
                    onOpenProfile(id);
                  }}
                  className="flex-1 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold rounded-xl border border-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                  <span>Åpne full profil & treningsplan</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const botToEdit = infoBot;
                    setOpenInfoBotId(null);
                    onOpenCharacterBuilder(botToEdit);
                  }}
                  className="px-3.5 py-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-semibold rounded-xl border border-amber-500/30 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Tilpass utseendet i figurbyggeren"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Rediger figur</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {!infoBot.isBaseBot ? (
                  <button
                    type="button"
                    onClick={() => {
                      const id = infoBot.id;
                      setOpenInfoBotId(null);
                      onDeleteBot(id);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Slett bot</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500">Standard OpenZero-bot</span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSelectBot(infoBot.id);
                    setOpenInfoBotId(null);
                    onGoToGame();
                  }}
                  className="px-4 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-slate-950" />
                  <span>Spill mot {infoBot.name}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
