import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { ImplementType, KinematicPoint, LiftAnalysis, SamplePreset } from '../types/lift';
import { IMPLEMENT_SPECS } from './biomechanics';
import { renderSampleLiftFrame, SAMPLE_HEIGHT, SAMPLE_WIDTH } from './sampleLifts';

export function velocityToStrokeColor(vyMs: number, phase: KinematicPoint['phase']): string {
  if (phase === 'eccentric') return '#3B82F6';
  if (vyMs >= 0.75) return '#22C55E';
  if (vyMs >= 0.45) return '#F97316';
  return '#EF4444';
}

export interface InterpolatedTrajectory {
  completed: KinematicPoint[];
  currentPt: KinematicPoint | null;
}

// A video frame stays on screen until the following presentation time.
// Do not advance the marker between decoded samples during scrubbing/export.
export function displayedFrameIndex(points: KinematicPoint[], time: number) {
  let lo = 0, hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].timeSec <= time + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function interpolateTrajectoryAtTime(
  points: KinematicPoint[],
  timeSec: number,
): InterpolatedTrajectory {
  if (points.length === 0) {
    return { completed: [], currentPt: null };
  }
  if (points[0].frameEndSec !== undefined) {
    const i = displayedFrameIndex(points,timeSec);
    if (i < 0 || timeSec > points[i].frameEndSec!) return { completed: [], currentPt: null };
    return { completed: points.slice(0,i+1), currentPt: points[i] };
  }
  if (timeSec <= points[0].timeSec) {
    return { completed: [points[0]], currentPt: points[0] };
  }
  const last = points[points.length - 1];
  if (timeSec >= last.timeSec) {
    return { completed: points, currentPt: last };
  }

  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    if (timeSec <= p1.timeSec) {
      const span = p1.timeSec - p0.timeSec;
      const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (timeSec - p0.timeSec) / span)) : 0;
      const lerp = (a: number, b: number) => a + (b - a) * alpha;
      const interpPt: KinematicPoint = {
        timeSec,
        xPx: lerp(p0.xPx, p1.xPx),
        yPx: lerp(p0.yPx, p1.yPx),
        xCm: lerp(p0.xCm, p1.xCm),
        yCm: lerp(p0.yCm, p1.yCm),
        vxMs: lerp(p0.vxMs, p1.vxMs),
        vyMs: lerp(p0.vyMs, p1.vyMs),
        speedMs: lerp(p0.speedMs, p1.speedMs),
        accelMs2: lerp(p0.accelMs2, p1.accelMs2),
        powerWatts: lerp(p0.powerWatts, p1.powerWatts),
        phase: alpha < 0.5 ? p0.phase : p1.phase,
        deviationCm: lerp(p0.deviationCm, p1.deviationCm),
      };
      const completed = points.slice(0, i);
      completed.push(interpPt);
      return { completed, currentPt: interpPt };
    }
  }

  return { completed: points, currentPt: last };
}

export interface OverlayDrawOptions {
  stageW: number;
  stageH: number;
  currentTime: number;
  analysis: LiftAnalysis | null;
  barAnchor: { x: number; y: number };
  centerLineXPx: number;
  showPath: boolean;
  showCenterLine: boolean;
  showVelocityColor: boolean;
  includeExportHud?: boolean;
  liftLabel?: string;
}

