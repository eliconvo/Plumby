import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, ChevronDown, SlidersHorizontal,
  BookmarkCheck,
  BookOpen,
  Camera,
  History,
  PlayCircle,
  Share2,
  Upload,
} from 'lucide-react';
import { CaptureDrawer } from './components/CaptureDrawer';
import { FeedbackPanel } from './components/FeedbackPanel';
import { FormGuideView } from './components/FormGuideView';
import { SessionLogView } from './components/SessionLogView';
import { ShareModal } from './components/ShareModal';
import { TelemetryCharts } from './components/TelemetryCharts';
import { isSetupMode, StageInteractionMode, VideoStage } from './components/VideoStage';
import type {
  FacingDirection,
  ImplementType,
  LiftAnalysis,
  LiftType,
  RawTrackPoint,
  SamplePreset,
  SavedLiftSession,
} from './types/lift';
import { analyzeBarTrajectory, calibratePixelsPerMeter } from './utils/biomechanics';
import {
  getSampleBarCenterAtTime,
  renderSampleLiftFrame,
  SAMPLE_HEIGHT,
  SAMPLE_PRESETS,
  SAMPLE_WIDTH,
} from './utils/sampleLifts';
import { loadSavedSessions, persistSavedSessions } from './utils/storage';
import {
  autoLocateBrightSleeve,
  extractTemplatePatch,
  trackAdaptiveSequenceFrame,
  type SequenceTrackState,
} from './utils/tracker';
import { findRim } from './utils/rim';
import { trackVideo, TrackingLoss, type ManualLock } from './utils/trackVideo';
import { exportAnnotatedVideo } from './utils/videoExport';

