import React, { useState, useMemo } from 'react';
import {
  History,
  Trophy,
  Bot,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  CheckCircle,
  Calculator,
  Gauge,
} from 'lucide-react';
import { ChessMoveRecord, PieceType, TIME_CONTROL_PRESETS } from '../types/chess';
import { MatchStats } from './Scoreboard';
import {
  BotProfile,
  CHESS_FORMAT_CATEGORIES,
  FIDE_K_FACTORS,
  FormatMetadata,
  PlayerFormatRatings,
  calculateFideElo,
  getBotDifficultyInfo,
  getSkillRankForElo,
} from '../types/bot';
import { BotEmotion, BotEmotionData } from '../types/emotion';
import { BotMoodIcon } from './BotMoodIcon';
import { ChessPiece } from './ChessPieces';
import { displayBotName } from '../neuralLab/botDisplayName';

interface GameSidePanelProps {
  // Move History props
  moveHistory: ChessMoveRecord[];
  capturedWhite: PieceType[];
  capturedBlack: PieceType[];
  materialDifference: number;
  // Stats & Format ELO props
  stats: MatchStats;
  onResetStats: () => void;
  playerRatings: PlayerFormatRatings;
  activeFormat: FormatMetadata;
  onResetFormatRatings?: () => void;
  // Bot props
  activeBot: BotProfile;
  isBotThinking: boolean;
  emotion: BotEmotion;
  emotionData: BotEmotionData;
  onOpenBots: () => void;
  onOpenProfile: (id: string) => void;
  // Collapse toggle
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

type TabType = 'moves' | 'stats' | 'bot';

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `${delta}`;
  return '±0';
}

