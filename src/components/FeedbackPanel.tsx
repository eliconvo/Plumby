import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { FeedbackSeverity, LiftAnalysis } from '../types/lift';
import { IMPLEMENT_SPECS } from '../utils/biomechanics';

interface FeedbackPanelProps {
  analysis: LiftAnalysis | null;
  onSeek?: (timeSec: number) => void;
}

const SEVERITY_META: Record<
  FeedbackSeverity,
  { label: string; badgeClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  optimal: {
    label: 'Optimal',
    badgeClass: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  caution: {
    label: 'Watch',
    badgeClass: 'text-amber-400',
    Icon: Info,
  },
  issue: {
    label: 'Breakdown',
    badgeClass: 'text-red-400',
    Icon: AlertTriangle,
  },
};

export const FeedbackPanel: React.FC<FeedbackPanelProps> = ({ analysis, onSeek }) => {
  if (!analysis) {
    return (
      <div className="bg-slate-900 rounded-xl border border-slate-800 p-6 text-center text-sm text-slate-400">
        Analyze a lift to generate velocity, center-line deviation, and form breakdown feedback.
      </div>
    );
  }

  if (analysis.expectedReps && !analysis.reps?.length) {
    return (
      <div role="status" className="rounded-xl border border-amber-800 bg-slate-900 p-4 text-sm text-amber-300">
        No clear reps detected. Check the bar path, then use Edit window to include a full lift
        and verify the plate or log diameter before analyzing again.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {analysis.expectedReps !== undefined && (
        <div role="status" className={analysis.reps?.length === analysis.expectedReps
          ? 'text-sm text-emerald-300' : 'text-sm text-amber-300'}>
          Detected {analysis.reps?.length ?? 0} of {analysis.expectedReps} expected {analysis.expectedReps === 1 ? 'rep' : 'reps'}.
          {analysis.reps?.length !== analysis.expectedReps && ' Check the window, rep count and bar path before using these results.'}
        </div>
      )}
      {/* Primary 4-KPI Summary Strip */}
      <div className="metric-grid">
        <div className="bg-slate-900 p-3">
          <div className="text-xs font-medium text-slate-400">Mean Velocity</div>
          <div className="mt-1 text-2xl tracking-tight font-semibold tabular-nums text-slate-100">
            {analysis.meanConcentricVelocityMs.toFixed(2)}
            <span className="ml-1 text-xs font-normal text-slate-400">m/s</span>
          </div>
          <div className="mt-1 text-xs text-slate-400 truncate">{analysis.vbtZone}</div>
        </div>

        <div className="bg-slate-900 p-3">
          <div className="text-xs font-medium text-slate-400">Peak Speed</div>
          <div className="mt-1 text-2xl tracking-tight font-semibold tabular-nums text-slate-100">
            {analysis.peakConcentricVelocityMs.toFixed(2)}
            <span className="ml-1 text-xs font-normal text-slate-400">m/s</span>
          </div>
          <div className="mt-1 text-xs tabular-nums text-slate-400">
            {Math.round(analysis.peakPowerWatts)} W peak
          </div>
        </div>

        <div className="bg-slate-900 p-3">
          <div className="text-xs font-medium text-slate-400">Max Deviation</div>
          <div className="mt-1 text-2xl tracking-tight font-semibold tabular-nums text-slate-100">
            {analysis.maxDeviationCm.toFixed(1)}
            <span className="ml-1 text-xs font-normal text-slate-400">cm</span>
          </div>
          <div className="mt-1 text-xs tabular-nums text-slate-400">
            +{analysis.anteriorDriftCm.toFixed(1)} ant · -{analysis.posteriorDriftCm.toFixed(1)} post
          </div>
        </div>

        <div className="bg-slate-900 p-3">
          <div className="text-xs font-medium text-slate-400">Path Efficiency</div>
          <div className="mt-1 text-2xl tracking-tight font-semibold tabular-nums text-slate-100">
            {analysis.pathEfficiencyPct.toFixed(0)}
            <span className="ml-1 text-xs font-normal text-slate-400">%</span>
          </div>
          <div className="mt-1 text-xs tabular-nums text-slate-400">
            {analysis.verticalRomCm.toFixed(0)} cm ROM
            {analysis.romToHeightPct ? ` (${analysis.romToHeightPct.toFixed(0)}% ht)` : ''}
          </div>
        </div>
      </div>

      {/* Secondary Kinematic Details */}
      <details className="rounded-xl border border-slate-800 bg-slate-900 text-xs text-slate-300">
        <summary className="cursor-pointer px-4 py-3 font-medium">Timing, drift &amp; sticking point</summary>
        <div className="px-4 pb-3 grid grid-cols-2 gap-2 text-slate-400">
        <span>
          Concentric:{' '}
          <strong className="font-mono tabular-nums text-slate-100">
            {analysis.concentricDurationSec.toFixed(2)}s
          </strong>
        </span>
        <span>
          Eccentric:{' '}
          <strong className="font-mono tabular-nums text-slate-100">
            {analysis.eccentricDurationSec.toFixed(2)}s
          </strong>
        </span>
        <span>
          RMS Drift:{' '}
          <strong className="font-mono tabular-nums text-slate-100">
            {analysis.rmsDeviationCm.toFixed(2)} cm
          </strong>
        </span>
        <span>
          Sticking Point:{' '}
          <strong className="font-mono tabular-nums text-slate-100">
            {analysis.stickingPointVelocityMs !== null
              ? `${analysis.stickingPointVelocityMs.toFixed(2)} m/s @ ${analysis.stickingPointHeightPct}% ROM`
              : 'None detected'}
          </strong>
        </span>
      </div>

      </details>

      {/* Per-Rep Breakdown (shown when multiple reps are detected) */}
      {analysis.reps && analysis.reps.length > 1 && (
        <div className="bg-slate-900 rounded-xl border border-slate-800 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              Rep-by-Rep Breakdown ({analysis.reps.length} reps)
            </h3>
            <span className="text-[11px] text-slate-400">Tap a rep to jump</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {analysis.reps.map((rep) => (
              <button
                key={rep.repNumber}
                type="button"
                onClick={() => onSeek?.(rep.startSec)}
                className="text-left rounded-xl bg-slate-950/70 hover:bg-slate-800/80 border border-slate-800 px-3 py-2 transition-colors"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-slate-100">
                  <span>Rep {rep.repNumber}</span>
                  <span className="font-mono text-orange-400 tabular-nums">
                    {rep.meanConcentricVelocityMs.toFixed(2)} m/s
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                  Peak {rep.peakConcentricVelocityMs.toFixed(2)} m/s · {rep.verticalRomCm.toFixed(0)} cm · Drift{' '}
                  {rep.maxDeviationCm.toFixed(1)} cm · {rep.pathEfficiencyPct.toFixed(0)}% eff
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Coaching & Form Breakdown Feedback */}
      <div className="bg-slate-900 rounded-xl border border-slate-800 divide-y divide-slate-800">
        <div className="px-4 py-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">Form &amp; mechanics</h3>
          <span className="text-xs text-slate-400">
            {IMPLEMENT_SPECS[analysis.implement].label} ·{' '}
            {analysis.facing === 'right' ? 'Facing Right' : 'Facing Left'}
          </span>
        </div>

        {analysis.feedback.map((item) => {
          const meta = SEVERITY_META[item.severity];
          const Icon = meta.Icon;
          return (
            <div key={item.id} className="px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon className={`w-4 h-4 shrink-0 ${meta.badgeClass}`} />
                  <span className={`text-xs font-semibold ${meta.badgeClass}`}>{meta.label}</span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-sm font-semibold text-slate-100">{item.title}</span>
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-400">
                  {item.metricLabel}
                </span>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">{item.detail}</p>
              <p className="text-sm text-slate-200 pl-3 border-l-2 border-orange-500/70">
                <strong className="sr-only">Coaching cue </strong>{item.cue}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
