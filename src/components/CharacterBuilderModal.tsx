import React, { useState, useEffect } from 'react';
import {
  FigureBaseType,
  CustomFigureConfig,
  BuilderEmotion,
  BASE_FIGURE_INFO,
  DEFAULT_FIGURE_CONFIGS,
} from '../types/customBot';
import { BotProfile, BotColorVariant } from '../types/bot';
import { CustomFigureRenderer } from './character-builder/CustomFigureRenderer';
import {
  X,
  Sparkles,
  Dice5,
  Palette,
  RotateCcw,
  Check,
  Smile,
  Shield,
  Layers,
  Shirt,
  Eye,
  Crown,
  ChevronRight,
  Play,
  Flame,
  PawPrint,
  Heart,
  Rabbit,
  Bot,
  User,
} from 'lucide-react';

interface CharacterBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveCustomBot: (bot: BotProfile, selectImmediately?: boolean) => void;
  editingBot?: BotProfile | null;
}

// Preset color palettes
const COLOR_PALETTES = [
  { name: 'Drage-Flamme', primary: '#10B981', secondary: '#FDE047', accent: '#F59E0B' },
  { name: 'Vill-Rev Oransje', primary: '#F97316', secondary: '#FFEDD5', accent: '#F59E0B' },
  { name: 'Cyber Neon', primary: '#0EA5E9', secondary: '#0F172A', accent: '#22C55E' },
  { name: 'Sukkertøy Rosa', primary: '#EC4899', secondary: '#FCE7F3', accent: '#38BDF8' },
  { name: 'Sjakk-Gull', primary: '#F59E0B', secondary: '#FEF3C7', accent: '#38BDF8' },
  { name: 'Stormester Lilla', primary: '#8B5CF6', secondary: '#FDE047', accent: '#F43F5E' },
  { name: 'Kongeblå Ridder', primary: '#6366F1', secondary: '#E0E7FF', accent: '#F59E0B' },
  { name: 'Rubinrød Flamme', primary: '#EF4444', secondary: '#FEE2E2', accent: '#FBBF24' },
];

// Available options for categories
const EYES_OPTIONS = [
  { id: 'friendly_round', label: 'Vennlig anime', desc: 'Store snille pupiller med glimt' },
  { id: 'fierce_glow', label: 'Drageblikk', desc: 'Glødende mystiske reptiløyne' },
  { id: 'cat_pupils', label: 'Villkatt', desc: 'Skarpt jegerblikk' },
  { id: 'sparkle_anime', label: 'Stjerne-glans', desc: 'Ekstra søte stjerneøyne' },
  { id: 'digital_screen', label: 'Digital LED', desc: 'Pikselerte robot-piksler' },
];

const MOUTH_OPTIONS = [
  { id: 'big_smile', label: 'Stort smil', desc: 'Bredt, vennlig smil med tunge' },
  { id: 'bunny_teeth', label: 'Kanintenner', desc: 'Søte hvite fortenner' },
  { id: 'fangs', label: 'Hoggtenner', desc: 'Tøffe, lekne hjørnetenner' },
  { id: 'snout_whiskers', label: 'Snute & værhår', desc: 'Dyrevennlig værhårs-snute' },
  { id: 'tongue_smile', label: 'Gla-tunge', desc: 'Leken tunge som stikker ut' },
  { id: 'led_wave', label: 'Lydbølge-munn', desc: 'Digital roboteffekt' },
];

