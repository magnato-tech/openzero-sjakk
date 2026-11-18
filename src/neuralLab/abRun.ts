/**
 * A/B-løp i 5×5-laben (plan 034, trinn 1): to treningsløp, A og B, kjøres annenhver gang på ÉN
 * FiveByFiveTrainingLab-instans ved å bytte tilstand. Løpene starter fra samme startpunkt.
 *
 * Hva som skiller løpene:
 * - Egen treningstilstand (checkpoint + tilleggstilstand, se LabRunExtras), egne valg for lærer og generasjon.
 * - Nye generasjoner i B får suffiks «B» (M119B, M120B …). Generasjonsnummeret fortsetter som før.
 *   Løp A bruker ingen suffiks (M119, M120 …), slik vanlig kjøring gjør.
 * - Klokketid per løp er bare tid mens løpet var aktivt. Generasjonsklokken i laben følger samme tid.
 *
 * Tilfeldighet: begge løp starter fra samme PRNG-tilstand og divergerer naturlig etter hvert som de trener.
 * Hvert løp har egen lærer-PRNG (teacherRng) og egen fargeplan, og begge lagres i slotten.
 *
 * Standardmodus (ingen ABRunController) berøres ikke. Denne fila kaller bare eksisterende API i trainerCore.
 */
import { FiveByFiveTrainingLab, SerializedLabCheckpoint, LabRunExtras } from './trainerCore';
import {
  LearningOptions,
  GenerationOptions,
  normalizeLearningOptions,
  normalizeGenerationOptions,
} from './teacherOptions';
import {
  RunSlotStored,
  RunSlotMeta,
  RUN_SLOT_KEY_A,
  RUN_SLOT_KEY_B,
  saveRunSlotToIDB,
  loadRunSlotFromIDB,
} from './checkpointStore';
import { extractBotsFromLabCheckpoint, LabTournamentBot } from './labTournamentBots';

export type RunSeries = 'A' | 'B';

/** Standard: bytt løp hvert 5. minutt av aktiv tid. */
export const DEFAULT_SWITCH_EVERY_MS = 5 * 60000;

export interface RunOptions {
  learning?: Partial<LearningOptions>;
  generation?: Partial<GenerationOptions>;
}

export interface ABRunControllerOptions {
  /** Hvor lenge ett løp er aktivt før det byttes (ms). Standard 5 minutter. */
  switchEveryMs?: number;
  /** Injiserbar klokke i ms. Standard Date.now. Tester bruker en simulert klokke. */
  now?: () => number;
  /**
   * Maks antall replay-overganger når tilstand lagres. Standard: alle, slik at gjenopptak er eksakt.
   * En lavere grense gir mindre lagring, men gjenopptak blir ikke lenger identisk med uavbrutt kjøring.
   */
  maxReplayEntries?: number;
}

interface RunSlot {
  series: RunSeries;
  learning: LearningOptions;
  generation: GenerationOptions;
  checkpoint: SerializedLabCheckpoint | null;
  extras: LabRunExtras | null;
  /** Aktiv klokketid for løpet (ms), lagret når løpet pauses. */
  elapsedMs: number;
  /** Maks generasjonsnummer i det delte startpunktet. */
  sharedGenerationNumber: number;
  /** Partier i det delte startpunktet (telles ikke som partier i løpet). */
  startGamesPlayed: number;
}

export interface ABRunSlotSummary {
  series: RunSeries;
  /** Lesbar beskrivelse av metoden (lærer og generasjonsmodus). */
  metode: string;
  aktiv: boolean;
  /** Klokketid brukt mens løpet var aktivt (ms). */
  elapsedMs: number;
  /** Partier spilt i løpet (etter startpunktet). */
  gamesPlayed: number;
  /** Antall nye generasjoner i løpet (etter startpunktet). */
  generationsMade: number;
  /** Siste generasjon, for eksempel «M119B». */
  lastRefId: string;
  lastGenerationNumber: number;
}

export interface ABRunSummary {
  activeSeries: RunSeries | null;
  switchEveryMs: number;
  slots: Record<RunSeries, ABRunSlotSummary>;
}

