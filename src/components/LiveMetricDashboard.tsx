import React, { useState } from 'react';
import {
  BarChart3,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  LiveValueDistributionSnapshot,
  ValueHistogramBin,
} from '../neuralLab/trainerCore';

export interface LiveMetricDashboardProps {
  snapshot: LiveValueDistributionSnapshot;
  perspective: 'candidate' | 'mover';
  onChangePerspective: (p: 'candidate' | 'mover') => void;
  phaseFilter: 'all' | 'opening' | 'middlegame' | 'endgame';
  onChangePhaseFilter: (f: 'all' | 'opening' | 'middlegame' | 'endgame') => void;
  onRefreshSample: () => void;
  candidateModelLabel: string;
  activeReferenceId: string;
  optimizerSteps: number;
  lastHuberLoss: number;
  lastTdError: number;
  isRunning: boolean;
}

export const LiveMetricDashboard: React.FC<LiveMetricDashboardProps> = ({
  snapshot,
  perspective,
  onChangePerspective,
  phaseFilter,
  onChangePhaseFilter,
  onRefreshSample,
  candidateModelLabel,
  activeReferenceId,
  optimizerSteps,
  lastHuberLoss,
  lastTdError,
  isRunning,
}) => {
  const [showTargetOverlay, setShowTargetOverlay] = useState<boolean>(true);
  const [showM0BaselineOverlay, setShowM0BaselineOverlay] = useState<boolean>(true);
  const [selectedBinIndex, setSelectedBinIndex] = useState<number | null>(null);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  const bins = snapshot.bins;
  const maxFraction = Math.max(
    0.12,
    ...bins.map((b) =>
      Math.max(
        b.fraction,
        showTargetOverlay ? b.targetFraction : 0,
        showM0BaselineOverlay ? b.m0BaselineFraction : 0
      )
    )
  );

  const inspectedBin: ValueHistogramBin | null =
    selectedBinIndex !== null && bins[selectedBinIndex] ? bins[selectedBinIndex] : null;

  const spreadRatio =
    snapshot.m0BaselineStdDev > 1e-5
      ? snapshot.stdDev / snapshot.m0BaselineStdDev
      : 1.0;

  return (
    <div className="bg-[#111726]/95 border border-sky-500/30 rounded-2xl p-4 sm:p-5 shadow-2xl space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/40 text-sky-300 text-[11px] font-mono uppercase tracking-wider font-bold">
              <BarChart3 className="w-3.5 h-3.5 text-sky-400" />
              <span>Live Metric Dashboard</span>
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-mono">
              Vindu: Siste {snapshot.windowSize} / {snapshot.windowCapacity} stillinger
              {phaseFilter !== 'all' ? ` (${snapshot.filteredCount} i valgt fase)` : ''}
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-purple-500/15 border border-purple-400/30 text-purple-300 text-[11px] font-mono">
              Selvlærte stillinger: {snapshot.selfPlayPositionsCount.toLocaleString('nb-NO')}
            </span>
            {snapshot.isPreTrainingBaseline && (
              <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-mono">
                Startprofil ved steg 0 (5M0) — oppdateres direkte ved treningsstart
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-white">
              Sanntids-histogram over Verdifunksjonen V(s) ∈ [−1.0, +1.0] (Siste 1000 stillinger)
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Viser hvordan kandidatens verdinettverk (<code className="text-emerald-300">{candidateModelLabel}</code>{' '}
            mot <code className="text-sky-300">{activeReferenceId}</code>) fordeler sine
            stillingsvurderinger utover bare seiersandel: fra smal startklynge rundt{' '}
            <code className="text-slate-300">0.00</code> til polarisert verdidifferensiering mellom
            tap (<code className="text-rose-300">−1</code>), remis (<code className="text-amber-300">0</code>)
            og seier (<code className="text-emerald-300">+1</code>).
          </p>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Perspective Toggle */}
          <div className="flex items-center bg-slate-900 p-1 rounded-xl border border-white/10 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => onChangePerspective('candidate')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                perspective === 'candidate'
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
              title="Viser V(s) med fortegn fra den lærende kandidatens perspektiv (+1 = kandidaten vinner, -1 = kandidaten taper)"
            >
              Kandidat-perspektiv V_kand(s)
            </button>
            <button
              type="button"
              onClick={() => onChangePerspective('mover')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                perspective === 'mover'
                  ? 'bg-sky-500 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
              title="Viser rå nettverksutgang V(s) fra spilleren som er i trekket sitt perspektiv"
            >
              Spiller i trekket V(s)
            </button>
          </div>

          <button
            type="button"
            onClick={onRefreshSample}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-medium transition cursor-pointer"
            title="Re-evaluer 1000 representative 5×5-stillinger med nåværende nettverksvekter uten å endre treningstilstand"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${isRunning ? 'animate-spin' : ''}`} />
            <span>Re-evaluer 1000 stillinger</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCollapsed((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-xs cursor-pointer"
          >
            {isCollapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Vis</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Minimer</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <>
          {/* Filter & Overlay Sub-Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs">
            {/* Phase Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-400 font-mono text-[11px] mr-1">Partifase (siste 1000):</span>
              {(
                [
                  {
                    id: 'all',
                    label: `Alle (${snapshot.windowSize})`,
                  },
                  {
                    id: 'opening',
                    label: `Åpning ply ≤ 12 (${snapshot.phaseCounts.opening})`,
                  },
                  {
                    id: 'middlegame',
                    label: `Midtspill ply 13–36 (${snapshot.phaseCounts.middlegame})`,
                  },
                  {
                    id: 'endgame',
                    label: `Sluttspill ply 37+ (${snapshot.phaseCounts.endgame})`,
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangePhaseFilter(item.id)}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] border transition cursor-pointer ${
                    phaseFilter === item.id
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-bold'
                      : 'bg-slate-900/80 border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Overlay Toggles */}
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-white/10 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showTargetOverlay}
                  onChange={(e) => setShowTargetOverlay(e.target.checked)}
                  className="rounded border-white/20"
                />
                <span className="w-2.5 h-0.5 bg-sky-300 inline-block" />
                <span>Målnettverk V_target(s)</span>
              </label>

              <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-white/10 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showM0BaselineOverlay}
                  onChange={(e) => setShowM0BaselineOverlay(e.target.checked)}
                  className="rounded border-white/20"
                />
                <span className="w-2.5 h-0.5 border-b border-dashed border-amber-300 inline-block" />
                <span>5M0-startfordeling (steg 0)</span>
              </label>
            </div>
          </div>

          {/* Main Grid: Left (8 cols) SVG Histogram + Bin Inspector | Right (4 cols) Learning Stage & Distribution KPIs */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left 8 Cols: Real-Time 20-Bin SVG Histogram */}
            <div className="lg:col-span-8 bg-slate-950/90 border border-white/10 rounded-xl p-3.5 flex flex-col justify-between space-y-3">
              <div className="w-full h-[255px] relative">
                {(() => {
                  const W = 760;
                  const H = 240;
                  const padL = 46;
                  const padR = 20;
                  const padT = 24;
                  const padB = 38;
                  const plotW = W - padL - padR;
                  const plotH = H - padT - padB;

                  const valToX = (v: number) =>
                    padL + ((Math.max(-1, Math.min(1, v)) + 1.0) / 2.0) * plotW;
                  const fracToY = (f: number) =>
                    padT + (1.0 - Math.max(0, Math.min(1, f / maxFraction))) * plotH;

                  const zeroX = valToX(0.0);
                  const meanX = valToX(snapshot.mean);
                  const medianX = valToX(snapshot.median);
                  const lossBoundaryX = valToX(-0.2);
                  const winBoundaryX = valToX(0.2);

                  const binWidthPx = plotW / bins.length;

                  // Polyline points for Target Network overlay
                  const targetPoints = bins
                    .map((b, i) => {
                      const cx = padL + (i + 0.5) * binWidthPx;
                      const cy = fracToY(b.targetFraction);
                      return `${cx},${cy}`;
                    })
                    .join(' ');

                  // Polyline points for M0 Baseline overlay
                  const m0Points = bins
                    .map((b, i) => {
                      const cx = padL + (i + 0.5) * binWidthPx;
                      const cy = fracToY(b.m0BaselineFraction);
                      return `${cx},${cy}`;
                    })
                    .join(' ');

                  const yGridTicks = [0, 0.25, 0.5, 0.75, 1.0].map((t) => t * maxFraction);

                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible">
                      {/* Background Semantic Zones */}
                      <rect
                        x={padL}
                        y={padT}
                        width={lossBoundaryX - padL}
                        height={plotH}
                        fill="rgba(244, 63, 94, 0.04)"
                      />
                      <rect
                        x={lossBoundaryX}
                        y={padT}
                        width={winBoundaryX - lossBoundaryX}
                        height={plotH}
                        fill="rgba(251, 191, 36, 0.03)"
                      />
                      <rect
                        x={winBoundaryX}
                        y={padT}
                        width={padL + plotW - winBoundaryX}
                        height={plotH}
                        fill="rgba(16, 185, 129, 0.04)"
                      />

                      {/* Zone Header Labels */}
                      <text
                        x={(padL + lossBoundaryX) / 2}
                        y={13}
                        textAnchor="middle"
                        className="text-[9px] font-mono fill-rose-400/90 font-bold"
                      >
                        TAPSSONE V(s) &lt; −0.20 ({(snapshot.lossZoneFraction * 100).toFixed(1)} %)
                      </text>
                      <text
                        x={(lossBoundaryX + winBoundaryX) / 2}
                        y={13}
                        textAnchor="middle"
                        className="text-[9px] font-mono fill-amber-300/90 font-bold"
                      >
                        NØYTRAL / REMIS ({(snapshot.neutralZoneFraction * 100).toFixed(1)} %)
                      </text>
                      <text
                        x={(winBoundaryX + padL + plotW) / 2}
                        y={13}
                        textAnchor="middle"
                        className="text-[9px] font-mono fill-emerald-400/90 font-bold"
                      >
                        VINNERSONE V(s) &gt; +0.20 ({(snapshot.winZoneFraction * 100).toFixed(1)} %)
                      </text>

                      {/* Horizontal Y-Axis Grid Lines */}
                      {yGridTicks.map((tickVal, idx) => {
                        const py = fracToY(tickVal);
                        return (
                          <g key={idx}>
                            <line
                              x1={padL}
                              y1={py}
                              x2={W - padR}
                              y2={py}
                              stroke="rgba(255,255,255,0.07)"
                              strokeWidth={1}
                            />
                            <text
                              x={padL - 6}
                              y={py + 3}
                              textAnchor="end"
                              className="text-[9px] font-mono fill-slate-500"
                            >
                              {Math.round(tickVal * 100)}%
                            </text>
                          </g>
                        );
                      })}

                      {/* Vertical Zone Dividers (-0.2, 0.0, +0.2) */}
                      <line
                        x1={lossBoundaryX}
                        y1={padT}
                        x2={lossBoundaryX}
                        y2={padT + plotH}
                        stroke="rgba(244, 63, 94, 0.25)"
                        strokeDasharray="3 3"
                      />
                      <line
                        x1={zeroX}
                        y1={padT}
                        x2={zeroX}
                        y2={padT + plotH}
                        stroke="rgba(255, 255, 255, 0.3)"
                        strokeWidth={1.2}
                        strokeDasharray="4 3"
                      />
                      <line
                        x1={winBoundaryX}
                        y1={padT}
                        x2={winBoundaryX}
                        y2={padT + plotH}
                        stroke="rgba(16, 185, 129, 0.25)"
                        strokeDasharray="3 3"
                      />

                      {/* 20 Histogram Bars */}
                      {bins.map((b, i) => {
                        const bx = padL + i * binWidthPx + 2;
                        const bw = Math.max(4, binWidthPx - 4);
                        const by = fracToY(b.fraction);
                        const bh = Math.max(1.5, padT + plotH - by);
                        const isSelected = selectedBinIndex === i;

                        let barFill = '#fbbf24'; // neutral
                        if (b.zone === 'loss') {
                          barFill = b.isSaturatedBin ? '#e11d48' : '#f43f5e';
                        } else if (b.zone === 'win') {
                          barFill = b.isSaturatedBin ? '#059669' : '#10b981';
                        }

                        return (
                          <g
                            key={b.binIndex}
                            className="cursor-pointer"
                            onMouseEnter={() => setSelectedBinIndex(i)}
                            onClick={() =>
                              setSelectedBinIndex(selectedBinIndex === i ? null : i)
                            }
                          >
                            <rect
                              x={bx}
                              y={by}
                              width={bw}
                              height={bh}
                              rx={2.5}
                              fill={barFill}
                              fillOpacity={isSelected ? 0.95 : 0.72}
                              stroke={
                                isSelected
                                  ? '#ffffff'
                                  : b.isSaturatedBin && b.fraction > 0.08
                                  ? '#facc15'
                                  : 'rgba(255,255,255,0.15)'
                              }
                              strokeWidth={isSelected ? 1.8 : 1}
                            />
                            {b.count > 0 && b.fraction >= maxFraction * 0.14 && (
                              <text
                                x={bx + bw / 2}
                                y={by - 4}
                                textAnchor="middle"
                                className="text-[8px] font-mono fill-slate-200"
                              >
                                {b.count}
                              </text>
                            )}
                            <title>
                              {`Bin ${b.label}\nOnline nettverk: ${b.count} stillinger (${(
                                b.fraction * 100
                              ).toFixed(1)} %)\nMålnettverk: ${b.targetCount} stillinger (${(
                                b.targetFraction * 100
                              ).toFixed(1)} %)\nM0-startprofil: ${(
                                b.m0BaselineFraction * 100
                              ).toFixed(1)} %\nSnitt trekkdybde: ${b.avgPly.toFixed(1)} ply`}
                            </title>
                          </g>
                        );
                      })}

                      {/* M0 Baseline Distribution Overlay (Dashed Amber Line) */}
                      {showM0BaselineOverlay && (
                        <polyline
                          fill="none"
                          stroke="#fbbf24"
                          strokeWidth={1.7}
                          strokeDasharray="4 3"
                          points={m0Points}
                          opacity={0.85}
                        />
                      )}

                      {/* Target Network V_target(s) Overlay (Smooth Sky Line) */}
                      {showTargetOverlay && (
                        <g>
                          <polyline
                            fill="none"
                            stroke="#38bdf8"
                            strokeWidth={2}
                            points={targetPoints}
                          />
                          {bins.map((b, i) => {
                            const cx = padL + (i + 0.5) * binWidthPx;
                            const cy = fracToY(b.targetFraction);
                            return (
                              <circle
                                key={`t_${i}`}
                                cx={cx}
                                cy={cy}
                                r={2.2}
                                fill="#38bdf8"
                              />
                            );
                          })}
                        </g>
                      )}

                      {/* Mean V(s) Marker Line */}
                      <line
                        x1={meanX}
                        y1={padT}
                        x2={meanX}
                        y2={padT + plotH}
                        stroke="#c084fc"
                        strokeWidth={2}
                      />
                      <rect
                        x={Math.min(W - padR - 64, Math.max(padL, meanX - 32))}
                        y={padT + 2}
                        width={64}
                        height={14}
                        rx={3}
                        fill="#1e1b4b"
                        stroke="#c084fc"
                        strokeWidth={1}
                      />
                      <text
                        x={Math.min(W - padR - 32, Math.max(padL + 32, meanX))}
                        y={padT + 11.5}
                        textAnchor="middle"
                        className="text-[8px] font-mono fill-purple-200 font-bold"
                      >
                        μ={snapshot.mean >= 0 ? `+${snapshot.mean.toFixed(2)}` : snapshot.mean.toFixed(2)}
                      </text>

                      {/* Median Marker */}
                      {Math.abs(medianX - meanX) > 10 && (
                        <line
                          x1={medianX}
                          y1={padT}
                          x2={medianX}
                          y2={padT + plotH}
                          stroke="#2dd4bf"
                          strokeWidth={1.5}
                          strokeDasharray="2 2"
                        />
                      )}

                      {/* X-Axis Tick Marks from -1.0 to +1.0 */}
                      {[-1.0, -0.8, -0.6, -0.4, -0.2, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0].map(
                        (xv) => {
                          const px = valToX(xv);
                          return (
                            <g key={xv}>
                              <line
                                x1={px}
                                y1={padT + plotH}
                                x2={px}
                                y2={padT + plotH + 4}
                                stroke="rgba(255,255,255,0.3)"
                              />
                              <text
                                x={px}
                                y={padT + plotH + 15}
                                textAnchor="middle"
                                className={`text-[9px] font-mono ${
                                  Math.abs(xv) < 1e-4
                                    ? 'fill-white font-bold'
                                    : xv < 0
                                    ? 'fill-rose-300/80'
                                    : 'fill-emerald-300/80'
                                }`}
                              >
                                {xv > 0 ? `+${xv.toFixed(1)}` : xv.toFixed(1)}
                              </text>
                            </g>
                          );
                        }
                      )}

                      {/* X-axis bottom title */}
                      <text
                        x={padL + plotW / 2}
                        y={H - 4}
                        textAnchor="middle"
                        className="text-[10px] font-mono fill-slate-400"
                      >
                        {perspective === 'candidate'
                          ? 'Verdifunksjon V_kandidat(s) ∈ [−1.0 (Tap), 0.0 (Remis/Nøytral), +1.0 (Seier)]'
                          : 'Rå nettverksutgang V(s) ∈ [−1.0, +1.0] fra spilleren i trekket sitt perspektiv'}
                      </text>
                    </svg>
                  );
                })()}
              </div>

              {/* Legend & Hovered Bin Details Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] font-mono">
                <div className="flex flex-wrap items-center gap-3 text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                    <span>Tapssone (&lt;−0.2)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" />
                    <span>Nøytral ([−0.2, +0.2])</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                    <span>Vinnersone (&gt;+0.2)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-purple-400 inline-block" />
                    <span>Snitt μ_V</span>
                  </span>
                </div>

                {inspectedBin ? (
                  <div className="bg-slate-900 border border-sky-400/40 rounded-lg px-2.5 py-1 flex flex-wrap items-center gap-2.5 text-[11px]">
                    <span className="text-sky-300 font-bold">Bin {inspectedBin.label}:</span>
                    <span className="text-white font-bold">
                      {inspectedBin.count} stillinger ({(inspectedBin.fraction * 100).toFixed(1)} %)
                    </span>
                    <span className="text-sky-300">
                      V_target: {inspectedBin.targetCount} ({(inspectedBin.targetFraction * 100).toFixed(1)} %)
                    </span>
                    <span className="text-amber-300">
                      5M0: {(inspectedBin.m0BaselineFraction * 100).toFixed(1)} %
                    </span>
                    <span className="text-slate-400">
                      Snitt dybde: {inspectedBin.avgPly.toFixed(1)} ply
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-500 text-[10px]">
                    Hold pekeren over eller klikk på en søyle for å inspisere bin-detaljer
                  </span>
                )}
              </div>
            </div>

            {/* Right 4 Cols: Learning Stage Diagnosis & Statistical Summary */}
            <div className="lg:col-span-4 flex flex-col justify-between space-y-3">
              {/* Automatic Learning Stage Diagnosis Card */}
              <div
                className={`p-3.5 rounded-xl border space-y-1.5 ${
                  snapshot.learningStageDiagnosis.stageCode === 'balanced_spread'
                    ? 'bg-emerald-950/25 border-emerald-500/40'
                    : snapshot.learningStageDiagnosis.stageCode === 'differentiating'
                    ? 'bg-sky-950/25 border-sky-500/40'
                    : snapshot.learningStageDiagnosis.stageCode === 'high_saturation'
                    ? 'bg-amber-950/30 border-amber-500/40'
                    : 'bg-slate-900/90 border-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                    {snapshot.learningStageDiagnosis.stageCode === 'balanced_spread' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : snapshot.learningStageDiagnosis.stageCode === 'high_saturation' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                    )}
                    <span>{snapshot.learningStageDiagnosis.title}</span>
                  </div>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-slate-200 shrink-0">
                    Steg {optimizerSteps}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {snapshot.learningStageDiagnosis.description}
                </p>
              </div>

              {/* 3-Zone Proportion Bar */}
              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-slate-300 font-semibold">
                    Sonefordeling (Siste {snapshot.filteredCount} stillinger)
                  </span>
                  <span className="text-slate-400">
                    IQR: {snapshot.iqr.toFixed(3)} ([{snapshot.p25.toFixed(2)},{' '}
                    {snapshot.p75.toFixed(2)}])
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-950 rounded-full overflow-hidden flex border border-white/10">
                  <div
                    className="h-full bg-rose-500 transition-all duration-200"
                    style={{ width: `${snapshot.lossZoneFraction * 100}%` }}
                    title={`Tapssone V < -0.20: ${(snapshot.lossZoneFraction * 100).toFixed(1)} %`}
                  />
                  <div
                    className="h-full bg-amber-400 transition-all duration-200"
                    style={{ width: `${snapshot.neutralZoneFraction * 100}%` }}
                    title={`Nøytral sone [-0.20, +0.20]: ${(
                      snapshot.neutralZoneFraction * 100
                    ).toFixed(1)} %`}
                  />
                  <div
                    className="h-full bg-emerald-500 transition-all duration-200"
                    style={{ width: `${snapshot.winZoneFraction * 100}%` }}
                    title={`Vinnersone V > +0.20: ${(snapshot.winZoneFraction * 100).toFixed(1)} %`}
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono text-center">
                  <div className="bg-rose-500/10 border border-rose-500/20 rounded px-1.5 py-1 text-rose-300">
                    Tap (&lt;−0.2): <strong>{(snapshot.lossZoneFraction * 100).toFixed(1)}%</strong>
                  </div>
                  <div className="bg-amber-500/10 border border-amber-500/20 rounded px-1.5 py-1 text-amber-200">
                    Nøytral: <strong>{(snapshot.neutralZoneFraction * 100).toFixed(1)}%</strong>
                  </div>
                  <div className="bg-emerald-500/10 border border-emerald-500/20 rounded px-1.5 py-1 text-emerald-300">
                    Vinst (&gt;+0.2): <strong>{(snapshot.winZoneFraction * 100).toFixed(1)}%</strong>
                  </div>
                </div>
              </div>

              {/* 4 Metric Cards Grid */}
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">
                    Gjennomsnitt (μ_V) & Median
                  </span>
                  <div className="text-sm font-bold text-white mt-0.5">
                    {snapshot.mean >= 0
                      ? `+${snapshot.mean.toFixed(3)}`
                      : snapshot.mean.toFixed(3)}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      (Med: {snapshot.median >= 0 ? `+${snapshot.median.toFixed(2)}` : snapshot.median.toFixed(2)})
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    P10..P90: [{snapshot.p10.toFixed(2)}, {snapshot.p90.toFixed(2)}]
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">
                    Verdidifferensiering (σ_V)
                  </span>
                  <div className="text-sm font-bold text-sky-300 mt-0.5">
                    σ = {snapshot.stdDev.toFixed(3)}{' '}
                    <span className="text-[10px] text-emerald-300">
                      ({spreadRatio.toFixed(1)}× 5M0)
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    5M0-start σ: {snapshot.m0BaselineStdDev.toFixed(3)}
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">
                    Tanh-metning (|V(s)| ≥ 0.90)
                  </span>
                  <div
                    className={`text-sm font-bold mt-0.5 ${
                      snapshot.saturation95Fraction > 0.25
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {(snapshot.saturation90Fraction * 100).toFixed(1)} %{' '}
                    <span className="text-[10px] text-slate-400">
                      (|V|≥0.95: {(snapshot.saturation95Fraction * 100).toFixed(1)}%)
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Min/Maks: [{snapshot.minObserved.toFixed(2)}, +
                    {Math.max(0, snapshot.maxObserved).toFixed(2)}]
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-white/5 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">
                    Målnett-avvik & TD-feil
                  </span>
                  <div className="text-sm font-bold text-purple-300 mt-0.5">
                    ΔV_targ: {snapshot.meanTargetDiff.toFixed(4)}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    |δ_TD|: {lastTdError.toFixed(4)} • Loss: {lastHuberLoss.toFixed(4)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
