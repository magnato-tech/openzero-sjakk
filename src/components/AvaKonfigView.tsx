import React, { useMemo, useState } from 'react';
import { Download, Info, CheckCircle2 } from 'lucide-react';
import { BotProfile } from '../types/bot';
import { LabTournamentBot, formatBotDisplayTag } from '../neuralLab/labTournamentBots';
import type { RatingStatus } from '../neuralLab/brainInspection';
import { BotAvatar } from './BotAvatar';
import { AVA_BOT_RATING, AVA_BOT_PLAYSTYLE_LABEL } from '../services/avaBots';
import {
  planShelf5x5,
  buildShelfFile5x5,
  downloadTextFile,
  zeroParams,
} from '../services/avachessBrainExport';
import type { ShelfCandidate, ShelfPlan } from '../services/avachessBrainExport';
import { soundEffects } from '../audio/soundFx';

interface AvaKonfigViewProps {
  userBots: BotProfile[];
  labBots: LabTournamentBot[];
}

const FORMATS: { id: string; label: string; enabled: boolean }[] = [
  { id: '5x5', label: '5×5', enabled: true },
  { id: '6x6', label: '6×6', enabled: false },
  { id: '7x7', label: '7×7', enabled: false },
  { id: '8x8', label: '8×8', enabled: false },
];

const STATUS_LABEL: Record<RatingStatus, { label: string; cls: string }> = {
  ikke_malt: { label: 'Ikke målt (under 10 partier)', cls: 'bg-slate-800 border-slate-600 text-slate-300' },
  forelopig: {
    label: 'Foreløpig (10–29 partier)',
    cls: 'bg-orange-500/15 border-orange-400/40 text-orange-300',
  },
  gammel_kalibrering: {
    label: 'Fra gammel kalibrering – ikke bekreftet',
    cls: 'bg-slate-800 border-orange-400/40 text-orange-300',
  },
  malt: { label: 'Målt (30–49 partier)', cls: 'bg-yellow-500/15 border-yellow-400/40 text-yellow-300' },
  godt_malt: {
    label: 'Godt målt (50+ partier)',
    cls: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
  },
};

