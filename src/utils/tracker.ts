import { locateFace, type FaceModel } from './face';
import { findRim } from './rim';

export interface TrackPatch {
  halfSize: number;
  size: number;
  luma: Float32Array;
  mean: number;
  std: number;
  radial?: Float32Array;
}

export interface MatchResult {
  xPx: number;
  yPx: number;
  confidence: number;
}

function getLuma(data: Uint8ClampedArray, idx: number): number {
  return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
}

export function extractTemplatePatch(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  halfSize: number = 14,
): TrackPatch {
  const size = halfSize * 2 + 1;
  const luma = new Float32Array(size * size);
  const roundX = Math.round(cx);
  const roundY = Math.round(cy);

  let sum = 0;
  let count = 0;
  const rSq = (halfSize + 0.5) * (halfSize + 0.5);

  for (let dy = -halfSize; dy <= halfSize; dy++) {
    const py = Math.min(height - 1, Math.max(0, roundY + dy));
    const dySq = dy * dy;
    for (let dx = -halfSize; dx <= halfSize; dx++) {
      const px = Math.min(width - 1, Math.max(0, roundX + dx));
      const idx = (py * width + px) * 4;
      const val = getLuma(data, idx);
      luma[(dy + halfSize) * size + (dx + halfSize)] = val;
      if (dx * dx + dySq <= rSq) {
        sum += val;
        count++;
      }
    }
  }

  const mean = count > 0 ? sum / count : 0;
  let varianceSum = 0;
  for (let dy = -halfSize; dy <= halfSize; dy++) {
    const dySq = dy * dy;
    for (let dx = -halfSize; dx <= halfSize; dx++) {
      if (dx * dx + dySq <= rSq) {
        const diff = luma[(dy + halfSize) * size + (dx + halfSize)] - mean;
        varianceSum += diff * diff;
      }
    }
  }
  const std = Math.sqrt(varianceSum / Math.max(1, count)) || 1;

  // Average concentric rings only when they explain most of the contrast.
  // A rotating cap then keeps its center even as lettering turns.
  const rings = new Float32Array(halfSize + 1);
  const counts = new Uint32Array(rings.length);
  const radius = luma.map((_, i) => Math.round(Math.hypot(i % size - halfSize, Math.floor(i / size) - halfSize)));
  radius.forEach((r, i) => {
    if (r <= halfSize) {
      rings[r] += luma[i];
      counts[r]++;
    }
  });
  const radial = radius.map(r => r <= halfSize ? rings[r] / counts[r] : 0);
  const residual = radial.reduce((sum, v, i) => sum + (radius[i] <= halfSize ? (v - luma[i]) ** 2 : 0), 0);
  return { halfSize, size, luma, mean, std,
    radial: residual < varianceSum * 0.45 ? radial : undefined };
}

// Normalize both signals over exactly the same subset. Using the full patch
// mean on a sparse grid biases correlation toward bright, flat backgrounds.
function createScorer(data: Uint8ClampedArray, width: number, patch: TrackPatch, stride: number) {
  const { halfSize: h, size } = patch;
  const values = patch.radial ?? patch.luma;
  const offsets: number[] = [];
  const samples: number[] = [];
  for (let y = -h; y <= h; y += stride) {
    for (let x = -h; x <= h; x += stride) {
      if (x*x + y*y > (h + 0.5) ** 2) continue;
      offsets.push((y * width + x) * 4);
      samples.push(values[(y+h)*size + x+h]);
    }
  }
  const n = samples.length;
  const mean = samples.reduce((a,b) => a+b, 0) / n;
  const centered = samples.map(v => v - mean);
  const energy = centered.reduce((a,b) => a + b*b, 0);
  return (x: number, y: number) => {
    const base = (y * width + x) * 4;
    let sum = 0, square = 0, cross = 0;
    for (let i = 0; i < n; i++) {
      const value = getLuma(data, base + offsets[i]);
      sum += value;
      square += value * value;
      cross += value * centered[i];
    }
    const variance = square - sum * sum / n;
    if (energy < n * 9 || variance < Math.max(n * 9, energy * 0.06)) return 0;
    return cross / Math.sqrt(energy * variance);
  };
}

