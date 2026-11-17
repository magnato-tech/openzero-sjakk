import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Square, RotateCcw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { LabTournamentBot } from '../neuralLab/labTournamentBots';
import {
  getRatingRunner,
  type BotRow,
  type PublishPreview,
  type RunnerConfig,
  type RunnerStatus,
} from '../neuralLab/ratingRunner';
import { displayBotName } from '../neuralLab/botDisplayName';
import { computeCategoryTrends, type TrendComment } from '../neuralLab/ratingTrend';
import type { ConvergenceReport } from '../neuralLab/ratingEngine';
import type { CycleProgress } from '../neuralLab/ratingRunner';
import {
  SELECTION_MODES,
  SELECTION_MODE_LABELS,
  type SelectionMode,
} from '../neuralLab/ratingSelection';

/** Løpet kjøres alltid på 8×8 i denne fanen. */
const BOARD = '8x8' as const;
/** Hurtigvalg for antall botter per kategori. «Alle» settes separat. */
const QUICK_LIMITS = [6, 8, 12, 16, 24];

type RunMode = 'continuous' | 'cycles' | 'until';
type SortKey = 'name' | 'category' | 'generation' | 'rating' | 'playedTotal';
type SortDir = 'asc' | 'desc';
type StatusLabel = 'Anker' | 'Målt' | 'Anslått' | 'Utenfor utvalget' | 'Venter';
type CategoryFilter = 'alle' | 'anker' | '5M-D0' | '5M-D1' | '6M' | '6M-D1' | '8M' | '8M-D1';

const CATEGORY_FILTERS: { id: CategoryFilter; label: string }[] = [
  { id: 'alle', label: 'Alle' },
  { id: '5M-D0', label: '5M-D0' },
  { id: '5M-D1', label: '5M-D1' },
  { id: '6M', label: '6M' },
  { id: '6M-D1', label: '6M-D1' },
  { id: '8M', label: '8M' },
  { id: '8M-D1', label: '8M-D1' },
  { id: 'anker', label: 'Anker' },
];

/** Kategoriene som bare finnes når D1-botter er med i løpet. */
const D1_CATEGORIES: CategoryFilter[] = ['5M-D1', '6M-D1', '8M-D1'];

