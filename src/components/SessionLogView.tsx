import React, { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import type { LiftType, SavedLiftSession } from '../types/lift';
import { IMPLEMENT_SPECS } from '../utils/biomechanics';
import { exportSessionCsv } from '../utils/storage';

interface SessionLogViewProps {
  sessions: SavedLiftSession[];
  onLoadSession: (session: SavedLiftSession) => void;
  onDeleteSession: (id: string) => void;
}

const LIFT_LABEL: Record<LiftType, string> = {
  deadlift: 'Deadlift',
  squat: 'Squat',
  bench: 'Bench Press',
  ohp: 'Overhead Press',
  clean_press: 'Clean & Press',
  clean_jerk: 'Clean & Jerk',
};

const FILTER_KEYS: readonly ('all' | LiftType)[] = [
  'all',
  'deadlift',
  'squat',
  'bench',
  'ohp',
  'clean_press',
  'clean_jerk',
];

export const SessionLogView: React.FC<SessionLogViewProps> = ({
  sessions,
  onLoadSession,
  onDeleteSession,
}) => {
  const [filter, setFilter] = useState<'all' | LiftType>('all');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const filtered =
    filter === 'all' ? sessions : sessions.filter((s) => s.liftType === filter);

  // Build trend comparison summary when at least 2 sets of the same lift are visible
  const distinctLiftsInView = new Set(filtered.map((s) => s.liftType));
  const showTrendSummary = filtered.length >= 2 && distinctLiftsInView.size === 1;
  const bestVel = showTrendSummary
    ? Math.max(...filtered.map((s) => s.analysis.meanConcentricVelocityMs))
    : 0;
  const bestEfficiency = showTrendSummary
    ? Math.max(...filtered.map((s) => s.analysis.pathEfficiencyPct))
    : 0;
  const velDelta = showTrendSummary
    ? filtered[0].analysis.meanConcentricVelocityMs -
      filtered[filtered.length - 1].analysis.meanConcentricVelocityMs
    : 0;

  const handleExportCsv = (session: SavedLiftSession) => {
    const csv = exportSessionCsv(session);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.liftType}-${session.loadKg}kg-plumby.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-labelledby="session-log-heading" className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 id="session-log-heading" className="text-3xl font-bold text-slate-100">
            Session Log
          </h1>
          <p className="text-sm text-slate-400">
            Compare bar speed, horizontal drift, and mechanical efficiency across saved sets.
          </p>
        </div>

        {/* Interactive Lift Filter Segmented Control */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:flex lg:flex-wrap items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
          {FILTER_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                filter === key
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {key === 'all' ? 'All Lifts' : LIFT_LABEL[key]}
            </button>
          ))}
        </div>
      </div>

      {showTrendSummary && (
        <div className="bg-slate-900 rounded-2xl border border-slate-800 px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <div className="text-slate-400">Best Mean Velocity ({LIFT_LABEL[filtered[0].liftType]})</div>
            <div className="font-mono text-base font-bold text-slate-100 tabular-nums mt-0.5">
              {bestVel.toFixed(2)} m/s
            </div>
          </div>
          <div>
            <div className="text-slate-400">Velocity Change (Oldest → Latest)</div>
            <div
              className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                velDelta >= 0 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {velDelta >= 0 ? '+' : ''}
              {velDelta.toFixed(2)} m/s
            </div>
          </div>
          <div>
            <div className="text-slate-400">Peak Path Efficiency</div>
            <div className="font-mono text-base font-bold text-slate-100 tabular-nums mt-0.5">
              {bestEfficiency.toFixed(0)}%
            </div>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-slate-900 rounded-2xl border border-slate-800 p-10 text-center space-y-2">
          <div className="text-base font-semibold text-slate-100">No saved sets in this filter</div>
          <p className="text-sm text-slate-400">
            Analyze a lift in the Analyzer workspace and click Save Set to Log to build your history.
          </p>
        </div>
      ) : (
        <div className="bg-slate-900 rounded-2xl border border-slate-800 divide-y divide-slate-800">
          {filtered.map((session) => {
            const formattedDate = new Date(session.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
            const implId = session.implement ?? session.analysis.implement ?? 'barbell';
            return (
              <div
                key={session.id}
                className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <h2 className="text-lg font-bold text-slate-100 truncate">{session.title}</h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>{LIFT_LABEL[session.liftType]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{IMPLEMENT_SPECS[implId].label}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {session.loadUnit === 'lbs'
                        ? `${Math.round(session.loadKg * 2.20462)} lbs (${session.loadKg} kg)`
                        : `${session.loadKg} kg`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formattedDate}</span>
                    <span aria-hidden="true">·</span>
                    <span>{session.analysis.vbtZone}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6">
                  <div className="grid grid-cols-3 gap-5 text-left">
                    <div>
                      <div className="text-[11px] text-slate-400">Mean Vel</div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                        {session.analysis.meanConcentricVelocityMs.toFixed(2)} m/s
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Max Drift</div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                        {session.analysis.maxDeviationCm.toFixed(1)} cm
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Efficiency</div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                        {session.analysis.pathEfficiencyPct.toFixed(0)}%
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onLoadSession(session)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportCsv(session)}
                      aria-label={`Export CSV for ${session.title}`}
                      className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 flex items-center justify-center"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    {pendingDeleteId === session.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteSession(session.id);
                            setPendingDeleteId(null);
                          }}
                          className="min-h-[40px] px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(null)}
                          className="min-h-[40px] px-2.5 rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(session.id)}
                        aria-label={`Delete ${session.title}`}
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-700 text-slate-400 hover:text-red-400 hover:border-red-500/40 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
