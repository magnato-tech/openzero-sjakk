import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Square, RotateCcw } from 'lucide-react';
import type { LabTournamentBot } from '../neuralLab/labTournamentBots';
import {
  getBotFormatRating,
  saveTournamentBotsToIDB,
  withBotFormatRating,
} from '../neuralLab/labTournamentBots';
import {
  getMonradRunner,
  isMonradEligible,
  MONRAD_DEFAULT_ROUNDS,
  MONRAD_DEFAULT_SEED,
  type MonradBoard,
  type MonradBotInput,
  type MonradRow,
} from '../neuralLab/monradRunner';
import { displayBotName, displayBotTag } from '../neuralLab/botDisplayName';
import { AVA_BOT_RATING, createZeroWeightsLike } from '../services/avaBots';
import type { BotProfile } from '../types/bot';

export interface MonradPanelProps {
  labBots: LabTournamentBot[];
  /** Barnebottene (Mine botter). De er alltid med og er ankeret på 100. */
  userBots?: BotProfile[];
  /** Kalles med den nye botlisten når ratingen er skrevet. */
  onUpdateLabBots?: (bots: LabTournamentBot[]) => void;
}

const BOARDS: { id: MonradBoard; label: string }[] = [
  { id: '5x5', label: '5×5' },
  { id: '6x6', label: '6×6' },
  { id: '8x8', label: '8×8' },
];

type Category = '5M' | '5MV2' | '6M' | '6MV2' | '8M' | '8MV2' | 'T2';
const CATEGORIES: Category[] = ['5M', '5MV2', '6M', '6MV2', '8M', '8MV2', 'T2'];

function categoryOf(bot: LabTournamentBot): Category[] {
  const out: Category[] = [];
  // 5MV2, 6MV2 og 8MV2 (featureSet satt) er egne kategorier, ikke 5M, 6M eller 8M
  if (bot.featureSet !== undefined) {
    out.push(bot.brainFormat === '6x6' ? '6MV2' : bot.brainFormat === '8x8' ? '8MV2' : '5MV2');
  }
  else if (bot.brainFormat === '6x6') out.push('6M');
  else if (bot.brainFormat === '8x8') out.push('8M');
  else out.push('5M');
  if (/^6M\d+T2$/.test(bot.mTag)) out.push('T2');
  return out;
}

const MIN_BOTS = 2;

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
              <span className="font-bold text-white">Oppgjør:</span> hvert oppgjør er to partier mellom samme to
              botter, ett med hver farge, begge fra samme åpning (4 halvtrekk, ulik åpning for hvert oppgjør). Seier
              gir 1, remis 0,5 og tap 0.
            </li>
          </ol>
          <p>
            <span className="font-bold text-white">Rangering:</span> poeng, deretter Buchholz (summen av motstandernes
            poeng), deretter seed.
          </p>
          <p>
            <span className="font-bold text-white">Elo i stillingen:</span> regnes ut fra alle partiene samtidig (400-skala), med
            barnebotten som anker på 100. «±» er standardfeilen.
          </p>
          <p>
            <span className="font-bold text-white">Rating til botene:</span> når turneringen er ferdig, oppdateres hver
            bots rating for brettet med vanlig Elo, partiene i rekkefølge fra botens rating fra før. K-faktoren går ned
            med antall partier. Barnebottene står fast på 100. Er ingen barnebot med, skrives ingen rating. En stoppet
            turnering skriver ingenting.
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

