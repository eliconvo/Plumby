import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTemplatePatch,
  trackAdaptiveSequenceFrame,
  trackTemplateInWindow,
  type SequenceTrackState,
} from './tracker';

function createSyntheticPlateBuffer(
  width: number,
  height: number,
  cx: number,
  cy: number,
  occluded: boolean = false,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      let luma = 215; // bright gym wall
      if (!occluded) {
        if (dist <= 26) luma = 30; // black bumper plate
        if (dist <= 9) luma = 220; // bright metallic sleeve
        if (dist <= 3) luma = 70; // inner bolt
      }
      const idx = (y * width + x) * 4;
      buf[idx] = luma;
      buf[idx + 1] = luma;
      buf[idx + 2] = luma;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

test('trackTemplateInWindow tracks displaced barbell plate within 1px accuracy', () => {
  const w = 160;
  const h = 160;
  const frame0 = createSyntheticPlateBuffer(w, h, 80, 110);
  const patch = extractTemplatePatch(frame0, w, h, 80, 110, 12);

  // Move bar up 18px and right 7px
  const frame1 = createSyntheticPlateBuffer(w, h, 87, 92);
  const match = trackTemplateInWindow(frame1, w, h, patch, 80, 110, 32);

  assert.ok(Math.abs(match.xPx - 87) <= 1.0, `Expected xPx ~87, got ${match.xPx}`);
  assert.ok(Math.abs(match.yPx - 92) <= 1.0, `Expected yPx ~92, got ${match.yPx}`);
  assert.ok(match.confidence > 0.85, `Expected high confidence, got ${match.confidence}`);
});

test('trackAdaptiveSequenceFrame tracks full Clean & Press across rapid pull, rack pause, transient occlusion, and overhead press', () => {
  const w = 180;
  const h = 340;
  const startX = 90;
  const startY = 290;
  const frame0 = createSyntheticPlateBuffer(w, h, startX, startY);
  const patch = extractTemplatePatch(frame0, w, h, startX, startY, 12);

  let state: SequenceTrackState = {
    prevX: startX,
    prevY: startY,
    velX: 0,
    velY: 0,
    lastHighConfX: startX,
    lastHighConfY: startY,
  };

  // Simulate sequence: floor pull (290 -> 160), abrupt rack stop + 1 occluded turnover frame, overhead press (160 -> 50)
  const trajectory: Array<{ x: number; y: number; occluded?: boolean }> = [
    { x: 90, y: 290 },
    { x: 89, y: 264 },
    { x: 88, y: 235 },
    { x: 89, y: 202 },
    { x: 92, y: 172 },
    { x: 91, y: 160 }, // abrupt rack stop after high upward velocity
    { x: 91, y: 160, occluded: true }, // elbow turnover briefly covers sleeve
    { x: 91, y: 160 },
    { x: 92, y: 142 }, // press initiation
    { x: 93, y: 118 },
    { x: 91, y: 92 },
    { x: 90, y: 68 },
    { x: 90, y: 50 }, // full overhead lockout
  ];

  const tracked: Array<{ x: number; y: number }> = [];
  for (const step of trajectory) {
    const buf = createSyntheticPlateBuffer(w, h, step.x, step.y, Boolean(step.occluded));
    const res = trackAdaptiveSequenceFrame(buf, w, h, patch, state, 52);
    state = res.nextState;
    tracked.push({ x: res.match.xPx, y: res.match.yPx });
  }

  const finalPoint = tracked[tracked.length - 1];
  assert.ok(
    Math.abs(finalPoint.y - 50) <= 1.5,
    `Expected tracker to follow press all the way to overhead y=50, got y=${finalPoint.y}`,
  );
  assert.ok(
    Math.abs(finalPoint.x - 90) <= 1.5,
    `Expected overhead x ~90, got ${finalPoint.x}`,
  );
});

test('trackAdaptiveSequenceFrame rejects bright distractor and lighting shift without teleporting', () => {
  const w = 240;
  const h = 360;
  const startX = 120;
  const startY = 280;

  const drawWithDistractor = (cx: number, cy: number, bgLuma: number) => {
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let luma = bgLuma;
        // Permanent bright circular distractor near overhead zone (athlete head / gym spotlight)
        if (Math.hypot(x - 135, y - 90) <= 18) luma = 225;
        // True barbell plate + bright sleeve
        const dist = Math.hypot(x - cx, y - cy);
        if (dist <= 30) luma = 26;
        if (dist <= 10) luma = 228;
        if (dist <= 3) luma = 45;
        const idx = (y * w + x) * 4;
        buf[idx] = luma;
        buf[idx + 1] = luma;
        buf[idx + 2] = luma;
        buf[idx + 3] = 255;
      }
    }
    return buf;
  };

  const frame0 = drawWithDistractor(startX, startY, 35);
  const patch = extractTemplatePatch(frame0, w, h, startX, startY, 13);

  let state: SequenceTrackState = {
    prevX: startX,
    prevY: startY,
    velX: 0,
    velY: 0,
    lastHighConfX: startX,
    lastHighConfY: startY,
  };

  const steps = [
    { x: 120, y: 262, bg: 50 },
    { x: 121, y: 235, bg: 95 },
    { x: 123, y: 205, bg: 160 },
    { x: 122, y: 185, bg: 190 },
    { x: 121, y: 162, bg: 185 },
    { x: 120, y: 132, bg: 165 },
  ];

  for (const s of steps) {
    const buf = drawWithDistractor(s.x, s.y, s.bg);
    const { match, nextState } = trackAdaptiveSequenceFrame(buf, w, h, patch, state, 60);
    state = nextState;
    assert.ok(
      Math.hypot(match.xPx - s.x, match.yPx - s.y) <= 2.0,
      `Expected lock near (${s.x}, ${s.y}), got (${match.xPx.toFixed(1)}, ${match.yPx.toFixed(1)})`,
    );
  }
});

