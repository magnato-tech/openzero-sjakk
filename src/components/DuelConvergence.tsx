import React, { useMemo } from 'react';

// To grafer for en duell: (1) løpende ratingforskjell A mot B (Elo) og (2) usikkerheten (halv bredde av 95 %-intervallet).
// Ett punkt for hver 10. parti (minst 10 partier per steg). Ingen avhengigheter, ren SVG.

const STEP = 10;
const MAX_POINTS = 300;

interface Point {
  n: number;
  diff: number;
  low: number;
  high: number;
  half: number;
}

function clampP(p: number, n: number): number {
  const lo = 0.5 / n;
  const hi = 1 - 0.5 / n;
  return Math.min(hi, Math.max(lo, p));
}

function eloDiff(p: number): number {
  return -400 * Math.log10(1 / p - 1);
}

/** Løpende anslag for hver STEP-partier, med samme formel som ratingEstimate i DuelView. */
export function convergencePoints(scores: number[]): Point[] {
  const total = scores.length;
  if (total < STEP) return [];
  // Hold antall punkter nede ved svært lange kjøringer, men aldri under 10 partier per steg
  const step = Math.max(STEP, Math.ceil(total / MAX_POINTS / STEP) * STEP);
  const out: Point[] = [];
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < total; i++) {
    sum += scores[i];
    sumSq += scores[i] * scores[i];
    const n = i + 1;
    if (n % step !== 0 && n !== total) continue;
    if (n < STEP) continue;
    const mean = sum / n;
    const variance = Math.max(0, sumSq / n - mean * mean);
    const se = Math.sqrt(variance / n);
    const diff = eloDiff(clampP(mean, n));
    const low = eloDiff(clampP(mean - 1.96 * se, n));
    const high = eloDiff(clampP(mean + 1.96 * se, n));
    out.push({ n, diff, low, high, half: (high - low) / 2 });
  }
  return out;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (max - min < 1e-9) return [min];
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return ticks;
}

interface ChartProps {
  title: string;
  subtitle: string;
  points: Point[];
  value: (p: Point) => number;
  color: string;
  zeroLine?: boolean;
  startAtZero?: boolean;
  suffix?: string;
}

function LineChart({ title, subtitle, points, value, color, zeroLine, startAtZero, suffix }: ChartProps) {
  const W = 420;
  const H = 220;
  const padL = 44;
  const padR = 12;
  const padT = 12;
  const padB = 30;

  const vals = points.map(value);
  let yMin = vals.length ? Math.min(...vals) : 0;
  let yMax = vals.length ? Math.max(...vals) : 1;
  if (startAtZero) yMin = 0;
  if (zeroLine) {
    yMin = Math.min(yMin, 0);
    yMax = Math.max(yMax, 0);
  }
  if (yMax - yMin < 1) {
    yMax += 0.5;
    yMin -= 0.5;
  }
  const pad = (yMax - yMin) * 0.08;
  yMax += pad;
  if (!startAtZero) yMin -= pad;
  const xMax = points.length ? points[points.length - 1].n : STEP;

  const sx = (n: number) => padL + (n / xMax) * (W - padL - padR);
  const sy = (v: number) => padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB);

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.n).toFixed(1)},${sy(value(p)).toFixed(1)}`).join(' ');
  const yTicks = niceTicks(yMin, yMax);
  const xTicks = niceTicks(0, xMax, 5).filter((t) => t > 0);
  const last = points.length ? points[points.length - 1] : null;

  return (
    <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{title}</div>
        {last && (
          <div className="text-sm font-mono font-bold" style={{ color }}>
            {Math.round(value(last)) > 0 && zeroLine ? '+' : ''}
            {Math.round(value(last))}
            {suffix ?? ''}
          </div>
        )}
      </div>
      <div className="text-[11px] text-slate-500">{subtitle}</div>
      {points.length === 0 ? (
        <div className="text-sm text-slate-500 py-8 text-center">Venter på de første {STEP} partiene …</div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={title}>
          {yTicks.map((t) => (
            <g key={`y${t}`}>
              <line x1={padL} x2={W - padR} y1={sy(t)} y2={sy(t)} stroke="#1e293b" strokeWidth={1} />
              <text x={padL - 6} y={sy(t) + 3} textAnchor="end" fontSize={10} fill="#94a3b8">
                {Math.round(t)}
              </text>
            </g>
          ))}
          {xTicks.map((t) => (
            <g key={`x${t}`}>
              <line x1={sx(t)} x2={sx(t)} y1={padT} y2={H - padB} stroke="#1e293b" strokeWidth={1} />
              <text x={sx(t)} y={H - padB + 14} textAnchor="middle" fontSize={10} fill="#94a3b8">
                {t}
              </text>
            </g>
          ))}
          {zeroLine && yMin < 0 && yMax > 0 && (
            <line x1={padL} x2={W - padR} y1={sy(0)} y2={sy(0)} stroke="#64748b" strokeDasharray="4 3" strokeWidth={1} />
          )}
          <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
          {last && <circle cx={sx(last.n)} cy={sy(value(last))} r={3.5} fill={color} />}
          <text x={(padL + W - padR) / 2} y={H - 4} textAnchor="middle" fontSize={10} fill="#94a3b8">
            Antall partier
          </text>
        </svg>
      )}
    </div>
  );
}

export function DuelConvergence({ scores, aName, bName }: { scores: number[]; aName: string; bName: string }) {
  const points = useMemo(() => convergencePoints(scores), [scores]);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <LineChart
        title="Ratingforskjell (Elo)"
        subtitle={`${aName} minus ${bName}. Ett punkt for hver ${STEP}. parti.`}
        points={points}
        value={(p) => p.diff}
        color="#38bdf8"
        zeroLine
      />
      <LineChart
        title="Usikkerhet (± Elo, 95 %)"
        subtitle="Halv bredde av 95 %-intervallet for ratingforskjellen. Synker når flere partier er spilt."
        points={points}
        value={(p) => p.half}
        color="#fbbf24"
        startAtZero
        suffix=" Elo"
      />
    </div>
  );
}