export function drawBarPathOverlay(
  octx: CanvasRenderingContext2D,
  opts: OverlayDrawOptions,
): void {
  const {
    stageW,
    stageH,
    currentTime,
    analysis,
    barAnchor,
    centerLineXPx,
    showPath,
    showCenterLine,
    showVelocityColor,
    includeExportHud = false,
    liftLabel,
  } = opts;

  const points = analysis?.points ?? [];
  if (points.length && (currentTime < points[0].timeSec - 1e-6 ||
      currentTime > (points.at(-1)!.frameEndSec ?? points.at(-1)!.timeSec) + 1e-6)) return;

  // 1. Center plumb reference line
  if (showCenterLine) {
    const plumbX = analysis ? analysis.centerLineXPx : centerLineXPx;
    octx.save();
    octx.strokeStyle = 'rgba(248, 250, 252, 0.52)';
    octx.lineWidth = 2;
    octx.setLineDash([7, 5]);
    octx.beginPath();
    octx.moveTo(plumbX, 18);
    octx.lineTo(plumbX, stageH - 18);
    octx.stroke();

    octx.setLineDash([]);
    octx.fillStyle = 'rgba(2, 6, 23, 0.85)';
    octx.fillRect(plumbX - 44, 14, 88, 22);
    octx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    octx.lineWidth = 1;
    octx.strokeRect(plumbX - 44, 14, 88, 22);
    octx.fillStyle = '#F8FAFC';
    octx.font = '600 11px "JetBrains Mono", monospace';
    octx.textAlign = 'center';
    octx.fillText('CENTER LINE', plumbX, 29);
    octx.restore();
  }

  // 2. Tracked bar path trail & sub-frame interpolated velocity marker
  if (showPath && points.length > 1) {
    octx.save();
    const unit = Math.max(1, Math.min(stageW,stageH) / 540);
    octx.lineCap = 'round';
    octx.lineJoin = 'round';

    const { completed: activePoints, currentPt } = interpolateTrajectoryAtTime(points, currentTime);
    for (let i = 1; i < activePoints.length; i++) {
      const p0 = activePoints[i - 1];
      const p1 = activePoints[i];
      const estimated = p0.estimated || p1.estimated;
      octx.setLineDash(estimated ? [3, 4] : []);
      octx.strokeStyle = estimated ? '#FBBF24' : showVelocityColor
        ? velocityToStrokeColor(p1.vyMs, p1.phase)
        : '#F97316';
      octx.lineWidth = 4.5 * unit;
      octx.beginPath();
      octx.moveTo(p0.xPx, p0.yPx);
      octx.lineTo(p1.xPx, p1.yPx);
      octx.stroke();
    }

    octx.setLineDash([]);
    if (currentPt && !currentPt.estimated) {
      const plumbX = analysis ? analysis.centerLineXPx : centerLineXPx;
      if (showCenterLine && Math.abs(currentPt.xPx - plumbX) > 2) {
        octx.strokeStyle = '#F97316';
        octx.lineWidth = 2;
        octx.beginPath();
        octx.moveTo(plumbX, currentPt.yPx);
        octx.lineTo(currentPt.xPx, currentPt.yPx);
        octx.stroke();
      }

      octx.fillStyle = '#F97316';
      octx.beginPath();
      octx.arc(currentPt.xPx, currentPt.yPx, 7 * unit, 0, Math.PI * 2);
      octx.fill();
      octx.strokeStyle = '#FFFFFF';
      octx.lineWidth = 2.5;
      octx.stroke();

      octx.scale(unit,unit);
      const readoutX = Math.min(stageW / unit - 142, Math.max(12, currentPt.xPx / unit + 20));
      const readoutY = Math.min(stageH / unit - 40, Math.max(46, currentPt.yPx / unit - 18));
      octx.fillStyle = 'rgba(2, 6, 23, 0.9)';
      octx.fillRect(readoutX, readoutY, 130, 38);
      octx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
      octx.lineWidth = 1;
      octx.strokeRect(readoutX, readoutY, 130, 38);
      octx.fillStyle = '#F8FAFC';
      octx.font = '600 11px "JetBrains Mono", monospace';
      octx.textAlign = 'left';
      octx.fillText(`vy ${currentPt.vyMs.toFixed(2)} m/s`, readoutX + 8, readoutY + 15);
      octx.fillStyle = '#FDBA74';
      octx.fillText(
        `Δx ${currentPt.xCm >= 0 ? '+' : ''}${currentPt.xCm.toFixed(1)} cm`,
        readoutX + 8,
        readoutY + 30,
      );
    }
    octx.restore();
  } else if (!points.length) {
    octx.save();
    octx.strokeStyle = '#F97316';
    octx.lineWidth = 2.5;
    octx.beginPath();
    octx.arc(barAnchor.x, barAnchor.y, 14, 0, Math.PI * 2);
    octx.stroke();

    octx.beginPath();
    octx.moveTo(barAnchor.x - 22, barAnchor.y);
    octx.lineTo(barAnchor.x + 22, barAnchor.y);
    octx.moveTo(barAnchor.x, barAnchor.y - 22);
    octx.lineTo(barAnchor.x, barAnchor.y + 22);
    octx.stroke();
    octx.restore();
  }

  // 3. Burned-in telemetry footer bar for exported video clips
  if (includeExportHud && analysis) {
    const barH = 38;
    const barY = stageH - barH;
    octx.save();
    octx.fillStyle = 'rgba(2, 6, 23, 0.9)';
    octx.fillRect(0, barY, stageW, barH);
    octx.fillStyle = '#F97316';
    octx.fillRect(0, barY, stageW, 2);

    octx.fillStyle = '#F8FAFC';
    octx.font = '700 12px Inter, system-ui, sans-serif';
    octx.textAlign = 'left';
    const implLabel = IMPLEMENT_SPECS[analysis.implement].label;
    const headerText = liftLabel
      ? `PlumbY · ${liftLabel} (${implLabel} ${analysis.loadKg} kg)`
      : `PlumbY · ${implLabel} ${analysis.loadKg} kg`;
    octx.fillText(headerText, 14, barY + 23);

    octx.font = '600 11px "JetBrains Mono", monospace';
    octx.textAlign = 'right';
    octx.fillStyle = '#E2E8F0';
    octx.fillText(
      analysis.expectedReps && !analysis.reps?.length ? 'No clear reps detected' :
      `MCV ${analysis.meanConcentricVelocityMs.toFixed(2)} m/s · Peak ${analysis.peakConcentricVelocityMs.toFixed(2)} m/s · Drift ${analysis.maxDeviationCm.toFixed(1)} cm · ${analysis.pathEfficiencyPct.toFixed(0)}% eff`,
      stageW - 14,
      barY + 23,
    );
    octx.restore();
  }
}