const HEAD_FEATURES_MAP: Record<FigureBaseType, { id: string; label: string; desc: string }[]> = {
  mythical: [
    { id: 'horns_dragon', label: 'Dragehorn', desc: 'Mektige krummede horn' },
    { id: 'horns_small', label: 'Små horn', desc: 'Søte dragespirer' },
    { id: 'horns_crown', label: 'Kronehorn', desc: 'Kongelig hornkrans' },
    { id: 'none', label: 'Uten horn', desc: 'Glatt fabelhode' },
  ],
  wild_animal: [
    { id: 'ears_predator', label: 'Villmark-ører', desc: 'Spisse jeger-ører' },
    { id: 'mane', label: 'Løvemanke', desc: 'Fyldig manke rundt hodet' },
    { id: 'ears_fox', label: 'Reveører', desc: 'Store, lyttende reveører' },
    { id: 'none', label: 'Enkle ører', desc: 'Runde bjørneører' },
  ],
  pet: [
    { id: 'ears_floppy', label: 'Hengeører', desc: 'Myke, lodne hundeører' },
    { id: 'ears_cat', label: 'Katteører', desc: 'Trekantede puseører' },
    { id: 'bunny_ears', label: 'Kaninører', desc: 'Lange sprettende ører' },
    { id: 'none', label: 'Korte ører', desc: 'Søte hamstereører' },
  ],
  rabbit: [
    { id: 'ears_one_bent', label: 'Ett bøyd øre', desc: 'Sjarmerende knekk i øret' },
    { id: 'bunny_ears', label: 'Lange kaninører', desc: 'Høye, sprettende ører' },
    { id: 'bunny_lop', label: 'Henge-kaninører', desc: 'Myke, lange hengeører' },
    { id: 'none', label: 'Korte ører', desc: 'Små runde kaninører' },
  ],
  robot: [
    { id: 'antenna_radar', label: 'Radar-antenne', desc: 'Lysende sensor og bolter' },
    { id: 'antenna_twin', label: 'Dobbel-antenne', desc: 'To cyber-følere' },
    { id: 'bolts_only', label: 'Hodebolter', desc: 'Kraftige titanbolter' },
    { id: 'none', label: 'Glatt hjelm', desc: 'Aerodynamisk cyberchassis' },
  ],
  human: [
    { id: 'hair_spiky', label: 'Piggsveis', desc: 'Tøft, spisst heltehår' },
    { id: 'hair_curly', label: 'Krøller', desc: 'Morsomt krøllete sjakkhår' },
    { id: 'hair_cap', label: 'Caps bak-frem', desc: 'Sporty sjakkstil' },
    { id: 'none', label: 'Kortklipt', desc: 'Klassisk frisyre' },
  ],
};

const BODY_FEATURES_MAP: Record<FigureBaseType, { id: string; label: string }[]> = {
  mythical: [
    { id: 'wings_dragon', label: 'Dragevinger' },
    { id: 'tail_dragon', label: 'Spydhale' },
    { id: 'cape', label: 'Flammekappe' },
    { id: 'none', label: 'Ingen' },
  ],
  wild_animal: [
    { id: 'fluffy_tail', label: 'Buskete hale' },
    { id: 'stripes', label: 'Striper & flekker' },
    { id: 'cape', label: 'Eventyrkappe' },
    { id: 'none', label: 'Ingen' },
  ],
  pet: [
    { id: 'fluffy_tail', label: 'Loddent halevift' },
    { id: 'spots', label: 'Dalmatiner-flekker' },
    { id: 'scarf', label: 'Strikkeskjerf' },
    { id: 'none', label: 'Ingen' },
  ],
  rabbit: [
    { id: 'cotton_tail', label: 'Fluffy kaninhale' },
    { id: 'scarf', label: 'Mester-skjerf' },
    { id: 'cape', label: 'Heltekappe' },
    { id: 'none', label: 'Ingen' },
  ],
  robot: [
    { id: 'thrusters', label: 'Rakett-dyser' },
    { id: 'battery_pack', label: 'Solcelle-rygg' },
    { id: 'none', label: 'Ingen' },
  ],
  human: [
    { id: 'scarf', label: 'Mester-skjerf' },
    { id: 'backpack', label: 'Sjakksekk' },
    { id: 'cape', label: 'Heltekappe' },
    { id: 'none', label: 'Ingen' },
  ],
};

const CLOTHING_OPTIONS = [
  { id: 'royal_cape', label: 'Kongelig kappe', desc: 'Rød silke med gullspenne' },
  { id: 'chess_vest', label: 'Sjakkvest', desc: 'Klassisk vest med gullknapper' },
  { id: 'hoodie', label: 'Hettegenser', desc: 'Kul og moderne stil' },
  { id: 'collar_bell', label: 'Halsbånd & bjelle', desc: 'Klingende sjarmør' },
  { id: 'armor_plate', label: 'Brystpanser', desc: 'Solid ridder-/robotpanser' },
  { id: 'plain', label: 'Naturlig / Enkel', desc: 'Uten ekstra klær' },
];

