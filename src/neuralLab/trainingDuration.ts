// Tidsbegrenset trening (plan 018): hvor lenge treningen i labene skal gå.
// Ren logikk uten React. Tid regnes som klokketid (Date.now()), ikke spilletid.

export type TrainingDurationMode = 'count' | 'hours' | 'until';

export interface TrainingDurationConfig {
  mode: TrainingDurationMode;
  hours: number;
  untilHHMM: string;
  alsoStopOnCount: boolean;
}

export const TRAINING_DURATION_STORAGE_KEY = 'openzero_training_duration_v1';

export const DEFAULT_TRAINING_DURATION: TrainingDurationConfig = {
  mode: 'count',
  hours: 12,
  untilHHMM: '07:00',
  alsoStopOnCount: false,
};

export const TRAINING_HOURS_MIN = 0.05;
export const TRAINING_HOURS_MAX = 168;

// Foreslått sikkerhetsstopp (partier uten ny bot) når treningen går på tid
export const SAFETY_STOP_TIME_MODE_SUGGESTION = 100000;

// Hvis det har gått mer enn dette mellom to sjekker, antar vi at maskinen har sovet
const SLEEP_GAP_MS = 5 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;

export function clampTrainingHours(hours: number): number {
  if (!Number.isFinite(hours)) return DEFAULT_TRAINING_DURATION.hours;
  return Math.min(TRAINING_HOURS_MAX, Math.max(TRAINING_HOURS_MIN, hours));
}

export function parseHHMM(value: string): { hours: number; minutes: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// Validerer og normaliserer en konfigurasjon (brukes ved lesing fra localStorage)
export function sanitizeTrainingDuration(input: unknown): TrainingDurationConfig {
  const base: TrainingDurationConfig = { ...DEFAULT_TRAINING_DURATION };
  if (!input || typeof input !== 'object') return base;
  const o = input as Record<string, unknown>;
  const mode: TrainingDurationMode =
    o.mode === 'hours' || o.mode === 'until' || o.mode === 'count' ? o.mode : base.mode;
  const hours = typeof o.hours === 'number' ? clampTrainingHours(o.hours) : base.hours;
  const parsedTime = typeof o.untilHHMM === 'string' ? parseHHMM(o.untilHHMM) : null;
  const untilHHMM = parsedTime
    ? `${pad2(parsedTime.hours)}:${pad2(parsedTime.minutes)}`
    : base.untilHHMM;
  return { mode, hours, untilHHMM, alsoStopOnCount: o.alsoStopOnCount === true };
}

export function loadTrainingDuration(): TrainingDurationConfig {
  try {
    const raw = localStorage.getItem(TRAINING_DURATION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TRAINING_DURATION };
    return sanitizeTrainingDuration(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TRAINING_DURATION };
  }
}

export function saveTrainingDuration(cfg: TrainingDurationConfig): void {
  try {
    localStorage.setItem(
      TRAINING_DURATION_STORAGE_KEY,
      JSON.stringify(sanitizeTrainingDuration(cfg))
    );
  } catch {
    // Privat nettlesermodus eller full lagring: valget gjelder da bare denne økten
  }
}

// Sluttidspunkt for en treningsøkt som starter på startMs. null betyr ingen tidsgrense.
export function computeEndAtMs(cfg: TrainingDurationConfig, startMs: number): number | null {
  if (cfg.mode === 'count') return null;
  if (cfg.mode === 'hours') return startMs + clampTrainingHours(cfg.hours) * HOUR_MS;
  const t = parseHHMM(cfg.untilHHMM) ?? parseHHMM(DEFAULT_TRAINING_DURATION.untilHHMM);
  const d = new Date(startMs);
  d.setHours(t ? t.hours : 7, t ? t.minutes : 0, 0, 0);
  if (d.getTime() <= startMs) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export function shouldStopForTime(endAtMs: number | null, nowMs: number): boolean {
  return endAtMs !== null && nowMs >= endAtMs;
}

// Tiden er ute: 'time' ved vanlig gang, 'slept' hvis klokka gikk over lang tid mellom to sjekker
export function timeUpReason(
  endAtMs: number | null,
  lastCheckMs: number,
  nowMs: number
): 'time' | 'slept' | null {
  if (!shouldStopForTime(endAtMs, nowMs)) return null;
  return nowMs - lastCheckMs > SLEEP_GAP_MS ? 'slept' : 'time';
}

// Er antall nye botter en stoppbetingelse i denne konfigurasjonen?
export function isCountStopActive(cfg: TrainingDurationConfig): boolean {
  return cfg.mode === 'count' || cfg.alsoStopOnCount;
}

export function isTimedMode(cfg: TrainingDurationConfig): boolean {
  return cfg.mode !== 'count';
}

// «7 t 42 min» / «12 min 30 s» / «45 s»
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} t ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

// «kl. 06:30»
export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `kl. ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function countNewBotsText(n: number): string {
  return n === 1 ? '1 ny bot' : `${n} nye botter`;
}

// «12 timer» / «8,5 timer» / «til kl. 07:00»
export function describeDuration(cfg: TrainingDurationConfig): string {
  if (cfg.mode === 'hours') {
    const h = clampTrainingHours(cfg.hours);
    const txt = String(h).replace('.', ',');
    return `${txt} ${h === 1 ? 'time' : 'timer'}`;
  }
  if (cfg.mode === 'until') return `til kl. ${cfg.untilHHMM}`;
  return 'til antall nye botter';
}

// Brukes i meldingen når tiden er ute: «tiden (12 timer)» / «tiden (kl. 07:00)»
export function describeTimeUp(cfg: TrainingDurationConfig): string {
  if (cfg.mode === 'until') return `tiden (kl. ${cfg.untilHHMM})`;
  return `tiden (${describeDuration(cfg)})`;
}

// Oppsummeringslinjen: «lager 3 nye botter», «går i 12 timer», «går til kl. 07:00»
export function summarizeRunGoal(cfg: TrainingDurationConfig, targetNewBots: number): string {
  if (cfg.mode === 'count') return `lager ${countNewBotsText(targetNewBots)}`;
  const base = cfg.mode === 'hours' ? `går i ${describeDuration(cfg)}` : `går ${describeDuration(cfg)}`;
  return cfg.alsoStopOnCount
    ? `${base} · stopper også ved ${countNewBotsText(targetNewBots)}`
    : base;
}
