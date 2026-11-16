import React from 'react';
import { BotEmotion } from '../../types/emotion';

export type ZeroPose =
  | 'neutral'      // Normal positur: rolig, vennlig, observant
  | 'glad'         // Glad og stolt: bredt smil, tommel opp / seiersglede
  | 'surprised'    // Overrasket: store øyne, åpen munn, oppreist antenne
  | 'angry'        // Komisk sint: puffed røde kinn, rynkede bryn, leken damp
  | 'despair'      // Fortvilet: hendene til hodet, komiske tårer
  | 'thinking';    // Konsentrert og tenkende: finger på haken, fokusert blikk

interface ZeroGameCharacterProps {
  pose?: ZeroPose | BotEmotion;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  isIcon?: boolean;
  animated?: boolean;
  isBlinking?: boolean;
  interactive?: boolean;
  onClick?: () => void;
}

// Normalize any game emotion to the 6 core stilprøve poses
export function mapEmotionToZeroPose(emotion: BotEmotion | ZeroPose = 'neutral'): ZeroPose {
  switch (emotion) {
    case 'thinking':
      return 'thinking';
    case 'surprised':
      return 'surprised';
    case 'despair':
    case 'checkmate_loss':
      return 'despair';
    case 'proud':
    case 'checkmate_win':
      return 'glad';
    case 'check':
    case 'worried':
      return 'despair';
    case 'glad':
      return 'glad';
    case 'angry':
      return 'angry';
    case 'neutral':
    case 'draw':
    default:
      return 'neutral';
  }
}

