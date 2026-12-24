import { AnalysisWindow } from './AnalysisWindow';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Download,
  Layers, Check,
  MoveHorizontal,
  Pause,
  Play,
  MapPin,
  SkipBack,
  SkipForward,

} from 'lucide-react';
import type { ImplementType, LiftAnalysis, RawTrackPoint, SamplePreset } from '../types/lift';
import { renderSampleLiftFrame, SAMPLE_HEIGHT, SAMPLE_WIDTH } from '../utils/sampleLifts';
import { displayedFrameIndex, drawBarPathOverlay, interpolateTrajectoryAtTime } from '../utils/videoExport';

import { SetupControls, SetupHeader, type SetupMode } from './TrackingSetup';

export type StageInteractionMode = 'view' | 'pin' | 'center-line' | SetupMode;

export function isSetupMode(mode: StageInteractionMode): mode is SetupMode {
  return mode === 'window' || mode === 'lock-bar' || mode === 'calibrate-plate' || mode === 'review';
}

interface VideoStageProps {
  sourceKind: 'sample' | 'upload' | 'camera';
  activePreset: SamplePreset;
  implement: ImplementType;
  videoUrl: string | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  videoDims: { width: number; height: number };
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackRate: number;
  interactionMode: StageInteractionMode;
  barAnchor: { x: number; y: number };
  anchorTimeSec?: number;
  recovering: boolean;
  setupError: string | null;
  locked: boolean;
  fitted: boolean;
  plateDiameterPx: number;
  plateReferenceMm?: number;
  centerLineXPx: number;
  rawPoints?: RawTrackPoint[];
  analysis: LiftAnalysis | null;
  expectedReps?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  isSavedBackdrop?: boolean;
  showPath: boolean;
  showCenterLine: boolean;
  showVelocityColor: boolean;
  isTracking: boolean;
  trackProgress: number;
  isExportingVideo: boolean;
  exportProgress: number;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onChangeInteractionMode: (mode: StageInteractionMode) => void;
  onPickBarAnchor: (xPx: number, yPx: number) => void;
  onPinKeyframeAtPlayhead?: (xPx: number, yPx: number) => void;
  onPickCenterLineX?: (xPx: number) => void;
  onChangePlateDiameter: (diameterPx: number) => void;
  onChangePlateReferenceMm: (mm: number) => void;
  onChangeTrimRange?: (startSec: number, endSec: number, expectedReps: number) => void;
  onToggleOverlay: (key: 'path' | 'centerLine' | 'velocityColor') => void;
  onAutoDetectSleeve: () => void;
  onTriggerAnalyze: () => void;
  onExportVideo: () => void;
}

