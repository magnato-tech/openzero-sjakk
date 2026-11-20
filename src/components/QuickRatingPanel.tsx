import React, { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { playOneGame } from '../neuralLab/matchRunner';
import type { GameBoardFormat, PlayGameOptions } from '../neuralLab/matchRunner';
import { ESTABLISHED_RATING_MIN_GAMES } from '../neuralLab/brainInspection';
import { estimateRatingMle, ratingDiffFromScore } from '../neuralLab/quickRating';
import type { QuickRatingEstimate } from '../neuralLab/quickRating';

/** Referansebot med etablert rating på valgt brett. Nettet hentes i DuelView via key. */
export interface QuickRef {
  key: string;
  label: string; // visningsnavn, f.eks. "5M21-D0 · Navn"
  rating: number; // målt rating (barnebot: fast 100)
  games: number | null; // ratingpartier på brettet; null = fast referanse (barnebot)
  searchDepth: number; // referansens egen søkedybde
}

export interface QuickRatingPanelProps {
  board: GameBoardFormat;
  aName: string; // f.eks. "5M21-D1"
  refs: QuickRef[]; // etablerte botter som kan spille brettet, ekskl. Bot A
  disabled: boolean; // true mens en duell kjører
  /** Oppsett for ett parti: referanse, indeks i listen, partinummer (0-basert) for denne referansen. */
  makeGameOpts: (ref: QuickRef, refIndex: number, gameIndex: number) => PlayGameOptions;
}

const BATCH_MS = 40;
const DEFAULT_GAMES_PER_REF = 20;
const MIN_GAMES_PER_REF = 2;
const MAX_GAMES_PER_REF = 200;

/** Partier per referanse: heltall, partall (så hver side får like mange hvite), 2–200. */
function evenGamesPerRef(x: number): number {
  if (!Number.isFinite(x)) return DEFAULT_GAMES_PER_REF;
  const even = Math.round(x / 2) * 2;
  return Math.min(MAX_GAMES_PER_REF, Math.max(MIN_GAMES_PER_REF, even));
}

/** Poeng for A i ett parti (seier 1, remis 0,5, tap 0). */
function scoreFor(aWhite: boolean, result: '1-0' | '0-1' | '1/2-1/2'): number {
  if (result === '1/2-1/2') return 0.5;
  return (result === '1-0') === aWhite ? 1 : 0;
}

function signedElo(x: number): string {
  const r = Math.round(x);
  if (r === 0) return '0';
  return (r > 0 ? '+' : '−') + Math.abs(r);
}

interface Counts {
  n: number;
  pts: number;
}

export const QuickRatingPanel: React.FC<QuickRatingPanelProps> = ({
  board,
  aName,
  refs,
  disabled,
  makeGameOpts,
}) => {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [gamesInput, setGamesInput] = useState<number>(DEFAULT_GAMES_PER_REF);
  const [running, setRunning] = useState<boolean>(false);
  const [stopped, setStopped] = useState<boolean>(false);
  const [runRefs, setRunRefs] = useState<QuickRef[]>([]);
  const [runGamesPerRef, setRunGamesPerRef] = useState<number>(DEFAULT_GAMES_PER_REF);
  const [rows, setRows] = useState<Record<string, Counts>>({});
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [estimate, setEstimate] = useState<QuickRatingEstimate | null>(null);
  const stopRef = useRef<boolean>(false);

  // Ved avmontering (f.eks. når Bot A eller brettet endres) stoppes en pågående løkke
  useEffect(() => {
    return () => {
      stopRef.current = true;
    };
  }, []);

  const gamesPerRef = evenGamesPerRef(gamesInput);
  const anyPicked = refs.some((r) => picked.has(r.key));
  const canStart = !running && !disabled && anyPicked;

  function toggle(key: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function startRun() {
    if (!canStart) return;
    const targets = refs.filter((r) => picked.has(r.key));
    const n = gamesPerRef;
    const total = targets.length * n;
    const counts: Record<string, Counts> = {};
    for (const t of targets) counts[t.key] = { n: 0, pts: 0 };

    stopRef.current = false;
    setRunRefs(targets);
    setRunGamesPerRef(n);
    setRows({ ...counts });
    setProgress({ done: 0, total });
    setEstimate(null);
    setStopped(false);
    setRunning(true);

    let k = 0;
    // Spiller partier i batcher (BATCH_MS) og gir nettleseren pause mellom batchene, som i Duell
    const step = () => {
      const t0 = performance.now();
      while (k < total && !stopRef.current && performance.now() - t0 < BATCH_MS) {
        const ref = targets[Math.floor(k / n)];
        const gi = k % n;
        const aWhite = gi % 2 === 0;
        const res = playOneGame(makeGameOpts(ref, refs.indexOf(ref), gi));
        const c = counts[ref.key];
        counts[ref.key] = { n: c.n + 1, pts: c.pts + scoreFor(aWhite, res.result) };
        k++;
      }
      setRows({ ...counts });
      setProgress({ done: k, total });
      const list = targets
        .filter((t) => counts[t.key].n > 0)
        .map((t) => ({ rating: t.rating, games: counts[t.key].n, points: counts[t.key].pts }));
      setEstimate(estimateRatingMle(list));
      if (k < total && !stopRef.current) {
        window.setTimeout(step, 0);
        return;
      }
      setStopped(k < total);
      setRunning(false);
    };
    step();
  }

  function stopRun() {
    stopRef.current = true;
  }

  const playedRefs = runRefs.filter((r) => (rows[r.key]?.n ?? 0) > 0).length;

  return (
    <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-5">
      <h2 className="text-sm font-bold text-white uppercase tracking-wider">Hurtigrating</h2>
      <p className="text-sm text-slate-400">
        Spill {aName} mot valgte referansebotter med etablert rating på {board} og få ett anslag for ratingen.
        Anslaget endrer ikke rating i tabellene.
      </p>

      <div className="space-y-2">
        <div className="text-xs text-slate-400 font-semibold">Referansebotter</div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            title="Bare botter med etablert rating kan være referanser"
            className="px-3 py-1.5 rounded-lg text-xs font-bold border bg-emerald-400 border-emerald-300 text-slate-950"
          >
            {`Etablert rating (≥${ESTABLISHED_RATING_MIN_GAMES} partier) (${refs.length})`}
          </span>
          <button
            type="button"
            disabled={running || disabled || refs.length === 0}
            onClick={() => setPicked(new Set(refs.map((r) => r.key)))}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer text-sky-300 hover:text-sky-200 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Velg alle
          </button>
          <button
            type="button"
            disabled={running || disabled || picked.size === 0}
            onClick={() => setPicked(new Set())}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer text-sky-300 hover:text-sky-200 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Fjern alle
          </button>
        </div>
        {refs.length === 0 ? (
          <p className="text-sm text-slate-400">Ingen botter med etablert rating kan spille dette brettet.</p>
        ) : (
          <ul className="max-h-64 overflow-y-auto rounded-xl bg-slate-950/60 border border-slate-800 divide-y divide-slate-800/60">
            {refs.map((r) => (
              <li key={r.key}>
                <label
                  className={`flex items-center gap-2 px-3 py-1.5 text-sm font-mono text-slate-200 ${
                    running || disabled ? 'opacity-50' : 'cursor-pointer hover:bg-slate-900'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={picked.has(r.key)}
                    disabled={running || disabled}
                    onChange={() => toggle(r.key)}
                    className="accent-amber-400"
                  />
                  <span className="flex-1 truncate">{r.label}</span>
                  <span className="text-xs text-slate-400">
                    {r.games === null ? `rating ${Math.round(r.rating)} (fast)` : `rating ${Math.round(r.rating)} (${r.games} partier)`}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <div className="text-xs text-slate-400 font-semibold">Partier per referanse</div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={MIN_GAMES_PER_REF}
            max={MAX_GAMES_PER_REF}
            step={2}
            value={gamesInput}
            disabled={running || disabled}
            onChange={(e) => setGamesInput(Number(e.target.value))}
            className="w-24 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-sm font-mono text-slate-100 disabled:opacity-50"
          />
          <span className="text-xs text-slate-500 font-mono">
            2 til 200, partall. Bruker {gamesPerRef} partier per referanse ({gamesPerRef / 2} med {aName} som hvit).
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={startRun}
          disabled={!canStart}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <Play className="w-4 h-4" />
          Start hurtigrating
        </button>
        {running && (
          <button
            type="button"
            onClick={stopRun}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-white text-sm font-bold cursor-pointer"
          >
            <Square className="w-4 h-4" />
            Stopp
          </button>
        )}
      </div>

      {progress.total > 0 && (
        <div className="space-y-3">
          <div className="space-y-1">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono text-slate-400">
              <span>
                {progress.done} / {progress.total} partier
              </span>
              <span>{running ? 'Pågår …' : stopped ? 'Stoppet' : 'Ferdig'}</span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>

          {estimate ? (
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1">
              <p className="text-base font-semibold text-white">
                {`Hurtigrating for ${aName}: ${Math.round(estimate.rating)} (95 %: ${Math.round(
                  estimate.low
                )} til ${Math.round(estimate.high)}) fra ${estimate.totalGames} partier mot ${playedRefs} ${
                  playedRefs === 1 ? 'bot' : 'botter'
                }`}
              </p>
              <p className="text-[11px] text-slate-500">
                {stopped
                  ? 'Stoppet tidlig: tallet gjelder partiene som er spilt så langt. '
                  : running
                    ? 'Løpende anslag, oppdateres etter hver batch. '
                    : ''}
                Hurtigratingen er et anslag og endrer ikke rating i tabellene.
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Ingen partier spilt ennå.</p>
          )}

          {runRefs.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm font-mono">
                <thead>
                  <tr className="text-left text-xs text-slate-400 border-b border-slate-800">
                    <th className="py-2 pr-3 font-semibold">Referanse</th>
                    <th className="py-2 px-2 text-right font-semibold">Rating</th>
                    <th className="py-2 px-2 text-right font-semibold">Partier</th>
                    <th className="py-2 px-2 text-right font-semibold">Score (%)</th>
                    <th
                      className="py-2 pl-2 text-right font-semibold"
                      title={`Ratingforskjell fra ${aName} sin score mot referansen (Elo)`}
                    >
                      Ratingforskjell
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {runRefs.map((r) => {
                    const c = rows[r.key] ?? { n: 0, pts: 0 };
                    const diff = ratingDiffFromScore(c.pts, c.n);
                    return (
                      <tr key={r.key} className="border-b border-slate-800/60">
                        <td className="py-2 pr-3 text-slate-200">{r.label}</td>
                        <td className="py-2 px-2 text-right text-slate-300">
                          {Math.round(r.rating)}
                          {r.games === null ? ' (fast)' : ''}
                        </td>
                        <td className="py-2 px-2 text-right text-slate-300">
                          {c.n} / {runGamesPerRef}
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-amber-300">
                          {c.n === 0
                            ? '–'
                            : `${((c.pts / c.n) * 100).toLocaleString('nb-NO', { maximumFractionDigits: 1 })} %`}
                        </td>
                        <td className="py-2 pl-2 text-right font-bold text-sky-300">
                          {diff === null ? '–' : `${signedElo(diff)} Elo`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