test('autoLocateBrightSleeve selects plate-surrounded sleeve over ceiling lights', async () => {
  const { autoLocateBrightSleeve } = await import('./tracker');
  const w = 320;
  const h = 240;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let luma = 20;
      // Bright ceiling spotlight inside ROI
      if (Math.hypot(x - 110, y - 62) <= 13) luma = 255;
      // Barbell plate + painted orange stripe + sleeve + inner bolt at (180, 145)
      const d = Math.hypot(x - 180, y - 145);
      if (d <= 48) luma = 24;
      if (d >= 28 && d <= 32) luma = 148;
      if (d <= 13) luma = 228;
      if (d <= 4) luma = 18;
      const idx = (y * w + x) * 4;
      buf[idx] = luma;
      buf[idx + 1] = luma;
      buf[idx + 2] = luma;
      buf[idx + 3] = 255;
    }
  }
  const found = autoLocateBrightSleeve(buf, w, h, 106);
  assert.ok(
    Math.hypot(found.xPx - 180, found.yPx - 145) <= 6,
    `Expected sleeve around (180, 145), got (${found.xPx}, ${found.yPx})`,
  );
});

test('smoothTrajectory suppresses isolated 1-frame optical tracking spike', async () => {
  const { smoothTrajectory } = await import('./biomechanics');
  const raw = [
    { timeSec: 0.0, xPx: 300, yPx: 300, confidence: 1 },
    { timeSec: 0.05, xPx: 301, yPx: 280, confidence: 0.95 },
    { timeSec: 0.1, xPx: 358, yPx: 260, confidence: 0.55 }, // 56px isolated horizontal glitch
    { timeSec: 0.15, xPx: 302, yPx: 240, confidence: 0.96 },
    { timeSec: 0.2, xPx: 303, yPx: 220, confidence: 0.97 },
  ];
  const smoothed = smoothTrajectory(raw, 2);
  assert.ok(
    Math.abs(smoothed[2].xPx - 301.5) <= 3.0,
    `Expected spike suppressed near x=301.5, got x=${smoothed[2].xPx}`,
  );
});

test('equally plausible caps do not produce a confident lock', () => {
  const w = 200, h = 120;
  const frame = createSyntheticPlateBuffer(w,h,65,60);
  const second = createSyntheticPlateBuffer(w,h,135,60);
  for (let y=0; y<h; y++) {
    const from = (y*w+100)*4;
    frame.set(second.subarray(from,from+400),from);
  }
  const patch = extractTemplatePatch(frame,w,h,65,60,12);
  const result = trackTemplateInWindow(frame,w,h,patch,100,60,50);
  assert.equal(result.confidence,0);
});

test('a moving bar disappearing behind a flat wall is never measured as stationary', () => {
  const w = 160, h = 160;
  const patch = extractTemplatePatch(createSyntheticPlateBuffer(w,h,80,80),w,h,80,80,12);
  const {match,nextState} = trackAdaptiveSequenceFrame(
    createSyntheticPlateBuffer(w,h,80,80,true),w,h,patch,
    {prevX:80,prevY:80,lastHighConfX:80,lastHighConfY:80,velX:0,velY:-9},52,
  );
  assert.equal(match.confidence,0);
  assert.equal(nextState.lostFrames,1);
});

test('brief bracketed gaps are accepted but long and unbounded losses fail analysis', async () => {
  const {validateTrack} = await import('./trackVideo');
  const points = Array.from({length:60},(_,i)=>({timeSec:i/30,xPx:50,yPx:100-i,confidence:1}));
  points[30].confidence=0;
  validateTrack(points,0,2);
  points[59].confidence=0;
  assert.throws(()=>validateTrack(points,0,2),/lost/);
  points[59].confidence=1;
  points[31].confidence=points[32].confidence=0;
  assert.throws(()=>validateTrack(points,0,2),/lost/);
});

test('a visible plate rim tracks the center when the entire sleeve changes appearance', async () => {
  const {findRim} = await import('./rim');
  const w = 200, h = 240;
  const anchor = createSyntheticPlateBuffer(w,h,100,180);
  const patch = extractTemplatePatch(anchor,w,h,100,180,10);
  assert.ok(findRim(anchor,w,h,100,180,26,4));
  let state: SequenceTrackState = {
    prevX:100,prevY:180,velX:0,velY:0,lastHighConfX:100,lastHighConfY:180,rimRadius:26,
  };
  for (let i=1; i<=9; i++) {
    const x=100+i, y=180-i*13;
    const data=createSyntheticPlateBuffer(w,h,x,y);
    for (let row=y-12;row<=y+12;row++) {
      for (let col=x-12;col<=x+12;col++) {
        const k=(row*w+col)*4;
        data.fill(30,k,k+3);
      }
    }
    const {match,nextState}=trackAdaptiveSequenceFrame(data,w,h,patch,state,52,1/30);
    assert.ok(match.confidence>=0.6 && Math.hypot(match.xPx-x,match.yPx-y)<1,JSON.stringify(match));
    state=nextState;
  }
  const blank=createSyntheticPlateBuffer(w,h,0,0,true);
  assert.equal(findRim(blank,w,h,110,65,26,20),null);
});
