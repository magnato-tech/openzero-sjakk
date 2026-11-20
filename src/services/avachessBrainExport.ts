import {
  LabTournamentBot,
  getBotFormatRating,
  getBotFormatGames,
  getBotBrainFormat,
  getBotSearchDepth,
  getBotTags,
} from '../neuralLab/labTournamentBots';
import { TOTAL_PARAMS } from '../neuralLab/mlpNetwork';
import {
  shelfSlotForRating,
  ratingStatusFor,
  evaluateStartPosition,
  MIN_RATING_GAMES,
} from '../neuralLab/brainInspection';
import type { RatingStatus } from '../neuralLab/brainInspection';
import type { Family8x8 } from './avachessBrainExport8MV2';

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
  /** 'zero': 5×5 har alltid hjernen uten vekter på plass 100. 'none': 8×8 har ingen spesialplass. */
  slot100: 'zero' | 'none';
  groups: { slot: number; candidates: ShelfCandidate[]; defaultBotId: string }[];
  excluded: { bot: LabTournamentBot; reason: string }[];
}

export interface ShelfPlanOptions {
  board: '5x5';
  /** Minste antall ratingpartier før en bot får plass. */
  minGames: number;
  /** Søkedybde som eksporteres. Bare D0 støttes nå. */
  depth: 0;
}