export const ZeroGameCharacter: React.FC<ZeroGameCharacterProps> = ({
  pose = 'neutral',
  size = 'lg',
  className = '',
  isIcon = false,
  animated = true,
  isBlinking = false,
  onClick,
}) => {
  const currentPose = mapEmotionToZeroPose(pose);

  // Responsive size definitions
  const sizeMap = {
    xs: 'w-7 h-7',
    sm: 'w-10 h-10',
    md: 'w-16 h-16 sm:w-20 sm:h-20',
    lg: 'w-48 h-48 sm:w-56 sm:h-56',
    xl: 'w-56 h-56 sm:w-64 sm:h-64 lg:w-72 lg:h-72',
  };

  // Organic idle motion respecting prefers-reduced-motion
  const getPoseAnimationClass = () => {
    if (!animated) return '';
    switch (currentPose) {
      case 'thinking':
        return 'motion-safe:animate-[pulse_3s_ease-in-out_infinite]';
      case 'glad':
        return 'motion-safe:animate-[bounce_2s_ease-in-out_infinite]';
      case 'surprised':
        return 'motion-safe:scale-105 transition-transform duration-200';
      case 'angry':
        return 'motion-safe:animate-[wiggle_0.4s_ease-in-out_infinite]';
      case 'despair':
        return 'motion-safe:animate-[pulse_1.5s_ease-in-out_infinite]';
      case 'neutral':
      default:
        return 'motion-safe:animate-[float_4s_ease-in-out_infinite]';
    }
  };

  // Zoom closer on face in icon mode
  const viewBox = isIcon ? '28 16 144 144' : '0 0 200 200';
  const sizeClass = className.includes('w-full') ? '' : sizeMap[size];

  return (
    <div
      onClick={onClick}
      className={`relative ${sizeClass} shrink-0 select-none flex items-center justify-center ${getPoseAnimationClass()} ${className}`}
    >
      <svg
        viewBox={viewBox}
        className={`w-full h-full drop-shadow-2xl ${isIcon ? 'overflow-hidden' : 'overflow-visible'}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* 1. Volumetric Gradients for Ceramic and Gunmetal Plates */}
          <linearGradient id="zeroChassisHead" x1="45" y1="20" x2="155" y2="105" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="28%" stopColor="#0284C7" />
            <stop offset="75%" stopColor="#0F172A" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>

          <linearGradient id="zeroChassisBody" x1="50" y1="100" x2="150" y2="195" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="45%" stopColor="#0F172A" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>

          <linearGradient id="zeroGold" x1="80" y1="10" x2="120" y2="35" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="40%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>

          <linearGradient id="zeroVisorGlass" x1="65" y1="38" x2="135" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0B132B" />
            <stop offset="60%" stopColor="#030712" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>

          <radialGradient id="zeroEyeCyan" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#F0FDFA" />
            <stop offset="45%" stopColor="#38BDF8" />
            <stop offset="85%" stopColor="#0284C7" />
            <stop offset="100%" stopColor="#0369A1" />
          </radialGradient>

          <radialGradient id="zeroEyeAmber" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FEF3C7" />
            <stop offset="50%" stopColor="#F59E0B" />
            <stop offset="90%" stopColor="#D97706" />
            <stop offset="100%" stopColor="#78350F" />
          </radialGradient>

          {/* Glow and Ambient Occlusion Filters */}
          <filter id="zeroGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>

          <filter id="softShadow" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="5" stdDeviation="4" floodOpacity="0.5" floodColor="#000000" />
          </filter>
        </defs>

        {/* 1. TABLE SHADOW (Floor anchor in full view) */}
        {!isIcon && (
          <ellipse cx="100" cy="188" rx="76" ry="9" fill="#020617" opacity="0.75" />
        )}

        {/* 2. TORSO & CHASSIS (Sculpted with organic curve and chest plate) */}
        <g id="torso-layer">
          {/* Main Torso Block */}
          <path
            d="M 68 112 C 54 118 48 138 52 165 C 55 182 72 190 100 190 C 128 190 145 182 148 165 C 152 138 146 118 132 112 Z"
            fill="url(#zeroChassisBody)"
            stroke="#334155"
            strokeWidth="3"
            filter="url(#softShadow)"
          />

          {/* Subtle Torso Metallic Highlight along the ridge */}
          <path
            d="M 72 118 C 62 124 58 138 60 160 C 62 174 76 182 100 182 C 124 182 138 174 140 160 C 142 138 138 124 128 118"
            stroke="#475569"
            strokeWidth="1.5"
            fill="none"
            opacity="0.4"
          />

          {/* Chest Plate / Power Core Chamber */}
          <path
            d="M 78 126 C 75 126 73 130 74 135 L 77 158 C 78 163 82 166 87 166 L 113 166 C 118 166 122 163 123 158 L 126 135 C 127 130 125 126 122 126 Z"
            fill="#090E17"
            stroke="#38BDF8"
            strokeWidth="1.8"
          />

          {/* Glowing Pawn Core / Heart */}
          <g filter="url(#zeroGlow)">
            {/* Outer halo */}
            <circle
              cx="100"
              cy="144"
              r="9"
              fill={currentPose === 'angry' ? '#EF4444' : currentPose === 'thinking' ? '#F59E0B' : '#38BDF8'}
              opacity="0.25"
            />
            {/* Core Pawn Symbol */}
            <circle
              cx="100"
              cy="140"
              r="4.5"
              fill={currentPose === 'angry' ? '#EF4444' : currentPose === 'thinking' ? '#F59E0B' : '#38BDF8'}
            />
            <path
              d="M 96 150 L 104 150 C 104 147 102 144 100 144 C 98 144 96 147 96 150 Z"
              fill={currentPose === 'angry' ? '#EF4444' : currentPose === 'thinking' ? '#F59E0B' : '#38BDF8'}
            />
          </g>

          {/* Metallic bolts on chest plate */}
          <circle cx="80" cy="132" r="1.5" fill="#64748B" />
          <circle cx="120" cy="132" r="1.5" fill="#64748B" />
          <circle cx="82" cy="160" r="1.5" fill="#64748B" />
          <circle cx="118" cy="160" r="1.5" fill="#64748B" />
        </g>

        {/* 3. ARMS & POSED GESTURES (Expressive for each of the 6 poses) */}
        <g id="arms-layer">
          {/* POSE 1: GLAD / PROUD (Right hand thumbs-up, left hand on hip) */}
          {currentPose === 'glad' && (
            <g>
              {/* Left arm bent onto hip */}
              <path
                d="M 58 122 C 40 126 36 148 48 165 C 50 168 56 166 56 162 C 50 150 50 136 62 130"
                fill="url(#zeroChassisBody)"
                stroke="#334155"
                strokeWidth="2.5"
              />
              <circle cx="48" cy="164" r="6" fill="#0284C7" stroke="#1E293B" strokeWidth="2" />

              {/* Right arm lifted in confident Thumbs Up */}
              <path
                d="M 142 122 C 160 124 172 110 166 94 C 164 88 158 90 156 96 C 158 106 152 116 138 128"
                fill="url(#zeroChassisBody)"
                stroke="#334155"
                strokeWidth="2.5"
              />
              {/* Mechanical Hand Fist */}
              <circle cx="165" cy="94" r="7.5" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />
              {/* Thumb Pointing Upwards with golden highlight */}
              <path d="M 165 92 L 165 80 C 165 77 169 77 169 80 L 169 92 Z" fill="#F59E0B" stroke="#B45309" strokeWidth="1.8" />
            </g>
          )}

          {/* POSE 2: THINKING / KONSENTRERT (Right hand on chin, leaning slightly) */}
          {currentPose === 'thinking' && (
            <g>
              {/* Left arm resting on chess table supporting the pose */}
              <path
                d="M 58 122 C 42 134 40 156 50 178 C 52 182 58 182 60 178 C 54 160 52 142 64 130"
                fill="url(#zeroChassisBody)"
                stroke="#334155"
                strokeWidth="2.5"
              />
              <circle cx="54" cy="180" r="6.5" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />

              {/* Right arm bent upward with hand on chin */}
              <path
                d="M 142 124 C 158 135 158 152 146 138 C 140 130 134 116 132 104"
                stroke="#38BDF8"
                strokeWidth="9"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 142 124 C 158 135 158 152 146 138 C 140 130 134 116 132 104"
                stroke="#0F172A"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
              />
              {/* Thinking hand touching chin */}
              <circle cx="132" cy="102" r="7" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />
              <path d="M 130 96 L 126 90" stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round" />
            </g>
          )}

          {/* POSE 3: DESPAIR / FORTVILET (Both hands clutching the head in comical disbelief) */}
          {currentPose === 'despair' && (
            <g>
              {/* Left arm clutching side of head */}
              <path
                d="M 56 122 C 34 105 32 75 52 64"
                stroke="#38BDF8"
                strokeWidth="9"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 56 122 C 34 105 32 75 52 64"
                stroke="#0F172A"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="53" cy="64" r="7.5" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />

              {/* Right arm clutching side of head */}
              <path
                d="M 144 122 C 166 105 168 75 148 64"
                stroke="#38BDF8"
                strokeWidth="9"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 144 122 C 166 105 168 75 148 64"
                stroke="#0F172A"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="147" cy="64" r="7.5" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />
            </g>
          )}

          {/* POSE 4: SURPRISED / OVERRASKET (Hands open wide in shock) */}
          {currentPose === 'surprised' && (
            <g>
              {/* Left arm splayed back */}
              <path
                d="M 56 122 C 36 120 32 135 34 150"
                stroke="#38BDF8"
                strokeWidth="8"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="34" cy="150" r="7" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />
              {/* Splayed fingers */}
              <line x1="30" y1="154" x2="25" y2="158" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
              <line x1="32" y1="156" x2="29" y2="162" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />

              {/* Right arm splayed back */}
              <path
                d="M 144 122 C 164 120 168 135 166 150"
                stroke="#38BDF8"
                strokeWidth="8"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="166" cy="150" r="7" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />
              {/* Splayed fingers */}
              <line x1="170" y1="154" x2="175" y2="158" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
              <line x1="168" y1="156" x2="171" y2="162" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
            </g>
          )}

          {/* POSE 5: ANGRY / KOMISK SINT (Clenched fists at the table) */}
          {currentPose === 'angry' && (
            <g>
              {/* Left clenched arm */}
              <path
                d="M 56 122 C 40 135 44 155 58 172"
                stroke="#38BDF8"
                strokeWidth="8"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="58" cy="172" r="7" fill="#EF4444" stroke="#7F1D1D" strokeWidth="2" />

              {/* Right clenched arm */}
              <path
                d="M 144 122 C 160 135 156 155 142 172"
                stroke="#38BDF8"
                strokeWidth="8"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="142" cy="172" r="7" fill="#EF4444" stroke="#7F1D1D" strokeWidth="2" />
            </g>
          )}

          {/* POSE 6: NEUTRAL / NORMAL (Comfortably resting arms on table) */}
          {currentPose === 'neutral' && (
            <g>
              {/* Left arm resting on table */}
              <path
                d="M 56 120 C 44 135 46 158 58 180"
                stroke="#38BDF8"
                strokeWidth="8"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="58" cy="180" r="6.5" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />

              {/* Right arm resting on table */}
              <path
                d="M 144 120 C 156 135 154 158 142 180"
                stroke="#38BDF8"
                strokeWidth="8"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="142" cy="180" r="6.5" fill="#0284C7" stroke="#0F172A" strokeWidth="2" />
            </g>
          )}
        </g>

        {/* 4. NECK JOINT & HYDRAULICS */}
        <g id="neck-joint">
          <rect x="88" y="94" width="24" height="18" rx="4" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
          <line x1="90" y1="100" x2="110" y2="100" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
          <line x1="90" y1="106" x2="110" y2="106" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
        </g>

        {/* 5. SCULPTED HEAD & HELMET CRANIUM */}
        <g
          id="head-group"
          transform={
            currentPose === 'thinking'
              ? 'rotate(-5 100 65)'
              : currentPose === 'glad'
              ? 'rotate(3 100 65)'
              : currentPose === 'despair'
              ? 'translate(0, 4)'
              : ''
          }
        >
          {/* ANTENNA & BEACON LIGHT */}
          <line x1="100" y1="30" x2="100" y2="12" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
          {/* Articulated joint ring */}
          <ellipse cx="100" cy="22" rx="4" ry="2" fill="#64748B" />
          {/* Glowing Beacon */}
          <circle
            cx="100"
            cy="10"
            r={currentPose === 'surprised' || currentPose === 'angry' ? 7 : 6}
            fill={currentPose === 'angry' ? '#EF4444' : currentPose === 'thinking' ? '#F59E0B' : '#38BDF8'}
            className={currentPose === 'thinking' || currentPose === 'surprised' ? 'motion-safe:animate-ping' : ''}
          />
          <circle
            cx="100"
            cy="10"
            r="5"
            fill={currentPose === 'angry' ? '#EF4444' : currentPose === 'thinking' ? '#F59E0B' : '#38BDF8'}
          />

          {/* AUDIO TRANSDUCER EARS (Round bevel plates on left & right) */}
          <g>
            {/* Left Ear Cap */}
            <rect x="48" y="52" width="10" height="26" rx="4" fill="#334155" stroke="#0F172A" strokeWidth="2" />
            <circle cx="53" cy="65" r="3.5" fill="#0284C7" />

            {/* Right Ear Cap */}
            <rect x="142" y="52" width="10" height="26" rx="4" fill="#334155" stroke="#0F172A" strokeWidth="2" />
            <circle cx="147" cy="65" r="3.5" fill="#0284C7" />
          </g>

          {/* MAIN CRANIAL DOME (Organic curved helmet with volume) */}
          <path
            d="M 64 36 C 54 44 50 68 54 84 C 58 98 76 104 100 104 C 124 104 142 98 146 84 C 150 68 146 44 136 36 C 124 26 76 26 64 36 Z"
            fill="url(#zeroChassisHead)"
            stroke="#0F172A"
            strokeWidth="3.5"
            filter="url(#softShadow)"
          />

          {/* Golden Chess Crown Crest on Forehead */}
          <g>
            <path
              d="M 82 27 L 88 34 L 100 29 L 112 34 L 118 27 L 114 36 L 86 36 Z"
              fill="url(#zeroGold)"
              stroke="#78350F"
              strokeWidth="1.5"
            />
            {/* Crown Jewel */}
            <circle cx="100" cy="33" r="2" fill="#38BDF8" />
          </g>

          {/* Top Specular Bevel Highlight */}
          <path
            d="M 68 38 C 78 30 122 30 132 38"
            stroke="#BAE6FD"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.6"
          />

          {/* RECESSED VISOR SCREEN (Dark reflective glass with curved edge) */}
          <rect
            x="64"
            y="44"
            width="72"
            height="46"
            rx="14"
            fill="url(#zeroVisorGlass)"
            stroke="#38BDF8"
            strokeWidth="2.2"
          />

          {/* Subtle Screen Reflection Arc */}
          <path
            d="M 68 49 C 80 46 120 46 132 49"
            stroke="#38BDF8"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.3"
          />

          {/* ============================================================== */}
          {/* 6. EXPRESSIVE FACIAL FEATURES FOR EACH OF THE 6 POSES          */}
          {/* ============================================================== */}

          {/* --- POSE 1: NEUTRAL (Rolig, vennlig, observant) --- */}
          {currentPose === 'neutral' && (
            <g id="face-neutral">
              {/* Friendly arched brows */}
              <path d="M 74 52 Q 82 48 90 52" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" fill="none" opacity="0.8" />
              <path d="M 110 52 Q 118 48 126 52" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" fill="none" opacity="0.8" />

              {/* Soulful glowing eyes with pupils and highlights */}
              <circle cx="82" cy="62" r="7.5" fill="url(#zeroEyeCyan)" filter="url(#zeroGlow)" />
              <circle cx="82" cy="62" r="4.5" fill="#0369A1" />
              <circle cx="84" cy="60" r="2.2" fill="#FFFFFF" />
              <circle cx="80" cy="64" r="1.2" fill="#FFFFFF" />

              <circle cx="118" cy="62" r="7.5" fill="url(#zeroEyeCyan)" filter="url(#zeroGlow)" />
              <circle cx="118" cy="62" r="4.5" fill="#0369A1" />
              <circle cx="120" cy="60" r="2.2" fill="#FFFFFF" />
              <circle cx="116" cy="64" r="1.2" fill="#FFFFFF" />

              {/* Soft smiling mouth */}
              <path d="M 91 76 Q 100 83 109 76" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" fill="none" />

              {/* Warm friendly cheek blush */}
              <ellipse cx="73" cy="74" rx="4" ry="2.5" fill="#38BDF8" opacity="0.3" />
              <ellipse cx="127" cy="74" rx="4" ry="2.5" fill="#38BDF8" opacity="0.3" />
            </g>
          )}

          {/* --- POSE 2: GLAD & STOLT (Bredt seierssmil, stjerneglimt) --- */}
          {currentPose === 'glad' && (
            <g id="face-glad">
              {/* High raised confident brows */}
              <path d="M 73 48 Q 82 44 91 50" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M 109 50 Q 118 44 127 48" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" fill="none" />

              {/* Big happy anime crescent eyes */}
              <path d="M 75 64 C 77 56 87 56 89 64" stroke="#38BDF8" strokeWidth="4.5" strokeLinecap="round" fill="none" />
              <path d="M 111 64 C 113 56 123 56 125 64" stroke="#38BDF8" strokeWidth="4.5" strokeLinecap="round" fill="none" />

              {/* Sparkle Glint on the eye */}
              <g transform="translate(122, 54)">
                <polygon points="0,-6 2,-2 6,0 2,2 0,6 -2,2 -6,0 -2,-2" fill="#FBBF24" filter="url(#zeroGlow)" />
              </g>

              {/* Broad happy grin */}
              <path d="M 87 73 Q 100 87 113 73 Z" fill="#0284C7" stroke="#38BDF8" strokeWidth="2.5" />
              <path d="M 93 81 Q 100 78 107 81" fill="#F43F5E" />

              {/* Cheerful rosy cheek glow */}
              <ellipse cx="72" cy="72" rx="4.5" ry="3" fill="#F43F5E" opacity="0.5" />
              <ellipse cx="128" cy="72" rx="4.5" ry="3" fill="#F43F5E" opacity="0.5" />
            </g>
          )}

          {/* --- POSE 3: OVERRASKET (Kjempestore pupiller, åpen O-munn) --- */}
          {currentPose === 'surprised' && (
            <g id="face-surprised">
              {/* High arched shock brows */}
              <path d="M 74 46 Q 82 40 90 46" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M 110 46 Q 118 40 126 46" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" fill="none" />

              {/* Giant wide-open shocked eyes */}
              <circle cx="82" cy="61" r="9.5" fill="#FFFFFF" stroke="#0284C7" strokeWidth="2.5" />
              <circle cx="82" cy="61" r="4.5" fill="url(#zeroEyeCyan)" />
              <circle cx="83" cy="59" r="1.8" fill="#FFFFFF" />

              <circle cx="118" cy="61" r="9.5" fill="#FFFFFF" stroke="#0284C7" strokeWidth="2.5" />
              <circle cx="118" cy="61" r="4.5" fill="url(#zeroEyeCyan)" />
              <circle cx="119" cy="59" r="1.8" fill="#FFFFFF" />

              {/* Dropped jaw / O-shaped mouth */}
              <ellipse cx="100" cy="77" rx="6.5" ry="7.5" fill="#020617" stroke="#38BDF8" strokeWidth="2.5" />

              {/* Shock sweat droplet */}
              <ellipse cx="132" cy="50" rx="2.5" ry="4" fill="#38BDF8" opacity="0.8" className="motion-safe:animate-bounce" />
            </g>
          )}

          {/* --- POSE 4: KOMISK SINT (Puffed røde kinn, rynkede V-bryn, leken damp) --- */}
          {currentPose === 'angry' && (
            <g id="face-angry">
              {/* Harsh V-shaped furrowed brows */}
              <line x1="72" y1="52" x2="88" y2="58" stroke="#EF4444" strokeWidth="4" strokeLinecap="round" />
              <line x1="128" y1="52" x2="112" y2="58" stroke="#EF4444" strokeWidth="4" strokeLinecap="round" />

              {/* Grumpy narrowed slit eyes */}
              <circle cx="82" cy="63" r="6" fill="#EF4444" filter="url(#zeroGlow)" />
              <line x1="77" y1="63" x2="87" y2="63" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />

              <circle cx="118" cy="63" r="6" fill="#EF4444" filter="url(#zeroGlow)" />
              <line x1="113" y1="63" x2="123" y2="63" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />

              {/* Comically puffed red cheeks */}
              <circle cx="70" cy="73" r="5.5" fill="#EF4444" opacity="0.65" className="motion-safe:animate-pulse" />
              <circle cx="130" cy="73" r="5.5" fill="#EF4444" opacity="0.65" className="motion-safe:animate-pulse" />

              {/* Zigzag grumpy pout */}
              <path d="M 89 77 L 95 74 L 100 78 L 105 74 L 111 77" stroke="#EF4444" strokeWidth="3" strokeLinecap="round" fill="none" />

              {/* Harmless playful cartoon steam puffs escaping from ear vents */}
              <g className="motion-safe:animate-pulse opacity-85">
                <circle cx="44" cy="48" r="4.5" fill="#E2E8F0" />
                <circle cx="38" cy="40" r="3.5" fill="#CBD5E1" />
                <circle cx="156" cy="48" r="4.5" fill="#E2E8F0" />
                <circle cx="162" cy="40" r="3.5" fill="#CBD5E1" />
              </g>
            </g>
          )}

          {/* --- POSE 5: FORTVILET (Komisk sjokk, store tårer, bøyd munn) --- */}
          {currentPose === 'despair' && (
            <g id="face-despair">
              {/* Drooping sad brows */}
              <line x1="72" y1="58" x2="88" y2="52" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" />
              <line x1="128" y1="58" x2="112" y2="52" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" />

              {/* Watery shimmering sad eyes */}
              <circle cx="82" cy="64" r="7" fill="#1E293B" />
              <circle cx="83" cy="62" r="3.5" fill="#38BDF8" />
              <circle cx="118" cy="64" r="7" fill="#1E293B" />
              <circle cx="117" cy="62" r="3.5" fill="#38BDF8" />

              {/* Streaming cartoon blue LED tears */}
              <g className="motion-safe:animate-bounce">
                <ellipse cx="74" cy="74" rx="3" ry="5.5" fill="#38BDF8" filter="url(#zeroGlow)" />
                <ellipse cx="126" cy="74" rx="3" ry="5.5" fill="#38BDF8" filter="url(#zeroGlow)" />
                <circle cx="73" cy="84" r="2" fill="#38BDF8" />
                <circle cx="127" cy="84" r="2" fill="#38BDF8" />
              </g>

              {/* Quivering downturned sad mouth */}
              <path d="M 88 78 Q 100 70 112 78" stroke="#FB7185" strokeWidth="3.5" strokeLinecap="round" fill="none" />
            </g>
          )}

          {/* --- POSE 6: KONSENTRERT & TENKENDE (Fokusert blikk, analysemodus) --- */}
          {currentPose === 'thinking' && (
            <g id="face-thinking">
              {/* Slanted calculating brows */}
              <line x1="73" y1="51" x2="89" y2="55" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
              <line x1="127" y1="51" x2="111" y2="55" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />

              {/* Analytical focused amber/gold eyes */}
              <circle cx="82" cy="62" r="7" fill="url(#zeroEyeAmber)" filter="url(#zeroGlow)" />
              <circle cx="82" cy="62" r="4" fill="#78350F" />
              <circle cx="84" cy="60" r="1.8" fill="#FFFFFF" />

              <circle cx="118" cy="62" r="7" fill="url(#zeroEyeAmber)" filter="url(#zeroGlow)" />
              <circle cx="118" cy="62" r="4" fill="#78350F" />
              <circle cx="120" cy="60" r="1.8" fill="#FFFFFF" />

              {/* Subtle digital calculation grid in visor */}
              <g opacity="0.35" stroke="#F59E0B" strokeWidth="0.8">
                <line x1="94" y1="50" x2="106" y2="50" strokeDasharray="1 2" />
                <line x1="94" y1="56" x2="106" y2="56" strokeDasharray="1 2" />
              </g>

              {/* Pensive straight mouth line */}
              <path d="M 92 75 Q 100 72 108 75" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" fill="none" />
            </g>
          )}

          {/* ============================================================== */}
          {/* 7. NATURAL BLINK OVERLAY (Smooth eyelid close & reopen)        */}
          {/* ============================================================== */}
          {isBlinking && (
            <g id="eyelid-blink-overlay" className="motion-safe:animate-in fade-in duration-75">
              {/* Dark visor tone masking the eyes momentarily */}
              <ellipse cx="82" cy="62" rx="10.5" ry="9" fill="#0B132B" />
              <ellipse cx="118" cy="62" rx="10.5" ry="9" fill="#0B132B" />

              {/* Sleek closed eyelid curves */}
              <path
                d="M 72 63 Q 82 68 92 63"
                stroke={currentPose === 'angry' ? '#EF4444' : currentPose === 'thinking' ? '#F59E0B' : '#38BDF8'}
                strokeWidth="3.2"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 108 63 Q 118 68 128 63"
                stroke={currentPose === 'angry' ? '#EF4444' : currentPose === 'thinking' ? '#F59E0B' : '#38BDF8'}
                strokeWidth="3.2"
                strokeLinecap="round"
                fill="none"
              />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};
