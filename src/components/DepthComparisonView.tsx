import React, { useMemo, useState } from 'react';
import { Lightbulb, RefreshCw } from 'lucide-react';
import {
  LabTournamentBot,
  getBotFormatRating,
  getBotFormatGames,
  formatBotDisplayTag,
  RATING_BOARD_FORMATS,
  RatingBoardFormat,
} from '../neuralLab/labTournamentBots';
import { buildDepthComparisonRows } from '../neuralLab/depthComparison';
import { LabBotDetailView } from './LabBotDetailView';
import { getProvisionalStartRating } from '../neuralLab/provisionalRating';
import {
  MIN_RATING_GAMES,
  getRegisteredRating,
  ratingTierForGames,
  RATING_TIER_TEXT_CLASS,
} from '../neuralLab/brainInspection';
import { displayBotTag } from '../neuralLab/botDisplayName';

interface DepthComparisonViewProps {
  labBots: LabTournamentBot[];
  /** Henter de siste lagrede verdiene fra Treningsbotter. Returnerer antall botter. */
  onSync?: () => Promise<number>;
}

const FORMAT_LABEL: Record<RatingBoardFormat, string> = {
  '5x5': '5×5',
  '6x6': '6×6',
  '7x7': '7×7',
  '8x8': '8×8',
};

