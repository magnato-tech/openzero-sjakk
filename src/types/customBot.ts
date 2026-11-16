import { BotEmotion } from './emotion';

export type FigureBaseType = 'mythical' | 'wild_animal' | 'pet' | 'rabbit' | 'robot' | 'human';

export type BuilderEmotion =
  | 'glad'
  | 'konsentrert'
  | 'overrasket'
  | 'fortvilet'
  | 'sint'
  | 'stolt'
  | 'nervos';

export interface CustomFigureConfig {
  baseType: FigureBaseType;
  // Farger
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  // Kroppsform & ansikt
  bodyShape: string;
  eyeType: string;
  eyebrowType: string;
  mouthType: string;
  noseType: string;
  // Karaktertrekk (ører, horn, vinger, hår)
  headFeature: string;
  bodyFeature: string;
  // Klær & tilbehør
  clothing: string;
  accessory: string;
}

export interface BaseTypeMetadata {
  id: FigureBaseType;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  defaultColors: {
    primary: string;
    secondary: string;
    accent: string;
  };
  sampleNames: string[];
}

export const BASE_FIGURE_INFO: Record<FigureBaseType, BaseTypeMetadata> = {
  mythical: {
    id: 'mythical',
    title: 'Fabeldyr',
    subtitle: 'Drage, fugl Føniks & magiske vesener',
    description: 'Dragehorn, mektige vinger og glødende skjell. Perfekt for dramatiske og magiske trekk på sjakkbrettet.',
    badge: 'Magisk & mektig',
    defaultColors: {
      primary: '#10B981', // emerald
      secondary: '#F59E0B', // amber bukmønster
      accent: '#FBBF24',
    },
    sampleNames: ['Føniks Storm', 'Sjakk-Dragen Flamme', 'Draco v1', 'Smaragd-Ormen'],
  },
  wild_animal: {
    id: 'wild_animal',
    title: 'Ville dyr',
    subtitle: 'Løve, tiger, rev & ulv',
    description: 'Manke, villmarkens pels, værhår og skarpt jegerblikk. Liker dristige angrep og raske springere.',
    badge: 'Modig & listig',
    defaultColors: {
      primary: '#F97316', // orange fox/tiger
      secondary: '#FED7AA',
      accent: '#FBBF24',
    },
    sampleNames: ['Løvehjerte', 'Reven Sly', 'Tiger-Taktikk', 'Ulve-Blikk'],
  },
  pet: {
    id: 'pet',
    title: 'Kjæledyr',
    subtitle: 'Hund & katt',
    description: 'Sjarmerende hengeører, snute, myk pels og hengiven sjakkstil. Alltid en god venn ved brettet.',
    badge: 'Søt & trofast',
    defaultColors: {
      primary: '#FBBF24', // golden puppy
      secondary: '#FEF3C7',
      accent: '#38BDF8',
    },
    sampleNames: ['Bobby Boff', 'Sjakk-Pus', 'Pote-Mesteren', 'Bamse-Venn'],
  },
  rabbit: {
    id: 'rabbit',
    title: 'Kanin',
    subtitle: 'Sprettende kanin & hare',
    description: 'Lange sprettende kaninører, søte fortenner, rosa snute og fluffy halefusk. Elsker raske springerhopp!',
    badge: 'Rask & spretten',
    defaultColors: {
      primary: '#EC4899', // rose pink
      secondary: '#FCE7F3',
      accent: '#38BDF8',
    },
    sampleNames: ['Kanon-Kaninen', 'Hoppe-Hare', 'Sprint-Kanin', 'Lille Trampe'],
  },
  robot: {
    id: 'robot',
    title: 'Robot',
    subtitle: 'Futuristisk androide & datamaskin',
    description: 'Digitale sensorer, neonlys, mekaniske ledd og lynraske beregninger for fremtidens sjakkspill.',
    badge: 'Høyteknologisk',
    defaultColors: {
      primary: '#38BDF8', // sky cyan
      secondary: '#1E293B',
      accent: '#34D399',
    },
    sampleNames: ['Zero v0.1', 'CyberZero 2000', 'Byte-Bot', 'Kvantum-Konge'],
  },
  human: {
    id: 'human',
    title: 'Menneske',
    subtitle: 'Ung sjakkmester, ridder & helt',
    description: 'Tøffe frisyrer, hettegenser eller ridderkrone. Barnets personlige representant på sjakkbrettet.',
    badge: 'Mesterspire',
    defaultColors: {
      primary: '#8B5CF6', // purple jacket/hoodie
      secondary: '#FDE047',
      accent: '#F43F5E',
    },
    sampleNames: ['Mester Mia', 'Sjakk-Oliver', 'Lille Stormester', 'Kaptein Kasparov'],
  },
};

