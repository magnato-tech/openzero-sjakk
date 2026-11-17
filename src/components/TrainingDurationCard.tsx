import React, { useEffect, useState } from 'react';
import {
  SAFETY_STOP_TIME_MODE_SUGGESTION,
  TRAINING_HOURS_MAX,
  TRAINING_HOURS_MIN,
  TrainingDurationConfig,
  TrainingDurationMode,
  clampTrainingHours,
  parseHHMM,
} from '../neuralLab/trainingDuration';

// Kort i «Konfigurer treningen»: hvor lenge treningen skal gå (antall nye botter, timer eller klokkeslett)
interface TrainingDurationCardProps {
  step: number;
  value: TrainingDurationConfig;
  onChange: (cfg: TrainingDurationConfig) => void;
  disabled: boolean;
  safetyStopGames: number;
  onSetSafetyStop: (n: number) => void;
}

const QUICK_HOURS = [1, 6, 12, 24];

const MODE_OPTIONS: Array<{ mode: TrainingDurationMode; label: string }> = [
  { mode: 'count', label: 'Til antall nye botter nådd' },
  { mode: 'hours', label: 'I … timer' },
  { mode: 'until', label: 'Til klokken …' },
];

function hoursToText(hours: number): string {
  return String(hours).replace('.', ',');
}

export const TrainingDurationCard: React.FC<TrainingDurationCardProps> = ({
  step,
  value,
  onChange,
  disabled,
  safetyStopGames,
  onSetSafetyStop,
}) => {
  const [hoursText, setHoursText] = useState<string>(() => hoursToText(value.hours));

  // Hold tekstfeltet i takt når timer endres med hurtigvalgene
  useEffect(() => {
    const parsed = Number(hoursText.trim().replace(',', '.'));
    if (!(Number.isFinite(parsed) && Math.abs(parsed - value.hours) < 1e-9)) {
      setHoursText(hoursToText(value.hours));
    }
  }, [value.hours]); // eslint-disable-line react-hooks/exhaustive-deps

  const isTimed = value.mode !== 'count';

  const setMode = (mode: TrainingDurationMode) => onChange({ ...value, mode });

  const handleHoursInput = (raw: string) => {
    setHoursText(raw);
    const parsed = Number(raw.trim().replace(',', '.'));
    if (
      raw.trim() !== '' &&
      Number.isFinite(parsed) &&
      parsed >= TRAINING_HOURS_MIN &&
      parsed <= TRAINING_HOURS_MAX
    ) {
      onChange({ ...value, mode: 'hours', hours: parsed });
    }
  };

  const handleHoursBlur = () => {
    const clamped = clampTrainingHours(Number(hoursText.trim().replace(',', '.')));
    setHoursText(hoursToText(clamped));
    onChange({ ...value, mode: 'hours', hours: clamped });
  };

  return (
    <div className="bg-slate-950/85 border border-white/10 rounded-xl p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">
          {step}
        </span>
        <span className="font-bold text-white">Hvor lenge skal treningen gå?</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {MODE_OPTIONS.map((opt) => (
          <button
            key={opt.mode}
            type="button"
            disabled={disabled}
            onClick={() => setMode(opt.mode)}
            className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
              value.mode === opt.mode
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-800 text-slate-200 border border-white/10'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {value.mode === 'hours' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_HOURS.map((h) => (
              <button
                key={h}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, mode: 'hours', hours: h })}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                  value.hours === h
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-200 border border-white/10'
                }`}
              >
                {h} {h === 1 ? 'time' : 'timer'}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400">Egne timer</span>
            <input
              type="text"
              inputMode="decimal"
              disabled={disabled}
              value={hoursText}
              onChange={(e) => handleHoursInput(e.target.value)}
              onBlur={handleHoursBlur}
              className="w-24 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1 font-mono text-white disabled:opacity-50"
            />
            <span className="text-[11px] text-slate-400">timer (0,05–168)</span>
          </label>
        </div>
      )}

      {value.mode === 'until' && (
        <label className="flex items-center gap-2">
          <span className="text-[11px] text-slate-400">Stopp ved klokken</span>
          <input
            type="time"
            disabled={disabled}
            value={value.untilHHMM}
            onChange={(e) => {
              if (parseHHMM(e.target.value)) {
                onChange({ ...value, mode: 'until', untilHHMM: e.target.value });
              }
            }}
            className="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1 font-mono text-white disabled:opacity-50"
          />
          <span className="text-[11px] text-slate-400">neste forekomst</span>
        </label>
      )}

      {isTimed && (
        <label className="flex items-center gap-2 text-[11px] text-slate-200">
          <input
            type="checkbox"
            disabled={disabled}
            checked={value.alsoStopOnCount}
            onChange={(e) => onChange({ ...value, alsoStopOnCount: e.target.checked })}
            className="w-4 h-4 accent-amber-400 disabled:opacity-50"
          />
          Stopp også når antall nye botter er nådd
        </label>
      )}

      {isTimed && safetyStopGames < SAFETY_STOP_TIME_MODE_SUGGESTION && (
        <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-2 text-[11px] text-amber-200 leading-relaxed space-y-1.5">
          <p>
            I en lang kjøring kan sikkerhetsstoppen ({safetyStopGames.toLocaleString('nb-NO')} partier)
            trenge en høyere grense.
          </p>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSetSafetyStop(SAFETY_STOP_TIME_MODE_SUGGESTION)}
            className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
          >
            Sett til {SAFETY_STOP_TIME_MODE_SUGGESTION.toLocaleString('nb-NO')}
          </button>
        </div>
      )}

      {isTimed && (
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Maskinen må ikke gå i hvilemodus (skru av dvale), og nettleservinduet må stå åpent og ikke
          lastes på nytt. Nye botter lagres hver gang en er laget, så de går ikke tapt.
        </p>
      )}
    </div>
  );
};
