import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBarTrajectory,
  calibratePixelsPerMeter,
  classifyVbtZone,
  smoothTrajectory,
} from './biomechanics';
import type { RawTrackPoint } from '../types/lift';

test('calibratePixelsPerMeter computes accurate scale from 450mm Olympic plate', () => {
  const pxPerMeter = calibratePixelsPerMeter(90); // 90px = 0.45m -> 200 px/m
  assert.equal(pxPerMeter, 200);
  assert.equal(calibratePixelsPerMeter(-10), 240); // fallback for invalid input
});

test('smoothTrajectory reduces single-frame pixel jitter while keeping keyframes exact', () => {
  const raw: RawTrackPoint[] = [
    { timeSec: 0.0, xPx: 100, yPx: 300, confidence: 1 },
    { timeSec: 0.1, xPx: 100, yPx: 290, confidence: 1 },
    { timeSec: 0.2, xPx: 115, yPx: 280, confidence: 1 }, // jitter spike
    { timeSec: 0.3, xPx: 100, yPx: 270, confidence: 1, isKeyframe: true },
    { timeSec: 0.4, xPx: 100, yPx: 260, confidence: 1 },
  ];
  const smoothed = smoothTrajectory(raw, 1);
  assert.ok(smoothed[2].xPx < 115, 'jitter spike should be attenuated');
  assert.equal(smoothed[3].xPx, 100, 'pinned keyframe must stay exact');
});