/** Lesbar metodebeskrivelse, for eksempel «D1 som lærer hver 10. generasjon, ny generasjon ved 60 % seiere». */
export function describeRunMethod(learning: LearningOptions, generation: GenerationOptions): string {
  let laering: string;
  if (!learning.teacherEnabled || learning.teacherEveryN === 0) {
    laering = 'Som i dag';
  } else if (learning.teacherEveryN === 1) {
    laering = 'D1 som lærer, alle generasjoner';
  } else {
    laering = `D1 som lærer hver ${learning.teacherEveryN}. generasjon`;
  }
  const generasjon =
    generation.mode === 'time'
      ? `ny generasjon etter ${generation.minutes} min`
      : 'ny generasjon ved 60 % seiere';
  return `${laering}, ${generasjon}`;
}

function maxGenerationNumber(refs: { generationNumber: number }[]): number {
  return refs.reduce((m, r) => Math.max(m, r.generationNumber || 0), 0);
}

function makeSlot(
  series: RunSeries,
  options: RunOptions,
  checkpoint: SerializedLabCheckpoint,
  extras: LabRunExtras,
  sharedGenerationNumber: number,
  startGamesPlayed: number
): RunSlot {
  return {
    series,
    learning: normalizeLearningOptions(options.learning),
    generation: normalizeGenerationOptions(options.generation),
    checkpoint,
    extras,
    elapsedMs: 0,
    sharedGenerationNumber,
    startGamesPlayed,
  };
}

function slotFromStored(series: RunSeries, stored: RunSlotStored): RunSlot {
  const meta: RunSlotMeta | undefined = stored.runMeta;
  if (!meta || meta.series !== series || !stored.runExtras) {
    throw new Error(`Løp ${series}: lagret tilstand mangler metadata eller tilleggstilstand`);
  }
  return {
    series,
    learning: normalizeLearningOptions(meta.learning),
    generation: normalizeGenerationOptions(meta.generation),
    checkpoint: stored,
    extras: stored.runExtras,
    elapsedMs: meta.elapsedMs,
    sharedGenerationNumber: meta.sharedGenerationNumber,
    startGamesPlayed: meta.startGamesPlayed,
  };
}

/**
 * Styrer to treningsløp på én lab-instans. Ett løp er aktivt om gangen. Kall tick(nowMs) jevnlig
 * (for eksempel i treningsløkka mellom partier); den bytter løp når aktiv tid er brukt opp.
 */
export class ABRunController {
  private readonly lab: FiveByFiveTrainingLab;
  private readonly switchEveryMs: number;
  private readonly clock: () => number;
  private readonly maxReplayEntries: number | undefined;
  private slots: Record<RunSeries, RunSlot> | null = null;
  private activeSeries: RunSeries | null = null;
  /** Klokkeslett (injisert klokke) da aktivt løp ble aktivert. */
  private activatedAt: number = 0;
  /** Aktiv klokketid til løpet da det ble aktivert. */
  private activeBaseMs: number = 0;

  constructor(lab: FiveByFiveTrainingLab, options: ABRunControllerOptions = {}) {
    this.lab = lab;
    const ms = options.switchEveryMs;
    this.switchEveryMs = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_SWITCH_EVERY_MS;
    this.clock = options.now ?? (() => Date.now());
    this.maxReplayEntries = options.maxReplayEntries;
    // Labens generasjonsklokke følger løpets aktive tid. Tid da det andre løpet var aktivt, telles ikke.
    lab.nowMs = () => this.labClockAt(this.clock());
  }

  /** Aktivt løp, eller null før init. */
  getActiveSeries(): RunSeries | null {
    return this.activeSeries;
  }

  /**
   * Starter begge løpene fra samme startpunkt. Løp A aktiveres først.
   * Slot B får egne valg og suffikset «B» på nye generasjoner.
   */
  init(sharedStart: SerializedLabCheckpoint, optionsA: RunOptions = {}, optionsB: RunOptions = {}): void {
    this.lab.restoreCheckpoint(sharedStart);
    const checkpoint = this.lab.serializeCheckpoint(this.maxReplayEntries);
    const extras = this.lab.serializeRunExtras();
    const sharedGen = maxGenerationNumber(checkpoint.references);
    const startGames = checkpoint.candidate.gamesPlayed;
    this.slots = {
      A: makeSlot('A', optionsA, checkpoint, extras, sharedGen, startGames),
      B: makeSlot('B', optionsB, checkpoint, extras, sharedGen, startGames),
    };
    this.activeSeries = null;
    this.activate('A', this.clock());
  }

