import React, { useEffect, useMemo, useState } from 'react';
import type { ExtendedTournamentParticipant } from './TournamentView';
import {
  BrainTag,
  DepthTag,
  MAX_TOURNAMENT_BOTS,
  RatingBoardFormat,
  formatBotDisplayTag,
  getBotBrainFormat,
  getBotFormatGames,
  getBotFormatRating,
  getBotSearchDepth,
  getBotTags,
  isSixBySixBrainBot,
} from '../neuralLab/labTournamentBots';
import type { TournamentBoardFormat } from '../neuralLab/multiBoardTransferEngine';
import { AVA_BOT_RATING } from '../services/avaBots';
import { displayBotName } from '../neuralLab/botDisplayName';

const MIN_TOURNAMENT_BOTS = 2;
const FILTER_STORAGE_KEY = 'openzero_tournament_botfilter_v1';

/** Hjernetagger i tabellen. Mine = barnebotter (ingen hjerne, alltid D0). */
type TableBrainTag = BrainTag | 'Mine';
type StatusFilter = 'selected' | 'unselected';
type SortKey = 'selected' | 'bot' | 'rating' | 'games' | 'steps';
type SortDir = 'asc' | 'desc';

const TABLE_BRAIN_TAGS: TableBrainTag[] = ['5M', '5MV2', '6M', '6MV2', '8M', '8MV2', 'Mine'];
const DEPTH_TAGS: DepthTag[] = ['D0', 'D1'];
const STATUS_FILTERS: StatusFilter[] = ['selected', 'unselected'];

/** Standardretning når en kolonne klikkes først. */
const DEFAULT_SORT_DIR: Record<SortKey, SortDir> = {
  rating: 'desc',
  games: 'desc',
  steps: 'desc',
  bot: 'asc',
  selected: 'desc',
};

interface BotFilter {
  brain: TableBrainTag[];
  depth: DepthTag[];
  status: StatusFilter[];
  showUnplayable: boolean;
  /** Bare Test 2-botter (6M…T2, laget i natt-løpet 19.11.2026). */
  t2: boolean;
}

const FILTER_EMPTY: BotFilter = { brain: [], depth: [], status: [], showUnplayable: false, t2: false };

/** True for Test 2-botter: mTag slutter på T2 (f.eks. 6M696T2). */
function isTest2Bot(bot: { mTag: string }): boolean {
  return /^6M\d+T2$/.test(bot.mTag);
}

/** Leser lagret filtervalg. Tåler manglende localStorage og ugyldig innhold. Søketekst lagres ikke. */
function readFilter(): BotFilter {
  try {
    const raw = window.localStorage.getItem(FILTER_STORAGE_KEY);
    if (!raw) return FILTER_EMPTY;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const pick = <T extends string>(value: unknown, allowed: readonly T[]): T[] =>
      Array.isArray(value)
        ? value.filter((t): t is T => typeof t === 'string' && (allowed as readonly string[]).includes(t))
        : [];
    return {
      brain: pick(parsed.brain, TABLE_BRAIN_TAGS),
      depth: pick(parsed.depth, DEPTH_TAGS),
      status: pick(parsed.status, STATUS_FILTERS),
      showUnplayable: parsed.showUnplayable === true,
      t2: parsed.t2 === true,
    };
  } catch {
    return FILTER_EMPTY;
  }
}

function toggleIn<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Hjernetagg i tabellen: barnebotter får Mine i stedet for 5M. */
function brainTagOf(bot: ExtendedTournamentParticipant): TableBrainTag {
  return bot.isUserBot ? 'Mine' : getBotTags(bot).brain;
}

function depthTagOf(bot: ExtendedTournamentParticipant): DepthTag {
  return getBotTags(bot).depth;
}

/** Rating på valgt brett. null = ikke målt. Barnebotter har fast referanse. */
function ratingOf(bot: ExtendedTournamentParticipant, fmt: RatingBoardFormat): number | null {
  if (bot.isUserBot) return AVA_BOT_RATING;
  return getBotFormatRating(bot, fmt);
}

