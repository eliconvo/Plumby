import React, { useEffect, useRef, useState } from 'react';
import { Camera, FileVideo, Square, Upload, Video, X } from 'lucide-react';
import type { SamplePreset } from '../types/lift';
import { SAMPLE_PRESETS } from '../utils/sampleLifts';

interface CaptureDrawerProps {
  isOpen: boolean;
  initialMode: 'upload' | 'camera';
  subjectHeightCm: number;
  heightUnit: 'cm' | 'in';
  onChangeSubjectHeightCm: (cm: number) => void;
  onChangeHeightUnit: (unit: 'cm' | 'in') => void;
  onClose: () => void;
  onSelectFile: (file: File) => void;
  onRecordedBlob: (blob: Blob) => void;
  onSelectSample: (preset: SamplePreset) => void;
}

export const CaptureDrawer: React.FC<CaptureDrawerProps> = ({
  isOpen,
  initialMode,
  subjectHeightCm,
  heightUnit,
  onChangeSubjectHeightCm,
  onChangeHeightUnit,
  onClose,
  onSelectFile,
  onRecordedBlob,
  onSelectSample,
}) => {
  const [tab, setTab] = useState<'upload' | 'camera'>(initialMode);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraOrientation, setCameraOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [isRecording, setIsRecording] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [recordingSec, setRecordingSec] = useState(0);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTab(initialMode);
  }, [initialMode, isOpen]);

  const stopCameraStream = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
    setCountdown(null);
    setRecordingSec(0);
  };

  useEffect(() => {
    if (!isOpen || tab !== 'camera') {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera recording is unavailable in this browser. Upload a saved video file instead.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: cameraOrientation === 'portrait' ? 720 : 1280 },
          height: { ideal: cameraOrientation === 'portrait' ? 1280 : 720 },
        },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play().catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError(
            'Camera access was denied or no camera device was detected. You can still upload any side-angle lift video.',
          );
        }
      });

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [isOpen, tab, cameraOrientation]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordingSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  if (!isOpen) return null;

  const beginMediaRecorder = () => {
    const stream = streamRef.current;
    if (!stream) return;
    chunksRef.current = [];
    try {
      const preferredMime = [
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4;codecs=avc1',
        'video/mp4',
        'video/webm;codecs=h264',
        'video/webm;codecs=vp9',
        'video/webm',
      ].find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || preferredMime || 'video/mp4',
        });
        if (blob.size > 0) {
          onRecordedBlob(blob);
          onClose();
        }
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecordingSec(0);
      setIsRecording(true);
    } catch {
      setCameraError('Could not initialize video recorder on this device.');
    }
  };

  const handleStartRecording = (withDelay: boolean) => {
    if (!streamRef.current || isRecording) return;
    if (!withDelay) {
      beginMediaRecorder();
      return;
    }
    setCountdown(3);
    let left = 3;
    const interval = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        window.clearInterval(interval);
        setCountdown(null);
        beginMediaRecorder();
      } else {
        setCountdown(left);
      }
    }, 1000);
  };

  const handleStopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onSelectFile(file);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="capture-dialog-title"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-xs p-0 md:p-6"
    >
      <div className="w-full md:max-w-xl bg-slate-900 rounded-t-3xl md:rounded-2xl border border-slate-800 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Mobile grab handle */}
        <div className="md:hidden w-10 h-1.5 bg-slate-700 rounded-full mx-auto mt-3" />

        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 id="capture-dialog-title" className="text-xl font-bold text-slate-100">
              Load Side-Angle Lift Video
            </h2>
            <p className="text-xs text-slate-400">
              Upload a clip, film directly, or load a reference lift
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close capture dialog"
            className="min-w-[44px] min-h-[44px] rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                tab === 'upload'
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Upload className="w-4 h-4" />
              Upload Video
            </button>
            <button
              type="button"
              onClick={() => setTab('camera')}
              className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                tab === 'camera'
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Camera className="w-4 h-4" />
              Record Camera
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Subject Height Prompt for Distance & Anthropometric Ratio Calibration */}
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <label htmlFor="capture-subject-height" className="text-xs font-semibold text-slate-200 block">
                Lifter Height (for distance &amp; ratio gauging)
              </label>
              <span className="text-[11px] text-slate-400">
                Scales ROM % of height and bar-clearance thresholds
              </span>
            </div>
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5">
              <input
                id="capture-subject-height"
                type="number"
                min={heightUnit === 'cm' ? 100 : 40}
                max={heightUnit === 'cm' ? 240 : 95}
                step={1}
                value={heightUnit === 'cm' ? Math.round(subjectHeightCm) : Math.round(subjectHeightCm / 2.54)}
                onChange={(e) => {
                  const raw = Number(e.target.value) || 0;
                  onChangeSubjectHeightCm(
                    heightUnit === 'cm' ? raw : Math.round(raw * 2.54 * 10) / 10,
                  );
                }}
                className="w-14 bg-transparent font-mono text-sm font-semibold tabular-nums text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onChangeHeightUnit(heightUnit === 'cm' ? 'in' : 'cm')}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono font-semibold text-cyan-400"
              >
                {heightUnit}
              </button>
            </div>
          </div>

          {tab === 'upload' ? (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                onChange={handleFileChange}
                className="sr-only"
                id="lift-video-file-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-2xl border-2 border-dashed border-slate-700 hover:border-orange-500 bg-slate-950/60 hover:bg-orange-500/5 p-7 text-center transition-colors flex flex-col items-center gap-2"
              >
                <FileVideo className="w-8 h-8 text-orange-400" />
                <span className="text-sm font-semibold text-slate-100">
                  Choose MP4, MOV, or WebM Lift Video
                </span>
                <span className="text-xs text-slate-400">
                  Best results with camera 90° to the barbell sleeve and a 45 cm Olympic plate visible
                </span>
              </button>

              <div>
                <div className="text-xs font-semibold text-slate-400 mb-2">
                  Or inspect a calibrated side-angle sample
                </div>
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
                  {SAMPLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onSelectSample(preset);
                        onClose();
                      }}
                      className="w-full min-h-[54px] px-4 py-2.5 text-left hover:bg-slate-800/70 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-100">{preset.title}</div>
                        <div className="text-xs text-slate-400">{preset.subtitle}</div>
                      </div>
                      <span className="text-xs font-semibold text-orange-400 whitespace-nowrap shrink-0">
                        Load Sample
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {cameraError ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-6 text-center space-y-3">
                  <Video className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-sm text-slate-300">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => setTab('upload')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold"
                  >
                    Switch to Video Upload
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-400">Camera Framing</span>
                    <div className="flex items-center gap-1 p-1 bg-slate-800/80 rounded-xl">
                      {(['landscape', 'portrait'] as const).map((orient) => (
                        <button
                          key={orient}
                          type="button"
                          disabled={isRecording}
                          onClick={() => setCameraOrientation(orient)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors ${
                            cameraOrientation === orient
                              ? 'bg-slate-700 text-white'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {orient === 'landscape' ? '3:2 Landscape' : '9:16 Portrait'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div
                    className={`relative rounded-2xl bg-slate-950 overflow-hidden border border-slate-800 ${
                      cameraOrientation === 'portrait'
                        ? 'aspect-[9/16] max-h-[380px] mx-auto'
                        : 'aspect-[3/2]'
                    }`}
                  >
                    <video
                      ref={previewVideoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                      <div className="h-full w-px border-l border-dashed border-orange-400/70" />
                    </div>
                    {countdown !== null && (
                      <div className="absolute inset-0 bg-slate-950/70 flex items-center justify-center">
                        <span className="font-display text-6xl font-bold text-white tabular-nums">
                          {countdown}
                        </span>
                      </div>
                    )}
                    {isRecording && (
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-red-600 text-white font-mono text-xs font-semibold tabular-nums">
                        REC {recordingSec}s
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {!isRecording ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStartRecording(false)}
                          className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold whitespace-nowrap"
                        >
                          Start Recording
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartRecording(true)}
                          className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800 text-sm font-semibold whitespace-nowrap"
                        >
                          3s Timer
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStopRecording}
                        className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold flex items-center justify-center gap-2"
                      >
                        <Square className="w-4 h-4 fill-current" />
                        Stop &amp; Analyze Clip
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
