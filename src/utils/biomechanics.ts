import type {
  FacingDirection,
  FeedbackItem,
  ImplementSpec,
  ImplementType,
  KinematicPoint,
  LiftAnalysis,
  LiftPhase,
  LiftType,
  RawTrackPoint,
  RepSummary,
} from '../types/lift';

export const OLYMPIC_PLATE_DIAMETER_M = 0.45;
const GRAVITY_MS2 = 9.80665;

export const IMPLEMENT_SPECS: Record<ImplementType, ImplementSpec> = {
  barbell: {
    id: 'barbell',
    label: 'Barbell',
    diameterMm: 28.5,
    bodyOffsetCm: 0,
    description: 'Standard 28.5 mm Olympic bar with rotating sleeves',
  },
  axle: {
    id: 'axle',
    label: 'Axle',
    diameterMm: 50,
    bodyOffsetCm: 1.5,
    description: '50 mm thick non-rotating bar; shifts bar slightly forward of shins',
  },
  log: {
    id: 'log',
    label: 'Log',
    diameterMm: 270,
    bodyOffsetCm: 6.5,
    description: 'Strongman cylinder (~270 mm); center of mass sits well ahead of torso',
  },
};

export const DEFAULT_SUBJECT_HEIGHT_CM = 175;

export function computeHeightScaleRatio(subjectHeightCm?: number): number {
  if (!subjectHeightCm || !Number.isFinite(subjectHeightCm) || subjectHeightCm < 100) {
    return 1;
  }
  return Math.max(0.8, Math.min(1.25, subjectHeightCm / DEFAULT_SUBJECT_HEIGHT_CM));
}

export function calibratePixelsPerMeter(
  plateDiameterPx: number,
  plateRealMeters: number = OLYMPIC_PLATE_DIAMETER_M,
): number {
  if (!Number.isFinite(plateDiameterPx) || plateDiameterPx <= 4 || plateRealMeters <= 0) {
    return 240;
  }
  return plateDiameterPx / plateRealMeters;
}

export function smoothTrajectory(
  points: RawTrackPoint[],
  windowRadius: number = 2,
): RawTrackPoint[] {
  if (points.length <= 2 || windowRadius <= 0) {
    return points.map((p) => ({ ...p }));
  }

  // Step 1: Repair low-confidence occluded/lost frames via time-based interpolation between reliable neighbors
  const isReliable = (p: RawTrackPoint) => Boolean(p.isKeyframe) || p.confidence >= 0.55;
  const repaired = points.map((point, idx) => {
    if (isReliable(point)) return { ...point };

    let prevIdx = idx - 1;
    while (prevIdx >= 0 && !isReliable(points[prevIdx])) prevIdx--;
    let nextIdx = idx + 1;
    while (nextIdx < points.length && !isReliable(points[nextIdx])) nextIdx++;

    if (prevIdx >= 0 && nextIdx < points.length) {
      const p0 = points[prevIdx];
      const p1 = points[nextIdx];
      const span = p1.timeSec - p0.timeSec;
      const alpha = span > 1e-5 ? (point.timeSec - p0.timeSec) / span : 0.5;
      return {
        ...point,
        xPx: p0.xPx + (p1.xPx - p0.xPx) * alpha,
        yPx: p0.yPx + (p1.yPx - p0.yPx) * alpha,
      };
    }
    if (prevIdx >= 0) {
      return { ...point, xPx: points[prevIdx].xPx, yPx: points[prevIdx].yPx };
    }
    if (nextIdx < points.length) {
      return { ...point, xPx: points[nextIdx].xPx, yPx: points[nextIdx].yPx };
    }
    return { ...point };
  });

  // Step 2: Reject isolated 1-frame tracking spikes before weighted smoothing
  const despiked = repaired.map((point, idx) => {
    if (point.isKeyframe || idx === 0 || idx === repaired.length - 1 || repaired.length < 5) {
      return { ...point };
    }
    const prev = repaired[idx - 1];
    const next = repaired[idx + 1];
    const spanT = next.timeSec - prev.timeSec;
    const alpha = spanT > 1e-5 ? (point.timeSec - prev.timeSec) / spanT : 0.5;
    const interpX = prev.xPx + (next.xPx - prev.xPx) * alpha;
    const interpY = prev.yPx + (next.yPx - prev.yPx) * alpha;
    const spikeErr = Math.hypot(point.xPx - interpX, point.yPx - interpY);
    const neighborSpan = Math.hypot(next.xPx - prev.xPx, next.yPx - prev.yPx);
    if (spikeErr > 12 && spikeErr > neighborSpan * 0.72) {
      return { ...point, xPx: interpX, yPx: interpY };
    }
    return { ...point };
  });

  return despiked.map((point, idx) => {
    if (point.isKeyframe) {
      return { ...point };
    }

    // Local linear fit in seconds preserves constant velocity even at
    // clip boundaries and on variable-frame-rate footage.
    let sw = 0, st = 0, stt = 0;
    let sx = 0, sy = 0, stx = 0, sty = 0;
    for (let offset = -windowRadius; offset <= windowRadius; offset++) {
      const sample = despiked[idx + offset];
      if (!sample) continue;
      const t = sample.timeSec - point.timeSec;
      const w = windowRadius + 1 - Math.abs(offset);
      sw += w;
      st += w*t;
      stt += w*t*t;
      sx += w*sample.xPx;
      sy += w*sample.yPx;
      stx += w*t*sample.xPx;
      sty += w*t*sample.yPx;
    }
    const det = sw*stt - st*st;
    if (det < 1e-12) return { ...point };
    return {
      ...point,
      xPx: (sx*stt - st*stx) / det,
      yPx: (sy*stt - st*sty) / det,
    };
  });
}

