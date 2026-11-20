import { Chess } from 'chess.js';
import {
  LabTournamentBot,
  getBotBrainFormat,
  getBotFormatGames,
  getBotFormatRating,
  getBotSearchDepth,
} from '../neuralLab/labTournamentBots';
import { MIN_RATING_GAMES, ratingStatusFor, shelfSlotForRating } from '../neuralLab/brainInspection';
import type { ShelfCandidate, ShelfPlan } from './avachessBrainExport';
import { createNetForFeatureSet8x8, encodeStateForNet8x8, FEATURE_SET_8X8_DIMS } from '../neuralLab/featureSets8x8';
import { PARAMS_8MV2_D } from '../neuralLab/expandV6To8';
import {
  createEightByEightNet,
  encodeState8x8ToTensor,
  INPUT_DIM_8X8,
  TOTAL_PARAMS_8X8,
} from '../neuralLab/eightByEightBrain';

/**
 * Eksport av 8×8-hjerner til AvaChess, i to familier med hvert sitt bibliotek:
 *  - '8x8-m':  8M, 842 inntak, 124 545 parametre (vanlig inntak)
 *  - '8x8-v2': 8MV2, 2122 inntak (inntakssett D med sjakkfakta), 288 385 parametre
 * Pakkeformat følger AvaChess sitt eksisterende bibliotek (`/api/bot-library/v1`, `board` i stien):
 *  - 8M:   `openzero-brain.v1`, board '8x8' (AvaChess støtter dette allerede)
 *  - 8MV2: `openzero-brain.v2`, board '8x8-v2' (nytt)
 * Beskrevet i docs/avachess-8mv2-kontrakt.md og docs/avachess-endringer-v2.md.
 * Rating er påkrevd: en bot uten målt rating på 8×8 kan ikke eksporteres. Bare D0 eksporteres.
 */

export const BRAIN_V1_SCHEMA = 'openzero-brain.v1';
export const BRAIN_V2_SCHEMA = 'openzero-brain.v2';
export const ENCODING_8MV2 = 'openzero-8x8-state2122-d.v1';
export const ENCODING_8M = 'openzero-8x8-state842.v1';

export type Family8x8 = '8x8-m' | '8x8-v2';

export interface FamilyInfo {
  family: Family8x8;
  /** Pakkens schema og board-verdi (AvaChess sin sti: /brains/<board>/<rating>). */
  schema: typeof BRAIN_V1_SCHEMA | typeof BRAIN_V2_SCHEMA;
  board: '8x8' | '8x8-v2';
  label: string;
  encoding: string;
  inputDim: number;
  paramCount: number;
}

export const FAMILY_INFO: Record<Family8x8, FamilyInfo> = {
  '8x8-m': { family: '8x8-m', schema: BRAIN_V1_SCHEMA, board: '8x8', label: '8M', encoding: ENCODING_8M, inputDim: INPUT_DIM_8X8, paramCount: TOTAL_PARAMS_8X8 },
  '8x8-v2': { family: '8x8-v2', schema: BRAIN_V2_SCHEMA, board: '8x8-v2', label: '8MV2', encoding: ENCODING_8MV2, inputDim: 2122, paramCount: PARAMS_8MV2_D },
};

export interface BrainPackageV2 {
  schema: typeof BRAIN_V1_SCHEMA | typeof BRAIN_V2_SCHEMA;
  board: '8x8' | '8x8-v2';
  rating: number;
  network: {
    type: 'openzero-mlp-value.v1';
    encoding: string;
    inputDim: number;
    hidden1: 128;
    hidden2: 128;
    activations: ['relu', 'relu', 'tanh'];
    paramCount: number;
    paramsF32Base64: string;
    sha256: string;
  };
  policy: {
    type: 'openzero-1ply-value.v1';
    tieBreakNoise: 0.015;
    mateInOne: 'always';
  };
}

const CHUNK = 0x8000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeParams(params: ArrayLike<number>, count: number): { base64: string; bytes: Uint8Array } {
  const bytes = new Uint8Array(count * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < count; i++) view.setFloat32(i * 4, params[i], true);
  return { base64: bytesToBase64(bytes), bytes };
}