export function trackTemplateInWindow(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  patch: TrackPatch,
  predictedX: number,
  predictedY: number,
  searchRadius: number = 34,
  searchRadiusY?: number,
  distancePenaltyPerPx: number = 0,
): MatchResult {
  const rx = searchRadius;
  const ry = searchRadiusY ?? searchRadius;
  const minX = Math.max(patch.halfSize, Math.round(predictedX - rx));
  const maxX = Math.min(width - 1 - patch.halfSize, Math.round(predictedX + rx));
  const minY = Math.max(patch.halfSize, Math.round(predictedY - ry));
  const maxY = Math.min(height - 1 - patch.halfSize, Math.round(predictedY + ry));

  if (minX > maxX || minY > maxY) {
    return { xPx: predictedX, yPx: predictedY, confidence: 0 };
  }

  const step = Math.max(rx, ry) > 80 ? 3 : 2;
  const coarse = createScorer(data, width, patch, Math.max(2, Math.floor(patch.halfSize / 6)));
  const fine = createScorer(data, width, patch, 1);
  const objective = (score: number, x: number, y: number) =>
    score - distancePenaltyPerPx * Math.hypot(x - predictedX, y - predictedY);
  // Refine several distinct peaks. A single coarse winner can be a rack
  // bolt, especially when the actual sleeve lies between grid locations.
  type Peak = { x: number; y: number; score: number; obj: number };
  const peaks: Peak[] = [];
  const separation = Math.max(4, patch.halfSize * 0.7);
  for (let y = minY; y <= maxY; y += step) {
    for (let x = minX; x <= maxX; x += step) {
      const score = coarse(x,y);
      if (score < 0.18) continue;
      const obj = objective(score,x,y);
      if (peaks.length === 4 && obj <= peaks[3].obj) continue;
      const near = peaks.findIndex(p => Math.hypot(p.x-x,p.y-y) < separation);
      if (near >= 0 && peaks[near].obj >= obj) continue;
      if (near >= 0) peaks.splice(near,1);
      peaks.push({x,y,score,obj});
      peaks.sort((a,b) => b.obj-a.obj);
      if (peaks.length > 4) peaks.pop();
    }
  }
  if (!peaks.length) return { xPx: predictedX, yPx: predictedY, confidence: 0 };
  const refined = peaks.map(peak => {
    let best = { ...peak, obj: -Infinity };
    for (let y = Math.max(minY,peak.y-step); y <= Math.min(maxY,peak.y+step); y++) {
      for (let x = Math.max(minX,peak.x-step); x <= Math.min(maxX,peak.x+step); x++) {
        const score = fine(x,y);
        const obj = objective(score,x,y);
        if (obj > best.obj) best = {x,y,score,obj};
      }
    }
    return best;
  }).sort((a,b) => b.obj-a.obj);
  const { x: fineX, y: fineY, score: fineRawScore, obj } = refined[0];
  const ambiguous = refined.some(p => obj-p.obj < 0.025 &&
    Math.hypot(p.x-fineX,p.y-fineY) >= separation);

  // Sub-pixel parabolic refinement
  let subX = fineX;
  let subY = fineY;
  if (fineX > minX && fineX < maxX) {
    const left = fine(fineX - 1, fineY);
    const right = fine(fineX + 1, fineY);
    const denom = 2 * (left - 2 * fineRawScore + right);
    if (denom < -1e-4) {
      const offset = (left - right) / denom;
      if (Math.abs(offset) <= 0.6) subX += offset;
    }
  }
  if (fineY > minY && fineY < maxY) {
    const up = fine(fineX, fineY - 1);
    const down = fine(fineX, fineY + 1);
    const denom = 2 * (up - 2 * fineRawScore + down);
    if (denom < -1e-4) {
      const offset = (up - down) / denom;
      if (Math.abs(offset) <= 0.6) subY += offset;
    }
  }

  return {
    xPx: subX,
    yPx: subY,
    confidence: ambiguous ? 0 : Math.max(0, Math.min(1, fineRawScore)),
  };
}