export function classifyVbtZone(meanConcentricVelocityMs: number): string {
  if (meanConcentricVelocityMs >= 1.0) return 'Speed-Strength';
  if (meanConcentricVelocityMs >= 0.75) return 'Strength-Speed';
  if (meanConcentricVelocityMs >= 0.5) return 'Hypertrophy / Force';
  if (meanConcentricVelocityMs >= 0.3) return 'Max Strength';
  return 'Max Effort Grinder';
}

function computeSignedAnteriorCm(
  xPx: number,
  centerLineXPx: number,
  pixelsPerMeter: number,
  facing: FacingDirection,
): number {
  const dxCm = ((xPx - centerLineXPx) / pixelsPerMeter) * 100;
  return facing === 'right' ? dxCm : -dxCm;
}

function segmentLiftPhases(
  points: RawTrackPoint[],
  vyMsList: number[],
  yCmList: number[],
  liftType: LiftType,
): LiftPhase[] {
  const n = points.length;
  if (n === 0) return [];
  const phases: LiftPhase[] = new Array(n).fill('setup');
  const vThreshold = 0.055;

  const minYCm = Math.min(...yCmList);
  const maxYCm = Math.max(...yCmList);
  const rom = maxYCm - minYCm;
  if (rom < 2) return phases;

  const bottomBand = Math.max(2.5, rom * 0.1);
  const topBand = Math.max(3.0, rom * 0.14);

  if (
    liftType === 'deadlift' ||
    liftType === 'ohp' ||
    liftType === 'clean_press' ||
    liftType === 'clean_jerk'
  ) {
    // Ascent-first lifts across any number of reps
    const isCompound = liftType === 'clean_press' || liftType === 'clean_jerk';
    let lastDir: 'up' | 'down' | null = null;

    for (let i = 0; i < n; i++) {
      const vy = vyMsList[i];
      const yCm = yCmList[i];
      if (vy > vThreshold) {
        phases[i] = 'concentric';
        lastDir = 'up';
      } else if (vy < -vThreshold) {
        phases[i] = 'eccentric';
        lastDir = 'down';
      } else if (yCm <= minYCm + bottomBand) {
        phases[i] = 'setup';
      } else if (yCm >= maxYCm - topBand) {
        phases[i] = 'lockout';
      } else if (isCompound && yCm > minYCm + rom * 0.25 && yCm < minYCm + rom * 0.88) {
        // Front-rack pause / transition between clean and press/jerk
        phases[i] = 'bottom';
      } else {
        phases[i] = lastDir === 'up' ? 'lockout' : 'setup';
      }
    }
    return phases;
  }

  // Squat & Bench across any number of reps: start at top (setup), descend (eccentric), bottom, ascend (concentric), lockout
  let hasDescended = false;
  let lastDir: 'up' | 'down' | null = null;

  for (let i = 0; i < n; i++) {
    const vy = vyMsList[i];
    const yCm = yCmList[i];
    if (vy < -vThreshold) {
      hasDescended = true;
      phases[i] = 'eccentric';
      lastDir = 'down';
    } else if (vy > vThreshold) {
      phases[i] = 'concentric';
      lastDir = 'up';
    } else if (!hasDescended && yCm >= maxYCm - topBand) {
      phases[i] = 'setup';
    } else if (yCm <= minYCm + bottomBand) {
      phases[i] = 'bottom';
    } else if (yCm >= maxYCm - topBand) {
      phases[i] = 'lockout';
    } else {
      phases[i] = lastDir === 'down' ? 'bottom' : 'lockout';
    }
  }

  return phases;
}

function detectStickingPoint(
  points: KinematicPoint[],
  verticalRomCm: number,
  liftType: LiftType,
): { velocityMs: number | null; heightPct: number | null } {
  // For compound clean & press / clean & jerk, evaluate sticking point only in the final press/jerk drive above rack (>60% ROM)
  const concentric =
    liftType === 'clean_press' || liftType === 'clean_jerk'
      ? points.filter((p) => p.phase === 'concentric' && p.yCm >= verticalRomCm * 0.58)
      : points.filter((p) => p.phase === 'concentric');

  if (concentric.length < 7 || verticalRomCm <= 5) {
    return { velocityMs: null, heightPct: null };
  }

  let firstPeakIdx = 0;
  let firstPeakVal = -Infinity;
  const searchLimit = Math.max(2, Math.floor(concentric.length * 0.65));
  for (let i = 1; i < searchLimit; i++) {
    if (concentric[i].vyMs > firstPeakVal) {
      firstPeakVal = concentric[i].vyMs;
      firstPeakIdx = i;
    }
    if (i > 1 && concentric[i].vyMs < concentric[i - 1].vyMs * 0.96 && firstPeakVal > 0.2) {
      break;
    }
  }

  let minIdx = -1;
  let minVel = Infinity;
  for (let i = firstPeakIdx + 1; i < concentric.length - 2; i++) {
    const heightPct = (concentric[i].yCm / verticalRomCm) * 100;
    if (heightPct < 15 || heightPct > 88) continue;
    if (concentric[i].vyMs < minVel) {
      minVel = concentric[i].vyMs;
      minIdx = i;
    }
  }

  if (minIdx === -1) {
    return { velocityMs: null, heightPct: null };
  }

  const peakBefore = Math.max(...concentric.slice(0, minIdx + 1).map((p) => p.vyMs));
  const reboundSlice = concentric
    .slice(minIdx + 1)
    .filter((p) => (p.yCm / verticalRomCm) * 100 <= 94);
  const peakAfter =
    reboundSlice.length > 0 ? Math.max(...reboundSlice.map((p) => p.vyMs)) : minVel;

  if (minVel < peakBefore * 0.88 && peakAfter >= minVel * 1.08 && peakAfter - minVel >= 0.04) {
    const heightPct = Math.max(15, Math.min(88, (concentric[minIdx].yCm / verticalRomCm) * 100));
    return {
      velocityMs: Number(minVel.toFixed(2)),
      heightPct: Number(heightPct.toFixed(0)),
    };
  }

  return { velocityMs: null, heightPct: null };
}

