import React from 'react';
import { BotEmotion } from '../types/emotion';
import { BotColorVariant } from '../types/bot';
import { CustomFigureConfig } from '../types/customBot';
import { CustomFigureRenderer } from './character-builder/CustomFigureRenderer';
import { ZeroGameCharacter } from './character/ZeroGameCharacter';

interface BotMoodIconProps {
  emotion: BotEmotion;
  color?: BotColorVariant;
  customFigure?: CustomFigureConfig;
  className?: string;
  showBadge?: boolean;
}

export const BotMoodIcon: React.FC<BotMoodIconProps> = ({
  emotion = 'neutral',
  color = 'sky',
  customFigure,
  className = 'w-9 h-9',
  showBadge = false,
}) => {
  return (
    <div className={`relative ${className} shrink-0 select-none`}>
      {customFigure ? (
        <CustomFigureRenderer
          config={customFigure}
          emotion={emotion}
          isIcon={true}
          className="w-full h-full"
        />
      ) : (
        <ZeroGameCharacter
          pose={emotion}
          size="sm"
          isIcon={true}
          className="w-full h-full"
        />
      )}
      {showBadge && (
        <span className="absolute -bottom-1 -right-1 text-xs">
          {emotion === 'thinking' && '🤔'}
          {emotion === 'surprised' && '😲'}
          {emotion === 'despair' && '😱'}
          {emotion === 'proud' && '😎'}
          {emotion === 'worried' && '😰'}
          {emotion === 'check' && '🚨'}
          {emotion === 'checkmate_loss' && '😵'}
          {emotion === 'checkmate_win' && '🎉'}
          {emotion === 'draw' && '🤝'}
          {emotion === 'neutral' && '✨'}
        </span>
      )}
    </div>
  );
};