  /**
   * Gjør `series` aktivt. Det aktive løpet lagres først, så det andre gjenopprettes med sine valg.
   * Kalles av tick. Kan også kalles direkte.
   */
  activate(series: RunSeries, now: number = this.clock()): void {
    const slots = this.requireSlots();
    if (this.activeSeries === series) return;
    if (this.activeSeries !== null) this.park(now);

    const slot = slots[series];
    // Valgene settes før tilstanden gjenopprettes, fordi setGenerationOptions nullstiller klokken ved endring.
    this.lab.setLearningOptions(slot.learning);
    this.lab.setGenerationOptions(slot.generation);
    this.lab.setRefIdSuffix(series === 'B' ? 'B' : '', series);
    if (slot.checkpoint) this.lab.restoreCheckpoint(slot.checkpoint);
    if (slot.extras) this.lab.restoreRunExtras(slot.extras);

    this.activeSeries = series;
    this.activatedAt = now;
    this.activeBaseMs = slot.elapsedMs;
  }

  /**
   * Bytter løp når det aktive har vært aktivt i switchEveryMs. Returnerer true hvis det byttet.
   * Kall mellom partier.
   */
  tick(nowMs: number = this.clock()): boolean {
    if (this.slots === null || this.activeSeries === null) return false;
    if (nowMs - this.activatedAt < this.switchEveryMs) return false;
    this.activate(this.activeSeries === 'A' ? 'B' : 'A', nowMs);
    return true;
  }

  /** Oppsummering per løp: metode, aktiv klokketid, partier, generasjoner og siste refId. */
  getSummary(nowMs: number = this.clock()): ABRunSummary {
    const slots = this.requireSlots();
    const view = (series: RunSeries): ABRunSlotSummary => {
      const slot = slots[series];
      const aktiv = this.activeSeries === series;
      const refs = aktiv ? this.lab.references : slot.checkpoint?.references ?? [];
      const games = aktiv ? this.lab.candidate.gamesPlayed : slot.checkpoint?.candidate.gamesPlayed ?? 0;
      let last: { refId: string; generationNumber: number } | null = null;
      for (const r of refs) {
        if (last === null || r.generationNumber >= last.generationNumber) last = r;
      }
      return {
        series,
        metode: describeRunMethod(slot.learning, slot.generation),
        aktiv,
        elapsedMs: aktiv ? this.labClockAt(nowMs) : slot.elapsedMs,
        gamesPlayed: Math.max(0, games - slot.startGamesPlayed),
        generationsMade: refs.filter((r) => r.generationNumber > slot.sharedGenerationNumber).length,
        lastRefId: last?.refId ?? '',
        lastGenerationNumber: last?.generationNumber ?? 0,
      };
    };
    return {
      activeSeries: this.activeSeries,
      switchEveryMs: this.switchEveryMs,
      slots: { A: view('A'), B: view('B') },
    };
  }

  /**
   * Øyeblikksbilde av ett løp for lagring. Endrer ikke tilstanden: aktivt løp fortsetter der det var.
   */
  snapshotForStorage(series: RunSeries, now: number = this.clock()): RunSlotStored {
    const slots = this.requireSlots();
    const slot = slots[series];
    let checkpoint: SerializedLabCheckpoint;
    let extras: LabRunExtras;
    let elapsedMs: number;
    if (this.activeSeries === series) {
      checkpoint = this.lab.serializeCheckpoint(this.maxReplayEntries);
      extras = this.lab.serializeRunExtras();
      elapsedMs = this.labClockAt(now);
    } else {
      if (!slot.checkpoint || !slot.extras) throw new Error(`Løp ${series} er ikke initialisert`);
      checkpoint = slot.checkpoint;
      extras = slot.extras;
      elapsedMs = slot.elapsedMs;
    }
    const meta: RunSlotMeta = {
      series,
      learning: { ...slot.learning },
      generation: { ...slot.generation },
      elapsedMs,
      sharedGenerationNumber: slot.sharedGenerationNumber,
      startGamesPlayed: slot.startGamesPlayed,
    };
    return { ...checkpoint, runExtras: extras, runMeta: meta };
  }

