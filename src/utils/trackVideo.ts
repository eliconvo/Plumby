import { learnFace } from './face';
import { findRim } from './rim';
import type { RawTrackPoint } from '../types/lift';
import { extractTemplatePatch, trackAdaptiveSequenceFrame, type SequenceTrackState } from './tracker';

const maxGapSec = 0.12;

export class TrackingLoss extends Error {
  constructor(readonly time: number) {
    super(`Tracking lost near ${time.toFixed(2)} s. Tap the center here to add a lock. If the bar is hidden, edit the window to exclude it.`);
  }
}

function lost(t: number): never {
  throw new TrackingLoss(t);
}

export function validateTrack(points: RawTrackPoint[], start: number, end: number) {
  if (points.length < 3 || points[0].timeSec > start + maxGapSec || end - points.at(-1)!.timeSec > maxGapSec) {
    throw new Error('Not enough video frames in this window. Choose a range with continuous footage.');
  }
  let last = points[0].timeSec;
  let missing = 0;
  for (const p of points) {
    if (p.timeSec - last > maxGapSec) lost(last);
    if (p.isKeyframe || p.confidence >= 0.55) last = p.timeSec;
    else missing++;
  }
  if (points.at(-1)!.confidence < 0.55) lost(points.at(-1)!.timeSec);
  if (points[0].confidence < 0.55 || missing > points.length * 0.1) {
    lost(points.find(p => p.confidence < 0.55)!.timeSec);
  }
}

export type ManualLock = { time: number; x: number; y: number };

interface Options {
  additionalLocks?: ManualLock[];
  blob: Blob;
  width: number;
  height: number;
  anchor: { x: number; y: number };
  anchorTime: number;
  diameter: number;
  start: number;
  end: number;
  progress: (percent: number) => void;
}

export async function trackVideo(opts: Options): Promise<RawTrackPoint[]> {
  const { width, height, anchor, anchorTime, diameter, start, end } = opts;
  if (anchorTime < start || anchorTime >= end) {
    throw new Error('Lock the sleeve on a frame inside the selected trim range.');
  }
  const { Input, BlobSource, ALL_FORMATS, CanvasSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(opts.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) {
      throw new Error('Frame decoding unavailable. Try an H.264 MP4 in a browser with WebCodecs support.');
    }
    const scale = Math.min(1, 1280 / Math.max(width,height), 180 / diameter);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const sx = w / width, sy = h / height;
    const plate = diameter * sx;
    const sink = new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 2 });
    const first = await track.getFirstTimestamp();
    const corrections = new Map<number, ManualLock>();
    for (const lock of opts.additionalLocks ?? []) {
      if (lock.time < start || lock.time >= end) continue;
      const frame = await sink.getCanvas(Math.max(first, lock.time));
      if (frame) corrections.set(frame.timestamp, lock);
    }
    const locked = await sink.getCanvas(Math.max(first, anchorTime));
    if (!locked) throw new Error('Unable to decode the selected frame.');
    const pixels = (canvas: HTMLCanvasElement | OffscreenCanvas) =>
      canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0,0,w,h).data;
    const half = Math.max(8, Math.min(26, Math.round(plate * 0.16)));
    const makeLock = (data: Uint8ClampedArray, point: { x: number; y: number }) => {
      const x = Math.round(point.x * sx), y = Math.round(point.y * sy);
      const patch = extractTemplatePatch(data,w,h,x,y,half);
      const face = learnFace(data,w,h,x,y,plate);
      const rim = findRim(data,w,h,x,y,plate/2,4);
      const rimRadius = rim && Math.hypot(rim.xPx-x,rim.yPx-y) <= Math.max(2,plate*0.025)
        ? plate/2 : undefined;
      if ((!face && !rimRadius && patch.std < 5) || Math.min(x,y,w-1-x,h-1-y) < half) {
        throw new Error('Lock on a fully visible, contrasting sleeve or cap center. A centered tape marker can help.');
      }
      const state: SequenceTrackState = {
        face, rimRadius, prevX: x, prevY: y, velX: 0, velY: 0, lastHighConfX: x, lastHighConfY: y,
      };
      return { state, patch, offsetX: point.x-x/sx, offsetY: point.y-y/sy };
    };
    const initial = makeLock(pixels(locked.canvas),anchor);
    const t0 = locked.timestamp;
    const forward: RawTrackPoint[] = [{
      timeSec: t0, xPx: anchor.x, yPx: anchor.y, confidence: 1, isKeyframe: true,
    }];
    const backward: RawTrackPoint[] = [];
    let active = initial, previous = t0, elapsed = 0;
    let lastObserved = t0;
    let firstMiss: number | undefined;
    const consume = (data: Uint8ClampedArray, time: number, out: RawTrackPoint[]) => {
      const dt = Math.abs(time - previous);
      if (dt < 1e-6) return;
      if (dt > maxGapSec) throw new Error(`Video frames missing near ${time.toFixed(2)} s. Adjust the analysis window.`);
      if (Math.abs(time - lastObserved) > maxGapSec) lost(firstMiss ?? time);
      const correction = corrections.get(time);
      if (correction) {
        active = makeLock(data,correction);
        out.push({ timeSec: time, xPx: correction.x, yPx: correction.y, confidence: 1, isKeyframe: true });
        lastObserved = time;
        firstMiss = undefined;
      } else {
        const {match,nextState} = trackAdaptiveSequenceFrame(data,w,h,active.patch,active.state,plate,dt);
        active = {...active,state: nextState};
        if (match.confidence >= 0.55) {
          lastObserved = time;
          firstMiss = undefined;
        } else firstMiss ??= time;
        out.push({
          timeSec: time, xPx: active.offsetX + match.xPx/sx,
          yPx: active.offsetY + match.yPx/sy, confidence: match.confidence,
        });
      }
      previous = time;
      elapsed += dt;
      opts.progress(Math.min(99, Math.floor(100 * elapsed / (end-start))));
    };
    for await (const frame of sink.canvases(t0,end)) {
      if (frame.timestamp > previous) consume(pixels(frame.canvas),frame.timestamp,forward);
    }
    // Decode bounded chunks in presentation order, then match in reverse.
    // The canvas pool is reused, so buffer pixel copies, never canvas references.
    active = initial;
    firstMiss = undefined;
    previous = lastObserved = t0;
    for (let upper = t0; upper > start;) {
      const lower = Math.max(start, upper - 0.5);
      const batch = [];
      for await (const frame of sink.canvases(lower, upper)) {
        if (frame.timestamp >= lower && frame.timestamp < upper) {
          batch.push({ time: frame.timestamp, data: pixels(frame.canvas) });
        }
      }
      for (const frame of batch.reverse()) consume(frame.data,frame.time,backward);
      upper = lower;
    }
    const points = backward.reverse().concat(forward);
    validateTrack(points,start,end);
    points.forEach((p,i) => { p.frameEndSec = points[i+1]?.timeSec ?? end; });
    return points;
  } finally {
    input.dispose();
  }
}
