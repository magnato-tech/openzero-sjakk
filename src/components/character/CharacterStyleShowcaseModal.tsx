import React, { useState } from 'react';
import { ZeroGameCharacter, ZeroPose } from './ZeroGameCharacter';
import {
  X,
  Sparkles,
  Check,
  Play,
  RotateCcw,
  Palette,
  Eye,
  Smile,
  ShieldCheck,
  Maximize2,
} from 'lucide-react';

interface CharacterStyleShowcaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPoseForGame?: (pose: ZeroPose) => void;
}

interface PoseShowcaseItem {
  id: ZeroPose;
  title: string;
  tagline: string;
  description: string;
  gameTrigger: string;
  badge: string;
  badgeColor: string;
}

const POSES: PoseShowcaseItem[] = [
  {
    id: 'neutral',
    title: '1. Normal positur',
    tagline: 'Rolig, vennlig & observant',
    description:
      'Zero sitter avslappet ved sjakkbordet med armene behagelig hvilende. Store, varme cyanfargede øyne med myke øyelokk og et mildt smil. Følger nøye med på brettet.',
    gameTrigger: 'Standardstilling ved partistart og under rolige trekk.',
    badge: 'Standard',
    badgeColor: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  },
  {
    id: 'glad',
    title: '2. Glad og stolt',
    tagline: 'Seiersglede & stjerneglimt',
    description:
      'Kroppen rettes stolt opp, høyre arm gir en klar tommel opp med gyllen glans. Øynene formes i glade anime-buer med et tindrende stjerneglimt, og munnen har et bredt smil.',
    gameTrigger: 'Når Zero slår en brikke, vinner partiet eller finner et godt trekk.',
    badge: 'Seier / Slag',
    badgeColor: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  {
    id: 'surprised',
    title: '3. Overrasket',
    tagline: 'Kjempestore pupiller & åpen munn',
    description:
      'Store, vidåpne sjokkøyne med hvite ringer og utvidede pupiller. Underkjeven faller ned i en organisk O-munn, skuldrene spennes og antennen står rett til værs.',
    gameTrigger: 'Når spilleren gjør et uventet trekk eller slår en av Zeros brikker.',
    badge: 'Uventet trekk',
    badgeColor: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  },
  {
    id: 'angry',
    title: '4. Komisk sint',
    tagline: 'Puffed røde bollekinn & ufarlig damp',
    description:
      'Komisk oppgitt med rødlette bollekinn, skrå V-formede øyenbryn og en sikksakk-formet trutmunn. Ufarlige, lekne tegneseriedamp-skyer stiger opp fra øreventilene.',
    gameTrigger: 'Når Zero gjør en tabbe, havner i en vanskelig stilling eller blir sjakket.',
    badge: 'Komisk drama',
    badgeColor: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
  {
    id: 'despair',
    title: '5. Fortvilet',
    tagline: 'Hendene til hodet & store tårer',
    description:
      'Begge mekaniske hender griper fortvilet om hodet. Skuldrene synker sammen, øynene glinser av store tegneserieblå LED-tårer, og munnen skjelver i komisk sjokk.',
    gameTrigger: 'Når Zero mister dronningen eller blir satt sjakkmatt.',
    badge: 'Mister dronning / Matt',
    badgeColor: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
  },
  {
    id: 'thinking',
    title: '6. Konsentrert & tenkende',
    tagline: 'Lener seg frem, finger på haken',
    description:
      'Zero lener seg fremover mot sjakkbrettet i dyp konsentrasjon. Høyre finger berører haken, blikket snevres inn med gyllen analysekjerne, og antennen lyser med tankepulser.',
    gameTrigger: 'Når det er Zeros tur til å trekke og motoren beregner lovlige trekk.',
    badge: 'Tenker',
    badgeColor: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
];

export const CharacterStyleShowcaseModal: React.FC<CharacterStyleShowcaseModalProps> = ({
  isOpen,
  onClose,
  onSelectPoseForGame,
}) => {
  const [selectedPose, setSelectedPose] = useState<ZeroPose>('glad');
  const [isAnimationEnabled, setIsAnimationEnabled] = useState<boolean>(true);

  if (!isOpen) return null;

  const currentPoseData = POSES.find((p) => p.id === selectedPose) || POSES[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-4xl w-full p-5 sm:p-7 shadow-2xl relative max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 to-sky-500 p-0.5 shadow-lg shadow-sky-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center text-amber-400">
                <Sparkles className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Stilprøve: Zero v0.1 som profesjonell spillfigur
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  2D Volum & Dybde
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Redesign fra enkle geometriske sirkler til uttrykksfull, organisk karakter med 6 distinkte følelsestilstander.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Lukk"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Animation & Quality Control Banner */}
        <div className="flex items-center justify-between gap-3 p-3 bg-slate-950/80 border border-slate-800 rounded-2xl mb-4 shrink-0 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong>Karakterkonsistens:</strong> Identitet, proporsjoner, fargetoner og detaljer er bevart på tvers av alle 6 uttrykk.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsAnimationEnabled((prev) => !prev)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
                isAnimationEnabled
                  ? 'bg-amber-400 text-slate-950 border-amber-400 font-bold shadow-sm'
                  : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <Play className={`w-3.5 h-3.5 ${isAnimationEnabled ? 'fill-slate-950' : ''}`} />
              <span>{isAnimationEnabled ? 'Animasjon på' : 'Statisk bilde'}</span>
            </button>
          </div>
        </div>

        {/* Main 2-Column Showcase Area */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 flex-1 overflow-y-auto pr-1">
          {/* LEFT: Large Highlight View of Current Selected Pose */}
          <div className="md:col-span-5 flex flex-col items-center justify-between p-4 bg-slate-950/70 rounded-2xl border border-slate-800 text-center">
            <div className="w-full flex items-center justify-between text-xs">
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${currentPoseData.badgeColor}`}>
                {currentPoseData.badge}
              </span>
              <span className="text-[11px] text-slate-400 font-mono">Skalert til spillbordet</span>
            </div>

            {/* BIG HIGH-RES RENDER */}
            <div className="py-6 flex flex-col items-center justify-center relative">
              <ZeroGameCharacter
                pose={selectedPose}
                size="xl"
                animated={isAnimationEnabled}
              />
            </div>

            <div className="w-full pt-3 border-t border-slate-850 text-left">
              <h3 className="text-sm font-bold text-white mb-0.5">{currentPoseData.title}</h3>
              <p className="text-xs text-amber-300 font-medium mb-1.5">{currentPoseData.tagline}</p>
              <p className="text-xs text-slate-300 leading-relaxed mb-2.5">
                {currentPoseData.description}
              </p>
              <div className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-400 leading-snug">
                <strong className="text-slate-300">Aktiveres i spillet ved: </strong>
                <span>{currentPoseData.gameTrigger}</span>
              </div>
            </div>
          </div>

          {/* RIGHT: The 6 Poses Gallery Grid + Icon Scale Demonstration */}
          <div className="md:col-span-7 flex flex-col justify-between space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-200 mb-2">
                Velg og inspiser de 6 stilprøvene for Zero v0.1:
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {POSES.map((pose) => {
                  const isSelected = selectedPose === pose.id;
                  return (
                    <button
                      key={pose.id}
                      type="button"
                      onClick={() => setSelectedPose(pose.id)}
                      className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col items-center text-center group ${
                        isSelected
                          ? 'bg-amber-400/15 border-amber-400 ring-2 ring-amber-400/30'
                          : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 hover:border-slate-700'
                      }`}
                    >
                      <div className="w-16 h-16 flex items-center justify-center mb-1 group-hover:scale-105 transition-transform">
                        <ZeroGameCharacter
                          pose={pose.id}
                          size="md"
                          animated={false}
                        />
                      </div>
                      <span className="text-xs font-bold text-slate-100 block w-full truncate">
                        {pose.title.split('. ')[1]}
                      </span>
                      <span className="text-[10px] text-slate-400 mt-0.5 leading-tight block w-full truncate">
                        {pose.tagline}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scale Demonstration: Mini Icon Recognition */}
            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-2xl">
              <label className="block text-[11px] font-bold text-slate-300 mb-2">
                Gjenkjennelighet i små formater (som humørikon & statusfelt):
              </label>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 p-1.5 bg-slate-900 rounded-xl border border-slate-800">
                  <ZeroGameCharacter pose={selectedPose} size="xs" isIcon={true} animated={false} />
                  <span className="text-[10px] text-slate-400">28px (Statuslinje)</span>
                </div>
                <div className="flex items-center gap-2 p-1.5 bg-slate-900 rounded-xl border border-slate-800">
                  <ZeroGameCharacter pose={selectedPose} size="sm" isIcon={true} animated={false} />
                  <span className="text-[10px] text-slate-400">40px (Motstanderkort)</span>
                </div>
                <div className="flex items-center gap-2 p-1.5 bg-slate-900 rounded-xl border border-slate-800">
                  <ZeroGameCharacter pose={selectedPose} size="md" isIcon={true} animated={false} />
                  <span className="text-[10px] text-slate-400">64px (Botprofil)</span>
                </div>
              </div>
            </div>

            {/* Design Highlights List */}
            <div className="p-3 bg-slate-800/40 border border-slate-800 rounded-2xl text-[11px] text-slate-300 space-y-1">
              <span className="font-bold text-amber-300 block mb-0.5">
                Designforbedringer i ny spillstil:
              </span>
              <p>• <strong>Organisk kranium:</strong> Skulpturert hjelmhode med avrundede kinn og dybdeskygger fremfor flat sirkel.</p>
              <p>• <strong>Visir med brytning:</strong> Buede høylys, skjermrefleksjon og dyp nattblå bakgrunn.</p>
              <p>• <strong>Uttrykksfulle øyne:</strong> Flerlags glødegiving, mørk pupill og hvite lyspunkter gir karakteren ekte liv.</p>
              <p>• <strong>Mekaniske ledd & detaljer:</strong> Messingkrone, brystkjerne, øreventiler og leddede armer.</p>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-slate-800/80 mt-4 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            Lukk stilprøve
          </button>

          <div className="flex items-center gap-2">
            {onSelectPoseForGame && (
              <button
                type="button"
                onClick={() => {
                  onSelectPoseForGame(selectedPose);
                  onClose();
                }}
                className="px-4 py-2 bg-amber-400 hover:bg-amber-350 text-slate-950 rounded-xl text-xs font-bold transition-all shadow-md shadow-amber-400/20 cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Test denne posituren ved sjakkbrettet</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
