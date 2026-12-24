import type { SavedLiftSession } from '../types/lift';
import { analyzeBarTrajectory, calibratePixelsPerMeter } from './biomechanics';
import { getSampleBarCenterAtTime, SAMPLE_PRESETS } from './sampleLifts';

const STORAGE_KEY = 'plumby_sessions_v1';
const LEGACY_STORAGE_KEY = 'lifttrace_sessions_v1';

function buildSeedSessions(): SavedLiftSession[] {
  const dlPreset = SAMPLE_PRESETS[0];
  const sqPreset = SAMPLE_PRESETS[1];

  const makeAnalysis = (preset: typeof dlPreset) => {
    const dt = 1 / preset.fps;
    const rawPoints = [];
    for (let t = 0; t <= preset.durationSec + 1e-5; t += dt) {
      const pos = getSampleBarCenterAtTime(preset, t);
      rawPoints.push({ timeSec: t, xPx: pos.x, yPx: pos.y, confidence: 0.99 });
    }
    return analyzeBarTrajectory({
      rawPoints,
      liftType: preset.liftType,
      facing: preset.facing,
      loadKg: preset.loadKg,
      pixelsPerMeter: calibratePixelsPerMeter(preset.plateDiameterPx),
      centerLineXPx: preset.initialBarCenter.x,
    });
  };

  return [
    {
      id: 'seed-deadlift-185',
      createdAt: '2026-12-05T17:40:00.000Z',
      title: 'Deadlift Top Single · 185 kg',
      liftType: dlPreset.liftType,
      implement: 'barbell',
      facing: dlPreset.facing,
      loadKg: dlPreset.loadKg,
      analysis: makeAnalysis(dlPreset),
      sourceKind: 'sample',
    },
    {
      id: 'seed-squat-140',
      createdAt: '2026-12-04T18:15:00.000Z',
      title: 'High-Bar Squat Working Set · 140 kg',
      liftType: sqPreset.liftType,
      implement: 'barbell',
      facing: sqPreset.facing,
      loadKg: sqPreset.loadKg,
      analysis: makeAnalysis(sqPreset),
      sourceKind: 'sample',
    },
  ];
}

export function loadSavedSessions(): SavedLiftSession[] {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      const seeded = buildSeedSessions();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
      return parsed;
    }
    return [];
  } catch {
    return [];
  }
}

export function persistSavedSessions(sessions: SavedLiftSession[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function exportSessionCsv(session: SavedLiftSession): string {
  const implement = session.implement ?? session.analysis.implement ?? 'barbell';
  const header = 'time_sec,phase,implement,x_cm,y_cm,vy_ms,speed_ms,power_watts,deviation_cm';
  const rows = session.analysis.points.map((p) =>
    [
      p.timeSec.toFixed(3),
      p.phase,
      implement,
      p.xCm.toFixed(2),
      p.yCm.toFixed(2),
      p.vyMs.toFixed(3),
      p.speedMs.toFixed(3),
      p.powerWatts.toFixed(1),
      p.deviationCm.toFixed(2),
    ].join(','),
  );
  return [header, ...rows].join('\n');
}
