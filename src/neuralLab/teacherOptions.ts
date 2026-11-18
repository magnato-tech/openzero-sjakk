/**
 * Valg for Treningslab 2.0 (plan 028): D1 som lærer og tidsgenerasjon.
 *
 * Standardverdiene er dagens oppførsel: ingen lærer (teacherEnabled = false), og ny generasjon ved
 * 60 % seiere (mode = 'winrate'). Verdiene leses av FiveByFiveTrainingLab under trening.
 */

/** Læremodus. Læreren er på bare når teacherEnabled er true og generasjonen er delelig med teacherEveryN. */
export interface LearningOptions {
  /** false = som i dag (kun TD(0) og resultat). true = D1 som lærer for en andel av stillingene. */
  teacherEnabled: boolean;
  /** Andel overganger (0..1) som får lagret lærerverdi når læreren er på i generasjonen. */
  teacherFraction: number;
  /** Lærerens vekt (0..1) i treningsmålet: (1 − vekt) · dagens mål + vekt · lærerens verdi. */
  teacherWeight: number;
  /**
   * Hvilke generasjoner som lærer: generasjon nr N, 2N, 3N ... (generasjonen som trenes nå, M0 = 0 og
   * kandidaten under trening er neste nummer). 1 = alle generasjoner. 0 = lærer av.
   */
  teacherEveryN: number;
}

/** Når en ny generasjon fryses: ved seiersandel (som i dag) eller etter klokketid. */
export interface GenerationOptions {
  mode: 'winrate' | 'time';
  /** Minutter per generasjon når mode er 'time' og generasjonen ikke er en lærergenerasjon. */
  minutes: number;
  /** Minutter for lærergenerasjoner (bare i tidsmodus). */
  teacherGenerationMinutes: number;
}

export const DEFAULT_LEARNING_OPTIONS: LearningOptions = {
  teacherEnabled: false,
  teacherFraction: 0.25,
  teacherWeight: 0.5,
  teacherEveryN: 10,
};

export const DEFAULT_GENERATION_OPTIONS: GenerationOptions = {
  mode: 'winrate',
  minutes: 2,
  teacherGenerationMinutes: 5,
};

function clamp01(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/** Slår sammen delvise valg med standardverdier og begrenser verdiene til gyldige områder. */
export function normalizeLearningOptions(partial?: Partial<LearningOptions>): LearningOptions {
  const merged = { ...DEFAULT_LEARNING_OPTIONS, ...(partial ?? {}) };
  const everyN = Number.isFinite(merged.teacherEveryN)
    ? Math.max(0, Math.floor(merged.teacherEveryN))
    : DEFAULT_LEARNING_OPTIONS.teacherEveryN;
  return {
    teacherEnabled: merged.teacherEnabled === true,
    teacherFraction: clamp01(merged.teacherFraction, DEFAULT_LEARNING_OPTIONS.teacherFraction),
    teacherWeight: clamp01(merged.teacherWeight, DEFAULT_LEARNING_OPTIONS.teacherWeight),
    teacherEveryN: everyN,
  };
}

/** Slår sammen delvise valg med standardverdier. Ugyldig modus faller tilbake til 'winrate'. */
export function normalizeGenerationOptions(partial?: Partial<GenerationOptions>): GenerationOptions {
  const merged = { ...DEFAULT_GENERATION_OPTIONS, ...(partial ?? {}) };
  const positive = (v: number, fallback: number) =>
    Number.isFinite(v) && v > 0 ? v : fallback;
  return {
    mode: merged.mode === 'time' ? 'time' : 'winrate',
    minutes: positive(merged.minutes, DEFAULT_GENERATION_OPTIONS.minutes),
    teacherGenerationMinutes: positive(
      merged.teacherGenerationMinutes,
      DEFAULT_GENERATION_OPTIONS.teacherGenerationMinutes
    ),
  };
}