function localDateString(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const AvaKonfigView: React.FC<AvaKonfigViewProps> = ({ userBots, labBots }) => {
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportErrors, setExportErrors] = useState<string[]>([]);

  const plan = useMemo(() => planShelf5x5(labBots), [labBots]);

  const pickedCandidate = (group: ShelfPlan['groups'][number]): ShelfCandidate => {
    const botId = choice[group.slot] ?? group.defaultBotId;
    return group.candidates.find((c) => c.bot.id === botId) ?? group.candidates[0];
  };

  const handleDownload = async () => {
    setBusy(true);
    setExportErrors([]);
    setExportStatus(null);
    try {
      const entries = [
        { rating: 100, params: zeroParams(), label: 'Plass 100' },
        ...plan.groups.map((g) => {
          const cand = pickedCandidate(g);
          return {
            rating: g.slot,
            params: cand.bot.weights.params,
            label: `${cand.bot.mTag} (plass ${g.slot})`,
          };
        }),
      ];
      const result = await buildShelfFile5x5(entries);
      if (result.errors.length > 0) {
        setExportErrors(result.errors);
        return;
      }
      downloadTextFile(`openzero-brains-5x5-${localDateString()}-PROVE.jsonl`, result.text);
      soundEffects.playCapture();
      setExportStatus(
        `Lastet ned ${result.count} hjerner. Alle kontroller bestått (vektlengde, byte, SHA-256, tilbakelesing og startstilling).`
      );
    } catch (e) {
      setExportErrors([`Uventet feil under eksport: ${e instanceof Error ? e.message : String(e)}`]);
    } finally {
      setBusy(false);
    }
  };

  const hasLabBots = labBots.length > 0;
  const trainingCount = plan.groups.length;

  return (
    <div className="max-w-5xl mx-auto w-full flex flex-col gap-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-slate-800/80 pb-5">
        <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">AvaKonfig</h1>
        <p className="text-sm text-slate-400">Barnebottene til AvaChess og eksport av hjernebiblioteket.</p>
      </div>

      {/* Barnebotter (read-only) */}
      <section className="flex flex-col gap-4">
        <h2 className="text-base sm:text-lg font-bold text-white">Barnebotter</h2>

        {userBots.length === 0 ? (
          <div className="bg-slate-900/75 border border-slate-800/90 rounded-2xl p-5 text-sm text-slate-400">
            Ingen barnebotter ennå.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {userBots.map((bot) => (
              <div
                key={bot.id}
                className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 flex flex-col gap-4"
              >
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl flex items-center justify-center p-1.5 shrink-0 border border-slate-800 bg-slate-950/80 overflow-hidden">
                    <BotAvatar
                      color={bot.avatarColor}
                      customFigure={bot.customFigure}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-lg font-bold text-white truncate">{bot.name}</h3>
                    <span className="inline-block mt-1.5 px-2 py-0.5 rounded-full border border-slate-700 bg-slate-950/80 text-[11px] font-mono text-amber-300">
                      Rating {AVA_BOT_RATING}
                    </span>
                  </div>
                </div>

                <p className="text-sm text-slate-300 leading-relaxed">{bot.personality}</p>

                <div className="text-xs text-slate-400 border-t border-slate-800/80 pt-3">
                  {AVA_BOT_PLAYSTYLE_LABEL}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Eksport til AvaChess */}
      <section className="flex flex-col gap-4">
        <h2 className="text-base sm:text-lg font-bold text-white">Eksport til AvaChess</h2>

        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 flex flex-col gap-5">
          {/* Formatvalg */}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Brettformat">
            {FORMATS.map((f) => {
              const active = f.id === '5x5';
              return (
                <button
                  key={f.id}
                  type="button"
                  disabled={!f.enabled}
                  aria-pressed={active}
                  className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold transition-all ${
                    f.enabled && active
                      ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                      : 'border-slate-800 bg-slate-950/60 text-slate-600 cursor-not-allowed'
                  }`}
                >
                  <span>{f.label}</span>
                  {!f.enabled && (
                    <span className="ml-1.5 text-[10px] font-normal text-slate-500">Kommer senere</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Prøvefil-varsel */}
          <div className="flex items-start gap-3 rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-amber-200 leading-relaxed">
            <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p>
              <span className="font-bold">Prøvefil:</span> Ingen 5×5-rating er bekreftet ennå etter de
              nye ratingreglene. Fila får derfor navnet …-PROVE.jsonl og er til å teste innlesingen i
              AvaChess. Den endelige fila lages når bottene er målt på nytt i en fryst ratingturnering.
            </p>
          </div>

          {/* Ratingstigen */}
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-bold text-white">Ratingstigen som eksporteres</h3>
            <div className="overflow-x-auto rounded-xl border border-slate-800/80">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Plass</th>
                    <th className="py-2 px-3 font-semibold">Bot</th>
                    <th className="py-2 px-3 font-semibold">Rating</th>
                    <th className="py-2 px-3 font-semibold">Ratingpartier</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  <tr className="bg-slate-950/40">
                    <td className="py-2.5 px-3 font-mono text-slate-200">100</td>
                    <td className="py-2.5 px-3 text-slate-300">
                      Hjerne uten vekter (tilfeldige trekk, matt i ett)
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-400">100</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">–</td>
                    <td className="py-2.5 px-3 text-slate-500">–</td>
                  </tr>
                  {plan.groups.map((g) => {
                    const cand = pickedCandidate(g);
                    const st = STATUS_LABEL[cand.status];
                    return (
                      <tr key={g.slot}>
                        <td className="py-2.5 px-3 font-mono text-slate-200 align-top">{g.slot}</td>
                        <td className="py-2.5 px-3 align-top">
                          {g.candidates.length > 1 ? (
                            <div className="flex flex-col gap-1.5">
                              {g.candidates.map((c) => (
                                <label
                                  key={c.bot.id}
                                  className="flex items-center gap-2 text-slate-300 cursor-pointer"
                                >
                                  <input
                                    type="radio"
                                    name={`shelf-${g.slot}`}
                                    checked={cand.bot.id === c.bot.id}
                                    onChange={() => setChoice((prev) => ({ ...prev, [g.slot]: c.bot.id }))}
                                    className="accent-amber-400"
                                  />
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[11px] font-mono font-bold text-slate-950"
                                    style={{ backgroundColor: c.bot.colorHex }}
                                  >
                                    {formatBotDisplayTag(c.bot)}
                                  </span>
                                  <span className="truncate">{c.bot.name}</span>
                                </label>
                              ))}
                              <span className="text-[11px] text-amber-300">
                                {g.candidates.length} botter på samme plass – velg én
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 text-slate-300">
                              <span
                                className="px-1.5 py-0.5 rounded text-[11px] font-mono font-bold text-slate-950"
                                style={{ backgroundColor: cand.bot.colorHex }}
                              >
                                {formatBotDisplayTag(cand.bot)}
                              </span>
                              <span className="truncate">{cand.bot.name}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-200 align-top">
                          {Math.round(cand.rating)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-400 align-top">
                          {cand.games.toLocaleString('nb-NO')}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full border text-[11px] ${st.cls}`}
                          >
                            {st.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <details className="rounded-xl border border-slate-800/80 bg-slate-950/40 text-sm text-slate-300">
              <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-slate-400">
                Ikke med ({plan.excluded.length})
              </summary>
              {plan.excluded.length === 0 ? (
                <p className="px-4 pb-3 text-xs text-slate-500">Ingen botter er utelatt.</p>
              ) : (
                <ul className="flex flex-col gap-1.5 px-4 pb-3">
                  {plan.excluded.map((e) => (
                    <li key={e.bot.id} className="text-xs text-slate-300">
                      <span className="font-mono font-bold text-slate-200">{e.bot.mTag}</span>{' '}
                      {e.bot.name} – <span className="text-slate-500">{e.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          </div>

          {/* Eksport */}
          <div className="flex flex-col gap-3">
            <p className="text-sm text-slate-300">
              {trainingCount + 1} hjerner i fila (plass 100 + {trainingCount} treningsbotter)
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={handleDownload}
                disabled={!hasLabBots || busy}
                className={`w-full sm:w-auto px-5 py-2.5 font-black text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center gap-2 ${
                  hasLabBots && !busy
                    ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-lg shadow-amber-400/20 cursor-pointer'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                }`}
              >
                <Download className="w-4 h-4" />
                <span>{busy ? 'Lager fil …' : 'Last ned prøvefil (.jsonl)'}</span>
              </button>
              {!hasLabBots && (
                <span className="text-xs text-slate-400">
                  Ingen treningsbotter (hjerner) er lastet inn ennå, så eksport er ikke tilgjengelig.
                </span>
              )}
            </div>

            {exportErrors.length > 0 && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                <p className="font-bold mb-1.5">Filen ble ikke lastet ned. Kontrollene feilet:</p>
                <ul className="list-disc pl-5 flex flex-col gap-0.5">
                  {exportErrors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {exportStatus && (
              <div className="flex items-center gap-2 text-xs text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{exportStatus}</span>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-800/80 pt-3">
            Fila har én hjerne per linje: brettformat, rating og hjerne. Ingen navn, figurer eller annen
            grafisk konfigurasjon. Lim den inn eller last den opp i Bot library i AvaChess.
          </p>
        </div>
      </section>
    </div>
  );
};