function decodeParams(base64: string): Float32Array {
  const bytes = base64ToBytes(base64);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(Math.floor(bytes.length / 4));
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Rating som partall 100–2000 (samme stige som 5×5), slik pakken har den. */
export function ratingSlot8MV2(rating: number): number {
  return Math.min(2000, Math.max(100, 2 * Math.round(rating / 2)));
}

/** Hvilken 8×8-familie en bot hører til, eller null (ikke en 8×8-hjerne). */
export function familyOfBot(bot: Pick<LabTournamentBot, 'brainFormat' | 'featureSet'>): Family8x8 | null {
  if (getBotBrainFormat(bot) !== '8x8') return null;
  if (bot.featureSet === 'D') return '8x8-v2';
  if (bot.featureSet === undefined) return '8x8-m';
  return null;
}

/** True for botter som er 8MV2 (8×8-hjerne med inntakssett D). */
export function isBot8MV2(bot: Pick<LabTournamentBot, 'brainFormat' | 'featureSet'>): boolean {
  return familyOfBot(bot) === '8x8-v2';
}

/** Grunnen til at en 8×8-bot ikke kan eksporteres, eller null hvis den kan. */
export function exportBlocker8x8(bot: LabTournamentBot): string | null {
  const family = familyOfBot(bot);
  if (family === null) return 'Ikke en 8×8-bot (8M eller 8MV2)';
  const info = FAMILY_INFO[family];
  if (getBotSearchDepth(bot) !== 0) return 'D1 eksporteres ikke ennå (bare D0)';
  if (bot.weights?.params?.length !== info.paramCount) return 'Vektene mangler eller har feil lengde';
  const rating = getBotFormatRating(bot, '8x8');
  const games = getBotFormatGames(bot, '8x8');
  if (rating === null || games === 0) return 'Ikke målt på 8×8 (ingen rating)';
  if (games < MIN_RATING_GAMES) return `Under ${MIN_RATING_GAMES} ratingpartier på 8×8 (har ${games})`;
  return null;
}
export const exportBlocker8MV2 = exportBlocker8x8;

export async function buildBrainPackage8x8(bot: LabTournamentBot): Promise<BrainPackageV2> {
  const blocker = exportBlocker8x8(bot);
  if (blocker) throw new Error(`${bot.mTag}: ${blocker}`);
  const info = FAMILY_INFO[familyOfBot(bot) as Family8x8];
  const rating = ratingSlot8MV2(getBotFormatRating(bot, '8x8') as number);
  const { base64, bytes } = encodeParams(bot.weights.params, info.paramCount);
  return {
    schema: info.schema,
    board: info.board,
    rating,
    network: {
      type: 'openzero-mlp-value.v1',
      encoding: info.encoding,
      inputDim: info.inputDim,
      hidden1: 128,
      hidden2: 128,
      activations: ['relu', 'relu', 'tanh'],
      paramCount: info.paramCount,
      paramsF32Base64: base64,
      sha256: await sha256Hex(bytes),
    },
    policy: { type: 'openzero-1ply-value.v1', tieBreakNoise: 0.015, mateInOne: 'always' },
  };
}
export const buildBrainPackage8MV2 = buildBrainPackage8x8;

/** Nettets vurdering av startstillingen (hvit i trekket) fra gitte vekter. */
function startPositionValue(family: Family8x8, params: ArrayLike<number>): number {
  const weights = { params: Array.from(params) };
  const chess = new Chess();
  if (family === '8x8-v2') {
    const net = createNetForFeatureSet8x8('D');
    net.restoreWeights(weights);
    const x = new Float32Array(FEATURE_SET_8X8_DIMS.D);
    encodeStateForNet8x8(chess, net, x);
    return net.forward(x, 0, false);
  }
  const net = createEightByEightNet(weights);
  const x = new Float32Array(INPUT_DIM_8X8);
  encodeState8x8ToTensor(chess, new Map(), x, 0);
  return net.forward(x, 0, false);
}

/** Kontrollerer en pakke mot originalvektene. Tom liste betyr at alt er i orden. */
export async function verifyBrainPackage8x8(
  pkg: BrainPackageV2,
  originalParams: ArrayLike<number>
): Promise<string[]> {
  const errors: string[] = [];
  const family: Family8x8 | null = pkg.board === '8x8' ? '8x8-m' : pkg.board === '8x8-v2' ? '8x8-v2' : null;
  if (!family) return [`Ukjent brett ${String(pkg.board)}.`];
  const info = FAMILY_INFO[family];
  if (pkg.schema !== info.schema) errors.push(`Schema ${pkg.schema} stemmer ikke med ${info.board} (forventet ${info.schema}).`);
  if (pkg.network.encoding !== info.encoding || pkg.network.inputDim !== info.inputDim) {
    errors.push('Koding eller inntaksantall stemmer ikke med familien.');
  }
  if (originalParams.length !== info.paramCount) {
    return [`Vektlengde er ${originalParams.length}, forventet ${info.paramCount}.`];
  }
  for (let i = 0; i < info.paramCount; i++) {
    if (!Number.isFinite(originalParams[i])) return [`Vekt nr. ${i} er ikke et endelig tall.`];
  }
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(pkg.network.paramsF32Base64);
  } catch {
    return ['Base64-strengen kunne ikke dekodes.'];
  }
  if (bytes.length !== info.paramCount * 4) {
    return [`Base64 ga ${bytes.length} byte, forventet ${info.paramCount * 4}.`];
  }
  if ((await sha256Hex(bytes)) !== pkg.network.sha256) errors.push('SHA-256 stemmer ikke med innholdet.');
  const decoded = decodeParams(pkg.network.paramsF32Base64);
  for (let i = 0; i < info.paramCount; i++) {
    if (!Object.is(decoded[i], Math.fround(originalParams[i]))) {
      errors.push(`Tilbakelesing avviker først ved vekt nr. ${i}.`);
      break;
    }
  }
  const a = startPositionValue(family, decoded);
  const b = startPositionValue(family, Float32Array.from(originalParams));
  if (!Object.is(a, b)) errors.push(`Startstilling gir ulik vurdering etter tilbakelesing (${a} mot ${b}).`);
  if (!Number.isInteger(pkg.rating) || pkg.rating % 2 !== 0 || pkg.rating < 100 || pkg.rating > 2000) {
    errors.push(`Rating ${pkg.rating} er ikke et partall mellom 100 og 2000.`);
  }
  return errors;
}
export const verifyBrainPackage8MV2 = verifyBrainPackage8x8;

