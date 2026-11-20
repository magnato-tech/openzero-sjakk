import React, { useEffect, useMemo, useState } from 'react';
import { Download, Info, CheckCircle2 } from 'lucide-react';
import { LabTournamentBot, formatBotDisplayTag } from '../neuralLab/labTournamentBots';
import { ratingTierForGames, ESTABLISHED_RATING_MIN_GAMES } from '../neuralLab/brainInspection';
import type { RatingTier } from '../neuralLab/brainInspection';
import {
  planShelf,
  buildShelfFile5x5,
  downloadTextFile,
  zeroParams,
  localDateString,
  slotSha256,
  slotShaFromFileText,
  loadExportHistory,
  appendExportHistory,
  diffAgainstLastExport,
} from '../services/avachessBrainExport';
import type {
  ExportDiff,
  ExportHistoryEntry,
  ExportHistorySlot,
  ExportSlotInput,
  ShelfCandidate,
  ShelfPlan,
} from '../services/avachessBrainExport';
import { soundEffects } from '../audio/soundFx';
import { displayBotName, displayBotTag } from '../neuralLab/botDisplayName';
import {
  planShelf8x8,
  buildShelfFile8x8,
  shaForBot8x8,
  shelfFilename8x8,
  FAMILY_INFO,
} from '../services/avachessBrainExport8MV2';
import type { Family8x8 } from '../services/avachessBrainExport8MV2';

interface ExportViewProps {
  labBots: LabTournamentBot[];
}

type ShelfGroup = ShelfPlan['groups'][number];
type BoardChoice = '5x5' | '8x8';
/** 8×8-familiene i valgrekkefølge: 8M først (standard), så 8MV2. */
const FAMILY_CHOICES: Family8x8[] = ['8x8-m', '8x8-v2'];

/** Alle plasser på ratingstigen, 100 til 2000 med steg 2. */
const SHELF_SLOTS: number[] = Array.from({ length: 951 }, (_, i) => 100 + i * 2);
const ZERO_ID = '__nullvekter__';
const MIN_GAMES_OPTIONS: number[] = [10, 30, 50];

const MIN_GAMES_PILL: Record<number, { active: string; label: string }> = {
  10: {
    label: 'Minst 10 partier',
    active: 'border-orange-400/60 bg-orange-500/15 text-orange-300',
  },
  30: {
    label: 'Minst 30 partier',
    active: 'border-yellow-400/60 bg-yellow-500/15 text-yellow-300',
  },
  50: {
    label: 'Minst 50 partier',
    active: 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300',
  },
};

const TIER_CHIP: Record<RatingTier, string> = {
  none: 'bg-slate-900 border-slate-800 text-slate-600',
  orange: 'bg-orange-500/30 border-orange-400/60 text-orange-100',
  yellow: 'bg-yellow-500/25 border-yellow-400/60 text-yellow-100',
  green: 'bg-emerald-500/30 border-emerald-400/60 text-emerald-100',
};

const TIER_TEXT: Record<RatingTier, string> = {
  none: 'text-slate-500',
  orange: 'text-orange-300',
  yellow: 'text-yellow-300',
  green: 'text-emerald-300',
};

const TIER_NAME: Record<RatingTier, string> = {
  none: 'under kravet',
  orange: 'oransje (10–29 partier)',
  yellow: 'gul (30–49 partier)',
  green: 'grønn (50+ partier)',
};

const SLOT_STATUS_LABEL: Record<string, string> = {
  ny: 'Ny siden forrige eksport',
  endret: 'Endret siden forrige eksport',
  uendret: 'Uendret siden forrige eksport',
};

function pickCandidate(group: ShelfGroup, choice: Record<number, string>): ShelfCandidate {
  const botId = choice[group.slot] ?? group.defaultBotId;
  return group.candidates.find((c) => c.bot.id === botId) ?? group.candidates[0];
}

