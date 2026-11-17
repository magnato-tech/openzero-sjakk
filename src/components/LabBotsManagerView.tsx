import React, { useEffect, useState } from 'react';
import { Database, ArrowRight, CheckCircle2, Layers, ShieldCheck } from 'lucide-react';
import {
  LabTournamentBot,
  saveTournamentBotsToIDB,
  extractBotsFromLabCheckpoint,
  getBotFormatRating,
  getBotFormatGames,
  formatBotDisplayTag,
  formatBotDepthTag,
  buildDepthVariantBot,
  RATING_BOARD_FORMATS,
  RatingBoardFormat,
  getBotBrainFormat,
  getBotSearchDepth,
} from '../neuralLab/labTournamentBots';
import { loadLatestValidCheckpointFromIDB } from '../neuralLab/checkpointStore';
import { LabBotDetailView } from './LabBotDetailView';
import { getProvisionalStartRating } from '../neuralLab/provisionalRating';
import type { BotProfile } from '../types/bot';
import { AVA_BOT_RATING, AVA_BOT_PLAYSTYLE_LABEL } from '../services/avaBots';
import {
  getRegisteredRating,
  ratingTierForGames,
  RATING_TIER_TEXT_CLASS,
  MIN_RATING_GAMES,
} from '../neuralLab/brainInspection';

interface LabBotsManagerViewProps {
  labBots: LabTournamentBot[];
  /** Barnebottene («Mine botter»): faste referanser på 100, ingen hjerne, D0. */
  userBots?: BotProfile[];
  selectedTournamentBotIds: string[];
  onUpdateLabBots: (nextBots: LabTournamentBot[], nextSelectedIds?: string[]) => void;
  /** Ubrukt på denne siden etter opprydding. Beholdt valgfri slik at App.tsx fortsatt kompilerer. */
  onGoToTournament?: () => void;
  onGoToTrainingLab: () => void;
  /** Ubrukt på denne siden etter opprydding. Beholdt valgfri slik at App.tsx fortsatt kompilerer. */
  onTrainBotInLab?: (candidateBotId: string, frozenOpponentBotId?: string) => void;
}

type SortMode =
  | 'rating_5x5'
  | 'rating_6x6'
  | 'rating_7x7'
  | 'rating_8x8'
  | 'gen_asc'
  | 'gen_desc'
  | 'steps_desc';

const FORMAT_LABEL: Record<RatingBoardFormat, string> = {
  '5x5': '5×5',
  '6x6': '6×6',
  '7x7': '7×7',
  '8x8': '8×8',
};

/** Hjernetagger: 5M = 5×5, 6M = 6×6, 8M = 8×8. */
type BrainTag = '5M' | '6M' | '8M';
/** Dybdetagger: D0 = bare eget trekk, D1 = ett svar fremover. */
type DepthTag = 'D0' | 'D1';

const BRAIN_TAGS: BrainTag[] = ['5M', '6M', '8M'];
const DEPTH_TAGS: DepthTag[] = ['D0', 'D1'];

/** Valgte filtertagger. Samme gruppe = «eller», ulike grupper = «og», tom gruppe = ingen filtrering. */
interface TagFilter {
  brain: BrainTag[];
  depth: DepthTag[];
}

const TAG_FILTER_EMPTY: TagFilter = { brain: [], depth: [] };
const TAG_FILTER_STORAGE_KEY = 'openzero_labbots_tag_filter_v1';

/** Regner ut taggene for en bot fra det den allerede har. Lagres ikke på botene. */
function getBotTags(bot: LabTournamentBot): { brain: BrainTag; depth: DepthTag } {
  const fmt = getBotBrainFormat(bot);
  const brain: BrainTag = fmt === '6x6' ? '6M' : fmt === '8x8' ? '8M' : '5M';
  const depth: DepthTag = getBotSearchDepth(bot) >= 1 ? 'D1' : 'D0';
  return { brain, depth };
}

