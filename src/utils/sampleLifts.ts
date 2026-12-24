import type { ImplementType, SamplePreset } from '../types/lift';

export const SAMPLE_WIDTH = 720;
export const SAMPLE_HEIGHT = 480;

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'sample-deadlift',
    title: 'Deadlift · 185 kg',
    subtitle: 'Conventional pull · Slight forward drift off shins',
    liftType: 'deadlift',
    facing: 'right',
    loadKg: 185,
    plateDiameterPx: 112,
    initialBarCenter: { x: 356, y: 368 },
    durationSec: 2.8,
    fps: 30,
  },
  {
    id: 'sample-squat',
    title: 'High-Bar Squat · 140 kg',
    subtitle: 'Full depth below parallel · Stacked mid-foot path',
    liftType: 'squat',
    facing: 'right',
    loadKg: 140,
    plateDiameterPx: 108,
    initialBarCenter: { x: 348, y: 158 },
    durationSec: 3.2,
    fps: 30,
  },
  {
    id: 'sample-bench',
    title: 'Bench Press · 110 kg',
    subtitle: 'Competition pause · Clean J-curve toward rack',
    liftType: 'bench',
    facing: 'right',
    loadKg: 110,
    plateDiameterPx: 104,
    initialBarCenter: { x: 320, y: 205 },
    durationSec: 2.9,
    fps: 30,
  },
  {
    id: 'sample-ohp',
    title: 'Overhead Press · 75 kg',
    subtitle: 'Strict standing press · Tight chin clearance & lockout',
    liftType: 'ohp',
    facing: 'right',
    loadKg: 75,
    plateDiameterPx: 96,
    initialBarCenter: { x: 354, y: 196 },
    durationSec: 2.9,
    fps: 30,
  },
  {
    id: 'sample-clean-press',
    title: 'Clean & Press · 95 kg',
    subtitle: 'Floor pull to front rack · Strict overhead press',
    liftType: 'clean_press',
    facing: 'right',
    loadKg: 95,
    plateDiameterPx: 96, // 213.33 px/m -> 285px travel = ~134cm ROM
    initialBarCenter: { x: 356, y: 374 },
    durationSec: 3.4,
    fps: 30,
  },
  {
    id: 'sample-clean-jerk',
    title: 'Clean & Jerk · 115 kg',
    subtitle: 'Explosive triple extension · Front rack dip & jerk',
    liftType: 'clean_jerk',
    facing: 'right',
    loadKg: 115,
    plateDiameterPx: 96,
    initialBarCenter: { x: 356, y: 374 },
    durationSec: 3.6,
    fps: 30,
  },
];