/** Antall partier på valgt brett. Barnebotter har ingen partier i turneringsratingen. */
function gamesOf(bot: ExtendedTournamentParticipant, fmt: RatingBoardFormat): number | null {
  if (bot.isUserBot) return null;
  return getBotFormatGames(bot, fmt);
}

/** Hvorfor en bot ikke kan spille valgt brett. Brukes i Merknad-kolonnen. */
function ikkeSpillerGrunn(bot: ExtendedTournamentParticipant, board: TournamentBoardFormat): string {
  const brain = getBotBrainFormat(bot);
  const depth = getBotSearchDepth(bot);
  if (brain === '6x6' && board === '5x5') return '6×6-hjerne: spiller bare 6×6 og 8×8';
  if (brain === '8x8' && board !== '8x8') return '8×8-hjerne: spiller bare 8×8';
  if (depth > 0 && brain !== '5x5') return 'Bare D0 spiller for denne hjernen';
  if (depth > 0 && board === '6x6') return 'D1 spiller foreløpig ikke på 6×6';
  return 'Kan ikke spille dette brettet';
}

function merknadFor(
  bot: ExtendedTournamentParticipant,
  board: TournamentBoardFormat,
  playable: boolean
): string {
  if (bot.isUserBot) return 'Barnebot: fast referanse på 100';
  if (!playable) return ikkeSpillerGrunn(bot, board);
  if (board === '8x8' && isSixBySixBrainBot(bot)) return 'spiller 8×8 utvidet';
  return '';
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return MIN_TOURNAMENT_BOTS;
  return Math.min(MAX_TOURNAMENT_BOTS, Math.max(MIN_TOURNAMENT_BOTS, Math.trunc(value)));
}

interface TournamentBotTableProps {
  /** Alle botter som finnes (GenM-botter og Mine botter). */
  allAvailableBots: ExtendedTournamentParticipant[];
  /** Botene som faktisk er valgt (samme som i turneringen). */
  participantBots: ExtendedTournamentParticipant[];
  boardFormat: TournamentBoardFormat;
  isPlayableInFormat: (bot: ExtendedTournamentParticipant) => boolean;
  /** Skriver nytt utvalg (samme lagring som før). */
  onChangeSelection: (ids: string[]) => void;
}

