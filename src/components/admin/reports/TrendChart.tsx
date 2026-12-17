import React from 'react';
import { TrendingUp } from 'lucide-react';
import type { TrendPoint } from '@/lib/hiringDashboard';

const W = 640;
const H = 180;
const PAD = { l: 32, r: 12, t: 12, b: 28 };

/** Applications per week as a hand-drawn SVG line, with a hidden table for screen readers. */
export default function TrendChart({ points }: { points: TrendPoint[] }) {
  const total = points.reduce((n, p) => n + p.count, 0);
  if (total === 0) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-5 text-sm text-slate-500">
        <TrendingUp className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" /> No applications in this period yet. The line appears when people apply.
      </div>
    );
  }
  const maxRaw = Math.max(...points.map((p) => p.count));
  const max = Math.max(4, Math.ceil(maxRaw / 4) * 4);
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (n: number) => PAD.t + innerH - (n / max) * innerH;
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.count).toFixed(1)}`).join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)},${PAD.t + innerH} L${x(0).toFixed(1)},${PAD.t + innerH} Z`;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.ceil(points.length / 7);
  const peak = points.reduce((a, b) => (b.count > a.count ? b : a));

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Applications per week. ${total} in total. The busiest week was the week of ${peak.label}, with ${peak.count}.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-slate-200" strokeWidth={1} />
            <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" className="fill-slate-500" fontSize={11}>{t}</text>
          </g>
        ))}
        <path d={area} className="fill-indigo-100" opacity={0.7} />
        <path d={line} fill="none" className="stroke-indigo-600" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <g key={p.weekStart}>
            <circle cx={x(i)} cy={y(p.count)} r={3.5} className="fill-white stroke-indigo-600" strokeWidth={2}><title>{`Week of ${p.label}: ${p.count}`}</title></circle>
            {i % labelEvery === 0 && <text x={x(i)} y={H - 8} textAnchor="middle" className="fill-slate-500" fontSize={11}>{p.label}</text>}
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-slate-500">Week starting on the dates shown. {total} applied in total.</figcaption>
      <table className="sr-only">
        <caption>Applications per week</caption>
        <thead><tr><th>Week starting</th><th>Applications</th></tr></thead>
        <tbody>{points.map((p) => <tr key={p.weekStart}><td>{p.label}</td><td>{p.count}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