function smoothStep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function getSampleBarCenterAtTime(
  preset: SamplePreset,
  timeSec: number,
  implement: ImplementType = 'barbell',
): { x: number; y: number } {
  const t = Math.max(0, Math.min(preset.durationSec, timeSec));
  const u = t / preset.durationSec;
  const baseX = preset.initialBarCenter.x;
  const baseY = preset.initialBarCenter.y;
  const implementShift = implement === 'log' ? 5.5 : implement === 'axle' ? 2.0 : 0;

  if (preset.liftType === 'deadlift') {
    let liftProgress = 0;
    if (u < 0.12) {
      liftProgress = 0;
    } else if (u < 0.58) {
      const p = (u - 0.12) / 0.46;
      const raw = smoothStep(0, 1, p);
      const stickDip = -0.045 * Math.sin(p * Math.PI * 2) * Math.exp(-Math.pow((p - 0.45) * 4, 2));
      liftProgress = Math.max(0, Math.min(1, raw + stickDip));
    } else if (u < 0.72) {
      liftProgress = 1;
    } else if (u < 0.96) {
      liftProgress = 1 - smoothStep(0.72, 0.96, u);
    } else {
      liftProgress = 0;
    }
    const y = baseY - liftProgress * 150;
    const drift = Math.sin(liftProgress * Math.PI) * (11.5 + implementShift * 0.8);
    return { x: baseX + drift, y };
  }

  if (preset.liftType === 'squat') {
    let depth = 0;
    if (u < 0.1) depth = 0;
    else if (u < 0.52) depth = smoothStep(0.1, 0.52, u);
    else if (u < 0.58) depth = 1;
    else if (u < 0.92) {
      const p = (u - 0.58) / 0.34;
      const ascent = smoothStep(0, 1, p);
      const stick = -0.04 * Math.sin(p * Math.PI * 2) * Math.exp(-Math.pow((p - 0.36) * 4.5, 2));
      depth = 1 - Math.max(0, Math.min(1, ascent + stick));
    } else depth = 0;

    const y = baseY + depth * 152;
    const drift = Math.sin(depth * Math.PI) * 4.2;
    return { x: baseX + drift, y };
  }

  if (preset.liftType === 'bench') {
    let depth = 0;
    if (u < 0.1) depth = 0;
    else if (u < 0.48) depth = smoothStep(0.1, 0.48, u);
    else if (u < 0.58) depth = 1;
    else if (u < 0.92) depth = 1 - smoothStep(0.58, 0.92, u);
    else depth = 0;

    const y = baseY + depth * 86;
    const jCurveX = depth * (15.0 + implementShift * 0.6);
    return { x: baseX + jCurveX, y };
  }

  if (preset.liftType === 'ohp') {
    // Clavicle (y=196) -> overhead lockout (-126px -> y=70) -> lower back to collarbone
    let pressProgress = 0;
    if (u < 0.1) pressProgress = 0;
    else if (u < 0.52) {
      const p = (u - 0.1) / 0.42;
      const raw = smoothStep(0, 1, p);
      const stick = -0.04 * Math.sin(p * Math.PI * 2) * Math.exp(-Math.pow((p - 0.48) * 4.5, 2));
      pressProgress = Math.max(0, Math.min(1, raw + stick));
    } else if (u < 0.68) pressProgress = 1;
    else if (u < 0.94) pressProgress = 1 - smoothStep(0.68, 0.94, u);
    else pressProgress = 0;

    const y = baseY - pressProgress * 126;
    // Slight forward arc clearing chin around 30% ROM, then stacking back over mid-foot
    const chinBypass =
      Math.sin(pressProgress * Math.PI) * (5.2 + implementShift * 1.1) - pressProgress * 2.2;
    return { x: baseX + chinBypass, y };
  }

  if (preset.liftType === 'clean_press') {
    let yOff = 0;
    let xOff = 0;

    if (implement === 'log') {
      // Log Clean & Press: Pick (floor -> lap) -> Lap pause -> Clean (roll up chest to rack) -> Strict Press -> Lower
      if (u < 0.06) {
        yOff = 0;
        xOff = 0;
      } else if (u < 0.24) {
        // Pick from floor to lap (~108px)
        const p = smoothStep(0.06, 0.24, u);
        yOff = p * 108;
        xOff = Math.sin(p * Math.PI) * 4.5 - p * 3.0;
      } else if (u < 0.34) {
        // Lap pause & re-grip on thighs
        yOff = 108;
        xOff = -3.0;
      } else if (u < 0.52) {
        // Clean: hip drive & roll log up chest to front-rack shelf (~196px)
        const p = smoothStep(0.34, 0.52, u);
        yOff = 108 + p * 88;
        xOff = -3.0 + Math.sin(p * Math.PI) * 10.5 + p * 7.5;
      } else if (u < 0.58) {
        // Front-rack shelf settle
        yOff = 196;
        xOff = 4.5;
      } else if (u < 0.82) {
        // Strict overhead press
        const p = smoothStep(0.58, 0.82, u);
        yOff = 196 + p * 98;
        xOff = 4.5 + Math.sin(p * Math.PI) * 6.5 - p * 3.5;
      } else if (u < 0.90) {
        yOff = 294;
        xOff = 1.0;
      } else {
        const p = smoothStep(0.90, 1.0, u);
        yOff = 294 - p * 102;
        xOff = 2.0;
      }
      return { x: baseX + xOff, y: baseY - yOff };
    }

    if (implement === 'axle') {
      // Axle Clean & Press: Pull to stomach/belt -> Belt pause -> Clean to shoulder -> Strict Press -> Lower
      if (u < 0.06) {
        yOff = 0;
        xOff = 0;
      } else if (u < 0.25) {
        // Pull to stomach / belt (~142px)
        const p = smoothStep(0.06, 0.25, u);
        yOff = p * 142;
        xOff = -Math.sin(p * Math.PI) * 3.5 + p * 2.5;
      } else if (u < 0.34) {
        // Brief belt / stomach rest & hand switch
        yOff = 142;
        xOff = 2.5;
      } else if (u < 0.50) {
        // Clean from belt to shoulder rack (~196px)
        const p = smoothStep(0.34, 0.50, u);
        yOff = 142 + p * 54;
        xOff = 2.5 + Math.sin(p * Math.PI) * 7.5;
      } else if (u < 0.58) {
        // Shoulder rack settle
        yOff = 196;
        xOff = 2.5;
      } else if (u < 0.82) {
        // Strict overhead press
        const p = smoothStep(0.58, 0.82, u);
        yOff = 196 + p * 98;
        xOff = 2.5 + Math.sin(p * Math.PI) * 5.2 - p * 2.0;
      } else if (u < 0.90) {
        yOff = 294;
        xOff = 0.5;
      } else {
        const p = smoothStep(0.90, 1.0, u);
        yOff = 294 - p * 102;
        xOff = 2.0;
      }
      return { x: baseX + xOff, y: baseY - yOff };
    }

    // Barbell Clean & Press: 0..0.08 setup -> 0.08..0.34 explosive clean pull up 195px -> 0.34..0.44 catch dip & rack settle -> 0.44..0.76 strict press +98px overhead -> 0.76..0.90 hold -> 0.90..1.0 lower
    if (u < 0.08) {
      yOff = 0;
      xOff = 0;
    } else if (u < 0.32) {
      const p = smoothStep(0.08, 0.32, u);
      yOff = p * 195;
      // Classic S-curve: sweeps slightly back into hips (-5px) then arcs forward slightly at turnover
      xOff = -Math.sin(p * Math.PI * 1.4) * 5.5 + (p > 0.65 ? (p - 0.65) * 14 : 0);
    } else if (u < 0.44) {
      // Catch bounce in front rack
      const p = (u - 0.32) / 0.12;
      yOff = 195 - Math.sin(p * Math.PI) * 26;
      xOff = 3.5 * (1 - p * 0.7);
    } else if (u < 0.76) {
      const p = smoothStep(0.44, 0.76, u);
      yOff = 195 + p * 98;
      xOff = Math.sin(p * Math.PI) * 4.8;
    } else if (u < 0.88) {
      yOff = 293;
      xOff = 0;
    } else {
      const p = smoothStep(0.88, 1.0, u);
      yOff = 293 - p * 102;
      xOff = 2;
    }
    return { x: baseX + xOff, y: baseY - yOff };
  }

  // Clean & Jerk
  let yOff = 0;
  let xOff = 0;

  if (implement === 'log') {
    // Log Clean & Jerk: Pick (floor -> lap) -> Lap -> Clean (roll to rack) -> Jerk dip & drive
    if (u < 0.06) {
      yOff = 0;
      xOff = 0;
    } else if (u < 0.22) {
      // Pick to lap (~108px)
      const p = smoothStep(0.06, 0.22, u);
      yOff = p * 108;
      xOff = Math.sin(p * Math.PI) * 4.5 - p * 3.0;
    } else if (u < 0.32) {
      // Lap pause
      yOff = 108;
      xOff = -3.0;
    } else if (u < 0.50) {
      // Clean to front-rack shelf (~196px)
      const p = smoothStep(0.32, 0.50, u);
      yOff = 108 + p * 88;
      xOff = -3.0 + Math.sin(p * Math.PI) * 10.5 + p * 7.5;
    } else if (u < 0.58) {
      // Rack settle
      yOff = 196;
      xOff = 4.5;
    } else if (u < 0.67) {
      // Jerk dip
      const p = smoothStep(0.58, 0.67, u);
      yOff = 196 - Math.sin(p * Math.PI * 0.5) * 32;
      xOff = 4.5 + 1.5 * p;
    } else if (u < 0.82) {
      // Explosive jerk drive overhead
      const p = smoothStep(0.67, 0.82, u);
      yOff = 164 + p * 134;
      xOff = 6.0 - p * 6.5;
    } else {
      yOff = 298;
      xOff = -0.5;
    }
    return { x: baseX + xOff, y: baseY - yOff };
  }

  if (implement === 'axle') {
    // Axle Clean & Jerk: Pull to stomach/belt -> Belt pause -> Clean to shoulder -> Jerk dip & drive
    if (u < 0.06) {
      yOff = 0;
      xOff = 0;
    } else if (u < 0.23) {
      // Pull to stomach / belt (~142px)
      const p = smoothStep(0.06, 0.23, u);
      yOff = p * 142;
      xOff = -Math.sin(p * Math.PI) * 3.5 + p * 2.5;
    } else if (u < 0.32) {
      // Belt pause / continental transition
      yOff = 142;
      xOff = 2.5;
    } else if (u < 0.48) {
      // Clean to shoulder (~196px)
      const p = smoothStep(0.32, 0.48, u);
      yOff = 142 + p * 54;
      xOff = 2.5 + Math.sin(p * Math.PI) * 7.5;
    } else if (u < 0.57) {
      // Shoulder rack settle
      yOff = 196;
      xOff = 2.5;
    } else if (u < 0.66) {
      // Jerk dip
      const p = smoothStep(0.57, 0.66, u);
      yOff = 196 - Math.sin(p * Math.PI * 0.5) * 32;
      xOff = 2.5 + 1.2 * p;
    } else if (u < 0.81) {
      // Explosive jerk drive overhead
      const p = smoothStep(0.66, 0.81, u);
      yOff = 164 + p * 134;
      xOff = 3.7 - p * 4.5;
    } else {
      yOff = 298;
      xOff = -0.8;
    }
    return { x: baseX + xOff, y: baseY - yOff };
  }

  // Barbell Clean & Jerk: floor (374) -> rapid pull (+205px) -> front squat catch dip (-54px) -> stand (+54px) -> jerk dip (-30px) -> explosive jerk drive (+125px to y=80)
  if (u < 0.07) {
    yOff = 0;
    xOff = 0;
  } else if (u < 0.28) {
    const p = smoothStep(0.07, 0.28, u);
    yOff = p * 204;
    xOff = -Math.sin(p * Math.PI) * 5.2;
  } else if (u < 0.48) {
    // Clean catch squat & stand up
    const p = (u - 0.28) / 0.2;
    yOff = 196 - Math.sin(p * Math.PI) * 56;
    xOff = Math.sin(p * Math.PI) * 4.5;
  } else if (u < 0.56) {
    // Rack pause
    yOff = 196;
    xOff = 0;
  } else if (u < 0.65) {
    // Crisp vertical jerk dip
    const p = smoothStep(0.56, 0.65, u);
    yOff = 196 - Math.sin(p * Math.PI * 0.5) * 32;
    xOff = 1.5 * p;
  } else if (u < 0.8) {
    // Explosive jerk drive to overhead catch
    const p = smoothStep(0.65, 0.8, u);
    yOff = 164 + p * 134;
    xOff = (1 - p) * 2.5 - p * 2.0;
  } else {
    yOff = 298;
    xOff = -2.0;
  }

  return { x: baseX + xOff, y: baseY - yOff };
}