export interface SequenceTrackState {
  prevX: number;
  prevY: number;
  velX: number;
  velY: number;
  lastHighConfX: number;
  lastHighConfY: number;
  lostFrames?: number;
  dtSec?: number;
  recent?: TrackPatch;
  rimRadius?: number;
  face?: FaceModel;
}

export function trackAdaptiveSequenceFrame(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  patch: TrackPatch,
  state: SequenceTrackState,
  plateDiameterPx: number = 96,
  dtSec: number = 1 / 24,
): { match: MatchResult; nextState: SequenceTrackState } {
  const prevLost = state.lostFrames ?? 0;
  const ratio = Math.min(3, dtSec / (state.dtSec ?? dtSec));
  const dx = state.velX * ratio * 0.85;
  const dy = state.velY * ratio * 0.85;
  const predX = state.prevX + dx;
  const predY = state.prevY + dy;
  const speed = Math.hypot(dx,dy);
  const radius = Math.ceil(Math.max(10, speed + 4, plateDiameterPx * 0.16));
  const penalty = 0.16 / Math.max(36, plateDiameterPx);
  const limit = Math.max(36, plateDiameterPx * Math.min(1.2, dtSec * 18 + prevLost * 0.18));
  const face = state.face && locateFace(data,width,height,state.face,predX,predY,
    Math.max(radius,plateDiameterPx * (0.30 + 0.12 * prevLost)));
  let best: MatchResult;
  let refresh = false;
  if (face) {
    best = face;
  } else {
    best = trackTemplateInWindow(data,width,height,patch,predX,predY,radius,radius,penalty);
    if (best.confidence < 0.72 && radius < limit) {
      const recovery = trackTemplateInWindow(data,width,height,patch,predX,predY,limit,limit,penalty);
      if (recovery.confidence >= 0.68 && recovery.confidence > best.confidence) best = recovery;
    }
    // Use the last verified appearance for gradual lighting/rotation changes.
    // Never learn from a recovery alone or replace the original lock.
    const anchorMatch = best;
    if (best.confidence < 0.72 && state.recent) {
      const local = trackTemplateInWindow(data,width,height,state.recent,predX,predY,radius,radius,penalty);
      if (local.confidence >= 0.8 && Math.hypot(local.xPx-predX,local.yPx-predY) <= radius) best = local;
    }
    if (state.rimRadius && best.confidence < 0.78) {
      const rim = findRim(data,width,height,predX,predY,state.rimRadius,Math.min(limit, radius + plateDiameterPx*0.24));
      if (rim && rim.confidence > best.confidence) best = rim;
    }
    refresh = anchorMatch.confidence >= 0.78;
  }
  const jump = Math.hypot(best.xPx-state.prevX,best.yPx-state.prevY);
  if (best.confidence < 0.6 || jump > limit + speed ||
      (jump > radius && best.confidence < 0.72)) {
    // Coast smoothly along damped velocity for up to 3 occluded frames before holding position
    const coastFactor = prevLost < 3 ? 0.65 : 0;
    const coastX = Math.max(
      patch.halfSize,
      Math.min(width - 1 - patch.halfSize, state.prevX + state.velX * coastFactor),
    );
    const coastY = Math.max(
      patch.halfSize,
      Math.min(height - 1 - patch.halfSize, state.prevY + state.velY * coastFactor),
    );
    const heldMatch: MatchResult = {
      xPx: coastX,
      yPx: coastY,
      confidence: 0,
    };
    return {
      match: heldMatch,
      nextState: {
        ...state,
        prevX: coastX,
        prevY: coastY,
        velX: state.velX * 0.55,
        velY: state.velY * 0.55,
        lostFrames: prevLost + 1,
      },
    };
  }

  const rawVelX = best.xPx - state.prevX;
  const rawVelY = best.yPx - state.prevY;
  const nextVelX = state.velX * ratio * 0.35 + rawVelX * 0.65;
  const nextVelY = state.velY * ratio * 0.35 + rawVelY * 0.65;

  return {
    match: best,
    nextState: {
      rimRadius: state.rimRadius,
      face: face && state.face ? {...state.face,edge:face.edge} : state.face,
      recent: refresh && !prevLost
        ? extractTemplatePatch(data,width,height,best.xPx,best.yPx,patch.halfSize)
        : state.recent,
      prevX: best.xPx,
      prevY: best.yPx,
      velX: nextVelX,
      velY: nextVelY,
      lastHighConfX: best.confidence >= 0.62 ? best.xPx : state.lastHighConfX,
      lastHighConfY: best.confidence >= 0.62 ? best.yPx : state.lastHighConfY,
      lostFrames: 0,
      dtSec,
    },
  };
}