const ACCESSORY_OPTIONS = [
  { id: 'chess_crown', label: 'Sjakk-krone', icon: '👑', desc: 'Gullkrone med edelstener' },
  { id: 'cool_shades', label: 'Solbriller', icon: '🕶️', desc: 'Tøffe svarte briller' },
  { id: 'gold_medal', label: 'Gullmedalje', icon: '🥇', desc: 'Førsteplass i sjakklubben' },
  { id: 'bow_tie', label: 'Sløyfe', icon: '🎀', desc: 'Elegant rød tøysløyfe' },
  { id: 'none', label: 'Ingen tilbehør', icon: '✖️', desc: 'Helt uten pynt' },
];

const EMOTIONS_LIST: { id: BuilderEmotion; label: string; icon: string; desc: string }[] = [
  { id: 'glad', label: 'Glad', icon: '😄', desc: 'Fornøyd og klar til partiet' },
  { id: 'konsentrert', label: 'Konsentrert', icon: '🤔', desc: 'Beregner neste trekk' },
  { id: 'overrasket', label: 'Overrasket', icon: '😲', desc: 'Oi! Hva skjedde der?' },
  { id: 'fortvilet', label: 'Fortvilet', icon: '😱', desc: 'Mistet dronningen!' },
  { id: 'sint', label: 'Morsomt sint', icon: '😤', desc: 'Komisk damp ut av ørene' },
  { id: 'stolt', label: 'Stolt', icon: '😎', desc: 'Fant et mestertrekk!' },
  { id: 'nervos', label: 'Nervøs', icon: '😰', desc: 'Kongen står i sjakk' },
];

type CustomizerTab = 'base' | 'colors' | 'face' | 'features' | 'outfit' | 'identity';