export function generateLiftFeedback(params: {
  liftType: LiftType;
  implement: ImplementType;
  meanConcentricVelocityMs: number;
  peakConcentricVelocityMs: number;
  maxDeviationCm: number;
  anteriorDriftCm: number;
  posteriorDriftCm: number;
  pathEfficiencyPct: number;
  stickingPointVelocityMs: number | null;
  stickingPointHeightPct: number | null;
  verticalRomCm: number;
  subjectHeightCm?: number;
  reps?: RepSummary[];
}): FeedbackItem[] {
  const {
    liftType,
    implement,
    meanConcentricVelocityMs,
    maxDeviationCm,
    anteriorDriftCm,
    posteriorDriftCm,
    pathEfficiencyPct,
    stickingPointVelocityMs,
    stickingPointHeightPct,
    verticalRomCm,
    subjectHeightCm,
    reps,
  } = params;

  const spec = IMPLEMENT_SPECS[implement];
  const heightScale = computeHeightScaleRatio(subjectHeightCm);
  const offsetBonus = spec.bodyOffsetCm * heightScale;
  const implName = spec.label;
  const items: FeedbackItem[] = [];

  if (liftType === 'deadlift') {
    const issueLimit = 3.5 * heightScale + offsetBonus;
    const tightLimit = 2.5 * heightScale + offsetBonus;
    if (anteriorDriftCm > issueLimit) {
      items.push({
        id: 'dl-forward-drift',
        severity: 'issue',
        metricLabel: `${anteriorDriftCm.toFixed(1)} cm anterior (${implName})`,
        title: `${implName} drifting forward away from shins`,
        detail:
          `With a ${implName.toLowerCase()} (${spec.diameterMm} mm diameter), drift exceeded the ${issueLimit.toFixed(1)} cm clearance envelope, increasing lumbar moment arm.`,
        cue:
          implement === 'log'
            ? 'Set hips slightly higher to clear the log cylinder over the knees and pull lats tight into your shins.'
            : implement === 'axle'
              ? 'Lock your grip early and keep the thick axle dragging against your shins to counter non-rotating sleeve drag.'
              : 'Pull slack out with lats engaged ("squeeze oranges in armpits") and drag the bar up the shins.',
      });
    } else if (maxDeviationCm <= tightLimit) {
      items.push({
        id: 'dl-path-tight',
        severity: 'optimal',
        metricLabel: `${maxDeviationCm.toFixed(1)} cm max drift`,
        title: `Locked vertical ${implName.toLowerCase()} path over mid-foot`,
        detail:
          `Horizontal travel stayed within the ${tightLimit.toFixed(1)} cm ${implName.toLowerCase()} envelope, keeping the center of mass stacked over mid-foot.`,
        cue: 'Maintain current wedge tension and lat engagement at setup.',
      });
    } else {
      items.push({
        id: 'dl-moderate-drift',
        severity: 'caution',
        metricLabel: `${maxDeviationCm.toFixed(1)} cm drift`,
        title: 'Slight horizontal sway around knee pass',
        detail:
          'Minor bar path bow detected near knee height, reducing vertical transfer efficiency slightly.',
        cue: 'Time knee extension slightly later so shins clear cleanly without pushing the implement forward.',
      });
    }

    if (stickingPointVelocityMs !== null && stickingPointVelocityMs < 0.35) {
      items.push({
        id: 'dl-sticking',
        severity: 'caution',
        metricLabel: `${stickingPointVelocityMs.toFixed(2)} m/s @ ${stickingPointHeightPct}% ROM`,
        title: 'Mid-shin / knee-level sticking zone',
        detail: `Speed dipped to ${stickingPointVelocityMs.toFixed(2)} m/s around ${stickingPointHeightPct}% of pull height before lockout acceleration.`,
        cue: 'Add paused pulls 2 cm below the knee to reinforce quad drive and back angle.',
      });
    }
  } else if (liftType === 'squat') {
    const antLimit = 4.0 * heightScale + (implement === 'log' ? 2.0 : 0);
    if (anteriorDriftCm > antLimit) {
      items.push({
        id: 'sq-forward-shift',
        severity: 'issue',
        metricLabel: `${anteriorDriftCm.toFixed(1)} cm forward`,
        title: `Forward ${implName.toLowerCase()} pitch out of the hole`,
        detail:
          'The load shifted anteriorly past the mid-foot plane during bottom transition, signaling torso collapse or hips rising faster than shoulders.',
        cue: 'Drive upper back vertically out of the bottom and keep elbows pinned under the implement.',
      });
    } else if (posteriorDriftCm > 4.0) {
      items.push({
        id: 'sq-heel-drift',
        severity: 'caution',
        metricLabel: `${posteriorDriftCm.toFixed(1)} cm posterior`,
        title: 'Weight shifting toward heels on ascent',
        detail:
          'Trajectory drifted backward behind the starting plumb line, reducing quad leverage at mid-range.',
        cue: 'Distribute pressure across the tripod foot (big toe, pinky toe, heel) throughout ascent.',
      });
    } else {
      items.push({
        id: 'sq-vertical-stack',
        severity: 'optimal',
        metricLabel: `${pathEfficiencyPct.toFixed(0)}% efficiency`,
        title: 'Stacked mid-foot squat trajectory',
        detail:
          'Descent and ascent paths trace closely along the vertical plumb line with balanced hip-to-knee extension.',
        cue: 'Preserve bracing cadence and steady eccentric tempo.',
      });
    }

    if (stickingPointVelocityMs !== null && stickingPointHeightPct !== null) {
      items.push({
        id: 'sq-sticking',
        severity: stickingPointVelocityMs < 0.3 ? 'issue' : 'caution',
        metricLabel: `${stickingPointVelocityMs.toFixed(2)} m/s @ ${stickingPointHeightPct}% ROM`,
        title: 'Ascent sticking point detected',
        detail: `Velocity slowed to ${stickingPointVelocityMs.toFixed(2)} m/s at ${stickingPointHeightPct}% of ascent height where knee extensor torque peaks.`,
        cue: 'Program tempo or pin squats at the sticking height to build drive through the transition.',
      });
    }
  } else if (liftType === 'bench') {
    const maxJCurve = 11.0 + offsetBonus * 0.5;
    if (anteriorDriftCm >= 3.0 && anteriorDriftCm <= maxJCurve && posteriorDriftCm <= 3.5) {
      items.push({
        id: 'bp-j-curve',
        severity: 'optimal',
        metricLabel: `${anteriorDriftCm.toFixed(1)} cm J-curve`,
        title: `Optimal ${implName.toLowerCase()} J-curve press path`,
        detail:
          'Load traveled cleanly down and forward to the lower sternum, then pressed back over the shoulder joint early to shorten the moment arm.',
        cue: 'Keep driving the implement back toward the rack hooks immediately off the chest.',
      });
    } else if (anteriorDriftCm < 2.0) {
      items.push({
        id: 'bp-too-vertical',
        severity: 'caution',
        metricLabel: `${anteriorDriftCm.toFixed(1)} cm horizontal`,
        title: 'Overly vertical press path',
        detail:
          'Minimal horizontal travel off the chest keeps the load farther from the shoulder axis during the toughest press phase.',
        cue: 'Touch slightly lower on the sternum with tucked elbows (45°), then press up and back toward the eyes.',
      });
    } else {
      items.push({
        id: 'bp-excess-flare',
        severity: 'issue',
        metricLabel: `${maxDeviationCm.toFixed(1)} cm drift`,
        title: 'Excessive horizontal bar wander',
        detail:
          'Large horizontal excursion off the chest-to-lockout arc indicates unstable scapular retraction or early elbow flare.',
        cue: 'Pin shoulder blades into the bench before unrack and maintain wrist stack over elbows.',
      });
    }

    if (stickingPointVelocityMs !== null && stickingPointHeightPct !== null) {
      items.push({
        id: 'bp-sticking',
        severity: 'caution',
        metricLabel: `${stickingPointVelocityMs.toFixed(2)} m/s @ ${stickingPointHeightPct}% ROM`,
        title: 'Mid-press deceleration zone',
        detail: `Bar velocity dipped to ${stickingPointVelocityMs.toFixed(2)} m/s about ${stickingPointHeightPct}% off the chest during the triceps transition.`,
        cue: 'Use Spoto presses or board presses to reinforce acceleration through mid-range.',
      });
    }
  } else if (liftType === 'ohp') {
    const forwardLimit = 3.5 * heightScale + offsetBonus;
    if (anteriorDriftCm > forwardLimit) {
      items.push({
        id: 'ohp-forward-drift',
        severity: 'issue',
        metricLabel: `${anteriorDriftCm.toFixed(1)} cm anterior (${implName})`,
        title: `${implName} drifting forward in front of mid-foot`,
        detail:
          `Horizontal travel exceeded the ${forwardLimit.toFixed(1)} cm ${implName.toLowerCase()} face-clearance envelope, lengthening the overhead shoulder lever arm.`,
        cue:
          implement === 'log'
            ? 'Tilt your chin slightly back on the chest shelf, drive up vertically, and push your head through early once the log clears your nose.'
            : 'Tuck your chin slightly on initiation, press straight up, and push your head through the window as soon as the bar passes your forehead.',
      });
    } else if (maxDeviationCm <= forwardLimit) {
      items.push({
        id: 'ohp-stacked-line',
        severity: 'optimal',
        metricLabel: `${maxDeviationCm.toFixed(1)} cm max drift`,
        title: `Stacked vertical ${implName.toLowerCase()} overhead path`,
        detail:
          `Clean face clearance within the ${forwardLimit.toFixed(1)} cm ${implName.toLowerCase()} envelope with direct mid-foot wrist stack at lockout.`,
        cue: 'Keep glutes and ribs braced tight to prevent lumbar hyperextension at lockout.',
      });
    } else {
      items.push({
        id: 'ohp-posterior-lean',
        severity: 'caution',
        metricLabel: `${posteriorDriftCm.toFixed(1)} cm posterior`,
        title: 'Early backward lean during press',
        detail:
          'Load shifted behind the starting rack plane early, which can overload the lower back if thoracic extension compensates.',
        cue: 'Keep ribs stacked over pelvis and initiate vertically before pushing the torso through.',
      });
    }

    if (stickingPointVelocityMs !== null && stickingPointHeightPct !== null) {
      items.push({
        id: 'ohp-sticking',
        severity: stickingPointVelocityMs < 0.28 ? 'issue' : 'caution',
        metricLabel: `${stickingPointVelocityMs.toFixed(2)} m/s @ ${stickingPointHeightPct}% ROM`,
        title: 'Forehead-level pressing sticking point',
        detail: `Speed slowed to ${stickingPointVelocityMs.toFixed(2)} m/s around ${stickingPointHeightPct}% of press height where deltoid leverage transitions to triceps.`,
        cue: 'Add pin overhead presses at eye height and speed reps from the collarbone.',
      });
    }
  } else if (liftType === 'clean_press') {
    const loopLimit = 5.0 * heightScale + offsetBonus;
    const sequenceLabel =
      implement === 'log'
        ? 'pick, lap, clean, and press'
        : implement === 'axle'
          ? 'belt pull, shoulder clean, and press'
          : 'clean pull, rack, and overhead press';

    if (anteriorDriftCm > loopLimit) {
      items.push({
        id: 'cp-bar-loop',
        severity: 'issue',
        metricLabel: `${anteriorDriftCm.toFixed(1)} cm forward (${implName})`,
        title: `${implName} looping forward during ${sequenceLabel}`,
        detail:
          `Forward travel exceeded ${loopLimit.toFixed(1)} cm for a ${implName.toLowerCase()} (${spec.diameterMm} mm), pulling weight onto the toes during the ${implement === 'log' ? 'lap-to-chest roll' : implement === 'axle' ? 'belt-to-shoulder turnover' : 'clean turnover'} or press drive.`,
        cue:
          implement === 'log'
            ? 'Pick and lap the log high on your thighs, roll your elbows underneath to rack on the upper chest shelf, and press straight through the heels.'
            : implement === 'axle'
              ? 'Pull the axle smoothly to your stomach/belt, switch grip cleanly to pop it to your shoulders, and brace before pressing overhead.'
              : 'Keep the barbell sweeping close into the upper thigh, extend vertically, and re-brace before driving the press overhead.',
      });
    } else {
      items.push({
        id: 'cp-tight-path',
        severity: 'optimal',
        metricLabel: `${maxDeviationCm.toFixed(1)} cm max drift`,
        title: `Tight ${implName.toLowerCase()} ${sequenceLabel} stack`,
        detail:
          `${implement === 'log' ? 'Pick, lap, chest clean, and overhead press' : implement === 'axle' ? 'Belt pull, shoulder clean, and overhead press' : 'Pull, rack stabilization, and overhead press'} stayed within the ${loopLimit.toFixed(1)} cm ${implName.toLowerCase()} body-clearance envelope.`,
        cue:
          implement === 'log'
            ? 'Keep elbows high under the log cylinder on the chest shelf so the overhead press fires vertically.'
            : implement === 'axle'
              ? 'Lock elbows forward on the shoulder rack so the thick axle drives straight overhead without forward drift.'
              : 'Keep elbows high in the rack position so the overhead press fires vertically.',
      });
    }

    items.push({
      id: 'cp-peak-drive',
      severity: params.peakConcentricVelocityMs >= 1.1 ? 'optimal' : 'caution',
      metricLabel: `${params.peakConcentricVelocityMs.toFixed(2)} m/s peak`,
      title:
        params.peakConcentricVelocityMs >= 1.1
          ? `Strong ${implement === 'log' ? 'lap-to-clean' : implement === 'axle' ? 'belt-to-shoulder' : 'pull'} acceleration & press`
          : `Moderate ${implement === 'log' ? 'lap-to-clean' : implement === 'axle' ? 'belt-to-shoulder' : 'pull'} acceleration`,
      detail: `Peak speed reached ${params.peakConcentricVelocityMs.toFixed(2)} m/s across the ${sequenceLabel} phases.`,
      cue:
        implement === 'log'
          ? 'Drive hips aggressively from the lap to roll the log high onto your chest before initiating the strict press.'
          : implement === 'axle'
            ? 'Use a crisp hip pop from the stomach/belt to clean the non-rotating axle cleanly onto your shoulders.'
            : params.peakConcentricVelocityMs >= 1.1
              ? 'Preserve patient first pull off the floor before exploding through hip extension.'
              : 'Finish full leg and hip extension vertically before pulling under to rack higher.',
    });
  } else {
    const loopLimit = 5.5 * heightScale + offsetBonus;
    const sequenceLabel =
      implement === 'log'
        ? 'pick, lap, clean, and jerk'
        : implement === 'axle'
          ? 'belt pull, shoulder clean, and jerk'
          : 'clean and jerk';

    if (anteriorDriftCm > loopLimit) {
      items.push({
        id: 'cj-horizontal-loop',
        severity: 'issue',
        metricLabel: `${anteriorDriftCm.toFixed(1)} cm forward (${implName})`,
        title: `Horizontal ${implName.toLowerCase()} loop on ${sequenceLabel}`,
        detail:
          `Excursion exceeded the ${loopLimit.toFixed(1)} cm ${implName.toLowerCase()} threshold during ${implement === 'log' ? 'the lap-to-rack roll or jerk drive' : implement === 'axle' ? 'the belt-to-shoulder clean or jerk drive' : 'turnover or jerk drive'}, reducing overhead catch stability.`,
        cue:
          implement === 'log'
            ? 'Keep the log tucked tight in the lap, roll it vertically onto the upper chest, then dip straight down and drive the jerk behind your ears.'
            : implement === 'axle'
              ? 'Keep the axle close to your stomach/belt before popping to the shoulders, then dip vertically without letting the thick bar drift forward.'
              : 'Stay over the implement past the knees, dip straight vertically for the jerk, and drive straight up behind the ears.',
      });
    } else {
      items.push({
        id: 'cj-vertical-jerk',
        severity: 'optimal',
        metricLabel: `${maxDeviationCm.toFixed(1)} cm max drift`,
        title: `Balanced vertical ${implName.toLowerCase()} ${sequenceLabel}`,
        detail:
          `${implement === 'log' ? 'Pick, lap, chest clean, and jerk drive' : implement === 'axle' ? 'Stomach/belt pull, shoulder clean, and jerk drive' : 'Both the clean turnover and overhead jerk drive'} aligned cleanly within the ${loopLimit.toFixed(1)} cm ${implName.toLowerCase()} envelope.`,
        cue: 'Keep the dip torso upright and punch aggressively into the overhead lockout.',
      });
    }

    items.push({
      id: 'cj-explosive-power',
      severity: params.peakConcentricVelocityMs >= 1.25 ? 'optimal' : 'caution',
      metricLabel: `${params.peakConcentricVelocityMs.toFixed(2)} m/s peak`,
      title:
        params.peakConcentricVelocityMs >= 1.25
          ? `Explosive ${implement === 'log' ? 'clean & jerk' : implement === 'axle' ? 'belt-to-shoulder & jerk' : 'triple-extension & jerk'} speed`
          : `Moderate ${implement === 'log' ? 'clean / jerk' : implement === 'axle' ? 'shoulder clean / jerk' : 'second-pull / jerk'} drive speed`,
      detail: `Peak velocity hit ${params.peakConcentricVelocityMs.toFixed(2)} m/s across the ${sequenceLabel} phases.`,
      cue:
        params.peakConcentricVelocityMs >= 1.25
          ? 'Explosive timing supports heavy attempts; keep dip depth shallow and crisp.'
          : 'Focus on rapid knee/ankle rebound out of the jerk dip without pausing at the bottom.',
    });
  }

  const zone = classifyVbtZone(meanConcentricVelocityMs);
  const romNote =
    subjectHeightCm && subjectHeightCm > 0
      ? ` Vertical ROM (${verticalRomCm.toFixed(0)} cm) equals ${((verticalRomCm / subjectHeightCm) * 100).toFixed(0)}% of subject height (${subjectHeightCm.toFixed(0)} cm).`
      : '';
  items.push({
    id: 'vbt-summary',
    severity: meanConcentricVelocityMs >= 0.45 ? 'optimal' : 'caution',
    metricLabel: `${meanConcentricVelocityMs.toFixed(2)} m/s MCV`,
    title: `${zone} velocity profile`,
    detail: `Mean concentric speed of ${meanConcentricVelocityMs.toFixed(2)} m/s corresponds to ${zone.toLowerCase()} mechanical demand.${romNote}`,
    cue:
      meanConcentricVelocityMs < 0.35
        ? 'High mechanical fatigue — limit additional sets at this load or reduce 5–7% to preserve crisp bar speed.'
        : 'Bar speed supports crisp technical execution; maintain compensatory acceleration intent on every rep.',
  });

  if (reps && reps.length > 1) {
    const firstVel = reps[0].meanConcentricVelocityMs;
    const lastVel = reps[reps.length - 1].meanConcentricVelocityMs;
    const dropPct = firstVel > 0.05 ? ((firstVel - lastVel) / firstVel) * 100 : 0;
    const roundedDrop = Math.round(dropPct);
    items.push({
      id: 'multi-rep-fatigue',
      severity: roundedDrop > 20 ? 'caution' : 'optimal',
      metricLabel: `${reps.length} reps · ${roundedDrop >= 0 ? `-${roundedDrop}%` : `+${Math.abs(roundedDrop)}%`} vel`,
      title:
        roundedDrop > 20
          ? `Velocity drop of ${roundedDrop}% across ${reps.length} reps`
          : `Consistent bar speed across ${reps.length} reps`,
      detail: `Rep 1 averaged ${firstVel.toFixed(2)} m/s vs Rep ${reps.length} at ${lastVel.toFixed(2)} m/s across the full set.`,
      cue:
        roundedDrop > 20
          ? 'Velocity loss above 20% signals rising neuromuscular fatigue; consider capping the set or resting longer before the next set.'
          : 'Velocity stayed tightly grouped across repetitions, supporting repeatable power output.',
    });
  }

  return items;
}