export interface RatingRunPanelProps {
  labBots: LabTournamentBot[];
  userBots: { id: string; name: string }[];
  onUpdateLabBots?: (bots: LabTournamentBot[]) => void;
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

/** Neste forekomst av klokkeslettet HH:MM etter nå (i morgen hvis klokkeslettet er passert). */
function nextOccurrenceMs(hhmm: string, now: number): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  const d = new Date(now);
  d.setHours(hours, minutes, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

function phaseLabel(status: RunnerStatus): string {
  if (status.running && status.paused) return 'Pause';
  switch (status.phase) {
    case 'planning':
      return 'Planlegger';
    case 'playing':
      return 'Spiller';
    case 'saving':
      return 'Lagrer';
    case 'error':
      return 'Feil';
    default:
      return 'Klar';
  }
}

/** Stigning i Elo per generasjon, med fortegn og heltall. «–» når den ikke kan regnes ut. */
function formatSlope(slope: number | null): string {
  if (slope === null || !Number.isFinite(slope)) return '–';
  const r = Math.round(slope);
  if (r === 0) return '0 Elo';
  return `${r > 0 ? '+' : '–'}${Math.abs(r)} Elo`;
}

const TREND_PILL: Record<TrendComment, string> = {
  jevn: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300',
  'flater ut': 'border-yellow-400/40 bg-yellow-400/10 text-yellow-200',
  faller: 'border-red-500/40 bg-red-500/10 text-red-300',
  'for få målte': 'border-slate-600 bg-slate-800 text-slate-400',
};

function TrendPill({ comment }: { comment: TrendComment }) {
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded-full border whitespace-nowrap ${TREND_PILL[comment]}`}>
      {comment}
    </span>
  );
}

function statusOf(row: BotRow): StatusLabel {
  if (row.isAnchor) return 'Anker';
  if (row.outsideSample) return 'Utenfor utvalget';
  if (row.measured) return 'Målt';
  if (row.estimated) return 'Anslått';
  return 'Venter';
}

/** Tekst i tallfeltet til tall (null = alle). Ugyldig verdi gir feil. */
function parseLimitText(text: string, category: string): number | null {
  const t = text.trim();
  if (t === '' || t.toLowerCase() === 'alle') return null;
  const n = Number(t.replace(',', '.'));
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`${category}: antall botter må være et heltall på minst 1 (tomt eller «Alle» = alle)`);
  }
  return n;
}

function sortValue(row: BotRow, key: SortKey): string | number | null {
  switch (key) {
    case 'name':
      return displayBotName(row.name);
    case 'category':
      return row.category;
    case 'generation':
      return row.generation;
    case 'rating':
      return row.rating;
    case 'playedTotal':
      return row.playedTotal;
  }
}

// ---------------------------------------------------------------------------
// (i)-forklaring
// ---------------------------------------------------------------------------

/**
 * Liten rund (i)-knapp. Klikk åpner et infokort rett under, som lukkes med ny klikk eller «Lukk».
 * Knappen og kortet er søsken, så i en flex-wrap-rad legger kortet seg på egen linje.
 */
export const RatingRunInfo: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Hva er karusell-turnering?"
        aria-label="Hva er karusell-turnering?"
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
            <h3 className="text-sm font-bold text-white">Karusell-turnering (ratingløp)</h3>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="shrink-0 px-2.5 py-1 rounded-md border border-slate-600 text-slate-300 hover:text-white hover:border-slate-500 text-[11px]"
            >
              Lukk
            </button>
          </div>
          <p>
            <span className="font-bold text-white">Hva er det?</span> En karusell som går rundt og rundt i en fast
            sirkel, i timevis om du vil, og som måler ekte rating for alle botter på 8×8. Én syklus er ekstern runde
            til brohodene er klare, pluss interne runder til alle valgte botter har spilt.
          </p>
          <div className="space-y-1.5">
            <div className="font-bold text-white">Slik virker sirkelen:</div>
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>
                Barnebottene står fast på rating 100 og er utgangspunktet. Alle andre botter starter helt uten rating.
              </li>
              <li>
                Ekstern runde: 8 botter spiller alle mot alle (hvit og svart). Det er 2 barnebotter, én representant
                fra hver kategori (5M-D0, 6M og 8M, og 5M-D1, 6M-D1 og 8M-D1 hvis D1 er med), og de siste plassene går til de største
                kategoriene. Slik knyttes alle kategoriene til barnebottene. Runden gjentas med de samme
                representantene til hver kategori har minst ett brohode med usikkerhet ±50 eller bedre, så blir
                resultatet godt nok til å brukes som fast punkt. Først da starter interne runder.
              </li>
              <li>
                Interne runder: Representantene fra den eksterne runden blir faste punkter (brohoder). I hver intern
                runde spiller 2 brohoder mot 6 andre botter fra samme kategori. Brohodenes rating endres ikke her, så de
                andre botene kalibreres etter dem.
              </li>
              <li>
                Når alle botter i utvalget har spilt en intern runde, er syklusen ferdig. Neste syklus starter med ekstern
                runde igjen, med nye representanter, og slik videre. Etter hvert blir alle botter målt.
              </li>
            </ol>
          </div>
          <p>
            D1-botter (dypere søk) er tregere og tas bare med hvis du huker av for det. Kategoriene er da 5M-D0, 5M-D1,
            6M, 6M-D1, 8M og 8M-D1. 6M- og 8M-D1 spilles på 8×8.
          </p>
          <div className="space-y-1.5">
            <div className="font-bold text-white">Hvordan ratingen regnes ut:</div>
            <p>
              Av alle partiene samtidig (ikke parti for parti), med en usikkerhet (±). En bot er «målt» når den har
              minst 20 partier og usikkerhet på ±40 eller bedre. Botter med få partier får et anslag fra kategoriens
              kurve (merket ≈).
            </p>
          </div>
          <p>
            <span className="font-bold text-white">Utvalg per kategori:</span> Du velger hvor mange botter per kategori
            som er med i sirkelen, og hvordan de plukkes: jevnt over generasjon (eldste og nyeste er alltid med), de
            nyeste, eller tilfeldig. Brohoder og botter som allerede har partier beholdes. Utvalget endres ikke av seg
            selv: nye botter tas ikke inn, og slettede erstattes. Botter utenfor utvalget trekkes ikke, men får en
            anslått rating (≈) fra kategoriens kurve. Mindre utvalg gir kortere sykluser.
          </p>
          <p>
            <span className="font-bold text-white">Kjøring:</span> Kontinuerlig til du stopper, et antall sykluser,
            eller til et klokkeslett. Du kan pause og fortsette, og løpet kan tas opp igjen fra loggen.
          </p>
          <p>
            <span className="font-bold text-white">Publisering:</span> Ingenting lagres på botene før du trykker
            «Publiser målte ratinger». Da får målte botter sin nye 8×8-rating, og de andre settes til «ikke målt». 5×5
            og 6×6 røres ikke.
          </p>
        </div>
      )}
    </>
  );
};

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export const RatingRunPanel: React.FC<RatingRunPanelProps> = ({ labBots, userBots, onUpdateLabBots }) => {
  const runner = getRatingRunner(BOARD);

  // Holder siste props, slik at botprovideren alltid gir siste verdier
  const latestRef = useRef({ labBots, userBots, onUpdateLabBots });
  latestRef.current = { labBots, userBots, onUpdateLabBots };

  const [, setTick] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Kontroller
  const [runMode, setRunMode] = useState<RunMode>('continuous');
  const [cyclesText, setCyclesText] = useState('1');
  const [untilText, setUntilText] = useState('07:00');
  const [restText, setRestText] = useState('0');
  // Av som standard. Settes fra lagret valg når løpet er lastet.
  const [includeD1, setIncludeD1] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // Utvalg per kategori: tekst i tallfeltene (tom = alle) og utvalgsmetode
  const [limitTexts, setLimitTexts] = useState<Record<string, string>>({});
  const [selMode, setSelMode] = useState<SelectionMode>('jevnt');

  // Publisering
  const [publishMsg, setPublishMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Tabell
  const [sortKey, setSortKey] = useState<SortKey>('rating');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [catFilter, setCatFilter] = useState<CategoryFilter>('alle');
  const [onlyMeasured, setOnlyMeasured] = useState(false);

  useEffect(() => {
    runner.setBotProvider(() => ({
      labBots: latestRef.current.labBots,
      userBots: latestRef.current.userBots,
    }));
    runner.onPublished = (bots) => latestRef.current.onUpdateLabBots?.(bots);
    const unsubscribe = runner.subscribe(() => setTick((t) => t + 1));
    let alive = true;
    runner
      .load()
      .then(() => {
        if (alive) {
          setIncludeD1(runner.getStatus().includeD1);
          const cfg = runner.getSelectionConfig();
          setLimitTexts(Object.fromEntries(Object.entries(cfg.perCategory).map(([c, n]) => [c, String(n)])));
          setSelMode(cfg.mode);
          setLoaded(true);
        }
      })
      .catch((err: unknown) => {
        if (alive) setLoadError(errMsg(err));
      });
    // Løpet stoppes IKKE ved avmontering. Bare abonnementet avsluttes.
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [runner]);

  const status = runner.getStatus();
  const rows = runner.getRows();
  const convergence: ConvergenceReport | null = runner.getConvergence();
  const anchor = useMemo(() => runner.anchorCheck(), [runner, status.gamesTotal]);
  const rowById = useMemo(() => new Map(rows.map((r) => [r.botId, r])), [rows]);
  const trends = useMemo(() => computeCategoryTrends(rows), [rows]);

  const busy = status.running;
  const canStart = loaded && !busy;
  const logEmpty = status.gamesTotal === 0;

  // Utvalg per kategori: låst mens løpet kjører, aktivt når stoppet eller pauset
  const selectionLocked = !loaded || (status.running && !status.paused);
  const selectionInfo = runner.getSelectionInfo();
  const cycle = runner.getCycleEstimate();
  const cycleMinutes = cycle.minutes < 1 ? 'under 1' : String(Math.round(cycle.minutes));

  /** Grensene som tallfeltene viser, til tall (kun kategorier med tekst). */
  const limitsFrom = (texts: Record<string, string>): Record<string, number | null> =>
    Object.fromEntries(Object.entries(texts).map(([cat, t]) => [cat, parseLimitText(t, cat)]));

  /** Bruker endring av utvalget med en gang (stoppet eller pauset). */
  const commitSelection = (texts: Record<string, string>, mode: SelectionMode, d1: boolean) => {
    setActionError(null);
    let limits: Record<string, number | null>;
    try {
      limits = limitsFrom(texts);
    } catch (err) {
      setActionError(errMsg(err));
      return;
    }
    runner.setSelectionConfig(limits, mode, d1).catch((err: unknown) => setActionError(errMsg(err)));
  };

  const handleQuickLimit = (n: number | null) => {
    const next = Object.fromEntries(selectionInfo.map((i) => [i.category, n === null ? '' : String(n)]));
    setLimitTexts(next);
    commitSelection(next, selMode, includeD1);
  };

  const handleLimitBlur = () => commitSelection(limitTexts, selMode, includeD1);

  const handleModeChange = (mode: SelectionMode) => {
    setSelMode(mode);
    commitSelection(limitTexts, mode, includeD1);
  };

  const handleRefreshSelection = () => {
    setActionError(null);
    runner.refreshSelection().catch((err: unknown) => setActionError(errMsg(err)));
  };

  const handleIncludeD1 = (checked: boolean) => {
    setIncludeD1(checked);
    if (!busy) commitSelection(limitTexts, selMode, checked);
  };

  // Start, pause, stopp
  const handleStart = () => {
    setActionError(null);
    try {
      const restMs = Math.round(Math.max(0, Number(restText.replace(',', '.')) || 0) * 1000);
      const perCategory = limitsFrom(limitTexts);
      let config: RunnerConfig;
      if (runMode === 'cycles') {
        const n = Number(cyclesText);
        if (!Number.isInteger(n) || n < 1) throw new Error('Antall sykluser må være et heltall på minst 1');
        config = { board: BOARD, mode: 'cycles', cycles: n, restMs, includeD1, perCategory, selectionMode: selMode };
      } else if (runMode === 'until') {
        const untilMs = nextOccurrenceMs(untilText, Date.now());
        if (untilMs === null) throw new Error('Klokkeslettet må være på formen HH:MM');
        config = { board: BOARD, mode: 'until', untilMs, restMs, includeD1, perCategory, selectionMode: selMode };
      } else {
        config = { board: BOARD, mode: 'continuous', restMs, includeD1, perCategory, selectionMode: selMode };
      }
      runner.start(config);
    } catch (err) {
      setActionError(errMsg(err));
    }
  };

  const handlePauseResume = () => {
    setActionError(null);
    if (status.paused) runner.resume();
    else runner.pause();
  };

  const handleStop = () => {
    setActionError(null);
    runner.stop();
  };

  const handleReset = () => {
    setActionError(null);
    const ok = window.confirm(
      'Nullstille ratingløpet? Hele partiloggen for 8×8 slettes, og løpet starter fra null. Botlisten og ratingene som allerede er publisert, røres ikke.'
    );
    if (!ok) return;
    runner.resetRun().catch((err: unknown) => setActionError(errMsg(err)));
  };

  const handlePublish = async () => {
    setPublishMsg(null);
    const preview: PublishPreview = runner.getPublishPreview();
    const d1Note =
      preview.d1Excluded > 0 ? ` (herav ${preview.d1Excluded} D1-botter som ikke er med i løpet)` : '';
    const ok = window.confirm(
      `${preview.willRate} botter får ny 8×8-rating. ${preview.willClear} botter settes til «ikke målt» på 8×8${d1Note}. ` +
        'Dette bytter ut alle eksisterende 8×8-ratinger. 5×5 og 6×6 røres ikke. Barnebottene forblir på 100.'
    );
    if (!ok) return;
    setPublishing(true);
    try {
      const res = await runner.publish();
      setPublishMsg({ kind: 'ok', text: `Publisert: ${res.rated} rated, ${res.cleared} satt til ikke målt` });
    } catch (err) {
      setPublishMsg({ kind: 'error', text: errMsg(err) });
    } finally {
      setPublishing(false);
    }
  };

  // D1-filtrene finnes bare når D1 er med. Uten D1 faller de tilbake til «Alle».
  const categoryFilters = CATEGORY_FILTERS.filter((f) => includeD1 || !D1_CATEGORIES.includes(f.id));
  const activeCat: CategoryFilter = !includeD1 && D1_CATEGORIES.includes(catFilter) ? 'alle' : catFilter;

  // Tabell: filtrer og sorter
  const shownRows = useMemo(() => {
    const byCat = rows.filter((r) => {
      if (activeCat === 'alle') return true;
      if (activeCat === 'anker') return r.isAnchor;
      return r.category === activeCat;
    });
    const filtered = onlyMeasured ? byCat.filter((r) => (r.measured || r.isAnchor) && !r.outsideSample) : byCat;
    return [...filtered].sort((a, b) => {
      const va = sortValue(a, sortKey);
      const vb = sortValue(b, sortKey);
      // Ukjente verdier (null) havner alltid nederst, uansett retning
      if (va === null && vb === null) return a.name.localeCompare(b.name, 'nb');
      if (va === null) return 1;
      if (vb === null) return -1;
      const c =
        typeof va === 'string' && typeof vb === 'string'
          ? va.localeCompare(vb, 'nb')
          : (va as number) - (vb as number);
      return sortDir === 'asc' ? c : -c;
    });
  }, [rows, activeCat, onlyMeasured, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' || key === 'category' ? 'asc' : 'desc');
    }
  };

  const sortMark = (key: SortKey) => (key === sortKey ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  const nonAnchorRows = rows.filter((r) => !r.isAnchor);
  // Utvalget er det som trekkes: botter utenfor utvalget er ikke med i «målte x av y»
  const sampleRows = nonAnchorRows.filter((r) => !r.outsideSample);
  const measuredRows = sampleRows.filter((r) => r.measured);
  const progressPct =
    status.gamesInTournament > 0
      ? Math.min(100, Math.round((status.gameInTournament / status.gamesInTournament) * 100))
      : 0;

  const thClass = 'px-2 py-2 text-left font-semibold text-slate-400 select-none';
  const sortableTh = (key: SortKey, label: string) => (
    <th className={`${thClass} cursor-pointer hover:text-white`} onClick={() => handleSort(key)}>
      {label}
      {sortMark(key)}
    </th>
  );

  return (
    <div className="bg-slate-900/90 border border-amber-400/35 rounded-2xl p-4 sm:p-5 flex flex-col gap-5">
      {/* a) Overskrift */}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold text-white">Karusell-turnering · 8×8</h2>
        <RatingRunInfo />
      </div>

      {loadError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          Kunne ikke lese ratingløpet: {loadError}
        </div>
      )}

      {/* b) Kontroller */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            Kjør
            <select
              value={runMode}
              disabled={busy}
              onChange={(e) => setRunMode(e.target.value as RunMode)}
              className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-white disabled:opacity-50"
            >
              <option value="continuous">Kontinuerlig</option>
              <option value="cycles">Antall sykluser</option>
              <option value="until">Til klokken</option>
            </select>
          </label>
          {runMode === 'cycles' && (
            <label className="flex flex-col gap-1 text-[11px] text-slate-400">
              Sykluser
              <input
                type="number"
                min={1}
                step={1}
                value={cyclesText}
                disabled={busy}
                onChange={(e) => setCyclesText(e.target.value)}
                className="w-24 bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-white disabled:opacity-50"
              />
            </label>
          )}
          {runMode === 'until' && (
            <label className="flex flex-col gap-1 text-[11px] text-slate-400">
              Klokkeslett
              <input
                type="time"
                value={untilText}
                disabled={busy}
                onChange={(e) => setUntilText(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-white disabled:opacity-50"
              />
            </label>
          )}
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            Hviletid mellom rundene (sekunder)
            <input
              type="number"
              min={0}
              step={1}
              value={restText}
              disabled={busy}
              onChange={(e) => setRestText(e.target.value)}
              className="w-40 bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-white disabled:opacity-50"
            />
          </label>
          <label
            className={`flex items-center gap-2 pb-1.5 text-[11px] text-slate-300 ${
              busy ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <input
              type="checkbox"
              checked={includeD1}
              disabled={busy}
              onChange={(e) => handleIncludeD1(e.target.checked)}
              className="accent-amber-400"
            />
            Ta med D1-botter (tregere: 5–8 ganger lengre tid per parti)
          </label>
        </div>

        <p className="text-[11px] text-slate-400">
          Én syklus = ekstern runde til brohodene er klare, så interne runder til alle botter i alle kategorier har spilt.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleStart}
            disabled={!canStart}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300 text-xs font-bold hover:bg-amber-400/25 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Play className="w-3.5 h-3.5" /> Start
          </button>
          <button
            type="button"
            onClick={handlePauseResume}
            disabled={!busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-100 text-xs font-bold hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {status.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {status.paused ? 'Fortsett' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={handleStop}
            disabled={!busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-100 text-xs font-bold hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Square className="w-3.5 h-3.5" /> Stopp
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={busy || !loaded}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-300 text-xs font-bold hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Nytt løp (nullstill logg)
          </button>
        </div>

        {/* Botter per kategori (plan 021) */}
        <div className="flex flex-col gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <span className="text-[11px] font-semibold text-slate-300">Botter per kategori</span>
            {selectionInfo.length === 0 && <span className="text-[11px] text-slate-500">Laster botter …</span>}
            {selectionInfo.map((info) => (
              <label key={info.category} className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span className="text-slate-300">{info.category}</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  placeholder="Alle"
                  aria-label={`Antall botter i ${info.category}`}
                  value={limitTexts[info.category] ?? ''}
                  disabled={selectionLocked}
                  onChange={(e) => setLimitTexts((t) => ({ ...t, [info.category]: e.target.value }))}
                  onBlur={handleLimitBlur}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleLimitBlur();
                  }}
                  className="w-16 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-xs text-white disabled:opacity-50"
                />
                <span className="text-slate-500">av {info.total}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400">Hurtigvalg:</span>
            {QUICK_LIMITS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => handleQuickLimit(n)}
                disabled={selectionLocked || selectionInfo.length === 0}
                className="px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 text-[11px] font-semibold text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleQuickLimit(null)}
              disabled={selectionLocked || selectionInfo.length === 0}
              className="px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 text-[11px] font-semibold text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Alle
            </button>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
              Utvalg:
              <select
                value={selMode}
                disabled={selectionLocked}
                onChange={(e) => handleModeChange(e.target.value as SelectionMode)}
                className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-xs text-white disabled:opacity-50"
              >
                {SELECTION_MODES.map((m) => (
                  <option key={m} value={m}>
                    {SELECTION_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handleRefreshSelection}
              disabled={selectionLocked || selectionInfo.length === 0}
              title="Plukker utvalget på nytt. Botter med partier og brohoder beholdes."
              className="px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 text-[11px] font-semibold text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Oppdater utvalg
            </button>
          </div>

          <p className="text-[11px] text-slate-400">
            Omtrent {cycle.games.toLocaleString('nb-NO')} partier per syklus, cirka {cycleMinutes} minutter per syklus.
            {selectionLocked && loaded && <span className="text-slate-500"> Låst mens løpet kjører. Stopp eller pause for å endre.</span>}
          </p>
        </div>

        {actionError && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {actionError}
          </div>
        )}
      </section>

      {/* c) Advarsel */}
      <div className="flex items-start gap-2.5 rounded-lg border border-yellow-400/40 bg-yellow-400/10 px-3 py-2.5 text-xs text-yellow-200">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          Siden må stå åpen mens løpet pågår. Løpet fortsetter hvis du bytter fane i appen, men stopper hvis du lukker
          eller laster nettleservinduet på nytt (det kan tas opp igjen fra loggen). Barnebottene står fast på 100, alle
          andre botter starter uten rating.
        </p>
      </div>

      {/* d) Statuskort */}
      <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-xs text-slate-400">
            Fase: <span className="font-bold text-white">{phaseLabel(status)}</span>
          </span>
          <span className="text-xs text-slate-400">
            Runde:{' '}
            <span className="font-bold text-white">
              {status.currentKind === 'external'
                ? 'Ekstern runde'
                : status.currentKind === 'internal'
                  ? `Intern runde · ${status.currentCategory ?? ''}`
                  : '–'}
            </span>
          </span>
        </div>

        {status.bridgeheads.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
            <span>
              Brohoder: {status.bridgeheads.filter((c) => c.ready).length} av {status.bridgeheads.length} kategorier er
              klare (±{Math.round(status.bridgeMaxSe)})
            </span>
            {status.bridgeheads.map((c) => (
              <span
                key={c.category}
                title={c.ready ? `${c.category}: har brohode` : `${c.category}: mangler brohode`}
                className={`text-[10px] px-1.5 py-0.5 rounded-full border ${
                  c.ready
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-600 bg-slate-800 text-slate-500'
                }`}
              >
                {c.category}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {status.currentParticipants.length === 0 && <span className="text-[11px] text-slate-500">Ingen deltakere ennå</span>}
          {status.currentParticipants.map((p) => {
            const isAnchorBot = rowById.get(p.id)?.isAnchor === true;
            return (
              <span
                key={p.id}
                className={`text-[11px] px-2 py-0.5 rounded-md border ${
                  isAnchorBot
                    ? 'bg-violet-500/15 border-violet-400/40 text-violet-200'
                    : 'bg-slate-800 border-slate-700 text-slate-200'
                }`}
              >
                {displayBotName(p.name)}
              </span>
            );
          })}
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>
              Partier i runden: {status.gameInTournament} av {status.gamesInTournament}
            </span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-amber-400 transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-xs">
          <Stat
            label="Sykluser ferdig"
            value={String(status.cyclesDone)}
            sub={`ekstern ${status.cycleExternalRounds} runder · intern ${status.cycleInternalTournaments} runder denne syklusen`}
          />
          <Stat label="Partier totalt i loggen" value={status.gamesTotal.toLocaleString('nb-NO')} />
          <Stat label="Partier denne kjøringen" value={status.gamesThisRun.toLocaleString('nb-NO')} />
          <Stat label="Tid brukt" value={formatDuration(status.elapsedMs)} />
        </div>

        <p className="text-xs text-slate-300">{formatCycleProgress(status.cyclesDone, status.cycleProgress)}</p>
        {status.message && <p className="text-xs text-slate-300">{status.message}</p>}
        {status.lastError && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            Siste feil: {status.lastError}
          </div>
        )}
      </section>

      {/* e) Konvergens og ankerkontroll */}
      <section className="flex flex-col gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] text-slate-400">Målte botter</div>
            <div className="text-base font-bold text-white">
              {convergence ? convergence.measuredCount : measuredRows.length} av{' '}
              {convergence ? convergence.totalCount : sampleRows.length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] text-slate-400">Største usikkerhet blant målte</div>
            <div className="text-base font-bold text-white">
              {convergence && convergence.measuredCount > 0 ? `± ${Math.round(convergence.maxSeMeasured)}` : '–'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] text-slate-400">Gjennomsnittlig rangendring</div>
            <div className="text-base font-bold text-white">
              {convergence ? convergence.rankChange.toFixed(1) : '–'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex flex-col justify-center">
            {convergence?.suggestStop ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" /> Stabil nok, du kan stoppe
              </span>
            ) : (
              <span className="text-xs text-slate-500">Ikke stabil ennå</span>
            )}
          </div>
        </div>

        {anchor.ok === false && logEmpty === false && (
          <div className="flex items-start gap-2.5 rounded-lg border border-yellow-400/40 bg-yellow-400/10 px-3 py-2.5 text-xs text-yellow-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p>Barnebotene spiller ikke likt mot hverandre. Ratingen kan bli skjev.</p>
          </div>
        )}
      </section>

      {/* e2) Trend per kategori */}
      {trends.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-slate-300">Trend per kategori</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs">
              <thead className="bg-slate-900 border-b border-slate-800">
                <tr>
                  <th className={thClass}>Kategori</th>
                  <th className={thClass}>Målte botter</th>
                  <th className={thClass}>Snitt per generasjon</th>
                  <th className={thClass}>Siste 5 generasjoner</th>
                  <th className={thClass}>Kommentar</th>
                </tr>
              </thead>
              <tbody>
                {trends.map((t) => (
                  <tr key={t.category} className="border-b border-slate-800/70">
                    <td className="px-2 py-1.5 text-slate-100">{t.category}</td>
                    <td className="px-2 py-1.5 text-slate-300 tabular-nums">
                      {t.measured} av {t.inSample}
                    </td>
                    <td className="px-2 py-1.5 text-slate-300 tabular-nums">{formatSlope(t.slopeAll)}</td>
                    <td className="px-2 py-1.5 text-slate-300 tabular-nums">{formatSlope(t.slopeRecent)}</td>
                    <td className="px-2 py-1.5">
                      <TrendPill comment={t.comment} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            Snitt per generasjon er stigningen i en rett linje gjennom de målte botene i kategorien. Siste 5 bruker de
            fem nyeste målte. Bare informasjon: påvirker ikke ratingene.
          </p>
        </section>
      )}

      {/* f) Live tabell */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {categoryFilters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setCatFilter(f.id)}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
                activeCat === f.id
                  ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyMeasured}
              onChange={(e) => setOnlyMeasured(e.target.checked)}
              className="accent-amber-400"
            />
            Bare målte
          </label>
        </div>

        <div className="max-h-[480px] overflow-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-slate-900 border-b border-slate-800">
              <tr>
                {sortableTh('name', 'Bot')}
                {sortableTh('category', 'Kategori')}
                {sortableTh('generation', 'Gen.')}
                {sortableTh('rating', 'Rating ± usikkerhet')}
                {sortableTh('playedTotal', 'Partier')}
                <th className={thClass}>Status</th>
                <th className={thClass}>Brohode</th>
              </tr>
            </thead>
            <tbody>
              {shownRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-slate-500">
                    {rows.length === 0 ? 'Ingen botter lastet ennå' : 'Ingen botter passer filteret'}
                  </td>
                </tr>
              )}
              {shownRows.map((r) => {
                const st = statusOf(r);
                const estimated = r.estimated;
                return (
                  <tr
                    key={r.botId}
                    className={`border-b border-slate-800/70 hover:bg-slate-800/40 ${r.outsideSample ? 'opacity-60' : ''}`}
                  >
                    <td className="px-2 py-1.5 text-slate-100">{displayBotName(r.name)}</td>
                    <td className="px-2 py-1.5 text-slate-400">{r.category}</td>
                    <td className="px-2 py-1.5 text-slate-400 tabular-nums">{r.generation}</td>
                    <td className={`px-2 py-1.5 tabular-nums ${estimated ? 'text-slate-500' : 'text-white'}`}>
                      {r.rating === null ? (
                        '–'
                      ) : (
                        <>
                          {estimated && '≈ '}
                          {Math.round(r.rating)}
                          {r.se !== null && <span className="text-slate-400"> ± {Math.round(r.se)}</span>}
                        </>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-slate-400 tabular-nums">{r.playedTotal}</td>
                    <td className="px-2 py-1.5">
                      <span
                        className={`text-[11px] font-semibold ${
                          st === 'Målt'
                            ? 'text-emerald-300'
                            : st === 'Anker'
                              ? 'text-violet-300'
                              : st === 'Anslått' || st === 'Utenfor utvalget'
                                ? 'text-slate-500'
                                : 'text-slate-400'
                        }`}
                      >
                        {st}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      {r.bridgehead && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full border border-sky-400/40 bg-sky-400/10 text-sky-300">
                          fast punkt
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* g) Publisering */}
      <section className="flex flex-col gap-2 border-t border-slate-800 pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handlePublish()}
            disabled={busy || logEmpty || publishing || !loaded}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Publiser målte ratinger …
          </button>
          <span className="text-[11px] text-slate-500">
            Ingenting lagres på botene før du publiserer. 5×5 og 6×6 røres ikke.
          </span>
        </div>
        {publishMsg && (
          <div
            className={`rounded-lg px-3 py-2 text-xs border ${
              publishMsg.kind === 'ok'
                ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/40 bg-red-500/10 text-red-300'
            }`}
          >
            {publishMsg.text}
          </div>
        )}
      </section>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div>
    <div className="text-[11px] text-slate-400">{label}</div>
    <div className="font-bold text-white tabular-nums">{value}</div>
    {sub && <div className="text-[10px] text-slate-500 tabular-nums">{sub}</div>}
  </div>
);

/** Syklus-fremdriftslinje, f.eks. «Syklus 1 · ekstern fase 3 av maks 8». */
function formatCycleProgress(cyclesDone: number, cp: CycleProgress): string {
  const n = cyclesDone + 1;
  if (cp.phase === 'ekstern') return `Syklus ${n} · ekstern fase ${cp.externalRound} av maks ${cp.externalMax}`;
  const parts = cp.categories.map((c) => `${c.category} ${c.done} av ${c.total}`);
  return `Syklus ${n} · intern: ${parts.join(' · ')}`;
}