export function renderSampleLiftFrame(
  ctx: CanvasRenderingContext2D,
  preset: SamplePreset,
  timeSec: number,
  implement: ImplementType = 'barbell',
): void {
  const w = SAMPLE_WIDTH;
  const h = SAMPLE_HEIGHT;
  const bar = getSampleBarCenterAtTime(preset, timeSec, implement);
  const floorY = 428;

  // Dark athletic motion-lab studio backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, '#0B1220');
  bgGrad.addColorStop(0.75, '#111A2E');
  bgGrad.addColorStop(1, '#1E293B');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle calibration wall grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = 40; gx < w; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, floorY);
    ctx.stroke();
  }
  for (let gy = 40; gy < floorY; gy += 40) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Rubber platform floor
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, floorY, w, h - floorY);
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, floorY, w, 3);

  // Power rack upright (subtle background structure)
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(210, 48, 14, floorY - 48);
  ctx.fillRect(465, 48, 14, floorY - 48);
  ctx.fillRect(210, 48, 269, 10);

  // Draw articulated athlete silhouette from side profile (facing right)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const footX = preset.initialBarCenter.x;
  if (preset.liftType === 'deadlift') {
    const hipY = 230 + (bar.y - (preset.initialBarCenter.y - 150)) * 0.42;
    const hipX = footX - 54 - (1 - (bar.y - (preset.initialBarCenter.y - 150)) / 150) * 14;
    const kneeX = footX - 8 + (bar.y - (preset.initialBarCenter.y - 150)) * 0.11;
    const kneeY = 330;
    const shoulderX = bar.x - 6;
    const shoulderY = bar.y - 98;

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(footX - 6, floorY - 6);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(hipX, hipY);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(shoulderX, shoulderY);
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(shoulderX + 20, shoulderY - 22, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY + 6);
    ctx.lineTo(bar.x, bar.y);
    ctx.stroke();
  } else if (preset.liftType === 'squat') {
    const depthOffset = bar.y - preset.initialBarCenter.y;
    const hipX = footX - 18 - depthOffset * 0.34;
    const hipY = 248 + depthOffset * 0.72;
    const kneeX = footX + 12 + depthOffset * 0.24;
    const kneeY = 332 + depthOffset * 0.1;
    const shoulderX = bar.x + 8;
    const shoulderY = bar.y + 8;

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(footX - 6, floorY - 6);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(hipX, hipY);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(shoulderX, shoulderY);
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(shoulderX + 18, shoulderY - 22, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY + 8);
    ctx.lineTo(shoulderX - 14, shoulderY + 34);
    ctx.lineTo(bar.x, bar.y);
    ctx.stroke();
  } else if (preset.liftType === 'bench') {
    const benchY = 318;
    ctx.fillStyle = '#334155';
    ctx.fillRect(240, benchY, 195, 16);
    ctx.fillStyle = '#475569';
    ctx.fillRect(256, benchY + 16, 12, floorY - (benchY + 16));
    ctx.fillRect(408, benchY + 16, 12, floorY - (benchY + 16));

    const shoulderX = 312;
    const shoulderY = benchY - 12;
    const hipX = 398;
    const hipY = benchY - 8;

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(445, benchY + 12);
    ctx.lineTo(450, floorY - 6);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.quadraticCurveTo(355, benchY - 22, hipX, hipY);
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(280, benchY - 12, 16, 0, Math.PI * 2);
    ctx.fill();

    const elbowX = (shoulderX + bar.x) * 0.5 - 8;
    const elbowY = Math.max(bar.y + 42, shoulderY - 18);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(shoulderX + 6, shoulderY - 2);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(bar.x, bar.y);
    ctx.stroke();
  } else if (preset.liftType === 'ohp') {
    const shoulderX = footX - 6;
    const shoulderY = 198;
    const hipX = footX - 8;
    const hipY = 285;
    const headX = shoulderX - (bar.y < 170 ? -4 : 8);
    const headY = shoulderY - 26;

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(footX - 6, floorY - 6);
    ctx.lineTo(footX - 4, 350);
    ctx.lineTo(hipX, hipY);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(shoulderX, shoulderY);
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(headX, headY, 16, 0, Math.PI * 2);
    ctx.fill();

    const elbowX = bar.x + 14;
    const elbowY = Math.min(shoulderY + 26, (shoulderY + bar.y) * 0.55 + 14);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(shoulderX + 4, shoulderY);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(bar.x, bar.y);
    ctx.stroke();
  } else {
    // Clean & Press and Clean & Jerk articulated silhouette
    const isOverhead = bar.y < 168;
    const isFloorPull = bar.y > 240;
    const hipY = isFloorPull ? 255 + (bar.y - 240) * 0.35 : 275 + Math.max(0, (190 - bar.y) * -0.3);
    const hipX = isFloorPull ? footX - 48 : footX - 14;
    const kneeX = isFloorPull ? footX - 6 : footX + 12;
    const kneeY = 345;
    const shoulderX = isFloorPull ? bar.x - 10 : footX - 8;
    const shoulderY = isFloorPull ? Math.max(185, bar.y - 95) : 185;

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(footX - 8, floorY - 6);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(hipX, hipY);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(shoulderX, shoulderY);
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(shoulderX + (isOverhead ? 2 : 14), shoulderY - 22, 16, 0, Math.PI * 2);
    ctx.fill();

    const elbowX = isFloorPull ? bar.x - 4 : bar.x + 14;
    const elbowY = isFloorPull ? (shoulderY + bar.y) * 0.5 : isOverhead ? (shoulderY + bar.y) * 0.5 : bar.y + 12;
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(shoulderX + 4, shoulderY + 4);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(bar.x, bar.y);
    ctx.stroke();
  }
  ctx.restore();

  // Draw 450mm Olympic Bumper Plate + Implement Sleeve/Cylinder (Barbell, 50mm Axle, or 270mm Log)
  const radius = preset.plateDiameterPx / 2;
  const stripeMap: Record<SamplePreset['liftType'], string> = {
    deadlift: '#DC2626',
    squat: '#2563EB',
    bench: '#D97706',
    ohp: '#10B981',
    clean_press: '#F97316',
    clean_jerk: '#0EA5E9',
  };

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.arc(bar.x + 2, bar.y + 3, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#18181B';
  ctx.beginPath();
  ctx.arc(bar.x, bar.y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#52525B';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(bar.x, bar.y, radius - 4, 0, Math.PI * 2);
  ctx.stroke();

  if (implement === 'log') {
    // ~270mm cylindrical Strongman log body silhouette & neutral-grip cutout
    const logRadius = radius * 0.62;
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(bar.x, bar.y, logRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = stripeMap[preset.liftType];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(bar.x, bar.y, logRadius - 2, 0, Math.PI * 2);
    ctx.stroke();

    // Neutral grip handle bar inside log cutout
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bar.x, bar.y - logRadius * 0.55);
    ctx.lineTo(bar.x, bar.y + logRadius * 0.55);
    ctx.stroke();
  } else {
    ctx.strokeStyle = stripeMap[preset.liftType];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(bar.x, bar.y, radius * 0.62, 0, Math.PI * 2);
    ctx.stroke();
  }

  const sleeveRadius = implement === 'axle' ? 17 : implement === 'log' ? 11 : 13;
  ctx.fillStyle = implement === 'axle' ? '#94A3B8' : '#E2E8F0';
  ctx.beginPath();
  ctx.arc(bar.x, bar.y, sleeveRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = implement === 'axle' ? '#334155' : '#64748B';
  ctx.lineWidth = implement === 'axle' ? 3 : 2;
  ctx.beginPath();
  ctx.arc(bar.x, bar.y, sleeveRadius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(bar.x, bar.y, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