type AppTab = 'analyzer' | 'history' | 'guide';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('analyzer');
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureInitialMode, setCaptureInitialMode] = useState<'upload' | 'camera'>('upload');

  // Video & Lift State
  const [sourceKind, setSourceKind] = useState<'sample' | 'upload' | 'camera'>('sample');
  const [activePreset, setActivePreset] = useState<SamplePreset>(SAMPLE_PRESETS[0]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoTitle, setVideoTitle] = useState<string>(SAMPLE_PRESETS[0].title);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number }>({
    width: SAMPLE_WIDTH,
    height: SAMPLE_HEIGHT,
  });

  const [liftType, setLiftType] = useState<LiftType>(SAMPLE_PRESETS[0].liftType);
  const [implement, setImplement] = useState<ImplementType>('barbell');
  const [facing, setFacing] = useState<FacingDirection>(SAMPLE_PRESETS[0].facing);
  const [loadKg, setLoadKg] = useState<number>(SAMPLE_PRESETS[0].loadKg);
  const [loadUnit, setLoadUnit] = useState<'kg' | 'lbs'>('kg');
  const [subjectHeightCm, setSubjectHeightCm] = useState<number>(175);
  const [heightUnit, setHeightUnit] = useState<'cm' | 'in'>('cm');
  const [plateDiameterPx, setPlateDiameterPx] = useState<number>(SAMPLE_PRESETS[0].plateDiameterPx);
  const [plateReferenceMm, setPlateReferenceMm] = useState<number>(450);
  const [trimRange, setTrimRange] = useState<{ startSec: number; endSec: number; expectedReps?: number }>({
    startSec: 0,
    endSec: SAMPLE_PRESETS[0].durationSec,
  });
  const [isSavedBackdrop, setIsSavedBackdrop] = useState<boolean>(false);
  const [barAnchor, setBarAnchor] = useState<{ x: number; y: number }>(
    SAMPLE_PRESETS[0].initialBarCenter,
  );
  const [anchorTimeSec, setAnchorTimeSec] = useState<number>(0);
  const [centerLineXPx, setCenterLineXPx] = useState<number>(SAMPLE_PRESETS[0].initialBarCenter.x);

  // Playback & Scrubbing
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(SAMPLE_PRESETS[0].durationSec);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  // Overlay & Calibration Modes
  const [interactionMode, setInteractionMode] = useState<StageInteractionMode>('view');
  const [showPath, setShowPath] = useState<boolean>(true);
  const [showCenterLine, setShowCenterLine] = useState<boolean>(true);
  const [showVelocityColor, setShowVelocityColor] = useState<boolean>(true);

  // Tracking, Export, Share & Analysis Results
  const [rawPoints, setRawPoints] = useState<RawTrackPoint[]>([]);
  const [analysis, setAnalysis] = useState<LiftAnalysis | null>(null);
  const [isTracking, setIsTracking] = useState<boolean>(false);
  const [trackProgress, setTrackProgress] = useState<number>(0);
  const [isExportingVideo, setIsExportingVideo] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [shareOpen, setShareOpen] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Session Log
  const [sessions, setSessions] = useState<SavedLiftSession[]>(() => loadSavedSessions());

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);

  // Recompute kinematics whenever calibration, lift type, implement, facing, load, or subject height changes
  useEffect(() => {
    if (rawPoints.length < 2) return;
    const pixelsPerMeter = calibratePixelsPerMeter(plateDiameterPx, plateReferenceMm / 1000);
    const updated = analyzeBarTrajectory({
      rawPoints,
      expectedReps: trimRange.expectedReps,
      liftType,
      implement,
      facing,
      loadKg: Math.max(1, loadKg || 1),
      subjectHeightCm: Math.max(100, subjectHeightCm || 175),
      pixelsPerMeter,
      plateReferenceMm,
      centerLineXPx,
    });
    setAnalysis(updated);
  }, [rawPoints, trimRange.expectedReps, liftType, implement, facing, loadKg, subjectHeightCm, plateDiameterPx, plateReferenceMm, centerLineXPx]);

  // Run optical CV tracker across a sample preset's rendered pixels (supports locking at any timestamp)
  const runSampleTracking = useCallback(
    (
      preset: SamplePreset,
      startAnchor: { x: number; y: number },
      platePx: number,
      selectedImplement: ImplementType = 'barbell',
      anchorTime: number = 0,
      start = 0, end = preset.durationSec,
    ) => {
      setIsTracking(true);
      setTrackProgress(10);

      const offCanvas = document.createElement('canvas');
      offCanvas.width = SAMPLE_WIDTH;
      offCanvas.height = SAMPLE_HEIGHT;
      const ctx = offCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setIsTracking(false);
        return;
      }

      const dt = 1 / preset.fps;
      const totalSteps = Math.ceil((end - start) / dt) + 1;
      const times: number[] = [];
      for (let i = 0; i < totalSteps; i++) {
        times.push(Math.min(end, start + i * dt));
      }

      let anchorIdx = 0;
      let minTimeDiff = Infinity;
      for (let i = 0; i < times.length; i++) {
        const diff = Math.abs(times[i] - anchorTime);
        if (diff < minTimeDiff) {
          minTimeDiff = diff;
          anchorIdx = i;
        }
      }

      times[anchorIdx] = Math.max(0, Math.min(preset.durationSec, anchorTime));
      const patchHalfSize = Math.max(12, Math.min(18, Math.round(platePx * 0.15)));
      renderSampleLiftFrame(ctx, preset, times[anchorIdx], selectedImplement);
      const anchorData = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
      const template = extractTemplatePatch(
        anchorData,
        SAMPLE_WIDTH,
        SAMPLE_HEIGHT,
        startAnchor.x,
        startAnchor.y,
        patchHalfSize,
      );

      const rim = findRim(anchorData, SAMPLE_WIDTH, SAMPLE_HEIGHT, startAnchor.x, startAnchor.y, platePx / 2, 4);
      const rimRadius = rim && Math.hypot(rim.xPx-startAnchor.x,rim.yPx-startAnchor.y) <= Math.max(2,platePx*0.025)
        ? platePx / 2 : undefined;
      const tracked: RawTrackPoint[] = new Array(times.length);
      tracked[anchorIdx] = {
        timeSec: times[anchorIdx],
        xPx: startAnchor.x,
        yPx: startAnchor.y,
        confidence: 1,
        isKeyframe: true,
      };

      // Forward pass: anchorIdx + 1 -> end
      let forwardState: SequenceTrackState = {
        rimRadius,
        prevX: startAnchor.x,
        prevY: startAnchor.y,
        velX: 0,
        velY: 0,
        lastHighConfX: startAnchor.x,
        lastHighConfY: startAnchor.y,
      };
      for (let i = anchorIdx + 1; i < times.length; i++) {
        renderSampleLiftFrame(ctx, preset, times[i], selectedImplement);
        const frameData = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
        const { match, nextState } = trackAdaptiveSequenceFrame(
          frameData,
          SAMPLE_WIDTH,
          SAMPLE_HEIGHT,
          template,
          forwardState,
          platePx,
        );
        forwardState = nextState;
        tracked[i] = {
          timeSec: times[i],
          xPx: match.xPx,
          yPx: match.yPx,
          confidence: match.confidence,
        };
      }

      // Backward pass: anchorIdx - 1 -> 0 (handles sleeve locks picked mid-lift)
      if (anchorIdx > 0) {
        let backwardState: SequenceTrackState = {
          rimRadius,
          prevX: startAnchor.x,
          prevY: startAnchor.y,
          velX: 0,
          velY: 0,
          lastHighConfX: startAnchor.x,
          lastHighConfY: startAnchor.y,
        };
        for (let i = anchorIdx - 1; i >= 0; i--) {
          renderSampleLiftFrame(ctx, preset, times[i], selectedImplement);
          const frameData = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
          const { match, nextState } = trackAdaptiveSequenceFrame(
            frameData,
            SAMPLE_WIDTH,
            SAMPLE_HEIGHT,
            template,
            backwardState,
            platePx,
          );
          backwardState = nextState;
          tracked[i] = {
            timeSec: times[i],
            xPx: match.xPx,
            yPx: match.yPx,
            confidence: match.confidence,
          };
        }
      }

      const startPlumbX = anchorIdx === 0 ? startAnchor.x : (tracked[0]?.xPx ?? startAnchor.x);
      setRawPoints(tracked);
      setCenterLineXPx(startPlumbX);
      setTrackProgress(100);
      setIsTracking(false);
      setCurrentTime(anchorTime > 0 ? times[anchorIdx] : start + (end-start) * 0.6);
    },
    [],
  );

  // Auto-analyze initial Deadlift sample on mount
  useEffect(() => {
    runSampleTracking(
      SAMPLE_PRESETS[0],
      SAMPLE_PRESETS[0].initialBarCenter,
      SAMPLE_PRESETS[0].plateDiameterPx,
      'barbell',
    );
  }, [runSampleTracking]);

  const sourceBlob = useRef<Blob | null>(null);
  const noClearReps = analysis?.expectedReps !== undefined && !analysis.reps?.length;
  const setup = isSetupMode(interactionMode);
  const [previousLocks, setPreviousLocks] = useState<ManualLock[]>([]);
  const [locked, setLocked] = useState(false);
  const [calibrated, setCalibrated] = useState(false);
  const clearTrack = () => {
    setRawPoints([]);
    setAnalysis(null);
    setExportError(null);
  };

  const runUploadedVideoTracking = async () => {
    const video = videoRef.current;
    const blob = sourceBlob.current;
    if (!video || !blob || isTracking) return;
    setIsPlaying(false);
    clearTrack();
    if (!calibrated) {
      handleSeek(anchorTimeSec);
      setInteractionMode('calibrate-plate');
      setExportError('Set the real diameter and tap the rim of the centered plate or log before analyzing.');
      return;
    }
    setIsTracking(true);
    setTrackProgress(0);
    try {
      const locks = [...previousLocks, { ...barAnchor, time: anchorTimeSec }];
      const points = await trackVideo({
        blob, width: video.videoWidth, height: video.videoHeight,
        anchor: locks[0], anchorTime: locks[0].time, additionalLocks: locks.slice(1),
        diameter: plateDiameterPx,
        start: trimRange.startSec, end: Math.min(duration, trimRange.endSec),
        progress: setTrackProgress,
      });
      if (videoRef.current !== video || blob !== sourceBlob.current) return;
      const xs = points.map(p => p.xPx);
      const ys = points.map(p => p.yPx);
      if (Math.hypot(Math.max(...xs)-Math.min(...xs), Math.max(...ys)-Math.min(...ys)) < plateDiameterPx * 0.03) {
        throw new Error('No clear motion detected. Check that the lock is on the moving sleeve or end cap.');
      }
      setPreviousLocks([]);
      setRawPoints(points);
      setTrackProgress(100);
      handleSeek(anchorTimeSec);
    } catch (error) {
      if (videoRef.current === video && blob === sourceBlob.current) {
        if (error instanceof TrackingLoss) {
          setPreviousLocks(prev => [...prev, { ...barAnchor, time: anchorTimeSec }]);
          setLocked(false);
          handleSeek(Math.max(trimRange.startSec, Math.min(error.time + 0.001,trimRange.endSec - 0.001)));
        } else {
          setPreviousLocks([]);
        }
        setExportError(error instanceof Error ? error.message : 'Unable to decode this clip.');
        setInteractionMode('lock-bar');
      }
    } finally {
      setIsTracking(false);
    }
  };

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastFrameTsRef.current = null;
      if (sourceKind !== 'sample' && videoRef.current) {
        videoRef.current.pause();
      }
      return;
    }

    if (sourceKind !== 'sample' && videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.play().catch(() => {});
    }

    const tick = (now: number) => {
      if (sourceKind === 'sample') {
        if (lastFrameTsRef.current === null) lastFrameTsRef.current = now;
        const deltaSec = ((now - lastFrameTsRef.current) / 1000) * playbackRate;
        lastFrameTsRef.current = now;
        setCurrentTime((prev) => {
          const next = prev + deltaSec;
          if (interactionMode === 'lock-bar' && next >= trimRange.endSec) return trimRange.startSec;
          if (next >= duration) return 0;
          return next;
        });
      } else if (videoRef.current) {
        const vid = videoRef.current;
        if (interactionMode === 'lock-bar' && vid.currentTime >= trimRange.endSec) {
          vid.currentTime = trimRange.startSec;
          setIsPlaying(false);
        }
        setCurrentTime(vid.currentTime);
        if (vid.ended) {
          setIsPlaying(false);
          return;
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, playbackRate, duration, sourceKind, interactionMode, trimRange]);

  const handleSeek = (timeSec: number) => {
    const clamped = Math.max(0, Math.min(duration, timeSec));
    setCurrentTime(clamped);
    if (sourceKind !== 'sample' && videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  };

  const handleSelectSample = (preset: SamplePreset) => {
    setIsPlaying(false);
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
      setVideoUrl(null);
    }
    setPreviousLocks([]);
    setSourceKind('sample');
    sourceBlob.current = null;
    setExportError(null);
    setIsSavedBackdrop(false);
    setActivePreset(preset);
    setVideoTitle(preset.title);
    setVideoDims({ width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT });
    setLiftType(preset.liftType);
    setFacing(preset.facing);
    setLoadKg(preset.loadKg);
    setPlateDiameterPx(preset.plateDiameterPx);
    setPlateReferenceMm(450);
    const initial = getSampleBarCenterAtTime(preset, 0, implement);
    setBarAnchor(initial);
    setAnchorTimeSec(0);
    setCenterLineXPx(initial.x);
    setDuration(preset.durationSec);
    setTrimRange({ startSec: 0, endSec: preset.durationSec });
    setInteractionMode('view');
    setActiveTab('analyzer');
    runSampleTracking(preset, initial, preset.plateDiameterPx, implement, 0);
  };

  const loadCustomVideoSource = (blob: Blob, title: string, kind: 'upload' | 'camera') => {
    setIsPlaying(false);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setPreviousLocks([]);
    sourceBlob.current = blob;
    const url = URL.createObjectURL(blob);
    setLocked(false);
    setCalibrated(false);
    setExportError(null);
    setPlateReferenceMm(450);
    setSourceKind(kind);
    setIsSavedBackdrop(false);
    setVideoUrl(url);
    setVideoTitle(title);
    setRawPoints([]);
    setAnalysis(null);
    setCurrentTime(0);
    setAnchorTimeSec(0);
    setDuration(0);
    setTrimRange({ startSec: 0, endSec: 0 });
    setInteractionMode('window');
    setActiveTab('analyzer');
  };

  const handleSelectFile = (file: File) => {
    loadCustomVideoSource(file, file.name.replace(/\.[^/.]+$/, ''), 'upload');
  };

  const handleRecordedBlob = (blob: Blob) => {
    loadCustomVideoSource(blob, `Recorded ${liftType} set`, 'camera');
  };

  // The user chooses the lock frame before fitting the reference.
  useEffect(() => {
    if (sourceKind === 'sample' || !videoRef.current || !videoUrl) return;
    const vid = videoRef.current;
    const onLoadedMetadata = () => {
      const w = vid.videoWidth || SAMPLE_WIDTH;
      const h = vid.videoHeight || SAMPLE_HEIGHT;
      setVideoDims({ width: w, height: h });
      setPlateDiameterPx(Math.round(Math.min(w, h) * 0.22));
      if (!Number.isFinite(vid.duration) || vid.duration <= 0) {
        const resolveInfinity = () => {
          if (Number.isFinite(vid.duration) && vid.duration > 0) {
            vid.removeEventListener('durationchange', resolveInfinity);
            vid.removeEventListener('seeked', resolveInfinity);
            setDuration(vid.duration);
            setTrimRange({ startSec: 0, endSec: Math.min(120, vid.duration) });
            vid.currentTime = 0;
          }
        };
        vid.addEventListener('durationchange', resolveInfinity);
        vid.addEventListener('seeked', resolveInfinity);
        vid.currentTime = 1e7;
      } else {
        setDuration(vid.duration);
        setTrimRange({ startSec: 0, endSec: Math.min(120, vid.duration) });
        vid.currentTime = 0;
      }
    };

    vid.addEventListener('loadedmetadata', onLoadedMetadata);
    return () => vid.removeEventListener('loadedmetadata', onLoadedMetadata);
  }, [sourceKind, videoUrl]);

  const selectCenter = (x: number, y: number) => {
    const time = videoRef.current?.currentTime ?? currentTime;
    setIsPlaying(false);
    setCurrentTime(time);
    clearTrack();
    setBarAnchor({ x, y });
    setAnchorTimeSec(time);
    if (!previousLocks.length) {
      setCenterLineXPx(x);
      setCalibrated(false);
    }
    setLocked(true);
  };

  const handleAutoDetectSleeve = () => {
    setIsPlaying(false);
    const video = videoRef.current;
    if (video && (video.readyState < 2 || video.seeking)) {
      setExportError('Wait for the frame to load, then try again.');
      return;
    }
    const canvas = document.createElement('canvas');
    const w = canvas.width = video?.videoWidth || SAMPLE_WIDTH;
    const h = canvas.height = video?.videoHeight || SAMPLE_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    if (video) ctx.drawImage(video, 0, 0, w, h);
    else renderSampleLiftFrame(ctx, activePreset, currentTime, implement);
    const detected = autoLocateBrightSleeve(ctx.getImageData(0, 0, w, h).data, w, h, plateDiameterPx);
    if (!detected.found) {
      setExportError('No clear sleeve found. Tap the center of the end cap to place it manually.');
      return;
    }
    selectCenter(detected.xPx, detected.yPx);
  };

  const handleTriggerAnalyze = () => {
    setExportError(null);
    setInteractionMode('view');
    if (plateReferenceMm < 10) {
      setExportError('Enter a valid reference diameter.');
      return;
    }
    if (sourceKind === 'sample') {
      runSampleTracking(activePreset, barAnchor, plateDiameterPx, implement, anchorTimeSec, trimRange.startSec, trimRange.endSec);
    } else {
      runUploadedVideoTracking();
    }
  };

  const handleExportVideo = async () => {
    if (!analysis || isSavedBackdrop || isExportingVideo || isTracking) return;
    setIsPlaying(false);
    setExportError(null);
    setIsExportingVideo(true);
    setExportProgress(0);
    try {
      const liftLabel = liftOptions.find((o) => o.id === liftType)?.label ?? liftType;
      const { blob, filename } = await exportAnnotatedVideo({
        sourceKind,
        activePreset,
        implement,
        videoElement: videoRef.current,
        videoDims,
        duration,
        analysis,
        barAnchor,
        centerLineXPx,
        showVelocityColor, showPath, showCenterLine,
        liftLabel,
        onProgress: setExportProgress,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Unable to export annotated video in this browser.',
      );
    } finally {
      setIsExportingVideo(false);
    }
  };

  const handleSaveSession = () => {
    if (!analysis) return;
    const baseTitle = videoTitle.replace(/\s*·\s*\d+(\.\d+)?\s*kg$/i, '').trim();
    const newSession: SavedLiftSession = {
      id: `session-${Date.now()}`,
      createdAt: new Date().toISOString(),
      title: `${baseTitle} · ${loadKg} kg`,
      liftType,
      implement,
      facing,
      loadKg,
      loadUnit,
      subjectHeightCm,
      heightUnit,
      plateReferenceMm,
      trimStartSec: trimRange.startSec,
      trimEndSec: trimRange.endSec,
      analysis,
      sourceKind,
    };
    const next = [newSession, ...sessions];
    setSessions(next);
    persistSavedSessions(next);
    setSaveNotice('Saved to Session Log');
    window.setTimeout(() => setSaveNotice(null), 2600);
  };

  const handleLoadSession = (session: SavedLiftSession) => {
    const matchingPreset = SAMPLE_PRESETS.find((p) => p.liftType === session.liftType) ?? SAMPLE_PRESETS[0];
    const resolvedImpl: ImplementType = session.implement ?? session.analysis.implement ?? 'barbell';
    setPreviousLocks([]);
    setSourceKind('sample');
    setIsPlaying(false);
    setExportError(null);
    setInteractionMode('view');
    setIsSavedBackdrop(session.sourceKind !== 'sample');
    setActivePreset(matchingPreset);
    setVideoTitle(session.title);
    setLiftType(session.liftType);
    setImplement(resolvedImpl);
    setFacing(session.facing);
    setLoadKg(session.loadKg);
    if (session.loadUnit) setLoadUnit(session.loadUnit);
    if (session.subjectHeightCm) setSubjectHeightCm(session.subjectHeightCm);
    else if (session.analysis.subjectHeightCm) setSubjectHeightCm(session.analysis.subjectHeightCm);
    if (session.heightUnit) setHeightUnit(session.heightUnit);
    const refMm = session.plateReferenceMm ?? session.analysis.plateReferenceMm ?? 450;
    setPlateReferenceMm(refMm);
    setPlateDiameterPx(Math.round(session.analysis.pixelsPerMeter * (refMm / 1000)));
    setCenterLineXPx(session.analysis.centerLineXPx);
    // Saved analysis is already filtered. Reprocessing it would smooth it twice.
    setRawPoints([]);
    setAnalysis(session.analysis);
    const startSec = session.trimStartSec ?? session.analysis.points[0]?.timeSec ?? 0;
    const endSec = session.trimEndSec ?? session.analysis.points.at(-1)?.timeSec ?? matchingPreset.durationSec;
    setTrimRange({ startSec, endSec, expectedReps: session.analysis.expectedReps });
    setDuration(session.sourceKind === 'sample' ? matchingPreset.durationSec : endSec);
    setCurrentTime(startSec);
    setActiveTab('analyzer');
  };

  const handleDeleteSession = (id: string) => {
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    persistSavedSessions(next);
  };

  const liftOptions: { id: LiftType; label: string }[] = [
    { id: 'deadlift', label: 'Deadlift' },
    { id: 'squat', label: 'Squat' },
    { id: 'bench', label: 'Bench Press' },
    { id: 'ohp', label: 'Overhead Press' },
    { id: 'clean_press', label: 'Clean & Press' },
    { id: 'clean_jerk', label: 'Clean & Jerk' },
  ];

  const implementOptions: { id: ImplementType; label: string }[] = [
    { id: 'barbell', label: 'Barbell' },
    { id: 'axle', label: 'Axle' },
    { id: 'log', label: 'Log' },
  ];

  const [settingsOpen,setSettingsOpen] = useState(false);
  const resultActions = !setup && activeTab === 'analyzer' && <>
    <button type="button" onClick={handleSaveSession} disabled={!analysis || noClearReps}
      className="tool-action" title="Save Set" aria-label={saveNotice ?? 'Save Set'}>
      <BookmarkCheck size={17}/><span>{saveNotice ?? 'Save Set'}</span>
    </button>
    <button type="button" onClick={()=>setShareOpen(true)} disabled={!analysis || noClearReps}
      className="tool-action" aria-label="Share Results" title="Share Results">
      <Share2 size={17}/><span>Share Results</span>
    </button>
  </>;

  return (
    <div inert={isTracking} className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-md border-b border-slate-800">
        <div className="workspace-shell h-[54px] flex items-center gap-6 lg:gap-10">
          <button type="button" onClick={()=>setActiveTab('analyzer')}
            className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
            <svg viewBox="0 0 30 28" width="28" height="28" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" fill="none" className="text-orange-500" aria-hidden="true">
              <path d="M3 11v6m6-11v16m6-19v22m6-19v16m6-11v6"/>
            </svg>
            PlumbY
          </button>
          <nav aria-label="Primary navigation" className="hidden md:flex h-full gap-6 text-sm">
            {(['analyzer','history','guide'] as const).map(tab=>(
              <button key={tab} type="button" onClick={()=>setActiveTab(tab)}
                aria-current={activeTab===tab?'page':undefined}
                className="border-b-2 border-transparent text-slate-400 hover:text-white aria-[current=page]:border-orange-500 aria-[current=page]:text-white">
                {{analyzer:'Analyzer',history:'Session Log',guide:'Form Guide'}[tab]}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 md:gap-3">
            <div className="flex lg:hidden">{resultActions}</div>
            <button type="button" onClick={()=>{setCaptureInitialMode('camera');setCaptureOpen(true);}}
              className="hidden md:flex items-center gap-2 text-sm text-slate-300 hover:text-white h-10 px-1">
              <Camera size={17}/>Record
            </button>
            <button type="button" onClick={()=>{setCaptureInitialMode('upload');setCaptureOpen(true);}}
              className="flex items-center gap-2 rounded-lg px-3 h-9 bg-orange-500 hover:bg-orange-400 text-slate-950 text-sm font-bold" aria-label="Upload Lift">
              <Upload size={16}/><span>Upload<span className="hidden sm:inline"> Lift</span></span>
            </button>
          </div>
        </div>
      </header>
      {saveNotice && <div role="status" className="fixed lg:hidden right-3 top-16 z-40 rounded-lg bg-slate-800 px-4 py-2 text-sm shadow-xl">{saveNotice}</div>}
      <main className="workspace-shell flex-1 py-2.5 md:py-4 pb-24 md:pb-8">
        {activeTab === 'analyzer' && (
          <div className="space-y-2.5 md:space-y-4">
            <div className="lift-bar" data-expanded={settingsOpen}>
              <label className="lift-field">
                <span>Lift</span>
                <select aria-label="Lift movement" value={liftType} onChange={e=>{
                  const lift = e.target.value as LiftType;
                  setLiftType(lift);
                  if (sourceKind==='sample') {
                    const preset = SAMPLE_PRESETS.find(p=>p.liftType===lift);
                    if (preset) handleSelectSample(preset);
                  }
                }}>
                  {liftOptions.map(opt=><option value={opt.id} key={opt.id}>{opt.label}</option>)}
                </select>
                <ChevronDown size={14}/>
              </label>
              <label className="lift-field">
                <span>Implement</span>
                <select aria-label="Lifting implement" value={implement} onChange={e=>{
                  const id = e.target.value as ImplementType;
                  setImplement(id);
                  if (!setup && sourceKind==='sample') {
                    const center = getSampleBarCenterAtTime(activePreset,anchorTimeSec,id);
                    setBarAnchor(center);
                    runSampleTracking(activePreset,center,plateDiameterPx,id,anchorTimeSec,trimRange.startSec,trimRange.endSec);
                  }
                }}>
                  {implementOptions.map(opt=><option value={opt.id} key={opt.id}>{opt.label}</option>)}
                </select>
                <ChevronDown size={14}/>
              </label>
              <div className="lift-field">
                <label htmlFor="barbell-load-input">Load</label>
                    <input
                      id="barbell-load-input"
                      type="number" inputMode="decimal"
                      min={1}
                      max={1100}
                      step={loadUnit === 'kg' ? 2.5 : 5}
                      value={loadUnit === 'kg' ? loadKg : Math.round(loadKg * 2.20462)}
                      onChange={(e) => {
                        const raw = Number(e.target.value) || 0;
                        setLoadKg(loadUnit === 'kg' ? raw : Math.round((raw / 2.20462) * 10) / 10);
                      }}

                    />
                    <button
                      type="button"
                      onClick={() => setLoadUnit((u) => (u === 'kg' ? 'lbs' : 'kg'))}

                    >
                      {loadUnit}
                    </button>
              </div>
              <button type="button" aria-label="Height and facing settings" aria-expanded={settingsOpen}
                onClick={()=>setSettingsOpen(!settingsOpen)} className="settings-toggle">
                <SlidersHorizontal size={18}/>
              </button>
              <label className="lift-field extra">
                <span>Facing</span>
                <select aria-label="Lifter facing direction" value={facing} onChange={e=>setFacing(e.target.value as FacingDirection)}>
                  <option value="left">Left</option><option value="right">Right</option>
                </select>
                <ChevronDown size={14}/>
              </label>
              <div className="lift-field extra">
                <label htmlFor="subject-height-input">Height</label>
                    <input
                      id="subject-height-input"
                      type="number" inputMode="decimal"
                      min={heightUnit === 'cm' ? 100 : 40}
                      max={heightUnit === 'cm' ? 240 : 95}
                      step={1}
                      value={heightUnit === 'cm' ? Math.round(subjectHeightCm) : Math.round(subjectHeightCm / 2.54)}
                      onChange={(e) => {
                        const raw = Number(e.target.value) || 0;
                        setSubjectHeightCm(
                          heightUnit === 'cm' ? raw : Math.round(raw * 2.54 * 10) / 10,
                        );
                      }}

                    />
                    <button
                      type="button"
                      onClick={() => setHeightUnit((u) => (u === 'cm' ? 'in' : 'cm'))}

                    >
                      {heightUnit}
                    </button>
              </div>
              <div className="hidden lg:flex ml-auto gap-1">{resultActions}</div>
            </div>

            {!setup && exportError && (
              <div className="bg-red-950/50 border border-red-800/60 text-red-200 rounded-xl px-4 py-2.5 text-xs">
                {exportError}
              </div>
            )}

            {/* 2-Column Analytical Workbench */}
            <div className={setup ? "max-w-3xl mx-auto" : "analysis-layout"}>
              {/* Left / Main Stage & Telemetry Charts */}
              <div className={setup ? "" : "stage-column"}>
                <VideoStage
                  sourceKind={sourceKind}
                  activePreset={activePreset}
                  implement={implement}
                  videoUrl={videoUrl}
                  videoRef={videoRef}
                  videoDims={videoDims}
                  currentTime={currentTime}
                  duration={duration}
                  isPlaying={isPlaying}
                  playbackRate={playbackRate}
                  interactionMode={interactionMode}
                  barAnchor={barAnchor}
                  anchorTimeSec={anchorTimeSec}
                  recovering={previousLocks.length > 0}
                  setupError={exportError}
                  locked={locked}
                  fitted={calibrated}
                  plateDiameterPx={plateDiameterPx}
                  plateReferenceMm={plateReferenceMm}
                  centerLineXPx={centerLineXPx}
                  rawPoints={rawPoints}
                  analysis={analysis}
                  expectedReps={trimRange.expectedReps}
                  trimStartSec={trimRange.startSec}
                  trimEndSec={trimRange.endSec}
                  isSavedBackdrop={isSavedBackdrop}
                  showPath={showPath}
                  showCenterLine={showCenterLine}
                  showVelocityColor={showVelocityColor}
                  isTracking={isTracking}
                  trackProgress={trackProgress}
                  isExportingVideo={isExportingVideo}
                  exportProgress={exportProgress}
                  onTogglePlay={() => setIsPlaying((prev) => !prev)}
                  onSeek={time => {
                    setIsPlaying(false);
                    handleSeek(interactionMode === 'lock-bar'
                      ? Math.max(trimRange.startSec, Math.min(trimRange.endSec - 0.001, time))
                      : time);
                  }}
                  onChangePlaybackRate={setPlaybackRate}
                  onChangeInteractionMode={mode => {
                    setIsPlaying(false);
                    setExportError(null);
                    if (mode === 'window') setPreviousLocks([]);
                    if (mode === 'window' && !setup) {
                      setLocked(false);
                      setCalibrated(false);
                    }
                    if (mode === 'calibrate-plate') handleSeek(anchorTimeSec);
                    setInteractionMode(mode);
                  }}
                  onPickBarAnchor={selectCenter}
                  onPinKeyframeAtPlayhead={(xPx, yPx) => {
                    const pickTime =
                      sourceKind !== 'sample' && videoRef.current
                        ? videoRef.current.currentTime
                        : currentTime;
                    setRawPoints((prev) => {
                      if (prev.length === 0) return prev;
                      let closestIdx = 0;
                      let minDt = Infinity;
                      for (let i = 0; i < prev.length; i++) {
                        const dt = Math.abs(prev[i].timeSec - pickTime);
                        if (sourceKind !== 'sample' ? prev[i].timeSec <= pickTime + 1e-6 : dt < minDt) {
                          minDt = dt;
                          closestIdx = i;
                        }
                      }
                      if (minDt <= 0.12 && pickTime <= prev[prev.length - 1].timeSec + 0.12) {
                        return prev.map((pt, i) =>
                          i === closestIdx ? { ...pt, xPx, yPx, confidence: 1, isKeyframe: true } : pt,
                        );
                      }
                      return prev;
                    });
                  }}
                  onPickCenterLineX={setCenterLineXPx}
                  onChangePlateDiameter={value => {
                    setPlateDiameterPx(value);
                    setCalibrated(true);
                    setExportError(null);
                  }}
                  onChangePlateReferenceMm={setPlateReferenceMm}
                  onChangeTrimRange={(startSec, endSec, expectedReps) => {
                    setIsPlaying(false);
                    clearTrack();
                    const retain = locked && anchorTimeSec >= startSec && anchorTimeSec < endSec;
                    if (!retain) {
                      setLocked(false);
                      setCalibrated(false);
                    }
                    setTrimRange({ startSec, endSec, expectedReps });
                    handleSeek(retain ? anchorTimeSec : startSec);
                    setInteractionMode('lock-bar');
                  }}
                  onToggleOverlay={(key) => {
                    if (key === 'path') setShowPath((v) => !v);
                    if (key === 'centerLine') setShowCenterLine((v) => !v);
                    if (key === 'velocityColor') setShowVelocityColor((v) => !v);
                  }}
                  onAutoDetectSleeve={handleAutoDetectSleeve}
                  onTriggerAnalyze={handleTriggerAnalyze}
                  onExportVideo={handleExportVideo}
                />

                {!setup && <TelemetryCharts
                  analysis={analysis}
                  currentTime={currentTime}
                  onSeek={handleSeek}
                />}
              </div>

              {/* Right Column: Statistics & Form Breakdown */}
              {!setup && <div className="analysis-feedback">
                <FeedbackPanel analysis={analysis} onSeek={handleSeek} />
              </div>}
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <SessionLogView
            sessions={sessions}
            onLoadSession={handleLoadSession}
            onDeleteSession={handleDeleteSession}
          />
        )}

        {activeTab === 'guide' && <FormGuideView />}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (<= 60px + safe area, keeps sticky <= 15% of 844px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-4 h-[50px] items-center">
          <button
            type="button"
            onClick={() => setActiveTab('analyzer')}
            className={`min-h-[44px] flex flex-col items-center justify-center ${
              activeTab === 'analyzer' ? 'text-orange-400' : 'text-slate-400'
            }`}
          >
            <Activity className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-0.5">Analyzer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCaptureInitialMode('camera');
              setCaptureOpen(true);
            }}
            className="min-h-[44px] flex flex-col items-center justify-center text-slate-300"
          >
            <PlayCircle className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-0.5">Record</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`min-h-[44px] flex flex-col items-center justify-center ${
              activeTab === 'history' ? 'text-orange-400' : 'text-slate-400'
            }`}
          >
            <History className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-0.5">History</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className={`min-h-[44px] flex flex-col items-center justify-center ${
              activeTab === 'guide' ? 'text-orange-400' : 'text-slate-400'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-0.5">Guide</span>
          </button>
        </div>
      </nav>

      {/* Capture / Upload Drawer */}
      <CaptureDrawer
        isOpen={captureOpen}
        initialMode={captureInitialMode}
        subjectHeightCm={subjectHeightCm}
        heightUnit={heightUnit}
        onChangeSubjectHeightCm={setSubjectHeightCm}
        onChangeHeightUnit={setHeightUnit}
        onClose={() => setCaptureOpen(false)}
        onSelectFile={handleSelectFile}
        onRecordedBlob={handleRecordedBlob}
        onSelectSample={handleSelectSample}
      />

      {/* Social Share Card Modal */}
      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        analysis={analysis}
      />
    </div>
  );
}
