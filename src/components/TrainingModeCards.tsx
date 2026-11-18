import React, { useEffect, useState } from 'react';

// Kortene «Læremodus» og «Ny generasjon» i «Konfigurer treningen» (plan 028), og merkelapper for generasjoner.

export type TeacherChoice = 'off' | 'all' | 'every_n' | 'ab';
export type GenerationChoice = 'winrate' | 'time';

const pillClass = (active: boolean) =>
  `px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
    active ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200 border border-white/10'
  }`;

const cardClass = 'bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2';

function toNb(n: number): string {
  return String(n).replace('.', ',');
}

/** «3 min 5 s» for klokketid i sekunder. */
export function formatWallClockNb(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)} min ${total % 60} s`;
}

interface CardHeaderProps {
  step: number;
  title: string;
}

const CardHeader: React.FC<CardHeaderProps> = ({ step, title }) => (
  <div className="flex items-center gap-2">
    <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">
      {step}
    </span>
    <span className="font-bold text-white">{title}</span>
  </div>
);

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  integer?: boolean;
  disabled: boolean;
  suffix?: string;
  onCommit: (v: number) => void;
}

// Tekstfelt for tall med desimalkomma. Ugyldig verdi endres ikke før blur, da begrenses den til området.
const NumberField: React.FC<NumberFieldProps> = ({
  label,
  value,
  min,
  max,
  integer,
  disabled,
  suffix,
  onCommit,
}) => {
  const [text, setText] = useState<string>(() => toNb(value));

  useEffect(() => {
    const parsed = Number(text.trim().replace(',', '.'));
    if (!(Number.isFinite(parsed) && Math.abs(parsed - value) < 1e-9)) {
      setText(toNb(value));
    }
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const normalize = (p: number) => {
    const rounded = integer ? Math.round(p) : p;
    return Math.min(max, Math.max(min, rounded));
  };

  const handleInput = (raw: string) => {
    setText(raw);
    const parsed = Number(raw.trim().replace(',', '.'));
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      onCommit(integer ? Math.round(parsed) : parsed);
    }
  };

  const handleBlur = () => {
    const parsed = Number(text.trim().replace(',', '.'));
    const clamped = normalize(Number.isFinite(parsed) ? parsed : min);
    setText(toNb(clamped));
    onCommit(clamped);
  };

  return (
    <label className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] text-slate-400">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={text}
        onChange={(e) => handleInput(e.target.value)}
        onBlur={handleBlur}
        className="w-20 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1 font-mono text-white disabled:opacity-50"
      />
      {suffix && <span className="text-[11px] text-slate-400">{suffix}</span>}
    </label>
  );
};

// ---------------------------------------------------------------------------
// Læremodus
// ---------------------------------------------------------------------------

// Standardtekst for farten i 5×5-laben (målt der)
const DEFAULT_SLOWDOWN_NOTE = 'Med 25 % av stillingene med lærer blir partiene omtrent 1,6 ganger tregere.';

// Fjerde valg «A/B-test», bare i 5×5-laben (showAbOption). Forklaringen bygges i LearningModeCard, der N vises.
const AB_OPTION: { value: TeacherChoice; label: string; text: string } = {
  value: 'ab',
  label: 'A/B-test',
  text: '',
};

export type AbBChoice = 'all' | 'every_n';

function abExplanation(switchMin: number): string {
  return `To løp fra samme startbot. Løp A er som i dag, løp B bruker D1 som lærer. De kjøres annenhver ${String(
    switchMin
  ).replace('.', ',')}. minutt på samme maskin (hvert løp får halvparten av tiden).`;
}

const TEACHER_OPTIONS: Array<{ value: TeacherChoice; label: string; text: string }> = [
  {
    value: 'off',
    label: 'Som i dag',
    text: 'Kandidaten lærer av egne vurderinger og av resultatet, som før. Ingen endring i farten. Standard.',
  },
  {
    value: 'all',
    label: 'D1 som lærer, alle generasjoner',
    text: 'I tillegg lærer kandidaten av hva D1-versjonen av forrige generasjon mener om stillingen.',
  },
  {
    value: 'every_n',
    label: 'D1 som lærer hver N. generasjon',
    text: 'Læreren er med bare i hver N. generasjon (den 10., 20. …). De andre generasjonene lærer som i dag. Lærergenerasjonen kan ha egen lengde (se «Ny generasjon»).',
  },
];

interface LearningModeCardProps {
  step: number;
  disabled: boolean;
  choice: TeacherChoice;
  onChoice: (c: TeacherChoice) => void;
  everyN: number;
  onEveryN: (n: number) => void;
  fractionPct: number;
  onFractionPct: (p: number) => void;
  weightPct: number;
  onWeightPct: (p: number) => void;
  // Fartsteksten under «alle generasjoner» og «hver N. generasjon». Standard er 5×5-teksten.
  slowdownNote?: string;
  // Fjerde valg «A/B-test» (bare 5×5-laben). Av som standard, så 6×6 er uendret.
  showAbOption?: boolean;
  abBChoice?: AbBChoice;
  onAbBChoice?: (c: AbBChoice) => void;
  abSwitchMin?: number;
  onAbSwitchMin?: (m: number) => void;
}

export const LearningModeCard: React.FC<LearningModeCardProps> = ({
  step,
  disabled,
  choice,
  onChoice,
  everyN,
  onEveryN,
  fractionPct,
  onFractionPct,
  weightPct,
  onWeightPct,
  slowdownNote,
  showAbOption = false,
  abBChoice = 'all',
  onAbBChoice,
  abSwitchMin = 5,
  onAbSwitchMin,
}) => (
  <div className={cardClass}>
    <CardHeader step={step} title="Læremodus" />

    <div className="space-y-2.5">
      {(showAbOption ? [...TEACHER_OPTIONS, AB_OPTION] : TEACHER_OPTIONS).map((opt) => (
        <div key={opt.value} className="space-y-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChoice(opt.value)}
            className={pillClass(choice === opt.value)}
          >
            {opt.label}
          </button>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {opt.value === 'ab' ? abExplanation(abSwitchMin) : opt.text}
            {opt.value === 'all' && ` ${slowdownNote ?? DEFAULT_SLOWDOWN_NOTE}`}
            {opt.value === 'every_n' && slowdownNote ? ` ${slowdownNote}` : ''}
          </p>
          {opt.value === 'every_n' && choice === 'every_n' && (
            <NumberField
              label="N (lærer i generasjon nr. N, 2N …):"
              value={everyN}
              min={2}
              max={999}
              integer
              disabled={disabled}
              onCommit={onEveryN}
            />
          )}
          {opt.value === 'ab' && choice === 'ab' && (
            <div className="space-y-2 pl-1 border-l-2 border-white/10">
              <p className="text-[11px] text-slate-300">Metode for løp B:</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onAbBChoice?.('all')}
                  className={pillClass(abBChoice === 'all')}
                >
                  D1 som lærer, alle generasjoner
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onAbBChoice?.('every_n')}
                  className={pillClass(abBChoice === 'every_n')}
                >
                  D1 som lærer hver N. generasjon
                </button>
              </div>
              {abBChoice === 'every_n' && (
                <NumberField
                  label="N (lærer i generasjon nr. N, 2N …):"
                  value={everyN}
                  min={2}
                  max={999}
                  integer
                  disabled={disabled}
                  onCommit={onEveryN}
                />
              )}
              <NumberField
                label="Bytt løp hvert N. minutt:"
                value={abSwitchMin}
                min={1}
                max={1440}
                integer
                disabled={disabled}
                suffix="min"
                onCommit={(m) => onAbSwitchMin?.(m)}
              />
            </div>
          )}
        </div>
      ))}
    </div>

    {choice !== 'off' && (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-white/10">
        <div className="space-y-1">
          <NumberField
            label="Andel stillinger med lærer:"
            value={fractionPct}
            min={5}
            max={100}
            integer
            disabled={disabled}
            suffix="%"
            onCommit={onFractionPct}
          />
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Læreren regnes ut bare for denne andelen av stillingene, siden den er dyr.
          </p>
        </div>
        <div className="space-y-1">
          <NumberField
            label="Lærerens vekt:"
            value={weightPct}
            min={0}
            max={100}
            integer
            disabled={disabled}
            suffix="%"
            onCommit={onWeightPct}
          />
          <p className="text-[11px] text-slate-400 leading-relaxed">
            0 % er som i dag, 100 % er bare læreren.
          </p>
        </div>
      </div>
    )}
  </div>
);

// ---------------------------------------------------------------------------
// Ny generasjon
// ---------------------------------------------------------------------------

interface GenerationModeCardProps {
  step: number;
  disabled: boolean;
  choice: GenerationChoice;
  onChoice: (c: GenerationChoice) => void;
  winRatePct: number;
  minutes: number;
  onMinutes: (m: number) => void;
  showTeacherMinutes: boolean;
  teacherMinutes: number;
  onTeacherMinutes: (m: number) => void;
}

export const GenerationModeCard: React.FC<GenerationModeCardProps> = ({
  step,
  disabled,
  choice,
  onChoice,
  winRatePct,
  minutes,
  onMinutes,
  showTeacherMinutes,
  teacherMinutes,
  onTeacherMinutes,
}) => {
  // «Eget» vises når valgt minutt ikke er et hurtigvalg
  const [customOn, setCustomOn] = useState<boolean>(() => minutes !== 2 && minutes !== 5);

  const quick = (m: number) => {
    setCustomOn(false);
    onMinutes(m);
  };

  return (
    <div className={cardClass}>
      <CardHeader step={step} title="Ny generasjon" />

      <div className="space-y-2.5">
        <div className="space-y-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChoice('winrate')}
            className={pillClass(choice === 'winrate')}
          >
            Ved seiersandel ({winRatePct} %)
          </button>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Kandidaten blir ny bot når den har minst {winRatePct} % seire i en måleblokk. Som i dag.
          </p>
        </div>

        <div className="space-y-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChoice('time')}
            className={pillClass(choice === 'time')}
          >
            Etter tid
          </button>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Kandidaten fryses som ny bot hver N. minutt, uansett resultat. I tidsmodus er det ingen{' '}
            {winRatePct} %-krav: hver generasjon lagres som egen bot og blir neste motstander. Seiersandelen
            vises fortsatt underveis.
          </p>

          {choice === 'time' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() => quick(2)}
                className={pillClass(!customOn && minutes === 2)}
              >
                2 min
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => quick(5)}
                className={pillClass(!customOn && minutes === 5)}
              >
                5 min
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setCustomOn(true)}
                className={pillClass(customOn)}
              >
                Eget
              </button>
              {customOn && (
                <NumberField
                  label="Minutter:"
                  value={minutes}
                  min={0.5}
                  max={1440}
                  disabled={disabled}
                  suffix="min"
                  onCommit={onMinutes}
                />
              )}
            </div>
          )}

          {choice === 'time' && showTeacherMinutes && (
            <div className="pt-1 space-y-1">
              <NumberField
                label="Minutter for lærergenerasjon:"
                value={teacherMinutes}
                min={0.5}
                max={1440}
                disabled={disabled}
                suffix="min"
                onCommit={onTeacherMinutes}
              />
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Brukes i generasjonene der læreren er med. Standard 5 min.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Merkelapper i bot-listen og detaljvisningen
// ---------------------------------------------------------------------------

interface GenerationTagBadgesProps {
  gen: {
    generationMode?: 'time' | 'winrate';
    generationMinutes?: number;
    teacherOn?: boolean;
  };
}

/** «tidsgenerasjon 2 min» og «D1-lærer», utledet fra generasjonens metadata. Ingen merkelapp for vanlige generasjoner. */
export const GenerationTagBadges: React.FC<GenerationTagBadgesProps> = ({ gen }) => {
  if (gen.generationMode !== 'time' && gen.teacherOn !== true) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {gen.generationMode === 'time' && (
        <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-[10px] font-bold text-cyan-200">
          {typeof gen.generationMinutes === 'number'
            ? `tidsgenerasjon ${toNb(gen.generationMinutes)} min`
            : 'tidsgenerasjon'}
        </span>
      )}
      {gen.teacherOn === true && (
        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10px] font-bold text-violet-200">
          D1-lærer
        </span>
      )}
    </div>
  );
};