// Assign half of each time interval to each endpoint. The weights
// sum to elapsed time, including for irregularly spaced observations.
function phaseStats(points: KinematicPoint[], phase: LiftPhase) {
  let duration = 0, distance = 0;
  points.forEach((p,i) => {
    if (p.phase !== phase) return;
    const dt = ((points[i+1] ?? p).timeSec - (points[i-1] ?? p).timeSec) / 2;
    duration += dt;
    distance += dt * Math.abs(p.vyMs);
  });
  return { duration, mean: duration ? distance / duration : 0 };
}

function detectRepSummaries(
  points: KinematicPoint[],
  liftType: LiftType,
  overallRomCm: number,
  expectedReps?: number,
): RepSummary[] {
  if (points.length < 4) return [];

  // Identify concentric bursts
  const bursts: Array<{ startIdx: number; endIdx: number }> = [];
  let runStart: number | null = null;
  for (let i = 0; i < points.length; i++) {
    if (points[i].phase === 'concentric') {
      if (runStart === null) runStart = i;
    } else if (runStart !== null) {
      bursts.push({ startIdx: runStart, endIdx: i - 1 });
      runStart = null;
    }
  }
  if (runStart !== null) {
    bursts.push({ startIdx: runStart, endIdx: points.length - 1 });
  }

  // Merge micro-gaps (<= 2 non-concentric samples) inside a single pull/press
  const merged: Array<{ startIdx: number; endIdx: number }> = [];
  for (const b of bursts) {
    const prev = merged[merged.length - 1];
    if (prev && b.startIdx - prev.endIdx <= 3) {
      prev.endIdx = b.endIdx;
    } else {
      merged.push({ ...b });
    }
  }

  // Group concentric bursts into full reps:
  // - Compound lifts (Clean & Press / Clean & Jerk): merge multi-stage clean (pick/lap/belt -> shoulder) + press/jerk into 1 rep
  // - Single-ascent lifts (Squat / Bench / Deadlift / OHP): merge mid-rep sticking-point pauses unless an eccentric descent >= 12% ROM separates them
  const isCompound = liftType === 'clean_press' || liftType === 'clean_jerk';
  const grouped: Array<{ startIdx: number; endIdx: number }> = [];
  for (const seg of merged) {
    const prev = grouped[grouped.length - 1];
    if (prev && overallRomCm > 10) {
      const prevMaxY = Math.max(...points.slice(prev.startIdx, prev.endIdx + 1).map((p) => p.yCm));
      const gapSlice = points.slice(prev.endIdx, seg.startIdx + 1);
      const gapMinY = Math.min(...gapSlice.map((p) => p.yCm));
      const gapDur = points[seg.startIdx].timeSec - points[prev.endIdx].timeSec;
      const descentDropCm = prevMaxY - gapMinY;

      if (isCompound) {
        if (
          prevMaxY < overallRomCm * 0.8 &&
          gapMinY > overallRomCm * 0.18 &&
          (expectedReps !== undefined || gapDur <= 2.5)
        ) {
          prev.endIdx = seg.endIdx;
          continue;
        }
      } else if (descentDropCm < Math.max(4, overallRomCm * 0.12) && gapDur <= 1.2) {
        // Sticking-point slowdown or brief mid-ascent pause within the same rep
        prev.endIdx = seg.endIdx;
        continue;
      }
    }
    grouped.push({ ...seg });
  }

  // Rank by net rise so dips during a clean cannot inflate a partial effort.
  // The requested count is a ceiling. Never fill missing slots with small moves.
  const candidates = grouped.map(seg => {
    const start = points[seg.startIdx], end = points[seg.endIdx];
    return {seg, rise: end.yCm - start.yCm, duration: end.timeSec - start.timeSec};
  }).filter(c => c.duration >= 0.12 && c.rise >= 8);
  const largest = Math.max(0, ...candidates.map(c => c.rise));
  const valid = candidates
    .filter(c => c.rise >= largest * 0.55)
    .sort((a,b) => b.rise - a.rise)
    .slice(0, expectedReps)
    .map(c => c.seg)
    .sort((a,b) => a.startIdx - b.startIdx);

  // Preserve the measured path, but exclude rejected ascents from the set's
  // concentric velocity, peak power and sticking point calculations.
  if (expectedReps !== undefined) {
    let next = 0;
    points.forEach((point,i) => {
      while (next < valid.length && i > valid[next].endIdx) next++;
      if (point.phase === 'concentric' && (!valid[next] || i < valid[next].startIdx)) {
        point.phase = 'setup';
      }
    });
  }

  return valid.map((seg, idx) => {
    const repSlice = points.slice(seg.startIdx, seg.endIdx + 1);
    const conOnly = repSlice.filter((p) => p.phase === 'concentric');
    const meanVel = phaseStats(repSlice, 'concentric').mean;
    const peakVel = conOnly.length > 0 ? Math.max(...conOnly.map((p) => p.vyMs)) : 0;
    const maxDev = Math.max(...repSlice.map((p) => p.deviationCm));
    const ys = repSlice.map((p) => p.yCm);
    const rom = Math.max(...ys) - Math.min(...ys);
    let pathLen = 0, verticalTravel = 0;
    for (let i = 1; i < repSlice.length; i++) {
      verticalTravel += Math.abs(repSlice[i].yCm - repSlice[i-1].yCm);
      pathLen += Math.hypot(repSlice[i].xCm - repSlice[i - 1].xCm, repSlice[i].yCm - repSlice[i - 1].yCm);
    }
    const eff = pathLen > 0.5 ? Math.min(100, Math.max(0, (verticalTravel / pathLen) * 100)) : 100;
    return {
      repNumber: idx + 1,
      startSec: repSlice[0].timeSec,
      endSec: repSlice[repSlice.length - 1].timeSec,
      meanConcentricVelocityMs: meanVel,
      peakConcentricVelocityMs: peakVel,
      maxDeviationCm: maxDev,
      verticalRomCm: rom,
      pathEfficiencyPct: eff,
    };
  });
}