export function autoLocateBrightSleeve(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  plateDiameterPx: number = 96,
): { xPx: number; yPx: number; found: boolean } {
  // Heuristic: metallic barbell/axle/log sleeve collar surrounded symmetrically by a dark plate disc
  const step = 4;
  let bestScore = -1;
  let bestX = Math.round(width * 0.5);
  let bestY = Math.round(height * 0.5);

  const collarR = Math.max(5, Math.min(11, Math.round(plateDiameterPx * 0.075)));
  const ringRadius = Math.max(15, Math.min(36, Math.round(plateDiameterPx * 0.20)));
  const marginX = Math.max(ringRadius + 6, Math.round(width * 0.16));
  const minY = Math.max(ringRadius + 6, Math.round(height * 0.16));
  const maxY = Math.min(height - ringRadius - 6, Math.round(height * 0.90));

  const sampleLumaAt = (px: number, py: number) => getLuma(data, (py * width + px) * 4);

  for (let y = minY; y < maxY; y += step) {
    for (let x = marginX; x < width - marginX; x += step) {
      const collarSamples = [
        sampleLumaAt(x + collarR, y),
        sampleLumaAt(x - collarR, y),
        sampleLumaAt(x, y + collarR),
        sampleLumaAt(x, y - collarR),
      ];
      const minCollar = Math.min(...collarSamples);
      if (minCollar < 95) continue;

      const collarAvg = collarSamples.reduce((a, b) => a + b, 0) / collarSamples.length;
      const maxCollar = Math.max(...collarSamples);
      const collarUniformityPenalty = (maxCollar - minCollar) * 0.4;

      const r = ringRadius;
      const rd = Math.round(r * 0.707);
      const ringSamples = [
        sampleLumaAt(x + r, y),
        sampleLumaAt(x - r, y),
        sampleLumaAt(x, y + r),
        sampleLumaAt(x, y - r),
        sampleLumaAt(x + rd, y + rd),
        sampleLumaAt(x - rd, y + rd),
        sampleLumaAt(x + rd, y - rd),
        sampleLumaAt(x - rd, y - rd),
      ];
      const maxRing = Math.max(...ringSamples);
      // Require full radial surround to be noticeably darker than the metallic sleeve (rejects lights, walls, rack corners)
      if (collarAvg - maxRing < 24) continue;

      const ringAvg = ringSamples.reduce((a, b) => a + b, 0) / ringSamples.length;
      const ringMin = Math.min(...ringSamples);
      const symmetryPenalty = (maxRing - ringMin) * 0.35;

      // Olympic sleeves & axle/log caps feature a dark inner hex bolt / axle recess at (x, y); cap specular ceiling bulbs at 215
      const centerLuma = sampleLumaAt(x, y);
      const cappedCollar = Math.min(215, collarAvg);
      const boltContrastBonus = Math.max(0, Math.min(85, (collarAvg - centerLuma) * 0.7));

      const score =
        cappedCollar - ringAvg + boltContrastBonus - symmetryPenalty - collarUniformityPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
  }

  return { xPx: bestX, yPx: bestY, found: bestScore >= 0 };
}
