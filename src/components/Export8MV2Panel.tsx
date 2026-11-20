import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { LabTournamentBot, getBotFormatGames, getBotFormatRating } from '../neuralLab/labTournamentBots';
import { buildSingleBrainFile8x8, exportBlocker8x8, familyOfBot, FAMILY_INFO } from '../services/avachessBrainExport8MV2';
import type { Family8x8 } from '../services/avachessBrainExport8MV2';
import { getBotSearchDepth } from '../neuralLab/labTournamentBots';
import { downloadTextFile } from '../services/avachessBrainExport';
import { soundEffects } from '../audio/soundFx';

interface Props {
  labBots: LabTournamentBot[];
  family: Family8x8;
}

/** Eksport av 8MV2-hjerner: velg en bot med målt 8×8-rating og last ned pakkefila. */
export const Export8MV2Panel: React.FC<Props> = ({ labBots, family }) => {
  const bots = useMemo(
    () => labBots
      .filter((b) => familyOfBot(b) === family && getBotSearchDepth(b) === 0)
      .sort((a, b) => (exportBlocker8x8(a) === null ? 0 : 1) - (exportBlocker8x8(b) === null ? 0 : 1) || b.generationIndex - a.generationIndex),
    [labBots, family]
  );
  const [status, setStatus] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleDownload = async (bot: LabTournamentBot) => {
    setBusyId(bot.id);
    setStatus(null);
    setErrors([]);
    try {
      const result = await buildSingleBrainFile8x8(bot);
      if (result.errors.length > 0) {
        setErrors(result.errors);
        return;
      }
      downloadTextFile(result.filename, result.text);
      setStatus(`Lastet ned ${result.filename} (rating ${result.rating}, sha256 ${result.sha256.slice(0, 12)}…).`);
      soundEffects.playCapture();
    } catch (e) {
      setErrors([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-slate-900/95 border border-amber-400/25 rounded-2xl p-4 sm:p-5 shadow-xl flex flex-col gap-3">
      <div className="pb-3 border-b border-white/10">
        <h2 className="text-base sm:text-lg font-bold text-white">
          {family === '8x8-v2' ? '8MV2 (8×8 med sjakkfakta)' : '8M (8×8, vanlig inntak)'} · eget bibliotek {family}
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Last ned én {FAMILY_INFO[family].label}-hjerne som egen pakkefil ({FAMILY_INFO[family].inputDim} inntak). Botten må ha målt rating på 8×8 først.
          Se docs/avachess-8mv2-kontrakt.md.
        </p>
      </div>
      {bots.length === 0 ? (
        <p className="text-xs text-slate-500">Ingen {FAMILY_INFO[family].label}-botter finnes ennå.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {bots.map((bot) => {
            const blocker = exportBlocker8x8(bot);
            const rating = getBotFormatRating(bot, '8x8');
            const games = getBotFormatGames(bot, '8x8');
            return (
              <li
                key={bot.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/40 px-3 py-2"
              >
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-mono text-white truncate">{bot.mTag}</span>
                  <span className="text-xs text-slate-400">
                    {blocker
                      ? blocker
                      : `Rating ${rating !== null ? Math.round(rating) : '—'} · ${games} partier`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!!blocker || busyId !== null}
                  onClick={() => handleDownload(bot)}
                  className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5" />
                  Last ned
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {status && <p className="text-xs text-emerald-300">{status}</p>}
      {errors.length > 0 && (
        <ul className="text-xs text-red-300 list-disc pl-5">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
    </section>
  );
};