export function analyzeBarTrajectory(params: {
  expectedReps?: number;
  rawPoints: RawTrackPoint[];
  liftType: LiftType;
  implement?: ImplementType;
  facing: FacingDirection;
  loadKg: number;
  subjectHeightCm?: number;
  pixelsPerMeter: number;
  plateReferenceMm?: number;
  centerLineXPx?: number;
}): LiftAnalysis {
  const { rawPoints, liftType, facing, loadKg, subjectHeightCm, pixelsPerMeter } = params;
  const implement: ImplementType = params.implement ?? 'barbell';
  const safeScale = pixelsPerMeter > 1 ? pixelsPerMeter : 240;

  if (rawPoints.length < 2) {
    return {
      liftType,
      implement,
      facing,
      loadKg,
      subjectHeightCm,
      pixelsPerMeter: safeScale,
      centerLineXPx: rawPoints[0]?.xPx ?? 0,
      points: [],
      meanConcentricVelocityMs: 0,
      peakConcentricVelocityMs: 0,
      meanEccentricVelocityMs: 0,
      peakPowerWatts: 0,
      maxDeviationCm: 0,
      rmsDeviationCm: 0,
      anteriorDriftCm: 0,
      posteriorDriftCm: 0,
      verticalRomCm: 0,
      totalPathLengthCm: 0,
      pathEfficiencyPct: 100,
      concentricDurationSec: 0,
      eccentricDurationSec: 0,
      stickingPointVelocityMs: null,
      stickingPointHeightPct: null,
      vbtZone: 'No Motion',
      feedback: [],
    };
  }

  const smoothed = smoothTrajectory(rawPoints, 2);
  const centerLineXPx = params.centerLineXPx ?? smoothed[0].xPx;
  const maxYPx = Math.max(...smoothed.map((p) => p.yPx));
  const minYPx = Math.min(...smoothed.map((p) => p.yPx));
  const verticalRomCm = ((maxYPx - minYPx) / safeScale) * 100;

  const yCmList = smoothed.map((p) => ((maxYPx - p.yPx) / safeScale) * 100);
  const xCmList = smoothed.map((p) =>
    computeSignedAnteriorCm(p.xPx, centerLineXPx, safeScale, facing),
  );

  const vxMsList: number[] = [];
  const vyMsList: number[] = [];
  for (let i = 0; i < smoothed.length; i++) {
    const prevIdx = Math.max(0, i - 1);
    const nextIdx = Math.min(smoothed.length - 1, i + 1);
    const dt = smoothed[nextIdx].timeSec - smoothed[prevIdx].timeSec;
    if (dt <= 1e-5) {
      vxMsList.push(0);
      vyMsList.push(0);
    } else {
      const dxM = (smoothed[nextIdx].xPx - smoothed[prevIdx].xPx) / safeScale;
      const dyM = (smoothed[prevIdx].yPx - smoothed[nextIdx].yPx) / safeScale;
      vxMsList.push(dxM / dt);
      vyMsList.push(dyM / dt);
    }
  }

  const phases = segmentLiftPhases(smoothed, vyMsList, yCmList, liftType);

  const points: KinematicPoint[] = [];
  let totalPathLengthCm = 0, verticalTravelCm = 0;

  for (let i = 0; i < smoothed.length; i++) {
    const prevIdx = Math.max(0, i - 1);
    const nextIdx = Math.min(smoothed.length - 1, i + 1);
    const dt = smoothed[nextIdx].timeSec - smoothed[prevIdx].timeSec;
    const accelMs2 = dt > 1e-5 ? (vyMsList[nextIdx] - vyMsList[prevIdx]) / dt : 0;

    if (i > 0) {
      const segDxCm = ((smoothed[i].xPx - smoothed[i - 1].xPx) / safeScale) * 100;
      const segDyCm = ((smoothed[i].yPx - smoothed[i - 1].yPx) / safeScale) * 100;
      verticalTravelCm += Math.abs(segDyCm);
      totalPathLengthCm += Math.hypot(segDxCm, segDyCm);
    }

    const speedMs = Math.hypot(vxMsList[i], vyMsList[i]);
    const forceNewtons = Math.max(0, loadKg * (GRAVITY_MS2 + accelMs2));
    const powerWatts = Math.max(0, forceNewtons * Math.max(0, vyMsList[i]));

    points.push({
      timeSec: smoothed[i].timeSec,
      frameEndSec: rawPoints[i].frameEndSec,
      estimated: !rawPoints[i].isKeyframe && rawPoints[i].confidence < 0.55,
      // The marker follows the observation. The physical estimates below
      // use filtered coordinates so differentiation does not amplify jitter.
      xPx: rawPoints[i].frameEndSec && rawPoints[i].confidence >= 0.55 ? rawPoints[i].xPx : smoothed[i].xPx,
      yPx: rawPoints[i].frameEndSec && rawPoints[i].confidence >= 0.55 ? rawPoints[i].yPx : smoothed[i].yPx,
      xCm: xCmList[i],
      yCm: yCmList[i],
      vxMs: vxMsList[i],
      vyMs: vyMsList[i],
      speedMs,
      accelMs2,
      powerWatts,
      phase: phases[i],
      deviationCm: Math.abs(xCmList[i]),
    });
  }

  const reps = detectRepSummaries(points, liftType, verticalRomCm, params.expectedReps);
  const concentricPoints = points.filter((p) => p.phase === 'concentric');


  const { mean: meanConcentricVelocityMs, duration: concentricDurationSec } = phaseStats(points, 'concentric');
  const { mean: meanEccentricVelocityMs, duration: eccentricDurationSec } = phaseStats(points, 'eccentric');
  const peakConcentricVelocityMs =
    concentricPoints.length > 0
      ? Math.max(...concentricPoints.map((p) => Math.max(0, p.vyMs)))
      : 0;

  const peakPowerWatts =
    concentricPoints.length > 0 ? Math.max(...concentricPoints.map((p) => p.powerWatts)) : 0;

  const maxDeviationCm = Math.max(...points.map((p) => p.deviationCm));
  const rmsDeviationCm = Math.sqrt(
    points.reduce((acc, p) => acc + p.deviationCm * p.deviationCm, 0) / points.length,
  );

  const anteriorDriftCm = Math.max(0, ...points.map((p) => p.xCm));
  const posteriorDriftCm = Math.max(0, ...points.map((p) => -p.xCm));


  const sticking = detectStickingPoint(points, verticalRomCm, liftType);
  const vbtZone = classifyVbtZone(meanConcentricVelocityMs);


  // Fraction of path length along the vertical axis. A brief dip or rack
  // catch does not imply a full return to the initial height.
  const pathEfficiencyPct =
    totalPathLengthCm > 0.5 ? 100 * verticalTravelCm / totalPathLengthCm : 100;

  const romToHeightPct =
    subjectHeightCm && subjectHeightCm > 0
      ? Number(((verticalRomCm / subjectHeightCm) * 100).toFixed(1))
      : undefined;

  const feedback = params.expectedReps && !reps.length ? [] : generateLiftFeedback({
    liftType,
    implement,
    meanConcentricVelocityMs,
    peakConcentricVelocityMs,
    maxDeviationCm,
    anteriorDriftCm,
    posteriorDriftCm,
    pathEfficiencyPct,
    stickingPointVelocityMs: sticking.velocityMs,
    stickingPointHeightPct: sticking.heightPct,
    verticalRomCm,
    subjectHeightCm,
    reps,
  });

  return {
    liftType,
    implement,
    facing,
    loadKg,
    subjectHeightCm,
    romToHeightPct,
    pixelsPerMeter: safeScale,
    plateReferenceMm: params.plateReferenceMm,
    centerLineXPx,
    points,
    meanConcentricVelocityMs,
    peakConcentricVelocityMs,
    meanEccentricVelocityMs,
    peakPowerWatts,
    maxDeviationCm,
    rmsDeviationCm,
    anteriorDriftCm,
    posteriorDriftCm,
    verticalRomCm,
    totalPathLengthCm,
    pathEfficiencyPct,
    concentricDurationSec,
    eccentricDurationSec,
    stickingPointVelocityMs: sticking.velocityMs,
    stickingPointHeightPct: sticking.heightPct,
    vbtZone,
    feedback,
    expectedReps: params.expectedReps,
    reps,
  };
}