export const MonradPanel: React.FC<MonradPanelProps> = ({ labBots, userBots = [], onUpdateLabBots }) => {
  const [board, setBoard] = useState<MonradBoard>('5x5');
  const runner = getMonradRunner(board);

  // Siste botliste. Oppdateres også rett etter at en rating er skrevet, så neste turnering i serien starter fra den nye.
  const labBotsRef = useRef(labBots);
  labBotsRef.current = labBots;
  const onUpdateRef = useRef(onUpdateLabBots);
  onUpdateRef.current = onUpdateLabBots;

  // Barnebottene: nullvekter gir «matt i ett hvis mulig, ellers tilfeldig». Samme oppskrift som i Turnering.
  const kidBots = useMemo<MonradBotInput[]>(() => {
    const m0 = [...labBots]
      .filter((b) => (b.brainFormat ?? '5x5') === '5x5' && b.featureSet === undefined)
      .sort((a, b) => a.generationIndex - b.generationIndex)[0];
    if (!m0) return [];
    const zero = createZeroWeightsLike(m0.weights);
    return userBots.map((ub) => ({
      id: ub.id,
      mTag: ub.name,
      generationIndex: 0,
      name: ub.name,
      modelVersionId: 'avabot_random_mate1',
      source: 'lab_trained_milestone' as const,
      trainingGames: 0,
      decidedGames: 0,
      optimizerSteps: 0,
      trainingMs: 0,
      qualifyingWinRate: null,
      defeatedRefId: null,
      holdOutProbeScore: m0.holdOutProbeScore,
      weightNormL2: m0.weightNormL2,
      weightsChecksum: m0.weightsChecksum,
      initialLabElo: AVA_BOT_RATING,
      colorHex: '#fbbf24',
      createdAtIso: m0.createdAtIso,
      weights: zero,
      isUserBot: true,
    }));
  }, [labBots, userBots]);
  const kidsRef = useRef(kidBots);
  kidsRef.current = kidBots;

  const [, setTick] = useState(0);
  const [loaded, setLoaded] = useState(runner.isLoaded());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ratingNote, setRatingNote] = useState<string | null>(null);

  // Oppsett (brukes bare når ingen pågående turnering finnes)
  const [roundsText, setRoundsText] = useState(String(MONRAD_DEFAULT_ROUNDS));
  const [seriesText, setSeriesText] = useState('1');
  const [countText, setCountText] = useState('8');
  const [categories, setCategories] = useState<Category[]>([]);
  /** Utvalgsmåte. Topp N, Jevnt utvalg og Alle følger antallet og kategorien med en gang. Manuelt = avkrysset en og en. */
  const [mode, setMode] = useState<'top' | 'even' | 'all' | 'manual'>('top');
  const [excludedKids, setExcludedKids] = useState<Set<string>>(() => new Set());
  /** Manuelt valg (uten barnebotter) per brett. */
  const [selectedByBoard, setSelectedByBoard] = useState<Record<MonradBoard, string[] | null>>({
    '5x5': null,
    '6x6': null,
    '8x8': null,
  });
  const [filterText, setFilterText] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  /** Rundenummeret som vises i rundeoversikten. null = siste runde. */
  const [viewRound, setViewRound] = useState<number | null>(null);

  // Alle tre kjørerne får botlisten og ratingskrivingen, så en turnering på et annet brett kan fullføres i bakgrunnen.
  useEffect(() => {
    for (const b of BOARDS) {
      const r = getMonradRunner(b.id);
      r.setBotProvider(() => [...labBotsRef.current, ...kidsRef.current]);
      r.setOnComplete(async (updates, brd) => {
        const base = labBotsRef.current;
        const nowIso = new Date().toISOString();
        let n = 0;
        const next = base.map((bot) => {
          const u = updates.get(bot.id);
          if (!u) return bot;
          n++;
          return {
            ...withBotFormatRating(bot, brd, u.rating, u.games),
            previousLabElo: brd === '5x5' ? bot.initialLabElo : bot.previousLabElo,
            ratingCalibratedFromTournament: true,
            lastCalibratedAtIso: nowIso,
          };
        });
        if (n === 0) return;
        await saveTournamentBotsToIDB(next);
        labBotsRef.current = next;
        onUpdateRef.current?.(next);
        setRatingNote(`Rating skrevet til ${n} botter (${brd.replace('x', '×')}).`);
      });
    }
    return () => {
      for (const b of BOARDS) getMonradRunner(b.id).setOnComplete(null);
    };
  }, []);

  useEffect(() => {
    setLoaded(runner.isLoaded());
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

  const ratingOfBot = (b: LabTournamentBot) => getBotFormatRating(b, board);

  /** Botene som kan spille brettet, sterkest først (umålte nederst). Barnebottene er ikke med her. */
  const eligible = useMemo(
    () =>
      labBots
        .filter((b) => isMonradEligible(b, board))
        .sort((a, b) => {
          const ra = getBotFormatRating(a, board);
          const rb = getBotFormatRating(b, board);
          if (ra === null || rb === null) {
            if (ra === rb) return b.generationIndex - a.generationIndex;
            return ra === null ? 1 : -1;
          }
          return rb - ra || b.generationIndex - a.generationIndex;
        }),
    [labBots, board]
  );
  const kidIds = kidBots.map((b) => b.id);
  /** Barnebotter brukeren har tatt bort (alle er med som standard). Minst én må være med: de er ankeret på 100. */
  const activeKidIds = kidIds.filter((id) => !excludedKids.has(id));

  const categoryCounts: Record<Category, number> = { '5M': 0, '5MV2': 0, '6M': 0, '6MV2': 0, '8M': 0, '8MV2': 0, T2: 0 };
  for (const b of eligible) for (const c of categoryOf(b)) categoryCounts[c]++;

  /** Eligible etter kategori (ingen valgt = alle). */
  const inCategory = eligible.filter(
    (b) => categories.length === 0 || categoryOf(b).some((c) => categories.includes(c))
  );

  const filterNorm = filterText.trim().toLowerCase();
  const visible = inCategory.filter((b) => {
    if (!filterNorm) return true;
    return (
      displayBotName(b.name).toLowerCase().includes(filterNorm) ||
      displayBotTag(b.mTag).toLowerCase().includes(filterNorm)
    );
  });

  const eligibleIdSet = new Set(eligible.map((b) => b.id));
  const participantCount = Math.max(MIN_BOTS, Math.trunc(Number(countText)) || MIN_BOTS);
  /** Jevnt fordelt fra svakest til sterkest. */
  const evenSpread = (): string[] => {
    const pool = [...inCategory].reverse();
    const len = pool.length;
    const k = Math.min(participantCount, len);
    const ids: string[] = [];
    for (let i = 0; i < k; i++) {
      const j = k === 1 ? 0 : Math.round((i * (len - 1)) / (k - 1));
      ids.push(pool[j].id);
    }
    return ids;
  };
  /** Valgte lab-botter etter utvalgsmåte, antall og kategori. */
  const chosenLab: string[] =
    mode === 'top'
      ? inCategory.slice(0, participantCount).map((b) => b.id)
      : mode === 'even'
        ? evenSpread()
        : mode === 'all'
          ? inCategory.map((b) => b.id)
          : (selectedByBoard[board] ?? []).filter((id) => eligibleIdSet.has(id));
  const selectedIds: string[] = setupLocked && status.config ? status.config.botIds : [...chosenLab, ...activeKidIds];
  const selectedSet = new Set(selectedIds);

  const toggleKid = (id: string, checked: boolean) =>
    setExcludedKids((prev) => {
      const next = new Set(prev);
      if (checked) next.delete(id);
      else if (activeKidIds.length > 1) next.add(id);
      return next;
    });
  const setManual = (ids: string[]) => {
    setSelectedByBoard((s) => ({ ...s, [board]: ids }));
    setMode('manual');
  };
  const toggleBot = (id: string, checked: boolean) =>
    setManual(checked ? [...chosenLab.filter((x) => x !== id), id] : chosenLab.filter((x) => x !== id));
  const toggleCategory = (c: Category) =>
    setCategories((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));

  // Start, pause, fortsett, stopp, ny turnering
  const handleStart = async () => {
    setActionError(null);
    setRatingNote(null);
    try {
      const rounds = parseIntText(roundsText, 'Antall runder', 1);
      const total = parseIntText(seriesText, 'Antall turneringer', 1);
      await runner.start({
        botIds: selectedIds,
        rounds,
        board,
        seed: MONRAD_DEFAULT_SEED,
        series: { total },
      });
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

  const shownRounds = status.config && setupLocked ? String(status.config.rounds) : roundsText;
  const shownSeries = setupLocked && status.seriesTotal > 0 ? String(status.seriesTotal) : seriesText;
  const labBotById = new Map<string, MonradBotInput>([...labBots, ...kidBots].map((b) => [b.id, b]));
  const shownBotList: MonradBotInput[] = setupLocked
    ? selectedIds.map((id) => labBotById.get(id)).filter((b): b is MonradBotInput => !!b)
    : [...visible, ...kidBots];

  // Rundeoversikt
  const roundCount = state ? state.rounds.length : 0;
  const shownRoundNo = viewRound ?? roundCount;
  const shownRound = state && shownRoundNo >= 1 ? state.rounds[shownRoundNo - 1] : undefined;
  const nameOf = (id: string) => labels[id]?.name ?? id;
  const seedOf = (id: string) => (state ? state.seedIndex[id] + 1 : 0);

  const gamesProgress = status.gamesTotal > 0 ? Math.min(100, (status.gamesDone / status.gamesTotal) * 100) : 0;
  const boardLabel = BOARDS.find((b) => b.id === board)!.label;
  const modeCls = (active: boolean) =>
    `${btnBase} ${
      active
        ? 'bg-emerald-400 text-slate-950 border-emerald-300'
        : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
    }`;
  const chipCls = (active: boolean) =>
    `px-2.5 py-1 rounded-lg text-xs font-semibold font-mono tabular-nums cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
      active ? 'bg-emerald-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
    }`;

  return (
    <div className="bg-slate-900/90 border border-amber-400/35 rounded-2xl p-4 sm:p-5 flex flex-col gap-5">
      {/* a) Overskrift og brett */}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold text-white">Monrad-turnering (sveitsisk) · {boardLabel}</h2>
        <MonradInfo />
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 ml-2">
          {BOARDS.map((b) => (
            <button
              key={b.id}
              type="button"
              aria-pressed={board === b.id}
              onClick={() => {
                setBoard(b.id);
                setViewRound(null);
                setActionError(null);
              }}
              className={chipCls(board === b.id)}
            >
              {b.label}
            </button>
          ))}
        </div>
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
          <div className="flex flex-col gap-1 text-[11px] text-slate-400">
            Turneringer på rad
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                step={1}
                value={shownSeries}
                disabled={setupLocked}
                onChange={(e) => setSeriesText(e.target.value)}
                className={`w-20 ${inputClass}`}
              />
              {[1, 3, 5, 10].map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={setupLocked}
                  onClick={() => setSeriesText(String(q))}
                  className={chipCls(shownSeries === String(q))}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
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
                disabled={!loaded || selectedIds.length < MIN_BOTS}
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
        {ratingNote && (
          <div className="rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {ratingNote}
          </div>
        )}
        {kidIds.length === 0 && !setupLocked && (
          <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Ingen barnebotter finnes. Uten dem er det ikke noe anker, og ingen rating skrives til botene.
          </div>
        )}

        {/* Utvalg av botter: 1 antall, 2 kategori, 3 utvalg */}
        <div className="flex flex-col gap-2 border border-slate-800 rounded-xl p-3">
          {!setupLocked && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-white mr-1">1. Antall</span>
                <input
                  type="number"
                  min={MIN_BOTS}
                  value={countText}
                  onChange={(e) => setCountText(e.target.value)}
                  aria-label="Antall deltakere"
                  className={`w-16 ${inputClass}`}
                />
                {[16, 8].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setCountText(String(q))}
                    className={chipCls(participantCount === q)}
                  >
                    {q}
                  </button>
                ))}
                <span className="text-[11px] text-slate-500 ml-1">+ barnebotter ({activeKidIds.length} av {kidIds.length} er med, minst én). Kryss av nedenfor.</span>
              </div>
              <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 self-start">
                <span className="text-[11px] text-slate-400 px-1.5">2. Kategori:</span>
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={categories.includes(c)}
                    disabled={categoryCounts[c] === 0 && !categories.includes(c)}
                    title={categoryCounts[c] === 0 ? `ingen ${c}-botter spiller ${boardLabel}` : undefined}
                    onClick={() => toggleCategory(c)}
                    className={chipCls(categories.includes(c))}
                  >
                    {c === 'T2' ? 'Test 2' : c} ({categoryCounts[c]})
                  </button>
                ))}
                {categories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCategories([])}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer text-sky-300 hover:text-sky-200"
                  >
                    Vis alle
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-white mr-1">3. Utvalg</span>
                <button type="button" onClick={() => setMode('top')} disabled={inCategory.length === 0} className={modeCls(mode === 'top')}>
                  Topp N
                </button>
                <button type="button" onClick={() => setMode('even')} disabled={inCategory.length === 0} className={modeCls(mode === 'even')}>
                  Jevnt utvalg
                </button>
                <button type="button" onClick={() => setMode('all')} disabled={inCategory.length === 0} className={modeCls(mode === 'all')}>
                  Alle
                </button>
                <button
                  type="button"
                  onClick={() => setManual([])}
                  disabled={chosenLab.length === 0}
                  className={btnSecondary}
                >
                  Fjern alle
                </button>
                <input
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Søk etter bot"
                  className={`w-40 ml-2 ${inputClass}`}
                />
              </div>
            </>
          )}
          <div className="text-xs text-slate-300">
            <span className="font-bold text-white">{selectedIds.length}</span> botter er med
            {!setupLocked && (
              <span className="text-slate-500">
                {' '}
                ({chosenLab.length} valgt av {eligible.length} som kan spille {boardLabel} + {activeKidIds.length}{' '}
                av {kidIds.length} barnebotter). Du kan krysse av en og en, også barnebottene (minst én må være med).
              </span>
            )}
          </div>
          {eligible.length === 0 && !setupLocked ? (
            <div className="text-xs text-slate-500">Ingen botter kan spille {boardLabel} (D0).</div>
          ) : (
            <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pr-1">
              {shownBotList.map((b) => {
                const isKid = b.isUserBot === true;
                const checked = selectedSet.has(b.id);
                const rating = isKid ? AVA_BOT_RATING : ratingOfBot(b);
                return (
                  <label
                    key={b.id}
                    className={`flex items-center gap-2 text-xs ${
                      setupLocked || (isKid && checked && activeKidIds.length <= 1) ? 'text-slate-300' : 'text-slate-200 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={setupLocked || (isKid && checked && activeKidIds.length <= 1)}
                      onChange={(e) => (isKid ? toggleKid(b.id, e.target.checked) : toggleBot(b.id, e.target.checked))}
                      className="accent-amber-400"
                    />
                    <span className="truncate">{isKid ? `★ ${displayBotName(b.name)}` : displayBotName(b.name)}</span>
                    <span className="text-slate-500 shrink-0">
                      {isKid ? 'barnebot' : displayBotTag(b.mTag)} · {rating === null ? 'ikke målt' : rating}
                    </span>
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
                ? `${status.seriesTotal > 1 ? `Turnering ${status.seriesIndex} av ${status.seriesTotal} · ` : ''}Runde ${status.currentRound} av ${status.roundsTotal}`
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