export interface ExportVideoParams {
  sourceKind: 'sample' | 'upload' | 'camera';
  activePreset: SamplePreset;
  implement: ImplementType;
  videoElement: HTMLVideoElement | null;
  videoDims: { width: number; height: number };
  duration: number;
  analysis: LiftAnalysis;
  barAnchor: { x: number; y: number };
  centerLineXPx: number;
  showVelocityColor: boolean;
  showPath?: boolean;
  showCenterLine?: boolean;
  liftLabel: string;
  onProgress?: (pct: number) => void;
}

function pickSupportedVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=h264',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

export async function selectSupportedH264Codec(
  width: number,
  height: number,
  fps: number,
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const candidates = [
    'avc1.42001f',
    'avc1.4d002a',
    'avc1.64002a',
    'avc1.42002a',
    'avc1.640033',
    'avc1.42E01F',
  ];
  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: 3_500_000,
        framerate: fps,
        avc: { format: 'avc' },
      });
      if (support.supported) {
        return codec;
      }
    } catch {
      // Try next profile/level
    }
  }
  return null;
}

async function seekVideoElement(vid: HTMLVideoElement, targetSec: number): Promise<void> {
  const clamped = Math.max(0, targetSec);
  if (Math.abs(vid.currentTime - clamped) < 0.005 && vid.readyState >= 2) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer = 0;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      vid.removeEventListener('seeked', finish);
      vid.removeEventListener('ended', finish);
      requestAnimationFrame(() => resolve());
    };
    vid.addEventListener('seeked', finish);
    vid.addEventListener('ended', finish);
    vid.currentTime = clamped;
    timer = window.setTimeout(() => {
      vid.removeEventListener('seeked', finish);
      vid.removeEventListener('ended', finish);
      reject(new Error('Video seek timed out during export.'));
    }, 3000);
  });
}

async function prepareExportVideoElement(
  sourceVideo: HTMLVideoElement,
): Promise<{ exportVid: HTMLVideoElement; resolvedDuration: number }> {
  const exportVid = document.createElement('video');
  exportVid.src = sourceVideo.currentSrc || sourceVideo.src;
  exportVid.muted = true;
  exportVid.playsInline = true;
  exportVid.preload = 'auto';

  await new Promise<void>((resolve, reject) => {
    const onCanPlay = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error('Unable to load video stream for export.'));
    };
    const cleanup = () => {
      exportVid.removeEventListener('canplay', onCanPlay);
      exportVid.removeEventListener('error', onErr);
    };
    exportVid.addEventListener('canplay', onCanPlay);
    exportVid.addEventListener('error', onErr);
    exportVid.load();
  });

  if (!Number.isFinite(exportVid.duration) || exportVid.duration <= 0) {
    await new Promise<void>((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        exportVid.removeEventListener('durationchange', check);
        exportVid.removeEventListener('seeked', check);
        resolve();
      };
      const check = () => {
        if (Number.isFinite(exportVid.duration) && exportVid.duration > 0) finish();
      };
      exportVid.addEventListener('durationchange', check);
      exportVid.addEventListener('seeked', check);
      timer = window.setTimeout(finish, 1200);
      exportVid.currentTime = 1e7;
    });
  }

  await seekVideoElement(exportVid, 0);
  const resolvedDuration =
    Number.isFinite(exportVid.duration) && exportVid.duration > 0
      ? exportVid.duration
      : sourceVideo.duration;
  return { exportVid, resolvedDuration };
}

