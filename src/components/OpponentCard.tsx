import React from 'react';
import { BotMoodIcon } from './BotMoodIcon';
import { GameStatus, PieceColor } from '../types/chess';
import { BotProfile, DEFAULT_BOT } from '../types/bot';
import { BotEmotion, BotEmotionData } from '../types/emotion';
import { Dice5, Sparkles, ChevronRight, Users, Smile } from 'lucide-react';
import { displayBotName } from '../neuralLab/botDisplayName';

interface OpponentCardProps {
  isThinking: boolean;
  turn: PieceColor;
  gameStatus: GameStatus;
  activeBot?: BotProfile;
  emotion?: BotEmotion;
  emotionData?: BotEmotionData;
  onOpenBots?: () => void;
  onOpenProfile?: (botId: string) => void;
}

export const OpponentCard: React.FC<OpponentCardProps> = ({
  isThinking,
  turn,
  gameStatus,
  activeBot = DEFAULT_BOT,
  emotion = 'neutral',
  emotionData,
  onOpenBots,
  onOpenProfile,
}) => {
  // Use rich dynamic emotion speech if available, with contextual fallback
  const speechText = emotionData?.speechText || (
    gameStatus.isOver
      ? gameStatus.winner === 'w'
        ? `Gratulerer med seieren! Du fant sjakkmatt mot ${displayBotName(activeBot.name)}.`
        : gameStatus.winner === 'b'
        ? `Oi, sjakkmatt! ${displayBotName(activeBot.name)} traff visst blink. Godt kjempet!`
        : 'Partiet endte med remis! Det var et spennende parti.'
      : gameStatus.inCheck
      ? turn === 'w'
        ? 'Pass på kongen din! Den står i sjakk nå.'
        : `Hjelp! Kongen til ${displayBotName(activeBot.name)} er i sjakk!`
      : isThinking
      ? 'Beregner alle lovlige trekk og gjør mitt beste...'
      : turn === 'w'
      ? 'Din tur! Ta deg god tid til å finne et smart trekk.'
      : `${displayBotName(activeBot.name)} gjør seg klar til å trekke...`
  );

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl transition-all">
      {/* Bot Identity Header with Live Mood Icon */}
      <div className="flex items-start justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenProfile?.(activeBot.id)}
            className="cursor-pointer group relative"
            title="Klikk for å se botprofilen og planen vår"
          >
            {/* The Expressive Mood Icon */}
            <BotMoodIcon
              emotion={emotion}
              color={activeBot.avatarColor}
              customFigure={activeBot.customFigure}
              className="w-13 h-13 group-hover:scale-105 transition-transform"
              showBadge={true}
            />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenProfile?.(activeBot.id)}
                className="text-base font-bold text-slate-100 hover:text-amber-400 transition-colors text-left flex items-center gap-1 group cursor-pointer"
              >
                <span>{displayBotName(activeBot.name)}</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-amber-400 group-hover:translate-x-0.5 transition-all" />
              </button>
              <span className="text-[10px] font-semibold tracking-wide uppercase px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 flex items-center gap-1">
                <Dice5 className="w-3 h-3" />
                Tilfeldig
              </span>
            </div>
            {/* Humørtilstand merke */}
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xs text-slate-400 font-medium">
                {activeBot.personality || 'OpenZero motstander'}
              </span>
              {emotionData && (
                <span className={`text-[10px] font-bold px-2 py-0.2 rounded-full border ${emotionData.badgeClass}`}>
                  {emotionData.label}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Turn/Status Pill + Quick Switch Button */}
        <div className="flex flex-col items-end gap-1.5">
          {isThinking ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              Tenker...
            </span>
          ) : turn === 'b' && !gameStatus.isOver ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
              I trekket
            </span>
          ) : (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-800 text-slate-400 border border-slate-700/60">
              Venter
            </span>
          )}

          {onOpenBots && (
            <button
              type="button"
              onClick={onOpenBots}
              className="text-[11px] text-amber-400 hover:text-amber-300 font-medium flex items-center gap-1 cursor-pointer transition-colors"
              title="Gå til Mine botter"
            >
              <Users className="w-3 h-3" />
              <span>Bytt bot</span>
            </button>
          )}
        </div>
      </div>

      {/* Speech Bubble - Fixed min-height to prevent jumping */}
      <div className="relative bg-slate-800/80 border border-slate-700/70 rounded-xl p-3 text-xs text-slate-200 leading-relaxed mb-3.5 min-h-[58px] flex items-center">
        <div className="absolute -top-1.5 left-6 w-3 h-3 bg-slate-800 border-t border-l border-slate-700/70 rotate-45" />
        <p className="relative z-10 font-normal">«{speechText}»</p>
      </div>

      {/* Mode & Clarification Banner */}
      <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start gap-2.5 text-[11px] text-slate-400">
        <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-slate-300">
            {displayBotName(activeBot.name)} ({activeBot.version}):{' '}
          </span>
          <span>
            {activeBot.status}. Selvlærende nevrale nettverk og egne modellvekter aktiveres i en senere versjon.
          </span>
        </div>
      </div>
    </div>
  );
};