/** Deler botter inn i ratingplasser. Plass 100 er alltid hjernen uten vekter og legges ikke her. */
export function planShelf(bots: LabTournamentBot[], options: ShelfPlanOptions): ShelfPlan {
  const { minGames } = options;
  const excluded: ShelfPlan['excluded'] = [];
  const bySlot = new Map<number, ShelfCandidate[]>();

  for (const bot of bots) {
    // 5MV2-, 6MV2- og 8MV2-botter (featureSet) har annet inntak og vektformat: de er ikke med i eksporten ennå
    if (bot.featureSet !== undefined) {
      excluded.push({ bot, reason: getBotBrainFormat(bot) === '8x8' ? '8MV2 eksporteres på brettet 8×8' : `${getBotTags(bot).brain}-botter eksporteres i nytt format senere` });
      continue;
    }
    const brain = getBotBrainFormat(bot);
    if (brain !== '5x5') {
      excluded.push({
        bot,
        reason: brain === '8x8' ? '8×8-hjerner eksporteres på brettet 8×8' : '6×6-hjerne kan ikke eksporteres ennå',
      });
      continue;
    }
    const depth = getBotSearchDepth(bot);
    if (depth !== options.depth) {
      // Kontrakten v2: D1 sendes først når AvaChess har bekreftet at de støtter D1.
      excluded.push({
        bot,
        reason:
          depth > options.depth
            ? 'D1 sendes ikke før AvaChess støtter D1'
            : `Dybde D${depth} er ikke valgt`,
      });
      continue;
    }
    const rating = getBotFormatRating(bot, options.board);
    if (rating === null) {
      excluded.push({ bot, reason: 'Ikke målt på 5×5' });
      continue;
    }
    if (getBotFormatGames(bot, options.board) < minGames) {
      excluded.push({ bot, reason: `Under ${minGames} ratingpartier på 5×5` });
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

/** Deler botter inn i ratingplasser for 5x5 (D0, minst MIN_RATING_GAMES partier). */
export function planShelf5x5(bots: LabTournamentBot[]): ShelfPlan {
  return planShelf(bots, { board: '5x5', minGames: MIN_RATING_GAMES, depth: 0 });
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
  if (!Number.isInteger(r) || r % 2 !== 0 || r < 100 || r > 2000) {
    errors.push(`Rating ${r} er ikke et partall mellom 100 og 2000.`);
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

/** Dato i lokal tid som YYYY-MM-DD. */
export function localDateString(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Én hjerne på sin plass (D0, minst MIN_RATING_GAMES partier på 5×5). */
export async function buildSingleBrainFile(
  bot: LabTournamentBot
): Promise<{ text: string; filename: string; errors: string[] }> {
  const plan = planShelf([bot], { board: '5x5', minGames: MIN_RATING_GAMES, depth: 0 });
  const group = plan.groups[0];
  if (!group) {
    return {
      text: '',
      filename: '',
      errors: [plan.excluded[0]?.reason ?? 'Botten kan ikke eksporteres.'],
    };
  }
  const cand = group.candidates[0];
  const result = await buildShelfFile5x5([
    {
      rating: group.slot,
      params: cand.bot.weights.params,
      label: `${cand.bot.mTag} (plass ${group.slot})`,
    },
  ]);
  const filename = `openzero-brain-5x5-${group.slot}-${cand.bot.mTag}-${localDateString()}.jsonl`;
  return { text: result.text, filename, errors: result.errors };
}

/** SHA-256 for vektene til en hjerne, slik den står i pakken. */
export async function slotSha256(params: ArrayLike<number>): Promise<string> {
  return sha256Hex(encodeParamsF32Base64(params).bytes);
}

/** Leser plass og SHA-256 fra en ferdig JSONL-fil (samme tall som ble kontrollert). */
export function slotShaFromFileText(text: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const pkg = JSON.parse(line) as BrainPackageV1;
    out.set(pkg.rating, pkg.network.sha256);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Eksporthistorikk (lokalt i nettleseren)                             */
/* ------------------------------------------------------------------ */

export const EXPORT_HISTORY_KEY = 'openzero_export_history_v1';
const EXPORT_HISTORY_MAX = 20;

export interface ExportHistorySlot {
  slot: number;
  botId: string;
  sha256: string;
}

export type ExportBoard = '5x5' | '8x8';

export interface ExportHistoryEntry {
  atIso: string;
  /** Eldre oppføringer er alltid '5x5'. */
  board: ExportBoard;
  /** Bare for 8×8: hvilken familie (8M eller 8MV2). Mangler for 5×5. */
  family?: Family8x8;
  kind: 'prove' | 'endelig';
  minGames: number;
  slots: ExportHistorySlot[];
}

/** Eksporthistorikk, nyeste først. Ved lesefeil returneres tom liste. */
export function loadExportHistory(): ExportHistoryEntry[] {
  try {
    const raw = localStorage.getItem(EXPORT_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is ExportHistoryEntry =>
        !!e && typeof e === 'object' && typeof (e as ExportHistoryEntry).atIso === 'string' &&
        Array.isArray((e as ExportHistoryEntry).slots)
    );
  } catch {
    return [];
  }
}

/** Legger til en eksport først i historikken. Lagring kan være blokkert; da hoppes den over. */
export function appendExportHistory(entry: ExportHistoryEntry): void {
  try {
    const next = [entry, ...loadExportHistory()].slice(0, EXPORT_HISTORY_MAX);
    localStorage.setItem(EXPORT_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignorer: filen er allerede lastet ned
  }
}

export interface ExportSlotInput {
  slot: number;
  botId: string;
  sha256: string;
}

export type SlotChangeStatus = 'ny' | 'endret' | 'uendret';

export interface ExportDiff {
  /** Finnes det en tidligere eksport for brettet. */
  hasPrevious: boolean;
  statusBySlot: Record<number, SlotChangeStatus>;
  /** Plasser som var med i forrige eksport, men ikke er med nå. */
  removed: ExportHistorySlot[];
}

/** Sammenligner dagens plasser med siste eksport for samme brett. */
export function diffAgainstLastExport(
  currentSlots: ExportSlotInput[],
  history: ExportHistoryEntry[] = loadExportHistory(),
  board: ExportBoard = '5x5',
  family?: Family8x8
): ExportDiff {
  // 5×5 har ingen familie. 8×8 sammenlignes bare mot forrige eksport i samme familie.
  const last = history.find(
    (e) => e.board === board && (board === '5x5' || e.family === family)
  );
  const lastBySlot = new Map((last?.slots ?? []).map((s) => [s.slot, s] as const));
  const statusBySlot: Record<number, SlotChangeStatus> = {};
  for (const s of currentSlots) {
    const prev = lastBySlot.get(s.slot);
    if (!prev) statusBySlot[s.slot] = 'ny';
    else
      statusBySlot[s.slot] =
        prev.botId === s.botId && prev.sha256 === s.sha256 ? 'uendret' : 'endret';
  }
  const nowSlots = new Set(currentSlots.map((s) => s.slot));
  const removed = (last?.slots ?? []).filter((s) => !nowSlots.has(s.slot));
  return { hasPrevious: !!last, statusBySlot, removed };
}