export async function exportAnnotatedVideo(
  params: ExportVideoParams,
): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const {
    sourceKind,
    activePreset,
    implement,
    videoElement,
    videoDims,
    duration,
    analysis,
    barAnchor,
    centerLineXPx,
    showVelocityColor,
    liftLabel,
    onProgress,
  } = params;

  const rawWidth = sourceKind === 'sample' ? SAMPLE_WIDTH : videoDims.width || SAMPLE_WIDTH;
  const rawHeight = sourceKind === 'sample' ? SAMPLE_HEIGHT : videoDims.height || SAMPLE_HEIGHT;
  // H.264 YUV420p requires even dimensions
  const width = Math.max(2, rawWidth & ~1);
  const height = Math.max(2, rawHeight & ~1);

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;
  const ctx = exportCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize video compositor canvas.');
  }

  const fps = 30;
  const safeDuration = Math.max(0.5, duration);

  const drawCompositeFrame = (t: number, vid?: HTMLVideoElement) => {
    if (sourceKind === 'sample') {
      renderSampleLiftFrame(ctx, activePreset, t, implement);
    } else if (vid) {
      ctx.drawImage(vid, 0, 0, width, height);
    }
    drawBarPathOverlay(ctx, {
      stageW: width,
      stageH: height,
      currentTime: t,
      analysis,
      barAnchor,
      centerLineXPx,
      showPath: params.showPath ?? true,
      showCenterLine: params.showCenterLine ?? true,
      showVelocityColor,
      includeExportHud: true,
      liftLabel,
    });
  };

  // Primary path: deterministic WebCodecs H.264 + mp4-muxer fast-start MP4 (universal playback)
  const h264Codec = await selectSupportedH264Codec(width, height, fps);
  if (h264Codec) {
    let exportVid: HTMLVideoElement | undefined;
    let effectiveDuration = safeDuration;
    if (sourceKind !== 'sample' && videoElement && (videoElement.currentSrc || videoElement.src)) {
      const prepared = await prepareExportVideoElement(videoElement);
      exportVid = prepared.exportVid;
      if (Number.isFinite(prepared.resolvedDuration) && prepared.resolvedDuration > 0) {
        effectiveDuration = Math.max(0.5, Math.min(safeDuration, prepared.resolvedDuration - 0.02));
      }
    }

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
        frameRate: fps,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    let encodeError: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error('H.264 video encoding failed.');
      },
    });

    encoder.configure({
      codec: h264Codec,
      width,
      height,
      bitrate: 3_500_000,
      framerate: fps,
      avc: { format: 'avc' },
    });

    const totalFrames = Math.max(2, Math.round(effectiveDuration * fps) + 1);
    const frameDurationUs = Math.round(1_000_000 / fps);
    let lastPct = -1;

    try {
      for (let i = 0; i < totalFrames; i++) {
        if (encodeError) throw encodeError;

        const t = Math.min(effectiveDuration, i / fps);
        if (exportVid) {
          await seekVideoElement(exportVid, t);
        }
        drawCompositeFrame(t, exportVid);

        const timestampUs = i * frameDurationUs;
        const frame = new VideoFrame(exportCanvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
        try {
          encoder.encode(frame, { keyFrame: i % 30 === 0 });
        } finally {
          frame.close();
        }

        // Backpressure guard so memory stays flat on long clips
        if (encoder.encodeQueueSize > 6) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 12));
        }

        const pct = Math.min(99, Math.round(((i + 1) / totalFrames) * 100));
        if (onProgress && pct !== lastPct) {
          lastPct = pct;
          onProgress(pct);
        }
      }

      await encoder.flush();
      if (encodeError) throw encodeError;
      muxer.finalize();
      if (onProgress) onProgress(100);
    } finally {
      if (encoder.state !== 'closed') {
        encoder.close();
      }
      if (exportVid) {
        exportVid.pause();
        exportVid.removeAttribute('src');
        exportVid.load();
      }
    }

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const filename = `plumby-${analysis.liftType}-${implement}-${analysis.loadKg}kg.mp4`;
    return { blob, filename, mimeType: 'video/mp4' };
  }

  // Fallback path when WebCodecs H.264 is unavailable in the host browser
  if (typeof MediaRecorder === 'undefined' || typeof exportCanvas.captureStream !== 'function') {
    throw new Error('MP4 video export is not supported in this browser.');
  }

  const stream = exportCanvas.captureStream(fps);
  const mimeType = pickSupportedVideoMimeType();
  const chunks: Blob[] = [];

  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 })
    : new MediaRecorder(stream);

  const stoppedPromise = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => reject(new Error('Failed to encode annotated video.'));
    recorder.onstop = () => {
      const resolvedMime = recorder.mimeType || mimeType || 'video/mp4';
      resolve(new Blob(chunks, { type: resolvedMime }));
    };
  });

  const waitForEncoderReady = () =>
    new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const prevOnStart = recorder.onstart;
      recorder.onstart = (ev) => {
        if (typeof prevOnStart === 'function') prevOnStart.call(recorder, ev);
        window.setTimeout(done, 140);
      };
      recorder.start(100);
      window.setTimeout(done, 300);
    });

  if (sourceKind === 'sample') {
    drawCompositeFrame(0);
    await waitForEncoderReady();
    drawCompositeFrame(0);
    await new Promise<void>((resolve) => {
      const startMs = performance.now();
      let lastPct = -1;
      const stepFrame = (now: number) => {
        const elapsedSec = Math.min(safeDuration, (now - startMs) / 1000);
        drawCompositeFrame(elapsedSec);
        const pct = Math.min(100, Math.round((elapsedSec / safeDuration) * 100));
        if (onProgress && pct !== lastPct) {
          lastPct = pct;
          onProgress(pct);
        }
        if (elapsedSec >= safeDuration) {
          window.setTimeout(resolve, 100);
          return;
        }
        requestAnimationFrame(stepFrame);
      };
      requestAnimationFrame(stepFrame);
    });
  } else if (videoElement && (videoElement.currentSrc || videoElement.src)) {
    const { exportVid } = await prepareExportVideoElement(videoElement);
    drawCompositeFrame(0, exportVid);
    await waitForEncoderReady();
    drawCompositeFrame(0, exportVid);
    await exportVid.play();

    await new Promise<void>((resolve) => {
      let finished = false;
      let lastPct = -1;
      const done = () => {
        if (finished) return;
        finished = true;
        exportVid.pause();
        exportVid.removeAttribute('src');
        resolve();
      };

      const onFrame = (mediaTime?: number) => {
        if (finished) return;
        const t = typeof mediaTime === 'number' ? mediaTime : exportVid.currentTime;
        drawCompositeFrame(t, exportVid);
        const pct = Math.min(100, Math.round((t / safeDuration) * 100));
        if (onProgress && pct !== lastPct) {
          lastPct = pct;
          onProgress(pct);
        }
        if (exportVid.ended || t >= safeDuration - 0.01) {
          if (onProgress) onProgress(100);
          window.setTimeout(done, 60);
          return;
        }
        const rvfc = (exportVid as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
        }).requestVideoFrameCallback;
        if (typeof rvfc === 'function') {
          rvfc.call(exportVid, (_now, meta) => onFrame(meta.mediaTime));
        } else {
          requestAnimationFrame(() => onFrame());
        }
      };

      exportVid.addEventListener('ended', () => {
        drawCompositeFrame(safeDuration, exportVid);
        if (onProgress) onProgress(100);
        window.setTimeout(done, 60);
      });

      const rvfc = (exportVid as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      }).requestVideoFrameCallback;
      if (typeof rvfc === 'function') {
        rvfc.call(exportVid, (_now, meta) => onFrame(meta.mediaTime));
      } else {
        requestAnimationFrame(() => onFrame());
      }
    });
  }

  recorder.stop();
  const blob = await stoppedPromise;
  stream.getTracks().forEach((track) => track.stop());

  const finalMime = blob.type || mimeType || 'video/mp4';
  const ext = finalMime.includes('webm') ? 'webm' : 'mp4';
  const filename = `plumby-${analysis.liftType}-${implement}-${analysis.loadKg}kg.${ext}`;
  return { blob, filename, mimeType: finalMime };
}
