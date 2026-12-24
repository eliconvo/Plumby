import { displayedFrameIndex } from '../utils/videoExport';
import React from 'react';
import type { LiftAnalysis } from '../types/lift';

interface TelemetryChartsProps {
  analysis: LiftAnalysis | null;
  currentTime: number;
  onSeek: (timeSec: number) => void;
}

export const TelemetryCharts: React.FC<TelemetryChartsProps> = ({
  analysis,
  currentTime,
  onSeek,
}) => {
  if (!analysis || analysis.points.length < 2) {
    return (
      <div className="bg-slate-900 rounded-xl border border-slate-800 p-6 text-center text-sm text-slate-400">
        Run bar path tracking to view velocity profile and center-line deviation charts.
      </div>
    );
  }

  const pts = analysis.points;
  const maxTime = pts[pts.length - 1].timeSec || 1;
  const minTime = pts[0].timeSec;
  const span = maxTime - minTime || 1;
  const minVel = Math.min(-0.8, ...pts.map((p) => p.vyMs));
  const maxVel = Math.max(0.8, ...pts.map((p) => p.vyMs));

  // Velocity SVG dimensions
  const vw = 460;
  const vh = 190;
  const padL = 42;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const toVX = (t: number) => padL + ((t - minTime) / span) * plotW;
  const toVY = (v: number) => padT + ((maxVel - v) / (maxVel - minVel || 1)) * plotH;
  const zeroY = toVY(0);

  const velPathD = pts
    .map(
      (p, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${toVX(p.timeSec).toFixed(1)} ${toVY(p.vyMs).toFixed(1)}`,
    )
    .join(' ');

  const cursorX = toVX(Math.max(minTime, Math.min(maxTime, currentTime)));

  // X-Y Bar Path Deviation SVG dimensions
  const pw = 280;
  const ph = 210;
  const pPadX = 36;
  const pPadY = 20;
  const pPlotW = pw - pPadX * 2;
  const pPlotH = ph - pPadY * 2;

  const maxAbsX = Math.max(8, analysis.maxDeviationCm + 2);
  const maxY = Math.max(20, analysis.verticalRomCm + 4);

  const toPX = (xCm: number) => pPadX + ((xCm + maxAbsX) / (maxAbsX * 2)) * pPlotW;
  const toPY = (yCm: number) => pPadY + ((maxY - yCm) / maxY) * pPlotH;

  const activePoint = pts[0].frameEndSec !== undefined ? pts[Math.max(0, displayedFrameIndex(pts,currentTime))] : pts.reduce((best, cur) =>
    Math.abs(cur.timeSec - currentTime) < Math.abs(best.timeSec - currentTime) ? cur : best,
  );

  const handleVelocitySvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * vw;
    const norm = Math.max(0, Math.min(1, (clickX - padL) / plotW));
    onSeek(minTime + norm * span);
  };

  const handleDriftSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * pw;
    const clickY = ((e.clientY - rect.top) / rect.height) * ph;
    let bestTime = pts[0].timeSec;
    let bestDist = Infinity;
    for (const p of pts) {
      const d = Math.hypot(toPX(p.xCm) - clickX, toPY(p.yCm) - clickY);
      if (d < bestDist) {
        bestDist = d;
        bestTime = p.timeSec;
      }
    }
    onSeek(bestTime);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
      {/* Velocity-Time Curve */}
      <div className="sm:col-span-7 bg-slate-900 rounded-xl border border-slate-800 p-3">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Vertical Bar Velocity</h3>
            <p className="text-xs text-slate-400">
              Concentric upward (+m/s) vs eccentric/dip (-m/s)
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap shrink-0">
            Peak {analysis.peakConcentricVelocityMs.toFixed(2)} m/s
          </span>
        </div>

        <svg
          viewBox={`0 0 ${vw} ${vh}`}
          onClick={handleVelocitySvgClick}
          className="w-full h-auto cursor-pointer select-none"
          role="img"
          aria-label="Vertical bar velocity over time chart"
        >
          {/* Zero velocity reference line */}
          <line
            x1={padL}
            y1={zeroY}
            x2={vw - padR}
            y2={zeroY}
            stroke="#475569"
            strokeWidth="1"
            strokeDasharray="4 4"
          />

          {/* Y axis labels */}
          <text
            x={padL - 6}
            y={padT + 8}
            textAnchor="end"
            className="fill-slate-400 text-[10px] font-mono"
          >
            +{maxVel.toFixed(1)}
          </text>
          <text
            x={padL - 6}
            y={zeroY + 3}
            textAnchor="end"
            className="fill-slate-300 text-[10px] font-mono"
          >
            0.0
          </text>
          <text
            x={padL - 6}
            y={vh - padB}
            textAnchor="end"
            className="fill-slate-400 text-[10px] font-mono"
          >
            {minVel.toFixed(1)}
          </text>

          {/* Velocity polyline */}
          <path d={velPathD} fill="none" stroke="#F97316" strokeWidth="2.5" strokeLinejoin="round" />

          {/* Active time cursor */}
          <line
            x1={cursorX}
            y1={padT}
            x2={cursorX}
            y2={vh - padB}
            stroke="#E2E8F0"
            strokeWidth="1.5"
          />
          <circle
            cx={cursorX}
            cy={toVY(activePoint.vyMs)}
            r="4.5"
            fill="#F97316"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />

          {/* X axis labels */}
          <text x={padL} y={vh - 8} textAnchor="start" className="fill-slate-400 text-[10px] font-mono">
            {minTime.toFixed(1)}s
          </text>
          <text
            x={vw - padR}
            y={vh - 8}
            textAnchor="end"
            className="fill-slate-400 text-[10px] font-mono"
          >
            {maxTime.toFixed(1)}s
          </text>
        </svg>
      </div>

      {/* Magnified Center-Line Deviation Plot */}
      <div className="sm:col-span-5 bg-slate-900 rounded-xl border border-slate-800 p-3">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Center-Line Drift</h3>
            <p className="text-xs text-slate-400">Posterior (−) vs Anterior (+) in cm</p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap shrink-0">
            Max {analysis.maxDeviationCm.toFixed(1)} cm
          </span>
        </div>

        <svg
          viewBox={`0 0 ${pw} ${ph}`}
          onClick={handleDriftSvgClick}
          className="w-full h-auto cursor-pointer select-none"
          role="img"
          aria-label="Bar path horizontal deviation from center line plot"
        >
          {/* Ideal 0cm center plumb line */}
          <line
            x1={toPX(0)}
            y1={pPadY}
            x2={toPX(0)}
            y2={ph - pPadY}
            stroke="#CBD5E1"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />
          {/* +/- 4 cm guideline */}
          <line x1={toPX(-4)} y1={pPadY} x2={toPX(-4)} y2={ph - pPadY} stroke="#1E293B" strokeWidth="1" />
          <line x1={toPX(4)} y1={pPadY} x2={toPX(4)} y2={ph - pPadY} stroke="#1E293B" strokeWidth="1" />

          {/* Path segments colored by phase */}
          {pts.map((p, idx) => {
            if (idx === 0) return null;
            const prev = pts[idx - 1];
            const stroke =
              p.phase === 'concentric'
                ? '#F97316'
                : p.phase === 'eccentric'
                  ? '#3B82F6'
                  : '#94A3B8';
            return (
              <line
                key={idx}
                x1={toPX(prev.xCm)}
                y1={toPY(prev.yCm)}
                x2={toPX(p.xCm)}
                y2={toPY(p.yCm)}
                stroke={stroke}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            );
          })}

          {/* Current bar marker */}
          <circle
            cx={toPX(activePoint.xCm)}
            cy={toPY(activePoint.yCm)}
            r="5"
            fill="#F97316"
            stroke="#FFFFFF"
            strokeWidth="1.75"
          />

          <text x={pPadX} y={ph - 4} textAnchor="start" className="fill-slate-400 text-[10px] font-mono">
            -{maxAbsX.toFixed(0)}cm
          </text>
          <text
            x={toPX(0)}
            y={ph - 4}
            textAnchor="middle"
            className="fill-slate-300 text-[10px] font-mono"
          >
            0
          </text>
          <text
            x={pw - pPadX}
            y={ph - 4}
            textAnchor="end"
            className="fill-slate-400 text-[10px] font-mono"
          >
            +{maxAbsX.toFixed(0)}cm
          </text>
        </svg>
      </div>
    </div>
  );
};
