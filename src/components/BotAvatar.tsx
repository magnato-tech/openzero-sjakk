import React from 'react';
import { BotColorVariant } from '../types/bot';
import { CustomFigureConfig } from '../types/customBot';
import { CustomFigureRenderer } from './character-builder/CustomFigureRenderer';
import { ZeroGameCharacter } from './character/ZeroGameCharacter';

interface BotAvatarProps {
  isThinking?: boolean;
  className?: string;
  color?: BotColorVariant;
  customFigure?: CustomFigureConfig;
}

export const BotAvatar: React.FC<BotAvatarProps> = ({
  isThinking = false,
  className = 'w-12 h-12',
  color = 'sky',
  customFigure,
}) => {
  if (customFigure) {
    return (
      <div className={`relative ${className} shrink-0`}>
        <CustomFigureRenderer
          config={customFigure}
          emotion={isThinking ? 'konsentrert' : 'glad'}
          isIcon={true}
          className="w-full h-full"
        />
      </div>
    );
  }

  return (
    <div className={`relative ${className} shrink-0`}>
      <ZeroGameCharacter
        pose={isThinking ? 'thinking' : 'neutral'}
        size="sm"
        isIcon={true}
        className="w-full h-full"
      />
    </div>
  );
};
