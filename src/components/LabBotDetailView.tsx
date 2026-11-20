import React from 'react';
import { Brain, Download } from 'lucide-react';
import { buildSingleBrainFile, downloadTextFile } from '../services/avachessBrainExport';
import {
  LabTournamentBot,
  RATING_BOARD_FORMATS,
  RatingBoardFormat,
  getBotFormatRating,
  getBotFormatGames,
  getBotSearchDepth,
  formatBotDepthTag,
  formatBotDisplayTag,
  getBotBrainFormat,
  isRatingApplicable,
} from '../neuralLab/labTournamentBots';
import { TOTAL_PARAMS } from '../neuralLab/mlpNetwork';
import { getProvisionalStartRating } from '../neuralLab/provisionalRating';
import {
  computeLayerStats,
  computeTotalL2,
  isAllZero,
  computeInputImportance,
  evaluateStartPosition,
  kFactorForGames,
  shelfSlotForRating,
  ratingStatusFor,
  RatingStatus,
  getRegisteredRating,
  ratingTierForGames,
  RATING_TIER_TEXT_CLASS,
  MIN_RATING_GAMES,
  LayerStats,
} from '../neuralLab/brainInspection';
import { displayBotName, displayBotTag } from '../neuralLab/botDisplayName';

interface LabBotDetailViewProps {
  bot: LabTournamentBot;
  onBack: () => void;
  /** Lager en D1-versjon av en D0-bot. Valgfri: uten prop vises ingen knapp. */
  onCreateDepthVariant?: (bot: LabTournamentBot, depth: number) => void;
  /** Eksisterende D1-versjon av denne D0-botten, hvis den finnes. */
  existingDepthVariant?: LabTournamentBot;
  /** Åpner en annen bot (brukes for å gå til D1-versjonen). */
  onOpenBot?: (id: string) => void;
  /** Alle botter i listen. Brukes for foreløpig startrating. Uten prop vises ingen foreløpig verdi. */
  allBots?: LabTournamentBot[];
}

const FORMAT_LABEL: Record<RatingBoardFormat, string> = {
  '5x5': '5×5',
  '6x6': '6×6',
  '7x7': '7×7',
  '8x8': '8×8',
};

const SOURCE_LABEL: Record<LabTournamentBot['source'], string> = {
  lab_frozen_ref: 'Fryst referanse',
  lab_candidate: 'Kandidat',
  lab_trained_milestone: 'Trent milepæl',
};

const STATUS_BADGE: Record<RatingStatus, { label: string; cls: string }> = {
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

// Inndata-grupper i nettverket (0..334)
const INPUT_GROUPS: { range: string; from: number; to: number; meaning: string; count: number }[] = [
  { range: '0–299', from: 0, to: 299, meaning: 'Brikker: 12 brikketyper × 25 ruter', count: 300 },
  { range: '300', from: 300, to: 300, meaning: 'Hvem som er i trekket', count: 1 },
  {
    range: '301',
    from: 301,
    to: 301,
    meaning: 'Halvtrekk uten bondetrekk eller slag (/100)',
    count: 1,
  },
  { range: '302', from: 302, to: 302, meaning: 'Antall halvtrekk i partiet (/200)', count: 1 },
  { range: '303–304', from: 303, to: 304, meaning: 'Stillingen er sett 2 / 3 ganger', count: 2 },
  { range: '305–329', from: 305, to: 329, meaning: 'Gjentakelseskart over de 25 rutene', count: 25 },
  { range: '330–334', from: 330, to: 334, meaning: 'Oppsummering av gjentakelser', count: 5 },
];

const PIECE_NAMES = ['Bonde', 'Springer', 'Løper', 'Tårn', 'Dronning', 'Konge'];
const FILES = ['a', 'b', 'c', 'd', 'e'];
const PIECE_INPUT_COUNT = 300;

const nb = (v: number, digits = 0): string =>
  v.toLocaleString('nb-NO', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const nb4 = (v: number): string => nb(v, 4);

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const units: [number, string][] = [
    [h, 't'],
    [m, 'min'],
    [s, 's'],
  ];
  const first = units.findIndex(([v]) => v > 0);
  if (first === -1) return '0 s';
  return units
    .slice(first)
    .map(([v, u]) => `${v} ${u}`)
    .join(' ');
}

function formatCreated(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('nb-NO');
}

function sumRange(importance: Float32Array, from: number, to: number): number {
  let s = 0;
  for (let i = from; i <= to; i++) s += importance[i];
  return s;
}

// ---------- Små byggeklosser ----------

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col gap-4">
    <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">{title}</h2>
    {children}
  </section>
);

const SubTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="text-sm font-bold text-sky-300 tracking-tight">{children}</h3>
);

const InfoTile: React.FC<{ label: string; value: React.ReactNode; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3.5 py-3 min-w-0">
    <div className="text-[11px] uppercase text-slate-500 tracking-wide">{label}</div>
    <div className={`text-sm font-semibold text-white mt-0.5 break-words ${mono ? 'font-mono' : ''}`}>
      {value}
    </div>
  </div>
);

// ---------- Seksjon 2: rating ----------

const RatingCard: React.FC<{
  bot: LabTournamentBot;
  fmt: RatingBoardFormat;
  allBots: LabTournamentBot[];
}> = ({ bot, fmt, allBots }) => {
  const rating = getRegisteredRating(bot, fmt);
  const games = getBotFormatGames(bot, fmt);
  const badge = STATUS_BADGE[ratingStatusFor(bot, fmt)];
  const tierCls = RATING_TIER_TEXT_CLASS[ratingTierForGames(games)];
  // Foreløpig startrating vises kun når botten ikke har ratingpartier i formatet (lagres aldri).
  // 6M har rating på 6×6 og 8×8, 8M bare på 8×8 (plan 014)
  const notApplicable = !isRatingApplicable(bot, fmt);
  const provisional =
    rating === null && !notApplicable ? getProvisionalStartRating(bot, allBots, fmt) : null;
  return (
    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex flex-col gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-slate-200">{FORMAT_LABEL[fmt]}</span>
        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold text-center ${badge.cls}`}>
          {badge.label}
        </span>
      </div>
      <div
        className={`font-mono font-bold ${
          rating === null ? 'text-lg text-slate-500 py-1' : `text-3xl ${tierCls}`
        }`}
      >
        {notApplicable ? 'Ikke aktuell' : rating === null ? 'Ikke målt' : nb(rating)}
      </div>
      {provisional && (
        <div className="text-xs font-mono text-amber-400/90" title={provisional.explanation}>
          start ≈ {nb(provisional.rating)} (foreløpig)
          <div className="text-[11px] text-slate-500 mt-0.5">{provisional.explanation}</div>
        </div>
      )}
      <div className="text-xs text-slate-400 font-mono">
        Ratingpartier: {nb(games)}
        {games < MIN_RATING_GAMES && ` (${games}/${MIN_RATING_GAMES} før rating registreres)`}
      </div>
      <div className="text-xs text-slate-400 font-mono">K-faktor nå: {kFactorForGames(games)}</div>
      <div className="text-xs text-slate-400 font-mono">
        Plass ved eksport: {rating === null ? '–' : nb(shelfSlotForRating(rating))}
      </div>
      {fmt === '7x7' && <div className="text-[11px] italic text-slate-500">Ingen motor ennå</div>}
    </div>
  );
};

// ---------- Seksjon 4a: diagram ----------

const BOX_W = 141;
const BOX_H = 92;
const BOX_Y = 64;
const BOX_X = [10, 223, 436, 649];
const BOX_LABELS: string[][] = [
  ['Inndata 335'],
  ['Lag 1 · 128 · ReLU'],
  ['Lag 2 · 128 · ReLU'],
  ['Utdata 1 · tanh', '(−1 til +1)'],
];
const ARROW_LABELS: string[][] = [
  ['42 880', '+ 128'],
  ['16 384', '+ 128'],
  ['128', '+ 1'],
];

const NetworkDiagram: React.FC = () => {
  const centerY = BOX_Y + BOX_H / 2;
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox="0 0 800 220" className="w-full h-auto text-slate-300" role="img" aria-label="Nettverksdiagram">
        <defs>
          <marker
            id="brain-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
          </marker>
        </defs>
        {BOX_X.map((x, i) => (
          <g key={`box-${i}`}>
            <rect
              x={x}
              y={BOX_Y}
              width={BOX_W}
              height={BOX_H}
              rx={12}
              fill="#1e293b"
              stroke={i === 3 ? '#10b981' : '#475569'}
              strokeWidth={1.5}
            />
            {BOX_LABELS[i].map((line, li) => (
              <text
                key={line}
                x={x + BOX_W / 2}
                y={BOX_Y + BOX_H / 2 + (li - (BOX_LABELS[i].length - 1) / 2) * 17 + 4}
                textAnchor="middle"
                fontSize={12}
                fontWeight={600}
                fill="#e2e8f0"
              >
                {line}
              </text>
            ))}
          </g>
        ))}
        {BOX_X.slice(0, 3).map((x, i) => {
          const x1 = x + BOX_W + 4;
          const x2 = BOX_X[i + 1] - 4;
          const mid = (x1 + x2) / 2;
          return (
            <g key={`arrow-${i}`}>
              <line
                x1={x1}
                y1={centerY}
                x2={x2}
                y2={centerY}
                stroke="#64748b"
                strokeWidth={1.5}
                markerEnd="url(#brain-arrow)"
              />
              {ARROW_LABELS[i].map((line, li) => (
                <text
                  key={line}
                  x={mid}
                  y={centerY - 14 + li * 13}
                  textAnchor="middle"
                  fontSize={11}
                  fill="#94a3b8"
                  fontFamily="monospace"
                >
                  {line}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="text-xs text-slate-400 font-mono">
        Totalt {nb(TOTAL_PARAMS)} parametere
      </div>
    </div>
  );
};

// ---------- Seksjon 4b: inndata ----------

const InputTable: React.FC<{ importance: Float32Array }> = ({ importance }) => {
  const sums = INPUT_GROUPS.map((g) => sumRange(importance, g.from, g.to));
  const maxSum = Math.max(...sums, 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
          <tr>
            <th className="py-2 px-2 whitespace-nowrap">Inndata</th>
            <th className="py-2 px-2">Betydning</th>
            <th className="py-2 px-2 text-right whitespace-nowrap">Antall</th>
            <th className="py-2 px-2 whitespace-nowrap">Vekt på dette</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/70">
          {INPUT_GROUPS.map((g, idx) => {
            const sum = sums[idx];
            const widthPct = maxSum > 0 ? (sum / maxSum) * 100 : 0;
            return (
              <tr key={g.range}>
                <td className="py-2 px-2 font-mono text-slate-200 whitespace-nowrap">{g.range}</td>
                <td className="py-2 px-2 text-slate-300">{g.meaning}</td>
                <td className="py-2 px-2 text-right font-mono text-slate-400">{nb(g.count)}</td>
                <td className="py-2 px-2 min-w-[160px]">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-2.5 bg-slate-800 rounded overflow-hidden">
                      <div className="h-full bg-emerald-400/80" style={{ width: `${widthPct}%` }} />
                    </div>
                    <span className="font-mono text-emerald-300 w-14 text-right">{nb(sum, 1)}</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

// ---------- Seksjon 4d: vekter ----------

const WeightsTable: React.FC<{ layers: LayerStats[]; totalL2: number; storedL2: number }> = ({
  layers,
  totalL2,
  storedL2,
}) => {
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-2 px-2">Lag</th>
              <th className="py-2 px-2 text-right">Antall</th>
              <th className="py-2 px-2 text-right">Min</th>
              <th className="py-2 px-2 text-right">Maks</th>
              <th className="py-2 px-2 text-right">Snitt</th>
              <th className="py-2 px-2 text-right">Spredning</th>
              <th className="py-2 px-2 text-right">L2</th>
              <th className="py-2 px-2 text-right">Nær null</th>
              <th className="py-2 px-2">Fordeling</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {layers.map((layer) => {
              const maxBin = Math.max(...layer.histogram, 1);
              return (
                <tr key={layer.key}>
                  <td className="py-2 px-2 text-slate-200 min-w-[200px]">{layer.label}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-400">{nb(layer.count)}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-200">{nb4(layer.min)}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-200">{nb4(layer.max)}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-200">{nb4(layer.mean)}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-200">{nb4(layer.std)}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-200">{nb4(layer.l2)}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-200">
                    {nb(layer.nearZeroShare * 100, 2)} %
                  </td>
                  <td className="py-2 px-2">
                    <div className="flex items-end gap-px" style={{ width: 120, height: 32 }}>
                      {layer.histogram.map((count, i) => (
                        <div
                          key={i}
                          className="flex-1 bg-emerald-400/80"
                          style={{ height: `${(count / maxBin) * 100}%` }}
                        />
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-xs text-slate-400 font-mono">
        Samlet L2-norm: {nb4(totalL2)} (lagret: {nb4(storedL2)})
      </div>
    </div>
  );
};

// ---------- Seksjon 4e: varmekart ----------

const MiniBoard: React.FC<{ plane: number; importance: Float32Array; maxPiece: number }> = ({
  plane,
  importance,
  maxPiece,
}) => {
  const colorName = plane < 6 ? 'Hvit' : 'Svart';
  const pieceName = PIECE_NAMES[plane % 6];
  const pieceLower = pieceName.toLowerCase();
  const ranks = [4, 3, 2, 1, 0];
  return (
    <div className="bg-slate-950 border border-slate-800 rounded-lg p-2 min-w-0">
      <div className="text-[11px] font-semibold text-slate-200 mb-1.5">
        {colorName} {pieceLower}
      </div>
      <div className="flex flex-col gap-px">
        {ranks.map((r) => (
          <div key={r} className="flex gap-px items-stretch">
            <span className="w-3 flex items-center justify-center text-[9px] text-slate-500">{r + 1}</span>
            {FILES.map((file, c) => {
              const v = importance[plane * 25 + (r * 5 + c)];
              const t = maxPiece > 0 ? Math.min(1, v / maxPiece) : 0;
              return (
                <div
                  key={file}
                  className="flex-1 aspect-square rounded-[3px] border border-slate-800/60"
                  style={{ background: `rgba(16,185,129,${0.08 + 0.92 * t})` }}
                  title={`${colorName} ${pieceLower} på ${file}${r + 1}: ${nb(v, 2)}`}
                />
              );
            })}
          </div>
        ))}
        <div className="flex gap-px">
          <span className="w-3" />
          {FILES.map((f) => (
            <span key={f} className="flex-1 text-center text-[9px] text-slate-500">
              {f}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

const PieceHeatmap: React.FC<{ importance: Float32Array }> = ({ importance }) => {
  let maxPiece = 0;
  for (let i = 0; i < PIECE_INPUT_COUNT; i++) {
    if (importance[i] > maxPiece) maxPiece = importance[i];
  }
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
      {Array.from({ length: 12 }, (_, plane) => (
        <MiniBoard key={plane} plane={plane} importance={importance} maxPiece={maxPiece} />
      ))}
    </div>
  );
};

// ---------- Seksjon 4f: startstilling ----------

const StartPosition: React.FC<{ value: number | null }> = ({ value }) => {
  const text =
    value === null ? '–' : `${value >= 0 ? '+' : ''}${nb(value, 3)}`;
  const markerPct = value === null ? 50 : Math.max(0, Math.min(1, (value + 1) / 2)) * 100;
  return (
    <div className="flex flex-col gap-3">
      <div className="text-3xl font-mono font-bold text-white">{text}</div>
      <p className="text-xs text-slate-400 leading-relaxed">
        Hjernens vurdering av startstillingen for den som er i trekket (hvit). +1 = sikker seier, 0 =
        jevnt, −1 = sikkert tap.
      </p>
      <div className="relative h-3 rounded-full" style={{ background: 'linear-gradient(to right, #be123c, #475569, #059669)' }}>
        <div
          className="absolute top-1/2 w-1.5 h-5 -translate-x-1/2 -translate-y-1/2 rounded bg-white shadow"
          style={{ left: `${markerPct}%` }}
        />
      </div>
      <div className="flex justify-between text-[11px] font-mono text-slate-500">
        <span>−1</span>
        <span>0</span>
        <span>+1</span>
      </div>
    </div>
  );
};

// ---------- Eksport av denne hjernen (seksjon 2) ----------

const ExportBrainCard: React.FC<{ bot: LabTournamentBot }> = ({ bot }) => {
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ ok: boolean; lines: string[] } | null>(null);

  let blocked: string | null = null;
  if (getBotBrainFormat(bot) !== '5x5') {
    blocked = getBotBrainFormat(bot) === '8x8' ? '8×8-hjerner eksporteres fra Eksport-fanen (egne seksjoner for 8M og 8MV2).' : '6×6-hjerner kan ikke eksporteres ennå.';
  } else if (getBotSearchDepth(bot) > 0) {
    blocked = 'D1 eksporteres når AvaChess støtter D1';
  } else if (getRegisteredRating(bot, '5x5') === null) {
    blocked = `Krever minst ${MIN_RATING_GAMES} ratingpartier på 5×5`;
  }

  const handleExport = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await buildSingleBrainFile(bot);
      if (result.errors.length > 0) {
        setMessage({ ok: false, lines: result.errors });
        return;
      }
      downloadTextFile(result.filename, result.text);
      setMessage({ ok: true, lines: [`Lastet ned ${result.filename}. Alle kontroller bestått.`] });
    } catch (e) {
      setMessage({
        ok: false,
        lines: [`Uventet feil under eksport: ${e instanceof Error ? e.message : String(e)}`],
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <button
          type="button"
          onClick={handleExport}
          disabled={!!blocked || busy}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
            !blocked && !busy
              ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer'
              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
          }`}
        >
          <Download className="w-4 h-4" />
          <span>{busy ? 'Lager fil …' : 'Eksporter denne hjernen'}</span>
        </button>
        {blocked && <span className="text-xs text-slate-500">{blocked}</span>}
      </div>
      {message && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            message.ok
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-300'
          }`}
        >
          {!message.ok && <p className="font-bold mb-1">Filen ble ikke lastet ned. Kontrollene feilet:</p>}
          <ul className="list-disc pl-5 flex flex-col gap-0.5">
            {message.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

// ---------- Hovedkomponent ----------

export const LabBotDetailView: React.FC<LabBotDetailViewProps> = ({
  bot,
  onBack,
  onCreateDepthVariant,
  existingDepthVariant,
  onOpenBot,
  allBots,
}) => {
  // Bekreftelse vises på siden (ikke window.confirm, som nettleserpanelet i appen ikke viser).
  const [confirmingDepthVariant, setConfirmingDepthVariant] = React.useState(false);
  React.useEffect(() => {
    setConfirmingDepthVariant(false);
  }, [bot.id]);
  const handleCreateDepthVariant = () => {
    if (!onCreateDepthVariant) return;
    setConfirmingDepthVariant(false);
    onCreateDepthVariant(bot, 1);
  };

  const analysis = React.useMemo(() => {
    // 5×5-analysen (335 inndata) gjelder ikke 6×6- eller 8×8-hjerner
    if (getBotBrainFormat(bot) !== '5x5') return null;
    const params = bot.weights?.params;
    if (!params || params.length !== TOTAL_PARAMS) return null;
    return {
      layers: computeLayerStats(params),
      totalL2: computeTotalL2(params),
      allZero: isAllZero(params),
      importance: computeInputImportance(params),
      startValue: evaluateStartPosition(params),
    };
  }, [bot]);

  const weightLength = bot.weights?.params?.length ?? 0;
  const sourceLabel = SOURCE_LABEL[bot.source];
  const typeLabel = bot.isTournamentTrainedVariant
    ? `${sourceLabel} · variant #${bot.variantNumber} av 5M${bot.parentGenerationIndex}`
    : sourceLabel;

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-5 py-2 animate-in fade-in duration-200">
      {/* Topplinje */}
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={onBack}
          className="self-start px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
        >
          ← Tilbake til Treningsbotter
        </button>
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="px-2.5 py-1 rounded-lg font-bold text-slate-950 font-mono"
              style={{ backgroundColor: bot.colorHex }}
            >
              {formatBotDisplayTag(bot)}
            </span>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">{displayBotName(bot.name)}</h1>
          </div>
          <div className="text-xs text-slate-400 font-mono">{bot.modelVersionId}</div>
        </div>
      </div>

      {/* 1. Hvem botten er */}
      <Section title="1. Hvem botten er">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <InfoTile label="Bot-ID" value={bot.id} mono />
          <InfoTile label="M-nummer" value={displayBotTag(bot.mTag)} mono />
          <InfoTile label="Generasjon" value={nb(bot.generationIndex)} mono />
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3.5 py-3 min-w-0 sm:col-span-2 lg:col-span-3">
            <div className="text-[11px] uppercase text-slate-500 tracking-wide">Dybde (D)</div>
            <div className="text-sm font-semibold text-white mt-0.5 break-words font-mono">
              {getBotSearchDepth(bot) === 0
                ? 'D0 – ser bare sitt eget trekk'
                : `${formatBotDepthTag(bot)} – ser også motpartens svar`}
            </div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              D er som lyset som bestemmer hvor langt botten ser i mørket. D0: prøver hvert av sine egne
              trekk og vurderer stillingen som oppstår. D1: sjekker i tillegg alle svarene motparten kan
              gi, og velger trekket der motpartens beste svar gjør minst skade. D-tallet er en del av
              botten: samme hjerne med en annen D er en egen bot med egen rating.
            </p>
            {getBotSearchDepth(bot) === 0 && onCreateDepthVariant && (
              <div className="mt-3">
                {getBotBrainFormat(bot) === '6x6' && (
                  <p className="text-xs text-slate-400 mb-2">D1 er bare spillbar på 8×8.</p>
                )}
                {existingDepthVariant ? (
                  <button
                    type="button"
                    onClick={() => onOpenBot?.(existingDepthVariant.id)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                  >
                    Åpne {formatBotDisplayTag(existingDepthVariant)}
                  </button>
                ) : confirmingDepthVariant ? (
                  <div className="flex flex-col gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 p-3">
                    <p className="text-xs text-sky-100 leading-relaxed">
                      Lage {displayBotTag(bot.mTag)}-D1? Den får samme hjerne (vekter) som {displayBotTag(bot.mTag)}-D0, ser ett
                      halvtrekk lenger, og starter uten rating («Ikke målt»). {displayBotTag(bot.mTag)}-D0 endres ikke.
                      {getBotBrainFormat(bot) === '6x6' && ' D1 er bare spillbar på 8×8.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleCreateDepthVariant}
                        className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                      >
                        Ja, lag {displayBotTag(bot.mTag)}-D1
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDepthVariant(false)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                      >
                        Avbryt
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingDepthVariant(true)}
                    className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                  >
                    Lag D1-versjon
                  </button>
                )}
              </div>
            )}
          </div>
          <InfoTile label="Modellversjon" value={bot.modelVersionId} mono />
          <InfoTile label="Type" value={typeLabel} />
          <InfoTile label="Laget" value={formatCreated(bot.createdAtIso)} />
          <InfoTile label="Kontrollsum for vektene" value={String(bot.weightsChecksum)} mono />
          <InfoTile
            label="Farge"
            value={
              <span className="flex items-center gap-2">
                <span
                  className="inline-block w-4 h-4 rounded border border-slate-700"
                  style={{ backgroundColor: bot.colorHex }}
                />
                <span className="font-mono">{bot.colorHex}</span>
              </span>
            }
          />
        </div>
      </Section>

      {/* 2. Rating */}
      <Section title="2. Rating per brettformat">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {RATING_BOARD_FORMATS.map((fmt) => (
            <RatingCard key={fmt} bot={bot} fmt={fmt} allBots={allBots ?? [bot]} />
          ))}
        </div>
        <ExportBrainCard key={bot.id} bot={bot} />
        <p className="text-xs text-slate-500 italic leading-relaxed">
          Ingen rating er bekreftet ennå etter de nye ratingreglene (fryste botter, barnebotter fast på
          100). Hver brettstørrelse har sin egen skala.
        </p>
      </Section>

      {/* 3. Treningen */}
      <Section title="3. Treningen">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <InfoTile label="Treningspartier" value={nb(bot.trainingGames)} mono />
          <InfoTile label="Avgjorte partier" value={nb(bot.decidedGames)} mono />
          <InfoTile label="Treningssteg" value={nb(bot.optimizerSteps)} mono />
          <InfoTile label="Treningstid" value={formatDuration(bot.trainingMs)} mono />
          <InfoTile label="Slo referanse" value={displayBotTag(bot.defeatedRefId ?? '') || 'Startanker (5M0)'} />
          <InfoTile
            label="Seiersandel da den kvalifiserte"
            value={bot.qualifyingWinRate !== null ? `${nb(bot.qualifyingWinRate * 100, 1)} %` : '–'}
            mono
          />
          <InfoTile label="Kontrolloppgaver løst" value={`${nb(bot.holdOutProbeScore * 100, 1)} %`} mono />
        </div>
        <p className="text-xs text-slate-500 italic">
          Dette viser treningsfremgang, ikke rating. Ratingen måles bare i ratingturneringer.
        </p>
      </Section>

      {/* 4. Hjernen */}
      <Section title="4. Under panseret: hjernen">
        {getBotBrainFormat(bot) !== '5x5' ? (
          <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl p-4 text-sm text-sky-200 leading-relaxed">
            {getBotBrainFormat(bot) === '8x8'
              ? '8×8-hjerne (842 inntak). Detaljert hjerneinspeksjon finnes foreløpig bare for 5×5-hjernen.'
              : '6×6-hjerne (478 inntak). Detaljert hjerneinspeksjon finnes foreløpig bare for 5×5-hjernen.'}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <SubTitle>4a Nettverket</SubTitle>
            <NetworkDiagram />
          </div>
        )}

        {getBotBrainFormat(bot) === '5x5' && !analysis && (
          <div className="bg-rose-950/40 border border-rose-500/40 rounded-xl p-4 text-sm text-rose-200">
            Vektene mangler eller har feil lengde ({nb(weightLength)} av {nb(TOTAL_PARAMS)}).
          </div>
        )}

        {getBotBrainFormat(bot) === '5x5' && analysis && (
          <>
            <div className="flex flex-col gap-2">
              <SubTitle>4b Hva botten ser (335 inndata)</SubTitle>
              <InputTable importance={analysis.importance} />
            </div>

            <div className="flex flex-col gap-2">
              <SubTitle>4c Hvordan den velger trekk ({formatBotDepthTag(bot)})</SubTitle>
              {getBotSearchDepth(bot) === 0 ? (
                <ul className="list-disc pl-5 text-sm text-slate-300 flex flex-col gap-1.5 leading-relaxed">
                  <li>Prøver hvert lovlige trekk og ser bare ett halvtrekk frem.</li>
                  <li>Sjakk matt i ett får alltid høyest poeng.</li>
                  <li>Remis gir 0.</li>
                  <li>
                    Ellers brukes hjernens vurdering av stillingen etterpå, sett fra motstanderens side
                    (−V).
                  </li>
                  <li>Litt tilfeldig støy (±0,015) skiller like gode trekk.</li>
                  <li>Lik verdi avgjøres tilfeldig.</li>
                </ul>
              ) : (
                <ul className="list-disc pl-5 text-sm text-slate-300 flex flex-col gap-1.5 leading-relaxed">
                  <li>Prøver hvert lovlige trekk.</li>
                  <li>Sjakk matt i ett tas alltid.</li>
                  <li>
                    For hvert av sine trekk sjekker den alle svarene motparten kan gi (ett halvtrekk til).
                  </li>
                  <li>
                    Trekket får verdien av motpartens beste svar: matt mot botten gir −1, remis 0, ellers
                    hjernens vurdering av stillingen.
                  </li>
                  <li>Velger trekket der motpartens beste svar gjør minst skade.</li>
                  <li>Litt tilfeldig støy (±0,015) skiller like gode trekk.</li>
                  <li>Lik verdi avgjøres tilfeldig.</li>
                </ul>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <SubTitle>4d Vektene i tall</SubTitle>
              {analysis.allZero ? (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 text-sm text-emerald-300">
                  Alle vekter er 0 – botten har ingen hjerne og spiller tilfeldig med matt i ett.
                </div>
              ) : (
                <WeightsTable
                  layers={analysis.layers}
                  totalL2={analysis.totalL2}
                  storedL2={bot.weightNormL2}
                />
              )}
            </div>

            <div className="flex flex-col gap-2">
              <SubTitle>4e Varmekart: hva hjernen bryr seg om på brettet</SubTitle>
              <PieceHeatmap importance={analysis.importance} />
              <p className="text-xs text-slate-400 leading-relaxed">
                Sterkere grønn = første lag i nettverket har større vekter knyttet til at denne brikken
                står på denne ruten. Det viser hva hjernen legger merke til, ikke om det er bra eller
                dårlig.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <SubTitle>4f Startstillingen</SubTitle>
              <StartPosition value={analysis.startValue} />
            </div>
          </>
        )}
      </Section>
    </div>
  );
};