/** Én 8×8-hjerne som JSONL-fil (én linje). Ved feil er teksten tom. Filnavnet viser familien. */
export async function buildSingleBrainFile8x8(
  bot: LabTournamentBot
): Promise<{ text: string; filename: string; errors: string[]; sha256: string; rating: number }> {
  const blocker = exportBlocker8x8(bot);
  if (blocker) return { text: '', filename: '', errors: [`${bot.mTag}: ${blocker}`], sha256: '', rating: 0 };
  const pkg = await buildBrainPackage8x8(bot);
  const errors = (await verifyBrainPackage8x8(pkg, bot.weights.params)).map((e) => `${bot.mTag}: ${e}`);
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return {
    text: errors.length > 0 ? '' : JSON.stringify(pkg) + '\n',
    filename: `openzero-brain-${FAMILY_INFO[familyOfBot(bot) as Family8x8].family}-${pkg.rating}-${bot.mTag}-${date}.jsonl`,
    errors,
    sha256: pkg.network.sha256,
    rating: pkg.rating,
  };
}
export const buildSingleBrainFile8MV2 = buildSingleBrainFile8x8;

/* ------------------------------------------------------------------ */
/* Ratingstigen for 8×8                                                */
/* ------------------------------------------------------------------ */

/**
 * Deler 8×8-botter i den valgte familien inn i ratingplasser (100–2000, partall).
 * Kandidatene må være D0, ha riktig vektlengde for familien og målt 8×8-rating med minst
 * minGames partier. Plass 100 er en vanlig plass her (ingen nullvektbot).
 */
