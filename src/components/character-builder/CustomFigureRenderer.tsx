import React from 'react';
import { CustomFigureConfig, BuilderEmotion, FigureBaseType } from '../../types/customBot';
import { BotEmotion } from '../../types/emotion';
import { DragonGameCharacter } from './DragonGameCharacter';

interface CustomFigureRendererProps {
  config: CustomFigureConfig;
  emotion?: BuilderEmotion | BotEmotion;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  isIcon?: boolean;
  isBlinking?: boolean;
}

// Map any bot game emotion to builder emotion
function normalizeEmotion(e: BuilderEmotion | BotEmotion = 'glad'): BuilderEmotion {
  switch (e) {
    case 'neutral':
    case 'draw':
      return 'glad';
    case 'thinking':
      return 'konsentrert';
    case 'surprised':
      return 'overrasket';
    case 'despair':
    case 'checkmate_loss':
      return 'fortvilet';
    case 'proud':
    case 'checkmate_win':
      return 'stolt';
    case 'worried':
    case 'check':
      return 'nervos';
    default:
      return e as BuilderEmotion;
  }
}

export const CustomFigureRenderer: React.FC<CustomFigureRendererProps> = ({
  config,
  emotion = 'glad',
  size = 'lg',
  className = '',
  isIcon = false,
  isBlinking = false,
}) => {
  // Use professional video-game grade dragon character for mythical baseType
  if (config.baseType === 'mythical') {
    return (
      <DragonGameCharacter
        config={config}
        emotion={emotion}
        size={size}
        className={className}
        isIcon={isIcon}
        isBlinking={isBlinking}
      />
    );
  }

  const currentEmotion = normalizeEmotion(emotion);
  const {
    baseType,
    primaryColor,
    secondaryColor,
    accentColor,
    eyeType,
    mouthType,
    headFeature,
    bodyFeature,
    clothing,
    accessory,
  } = config;

  // Sizing definitions
  const sizeClasses = isIcon
    ? 'w-full h-full'
    : {
        xs: 'w-7 h-7',
        sm: 'w-10 h-10',
        md: 'w-16 h-16',
        lg: 'w-48 h-48 sm:w-56 sm:h-56',
        xl: 'w-56 h-56 sm:w-64 sm:h-64',
      }[size];

  // Dynamic animation classes based on emotion
  const getEmotionAnimation = () => {
    if (isIcon) return '';
    switch (currentEmotion) {
      case 'konsentrert':
        return 'motion-safe:animate-pulse';
      case 'overrasket':
        return 'motion-safe:scale-105 transition-transform duration-200';
      case 'fortvilet':
        return 'motion-safe:animate-bounce';
      case 'sint':
        return 'motion-safe:animate-[wiggle_0.3s_ease-in-out_infinite]';
      case 'nervos':
        return 'motion-safe:animate-[wiggle_0.4s_ease-in-out_infinite]';
      case 'stolt':
        return 'motion-safe:scale-102 transition-transform';
      case 'glad':
      default:
        return 'transition-all duration-300';
    }
  };

  const viewBox = isIcon ? '24 12 152 152' : '0 0 200 200';

  return (
    <div className={`relative ${sizeClasses} shrink-0 select-none flex items-center justify-center ${getEmotionAnimation()} ${className}`}>
      <svg
        viewBox={viewBox}
        className={`w-full h-full drop-shadow-xl ${isIcon ? 'overflow-hidden' : ''}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <filter id={`glow-${baseType}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
          <linearGradient id={`grad-${baseType}`} x1="50" y1="30" x2="150" y2="180" gradientUnits="userSpaceOnUse">
            <stop stopColor={primaryColor} />
            <stop offset="1" stopColor="#0B132B" />
          </linearGradient>
        </defs>

        {/* 1. TABLE SHADOW / PLATFORM (not in icon mode) */}
        {!isIcon && (
          <ellipse cx="100" cy="188" rx="80" ry="9" fill="#020617" opacity="0.65" />
        )}

        {/* 2. BACK FEATURES (Wings, Cape, Tails, Back hair) */}
        {renderBackFeatures(baseType, bodyFeature, primaryColor, secondaryColor, accentColor)}

        {/* 3. BASE BODY SILHOUETTES */}
        {renderBaseBody(baseType, primaryColor, secondaryColor, accentColor, clothing)}

        {/* 4. CLOTHING OVERLAY (Cape / Hoodie / Chess vest / Collar) */}
        {renderClothing(clothing, accentColor, secondaryColor)}

        {/* 5. BASE HEAD SILHOUETTE */}
        {renderBaseHead(baseType, primaryColor, secondaryColor, accentColor)}

        {/* 6. HEAD FEATURES (Horns, Ears, Hair, Antenna) */}
        {renderHeadFeatures(baseType, headFeature, primaryColor, secondaryColor, accentColor)}

        {/* 7. EYES & BROWS (Morphing by emotion & eyeType) */}
        {renderEyesAndBrows(eyeType, currentEmotion, accentColor, primaryColor)}

        {/* 8. NOSE / SNOUT / BEAK */}
        {renderNoseAndMuzzle(baseType, secondaryColor, accentColor)}

        {/* 9. MOUTH & TEETH / EXPRESSION (Morphing by emotion) */}
        {renderMouth(mouthType, currentEmotion, accentColor)}

        {/* 10. ACCESSORIES (Crown, Shades, Medal, Bow tie) */}
        {renderAccessory(accessory, accentColor)}

        {/* 11. EMOTION FX OVERLAYS (Tears, Angry Steam, Confetti/Stars, Sweat Drops) */}
        {renderEmotionFx(currentEmotion)}

        {/* 12. NATURAL BLINK OVERLAY */}
        {isBlinking && (
          <g id="custom-blink-overlay" className="motion-safe:animate-in fade-in duration-75">
            <ellipse cx="84" cy="60" rx="9" ry="8" fill={baseType === 'robot' ? '#020617' : '#FED7AA'} opacity={baseType === 'robot' ? 0.95 : 0.85} />
            <ellipse cx="116" cy="60" rx="9" ry="8" fill={baseType === 'robot' ? '#020617' : '#FED7AA'} opacity={baseType === 'robot' ? 0.95 : 0.85} />
            <path d="M 76 61 Q 84 66 92 61" stroke={accentColor || '#334155'} strokeWidth="3" strokeLinecap="round" fill="none" />
            <path d="M 108 61 Q 116 66 124 61" stroke={accentColor || '#334155'} strokeWidth="3" strokeLinecap="round" fill="none" />
          </g>
        )}
      </svg>
    </div>
  );
};

// --- SUB-RENDERERS ---

function renderBackFeatures(
  baseType: FigureBaseType,
  bodyFeature: string,
  primaryColor: string,
  secondaryColor: string,
  accentColor: string
) {
  if (bodyFeature === 'wings_dragon' || baseType === 'mythical') {
    return (
      <g opacity="0.95">
        {/* Left Dragon Wing */}
        <path
          d="M 68 110 Q 15 70 20 30 Q 45 65 58 85 Q 52 50 68 38 Q 66 75 74 95 Z"
          fill={primaryColor}
          stroke="#0F172A"
          strokeWidth="2.5"
        />
        <path d="M 20 30 Q 42 65 68 110" stroke={secondaryColor} strokeWidth="2" strokeDasharray="3 3" fill="none" />
        {/* Right Dragon Wing */}
        <path
          d="M 132 110 Q 185 70 180 30 Q 155 65 142 85 Q 148 50 132 38 Q 134 75 126 95 Z"
          fill={primaryColor}
          stroke="#0F172A"
          strokeWidth="2.5"
        />
        <path d="M 180 30 Q 158 65 132 110" stroke={secondaryColor} strokeWidth="2" strokeDasharray="3 3" fill="none" />
        {/* Dragon Tail with Spade */}
        <path d="M 135 170 Q 175 175 170 145" stroke={primaryColor} strokeWidth="10" strokeLinecap="round" fill="none" />
        <polygon points="170,138 185,148 165,155" fill={secondaryColor} stroke="#0F172A" strokeWidth="1.5" />
      </g>
    );
  }

  if (bodyFeature === 'cotton_tail' || (baseType === 'rabbit' && bodyFeature !== 'none' && bodyFeature !== 'cape')) {
    return (
      <g>
        {/* Fluffy round bunny cotton tail on side */}
        <circle cx="146" cy="166" r="14" fill={secondaryColor} stroke="#831843" strokeWidth="2.5" />
        <circle cx="152" cy="160" r="8" fill={secondaryColor} />
        <circle cx="149" cy="172" r="7" fill={secondaryColor} />
      </g>
    );
  }

  if (bodyFeature === 'fluffy_tail' || baseType === 'wild_animal' || baseType === 'pet') {
    return (
      <g>
        {/* Bushy curled tail */}
        <path
          d="M 132 165 C 160 170 180 150 175 125 C 170 105 152 115 142 135"
          fill={primaryColor}
          stroke="#0F172A"
          strokeWidth="2.5"
        />
        {/* Tail tip */}
        <circle cx="172" cy="120" r="10" fill={secondaryColor} />
      </g>
    );
  }

  if (bodyFeature === 'thrusters' || baseType === 'robot') {
    return (
      <g opacity="0.9">
        {/* Left Cyber Pylon */}
        <rect x="42" y="125" width="14" height="38" rx="4" fill="#334155" stroke="#1E293B" strokeWidth="2" />
        <circle cx="49" cy="165" r="4" fill={accentColor} />
        {/* Right Cyber Pylon */}
        <rect x="144" y="125" width="14" height="38" rx="4" fill="#334155" stroke="#1E293B" strokeWidth="2" />
        <circle cx="151" cy="165" r="4" fill={accentColor} />
      </g>
    );
  }

  if (bodyFeature === 'cape') {
    return (
      <path
        d="M 65 110 L 35 185 L 165 185 L 135 110 Z"
        fill="#B91C1C"
        stroke="#7F1D1D"
        strokeWidth="2.5"
      />
    );
  }

  return null;
}

function renderBaseBody(
  baseType: FigureBaseType,
  primaryColor: string,
  secondaryColor: string,
  accentColor: string,
  clothing: string
) {
  switch (baseType) {
    case 'mythical':
      return (
        <g>
          {/* Stout reptilian/dragon torso */}
          <path
            d="M 64 112 C 50 135 52 175 62 188 C 75 192 125 192 138 188 C 148 175 150 135 136 112 Z"
            fill={primaryColor}
            stroke="#064E3B"
            strokeWidth="3"
          />
          {/* Belly scale ridges */}
          <path
            d="M 78 122 C 78 155 78 175 82 188 C 95 191 105 191 118 188 C 122 175 122 155 122 122 Z"
            fill={secondaryColor}
            stroke="#B45309"
            strokeWidth="2"
          />
          <line x1="80" y1="138" x2="120" y2="138" stroke="#B45309" strokeWidth="2" strokeLinecap="round" />
          <line x1="81" y1="154" x2="119" y2="154" stroke="#B45309" strokeWidth="2" strokeLinecap="round" />
          <line x1="83" y1="170" x2="117" y2="170" stroke="#B45309" strokeWidth="2" strokeLinecap="round" />
          {/* Dragon arms resting on chess table */}
          <path d="M 58 125 Q 38 152 56 182" stroke={primaryColor} strokeWidth="10" strokeLinecap="round" fill="none" />
          <path d="M 142 125 Q 162 152 144 182" stroke={primaryColor} strokeWidth="10" strokeLinecap="round" fill="none" />
          {/* Dragon claws */}
          <circle cx="56" cy="182" r="6" fill={secondaryColor} stroke="#064E3B" strokeWidth="2" />
          <circle cx="144" cy="182" r="6" fill={secondaryColor} stroke="#064E3B" strokeWidth="2" />
        </g>
      );

    case 'wild_animal':
      return (
        <g>
          {/* Broad athletic wild animal torso */}
          <path
            d="M 62 110 C 48 130 50 170 64 188 C 80 192 120 192 136 188 C 150 170 152 130 138 110 Z"
            fill={primaryColor}
            stroke="#7C2D12"
            strokeWidth="3"
          />
          {/* Fur chest mane */}
          <path
            d="M 80 112 C 80 140 74 165 100 178 C 126 165 120 140 120 112 Z"
            fill={secondaryColor}
          />
          {/* Paws */}
          <path d="M 58 122 Q 40 150 58 180" stroke={primaryColor} strokeWidth="9" strokeLinecap="round" fill="none" />
          <path d="M 142 122 Q 160 150 142 180" stroke={primaryColor} strokeWidth="9" strokeLinecap="round" fill="none" />
          <circle cx="58" cy="180" r="6.5" fill={secondaryColor} stroke="#7C2D12" strokeWidth="2" />
          <circle cx="142" cy="180" r="6.5" fill={secondaryColor} stroke="#7C2D12" strokeWidth="2" />
        </g>
      );

    case 'pet':
      return (
        <g>
          {/* Cute chubby rounded pet body */}
          <ellipse cx="100" cy="155" rx="42" ry="34" fill={primaryColor} stroke="#831843" strokeWidth="3" />
          {/* Soft tummy patch */}
          <ellipse cx="100" cy="158" rx="26" ry="22" fill={secondaryColor} />
          {/* Cute little front paws */}
          <ellipse cx="78" cy="180" rx="8" ry="6" fill={secondaryColor} stroke="#831843" strokeWidth="2" />
          <ellipse cx="122" cy="180" rx="8" ry="6" fill={secondaryColor} stroke="#831843" strokeWidth="2" />
        </g>
      );

    case 'rabbit':
      return (
        <g>
          {/* Plump pear-shaped rabbit body */}
          <path
            d="M 72 112 C 56 132 54 166 66 184 C 80 190 120 190 134 184 C 146 166 144 132 128 112 Z"
            fill={primaryColor}
            stroke="#831843"
            strokeWidth="3"
          />
          {/* Fluffy oval rabbit tummy */}
          <ellipse cx="100" cy="154" rx="24" ry="26" fill={secondaryColor} />
          {/* Big springy rabbit hind feet */}
          <ellipse cx="66" cy="184" rx="13" ry="7" fill={secondaryColor} stroke="#831843" strokeWidth="2.2" transform="rotate(-10 66 184)" />
          <circle cx="64" cy="184" r="2.5" fill="#F472B6" />
          <ellipse cx="134" cy="184" rx="13" ry="7" fill={secondaryColor} stroke="#831843" strokeWidth="2.2" transform="rotate(10 134 184)" />
          <circle cx="136" cy="184" r="2.5" fill="#F472B6" />
          {/* Front paws */}
          <ellipse cx="84" cy="152" rx="6.5" ry="9" fill={primaryColor} stroke="#831843" strokeWidth="2" />
          <ellipse cx="116" cy="152" rx="6.5" ry="9" fill={primaryColor} stroke="#831843" strokeWidth="2" />
        </g>
      );

    case 'robot':
      return (
        <g>
          {/* Angular cyber body */}
          <path
            d="M 66 114 L 134 114 C 144 114 150 124 148 136 L 142 180 C 141 186 136 190 130 190 L 70 190 C 64 190 59 186 58 180 L 52 136 C 50 124 56 114 66 114 Z"
            fill="#1E293B"
            stroke="#334155"
            strokeWidth="3"
          />
          {/* Glowing core plate */}
          <rect x="76" y="128" width="48" height="34" rx="8" fill="#020617" stroke={accentColor} strokeWidth="2" />
          <circle cx="100" cy="145" r="7" fill={accentColor} className="motion-safe:animate-pulse" />
          {/* Robot arms */}
          <path d="M 54 126 Q 38 150 56 182" stroke="#475569" strokeWidth="8" strokeLinecap="round" fill="none" />
          <path d="M 146 126 Q 162 150 144 182" stroke="#475569" strokeWidth="8" strokeLinecap="round" fill="none" />
          <circle cx="56" cy="182" r="6" fill="#64748B" stroke="#1E293B" strokeWidth="2" />
          <circle cx="144" cy="182" r="6" fill="#64748B" stroke="#1E293B" strokeWidth="2" />
        </g>
      );

    case 'human':
    default:
      return (
        <g>
          {/* Kid / hero torso */}
          <path
            d="M 68 112 C 55 130 58 170 66 188 C 80 191 120 191 134 188 C 142 170 145 130 132 112 Z"
            fill={primaryColor}
            stroke="#1E1B4B"
            strokeWidth="3"
          />
          {/* Chess piece crest on chest */}
          <circle cx="100" cy="145" r="10" fill={secondaryColor} stroke="#1E1B4B" strokeWidth="1.5" />
          <path d="M 97 148 L 103 148 L 101 141 L 99 141 Z" fill="#1E1B4B" />
          {/* Arms */}
          <path d="M 62 118 Q 44 148 60 180" stroke={primaryColor} strokeWidth="8" strokeLinecap="round" fill="none" />
          <path d="M 138 118 Q 156 148 140 180" stroke={primaryColor} strokeWidth="8" strokeLinecap="round" fill="none" />
          <circle cx="60" cy="180" r="6" fill="#FDE047" stroke="#1E1B4B" strokeWidth="1.5" />
          <circle cx="140" cy="180" r="6" fill="#FDE047" stroke="#1E1B4B" strokeWidth="1.5" />
        </g>
      );
  }
}

function renderClothing(clothing: string, accentColor: string, secondaryColor: string) {
  if (clothing === 'collar_bell') {
    return (
      <g>
        <path d="M 72 108 Q 100 120 128 108" stroke="#DC2626" strokeWidth="6" strokeLinecap="round" fill="none" />
        {/* Golden bell */}
        <circle cx="100" cy="118" r="6.5" fill="#FBBF24" stroke="#92400E" strokeWidth="1.5" />
        <circle cx="100" cy="120" r="1.5" fill="#92400E" />
      </g>
    );
  }

  if (clothing === 'royal_cape') {
    return (
      <g>
        <path d="M 70 106 Q 100 114 130 106" stroke="#FBBF24" strokeWidth="4" fill="none" />
        {/* Gem clasp */}
        <polygon points="100,104 105,110 100,116 95,110" fill={accentColor} stroke="#78350F" strokeWidth="1" />
      </g>
    );
  }

  if (clothing === 'chess_vest') {
    return (
      <g>
        <path d="M 75 114 L 88 178 L 112 178 L 125 114 Z" fill="#0F172A" stroke="#334155" strokeWidth="2" />
        {/* Golden buttons */}
        <circle cx="100" cy="132" r="2.5" fill="#FBBF24" />
        <circle cx="100" cy="148" r="2.5" fill="#FBBF24" />
        <circle cx="100" cy="164" r="2.5" fill="#FBBF24" />
      </g>
    );
  }

  if (clothing === 'hoodie') {
    return (
      <g>
        <path d="M 74 106 Q 100 124 126 106 L 120 122 Q 100 134 80 122 Z" fill="#312E81" stroke="#1E1B4B" strokeWidth="2" />
        {/* Hoodie strings */}
        <line x1="93" y1="120" x2="93" y2="140" stroke="#F8FAFC" strokeWidth="2" strokeLinecap="round" />
        <line x1="107" y1="120" x2="107" y2="140" stroke="#F8FAFC" strokeWidth="2" strokeLinecap="round" />
      </g>
    );
  }

  return null;
}

function renderBaseHead(
  baseType: FigureBaseType,
  primaryColor: string,
  secondaryColor: string,
  accentColor: string
) {
  switch (baseType) {
    case 'mythical':
      return (
        <g>
          {/* Dragon head - strong jaw, snout shape */}
          <path
            d="M 64 45 C 64 25 136 25 136 45 C 142 62 144 88 132 98 C 118 106 82 106 68 98 C 56 88 58 62 64 45 Z"
            fill={primaryColor}
            stroke="#064E3B"
            strokeWidth="3.5"
          />
          {/* Snout bridge */}
          <path d="M 82 72 Q 100 78 118 72 L 114 96 Q 100 102 86 96 Z" fill={secondaryColor} opacity="0.8" />
        </g>
      );

    case 'wild_animal':
      return (
        <g>
          {/* Wild animal cheek tufts & round head */}
          <path
            d="M 66 38 C 54 50 48 68 56 82 C 60 88 56 94 68 98 C 82 104 118 104 132 98 C 144 94 140 88 144 82 C 152 68 146 50 134 38 C 120 28 80 28 66 38 Z"
            fill={primaryColor}
            stroke="#7C2D12"
            strokeWidth="3.5"
          />
          {/* Cheek fur tufts (white/light) */}
          <polygon points="56,76 46,84 58,88" fill={secondaryColor} />
          <polygon points="144,76 154,84 142,88" fill={secondaryColor} />
          {/* Muzzle zone */}
          <ellipse cx="100" cy="80" rx="18" ry="14" fill={secondaryColor} />
        </g>
      );

    case 'pet':
      return (
        <g>
          {/* Cute ultra-round pet head */}
          <circle cx="100" cy="64" r="38" fill={primaryColor} stroke="#831843" strokeWidth="3.5" />
          {/* Soft cheek muzzle */}
          <ellipse cx="92" cy="74" rx="10" ry="8" fill={secondaryColor} />
          <ellipse cx="108" cy="74" rx="10" ry="8" fill={secondaryColor} />
        </g>
      );

    case 'rabbit':
      return (
        <g>
          {/* Pear-shaped rabbit head with chubby cheeks */}
          <path
            d="M 70 42 C 62 54 54 68 58 82 C 62 96 80 102 100 102 C 120 102 138 96 142 82 C 146 68 138 54 130 42 C 118 30 82 30 70 42 Z"
            fill={primaryColor}
            stroke="#831843"
            strokeWidth="3.5"
          />
          {/* Fluffy rabbit whisker-cheeks */}
          <ellipse cx="90" cy="75" rx="12" ry="9" fill={secondaryColor} />
          <ellipse cx="110" cy="75" rx="12" ry="9" fill={secondaryColor} />
        </g>
      );

    case 'robot':
      return (
        <g>
          {/* Cyber robot head shell */}
          <rect x="58" y="32" width="84" height="72" rx="18" fill="#1E293B" stroke="#334155" strokeWidth="3.5" />
          {/* Visor screen */}
          <rect x="66" y="44" width="68" height="40" rx="10" fill="#020617" stroke={accentColor} strokeWidth="2" />
        </g>
      );

    case 'human':
    default:
      return (
        <g>
          {/* Child face oval */}
          <ellipse cx="100" cy="65" rx="36" ry="38" fill="#FED7AA" stroke="#9A3412" strokeWidth="3" />
          {/* Cute ears */}
          <circle cx="62" cy="68" r="7" fill="#FED7AA" stroke="#9A3412" strokeWidth="2" />
          <circle cx="138" cy="68" r="7" fill="#FED7AA" stroke="#9A3412" strokeWidth="2" />
        </g>
      );
  }
}

function renderHeadFeatures(
  baseType: FigureBaseType,
  headFeature: string,
  primaryColor: string,
  secondaryColor: string,
  accentColor: string
) {
  // 1. Dragon Horns
  if (headFeature === 'horns_dragon' || (baseType === 'mythical' && headFeature !== 'none')) {
    return (
      <g>
        {/* Left horn curved outward */}
        <path
          d="M 70 38 Q 45 10 32 15 Q 52 28 65 42"
          fill={accentColor}
          stroke="#78350F"
          strokeWidth="2.5"
        />
        {/* Right horn curved outward */}
        <path
          d="M 130 38 Q 155 10 168 15 Q 148 28 135 42"
          fill={accentColor}
          stroke="#78350F"
          strokeWidth="2.5"
        />
      </g>
    );
  }

  // 2. Predator / Cat / Fox Ears
  if (headFeature === 'ears_predator' || headFeature === 'ears_cat') {
    return (
      <g>
        {/* Left pointed ear */}
        <polygon points="62,42 50,14 78,32" fill={primaryColor} stroke="#7C2D12" strokeWidth="2.5" />
        <polygon points="62,38 54,20 74,32" fill={secondaryColor} />
        {/* Right pointed ear */}
        <polygon points="138,42 150,14 122,32" fill={primaryColor} stroke="#7C2D12" strokeWidth="2.5" />
        <polygon points="138,38 146,20 126,32" fill={secondaryColor} />
      </g>
    );
  }

  // 3. Floppy Dog Ears
  if (headFeature === 'ears_floppy') {
    return (
      <g>
        <path
          d="M 64 42 C 45 45 38 75 48 95 C 55 98 62 88 64 68 Z"
          fill={primaryColor}
          stroke="#831843"
          strokeWidth="2.5"
        />
        <path
          d="M 136 42 C 155 45 162 75 152 95 C 145 98 138 88 136 68 Z"
          fill={primaryColor}
          stroke="#831843"
          strokeWidth="2.5"
        />
      </g>
    );
  }

  // 4. Bunny Ears (Tall upright, one bent, or lop)
  if (headFeature === 'ears_one_bent' || (baseType === 'rabbit' && (!headFeature || headFeature === 'ears_one_bent'))) {
    return (
      <g>
        {/* Left upright bunny ear */}
        <path
          d="M 74 38 C 66 8 72 -4 82 4 C 90 12 88 28 86 38 Z"
          fill={primaryColor}
          stroke="#831843"
          strokeWidth="2.8"
        />
        <path d="M 77 34 C 72 14 75 6 81 10 C 85 16 84 26 83 34 Z" fill="#F9A8D4" />

        {/* Right playfully bent bunny ear */}
        <path
          d="M 114 38 C 116 18 124 8 136 10 C 148 12 154 24 146 28 C 138 30 132 22 126 24 C 124 28 124 34 124 38 Z"
          fill={primaryColor}
          stroke="#831843"
          strokeWidth="2.8"
        />
        <path d="M 118 35 C 120 22 126 14 136 16 C 142 18 144 22 140 24 C 134 24 128 20 122 35 Z" fill="#F9A8D4" />
      </g>
    );
  }

  if (headFeature === 'bunny_lop') {
    return (
      <g>
        {/* Long soft lop rabbit ears hanging down */}
        <path
          d="M 66 44 C 44 46 36 78 46 104 C 54 108 62 96 64 70 Z"
          fill={primaryColor}
          stroke="#831843"
          strokeWidth="2.8"
        />
        <path d="M 60 54 C 48 58 44 80 50 96 C 55 98 58 88 60 70 Z" fill="#F9A8D4" />
        <path
          d="M 134 44 C 156 46 164 78 154 104 C 146 108 138 96 136 70 Z"
          fill={primaryColor}
          stroke="#831843"
          strokeWidth="2.8"
        />
        <path d="M 140 54 C 152 58 156 80 150 96 C 145 98 142 88 140 70 Z" fill="#F9A8D4" />
      </g>
    );
  }

  if (headFeature === 'bunny_ears') {
    return (
      <g>
        <ellipse cx="78" cy="20" rx="10" ry="25" fill={primaryColor} stroke="#831843" strokeWidth="2.8" transform="rotate(-6 78 20)" />
        <ellipse cx="78" cy="21" rx="5" ry="18" fill="#F9A8D4" transform="rotate(-6 78 21)" />
        <ellipse cx="122" cy="20" rx="10" ry="25" fill={primaryColor} stroke="#831843" strokeWidth="2.8" transform="rotate(6 122 20)" />
        <ellipse cx="122" cy="21" rx="5" ry="18" fill="#F9A8D4" transform="rotate(6 122 21)" />
      </g>
    );
  }

  // 5. Robot Antenna
  if (headFeature === 'antenna_radar' || (baseType === 'robot' && headFeature !== 'none')) {
    return (
      <g>
        <line x1="100" y1="32" x2="100" y2="12" stroke="#94A3B8" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="100" cy="10" r="6" fill={accentColor} className="motion-safe:animate-ping" />
        <circle cx="100" cy="10" r="5" fill={accentColor} />
        {/* Head bolts */}
        <rect x="52" y="55" width="6" height="18" rx="3" fill="#475569" stroke="#1E293B" strokeWidth="1.5" />
        <rect x="142" y="55" width="6" height="18" rx="3" fill="#475569" stroke="#1E293B" strokeWidth="1.5" />
      </g>
    );
  }

  // 6. Spiky Human Hair
  if (headFeature === 'hair_spiky' || (baseType === 'human' && headFeature !== 'none')) {
    return (
      <g>
        <path
          d="M 64 50 Q 56 30 68 22 Q 80 12 95 18 Q 105 10 118 16 Q 135 15 138 32 Q 146 38 138 52"
          fill={primaryColor}
          stroke="#1E1B4B"
          strokeWidth="3"
        />
        {/* Hair bangs */}
        <polygon points="76,42 84,52 88,40" fill={primaryColor} />
        <polygon points="94,40 102,52 108,38" fill={primaryColor} />
        <polygon points="112,40 120,50 126,38" fill={primaryColor} />
      </g>
    );
  }

  return null;
}

function renderEyesAndBrows(
  eyeType: string,
  emotion: BuilderEmotion,
  accentColor: string,
  primaryColor: string
) {
  // BROWS BY EMOTION
  const renderBrows = () => {
    switch (emotion) {
      case 'sint': // Angry V-brows
        return (
          <g>
            <line x1="72" y1="46" x2="88" y2="52" stroke="#EF4444" strokeWidth="4" strokeLinecap="round" />
            <line x1="128" y1="46" x2="112" y2="52" stroke="#EF4444" strokeWidth="4" strokeLinecap="round" />
          </g>
        );
      case 'konsentrert': // Sharp focused slanted brows
        return (
          <g>
            <line x1="74" y1="48" x2="88" y2="52" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
            <line x1="126" y1="48" x2="112" y2="52" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
          </g>
        );
      case 'fortvilet': // Drooping sad brows
        return (
          <g>
            <line x1="74" y1="52" x2="88" y2="47" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" />
            <line x1="126" y1="52" x2="112" y2="47" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" />
          </g>
        );
      case 'nervos': // Wavy / concerned brows
        return (
          <g>
            <path d="M 74 48 Q 80 45 88 49" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" fill="none" />
            <path d="M 126 48 Q 120 45 112 49" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" fill="none" />
          </g>
        );
      case 'overrasket': // High arched raised brows
        return (
          <g>
            <path d="M 74 44 Q 82 38 90 44" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" fill="none" />
            <path d="M 126 44 Q 118 38 110 44" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" fill="none" />
          </g>
        );
      case 'stolt': // Arched confident brows
      case 'glad':
      default:
        return (
          <g>
            <path d="M 75 48 Q 82 44 90 48" stroke="#334155" strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <path d="M 125 48 Q 118 44 110 48" stroke="#334155" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          </g>
        );
    }
  };

  // EYES BY EMOTION & TYPE
  const renderEyeBalls = () => {
    // 1. Proud: Happy smiling squint arcs
    if (emotion === 'stolt') {
      return (
        <g>
          <path d="M 76 60 Q 84 52 92 60" stroke={accentColor} strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M 108 60 Q 116 52 124 60" stroke={accentColor} strokeWidth="4" strokeLinecap="round" fill="none" />
          {/* Sparkle glint on right eye */}
          <polygon points="122,50 125,53 122,56 119,53" fill="#FBBF24" />
        </g>
      );
    }

    // 2. Surprised: Giant circular wide open eyes
    if (emotion === 'overrasket') {
      return (
        <g>
          <circle cx="82" cy="58" r="8.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2" />
          <circle cx="82" cy="58" r="3.5" fill={accentColor} />
          <circle cx="118" cy="58" r="8.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2" />
          <circle cx="118" cy="58" r="3.5" fill={accentColor} />
        </g>
      );
    }

    // 3. Fortvilet: Tearful glistening eyes
    if (emotion === 'fortvilet') {
      return (
        <g>
          <circle cx="82" cy="62" r="7" fill="#1E293B" />
          <circle cx="83" cy="60" r="3" fill="#38BDF8" />
          <circle cx="118" cy="62" r="7" fill="#1E293B" />
          <circle cx="117" cy="60" r="3" fill="#38BDF8" />
        </g>
      );
    }

    // 4. Digital Screen Eyes (if robot or digital)
    if (eyeType === 'digital_screen') {
      return (
        <g>
          <rect x="76" y="54" width="12" height="10" rx="3" fill={accentColor} />
          <rect x="112" y="54" width="12" height="10" rx="3" fill={accentColor} />
        </g>
      );
    }

    // 5. Default Friendly anime/sparkle eyes
    return (
      <g>
        <circle cx="82" cy="58" r="7" fill="#0F172A" />
        <circle cx="82" cy="58" r="5" fill={accentColor} />
        <circle cx="84" cy="56" r="2" fill="#FFFFFF" />
        <circle cx="80" cy="60" r="1" fill="#FFFFFF" />

        <circle cx="118" cy="58" r="7" fill="#0F172A" />
        <circle cx="118" cy="58" r="5" fill={accentColor} />
        <circle cx="120" cy="56" r="2" fill="#FFFFFF" />
        <circle cx="116" cy="60" r="1" fill="#FFFFFF" />
      </g>
    );
  };

  return (
    <g>
      {renderBrows()}
      {renderEyeBalls()}
    </g>
  );
}

function renderNoseAndMuzzle(baseType: FigureBaseType, secondaryColor: string, accentColor: string) {
  if (baseType === 'robot') {
    // Sensor dot / digital grill
    return (
      <g opacity="0.8">
        <line x1="96" y1="68" x2="104" y2="68" stroke={accentColor} strokeWidth="2" strokeLinecap="round" />
      </g>
    );
  }

  if (baseType === 'mythical') {
    // Twin reptilian nostrils
    return (
      <g>
        <ellipse cx="94" cy="74" rx="2" ry="3" fill="#064E3B" />
        <ellipse cx="106" cy="74" rx="2" ry="3" fill="#064E3B" />
      </g>
    );
  }

  if (baseType === 'rabbit') {
    // Pink twitching bunny nose + long whiskers
    return (
      <g>
        <polygon points="94,69 106,69 100,76" fill="#F43F5E" stroke="#881337" strokeWidth="1" />
        <line x1="100" y1="76" x2="100" y2="80" stroke="#881337" strokeWidth="2" strokeLinecap="round" />
        {/* Bunny whiskers */}
        <line x1="74" y1="73" x2="50" y2="69" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="74" y1="77" x2="50" y2="79" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="126" y1="73" x2="150" y2="69" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="126" y1="77" x2="150" y2="79" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    );
  }

  if (baseType === 'wild_animal' || baseType === 'pet') {
    // Heart/triangle button nose
    return (
      <g>
        <polygon points="94,70 106,70 100,77" fill="#1E293B" />
        {/* Subtle whiskers */}
        <line x1="72" y1="74" x2="56" y2="72" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="72" y1="77" x2="56" y2="80" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="128" y1="74" x2="144" y2="72" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="128" y1="77" x2="144" y2="80" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
      </g>
    );
  }

  // Human button nose
  return (
    <circle cx="100" cy="68" r="2.5" fill="#FB923C" />
  );
}

function renderMouth(mouthType: string, emotion: BuilderEmotion, accentColor: string) {
  const renderBunnyTeeth = () =>
    mouthType === 'bunny_teeth' ? (
      <g>
        <rect x="95" y="79" width="5" height="7" rx="1.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.2" />
        <rect x="100" y="79" width="5" height="7" rx="1.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.2" />
      </g>
    ) : null;

  switch (emotion) {
    case 'glad':
      return (
        <g>
          {/* Big happy open smile with tongue */}
          <path d="M 88 78 Q 100 94 112 78 Z" fill="#991B1B" stroke="#0F172A" strokeWidth="2.5" />
          <path d="M 94 88 Q 100 84 106 88" fill="#F43F5E" />
          {/* Cute fang if fangs */}
          {mouthType === 'fangs' && (
            <polygon points="92,78 96,84 98,78" fill="#FFFFFF" />
          )}
          {renderBunnyTeeth()}
        </g>
      );

    case 'stolt':
      return (
        <g>
          <path d="M 90 77 Q 100 86 110 77" stroke="#10B981" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          {renderBunnyTeeth()}
        </g>
      );

    case 'konsentrert':
      return (
        <line x1="93" y1="80" x2="107" y2="80" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
      );

    case 'overrasket':
      return (
        <circle cx="100" cy="83" r="6" fill="#020617" stroke="#38BDF8" strokeWidth="2.5" />
      );

    case 'fortvilet':
      return (
        <path d="M 88 86 Q 100 75 112 86" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" fill="none" />
      );

    case 'sint':
      return (
        <g>
          {/* Grumpy zigzag mouth */}
          <path d="M 88 84 L 94 81 L 100 85 L 106 81 L 112 84" stroke="#EF4444" strokeWidth="3" strokeLinecap="round" fill="none" />
        </g>
      );

    case 'nervos':
      return (
        <path d="M 90 82 Q 95 78 100 82 Q 105 86 110 82" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" fill="none" />
      );

    default:
      return (
        <path d="M 92 78 Q 100 84 108 78" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      );
  }
}

function renderAccessory(accessory: string, accentColor: string) {
  if (accessory === 'chess_crown') {
    return (
      <g>
        <path d="M 80 34 L 86 18 L 100 26 L 114 18 L 120 34 Z" fill="#FBBF24" stroke="#78350F" strokeWidth="2" />
        <circle cx="86" cy="17" r="2.5" fill="#EF4444" />
        <circle cx="100" cy="25" r="3" fill="#3B82F6" />
        <circle cx="114" cy="17" r="2.5" fill="#10B981" />
      </g>
    );
  }

  if (accessory === 'cool_shades') {
    return (
      <g>
        <rect x="74" y="52" width="22" height="14" rx="4" fill="#0F172A" stroke="#475569" strokeWidth="1.5" />
        <rect x="104" y="52" width="22" height="14" rx="4" fill="#0F172A" stroke="#475569" strokeWidth="1.5" />
        <line x1="96" y1="58" x2="104" y2="58" stroke="#475569" strokeWidth="2" />
        {/* Cool glint */}
        <line x1="77" y1="55" x2="84" y2="62" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="107" y1="55" x2="114" y2="62" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
      </g>
    );
  }

  if (accessory === 'gold_medal') {
    return (
      <g>
        <line x1="92" y1="110" x2="100" y2="124" stroke="#3B82F6" strokeWidth="2" />
        <line x1="108" y1="110" x2="100" y2="124" stroke="#EF4444" strokeWidth="2" />
        <circle cx="100" cy="126" r="6" fill="#FBBF24" stroke="#78350F" strokeWidth="1.5" />
        {/* Star */}
        <polygon points="100,123 101.5,125.5 104,125.5 102,127 103,129.5 100,128 97,129.5 98,127 96,125.5 98.5,125.5" fill="#78350F" />
      </g>
    );
  }

  if (accessory === 'bow_tie') {
    return (
      <g>
        <polygon points="90,112 100,116 90,120" fill="#EF4444" stroke="#991B1B" strokeWidth="1" />
        <polygon points="110,112 100,116 110,120" fill="#EF4444" stroke="#991B1B" strokeWidth="1" />
        <circle cx="100" cy="116" r="3" fill="#DC2626" />
      </g>
    );
  }

  return null;
}

function renderEmotionFx(emotion: BuilderEmotion) {
  // Crying tears
  if (emotion === 'fortvilet') {
    return (
      <g className="motion-safe:animate-bounce">
        <ellipse cx="74" cy="74" rx="2.5" ry="4" fill="#38BDF8" />
        <ellipse cx="126" cy="74" rx="2.5" ry="4" fill="#38BDF8" />
      </g>
    );
  }

  // Comical Steam from ears & red blush
  if (emotion === 'sint') {
    return (
      <g>
        {/* Red puffed angry cheeks */}
        <circle cx="70" cy="72" r="5" fill="#EF4444" opacity="0.6" className="motion-safe:animate-pulse" />
        <circle cx="130" cy="72" r="5" fill="#EF4444" opacity="0.6" className="motion-safe:animate-pulse" />
        {/* Steam puffs */}
        <g className="motion-safe:animate-pulse opacity-85">
          <circle cx="48" cy="38" r="4" fill="#E2E8F0" />
          <circle cx="42" cy="30" r="3" fill="#CBD5E1" />
          <circle cx="152" cy="38" r="4" fill="#E2E8F0" />
          <circle cx="158" cy="30" r="3" fill="#CBD5E1" />
        </g>
      </g>
    );
  }

  // Sweat bead
  if (emotion === 'nervos') {
    return (
      <ellipse cx="130" cy="48" rx="2.5" ry="4" fill="#38BDF8" className="motion-safe:animate-pulse" />
    );
  }

  // Cheerful blush
  if (emotion === 'glad' || emotion === 'stolt') {
    return (
      <g>
        <ellipse cx="72" cy="70" rx="3.5" ry="2" fill="#F43F5E" opacity="0.35" />
        <ellipse cx="128" cy="70" rx="3.5" ry="2" fill="#F43F5E" opacity="0.35" />
      </g>
    );
  }

  return null;
}