  /** Lagrer begge løpene i IndexedDB under checkpoint_run_A og checkpoint_run_B. Rører ikke checkpoint_current. */
  async saveToIDB(now: number = this.clock()): Promise<void> {
    const a = this.snapshotForStorage('A', now);
    const b = this.snapshotForStorage('B', now);
    await saveRunSlotToIDB(RUN_SLOT_KEY_A, a);
    await saveRunSlotToIDB(RUN_SLOT_KEY_B, b);
  }

  /**
   * Gjenopptar fra lagrede løp. Begge må finnes. Det aktive løpet blir A.
   */
  resumeFromStored(stored: { A: RunSlotStored; B: RunSlotStored }, now: number = this.clock()): void {
    this.slots = {
      A: slotFromStored('A', stored.A),
      B: slotFromStored('B', stored.B),
    };
    this.activeSeries = null;
    this.activate('A', now);
  }

  /** Leser begge løpene fra IndexedDB. Returnerer false hvis ett av dem mangler. */
  async loadFromIDB(now: number = this.clock()): Promise<boolean> {
    const a = await loadRunSlotFromIDB(RUN_SLOT_KEY_A);
    const b = await loadRunSlotFromIDB(RUN_SLOT_KEY_B);
    if (!a || !b) return false;
    this.resumeFromStored({ A: a, B: b }, now);
    return true;
  }

  /** Aktiv klokketid for det aktive løpet, i labens klokke. */
  private labClockAt(now: number): number {
    if (this.activeSeries === null) return this.activeBaseMs;
    return this.activeBaseMs + Math.max(0, now - this.activatedAt);
  }

  /** Lagrer det aktive løpet i sin slot og stopper klokka for det. */
  private park(now: number): void {
    const series = this.activeSeries;
    if (series === null) return;
    const slot = this.requireSlots()[series];
    slot.checkpoint = this.lab.serializeCheckpoint(this.maxReplayEntries);
    slot.extras = this.lab.serializeRunExtras();
    slot.elapsedMs = this.labClockAt(now);
    this.activeSeries = null;
  }

  private requireSlots(): Record<RunSeries, RunSlot> {
    if (this.slots === null) throw new Error('ABRunController: init() må kalles før bruk');
    return this.slots;
  }
}

/**
 * Bot-liste for ett løp, bygget fra det lagrede løpet. Bruker extractBotsFromLabCheckpoint og beholder
 * bare løpets egne generasjoner (serie-merke) og kandidaten. Delt startpunkt tas ikke med (de finnes i
 * den vanlige listen). Id og mTag er for eksempel lab_M119B og M119B. Kandidaten får id lab_kandidat_<serie>.
 */
export function extractRunSlotBots(stored: RunSlotStored): LabTournamentBot[] {
  const series = stored.runMeta?.series;
  if (!series) return [];
  const suffix = series === 'B' ? 'B' : '';
  const ownRefIds = new Set(stored.references.filter((r) => r.series === series).map((r) => r.refId));
  const nextGen = stored.references.length;
  const out: LabTournamentBot[] = [];
  for (const bot of extractBotsFromLabCheckpoint(stored)) {
    if (bot.source === 'lab_candidate') {
      out.push({
        ...bot,
        id: `lab_kandidat_${series}`,
        mTag: `M${nextGen}${suffix}-Kand`,
        name: `${bot.name.replace(`M${nextGen}-Kandidat`, `M${nextGen}${suffix}-Kandidat`)} · serie ${series}`,
      });
    } else if (ownRefIds.has(bot.mTag)) {
      out.push({ ...bot, name: `${bot.name} · serie ${series}` });
    }
  }
  return out;
}