export function planShelf8x8(bots: LabTournamentBot[], family: Family8x8, minGames: number): ShelfPlan {
  const info = FAMILY_INFO[family];
  const excluded: ShelfPlan['excluded'] = [];
  const bySlot = new Map<number, ShelfCandidate[]>();

  for (const bot of bots) {
    const botFamily = familyOfBot(bot);
    if (botFamily === null) {
      const brain = getBotBrainFormat(bot);
      excluded.push({
        bot,
        reason:
          brain === '8x8'
            ? 'Ukjent 8×8-inntakssett, eksporteres ikke'
            : `${brain === '6x6' ? '6×6' : '5×5'}-hjerne, ikke 8×8`,
      });
      continue;
    }
    if (botFamily !== family) {
      excluded.push({ bot, reason: `Annen familie (${FAMILY_INFO[botFamily].label}), ikke ${info.label}` });
      continue;
    }
    const depth = getBotSearchDepth(bot);
    if (depth !== 0) {
      excluded.push({ bot, reason: depth > 0 ? 'D1 eksporteres ikke ennå (bare D0)' : `Dybde D${depth} er ikke valgt` });
      continue;
    }
    const rating = getBotFormatRating(bot, '8x8');
    const games = getBotFormatGames(bot, '8x8');
    if (rating === null || games === 0) {
      excluded.push({ bot, reason: 'Ikke målt på 8×8 (ingen rating)' });
      continue;
    }
    if (games < minGames) {
      excluded.push({ bot, reason: `Under ${minGames} ratingpartier på 8×8 (har ${games})` });
      continue;
    }
    if (bot.weights?.params?.length !== info.paramCount) {
      excluded.push({ bot, reason: 'Vektene mangler eller har feil lengde' });
      continue;
    }
    const slot = shelfSlotForRating(rating);
    const candidate: ShelfCandidate = { bot, rating, slot, games, status: ratingStatusFor(bot, '8x8') };
    const list = bySlot.get(slot);
    if (list) list.push(candidate);
    else bySlot.set(slot, [candidate]);
  }

  const groups = [...bySlot.entries()]
    .sort(([a], [b]) => a - b)
    .map(([slot, list]) => {
      const candidates = [...list].sort(
        (a, b) => b.games - a.games || b.bot.generationIndex - a.bot.generationIndex
      );
      return { slot, candidates, defaultBotId: candidates[0].bot.id };
    });

  return { slot100: 'none', groups, excluded };
}

/** SHA-256 for vektene til en 8×8-bot, slik den står i pakken (pkg.network.sha256). Kaster hvis botten ikke kan eksporteres. */
export async function shaForBot8x8(bot: LabTournamentBot): Promise<string> {
  return (await buildBrainPackage8x8(bot)).network.sha256;
}

export interface ShelfFile8x8Result {
  text: string;
  count: number;
  errors: string[];
  /** SHA-256 per plass, fra pakkene som ble kontrollert. */
  shaBySlot: Map<number, string>;
}

/** JSONL med én pakke per plass, hver kontrollert. Ved feil er teksten tom. */
export async function buildShelfFile8x8(
  entries: { slot: number; bot: LabTournamentBot }[]
): Promise<ShelfFile8x8Result> {
  const sorted = [...entries].sort((a, b) => a.slot - b.slot);
  const errors: string[] = [];
  const lines: string[] = [];
  const shaBySlot = new Map<number, string>();
  for (const { slot, bot } of sorted) {
    try {
      const pkg = await buildBrainPackage8x8(bot);
      const problems = await verifyBrainPackage8x8(pkg, bot.weights.params);
      for (const p of problems) errors.push(`${bot.mTag} (plass ${slot}): ${p}`);
      lines.push(JSON.stringify(pkg));
      shaBySlot.set(slot, pkg.network.sha256);
    } catch (e) {
      errors.push(`${bot.mTag} (plass ${slot}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (errors.length > 0) return { text: '', count: sorted.length, errors, shaBySlot };
  return { text: lines.join('\n') + '\n', count: sorted.length, errors, shaBySlot };
}

/** Filnavn for en familie: openzero-brains-8x8-m-<dato>[-PROVE].jsonl (eller 8x8-v2). */
export function shelfFilename8x8(family: Family8x8, date: string, prove: boolean): string {
  return `openzero-brains-${family}-${date}${prove ? '-PROVE' : ''}.jsonl`;
}