export const ExportView: React.FC<ExportViewProps> = ({ labBots }) => {
  const [board, setBoard] = useState<BoardChoice>('5x5');
  const [family8, setFamily8] = useState<Family8x8>('8x8-m');
  const [minGames, setMinGames] = useState<number>(30);
  const [kind, setKind] = useState<'prove' | 'endelig'>('prove');
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [history, setHistory] = useState<ExportHistoryEntry[]>(() => loadExportHistory());
  const [shaByBot, setShaByBot] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const isEight = board === '8x8';

  const plan = useMemo(
    () =>
      isEight
        ? planShelf8x8(labBots, family8, minGames)
        : planShelf(labBots, { board: '5x5', minGames, depth: 0 }),
    [labBots, minGames, isEight, family8]
  );
  const groupBySlot = useMemo(
    () => new Map(plan.groups.map((g) => [g.slot, g] as const)),
    [plan]
  );
  const picked = useMemo(
    () => plan.groups.map((g) => pickCandidate(g, choice)),
    [plan, choice]
  );

  // Kontrollsum per valgt bot (samme tall som i fila). Beregnes asynkront.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const computed: Record<string, string> = {};
      if (isEight) {
        // 8×8: sjekksummen tas fra pakken, slik den står i fila. 'ukjent' hvis pakken ikke kan lages.
        for (const c of picked) {
          try {
            computed[c.bot.id] = await shaForBot8x8(c.bot);
          } catch {
            computed[c.bot.id] = 'ukjent';
          }
        }
      } else {
        const todo: { id: string; params: ArrayLike<number> }[] = [
          { id: ZERO_ID, params: zeroParams() },
          ...picked.map((c) => ({ id: c.bot.id, params: c.bot.weights.params })),
        ];
        for (const t of todo) computed[t.id] = await slotSha256(t.params);
      }
      if (!cancelled) setShaByBot((prev) => ({ ...prev, ...computed }));
    })();
    return () => {
      cancelled = true;
    };
  }, [picked, isEight]);

  // 8×8 har ingen nullvektbot på plass 100, så bare 5×5 venter på den.
  const shaReady = picked.every((c) => !!shaByBot[c.bot.id]) && (isEight || !!shaByBot[ZERO_ID]);

  const currentSlots: ExportSlotInput[] | null = useMemo(() => {
    if (!shaReady) return null;
    const pickedSlots = picked.map((c) => ({ slot: c.slot, botId: c.bot.id, sha256: shaByBot[c.bot.id] }));
    return isEight ? pickedSlots : [{ slot: 100, botId: ZERO_ID, sha256: shaByBot[ZERO_ID] }, ...pickedSlots];
  }, [shaReady, picked, shaByBot, isEight]);

  const diff: ExportDiff | null = useMemo(
    () =>
      currentSlots
        ? diffAgainstLastExport(currentSlots, history, board, isEight ? family8 : undefined)
        : null,
    [currentSlots, history, board, isEight, family8]
  );

  const changedCount = diff
    ? Object.values(diff.statusBySlot).filter((s) => s === 'endret').length
    : null;

  const underEndelig = picked.filter((c) => c.games < ESTABLISHED_RATING_MIN_GAMES).length;
  const endeligBlocked: string | null =
    picked.length === 0
      ? 'Ingen botter oppfyller kravet, så det finnes ingen endelig fil.'
      : underEndelig > 0
        ? `Endelig fil krever at alle valgte botter har minst ${ESTABLISHED_RATING_MIN_GAMES} ratingpartier. ${underEndelig} har færre.`
        : null;
  const effectiveKind: 'prove' | 'endelig' =
    kind === 'endelig' && !endeligBlocked ? 'endelig' : 'prove';

  const handleDownload = async () => {
    setBusy(true);
    setErrors([]);
    setStatus(null);
    try {
      if (isEight) {
        const result8 = await buildShelfFile8x8(picked.map((c) => ({ slot: c.slot, bot: c.bot })));
        if (result8.errors.length > 0) {
          setErrors(result8.errors);
          return;
        }
        const filename8 = shelfFilename8x8(family8, localDateString(), effectiveKind === 'prove');
        downloadTextFile(filename8, result8.text);
        appendExportHistory({
          atIso: new Date().toISOString(),
          board: '8x8',
          family: family8,
          kind: effectiveKind,
          minGames,
          slots: picked.map((c) => ({
            slot: c.slot,
            botId: c.bot.id,
            sha256: result8.shaBySlot.get(c.slot) ?? '',
          })),
        });
        setHistory(loadExportHistory());
        soundEffects.playCapture();
        setStatus(
          `Lastet ned ${filename8} med ${result8.count} hjerner (${FAMILY_INFO[family8].label}). Alle kontroller bestått (vektlengde, byte, SHA-256, tilbakelesing og startstilling).`
        );
        return;
      }
      const entries = [
        { rating: 100, params: zeroParams(), label: 'Plass 100 (nullvekter)' },
        ...picked.map((c) => ({
          rating: c.slot,
          params: c.bot.weights.params,
          label: `${displayBotTag(c.bot.mTag)} (plass ${c.slot})`,
        })),
      ];
      const result = await buildShelfFile5x5(entries);
      if (result.errors.length > 0) {
        setErrors(result.errors);
        return;
      }
      const filename = `openzero-brains-5x5-${localDateString()}${
        effectiveKind === 'prove' ? '-PROVE' : ''
      }.jsonl`;
      downloadTextFile(filename, result.text);

      const shas = slotShaFromFileText(result.text);
      const slots: ExportHistorySlot[] = [
        { slot: 100, botId: ZERO_ID, sha256: shas.get(100) ?? '' },
        ...picked.map((c) => ({
          slot: c.slot,
          botId: c.bot.id,
          sha256: shas.get(c.slot) ?? '',
        })),
      ];
      appendExportHistory({
        atIso: new Date().toISOString(),
        board: '5x5',
        kind: effectiveKind,
        minGames,
        slots,
      });
      setHistory(loadExportHistory());
      soundEffects.playCapture();
      setStatus(
        `Lastet ned ${filename} med ${result.count} hjerner. Alle kontroller bestått (vektlengde, byte, SHA-256, tilbakelesing og startstilling).`
      );
    } catch (e) {
      setErrors([`Uventet feil under eksport: ${e instanceof Error ? e.message : String(e)}`]);
    } finally {
      setBusy(false);
    }
  };

  const nameForBotId = (botId: string): string => {
    const bot = labBots.find((b) => b.id === botId);
    return bot ? formatBotDisplayTag(bot) : botId;
  };

  const selGroup =
    selectedSlot !== null && (isEight || selectedSlot !== 100) ? groupBySlot.get(selectedSlot) : undefined;
  const selPicked = selGroup ? pickCandidate(selGroup, choice) : null;
  const canDownload = picked.length > 0 && !busy;
  const summaryBoard = isEight ? `8×8 · ${FAMILY_INFO[family8].label} · D0` : '5×5 · D0';
  const displayFilename = isEight
    ? shelfFilename8x8(family8, localDateString(), effectiveKind === 'prove')
    : `openzero-brains-5x5-${localDateString()}${effectiveKind === 'prove' ? '-PROVE' : ''}.jsonl`;

  return (
    <div className="max-w-5xl mx-auto w-full flex flex-col gap-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-slate-800/80 pb-5">
        <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">Eksport</h1>
        <p className="text-sm text-slate-400">
          Last ned hjernene til AvaChess. Velg hva som skal med, se ratingstigen og last ned fila.
        </p>
      </div>

      {/* Konfigurasjon */}
      <div className="bg-slate-900/95 border border-amber-400/25 rounded-2xl p-4 sm:p-5 shadow-xl flex flex-col gap-5">
        <div className="pb-3 border-b border-white/10">
          <h2 className="text-base sm:text-lg font-bold text-white">Konfigurer eksporten</h2>
        </div>

        {/* 1. Brett */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">1 Brett</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Brettformat">
            <button
              type="button"
              aria-pressed={board === '5x5'}
              onClick={() => setBoard('5x5')}
              className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                board === '5x5'
                  ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              5×5
            </button>
            <button
              type="button"
              disabled
              aria-pressed={false}
              className="px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold border-slate-800 bg-slate-950/60 text-slate-600 cursor-not-allowed"
            >
              6×6
              <span className="ml-1.5 text-[10px] font-normal text-slate-500">Kommer senere</span>
            </button>
            <button
              type="button"
              aria-pressed={board === '8x8'}
              onClick={() => setBoard('8x8')}
              className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                board === '8x8'
                  ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              8×8
            </button>
          </div>
        </div>

        {/* 1b. Type (bare 8×8): 8M eller 8MV2, to eget bibliotek */}
        {isEight && (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Type</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Type 8×8">
              {FAMILY_CHOICES.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={family8 === f}
                  onClick={() => setFamily8(f)}
                  className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    family8 === f
                      ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {FAMILY_INFO[f].label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {family8 === '8x8-v2'
                ? '8MV2: inntakssett D med sjakkfakta (2122 inntak). Eget bibliotek, egen fil.'
                : '8M: vanlig inntak (842 inntak). Eget bibliotek, egen fil.'}
            </p>
          </div>
        )}

        {/* 2. Krav til rating */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
            2 Krav til rating
          </span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Krav til rating">
            {MIN_GAMES_OPTIONS.map((n) => {
              const active = minGames === n;
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMinGames(n)}
                  className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    active
                      ? MIN_GAMES_PILL[n].active
                      : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {MIN_GAMES_PILL[n].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Dybde */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">3 Dybde</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Dybde">
            <button
              type="button"
              aria-pressed={true}
              className="px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold border-amber-400/60 bg-amber-500/15 text-amber-300"
            >
              D0
            </button>
            <button
              type="button"
              disabled
              aria-pressed={false}
              className="px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold border-slate-800 bg-slate-950/60 text-slate-600 cursor-not-allowed"
            >
              D1
              <span className="ml-1.5 text-[10px] font-normal text-slate-500">Når AvaChess støtter D1</span>
            </button>
          </div>
        </div>

        {/* 4. Type fil */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">4 Type fil</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Type fil">
            <button
              type="button"
              aria-pressed={effectiveKind === 'prove'}
              onClick={() => setKind('prove')}
              className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                effectiveKind === 'prove'
                  ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              Prøvefil
            </button>
            <button
              type="button"
              aria-pressed={effectiveKind === 'endelig'}
              disabled={!!endeligBlocked}
              onClick={() => setKind('endelig')}
              className={`px-3.5 py-1.5 rounded-full border text-xs sm:text-sm font-bold transition-all ${
                endeligBlocked
                  ? 'border-slate-800 bg-slate-950/60 text-slate-600 cursor-not-allowed'
                  : effectiveKind === 'endelig'
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300 cursor-pointer'
                    : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-slate-200 cursor-pointer'
              }`}
            >
              Endelig fil
            </button>
          </div>
          {endeligBlocked && <p className="text-xs text-slate-500">{endeligBlocked}</p>}
          {effectiveKind === 'prove' && (
            <div className="flex items-start gap-2 text-xs text-amber-200/90 leading-relaxed">
              <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <p>
                Prøvefil brukes til å teste innlesingen i AvaChess. Fila får navnet …-PROVE.jsonl.
              </p>
            </div>
          )}
        </div>

        {/* 5. Oppsummering */}
        <p className="text-sm text-slate-300 border-t border-white/10 pt-4">
          <span className="font-mono">{summaryBoard} · minst {minGames} partier</span>
          {' · '}
          <span className="font-mono">
            {picked.length} plasser fylt av {SHELF_SLOTS.length}
          </span>
          {' · '}
          {diff === null ? (
            <span className="text-slate-500">beregner …</span>
          ) : !diff.hasPrevious ? (
            <span className="text-slate-400">ingen tidligere eksport</span>
          ) : (
            <span className="font-mono">{changedCount} endret siden forrige eksport</span>
          )}
        </p>

        {/* 6. Last ned */}
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!canDownload}
            className={`w-full sm:w-auto px-8 py-4 font-black text-base rounded-xl transition-all flex items-center justify-center gap-2 ${
              canDownload
                ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-lg shadow-amber-400/20 cursor-pointer'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Download className="w-5 h-5" />
            <span>{busy ? 'Lager fil …' : 'Last ned'}</span>
          </button>
          <span className="text-xs text-slate-500 font-mono">{displayFilename}</span>
          {picked.length === 0 && (
            <span className="text-xs text-slate-400">
              Ingen botter har nok ratingpartier til å få plass. Senk kravet eller mål flere partier.
            </span>
          )}

          {errors.length > 0 && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
              <p className="font-bold mb-1.5">Filen ble ikke lastet ned. Kontrollene feilet:</p>
              <ul className="list-disc pl-5 flex flex-col gap-0.5">
                {errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {status && (
            <div className="flex items-start gap-2 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-px" />
              <span>{status}</span>
            </div>
          )}
        </div>
      </div>

      {/* Ratingstigen */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-base sm:text-lg font-bold text-white">Ratingstigen</h2>
          <p className="text-xs text-slate-400">
            Hver rute er en plass, fra 100 til 2000. Klikk på en plass for å se hvilken bot som ligger der.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-400">
          {!isEight && (
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded bg-sky-500/30 border border-sky-400/50" />
              Barnebot (nullvekter)
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded bg-orange-500/30 border border-orange-400/60" />
            10–29 partier
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded bg-yellow-500/25 border border-yellow-400/60" />
            30–49 partier
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded bg-emerald-500/30 border border-emerald-400/60" />
            50+ partier
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded bg-slate-900 border border-slate-800" />
            Tom
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-sky-400" />
            ny
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-amber-400" />
            endret
          </span>
        </div>

        <div
          className="grid gap-1.5"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(3.5rem, 1fr))' }}
        >
          {SHELF_SLOTS.map((slot) => {
            const isZero = !isEight && slot === 100;
            const group = groupBySlot.get(slot);
            const cand = group ? pickCandidate(group, choice) : null;
            const st = diff && cand ? diff.statusBySlot[slot] : undefined;
            const tier: RatingTier = cand ? ratingTierForGames(cand.games) : 'none';
            const cls = isZero
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-100'
              : cand
                ? TIER_CHIP[tier]
                : TIER_CHIP.none;
            const isSel = selectedSlot === slot;
            const title = isZero
              ? 'Plass 100: Barnebot (nullvekter)'
              : cand
                ? `Plass ${slot}: ${formatBotDisplayTag(cand.bot)} · ${cand.games} partier`
                : `Plass ${slot}: tom`;
            return (
              <button
                key={slot}
                type="button"
                title={title}
                aria-label={title}
                onClick={() => setSelectedSlot(slot)}
                className={`relative h-9 rounded-md border text-[11px] font-mono font-bold transition-colors cursor-pointer ${cls} ${
                  isSel ? 'ring-2 ring-amber-300' : ''
                }`}
              >
                {slot}
                {st && st !== 'uendret' && (
                  <span
                    className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-slate-950 ${
                      st === 'ny' ? 'bg-sky-400' : 'bg-amber-400'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Detaljpanel */}
        {selectedSlot !== null && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white font-mono">Plass {selectedSlot}</h3>
              <button
                type="button"
                onClick={() => setSelectedSlot(null)}
                className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Lukk
              </button>
            </div>

            {!isEight && selectedSlot === 100 ? (
              <p className="text-sm text-slate-300">
                Barnebot (nullvekter): alle vekter er 0. Tilfeldige lovlige trekk, matt i ett når det finnes.
                Plass 100 er alltid med i fila.
              </p>
            ) : !selGroup || !selPicked ? (
              <p className="text-sm text-slate-400">
                Ingen bot har nok ratingpartier til å få denne plassen.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {selGroup.candidates.map((c) => {
                  const isPicked = c.bot.id === selPicked.bot.id;
                  const st = diff && isPicked ? diff.statusBySlot[selectedSlot] : undefined;
                  return (
                    <li key={c.bot.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                      {selGroup.candidates.length > 1 && (
                        <input
                          type="radio"
                          name={`export-slot-${selectedSlot}`}
                          checked={isPicked}
                          onChange={() => setChoice((prev) => ({ ...prev, [selectedSlot]: c.bot.id }))}
                          className="accent-amber-400"
                          aria-label={`Velg ${formatBotDisplayTag(c.bot)} på plass ${selectedSlot}`}
                        />
                      )}
                      <span
                        className="px-1.5 py-0.5 rounded text-[11px] font-mono font-bold text-slate-950"
                        style={{ backgroundColor: c.bot.colorHex }}
                      >
                        {formatBotDisplayTag(c.bot)}
                      </span>
                      <span className="text-slate-200 truncate max-w-[14rem]">{displayBotName(c.bot.name)}</span>
                      <span className="font-mono text-slate-300">
                        rating {Math.round(c.rating)}
                      </span>
                      <span className={`font-mono text-xs ${TIER_TEXT[ratingTierForGames(c.games)]}`}>
                        {c.games} partier · {TIER_NAME[ratingTierForGames(c.games)]}
                      </span>
                      {isPicked ? (
                        <span className="text-xs text-slate-300">
                          {diff === null || !st ? 'beregner …' : SLOT_STATUS_LABEL[st]}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">Ikke valgt</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Lister */}
      <section className="flex flex-col gap-3">
        {!isEight && labBots.some((b) => b.featureSet !== undefined) && (
          <p className="text-xs text-slate-500">5MV2- og 6MV2-botter eksporteres i nytt format senere.</p>
        )}
        {isEight && (
          <p className="text-xs text-slate-500">
            Hver bot under «Ikke med» har en grunn: ikke målt på 8×8, for få ratingpartier, D1, annen familie enn {FAMILY_INFO[family8].label}, eller annet brett.
          </p>
        )}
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
                  <span className="font-mono font-bold text-slate-200">{formatBotDisplayTag(e.bot)}</span>{' '}
                  {displayBotName(e.bot.name)} – <span className="text-slate-500">{e.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </details>

        {diff && diff.removed.length > 0 && (
          <details open className="rounded-xl border border-slate-800/80 bg-slate-950/40 text-sm text-slate-300">
            <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-slate-400">
              Fjernet siden forrige eksport ({diff.removed.length})
            </summary>
            <ul className="flex flex-col gap-1.5 px-4 pb-3">
              {diff.removed.map((r) => (
                <li key={r.slot} className="text-xs text-slate-300 font-mono">
                  Plass {r.slot} · {nameForBotId(r.botId)}
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-4 flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-slate-400">Siste eksporter</h3>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500">Ingen eksporter er gjort i denne nettleseren ennå.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {history.slice(0, 5).map((h, i) => (
                <li key={`${h.atIso}-${i}`} className="text-xs text-slate-300 font-mono">
                  {new Date(h.atIso).toLocaleString('nb-NO')} · {h.kind === 'prove' ? 'Prøvefil' : 'Endelig fil'} ·{' '}
                  {h.board === '8x8'
                    ? `8×8 · ${h.family ? FAMILY_INFO[h.family].label : 'ukjent familie'}`
                    : h.board}{' '}
                  · minst {h.minGames} partier · {h.slots.length} plasser
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};
