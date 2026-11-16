import React from 'react';
import { CustomFigureConfig, BuilderEmotion } from '../../types/customBot';
import { BotEmotion } from '../../types/emotion';

interface DragonGameCharacterProps {
  config: CustomFigureConfig;
  emotion?: BuilderEmotion | BotEmotion;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  isIcon?: boolean;
  isBlinking?: boolean;
}

// Utility to lighten or darken a hex color for dynamic depth gradients
function adjustHex(hex: string, percent: number): string {
  if (!hex || !hex.startsWith('#')) return hex || '#10B981';
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  const num = parseInt(clean, 16);
  if (isNaN(num)) return hex;
  const r = Math.min(255, Math.max(0, (num >> 16) + Math.round(255 * (percent / 100))));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + Math.round(255 * (percent / 100))));
  const b = Math.min(255, Math.max(0, (num & 0x0000ff) + Math.round(255 * (percent / 100))));
  return `#${(0x1000000 + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

// Normalize any bot game emotion to the 7 builder emotions
function normalizeDragonEmotion(e: BuilderEmotion | BotEmotion = 'glad'): BuilderEmotion {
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

export const DragonGameCharacter: React.FC<DragonGameCharacterProps> = ({
  config,
  emotion = 'glad',
  size = 'lg',
  className = '',
  isIcon = false,
  isBlinking = false,
}) => {
  const currentEmotion = normalizeDragonEmotion(emotion);
  const {
    primaryColor = '#10B981',
    secondaryColor = '#FDE047',
    accentColor = '#F59E0B',
    eyeType = 'fierce_glow',
    mouthType = 'fangs',
    headFeature = 'horns_dragon',
    bodyFeature = 'wings_dragon',
    clothing = 'royal_cape',
    accessory = 'chess_crown',
  } = config;

  // Compute rich volumetric lighting colors
  const primaryLight = adjustHex(primaryColor, 32);
  const primaryMid = primaryColor;
  const primaryDark = adjustHex(primaryColor, -36);
  const primaryDeep = adjustHex(primaryColor, -55);

  const secondaryLight = adjustHex(secondaryColor, 30);
  const secondaryMid = secondaryColor;
  const secondaryDark = adjustHex(secondaryColor, -32);

  const accentLight = adjustHex(accentColor, 35);
  const accentDark = adjustHex(accentColor, -30);

  // Sizing definitions
  const sizeClasses = isIcon
    ? 'w-full h-full'
    : {
        xs: 'w-7 h-7',
        sm: 'w-10 h-10',
        md: 'w-16 h-16 sm:w-20 sm:h-20',
        lg: 'w-48 h-48 sm:w-56 sm:h-56',
        xl: 'w-56 h-56 sm:w-64 sm:h-64 lg:w-72 lg:h-72',
      }[size];

  // Dynamic animation classes respecting prefers-reduced-motion
  const getEmotionAnimation = () => {
    if (isIcon) return '';
    switch (currentEmotion) {
      case 'konsentrert':
        return 'motion-safe:animate-[pulse_3s_ease-in-out_infinite]';
      case 'overrasket':
        return 'motion-safe:scale-105 transition-transform duration-200';
      case 'fortvilet':
        return 'motion-safe:animate-[bounce_1.6s_ease-in-out_infinite]';
      case 'sint':
        return 'motion-safe:animate-[wiggle_0.4s_ease-in-out_infinite]';
      case 'nervos':
        return 'motion-safe:animate-[pulse_1.2s_ease-in-out_infinite]';
      case 'stolt':
        return 'motion-safe:scale-102 transition-transform';
      case 'glad':
      default:
        return 'motion-safe:animate-[float_4s_ease-in-out_infinite]';
    }
  };

  const viewBox = isIcon ? '22 10 156 156' : '0 0 200 200';

  return (
    <div
      className={`relative ${sizeClasses} shrink-0 select-none flex items-center justify-center ${getEmotionAnimation()} ${className}`}
    >
      <svg
        viewBox={viewBox}
        className={`w-full h-full drop-shadow-2xl ${isIcon ? 'overflow-hidden' : 'overflow-visible'}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Volumetric Dragon Body Gradient */}
          <radialGradient id="dragonSkin" cx="45%" cy="35%" r="65%">
            <stop offset="0%" stopColor={primaryLight} />
            <stop offset="55%" stopColor={primaryMid} />
            <stop offset="100%" stopColor={primaryDark} />
          </radialGradient>

          {/* Dragon Head Gradient */}
          <radialGradient id="dragonHeadGrad" cx="50%" cy="30%" r="65%">
            <stop offset="0%" stopColor={primaryLight} />
            <stop offset="60%" stopColor={primaryMid} />
            <stop offset="100%" stopColor={primaryDeep} />
          </radialGradient>

          {/* Layered Belly Scales Gradient */}
          <linearGradient id="dragonBellyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={secondaryLight} />
            <stop offset="70%" stopColor={secondaryMid} />
            <stop offset="100%" stopColor={secondaryDark} />
          </linearGradient>

          {/* Dragon Wing Membrane Gradient */}
          <linearGradient id="dragonWingMembrane" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor={secondaryLight} stopOpacity="0.95" />
            <stop offset="60%" stopColor={secondaryMid} stopOpacity="0.85" />
            <stop offset="100%" stopColor={secondaryDark} stopOpacity="0.9" />
          </linearGradient>

          {/* Dragon Horns Gradient */}
          <linearGradient id="dragonHornGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={accentLight} />
            <stop offset="50%" stopColor={accentColor} />
            <stop offset="100%" stopColor={accentDark} />
          </linearGradient>

          {/* Soft Shadow for Scales and Horns */}
          <filter id="dragonSoftShadow" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="3" stdDeviation="3.5" floodColor="#020617" floodOpacity="0.45" />
          </filter>

          {/* Magical Eye & Fire Glow Filter */}
          <filter id="dragonMagicGlow" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* ============================================================== */}
        {/* 1. TABLE SHADOW PLATFORM (Only in full view)                   */}
        {/* ============================================================== */}
        {!isIcon && (
          <ellipse cx="100" cy="188" rx="82" ry="9" fill="#020617" opacity="0.68" />
        )}

        {/* ============================================================== */}
        {/* 2. BACK ELEMENTS: WINGS, TAIL, DORSAL CREST                    */}
        {/* ============================================================== */}

        {/* DRAGON WINGS (Organic bone struts, claw joints & translucent webbing) */}
        {(bodyFeature === 'wings_dragon' || bodyFeature === 'none' || !bodyFeature) && (
          <g id="dragon-wings" filter="url(#dragonSoftShadow)">
            {/* --- LEFT WING --- */}
            <g className={currentEmotion === 'overrasket' ? 'motion-safe:animate-[pulse_1.5s_infinite]' : ''}>
              {/* Leathery Membrane Folds */}
              <path
                d="M 64 114 Q 10 74 16 28 Q 38 60 52 80 Q 44 44 58 36 Q 58 72 68 94 Z"
                fill="url(#dragonWingMembrane)"
                stroke={primaryDeep}
                strokeWidth="2.5"
              />
              <path
                d="M 28 42 Q 44 65 62 104"
                stroke={secondaryDark}
                strokeWidth="2"
                strokeDasharray="2 3"
                opacity="0.8"
              />
              <path
                d="M 44 32 Q 54 60 66 100"
                stroke={secondaryDark}
                strokeWidth="2"
                strokeDasharray="2 3"
                opacity="0.8"
              />
              {/* Upper Main Bone Arm */}
              <path
                d="M 66 112 Q 22 72 16 26"
                stroke="url(#dragonSkin)"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 66 112 Q 22 72 16 26"
                stroke={primaryDeep}
                strokeWidth="1.8"
                strokeLinecap="round"
                fill="none"
              />
              {/* Left Wing Thumb Spur */}
              <polygon points="16,24 10,21 17,29" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
              {/* Highlight Ridge on Bone */}
              <path d="M 62 108 Q 24 72 18 30" stroke={primaryLight} strokeWidth="1.5" strokeLinecap="round" fill="none" opacity="0.75" />
            </g>

            {/* --- RIGHT WING --- */}
            <g className={currentEmotion === 'overrasket' ? 'motion-safe:animate-[pulse_1.5s_infinite]' : ''}>
              {/* Leathery Membrane Folds */}
              <path
                d="M 136 114 Q 190 74 184 28 Q 162 60 148 80 Q 156 44 142 36 Q 142 72 132 94 Z"
                fill="url(#dragonWingMembrane)"
                stroke={primaryDeep}
                strokeWidth="2.5"
              />
              <path
                d="M 172 42 Q 156 65 138 104"
                stroke={secondaryDark}
                strokeWidth="2"
                strokeDasharray="2 3"
                opacity="0.8"
              />
              <path
                d="M 156 32 Q 146 60 134 100"
                stroke={secondaryDark}
                strokeWidth="2"
                strokeDasharray="2 3"
                opacity="0.8"
              />
              {/* Upper Main Bone Arm */}
              <path
                d="M 134 112 Q 178 72 184 26"
                stroke="url(#dragonSkin)"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 134 112 Q 178 72 184 26"
                stroke={primaryDeep}
                strokeWidth="1.8"
                strokeLinecap="round"
                fill="none"
              />
              {/* Right Wing Thumb Spur */}
              <polygon points="184,24 190,21 183,29" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
              {/* Highlight Ridge on Bone */}
              <path d="M 138 108 Q 176 72 182 30" stroke={primaryLight} strokeWidth="1.5" strokeLinecap="round" fill="none" opacity="0.75" />
            </g>
          </g>
        )}

        {/* DRAGON TAIL WITH SPADE (Curving gracefully to the right) */}
        {(bodyFeature === 'tail_dragon' || bodyFeature === 'wings_dragon' || !bodyFeature) && (
          <g id="dragon-tail" filter="url(#dragonSoftShadow)">
            {/* Muscular Curved Reptilian Tail */}
            <path
              d="M 132 165 C 165 174 190 162 182 136 C 176 122 162 128 152 142"
              stroke="url(#dragonSkin)"
              strokeWidth="13"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M 132 165 C 165 174 190 162 182 136 C 176 122 162 128 152 142"
              stroke={primaryDeep}
              strokeWidth="2.2"
              strokeLinecap="round"
              fill="none"
            />
            {/* Tail Dorsal Ridges */}
            <polygon points="172,130 178,122 175,134" fill={accentLight} stroke={primaryDeep} strokeWidth="1" />
            <polygon points="181,142 189,136 182,146" fill={accentLight} stroke={primaryDeep} strokeWidth="1" />
            {/* Diamond Flame Spearhead Tail Tip */}
            <path
              d="M 178 126 L 194 120 L 186 138 L 176 132 Z"
              fill="url(#dragonHornGrad)"
              stroke={primaryDeep}
              strokeWidth="1.8"
            />
            {/* Golden Specular Highlight */}
            <path d="M 179 127 L 191 122" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity="0.6" />
          </g>
        )}

        {/* CAPE OVERLAY (if selected) */}
        {bodyFeature === 'cape' && (
          <g id="dragon-cape" filter="url(#dragonSoftShadow)">
            <path
              d="M 64 112 L 28 184 L 172 184 L 136 112 Z"
              fill="#B91C1C"
              stroke="#7F1D1D"
              strokeWidth="3"
            />
            <path d="M 38 184 Q 100 170 162 184" stroke="#FBBF24" strokeWidth="3" fill="none" />
          </g>
        )}

        {/* ============================================================== */}
        {/* 3. SCULPTED DRAGON TORSO & BELLY SCALES                        */}
        {/* ============================================================== */}
        <g id="dragon-torso" filter="url(#dragonSoftShadow)">
          {/* Main Organic Torso */}
          <path
            d="M 64 110 C 46 132 48 174 60 188 C 76 193 124 193 140 188 C 152 174 154 132 136 110 Z"
            fill="url(#dragonSkin)"
            stroke={primaryDeep}
            strokeWidth="3.5"
          />

          {/* Left & Right Torso Rim Highlights (3D depth) */}
          <path
            d="M 52 136 C 50 156 54 175 62 186"
            stroke={primaryLight}
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
            opacity="0.65"
          />
          <path
            d="M 148 136 C 150 156 146 175 138 186"
            stroke={primaryDark}
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
            opacity="0.75"
          />

          {/* LAYERED BELLY SCALES (Gastrosteges: 5 dimensional overlapping segments) */}
          <g id="dragon-belly-plates">
            {/* Belly Base Shape */}
            <path
              d="M 76 116 C 76 148 76 175 80 188 C 94 191 106 191 120 188 C 124 175 124 148 124 116 Z"
              fill="url(#dragonBellyGrad)"
              stroke={primaryDeep}
              strokeWidth="2"
            />

            {/* Individual Overlapping Segment Arcs with Bevel Highlights */}
            {/* Plate 1 */}
            <path d="M 78 130 Q 100 137 122 130" stroke={secondaryDark} strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <path d="M 80 128 Q 100 134 120 128" stroke={secondaryLight} strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.8" />

            {/* Plate 2 */}
            <path d="M 78 145 Q 100 152 122 145" stroke={secondaryDark} strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <path d="M 80 143 Q 100 149 120 143" stroke={secondaryLight} strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.8" />

            {/* Plate 3 */}
            <path d="M 79 160 Q 100 167 121 160" stroke={secondaryDark} strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <path d="M 81 158 Q 100 164 119 158" stroke={secondaryLight} strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.8" />

            {/* Plate 4 */}
            <path d="M 81 174 Q 100 180 119 174" stroke={secondaryDark} strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <path d="M 83 172 Q 100 177 117 172" stroke={secondaryLight} strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.8" />
          </g>
        </g>

        {/* ============================================================== */}
        {/* 4. CLOTHING OVERLAY (Vest, Cape, Hoodie, Armor)                */}
        {/* ============================================================== */}
        {clothing === 'royal_cape' && (
          <g id="dragon-royal-cape" filter="url(#dragonSoftShadow)">
            {/* Rich Red Silk Collar */}
            <path
              d="M 64 110 L 76 128 L 88 116 L 100 124 L 112 116 L 124 128 L 136 110 Z"
              fill="#DC2626"
              stroke="#991B1B"
              strokeWidth="2.5"
            />
            {/* Gold Clasp Medallion */}
            <circle cx="100" cy="120" r="5" fill="#F59E0B" stroke="#78350F" strokeWidth="1.8" />
            <circle cx="100" cy="120" r="2.5" fill="#FEF08A" />
          </g>
        )}

        {clothing === 'chess_vest' && (
          <g id="dragon-chess-vest" filter="url(#dragonSoftShadow)">
            <path
              d="M 66 112 L 60 148 L 76 182 L 100 182 L 86 138 Z"
              fill="#1E293B"
              stroke="#0F172A"
              strokeWidth="2.5"
            />
            <path
              d="M 134 112 L 140 148 L 124 182 L 100 182 L 114 138 Z"
              fill="#1E293B"
              stroke="#0F172A"
              strokeWidth="2.5"
            />
            {/* Golden Chess Buttons */}
            <circle cx="94" cy="144" r="2" fill="#F59E0B" />
            <circle cx="94" cy="158" r="2" fill="#F59E0B" />
            <circle cx="94" cy="172" r="2" fill="#F59E0B" />
          </g>
        )}

        {clothing === 'armor_plate' && (
          <g id="dragon-armor" filter="url(#dragonSoftShadow)">
            <path
              d="M 72 120 L 128 120 L 120 168 L 100 180 L 80 168 Z"
              fill="#475569"
              stroke="#0F172A"
              strokeWidth="2.8"
            />
            <line x1="100" y1="120" x2="100" y2="180" stroke="#94A3B8" strokeWidth="2" />
            <circle cx="80" cy="130" r="2" fill="#CBD5E1" />
            <circle cx="120" cy="130" r="2" fill="#CBD5E1" />
          </g>
        )}

        {clothing === 'hoodie' && (
          <g id="dragon-hoodie" filter="url(#dragonSoftShadow)">
            <path
              d="M 62 110 Q 100 134 138 110 L 142 165 Q 100 178 58 165 Z"
              fill="#4F46E5"
              stroke="#312E81"
              strokeWidth="2.5"
            />
            <path d="M 88 126 L 88 152" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
            <path d="M 112 126 L 112 152" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}

        {clothing === 'collar_bell' && (
          <g id="dragon-collar">
            <path d="M 66 112 Q 100 122 134 112" stroke="#EF4444" strokeWidth="5" strokeLinecap="round" fill="none" />
            <circle cx="100" cy="120" r="6" fill="#FBBF24" stroke="#B45309" strokeWidth="1.8" />
            <line x1="97" y1="121" x2="103" y2="121" stroke="#78350F" strokeWidth="1.5" />
          </g>
        )}

        {/* ============================================================== */}
        {/* 5. DRAGON FOREARMS & ARTICULATED CLAWS (Pose by emotion)      */}
        {/* ============================================================== */}
        <g id="dragon-arms" filter="url(#dragonSoftShadow)">
          {/* Default / Relaxed Pose: Claws resting firmly on the chess table */}
          {currentEmotion !== 'stolt' && currentEmotion !== 'konsentrert' && currentEmotion !== 'fortvilet' && currentEmotion !== 'overrasket' && (
            <g>
              {/* Left Arm */}
              <path
                d="M 58 122 C 38 140 38 164 52 182"
                stroke="url(#dragonSkin)"
                strokeWidth="11"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 58 122 C 38 140 38 164 52 182"
                stroke={primaryDeep}
                strokeWidth="2.5"
                strokeLinecap="round"
                fill="none"
              />
              {/* Left Claws (3 sharp talons) */}
              <circle cx="52" cy="182" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="46,183 41,189 48,186" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
              <polygon points="52,185 52,192 56,186" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
              <polygon points="57,183 62,188 59,183" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />

              {/* Right Arm */}
              <path
                d="M 142 122 C 162 140 162 164 148 182"
                stroke="url(#dragonSkin)"
                strokeWidth="11"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 142 122 C 162 140 162 164 148 182"
                stroke={primaryDeep}
                strokeWidth="2.5"
                strokeLinecap="round"
                fill="none"
              />
              {/* Right Claws */}
              <circle cx="148" cy="182" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="143,183 138,188 145,185" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
              <polygon points="148,185 148,192 152,186" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
              <polygon points="154,183 159,189 156,183" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
            </g>
          )}

          {/* POSE: STOLT (Victory claw with thumbs-up / high-five) */}
          {currentEmotion === 'stolt' && (
            <g>
              {/* Left Arm on table */}
              <path d="M 58 122 C 38 140 38 164 52 182" stroke="url(#dragonSkin)" strokeWidth="11" strokeLinecap="round" fill="none" />
              <circle cx="52" cy="182" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />

              {/* Right Arm raised with victory thumbs up talon */}
              <path d="M 142 122 C 165 110 168 85 162 65" stroke="url(#dragonSkin)" strokeWidth="11" strokeLinecap="round" fill="none" />
              <path d="M 142 122 C 165 110 168 85 162 65" stroke={primaryDeep} strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <circle cx="162" cy="65" r="8" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />
              {/* Upward thumbs-up talon */}
              <polygon points="160,65 162,53 166,65" fill={accentLight} stroke={primaryDeep} strokeWidth="1.5" />
            </g>
          )}

          {/* POSE: KONSENTRERT (Thinking claw resting thoughtfully on dragon chin) */}
          {currentEmotion === 'konsentrert' && (
            <g>
              {/* Left Arm on table */}
              <path d="M 58 122 C 38 140 38 164 52 182" stroke="url(#dragonSkin)" strokeWidth="11" strokeLinecap="round" fill="none" />
              <circle cx="52" cy="182" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />

              {/* Right Arm bent with claw supporting chin */}
              <path d="M 142 122 C 158 135 152 115 132 102" stroke="url(#dragonSkin)" strokeWidth="11" strokeLinecap="round" fill="none" />
              <path d="M 142 122 C 158 135 152 115 132 102" stroke={primaryDeep} strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <circle cx="132" cy="100" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="128,98 122,92 130,94" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
            </g>
          )}

          {/* POSE: FORTVILET (Both claws clutching dragon horns/head in comic shock) */}
          {currentEmotion === 'fortvilet' && (
            <g>
              {/* Left arm clutching side of head */}
              <path d="M 58 122 C 34 105 32 75 54 62" stroke="url(#dragonSkin)" strokeWidth="11" strokeLinecap="round" fill="none" />
              <path d="M 58 122 C 34 105 32 75 54 62" stroke={primaryDeep} strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <circle cx="54" cy="62" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />

              {/* Right arm clutching side of head */}
              <path d="M 142 122 C 166 105 168 75 146 62" stroke="url(#dragonSkin)" strokeWidth="11" strokeLinecap="round" fill="none" />
              <path d="M 142 122 C 166 105 168 75 146 62" stroke={primaryDeep} strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <circle cx="146" cy="62" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />
            </g>
          )}

          {/* POSE: OVERRASKET (Claws raised back in shock) */}
          {currentEmotion === 'overrasket' && (
            <g>
              <path d="M 58 122 C 32 124 28 142 34 156" stroke="url(#dragonSkin)" strokeWidth="10" strokeLinecap="round" fill="none" />
              <circle cx="34" cy="156" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="28,154 22,156 28,160" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />

              <path d="M 142 122 C 168 124 172 142 166 156" stroke="url(#dragonSkin)" strokeWidth="10" strokeLinecap="round" fill="none" />
              <circle cx="166" cy="156" r="7.5" fill="url(#dragonSkin)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="172,154 178,156 172,160" fill={accentLight} stroke={primaryDeep} strokeWidth="1.2" />
            </g>
          )}
        </g>

        {/* ============================================================== */}
        {/* 6. SCULPTED DRAGON CRANIUM, SNOUT & CHEEK SPINES               */}
        {/* ============================================================== */}
        <g id="dragon-head" filter="url(#dragonSoftShadow)">
          {/* Back Neck Dorsal Crest Spikes */}
          <g id="neck-spikes">
            <polygon points="96,24 100,12 104,24" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="1.5" />
            <polygon points="98,32 100,20 102,32" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="1.2" />
          </g>

          {/* DRAGON HORNS (Customizable by headFeature) */}
          {headFeature === 'horns_dragon' && (
            <g id="dragon-horns-grand">
              {/* Left Sweeping Dragon Horn with Segments */}
              <path
                d="M 68 40 Q 38 12 24 14 Q 48 30 62 48"
                fill="url(#dragonHornGrad)"
                stroke={primaryDeep}
                strokeWidth="2.5"
              />
              {/* Ring ridges on left horn */}
              <path d="M 46 22 Q 54 28 42 32" stroke={primaryDeep} strokeWidth="1.8" fill="none" />
              <path d="M 34 16 Q 40 22 30 26" stroke={primaryDeep} strokeWidth="1.5" fill="none" />
              {/* Highlight */}
              <path d="M 64 38 Q 40 16 26 16" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity="0.65" />

              {/* Right Sweeping Dragon Horn with Segments */}
              <path
                d="M 132 40 Q 162 12 176 14 Q 152 30 138 48"
                fill="url(#dragonHornGrad)"
                stroke={primaryDeep}
                strokeWidth="2.5"
              />
              {/* Ring ridges on right horn */}
              <path d="M 154 22 Q 146 28 158 32" stroke={primaryDeep} strokeWidth="1.8" fill="none" />
              <path d="M 166 16 Q 160 22 170 26" stroke={primaryDeep} strokeWidth="1.5" fill="none" />
              {/* Highlight */}
              <path d="M 136 38 Q 160 16 174 16" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity="0.65" />
            </g>
          )}

          {headFeature === 'horns_small' && (
            <g id="dragon-horns-small">
              <path d="M 72 38 Q 58 22 52 24 Q 64 32 70 44" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="2.2" />
              <path d="M 128 38 Q 142 22 148 24 Q 136 32 130 44" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="2.2" />
            </g>
          )}

          {headFeature === 'horns_crown' && (
            <g id="dragon-horns-crown">
              <polygon points="68,40 50,16 66,28" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="80,32 74,10 88,24" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="100,28 100,6 106,28" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="120,32 126,10 112,24" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="2" />
              <polygon points="132,40 150,16 134,28" fill="url(#dragonHornGrad)" stroke={primaryDeep} strokeWidth="2" />
            </g>
          )}

          {/* MAIN DRAGON CRANIUM (Organic curved helmet jawline & brow ridge) */}
          <path
            d="M 62 48 C 50 62 48 88 56 98 C 66 108 82 108 100 108 C 118 108 134 108 144 98 C 152 88 150 62 138 48 C 126 30 74 30 62 48 Z"
            fill="url(#dragonHeadGrad)"
            stroke={primaryDeep}
            strokeWidth="3.5"
          />

          {/* 3D Cranium Specular Highlight Arc */}
          <path
            d="M 68 44 C 80 34 120 34 132 44"
            stroke={primaryLight}
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
            opacity="0.8"
          />

          {/* CHEEK FINS / SPINES (Organic lateral reptile silhouette) */}
          <polygon points="52,70 38,76 50,82" fill={accentLight} stroke={primaryDeep} strokeWidth="1.8" />
          <polygon points="52,80 42,88 54,92" fill={accentLight} stroke={primaryDeep} strokeWidth="1.5" />
          <polygon points="148,70 162,76 150,82" fill={accentLight} stroke={primaryDeep} strokeWidth="1.8" />
          <polygon points="148,80 158,88 146,92" fill={accentLight} stroke={primaryDeep} strokeWidth="1.5" />

          {/* SNOUT BRIDGE & MUZZLE (Prominent reptilian snout) */}
          <path
            d="M 80 68 C 80 82 86 98 100 98 C 114 98 120 82 120 68 C 112 66 88 66 80 68 Z"
            fill="url(#dragonBellyGrad)"
            stroke={primaryDeep}
            strokeWidth="2.2"
          />

          {/* Snout Scale Ridges */}
          <path d="M 88 74 Q 100 78 112 74" stroke={secondaryDark} strokeWidth="1.8" strokeLinecap="round" fill="none" />
          <path d="M 86 84 Q 100 88 114 84" stroke={secondaryDark} strokeWidth="1.8" strokeLinecap="round" fill="none" />

          {/* DUAL DRAGON NOSTRILS */}
          <ellipse cx="92" cy="88" rx="2.5" ry="3.5" fill="#020617" transform="rotate(-12 92 88)" />
          <ellipse cx="108" cy="88" rx="2.5" ry="3.5" fill="#020617" transform="rotate(12 108 88)" />
          {/* Nostril rim highlight */}
          <path d="M 90 85 Q 92 84 94 86" stroke={secondaryLight} strokeWidth="1.2" strokeLinecap="round" fill="none" />
          <path d="M 110 85 Q 108 84 106 86" stroke={secondaryLight} strokeWidth="1.2" strokeLinecap="round" fill="none" />
        </g>

        {/* ============================================================== */}
        {/* 7. EXPRESSIVE DRAGON EYES & BROWS (Customizable + 7 emotions)  */}
        {/* ============================================================== */}
        <g id="dragon-eyes-and-face">
          {/* BROWS (Sculpted scale ridges responsive to emotion) */}
          {currentEmotion === 'sint' && (
            <g id="dragon-brows-angry">
              <line x1="68" y1="52" x2="88" y2="60" stroke="#DC2626" strokeWidth="4" strokeLinecap="round" />
              <line x1="132" y1="52" x2="112" y2="60" stroke="#DC2626" strokeWidth="4" strokeLinecap="round" />
            </g>
          )}

          {currentEmotion === 'konsentrert' && (
            <g id="dragon-brows-thinking">
              <line x1="70" y1="52" x2="88" y2="58" stroke={accentColor} strokeWidth="3.5" strokeLinecap="round" />
              <line x1="130" y1="52" x2="112" y2="58" stroke={accentColor} strokeWidth="3.5" strokeLinecap="round" />
            </g>
          )}

          {currentEmotion === 'fortvilet' && (
            <g id="dragon-brows-sad">
              <line x1="70" y1="60" x2="88" y2="54" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" />
              <line x1="130" y1="60" x2="112" y2="54" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" />
            </g>
          )}

          {currentEmotion === 'overrasket' && (
            <g id="dragon-brows-surprised">
              <path d="M 70 46 Q 80 40 90 46" stroke={primaryLight} strokeWidth="3.5" strokeLinecap="round" fill="none" />
              <path d="M 130 46 Q 120 40 110 46" stroke={primaryLight} strokeWidth="3.5" strokeLinecap="round" fill="none" />
            </g>
          )}

          {(currentEmotion === 'glad' || currentEmotion === 'stolt' || currentEmotion === 'nervos') && (
            <g id="dragon-brows-glad">
              <path d="M 70 50 Q 80 45 90 51" stroke={primaryDeep} strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M 130 50 Q 120 45 110 51" stroke={primaryDeep} strokeWidth="3" strokeLinecap="round" fill="none" />
            </g>
          )}

          {/* DRAGON EYE BALLS (Rendered with depth, glow and pupil options) */}
          <g id="dragon-eyeballs">
            {/* Eye Sockets (Dark depth shadow) */}
            <ellipse cx="80" cy="62" rx="9" ry="8.5" fill="#020617" />
            <ellipse cx="120" cy="62" rx="9" ry="8.5" fill="#020617" />

            {/* Glowing Dragon Sclera / Iris */}
            <ellipse
              cx="80"
              cy="62"
              rx="8"
              ry="7.5"
              fill={currentEmotion === 'sint' ? '#F87171' : accentLight}
              filter="url(#dragonMagicGlow)"
            />
            <ellipse
              cx="120"
              cy="62"
              rx="8"
              ry="7.5"
              fill={currentEmotion === 'sint' ? '#F87171' : accentLight}
              filter="url(#dragonMagicGlow)"
            />

            {/* PUPILS (Tailored to eyeType and current emotion) */}
            {eyeType === 'fierce_glow' || !eyeType ? (
              // Slit Reptile Pupils with Depth
              <g>
                {/* Left Vertical Slit */}
                <ellipse cx="80" cy="62" rx={currentEmotion === 'overrasket' ? 4 : 2} ry="6.5" fill="#020617" />
                <circle cx="81" cy="59" r="1.5" fill="#FFFFFF" />
                {/* Right Vertical Slit */}
                <ellipse cx="120" cy="62" rx={currentEmotion === 'overrasket' ? 4 : 2} ry="6.5" fill="#020617" />
                <circle cx="121" cy="59" r="1.5" fill="#FFFFFF" />
              </g>
            ) : eyeType === 'sparkle_anime' ? (
              // Big Anime Star Glint Eyes
              <g>
                <circle cx="80" cy="62" r="5" fill="#0F172A" />
                <polygon points="80,58 82,61 85,62 82,63 80,66 78,63 75,62 78,61" fill="#FFFFFF" />
                <circle cx="120" cy="62" r="5" fill="#0F172A" />
                <polygon points="120,58 122,61 125,62 122,63 120,66 118,63 115,62 118,61" fill="#FFFFFF" />
              </g>
            ) : eyeType === 'digital_screen' ? (
              // Cyber Dragon Pixel Grid
              <g>
                <rect x="76" y="58" width="8" height="8" fill="#020617" rx="1" />
                <circle cx="80" cy="62" r="2" fill="#22C55E" />
                <rect x="116" y="58" width="8" height="8" fill="#020617" rx="1" />
                <circle cx="120" cy="62" r="2" fill="#22C55E" />
              </g>
            ) : (
              // Friendly Round Pupils
              <g>
                <circle cx="80" cy="62" r="4.5" fill="#020617" />
                <circle cx="82" cy="60" r="1.8" fill="#FFFFFF" />
                <circle cx="120" cy="62" r="4.5" fill="#020617" />
                <circle cx="122" cy="60" r="1.8" fill="#FFFFFF" />
              </g>
            )}

            {/* STOLT / HAPPY CRESCENT SQUINT (Overrides when smiling proudly) */}
            {currentEmotion === 'stolt' && (
              <g>
                <path d="M 72 63 Q 80 56 88 63" stroke={primaryDeep} strokeWidth="3.5" strokeLinecap="round" fill="none" />
                <path d="M 112 63 Q 120 56 128 63" stroke={primaryDeep} strokeWidth="3.5" strokeLinecap="round" fill="none" />
                {/* Golden Sparkle Glint on the eye */}
                <polygon points="125,54 127,51 130,54 127,57" fill="#FBBF24" />
              </g>
            )}
          </g>

          {/* ============================================================== */}
          {/* 8. DRAGON MOUTH & EXPRESSION (Morphing by emotion & mouthType) */}
          {/* ============================================================== */}
          <g id="dragon-mouth">
            {currentEmotion === 'glad' || currentEmotion === 'stolt' ? (
              <g id="mouth-happy">
                {/* Broad Smiling Open Snout with Tongue & Fangs */}
                <path
                  d="M 84 94 Q 100 106 116 94 Z"
                  fill="#7F1D1D"
                  stroke={primaryDeep}
                  strokeWidth="2.5"
                />
                {/* Tongue */}
                <ellipse cx="100" cy="101" rx="6" ry="3.5" fill="#F43F5E" />
                {/* Cute Corner Fangs */}
                <polygon points="86,94 88,98 90,94" fill="#FFFFFF" stroke={primaryDeep} strokeWidth="0.8" />
                <polygon points="114,94 112,98 110,94" fill="#FFFFFF" stroke={primaryDeep} strokeWidth="0.8" />
              </g>
            ) : currentEmotion === 'sint' ? (
              <g id="mouth-angry">
                {/* Bared Teeth Grumpy Pout */}
                <path d="M 86 97 L 92 94 L 100 97 L 108 94 L 114 97" stroke="#DC2626" strokeWidth="3" strokeLinecap="round" fill="none" />
                <polygon points="90,95 92,99 94,95" fill="#FFFFFF" />
                <polygon points="106,95 108,99 110,95" fill="#FFFFFF" />
              </g>
            ) : currentEmotion === 'overrasket' ? (
              <g id="mouth-surprised">
                {/* Wide Shocked O-Mouth */}
                <ellipse cx="100" cy="98" rx="6.5" ry="7.5" fill="#020617" stroke={primaryDeep} strokeWidth="2.5" />
                <polygon points="98,92 100,95 102,92" fill="#FFFFFF" />
              </g>
            ) : currentEmotion === 'fortvilet' ? (
              <g id="mouth-sad">
                {/* Downturned Sad Mouth */}
                <path d="M 86 100 Q 100 92 114 100" stroke="#991B1B" strokeWidth="3.2" strokeLinecap="round" fill="none" />
              </g>
            ) : currentEmotion === 'konsentrert' ? (
              <g id="mouth-thinking">
                {/* Pensive calculating straight mouth */}
                <path d="M 88 96 Q 100 94 112 96" stroke={primaryDeep} strokeWidth="3" strokeLinecap="round" fill="none" />
                <polygon points="110,96 112,99 114,96" fill="#FFFFFF" stroke={primaryDeep} strokeWidth="0.8" />
              </g>
            ) : (
              // Default friendly smile
              <g id="mouth-default">
                <path d="M 86 95 Q 100 102 114 95" stroke={primaryDeep} strokeWidth="3" strokeLinecap="round" fill="none" />
                {mouthType === 'fangs' && (
                  <>
                    <polygon points="88,95 90,98 92,95" fill="#FFFFFF" stroke={primaryDeep} strokeWidth="0.8" />
                    <polygon points="112,95 110,98 108,95" fill="#FFFFFF" stroke={primaryDeep} strokeWidth="0.8" />
                  </>
                )}
              </g>
            )}
          </g>

          {/* ============================================================== */}
          {/* 9. EMOTION FX: FIRE EMBERS, TEARS, STEAM, BLUSH                */}
          {/* ============================================================== */}
          {/* SINT: Fiery smoke puffs and embers billowing from nostrils */}
          {currentEmotion === 'sint' && (
            <g id="dragon-fire-smoke" className="motion-safe:animate-pulse">
              <circle cx="86" cy="84" r="3.5" fill="#EF4444" opacity="0.85" />
              <circle cx="78" cy="78" r="4.5" fill="#F97316" opacity="0.75" />
              <circle cx="70" cy="70" r="3" fill="#FDE047" opacity="0.65" />
              <circle cx="114" cy="84" r="3.5" fill="#EF4444" opacity="0.85" />
              <circle cx="122" cy="78" r="4.5" fill="#F97316" opacity="0.75" />
              <circle cx="130" cy="70" r="3" fill="#FDE047" opacity="0.65" />
            </g>
          )}

          {/* FORTVILET: Big comic blue teardrops streaming */}
          {currentEmotion === 'fortvilet' && (
            <g id="dragon-tears" className="motion-safe:animate-bounce">
              <ellipse cx="72" cy="72" rx="2.5" ry="5.5" fill="#38BDF8" filter="url(#dragonMagicGlow)" />
              <ellipse cx="128" cy="72" rx="2.5" ry="5.5" fill="#38BDF8" filter="url(#dragonMagicGlow)" />
              <circle cx="71" cy="82" r="2" fill="#38BDF8" />
              <circle cx="129" cy="82" r="2" fill="#38BDF8" />
            </g>
          )}

          {/* NERVOS: Sweat drop on brow */}
          {currentEmotion === 'nervos' && (
            <ellipse cx="134" cy="48" rx="2.5" ry="4" fill="#38BDF8" className="motion-safe:animate-pulse" />
          )}

          {/* GLAD: Cheerful cute blush */}
          {(currentEmotion === 'glad' || currentEmotion === 'stolt') && (
            <g id="dragon-blush">
              <ellipse cx="68" cy="72" rx="4.5" ry="3" fill="#F43F5E" opacity="0.45" />
              <ellipse cx="132" cy="72" rx="4.5" ry="3" fill="#F43F5E" opacity="0.45" />
            </g>
          )}

          {/* ============================================================== */}
          {/* 10. ACCESSORIES: CROWN, SHADES, MEDAL, BOW TIE                 */}
          {/* ============================================================== */}
          {accessory === 'chess_crown' && (
            <g id="dragon-crown" filter="url(#dragonSoftShadow)">
              {/* Golden Chess King/Queen Crown resting between horns */}
              <path
                d="M 82 28 L 86 16 L 94 22 L 100 12 L 106 22 L 114 16 L 118 28 Z"
                fill="url(#dragonHornGrad)"
                stroke="#78350F"
                strokeWidth="1.8"
              />
              <circle cx="100" cy="12" r="2" fill="#38BDF8" />
              <circle cx="86" cy="16" r="1.5" fill="#EF4444" />
              <circle cx="114" cy="16" r="1.5" fill="#EF4444" />
            </g>
          )}

          {accessory === 'cool_shades' && (
            <g id="dragon-shades" filter="url(#dragonSoftShadow)">
              {/* Dark Cool Sunglasses with Red Flame Tint */}
              <polygon points="68,54 94,54 90,72 72,70" fill="#0F172A" stroke="#020617" strokeWidth="2.5" />
              <polygon points="106,54 132,54 128,70 110,72" fill="#0F172A" stroke="#020617" strokeWidth="2.5" />
              <line x1="94" y1="58" x2="106" y2="58" stroke="#020617" strokeWidth="3" />
              {/* Specular White Diagonal Glint */}
              <line x1="72" y1="58" x2="88" y2="68" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
              <line x1="110" y1="58" x2="126" y2="68" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
            </g>
          )}

          {accessory === 'gold_medal' && (
            <g id="dragon-medal">
              <path d="M 90 120 L 100 134 L 110 120" stroke="#3B82F6" strokeWidth="3.5" fill="none" />
              <circle cx="100" cy="138" r="7" fill="#F59E0B" stroke="#78350F" strokeWidth="2" />
              <text x="100" y="142" fontSize="9" fontWeight="bold" fill="#78350F" textAnchor="middle">
                1
              </text>
            </g>
          )}

          {accessory === 'bow_tie' && (
            <g id="dragon-bowtie">
              <polygon points="90,118 90,130 100,124" fill="#EF4444" stroke="#991B1B" strokeWidth="1.5" />
              <polygon points="110,118 110,130 100,124" fill="#EF4444" stroke="#991B1B" strokeWidth="1.5" />
              <circle cx="100" cy="124" r="3" fill="#DC2626" />
            </g>
          )}

          {/* ============================================================== */}
          {/* 11. NATURAL BLINK OVERLAY (Smooth scaled eyelid close/reopen)  */}
          {/* ============================================================== */}
          {isBlinking && (
            <g id="dragon-blink-overlay" className="motion-safe:animate-in fade-in duration-75">
              {/* Scaled Eyelid Cover */}
              <ellipse cx="80" cy="62" rx="9.5" ry="8.5" fill="url(#dragonHeadGrad)" stroke={primaryDeep} strokeWidth="1.5" />
              <ellipse cx="120" cy="62" rx="9.5" ry="8.5" fill="url(#dragonHeadGrad)" stroke={primaryDeep} strokeWidth="1.5" />
              {/* Closed Reptile Eyelid Seams */}
              <path d="M 72 63 Q 80 68 88 63" stroke={primaryDeep} strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M 112 63 Q 120 68 128 63" stroke={primaryDeep} strokeWidth="3" strokeLinecap="round" fill="none" />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};