export const TournamentBotTable: React.FC<TournamentBotTableProps> = ({
  allAvailableBots,
  participantBots,
  boardFormat,
  isPlayableInFormat,
  onChangeSelection,
}) => {
  const [filter, setFilter] = useState<BotFilter>(readFilter);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'rating', dir: 'desc' });
  // Antall deltakere som Topp N og Jevnt utvalg bruker. Tom tekst mens brukeren skriver.
  const [countText, setCountText] = useState('8');
  const participantCount = Number(countText);
  const [notice, setNotice] = useState<string | null>(null);

  // Lagre filtervalget, slik at det huskes neste gang siden åpnes. Feil ved lagring ignoreres.
  useEffect(() => {
    try {
      window.localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filter));
    } catch {
      // localStorage er ikke tilgjengelig; filteret virker likevel for denne visningen
    }
  }, [filter]);

  const selectedIds = useMemo(() => participantBots.map((b) => b.id), [participantBots]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Botter som kan spille valgt brett. Tallene på filterknappene regnes her.
  const playableBots = useMemo(
    () => allAvailableBots.filter((b) => isPlayableInFormat(b)),
    [allAvailableBots, isPlayableInFormat]
  );

  // Radene i tabellen før filter: spillbare, pluss ev. ikke-spillbare hvis avkrysningen er på.
  const candidateRows = useMemo(
    () =>
      allAvailableBots.filter(
        (b) => filter.showUnplayable || isPlayableInFormat(b) || selectedSet.has(b.id)
      ),
    [allAvailableBots, filter.showUnplayable, isPlayableInFormat, selectedSet]
  );

  const brainCounts = useMemo(() => {
    const counts: Record<TableBrainTag, number> = { '5M': 0, '5MV2': 0, '6M': 0, '6MV2': 0, '8M': 0, '8MV2': 0, Mine: 0 };
    for (const b of playableBots) counts[brainTagOf(b)] += 1;
    return counts;
  }, [playableBots]);

  const depthCounts = useMemo(() => {
    const counts: Record<DepthTag, number> = { D0: 0, D1: 0 };
    for (const b of playableBots) counts[depthTagOf(b)] += 1;
    return counts;
  }, [playableBots]);

  const statusCounts = useMemo(() => {
    let selected = 0;
    for (const b of playableBots) if (selectedSet.has(b.id)) selected += 1;
    return { selected, unselected: playableBots.length - selected };
  }, [playableBots, selectedSet]);

  // Sortering. Umålte rating og ratingen sorteres alltid nederst, uansett retning.
  const sortedRows = useMemo(() => {
    const mul = sort.dir === 'asc' ? 1 : -1;
    const tie = (a: ExtendedTournamentParticipant, b: ExtendedTournamentParticipant) =>
      b.generationIndex - a.generationIndex || a.id.localeCompare(b.id);
    const rows = [...candidateRows];
    rows.sort((a, b) => {
      switch (sort.key) {
        case 'rating': {
          const ra = ratingOf(a, boardFormat);
          const rb = ratingOf(b, boardFormat);
          if (ra === null || rb === null) {
            if (ra === rb) return tie(a, b);
            return ra === null ? 1 : -1;
          }
          return (ra - rb) * mul || tie(a, b);
        }
        case 'games':
          return ((gamesOf(a, boardFormat) ?? 0) - (gamesOf(b, boardFormat) ?? 0)) * mul || tie(a, b);
        case 'steps':
          return (a.optimizerSteps - b.optimizerSteps) * mul || tie(a, b);
        case 'bot':
          return (
            (Number(Boolean(a.isUserBot)) - Number(Boolean(b.isUserBot))) * mul ||
            (a.generationIndex - b.generationIndex) * mul ||
            a.id.localeCompare(b.id) * mul
          );
        case 'selected':
          return (
            (Number(selectedSet.has(a.id)) - Number(selectedSet.has(b.id))) * mul || tie(a, b)
          );
        default:
          return 0;
      }
    });
    return rows;
  }, [candidateRows, sort, boardFormat, selectedSet]);

  const matchesFilter = (bot: ExtendedTournamentParticipant): boolean => {
    // Barnebottene (tilfeldige trekk på alle brett) er alltid med, uansett kategori og dybde
    if (!bot.isUserBot) {
      if (filter.brain.length > 0 && !filter.brain.includes(brainTagOf(bot))) return false;
      if (filter.depth.length > 0 && !filter.depth.includes(depthTagOf(bot))) return false;
      if (filter.t2 && !isTest2Bot(bot)) return false;
    }
    if (filter.status.length > 0) {
      const status: StatusFilter = selectedSet.has(bot.id) ? 'selected' : 'unselected';
      if (!filter.status.includes(status)) return false;
    }
    const q = search.trim().toLowerCase();
    if (q) {
      const haystack = `${formatBotDisplayTag(bot)} ${bot.name}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  };

  const visibleRows = sortedRows.filter((b) => matchesFilter(b));
  const visiblePlayable = visibleRows.filter((b) => isPlayableInFormat(b));
  // Barnebottene legges alltid til utvalget, i tillegg til de N fra kategorien. Totalt høyst MAX_TOURNAMENT_BOTS.
  const kidIds = allAvailableBots.filter((b) => b.isUserBot && isPlayableInFormat(b)).map((b) => b.id);
  const maxOthers = Math.max(MIN_TOURNAMENT_BOTS, MAX_TOURNAMENT_BOTS - kidIds.length);
  const othersVisible = visiblePlayable.filter((b) => !b.isUserBot);

  const filterActive = filter.brain.length > 0 || filter.depth.length > 0 || filter.status.length > 0 || filter.t2 || search.trim() !== '';

  // Oversikt over utvalget (alltid synlig, uavhengig av filter)
  const selectedBrainCounts: Record<TableBrainTag, number> = { '5M': 0, '5MV2': 0, '6M': 0, '6MV2': 0, '8M': 0, '8MV2': 0, Mine: 0 };
  const selectedDepthCounts: Record<DepthTag, number> = { D0: 0, D1: 0 };
  let unmeasuredSelected = 0;
  const selectedRatings: number[] = [];
  for (const b of participantBots) {
    selectedBrainCounts[brainTagOf(b)] += 1;
    selectedDepthCounts[depthTagOf(b)] += 1;
    const r = ratingOf(b, boardFormat);
    if (r === null) unmeasuredSelected += 1;
    else selectedRatings.push(r);
  }
  const n = participantBots.length;
  const overviewParts: string[] = [];
  for (const tag of TABLE_BRAIN_TAGS) {
    if (selectedBrainCounts[tag] > 0) overviewParts.push(`${selectedBrainCounts[tag]} × ${tag}`);
  }
  for (const tag of DEPTH_TAGS) {
    if (selectedDepthCounts[tag] > 0) overviewParts.push(`${selectedDepthCounts[tag]} × ${tag}`);
  }
  if (selectedRatings.length > 0) {
    overviewParts.push(`rating ${Math.min(...selectedRatings)}–${Math.max(...selectedRatings)}`);
  }
  if (unmeasuredSelected > 0) overviewParts.push(`${unmeasuredSelected} ikke målt`);
  const overviewText =
    n === 0
      ? `0 / ${MAX_TOURNAMENT_BOTS} valgt`
      : `${n} / ${MAX_TOURNAMENT_BOTS} valgt: ${overviewParts.join(' · ')}`;

  // Gule advarsler om utvalget
  const warnings: string[] = [];
  if (n < MIN_TOURNAMENT_BOTS) {
    warnings.push(`Færre enn ${MIN_TOURNAMENT_BOTS} botter er valgt. Turneringen kan ikke startes.`);
  }
  if (n >= MIN_TOURNAMENT_BOTS) {
    const fieldBrainTags = new Set(playableBots.map((b) => brainTagOf(b)));
    const selectedBrainTags = new Set(participantBots.map((b) => brainTagOf(b)));
    if (fieldBrainTags.size > 1 && selectedBrainTags.size === 1) {
      warnings.push(
        `Alle valgte botter har samme hjerne (${[...selectedBrainTags][0]}). Velg fra flere typer for et bredere felt.`
      );
    }
    const fieldRatings = playableBots
      .map((b) => ratingOf(b, boardFormat))
      .filter((r): r is number => r !== null)
      .sort((a, b) => a - b);
    if (fieldRatings.length >= 2 && selectedRatings.length === n) {
      const med = median(fieldRatings);
      if (selectedRatings.every((r) => r > med)) {
        warnings.push(
          `Ingen svake botter: alle valgte er over medianen (${Math.round(med)}) for botene som kan spille ${boardFormat}.`
        );
      }
    }
    const single = (n * (n - 1)) / 2;
    const double = n * (n - 1);
    warnings.push(
      `Partier: ${single.toLocaleString('nb-NO')} én gang, ${double.toLocaleString('nb-NO')} med hvit og svart.`
    );
  }

  /**
   * Setter nytt utvalg. Høyst MAX botter og minst MIN. Ved kutt beholdes først de som allerede var valgt
   * (prevIds, i rekkefølge), og en melding sier fra.
   */
  const commitSelection = (next: string[], prevIds: string[]) => {
    let ids = Array.from(new Set(next));
    const msgs: string[] = [];
    if (ids.length > MAX_TOURNAMENT_BOTS) {
      const cut = ids.length - MAX_TOURNAMENT_BOTS;
      ids = ids.slice(0, MAX_TOURNAMENT_BOTS);
      msgs.push(`Høyst ${MAX_TOURNAMENT_BOTS} botter kan velges. ${cut} ble ikke med.`);
    }
    if (ids.length < MIN_TOURNAMENT_BOTS) {
      for (const id of prevIds) {
        if (ids.length >= MIN_TOURNAMENT_BOTS) break;
        if (!ids.includes(id)) ids.push(id);
      }
      msgs.push(`Minst ${MIN_TOURNAMENT_BOTS} botter må være valgt.`);
    }
    setNotice(msgs.length > 0 ? msgs.join(' ') : null);
    if (sameIds(ids, prevIds)) return;
    onChangeSelection(ids);
  };

  const toggleBot = (bot: ExtendedTournamentParticipant) => {
    const isSelected = selectedSet.has(bot.id);
    if (!isSelected && !isPlayableInFormat(bot)) return;
    if (isSelected) {
      // Å klikke på en bot når bare 2 er valgt fjerner den ikke (som før)
      if (selectedIds.length <= MIN_TOURNAMENT_BOTS) return;
      setNotice(null);
      onChangeSelection(selectedIds.filter((id) => id !== bot.id));
      return;
    }
    if (selectedIds.length >= MAX_TOURNAMENT_BOTS) {
      setNotice(`Høyst ${MAX_TOURNAMENT_BOTS} botter kan velges. Fjern en før du velger flere.`);
      return;
    }
    setNotice(null);
    onChangeSelection([...selectedIds, bot.id]);
  };

  const selectAllVisible = () => {
    const add = visiblePlayable.map((b) => b.id).filter((id) => !selectedSet.has(id));
    commitSelection([...selectedIds, ...add], selectedIds);
  };

  const removeAllVisible = () => {
    const visibleIds = new Set(visibleRows.filter((b) => !b.isUserBot).map((b) => b.id));
    commitSelection(
      selectedIds.filter((id) => !visibleIds.has(id)),
      selectedIds
    );
  };

  /** De viste, spillbare botene med høyest rating først. Umålte havner nederst (høyest versjon først). */
  const rankedVisible = () =>
    [...othersVisible].sort((a, b) => {
      const ra = ratingOf(a, boardFormat);
      const rb = ratingOf(b, boardFormat);
      if (ra === null || rb === null) {
        if (ra === rb) return b.generationIndex - a.generationIndex;
        return ra === null ? 1 : -1;
      }
      return rb - ra || b.generationIndex - a.generationIndex;
    });

  const selectTopN = () => {
    const count = Math.min(clampCount(participantCount), maxOthers);
    commitSelection(
      [
        ...rankedVisible()
          .slice(0, count)
          .map((b) => b.id),
        ...kidIds,
      ],
      selectedIds
    );
  };

  /** Alle i kategorien (erstatter valget). Er de flere enn maks, tas de med høyest rating. */
  const selectAllInCategory = () => {
    commitSelection(
      [
        ...rankedVisible()
          .slice(0, maxOthers)
          .map((b) => b.id),
        ...kidIds,
      ],
      selectedIds
    );
  };

  const selectEvenSpread = () => {
    const count = Math.min(clampCount(participantCount), maxOthers);
    // Svakest først: umålte, deretter stigende rating
    const pool = [...othersVisible].sort((a, b) => {
      const ra = ratingOf(a, boardFormat);
      const rb = ratingOf(b, boardFormat);
      if (ra === null || rb === null) {
        if (ra === rb) return a.generationIndex - b.generationIndex;
        return ra === null ? -1 : 1;
      }
      return ra - rb || a.generationIndex - b.generationIndex;
    });
    const len = pool.length;
    const k = Math.min(count, len);
    if (k === 0) {
      setNotice('Ingen viste botter kan velges.');
      return;
    }
    const ids: string[] = [];
    for (let i = 0; i < k; i++) {
      const idx = k === 1 ? 0 : Math.round((i * (len - 1)) / (k - 1));
      ids.push(pool[idx].id);
    }
    commitSelection([...ids, ...kidIds], selectedIds);
  };

  const sortArrow = (key: SortKey) =>
    sort.key === key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : '';

  const clickSort = (key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: DEFAULT_SORT_DIR[key] }
    );
  };

  const resetFilter = () => {
    setFilter(FILTER_EMPTY);
    setSearch('');
  };

  const countCls = (active: boolean) =>
    `px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer font-mono tabular-nums ${
      active ? 'bg-emerald-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
    }`;

  return (
    <div className="flex flex-col gap-3">
      {/* Oversikt over utvalget */}
      <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 font-mono tabular-nums">
        {overviewText}
      </div>
      {warnings.map((w) => (
        <div
          key={w}
          className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          {w}
        </div>
      ))}

      {/* Trinn 1: antall deltakere */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-bold text-white mr-1">1. Antall</span>
        <input
          type="number"
          min={MIN_TOURNAMENT_BOTS}
          max={MAX_TOURNAMENT_BOTS}
          value={countText}
          onChange={(e) => setCountText(e.target.value)}
          aria-label="Antall deltakere"
          className="w-16 px-1.5 py-0.5 rounded-md bg-slate-950 border border-slate-700 text-slate-200 font-mono text-xs"
        />
        {[16, 8].map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => setCountText(String(q))}
            className={countCls(participantCount === q)}
          >
            {q}
          </button>
        ))}
        <span className="text-[11px] text-slate-500 ml-1">
          ({MIN_TOURNAMENT_BOTS}–{MAX_TOURNAMENT_BOTS}). Du kan også klikke på botene i tabellen en og en.
        </span>
      </div>
      {notice && (
        <p className="text-xs text-amber-300">{notice}</p>
      )}

      {/* Filterlinje */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 self-start">
        <span className="text-[11px] text-slate-400 px-1.5">2. Kategori:</span>
        {TABLE_BRAIN_TAGS.map((tag) => {
          const active = filter.brain.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter((f) => ({ ...f, brain: toggleIn(f.brain, tag) }))}
              className={countCls(active)}
            >
              {tag} ({brainCounts[tag]})
            </button>
          );
        })}
        <span className="w-px h-4 bg-slate-700 mx-1" aria-hidden="true" />
        <span className="text-[11px] text-slate-400 px-1.5">Dybde:</span>
        {DEPTH_TAGS.map((tag) => {
          const active = filter.depth.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter((f) => ({ ...f, depth: toggleIn(f.depth, tag) }))}
              className={countCls(active)}
            >
              {tag} ({depthCounts[tag]})
            </button>
          );
        })}
        <span className="w-px h-4 bg-slate-700 mx-1" aria-hidden="true" />
        <button
          type="button"
          aria-pressed={filter.t2}
          title="Bare de 16 botene fra natt-løpet 19.11.2026 (6M…T2)"
          onClick={() => setFilter((f) => ({ ...f, t2: !f.t2 }))}
          className={countCls(filter.t2)}
        >
          Test 2 ({playableBots.filter(isTest2Bot).length})
        </button>
        <span className="w-px h-4 bg-slate-700 mx-1" aria-hidden="true" />
        <span className="text-[11px] text-slate-400 px-1.5">Status:</span>
        {(
          [
            { id: 'selected', label: 'Valgt', count: statusCounts.selected },
            { id: 'unselected', label: 'Ikke valgt', count: statusCounts.unselected },
          ] as { id: StatusFilter; label: string; count: number }[]
        ).map((opt) => {
          const active = filter.status.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter((f) => ({ ...f, status: toggleIn(f.status, opt.id) }))}
              className={countCls(active)}
            >
              {opt.label} ({opt.count})
            </button>
          );
        })}
        {filterActive && (
          <button
            type="button"
            onClick={resetFilter}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer text-sky-300 hover:text-sky-200"
          >
            Vis alle
          </button>
        )}
      </div>
      {/* Trinn 3: utvalg i kategorien */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-bold text-white mr-1">3. Utvalg</span>
        <button
          type="button"
          onClick={selectTopN}
          disabled={othersVisible.length === 0}
          className="px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-200"
        >
          Topp N
        </button>
        <button
          type="button"
          onClick={selectEvenSpread}
          disabled={othersVisible.length === 0}
          className="px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/40 text-sky-200"
        >
          Jevnt utvalg
        </button>
        <button
          type="button"
          onClick={selectAllInCategory}
          disabled={othersVisible.length === 0}
          className="px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
        >
          Alle
        </button>
        <button
          type="button"
          onClick={removeAllVisible}
          disabled={visibleRows.length === 0}
          className="px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 ml-2"
        >
          Fjern alle viste
        </button>
      </div>
      <p className="text-[11px] text-slate-500 -mt-1">
        Topp N, Jevnt utvalg og Alle erstatter valget med botene i kategorien. Barnebottene ({kidIds.length}, tilfeldige
        trekk på alle brett) er alltid med i tillegg, og totalt kan høyst {MAX_TOURNAMENT_BOTS} være med. «Fjern alle viste»
        fjerner ikke barnebottene.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Søk navn, f.eks. 6M2"
          className="w-56 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 text-xs placeholder:text-slate-600"
        />
        <label className="flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={filter.showUnplayable}
            onChange={(e) => setFilter((f) => ({ ...f, showUnplayable: e.target.checked }))}
            className="accent-amber-400"
          />
          Vis også botter som ikke kan spille dette brettet
        </label>
        <p className="text-xs text-slate-400">
          Viser {visibleRows.length} av {candidateRows.length} botter
        </p>
      </div>

      {/* Tabell med fast overskrift og egen rulling */}
      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
            <thead className="sticky top-0 z-10 bg-slate-950 text-slate-400 text-[11px] uppercase border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">
                  <button type="button" onClick={() => clickSort('selected')} className="hover:text-white cursor-pointer">
                    ✓{sortArrow('selected')}
                  </button>
                </th>
                <th className="py-2.5 px-3">
                  <button type="button" onClick={() => clickSort('bot')} className="hover:text-white cursor-pointer">
                    Bot{sortArrow('bot')}
                  </button>
                </th>
                <th className="py-2.5 px-3">
                  <button type="button" onClick={() => clickSort('rating')} className="hover:text-white cursor-pointer">
                    Rating {boardFormat}
                    {sortArrow('rating')}
                  </button>
                </th>
                <th className="py-2.5 px-3">
                  <button type="button" onClick={() => clickSort('games')} className="hover:text-white cursor-pointer">
                    Partier{sortArrow('games')}
                  </button>
                </th>
                <th className="py-2.5 px-3">
                  <button type="button" onClick={() => clickSort('steps')} className="hover:text-white cursor-pointer">
                    Adam-steg{sortArrow('steps')}
                  </button>
                </th>
                <th className="py-2.5 px-3 normal-case">Merknad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 px-3 text-center text-slate-400 font-sans">
                    Ingen botter passer filteret
                  </td>
                </tr>
              )}
              {visibleRows.map((bot) => {
                const playable = isPlayableInFormat(bot);
                const selected = selectedSet.has(bot.id);
                const rating = ratingOf(bot, boardFormat);
                const games = gamesOf(bot, boardFormat);
                const brain = brainTagOf(bot);
                const depth = depthTagOf(bot);
                const merknad = merknadFor(bot, boardFormat, playable);
                const clickable = playable || selected;
                return (
                  <tr
                    key={bot.id}
                    title={displayBotName(bot.name)}
                    onClick={() => {
                      if (clickable) toggleBot(bot);
                    }}
                    aria-disabled={!clickable}
                    className={`transition-colors ${
                      clickable ? 'cursor-pointer hover:bg-slate-800/50' : 'cursor-not-allowed opacity-40'
                    } ${bot.isUserBot ? 'bg-purple-950/30' : ''} ${selected ? 'bg-amber-400/[0.06]' : ''}`}
                  >
                    <td className="py-2 px-3">
                      <input
                        type="checkbox"
                        readOnly
                        checked={selected}
                        disabled={!clickable}
                        tabIndex={-1}
                        className="pointer-events-none accent-amber-400"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: bot.colorHex }}
                        />
                        <span
                          className={`font-bold font-sans ${bot.isUserBot ? 'text-purple-200' : 'text-white'}`}
                        >
                          {bot.isUserBot ? `★ ${displayBotName(bot.name)}` : formatBotDisplayTag(bot)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                            bot.isUserBot
                              ? 'bg-purple-500/20 border-purple-400/40 text-purple-200'
                              : 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                          }`}
                        >
                          {brain}
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-800 text-[10px] font-bold text-slate-300">
                          {depth}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      {rating === null ? (
                        <span className="text-slate-500">Ikke målt</span>
                      ) : (
                        <span className="font-bold text-amber-300">{rating}</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-slate-300">
                      {games === null ? '–' : games.toLocaleString('nb-NO')}
                    </td>
                    <td className="py-2 px-3 font-bold text-white">
                      {bot.optimizerSteps.toLocaleString('nb-NO')}
                    </td>
                    <td
                      className={`py-2 px-3 font-sans ${
                        playable ? 'text-sky-300' : 'text-slate-400'
                      }`}
                    >
                      {merknad}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
