import { ArrowLeft, ArrowRight, Check, Crosshair, Minus, Plus, ScanLine } from 'lucide-react';
import { useState } from 'react';

export type SetupMode = 'window' | 'lock-bar' | 'calibrate-plate' | 'review';
const steps = ['Window', 'Center', 'Size', 'Analyze'];

export function SetupHeader({ step, log }: { step: number; log: boolean }) {
  const titles = ['Analysis window', log ? 'Lock the log face' : 'Lock the plate center', 'Fit the ring', 'Check your setup'];
  const hints = [
    'Exclude the walkout and rerack. Count completed reps only. A clean and press counts as one.',
    'Tap the hub where the sleeve meets the near plate or log face. Avoid the projecting tip. Tap again to adjust.',
    'Enter the diameter of the face you selected. Tap its outer rim and check the blue ring all the way around.',
    'Check that the crosshair is centered and the blue ring follows the outer rim.',
  ];
  return (
    <div className="p-3 border-b border-slate-800">
      <ol aria-label="Tracking setup" className="flex items-center gap-1 text-[10px] min-[360px]:text-xs font-semibold">
        {steps.map((label, i) => (
          <li key={label} aria-current={i === step + 1 ? 'step' : undefined}
            className={`flex items-center gap-1 sm:gap-1.5 ${i ? 'flex-1' : ''} ${i === step + 1 ? 'text-orange-300' : i < step + 1 ? 'text-emerald-300' : 'text-slate-400'}`}>
            {i > 0 && <span className="h-px flex-1 bg-slate-700" />}
            <span className={`rounded-full grid place-items-center w-5 h-5 sm:w-6 sm:h-6 ${i === step + 1 ? 'bg-orange-500 text-slate-950' : 'bg-slate-800'}`}>
              {i < step + 1 ? <Check size={15} aria-label="Complete" /> : i + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>
      <div aria-live="polite">
        <h2 className="mt-2 text-base font-semibold">{titles[step + 1]}</h2>
        <p className="text-xs sm:text-sm text-slate-300 mt-0.5">{hints[step + 1]}</p>
      </div>
    </div>
  );
}

interface SetupControlsProps {
  step: number;
  recovering: boolean;
  locked: boolean;
  fitted: boolean;
  time: number;
  inRange: boolean;
  mm: number;
  diameter: number;
  maxDiameter: number;
  onDiameter: (px: number) => void;
  onReference: (mm: number) => void;
  onMode: (mode: SetupMode) => void;
  onAuto: () => void;
  onAnalyze: () => void;
}

export function SetupControls({
  step, recovering, locked, fitted, time, inRange, mm, diameter, maxDiameter,
  onDiameter, onReference, onMode, onAuto, onAnalyze,
}: SetupControlsProps) {
  const [draft, setDraft] = useState(String(mm));
  const valid = Number(draft) >= 10 && Number(draft) <= 2000;
  const ready = locked && inRange && (step === 0 || (valid && fitted));
  const secondary = 'min-h-11 px-3 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-sm font-medium flex items-center justify-center gap-2';
  return (
    <div className="border-t border-slate-800 p-3 sm:p-4 space-y-3">
      {step === 0 && (
        <p role="status" className="text-sm text-slate-300 flex items-center gap-2">
          <Crosshair size={16} className="text-orange-400 shrink-0" />
          {!locked ? 'Tap the video or try auto-locate.' : !inRange
            ? 'Choose a frame inside the analysis window.'
            : `Center selected at ${time.toFixed(2)} s. Check the orange crosshair.`}
        </p>
      )}
      {step === 1 && (
        <>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="reference-mm" className="text-sm font-medium">
              Plate or log diameter
              <span className="block text-xs text-slate-400">Standard Olympic plate · 450 mm</span>
            </label>
            <div className="flex items-center gap-2">
              <input id="reference-mm" type="number" inputMode="decimal" min={10} max={2000} step="any"
                value={draft} aria-invalid={!valid}
                onChange={e => setDraft(e.target.value)}
                className="w-20 min-h-11 px-2 text-base rounded-lg border border-slate-600 bg-slate-950 text-center" />
              <span className="text-sm text-slate-300">mm</span>
            </div>
          </div>
          {!valid && <p role="alert" className="text-sm text-amber-300">Enter a diameter from 10 to 2,000 mm.</p>}
          <div className="flex gap-2 items-center">
            <button type="button" aria-label="Make ring smaller" className={secondary}
              disabled={diameter <= 16} onClick={() => onDiameter(diameter - 1)}><Minus size={16} /></button>
            <input type="range" aria-label="Fit ring to outer rim" min={16} max={maxDiameter}
              value={diameter} onChange={e => onDiameter(Number(e.target.value))}
              className="min-w-0 flex-1 h-10 accent-blue-400" />
            <button type="button" aria-label="Make ring larger" className={secondary}
              disabled={diameter >= maxDiameter} onClick={() => onDiameter(diameter + 1)}><Plus size={16} /></button>
          </div>
          {!fitted && <button type="button" onClick={() => onDiameter(diameter)}
            className="text-sm text-blue-300 underline underline-offset-4">The ring already fits</button>}
        </>
      )}
      {step === 2 && (
        <dl className="flex gap-6 text-sm">
          <div><dt className="text-slate-400">Locked frame</dt><dd>{time.toFixed(2)} s</dd></div>
          <div><dt className="text-slate-400">Diameter</dt><dd>{mm} mm</dd></div>
          <div><dt className="text-slate-400">Ring</dt><dd>{diameter} px</dd></div>
        </dl>
      )}
      <div className="flex gap-2">
        {step === 0 ? (
          <button type="button" className={secondary} onClick={onAuto}>
            <ScanLine size={16} /> Auto-locate
          </button>
        ) : (
          <button type="button" className={secondary} onClick={() => onMode(step === 2 ? 'calibrate-plate' : 'lock-bar')}>
            <ArrowLeft size={16} /> Back
          </button>
        )}
        <button type="button" disabled={!ready}
          className="flex-1 min-h-11 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-sm flex gap-2 items-center justify-center disabled:bg-slate-800 disabled:text-slate-400"
          onClick={() => {
            if (step === 0) onMode(recovering && fitted ? 'review' : 'calibrate-plate');
            if (step === 1) {
              onReference(Number(draft));
              onMode('review');
            }
            if (step === 2) onAnalyze();
          }}>
          {[recovering ? 'Add Lock' : 'Lock Center', 'Review Setup', 'Analyze Bar Path'][step]} <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