test('analyzeBarTrajectory calculates concentric velocity and deadlift forward drift correctly', () => {
  // Scale: 200 px/m (1 cm = 2 px). Pulls up 50 cm (100 px) in 1.0 s -> ~0.50 m/s
  // Athlete facing right, bar drifts +10 px (+5.0 cm anterior)
  const rawPoints: RawTrackPoint[] = [];
  const totalFrames = 31; // 0.00 to 1.50 s
  for (let i = 0; i < totalFrames; i++) {
    const t = i * 0.05;
    let yPx = 400;
    let xPx = 300;
    if (t <= 1.0) {
      const progress = t / 1.0;
      yPx = 400 - progress * 100; // rises 0.50m in 1s -> 0.50 m/s
      xPx = 300 + Math.sin(progress * Math.PI) * 10; // peaks at +10px (+5cm forward)
    } else {
      yPx = 300; // lockout hold
      xPx = 300;
    }
    rawPoints.push({ timeSec: t, xPx, yPx, confidence: 0.98 });
  }

  const result = analyzeBarTrajectory({
    rawPoints,
    liftType: 'deadlift',
    facing: 'right',
    loadKg: 180,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.ok(
    result.verticalRomCm >= 48 && result.verticalRomCm <= 52,
    `Expected ~50cm ROM, got ${result.verticalRomCm}`,
  );
  assert.ok(
    result.meanConcentricVelocityMs >= 0.42 && result.meanConcentricVelocityMs <= 0.58,
    `Expected ~0.50 m/s MCV, got ${result.meanConcentricVelocityMs}`,
  );
  assert.ok(
    result.anteriorDriftCm >= 3.8 && result.anteriorDriftCm <= 5.2,
    `Expected ~4-5cm anterior drift, got ${result.anteriorDriftCm}`,
  );
  assert.ok(
    result.feedback.some((item) => item.id === 'dl-forward-drift'),
    'Expected deadlift forward drift coaching cue when anterior drift > 3.5 cm',
  );
});

test('analyzeBarTrajectory detects squat eccentric/bottom/concentric phases and left-facing drift', () => {
  // Scale: 200 px/m. Facing LEFT: decreasing xPx means anterior drift!
  const rawPoints: RawTrackPoint[] = [];
  // 0..1s: descend 60cm (120px). 1..2s: ascend 60cm (120px) with -12px (6cm anterior for left-facing)
  for (let i = 0; i <= 40; i++) {
    const t = i * 0.05;
    let yPx: number;
    let xPx = 320;
    if (t <= 1.0) {
      yPx = 200 + t * 120; // down to 320
    } else {
      const up = t - 1.0;
      yPx = 320 - up * 120; // back up to 200
      xPx = 320 - Math.sin(up * Math.PI) * 12; // -12px -> +6cm anterior for left facing
    }
    rawPoints.push({ timeSec: t, xPx, yPx, confidence: 0.99 });
  }

  const result = analyzeBarTrajectory({
    rawPoints,
    liftType: 'squat',
    facing: 'left',
    loadKg: 140,
    pixelsPerMeter: 200,
    centerLineXPx: 320,
  });

  const hasEccentric = result.points.some((p) => p.phase === 'eccentric');
  const hasConcentric = result.points.some((p) => p.phase === 'concentric');
  assert.equal(hasEccentric, true);
  assert.equal(hasConcentric, true);
  assert.ok(result.anteriorDriftCm >= 4.2, `Left-facing -dx must map to anterior drift, got ${result.anteriorDriftCm}`);
  assert.ok(result.feedback.some((f) => f.id === 'sq-forward-shift'));
});

test('analyzeBarTrajectory recognizes optimal J-curve bench press path', () => {
  // Bench press facing right: starts at x=300, descends down+forward (+6cm = +12px), presses back to x=300
  const rawPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i * 0.05;
    const norm = t / 2.0; // 0..1
    const depth = Math.sin(norm * Math.PI); // 0 -> 1 -> 0
    const yPx = 220 + depth * 80; // 40cm stroke
    const xPx = 300 + depth * 12; // +6cm J-curve toward lower sternum
    rawPoints.push({ timeSec: t, xPx, yPx, confidence: 0.99 });
  }

  const result = analyzeBarTrajectory({
    rawPoints,
    liftType: 'bench',
    facing: 'right',
    loadKg: 100,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.ok(
    result.feedback.some((f) => f.id === 'bp-j-curve' && f.severity === 'optimal'),
    'Should recognize healthy J-curve bench press path',
  );
  assert.equal(classifyVbtZone(0.85), 'Strength-Speed');
});

test('smooth deadlift pull without mid-range dip does not falsely flag 99% ROM lockout deceleration', () => {
  const rawPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i * 0.05;
    const u = Math.min(1, t / 1.2);
    const smoothProgress = u * u * (3 - 2 * u);
    rawPoints.push({
      timeSec: t,
      xPx: 300,
      yPx: 400 - smoothProgress * 120,
      confidence: 0.99,
    });
  }
  const result = analyzeBarTrajectory({
    rawPoints,
    liftType: 'deadlift',
    facing: 'right',
    loadKg: 160,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });
  assert.equal(result.stickingPointVelocityMs, null);
});

test('analyzeBarTrajectory evaluates overhead press stacked path and forward drift', () => {
  const rawPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i * 0.05;
    const u = Math.min(1, t / 1.1);
    rawPoints.push({
      timeSec: t,
      xPx: 300 + Math.sin(u * Math.PI) * 10, // +5cm anterior drift
      yPx: 320 - u * 120,
      confidence: 0.99,
    });
  }
  const result = analyzeBarTrajectory({
    rawPoints,
    liftType: 'ohp',
    facing: 'right',
    loadKg: 75,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });
  assert.ok(result.feedback.some((f) => f.id === 'ohp-forward-drift' && f.severity === 'issue'));
});

test('analyzeBarTrajectory evaluates clean & press and clean & jerk explosive pull profiles', () => {
  const rawPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i * 0.05;
    const u = Math.min(1, t / 1.5);
    // Rapid vertical pull 150cm (300px at 200px/m)
    rawPoints.push({
      timeSec: t,
      xPx: 300 + Math.sin(u * Math.PI * 2) * 5,
      yPx: 420 - u * 300,
      confidence: 0.99,
    });
  }
  const cpResult = analyzeBarTrajectory({
    rawPoints,
    liftType: 'clean_press',
    facing: 'right',
    loadKg: 95,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });
  assert.ok(cpResult.feedback.some((f) => f.id === 'cp-tight-path' && f.severity === 'optimal'));

  const cjResult = analyzeBarTrajectory({
    rawPoints,
    liftType: 'clean_jerk',
    facing: 'right',
    loadKg: 115,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });
  assert.ok(cjResult.feedback.some((f) => f.id === 'cj-vertical-jerk' && f.severity === 'optimal'));
  assert.ok(cjResult.peakConcentricVelocityMs >= 1.0);
});