export const VideoStage: React.FC<VideoStageProps> = ({
  sourceKind,
  activePreset,
  implement,
  videoUrl,
  videoRef,
  videoDims,
  currentTime,
  duration,
  isPlaying,
  playbackRate,
  interactionMode,
  barAnchor,
  anchorTimeSec = 0,
  recovering,
  setupError,
  locked,
  fitted,
  plateDiameterPx,
  plateReferenceMm = 450,
  centerLineXPx,
  rawPoints = [],
  analysis,
  expectedReps,
  trimStartSec = 0,
  trimEndSec = duration,
  isSavedBackdrop = false,
  showPath,
  showCenterLine,
  showVelocityColor,
  isTracking,
  trackProgress,
  isExportingVideo,
  exportProgress,
  onTogglePlay,
  onSeek,
  onChangePlaybackRate,
  onChangeInteractionMode,
  onPickBarAnchor,
  onPinKeyframeAtPlayhead,
  onPickCenterLineX,
  onChangePlateDiameter,
  onChangePlateReferenceMm,
  onChangeTrimRange,
  onToggleOverlay,
  onAutoDetectSleeve,
  onTriggerAnalyze,
  onExportVideo,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ width: number; height: number } | null>(null);
  const [layersOpen,setLayersOpen] = useState(false);
  const setup = isSetupMode(interactionMode);
  const step = interactionMode === 'window' ? -1 : interactionMode === 'lock-bar' ? 0 : interactionMode === 'calibrate-plate' ? 1 : 2;
  const selectingFrame = !setup || step <= 0;
  const setupRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (setup) setupRef.current?.scrollIntoView({ block: 'start' });
  }, [setup, videoUrl, step]);
  const atLock = locked && !isPlaying && Math.abs(currentTime - anchorTimeSec) < 0.002;

  const stageW = sourceKind === 'sample' ? SAMPLE_WIDTH : videoDims.width || SAMPLE_WIDTH;
  const stageH = sourceKind === 'sample' ? SAMPLE_HEIGHT : videoDims.height || SAMPLE_HEIGHT;
  const maxDiameter = Math.min(stageW, stageH);

  const isPortraitVideo = stageH > stageW;

  // Compute exact 1:1 fitted box dimensions inside viewport so <video> and <canvas> never diverge by object-contain letterboxing
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.min(rect.width / stageW, rect.height / stageH);
      setBoxSize({
        width: Math.max(1, Math.round(stageW * scale)),
        height: Math.max(1, Math.round(stageH * scale)),
      });
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stageW, stageH]);

  const drawOverlayAtTime = useCallback(
    (timeSec: number) => {
      const overlay = overlayCanvasRef.current;
      if (!overlay) return;
      const octx = overlay.getContext('2d');
      if (!octx) return;

      octx.clearRect(0, 0, stageW, stageH);
      if (isSavedBackdrop) return;

      if (!setup) drawBarPathOverlay(octx, {
        stageW,
        stageH,
        currentTime: timeSec,
        analysis,
        barAnchor,
        centerLineXPx,
        showPath,
        showCenterLine,
        showVelocityColor,
      });

      const points = analysis?.points ?? [];
      if (interactionMode === 'center-line') {
        octx.save();
        octx.strokeStyle = '#06B6D4';
        octx.lineWidth = 2;
        octx.setLineDash([8, 6]);
        octx.beginPath();
        octx.moveTo(centerLineXPx, 0);
        octx.lineTo(centerLineXPx, stageH);
        octx.stroke();
        octx.setLineDash([]);
        octx.fillStyle = 'rgba(8, 145, 178, 0.94)';
        octx.fillRect(Math.max(8, Math.min(stageW - 124, centerLineXPx - 58)), 14, 116, 22);
        octx.fillStyle = '#FFFFFF';
        octx.font = '600 11px "JetBrains Mono", monospace';
        octx.textAlign = 'center';
        octx.fillText(
          'PLUMB LINE',
          Math.max(66, Math.min(stageW - 66, centerLineXPx)),
          29,
        );
        octx.restore();
      } else if (setup || interactionMode === 'pin') {
        if (setup && (step < 0 || !atLock)) return;
        const observed = setup ? null : interpolateTrajectoryAtTime(points, timeSec).currentPt;
        const x = observed?.xPx ?? barAnchor.x;
        const y = observed?.yPx ?? barAnchor.y;
        const unit = stageW / (boxSize?.width || stageW);
        octx.save();
        octx.translate(x, y);
        octx.scale(unit, unit);
        if (setup && step > 0) {
          octx.beginPath();
          octx.arc(0, 0, plateDiameterPx / (2 * unit), 0, Math.PI * 2);
          octx.lineWidth = 4;
          octx.strokeStyle = 'rgba(0,0,0,0.6)';
          octx.stroke();
          octx.lineWidth = 2;
          octx.strokeStyle = '#60A5FA';
          octx.stroke();
        }
        octx.beginPath();
        octx.arc(0, 0, 9, 0, Math.PI * 2);
        for (const sign of [-1,1]) {
          octx.moveTo(0, sign*3);
          octx.lineTo(0, sign*16);
          octx.moveTo(sign*3, 0);
          octx.lineTo(sign*16, 0);
        }
        octx.lineWidth = 4;
        octx.strokeStyle = 'rgba(0,0,0,0.7)';
        octx.stroke();
        octx.lineWidth = 2;
        octx.strokeStyle = setup ? '#FB923C' : '#34D399';
        octx.stroke();
        octx.restore();
      }
    },
    [
      stageW,
      stageH,
      analysis,
      isSavedBackdrop,
      barAnchor,
      anchorTimeSec,
      plateDiameterPx,
      plateReferenceMm,
      centerLineXPx,
      showPath,
      showCenterLine,
      showVelocityColor,
      interactionMode,
      setup, step, atLock, boxSize,
    ],
  );

  // Sync overlay & sample frame when paused, scrubbing, or in sample mode
  useEffect(() => {
    if (sourceKind === 'sample' && sampleCanvasRef.current) {
      const ctx = sampleCanvasRef.current.getContext('2d');
      if (ctx) {
        renderSampleLiftFrame(ctx, activePreset, currentTime, implement);
      }
    }
    if (sourceKind !== 'sample' && isPlaying) return;
    const renderTime =
      sourceKind !== 'sample' && videoRef.current && !isPlaying
        ? videoRef.current.currentTime
        : currentTime;
    drawOverlayAtTime(renderTime);
  }, [
    sourceKind,
    activePreset,
    implement,
    currentTime,
    isPlaying,
    videoRef,
    drawOverlayAtTime,
  ]);

  // Frame-locked direct canvas rendering during <video> playback (eliminates React state lag)
  useEffect(() => {
    if (sourceKind === 'sample') return;
    const vid = videoRef.current;
    if (!vid) return;

    const handleSeeked = () => {
      drawOverlayAtTime(vid.currentTime);
    };
    vid.addEventListener('seeked', handleSeeked);
    vid.addEventListener('loadeddata', handleSeeked);

    if (!isPlaying) {
      return () => {
        vid.removeEventListener('seeked', handleSeeked);
        vid.removeEventListener('loadeddata', handleSeeked);
      };
    }

    let cancelled = false;
    let rvfcId: number | null = null;
    let rafId: number | null = null;

    const videoWithRvfc = vid as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    if (typeof videoWithRvfc.requestVideoFrameCallback === 'function') {
      const onVideoFrame = (_now: number, meta: { mediaTime: number }) => {
        if (cancelled) return;
        drawOverlayAtTime(meta.mediaTime);
        rvfcId = videoWithRvfc.requestVideoFrameCallback!(onVideoFrame);
      };
      rvfcId = videoWithRvfc.requestVideoFrameCallback(onVideoFrame);
    } else {
      const tick = () => {
        if (cancelled) return;
        drawOverlayAtTime(vid.currentTime);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelled = true;
      vid.removeEventListener('seeked', handleSeeked);
      vid.removeEventListener('loadeddata', handleSeeked);
      if (rvfcId !== null && typeof videoWithRvfc.cancelVideoFrameCallback === 'function') {
        videoWithRvfc.cancelVideoFrameCallback(rvfcId);
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [sourceKind, isPlaying, videoRef, drawOverlayAtTime]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (videoRef.current && videoRef.current.readyState < 2) return;
    if (isSavedBackdrop || interactionMode === 'view' || isTracking || videoRef.current?.seeking) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = stageW / rect.width;
    const scaleY = stageH / rect.height;
    const xPx = (e.clientX - rect.left) * scaleX;
    const yPx = (e.clientY - rect.top) * scaleY;

    if (interactionMode === 'pin') {
      onPinKeyframeAtPlayhead?.(xPx, yPx);
    } else if (interactionMode === 'lock-bar') {
      onPickBarAnchor(xPx, yPx);
    } else if (interactionMode === 'calibrate-plate' && atLock) {
      const dist = Math.hypot(xPx - barAnchor.x, yPx - barAnchor.y);
      const clampedDiameter = Math.max(16, Math.min(maxDiameter, Math.round(dist * 2)));
      onChangePlateDiameter(clampedDiameter);
    } else if (interactionMode === 'center-line') {
      onPickCenterLineX?.(xPx);
    }
  };

  const stepFrame = (deltaFrames: number) => {
    const points = analysis?.points;
    if (points?.[0]?.frameEndSec !== undefined) {
      const i = displayedFrameIndex(points, currentTime);
      const next = Math.min(points.length-1,Math.max(0,i+deltaFrames));
      onSeek(points[next].timeSec + 0.00001);
      return;
    }
    const step = sourceKind === 'sample' ? 1 / activePreset.fps : 1 / 30;
    const next = Math.max(0, Math.min(duration, currentTime + deltaFrames * step));
    onSeek(next);
  };

  return (
    <div ref={setupRef} className="scroll-mt-16 bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
      {setup && <SetupHeader step={step} log={implement === 'log'} />}
      {!setup && !isSavedBackdrop && <>
        <div className="stage-tools">
          <button type="button" onClick={()=>onChangeInteractionMode('window')} className="tracking-action"
            aria-label="Set Up Tracking" title="Set Up Tracking">
            <Crosshair size={16}/>Tracking
          </button>
          <button type="button" className="window-time" aria-label="Edit window" title="Edit window"
            onClick={()=>onChangeInteractionMode('window')}>
            {trimStartSec.toFixed(2)}–{trimEndSec.toFixed(2)} s
            {expectedReps && <span className="hidden sm:inline"> · {expectedReps} {expectedReps===1?'rep':'reps'}</span>}
          </button>
          <div className="ml-auto flex">
            <button type="button" aria-label="Pin Frame Fix" title="Pin Frame Fix" aria-pressed={interactionMode==='pin'}
              onClick={()=>onChangeInteractionMode(interactionMode==='pin'?'view':'pin')}>
              <MapPin size={16}/><span>Pin fix</span>
            </button>
            <button type="button" aria-label="Plumb Line" title="Plumb Line" aria-pressed={interactionMode==='center-line'}
              onClick={()=>onChangeInteractionMode(interactionMode==='center-line'?'view':'center-line')}>
              <MoveHorizontal size={17}/><span>Plumb line</span>
            </button>
            <button type="button" title="Overlays" aria-label="Overlays" aria-expanded={layersOpen} onClick={()=>setLayersOpen(!layersOpen)}>
              <Layers size={17}/><span>Overlays</span>
            </button>
          </div>
        </div>
        {layersOpen && <div className="flex flex-wrap gap-1 px-2 pb-2">
          {([['path','Bar Path',showPath],['centerLine','Center Line',showCenterLine],['velocityColor','Speed Zones',showVelocityColor]] as const)
            .map(([key,label,active])=>(
              <button key={key} type="button" aria-pressed={active} onClick={()=>onToggleOverlay(key)}
                className="flex-1 min-h-10 flex items-center justify-center gap-1 rounded-lg text-xs text-slate-400 bg-slate-950 aria-pressed:text-orange-300 aria-pressed:bg-orange-500/10">
                {active && <Check size={14}/>}{label}
              </button>
          ))}
        </div>}
      {interactionMode === 'pin' && (
        <p className="px-4 py-3 text-sm">Tap the actual center to correct this frame. Tap Pin fix again to finish.</p>
      )}
      {interactionMode === 'center-line' && (
        <div className="px-4 py-3 flex flex-wrap gap-3 justify-between text-sm">
          Tap to position the vertical reference line.
          <button type="button" className="text-cyan-300" onClick={() => onPickCenterLineX?.(barAnchor.x)}>
            Reset to locked center
          </button>
        </div>
      )}
      </>}

      {isSavedBackdrop && (
        <div className="px-4 py-2 bg-amber-950/50 border-b border-amber-800/50 text-amber-200 text-xs">
          Saved metrics only. The original video was not stored. The sample below is unrelated and has no tracking overlay.
        </div>
      )}

      {step === -1 && onChangeTrimRange && (
        duration > 0 ? <AnalysisWindow
          key={videoUrl ?? activePreset.id}
          expectedReps={expectedReps} start={trimStartSec} end={trimEndSec} currentTime={currentTime} duration={duration}
          onSeek={onSeek} onConfirm={onChangeTrimRange}
        /> : <p className="p-4 text-sm">Loading video…</p>
      )}
      {setup && step !== -1 && !isSavedBackdrop && !isTracking && (
        <div className="flex items-center justify-between gap-2 px-4 py-1 text-xs bg-slate-950 text-slate-300">
          <span>Window · {trimStartSec.toFixed(2)}–{trimEndSec.toFixed(2)} s{expectedReps && ` · ${expectedReps} rep${expectedReps === 1 ? "" : "s"}`}</span>
          <button type="button" onClick={() => onChangeInteractionMode('window')}
            className="text-orange-300 font-medium min-h-10 hover:underline">Edit window</button>
        </div>
      )}
      {/* Video & Canvas Viewport */}
      <div
        ref={viewportRef}
        style={{aspectRatio:stageW + ' / ' + stageH}}
        className={`relative bg-slate-950 w-full flex items-center justify-center overflow-hidden ${
          isPortraitVideo ? (setup ? 'aspect-[9/16] max-h-[50dvh]' : 'aspect-[9/16] max-h-[65dvh]') : 'max-h-[min(66dvh,680px)]'
        }`}
      >
        <div
          style={boxSize ? { width: `${boxSize.width}px`, height: `${boxSize.height}px` } : undefined}
          className={`relative shrink-0 ${boxSize ? '' : 'w-full h-full'}`}
        >
          {sourceKind === 'sample' ? (
            <canvas
              ref={sampleCanvasRef}
              width={SAMPLE_WIDTH}
              height={SAMPLE_HEIGHT}
              className="w-full h-full block"
            />
          ) : (
            <video
              ref={videoRef}
              src={videoUrl ?? undefined}
              onLoadedMetadata={event => {
                if (currentTime > 0) event.currentTarget.currentTime = currentTime;
              }}
              playsInline
              muted
              preload="auto"
              className="w-full h-full block"
            />
          )}

          <canvas
            ref={overlayCanvasRef}
            data-testid="barpath-overlay-canvas"
            width={stageW}
            height={stageH}
            onClick={handleCanvasClick}
            className={`absolute inset-0 w-full h-full block ${
              interactionMode === 'window' || interactionMode === 'view' || interactionMode === 'review' ? 'pointer-events-none' : 'cursor-crosshair'
            }`}
          />
        </div>

        {/* Tracking Progress Overlay */}
        {isTracking && (
          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center gap-3 text-white p-6">
            <div className="text-sm font-semibold tracking-wide">
              Tracking Barbell Trajectory
            </div>
            <div className="w-56 h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-orange-500 transition-all duration-150"
                style={{ width: `${trackProgress}%` }}
              />
            </div>
            <div className="font-mono text-xs tabular-nums text-slate-300">
              {trackProgress}% complete
            </div>
          </div>
        )}
      </div>

      {selectingFrame && <>
      {/* Transport Scrubber Bar */}
      <div className="transport">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => stepFrame(-1)}
            aria-label="Previous frame"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 flex items-center justify-center"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause lift video' : 'Play lift video'}
            className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            
          </button>
          <button
            type="button"
            onClick={() => stepFrame(1)}
            aria-label="Next frame"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 flex items-center justify-center"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="scrubber">
          <input
            type="range"
            aria-label="Scrub lift timeline"
            min={setup && step === 0 ? trimStartSec : 0}
            max={setup && step === 0 ? trimEndSec : Math.max(0.1, duration)}
            step={0.01}
            value={currentTime}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="min-w-0 flex-1 accent-orange-500 cursor-pointer h-6"
          />
          <span className="font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap shrink-0">
            {currentTime.toFixed(2)}s / {duration.toFixed(2)}s
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onChangePlaybackRate(playbackRate === 1 ? 0.5 : playbackRate === 0.5 ? 0.25 : 1)
            }
            aria-label="Toggle playback speed"
            className="min-h-[44px] px-3 rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800 font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0"
          >
            {playbackRate}x
          </button>

          {!setup && <button
            type="button"
            onClick={onExportVideo}
            disabled={!analysis || isSavedBackdrop || isTracking || isExportingVideo}
            aria-label="Download annotated video with bar path and velocity overlays"
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 text-slate-100 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-orange-400" />
            <span className={isExportingVideo ? "tabular-nums" : "hidden xl:inline"}>
              {isExportingVideo ? `Exporting ${exportProgress}%` : 'Export'}
            </span>
          </button>}
        </div>
      </div>

      </>}
      {setup && setupError && (
        <p role="alert" className="px-4 py-2 text-sm text-amber-300 bg-amber-950/40">{setupError}</p>
      )}
      {setup && analysis && (
        <button type="button" className="px-4 py-2 text-sm text-slate-300 underline" onClick={() => onChangeInteractionMode('view')}>
          Return to results
        </button>
      )}
      {setup && step >= 0 && (
        <SetupControls
          key={videoUrl ?? activePreset.id}
          recovering={recovering} step={step} locked={atLock} fitted={fitted} time={anchorTimeSec}
          inRange={anchorTimeSec >= trimStartSec && anchorTimeSec < trimEndSec}
          mm={plateReferenceMm} diameter={plateDiameterPx} maxDiameter={maxDiameter}
          onDiameter={onChangePlateDiameter} onReference={onChangePlateReferenceMm}
          onMode={onChangeInteractionMode} onAuto={onAutoDetectSleeve} onAnalyze={onTriggerAnalyze}
        />
      )}
      {!setup && showPath && showVelocityColor && analysis && analysis.points.length > 0 && (
        <div className="px-2 py-2 border-t border-slate-800 text-[10px] sm:text-xs text-slate-400 flex flex-wrap items-center justify-center gap-x-2 sm:gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" />
            Eccentric
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-green-500 inline-block" />
            &ge;0.75 m/s
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500 inline-block" />
            0.45–0.74
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
            &lt;0.45
          </span>
          {rawPoints.some((p) => !p.isKeyframe && p.confidence < 0.55) && (
            <span className="flex items-center gap-1.5 text-amber-300">
              <span className="w-2.5 h-2.5 rounded-full border border-amber-400 inline-block" />
              Amber dashes show interpolated gaps. Use Pin fix to correct them.
            </span>
          )}
        </div>
      )}
    </div>
  );
};