export const DepthComparisonView: React.FC<DepthComparisonViewProps> = ({ labBots, onSync }) => {
  const [format, setFormat] = useState<RatingBoardFormat>('5x5');
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const handleSync = async () => {
    if (!onSync) return;
    setSyncing(true);
    try {
      const n = await onSync();
      setSyncStatus(
        `Synkronisert med Treningsbotter kl. ${new Date().toLocaleTimeString('nb-NO', {
          hour: '2-digit',
          minute: '2-digit',
        })} (${n} botter).`
      );
    } catch {
      setSyncStatus('Kunne ikke hente verdiene fra Treningsbotter.');
    } finally {
      setSyncing(false);
    }
  };
  const [detailBotId, setDetailBotId] = useState<string | null>(null);

  const comparison = useMemo(() => buildDepthComparisonRows(labBots), [labBots]);

  // Må ligge etter alle hooks i komponenten
  const detailBot = detailBotId ? labBots.find((b) => b.id === detailBotId) : undefined;
  if (detailBot) {
    return (
      <LabBotDetailView bot={detailBot} allBots={labBots} onBack={() => setDetailBotId(null)} />
    );
  }

  const { rows, depths, excluded } = comparison;

  const openBot = (bot: LabTournamentBot) => {
    setDetailBotId(bot.id);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
      {/* Banner */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 flex items-start gap-3.5">
        <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
          <Lightbulb className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">Dybde</h1>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl leading-relaxed">
            Hva dybde er verdt: bare botter som er like trent og bare skiller seg i dybde D.
            Får en versjon annen trening, faller den automatisk ut av tabellen.
          </p>
          {syncStatus && <p className="text-xs text-emerald-300 mt-2">{syncStatus}</p>}
          {labBots.some((b) => b.featureSet !== undefined) && (
            <p className="text-xs text-slate-500 mt-2">5MV2- og 6MV2-botter eksporteres i nytt format senere. 8M og 8MV2 eksporteres i Eksport-fanen.</p>
          )}
        </div>
        {onSync && (
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="ml-auto px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${syncing ? 'animate-spin' : ''}`} />
            <span>Synk med Treningsbotter</span>
          </button>
        )}
      </div>

      {/* Format pills */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 self-start">
        <span className="text-[11px] text-slate-400 px-1.5">Brett:</span>
        {RATING_BOARD_FORMATS.map((fmt) => {
          const active = format === fmt;
          return (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormat(fmt)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                active ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {FORMAT_LABEL[fmt]}
            </button>
          );
        })}
      </div>

      {/* Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-slate-400">
            Ingen botter å sammenligne ennå. Lag en D1-versjon fra botsiden til en bot for å få en rad her.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead className="bg-slate-950 text-slate-400 text-[11px] uppercase border-b border-slate-800">
                <tr>
                  <th className="py-3 px-3">M-versjon</th>
                  {depths.map((d) => (
                    <th key={d} className="py-3 px-3">
                      D{d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((row) => {
                  const d0 = row.byDepth.get(0);
                  const d0Rating = d0 ? getRegisteredRating(d0, format) : null;
                  const d0UpdatedIso = d0?.ratingUpdatedAtByFormat?.[format];
                  return (
                    <tr key={row.baseBot.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <span
                          className="px-2.5 py-1 rounded-lg font-bold text-slate-950 inline-block"
                          style={{ backgroundColor: row.baseBot.colorHex }}
                        >
                          {displayBotTag(row.baseBot.mTag)}
                        </span>
                      </td>
                      {depths.map((d) => {
                        const bot = row.byDepth.get(d);
                        if (!bot) {
                          return (
                            <td key={d} className="py-2.5 px-3 text-slate-600">
                              –
                            </td>
                          );
                        }
                        const rating = getRegisteredRating(bot, format);
                        const roundedRating = rating === null ? null : Math.round(rating);
                        const roundedD0 = d0Rating === null ? null : Math.round(d0Rating);
                        const showDiff =
                          d > 0 && roundedRating !== null && roundedD0 !== null;
                        const diff = showDiff ? roundedRating! - roundedD0! : null;
                        const updatedIso = bot.ratingUpdatedAtByFormat?.[format];
                        const games = getBotFormatGames(bot, format);
                        // Målt i samme oppdatering: tidspunktene ligger innenfor to minutter.
                        const notMeasuredTogether =
                          showDiff &&
                          !(
                            updatedIso &&
                            d0UpdatedIso &&
                            Math.abs(Date.parse(updatedIso) - Date.parse(d0UpdatedIso)) <= 120000
                          );
                        return (
                          <td
                            key={d}
                            role="button"
                            tabIndex={0}
                            title={`Åpne ${formatBotDisplayTag(bot)}`}
                            onClick={() => openBot(bot)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openBot(bot);
                              }
                            }}
                            className="py-2.5 px-3 cursor-pointer hover:bg-slate-800/50"
                          >
                            {roundedRating === null ? (
                              <>
                                <span className="text-slate-500">Ikke målt</span>
                                {games > 0 && (
                                  <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                                    {games}/{MIN_RATING_GAMES} partier
                                  </div>
                                )}
                                {(() => {
                                  const provisional = getProvisionalStartRating(bot, labBots, format);
                                  return provisional ? (
                                    <div
                                      className="text-[10px] text-amber-400/90 mt-0.5 font-mono"
                                      title={provisional.explanation}
                                    >
                                      start ≈ {provisional.rating} (foreløpig)
                                    </div>
                                  ) : null;
                                })()}
                              </>
                            ) : (
                              <>
                                <span className={`font-bold ${RATING_TIER_TEXT_CLASS[ratingTierForGames(games)]}`}>
                                  {roundedRating}
                                </span>
                                {diff !== null && (
                                  <span
                                    className={`ml-2 font-bold ${
                                      diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {diff >= 0 ? `+${diff}` : `−${Math.abs(diff)}`}
                                  </span>
                                )}
                                <div className="text-[10px] mt-0.5 font-mono">
                                  <span className={RATING_TIER_TEXT_CLASS[ratingTierForGames(games)]}>
                                    {games} partier
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                                  {updatedIso
                                    ? `oppdatert ${new Date(updatedIso).toLocaleString('nb-NO', {
                                        day: '2-digit',
                                        month: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}`
                                    : 'eldre rating, tidspunkt ukjent'}
                                </div>
                                {notMeasuredTogether && (
                                  <div className="text-[10px] text-amber-400 mt-0.5">
                                    ikke oppdatert samtidig med D0
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {excluded.length > 0 && (
        <details className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4 text-xs text-slate-400">
          <summary className="cursor-pointer text-slate-300 font-semibold">
            Falt ut ({excluded.length})
          </summary>
          <ul className="mt-3 flex flex-col gap-1.5">
            {excluded.map((e) => (
              <li key={e.bot.id}>
                <span className="font-mono text-slate-200">{formatBotDisplayTag(e.bot)}</span>
                {' — '}
                {e.reason}
              </li>
            ))}
          </ul>
        </details>
      )}

      <p className="text-xs text-slate-500">
        Forskjellen er D-versjonens rating minus D0-versjonens rating i samme brettformat.
      </p>
    </div>
  );
};