// Preset default configs for each of the 6 base forms
export const DEFAULT_FIGURE_CONFIGS: Record<FigureBaseType, CustomFigureConfig> = {
  mythical: {
    baseType: 'mythical',
    primaryColor: '#10B981',
    secondaryColor: '#FDE047',
    accentColor: '#F59E0B',
    bodyShape: 'dragon_scales',
    eyeType: 'fierce_glow',
    eyebrowType: 'bold',
    mouthType: 'fangs',
    noseType: 'dragon_snout',
    headFeature: 'horns_dragon',
    bodyFeature: 'wings_dragon',
    clothing: 'royal_cape',
    accessory: 'chess_crown',
  },
  wild_animal: {
    baseType: 'wild_animal',
    primaryColor: '#F97316',
    secondaryColor: '#FFEDD5',
    accentColor: '#F59E0B',
    bodyShape: 'fur_mane',
    eyeType: 'cat_pupils',
    eyebrowType: 'expressive',
    mouthType: 'snout_whiskers',
    noseType: 'button_nose',
    headFeature: 'ears_predator',
    bodyFeature: 'fluffy_tail',
    clothing: 'chess_vest',
    accessory: 'gold_medal',
  },
  pet: {
    baseType: 'pet',
    primaryColor: '#FBBF24',
    secondaryColor: '#FEF3C7',
    accentColor: '#38BDF8',
    bodyShape: 'round_fluff',
    eyeType: 'sparkle_anime',
    eyebrowType: 'curved',
    mouthType: 'tongue_smile',
    noseType: 'button_nose',
    headFeature: 'ears_floppy',
    bodyFeature: 'fluffy_tail',
    clothing: 'collar_bell',
    accessory: 'bow_tie',
  },
  rabbit: {
    baseType: 'rabbit',
    primaryColor: '#EC4899',
    secondaryColor: '#FCE7F3',
    accentColor: '#38BDF8',
    bodyShape: 'bunny_hopper',
    eyeType: 'sparkle_anime',
    eyebrowType: 'curved',
    mouthType: 'bunny_teeth',
    noseType: 'bunny_nose',
    headFeature: 'ears_one_bent',
    bodyFeature: 'cotton_tail',
    clothing: 'chess_vest',
    accessory: 'bow_tie',
  },
  robot: {
    baseType: 'robot',
    primaryColor: '#0EA5E9',
    secondaryColor: '#0F172A',
    accentColor: '#22C55E',
    bodyShape: 'cyber_mech',
    eyeType: 'digital_screen',
    eyebrowType: 'normal',
    mouthType: 'led_wave',
    noseType: 'sensor_grid',
    headFeature: 'antenna_radar',
    bodyFeature: 'thrusters',
    clothing: 'armor_plate',
    accessory: 'cool_shades',
  },
  human: {
    baseType: 'human',
    primaryColor: '#6366F1',
    secondaryColor: '#FED7AA',
    accentColor: '#F43F5E',
    bodyShape: 'hero_kid',
    eyeType: 'friendly_round',
    eyebrowType: 'expressive',
    mouthType: 'big_smile',
    noseType: 'button_nose',
    headFeature: 'hair_spiky',
    bodyFeature: 'scarf',
    clothing: 'hoodie',
    accessory: 'cool_shades',
  },
};

// Map chess game emotions to builder emotion keys
export function mapGameEmotionToBuilder(emotion: BotEmotion): BuilderEmotion {
  switch (emotion) {
    case 'neutral':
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
    case 'draw':
      return 'glad';
    default:
      return 'glad';
  }
}