/** Leser lagret filtervalg. Tåler manglende localStorage og ugyldig innhold. */
function readTagFilter(): TagFilter {
  try {
    const raw = window.localStorage.getItem(TAG_FILTER_STORAGE_KEY);
    if (!raw) return TAG_FILTER_EMPTY;
    const parsed = JSON.parse(raw) as { brain?: unknown; depth?: unknown };
    const brain = Array.isArray(parsed.brain)
      ? parsed.brain.filter((t): t is BrainTag => typeof t === 'string' && (BRAIN_TAGS as string[]).includes(t))
      : [];
    const depth = Array.isArray(parsed.depth)
      ? parsed.depth.filter((t): t is DepthTag => typeof t === 'string' && (DEPTH_TAGS as string[]).includes(t))
      : [];
    return { brain, depth };
  } catch {
    return TAG_FILTER_EMPTY;
  }
}

export const LabBotsManagerView: React.FC<LabBotsManagerViewProps> = ({
  labBots,
  userBots = [],
  selectedTournamentBotIds,
  onUpdateLabBots,
  onGoToTrainingLab,
}) => {
  const [sortMode, setSortMode] = useState<SortMode>('rating_5x5');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [detailBotId, setDetailBotId] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<TagFilter>(readTagFilter);

  // Lagre filtervalget, slik at det huskes neste gang siden åpnes. Feil ved lagring ignoreres.
  useEffect(() => {
    try {
      window.localStorage.setItem(TAG_FILTER_STORAGE_KEY, JSON.stringify(tagFilter));
    } catch {
      // localStorage er ikke tilgjengelig; filteret virker likevel for denne visningen
    }
  }, [tagFilter]);

  // Sorted bot list. Rating sorts are descending with unmeasured bots last.
  const sortedLabBots = React.useMemo(() => {
    const copy = [...labBots];
    const byGenDesc = (a: LabTournamentBot, b: LabTournamentBot) =>
      b.generationIndex - a.generationIndex;
    copy.sort((a, b) => {
      if (sortMode.startsWith('rating_')) {
        const fmt = sortMode.slice('rating_'.length) as RatingBoardFormat;
        const ra = getBotFormatRating(a, fmt);
        const rb = getBotFormatRating(b, fmt);
        if (ra === null && rb === null) return byGenDesc(a, b);
        if (ra === null) return 1;
        if (rb === null) return -1;
        if (rb !== ra) return rb - ra;
        return byGenDesc(a, b);
      }
      if (sortMode === 'gen_desc') return byGenDesc(a, b);
      if (sortMode === 'steps_desc') {
        if (b.optimizerSteps !== a.optimizerSteps) return b.optimizerSteps - a.optimizerSteps;
        return byGenDesc(a, b);
      }
      return a.generationIndex - b.generationIndex; // gen_asc
    });
    return copy;
  }, [labBots, sortMode]);

  // Antall botter per tagg i hele listen (ikke bare de som vises)
  const tagCounts = React.useMemo(() => {
    const counts: Record<BrainTag | DepthTag, number> = { '5M': 0, '6M': 0, '8M': 0, D0: 0, D1: 0 };
    for (const bot of labBots) {
      const tags = getBotTags(bot);
      counts[tags.brain] += 1;
      counts[tags.depth] += 1;
    }
    return counts;
  }, [labBots]);

  // Filtrert liste: sortert først, så filtrert. Samme gruppe = «eller», ulike grupper = «og».
  const visibleLabBots = React.useMemo(
    () =>
      sortedLabBots.filter((bot) => {
        const tags = getBotTags(bot);
        const brainOk = tagFilter.brain.length === 0 || tagFilter.brain.includes(tags.brain);
        const depthOk = tagFilter.depth.length === 0 || tagFilter.depth.includes(tags.depth);
        return brainOk && depthOk;
      }),
    [sortedLabBots, tagFilter]
  );

  const filterActive = tagFilter.brain.length > 0 || tagFilter.depth.length > 0;

  const toggleBrainTag = (tag: BrainTag) => {
    setTagFilter((prev) => ({
      ...prev,
      brain: prev.brain.includes(tag) ? prev.brain.filter((t) => t !== tag) : [...prev.brain, tag],
    }));
  };

  const toggleDepthTag = (tag: DepthTag) => {
    setTagFilter((prev) => ({
      ...prev,
      depth: prev.depth.includes(tag) ? prev.depth.filter((t) => t !== tag) : [...prev.depth, tag],
    }));
  };

  // Sync latest models from the 5x5 Training Lab checkpoint in IndexedDB while preserving ratings
  const handleSyncFromLab = async () => {
    setStatusMessage(null);
    const { checkpoint } = await loadLatestValidCheckpointFromIDB();
    if (!checkpoint) {
      setStatusMessage(
        'Fant ingen lagret økt i 5×5 Treningslab ennå. Bruk knappen for å bygge M0–M22.'
      );
      return;
    }

    const extracted = extractBotsFromLabCheckpoint(checkpoint);
    // Nøkkel = visningsmerket (M21-D0 / M21-D1), så D0 og D1 med samme M-nummer holdes adskilt.
    const prevByTag = new Map<string, LabTournamentBot>();
    for (const b of labBots) prevByTag.set(formatBotDisplayTag(b), b);

    const byTag = new Map<string, LabTournamentBot>();
    for (const b of labBots) byTag.set(formatBotDisplayTag(b), b);
    for (const b of extracted) {
      // Ekstraherte bots fra laboratoriet er D0 (mangler searchDepth).
      const prev = prevByTag.get(formatBotDisplayTag(b));
      if (prev && typeof prev.initialLabElo === 'number') {
        b.initialLabElo = prev.initialLabElo;
        b.previousLabElo = prev.previousLabElo;
        b.tournamentGamesPlayed = prev.tournamentGamesPlayed ?? 0;
        b.ratingCalibratedFromTournament = prev.ratingCalibratedFromTournament;
        b.calibrationFormulaUsed = prev.calibrationFormulaUsed;
        b.lastCalibratedAtIso = prev.lastCalibratedAtIso;
        // Bevar ratinger for 6x6/7x7/8x8 (og 5x5-speilet) fra eksisterende bot
        b.ratingByFormat = prev.ratingByFormat;
        b.gamesByFormat = prev.gamesByFormat;
        b.ratingUpdatedAtByFormat = prev.ratingUpdatedAtByFormat;
      }
      byTag.set(formatBotDisplayTag(b), b);
    }

    const merged = Array.from(byTag.values()).sort(
      (a, b) => a.generationIndex - b.generationIndex
    );
    await saveTournamentBotsToIDB(merged);
    onUpdateLabBots(merged, selectedTournamentBotIds);
    setStatusMessage(
      `Synkroniserte ${extracted.length} modellversjoner fra 5×5 Treningslab og bevarte eksisterende ratinger (totalt ${merged.length} versjoner M0–M${Math.max(0, merged.length - 1)} klare i listen).`
    );
  };

  // Lager D1-versjon av en D0-bot: samme vekter, egen id, starter uten rating.
  const handleCreateDepthVariant = async (source: LabTournamentBot, depth: number) => {
    const variant = buildDepthVariantBot(source, depth);
    if (labBots.some((b) => b.id === variant.id)) {
      setStatusMessage(`${formatBotDisplayTag(variant)} finnes allerede.`);
      return;
    }
    const next = [...labBots, variant];
    try {
      await saveTournamentBotsToIDB(next);
    } catch (err) {
      setStatusMessage(`Kunne ikke lagre ${formatBotDisplayTag(variant)}: ${String(err)}`);
      return;
    }
    onUpdateLabBots(next, selectedTournamentBotIds);
    setStatusMessage(`Laget ${formatBotDisplayTag(variant)}. Den starter uten rating («Ikke målt»).`);
    setDetailBotId(variant.id);
    window.scrollTo({ top: 0 });
  };

  // Må ligge etter alle hooks i komponenten
  const detailBot = detailBotId ? labBots.find((b) => b.id === detailBotId) : undefined;
  if (detailBot) {
    return (
      <LabBotDetailView
        bot={detailBot}
        allBots={labBots}
        onBack={() => setDetailBotId(null)}
        onCreateDepthVariant={(b, depth) => {
          void handleCreateDepthVariant(b, depth);
        }}
        existingDepthVariant={labBots.find((b) => b.id === `${detailBot.id}__D1`)}
        onOpenBot={(id) => {
          setDetailBotId(id);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
      {/* Top Banner */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                Våre treningsbotter (M0–M22)
              </h1>
              <span className="px-2.5 py-0.5 rounded-md bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-mono font-bold">
                {labBots.length} versjoner i listen
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl leading-relaxed">
              Tabellen viser turneringsrating separat for 5×5, 6×6, 7×7 og 8×8. Ratingene
              oppdateres fra fanen Turnering.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleSyncFromLab}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Database className="w-3.5 h-3.5 text-sky-400" />
            <span>Synk med 5×5 Treningslab</span>
          </button>
        </div>
      </div>

      {/* Status feedback */}
      {statusMessage && (
        <div className="bg-slate-900/90 border border-emerald-500/30 rounded-xl px-4 py-2.5 text-xs text-emerald-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-slate-400 hover:text-white text-xs cursor-pointer"
          >
            Lukk
          </button>
        </div>
      )}

      {/* Sorting controls */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 self-start">
        <span className="text-[11px] text-slate-400 px-1.5">Sorter:</span>
        {RATING_BOARD_FORMATS.map((fmt) => {
          const key: SortMode = `rating_${fmt}`;
          const active = sortMode === key;
          return (
            <button
              key={fmt}
              type="button"
              onClick={() => setSortMode(key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                active ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Rating {FORMAT_LABEL[fmt]} ↓
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setSortMode((prev) => (prev === 'gen_asc' ? 'gen_desc' : 'gen_asc'))}
          className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
            sortMode === 'gen_asc' || sortMode === 'gen_desc'
              ? 'bg-sky-400 text-slate-950 font-bold'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Generasjon {sortMode === 'gen_desc' ? '↓' : '↑'}
        </button>
        <button
          type="button"
          onClick={() => setSortMode('steps_desc')}
          className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
            sortMode === 'steps_desc'
              ? 'bg-emerald-400 text-slate-950 font-bold'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Adam-steg ↓
        </button>
      </div>

      {/* Filterlinje: hjernetagger og dybdetagger */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 self-start">
        <span className="text-[11px] text-slate-400 px-1.5">Vis:</span>
        {BRAIN_TAGS.map((tag) => {
          const active = tagFilter.brain.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggleBrainTag(tag)}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer font-mono ${
                active ? 'bg-emerald-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tag} ({tagCounts[tag]})
            </button>
          );
        })}
        <span className="w-px h-4 bg-slate-700 mx-1" aria-hidden="true" />
        {DEPTH_TAGS.map((tag) => {
          const active = tagFilter.depth.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggleDepthTag(tag)}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer font-mono ${
                active ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tag} ({tagCounts[tag]})
            </button>
          );
        })}
        {filterActive && (
          <button
            type="button"
            onClick={() => setTagFilter(TAG_FILTER_EMPTY)}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer text-sky-300 hover:text-sky-200"
          >
            Vis alle
          </button>
        )}
      </div>

      <p className="text-xs text-slate-400 -mb-2">
        Klikk på en bot for å se hvordan den er bygd opp. D = dybde: hvor mange halvtrekk ekstra botten ser frem (D0 = bare sitt eget trekk).
      </p>

      {filterActive && (
        <p className="text-xs text-slate-400">
          Viser {visibleLabBots.length} av {labBots.length} botter
        </p>
      )}

      {/* TABLE VIEW OF ALL BOTS M0 .. M22 */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
            <thead className="bg-slate-950 text-slate-400 text-[11px] uppercase border-b border-slate-800">
              <tr>
                <th
                  onClick={() => setSortMode((prev) => (prev === 'gen_asc' ? 'gen_desc' : 'gen_asc'))}
                  className="py-3 px-3 cursor-pointer hover:text-white select-none"
                >
                  Generasjon {sortMode === 'gen_asc' ? '↑' : sortMode === 'gen_desc' ? '↓' : ''}
                </th>
                <th className="py-3 px-3">D</th>
                <th className="py-3 px-3">Navn & Modell-ID</th>
                <th className="py-3 px-3">Trent mot</th>
                <th className="py-3 px-3">Kvalifisering</th>
                <th
                  onClick={() => setSortMode('steps_desc')}
                  className="py-3 px-3 cursor-pointer hover:text-white select-none"
                >
                  Adam-steg {sortMode === 'steps_desc' ? '↓' : ''}
                </th>
                <th className="py-3 px-3">Treningspartier</th>
                <th className="py-3 px-3">5×5 Probe</th>
                {RATING_BOARD_FORMATS.map((fmt) => {
                  const key: SortMode = `rating_${fmt}`;
                  return (
                    <th
                      key={fmt}
                      onClick={() => setSortMode(key)}
                      className={`py-3 px-3 cursor-pointer select-none hover:text-amber-200 ${
                        sortMode === key ? 'text-amber-300' : 'text-amber-300/70'
                      }`}
                    >
                      Rating {FORMAT_LABEL[fmt]} {sortMode === key ? '↓' : ''}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {userBots.map((ub) => (
                <tr
                  key={`kids-${ub.id}`}
                  title="Barnebot: fast referanse på 100, ingen hjerne og alltid D0"
                  className="bg-amber-500/[0.04]"
                >
                  <td className="py-2.5 px-3">
                    <span className="px-2.5 py-1 rounded-lg font-bold text-slate-950 inline-block bg-amber-400">
                      ★ Barnebot
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[11px] font-mono font-bold">
                      D0
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-white font-sans">{ub.name}</div>
                    <div className="text-[11px] text-slate-400">{AVA_BOT_PLAYSTYLE_LABEL}</div>
                  </td>
                  <td className="py-2.5 px-3 text-slate-400">Ingen hjerne</td>
                  <td className="py-2.5 px-3 text-slate-500">–</td>
                  <td className="py-2.5 px-3 text-slate-400">0</td>
                  <td className="py-2.5 px-3 text-slate-400">0</td>
                  <td className="py-2.5 px-3 text-slate-500">–</td>
                  {RATING_BOARD_FORMATS.map((fmt) => (
                    <td key={fmt} className="py-2.5 px-3">
                      <div className="font-bold text-amber-300">{AVA_BOT_RATING}</div>
                      <div className="text-[10px] text-slate-400">fast referanse</div>
                    </td>
                  ))}
                </tr>
              ))}
              {filterActive && visibleLabBots.length === 0 && (
                <tr>
                  <td
                    colSpan={8 + RATING_BOARD_FORMATS.length}
                    className="py-6 px-3 text-center text-slate-400 font-sans"
                  >
                    Ingen botter passer filteret
                  </td>
                </tr>
              )}
              {visibleLabBots.map((bot) => (
                <tr
                  key={bot.id}
                  role="button"
                  tabIndex={0}
                  title="Åpne botsiden"
                  onClick={() => {
                    setDetailBotId(bot.id);
                    window.scrollTo({ top: 0 });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetailBotId(bot.id);
                      window.scrollTo({ top: 0 });
                    }
                  }}
                  className="transition-colors hover:bg-slate-800/50 cursor-pointer"
                >
                  <td className="py-2.5 px-3">
                    <span
                      className="px-2.5 py-1 rounded-lg font-bold text-slate-950 inline-block"
                      style={{ backgroundColor: bot.colorHex }}
                    >
                      {formatBotDisplayTag(bot)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[11px] font-mono font-bold">
                      {formatBotDepthTag(bot)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-white font-sans flex flex-wrap items-center gap-1.5">
                      <span>{bot.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-[10px] font-mono text-sky-300">
                        {getBotTags(bot).brain}
                      </span>
                      {getBotBrainFormat(bot) !== '5x5' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-[10px] font-mono text-sky-300">
                          {getBotBrainFormat(bot) === '8x8' ? '8×8-hjerne' : '6×6-hjerne'}
                          {/* Kilden: 6M-bot for 8×8-botter (eldre: 5×5-bot), sixBySixSourceTag for 6×6 */}
                          {(getBotBrainFormat(bot) === '8x8'
                            ? bot.eightByEightSourceTag
                            : bot.sixBySixSourceTag)
                            ? ` · fra ${
                                getBotBrainFormat(bot) === '8x8'
                                  ? bot.eightByEightSourceTag
                                  : bot.sixBySixSourceTag
                              }`
                            : ''}
                        </span>
                      )}
                      {bot.isTournamentTrainedVariant && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10px] font-mono text-violet-300">
                          Treningsvariant #{bot.variantNumber}
                        </span>
                      )}
                      {bot.ratingCalibratedFromTournament && (
                        <span className="text-[10px] font-mono text-emerald-400">✓ Kalibrert</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">{bot.modelVersionId}</div>
                  </td>
                  <td className="py-2.5 px-3 text-sky-300 font-bold">
                    {bot.defeatedRefId || 'Startanker (M0)'}
                  </td>
                  <td className="py-2.5 px-3">
                    {bot.qualifyingWinRate !== null ? (
                      <span className="text-emerald-400 font-bold">
                        {(bot.qualifyingWinRate * 100).toFixed(1)} % seire
                      </span>
                    ) : (
                      <span className="text-slate-500">50.0 % (Steg 0)</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-bold text-white">
                    {bot.optimizerSteps.toLocaleString('nb-NO')}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300">
                    {bot.trainingGames.toLocaleString('nb-NO')} ({bot.decidedGames} avgj.)
                  </td>
                  <td className="py-2.5 px-3 text-emerald-400 font-bold">
                    {Math.round(bot.holdOutProbeScore * 100)} %
                  </td>
                  {RATING_BOARD_FORMATS.map((fmt) => {
                    const rating = getRegisteredRating(bot, fmt);
                    const games = getBotFormatGames(bot, fmt);
                    const provisional =
                      rating === null ? getProvisionalStartRating(bot, labBots, fmt) : null;
                    // En 6×6- eller 8×8-hjerne har bare rating på sitt eget brett
                    const notApplicable = getBotBrainFormat(bot) !== '5x5' && fmt !== getBotBrainFormat(bot);
                    return (
                      <td key={fmt} className="py-2.5 px-3">
                        {notApplicable ? (
                          <span className="text-slate-500">Ikke aktuell</span>
                        ) : rating === null ? (
                          <>
                            <span className="text-slate-500">Ikke målt</span>
                            {games > 0 && (
                              <div className="text-[10px] text-slate-500">
                                {games}/{MIN_RATING_GAMES} partier
                              </div>
                            )}
                            {provisional && (
                              <div
                                className="text-[10px] text-amber-400/90"
                                title={provisional.explanation}
                              >
                                start ≈ {provisional.rating} (foreløpig)
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            <div className={`font-bold ${RATING_TIER_TEXT_CLASS[ratingTierForGames(games)]}`}>
                              {rating}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {getBotFormatGames(bot, fmt).toLocaleString('nb-NO')} partier
                            </div>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer link to full 5x5 Training Lab */}
      <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>
            Alle {labBots.length} versjoner (M0–M22) bruker det eksakte 5×5 MLP-verdinettverket fra treningslaboratoriet.
          </span>
        </div>
        <button
          type="button"
          onClick={onGoToTrainingLab}
          className="text-sky-400 hover:text-sky-300 font-semibold flex items-center gap-1 cursor-pointer shrink-0"
        >
          <span>Åpne 5×5 Treningslab</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