test('analyzeBarTrajectory adjusts clearance thresholds by implement (barbell vs axle vs log)', () => {
  // Simulate Clean & Press with +6.5 cm anterior clearance around torso/face
  const rawPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i * 0.05;
    const u = Math.min(1, t / 1.5);
    rawPoints.push({
      timeSec: t,
      xPx: 300 + Math.sin(u * Math.PI) * 13, // +6.5 cm at 200 px/m
      yPx: 420 - u * 290,
      confidence: 0.99,
    });
  }

  const barbellRes = analyzeBarTrajectory({
    rawPoints,
    liftType: 'clean_press',
    implement: 'barbell',
    facing: 'right',
    loadKg: 100,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });
  assert.equal(barbellRes.implement, 'barbell');
  assert.ok(
    barbellRes.feedback.some((f) => f.id === 'cp-bar-loop' && f.severity === 'issue'),
    '6.5cm drift should flag bar loop issue on 28.5mm barbell',
  );

  const logRes = analyzeBarTrajectory({
    rawPoints,
    liftType: 'clean_press',
    implement: 'log',
    facing: 'right',
    loadKg: 100,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });
  assert.equal(logRes.implement, 'log');
  assert.ok(
    logRes.feedback.some((f) => f.id === 'cp-tight-path' && f.severity === 'optimal'),
    '6.5cm clearance should be optimal for a ~270mm Strongman log',
  );

  const axleRes = analyzeBarTrajectory({
    rawPoints,
    liftType: 'deadlift',
    implement: 'axle',
    facing: 'right',
    loadKg: 180,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });
  assert.equal(axleRes.implement, 'axle');
  assert.ok(
    axleRes.feedback.some((f) => f.metricLabel.includes('max drift') || f.title.toLowerCase().includes('axle')),
  );
});

test('clean_press segments pull, front-rack pause, and overhead press across full floor-to-lockout ROM', () => {
  // 200 px/m:
  // 0.0..0.7s: clean pull from y=420 up to rack y=240 (90cm)
  // 0.7..1.4s: stationary front-rack pause at y=240 (0.7s pause)
  // 1.4..2.2s: strict overhead press from y=240 up to y=140 (50cm) -> total 140cm ROM
  const rawPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 44; i++) {
    const t = i * 0.05;
    let yPx = 420;
    if (t <= 0.7) {
      yPx = 420 - (t / 0.7) * 180;
    } else if (t <= 1.4) {
      yPx = 240;
    } else {
      const p = Math.min(1, (t - 1.4) / 0.8);
      yPx = 240 - p * 100;
    }
    rawPoints.push({ timeSec: t, xPx: 300, yPx, confidence: 0.99 });
  }

  const res = analyzeBarTrajectory({
    rawPoints,
    liftType: 'clean_press',
    implement: 'axle',
    facing: 'right',
    loadKg: 90,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.ok(res.verticalRomCm >= 132, `Expected full floor-to-overhead ROM >= 132cm, got ${res.verticalRomCm}`);
  const rackPausePoints = res.points.filter((p) => p.timeSec >= 0.85 && p.timeSec <= 1.25);
  assert.ok(
    rackPausePoints.every((p) => p.phase === 'bottom'),
    'Front rack pause should segment as bottom rather than diluting concentric speed',
  );
  const pressPoints = res.points.filter((p) => p.timeSec >= 1.55 && p.timeSec <= 2.05);
  assert.ok(
    pressPoints.every((p) => p.phase === 'concentric'),
    'Overhead pressing phase after rack pause must segment as concentric',
  );
});

test('supports custom reference plate diameter and multi-rep detection', () => {
  assert.equal(calibratePixelsPerMeter(140, 0.35), 400);

  // Two squat reps: down -> up -> pause -> down -> up
  const rawPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i * 0.1;
    let yPx = 150;
    if (t <= 0.8) {
      yPx = 150 + (t / 0.8) * 160;
    } else if (t <= 1.6) {
      yPx = 310 - ((t - 0.8) / 0.8) * 160;
    } else if (t <= 2.0) {
      yPx = 150;
    } else if (t <= 2.8) {
      yPx = 150 + ((t - 2.0) / 0.8) * 160;
    } else if (t <= 3.6) {
      yPx = 310 - ((t - 2.8) / 0.8) * 160;
    } else {
      yPx = 150;
    }
    rawPoints.push({ timeSec: t, xPx: 300, yPx, confidence: 0.98 });
  }

  const res = analyzeBarTrajectory({
    rawPoints,
    liftType: 'squat',
    implement: 'barbell',
    facing: 'right',
    loadKg: 100,
    pixelsPerMeter: 200,
    plateReferenceMm: 350,
    centerLineXPx: 300,
  });

  assert.equal(res.plateReferenceMm, 350);
  assert.equal(res.reps?.length, 2, `Expected exactly 2 detected squat reps, got ${res.reps?.length}`);
  assert.ok(
    res.pathEfficiencyPct > 85,
    `Expected multi-rep vertical squat path efficiency > 85%, got ${res.pathEfficiencyPct}`,
  );
});

