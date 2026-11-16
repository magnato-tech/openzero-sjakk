import React, { useState, useEffect } from 'react';
import { BotEmotion, BotEmotionData } from '../types/emotion';
import { BotColorVariant } from '../types/bot';
import { CustomFigureConfig } from '../types/customBot';
import { CustomFigureRenderer } from './character-builder/CustomFigureRenderer';
import { ZeroGameCharacter } from './character/ZeroGameCharacter';
import { Sparkles } from 'lucide-react';

interface LivingBotFigureProps {
  emotion: BotEmotion;
  emotionData: BotEmotionData;
  botName?: string;
  botColor?: BotColorVariant;
  customFigure?: CustomFigureConfig;
  className?: string;
  size?: 'md' | 'lg' | 'xl';
  layout?: 'vertical' | 'horizontal';
  onPreviewEmotion?: (emotion: BotEmotion) => void;
  showTester?: boolean;
}

const COLOR_MAP: Record<BotColorVariant, { primary: string; secondary: string; light: string }> = {
  sky: { primary: '#38BDF8', secondary: '#0284C7', light: '#BAE6FD' },
  amber: { primary: '#F59E0B', secondary: '#D97706', light: '#FDE68A' },
  emerald: { primary: '#10B981', secondary: '#059669', light: '#A7F3D0' },
  purple: { primary: '#A855F7', secondary: '#7E22CE', light: '#E9D5FF' },
  rose: { primary: '#F43F5E', secondary: '#E11D48', light: '#FECDD3' },
  indigo: { primary: '#6366F1', secondary: '#4338CA', light: '#C7D2FE' },
};

export const LivingBotFigure: React.FC<LivingBotFigureProps> = ({
  emotion = 'neutral',
  emotionData,
  botName = 'Zero v0.1',
  botColor = 'sky',
  customFigure,
  className = '',
  size = 'lg',
  layout = 'vertical',
  onPreviewEmotion,
  showTester = false,
}) => {
  const theme = COLOR_MAP[botColor] || COLOR_MAP.sky;

  // Tilfeldig blunking hver 4-8 sekund for å gi figuren mer liv uten å forstyrre den emosjonelle tilstanden
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    let blinkTimer: ReturnType<typeof setTimeout>;
    let resetTimer: ReturnType<typeof setTimeout>;

    const scheduleNextBlink = () => {
      // Tilfeldig intervall mellom 4000ms og 8000ms (4 til 8 sekunder)
      const randomInterval = 4000 + Math.random() * 4000;

      blinkTimer = setTimeout(() => {
        setIsBlinking(true);

        // Naturlig rask blunketid (ca. 180 ms) som lukker og åpner øyelokkene
        resetTimer = setTimeout(() => {
          setIsBlinking(false);
          scheduleNextBlink();
        }, 180);
      }, randomInterval);
    };

    scheduleNextBlink();

    return () => {
      clearTimeout(blinkTimer);
      clearTimeout(resetTimer);
    };
  }, []);

  // Animation classes respecting prefers-reduced-motion
  const getFigureAnimation = () => {
    switch (emotion) {
      case 'thinking':
        return 'motion-safe:animate-pulse';
      case 'despair':
        return 'motion-safe:animate-bounce';
      case 'check':
        return 'motion-safe:animate-[wiggle_0.4s_ease-in-out_infinite]';
      case 'checkmate_win':
        return 'motion-safe:animate-bounce';
      case 'surprised':
        return 'motion-safe:scale-105 transition-transform duration-200';
      default:
        return 'transition-all duration-300';
    }
  };

  const isHorizontal = layout === 'horizontal';

  return (
    <div
      className={`select-none ${
        isHorizontal
          ? 'flex flex-row items-center justify-center gap-3 w-full'
          : 'flex flex-col items-center'
      } ${className}`}
    >
      {/* 1. Interactive Dynamic Speech Bubble */}
      <div
        className={`relative rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-xl backdrop-blur-sm ${
          isHorizontal
            ? 'order-2 flex-1 max-w-[360px] px-3.5 py-2 text-left'
            : 'mb-2 w-full max-w-[340px] px-3.5 py-2.5 text-center'
        }`}
      >
        <div
          className={`flex items-center gap-1.5 mb-0.5 ${
            isHorizontal ? 'justify-start' : 'justify-center'
          }`}
        >
          <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
            {botName}
          </span>
          <span
            className={`text-[10px] font-bold px-2 py-0.2 rounded-full border ${emotionData.badgeClass}`}
          >
            {emotionData.label}
          </span>
        </div>
        <p className="text-xs text-slate-100 font-medium leading-snug">
          «{emotionData.speechText}»
        </p>
        {/* Speech triangle */}
        {isHorizontal ? (
          <div className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-3 h-3 bg-slate-900 border-b border-l border-slate-700 rotate-45" />
        ) : (
          <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-4 h-4 bg-slate-900 border-b border-r border-slate-700 rotate-45" />
        )}
      </div>

      {/* 2. The Living Bot Character Graphic (SVG Full Torso & Animated Gestures) */}
      <div className={isHorizontal ? 'order-1 shrink-0' : ''}>
        {customFigure ? (
          <CustomFigureRenderer
            config={customFigure}
            emotion={emotion}
            size={size}
            className={getFigureAnimation()}
            isBlinking={isBlinking}
          />
        ) : (
          <ZeroGameCharacter
            pose={emotion}
            size={size}
            className={getFigureAnimation()}
            animated={true}
            isBlinking={isBlinking}
          />
        )}
      </div>
    </div>
  );
};
