import {
  LabTournamentBot,
  getBotFormatRating,
  getBotFormatGames,
  getBotSearchDepth,
} from '../neuralLab/labTournamentBots';
import { TOTAL_PARAMS } from '../neuralLab/mlpNetwork';
import {
  shelfSlotForRating,
  ratingStatusFor,
  evaluateStartPosition,
  getRegisteredRating,
  MIN_RATING_GAMES,
} from '../neuralLab/brainInspection';
import type { RatingStatus } from '../neuralLab/brainInspection';

/* ------------------------------------------------------------------ */
/* Ratingstigen                                                        */
/* ------------------------------------------------------------------ */

export interface ShelfCandidate {
  bot: LabTournamentBot;
  rating: number;
  slot: number;
  games: number;
  status: RatingStatus;
}

export interface ShelfPlan {
  slot100: 'zero';
  groups: { slot: number; candidates: ShelfCandidate[]; defaultBotId: string }[];
  excluded: { bot: LabTournamentBot; reason: string }[];
}

/** Deler botter inn i ratingplasser for 5x5. Plass 100 er alltid hjernen uten vekter. */
export function planShelf5x5(bots: LabTournamentBot[]): ShelfPlan {
  const excluded: ShelfPlan['excluded'] = [];
  const bySlot = new Map<number, ShelfCandidate[]>();

  for (const bot of bots) {
    if (getBotSearchDepth(bot) > 0) {
      // Kontrakten v2: D1 sendes først når AvaChess har bekreftet at de støtter D1.
      excluded.push({ bot, reason: 'D1 sendes ikke før AvaChess støtter D1' });
      continue;
    }
    const rawRating = getBotFormatRating(bot, '5x5');
    if (rawRating === null) {
      excluded.push({ bot, reason: 'Ikke målt på 5×5' });
      continue;
    }
    const rating = getRegisteredRating(bot, '5x5');
    if (rating === null) {
      excluded.push({ bot, reason: `Under ${MIN_RATING_GAMES} ratingpartier på 5×5` });
      continue;
    }
    if (bot.weights?.params?.length !== TOTAL_PARAMS) {
      excluded.push({ bot, reason: 'Vektene mangler eller har feil lengde' });
      continue;
    }
    const slot = shelfSlotForRating(rating);
    if (slot === 100) {
      excluded.push({
        bot,
        reason: 'Plass 100 er reservert for hjernen uten vekter (barnebottene)',
      });
      continue;
    }
    const candidate: ShelfCandidate = {
      bot,
      rating,
      slot,
      games: getBotFormatGames(bot, '5x5'),
      status: ratingStatusFor(bot, '5x5'),
    };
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

  return { slot100: 'zero', groups, excluded };
}

/* ------------------------------------------------------------------ */
/* Kodeking av vekter                                                  */
/* ------------------------------------------------------------------ */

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

/** Skriver vektene som float32 little-endian og koder dem som base64. */
export function encodeParamsF32Base64(params: ArrayLike<number>): {
  base64: string;
  bytes: Uint8Array;
} {
  const bytes = new Uint8Array(TOTAL_PARAMS * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < TOTAL_PARAMS; i++) {
    view.setFloat32(i * 4, params[i], true);
  }
  return { base64: bytesToBase64(bytes), bytes };
}

/** Dekoder base64 til float32-vektor (little-endian). */
export function decodeParamsF32Base64(base64: string): Float32Array {
  const bytes = base64ToBytes(base64);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(Math.floor(bytes.length / 4));
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

/** SHA-256 som lowercase hex. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* ------------------------------------------------------------------ */
/* Pakke openzero-brain.v1                                             */
/* ------------------------------------------------------------------ */

export interface BrainPackageV1 {
  schema: 'openzero-brain.v1';
  board: '5x5';
  rating: number;
  network: {
    type: 'openzero-mlp-value.v1';
    encoding: 'openzero-5x5-state335.v1';
    inputDim: 335;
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

export async function buildBrainPackage(
  rating: number,
  params: ArrayLike<number>
): Promise<BrainPackageV1> {
  const { base64, bytes } = encodeParamsF32Base64(params);
  const sha256 = await sha256Hex(bytes);
  return {
    schema: 'openzero-brain.v1',
    board: '5x5',
    rating,
    network: {
      type: 'openzero-mlp-value.v1',
      encoding: 'openzero-5x5-state335.v1',
      inputDim: 335,
      hidden1: 128,
      hidden2: 128,
      activations: ['relu', 'relu', 'tanh'],
      paramCount: TOTAL_PARAMS,
      paramsF32Base64: base64,
      sha256,
    },
    policy: {
      type: 'openzero-1ply-value.v1',
      tieBreakNoise: 0.015,
      mateInOne: 'always',
    },
  };
}

/** Kontrollerer en pakke mot originalvektene. Tom liste betyr at alt er i orden. */
export async function verifyBrainPackage(
  pkg: BrainPackageV1,
  originalParams: ArrayLike<number>
): Promise<string[]> {
  const errors: string[] = [];

  if (originalParams.length !== TOTAL_PARAMS) {
    errors.push(`Vektlengde er ${originalParams.length}, forventet ${TOTAL_PARAMS}.`);
    return errors;
  }
  for (let i = 0; i < TOTAL_PARAMS; i++) {
    if (!Number.isFinite(originalParams[i])) {
      errors.push(`Vekt nr. ${i} er ikke et endelig tall.`);
      return errors;
    }
  }

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(pkg.network.paramsF32Base64);
  } catch {
    errors.push('Base64-strengen kunne ikke dekodes.');
    return errors;
  }
  if (bytes.length !== TOTAL_PARAMS * 4) {
    errors.push(`Base64 ga ${bytes.length} byte, forventet ${TOTAL_PARAMS * 4}.`);
    return errors;
  }

  const sha = await sha256Hex(bytes);
  if (sha !== pkg.network.sha256) {
    errors.push('SHA-256 stemmer ikke med innholdet.');
  }

  const decoded = decodeParamsF32Base64(pkg.network.paramsF32Base64);
  for (let i = 0; i < TOTAL_PARAMS; i++) {
    if (!Object.is(decoded[i], Math.fround(originalParams[i]))) {
      errors.push(`Tilbakelesing avviker først ved vekt nr. ${i}.`);
      break;
    }
  }

  const fromPackage = evaluateStartPosition(decoded);
  const fromOriginal = evaluateStartPosition(Float32Array.from(originalParams));
  if (!Object.is(fromPackage, fromOriginal)) {
    errors.push(
      `Startstilling gir ulik vurdering etter tilbakelesing (${fromPackage} mot ${fromOriginal}).`
    );
  }

  const r = pkg.rating;
  if (!Number.isInteger(r) || r % 2 !== 0 || r < 100 || r > 500) {
    errors.push(`Rating ${r} er ikke et partall mellom 100 og 500.`);
  }

  return errors;
}

/** Lager én JSONL-fil med én hjerne per linje. Ved feil returneres tom tekst. */
export async function buildShelfFile5x5(
  entries: { rating: number; params: ArrayLike<number>; label: string }[]
): Promise<{ text: string; count: number; errors: string[] }> {
  const sorted = [...entries].sort((a, b) => a.rating - b.rating);
  const errors: string[] = [];
  const lines: string[] = [];

  for (const entry of sorted) {
    const pkg = await buildBrainPackage(entry.rating, entry.params);
    const problems = await verifyBrainPackage(pkg, entry.params);
    for (const problem of problems) {
      errors.push(`${entry.label}: ${problem}`);
    }
    lines.push(JSON.stringify(pkg));
  }

  if (errors.length > 0) {
    return { text: '', count: sorted.length, errors };
  }
  return { text: lines.join('\n') + '\n', count: sorted.length, errors };
}

/** Vektene for hjernen uten vekter (plass 100). */
export function zeroParams(): Float32Array {
  return new Float32Array(TOTAL_PARAMS);
}

/** Laster ned en tekstfil via Blob. */
export function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/x-ndjson' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