test('analyzeBarTrajectory tracks all 3 deadlift reps even when Rep 1 peaks slightly higher than Reps 2-3', () => {
  const rawPoints: RawTrackPoint[] = [];
  // Scale: 200 px/m. 3 reps: 0..1.6s, 1.8..3.4s, 3.6..5.2s
  for (let i = 0; i <= 108; i++) {
    const t = i * 0.05;
    let yPx = 400;
    const repCycle = (start: number, peakLiftPx: number) => {
      const local = t - start;
      if (local <= 0.7) {
        yPx = 400 - (local / 0.7) * peakLiftPx;
      } else if (local <= 0.9) {
        yPx = 400 - peakLiftPx;
      } else if (local <= 1.5) {
        yPx = 400 - peakLiftPx + ((local - 0.9) / 0.6) * peakLiftPx;
      } else {
        yPx = 400;
      }
    };

    if (t < 1.7) repCycle(0, 120); // 60 cm
    else if (t < 3.5) repCycle(1.8, 114); // 57 cm
    else repCycle(3.6, 112); // 56 cm

    rawPoints.push({ timeSec: t, xPx: 300, yPx, confidence: 0.98 });
  }

  const res = analyzeBarTrajectory({
    rawPoints,
    liftType: 'deadlift',
    facing: 'right',
    loadKg: 160,
    subjectHeightCm: 180,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.equal(res.reps?.length, 3, `Expected all 3 deadlift reps, got ${res.reps?.length}`);
  assert.ok(
    res.romToHeightPct !== undefined && res.romToHeightPct > 30 && res.romToHeightPct < 36,
    `Expected ~33% ROM-to-height ratio for 60cm/180cm, got ${res.romToHeightPct}`,
  );
  assert.ok(
    res.feedback.some((f) => f.id === 'multi-rep-fatigue'),
    'Expected multi-rep fatigue/consistency feedback item',
  );
});

test('analyzeBarTrajectory groups each Clean & Press rep across clean, rack, and press for multi-rep sets', () => {
  const rawPoints: RawTrackPoint[] = [];
  // 2 reps of Clean & Press, each 3.0s
  for (let rep = 0; rep < 2; rep++) {
    const offset = rep * 3.2;
    for (let i = 0; i <= 30; i++) {
      const local = i * 0.1;
      let yPx = 400;
      if (local <= 0.7) {
        yPx = 400 - (local / 0.7) * 180; // clean pull to rack (y=220)
      } else if (local <= 1.1) {
        yPx = 220; // rack pause
      } else if (local <= 1.9) {
        yPx = 220 - ((local - 1.1) / 0.8) * 110; // press to overhead (y=110)
      } else if (local <= 2.2) {
        yPx = 110; // hold
      } else if (local <= 2.9) {
        yPx = 110 + ((local - 2.2) / 0.7) * 290; // lower to floor
      } else {
        yPx = 400;
      }
      rawPoints.push({ timeSec: offset + local, xPx: 300, yPx, confidence: 0.98 });
    }
  }

  const res = analyzeBarTrajectory({
    rawPoints,
    liftType: 'clean_press',
    facing: 'right',
    loadKg: 85,
    subjectHeightCm: 175,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.equal(res.reps?.length, 2, `Expected 2 Clean & Press reps, got ${res.reps?.length}`);
});

test('analyzeBarTrajectory groups Log (Pick -> Lap -> Clean -> Jerk) and Axle (Belt Pull -> Shoulder Clean -> Jerk) into 1 rep per cycle', () => {
  // Log: floor (400) -> lap (290) -> pause -> chest clean (200) -> pause -> jerk dip (225) -> overhead (100)
  const logPoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i * 0.1;
    let yPx = 400;
    if (t <= 0.6) yPx = 400 - (t / 0.6) * 110; // pick to lap
    else if (t <= 1.0) yPx = 290; // lap pause
    else if (t <= 1.6) yPx = 290 - ((t - 1.0) / 0.6) * 90; // clean to chest
    else if (t <= 1.9) yPx = 200; // rack
    else if (t <= 2.2) yPx = 200 + ((t - 1.9) / 0.3) * 25; // jerk dip
    else if (t <= 2.7) yPx = 225 - ((t - 2.2) / 0.5) * 125; // jerk overhead
    else yPx = 100;
    logPoints.push({ timeSec: t, xPx: 300, yPx, confidence: 0.98 });
  }

  const logRes = analyzeBarTrajectory({
    rawPoints: logPoints,
    liftType: 'clean_jerk',
    implement: 'log',
    facing: 'right',
    loadKg: 100,
    subjectHeightCm: 180,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.equal(logRes.reps?.length, 1, `Expected 1 Log Clean & Jerk rep, got ${logRes.reps?.length}`);
  assert.ok(
    logRes.feedback.some((f) => f.title.toLowerCase().includes('pick, lap, clean, and jerk')),
    'Expected Log-specific pick, lap, clean, and jerk feedback',
  );

  // Axle: floor (400) -> belt/stomach (260) -> pause -> shoulder clean (200) -> pause -> jerk dip (225) -> overhead (100)
  const axlePoints: RawTrackPoint[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i * 0.1;
    let yPx = 400;
    if (t <= 0.7) yPx = 400 - (t / 0.7) * 140; // pull to stomach/belt
    else if (t <= 1.1) yPx = 260; // belt pause
    else if (t <= 1.6) yPx = 260 - ((t - 1.1) / 0.5) * 60; // clean to shoulder
    else if (t <= 1.9) yPx = 200; // shoulder rack
    else if (t <= 2.2) yPx = 200 + ((t - 1.9) / 0.3) * 25; // jerk dip
    else if (t <= 2.7) yPx = 225 - ((t - 2.2) / 0.5) * 125; // jerk overhead
    else yPx = 100;
    axlePoints.push({ timeSec: t, xPx: 300, yPx, confidence: 0.98 });
  }

  const axleRes = analyzeBarTrajectory({
    rawPoints: axlePoints,
    liftType: 'clean_jerk',
    implement: 'axle',
    facing: 'right',
    loadKg: 110,
    subjectHeightCm: 180,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.equal(axleRes.reps?.length, 1, `Expected 1 Axle Clean & Jerk rep, got ${axleRes.reps?.length}`);
  assert.ok(
    axleRes.feedback.some((f) => f.title.toLowerCase().includes('belt pull, shoulder clean, and jerk')),
    'Expected Axle-specific belt pull, shoulder clean, and jerk feedback',
  );
});

test('smoothTrajectory repairs multi-frame low-confidence deviations without distorting the bar path', () => {
  const raw: RawTrackPoint[] = [
    { timeSec: 0.0, xPx: 200, yPx: 300, confidence: 0.98 },
    { timeSec: 0.1, xPx: 200, yPx: 280, confidence: 0.98 },
    { timeSec: 0.2, xPx: 265, yPx: 295, confidence: 0.25 }, // low-conf distractor spike
    { timeSec: 0.3, xPx: 270, yPx: 290, confidence: 0.31 }, // low-conf distractor spike
    { timeSec: 0.4, xPx: 200, yPx: 220, confidence: 0.98 },
    { timeSec: 0.5, xPx: 200, yPx: 200, confidence: 0.98 },
  ];

  const smoothed = smoothTrajectory(raw, 1);
  assert.ok(
    Math.abs(smoothed[2].xPx - 200) <= 2 && Math.abs(smoothed[3].xPx - 200) <= 2,
    `Expected low-confidence horizontal deviations to be repaired near x=200, got ${smoothed[2].xPx}, ${smoothed[3].xPx}`,
  );
});

test('detectRepSummaries does not split a single heavy squat rep during a mid-ascent sticking-point pause', () => {
  const rawPoints: RawTrackPoint[] = [];
  // 0..0.8s descend, 0.8..1.2s pause at bottom, 1.2..1.7s ascend half, 1.7..2.0s sticking pause (0 velocity), 2.0..2.6s finish ascent
  for (let i = 0; i <= 52; i++) {
    const t = i * 0.05;
    let yPx = 150;
    if (t <= 0.8) yPx = 150 + (t / 0.8) * 160;
    else if (t <= 1.2) yPx = 310;
    else if (t <= 1.7) yPx = 310 - ((t - 1.2) / 0.5) * 80;
    else if (t <= 2.0) yPx = 230; // 0.3s sticking-point stall
    else if (t <= 2.6) yPx = 230 - ((t - 2.0) / 0.6) * 80;
    else yPx = 150;
    rawPoints.push({ timeSec: t, xPx: 300, yPx, confidence: 0.98 });
  }

  const res = analyzeBarTrajectory({
    rawPoints,
    liftType: 'squat',
    facing: 'right',
    loadKg: 180,
    pixelsPerMeter: 200,
    centerLineXPx: 300,
  });

  assert.equal(res.reps?.length, 1, `Expected 1 rep despite mid-ascent stall, got ${res.reps?.length}`);
});

test('irregular decoded timestamps preserve constant velocity, endpoints, and elapsed time', () => {
  const rawPoints = [0,0.025,0.07,0.111,0.168,0.2].map(timeSec => ({
    timeSec,xPx:100,yPx:300-200*timeSec,confidence:1,
  }));
  const analysis = analyzeBarTrajectory({
    rawPoints,liftType:'deadlift',facing:'right',loadKg:100,pixelsPerMeter:200,
  });
  for (const point of analysis.points) assert.ok(Math.abs(point.vyMs-1)<1e-8);
  assert.ok(Math.abs(analysis.verticalRomCm-20)<1e-8);
  assert.ok(Math.abs(analysis.concentricDurationSec-0.2)<1e-8);
});

test('a short dip does not count as a second full ascent in path efficiency', () => {
  const rawPoints = Array.from({length:41}, (_,i) => ({
    timeSec:i/30, xPx:100+i*2, yPx:300-4*Math.min(i,34)+4*Math.max(0,i-34),confidence:1,
  }));
  const result = analyzeBarTrajectory({
    rawPoints,liftType:'clean_press',facing:'right',loadKg:100,pixelsPerMeter:200,
  });
  assert.ok(result.pathEfficiencyPct > 80 && result.pathEfficiencyPct < 91);
});

function analyzeSet(heights: number[], expectedReps: number, liftType: 'squat' | 'clean_press' = 'squat') {
  const rawPoints: RawTrackPoint[] = [];
  for (const [i, height] of heights.entries()) {
    const start = heights[i-1] ?? height;
    for (let j=1; j<=30; j++) {
      const cm = start + (height-start)*Math.min(1,j/20);
      rawPoints.push({timeSec: rawPoints.length/30, xPx: 100, yPx: 500-2*cm, confidence: 1});
    }
  }
  return analyzeBarTrajectory({rawPoints, expectedReps, liftType, facing:'right', loadKg:100, pixelsPerMeter:200});
}

test('keeps the two fullest squats in order despite setup and between-rep adjustments', () => {
  const result = analyzeSet([60,22,60,5,60,35,60,0,60,46,60],2);
  assert.equal(result.expectedReps,2);
  assert.equal(result.reps?.length,2);
  assert.ok(Math.abs(result.reps![0].startSec-4)<0.15);
  assert.ok(Math.abs(result.reps![1].startSec-8)<0.15);
  assert.ok(!result.points.some(p=>p.timeSec<3 && p.phase==='concentric'));
});

test('a requested count cannot turn a minor adjustment into a missing rep', () => {
  const result = analyzeSet([60,35,60,0,60],2);
  assert.equal(result.reps?.length,1);
  assert.ok(result.reps![0].verticalRomCm>55);
});

test('a long rack pause still counts the clean and press together', () => {
  const result = analyzeSet([0,95,95,95,95,87,155,155],1,'clean_press');
  assert.equal(result.reps?.length,1);
  assert.ok(result.reps![0].verticalRomCm>145);
});

test('setup movement alone yields no reps or coaching cues', () => {
  const result = analyzeSet([5,0,5,0,5],1);
  assert.equal(result.reps?.length,0);
  assert.equal(result.feedback.length,0);
  assert.equal(result.concentricDurationSec,0);
});