export const CharacterBuilderModal: React.FC<CharacterBuilderModalProps> = ({
  isOpen,
  onClose,
  onSaveCustomBot,
  editingBot,
}) => {
  // If editing an existing bot, load its configuration, else default to 'mythical'
  const [selectedBase, setSelectedBase] = useState<FigureBaseType>(() => {
    return editingBot?.customFigure?.baseType || 'mythical';
  });

  const [figureConfig, setFigureConfig] = useState<CustomFigureConfig>(() => {
    if (editingBot?.customFigure) {
      return editingBot.customFigure;
    }
    return DEFAULT_FIGURE_CONFIGS.mythical;
  });

  const [activeTab, setActiveTab] = useState<CustomizerTab>('base');
  const [testedEmotion, setTestedEmotion] = useState<BuilderEmotion>('glad');

  // Bot Identity states
  const [botName, setBotName] = useState<string>(() => {
    return editingBot?.name || 'Sjakk-Dragen Flamme';
  });
  const [personality, setPersonality] = useState<string>(() => {
    return editingBot?.personality || 'Leken og magisk taktiker';
  });
  const [description, setDescription] = useState<string>(() => {
    return editingBot?.description || 'En personlig sjakkvenn skapt i OpenZero-byggeren.';
  });

  // Sync state whenever modal opens or editingBot changes
  useEffect(() => {
    if (!isOpen) return;
    if (editingBot) {
      const config = editingBot.customFigure || DEFAULT_FIGURE_CONFIGS.robot;
      setSelectedBase(config.baseType);
      setFigureConfig(config);
      setBotName(editingBot.name);
      setPersonality(editingBot.personality);
      setDescription(editingBot.description);
      setActiveTab('colors');
    } else {
      setSelectedBase('mythical');
      setFigureConfig(DEFAULT_FIGURE_CONFIGS.mythical);
      setBotName('Sjakk-Dragen Flamme');
      setPersonality('Leken og magisk taktiker');
      setDescription('En personlig sjakkvenn skapt i OpenZero-byggeren.');
      setActiveTab('base');
    }
  }, [isOpen, editingBot]);

  if (!isOpen) return null;

  // Change base silhouette and apply appropriate defaults
  const handleSelectBase = (newBase: FigureBaseType) => {
    setSelectedBase(newBase);
    const preset = DEFAULT_FIGURE_CONFIGS[newBase];
    setFigureConfig({
      ...preset,
      primaryColor: preset.primaryColor,
      secondaryColor: preset.secondaryColor,
      accentColor: preset.accentColor,
    });
    // If name is still placeholder from another base, suggest a new one
    if (!editingBot) {
      const info = BASE_FIGURE_INFO[newBase];
      const randomName = info.sampleNames[Math.floor(Math.random() * info.sampleNames.length)];
      setBotName(randomName);
      setPersonality(`Leken ${info.title.toLowerCase()}-sjakkspiller`);
    }
    setActiveTab('colors');
  };

  // "Overrask meg!" Randomizer
  const handleSurpriseMe = () => {
    const baseTypes: FigureBaseType[] = ['mythical', 'wild_animal', 'pet', 'rabbit', 'robot', 'human'];
    const chosenBase = baseTypes[Math.floor(Math.random() * baseTypes.length)];
    setSelectedBase(chosenBase);

    const randomPalette = COLOR_PALETTES[Math.floor(Math.random() * COLOR_PALETTES.length)];
    const randomEye = EYES_OPTIONS[Math.floor(Math.random() * EYES_OPTIONS.length)].id;
    const randomMouth = MOUTH_OPTIONS[Math.floor(Math.random() * MOUTH_OPTIONS.length)].id;

    const headList = HEAD_FEATURES_MAP[chosenBase];
    const randomHead = headList[Math.floor(Math.random() * headList.length)].id;

    const bodyList = BODY_FEATURES_MAP[chosenBase];
    const randomBody = bodyList[Math.floor(Math.random() * bodyList.length)].id;

    const randomClothing = CLOTHING_OPTIONS[Math.floor(Math.random() * CLOTHING_OPTIONS.length)].id;
    const randomAccessory = ACCESSORY_OPTIONS[Math.floor(Math.random() * ACCESSORY_OPTIONS.length)].id;

    setFigureConfig({
      baseType: chosenBase,
      primaryColor: randomPalette.primary,
      secondaryColor: randomPalette.secondary,
      accentColor: randomPalette.accent,
      bodyShape: DEFAULT_FIGURE_CONFIGS[chosenBase].bodyShape,
      eyeType: randomEye,
      eyebrowType: 'expressive',
      mouthType: randomMouth,
      noseType: DEFAULT_FIGURE_CONFIGS[chosenBase].noseType,
      headFeature: randomHead,
      bodyFeature: randomBody,
      clothing: randomClothing,
      accessory: randomAccessory,
    });

    const info = BASE_FIGURE_INFO[chosenBase];
    const randomName = info.sampleNames[Math.floor(Math.random() * info.sampleNames.length)];
    setBotName(randomName);
    setPersonality(`Morsom og overraskende ${info.title.toLowerCase()}`);
  };

  // "Tilfeldige farger"
  const handleRandomizeColors = () => {
    const randomPalette = COLOR_PALETTES[Math.floor(Math.random() * COLOR_PALETTES.length)];
    setFigureConfig((prev) => ({
      ...prev,
      primaryColor: randomPalette.primary,
      secondaryColor: randomPalette.secondary,
      accentColor: randomPalette.accent,
    }));
  };

  // "Tilbakestill"
  const handleReset = () => {
    const preset = DEFAULT_FIGURE_CONFIGS[selectedBase];
    setFigureConfig(preset);
  };

  // Map primary color to existing BotColorVariant for fallback
  const getBotColorVariant = (hex: string): BotColorVariant => {
    if (hex.includes('0EA5E9') || hex.includes('38BDF8')) return 'sky';
    if (hex.includes('10B981')) return 'emerald';
    if (hex.includes('8B5CF6') || hex.includes('6366F1')) return 'purple';
    if (hex.includes('EC4899') || hex.includes('EF4444')) return 'rose';
    if (hex.includes('F97316')) return 'amber';
    return 'amber';
  };

  const handleSaveBot = (selectImmediately = true) => {
    const finalName = botName.trim() || 'Min Sjakkvenn';
    const finalBot: BotProfile = {
      id: editingBot ? editingBot.id : `custom-bot-${Date.now()}`,
      name: finalName,
      version: editingBot?.version || 'v1.0-egen',
      avatarColor: getBotColorVariant(figureConfig.primaryColor),
      description: description.trim() || 'En egendesignet OpenZero-figur.',
      personality: personality.trim() || 'Leken og modig sjakkpartner',
      status: 'Tilfeldige lovlige trekk',
      learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
      isBaseBot: editingBot?.isBaseBot ?? false,
      isCustomFigure: true,
      customFigure: figureConfig,
      createdAt: editingBot?.createdAt || new Date().toLocaleDateString('no-NO'),
      strategyNotes: editingBot?.strategyNotes || 'Bruk figurens styrke og finn gode sjakktrekk!',
      selectedTactics: editingBot?.selectedTactics || ['Kontroller sentrum (e4/d4)'],
      selfPlayedGames: editingBot?.selfPlayedGames ?? 0,
      trainingTarget: editingBot?.trainingTarget ?? 100,
    };

    onSaveCustomBot(finalBot, selectImmediately);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-4xl w-full p-4 sm:p-6 shadow-2xl relative max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3 mb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-100 flex items-center gap-2">
                <span>{editingBot ? 'Rediger sjakkfigur' : 'Lag din egen sjakkbot'}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-400/10 text-amber-400 border border-amber-400/30 font-semibold">
                  Figurbygger
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Skap et levende fabeldyr, vilt dyr, kjæledyr, robot eller menneske til sjakkbordet!
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            title="Lukk"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Fun Quick Actions Bar */}
        <div className="flex items-center justify-between gap-2 p-2 bg-slate-950/70 border border-slate-800 rounded-2xl mb-4 shrink-0 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSurpriseMe}
              className="px-3 py-1.5 bg-gradient-to-r from-amber-500/20 to-rose-500/20 hover:from-amber-500/30 hover:to-rose-500/30 border border-amber-500/40 text-amber-300 hover:text-amber-200 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              title="Sett sammen en helt tilfeldig og morsom figur!"
            >
              <Dice5 className="w-4 h-4 text-amber-400" />
              <span>Overrask meg!</span>
            </button>

            <button
              type="button"
              onClick={handleRandomizeColors}
              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Bytt til en ny tilfeldig fargepalett"
            >
              <Palette className="w-3.5 h-3.5 text-sky-400" />
              <span>Tilfeldige farger</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="px-2.5 py-1.5 text-slate-400 hover:text-slate-200 text-xs font-medium rounded-xl hover:bg-slate-800 transition-colors flex items-center gap-1 cursor-pointer"
              title="Nullstill figuren til standard"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tilbakestill</span>
            </button>
          </div>

          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Direkte forhåndsvisning</span>
          </div>
        </div>

        {/* Main 2-Column Workspace: Left Preview & Emotion Tester | Right Categories & Controls */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 flex-1 overflow-y-auto pr-1">
          {/* LEFT COLUMN: Large Live Figure Preview & Live Emotion Station */}
          <div className="md:col-span-5 flex flex-col items-center justify-between p-4 bg-slate-950/60 rounded-2xl border border-slate-800/90 text-center">
            {/* Base Type Indicator Banner */}
            <div className="w-full flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
                {BASE_FIGURE_INFO[selectedBase].title}
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300 font-medium">
                {BASE_FIGURE_INFO[selectedBase].badge}
              </span>
            </div>

            {/* BIG LIVE FIGURE SVG PREVIEW */}
            <div className="w-full py-4 flex flex-col items-center justify-center relative">
              <CustomFigureRenderer
                config={figureConfig}
                emotion={testedEmotion}
                size="lg"
              />
              <span className="mt-2 text-xs font-bold text-slate-200">
                {botName || 'Min Sjakkfigur'}
              </span>
              <p className="text-[11px] text-slate-400">
                Viser følelse: <strong className="text-amber-300">{testedEmotion}</strong>
              </p>
            </div>

            {/* LIVE EMOTION TESTER: Test all 7 emotions! */}
            <div className="w-full pt-3 border-t border-slate-800">
              <label className="block text-[11px] font-bold text-slate-300 mb-2 flex items-center justify-center gap-1">
                <Smile className="w-3.5 h-3.5 text-amber-400" />
                <span>Test figurens 7 følelsesuttrykk:</span>
              </label>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {EMOTIONS_LIST.map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => setTestedEmotion(em.id)}
                    className={`p-1.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                      testedEmotion === em.id
                        ? 'bg-amber-400 text-slate-950 border-amber-400 font-bold shadow-md scale-105'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                    title={em.desc}
                  >
                    <span className="text-base">{em.icon}</span>
                    <span className="text-[9px] mt-0.5 leading-tight truncate w-full">
                      {em.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Step & Category Tabs & Visual Choice Grid */}
          <div className="md:col-span-7 flex flex-col justify-between">
            <div>
              {/* Category Navigation Tabs */}
              <div className="flex items-center gap-1.5 p-1 bg-slate-950/80 rounded-2xl border border-slate-800 mb-4 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab('base')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                    activeTab === 'base'
                      ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>1. Grunnform</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('colors')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                    activeTab === 'colors'
                      ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>2. Farger</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('face')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                    activeTab === 'face'
                      ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>3. Ansikt</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('features')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                    activeTab === 'features'
                      ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>4. Trekk</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('outfit')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                    activeTab === 'outfit'
                      ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Shirt className="w-3.5 h-3.5" />
                  <span>5. Klær & Pynt</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('identity')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                    activeTab === 'identity'
                      ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>6. Navn</span>
                </button>
              </div>

              {/* TAB 1: GRUNNFORM (6 distinct base silhouettes) */}
              {activeTab === 'base' && (
                <div className="space-y-3 animate-in fade-in duration-150">
                  <div className="text-xs text-slate-300 font-medium mb-1">
                    Velg én av de seks grunnformene. Hver form har sin egen unike kroppsform og personlighet:
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* 1. Fabeldyr */}
                    <button
                      type="button"
                      onClick={() => handleSelectBase('mythical')}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                        selectedBase === 'mythical'
                          ? 'bg-emerald-500/15 border-emerald-500 ring-2 ring-emerald-500/40 text-slate-100'
                          : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                        <Flame className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-100">Fabeldyr</span>
                          {selectedBase === 'mythical' && <Check className="w-4 h-4 text-emerald-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
                          Drager og fugl Føniks med horn, vinger og flammer.
                        </p>
                      </div>
                    </button>

                    {/* 2. Kanin */}
                    <button
                      type="button"
                      onClick={() => handleSelectBase('rabbit')}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                        selectedBase === 'rabbit'
                          ? 'bg-pink-500/15 border-pink-400 ring-2 ring-pink-400/40 text-slate-100'
                          : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-pink-500/20 border border-pink-400/30 flex items-center justify-center text-pink-400 shrink-0">
                        <Rabbit className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-100">Kanin</span>
                          {selectedBase === 'rabbit' && <Check className="w-4 h-4 text-pink-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
                          Sprettende sjakkkanin med lange ører, fortenner og fluffy hale.
                        </p>
                      </div>
                    </button>

                    {/* 3. Kjæledyr */}
                    <button
                      type="button"
                      onClick={() => handleSelectBase('pet')}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                        selectedBase === 'pet'
                          ? 'bg-amber-500/15 border-amber-400 ring-2 ring-amber-400/40 text-slate-100'
                          : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
                        <Heart className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-100">Kjæledyr</span>
                          {selectedBase === 'pet' && <Check className="w-4 h-4 text-amber-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
                          Trofast valp eller pus med hengeører, halsbånd og snute.
                        </p>
                      </div>
                    </button>

                    {/* 4. Ville dyr */}
                    <button
                      type="button"
                      onClick={() => handleSelectBase('wild_animal')}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                        selectedBase === 'wild_animal'
                          ? 'bg-orange-500/15 border-orange-500 ring-2 ring-orange-500/40 text-slate-100'
                          : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-orange-500/20 border border-orange-500/30 flex items-center justify-center text-orange-400 shrink-0">
                        <PawPrint className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-100">Ville dyr</span>
                          {selectedBase === 'wild_animal' && <Check className="w-4 h-4 text-orange-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
                          Løve, tiger, rev og ulv med manke og jegerblikk.
                        </p>
                      </div>
                    </button>

                    {/* 5. Robot */}
                    <button
                      type="button"
                      onClick={() => handleSelectBase('robot')}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                        selectedBase === 'robot'
                          ? 'bg-sky-500/15 border-sky-500 ring-2 ring-sky-500/40 text-slate-100'
                          : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                        <Bot className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-100">Robot</span>
                          {selectedBase === 'robot' && <Check className="w-4 h-4 text-sky-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
                          Androide med antenne, skjerm og lysende sensorer.
                        </p>
                      </div>
                    </button>

                    {/* 6. Menneske */}
                    <button
                      type="button"
                      onClick={() => handleSelectBase('human')}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                        selectedBase === 'human'
                          ? 'bg-purple-500/15 border-purple-500 ring-2 ring-purple-500/40 text-slate-100'
                          : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
                        <User className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-100">Menneske</span>
                          {selectedBase === 'human' && <Check className="w-4 h-4 text-purple-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-tight">
                          Ung sjakkmester, ridder eller helt med caps, sveis og hettegenser.
                        </p>
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: FARGER */}
              {activeTab === 'colors' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-2">
                      Harmoniske fargepaletter:
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {COLOR_PALETTES.map((pal) => {
                        const isSelected =
                          figureConfig.primaryColor === pal.primary &&
                          figureConfig.secondaryColor === pal.secondary;
                        return (
                          <button
                            key={pal.name}
                            type="button"
                            onClick={() => {
                              setFigureConfig((prev) => ({
                                ...prev,
                                primaryColor: pal.primary,
                                secondaryColor: pal.secondary,
                                accentColor: pal.accent,
                              }));
                            }}
                            className={`p-2 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                              isSelected
                                ? 'bg-amber-400/10 border-amber-400 ring-2 ring-amber-400/30'
                                : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-4 h-4 rounded-full border border-slate-700"
                                style={{ backgroundColor: pal.primary }}
                              />
                              <span
                                className="w-4 h-4 rounded-full border border-slate-700"
                                style={{ backgroundColor: pal.secondary }}
                              />
                              <span
                                className="w-4 h-4 rounded-full border border-slate-700"
                                style={{ backgroundColor: pal.accent }}
                              />
                            </div>
                            <span className="text-[11px] font-semibold text-slate-200 truncate">
                              {pal.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom color pickers */}
                  <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-2xl flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">Hovedfarge</label>
                      <input
                        type="color"
                        value={figureConfig.primaryColor}
                        onChange={(e) =>
                          setFigureConfig((prev) => ({ ...prev, primaryColor: e.target.value }))
                        }
                        className="w-10 h-8 rounded-lg cursor-pointer bg-slate-800 border border-slate-700"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">Sekundærfarge</label>
                      <input
                        type="color"
                        value={figureConfig.secondaryColor}
                        onChange={(e) =>
                          setFigureConfig((prev) => ({ ...prev, secondaryColor: e.target.value }))
                        }
                        className="w-10 h-8 rounded-lg cursor-pointer bg-slate-800 border border-slate-700"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">Aksent/Øyne</label>
                      <input
                        type="color"
                        value={figureConfig.accentColor}
                        onChange={(e) =>
                          setFigureConfig((prev) => ({ ...prev, accentColor: e.target.value }))
                        }
                        className="w-10 h-8 rounded-lg cursor-pointer bg-slate-800 border border-slate-700"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: ANSIKT (Øyne & Munn) */}
              {activeTab === 'face' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-2">Øyne og blikk:</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {EYES_OPTIONS.map((opt) => {
                        const isSelected = figureConfig.eyeType === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFigureConfig((prev) => ({ ...prev, eyeType: opt.id }))
                            }
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-400/10 border-amber-400 ring-2 ring-amber-400/30'
                                : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-400'
                            }`}
                          >
                            <span className="text-xs font-bold text-slate-200 block">{opt.label}</span>
                            <span className="text-[10px] text-slate-400 leading-tight block mt-0.5">
                              {opt.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-2">Munn & detaljer:</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {MOUTH_OPTIONS.map((opt) => {
                        const isSelected = figureConfig.mouthType === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFigureConfig((prev) => ({ ...prev, mouthType: opt.id }))
                            }
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-400/10 border-amber-400 ring-2 ring-amber-400/30'
                                : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-400'
                            }`}
                          >
                            <span className="text-xs font-bold text-slate-200 block">{opt.label}</span>
                            <span className="text-[10px] text-slate-400 leading-tight block mt-0.5">
                              {opt.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: KARAKTERTREKK (Ører, Horn, Hår, Vinger, Hale) */}
              {activeTab === 'features' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-2">
                      Hodetilpasning for {BASE_FIGURE_INFO[selectedBase].title}:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(HEAD_FEATURES_MAP[selectedBase] || []).map((opt) => {
                        const isSelected = figureConfig.headFeature === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFigureConfig((prev) => ({ ...prev, headFeature: opt.id }))
                            }
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-400/10 border-amber-400 ring-2 ring-amber-400/30'
                                : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-400'
                            }`}
                          >
                            <span className="text-xs font-bold text-slate-200 block">{opt.label}</span>
                            <span className="text-[10px] text-slate-400 leading-tight block mt-0.5">
                              {opt.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-2">
                      Vinger, hale & ryggtrekk:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(BODY_FEATURES_MAP[selectedBase] || []).map((opt) => {
                        const isSelected = figureConfig.bodyFeature === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFigureConfig((prev) => ({ ...prev, bodyFeature: opt.id }))
                            }
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-400/10 border-amber-400 ring-2 ring-amber-400/30'
                                : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-400'
                            }`}
                          >
                            <span className="text-xs font-bold text-slate-200 block">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: KLÆR & PYNT */}
              {activeTab === 'outfit' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-2">Klær og drakt:</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {CLOTHING_OPTIONS.map((opt) => {
                        const isSelected = figureConfig.clothing === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFigureConfig((prev) => ({ ...prev, clothing: opt.id }))
                            }
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-400/10 border-amber-400 ring-2 ring-amber-400/30'
                                : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-400'
                            }`}
                          >
                            <span className="text-xs font-bold text-slate-200 block">{opt.label}</span>
                            <span className="text-[10px] text-slate-400 leading-tight block mt-0.5">
                              {opt.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-2">Hodeplagg & tilbehør:</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {ACCESSORY_OPTIONS.map((opt) => {
                        const isSelected = figureConfig.accessory === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFigureConfig((prev) => ({ ...prev, accessory: opt.id }))
                            }
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-400/10 border-amber-400 ring-2 ring-amber-400/30'
                                : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/80 text-slate-400'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="text-base">{opt.icon}</span>
                              <span className="text-xs font-bold text-slate-200">{opt.label}</span>
                            </div>
                            <span className="text-[10px] text-slate-400 leading-tight block mt-0.5">
                              {opt.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: NAVN & IDENTITET */}
              {activeTab === 'identity' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-1">Botens navn:</label>
                    <input
                      type="text"
                      value={botName}
                      onChange={(e) => setBotName(e.target.value)}
                      placeholder="f.eks. Flamme-Dragen, Turbo-Pus..."
                      maxLength={24}
                      className="w-full bg-slate-800 border border-slate-700 text-slate-100 text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                    {/* Suggested quick names */}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      <span className="text-[10px] text-slate-400">Forslag:</span>
                      {BASE_FIGURE_INFO[selectedBase].sampleNames.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => setBotName(name)}
                          className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 cursor-pointer"
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-1">
                      Personlighet & spillestil:
                    </label>
                    <input
                      type="text"
                      value={personality}
                      onChange={(e) => setPersonality(e.target.value)}
                      placeholder="f.eks. Modig angrepsspiller, listig som en rev..."
                      maxLength={40}
                      className="w-full bg-slate-800 border border-slate-700 text-slate-100 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-200 mb-1">Beskrivelse:</label>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Kort beskrivelse av botten..."
                      maxLength={100}
                      className="w-full bg-slate-800 border border-slate-700 text-slate-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions Bar */}
            <div className="pt-4 mt-4 border-t border-slate-800/90 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-semibold text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
              >
                Avbryt
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveBot(false)}
                  className="px-4 py-2.5 text-xs font-bold text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-750 border border-slate-700 rounded-xl transition-all cursor-pointer"
                  title="Lagre botten i Mine botter"
                >
                  <span>Lagre i Mine botter</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveBot(true)}
                  className="px-5 py-2.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-350 rounded-xl transition-all shadow-md shadow-amber-400/25 flex items-center gap-2 cursor-pointer"
                  title="Lagre botten og start et parti mot den med en gang"
                >
                  <Play className="w-3.5 h-3.5 fill-slate-950" />
                  <span>Lagre & spill mot botten</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
