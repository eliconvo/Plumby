import React from 'react';

export const FormGuideView: React.FC = () => {
  return (
    <section aria-labelledby="form-guide-heading" className="space-y-8">
      <div className="max-w-2xl">
        <h1 id="form-guide-heading" className="text-3xl font-bold text-slate-100">
          Side-Angle Capture &amp; Biomechanics Reference
        </h1>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          Plumby estimates two-dimensional motion from the visible end of the implement.
          Camera tilt, zoom, and motion toward the lens can distort the result. Velocity,
          power, and coaching cues are estimates. The thresholds below are coaching heuristics.
        </p>
      </div>

      {/* Camera Setup Protocol */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 space-y-2">
          <div className="text-xs font-semibold text-orange-400">01. Camera Angle</div>
          <h2 className="text-lg font-bold text-slate-100">90° True Side Profile</h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Look straight along the bar axis at the near end cap. Keep the camera level,
            the full lift in frame, and the center visible from setup to lockout.
          </p>
        </div>

        <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 space-y-2">
          <div className="text-xs font-semibold text-orange-400">02. Plate Calibration</div>
          <h2 className="text-lg font-bold text-slate-100">Measure the reference</h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Tap the hub where the sleeve meets the plate or log face. Avoid the projecting tip. Enter the actual outer diameter in millimeters and
            fit the ring to the rim of the plate or log end. Use a reference as close
            as possible to the depth of the tracked center.
          </p>
        </div>

        <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 space-y-2">
          <div className="text-xs font-semibold text-orange-400">03. Tripod Stability</div>
          <h2 className="text-lg font-bold text-slate-100">Locked Exposure &amp; Frame</h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Use a fixed camera and real-time video. Slow-motion exports change calculated speeds.
            Add a contrasting dot at the axis if the cap is hard to see. Inspect the replay
            for drift before relying on the results.
          </p>
        </div>
      </div>

      {/* Lift-Specific Mechanics Targets */}
      <div className="bg-slate-900 rounded-2xl border border-slate-800 divide-y divide-slate-800">
        <div className="p-5">
          <h2 className="text-lg font-bold text-slate-100">Deadlift Bar Path Benchmarks</h2>
          <p className="mt-1 text-sm text-slate-400 leading-relaxed">
            Target a vertical path stacked over mid-foot (&le; 2.5 cm horizontal deviation).
            Anterior swing (&gt; 3.5 cm) during initial pull signals loose lat tension or hips rising
            before the bar breaks the floor.
          </p>
        </div>
        <div className="p-5">
          <h2 className="text-lg font-bold text-slate-100">Squat Bar Path Benchmarks</h2>
          <p className="mt-1 text-sm text-slate-400 leading-relaxed">
            Descent and ascent should trace within 2–3 cm of the mid-foot vertical plumb line. A
            sharp forward shift out of the bottom indicates torso pitch or quad fatigue at the
            sticking zone.
          </p>
        </div>
        <div className="p-5">
          <h2 className="text-lg font-bold text-slate-100">Bench Press Bar Path Benchmarks</h2>
          <p className="mt-1 text-sm text-slate-400 leading-relaxed">
            An efficient bench press follows a smooth J-curve: descending down and forward 4–9 cm
            toward the lower sternum, then arcing back over the shoulder joint immediately off the
            chest to shorten the lever arm.
          </p>
        </div>
        <div className="p-5">
          <h2 className="text-lg font-bold text-slate-100">Overhead Press Bar Path Benchmarks</h2>
          <p className="mt-1 text-sm text-slate-400 leading-relaxed">
            Tuck the chin slightly on initiation to clear the face with minimal forward arc (&le;
            3.5 cm), then push the head through so the bar locks out stacked directly over the
            scapula and mid-foot.
          </p>
        </div>
        <div className="p-5">
          <h2 className="text-lg font-bold text-slate-100">
            Clean &amp; Press / Clean &amp; Jerk: Barbell vs. Log vs. Axle
          </h2>
          <p className="mt-1 text-sm text-slate-400 leading-relaxed">
            <strong>Barbell:</strong> Explosive floor pull in a tight S-curve into a front-rack
            catch, then press or dip &amp; jerk overhead (&le; 5.0 cm drift).{' '}
            <strong>Log:</strong> <em>Pick &rarr; Lap &rarr; Clean &rarr; Press/Jerk</em> — pick the
            cylinder to the thighs, lap &amp; re-grip, roll up the chest onto the upper-chest shelf,
            then drive overhead. <strong>Axle:</strong>{' '}
            <em>Pull to stomach/belt &rarr; Clean to shoulder &rarr; Press/Jerk</em> — continental
            pull to the belt/stomach, switch grip and pop to the shoulders, then press or jerk
            overhead.
          </p>
        </div>
        <div className="p-5">
          <h2 className="text-lg font-bold text-slate-100">
            Implement Clearance: Barbell vs. Axle vs. Log
          </h2>
          <p className="mt-1 text-sm text-slate-400 leading-relaxed">
            A 28.5 mm Olympic barbell tracks tightly against the torso (&le; 3.5 cm chin/shin
            clearance), whereas a 50 mm non-rotating axle shifts forward ~1.5 cm and a ~270 mm
            Strongman log cylinder sits ~6.5 cm further ahead of the torso and face. Select your
            implement in the Analyzer so body-clearance targets adjust automatically.
          </p>
        </div>
      </div>
    </section>
  );
};
