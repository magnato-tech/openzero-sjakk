import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Square, RotateCcw } from 'lucide-react';
import type { LabTournamentBot } from '../neuralLab/labTournamentBots';
import {
  getMonradRunner,
  isMonradEligible,
  MONRAD_DEFAULT_GAMES_PER_PAIRING,
  MONRAD_DEFAULT_ROUNDS,
  MONRAD_DEFAULT_SEED,
  type MonradRow,
} from '../neuralLab/monradRunner';
import { displayBotName, displayBotTag } from '../neuralLab/botDisplayName';

export interface MonradPanelProps {
  labBots: LabTournamentBot[];
}

// ---------------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------------

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h} t ${pad(m)} min ${pad(s)} s` : `${m} min ${pad(s)} s`;
}

/** Heltall fra tekstfelt. Kaster feil med norsk melding. */
function parseIntText(text: string, label: string, min: number): number {
  const n = Number(text.trim().replace(',', '.'));
  if (!Number.isInteger(n) || n < min) throw new Error(`${label} må være et heltall på minst ${min}`);
  return n;
}

function formatScore(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
}

function formatElo(row: MonradRow): string {
  if (row.isAnchor) return row.rating === null ? 'anker' : `${Math.round(row.rating)} (anker)`;
  if (row.rating === null) return '–';
  const se = row.se === null ? '' : ` ± ${Math.round(row.se)}`;
  return `${Math.round(row.rating)}${se}`;
}

const thClass = 'px-2 py-2 text-left font-semibold text-slate-400 select-none whitespace-nowrap';
const tdClass = 'px-2 py-2 text-slate-200 whitespace-nowrap';
const inputClass =
  'bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-white disabled:opacity-50';
const btnBase = 'px-3.5 py-2 rounded-lg border text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
const btnPrimary = `${btnBase} bg-amber-400/15 border-amber-400/40 text-amber-300 hover:bg-amber-400/25`;
const btnSecondary = `${btnBase} bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-500`;

// ---------------------------------------------------------------------------
// (i)-forklaring
// ---------------------------------------------------------------------------

const MonradInfo: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Hva er Monrad?"
        aria-label="Hva er Monrad?"
        aria-expanded={open}
        className={`w-7 h-7 rounded-full border flex items-center justify-center text-xs font-bold font-serif italic transition-colors ${
          open
            ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
            : 'bg-slate-900 border-slate-600 text-slate-300 hover:border-amber-400/50 hover:text-amber-300'
        }`}
      >
        i
      </button>
      {open && (
        <div className="basis-full bg-slate-900/95 border border-amber-400/30 rounded-xl p-4 text-xs text-slate-300 space-y-3 leading-relaxed">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-sm font-bold text-white">Monrad-turnering (sveitsisk system)</h3>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="shrink-0 px-2.5 py-1 rounded-md border border-slate-600 text-slate-300 hover:text-white hover:border-slate-500 text-[11px]"
            >
              Lukk
            </button>
          </div>
          <p>
            Alle botene spiller samme antall runder, og ingen blir slått ut. Hver runde parres etter hvor godt de
            har gjort så langt, så sterke botter møter sterke botter etter hvert.
          </p>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              <span className="font-bold text-white">Runde 1:</span> øvre halvdel mot nedre halvdel etter seeding
              (startrating). Ved odd antall får den
              lavest seedede en frirunde.
            </li>
            <li>
              <span className="font-bold text-white">Deretter:</span> de med mest poeng parres først, og hver spiller
              møter den nærmest rangerte som ikke er spilt mot før. Ingen omkamper: finnes ikke en slik parring, søkes
              det videre bakover.
            </li>
            <li>
              <span className="font-bold text-white">Frirunde:</span> ved odd antall får den lavest rangerte som har
              færrest frirunder en frirunde. Den gir full poengsum, men ingen partier og ingen motstander.
            </li>
            <li>
              <span className="font-bold text-white">Oppgjør:</span> hvert oppgjør er flere partier mellom samme to
              botter, halvparten med hver farge, alle fra samme åpning (4 tilfeldige halvtrekk). Seier gir 1, remis
              0,5 og tap 0.
            </li>
          </ol>
          <p>
            <span className="font-bold text-white">Rangering:</span> poeng, deretter Buchholz (summen av motstandernes
            poeng), deretter seed.
          </p>
          <p>
            <span className="font-bold text-white">Elo:</span> regnes ut fra alle partiene samtidig, med Elo-formelen
            (400-skala): forventet score = 1 / (1 + 10^((Rb − Ra) / 400)). Ankeret (bot M0, ellers laveste seed) settes
            til 100. «±» er standardfeilen. Ingen rating skrives til botene.
          </p>
          <p>
            <span className="font-bold text-white">Stopp og fortsett:</span> turneringen lagres i nettleseren. Stopp
            fullfører pågående parti, og Fortsett tar opp der den slapp.
          </p>
        </div>
      )}
    </>
  );
};

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export const MonradPanel: React.FC<MonradPanelProps> = ({ labBots }) => {
  const runner = getMonradRunner();

  // Holder siste botliste, slik at botprovideren alltid gir siste verdier
  const latestRef = useRef(labBots);
  latestRef.current = labBots;

  const [, setTick] = useState(0);
  const [loaded, setLoaded] = useState(runner.isLoaded());
  const [loadError, setLoadError] = useState<string | null>(null);

  // Oppsett (brukes bare når ingen pågående turnering finnes)
  const [roundsText, setRoundsText] = useState(String(MONRAD_DEFAULT_ROUNDS));
  const [gppText, setGppText] = useState(String(MONRAD_DEFAULT_GAMES_PER_PAIRING));
  /** Botter som brukeren har tatt bort. Alle andre 5×5 D0-botter er med. */
  const [excluded, setExcluded] = useState<string[]>([]);
  const [filterText, setFilterText] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  /** Rundenummeret som vises i rundeoversikten. null = siste runde. */
  const [viewRound, setViewRound] = useState<number | null>(null);

  useEffect(() => {
    runner.setBotProvider(() => latestRef.current);
    const unsubscribe = runner.subscribe(() => setTick((t) => t + 1));
    let alive = true;
    runner
      .load()
      .then(() => {
        if (alive) setLoaded(true);
      })
      .catch((err: unknown) => {
        if (alive) setLoadError(errMsg(err));
      });
    // Turneringen stoppes IKKE ved avmontering. Bare abonnementet avsluttes.
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [runner]);

  const status = runner.getStatus();
  const standingRows = runner.getStandings();
  const state = runner.getState();
  const games = runner.getGames();
  const labels = runner.getLabels();

  const hasActiveRun = status.hasRun && !status.complete;
  /** Oppsettet låses når en turnering finnes og ikke er ferdig, eller mens den kjører. */
  const setupLocked = status.running || hasActiveRun;

  const eligible = useMemo(
    () => labBots.filter((b) => isMonradEligible(b)).sort((a, b) => a.generationIndex - b.generationIndex),
    [labBots]
  );
  const excludedSet = useMemo(() => new Set(excluded), [excluded]);

  /** Botene som er med: fra den lagrede turneringen når den finnes, ellers fra valget. */
  const selectedIds: string[] = setupLocked && status.config
    ? status.config.botIds
    : eligible.filter((b) => !excludedSet.has(b.id)).map((b) => b.id);
  const selectedSet = new Set(selectedIds);

  const filterNorm = filterText.trim().toLowerCase();
  const visible = eligible.filter((b) => {
    if (!filterNorm) return true;
    return (
      displayBotName(b.name).toLowerCase().includes(filterNorm) ||
      displayBotTag(b.mTag).toLowerCase().includes(filterNorm)
    );
  });

  const shownRounds = status.config && setupLocked ? String(status.config.rounds) : roundsText;
  const shownGpp = status.config && setupLocked ? String(status.config.gamesPerPairing) : gppText;

  // Start, pause, fortsett, stopp, ny turnering
  const handleStart = async () => {
    setActionError(null);
    try {
      const rounds = parseIntText(roundsText, 'Antall runder', 1);
      const gp = parseIntText(gppText, 'Partier per oppgjør', 2);
      if (gp % 2 !== 0) throw new Error('Partier per oppgjør må være et partall (halvparten med hver farge)');
      await runner.start({ botIds: selectedIds, rounds, gamesPerPairing: gp, seed: MONRAD_DEFAULT_SEED });
      setViewRound(null);
    } catch (err) {
      setActionError(errMsg(err));
    }
  };

  const handleReset = () => {
    setActionError(null);
    if (!window.confirm('Slette den pågående turneringen? Resultatene forsvinner.')) return;
    runner.reset().catch((err: unknown) => setActionError(errMsg(err)));
  };

  const toggleBot = (id: string, checked: boolean) => {
    setExcluded((ex) => (checked ? ex.filter((x) => x !== id) : ex.includes(id) ? ex : [...ex, id]));
  };

  const visibleIds = visible.map((b) => b.id);
  const selectVisible = () => setExcluded((ex) => ex.filter((x) => !visibleIds.includes(x)));
  const removeVisible = () => setExcluded((ex) => Array.from(new Set([...ex, ...visibleIds])));

  // Rundeoversikt
  const roundCount = state ? state.rounds.length : 0;
  const shownRoundNo = viewRound ?? roundCount;
  const shownRound = state && shownRoundNo >= 1 ? state.rounds[shownRoundNo - 1] : undefined;
  const nameOf = (id: string) => labels[id]?.name ?? id;
  const seedOf = (id: string) => (state ? state.seedIndex[id] + 1 : 0);

  const gamesProgress = status.gamesTotal > 0 ? Math.min(100, (status.gamesDone / status.gamesTotal) * 100) : 0;

  return (
    <div className="bg-slate-900/90 border border-amber-400/35 rounded-2xl p-4 sm:p-5 flex flex-col gap-5">
      {/* a) Overskrift */}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold text-white">Monrad-turnering (sveitsisk) · 5×5</h2>
        <MonradInfo />
      </div>

      {loadError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          Kunne ikke lese Monrad-turneringen: {loadError}
        </div>
      )}

      {/* b) Oppsett og kontroller */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            Antall runder
            <input
              type="number"
              min={1}
              step={1}
              value={shownRounds}
              disabled={setupLocked}
              onChange={(e) => setRoundsText(e.target.value)}
              className={`w-24 ${inputClass}`}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            Partier per oppgjør
            <input
              type="number"
              min={2}
              step={2}
              value={shownGpp}
              disabled={setupLocked}
              onChange={(e) => setGppText(e.target.value)}
              className={`w-24 ${inputClass}`}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {status.running && !status.paused && (
              <button type="button" onClick={() => runner.pause()} className={btnSecondary}>
                <Pause className="inline w-3.5 h-3.5 mr-1" />
                Pause
              </button>
            )}
            {status.running && status.paused && (
              <button type="button" onClick={() => runner.resume()} className={btnPrimary}>
                <Play className="inline w-3.5 h-3.5 mr-1" />
                Fortsett
              </button>
            )}
            {status.running && (
              <button type="button" onClick={() => runner.stop()} className={btnSecondary}>
                <Square className="inline w-3.5 h-3.5 mr-1" />
                Stopp
              </button>
            )}
            {!status.running && hasActiveRun && (
              <>
                <button type="button" onClick={() => runner.resume()} className={btnPrimary}>
                  <Play className="inline w-3.5 h-3.5 mr-1" />
                  Fortsett
                </button>
                <button type="button" onClick={handleReset} className={btnSecondary}>
                  <RotateCcw className="inline w-3.5 h-3.5 mr-1" />
                  Ny turnering
                </button>
              </>
            )}
            {!status.running && !hasActiveRun && (
              <button
                type="button"
                onClick={handleStart}
                disabled={!loaded || selectedIds.length < 2}
                className={btnPrimary}
              >
                <Play className="inline w-3.5 h-3.5 mr-1" />
                {status.complete ? 'Start ny turnering' : 'Start turnering'}
              </button>
            )}
          </div>
        </div>

        {actionError && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {actionError}
          </div>
        )}

        {/* Utvalg av botter */}
        <div className="flex flex-col gap-2 border border-slate-800 rounded-xl p-3">
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="text-xs text-slate-300">
              <span className="font-bold text-white">{selectedIds.length}</span> av {eligible.length} 5×5 D0-botter
              er med
              {labBots.length > eligible.length && (
                <span className="text-slate-500"> · {labBots.length - eligible.length} andre botter er ikke med</span>
              )}
            </div>
            {!setupLocked && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Søk etter bot"
                  className={`w-40 ${inputClass}`}
                />
                <button type="button" onClick={selectVisible} disabled={visible.length === 0} className={btnSecondary}>
                  Velg synlige
                </button>
                <button type="button" onClick={removeVisible} disabled={visible.length === 0} className={btnSecondary}>
                  Fjern synlige
                </button>
              </div>
            )}
          </div>
          {eligible.length === 0 ? (
            <div className="text-xs text-slate-500">Ingen 5×5 D0-botter i botlisten.</div>
          ) : (
            <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pr-1">
              {(setupLocked ? eligible.filter((b) => selectedSet.has(b.id)) : visible).map((b) => {
                const checked = selectedSet.has(b.id);
                return (
                  <label
                    key={b.id}
                    className={`flex items-center gap-2 text-xs ${setupLocked ? 'text-slate-300' : 'text-slate-200 cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={setupLocked}
                      onChange={(e) => toggleBot(b.id, e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span className="truncate">{displayBotName(b.name)}</span>
                    <span className="text-slate-500 shrink-0">{displayBotTag(b.mTag)}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* c) Fremdrift */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-300">
          <span>
            {status.complete
              ? `Ferdig etter ${status.roundsTotal} runder`
              : status.hasRun
                ? `Runde ${status.currentRound} av ${status.roundsTotal}`
                : 'Ingen turnering startet'}
          </span>
          <span>
            Partier: {status.gamesDone} av {status.gamesTotal}
          </span>
          {status.hasRun && !status.complete && status.roundGamesTotal > 0 && (
            <span className="text-slate-400">
              Oppgjør i runden: {status.roundGamesDone} av {status.roundGamesTotal} partier
            </span>
          )}
          {status.etaMs !== null && (
            <span className="text-slate-400">Ca. {formatDuration(status.etaMs)} igjen</span>
          )}
          {status.etaMs === null && status.running && status.gamesDone === 0 && (
            <span className="text-slate-400">Tidsanslag kommer etter første parti</span>
          )}
        </div>
        {status.hasRun && (
          <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-amber-400/70" style={{ width: `${gamesProgress}%` }} />
          </div>
        )}
        <div
          className={`text-xs ${status.phase === 'error' ? 'text-red-300' : 'text-slate-400'}`}
        >
          {status.message}
        </div>
      </section>

      {/* d) Stilling */}
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-bold text-white">Stilling</h3>
        {standingRows.length === 0 ? (
          <div className="text-xs text-slate-500">Stillingen vises når turneringen er startet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800">
                <tr>
                  <th className={thClass}>Plass</th>
                  <th className={thClass}>Bot</th>
                  <th className={thClass}>Poeng</th>
                  <th className={thClass}>Partier</th>
                  <th className={thClass}>Buchholz</th>
                  <th className={thClass}>Elo ± SE</th>
                </tr>
              </thead>
              <tbody>
                {standingRows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-800/60">
                    <td className={tdClass}>{r.rank}</td>
                    <td className={tdClass}>
                      <span className="text-white">{displayBotName(r.name)}</span>{' '}
                      <span className="text-slate-500">{displayBotTag(r.mTag)}</span>
                      <span className="text-slate-600"> · seed {r.seed}</span>
                    </td>
                    <td className={`${tdClass} font-bold text-amber-300`}>{formatScore(r.score)}</td>
                    <td className={tdClass}>{r.gamesPlayed}</td>
                    <td className={tdClass}>{formatScore(r.buchholz)}</td>
                    <td className={tdClass}>{formatElo(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* e) Rundeoversikt */}
      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-bold text-white">Runder</h3>
        {roundCount === 0 ? (
          <div className="text-xs text-slate-500">Ingen runder spilt ennå.</div>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {state!.rounds.map((r) => (
                <button
                  key={r.number}
                  type="button"
                  onClick={() => setViewRound(r.number)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-bold transition-colors ${
                    shownRoundNo === r.number
                      ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Runde {r.number}
                  {r.results === null ? ' (pågår)' : ''}
                </button>
              ))}
            </div>
            {shownRound && (
              <div className="flex flex-col gap-2">
                <div className="text-[11px] text-slate-400">
                  {shownRound.number === 1
                    ? 'Runde 1: øvre halvdel mot nedre halvdel etter seeding.'
                    : 'Monrad: parring etter poeng, uten omkamper.'}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="border-b border-slate-800">
                      <tr>
                        <th className={thClass}>Bot A</th>
                        <th className={thClass}>Resultat</th>
                        <th className={thClass}>Bot B</th>
                        <th className={thClass}>Åpning</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownRound.pairings.map((p, i) => {
                        if (p.b === null) {
                          return (
                            <tr key={`bye-${i}`} className="border-b border-slate-800/60">
                              <td className={tdClass} colSpan={4}>
                                <span className="text-white">{nameOf(p.a)}</span>{' '}
                                <span className="text-slate-500">(seed {seedOf(p.a)})</span>{' '}
                                <span className="text-emerald-300">· frirunde, {formatScore(status.config?.gamesPerPairing ?? 0)} poeng</span>
                              </td>
                            </tr>
                          );
                        }
                        const res = shownRound.results?.find((x) => x.a === p.a && x.b === p.b);
                        const played = games.filter(
                          (g) => g.round === shownRound.number && g.a === p.a && g.b === p.b
                        );
                        const playedScore = played.reduce((s, g) => s + g.scoreA, 0);
                        const gp = status.config?.gamesPerPairing ?? 0;
                        const opening = runner
                          .getOpenings()
                          .find((o) => o.round === shownRound.number && o.a === p.a && o.b === p.b);
                        return (
                          <tr key={`${p.a}-${p.b}`} className="border-b border-slate-800/60">
                            <td className={tdClass}>
                              <span className="text-white">{nameOf(p.a)}</span>{' '}
                              <span className="text-slate-500">#{seedOf(p.a)}</span>
                            </td>
                            <td className={`${tdClass} font-bold`}>
                              {res ? (
                                <span className="text-amber-300">
                                  {formatScore(res.scoreA)} – {formatScore(res.games - res.scoreA)}
                                </span>
                              ) : played.length > 0 ? (
                                <span className="text-slate-300">
                                  {formatScore(playedScore)} – {formatScore(played.length - playedScore)}
                                  <span className="text-slate-500 font-normal">
                                    {' '}
                                    ({played.length} av {gp})
                                  </span>
                                </span>
                              ) : (
                                <span className="text-slate-600">venter</span>
                              )}
                            </td>
                            <td className={tdClass}>
                              <span className="text-white">{nameOf(p.b)}</span>{' '}
                              <span className="text-slate-500">#{seedOf(p.b)}</span>
                            </td>
                            <td className={`${tdClass} font-mono text-[10px] text-slate-500`}>
                              {opening ? opening.uci : '–'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="text-[10px] text-slate-600">
                  Resultatet er poeng for Bot A og Bot B. Åpningen er felles for alle partiene i oppgjøret.
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
