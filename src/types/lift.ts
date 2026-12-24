export type LiftType = 'deadlift' | 'squat' | 'bench' | 'ohp' | 'clean_press' | 'clean_jerk';

export type ImplementType = 'barbell' | 'axle' | 'log';

export interface ImplementSpec {
  id: ImplementType;
  label: string;
  diameterMm: number;
  bodyOffsetCm: number;
  description: string;
}

export type FacingDirection = 'left' | 'right';

export type LiftPhase = 'setup' | 'eccentric' | 'bottom' | 'concentric' | 'lockout';

export interface RawTrackPoint {
  timeSec: number;
  xPx: number;
  yPx: number;
  confidence: number;
  isKeyframe?: boolean;
  frameEndSec?: number;
}

export interface KinematicPoint {
  frameEndSec?: number;
  estimated?: boolean;
  timeSec: number;
  xPx: number;
  yPx: number;
  xCm: number;
  yCm: number;
  vxMs: number;
  vyMs: number;
  speedMs: number;
  accelMs2: number;
  powerWatts: number;
  phase: LiftPhase;
  deviationCm: number;
}

export type FeedbackSeverity = 'optimal' | 'caution' | 'issue';

export interface FeedbackItem {
  id: string;
  severity: FeedbackSeverity;
  metricLabel: string;
  title: string;
  detail: string;
  cue: string;
}

export interface RepSummary {
  repNumber: number;
  startSec: number;
  endSec: number;
  meanConcentricVelocityMs: number;
  peakConcentricVelocityMs: number;
  maxDeviationCm: number;
  verticalRomCm: number;
  pathEfficiencyPct: number;
}

export interface LiftAnalysis {
  liftType: LiftType;
  implement: ImplementType;
  facing: FacingDirection;
  loadKg: number;
  subjectHeightCm?: number;
  romToHeightPct?: number;
  pixelsPerMeter: number;
  plateReferenceMm?: number;
  centerLineXPx: number;
  points: KinematicPoint[];
  meanConcentricVelocityMs: number;
  peakConcentricVelocityMs: number;
  meanEccentricVelocityMs: number;
  peakPowerWatts: number;
  maxDeviationCm: number;
  rmsDeviationCm: number;
  anteriorDriftCm: number;
  posteriorDriftCm: number;
  verticalRomCm: number;
  totalPathLengthCm: number;
  pathEfficiencyPct: number;
  concentricDurationSec: number;
  eccentricDurationSec: number;
  stickingPointVelocityMs: number | null;
  stickingPointHeightPct: number | null;
  vbtZone: string;
  feedback: FeedbackItem[];
  expectedReps?: number;
  reps?: RepSummary[];
}

export interface SavedLiftSession {
  id: string;
  createdAt: string;
  title: string;
  liftType: LiftType;
  implement?: ImplementType;
  facing: FacingDirection;
  loadKg: number;
  loadUnit?: 'kg' | 'lbs';
  subjectHeightCm?: number;
  heightUnit?: 'cm' | 'in';
  plateReferenceMm?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  analysis: LiftAnalysis;
  sourceKind: 'sample' | 'upload' | 'camera';
}

export interface SamplePreset {
  id: string;
  title: string;
  subtitle: string;
  liftType: LiftType;
  facing: FacingDirection;
  loadKg: number;
  plateDiameterPx: number;
  initialBarCenter: { x: number; y: number };
  durationSec: number;
  fps: number;
}