export const GameSidePanel: React.FC<GameSidePanelProps> = ({
  moveHistory,
  capturedWhite,
  capturedBlack,
  materialDifference,
  stats,
  onResetStats,
  playerRatings,
  activeFormat,
  onResetFormatRatings,
  activeBot,
  isBotThinking,
  emotion,
  emotionData,
  onOpenBots,
  onOpenProfile,
  isCollapsed,
  onToggleCollapse,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('moves');
  const [showRulesDetails, setShowRulesDetails] = useState<boolean>(false);
  const [showAllTimeControlElos, setShowAllTimeControlElos] = useState<boolean>(false);

  // Interactive FIDE ELO Calculator state in Side Panel
  const activeBotElo = useMemo(() => getBotDifficultyInfo(activeBot).eloRating, [activeBot]);
  const currentFormatElo =
    playerRatings.categories[activeFormat.category]?.elo ?? 800;

  const [calcPlayerElo, setCalcPlayerElo] = useState<number>(currentFormatElo);
  const [calcOpponentElo, setCalcOpponentElo] = useState<number>(activeBotElo);
  const [calcKFactor, setCalcKFactor] = useState<number>(activeFormat.defaultKFactor);
  const [calcOutcome, setCalcOutcome] = useState<'w' | 'draw' | 'b'>('w');

  const fideCalcResult = useMemo(() => {
    return calculateFideElo(calcPlayerElo, calcOpponentElo, calcOutcome, calcKFactor, true);
  }, [calcPlayerElo, calcOpponentElo, calcOutcome, calcKFactor]);

  // If collapsed, render an elegant vertical collapsed state with quick trigger
  if (isCollapsed) {
    return (
      <div className="flex flex-col items-center">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-2 px-3.5 py-2.5 bg-slate-900/90 hover:bg-slate-850 text-slate-300 hover:text-white rounded-2xl border border-slate-800 shadow-xl transition-all cursor-pointer group"
          title="Åpne infopanel (Trekkhistorikk, ELO-kalkulator og botdetaljer)"
        >
          <PanelRightOpen className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform" />
          <span className="text-xs font-semibold">Vis infopanel</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400 font-mono">
            {moveHistory.length} runder
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="w-full bg-slate-900/90 border border-slate-800 rounded-2xl shadow-xl flex flex-col overflow-hidden transition-all duration-200">
      {/* Panel Top Bar: Tab Switcher + Collapse Action */}
      <div className="flex items-center justify-between p-2.5 bg-slate-950/60 border-b border-slate-800">
        <div className="flex items-center gap-1 p-0.5 bg-slate-900 rounded-xl border border-slate-800/80">
          <button
            type="button"
            onClick={() => setActiveTab('moves')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'moves'
                ? 'bg-amber-400 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Trekk</span>
            {moveHistory.length > 0 && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                  activeTab === 'moves'
                    ? 'bg-slate-950/20 text-slate-950 font-bold'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {moveHistory.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setCalcPlayerElo(playerRatings.categories[activeFormat.category]?.elo ?? 800);
              setCalcOpponentElo(getBotDifficultyInfo(activeBot).eloRating);
              setCalcKFactor(activeFormat.defaultKFactor);
              setActiveTab('stats');
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'stats'
                ? 'bg-amber-400 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>ELO & Statistikk</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('bot')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'bot'
                ? 'bg-amber-400 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Bot & Regler</span>
          </button>
        </div>

        {/* Collapse Button */}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="p-1.5 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          title="Skjul panel for å gi sjakkbrettet mer plass"
          aria-label="Skjul infopanel"
        >
          <PanelRightClose className="w-4 h-4" />
        </button>
      </div>

      {/* Tab 1: Trekk & Fangster */}
      {activeTab === 'moves' && (
        <div className="p-4 flex flex-col gap-3">
          {/* Material & Captures Summary */}
          <div className="space-y-2">
            {/* White's captured black pieces */}
            <div className="flex items-center justify-between text-xs py-1.5 px-2.5 bg-slate-800/40 rounded-xl border border-slate-800/60">
              <div className="flex items-center gap-1 min-h-[22px] flex-wrap">
                <span className="text-[11px] text-slate-400 font-medium mr-1">Hvits fangster:</span>
                {capturedWhite.length > 0 ? (
                  capturedWhite.map((type, i) => (
                    <div key={i} className="w-4 h-4 shrink-0">
                      <ChessPiece type={type} color="b" />
                    </div>
                  ))
                ) : (
                  <span className="text-[11px] text-slate-500 italic">Ingen</span>
                )}
              </div>
              {materialDifference > 0 && (
                <span className="text-[11px] font-bold text-emerald-400 font-mono shrink-0 ml-2">
                  +{materialDifference}
                </span>
              )}
            </div>

            {/* Black's captured white pieces */}
            <div className="flex items-center justify-between text-xs py-1.5 px-2.5 bg-slate-800/40 rounded-xl border border-slate-800/60">
              <div className="flex items-center gap-1 min-h-[22px] flex-wrap">
                <span className="text-[11px] text-slate-400 font-medium mr-1">Svarts fangster:</span>
                {capturedBlack.length > 0 ? (
                  capturedBlack.map((type, i) => (
                    <div key={i} className="w-4 h-4 shrink-0">
                      <ChessPiece type={type} color="w" />
                    </div>
                  ))
                ) : (
                  <span className="text-[11px] text-slate-500 italic">Ingen</span>
                )}
              </div>
              {materialDifference < 0 && (
                <span className="text-[11px] font-bold text-amber-400 font-mono shrink-0 ml-2">
                  +{Math.abs(materialDifference)}
                </span>
              )}
            </div>
          </div>

          {/* Moves Table */}
          <div className="h-[240px] overflow-y-auto pr-1 space-y-1 font-mono text-xs select-text scrollbar-thin scrollbar-thumb-slate-700">
            {moveHistory.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-slate-500 text-xs text-center px-4">
                <p>Ingen trekk utført ennå.</p>
                <p className="mt-1 text-[11px] text-slate-600">Gjør ditt første trekk med hvit på brettet.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-[11px] text-slate-500 border-b border-slate-800/60">
                    <th className="py-1 px-2 font-normal w-10">#</th>
                    <th className="py-1 px-2 font-normal">Hvit</th>
                    <th className="py-1 px-2 font-normal">Svart</th>
                  </tr>
                </thead>
                <tbody>
                  {moveHistory.map((record) => (
                    <tr
                      key={record.moveNumber}
                      className="border-b border-slate-800/30 hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-1 px-2 text-slate-500 font-mono text-[11px]">
                        {record.moveNumber}.
                      </td>
                      <td className="py-1 px-2 text-slate-200 font-semibold">{record.white?.san || '—'}</td>
                      <td className="py-1 px-2 text-slate-300 font-semibold">{record.black?.san || '...'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: ELO-rating på de ulike formatene, FIDE ELO-kalkulator & Kampstatistikk */}
      {activeTab === 'stats' && (
        <div className="p-4 flex flex-col gap-3.5 max-h-[460px] overflow-y-auto scrollbar-thin scrollbar-thumb-slate-700">
          {/* Section 1: Brukerens ELO-rating på de ulike formatene */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-amber-400" />
                <span>Dine ELO-ratinger per format</span>
              </span>
              {onResetFormatRatings && (
                <button
                  type="button"
                  onClick={onResetFormatRatings}
                  className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
                  title="Tilbakestill alle format-ratinger til 800 ELO"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Nullstill ELO</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {CHESS_FORMAT_CATEGORIES.map((fmt) => {
                const rec = playerRatings.categories[fmt.id];
                const isCurrent = activeFormat.category === fmt.id;
                const rank = getSkillRankForElo(rec.elo);
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => {
                      setCalcPlayerElo(rec.elo);
                      setCalcKFactor(fmt.defaultKFactor);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      isCurrent
                        ? 'bg-amber-400/15 border-amber-400/60 ring-1 ring-amber-400/20'
                        : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                    }`}
                    title={`Klikk for å laste ${fmt.label} (${rec.elo} ELO) inn i kalkulatoren`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold text-slate-300 truncate">
                        {fmt.shortLabel}
                      </span>
                      {isCurrent && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-base font-black font-mono text-white tabular-nums mt-0.5">
                      {rec.elo}
                    </div>
                    <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 mt-0.5">
                      <span className="truncate">{rank.title}</span>
                      {rec.lastDelta !== 0 && (
                        <span
                          className={
                            rec.lastDelta > 0
                              ? 'text-emerald-400 font-bold'
                              : 'text-rose-400 font-bold'
                          }
                        >
                          {formatSignedDelta(rec.lastDelta)}
                        </span>
                      )}
                    </div>
                    <div className="text-[9px] text-slate-500 mt-0.5 font-mono">
                      {rec.gamesPlayed} partier ({rec.wins}S/{rec.draws}R/{rec.losses}T)
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Expandable per-time-control ELO table */}
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => setShowAllTimeControlElos((prev) => !prev)}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950/70 hover:bg-slate-950 border border-slate-800/80 text-[11px] text-slate-300 font-semibold transition-colors cursor-pointer"
              >
                <span>
                  Aktivt format nå: <strong className="text-amber-300">{activeFormat.description}</strong> (
                  {playerRatings.byTimeControl[activeFormat.formatKey]?.elo ?? 800} ELO)
                </span>
                <span className="flex items-center gap-1 text-[10px] text-amber-400">
                  {showAllTimeControlElos ? 'Skjul tider' : 'Alle tidskontroller'}
                  {showAllTimeControlElos ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {showAllTimeControlElos && (
                <div className="mt-1.5 p-2.5 rounded-xl bg-slate-950 border border-slate-800 grid grid-cols-3 gap-1.5 text-[10px]">
                  <div
                    className={`p-1.5 rounded-lg border flex items-center justify-between ${
                      activeFormat.formatKey === 'untimed'
                        ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                        : 'bg-slate-900/70 border-slate-800/80 text-slate-300'
                    }`}
                  >
                    <span className="truncate">Uten klokke</span>
                    <span className="font-mono font-bold tabular-nums">
                      {playerRatings.byTimeControl.untimed?.elo ?? 800}
                    </span>
                  </div>
                  {TIME_CONTROL_PRESETS.map((preset) => {
                    const tcRec = playerRatings.byTimeControl[preset.id];
                    const isSelected = activeFormat.formatKey === preset.id;
                    return (
                      <div
                        key={preset.id}
                        className={`p-1.5 rounded-lg border flex items-center justify-between ${
                          isSelected
                            ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                            : 'bg-slate-900/70 border-slate-800/80 text-slate-300'
                        }`}
                      >
                        <span className="truncate font-mono">{preset.label}</span>
                        <span className="font-mono font-bold tabular-nums">
                          {tcRec?.elo ?? 800}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Offisiell FIDE ELO-kalkulator */}
          <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Calculator className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-xs font-bold text-white">FIDE ELO-kalkulator</span>
              </div>
              <span className="text-[10px] font-mono text-slate-400">
                W_e = 1 / (1 + 10^(D/400))
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                  Din ELO-rating
                </label>
                <input
                  type="number"
                  min={100}
                  max={3000}
                  value={calcPlayerElo}
                  onChange={(e) => setCalcPlayerElo(Number(e.target.value) || 800)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-400 mb-1">
                  Motstanders ELO ({displayBotName(activeBot.name)}: {activeBotElo})
                </label>
                <input
                  type="number"
                  min={100}
                  max={3000}
                  value={calcOpponentElo}
                  onChange={(e) => setCalcOpponentElo(Number(e.target.value) || 800)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* K-factor selector */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                <span className="font-semibold">Utviklingskoeffisient (K-faktor):</span>
                <span>Forventet score: <strong className="text-amber-300 font-mono">{fideCalcResult.expectedScorePercent}%</strong></span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {FIDE_K_FACTORS.map((kf) => (
                  <button
                    key={kf.k}
                    type="button"
                    onClick={() => setCalcKFactor(kf.k)}
                    className={`py-1 px-1.5 rounded-lg border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                      calcKFactor === kf.k
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                    title={kf.description}
                  >
                    K={kf.k}
                  </button>
                ))}
              </div>
            </div>

            {/* 3 Outcome Result Cards */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setCalcOutcome('w')}
                className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                  calcOutcome === 'w'
                    ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                    : 'bg-slate-900/90 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-[10px] font-bold uppercase">Seier (1.0)</div>
                <div className="text-xs font-black font-mono text-emerald-400 mt-0.5 tabular-nums">
                  {formatSignedDelta(fideCalcResult.winDeltaPreview)} ELO
                </div>
                <div className="text-[9px] font-mono text-slate-400">
                  → {fideCalcResult.previousElo + fideCalcResult.winDeltaPreview}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCalcOutcome('draw')}
                className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                  calcOutcome === 'draw'
                    ? 'bg-amber-400/20 border-amber-400/70 text-amber-200'
                    : 'bg-slate-900/90 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-[10px] font-bold uppercase">Remis (0.5)</div>
                <div className="text-xs font-black font-mono text-amber-300 mt-0.5 tabular-nums">
                  {formatSignedDelta(fideCalcResult.drawDeltaPreview)} ELO
                </div>
                <div className="text-[9px] font-mono text-slate-400">
                  → {fideCalcResult.previousElo + fideCalcResult.drawDeltaPreview}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCalcOutcome('b')}
                className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                  calcOutcome === 'b'
                    ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
                    : 'bg-slate-900/90 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-[10px] font-bold uppercase">Tap (0.0)</div>
                <div className="text-xs font-black font-mono text-rose-400 mt-0.5 tabular-nums">
                  {formatSignedDelta(fideCalcResult.lossDeltaPreview)} ELO
                </div>
                <div className="text-[9px] font-mono text-slate-400">
                  → {Math.max(100, fideCalcResult.previousElo + fideCalcResult.lossDeltaPreview)}
                </div>
              </button>
            </div>

            {fideCalcResult.isDiffCapped && (
              <div className="text-[10px] text-amber-300/90 bg-amber-400/10 border border-amber-400/25 rounded-lg px-2 py-1 font-mono">
                FIDE 400-poengsregel aktiv: Faktisk forskjell ({Math.abs(fideCalcResult.rawRatingDiff)}p) begrenses til 400p i utregningen.
              </div>
            )}
          </div>

          {/* Section 3: Kampstatistikk */}
          <div className="space-y-2 pt-1 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                <span>Kampstatistikk mot {displayBotName(activeBot.name)}</span>
              </span>
              {stats.total > 0 && (
                <button
                  type="button"
                  onClick={onResetStats}
                  className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Nullstill</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                <span className="text-[10px] font-semibold text-emerald-400 block uppercase">Seire</span>
                <span className="text-base font-bold text-emerald-300 font-mono tabular-nums">
                  {stats.wins}
                </span>
              </div>

              <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
                <span className="text-[10px] font-semibold text-rose-400 block uppercase">Tap</span>
                <span className="text-base font-bold text-rose-300 font-mono tabular-nums">
                  {stats.losses}
                </span>
              </div>

              <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
                <span className="text-[10px] font-semibold text-amber-400 block uppercase">Remis</span>
                <span className="text-base font-bold text-amber-300 font-mono tabular-nums">
                  {stats.draws}
                </span>
              </div>

              <div className="p-2 rounded-xl bg-slate-800/60 border border-slate-700/60">
                <span className="text-[10px] font-semibold text-slate-400 block uppercase">Totalt</span>
                <span className="text-base font-bold text-slate-200 font-mono tabular-nums">
                  {stats.total}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Bot & Regler */}
      {activeTab === 'bot' && (
        <div className="p-4 flex flex-col gap-3">
          {/* Bot Card Mini Profile */}
          <div className="p-3 bg-slate-850/80 rounded-xl border border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <BotMoodIcon emotion={emotion} color={activeBot.avatarColor} className="w-6 h-6" />
                <div>
                  <h4 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                    {displayBotName(activeBot.name)}
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-400/10 text-amber-400 border border-amber-400/20">
                      {activeBot.version}
                    </span>
                  </h4>
                  <p className="text-[11px] text-slate-400">{activeBot.personality}</p>
                </div>
              </div>

              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${emotionData.badgeClass}`}>
                {emotionData.label}
              </span>
            </div>

            <p className="text-xs text-slate-300 italic mb-2.5">«{emotionData.speechText}»</p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenBots}
                className="flex-1 py-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5 text-amber-400" />
                <span>Bytt motstander</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenProfile(activeBot.id)}
                className="py-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors cursor-pointer"
                title="Se botens profil og treningsplan"
              >
                Profil
              </button>
            </div>
          </div>

          {/* FIDE Rule Engine info */}
          <div className="p-3 bg-slate-850/50 rounded-xl border border-slate-800/80 text-xs">
            <div
              className="flex items-center justify-between cursor-pointer select-none"
              onClick={() => setShowRulesDetails((prev) => !prev)}
            >
              <span className="font-bold text-slate-200 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Offisiell FIDE-regelmotor
              </span>
              <button
                type="button"
                className="text-[11px] text-amber-400 flex items-center gap-1"
                aria-label="Utvid eller skjul regler"
              >
                {showRulesDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
              Fullverdig FIDE-motor med støtte for rokade, en passant, bondeforvandling, sjakk og sjakkmatt.
            </p>

            {showRulesDetails && (
              <div className="mt-2.5 pt-2.5 border-t border-slate-800 text-[11px] text-slate-400 space-y-1.5 animate-in fade-in duration-150">
                <div className="flex items-start gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>Rokade:</strong> Flytt kongen to felt mot tårnet.</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>En passant:</strong> Slag i forbifarten ved bondeutfall.</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>Bondeforvandling:</strong> Velg dronning, tårn, løper eller springer.</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>Remis:</strong> Patt, utilstrekkelig materiell og stillingsgjentakelse.</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
