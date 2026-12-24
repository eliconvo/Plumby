import { useState } from 'react';

interface Props {
  expectedReps?: number;
  start: number;
  end: number;
  duration: number;
  currentTime: number;
  onSeek: (time: number) => void;
  onConfirm: (start: number, end: number, reps: number) => void;
}

export function AnalysisWindow({expectedReps,start,end,duration,currentTime,onSeek,onConfirm}: Props) {
  const display = (time: number) => String(Math.floor(time * 1000 + 1e-8) / 1000);
  const [from,setFrom] = useState(display(start));
  const [to,setTo] = useState(display(end));
  const a = Number(from), b = Number(to);
  const [count,setCount] = useState(expectedReps?.toString() ?? '');
  const reps = Number(count);
  const validCount = Number.isSafeInteger(reps) && reps > 0;
  const valid = from !== '' && to !== '' && a >= 0 && b <= duration && b-a >= 0.19999;
  const field = (name: string, value: string, change: (v: string) => void) => (
    <div className="flex-1 min-w-0">
      <label className="block text-xs font-medium text-slate-300">{name} (s)
        <input aria-label={name + ' in seconds'} type="number" min={0} max={duration} step="any"
          inputMode="decimal" value={value}
          onChange={e => change(e.target.value)}
          onBlur={() => { if (value && +value >= 0 && +value <= duration) onSeek(+value); }}
          className="block w-full mt-1 px-2 h-10 text-base tabular-nums text-white rounded-lg border border-slate-600 bg-slate-950" />
      </label>
      <button type="button" onClick={() => {
        const time = Math.min(duration, Number(currentTime.toFixed(3)));
        change(display(time));
        onSeek(time);
      }} className="text-xs min-h-10 text-orange-300 hover:underline">Set {name.toLowerCase()}</button>
    </div>
  );
  return (
    <div className="p-3 border-b border-slate-700 bg-slate-900">
      <div className="flex gap-2">
        {field('Start',from,setFrom)}
        {field('End',to,setTo)}
        <label className="block text-xs font-medium text-slate-300 w-1/4">
          Reps
          <input aria-label="Completed reps" type="number" required min={1} step={1} inputMode="numeric"
            placeholder="—" value={count} onChange={e => setCount(e.target.value)}
            aria-invalid={count !== '' && !validCount}
            className="block w-full mt-1 px-2 h-10 text-base tabular-nums text-white rounded-lg border border-slate-600 bg-slate-950" />
        </label>
      </div>
      {count !== '' && !validCount && <p role="alert" className="mb-2 text-amber-300 text-sm">Enter a whole number of at least 1.</p>}
      {!valid && <p role="alert" className="mb-2 text-amber-300 text-sm">
        Choose at least 0.2 s within the {duration.toFixed(2)} s video.
      </p>}
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => { setFrom('0'); setTo(display(duration)); }}
          className="text-sm px-2 min-h-11 text-slate-300">Full video</button>
        <button type="button" disabled={!valid || !validCount} onClick={() => onConfirm(a,b,reps)}
          className="flex-1 min-h-11 rounded-lg bg-orange-500 text-slate-950 hover:bg-orange-400 disabled:bg-slate-700 disabled:text-slate-400 text-sm font-semibold">
          Confirm Window {valid && `· ${(b-a).toFixed(2)} s`}
        </button>
      </div>
    </div>
  );
}
